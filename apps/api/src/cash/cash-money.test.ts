import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  calculatePersistedOrderTotalCents,
  type DiningTable,
  type FloorState,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const TABLE_1 = 'brisa-centro-mesa-1';
const TABLE_2 = 'brisa-centro-mesa-2';
const SODA = 3500;

describe('Dinero en caja: cobros, descuentos, propinas y mesas', () => {
  let app: INestApplication;
  let store: TenantStoreService;
  let token: string;
  let cash: string;
  let lineSeq = 0;

  const db = () => store.getRawDatabase();
  const send = (method: 'post' | 'put' | 'get', path: string, body?: object, key?: string) => {
    const req = request(app.getHttpServer())
      [method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`);
    if (key) req.set('Idempotency-Key', key);
    return body ? req.send(body) : req;
  };
  const newOrder = async (quantity = 1, tableId: string | null = TABLE_1) =>
    (
      await send('post', '/orders', {
        channel: tableId ? 'mesa' : 'mostrador',
        tableId,
        guests: 2,
        items: [{ productId: 'prod-refresco', quantity }],
        sendRound: true,
      }).expect(201)
    ).body.order as PersistedOrder;
  const stored = (id: string) => db().ordersByBranch[BRANCH_ID]!.find((o) => o.id === id)!;
  const tableOrders = (tableId = TABLE_1) =>
    db().ordersByBranch[BRANCH_ID]!.filter((o) => o.tableId === tableId);
  const table = (id = TABLE_1) =>
    db().floorsByBranch[BRANCH_ID]!.tables.find((t) => t.id === id)!;
  const cashLine = (amountAppliedCents: number, tipCents = 0) => ({
    method: 'efectivo',
    amountAppliedCents,
    tipCents,
  });
  const pay = (id: string, payments: object[], extra: object = {}, key?: string) =>
    send('post', `/orders/${id}/payments`, { cashSessionId: cash, payments, ...extra }, key);
  const refund = (id: string, amountCents: number) =>
    send('post', `/orders/${id}/refunds`, {
      cashSessionId: cash,
      method: 'efectivo',
      amountCents,
      reason: 'Prueba de reembolso',
    });
  const getFloor = async () => (await send('get', '/floor').expect(200)).body.floor as FloorState;
  const saveFloor = (floor: FloorState, patch: Partial<DiningTable> = {}, id = TABLE_1) =>
    send('put', '/floor', {
      floor: {
        ...floor,
        tables: floor.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      },
    }).expect(200);
  const soda = (over: object = {}) => ({
    id: `linea-${++lineSeq}`,
    productId: 'prod-refresco',
    name: 'Refresco',
    unitPriceCents: SODA,
    quantity: 1,
    note: '',
    isDraft: true,
    ...over,
  });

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
    cash = (
      await send('post', '/cash/sessions', {
        registerId: 'reg-brisa-centro-1',
        openingFloatCents: 100000,
      }).expect(201)
    ).body.session.id;
  });

  afterEach(async () => {
    await app.close();
  });

  it('un reembolso total cierra la cuenta y no permite volver a cobrarla', async () => {
    const order = await newOrder();
    await pay(order.id, [cashLine(SODA)]).expect(201);
    const res = await refund(order.id, SODA).expect(201);
    expect(res.body.ticket.paymentStatus).toBe('reembolsado');
    expect(res.body.ticket.balanceDueCents).toBe(0);
    await pay(order.id, [cashLine(SODA)]).expect(409);
  });

  it('un reembolso parcial deja la cuenta pagada y sin saldo', async () => {
    const order = await newOrder(2);
    await pay(order.id, [cashLine(SODA * 2)]).expect(201);
    const res = await refund(order.id, 1000).expect(201);
    expect(res.body.ticket.paymentStatus).toBe('pagado');
    expect(res.body.ticket.balanceDueCents).toBe(0);
    await pay(order.id, [cashLine(1000)]).expect(409);
  });

  it('la propina en efectivo cuenta en el arqueo y sale al registrarla como retiro', async () => {
    const order = await newOrder();
    await pay(order.id, [cashLine(SODA, 1000)]).expect(201);
    await send('post', `/cash/sessions/${cash}/movements`, {
      type: 'retiro',
      amountCents: 400,
      reason: 'Propinas entregadas',
    }).expect(201);
    const closed = await send('post', `/cash/sessions/${cash}/close`, {
      declaredCashCents: 100000 + SODA + 1000 - 400,
    }).expect(201);
    expect(closed.body.session.differenceCents).toBe(0);
    expect(closed.body.session.totals.cashTipsCents).toBe(1000);
    expect(closed.body.session.totals.netSalesCents).toBe(SODA);
  });

  it('rechaza cobrar un saldo viejo y repetir la petición no cobra dos veces', async () => {
    const order = await newOrder(2);
    await pay(order.id, [cashLine(SODA)], { expectedBalanceCents: SODA }).expect(409);
    const body = { expectedBalanceCents: SODA * 2 };
    const first = await pay(order.id, [cashLine(SODA)], body, 'k1').expect(201);
    const again = await pay(order.id, [cashLine(SODA)], body, 'k1').expect(201);
    expect(again.body.createdPayments[0].id).toBe(first.body.createdPayments[0].id);
    await pay(order.id, [cashLine(500)], body, 'k1').expect(409);
    expect(db().paymentsByBranch[BRANCH_ID]!.filter((p) => p.orderId === order.id)).toHaveLength(1);
  });

  it('una cortesía del 100% se cierra sin pago y libera la mesa', async () => {
    const order = await newOrder();
    await pay(order.id, []).expect(400);
    const res = await pay(order.id, [], { discountCents: SODA }).expect(201);
    expect(res.body.paymentStatus).toBe('pagado');
    expect(table().status).toBe('libre');
    expect(table().orderItems).toHaveLength(0);
  });

  it('respeta en caja la promoción 2x1 aplicada en la mesa y suma el descuento extra', async () => {
    db().floorsByBranch[BRANCH_ID]!.promotions = [
      { id: 'p2x1', label: '2x1', description: '', buyQty: 2, payQty: 1 },
    ];
    const order = await newOrder(2);
    await saveFloor(await getFloor(), {
      appliedBenefit: { type: 'promocion', label: '2x1', buyQty: 2, payQty: 1 },
    });
    expect(calculatePersistedOrderTotalCents(stored(order.id))).toBe(SODA);
    await pay(order.id, [cashLine(SODA * 2)]).expect(409);
    await pay(order.id, [cashLine(SODA - 500)], { discountCents: SODA + 500 }).expect(201);
    expect(stored(order.id).paymentStatus).toBe('pagado');
    expect(stored(order.id).discountCents).toBe(SODA + 500);
  });

  it('no acepta un descuento mayor al saldo después de un pago parcial', async () => {
    const order = await newOrder(2);
    await pay(order.id, [cashLine(SODA)]).expect(201);
    await pay(order.id, [], { discountCents: SODA + 100 }).expect(400);
    expect(stored(order.id).discountCents).toBe(0);
  });

  it('una pantalla vieja no revive la cuenta cobrada y los nuevos clientes abren otra', async () => {
    const order = await newOrder();
    const stale = await getFloor();
    await pay(order.id, [cashLine(SODA)]).expect(201);
    await saveFloor(stale);
    expect(tableOrders()).toHaveLength(1);
    expect(table().status).toBe('libre');

    await saveFloor(await getFloor(), {
      status: 'ocupada',
      guests: 2,
      orderItems: [soda()],
    });
    const open = tableOrders().filter((o) => o.paymentStatus === 'pendiente');
    expect(open).toHaveLength(1);
    expect(open[0]!.id).not.toBe(order.id);
    expect(stored(order.id).items).toHaveLength(1);
  });

  it('una cuenta entregada sin pagar no se duplica al guardar el salón', async () => {
    const order = await newOrder();
    stored(order.id).elaborationStatus = 'entregado';
    await saveFloor(await getFloor());
    expect(tableOrders()).toHaveLength(1);
  });

  it('cobra un platillo repetido después de enviar y respeta quitarlo antes de enviarlo', async () => {
    const order = await newOrder();
    const again = soda();
    await saveFloor(await getFloor(), { orderItems: [...table().orderItems, again] });
    expect(calculatePersistedOrderTotalCents(stored(order.id))).toBe(SODA * 2);
    await saveFloor(await getFloor(), {
      orderItems: table().orderItems.filter((i) => i.id !== again.id),
    });
    expect(calculatePersistedOrderTotalCents(stored(order.id))).toBe(SODA);
  });

  it('subir la cantidad de un platillo ya enviado se cobra una sola vez', async () => {
    const order = await newOrder();
    const total = () => calculatePersistedOrderTotalCents(stored(order.id));
    const setQty = async (quantity: number) =>
      saveFloor(await getFloor(), {
        orderItems: table().orderItems.map((i, idx) => (idx === 0 ? { ...i, quantity } : i)),
      });
    await setQty(3);
    await setQty(3);
    expect(total()).toBe(SODA * 3);
    await setQty(1);
    expect(total()).toBe(SODA);
    await setQty(2);
    const stale = await getFloor();
    await send('post', `/orders/${order.id}/rounds`, {
      expectedVersion: stored(order.id).version,
      sendRound: true,
    }).expect(201);
    expect(total()).toBe(SODA * 2);
    await saveFloor(await getFloor());
    await saveFloor(stale);
    expect(total()).toBe(SODA * 2);
    expect(stored(order.id).items.every((i) => !i.isDraft)).toBe(true);
  });

  it('el servidor corrige precios y cantidades alterados desde el navegador', async () => {
    await saveFloor(await getFloor(), {
      status: 'ocupada',
      guests: 1,
      orderItems: [
        soda({ unitPriceCents: 1 }),
        soda({ quantity: -5 }),
        soda({ productId: 'no-existe', unitPriceCents: 1 }),
      ],
    });
    expect(tableOrders()).toHaveLength(1);
    expect(calculatePersistedOrderTotalCents(tableOrders()[0]!)).toBe(SODA);
    await saveFloor(await getFloor(), {
      orderItems: table().orderItems.map((i) => ({ ...i, unitPriceCents: 100 })),
    });
    expect(calculatePersistedOrderTotalCents(tableOrders()[0]!)).toBe(SODA);
  });

  it('no agrega productos a una cuenta ya cobrada', async () => {
    const order = await newOrder();
    await pay(order.id, [cashLine(SODA)]).expect(201);
    await send('post', `/orders/${order.id}/rounds`, {
      expectedVersion: stored(order.id).version,
      items: [{ productId: 'prod-refresco', quantity: 1 }],
      sendRound: true,
    }).expect(409);
  });

  it('unir mesas conserva pagos y descuentos', async () => {
    const source = await newOrder(2, TABLE_1);
    const target = await newOrder(2, TABLE_2);
    await pay(source.id, [cashLine(1000)], { discountCents: 500 }).expect(201);
    await send('post', `/orders/${source.id}/transfer`, {
      expectedVersion: stored(source.id).version,
      targetTableId: TABLE_2,
      mode: 'merge',
    }).expect(201);
    const open = [...tableOrders(TABLE_1), ...tableOrders(TABLE_2)].filter(
      (o) => o.elaborationStatus !== 'cancelado' && o.items.length > 0,
    );
    expect(open).toHaveLength(1);
    expect(open[0]!.id).toBe(target.id);
    expect(open[0]!.paymentStatus).toBe('parcial');
    const ticket = (await send('get', `/orders/${target.id}/ticket`).expect(200)).body.ticket;
    expect(ticket.balanceDueCents).toBe(SODA * 4 - 500 - 1000);
  });

  it('corrige cuentas viejas reembolsadas que seguían por cobrar, sin cambiar nada al repetir', async () => {
    const order = await newOrder();
    await pay(order.id, [cashLine(SODA)]).expect(201);
    await refund(order.id, SODA).expect(201);
    stored(order.id).paymentStatus = 'pendiente';
    const normalize = () =>
      (store as unknown as { normalizeStoredOrders(d: unknown): void }).normalizeStoredOrders(db());
    normalize();
    expect(stored(order.id).paymentStatus).toBe('reembolsado');
    const once = JSON.stringify(db().ordersByBranch);
    normalize();
    expect(JSON.stringify(db().ordersByBranch)).toBe(once);
  });

  it('el reembolso quita los puntos en proporción, sin repetir ni dejar saldo negativo', async () => {
    const org = 'org-brisa';
    db().loyaltyConfigByOrg[org] = {
      ...db().loyaltyConfigByOrg[org]!,
      enabled: true,
      pesosPerPoint: 1,
    };
    const customer = db().customersByOrg[org]![0]!;
    customer.pointsBalance = 0;
    const order = await newOrder(2);
    const total = SODA * 2;
    const paid = await pay(order.id, [cashLine(total)], { customerId: customer.id }).expect(201);
    const earned = total / 100;
    expect(paid.body.pointsEarned).toBe(earned);

    const half = await refund(order.id, SODA).expect(201);
    expect(half.body.pointsReversed).toBe(earned / 2);
    expect(customer.pointsBalance).toBe(earned / 2);

    // El cliente ya canjeó casi todo lo que le quedaba
    customer.pointsBalance = 3;
    const rest = await refund(order.id, SODA).expect(201);
    expect(rest.body.pointsReversed).toBe(3);
    expect(customer.pointsBalance).toBe(0);
    const reversals = db().loyaltyLedgerByOrg[org]!.filter(
      (e) => e.type === 'reversion_reembolso' && e.eventKey.includes(order.id),
    );
    expect(reversals.map((e) => e.pointsDelta)).toEqual([-3, -earned / 2]);
  });

  it('descartar un borrador no repite folios', async () => {
    const floor = await getFloor();
    await saveFloor(floor, { status: 'ocupada', guests: 2, orderItems: [soda()] });
    const draft = tableOrders().find((o) => o.elaborationStatus === 'borrador')!;
    const later = await newOrder(1, null);
    expect(later.folio).not.toBe(draft.folio);
    await saveFloor(await getFloor(), { orderItems: [] });
    expect(stored(draft.id)).toBeUndefined();
    await newOrder(1, null);
    const folios = db().ordersByBranch[BRANCH_ID]!.map((o) => o.folio);
    expect(new Set(folios).size).toBe(folios.length);
  });
});
