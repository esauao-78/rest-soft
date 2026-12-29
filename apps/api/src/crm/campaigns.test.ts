import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  renderCampaign,
  type CampaignReach,
  type CampaignRecipient,
  type CampaignReport,
  type CampaignsState,
  type CustomerRecord,
  type MessageCampaignSummary,
  type SaveMessageCampaignInput,
  type SharedLink,
} from '@mesa-norte/contracts';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { MessageCampaignsService } from './message-campaigns.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const APP_SECRET = 'c'.repeat(32);

describe('Campañas de mensajes y ventas generadas', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let sent: Array<{ url: string; body: Record<string, any> }>;
  let mails: any[];
  let status: number;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const org = () => db().branches.find((b) => b.id === BRANCH_ID)!.organizationId;
  const engine = () => app.get(MessageCampaignsService);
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
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  let phones = 0;
  const addCustomer = async (name: string, input: object = {}): Promise<CustomerRecord> =>
    (
      await send('post', '/crm/customers', {
        name,
        phone: `66955${String(10_000 + (phones += 1))}`,
        email: `c${phones}@correo.mx`,
        consentWhatsapp: true,
        consentEmail: true,
        ...input,
      })
    ).body.customer;
  const wrote = (c: CustomerRecord, at: string) =>
    db().whatsappConversationsByBranch[BRANCH_ID]!.push({
      id: `conv-${c.id}`,
      organizationId: org(),
      branchId: BRANCH_ID,
      customerPhone: `+52${c.phone.replace(/\D/g, '').slice(-10)}`,
      customerName: c.name,
      botPaused: false,
      messages: [{ id: `m-${c.id}`, direction: 'inbound', content: 'Hola', createdAt: at, sequence: 1 }],
    } as never);
  const create = async (
    input: SaveMessageCampaignInput,
  ): Promise<{ campaign: MessageCampaignSummary; reach: CampaignReach }> =>
    (await send('post', '/campaigns', { name: 'Prueba', text: 'Hola {nombre}', ...input }).expect(201))
      .body;
  const launch = (id: string, scheduledFor?: string) =>
    send('post', `/campaigns/${id}/launch`, { scheduledFor });
  const settled = () => vi.waitFor(() => expect((engine() as any).sweeping).toBe(false));
  const state = async (): Promise<CampaignsState> => (await send('get', '/campaigns').expect(200)).body;
  const get = async (id: string) => (await state()).campaigns.find((c) => c.id === id)!;
  const people = async (id: string): Promise<CampaignRecipient[]> =>
    (await send('get', `/campaigns/${id}/recipients`).expect(200)).body.recipients;
  const report = async (days = 30): Promise<CampaignReport> =>
    (await send('get', `/campaigns/report?days=${days}`).expect(200)).body;
  const sale = (cents: number, extra: object = {}, at = new Date().toISOString()) => {
    const id = `pedido-${Math.random()}`;
    db().ordersByBranch[BRANCH_ID]!.push({
      ...structuredClone(db().ordersByBranch[BRANCH_ID]![0]!),
      id,
      customer: null,
      paidByCustomerId: undefined,
      coupon: null,
      paymentStatus: 'pagado',
      createdAt: at,
      ...extra,
    });
    (db().paymentsByBranch[BRANCH_ID] ??= []).push({
      id: `pago-${id}`,
      orderId: id,
      amountAppliedCents: cents,
      createdAt: at,
    } as never);
    return id;
  };
  const storePath = () => `/tienda?slug=${encodeURIComponent(db().storefrontByBranch[BRANCH_ID]!.slug)}`;

  beforeEach(async () => {
    sent = [];
    mails = [];
    status = 200;
    vi.stubEnv('RESTIA_API_ORIGIN', 'https://api.restia.test');
    vi.stubEnv('RESTIA_WEB_ORIGIN', 'https://restia.test');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      const json = (code: number, data: unknown) => new Response(JSON.stringify(data), { status: code });
      if (url.includes('api.mailjet.com')) {
        if (url.includes('/REST/sender')) {
          return json(200, { Data: [{ Email: 'hola@brisa.mx', Name: 'Brisa', Status: 'Active' }] });
        }
        if (!url.includes('/send')) return json(200, { Data: [] });
        mails.push(...body.Messages);
        return json(200, { Messages: body.Messages.map(() => ({ Status: 'success' })) });
      }
      if (/\/messages$/.test(url)) {
        if (status === 0) throw new Error('sin respuesta');
        if (status !== 200) return json(status, { error: { code: 100 } });
        sent.push({ url, body });
        return json(200, { messages: [{ id: `out-${sent.length}` }], message_id: `out-${sent.length}` });
      }
      if (url.includes('/me?')) {
        return json(200, {
          id: 'pagina1',
          name: 'Brisa del Puerto',
          instagram_business_account: { id: 'ig1', username: 'brisa' },
        });
      }
      if (url.includes('?fields=name')) return json(200, { name: 'Lupita Ríos' });
      return json(200, { success: true });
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
    db().paymentsByBranch[BRANCH_ID] = [];
    db().refundsByBranch[BRANCH_ID] = [];
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('arma el texto con y sin nombre, y agrega el enlace', () => {
    const v = { nombre: 'Lupita Ríos', negocio: 'Brisa', enlace: '' };
    expect(renderCampaign('Hola {nombre}!', v)).toBe('Hola Lupita!');
    expect(renderCampaign('Hola {nombre}!', { ...v, nombre: '' })).toBe('Hola!');
    expect(renderCampaign('Ven a {negocio}', { ...v, enlace: 'https://x' })).toBe('Ven a Brisa\n\nhttps://x');
    expect(renderCampaign('Pide en {enlace} hoy', { ...v, enlace: 'https://x' })).toBe('Pide en https://x hoy');
  });

  it('con Meta escribe a quien puede: texto en la ventana de 24 horas y plantilla a los demás', async () => {
    const near = await addCustomer('Lupita Ríos');
    await addCustomer('Beto Luna');
    await addCustomer('Sin Permiso', { consentWhatsapp: false });
    wrote(near, ago(HOUR));
    const { campaign, reach } = await create({ path: storePath() });
    expect(reach).toEqual({ ready: 1, resting: 0, needTemplate: 1, attended: 0 });
    await launch(campaign.id).expect(200);
    await settled();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.text.body).toBe(
      `Hola Lupita\n\nhttps://restia.test/l/${campaign.link!.code}\n\nResponde BAJA para no recibir promociones.`,
    );
    expect(await get(campaign.id)).toMatchObject({ status: 'enviada', stats: { sent: 1, total: 1 } });

    const second = await create({ templateName: 'promo_restia' });
    // Lupita acaba de recibir una promoción: descansa
    expect(second.reach).toEqual({ ready: 1, resting: 1, needTemplate: 0, attended: 0 });
    await launch(second.campaign.id).expect(200);
    await settled();
    expect(sent[1]!.body.template).toMatchObject({ name: 'promo_restia', language: { code: 'es_MX' } });
    expect(sent[1]!.body.template.components[0].parameters.map((p: any) => p.text)[0]).toBe('Beto');
    await launch(second.campaign.id).expect(409);
  });

  it('anota si se entregó, se leyó o falló', async () => {
    await addCustomer('Lupita');
    const { campaign } = await create({ templateName: 'promo' });
    await launch(campaign.id).expect(200);
    await settled();
    engine().status(org(), BRANCH_ID, 'out-1', 'read');
    expect((await get(campaign.id)).stats).toMatchObject({ delivered: 1, read: 1 });
    engine().status('otra', BRANCH_ID, 'out-1', 'failed');
    expect((await get(campaign.id)).stats.failed).toBe(0);
    engine().status(org(), BRANCH_ID, 'out-1', 'failed');
    expect((await get(campaign.id)).stats.failed).toBe(1);
  });

  it('se detiene si WhatsApp rechaza todo y continúa sin repetir a nadie', async () => {
    for (const name of ['Ana', 'Beto', 'Carla', 'Dani']) await addCustomer(name);
    const { campaign } = await create({ templateName: 'no_existe' });
    status = 400;
    await launch(campaign.id).expect(200);
    await settled();
    expect(await get(campaign.id)).toMatchObject({ status: 'detenida', stats: { pending: 4, failed: 0 } });
    status = 200;
    await send('post', `/campaigns/${campaign.id}/status`, { action: 'continuar' }).expect(200);
    await settled();
    expect(sent).toHaveLength(4);
    expect(new Set(sent.map((s) => s.body.to)).size).toBe(4);
    expect((await get(campaign.id)).status).toBe('enviada');
  });

  it('un envío sin respuesta no se repite', async () => {
    await addCustomer('Ana');
    const { campaign } = await create({ templateName: 'promo' });
    status = 0;
    await launch(campaign.id).expect(200);
    await settled();
    status = 200;
    await engine().sweep();
    expect(sent).toHaveLength(0);
    expect((await people(campaign.id))[0]).toMatchObject({ status: 'fallido' });
  });

  it('respeta el horario, la baja antes de salir y la fecha programada', async () => {
    const ana = await addCustomer('Ana');
    await addCustomer('Beto');
    const { campaign } = await create({ templateName: 'promo' });
    await launch(campaign.id, '2020-01-01T10:00').expect(400);
    await launch(campaign.id, '2099-02-30T10:00').expect(400);
    const day = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
    await launch(campaign.id, `${day}T10:00`).expect(200);
    await engine().sweep();
    expect((await get(campaign.id)).status).toBe('programada');
    db().customersByOrg[org()]!.find((c) => c.id === ana.id)!.unsubscribed = true;
    await send('patch', '/automations', { limits: { fromHour: 9, toHour: 10 } }).expect(200);
    // 11:00 ya pasó del horario permitido
    const at = (hour: number, days = 0) => {
      const branch = db().branches.find((b) => b.id === BRANCH_ID)!;
      const base = new Date(`${day}T${String(hour).padStart(2, '0')}:30:00Z`);
      const local = new Date(base.toLocaleString('en-US', { timeZone: branch.timezone }));
      const utc = new Date(base.toLocaleString('en-US', { timeZone: 'UTC' }));
      return new Date(base.getTime() + (utc.getTime() - local.getTime()) + days * DAY);
    };
    await engine().sweep(at(11));
    expect(await get(campaign.id)).toMatchObject({
      status: 'enviando',
      detail: 'Continúa entre las 9:00 y las 10:00.',
    });
    expect(sent).toHaveLength(0);
    await engine().sweep(at(9, 1));
    expect(sent).toHaveLength(1);
    expect((await get(campaign.id)).stats).toMatchObject({ total: 1, sent: 1 });
  });

  it('con el celular por QR manda de a dos y no pasa de cincuenta al día', async () => {
    vi.stubEnv('EVOLUTION_API_URL', 'https://evo.test');
    vi.stubEnv('EVOLUTION_API_KEY', 'llave');
    const cfg = db().whatsappConfigByBranch[BRANCH_ID]!;
    Object.assign(cfg, {
      whatsappProvider: 'evolution_api',
      qrSession: { status: 'connected', mode: 'evolution_live', instanceName: 'brisa' },
    });
    for (let i = 0; i < 52; i += 1) await addCustomer(`Cliente ${i}`);
    const { campaign } = await create({});
    const row = db().messageCampaignsByBranch![BRANCH_ID]![0]!;
    vi.spyOn(engine(), 'sweep').mockResolvedValueOnce();
    await launch(campaign.id).expect(200);
    row.recipients.slice(0, 47).forEach((r) => Object.assign(r, { status: 'enviado', at: ago(0) }));
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ key: { id: `q-${urls.length}` } }), { status: 200 });
    });
    await engine().sweep();
    expect(urls).toHaveLength(2);
    await engine().sweep();
    await engine().sweep();
    expect(urls).toHaveLength(3);
    expect((await get(campaign.id)).detail).toContain('Hoy ya salieron 50');
  });

  it('valida el mensaje, la página y quién puede entrar', async () => {
    const bad = (input: object) => send('post', '/campaigns', { text: 'Hola', ...input }).expect(400);
    await bad({ text: '' });
    await bad({ text: 'Hola {apellido}' });
    await bad({ text: 'Mira {enlace}' });
    await bad({ path: 'https://otro.mx' });
    await bad({ channel: 'sms' });
    await bad({ audience: { segment: 'constructor' } });
    await bad({ channel: 'instagram', text: 'ñ'.repeat(600) });
    await bad({ templateName: 'Con Espacios' });
    const { campaign } = await create({ channel: 'instagram' });
    await launch(campaign.id).expect(409);
    const waiter = (await api.post('/api/v1/auth/login').send({ email: 'carlos@brisadelpuerto.mx' })).body
      .token;
    await send('get', '/campaigns', undefined, waiter).expect(403);
    await send('get', '/campaigns/report?days=5').expect(400);
  });

  describe('Instagram y Messenger', () => {
    const connect = () =>
      send('put', '/campaigns/social', { pageToken: 'token-pagina', appSecret: APP_SECRET }).expect(200);
    const hook = (body: object, secret = APP_SECRET) => {
      const raw = JSON.stringify(body);
      return api
        .post(`/api/v1/webhooks/social/${BRANCH_ID}`)
        .set('Content-Type', 'application/json')
        .set('x-hub-signature-256', `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`)
        .send(raw);
    };
    const event = (object: string, account: string, from: string, text: string, at = Date.now()) => ({
      object,
      entry: [
        {
          id: account,
          messaging: [
            { sender: { id: from }, recipient: { id: account }, timestamp: at, message: { mid: `m-${at}`, text } },
          ],
        },
      ],
    });

    it('conecta la página, verifica la dirección y no muestra claves', async () => {
      const { body } = await connect();
      expect(body.connection).toMatchObject({ pageName: 'Brisa del Puerto', instagramName: 'brisa' });
      expect(JSON.stringify(body)).not.toContain('token-pagina');
      expect(JSON.stringify(db())).not.toContain('token-pagina');
      const query = (token: string) =>
        api
          .get(`/api/v1/webhooks/social/${BRANCH_ID}`)
          .query({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '123' });
      expect((await query(body.verifyToken).expect(200)).text).toBe('123');
      await query('otra').expect(403);
      await send('delete', '/campaigns/social').expect(200);
      expect((await state()).connections).toEqual({ instagram: false, messenger: false });
    });

    it('solo escribe a quien mandó mensaje en las últimas 24 horas', async () => {
      await connect();
      await hook(event('instagram', 'ig1', 'u1', 'Hola'), 'd'.repeat(32)).expect(403);
      expect((await state()).socialReach.instagram).toBe(0);
      await hook(event('instagram', 'ig1', 'u1', 'Hola')).expect(200);
      await hook(event('instagram', 'ig1', 'u2', 'Hola', Date.now() - 2 * DAY)).expect(200);
      await hook(event('instagram', 'ajena', 'u3', 'Hola')).expect(200);
      await hook(event('page', 'pagina1', 'u4', 'Hola')).expect(200);
      expect((await state()).socialReach).toEqual({ instagram: 1, messenger: 1 });
      await vi.waitFor(() =>
        expect(db().socialContactsByBranch![BRANCH_ID]!.find((c) => c.userId === 'u1')!.name).not.toBe(''),
      );
      const { campaign, reach } = await create({ channel: 'instagram', text: 'Hola {nombre}!' });
      expect(reach.ready).toBe(1);
      await launch(campaign.id).expect(200);
      await settled();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.url).toContain('/pagina1/messages');
      expect(sent[0]!.body).toMatchObject({
        recipient: { id: 'u1' },
        message: { text: 'Hola Lupita!\n\nEscribe BAJA para no recibir promociones.' },
      });
      // No se le insiste en los días de descanso
      expect((await create({ channel: 'instagram' })).reach).toMatchObject({ ready: 0, resting: 1 });
    });

    it('respeta BAJA y ALTA', async () => {
      await connect();
      const now = Date.now();
      await hook(event('page', 'pagina1', 'u4', 'BAJA', now - 5000)).expect(200);
      expect((await state()).socialReach.messenger).toBe(0);
      await hook(event('page', 'pagina1', 'u4', 'Hola', now - 4000)).expect(200);
      expect((await state()).socialReach.messenger).toBe(0);
      await hook(event('page', 'pagina1', 'u4', 'Alta', now - 3000)).expect(200);
      expect((await state()).socialReach.messenger).toBe(1);
      await vi.waitFor(() => expect(sent).toHaveLength(2));
    });
  });

  describe('Ventas', () => {
    const link = async (input: object = {}): Promise<SharedLink> =>
      (
        await send('post', '/campaigns/links', {
          name: 'Historia de Instagram',
          place: 'instagram',
          path: storePath(),
          ...input,
        }).expect(201)
      ).body.link;

    it('cuenta visitas y abre la página del enlace', async () => {
      const { code } = await link();
      const open = await api.get(`/api/v1/public/campaign-links/${code}`).expect(200);
      expect(open.body.path).toBe(storePath());
      await api.post(`/api/v1/public/campaign-links/${code}/visit`).expect(200);
      await api.post(`/api/v1/public/campaign-links/${code}/visit`).expect(200);
      expect((await state()).links[0]!.visits).toBe(1);
      await api.get('/api/v1/public/campaign-links/noexiste').expect(404);
      await send('post', '/campaigns/links', { name: 'Malo', path: '//otro.mx' }).expect(400);
    });

    it('el pedido de la tienda y la reserva guardan el enlace de su sucursal', async () => {
      const { code } = await link();
      const product = (await api.get(`/api/v1/public/storefront/${db().storefrontByBranch[BRANCH_ID]!.slug}`))
        .body.products.find((p: any) => !p.variants?.length && !p.modifierGroups?.some((g: any) => g.required));
      const checkout = (campaign: unknown) =>
        api.post(`/api/v1/public/storefront/${db().storefrontByBranch[BRANCH_ID]!.slug}/checkout`).send({
          fulfillment: 'recoleccion',
          customerName: 'Lupita',
          customerPhone: '6695559999',
          items: [{ productId: product.id, quantity: 1 }],
          campaign,
        });
      expect((await checkout(code).expect(201)).body.order.campaign).toBe(code);
      expect((await checkout({ $ne: 1 }).expect(201)).body.order.campaign).toBeUndefined();
      db().sharedLinksByBranch![BRANCH_ID]![0]!.branchId = 'otra';
      expect((await checkout(code).expect(201)).body.order.campaign).toBeUndefined();
    });

    it('cuenta cada venta una sola vez y resta los reembolsos', async () => {
      const lupita = await addCustomer('Lupita');
      const beto = await addCustomer('Beto');
      const shared = await link({ couponCode: db().floorsByBranch[BRANCH_ID]!.coupons![0]!.code });
      const { campaign } = await create({ templateName: 'promo', path: storePath() });
      await launch(campaign.id).expect(200);
      await settled();
      const later = () => new Date(Date.now() + 1000).toISOString();
      const byLink = sale(20_000, { campaign: campaign.link!.code, paidByCustomerId: lupita.id }, later());
      sale(10_000, { paidByCustomerId: beto.id }, later());
      sale(5_000, { coupon: { code: shared.couponCode }, paidByCustomerId: beto.id }, later());
      sale(7_000, {}, later());
      // Ya había pedido antes de recibir el mensaje
      sale(9_000, { paidByCustomerId: beto.id, createdAt: ago(HOUR) }, later());
      db().refundsByBranch[BRANCH_ID]!.push({ orderId: byLink, amountCents: 4_000 } as never);
      const result = await report();
      const row = (id: string) => result.rows.find((r) => r.id === id)!;
      expect(row(campaign.id)).toMatchObject({
        sent: 2,
        direct: { orders: 1, cents: 16_000 },
        after: { orders: 1, cents: 10_000 },
      });
      expect(row(shared.id)).toMatchObject({ sent: null, direct: { orders: 1, cents: 5_000 } });
      expect(result.direct).toEqual({ orders: 2, cents: 21_000 });
      expect(result.after).toEqual({ orders: 1, cents: 10_000 });
      expect(result.branchCents).toBe(16_000 + 10_000 + 5_000 + 7_000 + 9_000);
    });

    it('una reserva que llega y paga cuenta para su enlace', async () => {
      const { code, id } = await link({ path: `/reservar?sucursal=${BRANCH_ID}` });
      const day = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
      const { reservation } = (
        await api
          .post(`/api/v1/public/reservations/${BRANCH_ID}`)
          .send({ dateLocal: day, timeLocal: '14:00', partySize: 2, customerName: 'Lupita', allowWaitlist: true, campaign: code })
          .expect(201)
      ).body;
      expect(reservation.campaign).toBe(code);
      db().reservationsByBranch[BRANCH_ID]![0]!.linkedOrderId = sale(30_000);
      expect((await report()).rows.find((r) => r.id === id)).toMatchObject({
        reservations: 1,
        direct: { orders: 1, cents: 30_000 },
      });
    });

    it('dos enlaces no comparten cupón y al borrarlo se quita del reporte', async () => {
      const couponCode = db().floorsByBranch[BRANCH_ID]!.coupons![0]!.code;
      const first = await link({ couponCode });
      await send('post', '/campaigns/links', { name: 'Volante', path: storePath(), couponCode }).expect(400);
      await send('patch', `/campaigns/links/${first.id}`, { name: 'Otro nombre' }).expect(200);
      expect((await state()).links[0]).toMatchObject({ name: 'Otro nombre', code: first.code, couponCode });
      await send('delete', `/campaigns/links/${first.id}`).expect(200);
      expect((await report()).rows).toEqual([]);
    });

    it('el botón de un correo pasa por su enlace', async () => {
      await addCustomer('Lupita');
      await send('put', '/email/connection', {
        apiKey: 'a'.repeat(32),
        apiSecret: 'b'.repeat(32),
        fromEmail: 'hola@brisa.mx',
        fromName: 'Brisa',
        replyTo: '',
        address: 'Malecón 100, Mazatlán, Sinaloa',
      }).expect(200);
      const { campaign } = (
        await send('post', '/email/campaigns', {
          content: {
            subject: 'Promo',
            body: 'Ven hoy',
            buttonText: 'Pedir',
            buttonUrl: `https://restia.test${storePath()}`,
          },
        }).expect(201)
      ).body;
      await send('post', `/email/campaigns/${campaign.id}/launch`, {}).expect(200);
      await vi.waitFor(() => expect(mails).toHaveLength(1));
      const { code } = db().emailCampaignsByBranch![BRANCH_ID]![0]!.link!;
      expect(mails[0].HTMLPart).toContain(`https://restia.test/l/${code}`);
      sale(12_000, { campaign: code }, new Date(Date.now() + 1000).toISOString());
      await vi.waitFor(async () =>
        expect((await report()).rows[0]).toMatchObject({ kind: 'correo', sent: 1, direct: { cents: 12_000 } }),
      );
    });
  });
});
