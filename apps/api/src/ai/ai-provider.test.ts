import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH = '/api/v1/branches/branch-brisa-centro';
const GLOBAL_KEY = 'sk-or-restia-0000000000001111';
const OWN_KEY = 'sk-ant-negocio-000000000002222';

type Call = { url: string; key: string; body: string };

describe('IA real: claves, créditos y respaldo', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let platform: string;
  let calls: Call[];
  /** Respuesta del modelo, o un estado HTTP de error */
  let openRouter: () => unknown | number;
  let anthropic: () => unknown | number;

  const answer = (respuesta: string, items: unknown[] = [], necesitaPersona = false) => ({
    respuesta,
    items,
    necesitaPersona,
  });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const modelCalls = () => calls.filter((c) => c.body);
  const db = () => app.get(TenantStoreService).getRawDatabase();

  async function login(email: string): Promise<string> {
    const res = await api.post('/api/v1/auth/login').send({ email }).expect(201);
    return res.body.token as string;
  }
  const saveOwn = (provider: string, key: string | null, token = owner) =>
    api
      .patch(`${BRANCH}/ai-whatsapp/provider-key`)
      .set('Authorization', `Bearer ${token}`)
      .send({ provider, key });
  const savePlatform = (body: object, token = platform) =>
    api.patch('/api/v1/platform/ai').set('Authorization', `Bearer ${token}`).send(body);
  const account = async () =>
    (await api.get(`${BRANCH}/ai-whatsapp`).set('Authorization', `Bearer ${owner}`).expect(200)).body
      .account;
  let eventNumber = 0;
  const say = async (content: string, phone = '+526690000001') => {
    eventNumber += 1;
    const res = await api
      .post(`${BRANCH}/ai-whatsapp/inbound`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ eventId: `evt-ia-${eventNumber}`, customerPhone: phone, kind: 'text', content })
      .expect(201);
    return res.body;
  };
  const setQuota = (runs: number) => {
    for (const plan of db().saasPlans) plan.quotas.aiRunsMonthly = runs;
  };

  beforeEach(async () => {
    calls = [];
    openRouter = () => answer('Hola, ¿qué te preparo?');
    anthropic = () => answer('Hola desde Anthropic');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const key =
        headers.get('x-api-key') ??
        headers.get('xi-api-key') ??
        (headers.get('authorization') ?? '').replace('Bearer ', '');
      const body = typeof init?.body === 'string' ? init.body : '';
      calls.push({ url, key, body });
      if (!body) return key.includes('mala') ? json({}, 401) : json({});
      const isOpenRouter = url.startsWith('https://openrouter.ai/');
      const result = isOpenRouter ? openRouter() : anthropic();
      if (typeof result === 'number') return json({ error: { message: 'x' } }, result);
      const text = JSON.stringify(result);
      return isOpenRouter
        ? json({
            choices: [{ finish_reason: 'stop', message: { content: text } }],
            usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.01 },
          })
        : json({
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'claude-opus-5-6',
            stop_reason: 'end_turn',
            content: [{ type: 'text', text }],
            usage: { input_tokens: 1000, output_tokens: 100 },
          });
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = await login('ana@brisadelpuerto.mx');
    const step1 = await api
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorteAdmin2026!' })
      .expect(201);
    const step2 = await api
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    platform = step2.body.platformToken;
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('comprueba la clave antes de guardarla, la cifra y nunca la devuelve', async () => {
    await saveOwn('anthropic', 'sk-ant-mala-0000000000000').expect(400);
    expect((await account()).keys.some((k: { configured: boolean }) => k.configured)).toBe(false);

    const saved = await saveOwn('anthropic', OWN_KEY).expect(200);
    expect(JSON.stringify(saved.body)).not.toContain(OWN_KEY);
    expect(saved.body.account.keys).toContainEqual({
      provider: 'anthropic',
      configured: true,
      masked: '****2222',
    });
    expect(JSON.stringify(db())).not.toContain(OWN_KEY);

    await saveOwn('anthropic', null).expect(200);
    expect((await account()).activeSource).toBeNull();
  });

  it('solo el Dueño cambia claves propias y solo plataforma las globales', async () => {
    const waiter = await login('carlos@brisadelpuerto.mx');
    await saveOwn('openrouter', OWN_KEY, waiter).expect(403);
    await savePlatform({ provider: 'openrouter', key: GLOBAL_KEY }, owner).expect(403);
    await api.get('/api/v1/platform/ai').set('Authorization', `Bearer ${owner}`).expect(403);
  });

  it('gasta créditos con la clave de Restia y al agotarse sigue con la del negocio', async () => {
    setQuota(1);
    await savePlatform({ provider: 'openrouter', key: GLOBAL_KEY }).expect(200);
    await saveOwn('anthropic', OWN_KEY).expect(200);
    const { creditsQuota } = await account();
    expect(creditsQuota).toBeGreaterThan(0);

    for (let i = 0; i < creditsQuota; i += 1) await say('Hola');
    expect(modelCalls().every((c) => c.key === GLOBAL_KEY)).toBe(true);
    expect(await account()).toMatchObject({ creditsUsed: creditsQuota, activeSource: 'propia' });

    const next = await say('¿Qué tienen?');
    expect(next.replyText).toBe('Hola desde Anthropic');
    expect(modelCalls().at(-1)?.key).toBe(OWN_KEY);
    expect((await account()).creditsUsed).toBe(creditsQuota);
  });

  it('mensajes simultáneos no gastan más créditos de los que hay', async () => {
    setQuota(1);
    await savePlatform({ provider: 'openrouter', key: GLOBAL_KEY }).expect(200);
    const { creditsQuota } = await account();
    await Promise.all(
      Array.from({ length: creditsQuota + 4 }, (_, i) => say('Hola', `+52669111000${i}`)),
    );
    expect(modelCalls()).toHaveLength(creditsQuota);
  });

  it('sin créditos ni clave propia pasa la conversación a una persona', async () => {
    setQuota(0);
    await savePlatform({ provider: 'openrouter', key: GLOBAL_KEY }).expect(200);
    const res = await say('Hola');
    expect(res.handedOffToHuman).toBe(true);
    expect(res.conversation.botPaused).toBe(true);
    expect(modelCalls()).toHaveLength(0);
  });

  it('si OpenRouter falla usa Anthropic y el fallo no gasta crédito', async () => {
    openRouter = () => 402;
    await savePlatform({ provider: 'openrouter', key: GLOBAL_KEY }).expect(200);
    await savePlatform({ provider: 'anthropic', key: OWN_KEY }).expect(200);
    expect((await say('Hola')).replyText).toBe('Hola desde Anthropic');
    expect((await account()).creditsUsed).toBe(1);
  });

  it('respeta el presupuesto mensual de las claves propias', async () => {
    setQuota(0);
    await saveOwn('anthropic', OWN_KEY).expect(200);
    await say('Hola');
    db().whatsappConfigByBranch['branch-brisa-centro']!.monthlyBudgetCents = 1;
    const before = modelCalls().length;
    expect((await say('Hola otra vez')).handedOffToHuman).toBe(true);
    expect(modelCalls()).toHaveLength(before);
  });

  it('precio y existencia salen del catálogo; cancelar vacía el carrito confirmable', async () => {
    await savePlatform({ provider: 'openrouter', key: GLOBAL_KEY }).expect(200);
    openRouter = () =>
      answer('Claro.', [
        { productId: 'prod-california', cantidad: 2, nota: 'sin aguacate', precio: 1 },
        { productId: 'prod-inventado', cantidad: 1, nota: '' },
        { productId: 'prod-refresco', cantidad: 9999, nota: '' },
      ]);
    const order = await say('Dos california');
    expect(order.conversation.draftCart).toHaveLength(1);
    const unit = order.conversation.draftCart[0].unitPriceCents;
    expect(unit).toBeGreaterThan(100);
    expect(order.conversation.draftSubtotalCents).toBe(unit * 2);
    expect(order.createdOrderId).toBeNull();

    openRouter = () => answer('Listo, lo cancelé.');
    const cancelled = await say('Mejor cancela todo');
    expect(cancelled.conversation.draftCart).toHaveLength(0);
    expect(cancelled.conversation.awaitingConfirmation).toBe(false);
    openRouter = () => answer('No tienes un pedido pendiente.');
    expect((await say('Confirmo')).createdOrderId).toBeNull();
  });

  it('los agentes redactan con IA y conservan los datos del servidor si falla', async () => {
    await savePlatform({ provider: 'openrouter', key: GLOBAL_KEY }).expect(200);
    const run = async () =>
      (
        await api
          .post(`${BRANCH}/ai-whatsapp/agents/run`)
          .set('Authorization', `Bearer ${owner}`)
          .send({ agentRole: 'gerencia' })
          .expect(201)
      ).body.result;
    openRouter = () => ({ analisis: 'Revisa las ventas del día.' });
    expect((await run()).summary).toBe('Revisa las ventas del día.');
    openRouter = () => 500;
    const failed = await run();
    expect(failed.dataPoints.length).toBeGreaterThan(0);
    expect(failed.alerts[0]).toContain('Análisis de IA no disponible');
  });
});
