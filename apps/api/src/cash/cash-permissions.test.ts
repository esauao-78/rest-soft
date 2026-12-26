import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { FloorState, MembershipRole, PersistedOrder } from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH = '/api/v1/branches/branch-brisa-centro';
const ORDER_ID = 'ord-brisa-m3';
const MANAGER_PIN = '7391';

describe('Permisos de caja y PIN de gerencia', () => {
  let app: INestApplication;
  let store: TenantStoreService;
  let owner: string;
  let manager: string;
  let employee: string;

  const login = async (email: string) =>
    (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email }).expect(201)).body
      .token as string;
  const post = (token: string, path: string, body: object) =>
    request(app.getHttpServer())
      .post(`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const membership = (email: string) => {
    const db = store.getRawDatabase();
    const user = db.users.find((u) => u.email === email)!;
    return db.memberships.find((m) => m.userId === user.id)!;
  };
  const setRole = (role: MembershipRole) => {
    membership('carlos@brisadelpuerto.mx').role = role;
  };
  const setPin = (email: string, pinCode: string) =>
    request(app.getHttpServer())
      .patch(`/api/v1/team/members/${membership(email).membershipId}/pin`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ pinCode });
  const order = (): PersistedOrder =>
    store.getRawDatabase().ordersByBranch['branch-brisa-centro']!.find((o) => o.id === ORDER_ID)!;
  const subtotal = () =>
    order().items.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0);
  const openCash = async (token: string) =>
    (
      await post(token, '/cash/sessions', {
        registerId: 'reg-brisa-centro-1',
        openingFloatCents: 100000,
      }).expect(201)
    ).body.session.id as string;
  const pay = (token: string, cashSessionId: string, discountCents: number, extra: object = {}) => {
    const amount = subtotal() - discountCents;
    return post(token, `/orders/${ORDER_ID}/payments`, {
      cashSessionId,
      discountCents,
      payments: [{ method: 'efectivo', amountAppliedCents: amount, tenderedCents: amount }],
      ...extra,
    });
  };

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    store = app.get(TenantStoreService);
    owner = await login('ana@brisadelpuerto.mx');
    manager = await login('roberto@brisadelpuerto.mx');
    employee = await login('carlos@brisadelpuerto.mx');
    store.getRawDatabase().floorsByBranch['branch-brisa-centro']!.promotions = [];
  });

  afterEach(async () => {
    await app.close();
  });

  it('el mesero no ve, abre, mueve, cobra ni cierra la caja', async () => {
    const cash = await openCash(owner);
    await request(app.getHttpServer())
      .get(`${BRANCH}/cash`)
      .set('Authorization', `Bearer ${employee}`)
      .expect(403);
    await post(employee, '/cash/sessions', {
      registerId: 'reg-brisa-centro-2',
      openingFloatCents: 0,
    }).expect(403);
    await post(employee, `/cash/sessions/${cash}/movements`, {
      type: 'retiro',
      amountCents: 100,
      reason: 'Prueba',
    }).expect(403);
    await pay(employee, cash, 0).expect(403);
    await post(employee, `/cash/sessions/${cash}/close`, { declaredCashCents: 1 }).expect(403);
  });

  it('contabilidad consulta la caja pero no la opera', async () => {
    setRole('accounting');
    await request(app.getHttpServer())
      .get(`${BRANCH}/cash`)
      .set('Authorization', `Bearer ${employee}`)
      .expect(200);
    await post(employee, '/cash/sessions', {
      registerId: 'reg-brisa-centro-1',
      openingFloatCents: 0,
    }).expect(403);
  });

  it('el cajero cobra; un descuento manual pide PIN real y un rechazo no lo deja guardado', async () => {
    setRole('cashier');
    const cash = await openCash(employee);
    await setPin('roberto@brisadelpuerto.mx', MANAGER_PIN).expect(200);
    await pay(employee, cash, 5000).expect(403);
    await pay(employee, cash, 5000, { managerPin: '1234' }).expect(403);
    await pay(employee, cash, 5000, {
      appliedBenefit: { type: 'descuento_porcentaje', label: 'x', percent: 99 },
    }).expect(403);
    expect(order().discountCents).toBe(0);
    expect(order().appliedBenefit ?? null).toBeNull();

    const paid = await pay(employee, cash, 5000, { managerPin: MANAGER_PIN }).expect(201);
    expect(paid.body.paymentStatus).toBe('pagado');
    expect(order().discountCents).toBe(5000);
    const audit = JSON.stringify(store.getRawDatabase().auditLogs);
    expect(audit).toContain('autorizado por Roberto Tirado');
    expect(audit).not.toContain(MANAGER_PIN);
  });

  it('un cobro inválido no deja el descuento guardado en el pedido', async () => {
    const cash = await openCash(owner);
    await post(owner, `/orders/${ORDER_ID}/payments`, {
      cashSessionId: cash,
      discountCents: 5000,
      payments: [{ method: 'tarjeta_externa', amountAppliedCents: subtotal() - 5000 }],
    }).expect(400);
    expect(order().discountCents).toBe(0);
  });

  it('una promoción vigente se cobra sin PIN, pero no más allá de su monto', async () => {
    setRole('cashier');
    store.getRawDatabase().floorsByBranch['branch-brisa-centro']!.promotions = [
      { id: 'p10', label: '10%', description: '', percent: 10 },
    ];
    const cash = await openCash(employee);
    const promo = Math.round(subtotal() * 0.1);
    await pay(employee, cash, promo + 100).expect(403);
    await pay(employee, cash, promo).expect(201);
  });

  it('el cajero no puede fabricar un cliente con descuento automático', async () => {
    setRole('cashier');
    const customer = { name: 'Amigo', phone: '6690000000', email: 'amigo@example.com' };
    await post(employee, '/crm/customers', { ...customer, autoDiscountPercent: 100 }).expect(403);
    await post(employee, '/crm/customers', { ...customer, autoDiscountPercent: 0 }).expect(201);
  });

  it('reembolsar exige PIN de gerente y registra quién autorizó', async () => {
    setRole('cashier');
    const cash = await openCash(employee);
    await setPin('roberto@brisadelpuerto.mx', MANAGER_PIN).expect(200);
    await pay(employee, cash, 0).expect(201);
    const refund = {
      cashSessionId: cash,
      method: 'efectivo',
      amountCents: 1000,
      reason: 'Platillo frío',
      authorizedBy: 'Falso',
    };
    const path = `/orders/${ORDER_ID}/refunds`;
    await post(employee, path, refund).expect(403);
    await post(employee, path, { ...refund, managerPin: '1234' }).expect(403);
    const ok = await post(employee, path, { ...refund, managerPin: MANAGER_PIN }).expect(201);
    expect(ok.body.refund.authorizedBy).toBe('Roberto Tirado');
  });

  it('el PIN de un cajero o de un gerente revocado no autoriza', async () => {
    setRole('cashier');
    const cash = await openCash(employee);
    await setPin('carlos@brisadelpuerto.mx', '5555').expect(200);
    await setPin('roberto@brisadelpuerto.mx', MANAGER_PIN).expect(200);
    await pay(employee, cash, 5000, { managerPin: '5555' }).expect(403);
    membership('roberto@brisadelpuerto.mx').status = 'revoked';
    await pay(employee, cash, 5000, { managerPin: MANAGER_PIN }).expect(403);
  });

  it('bloquea tras 5 PIN fallidos y nadie puede asignarse 1234', async () => {
    setRole('cashier');
    const cash = await openCash(employee);
    await setPin('roberto@brisadelpuerto.mx', '1234').expect(400);
    await setPin('roberto@brisadelpuerto.mx', MANAGER_PIN).expect(200);
    for (let i = 0; i < 5; i += 1) {
      await pay(employee, cash, 5000, { managerPin: `000${i}` }).expect(403);
    }
    const locked = await pay(employee, cash, 5000, { managerPin: MANAGER_PIN }).expect(403);
    expect(JSON.stringify(locked.body)).toContain('bloqueado');
    await pay(manager, cash, 5000).expect(201);
  });

  it('cancelar una línea enviada pide PIN de gerente', async () => {
    await setPin('roberto@brisadelpuerto.mx', MANAGER_PIN).expect(200);
    const line = order().items[0]!;
    line.isDraft = false;
    const body = { expectedVersion: order().version, lineItemId: line.id, reason: 'Cliente cambió' };
    const path = `/orders/${ORDER_ID}/cancel-line`;
    await post(employee, path, { ...body, managerPin: '1234' }).expect(403);
    await post(employee, path, { ...body, managerPin: MANAGER_PIN }).expect(201);
  });

  it('cancelar el pedido completo pide PIN, libera la mesa y no acepta cuentas con pagos', async () => {
    await setPin('roberto@brisadelpuerto.mx', MANAGER_PIN).expect(200);
    order().items[0]!.isDraft = false;
    const tableId = order().tableId;
    const path = `/orders/${ORDER_ID}/cancel`;
    const body = () => ({ expectedVersion: order().version, reason: 'Pedido de ayer' });
    await post(employee, path, body()).expect(403);
    expect(order().elaborationStatus).not.toBe('cancelado');

    order().paymentStatus = 'parcial';
    await post(manager, path, body()).expect(400);
    order().paymentStatus = 'pendiente';

    await post(employee, path, { ...body(), managerPin: MANAGER_PIN }).expect(201);
    expect(order().elaborationStatus).toBe('cancelado');
    expect(order().items.every((i) => i.elaborationStatus === 'cancelado')).toBe(true);
    const { body: floor } = await request(app.getHttpServer())
      .get(`${BRANCH}/floor`)
      .set('Authorization', `Bearer ${manager}`)
      .expect(200);
    expect((floor.floor as FloorState).tables.find((t) => t.id === tableId)).toMatchObject({
      status: 'libre',
      orderItems: [],
    });
    await post(manager, path, body()).expect(400);
  });

  it('el mesero guarda la mesa, pero no descuentos manuales ni promociones propias', async () => {
    const get = await request(app.getHttpServer())
      .get(`${BRANCH}/floor`)
      .set('Authorization', `Bearer ${employee}`)
      .expect(200);
    const floor = get.body.floor as FloorState;
    const table = floor.tables.find((t) => t.status === 'ocupada')!;
    table.guests = 7;
    table.appliedBenefit = { type: 'descuento_porcentaje', label: '99%', percent: 99 };
    floor.promotions = [{ id: 'x', label: 'x', description: '', percent: 99 }];
    const put = (token: string) =>
      request(app.getHttpServer())
        .put(`${BRANCH}/floor`)
        .set('Authorization', `Bearer ${token}`)
        .send({ floor })
        .expect(200);
    const read = (body: { floor: FloorState }) => body.floor.tables.find((t) => t.id === table.id)!;

    const saved = (await put(employee)).body as { floor: FloorState };
    expect(read(saved).guests).toBe(7);
    expect(read(saved).appliedBenefit ?? null).toBeNull();
    expect(saved.floor.promotions).toEqual([]);

    const byManager = (await put(manager)).body as { floor: FloorState };
    expect(read(byManager).appliedBenefit?.percent).toBe(99);
  });

  it('el cajero no recibe cifras que delaten el efectivo esperado; el dueño sí', async () => {
    setRole('cashier');
    const cash = await openCash(employee);
    await pay(employee, cash, 0).expect(201);
    const state = async (token: string) =>
      (
        await request(app.getHttpServer())
          .get(`${BRANCH}/cash`)
          .set('Authorization', `Bearer ${token}`)
          .expect(200)
      ).body;
    const hidden = {
      netSalesCents: null,
      tipsCents: null,
      cashTipsCents: null,
      cashPaymentsCents: null,
      expectedCashCents: null,
    };
    const seen = await state(employee);
    expect(seen.openSessions[0].totals).toMatchObject(hidden);
    expect(seen.payments.some((p: { cashSessionId: string }) => p.cashSessionId === cash)).toBe(false);
    const moved = await post(employee, `/cash/sessions/${cash}/movements`, {
      type: 'retiro',
      amountCents: 100,
      reason: 'Hielo',
    }).expect(201);
    expect(moved.body.session.totals).toMatchObject(hidden);

    const full = await state(owner);
    expect(full.openSessions[0].totals.netSalesCents).toBe(subtotal());
    expect(full.payments.some((p: { cashSessionId: string }) => p.cashSessionId === cash)).toBe(true);

    const closed = await post(employee, `/cash/sessions/${cash}/close`, {
      declaredCashCents: 100000 + subtotal() - 100,
    }).expect(201);
    expect(closed.body.session.differenceCents).toBe(0);
    expect(closed.body.session.totals.netSalesCents).toBe(subtotal());
  });

  it('un pago parcial sigue visible para que el cajero cobre el resto', async () => {
    setRole('cashier');
    const cash = await openCash(employee);
    await post(employee, `/orders/${ORDER_ID}/payments`, {
      cashSessionId: cash,
      payments: [{ method: 'efectivo', amountAppliedCents: 1000 }],
    }).expect(201);
    const res = await request(app.getHttpServer())
      .get(`${BRANCH}/cash`)
      .set('Authorization', `Bearer ${employee}`)
      .expect(200);
    expect(res.body.payments).toEqual(
      expect.arrayContaining([expect.objectContaining({ orderId: ORDER_ID, amountAppliedCents: 1000 })]),
    );
  });

  it('una cortesía pide PIN en caja y el mesero no puede dejarla puesta en la mesa', async () => {
    const floor = store.getRawDatabase().floorsByBranch['branch-brisa-centro']!;
    // Guardada antes de existir la marca: también debe pedir gerente
    floor.promotions = [
      { id: 'promo-cumpleanero', label: 'Cortesía', description: '', fixedCents: 10000 },
    ];
    const sent = structuredClone(floor);
    const table = sent.tables.find((t) => t.status === 'ocupada')!;
    table.appliedBenefit = { type: 'promocion', label: 'Cortesía', fixedCents: 10000 };
    table.discountCents = 10000;
    await request(app.getHttpServer())
      .put(`${BRANCH}/floor`)
      .set('Authorization', `Bearer ${employee}`)
      .send({ floor: sent })
      .expect(200);
    const saved = store.getRawDatabase().floorsByBranch['branch-brisa-centro']!;
    expect(saved.tables.find((t) => t.id === table.id)!.discountCents).toBe(0);

    setRole('cashier');
    const cash = await openCash(employee);
    await setPin('roberto@brisadelpuerto.mx', MANAGER_PIN).expect(200);
    await pay(employee, cash, 10000).expect(403);
    await pay(employee, cash, 10000, { managerPin: MANAGER_PIN }).expect(201);
  });
});
