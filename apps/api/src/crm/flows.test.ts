import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  allFlowSteps,
  EMPTY_EMAIL,
  FLOW_TEMPLATES,
  nextFlowStep,
  type AutomationsState,
  type CustomerRecord,
  type FlowEnrollment,
  type FlowStep,
  type FlowSummary,
  type SaveFlowInput,
} from '@mesa-norte/contracts';
import request from 'supertest';
import { localClock } from '../common/local-clock';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { FlowsService } from './flows.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const PHONE = '6695550177';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const wait = (id: string, amount: number, unit: 'minutos' | 'horas' | 'dias'): FlowStep => ({
  id,
  kind: 'esperar',
  amount,
  unit,
});
const whatsapp = (id: string, text: string): FlowStep => ({
  id,
  kind: 'whatsapp',
  text,
  templateName: 'promo_restia',
  templateLanguage: 'es_MX',
});
const tag = (id: string, name: string, action: 'agregar' | 'quitar' = 'agregar'): FlowStep => ({
  id,
  kind: 'etiqueta',
  tag: name,
  action,
});
const email = (id: string): FlowStep => ({
  id,
  kind: 'correo',
  content: { ...EMPTY_EMAIL, subject: 'Hola {nombre}', body: 'Te esperamos en {negocio}.' },
});

