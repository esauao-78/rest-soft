import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  addDays,
  daysFromBirthday,
  isBirthday,
  type CouponCheck,
  type CustomerRecord,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { localDate } from '../finance/bank-ledger';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;

describe('Cupones y cumpleaños en Caja', () => {
  let app: INestApplication;
  let store: TenantStoreService;
  let token: string;
  let sessionId: string;
  let drinkId: string;
  let dishId: string;

  const login = async (email: string) =>
    (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email })).body
      .token as string;
  const send = (method: 'get' | 'post' | 'put', path: string, body?: object, as = token) => {
    const req = request(app.getHttpServer())
      [method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${as}`);
    return body ? req.send(body) : req;
  };
  const product = async (name: string, basePriceCents: number) =>
    (await send('post', '/catalog/products', { name, basePriceCents }).expect(201)).body
      .product.id as string;
  const order = async (...lines: Array<[string, number]>) =>
    (
      await send('post', '/orders', {
        channel: 'mostrador',
        items: lines.map(([productId, quantity]) => ({ productId, quantity })),
        sendRound: true,
      }).expect(201)
    ).body.order as PersistedOrder;
  const customer = async (name: string, birthday?: string) =>
    (
      await send('post', '/crm/customers', { name, phone: `66955${name.length}0011`, birthday }).expect(
        201,
      )
    ).body.customer as CustomerRecord;
  const saveCoupons = (...coupons: object[]) => send('put', '/benefits', { coupons });
  const pay = (o: PersistedOrder, amountCents: number, extra: object) =>
    send('post', `/orders/${o.id}/payments`, {
      cashSessionId: sessionId,
      payments: amountCents > 0 ? [{ method: 'efectivo', amountAppliedCents: amountCents }] : [],
      ...extra,
    });
  const today = () => localDate(new Date().toISOString(), 'America/Mazatlan');

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    store = app.get(TenantStoreService);
    token = await login('ana@brisadelpuerto.mx');
    const db = store.getRawDatabase();
    const open = (db.cashSessionsByBranch[BRANCH_ID] ?? []).find((s) => s.status === 'abierta');
    sessionId =
      open?.id ??
      (
        await send('post', '/cash/sessions', {
          registerId: 'reg-brisa-centro-1',
          openingFloatCents: 0,
        }).expect(201)
      ).body.session.id;
    drinkId = await product('Limonada', 4_000);
    dishId = await product('Aguachile', 18_000);
  });
  afterEach(async () => {
    await app.close();
  });

  it('descuenta una sola pieza del producto gratis y calcula el importe en el servidor', async () => {
    await saveCoupons({ code: 'bebida', freeItem: 'product', freeProductIds: [drinkId] }).expect(200);
    const account = await order([drinkId, 2], [dishId, 1]);
    // Aunque el navegador mande otro descuento, vale el del cupón
    const res = await pay(account, 22_000, { couponCode: 'BEBIDA', discountCents: 20_000 }).expect(201);
    expect(res.body.paymentStatus).toBe('pagado');
    const saved = store.getRawDatabase().ordersByBranch[BRANCH_ID]!.find((o) => o.id === account.id)!;
    expect(saved.discountCents).toBe(4_000);
    expect(saved.coupon?.code).toBe('BEBIDA');
  });

  it('avisa si el producto gratis no está en la cuenta o el código no existe', async () => {
    await saveCoupons({ code: 'BEBIDA', freeItem: 'product', freeProductIds: [drinkId] }).expect(200);
    const account = await order([dishId, 1]);
    const res = await pay(account, 14_000, { couponCode: 'BEBIDA' }).expect(400);
    expect(res.body.message).toContain('Limonada');
    await pay(account, 18_000, { couponCode: 'NOEXISTE' }).expect(404);
  });

  it('platillo del cumpleañero: solo en su día, con tope, a elegir y una vez al año', async () => {
    await saveCoupons({
      code: 'CUMPLE',
      label: 'Platillo del cumpleañero',
      freeItem: 'dish',
      birthdayOnly: true,
      maxDiscountCents: 15_000,
    }).expect(200);
    const celebrating = await customer('Lucía', today().slice(5));
    const other = await customer('Jorge Tirado', addDays(today(), 40).slice(5));
    const unknown = await customer('Sin fecha');
    const account = await order([drinkId, 1], [dishId, 1]);

    const list = async (customerId: string) =>
      (await send('get', `/orders/${account.id}/coupons?customerId=${customerId}`).expect(200)).body
        .coupons as CouponCheck[];
    expect(await list(other.id)).toEqual([]);
    const [offered] = await list(celebrating.id);
    expect(offered).toMatchObject({ code: 'CUMPLE', discountCents: 15_000, reason: null });
    expect(offered!.choices.map((c) => c.name)).toEqual(['Aguachile', 'Limonada']);

    await pay(account, 7_000, { couponCode: 'CUMPLE' }).expect(400);
    await pay(account, 7_000, { couponCode: 'CUMPLE', customerId: other.id }).expect(400);
    await pay(account, 7_000, { couponCode: 'CUMPLE', customerId: unknown.id }).expect(400);
    const drinkLine = offered!.choices[1]!.lineId;
    await pay(account, 18_000, {
      couponCode: 'CUMPLE',
      customerId: celebrating.id,
      couponLineId: drinkLine,
    }).expect(201);

    const second = await order([dishId, 1]);
    const again = await pay(second, 3_000, {
      couponCode: 'CUMPLE',
      customerId: celebrating.id,
    }).expect(400);
    expect(again.body.message).toContain('ya usó');
  });

  it('un premio por puntos se cobra una vez y solo a su dueño', async () => {
    const owner = await customer('Dueña');
    const other = await customer('Otra persona');
    await send('post', '/crm/loyalty/events', {
      customerId: owner.id,
      type: 'acumulacion',
      points: 100,
      reference: 'Prueba',
      eventKey: 'puntos-1',
    }).expect(201);
    await request(app.getHttpServer())
      .patch(`${BRANCH}/crm/loyalty/config`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        rewards: [
          { id: 'r1', name: 'Limonada gratis', pointsCost: 50, rewardType: 'producto_gratis', productId: drinkId, discountCents: 0, active: true },
        ],
      })
      .expect(200);
    const { couponCode } = (
      await send('post', '/crm/loyalty/redeem', { customerId: owner.id, rewardId: 'r1' }).expect(201)
    ).body;
    const account = await order([drinkId, 1], [dishId, 1]);
    await pay(account, 18_000, { couponCode, customerId: other.id }).expect(400);
    await pay(account, 18_000, { couponCode, customerId: owner.id }).expect(201);
    const second = await order([drinkId, 1], [dishId, 1]);
    await pay(second, 18_000, { couponCode, customerId: owner.id }).expect(400);
  });

  it('canjea el premio al cobrar: descuenta los puntos solo si se cobra y suma los de la venta', async () => {
    const who = await customer('Renata');
    const other = await customer('Sin puntos');
    const patch = (body: object) =>
      request(app.getHttpServer())
        .patch(`${BRANCH}/crm/loyalty/config`)
        .set('Authorization', `Bearer ${token}`)
        .send(body)
        .expect(200);
    await patch({
      enabled: true,
      pesosPerPoint: 10,
      rewards: [
        { id: 'r1', name: 'Limonada gratis', pointsCost: 50, rewardType: 'producto_gratis', productId: drinkId, discountCents: 0, active: true },
        { id: 'r2', name: '$500 de descuento', pointsCost: 900, rewardType: 'descuento_fijo', productId: null, discountCents: 50_000, active: true },
      ],
    });
    await send('post', '/crm/loyalty/events', {
      customerId: who.id,
      type: 'acumulacion',
      points: 60,
      reference: 'Prueba',
      eventKey: 'puntos-canje',
    }).expect(201);
    const balance = () =>
      Object.values(store.getRawDatabase().customersByOrg)
        .flat()
        .find((c) => c.id === who.id)!.pointsBalance;

    const account = await order([drinkId, 1], [dishId, 1]);
    const offers = (await send('get', `/orders/${account.id}/coupons?customerId=${who.id}`).expect(200))
      .body.coupons as CouponCheck[];
    // Solo el que le alcanza
    expect(offers.map((c) => [c.code, c.pointsCost, c.reason])).toEqual([['CANJE-R1', 50, null]]);

    const couponCode = 'CANJE-R1';
    await pay(account, 18_000, { couponCode, customerId: other.id }).expect(400);
    await pay(account, 99_000, { couponCode, customerId: who.id }).expect(409);
    expect(balance()).toBe(60);
    await pay(account, 18_000, { couponCode, customerId: who.id }).expect(201);
    expect(balance()).toBe(60 - 50 + 18);

    const paid = store.getRawDatabase().ordersByBranch[BRANCH_ID]!.find((o) => o.id === account.id)!;
    expect(paid.coupon?.code).toMatch(/^PREMIO-50PTS-/);
    // Ya no le alcanza y el premio usado no se vuelve a ofrecer
    const second = await order([drinkId, 1], [dishId, 1]);
    await pay(second, 18_000, { couponCode, customerId: who.id }).expect(400);
    const again = await send('get', `/orders/${second.id}/coupons?customerId=${who.id}`).expect(200);
    expect(again.body.coupons).toEqual([]);
  });

  it('el cajero usa cupones sin PIN, salvo los que lo piden, y no puede crearlos', async () => {
    await saveCoupons(
      { code: 'LIBRE', percent: 10 },
      { code: 'CONPIN', percent: 50, requiresManager: true },
    ).expect(200);
    const db = store.getRawDatabase();
    const carlos = db.users.find((u) => u.email === 'carlos@brisadelpuerto.mx')!;
    db.memberships.find((m) => m.userId === carlos.id)!.role = 'cashier';
    const cashier = await login('carlos@brisadelpuerto.mx');
    await send('put', '/benefits', { coupons: [] }, cashier).expect(403);
    const account = await order([dishId, 1]);
    const body = (couponCode: string, amountAppliedCents: number) => ({
      cashSessionId: sessionId,
      payments: [{ method: 'efectivo', amountAppliedCents }],
      couponCode,
    });
    await send('post', `/orders/${account.id}/payments`, body('CONPIN', 9_000), cashier).expect(403);
    await send('post', `/orders/${account.id}/payments`, body('LIBRE', 16_200), cashier).expect(201);
  });

  it('se puede aplicar antes de cobrar y quitarlo lo libera', async () => {
    await saveCoupons({ code: 'UNAVEZ', fixedCents: 5_000, oncePerCustomer: true }).expect(200);
    const who = await customer('Lucía');
    const first = await order([dishId, 1]);
    const applied = (
      await send('post', `/orders/${first.id}/discount`, {
        expectedVersion: first.version,
        discountCents: 0,
        couponCode: 'UNAVEZ',
        customerId: who.id,
      }).expect(201)
    ).body.order as PersistedOrder;
    expect(applied.discountCents).toBe(5_000);
    const second = await order([dishId, 1]);
    await pay(second, 13_000, { couponCode: 'UNAVEZ', customerId: who.id }).expect(400);
    await send('post', `/orders/${first.id}/discount`, {
      expectedVersion: applied.version,
      discountCents: 0,
    }).expect(201);
    await pay(second, 13_000, { couponCode: 'UNAVEZ', customerId: who.id }).expect(201);
  });

  it('Mi Club no revela datos de otros clientes', async () => {
    const slug = store.getRawDatabase().storefrontByBranch[BRANCH_ID]!.slug;
    const club = (query = '') =>
      request(app.getHttpServer()).get(`/api/v1/public/club/${slug}${query}`).expect(200);
    expect((await club()).body.demoHintPhone).toBeUndefined();
    expect((await club('?phone=0')).body.member).toBeNull();
  });
});

describe('Fechas de cumpleaños', () => {
  it('valida el día y mide la distancia aun cruzando el año', () => {
    expect(isBirthday('02-29')).toBe(true);
    expect(isBirthday('02-30')).toBe(false);
    expect(isBirthday('13-01')).toBe(false);
    expect(daysFromBirthday('01-02', '2026-12-30')).toBe(3);
    expect(daysFromBirthday('12-31', '2027-01-01')).toBe(1);
    expect(daysFromBirthday('02-29', '2027-02-28')).toBe(0);
  });
});
