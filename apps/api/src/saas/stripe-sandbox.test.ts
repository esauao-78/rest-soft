import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import type Stripe from 'stripe';
import { SaasBillingService } from './saas-billing.service';
import type { TenantStoreService } from '../store/tenant-store.service';
import { openStripe, sandboxClient, verifyEvent, type SandboxSubscription } from './stripe-sandbox';

describe('Stripe sandbox Restia', () => {
  const secret = 'whsec_' + randomBytes(24).toString('hex');
  beforeEach(() => {
    vi.stubEnv('RESTIA_STRIPE_SANDBOX', 'true');
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_' + randomBytes(16).toString('hex'));
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret);
    vi.stubEnv('RESTIA_STRIPE_TAX', 'true');
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  function signed(data: object) {
    const payload = JSON.stringify(data);
    return [Buffer.from(payload), sandboxClient().webhooks.generateTestHeaderString({ payload, secret })] as const;
  }

  it('rechaza claves reales, producción y modo desactivado', () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_invalid');
    expect(sandboxClient).toThrow();
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_invalid');
    vi.stubEnv('NODE_ENV', 'production');
    expect(sandboxClient).toThrow();
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('RESTIA_STRIPE_SANDBOX', 'false');
    expect(sandboxClient).toThrow();
  });

  it('valida el cuerpo exacto y descarta eventos live o de cuentas conectadas', () => {
    const client = sandboxClient();
    const [raw, sig] = signed({ id: 'evt_valid', livemode: false });
    expect(verifyEvent(client, raw, sig).id).toBe('evt_valid');
    expect(() => verifyEvent(client, Buffer.from('{}'), sig)).toThrow();
    expect(() => verifyEvent(client, ...signed({ livemode: true }))).toThrow();
    expect(() => verifyEvent(client, ...signed({ account: 'acct_2' }))).toThrow();
  });

  it('Nest conserva el cuerpo de Stripe y rechaza una firma alterada', async () => {
    const { createConfiguredApp } = await import('../main');
    const request = (await import('supertest')).default;
    const app = await createConfiguredApp();
    await app.init();
    try {
      const [body, sig] = signed({ id: 'evt_ping', type: 'ping', livemode: false });
      const post = (signature: string) => request(app.getHttpServer()).post('/api/v1/webhooks/stripe')
        .set('Content-Type', 'application/json').set('Stripe-Signature', signature).send(body.toString());
      await post('invalid').expect(400);
      await post(sig).expect(201, { received: true });
      await request(app.getHttpServer()).post('/api/v1/saas/stripe/checkout').expect(401);
    } finally {
      await app.close();
    }
  }, 20000);

  function fixture() {
    const sub = { organizationId: 'org_a', planCode: 'profesional', branchCount: 2,
      netBeforeIvaCents: 159800, totalWithIvaCents: 185368, status: 'trialing' } as SandboxSubscription;
    const create = vi.fn().mockResolvedValue({ id: 'cs_1', url: 'https://checkout.stripe.com/test' });
    const client = { customers: { create: vi.fn().mockResolvedValue({ id: 'cus_1' }) },
      checkout: { sessions: { create, retrieve: vi.fn().mockResolvedValue({ status: 'open', url: 'https://checkout.stripe.com/test' }) } },
      v2: { core: { accounts: { retrieve: vi.fn().mockResolvedValue({ metadata: { restia_org: 'org_a' },
        configuration: { merchant: { capabilities: { card_payments: { status: 'active' } } } } }) } } },
    } as unknown as Stripe;
    return { sub, create, client };
  }

  it('no duplica Checkout ni el IVA, y no activa la licencia al redirigir', async () => {
    const { sub, client, create } = fixture();
    await openStripe(client, sub, 'checkout', vi.fn());
    await openStripe(client, sub, 'checkout', vi.fn());
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toMatchObject({ mode: 'subscription', customer: 'cus_1',
      automatic_tax: { enabled: true }, line_items: [{ price_data: { unit_amount: 159800, currency: 'mxn' } }] });
    expect(sub.status).toBe('trialing');
  });

  it('usa la cuenta conectada de la empresa para el cargo directo', async () => {
    const { sub, client, create } = fixture();
    await expect(openStripe(client, sub, 'direct', vi.fn())).rejects.toThrow();
    sub.sandbox = { account: 'acct_a' };
    await openStripe(client, sub, 'direct', vi.fn());
    expect(create.mock.calls[0]?.[1].stripeAccount).toBe('acct_a');
  });

  it('ignora otra empresa, facturas antiguas y duplicados, aplica el periodo real', async () => {
    const { sub } = fixture();
    sub.sandbox = { customer: 'cus_1', attempt: 'attempt' };
    const db = { saasSubscriptionsByOrg: { org_a: sub }, processedStripeEventIds: {}, saasBillingEvents: [] };
    const service = new SaasBillingService({ getRawDatabase: () => db, persistAndAudit: vi.fn() } as unknown as TenantStoreService);
    const remote = { id: 'sub_1', customer: 'cus_2', status: 'active', latest_invoice: 'in_2',
      metadata: { restia_org: 'org_a', restia_attempt: 'attempt' },
      items: { data: [{ current_period_start: 1700000000, current_period_end: 1702592000 }] } };
    const client = sandboxClient();
    const spy = vi.spyOn(Object.getPrototypeOf(client.subscriptions), 'retrieve').mockResolvedValue(remote);
    const send = (id: string) => service.receiveStripe(...signed({ id: 'evt_1', type: 'invoice.paid', livemode: false,
      data: { object: { id, customer: remote.customer, currency: 'mxn', amount_paid: 185368,
        parent: { subscription_details: { subscription: 'sub_1' } } } } }));
    await send('in_2');
    remote.customer = 'cus_1';
    await send('in_1');
    expect(sub.status).toBe('trialing');
    await send('in_2');
    await send('in_2');
    expect(spy).toHaveBeenCalledTimes(3);
    expect(db.saasBillingEvents).toHaveLength(1);
    expect(sub.status).toBe('active');
    expect(sub.currentPeriodEnd).toBe(new Date(1702592000000).toISOString());
  });
});