describe('Flujos visuales', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let sent: Array<Record<string, any>>;
  let mails: any[];
  let mailStatus: number;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const branch = () => db().branches.find((b) => b.id === BRANCH_ID)!;
  const org = () => branch().organizationId;
  const engine = () => app.get(FlowsService);
  const send = (
    method: 'get' | 'post' | 'patch' | 'delete' | 'put',
    path: string,
    body?: object,
    token = owner,
  ) => {
    const req = api[method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Origin', 'https://restia.test');
    return body ? req.send(body) : req;
  };
  const later = (ms: number) => new Date(Date.now() + ms);
  const saveCustomer = async (input: object = {}): Promise<CustomerRecord> =>
    (
      await send('post', '/crm/customers', {
        name: 'Lupita Rios',
        phone: PHONE,
        email: 'lupita@correo.mx',
        consentWhatsapp: true,
        consentEmail: true,
        ...input,
      })
    ).body.customer;
  const customer = (id: string) => db().customersByOrg[org()]!.find((c) => c.id === id)!;
  const create = async (input: SaveFlowInput): Promise<FlowSummary> =>
    (await send('post', '/flows', { name: 'Prueba', ...input }).expect(201)).body.flow;
  const on = (id: string, enabled = true) => send('patch', `/flows/${id}/enabled`, { enabled });
  const start = async (input: SaveFlowInput) => {
    const flow = await create(input);
    await on(flow.id).expect(200);
    return flow;
  };
  const people = async (id: string): Promise<FlowEnrollment[]> =>
    (await send('get', `/flows/${id}/enrollments`).expect(200)).body.enrollments;
  const runs = async () => ((await send('get', '/automations')).body as AutomationsState).runs;
  const pay = (phone: string, cents: number, at = new Date()) => {
    const order = structuredClone(db().ordersByBranch[BRANCH_ID]![0]!);
    const id = `pedido-${Math.random()}`;
    Object.assign(order, {
      id,
      paidByCustomerId: db().customersByOrg[org()]!.find((c) => c.phone.endsWith(phone))!.id,
      paymentStatus: 'pagado',
      createdAt: at.toISOString(),
      paidAt: at.toISOString(),
    });
    db().ordersByBranch[BRANCH_ID]!.push(order);
    (db().paymentsByBranch[BRANCH_ID] ??= []).push({
      id: `pago-${id}`,
      orderId: id,
      amountAppliedCents: cents,
      createdAt: at.toISOString(),
    } as never);
  };

  beforeEach(async () => {
    sent = [];
    mails = [];
    mailStatus = 200;
    vi.stubEnv('RESTIA_API_ORIGIN', 'https://api.restia.test');
    vi.stubEnv('RESTIA_WEB_ORIGIN', 'https://restia.test');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status });
      if (url.includes('api.mailjet.com')) {
        if (url.includes('/REST/sender')) {
          return json(200, { Data: [{ Email: 'hola@brisa.mx', Name: 'Brisa', Status: 'Active' }] });
        }
        if (!url.includes('/send')) return json(200, { Data: [] });
        if (mailStatus !== 200) return json(mailStatus, {});
        mails.push(...body.Messages);
        return json(200, { Messages: body.Messages.map(() => ({ Status: 'success' })) });
      }
      if (/\/messages$/.test(url)) sent.push(body);
      return json(200, { messages: [{ id: `out-${sent.length}` }] });
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = (await api.post('/api/v1/auth/login').send({ email: 'ana@brisadelpuerto.mx' })).body.token;
    await send('patch', '/ai-whatsapp/config', {
      whatsappProvider: 'whatsapp_cloud_api',
      rawSecret: 'token-de-prueba',
      metaAppSecret: 'a'.repeat(32),
      metaPhoneNumberId: '123456789',
      metaBusinessId: '987654321',
    }).expect(200);
    await send('patch', '/automations', { limits: { fromHour: 0, toHour: 24 } }).expect(200);
    db().customersByOrg[org()] = [];
    db().reservationsByBranch[BRANCH_ID] = [];
    db().whatsappConversationsByBranch[BRANCH_ID] = [];
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const connectEmail = () =>
    send('put', '/email/connection', {
      apiKey: 'a'.repeat(32),
      apiSecret: 'b'.repeat(32),
      fromEmail: 'hola@brisa.mx',
      fromName: 'Brisa',
      replyTo: '',
      address: 'Malecón 100, Mazatlán, Sinaloa',
    }).expect(200);

  it('el recorrido entra y sale de las condiciones', () => {
    const steps: FlowStep[] = [
      { id: 'c', kind: 'condicion', test: 'compro', tag: '', cents: 0, yes: [tag('s', 'A')], no: [] },
      tag('fin', 'B'),
    ];
    expect(nextFlowStep(steps, 's')).toBe('fin');
    expect(nextFlowStep(steps, 'c')).toBe('fin');
    expect(nextFlowStep(steps, 'fin')).toBeNull();
    expect(nextFlowStep(steps, 'otro')).toBeUndefined();
  });

  it('las plantillas se guardan y se pueden encender', async () => {
    for (const t of FLOW_TEMPLATES) {
      const flow = await create({ name: t.name, once: t.once, trigger: t.trigger, steps: t.steps });
      expect(flow.steps).toEqual(t.steps);
      expect(new Set(allFlowSteps(flow.steps).map((s) => s.id)).size).toBe(allFlowSteps(t.steps).length);
      await on(flow.id).expect(200);
    }
  });

  it('incompleto se guarda, pero no se enciende', async () => {
    const flow = await create({ trigger: { kind: 'etiqueta' }, steps: [] });
    await on(flow.id).expect(400);
    await send('patch', `/flows/${flow.id}`, { trigger: { tag: 'VIP' } }).expect(200);
    await on(flow.id).expect(400);
    await send('patch', `/flows/${flow.id}`, { steps: [whatsapp('a', '')] }).expect(200);
    await on(flow.id).expect(400);
    await send('patch', `/flows/${flow.id}`, { steps: [whatsapp('a', 'Hola {nombre}')] }).expect(200);
    await on(flow.id).expect(200);
    await send('patch', `/flows/${flow.id}`, { steps: [] }).expect(400);
  });

  it('rechaza variables y pasos que no existen, y a quien no administra', async () => {
    const bad = (steps: unknown) => send('post', '/flows', { name: 'Prueba', steps } as object).expect(400);
    await bad([whatsapp('a', 'Hola {apellido}')]);
    await bad([{ id: 'a', kind: 'borrar' }]);
    await bad([wait('a', 0, 'dias')]);
    await bad([null]);
    await bad('x');
    const nest = (n: number): FlowStep => ({
      id: `c${n}`, kind: 'condicion', test: 'compro', tag: '', cents: 0,
      yes: n ? [nest(n - 1)] : [tag('x', 'X')], no: [],
    });
    await bad([nest(3)]);
    await bad(Array.from({ length: 31 }, (_, i) => tag(`t${i}`, 'X')));
    const waiter = (await api.post('/api/v1/auth/login').send({ email: 'carlos@brisadelpuerto.mx' })).body.token;
    await send('get', '/flows', undefined, waiter).expect(403);
  });

  it('un cliente nuevo espera, recibe el mensaje una vez y termina', async () => {
    await saveCustomer({ name: 'Ya estaba', phone: '6695550100', email: '' });
    await new Promise((r) => setTimeout(r, 5));
    const flow = await start({
      trigger: { kind: 'cliente_nuevo' },
      steps: [wait('a', 10, 'minutos'), whatsapp('b', 'Hola {nombre}, bienvenida a {negocio}')],
    });
    await saveCustomer();
    await engine().sweep();
    expect(await people(flow.id)).toMatchObject([{ customerName: 'Lupita Rios', stepId: 'a', waiting: true }]);
    const state = (await send('get', '/flows')).body;
    expect(state.flows[0]).toMatchObject({ active: 1, at: { a: 1 } });
    expect(state.flows[0].entered).toBeUndefined();
    await engine().sweep(later(5 * MINUTE));
    expect(sent).toHaveLength(0);
    await engine().sweep(later(11 * MINUTE));
    await engine().sweep(later(20 * MINUTE));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'template', template: { name: 'promo_restia' } });
    expect((await people(flow.id))[0]).toMatchObject({ status: 'terminado' });
    expect((await runs())[0]).toMatchObject({ recipe: 'flujo', flowName: 'Prueba', status: 'hecho' });
  });

  it('la compra mínima decide quién entra y no repite la misma cuenta', async () => {
    const { id } = await saveCustomer();
    pay(PHONE, 90_000, new Date(Date.now() - HOUR));
    const flow = await start({ trigger: { kind: 'compra', minCents: 50_000 }, steps: [tag('a', 'Compró')] });
    await engine().sweep();
    expect(await people(flow.id)).toHaveLength(0);
    pay(PHONE, 20_000, later(1000));
    await engine().sweep(later(2000));
    expect(await people(flow.id)).toHaveLength(0);
    pay(PHONE, 60_000, later(3000));
    await engine().sweep(later(4000));
    await engine().sweep(later(5000));
    expect(await people(flow.id)).toHaveLength(1);
    expect(customer(id).tags).toContain('Compró');
  });

  it('la etiqueta mete a quien la recibe después, y otra vez si se la vuelven a poner', async () => {
    await saveCustomer({ name: 'Antes', phone: '6695550100', email: '', tags: ['VIP'] });
    const { id } = await saveCustomer();
    const flow = await start({ trigger: { kind: 'etiqueta', tag: 'vip' }, steps: [tag('a', 'VIP', 'quitar')] });
    await engine().sweep();
    expect(await people(flow.id)).toHaveLength(0);
    for (let i = 0; i < 5; i += 1) {
      await send('post', '/crm/customers', { id, name: 'Lupita Rios', tags: ['VIP'] });
      await engine().sweep();
      await engine().sweep();
    }
    // Más de tres veces al día es un flujo girando sin fin
    expect(await people(flow.id)).toHaveLength(3);
  });

  it('la condición lleva por el Sí a quien volvió a comprar y por el No a los demás', async () => {
    const a = await saveCustomer();
    const b = await saveCustomer({ name: 'Beto', phone: '6695550100', email: '' });
    const flow = await start({
      trigger: { kind: 'etiqueta', tag: 'Promo' },
      steps: [
        wait('w', 2, 'dias'),
        { id: 'c', kind: 'condicion', test: 'compro', tag: '', cents: 0, yes: [tag('s', 'Volvió')], no: [tag('n', 'Perdido')] },
        tag('f', 'Listo'),
      ],
    });
    for (const c of [a, b]) await send('post', '/crm/customers', { id: c.id, name: c.name, tags: ['Promo'] });
    await engine().sweep();
    pay(PHONE, 10_000, later(DAY));
    await engine().sweep(later(2 * DAY + HOUR));
    expect(customer(a.id).tags).toEqual(['Promo', 'Volvió', 'Listo']);
    expect(customer(b.id).tags).toEqual(['Promo', 'Perdido', 'Listo']);
    expect((await people(flow.id)).every((e) => e.status === 'terminado')).toBe(true);
  });

  it('crea la tarea con el nombre del cliente', async () => {
    const { id } = await saveCustomer();
    const flow = await start({
      steps: [
        { id: 't', kind: 'tarea', title: 'Llamar a {nombre}', notes: '', urgent: true, dueHours: 24, assigneeId: 'nadie' },
      ],
    });
    await send('post', `/flows/${flow.id}/enrollments`, { customerId: id }).expect(201);
    expect(db().tasksByBranch![BRANCH_ID]![0]).toMatchObject({
      title: 'Llamar a Lupita Rios', urgent: true, customerId: id, assigneeId: '',
    });
  });

  it('el correo sale una vez, con baja, y espera si Mailjet falla', async () => {
    await connectEmail();
    const { id } = await saveCustomer();
    const flow = await start({ steps: [email('m'), tag('f', 'Avisado')] });
    mailStatus = 401;
    await send('post', `/flows/${flow.id}/enrollments`, { customerId: id }).expect(201);
    expect((await people(flow.id))[0]).toMatchObject({ status: 'activo', stepId: 'm' });
    expect((await people(flow.id))[0]!.heldSince).not.toBeNull();
    mailStatus = 200;
    await engine().sweep(later(10 * MINUTE));
    await engine().sweep(later(20 * MINUTE));
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ To: [{ Email: 'lupita@correo.mx' }] });
    expect(mails[0].Headers['List-Unsubscribe']).toContain('https://');
    expect(customer(id).tags).toContain('Avisado');
    const run = (await runs()).find((r) => r.channel === 'correo')!;
    expect(run).toMatchObject({ status: 'hecho', flowName: 'Prueba' });
  });

  it('sin respuesta de Mailjet no se repite el correo', async () => {
    await connectEmail();
    const { id } = await saveCustomer();
    const flow = await start({ steps: [email('m')] });
    mailStatus = 500;
    await send('post', `/flows/${flow.id}/enrollments`, { customerId: id }).expect(201);
    mailStatus = 200;
    await engine().sweep(later(10 * MINUTE));
    const run = (await runs()).find((r) => r.channel === 'correo')!;
    expect([run.status, mails.length]).toEqual(run.status === 'fallido' ? ['fallido', 0] : ['hecho', 1]);
  });

  it('sin permiso se salta el mensaje y sigue; con la baja se detiene', async () => {
    const { id } = await saveCustomer({ consentWhatsapp: false, consentEmail: false });
    const flow = await start({
      steps: [whatsapp('a', 'Hola {nombre}'), email('b'), tag('c', 'Pasó'), wait('d', 1, 'dias'), tag('e', 'No')],
    });
    await send('post', `/flows/${flow.id}/enrollments`, { customerId: id }).expect(201);
    expect(sent).toHaveLength(0);
    expect(mails).toHaveLength(0);
    expect((await runs()).map((r) => r.status)).toEqual(['omitido', 'omitido']);
    expect(customer(id).tags).toContain('Pasó');
    await send('post', `/flows/${flow.id}/enrollments`, { customerId: id }).expect(409);
    customer(id).unsubscribed = true;
    await engine().sweep(later(2 * DAY));
    expect((await people(flow.id))[0]).toMatchObject({ status: 'detenido' });
    expect(customer(id).tags).not.toContain('No');
    await send('post', `/flows/${flow.id}/enrollments`, { customerId: id }).expect(409);
  });

  it('respeta el horario y, si no puede salir en 14 días, sigue sin el mensaje', async () => {
    const hour = Number(localClock(new Date(), branch().timezone).time.slice(0, 2));
    const from = (hour + 6) % 23;
    await send('patch', '/automations', { limits: { fromHour: from, toHour: from + 1 } }).expect(200);
    const { id } = await saveCustomer();
    const flow = await start({ steps: [whatsapp('a', 'Hola {nombre}'), tag('b', 'Fin')] });
    await send('post', `/flows/${flow.id}/enrollments`, { customerId: id }).expect(201);
    expect(sent).toHaveLength(0);
    expect((await people(flow.id))[0]).toMatchObject({ detail: 'Espera el horario de envío.' });
    await engine().sweep(later(14 * DAY));
    expect(sent).toHaveLength(0);
    expect(customer(id).tags).toContain('Fin');
  });

  it('apagarlo saca a todos; quitar el paso, a quien iba en él', async () => {
    const { id } = await saveCustomer();
    const flow = await start({ steps: [wait('a', 1, 'dias'), tag('b', 'X')] });
    const enroll = () => send('post', `/flows/${flow.id}/enrollments`, { customerId: id });
    await enroll().expect(201);
    await on(flow.id, false).expect(200);
    expect((await people(flow.id))[0]).toMatchObject({ status: 'detenido' });
    await enroll().expect(409);
    await on(flow.id).expect(200);
    await enroll().expect(201);
    await send('patch', `/flows/${flow.id}`, { steps: [tag('b', 'X')] }).expect(200);
    await engine().sweep(later(2 * DAY));
    expect((await people(flow.id)).map((e) => e.status)).toEqual(['detenido', 'detenido']);
    expect(customer(id).tags ?? []).not.toContain('X');
  });

  it('se puede sacar a un cliente y borrar el flujo con su historial', async () => {
    const { id } = await saveCustomer();
    const flow = await start({ steps: [wait('a', 1, 'dias')] });
    await send('post', `/flows/${flow.id}/enrollments`, { customerId: id }).expect(201);
    const [e] = await people(flow.id);
    await send('post', `/flows/${flow.id}/enrollments/${e!.id}/stop`).expect(200);
    expect((await people(flow.id))[0]).toMatchObject({ status: 'detenido', detail: 'Lo sacó tu equipo.' });
    await send('delete', `/flows/${flow.id}`).expect(200);
    expect(db().flowEnrollmentsByBranch![BRANCH_ID]).toHaveLength(0);
    await send('get', `/flows/${flow.id}/enrollments`).expect(404);
  });

  it('cumpleaños entra una vez al año', async () => {
    const { date } = localClock(new Date(), branch().timezone);
    await saveCustomer({ birthday: date.slice(5) });
    const flow = await start({ trigger: { kind: 'cumpleanos' }, steps: [tag('a', 'Festejado')] });
    await engine().sweep();
    await engine().sweep(later(MINUTE));
    expect(await people(flow.id)).toHaveLength(1);
  });

  it('entran de a poco cuando hay muchos', async () => {
    const flow = await start({ trigger: { kind: 'cliente_nuevo' }, steps: [wait('a', 1, 'dias')] });
    for (let i = 0; i < 25; i += 1) {
      await saveCustomer({ name: `Cliente ${i}`, phone: `66955502${String(i).padStart(2, '0')}`, email: '' });
    }
    await engine().sweep();
    expect(await people(flow.id)).toHaveLength(20);
    await engine().sweep();
    expect(await people(flow.id)).toHaveLength(25);
  });
});
