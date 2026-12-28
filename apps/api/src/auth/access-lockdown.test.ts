import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as crypto from 'node:crypto';
import request from 'supertest';
import { createConfiguredApp } from '../main';

const DEPLOYED_ENVS: Array<[string, Record<string, string>]> = [
  ['NODE_ENV=production', { NODE_ENV: 'production' }],
  ['APP_ENV=staging', { APP_ENV: 'staging' }],
  ['AUTH_PROVIDER=clerk sin CLERK_SECRET_KEY', { AUTH_PROVIDER: 'clerk', CLERK_SECRET_KEY: '' }],
];

async function withApp(
  env: Record<string, string>,
  run: (api: ReturnType<typeof request>) => Promise<void>,
) {
  const base = {
    APP_ENV: '',
    AUTH_PROVIDER: '',
    PLATFORM_ADMIN_EMAIL: '',
    PLATFORM_ADMIN_PASSWORD: '',
    PLATFORM_MFA_CODE: '',
  };
  for (const [key, value] of Object.entries({ ...base, ...env })) vi.stubEnv(key, value);
  const app = await createConfiguredApp();
  await app.init();
  try {
    await run(request(app.getHttpServer()));
  } finally {
    await app.close();
  }
}

const EMAIL = 'ana@brisadelpuerto.mx';
const PLATFORM_EMAIL = 'admin@mesanorte.mx';

// Cada caso arranca la aplicación completa, a veces varias veces
describe('Cierre de accesos sin contraseña', { timeout: 20_000 }, () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(DEPLOYED_ENVS)('cierra los atajos con %s', async (_label, env) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await withApp(env, async (api) => {
      const login = await api.post('/api/v1/auth/login').send({ email: EMAIL }).expect(403);
      expect(login.body.token).toBeUndefined();
      const accounts = await api.get('/api/v1/auth/test-accounts').expect(403);
      expect(accounts.body.accounts).toBeUndefined();
      await api
        .post('/api/v1/platform/auth/login')
        .send({ email: PLATFORM_EMAIL, password: 'abcd' })
        .expect(403);
    });
  });

  it.each(['mesa-norte-local-test-secret-phase02', 'dev_local_only_not_for_prod', ''])(
    'rechaza sesiones firmadas con la clave pública (AUTH_TOKEN_SECRET="%s")',
    async (secret) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await withApp({ NODE_ENV: 'production', AUTH_TOKEN_SECRET: secret }, async (api) => {
        const body = Buffer.from(JSON.stringify({ membershipId: 'mem-ana' })).toString('base64url');
        const signature = crypto
          .createHmac('sha256', secret || 'mesa-norte-local-test-secret-phase02')
          .update(body)
          .digest('base64url');
        await api
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${body}.${signature}`)
          .expect(401);
      });
    },
  );

  it('en producción /plataforma solo abre con contraseña y MFA propios', async () => {
    const password = crypto.randomBytes(12).toString('hex');
    await withApp(
      {
        NODE_ENV: 'production',
        AUTH_TOKEN_SECRET: crypto.randomBytes(32).toString('hex'),
        PLATFORM_ADMIN_PASSWORD: password,
        PLATFORM_MFA_CODE: '204817',
      },
      async (api) => {
        const start = (pwd: string) =>
          api.post('/api/v1/platform/auth/login').send({ email: PLATFORM_EMAIL, password: pwd });
        await start('abcd').expect(401);
        const step1 = await start(password).expect(201);
        expect(step1.body.hint).not.toContain('654321');
        const verify = (mfaCode: string) =>
          api
            .post('/api/v1/platform/auth/verify-mfa')
            .send({ challengeId: step1.body.challengeId, mfaCode });
        await verify('654321').expect(401);
        const ok = await verify('204817').expect(201);
        expect(ok.body.platformToken).toBeTruthy();
      },
    );
  });

  it('en producción rechaza el MFA de fábrica aunque se configure a propósito', async () => {
    await withApp(
      {
        NODE_ENV: 'production',
        AUTH_TOKEN_SECRET: crypto.randomBytes(32).toString('hex'),
        PLATFORM_ADMIN_PASSWORD: crypto.randomBytes(12).toString('hex'),
        PLATFORM_MFA_CODE: '654321',
      },
      async (api) => {
        await api
          .post('/api/v1/platform/auth/login')
          .send({ email: PLATFORM_EMAIL, password: 'abcd' })
          .expect(403);
      },
    );
  });

  it.each(DEPLOYED_ENVS)('no firma cobros simulados con %s', async (_label, env) => {
    const base = '/api/v1/branches/branch-brisa-centro/payments-cfdi';
    const local = { AUTH_TOKEN_SECRET: crypto.randomBytes(32).toString('hex') };
    await withApp(local, async (api) => {
      const login = await api.post('/api/v1/auth/login').send({ email: EMAIL }).expect(201);
      const auth = `Bearer ${login.body.token}`;
      const sign = () =>
        api
          .post(`${base}/mercadopago/sign-sandbox-webhook`)
          .set('Authorization', auth)
          .send({ eventId: 'evt-1' });
      const overview = () => api.get(base).set('Authorization', auth).expect(200);

      expect((await sign().expect(201)).body.signature).toBeTruthy();
      expect((await overview()).body.paymentSimulatorEnabled).toBe(true);

      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
      const blocked = await sign().expect(403);
      expect(blocked.body.signature).toBeUndefined();
      expect(blocked.body.message).toContain('simulador de cobros');
      expect((await overview()).body.paymentSimulatorEnabled).toBe(false);
    });
  });

  it.each(DEPLOYED_ENVS)('no ofrece cobros en línea que aún no cobran con %s', async (_label, env) => {
    const store = '/api/v1/public/storefront/brisa-del-puerto';
    const local = { AUTH_TOKEN_SECRET: crypto.randomBytes(32).toString('hex') };
    await withApp(local, async (api) => {
      const login = await api.post('/api/v1/auth/login').send({ email: EMAIL }).expect(201);
      // Ni siquiera en pruebas locales se ofrece sin una cuenta conectada
      expect((await api.get(store).expect(200)).body.paymentMethods.mercadoPagoEnabled).toBe(false);

      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
      const link = await api
        .post('/api/v1/branches/branch-brisa-centro/payments-cfdi/mercadopago/intents')
        .set('Authorization', `Bearer ${login.body.token}`)
        .send({ orderId: 'x', channel: 'payment_link' })
        .expect(403);
      expect(link.body.message).toContain('Cobra en caja');

      const { paymentMethods } = (await api.get(store).expect(200)).body;
      expect(paymentMethods).toMatchObject({
        cashOnDelivery: true,
        mercadoPagoEnabled: false,
        stripeEnabled: false,
      });
      const checkout = (paymentMethod?: string) =>
        api
          .post(`${store}/checkout`)
          .set('idempotency-key', `lockdown-${paymentMethod ?? 'none'}`)
          .send({
            fulfillment: 'recoleccion',
            customerName: 'Cliente',
            customerPhone: '6691112233',
            items: [{ productId: 'prod-california', quantity: 1 }],
            paymentMethod,
          });
      for (const method of ['mercadopago', 'stripe']) {
        expect((await checkout(method).expect(400)).body.message).toContain('pago en línea');
      }
      await checkout('efectivo_entrega').expect(201);
    });
  });
});
