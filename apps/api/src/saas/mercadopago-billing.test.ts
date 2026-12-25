import 'reflect-metadata';
import * as crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { resolveOperationalProfile } from '@mesa-norte/contracts';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const SECRET = 'clave-de-avisos-de-prueba';
const TOKEN = 'APP_USR-1-1-abc-777';
const ORG = 'org-brisa';
const BRANCH = 'branch-brisa-centro';
const DAY = 86_400_000;

type Json = Record<string, any>;

describe('Suscripciones con Mercado Pago', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let platform: string;
  let subscriptions: Record<string, Json>;
  let charges: Record<string, Json>;
  let created: Json[];
  let updates: Array<{ id: string; body: Json }>;
  let offline: boolean;
  let rejection: string | null;

  const post = (path: string, body: object = {}, token = owner) =>
    api
      .post(`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Origin', 'https://app.ejemplo.mx')
      .send(body);
  const store = () => app.get(TenantStoreService).getRawDatabase();
  const sub = () => store().saasSubscriptionsByOrg[ORG]!;
  const plan = { planCode: 'premium_ia', branchCount: 2, payerEmail: 'pago@ejemplo.mx' };

  const notify = (topic: string, id: string, secret = SECRET) => {
    const ts = '1704908010';
    const v1 = crypto
      .createHmac('sha256', secret)
      .update(`id:${id};request-id:req-1;ts:${ts};`)
      .digest('hex');
    return api
      .post(`/api/v1/webhooks/mercadopago-saas?data.id=${id}&type=${topic}`)
      .set('x-signature', `ts=${ts},v1=${v1}`)
      .set('x-request-id', 'req-1')
      .send({ type: topic, data: { id } });
  };
  const charge = (id: string, status: string, extra: Json = {}) => {
    charges[id] = {
      id: Number(id),
      preapproval_id: sub().mercadoPago!.id,
      status: 'processed',
      currency_id: 'MXN',
      transaction_amount: String(sub().mercadoPago!.quote.totalWithIvaCents / 100),
      debit_date: new Date().toISOString(),
      payment: { id: 1, status },
      ...extra,
    };
    return notify('subscription_authorized_payment', id).expect(200);
  };
  const enable = (extra: Json = {}) =>
    api
      .patch('/api/v1/platform/payment-gateways')
      .set('Authorization', `Bearer ${platform}`)
      .send({
        mercadoPagoEnabled: true,
        mercadoPagoAccessToken: TOKEN,
        mercadoPagoWebhookSecret: SECRET,
        ...extra,
      })
      .expect(200);
  const subscribe = async () => {
    await post('/saas/mercadopago/checkout', plan).expect(201);
    const id = sub().mercadoPago!.id;
    subscriptions[id]!.status = 'authorized';
    await notify('subscription_preapproval', id).expect(200);
    return id;
  };

  beforeEach(async () => {
    subscriptions = {};
    charges = {};
    created = [];
    updates = [];
    offline = false;
    rejection = null;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
      if (offline) throw new TypeError('sin red');
      const url = new URL(input);
      const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      const [, resource, id] = url.pathname.split('/');
      if (resource === 'users') return ok({ id: 777, site_id: 'MLM', tags: ['test_user'] });
      if (resource === 'authorized_payments') {
        return id === 'search' ? ok({ results: Object.values(charges) }) : ok(charges[id!]);
      }
      const body = init.body ? (JSON.parse(String(init.body)) as Json) : {};
      if (rejection) return ok({ message: rejection, status: 400 }, 400);
      if (init.method === 'POST') {
        created.push(body);
        const newId = `pre${created.length}`;
        subscriptions[newId] = {
          id: newId,
          status: 'pending',
          external_reference: body.external_reference,
          init_point: `https://www.mercadopago.com.mx/subscriptions/checkout?preapproval_id=${newId}`,
        };
        return ok(subscriptions[newId], 201);
      }
      if (init.method === 'PUT') {
        updates.push({ id: id!, body });
        if (body.status) subscriptions[id!]!.status = body.status;
      }
      return ok(subscriptions[id!]);
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = (
      await api.post('/api/v1/auth/login').send({ email: 'ana@brisadelpuerto.mx' }).expect(201)
    ).body.token;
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
    await enable();
    Object.assign(sub(), { status: 'active', trialEndsAt: null, planCode: 'basico', branchCount: 1 });
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('crea el cobro con el precio del servidor y no activa nada hasta el pago', async () => {
    const res = await post('/saas/mercadopago/checkout', { ...plan, totalWithIvaCents: 1 }).expect(201);
    expect(res.body.url).toContain('https://www.mercadopago.com.mx/');
    const { quote } = sub().mercadoPago!;
    expect(quote.totalWithIvaCents).toBeGreaterThan(10_000);
    expect(created[0]).toMatchObject({
      status: 'pending',
      payer_email: 'pago@ejemplo.mx',
      back_url: 'https://app.ejemplo.mx/administracion/suscripcion?mp=regreso',
      auto_recurring: { transaction_amount: quote.totalWithIvaCents / 100, currency_id: 'MXN' },
    });
    subscriptions.pre1!.status = 'authorized';
    await notify('subscription_preapproval', 'pre1').expect(200);
    expect(sub().planCode).toBe('basico');

    await charge('501', 'approved');
    expect(sub()).toMatchObject({ planCode: 'premium_ia', branchCount: 2, status: 'active' });
    const days = (Date.parse(sub().currentPeriodEnd) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(27);
    expect(days).toBeLessThan(32);
  });

  it('rechaza avisos con firma falsa o sin firma', async () => {
    await subscribe();
    charges['502'] = { id: 502 };
    await notify('subscription_authorized_payment', '502', 'otra-clave').expect(401);
    await api.post('/api/v1/webhooks/mercadopago-saas?data.id=502').send({}).expect(401);
    expect(sub().planCode).toBe('basico');
  });

  it('el mismo pago avisado varias veces se aplica una sola vez', async () => {
    await subscribe();
    await charge('503', 'approved');
    const end = sub().currentPeriodEnd;
    await notify('subscription_authorized_payment', '503').expect(200);
    await post('/saas/mercadopago/sync').expect(201);
    expect(sub().currentPeriodEnd).toBe(end);
    const paid = store().saasBillingEvents.filter((e) => e.eventId === 'mp:503:approved');
    expect(paid).toHaveLength(1);
  });

  it('no activa el plan con otro importe, otra moneda o un cobro pendiente', async () => {
    await subscribe();
    await charge('504', 'approved', { transaction_amount: 1 });
    await charge('505', 'approved', { currency_id: 'ARS' });
    await charge('506', 'in_process');
    expect(sub().planCode).toBe('basico');
    expect(sub().mercadoPago!.lastPaidAt).toBeNull();
  });

  it('un cobro rechazado da gracia, el siguiente pago recupera y la gracia vence', async () => {
    await subscribe();
    await charge('507', 'approved', { debit_date: new Date(Date.now() - 31 * DAY).toISOString() });
    await charge('508', 'rejected', { retry_attempt: 1 });
    expect(sub().status).toBe('grace_period');
    await charge('508', 'approved', { retry_attempt: 2 });
    expect(sub()).toMatchObject({ status: 'active', gracePeriodEndsAt: null });

    await charge('509', 'rejected', { debit_date: new Date(Date.now() + DAY).toISOString() });
    sub().gracePeriodEndsAt = new Date(Date.now() - 1000).toISOString();
    const res = await api
      .get('/api/v1/saas/subscription')
      .set('Authorization', `Bearer ${owner}`)
      .expect(200);
    expect(res.body.subscription.status).toBe('expired');
  });

  it('un aviso atrasado de un cobro viejo no cambia el periodo vigente', async () => {
    await subscribe();
    await charge('510', 'approved');
    const end = sub().currentPeriodEnd;
    await charge('511', 'rejected', { debit_date: new Date(Date.now() - 30 * DAY).toISOString() });
    await charge('512', 'approved', { debit_date: new Date(Date.now() - 30 * DAY).toISOString() });
    expect(sub()).toMatchObject({ status: 'active', currentPeriodEnd: end });
  });

  it('nunca deja dos suscripciones que cobren', async () => {
    await post('/saas/mercadopago/checkout', plan).expect(201);
    await post('/saas/mercadopago/checkout', plan).expect(201);
    expect(updates).toEqual([{ id: 'pre1', body: { status: 'cancelled' } }]);
    subscriptions.pre2!.status = 'authorized';
    // El aviso aún no llega: la consulta directa detecta que ya pagó
    await post('/saas/mercadopago/checkout', plan).expect(409);
    expect(created).toHaveLength(2);
  });

  it('con cobro activo el plan no cambia ni se reactiva gratis', async () => {
    await post('/saas/subscription/change-plan', { planCode: 'premium_ia' }).expect(409);
    await post('/saas/subscription/reactivate').expect(409);
    expect(sub().planCode).toBe('basico');
  });

  it('el cambio de plan se activa al pagar el nuevo importe', async () => {
    await subscribe();
    await charge('513', 'approved', { debit_date: new Date(Date.now() - 31 * DAY).toISOString() });
    await post('/saas/mercadopago/change-plan', { planCode: 'profesional', branchCount: 1 }).expect(201);
    expect(sub().planCode).toBe('premium_ia');
    expect(updates.at(-1)!.body.auto_recurring.transaction_amount).toBe(
      sub().mercadoPago!.quote.totalWithIvaCents / 100,
    );
    await charge('514', 'approved');
    expect(sub()).toMatchObject({ planCode: 'profesional', branchCount: 1 });
  });

  it('cancelar detiene el cobro, conserva lo pagado y luego cierra', async () => {
    const id = await subscribe();
    await charge('515', 'approved');
    await post('/saas/mercadopago/cancel').expect(201);
    expect(updates.at(-1)).toEqual({ id, body: { status: 'cancelled' } });
    expect(sub()).toMatchObject({ status: 'active', cancelAtPeriodEnd: true });
    sub().currentPeriodEnd = new Date(Date.now() - 1000).toISOString();
    await api.get('/api/v1/saas/subscription').set('Authorization', `Bearer ${owner}`).expect(200);
    expect(sub().status).toBe('canceled');
  });

  it('respeta la prueba gratuita: el primer cobro es al terminar', async () => {
    const trialEndsAt = new Date(Date.now() + 10 * DAY).toISOString();
    Object.assign(sub(), { status: 'trialing', trialEndsAt });
    await post('/saas/mercadopago/checkout', plan).expect(201);
    expect(created[0]!.auto_recurring.start_date).toBe(trialEndsAt);
  });

  it('solo el Dueño paga, y si Mercado Pago no responde nada cambia', async () => {
    const waiter = (
      await api.post('/api/v1/auth/login').send({ email: 'carlos@brisadelpuerto.mx' }).expect(201)
    ).body.token;
    await post('/saas/mercadopago/checkout', plan, waiter).expect(403);
    await post('/platform/mercadopago/test', {}, owner).expect(403);
    offline = true;
    await post('/saas/mercadopago/checkout', plan).expect(503);
    expect(sub().mercadoPago).toBeUndefined();
  });

  it('no permite eliminar un restaurante al que se le sigue cobrando', async () => {
    await subscribe();
    await api
      .delete(`/api/v1/platform/tenants/${ORG}`)
      .set('Authorization', `Bearer ${platform}`)
      .expect(409);
  });

  it('comprueba la conexión y avisa si la cuenta es de prueba', async () => {
    const res = await post('/platform/mercadopago/test', {}, platform).expect(201);
    expect(res.body.testAccount).toBe(true);
    expect(JSON.stringify(store())).not.toContain(TOKEN);
  });

  it('al cambiar a otra cuenta de Mercado Pago permite suscribirse de nuevo', async () => {
    await subscribe();
    await enable({ mercadoPagoAccessToken: 'APP_USR-1-1-abc-888' });
    await post('/saas/mercadopago/checkout', plan).expect(201);
    expect(sub().mercadoPago).toMatchObject({ account: '888', status: 'pending' });
  });

  const get = (path: string) =>
    api.get(`/api/v1${path}`).set('Authorization', `Bearer ${owner}`);
  const longEndedTrial = () =>
    Object.assign(sub(), {
      status: 'trialing',
      trialEndsAt: new Date(Date.now() - 200 * DAY).toISOString(),
      gracePeriodEndsAt: null,
    });

  it('una prueba vencida recibe 7 días completos y después se bloquea hasta pagar', async () => {
    longEndedTrial();
    const me = await get('/auth/me').expect(200);
    expect(me.body.session.subscriptionNotice.kind).toBe('gracia');
    const left = (Date.parse(sub().gracePeriodEndsAt!) - Date.now()) / DAY;
    expect(left).toBeGreaterThan(6.99);
    expect(left).toBeLessThanOrEqual(7);
    await get(`/branches/${BRANCH}/inventory`).expect(200);

    sub().gracePeriodEndsAt = new Date(Date.now() - 1000).toISOString();
    for (const path of [
      `/branches/${BRANCH}/inventory`,
      `/branches/${BRANCH}/inventory/`,
      `/Branches/${BRANCH}/Inventory`,
      `/branches/${BRANCH}/hr/overview`,
      `/branches/${BRANCH}/finance/overview`,
      `/branches/${BRANCH}/crm`,
      '/accounting/overview',
    ]) {
      const res = await get(path);
      expect(res.status, path).toBe(402);
    }
    await post(`/branches/${BRANCH}/catalog/categories`, { name: 'Nueva' }).expect(402);
    expect(sub().status).toBe('expired');

    for (const path of [
      `/branches/${BRANCH}/floor`,
      `/branches/${BRANCH}/catalog`,
      `/branches/${BRANCH}/config`,
      `/branches/${BRANCH}/orders`,
      `/branches/${BRANCH}/cash`,
      `/branches/${BRANCH}/printing`,
      '/team/members',
      '/saas/subscription',
      '/saas/subscription/export',
    ]) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
    }
    const slug = store().storefrontByBranch[BRANCH]!.slug;
    await api.post(`/api/v1/public/storefront/${slug}/checkout`).send({}).expect(409);
    await api.post(`/api/v1/public/reservations/${BRANCH}`).send({}).expect(409);

    await subscribe();
    await charge('601', 'approved');
    await get(`/branches/${BRANCH}/inventory`).expect(200);
    const paid = await get('/auth/me').expect(200);
    expect(paid.body.session.subscriptionNotice).toBeNull();
  });

  it('sin Mercado Pago activo nadie se bloquea por terminar su prueba', async () => {
    await enable({ mercadoPagoEnabled: false });
    longEndedTrial();
    const me = await get('/auth/me').expect(200);
    expect(me.body.session.subscriptionNotice).toBeNull();
    expect(sub().status).toBe('trialing');
  });

  it('sin caja abierta se toman pedidos pero no se cobran', async () => {
    const cash = await get(`/branches/${BRANCH}/cash`).expect(200);
    expect(cash.body.openSessions).toHaveLength(0);
    const product = (await get(`/branches/${BRANCH}/catalog`).expect(200)).body.products[0];
    const order = await post(`/branches/${BRANCH}/orders`, {
      channel: 'mostrador',
      items: [{ productId: product.id, quantity: 1 }],
    }).expect(201);
    const res = await post(`/branches/${BRANCH}/orders/${order.body.order.id}/payments`, {
      cashSessionId: 'ninguna',
      payments: [{ method: 'efectivo', amountAppliedCents: 100 }],
    }).expect(400);
    expect(res.body.message).toContain('abrir una caja');
  });

  it('quien tenía un puesto de limpieza queda sin permisos, no con los de su rol', () => {
    const profile = resolveOperationalProfile('waiter', {
      profileKey: 'limpieza' as never,
      homeRoute: '/operacion/limpieza',
      allowedActions: ['limpieza.ver' as never],
    });
    expect(profile).toMatchObject({
      profileKey: 'mantenimiento',
      homeRoute: '/operacion/equipos',
      allowedActions: [],
    });
  });

  it('explica por qué Mercado Pago rechazó el pago, sin responder 502', async () => {
    await enable();
    // El proxy del servidor oculta los 502 y el navegador los muestra como falta de conexión
    rejection = 'Cannot pay an amount lower than $ 10.00';
    const low = await post('/saas/mercadopago/checkout', plan).expect(503);
    expect(low.body.message).toBe('Mercado Pago no permite cobros menores a $10.00.');
    rejection = 'Both payer and collector must be real or test users';
    const mixed = await post('/saas/mercadopago/checkout', plan).expect(503);
    expect(mixed.body.message).toContain('Una cuenta es de prueba y la otra es real');
    expect(sub().mercadoPago).toBeFalsy();
  });
});
