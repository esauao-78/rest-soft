import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { CustomerRecord, EmailCampaignSummary, EmailState } from '@mesa-norte/contracts';
import request from 'supertest';
import { fromWallMs, localClock, wallMs } from '../common/local-clock';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { EmailCampaignsService } from './email-campaigns.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const KEYS = { apiKey: 'a'.repeat(32), apiSecret: 'b'.repeat(32) };
const CONNECTION = {
  ...KEYS,
  fromEmail: 'hola@brisa.mx',
  fromName: 'Brisa del Puerto',
  replyTo: 'dueno@brisa.mx',
  address: 'Malecón 100, Mazatlán, Sinaloa',
};
const CONTENT = {
  subject: 'Hola {nombre}, 2x1 en {negocio}',
  body: 'Ven este <b>miércoles</b>.\n\nTe esperamos.',
  buttonText: 'Reservar',
  buttonUrl: 'https://restia.test/reservar?a=1&b=2',
};

interface Call {
  method: string;
  path: string;
  auth: string;
  body: any;
}

describe('Correos con Mailjet', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let calls: Call[];
  let hooks: Array<Record<string, unknown>>;
  /** Respuesta de Mailjet al enviar; null = la normal */
  let reply: ((body: any) => { status: number; body: unknown } | 'caida') | null;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const org = () => db().branches.find((b) => b.id === BRANCH_ID)!.organizationId;
  const engine = () => app.get(EmailCampaignsService);
  const sent = () =>
    calls.filter((c) => c.path === '/v3.1/send').flatMap((c) => c.body.Messages as any[]);
  const send = (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: object, token = owner) => {
    const req = api[method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Origin', 'https://restia.test');
    return body ? req.send(body) : req;
  };
  const login = async (email: string) =>
    (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
  const addCustomer = async (name: string, input: object = {}): Promise<CustomerRecord> =>
    (
      await send('post', '/crm/customers', {
        name,
        email: `${name.toLowerCase().replace(/\W/g, '')}@correo.mx`,
        consentEmail: true,
        ...input,
      })
    ).body.customer;
  const customer = (id: string) => db().customersByOrg[org()]!.find((c) => c.id === id)!;
  const connect = () => send('put', '/email/connection', CONNECTION).expect(200);
  const draft = async (input: object = {}): Promise<EmailCampaignSummary> =>
    (await send('post', '/email/campaigns', { name: 'Miércoles', content: CONTENT, ...input }).expect(201))
      .body.campaign;
  const saved = (id: string) => db().emailCampaignsByBranch![BRANCH_ID]!.find((c) => c.id === id)!;
  const launch = (id: string, scheduledFor?: string) =>
    send('post', `/email/campaigns/${id}/launch`, { scheduledFor });
  /** Espera a que termine el envío que empezó la petición */
  const settle = async (id: string) =>
    vi.waitFor(() => {
      expect(saved(id).recipients.some((r) => r.status === 'enviando')).toBe(false);
      expect((engine() as any).sweeping).toBe(false);
    });
  const optOutPath = (message: any) =>
    new URL(String(message.Headers['List-Unsubscribe']).slice(1, -1)).pathname;

  beforeEach(async () => {
    calls = [];
    hooks = [];
    reply = null;
    vi.stubEnv('RESTIA_API_ORIGIN', 'https://api.restia.test');
    vi.stubEnv('RESTIA_WEB_ORIGIN', 'https://restia.test');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
      const method = init?.method ?? 'GET';
      const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status });
      if (url.hostname !== 'api.mailjet.com') return json(200, {});
      const auth = (init?.headers as Record<string, string>).Authorization!;
      calls.push({ method, path: url.pathname, auth, body });
      if (!auth.endsWith(Buffer.from(`${KEYS.apiKey}:${KEYS.apiSecret}`).toString('base64'))) {
        return json(401, {});
      }
      if (url.pathname.startsWith('/v3/REST/sender')) {
        return json(200, {
          Data: [
            { Email: 'hola@brisa.mx', Name: 'Brisa', Status: 'Active' },
            { Email: 'nuevo@brisa.mx', Name: '', Status: 'Inactive' },
            { Email: '*@puerto.mx', Name: '', Status: 'Active' },
          ],
        });
      }
      if (url.pathname.startsWith('/v3/REST/eventcallbackurl')) {
        if (method === 'POST') hooks.push({ ID: hooks.length + 1, ...body });
        if (method === 'DELETE') hooks = hooks.filter((h) => h.ID !== Number(url.pathname.split('/').at(-1)));
        return json(200, { Data: hooks });
      }
      const custom = reply?.(body);
      if (custom === 'caida') throw new Error('sin red');
      if (custom) return json(custom.status, custom.body);
      return json(200, { Messages: body.Messages.map(() => ({ Status: 'success' })) });
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = await login('ana@brisadelpuerto.mx');
    db().customersByOrg[org()] = [];
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('Conexión', () => {
    it('guarda las claves cifradas y nunca las devuelve', async () => {
      const { body } = await connect();
      expect(body.connection).toMatchObject({ maskedKey: '****aaaa', fromEmail: 'hola@brisa.mx', tracking: true });
      const answer = JSON.stringify([body, (await send('get', '/email').expect(200)).body]);
      expect(answer).not.toContain(KEYS.apiKey);
      expect(answer).not.toContain(KEYS.apiSecret);
      expect(JSON.stringify(db())).not.toContain(KEYS.apiSecret);
    });

    it('rechaza claves equivocadas y remitentes sin verificar', async () => {
      await send('put', '/email/connection', { ...CONNECTION, apiSecret: 'x'.repeat(32) }).expect(400);
      const { body } = await send('put', '/email/connection', {
        ...CONNECTION,
        fromEmail: 'nuevo@brisa.mx',
      }).expect(400);
      expect(body.message).toContain('todavía no está verificado');
      expect(db().emailConnectionByOrg?.[org()]).toBeUndefined();
      await send('put', '/email/connection', { ...CONNECTION, fromEmail: 'avisos@puerto.mx' }).expect(200);
    });

    it('no cambia los avisos que ya usa otro sistema, y al desconectar quita solo los suyos', async () => {
      hooks = [{ ID: 90, EventType: 'open', Url: 'https://otro.test/avisos', Version: '1' }];
      const { body } = await connect();
      expect(body.connection.tracking).toBe(false);
      expect(body.connection.trackingDetail).toContain('otro sistema');
      expect(hooks).toHaveLength(6);
      await send('delete', '/email/connection').expect(200);
      expect(hooks).toEqual([expect.objectContaining({ ID: 90, Url: 'https://otro.test/avisos' })]);
      expect(db().encryptedProviderSecrets?.[`org:${org()}:mailjet`]).toBeUndefined();
    });

    it('la cuenta solo la cambia el dueño y un mesero no entra', async () => {
      const waiter = await login('carlos@brisadelpuerto.mx');
      await send('get', '/email', undefined, waiter).expect(403);
      await send('put', '/email/connection', CONNECTION, waiter).expect(403);
    });
  });

  describe('Campañas', () => {
    it('solo le llega a quien aceptó correos, una vez por dirección y sin ver a los demás', async () => {
      await connect();
      await addCustomer('Lupita Rios');
      await addCustomer('Repetida', { email: 'LupitaRios@correo.mx' });
      await addCustomer('Sin permiso', { consentEmail: false });
      await addCustomer('De baja', { unsubscribed: true });
      await addCustomer('Sin correo', { email: '' });
      const { id } = await draft();
      await launch(id).expect(200);
      await settle(id);
      expect(sent()).toHaveLength(1);
      const [message] = sent();
      expect(message.To).toEqual([{ Email: 'lupitarios@correo.mx', Name: expect.any(String) }]);
      expect(saved(id).status).toBe('enviada');
      await engine().sweep();
      expect(sent()).toHaveLength(1);
    });

    it('personaliza, escapa el HTML e incluye dirección y baja', async () => {
      await connect();
      await addCustomer('Lupita Rios');
      const { id } = await draft();
      await launch(id);
      await settle(id);
      const [message] = sent();
      expect(message.Subject).toMatch(/^Hola Lupita, 2x1 en /);
      expect(message.HTMLPart).toContain('&lt;b&gt;miércoles&lt;/b&gt;');
      expect(message.HTMLPart).toContain('https://restia.test/reservar?a=1&amp;b=2');
      expect(message.HTMLPart).toContain('Malecón 100');
      expect(message.HTMLPart).toContain('https://restia.test/baja/');
      expect(message.TextPart).toContain('Dejar de recibir correos: https://restia.test/baja/');
      expect(message.Headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    });

    it('filtra por grupo y etiqueta', async () => {
      await connect();
      await addCustomer('Ana Uno', { tags: ['VIP'] });
      await addCustomer('Ana Dos');
      const state = (await send('get', '/email')).body as EmailState;
      expect(state.reach).toMatchObject({ todos: 2, nuevos: 2, frecuentes: 0 });
      expect(state.tags).toEqual([{ tag: 'VIP', count: 1 }]);
      const vip = await draft({ audience: { segment: 'nuevos', tag: 'vip' } });
      await launch(vip.id);
      await settle(vip.id);
      expect(sent().map((m) => m.To[0].Email)).toEqual(['anauno@correo.mx']);
      const none = await draft({ audience: { segment: 'frecuentes' } });
      await launch(none.id).expect(400);
    });

    it('manda por tandas de 50', async () => {
      await connect();
      const base = await addCustomer('Base Uno');
      db().customersByOrg[org()] = Array.from({ length: 120 }, (_, i) => ({
        ...base,
        id: `c-${i}`,
        email: `c${i}@correo.mx`,
      }));
      const { id } = await draft();
      await launch(id);
      await settle(id);
      expect(calls.filter((c) => c.path === '/v3.1/send').map((c) => c.body.Messages.length)).toEqual([50, 50, 20]);
      const [campaign] = ((await send('get', '/email')).body as EmailState).campaigns;
      expect(campaign!.stats).toMatchObject({ total: 120, sent: 120, pending: 0 });
      expect(campaign).not.toHaveProperty('recipients');
    });

    it('programada: sale a su hora, con el permiso que tenga en ese momento', async () => {
      await connect();
      const first = await addCustomer('Ana Uno');
      await addCustomer('Ana Dos');
      const branch = db().branches.find((b) => b.id === BRANCH_ID)!;
      const now = localClock(new Date(), branch.timezone);
      const later = fromWallMs(wallMs(now.date, now.time) + 2 * 3_600_000);
      const { id } = await draft();
      await launch(id, '2020-01-01T10:00').expect(400);
      await launch(id, '2030-02-31T10:00').expect(400);
      await launch(id, `${later.date}T${later.time}`).expect(200);
      await send('patch', `/email/campaigns/${id}`, { name: 'Otro' }).expect(409);
      await engine().sweep();
      expect(sent()).toHaveLength(0);
      await send('post', '/crm/customers', { id: first.id, name: 'Ana Uno', consentEmail: false });
      await engine().sweep(new Date(Date.now() + 2 * 3_600_000 + 60_000));
      expect(sent().map((m) => m.To[0].Email)).toEqual(['anados@correo.mx']);
    });

    it('si Mailjet pide esperar, no pierde a nadie; si rechaza la cuenta, se detiene', async () => {
      await connect();
      await addCustomer('Ana Uno');
      const { id } = await draft();
      reply = () => ({ status: 429, body: {} });
      await launch(id);
      await settle(id);
      expect(saved(id)).toMatchObject({ status: 'enviando', recipients: [{ status: 'pendiente' }] });
      reply = () => ({ status: 403, body: { ErrorMessage: 'account blocked' } });
      await engine().sweep();
      expect(saved(id)).toMatchObject({ status: 'detenida', recipients: [{ status: 'pendiente' }] });
      reply = null;
      await send('post', `/email/campaigns/${id}/status`, { action: 'continuar' }).expect(200);
      await settle(id);
      expect(saved(id).status).toBe('enviada');
    });

    it('sin respuesta clara no repite el correo', async () => {
      await connect();
      await addCustomer('Ana Uno');
      const { id } = await draft();
      reply = () => 'caida';
      await launch(id);
      await settle(id);
      reply = null;
      await send('post', `/email/campaigns/${id}/status`, { action: 'continuar' });
      await settle(id);
      expect(sent()).toHaveLength(1);
      expect(saved(id).recipients[0]).toMatchObject({ status: 'fallido' });
      expect(saved(id).recipients[0]!.detail).toContain('Puede que sí haya llegado');
    });

    it('un reinicio a la mitad no manda dos veces', async () => {
      await connect();
      await addCustomer('Ana Uno');
      const { id } = await draft();
      Object.assign(saved(id), {
        status: 'enviando',
        recipients: [{ customerId: 'x', name: 'X', email: 'x@correo.mx', status: 'enviando', detail: '' }],
      });
      engine().closeInterrupted();
      expect(saved(id).recipients[0]!.status).toBe('fallido');
    });

    it('la prueba llega solo a la dirección indicada y el borrador incompleto no sale', async () => {
      await send('post', '/email/test', { content: CONTENT, to: 'yo@brisa.mx' }).expect(409);
      await connect();
      await addCustomer('Ana Uno');
      await send('post', '/email/test', { content: CONTENT, to: 'yo@brisa.mx' }).expect(200);
      expect(sent()).toHaveLength(1);
      expect(sent()[0]).toMatchObject({ To: [{ Email: 'yo@brisa.mx' }], Subject: expect.stringMatching(/^Prueba: /) });
      const { id } = await draft({ content: { subject: 'Solo asunto' } });
      await launch(id).expect(400);
      await send('post', '/email/campaigns', { content: { ...CONTENT, buttonUrl: 'javascript:alert(1)' } }).expect(400);
      await send('post', '/email/campaigns', { content: { ...CONTENT, body: 'Hola {apellido}' } }).expect(400);
    });
  });

  describe('Después del envío', () => {
    const sendOne = async () => {
      await connect();
      const c = await addCustomer('Lupita Rios');
      const { id } = await draft();
      await launch(id);
      await settle(id);
      const hook = new URL(String(hooks[0]!.Url)).pathname;
      return { c, id, hook, message: sent()[0] };
    };

    it('abrir el enlace no da de baja; confirmar sí, y solo de correos', async () => {
      const { c, id, message } = await sendOne();
      await send('post', '/crm/customers', { id: c.id, name: c.name, consentWhatsapp: true });
      const path = optOutPath(message);
      const { body } = await api.get(path).expect(200);
      expect(body).toMatchObject({ email: 'l•••@correo.mx', done: false });
      await api.post(path).type('form').send('List-Unsubscribe=One-Click').expect(200);
      expect(customer(c.id).consentRecords).toMatchObject({
        email: { granted: false, source: 'correo' },
        whatsapp: { granted: true },
      });
      expect(saved(id).recipients[0]!.unsubscribed).toBe(true);
      expect((await api.get(path)).body.done).toBe(true);
      const again = await draft();
      await launch(again.id).expect(400);
    });

    it('un enlace de baja alterado no sirve', async () => {
      const { message } = await sendOne();
      const path = optOutPath(message);
      await api.post(`${path.slice(0, -2)}xx`).expect(404);
      await api.post('/api/v1/public/email-baja/nada').expect(404);
    });

    it('cuenta aperturas y clics, y deja de escribir a lo que rebota', async () => {
      const { c, id, hook, message } = await sendOne();
      const event = (event: string, extra: object = {}) => ({
        event,
        email: 'lupitarios@correo.mx',
        CustomID: message.CustomID,
        ...extra,
      });
      await api.post(`${hook}x`).send([event('open')]).expect(404);
      await api.post(hook).send([event('open'), event('click'), { event: 'open' }, null]).expect(200);
      expect(saved(id).recipients[0]).toMatchObject({ opened: true, clicked: true });
      await api.post(hook).send(event('bounce', { hard_bounce: true })).expect(200);
      await launch((await draft()).id).expect(400);
      // Al corregir la dirección vuelve a recibir
      await send('post', '/crm/customers', { id: c.id, name: c.name, email: 'nueva@correo.mx' });
      await launch((await draft()).id).expect(200);
    });

    it('marcarlo como no deseado quita el permiso', async () => {
      const { c, hook, message } = await sendOne();
      await api.post(hook).send([{ event: 'spam', CustomID: message.CustomID }]).expect(200);
      expect(customer(c.id).consentRecords?.email?.granted).toBe(false);
    });
  });
});
