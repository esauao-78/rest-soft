import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  orderStage,
  type DeliveryDriverOption,
  type DriverCashSummary,
  type DriverRun,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { bestOrder, travelMinutes, travelPath } from './route-planner';

const BRANCH_ID = 'branch-brisa-centro';
const TOTAL = 3500 + 4000;
const ORIGIN = { lat: 23.2, lng: -106.42 };
const at = (step: number) => ({ lat: 23.2 + step / 100, lng: -106.42 });

describe('Orden de la ruta', () => {
  const line = (positions: number[]) =>
    positions.map((a) => positions.map((b) => Math.abs(a - b)));

  it('encuentra el recorrido más corto, con pocas y con muchas paradas', () => {
    expect(bestOrder([[0]])).toEqual([]);
    expect(bestOrder(line([0, 3, 1, 2]))).toEqual([2, 3, 1]);
    const many = Array.from({ length: 14 }, (_, i) => ((i * 5) % 14) + 1);
    expect(bestOrder(line([0, ...many])).map((i) => many[i - 1])).toEqual(
      [...many].sort((a, b) => a - b),
    );
  });

  it('usa el servidor de rutas propio y sin él estima en línea recta', async () => {
    expect(await travelPath([ORIGIN])).toBeNull();
    expect(await travelPath([ORIGIN, at(1)])).toMatchObject({ byStreets: false, km: 1.5 });

    vi.stubEnv('ROUTING_API_URL', 'http://rutas.local/');
    const ask = vi.fn(async (url: string) =>
      Response.json(
        url.includes('/table/')
          ? { code: 'Ok', durations: [[0, 120], [null, 0]] }
          : {
              code: 'Ok',
              routes: [
                {
                  distance: 2100,
                  duration: 300,
                  geometry: { coordinates: [[-106.42, 23.2], [-106.41, 23.21]] },
                },
              ],
            },
      ),
    );
    vi.stubGlobal('fetch', ask);
    expect(await travelPath([ORIGIN, at(1)])).toEqual({
      line: [[23.2, -106.42], [23.21, -106.41]],
      minutes: 5,
      km: 2.1,
      byStreets: true,
    });
    const minutes = await travelMinutes([ORIGIN, at(1)]);
    expect(minutes[0]![1]).toBe(2);
    expect(minutes[1]![0]).toBeGreaterThan(0);

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('sin red'))));
    expect((await travelPath([ORIGIN, at(2)]))?.byStreets).toBe(false);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

describe('App del repartidor, seguimiento y corte', () => {
  let app: INestApplication;
  let store: TenantStoreService;
  let owner: string;
  let driverToken: string;
  let driver: DeliveryDriverOption;

  const db = () => store.getRawDatabase();
  const login = async (email: string) =>
    (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email }).expect(201)).body
      .token as string;
  const call = (
    token: string,
    method: 'post' | 'patch' | 'get',
    path: string,
    body?: object,
    key?: string,
  ) => {
    const req = request(app.getHttpServer())
      [method](`/api/v1/branches/${BRANCH_ID}${path}`)
      .set('Authorization', `Bearer ${token}`);
    if (key) req.set('Idempotency-Key', key);
    return body ? req.send(body) : req;
  };
  const create = async (name: string, location?: object) =>
    (
      await call(owner, 'post', '/orders', {
        channel: 'domicilio',
        customer: {
          name,
          phone: '6691234567',
          addressParts: { street: 'Av. del Mar', number: '120', neighborhood: 'Centro' },
          location,
        },
        items: [{ productId: 'prod-refresco', quantity: 1 }],
        sendRound: true,
        delivery: { driverId: driver.id },
        deliveryFeeCents: 4000,
      }).expect(201)
    ).body.order as PersistedOrder;
  const dispatch = async (order: PersistedOrder) => {
    await call(owner, 'post', `/orders/${order.id}/stage`, { stage: 'listo' }).expect(201);
    await call(owner, 'post', `/orders/${order.id}/stage`, { stage: 'enviado' }).expect(201);
  };
  const run = async () => (await call(driverToken, 'get', '/driver/run').expect(200)).body as DriverRun;
  const names = (r: DriverRun) => r.stops.map((s) => s.customerName);
  const track = async (order: PersistedOrder) =>
    (await request(app.getHttpServer()).get(`/api/v1/public/track/${order.trackingToken}`).expect(200))
      .body.tracking;
  const deliver = (r: DriverRun, name: string, body: object = {}) =>
    call(
      driverToken,
      'post',
      `/logistics/trips/${r.stops.find((s) => s.customerName === name)!.tripId}/deliver`,
      body,
    );
  const pendingCash = async () =>
    (await call(owner, 'get', '/driver-cash').expect(200)).body.drivers as DriverCashSummary[];

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    store = app.get(TenantStoreService);
    owner = await login('ana@brisadelpuerto.mx');
    db().floorsByBranch[BRANCH_ID]!.promotions = [];
    const member = db().memberships.find((m) => m.userId === 'user-carlos')!;
    member.role = 'delivery';
    const listed = await call(owner, 'get', '/delivery-drivers').expect(200);
    driver = listed.body.drivers.find((d: DeliveryDriverOption) => d.id === member.userId);
    driverToken = await login(member.email);
    await call(owner, 'patch', '/logistics/policy', { origin: ORIGIN, prepMinutes: 30 }).expect(200);
  });
  afterEach(() => app.close());

  it('ordena las entregas, sigue al repartidor y avisa a cada cliente lo suyo', async () => {
    const far = await create('Lejos', at(3));
    const near = await create('Cerca', at(1));
    const lost = await create('Sin mapa');
    expect((await run()).upcoming).toHaveLength(3);
    for (const order of [far, lost, near]) await dispatch(order);

    let mine = await run();
    expect(names(mine)).toEqual(['Cerca', 'Lejos', 'Sin mapa']);
    expect(mine).toMatchObject({ isDriver: true, upcoming: [], origin: ORIGIN });
    expect(mine.stops[0]).toMatchObject({ dueCents: TOTAL, suggestedMethod: 'efectivo' });
    expect(mine.path!.line).toHaveLength(3);
    expect(JSON.stringify(mine)).not.toContain(near.trackingToken);

    expect((await track(near)).live).toMatchObject({ stopsAhead: 0, driver: null });
    await call(driverToken, 'post', '/driver/location', { lat: 0, lng: 0 }).expect(400);
    const sent = await call(driverToken, 'post', '/driver/location', at(0.5)).expect(201);
    expect(sent.body.active).toBe(3);
    const live = (await track(near)).live;
    expect(live).toMatchObject({ stopsAhead: 0, destination: at(1), driver: { lat: 23.205 } });
    expect(live.path.minutes).toBeGreaterThan(0);
    // Quien va después no ve dónde anda el repartidor
    expect((await track(far)).live).toMatchObject({ stopsAhead: 1, driver: null, path: null });

    const lostTrip = mine.stops[2]!.tripId;
    await call(driverToken, 'post', `/driver/trips/${lostTrip}/destination`, at(2)).expect(201);
    mine = await run();
    expect(names(mine)).toEqual(['Cerca', 'Sin mapa', 'Lejos']);
    expect(mine.stops[1]!.destination).toEqual({ ...at(2), approximate: true });
    // El punto que marcó el cliente manda
    const kept = await call(
      driverToken, 'post', `/driver/trips/${mine.stops[0]!.tripId}/destination`, at(5),
    ).expect(201);
    expect(kept.body.saved).toBe(false);

    const first = mine.stops[2]!.tripId;
    mine = (await call(driverToken, 'post', '/driver/route', { firstTripId: first }).expect(201)).body;
    expect(names(mine)).toEqual(['Lejos', 'Sin mapa', 'Cerca']);
    await call(driverToken, 'post', '/driver/route', { firstTripId: 'otro' }).expect(404);

    await deliver(mine, 'Lejos', { paymentMethod: 'cheque' }).expect(400);
    await deliver(mine, 'Lejos').expect(201);
    expect(await track(far)).toMatchObject({ stage: 'entregado', live: null });
    expect(names(await run())).toEqual(['Sin mapa', 'Cerca']);
    expect((await run()).deliveredToday).toBe(1);
  });

  it('no enseña los pedidos de todos al repartidor ni sus rutas a otros', async () => {
    await dispatch(await create('Cliente', at(1)));
    await call(driverToken, 'get', '/logistics/overview').expect(403);
    await call(driverToken, 'get', '/driver-cash').expect(403);
    const other = (await call(owner, 'get', '/driver/run').expect(200)).body as DriverRun;
    expect(other).toMatchObject({ isDriver: false, stops: [] });
    const { tripId } = (await run()).stops[0]!;
    await call(owner, 'post', `/driver/trips/${tripId}/destination`, at(2)).expect(404);
  });

  it('dice a qué hora estará listo y guarda el punto solo si la dirección no cambia', async () => {
    const order = await create('Cliente', at(1));
    expect(order.customer?.location).toEqual(at(1));
    const view = await track(order);
    expect(Date.parse(view.readyBy) - Date.parse(view.createdAt)).toBe(30 * 60_000);
    expect(view.live).toBeNull();
    const edit = async (version: number, street: string) =>
      (
        await call(owner, 'patch', `/orders/${order.id}/details`, {
          expectedVersion: version,
          customer: {
            name: 'Cliente',
            phone: '6690000000',
            addressParts: { street, number: '120', neighborhood: 'Centro' },
          },
        }).expect(200)
      ).body.order as PersistedOrder;
    const same = await edit(order.version, 'Av. del Mar');
    expect(same.customer?.location).toEqual(at(1));
    expect((await edit(same.version, 'Otra calle')).customer?.location).toBeUndefined();
  });

  it('el corte cobra los pedidos en caja una sola vez y registra la diferencia', async () => {
    const orders = [
      await create('Efectivo', at(1)),
      await create('Tarjeta', at(2)),
    ];
    await call(owner, 'patch', `/orders/${orders[1]!.id}/details`, {
      expectedVersion: orders[1]!.version,
      paymentPlan: [{ method: 'tarjeta_debito', amountCents: TOTAL }],
    }).expect(200);
    for (const order of orders) await dispatch(order);
    const mine = await run();
    await deliver(mine, 'Efectivo', { paymentMethod: 'efectivo' }).expect(201);
    await deliver(mine, 'Tarjeta').expect(201);
    expect((await run()).cash).toMatchObject({ cashCents: TOTAL });

    const [pending] = await pendingCash();
    expect(pending).toMatchObject({ driverUserId: driver.id, cashCents: TOTAL });
    expect(pending!.collections.map((c) => c.method).sort()).toEqual(['efectivo', 'tarjeta_debito']);

    const cashSessionId = (
      await call(owner, 'post', '/cash/sessions', {
        registerId: 'reg-brisa-centro-1',
        openingFloatCents: 100000,
      }).expect(201)
    ).body.session.id as string;
    const lines = pending!.collections.map(({ orderId, method, amountCents }) => ({
      orderId,
      method,
      amountCents,
    }));
    const cut = (extra: object, key = 'corte-1') =>
      call(
        owner,
        'post',
        '/driver-cash/cuts',
        {
          driverUserId: driver.id,
          cashSessionId,
          openingFundCents: 20000,
          declaredCashCents: TOTAL + 19000,
          orders: lines,
          ...extra,
        },
        key,
      );
    await cut({ cashSessionId: 'cerrada' }).expect(400);
    await cut({ declaredCashCents: undefined }).expect(400);
    await cut({ orders: lines.slice(1) }).expect(409);
    await cut({ orders: lines.map((l) => ({ ...l, amountCents: 1 })) }).expect(409);
    const paidOrders = () => db().ordersByBranch[BRANCH_ID]!.filter((o) => orders.some((x) => x.id === o.id));
    expect(paidOrders().every((o) => o.paymentStatus === 'pendiente')).toBe(true);

    const { settlement } = (await cut({}).expect(201)).body;
    expect(settlement).toMatchObject({
      cashCollectedCents: TOTAL,
      cardCollectedCents: TOTAL,
      expectedCashCents: TOTAL + 20000,
      differenceCents: -1000,
    });
    expect((await cut({}).expect(201)).body.settlement.id).toBe(settlement.id);
    expect(paidOrders().every((o) => o.paymentStatus === 'pagado')).toBe(true);
    expect(paidOrders().every((o) => orderStage(o) === 'entregado')).toBe(true);
    const payments = db().paymentsByBranch[BRANCH_ID]!.filter((p) => p.cashSessionId === cashSessionId);
    expect(payments).toHaveLength(2);
    expect(await pendingCash()).toEqual([]);
    await cut({}, 'corte-2').expect(409);
  });
});
