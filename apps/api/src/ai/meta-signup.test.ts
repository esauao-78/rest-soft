import 'reflect-metadata';
import * as crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const SECRET = 'b'.repeat(32);
const WABA = '55500001';
const NUMBER = '77700001';
const CLIENT = '5216691234567';

describe('WhatsApp: conectar con la ventana de Meta', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let waiter: string;
  let platform: string;
  let calls: Array<{ method: string; url: string; auth: string; body: string }>;
  let numbers: Array<{ id: string; display_phone_number: string }>;
  let failing: string;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const cfg = () => db().whatsappConfigByBranch[BRANCH_ID]!;
  const branch = (token: string, method: 'get' | 'post' | 'patch', path = '', body: object = {}) => {
    const req = api[method](`/api/v1/branches/${BRANCH_ID}/ai-whatsapp${path}`).set(
      'Authorization',
      `Bearer ${token}`,
    );
    return method === 'get' ? req : req.send(body);
  };
  const settings = (body: object, token = platform) =>
    api
      .patch('/api/v1/platform/meta-signup')
      .set('Authorization', `Bearer ${token}`)
      .set('Host', 'api.restia.test')
      .send(body);
  const live = { mode: 'live', appId: '1234567', configId: '7654321', appSecret: SECRET };
  const signup = { code: 'codigo', wabaId: WABA, phoneNumberId: NUMBER, coexistence: true };
  const notify = (field: string, value: object, secret = SECRET) => {
    const raw = JSON.stringify({ entry: [{ id: WABA, changes: [{ field, value }] }] });
    return api
      .post('/api/v1/webhooks/whatsapp/restia')
      .set('Content-Type', 'application/json')
      .set(
        'X-Hub-Signature-256',
        `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`,
      )
      .send(raw);
  };
  const metadata = { phone_number_id: NUMBER };
  const text = (id: string, body: string) => ({
    id,
    type: 'text',
    text: { body },
    timestamp: String(Math.floor(Date.now() / 1000)),
  });

  beforeEach(async () => {
    calls = [];
    failing = '';
    numbers = [{ id: NUMBER, display_phone_number: '+52 669 100 0000' }];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        method: init?.method ?? 'GET',
        url,
        auth: headers.Authorization ?? '',
        body: String(init?.body ?? ''),
      });
      if (failing && url.includes(failing)) {
        return new Response(JSON.stringify({ error: { code: 100 } }), { status: 400 });
      }
      const data = url.includes('/oauth/access_token')
        ? { access_token: 'permiso-del-restaurante', expires_in: 5_184_000 }
        : url.includes('/phone_numbers')
          ? { data: numbers }
          : { success: true };
      return new Response(JSON.stringify(data));
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    const login = async (email: string) =>
      (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
    owner = await login('ana@brisadelpuerto.mx');
    waiter = await login('carlos@brisadelpuerto.mx');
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
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('está oculto hasta activarlo y la prueba solo la ve el restaurante elegido', async () => {
    const offer = async () => (await branch(owner, 'get').expect(200)).body.metaSignup;
    expect(await offer()).toBeNull();
    await branch(owner, 'post', '/meta/connect', signup).expect(403);
    await settings(live, owner).expect(403);
    await settings({ mode: 'live' }).expect(400);
    await settings({ ...live, mode: 'pilot' }).expect(400);

    const other = db().organizations.find((o) => o.id !== cfg().organizationId)!.id;
    const saved = await settings({ ...live, mode: 'pilot', pilotOrganizationId: other }).expect(200);
    expect(saved.body).toMatchObject({
      hasAppSecret: true,
      callbackUrl: 'https://api.restia.test/api/v1/webhooks/whatsapp/restia',
    });
    expect(JSON.stringify(saved.body)).not.toContain(SECRET);
    expect(JSON.stringify(db().encryptedProviderSecrets)).not.toContain(SECRET);
    expect(await offer()).toBeNull();
    await settings({ pilotOrganizationId: cfg().organizationId }).expect(200);
    expect(await offer()).toMatchObject({ appId: '1234567', configId: '7654321' });
    expect((await branch(waiter, 'get')).body.metaSignup ?? null).toBeNull();
  });

  it('no guarda una app que Meta no reconoce', async () => {
    failing = '/1234567?';
    await settings(live).expect(409);
    expect(db().metaSignup?.mode ?? 'off').toBe('off');
    expect(db().encryptedProviderSecrets?.['whatsapp-app:restia-app']).toBeUndefined();
  });

  it('conecta un número que sigue en el celular sin registrarlo otra vez', async () => {
    await settings(live).expect(200);
    await branch(waiter, 'post', '/meta/connect', signup).expect(403);
    await branch(owner, 'post', '/meta/connect', { ...signup, wabaId: '../me' }).expect(400);
    calls = [];
    const res = await branch(owner, 'post', '/meta/connect', signup).expect(201);
    expect(res.body).toEqual({ phone: '+52 669 100 0000', pin: null });
    expect(calls.some((c) => c.url.includes('/register'))).toBe(false);
    expect(calls.find((c) => c.url.includes('/subscribed_apps'))).toMatchObject({
      method: 'POST',
      auth: 'Bearer permiso-del-restaurante',
    });
    expect(cfg()).toMatchObject({
      metaViaRestia: true,
      metaCoexistence: true,
      metaPhoneNumberId: NUMBER,
      metaBusinessId: WABA,
    });
    expect(Date.parse(cfg().metaTokenExpiresAt!)).toBeGreaterThan(Date.now());
    expect(JSON.stringify(db())).not.toContain('permiso-del-restaurante');
    await branch(owner, 'patch', '/config', { rawSecret: 'otro' }).expect(409);
    await settings({ appId: '9999999' }).expect(409);
  });

  it('registra un número nuevo, conserva su PIN y no guarda nada si falla', async () => {
    await settings(live).expect(200);
    const fresh = { ...signup, coexistence: false };
    failing = '/register';
    await branch(owner, 'post', '/meta/connect', fresh).expect(409);
    expect(cfg().metaViaRestia).toBeUndefined();
    failing = '';
    const first = (await branch(owner, 'post', '/meta/connect', fresh).expect(201)).body.pin;
    expect(first).toMatch(/^\d{6}$/);
    expect((await branch(owner, 'post', '/meta/connect', fresh).expect(201)).body.pin).toBe(first);
  });

  it('rechaza números ajenos, ambiguos o ya usados en otra sucursal', async () => {
    await settings(live).expect(200);
    await branch(owner, 'post', '/meta/connect', { ...signup, phoneNumberId: '99999' }).expect(409);
    numbers.push({ id: '77700002', display_phone_number: '+52 1' });
    await branch(owner, 'post', '/meta/connect', { ...signup, phoneNumberId: undefined }).expect(409);
    db().whatsappConfigByBranch['otra'] = {
      ...cfg(),
      branchId: 'otra',
      metaViaRestia: true,
      metaPhoneNumberId: NUMBER,
    };
    await branch(owner, 'post', '/meta/connect', signup).expect(409);
  });

  it('recibe mensajes firmados, respeta al equipo en el celular y se entera si lo quitan', async () => {
    const { verifyToken } = (await settings(live).expect(200)).body;
    await branch(owner, 'post', '/meta/connect', signup).expect(201);
    const verify = (token: string) =>
      api.get('/api/v1/webhooks/whatsapp/restia').query({
        'hub.mode': 'subscribe',
        'hub.verify_token': token,
        'hub.challenge': '123',
      });
    expect((await verify(verifyToken).expect(200)).text).toBe('123');
    await verify('falso').expect(403);

    const inbound = { metadata, messages: [{ from: CLIENT, ...text('m1', 'Hola') }] };
    await notify('messages', inbound, 'c'.repeat(32)).expect(403);
    await notify('messages', inbound).expect(200);
    const talk = () => db().whatsappConversationsByBranch[BRANCH_ID]?.[0];
    await vi.waitFor(() => expect(talk()?.messages.at(-1)?.content).toBe('Hola'));
    await notify('smb_message_echoes', {
      metadata,
      message_echoes: [{ from: '526691000000', to: CLIENT, ...text('m2', 'Yo te atiendo') }],
    }).expect(200);
    expect(talk()).toMatchObject({ botPaused: true });
    expect(talk()!.messages.at(-1)!.content).toBe('Yo te atiendo');

    await notify('account_update', {
      event: 'PARTNER_REMOVED',
      waba_info: { waba_id: WABA },
    }).expect(200);
    expect(cfg()).toMatchObject({ metaTokenConfigured: false, metaPhoneNumberId: '' });
    expect(cfg().metaViaRestia).toBeUndefined();
  });

  it('desconecta aunque Meta no conteste y permite volver a las claves propias', async () => {
    await settings(live).expect(200);
    await branch(owner, 'post', '/meta/connect', signup).expect(201);
    failing = '/subscribed_apps';
    await branch(waiter, 'post', '/meta/disconnect').expect(403);
    await branch(owner, 'post', '/meta/disconnect').expect(201);
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE' });
    expect(cfg().metaTokenConfigured).toBe(false);
    await branch(owner, 'patch', '/config', { metaPhoneNumberId: NUMBER }).expect(200);
  });
});
