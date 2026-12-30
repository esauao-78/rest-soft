import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  DEFAULT_STORE_DESIGN,
  STORE_DESIGN_LIMITS,
  colorContrast,
  storeTheme,
  type StoreDesignOverview,
} from '@mesa-norte/contracts';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH = 'branch-brisa-centro';
const PATH = `/api/v1/branches/${BRANCH}/store-design`;
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]);

const proposal = (extra: object = {}) => ({
  nombre: 'Mar',
  principal: '#0A4D68',
  acento: '#E4572E',
  fondo: '#F5F9FA',
  letra: 'elegante',
  portada: 1,
  frase: 'Del mar a tu mesa',
  descripcion: 'Mariscos frescos.',
  ...extra,
});

describe('Diseño de la tienda con IA', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let platform: string;
  let sent: Array<Record<string, any>>;
  let designs: unknown;
  let beforeAnswer: (() => Promise<unknown>) | null;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const call = (method: 'get' | 'post' | 'put' | 'delete', path = '', token = owner) =>
    api[method](`${PATH}${path}`).set('Authorization', `Bearer ${token}`);
  const login = async (email: string) =>
    (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
  const overview = async (): Promise<StoreDesignOverview> =>
    (await call('get').expect(200)).body.storeDesign;
  const upload = async (kind: string, data = PNG): Promise<StoreDesignOverview> =>
    (await call('post', '/images').send({ kind, data: data.toString('base64') }).expect(201)).body
      .storeDesign;
  const useAi = (provider = 'openrouter') =>
    api
      .patch('/api/v1/platform/ai')
      .set('Authorization', `Bearer ${platform}`)
      .send({ provider, key: 'sk-restia-0000000000001111' })
      .expect(200);
  const setQuota = (runs: number) =>
    db().saasPlans.forEach((plan) => (plan.quotas.aiRunsMonthly = runs));
  const publicStore = async () =>
    (await api.get(`/api/v1/public/storefront/${db().storefrontByBranch[BRANCH]!.slug}`).expect(200))
      .body;

  beforeEach(async () => {
    sent = [];
    designs = [proposal(), proposal({ nombre: 'Sol', portada: 0 }), proposal({ nombre: 'Roca' })];
    beforeAnswer = null;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (typeof init?.body !== 'string') return json({});
      sent.push(JSON.parse(init.body));
      await beforeAnswer?.();
      const text = JSON.stringify({ disenos: designs });
      return String(input).startsWith('https://openrouter.ai/')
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
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorteAdmin2026!' });
    platform = (
      await api
        .post('/api/v1/platform/auth/verify-mfa')
        .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
    ).body.platformToken;
    setQuota(10);
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('muestra contacto, redes y dónde facturar', async () => {
    const save = (body: object) => call('put', '/contact').send(body);
    const res = await save({
      phone: '669 100 0000',
      whatsapp: '669 200 0000',
      whatsappMessage: ' Hola, quiero pedir ',
      instagram: '@brisa.mx',
      facebook: 'facebook.com/brisa',
      invoiceUrl: 'http://facturas.brisa.mx/portal',
    }).expect(200);
    expect(res.body.storeDesign.contact).toMatchObject({
      instagram: 'https://www.instagram.com/brisa.mx',
      facebook: 'https://facebook.com/brisa',
    });
    const store = await publicStore();
    expect(store.config.contact).toMatchObject({
      phone: '669 100 0000',
      whatsapp: '669 200 0000',
      whatsappMessage: 'Hola, quiero pedir',
    });
    expect(store.invoiceUrl).toBe('https://facturas.brisa.mx/portal');
    await save({ facebook: 'https://facebook.com.otro.mx/x' }).expect(400);
    await save({ invoiceUrl: 'javascript:alert(1)' }).expect(400);
    await save({ phone: '12' }).expect(400);
  });

  it('la tienda enlaza las fotos del menú en lugar de incluirlas', async () => {
    const product = Object.values(db().productsByOrg)
      .flat()
      .find((p) => p.id === 'prod-california')!;
    product.imageUrl = `data:image/png;base64,${PNG.toString('base64')}`;
    const read = async (host: string) =>
      (
        await api
          .get(`/api/v1/public/storefront/${db().storefrontByBranch[BRANCH]!.slug}`)
          .set('Host', host)
          .expect(200)
      ).body.products.find((p: { id: string }) => p.id === product.id).imageUrl as string;
    const link = await read('api.restia.test');
    expect(link).toMatch(
      /^https:\/\/api\.restia\.test\/api\/v1\/public\/product-image\/prod-california\?v=\d+$/,
    );
    const image = await api.get(new URL(link).pathname).expect(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.body).toEqual(PNG);
    product.imageUrl = null;
    await api.get(new URL(link).pathname).expect(404);
  });

  it('crea diseños con las imágenes, gasta un crédito y no publica nada solo', async () => {
    await useAi();
    const { images } = await upload('logo');
    const photo = (await upload('foto', JPG)).images.find((i) => i.kind === 'foto')!;
    const res = await call('post', '/generate').send({ brief: 'Mariscos familiares' }).expect(201);
    const view = res.body.storeDesign as StoreDesignOverview;

    expect(view.proposals.map((p) => p.name)).toEqual(['Mar', 'Sol', 'Roca']);
    expect(view.proposals[0]).toMatchObject({
      primary: '#0A4D68',
      logoId: images[0]!.id,
      heroId: photo.id,
      font: 'elegante',
    });
    expect(view.proposals[1]!.heroId).toBeNull();
    const content = sent[0]!.messages[1].content;
    expect(content[1].image_url.url).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
    expect(content[2].image_url.url).toMatch(/^data:image\/jpeg/);
    expect(JSON.parse(content[0].text)).toMatchObject({
      descripcionDelDueno: 'Mariscos familiares',
      imagenesEnOrden: ['logo', 'foto 1'],
    });
    expect(db().aiUsageMetricsByBranch[BRANCH]).toHaveLength(1);
    expect(view.ai.creditsLeft).toBeGreaterThan(0);
    // Los borradores no salen en la tienda pública
    const store = await publicStore();
    expect(store.config.design).toBeFalsy();
    expect(JSON.stringify(store)).not.toContain('Del mar a tu mesa');
  });

  it('envía las imágenes también a Anthropic', async () => {
    await useAi('anthropic');
    await upload('logo');
    await call('post', '/generate').send({}).expect(201);
    expect(sent[0]!.messages[0].content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: PNG.toString('base64') },
    });
  });

  it('publica, sirve las imágenes y permite regresar al diseño anterior', async () => {
    const logo = (await upload('logo')).images[0]!;
    const design = { ...DEFAULT_STORE_DESIGN, name: 'Uno', primary: '#112233', logoId: logo.id };
    expect((await overview()).canRestore).toBe(false);
    await call('post', '/restore').expect(409);
    await call('put').send({ design }).expect(200);
    expect((await publicStore()).config.design).toMatchObject({ name: 'Uno', logoId: logo.id });

    const image = await api.get(`/api/v1/public/store-image/${logo.id}`).expect(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['cache-control']).toContain('immutable');
    expect(image.body.equals(PNG)).toBe(true);

    await call('delete', `/images/${logo.id}`).expect(409);
    await call('put').send({ design: { ...design, name: 'Dos', logoId: null } }).expect(200);
    await call('post', '/restore').expect(201);
    expect((await publicStore()).config.design.name).toBe('Uno');
    await call('post', '/restore').expect(201);
    expect((await publicStore()).config.design.name).toBe('Dos');

    // Una imagen ya borrada no regresa con el diseño anterior
    await call('delete', `/images/${logo.id}`).expect(200);
    await api.get(`/api/v1/public/store-image/${logo.id}`).expect(404);
    await call('post', '/restore').expect(201);
    expect((await publicStore()).config.design).toMatchObject({ name: 'Uno', logoId: null });
  });

  it('rechaza archivos que no son imagen, exceso de fotos y diseños inválidos', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    const send = (kind: string, data: Buffer) =>
      call('post', '/images').send({ kind, data: data.toString('base64') });
    await send('foto', html).expect(400);
    await send('otro', PNG).expect(400);
    await send('foto', Buffer.concat([PNG, Buffer.alloc(1_500_000)])).expect(400);
    for (let i = 0; i < STORE_DESIGN_LIMITS.photos; i += 1) await upload('foto');
    await send('foto', PNG).expect(400);

    const design = { ...DEFAULT_STORE_DESIGN };
    await call('put').send({ design: { ...design, primary: 'red;}' } }).expect(400);
    await call('put').send({ design: { ...design, font: 'otra' } }).expect(400);
    await call('put').send({}).expect(400);
    const ajena = await call('put')
      .send({ design: { ...design, logoId: 'img-de-otro-negocio' } })
      .expect(200);
    expect(ajena.body.storeDesign.published.logoId).toBeNull();
  });

  it('solo Dueño o Gerencia de esa empresa puede cambiar el diseño', async () => {
    const waiter = await login('carlos@brisadelpuerto.mx');
    await call('get', '', waiter).expect(403);
    await call('put', '', waiter).send({ design: DEFAULT_STORE_DESIGN }).expect(403);
    await api.get(PATH).expect(401);
    const other = db().branches.find((b) => b.organizationId !== 'org-brisa');
    if (other) {
      await api
        .get(`/api/v1/branches/${other.id}/store-design`)
        .set('Authorization', `Bearer ${owner}`)
        .expect(403);
    }
  });

  it('sin créditos no llama a la IA, pero deja publicar a mano', async () => {
    await useAi();
    setQuota(0);
    const res = await call('post', '/generate').send({ brief: 'Tacos' }).expect(503);
    expect(res.body.message).toContain('créditos');
    expect(sent).toHaveLength(0);
    await call('put').send({ design: DEFAULT_STORE_DESIGN }).expect(200);
  });

  it('descarta propuestas inválidas y conserva las anteriores si ninguna sirve', async () => {
    await useAi();
    designs = [proposal({ principal: 'azul' }), proposal({ portada: 9, letra: 'comic' })];
    const ok = await call('post', '/generate').send({ brief: 'Tacos' }).expect(201);
    expect(ok.body.storeDesign.proposals).toMatchObject([{ heroId: null, font: 'moderna' }]);
    designs = [];
    await call('post', '/generate').send({ brief: 'Tacos' }).expect(503);
    expect((await overview()).proposals).toHaveLength(1);
    await call('post', '/generate').send({}).expect(400);
  });

  it('una sola generación a la vez, y una foto borrada mientras tanto no queda como portada', async () => {
    await useAi();
    const photo = (await upload('foto')).images[0]!;
    beforeAnswer = async () => {
      await call('post', '/generate').send({ brief: 'x' }).expect(409);
      await call('delete', `/images/${photo.id}`).expect(200);
    };
    const res = await call('post', '/generate').send({}).expect(201);
    expect(res.body.storeDesign.proposals[0].heroId).toBeNull();
  });
});

describe('Colores de la tienda', () => {
  it('conserva el diseño de Restia cuando no hay otro', () => {
    expect(storeTheme(null)).toMatchObject({ primary: '#103D40', onPrimary: '#FFFFFF', ink: '#103D40' });
  });

  it('los textos se leen con cualquier color', () => {
    for (const color of ['#FFFFFF', '#000000', '#FFFF00', '#FF0000', '#777777', '#00FFAA', '#F2B632']) {
      const theme = storeTheme({
        ...DEFAULT_STORE_DESIGN,
        primary: color,
        accent: color,
        background: color,
      });
      expect(colorContrast(theme.primary, theme.onPrimary)).toBeGreaterThanOrEqual(4.5);
      expect(colorContrast(theme.accent, theme.onAccent)).toBeGreaterThanOrEqual(4.5);
      expect(colorContrast(theme.ink, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
      expect(colorContrast(theme.ink, theme.soft)).toBeGreaterThanOrEqual(4.5);
      expect(colorContrast('#48606A', theme.background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
