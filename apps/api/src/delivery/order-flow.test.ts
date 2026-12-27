import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  buildLoyaltyCardCode,
  findCustomerByCard,
  orderStage,
  type AccountingSyncResult,
  type CustomerRecord,
  type DeliveryDriverOption,
  type OrderStage,
  type PersistedOrder,
  type ReservationRecord,
} from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { whatsappNumber } from '../notifications/whatsapp-sender.service';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const SODA = 3500;
const FEE = 4000;
const ADDRESS = { street: 'Av. del Mar', number: '120', interior: '2B', neighborhood: 'Centro' };

describe('Pedidos a domicilio, formas de pago y avisos de reserva', () => {
  let app: INestApplication;
  let store: TenantStoreService;
  let token: string;
  let driver: DeliveryDriverOption;

  const db = () => store.getRawDatabase();
  const send = (method: 'post' | 'patch' | 'get', path: string, body?: object) => {
    const req = request(app.getHttpServer())
      [method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const create = async (extra: object = {}) =>
    (
      await send('post', '/orders', {
        channel: 'domicilio',
        customer: { name: 'Cliente Prueba', phone: '6691234567', addressParts: ADDRESS },
        items: [{ productId: 'prod-refresco', quantity: 1 }],
        sendRound: true,
        delivery: { driverId: driver.id, estimatedMinutes: 40, comment: 'Tocar el timbre' },
        deliveryFeeCents: FEE,
        ...extra,
      }).expect(201)
    ).body.order as PersistedOrder;
  const stage = (id: string, to: OrderStage, extra: object = {}) =>
    send('post', `/orders/${id}/stage`, { stage: to, ...extra });
  const track = async (order: PersistedOrder) =>
    (
      await request(app.getHttpServer())
        .get(`/api/v1/public/track/${order.trackingToken}`)
        .expect(200)
    ).body.tracking;
  const openCash = async () =>
    (
      await send('post', '/cash/sessions', {
        registerId: 'reg-brisa-centro-1',
        openingFloatCents: 100000,
      }).expect(201)
    ).body.session.id as string;

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    store = app.get(TenantStoreService);
    token = (
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'ana@brisadelpuerto.mx' })
        .expect(201)
    ).body.token;
    db().floorsByBranch[BRANCH_ID]!.promotions = [];
    for (const plan of db().saasPlans) {
      plan.modules = [
        ...new Set([...plan.modules, 'contabilidad.asistida', 'contabilidad.integral']),
      ] as typeof plan.modules;
    }
    driver = (await send('get', '/delivery-drivers').expect(200)).body.drivers[0];
    expect(driver).toBeTruthy();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await app.close();
  });

  it('guarda los datos de envío y recorre las etapas hasta entregado', async () => {
    const order = await create();
    expect(order.customer?.address).toBe('Av. del Mar 120, Int. 2B, Centro');
    expect(order.delivery).toMatchObject({ driverId: driver.id, estimatedMinutes: 40 });
    expect(await track(order)).toMatchObject({
      stage: 'en_preparacion',
      totalCents: SODA + FEE,
      driver: null,
    });

    await stage(order.id, 'enviado').expect(409);
    await stage(order.id, 'listo').expect(201);
    expect((await track(order)).stage).toBe('listo');
    await stage(order.id, 'enviado').expect(201);
    expect(await track(order)).toMatchObject({
      stage: 'enviado',
      driver: { name: driver.name },
    });
    await send('post', `/orders/${order.id}/rounds`, {
      expectedVersion: db().ordersByBranch[BRANCH_ID]!.find((o) => o.id === order.id)!.version,
      items: [{ productId: 'prod-refresco', quantity: 1 }],
      sendRound: true,
    }).expect(409);
    const done = (await stage(order.id, 'entregado').expect(201)).body.order as PersistedOrder;
    expect(orderStage(done)).toBe('entregado');
    expect((await track(order)).stage).toBe('entregado');
  });

  it('cocina lo termina pero no lo da por entregado al cliente', async () => {
    const order = await create();
    const tickets = db().kdsTicketsByBranch[BRANCH_ID]!.filter((t) => t.orderId === order.id);
    expect(tickets.length).toBeGreaterThan(0);
    await stage(order.id, 'listo').expect(201);
    expect(tickets.every((t) => t.status === 'listo')).toBe(true);
    expect((await track(order)).stage).toBe('listo');
  });

  it('al cancelar un pedido en camino se retira del repartidor', async () => {
    const order = await create();
    await stage(order.id, 'listo').expect(201);
    const sent = (await stage(order.id, 'enviado').expect(201)).body.order as PersistedOrder;
    await send('post', `/orders/${order.id}/cancel`, {
      expectedVersion: sent.version,
      reason: 'Prueba',
    }).expect(201);
    const trip = db().deliveryTripsByBranch![BRANCH_ID]!.find((t) => t.orderId === order.id)!;
    expect(trip.stage).toBe('incidencia');
    expect((await track(order)).stage).toBe('cancelado');
  });

  it('la tarjeta ligada al pedido recibe los puntos al cobrar', async () => {
    const crm = (await send('get', '/crm').expect(200)).body as { customers: CustomerRecord[] };
    const [member, other] = crm.customers as [CustomerRecord, CustomerRecord];
    const card = ` ${buildLoyaltyCardCode(member.id).toLowerCase()} `;
    expect(findCustomerByCard(crm.customers, card)).toBe(member);
    expect(findCustomerByCard(crm.customers, member.phone)).toBe(member);
    expect(findCustomerByCard(crm.customers, 'MN-CLUB-0000')).toBeUndefined();
    const sessionId = await openCash();
    const pointsOf = (id: string) =>
      Object.values(db().customersByOrg).flat().find((c) => c.id === id)!.pointsBalance;
    const charge = async (customerId: string | undefined, pay: object) => {
      const order = await create({
        customer: { name: 'Familiar', phone: other.phone, addressParts: ADDRESS, customerId },
      });
      expect(order.customer?.customerId).toBe(customerId);
      return (
        await send('post', `/orders/${order.id}/payments`, {
          cashSessionId: sessionId,
          payments: [{ method: 'transferencia', amountAppliedCents: SODA + FEE }],
          ...pay,
        }).expect(201)
      ).body.pointsEarned as number;
    };

    const before = [pointsOf(member.id), pointsOf(other.id)];
    const earned = await charge(member.id, {});
    expect(earned).toBeGreaterThan(0);
    // Gana la tarjeta aunque el teléfono sea de otro cliente
    expect([pointsOf(member.id), pointsOf(other.id)]).toEqual([before[0]! + earned, before[1]]);
    expect(await charge(member.id, { customerId: '' })).toBe(0);
    await charge(undefined, {});
    expect(pointsOf(other.id)).toBe(before[1]! + earned);
  });

  it('un cancelado se quita del historial sin repetir su folio', async () => {
    const open = await create();
    // El de folio más alto: el siguiente no debe repetirlo
    const order = await create();
    const remove = (ids: string[], auth = token) =>
      request(app.getHttpServer())
        .post(`${BRANCH}/orders/remove-canceled`)
        .set('Authorization', `Bearer ${auth}`)
        .send({ orderIds: ids });
    await send('post', `/orders/${order.id}/cancel`, {
      expectedVersion: order.version,
      reason: 'Prueba',
    }).expect(201);

    // Uno abierto en la lista detiene todo
    await remove([order.id, open.id]).expect(409);
    await remove([]).expect(400);
    const member = db().memberships.find(
      (m) => m.organizationId === order.organizationId && m.email === 'ana@brisadelpuerto.mx',
    )!;
    member.role = 'cashier';
    await remove([order.id]).expect(403);
    member.role = 'owner';

    const payments = (db().paymentsByBranch[BRANCH_ID] ??= []);
    payments.push({ orderId: order.id } as (typeof payments)[number]);
    await remove([order.id]).expect(409);
    payments.pop();

    const inHistory = async () => {
      const today = new Date();
      const day = (shift: number) =>
        new Date(today.getTime() + shift * 86_400_000).toISOString().slice(0, 10);
      const res = await send('get', `/cash/history?from=${day(-1)}&to=${day(1)}`).expect(200);
      return (res.body.sales as Array<{ orderId: string }>).some((s) => s.orderId === order.id);
    };
    expect(await inHistory()).toBe(true);
    expect((await remove([order.id, order.id]).expect(201)).body.removed).toBe(1);
    expect(await inHistory()).toBe(false);
    const listed = (await send('get', '/orders').expect(200)).body.orders as PersistedOrder[];
    expect(listed.map((o) => o.id)).toContain(open.id);
    expect(listed.map((o) => o.id)).not.toContain(order.id);
    await remove([order.id]).expect(404);
    expect((await create()).folio).not.toBe(order.folio);
    expect((await track(order)).stage).toBe('cancelado');
    expect(db().auditLogs.some((a) => a.action === 'order.removed')).toBe(true);
  });

  it('un borrador no avanza y no se envía sin repartidor', async () => {
    const draft = await create({ sendRound: false });
    await stage(draft.id, 'listo').expect(409);
    const order = await create({ delivery: {} });
    await stage(order.id, 'listo').expect(201);
    await stage(order.id, 'enviado').expect(400);
    await stage(order.id, 'enviado', { driverId: driver.id }).expect(201);
  });

  it('edita los datos y no deja cambiar el envío después de cobrar', async () => {
    const order = await create();
    const edit = (version: number, body: object) =>
      send('patch', `/orders/${order.id}/details`, { expectedVersion: version, ...body });
    const updated = (
      await edit(order.version, {
        deliveryFeeCents: 5000,
        delivery: { estimatedMinutes: 25 },
        paymentPlan: [{ method: 'tarjeta_debito', amountCents: SODA + 5000 }],
      }).expect(200)
    ).body.order as PersistedOrder;
    expect(updated.deliveryFeeCents).toBe(5000);
    expect(updated.delivery).toMatchObject({ driverId: driver.id, estimatedMinutes: 25 });
    await edit(order.version, {}).expect(409);
    await edit(updated.version, { deliveryFeeCents: -1 }).expect(400);
    await edit(updated.version, { delivery: { driverId: 'nadie' } }).expect(400);
    await edit(updated.version, { customer: { name: 'Sin dirección' } }).expect(400);

    const cashSessionId = await openCash();
    await send('post', `/orders/${order.id}/payments`, {
      cashSessionId,
      payments: [{ method: 'efectivo', amountAppliedCents: SODA + 5000 }],
    }).expect(201);
    const paid = db().ordersByBranch[BRANCH_ID]!.find((o) => o.id === order.id)!;
    await edit(paid.version, { deliveryFeeCents: 0 }).expect(409);
  });

  it('cobra con todas las formas y la cuenta del cliente queda por cobrar', async () => {
    const order = await create({ items: [{ productId: 'prod-refresco', quantity: 4 }] });
    const cashSessionId = await openCash();
    const part = 3000;
    const total = SODA * 4 + FEE;
    await send('post', `/orders/${order.id}/payments`, {
      cashSessionId,
      payments: [
        ...['tarjeta_debito', 'tarjeta_credito', 'transferencia', 'cheque', 'voucher'].map(
          (method) => ({ method, amountAppliedCents: part }),
        ),
        { method: 'cta_cliente', amountAppliedCents: total - part * 5 },
      ],
    }).expect(201);
    const debts = () => db().arApByBranch[BRANCH_ID]!.filter((r) => r.orderId === order.id);
    expect(debts()).toHaveLength(1);
    expect(debts()[0]).toMatchObject({
      counterparty: 'Cliente Prueba',
      amountCents: total - part * 5,
    });
    const expectMatched = async () => {
      const sync = (await send('post', '/finance/accounting-sync').expect(200))
        .body as AccountingSyncResult;
      expect(sync.available).toBe(true);
      expect(sync.rows.filter((r) => r.differenceCents + r.manualCents !== 0)).toEqual([]);
    };
    await expectMatched();

    const refund = (method: string, amountCents: number) =>
      send('post', `/orders/${order.id}/refunds`, {
        cashSessionId,
        method,
        amountCents,
        reason: 'Prueba de reembolso',
      });
    await refund('efectivo', total).expect(409);
    await refund('cta_cliente', total).expect(409);
    await refund('cta_cliente', total - part * 5).expect(201);
    expect(debts()).toHaveLength(0);
    await expectMatched();
  });

  it('la cuenta de cliente exige saber a quién se le carga', async () => {
    const order = await create({ channel: 'mostrador', customer: null });
    const cashSessionId = await openCash();
    await send('post', `/orders/${order.id}/payments`, {
      cashSessionId,
      payments: [{ method: 'cta_cliente', amountAppliedCents: SODA }],
    }).expect(400);
  });

  it('aplica un descuento antes de cobrar', async () => {
    const order = await create();
    const res = await send('post', `/orders/${order.id}/discount`, {
      expectedVersion: order.version,
      discountCents: 500,
      discountReason: 'Cortesía',
    }).expect(201);
    expect(res.body.order).toMatchObject({ discountCents: 500, discountReason: 'Cortesía' });
    expect((await track(order)).totalCents).toBe(SODA + FEE - 500);
  });

  describe('aviso de reserva por WhatsApp', () => {
    const reserve = async (extra: object = {}) =>
      (
        await send('post', '/reservations', {
          dateLocal: '2031-05-10',
          timeLocal: '14:00',
          partySize: 2,
          customerName: 'Cliente Prueba',
          customerPhone: '669 123 4567',
          allowWaitlist: true,
          ...extra,
        }).expect(201)
      ).body.reservation as ReservationRecord;
    const connectMeta = async () => {
      await send('patch', '/ai-whatsapp/config', {
        whatsappProvider: 'whatsapp_cloud_api',
        rawSecret: 'token-de-prueba',
        metaPhoneNumberId: '123456789',
        metaTemplateName: 'reserva_confirmada',
      }).expect(200);
    };

    it('sin conexión la reserva se crea igual', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      expect((await reserve()).whatsapp?.status).toBe('sin_conexion');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('envía por Meta con la plantilla y guarda la clave cifrada', async () => {
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', fetchMock);
      await connectMeta();
      expect((await reserve()).whatsapp?.status).toBe('enviado');
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toMatch(/graph\.facebook\.com\/v[\d.]+\/123456789\/messages$/);
      expect(init.headers.Authorization).toBe('Bearer token-de-prueba');
      const body = JSON.parse(init.body);
      expect(body).toMatchObject({ to: '526691234567', type: 'template' });
      expect(body.template.components[0].parameters).toHaveLength(5);
      expect(JSON.stringify(db().encryptedProviderSecrets)).not.toContain('token-de-prueba');
    });

    it('envía por Evolution cuando el QR está conectado', async () => {
      vi.stubEnv('EVOLUTION_API_URL', 'https://evolution.test/');
      vi.stubEnv('EVOLUTION_API_KEY', 'clave');
      await connectMeta();
      const cfg = db().whatsappConfigByBranch[BRANCH_ID]!;
      cfg.whatsappProvider = 'evolution_api';
      cfg.qrSession = {
        ...cfg.qrSession!,
        instanceName: 'brisa',
        mode: 'evolution_live',
        status: 'connected',
      };
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201 });
      vi.stubGlobal('fetch', fetchMock);
      expect((await reserve()).whatsapp?.status).toBe('enviado');
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toBe('https://evolution.test/message/sendText/brisa');
      expect(JSON.parse(init.body)).toMatchObject({ number: '526691234567' });
    });

    it('un fallo de WhatsApp no tumba la reserva y hay un tope por teléfono', async () => {
      await connectMeta();
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')));
      expect((await reserve()).whatsapp?.status).toBe('fallido');
      const ok = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', ok);
      for (let i = 0; i < 4; i++) await reserve({ dateLocal: `2031-06-1${i}` });
      expect(ok).toHaveBeenCalledTimes(3);
    });

    it('normaliza teléfonos mexicanos', () => {
      expect(whatsappNumber('+52 1 669 123 4567')).toBe('526691234567');
      expect(whatsappNumber('6691234567')).toBe('526691234567');
      expect(whatsappNumber('123')).toBeNull();
    });
  });
});
