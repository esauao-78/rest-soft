import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  averageRating,
  FORM_TEMPLATES,
  isGoogleReviewUrl,
  summarizeForm,
  type FormRecord,
  type FormResponse,
} from '@mesa-norte/contracts';
import request from 'supertest';
import { OwnerAssistantService } from '../ai/owner-assistant.service';
import { createConfiguredApp } from '../main';
import { DataResetService } from '../ops/data-reset.service';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AutomationsService } from './automations.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const PHONE = '6695550177';
const REVIEW = 'https://g.page/r/abc123/review';
const HOUR = 3_600_000;

describe('Formularios, encuestas y cuestionarios', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let waiter: string;
  let sent: Array<Record<string, any>>;
  let counter = 0;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const org = () => db().branches.find((b) => b.id === BRANCH_ID)!.organizationId;
  const customers = () => db().customersByOrg[org()]!;
  const tasks = () => db().tasksByBranch?.[BRANCH_ID] ?? [];
  const send = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
    token = owner,
  ) => {
    const req = api[method](`${BRANCH}${path}`).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const create = async (key = 'satisfaccion', extra: object = {}): Promise<FormRecord> => {
    const template = FORM_TEMPLATES.find((t) => t.key === key)!;
    return (await send('post', '/forms', { ...template, ...extra }).expect(201)).body.form;
  };
  const stars = (form: FormRecord, value: string) =>
    Object.fromEntries(form.questions.filter((q) => q.kind === 'estrellas').map((q) => [q.id, [value]]));
  const answer = (form: FormRecord, answers: object, extra: object = {}) =>
    api
      .post(`/api/v1/public/forms/${form.slug}`)
      .send({ submissionId: `envio-${++counter}-prueba`, answers, ...extra });
  const responses = async (form: FormRecord): Promise<FormResponse[]> =>
    (await send('get', `/forms/${form.id}/responses`).expect(200)).body.responses;

  beforeEach(async () => {
    sent = [];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      if (/\/messages$/.test(String(input))) sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ messages: [{ id: `out-${sent.length}` }] }));
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    const login = async (email: string) =>
      (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
    owner = await login('ana@brisadelpuerto.mx');
    waiter = await login('carlos@brisadelpuerto.mx');
    db().customersByOrg[org()] = [];
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('Crear', () => {
    it('todas las plantillas con título se pueden guardar', async () => {
      for (const t of FORM_TEMPLATES.filter((x) => x.title)) await create(t.key);
      const { body } = await send('get', '/forms').expect(200);
      expect(body.forms).toHaveLength(FORM_TEMPLATES.length - 1);
    });

    it('solo el dueño o gerente entra', async () => {
      await send('get', '/forms', undefined, waiter).expect(403);
      await send('post', '/forms', { title: 'Hola' }, waiter).expect(403);
    });

    it('explica qué pregunta está mal', async () => {
      const save = (kind: string, question: object) =>
        send('post', '/forms', { kind, title: 'Prueba', questions: [question] });
      const bad = async (kind: string, question: object, message: RegExp) =>
        expect((await save(kind, question).expect(400)).body.message).toMatch(message);
      await bad('encuesta', { kind: 'texto', label: ' ' }, /Pregunta 1: escribe/);
      await bad('encuesta', { kind: 'opcion', label: 'A', options: ['Sí'] }, /entre 2 y/);
      await bad('encuesta', { kind: 'opcion', label: 'A', options: ['Sí', 'Sí'] }, /repetidas/);
      await bad('cuestionario', { kind: 'opcion', label: 'A', options: ['1', '2'] }, /correcta/);
      await bad('cuestionario', { kind: 'texto', label: 'A' }, /se elige una opción/);
      await bad('encuesta', { kind: 'toString', label: 'A' }, /cómo se contesta/);
      await send('post', '/forms', { title: 'Prueba', questions: [null] }).expect(400);
      await send('post', '/forms', { title: 'Vacío', questions: [], contact: 'no' }).expect(400);
    });

    it('la opción correcta se conserva aunque haya renglones vacíos', async () => {
      const { body } = await send('post', '/forms', {
        kind: 'cuestionario',
        title: 'Trivia',
        questions: [{ kind: 'opcion', label: 'A', options: ['', 'No', 'Sí'], correct: 2 }],
      }).expect(201);
      expect(body.form.questions[0]).toMatchObject({ options: ['No', 'Sí'], correct: 1 });
    });

    it('al editar conserva el enlace, el tipo y las preguntas que siguen', async () => {
      const form = await create();
      const [first, second] = form.questions as [FormRecord['questions'][0], FormRecord['questions'][0]];
      const { body } = await send('patch', `/forms/${form.id}`, {
        kind: 'cuestionario',
        title: 'Nuevo título',
        questions: [{ ...first, label: '¿Y la comida?' }, { ...second, kind: 'texto' }],
      }).expect(200);
      expect(body.form).toMatchObject({ slug: form.slug, kind: 'encuesta', title: 'Nuevo título' });
      expect(body.form.questions[0].id).toBe(first.id);
      expect(body.form.questions[1].id).not.toBe(second.id);
    });

    it('otra empresa no lo ve ni lo cambia', async () => {
      const form = await create();
      db().formsByBranch![BRANCH_ID]![0]!.organizationId = 'otra';
      expect((await send('get', '/forms')).body.forms).toHaveLength(0);
      await send('patch', `/forms/${form.id}`, { title: 'Robado' }).expect(404);
      await send('get', `/forms/${form.id}/responses`).expect(404);
      await send('delete', `/forms/${form.id}`).expect(404);
    });
  });

  describe('Contestar', () => {
    it('la página pública no revela las respuestas correctas', async () => {
      const form = await create('trivia');
      const { body } = await api.get(`/api/v1/public/forms/${form.slug}`).expect(200);
      expect(body.title).toBe(form.title);
      expect(JSON.stringify(body)).not.toMatch(/correct|organizationId|branch/);
    });

    it('califica el cuestionario', async () => {
      const form = await create('trivia');
      const [a, b] = form.questions;
      const { body } = await answer(form, { [a!.id]: ['Aguacate'], [b!.id]: ['Trigo'] }).expect(200);
      expect(body.score).toEqual({ correct: 1, total: 2 });
    });

    it('reenviar la misma respuesta no la duplica', async () => {
      const form = await create('platillo');
      const input = {
        submissionId: 'mismo-envio-1',
        answers: {
          ...stars(form, '5'),
          [form.questions[1]!.id]: ['Sí'],
          [form.questions[2]!.id]: ['Justo'],
        },
      };
      for (let i = 0; i < 2; i++) {
        await api.post(`/api/v1/public/forms/${form.slug}`).send(input).expect(200);
      }
      expect(await responses(form)).toHaveLength(1);
    });

    it('rechaza lo incompleto o inventado', async () => {
      const form = await create('platillo');
      const good = {
        ...stars(form, '5'),
        [form.questions[1]!.id]: ['Sí'],
        [form.questions[2]!.id]: ['Justo'],
      };
      await answer(form, {}).expect(400);
      await answer(form, { ...good, ...stars(form, '9') }).expect(400);
      await answer(form, { ...good, [form.questions[1]!.id]: ['Otra cosa'] }).expect(400);
      await answer(form, good, { submissionId: '' }).expect(400);
      await api.post(`/api/v1/public/forms/${form.slug}`).expect(400);
      expect(await responses(form)).toHaveLength(0);
    });

    it('revisa fechas, teléfono y correo', async () => {
      const form = await create('eventos');
      const [date, size] = form.questions;
      const answers = { [date!.id]: ['2027-02-10'], [size!.id]: ['21 a 50'] };
      const who = { name: 'Lupita Ríos', phone: PHONE };
      await answer(form, { ...answers, [date!.id]: ['2027-02-31'] }, who).expect(400);
      await answer(form, answers).expect(400);
      await answer(form, answers, { ...who, phone: '123' }).expect(400);
      await answer(form, answers, { ...who, email: 'lupita@' }).expect(400);
      await answer(form, answers, who).expect(200);
    });

    it('apagado, bloqueado o inexistente ya no abre', async () => {
      const form = await create();
      const open = (status: number) => api.get(`/api/v1/public/forms/${form.slug}`).expect(status);
      await open(200);
      vi.spyOn(app.get(SaasBillingService), 'isBlocked').mockReturnValueOnce(true);
      await open(404);
      await send('patch', `/forms/${form.id}`, { active: false }).expect(200);
      await open(404);
      await answer(form, stars(form, '5')).expect(404);
      await api.get('/api/v1/public/forms/no-existe').expect(404);
    });

    it('a un robot le contesta sin guardar nada', async () => {
      const form = await create();
      await answer(form, stars(form, '1'), { website: 'https://spam.test' }).expect(200);
      expect(await responses(form)).toHaveLength(0);
      expect(tasks()).toHaveLength(0);
    });

    it('frena muchas respuestas de la misma conexión, no las de otras', async () => {
      const form = await create();
      const from = (ip: string) =>
        answer(form, stars(form, '5')).set('X-Forwarded-For', `1.1.1.${counter}, ${ip}`);
      for (let i = 0; i < 30; i++) await from('9.9.9.9').expect(200);
      await from('9.9.9.9').expect(429);
      await from('8.8.8.8').expect(200);
    });
  });

  describe('Clientes y permisos', () => {
    it('guarda al cliente nuevo; solo acepta promociones si marcó la casilla', async () => {
      const form = await create('satisfaccion', { askPromos: true });
      await answer(form, stars(form, '5'), { name: 'Lupita Ríos', phone: PHONE }).expect(200);
      expect(customers()).toHaveLength(1);
      expect(customers()[0]).toMatchObject({ consentWhatsapp: false, consentRecords: {} });
      await answer(form, stars(form, '5'), {
        name: 'Beto',
        phone: '6690000003',
        email: 'Beto@Correo.mx',
        acceptsPromos: true,
      }).expect(200);
      expect(customers()[0]).toMatchObject({
        email: 'beto@correo.mx',
        consentRecords: {
          whatsapp: { granted: true, source: 'formulario', by: 'Beto' },
          email: { granted: true },
        },
      });
      expect((await responses(form))[0]!.customerId).toBe(customers()[0]!.id);
    });

    it('sin la opción de promociones, la casilla no cuenta', async () => {
      const form = await create();
      await answer(form, stars(form, '5'), {
        name: 'Beto',
        phone: PHONE,
        acceptsPromos: true,
      }).expect(200);
      expect(customers()[0]!.consentWhatsapp).toBe(false);
    });

    it('no cambia los datos de un cliente existente ni deshace su baja', async () => {
      const form = await create('satisfaccion', { askPromos: true });
      const save = (input: object) => send('post', '/crm/customers', input).expect(201);
      const { id } = (await save({ name: 'Lupita Ríos', phone: PHONE })).body.customer;
      const again = () =>
        answer(form, stars(form, '5'), {
          name: 'Otra persona',
          phone: `+52 ${PHONE}`,
          email: 'otra@correo.mx',
          acceptsPromos: true,
        }).expect(200);
      await save({ id, name: 'Lupita Ríos', unsubscribed: true });
      await again();
      expect(customers()).toHaveLength(1);
      expect(customers()[0]).toMatchObject({ name: 'Lupita Ríos', email: '', consentWhatsapp: false });
      await save({ id, name: 'Lupita Ríos', unsubscribed: false });
      await again();
      expect(customers()[0]!.consentRecords?.whatsapp).toMatchObject({ granted: true, source: 'formulario' });
      const { body } = await send('get', `/crm/customers/${id}/profile`).expect(200);
      expect(body.timeline[0].title).toContain('Contestó');
    });

    it('borrar clientes deja las respuestas sin nombre ni teléfono', async () => {
      const form = await create();
      await answer(form, stars(form, '5'), { name: 'Lupita Ríos', phone: PHONE }).expect(200);
      app.get(DataResetService).reset(org(), 'clientes', 'BORRAR', { userId: 'u', fullName: 'Ana' });
      expect((await responses(form))[0]).toMatchObject({ customerId: null, name: '', phone: '' });
    });

    it('se puede eliminar una respuesta, o el formulario con todas', async () => {
      const form = await create();
      await answer(form, stars(form, '5')).expect(200);
      await answer(form, stars(form, '4')).expect(200);
      const [last] = await responses(form);
      await send('delete', `/forms/${form.id}/responses/${last!.id}`).expect(200);
      expect(await responses(form)).toHaveLength(1);
      await send('delete', `/forms/${form.id}`).expect(200);
      expect(db().formResponsesByBranch![BRANCH_ID]).toHaveLength(0);
    });
  });

  describe('Calificaciones bajas', () => {
    it('crea una tarea urgente y avisa al propietario', async () => {
      const notify = vi.spyOn(app.get(OwnerAssistantService), 'notifyLowRating');
      const form = await create();
      await answer(form, stars(form, '4')).expect(200);
      expect(tasks()).toHaveLength(0);
      const low = { ...stars(form, '5'), [form.questions[1]!.id]: ['2'] };
      await answer(form, low, { name: 'Lupita Ríos', phone: PHONE }).expect(200);
      expect(tasks()).toHaveLength(1);
      expect(tasks()[0]).toMatchObject({ urgent: true, customerName: 'Lupita Ríos' });
      expect(tasks()[0]!.title).toContain('2 de 5');
      expect(tasks()[0]!.notes).toContain(PHONE);
      expect(notify).toHaveBeenCalledTimes(1);
    });

    it('con el aviso apagado no molesta', async () => {
      const form = await create('satisfaccion', { alertAt: 0 });
      await answer(form, stars(form, '1')).expect(200);
      expect(tasks()).toHaveLength(0);
    });

    it('una avalancha no llena la lista de tareas', async () => {
      const form = await create();
      for (let i = 0; i < 25; i++) await answer(form, stars(form, '1')).expect(200);
      expect(tasks()).toHaveLength(20);
    });
  });

  describe('Reseñas en Google', () => {
    const saveUrl = (url: string) => send('patch', '/forms/google-review', { url });

    it('solo guarda enlaces de Google', async () => {
      for (const url of [
        'https://malo.test',
        'http://g.page/r/abc',
        'https://google.com.malo.test/x',
        'https://g.page@malo.test/',
        'javascript:alert(1)',
      ]) {
        expect(isGoogleReviewUrl(url), url).toBe(false);
        await saveUrl(url).expect(400);
      }
      for (const url of [
        REVIEW,
        'https://search.google.com/local/writereview?placeid=abc',
        'https://maps.app.goo.gl/abc',
        'https://www.google.com.mx/maps/place/x',
      ]) {
        await saveUrl(url).expect(200);
      }
    });

    it('invita igual a quien calificó bien y a quien calificó mal', async () => {
      const form = await create('satisfaccion', { showReview: true });
      expect((await answer(form, stars(form, '5'))).body.googleReviewUrl).toBeNull();
      await saveUrl(REVIEW).expect(200);
      for (const value of ['1', '3', '5']) {
        expect((await answer(form, stars(form, value))).body.googleReviewUrl).toBe(REVIEW);
      }
    });

    it('la automatización pide el enlace, espera las horas y escribe una sola vez', async () => {
      const enable = () =>
        send('patch', '/automations', {
          recipe: 'resena_google',
          settings: { enabled: true, templateName: 'resena' },
          limits: { fromHour: 0, toHour: 24 },
        });
      await enable().expect(400);
      await saveUrl(REVIEW).expect(200);
      await enable().expect(200);
      await send('patch', '/ai-whatsapp/config', {
        whatsappProvider: 'whatsapp_cloud_api',
        rawSecret: 'token-de-prueba',
        metaAppSecret: 'a'.repeat(32),
        metaPhoneNumberId: '123456789',
        metaBusinessId: '987654321',
      }).expect(200);
      const { id } = (
        await send('post', '/crm/customers', { name: 'Lupita Ríos', phone: PHONE, consentWhatsapp: true })
      ).body.customer;
      const order = structuredClone(db().ordersByBranch[BRANCH_ID]![0]!);
      Object.assign(order, { id: 'order-resena', paidByCustomerId: id, paymentStatus: 'pagado' });
      delete order.removedAt;
      db().ordersByBranch[BRANCH_ID] = [order];
      const payment = structuredClone(Object.values(db().paymentsByBranch).flat()[0]!);
      const paidAgo = (hours: number) => {
        db().paymentsByBranch[BRANCH_ID] = [
          {
            ...payment,
            id: 'pay-resena',
            orderId: order.id,
            createdAt: new Date(Date.now() - hours * HOUR).toISOString(),
          },
        ];
      };
      const sweep = () => app.get(AutomationsService).sweep();
      paidAgo(1);
      await sweep();
      expect(sent).toHaveLength(0);
      paidAgo(3);
      await sweep();
      await sweep();
      expect(sent).toHaveLength(1);
      expect(JSON.stringify(sent[0])).toContain(REVIEW);
    });
  });

  it('resume por pregunta, aunque ya se haya quitado una opción', () => {
    const question = (id: string, kind: 'estrellas' | 'opcion', options: string[] = []) => ({
      id, kind, label: id, required: true, options, correct: null,
    });
    const reply = (star: string, option: string) => ({
      answers: [
        { questionId: 'a', label: 'a', kind: 'estrellas' as const, value: [star] },
        { questionId: 'b', label: 'b', kind: 'opcion' as const, value: [option] },
      ],
    });
    const list = [reply('5', 'Sí'), reply('2', 'Antes')];
    const [a, b] = summarizeForm(
      { questions: [question('a', 'estrellas'), question('b', 'opcion', ['Sí', 'No'])] },
      list,
    );
    expect(a).toMatchObject({ answered: 2, average: 3.5 });
    expect(b!.counts).toEqual([
      { label: 'Sí', count: 1 },
      { label: 'No', count: 0 },
      { label: 'Antes', count: 1 },
    ]);
    expect(averageRating(list)).toBe(3.5);
    expect(averageRating([])).toBeNull();
  });
});
