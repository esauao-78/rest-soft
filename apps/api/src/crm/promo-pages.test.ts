import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  FORM_TEMPLATES,
  isHexColor,
  PROMO_LIMITS,
  PROMO_TEMPLATES,
  type PromoPage,
  type PublicPromo,
} from '@mesa-norte/contracts';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)]);
const TEXTS = {
  titulo: 'Miércoles de aguachile',
  subtitulo: 'Dos por uno toda la tarde',
  texto: 'Ven con quien quieras.',
  puntos: ['Solo en el restaurante', '  ', 'De 1 a 6'],
  condiciones: '',
  boton: 'Aparta tu mesa',
};

describe('Páginas de promociones', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let platform: string;
  let sent: Array<Record<string, any>>;
  let answer: unknown;
  let beforeAnswer: (() => Promise<unknown>) | null;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const send = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path = '',
    body?: object,
    token = owner,
  ) => {
    const req = api[method](`${BRANCH}/promo-pages${path}`).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const login = async (email: string) =>
    (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
  const create = async (extra: object = {}): Promise<PromoPage> =>
    (
      await send('post', '', { title: 'Miércoles de 2x1', published: true, ...extra }).expect(201)
    ).body.page;
  const open = (page: PromoPage, status = 200) =>
    api.get(`/api/v1/public/promo-pages/${page.slug}`).expect(status);
  const view = async (page: PromoPage): Promise<PublicPromo> => (await open(page)).body;
  const upload = async (kind = 'foto'): Promise<string> =>
    (
      await api
        .post(`${BRANCH}/store-design/images`)
        .set('Authorization', `Bearer ${owner}`)
        .send({ kind, data: PNG.toString('base64') })
        .expect(201)
    ).body.storeDesign.images.at(-1).id;
  const useAi = () =>
    api
      .patch('/api/v1/platform/ai')
      .set('Authorization', `Bearer ${platform}`)
      .send({ provider: 'openrouter', key: 'sk-restia-0000000000001111' })
      .expect(200);
  const setQuota = (runs: number) =>
    db().saasPlans.forEach((plan) => (plan.quotas.aiRunsMonthly = runs));

  beforeEach(async () => {
    sent = [];
    answer = TEXTS;
    beforeAnswer = null;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (_input: string | URL, init?: RequestInit) => {
      if (typeof init?.body !== 'string') return new Response('{}');
      sent.push(JSON.parse(init.body));
      await beforeAnswer?.();
      return new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }],
          usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.01 },
        }),
        { headers: { 'content-type': 'application/json' } },
      );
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

  it('las plantillas traen colores válidos y textos dentro del límite', () => {
    for (const { content } of PROMO_TEMPLATES) {
      for (const color of [content.primary, content.accent, content.background]) {
        expect(isHexColor(color)).toBe(true);
      }
      expect(content.title.length).toBeLessThanOrEqual(PROMO_LIMITS.title);
    }
  });

  it('publica una página y el enlace no cambia al editarla', async () => {
    const page = await create({
      subtitle: ' Solo   en   el restaurante ',
      highlights: ['Uno', '', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis'],
      buttonKind: 'reservar',
    });
    expect(page.slug).toMatch(/^miercoles-de-2x1-[0-9a-f]{6}$/);
    expect(page.subtitle).toBe('Solo en el restaurante');
    expect(page.highlights).toEqual(['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco']);
    expect(await view(page)).toMatchObject({
      title: 'Miércoles de 2x1',
      business: expect.stringMatching(/\w/),
      buttonText: 'Reservar mesa',
      link: `/reservar?sucursal=${BRANCH_ID}`,
      ended: false,
    });

    const { page: edited } = (
      await send('patch', `/${page.id}`, { title: 'Jueves de 2x1' }).expect(200)
    ).body;
    expect(edited).toMatchObject({ slug: page.slug, buttonKind: 'reservar', published: true });
    expect((await view(page)).title).toBe('Jueves de 2x1');
  });

  it('no muestra al cliente datos internos', async () => {
    const shown = await view(await create({ phone: '6695550177' }));
    for (const key of ['id', 'organizationId', 'branchId', 'visits', 'clicks', 'phone', 'formId']) {
      expect(shown).not.toHaveProperty(key);
    }
  });

  it('una página oculta, eliminada o de un negocio suspendido no se abre', async () => {
    const page = await create({ published: false });
    await open(page, 404);
    await send('patch', `/${page.id}`, { published: true }).expect(200);
    await open(page);

    const blocked = vi.spyOn(app.get(SaasBillingService), 'isBlocked').mockReturnValue(true);
    await open(page, 404);
    blocked.mockRestore();

    await send('delete', `/${page.id}`).expect(200);
    await open(page, 404);
    await send('patch', `/${page.id}`, { title: 'Otra' }).expect(404);
  });

  it('cada botón lleva a su lugar', async () => {
    const store = db().storefrontByBranch[BRANCH_ID]!;
    expect((await view(await create({ buttonKind: 'pedir' }))).link).toBe(
      `/tienda?slug=${store.slug}`,
    );
    const whatsapp = await view(await create({ buttonKind: 'whatsapp', phone: '669 555 0177' }));
    expect(whatsapp.link).toMatch(/^https:\/\/wa\.me\/\d{12,13}\?text=Hola/);
    expect((await view(await create({ buttonKind: 'llamar', phone: '6695550177' }))).link).toMatch(
      /^tel:\+\d{12,13}$/,
    );
    expect((await view(await create())).link).toBeNull();

    const { form } = (
      await api
        .post(`${BRANCH}/forms`)
        .set('Authorization', `Bearer ${owner}`)
        .send(FORM_TEMPLATES[0])
        .expect(201)
    ).body;
    const page = await create({ buttonKind: 'formulario', formId: form.id });
    expect((await view(page)).link).toBe(`/f/${form.slug}`);
    db().formsByBranch![BRANCH_ID]!.find((f) => f.id === form.id)!.active = false;
    expect((await view(page)).link).toBeNull();
  });

  it('el cupón se muestra solo mientras está vigente', async () => {
    const coupon = db().floorsByBranch[BRANCH_ID]!.coupons![0]!;
    coupon.startDate = undefined;
    coupon.endDate = undefined;
    const page = await create({ couponCode: coupon.code });
    expect((await view(page)).coupon?.code).toBe(coupon.code);

    coupon.endDate = '2020-01-01';
    expect((await view(page)).coupon).toBeNull();
    coupon.endDate = undefined;

    await send('patch', `/${page.id}`, { endsOn: '2020-01-01' }).expect(200);
    expect(await view(page)).toMatchObject({
      ended: true,
      coupon: null,
      link: expect.stringMatching(/^\/tienda\?slug=/),
    });

    db().floorsByBranch[BRANCH_ID]!.coupons = [];
    await send('patch', `/${page.id}`, { title: 'Con cupón borrado' }).expect(200);
    await send('post', '', { title: 'Otra página', couponCode: coupon.code }).expect(400);
  });

  it('rechaza datos inválidos', async () => {
    for (const bad of [
      { title: '  a ' },
      { primary: 'red;}' },
      { font: 'otra' },
      { endsOn: '2026-02-31' },
      { imageId: 'img-de-otro' },
      { couponCode: 'NOEXISTE' },
      { buttonKind: 'toString' },
      { buttonKind: 'whatsapp', phone: '12' },
      { buttonKind: 'formulario', formId: 'x' },
    ]) {
      await send('post', '', { title: 'Promoción', ...bad }).expect(400);
    }
    expect((await send('get').expect(200)).body.pages).toEqual([]);
  });

  it('no deja borrar una foto que usa una página, ni usar el logo como foto', async () => {
    const logo = await upload('logo');
    await send('post', '', { title: 'Promoción', imageId: logo }).expect(400);
    const imageId = await upload();
    const page = await create({ imageId });
    const drop = () =>
      api
        .delete(`${BRANCH}/store-design/images/${imageId}`)
        .set('Authorization', `Bearer ${owner}`);
    expect((await drop().expect(409)).body.message).toContain('Miércoles de 2x1');
    await send('patch', `/${page.id}`, { imageId: null }).expect(200);
    await drop().expect(200);
  });

  it('cuenta visitas y clics, con un máximo por conexión', async () => {
    const page = await create();
    const count = (kind: string) =>
      api.post(`/api/v1/public/promo-pages/${page.slug}/count`).send({ kind });
    await count('otro').expect(400);
    await count('clic').expect(200);
    for (let i = 0; i < 70; i += 1) await count('visita').expect(200);
    const saved = (await send('get').expect(200)).body.pages[0] as PromoPage;
    expect(saved.clicks).toBe(1);
    expect(saved.visits).toBe(59);
  });

  it('solo dueño o gerente de esa empresa', async () => {
    const waiter = await login('carlos@brisadelpuerto.mx');
    await send('get', '', undefined, waiter).expect(403);
    await send('post', '', { title: 'Promoción' }, waiter).expect(403);
    await send('post', '/draft', { brief: 'Dos por uno los miércoles' }, waiter).expect(403);
    await api.get(`${BRANCH}/promo-pages`).expect(401);
  });

  it('la IA escribe los textos, gasta un crédito y no guarda nada', async () => {
    await useAi();
    const before = (await send('get').expect(200)).body.ai.creditsLeft as number;
    const { draft } = (
      await send('post', '/draft', { brief: 'Dos por uno en aguachile los miércoles' }).expect(200)
    ).body;
    expect(draft).toEqual({
      title: TEXTS.titulo,
      subtitle: TEXTS.subtitulo,
      body: TEXTS.texto,
      highlights: ['Solo en el restaurante', 'De 1 a 6'],
      terms: '',
      buttonText: 'Aparta tu mesa',
    });
    expect(JSON.stringify(sent[0])).toContain('Dos por uno en aguachile');
    const after = (await send('get').expect(200)).body;
    expect(after.pages).toEqual([]);
    expect(after.ai.creditsLeft).toBe(before - 1);
  });

  it('sin créditos, con descripción vacía o respuesta mala avisa sin gastar de más', async () => {
    await useAi();
    await send('post', '/draft', { brief: 'corto' }).expect(400);
    expect(sent).toHaveLength(0);
    answer = { titulo: '' };
    await send('post', '/draft', { brief: 'Dos por uno los miércoles' }).expect(503);
    setQuota(0);
    sent = [];
    await send('post', '/draft', { brief: 'Dos por uno los miércoles' }).expect(503);
    expect(sent).toHaveLength(0);
  });

  it('no escribe dos veces a la vez para la misma sucursal', async () => {
    await useAi();
    let second = 0;
    beforeAnswer = async () => {
      beforeAnswer = null;
      second = (await send('post', '/draft', { brief: 'Dos por uno los miércoles' })).status;
    };
    await send('post', '/draft', { brief: 'Dos por uno los miércoles' }).expect(200);
    expect(second).toBe(409);
  });
});
