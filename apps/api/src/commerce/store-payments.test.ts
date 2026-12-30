import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { StorePaymentsService } from './store-payments.service';

const ORG = 'org-brisa';
const BRANCH = 'branch-brisa-centro';
const STORE = '/api/v1/public/storefront/brisa-del-puerto';
const SELLER = 9001;
const DAY = 86_400_000;

type Json = Record<string, any>;

describe('Pago con Mercado Pago en la tienda del restaurante', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let platform: string;
  let payments: Record<string, Json>;
  let preferences: Json[];
  let refunds: Map<string, Json>;
  let tokenRequests: Json[];
  let sellerTokens: Set<string>;
  let refuseRefunds: boolean;
  let loseRefundReply: boolean;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const service = () => app.get(StorePaymentsService);
  const call = (method: 'get' | 'post' | 'patch', path: string, token = owner) =>
    api[method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Origin', 'https://app.ejemplo.mx');
  const login = async (email: string) =>
    (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
  const gateways = (body: Json) => call('patch', '/platform/payment-gateways', platform).send(body);
  const cart = {
    fulfillment: 'domicilio',
    zipCode: '82000',
    address: 'Av. Olas Altas 120',
    customerName: 'Camila Tirado',
    customerPhone: '6695550199',
    items: [{ productId: 'prod-california', quantity: 1 }],
  };
  const pay = (body: Json = {}, key?: string) => {
    const req = api
      .post(`${STORE}/pay`)
      .set('Origin', 'https://app.ejemplo.mx')
      .set('Host', 'api.ejemplo.mx');
    if (key) req.set('idempotency-key', key);
    return req.send({ ...cart, ...body });
  };
  const connect = async () => {
    const { url } = (await call('post', '/store-payments/connect').expect(201)).body;
    const state = new URL(url).searchParams.get('state');
    return call('post', '/store-payments/complete').send({ code: 'codigo', state });
  };
  const start = async (body: Json = {}) => {
    const { payment } = (await pay(body).expect(201)).body;
    const reference = preferences.at(-1)!.external_reference as string;
    return { ...payment, reference, amount: preferences.at(-1)!.items[0].unit_price as number };
  };
  const charge = (id: string, reference: string, amount: number, extra: Json = {}) => {
    payments[id] = {
      id: Number(id),
      status: 'approved',
      external_reference: reference,
      currency_id: 'MXN',
      transaction_amount: amount,
      transaction_amount_refunded: 0,
      collector_id: SELLER,
      date_approved: new Date().toISOString(),
      live_mode: true,
      ...extra,
    };
  };
  const notify = (reference: string, id: string) =>
    api
      .post(`/api/v1/webhooks/mercadopago-tienda/${reference}?data.id=${id}&type=payment`)
      .send({ type: 'payment', data: { id } });
  const orders = () => db().ordersByBranch[BRANCH]!;
  const storeOrders = () => orders().filter((o) => o.waiterName === 'Tienda en línea');
  const record = (reference: string) => db().storePayments![reference]!;
  const paidOrder = async () => {
    const started = await start();
    charge('71', started.reference, started.amount);
    await notify(started.reference, '71').expect(200);
    return { ...started, order: storeOrders()[0]! };
  };
  const refund = (orderId: string, amountCents: number, key: string) =>
    call('post', `/branches/${BRANCH}/orders/${orderId}/refunds`)
      .set('idempotency-key', key)
      .send({
        cashSessionId: db().cashSessionsByBranch[BRANCH]!.find((s) => s.status === 'abierta')!.id,
        method: 'efectivo',
        amountCents,
        reason: 'Cliente canceló',
      });

  beforeEach(async () => {
    payments = {};
    preferences = [];
    refunds = new Map();
    tokenRequests = [];
    sellerTokens = new Set();
    refuseRefunds = false;
    loseRefundReply = false;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
      const url = new URL(input);
      const headers = init.headers as Record<string, string>;
      const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      const body = init.body ? (JSON.parse(String(init.body)) as Json) : {};
      if (url.pathname === '/oauth/token') {
        tokenRequests.push(body);
        if (body.client_secret !== 'secreto-app') return ok({}, 400);
        const token = `APP_USR-vendedor-${tokenRequests.length}`;
        sellerTokens.add(token);
        return ok({
          access_token: token,
          refresh_token: `TG-${tokenRequests.length}`,
          expires_in: 15_552_000,
          user_id: SELLER,
          live_mode: true,
        });
      }
      const token = headers.Authorization?.replace('Bearer ', '') ?? '';
      if (!sellerTokens.has(token)) return ok({}, 401);
      if (url.pathname === '/users/me') return ok({ id: SELLER, site_id: 'MLM', nickname: 'BRISA' });
      if (url.pathname === '/checkout/preferences') {
        preferences.push(body);
        return ok({ id: 'pref', init_point: 'https://www.mercadopago.com.mx/checkout/v1/redirect' }, 201);
      }
      const [, , , id, action] = url.pathname.split('/');
      if (id === 'search') {
        const reference = url.searchParams.get('external_reference');
        return ok({
          results: Object.values(payments).filter((p) => p.external_reference === reference),
        });
      }
      const payment = payments[id!];
      if (!payment) return ok({}, 404);
      if (action !== 'refunds') return ok(payment);
      if (refuseRefunds) return ok({}, 400);
      const key = headers['X-Idempotency-Key']!;
      if (!refunds.has(key)) {
        refunds.set(key, { id, amount: body.amount ?? payment.transaction_amount });
        payment.transaction_amount_refunded += body.amount ?? payment.transaction_amount;
        if (payment.transaction_amount_refunded >= payment.transaction_amount) {
          payment.status = 'refunded';
        }
      }
      if (loseRefundReply) {
        loseRefundReply = false;
        throw new TypeError('sin red');
      }
      return ok({ id: 1, status: 'approved' }, 201);
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = await login('ana@brisadelpuerto.mx');
    const step1 = await api
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorteAdmin2026!' })
      .expect(201);
    platform = (
      await api
        .post('/api/v1/platform/auth/verify-mfa')
        .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
        .expect(201)
    ).body.platformToken;
    await gateways({
      storePaymentsMode: 'live',
      mercadoPagoAppId: '1234567890',
      mercadoPagoClientSecret: 'secreto-app',
    }).expect(200);
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('apagado no ofrece el pago ni deja conectar cuentas', async () => {
    await connect().then((res) => expect(res.status).toBe(201));
    expect((await api.get(STORE)).body.paymentMethods.mercadoPagoEnabled).toBe(true);
    await gateways({ storePaymentsMode: 'off' }).expect(200);
    expect((await api.get(STORE)).body.paymentMethods.mercadoPagoEnabled).toBe(false);
    await pay().expect(400);
    await call('post', '/store-payments/connect').expect(503);
    expect(preferences).toHaveLength(0);
  });

  it('no se activa sin los datos de la aplicación', async () => {
    db().globalPaymentConfig!.hasMercadoPagoClientSecret = false;
    await gateways({ storePaymentsMode: 'live' }).expect(400);
    await gateways({ mercadoPagoAppId: 'APP_USR-1' }).expect(400);
  });

  it('conecta la cuenta con permiso de un solo uso y nunca muestra las claves', async () => {
    const { url } = (await call('post', '/store-payments/connect').expect(201)).body;
    const query = new URL(url).searchParams;
    expect(query.get('redirect_uri')).toBe('https://app.ejemplo.mx/conectar-mercadopago');
    expect(query.get('client_id')).toBe('1234567890');
    const state = query.get('state');
    await call('post', '/store-payments/complete').send({ code: 'c', state: 'otro' }).expect(400);
    const done = await call('post', '/store-payments/complete')
      .send({ code: 'c', state })
      .expect(201);
    await call('post', '/store-payments/complete').send({ code: 'c', state }).expect(400);
    expect(done.body.storePayments).toMatchObject({
      active: true,
      connection: { sellerId: String(SELLER), accountName: 'BRISA', test: false },
    });
    const saved = JSON.stringify(db());
    for (const text of [JSON.stringify(done.body), saved]) {
      expect(text).not.toContain('APP_USR-vendedor');
      expect(text).not.toContain('TG-1');
      expect(text).not.toContain('secreto-app');
    }
  });

  it('solo el Dueño conecta y otra empresa no puede usar su permiso', async () => {
    const { url } = (await call('post', '/store-payments/connect').expect(201)).body;
    const state = new URL(url).searchParams.get('state');
    const other = db().memberships.find((m) => m.role === 'owner' && m.organizationId !== ORG)!;
    await call('post', '/store-payments/complete', await login(other.email))
      .send({ code: 'c', state })
      .expect(400);
    const staff = db().memberships.find((m) => m.role !== 'owner' && m.organizationId === ORG)!;
    await call('post', '/store-payments/connect', await login(staff.email)).expect(403);
    expect(tokenRequests).toHaveLength(0);
  });

  it('cobra el total del servidor con envío y sin comisión; el pedido espera al pago', async () => {
    await connect();
    const before = orders().length;
    const { reference, token } = await start({ totalServerCents: 1, amountCents: 1 });
    const quote = (await api.post(`${STORE}/quote`).send(cart)).body.quote;
    expect(quote.deliveryFeeCents).toBe(3500);
    const [pref] = preferences;
    expect(pref!.items[0].unit_price).toBe(quote.totalServerCents / 100);
    expect(pref).not.toHaveProperty('marketplace_fee');
    expect(pref!.notification_url).toContain(
      `https://api.ejemplo.mx/api/v1/webhooks/mercadopago-tienda/${reference}`,
    );
    expect(orders()).toHaveLength(before);

    charge('71', reference, quote.totalServerCents / 100);
    await notify(reference, '71').expect(200);
    await notify(reference, '71').expect(200);
    expect(storeOrders()).toHaveLength(1);
    const order = storeOrders()[0]!;
    expect(order).toMatchObject({
      paymentStatus: 'pagado',
      elaborationStatus: 'enviado',
      deliveryFeeCents: 3500,
    });
    const paid = db().paymentsByBranch[BRANCH]!.filter((p) => p.orderId === order.id);
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({
      amountAppliedCents: quote.totalServerCents,
      externalReference: 'MP:71',
    });
    expect(record(reference).input).toBeNull();
    const state = (await api.get(`/api/v1/public/storefront-payment/${token}`)).body.payment;
    expect(state).toMatchObject({ status: 'paid', trackingToken: token });
    expect((await api.get(`/api/v1/public/track/${token}`)).body.tracking.folio).toBe(order.folio);
  });

  it('con promoción cobra en Mercado Pago el total ya descontado y el pedido queda pagado', async () => {
    await connect();
    db().floorsByBranch[BRANCH]!.promotions = [
      { id: 'p1', label: 'Hoy -10%', description: '', percent: 10, onlineStore: true },
    ];
    const { reference } = await start();
    const quote = (await api.post(`${STORE}/quote`).send(cart)).body.quote;
    expect(quote.discountCents).toBeGreaterThan(0);
    expect(quote.totalServerCents).toBe(quote.subtotalServerCents - quote.discountCents + 3500);
    expect(preferences[0]!.items[0].unit_price).toBe(quote.totalServerCents / 100);
    charge('72', reference, quote.totalServerCents / 100);
    await notify(reference, '72').expect(200);
    expect(storeOrders()[0]).toMatchObject({
      paymentStatus: 'pagado',
      discountCents: quote.discountCents,
    });
  });

  it('al volver sin aviso también confirma, y aviso y regreso juntos crean un solo pedido', async () => {
    await connect();
    const { reference, token, amount } = await start();
    const state = () => api.get(`/api/v1/public/storefront-payment/${token}?payment_id=71`);
    expect((await state()).body.payment.status).toBe('pending');
    charge('71', reference, amount);
    await Promise.all([notify(reference, '71'), service().sweep(Date.now() + 5 * 60_000), state()]);
    expect(storeOrders()).toHaveLength(1);
  });

  it('no cree avisos falsos, pagos rechazados ni pagos de otra cuenta', async () => {
    await connect();
    const { reference, token, amount } = await start();
    await notify('tienda-inventada', '1').expect(200);
    await notify('constructor', '1').expect(200);
    await notify(reference, '999').expect(200);
    charge('80', reference, amount, { collector_id: 5 });
    await notify(reference, '80').expect(200);
    charge('81', 'tienda-de-otro', amount);
    await notify(reference, '81').expect(200);
    charge('82', reference, amount, { live_mode: false });
    await notify(reference, '82').expect(200);
    charge('83', reference, amount, { status: 'rejected' });
    await notify(reference, '83').expect(200);
    expect(storeOrders()).toHaveLength(0);
    expect((await api.get(`/api/v1/public/storefront-payment/${token}`)).body.payment).toMatchObject({
      status: 'pending',
      message: expect.stringContaining('rechazó'),
    });
    charge('84', reference, 1);
    await notify(reference, '84').expect(200);
    expect(record(reference).status).toBe('review');
    expect(storeOrders()).toHaveLength(0);
  });

  it('devuelve el dinero si el producto se agotó o la confirmación llega tarde', async () => {
    await connect();
    const first = await start();
    const second = await start();
    charge('71', first.reference, first.amount, {
      date_approved: new Date(Date.now() - DAY).toISOString(),
    });
    await notify(first.reference, '71').expect(200);
    expect(record(first.reference)).toMatchObject({ status: 'returned', input: null });

    db().productsByOrg[ORG]!.find((p) => p.id === 'prod-california')!.available = false;
    charge('72', second.reference, second.amount);
    refuseRefunds = true;
    await notify(second.reference, '72').expect(503);
    expect(record(second.reference).status).toBe('refund_due');
    refuseRefunds = false;
    await service().sweep();
    expect(record(second.reference).status).toBe('returned');
    expect(refunds.size).toBe(2);
    expect(storeOrders()).toHaveLength(0);
  });

  it('devuelve solo el segundo cobro si el cliente paga dos veces', async () => {
    await connect();
    const { reference, amount } = await paidOrder();
    charge('90', reference, amount);
    await notify(reference, '90').expect(200);
    expect([...refunds.values()]).toEqual([{ id: '90', amount }]);
    expect(record(reference)).toMatchObject({ status: 'paid', refundedCents: 0 });
    expect(storeOrders()).toHaveLength(1);
  });

  it('reembolsa primero en Mercado Pago y no devuelve dos veces al repetir', async () => {
    await connect();
    const { order, reference } = await paidOrder();
    refuseRefunds = true;
    await refund(order.id, 5000, 'r1').expect(409);
    expect(db().refundsByBranch[BRANCH] ?? []).toHaveLength(0);
    refuseRefunds = false;

    loseRefundReply = true;
    await refund(order.id, 5000, 'r1').expect(503);
    await refund(order.id, 5000, 'r1').expect(201);
    await refund(order.id, 5000, 'r1').expect(201);
    expect(payments['71']!.transaction_amount_refunded).toBe(50);
    // El aviso de esa misma devolución no la registra otra vez
    await notify(reference, '71').expect(200);
    const saved = () => db().refundsByBranch[BRANCH]!.filter((r) => r.orderId === order.id);
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({ method: 'transferencia', amountCents: 5000 });

    await refund(order.id, record(reference).amountCents, 'r2').expect(409);
    await refund(order.id, record(reference).amountCents - 5000, 'r3').expect(201);
    expect(record(reference).status).toBe('refunded');
    expect(storeOrders()[0]!.paymentStatus).toBe('reembolsado');
  });

  it('refleja en caja lo devuelto desde Mercado Pago', async () => {
    await connect();
    const { order, reference, amount } = await paidOrder();
    Object.assign(payments['71']!, { status: 'refunded', transaction_amount_refunded: amount });
    await notify(reference, '71').expect(200);
    await notify(reference, '71').expect(200);
    expect(db().refundsByBranch[BRANCH]!.filter((r) => r.orderId === order.id)).toHaveLength(1);
    expect(storeOrders()[0]!.paymentStatus).toBe('reembolsado');
  });

  it('renueva los permisos antes de vencer y avisa si el restaurante los retiró', async () => {
    await connect();
    const conn = db().storeMercadoPagoByOrg![ORG]!;
    conn.expiresAt = new Date(Date.now() + 10 * DAY).toISOString();
    await service().sweep();
    expect(tokenRequests[1]).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'TG-1' });
    expect(Date.parse(conn.expiresAt)).toBeGreaterThan(Date.now() + 170 * DAY);

    sellerTokens.clear();
    await pay().expect(503);
    expect(conn.needsReconnect).toBe(true);
    expect((await api.get(STORE)).body.paymentMethods.mercadoPagoEnabled).toBe(false);
    await connect();
    expect((await api.get(STORE)).body.paymentMethods.mercadoPagoEnabled).toBe(true);
  });

  it('no desconecta con pagos en curso y borra los permisos al desconectar', async () => {
    await connect();
    const { reference } = await start();
    await call('post', '/store-payments/disconnect').expect(409);
    await pay().expect(400);
    await service().sweep(Date.now() + 50 * 60_000);
    expect(record(reference).status).toBe('expired');
    await call('post', '/store-payments/disconnect').expect(201);
    expect(Object.keys(db().encryptedPaymentSecrets!).some((k) => k.startsWith('store:mp'))).toBe(
      false,
    );
    await service().sweep(Date.now() + 8 * DAY);
    expect(db().storePayments).toEqual({});
  });

  it('valida el carrito antes de cobrar y no duplica el pago por doble clic', async () => {
    await connect();
    await pay({ address: ' ' }).expect(400);
    await pay({ zipCode: '99999' }).expect(400);
    await pay({ fulfillment: 'mesa', tableNumber: 1 }).expect(400);
    await pay({ items: [{ productId: 'prod-california', quantity: 1.5 }] }).expect(400);
    expect(preferences).toHaveLength(0);
    const twice = await Promise.all([pay({}, 'clic'), pay({}, 'clic')]);
    expect(twice[0]!.body.payment.token).toBe(twice[1]!.body.payment.token);
    expect(preferences).toHaveLength(1);
  });

  it('en modo de prueba lo dice en la tienda y en la comanda', async () => {
    await gateways({ storePaymentsMode: 'test' }).expect(200);
    await connect();
    expect(tokenRequests[0]).toMatchObject({ test_token: true });
    expect((await api.get(STORE)).body.paymentMethods.mercadoPagoTest).toBe(true);
    const { order } = await paidOrder();
    expect(order.items[0]!.note).toContain('NO PREPARAR');
    // Al pasar a cobros reales, la cuenta de prueba deja de servir
    await gateways({ storePaymentsMode: 'live' }).expect(200);
    expect((await api.get(STORE)).body.paymentMethods.mercadoPagoEnabled).toBe(false);
  });

  it('el pedido que se paga al recibir también incluye el envío en la cuenta', async () => {
    const res = await api.post(`${STORE}/checkout`).send(cart).expect(201);
    const { ticket } = (
      await call('get', `/branches/${BRANCH}/orders/${res.body.order.id}/ticket`).expect(200)
    ).body;
    expect(ticket).toMatchObject({
      deliveryFeeCents: 3500,
      discountCents: 0,
      balanceDueCents: res.body.quote.totalServerCents,
    });
  });
});
