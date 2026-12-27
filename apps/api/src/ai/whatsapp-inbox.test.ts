import 'reflect-metadata';
import * as crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { isOrderConfirmation } from './reception';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const APP_SECRET = 'a'.repeat(32);
const NUMBER_ID = '123456789';
const CLIENT = '5216691234567';

type Sent = { url: string; body: Record<string, never> & Record<string, unknown> };

describe('WhatsApp: recibe a los clientes y les contesta', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let waiter: string;
  let sent: Sent[];
  let model: () => unknown;
  let sendStatus: number;
  let counter = 0;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const cfg = () => db().whatsappConfigByBranch[BRANCH_ID]!;
  const conversations = () => db().whatsappConversationsByBranch[BRANCH_ID] ?? [];
  const answer = (respuesta: string, extra: object = {}) => ({
    items: [],
    entrega: 'sin_definir',
    direccion: '',
    codigoPostal: '',
    nombre: '',
    respuesta,
    necesitaPersona: false,
    ...extra,
  });
  const item = (productId: string, cantidad = 1, extra: object = {}) => ({
    productId,
    cantidad,
    varianteId: '',
    extraIds: [],
    nota: '',
    ...extra,
  });
  /** Dos piezas con el primer tamaño ya elegido */
  const CALIFORNIA = item('prod-california', 2, { varianteId: '' });
  const catalog = (id: string) =>
    Object.values(db().productsByOrg)
      .flat()
      .find((p) => p.id === id)!;
  const as = (token: string, method: 'get' | 'post' | 'patch', path: string, body?: object) => {
    const req = api[method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Origin', 'https://restia.test')
      .set('Host', 'api.restia.test');
    return body ? req.send(body) : req;
  };
  const texts = () => sent.map((s) => (s.body.text as unknown as { body?: string })?.body ?? s.body.text);

  const metaPayload = (message: object, numberId = NUMBER_ID) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: numberId },
              contacts: [{ wa_id: CLIENT, profile: { name: 'Lupita' } }],
              messages: [
                {
                  from: CLIENT,
                  id: `wamid.${++counter}`,
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  ...message,
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const postMeta = (payload: object, secret = APP_SECRET) => {
    const raw = JSON.stringify(payload);
    const signature = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
    return api
      .post(`/api/v1/webhooks/whatsapp/meta/${BRANCH_ID}`)
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', signature)
      .send(raw);
  };
  /** Espera a que termine lo que se procesa después de contestar a WhatsApp */
  const settled = async (check: () => void) => vi.waitFor(check, { timeout: 3000, interval: 10 });
  const say = async (body: string) => {
    const before = sent.length;
    await postMeta(metaPayload({ type: 'text', text: { body } })).expect(200);
    await settled(() => {
      expect(sent.length).toBe(before + 1);
      expect(conversations()[0]!.messages.at(-1)!.delivery).toBeDefined();
    });
    return texts().at(-1) as string;
  };

  beforeEach(async () => {
    sent = [];
    sendStatus = 200;
    model = () => answer('Hola, ¿qué te preparo?');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), { status });
      if (url.startsWith('https://openrouter.ai/')) {
        if (!init?.body) return json({});
        return json({
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(model()) } }],
          usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.01 },
        });
      }
      if (/\/messages$|\/sendText\//.test(url)) {
        sent.push({ url, body });
        const id = `out-${sent.length}`;
        return json({ messages: [{ id }], key: { id } }, sendStatus);
      }
      sent.push({ url, body });
      return json({ success: true, display_phone_number: '+52 669 100 0000', verified_name: 'Brisa' });
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    const login = async (email: string) =>
      (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
    owner = await login('ana@brisadelpuerto.mx');
    waiter = await login('carlos@brisadelpuerto.mx');
    await as(owner, 'patch', '/ai-whatsapp/provider-key', {
      provider: 'openrouter',
      key: 'sk-or-negocio-000000000001111',
    }).expect(200);
    await as(owner, 'patch', '/ai-whatsapp/config', {
      whatsappProvider: 'whatsapp_cloud_api',
      rawSecret: 'token-de-prueba',
      metaAppSecret: APP_SECRET,
      metaPhoneNumberId: NUMBER_ID,
      metaBusinessId: '987654321',
      autoReply: true,
    }).expect(200);
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('Meta verifica la dirección solo con la clave correcta', async () => {
    const { reception } = (await as(owner, 'get', '/ai-whatsapp').expect(200)).body;
    expect(reception.callbackUrl).toBe(
      `https://api.restia.test/api/v1/webhooks/whatsapp/meta/${BRANCH_ID}`,
    );
    const verify = (token: string) =>
      api.get(`/api/v1/webhooks/whatsapp/meta/${BRANCH_ID}`).query({
        'hub.mode': 'subscribe',
        'hub.verify_token': token,
        'hub.challenge': '1158201444',
      });
    expect((await verify(reception.verifyToken).expect(200)).text).toBe('1158201444');
    await verify('otra').expect(403);
    // El mesero no ve la clave, y ni ella ni la secreta quedan legibles en el archivo
    expect((await as(waiter, 'get', '/ai-whatsapp').expect(200)).body.reception).toBeNull();
    expect(JSON.stringify(db())).not.toContain(reception.verifyToken);
    expect(JSON.stringify(db())).not.toContain(APP_SECRET);
  });

  it('rechaza mensajes sin la firma de Meta', async () => {
    await postMeta(metaPayload({ type: 'text', text: { body: 'Hola' } }), 'b'.repeat(32)).expect(403);
    await api
      .post(`/api/v1/webhooks/whatsapp/meta/${BRANCH_ID}`)
      .send(metaPayload({ type: 'text', text: { body: 'Hola' } }))
      .expect(403);
    await postMeta(metaPayload({ type: 'text', text: { body: 'Hola' } }, '555')).expect(200);
    expect(conversations()).toHaveLength(0);
  });

  it('contesta una sola vez aunque Meta repita el aviso', async () => {
    const payload = metaPayload({ type: 'text', text: { body: 'Hola' } });
    await postMeta(payload).expect(200);
    await postMeta(payload).expect(200);
    await settled(() => expect(conversations()[0]?.messages.at(-1)?.delivery).toBe('enviado'));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({ to: '526691234567', type: 'text' });
    expect(texts()[0]).toBe('Hola, ¿qué te preparo?');
    expect(conversations()[0]).toMatchObject({
      customerName: 'Lupita',
      customerPhone: '+526691234567',
    });
  });

  it('apagado guarda el mensaje y no contesta', async () => {
    await as(owner, 'patch', '/ai-whatsapp/config', { autoReply: false }).expect(200);
    await postMeta(metaPayload({ type: 'text', text: { body: 'Hola' } })).expect(200);
    await settled(() => expect(conversations()[0]?.messages).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toHaveLength(0);
    expect(cfg().lastInboundAt).toBeTruthy();
  });

  it('toma un pedido a domicilio completo y lo manda a cocina una vez', async () => {
    const orders = () => db().ordersByBranch[BRANCH_ID] ?? [];
    const count = orders().length;
    CALIFORNIA.varianteId = catalog('prod-california').variants[0]!.id;
    model = () => answer('Claro.', { items: [CALIFORNIA] });
    expect(await say('Quiero dos california')).toContain('¿Pasas a recogerlo');
    expect(conversations()[0]!.awaitingConfirmation).toBe(false);

    model = () =>
      answer('Va.', {
        items: [CALIFORNIA],
        entrega: 'domicilio',
        direccion: 'Olas Altas 15, Centro',
        codigoPostal: '99999',
      });
    expect(await say('A domicilio, Olas Altas 15, 99999')).toContain('No tenemos entrega');

    model = () =>
      answer('Perfecto.', {
        items: [CALIFORNIA],
        entrega: 'domicilio',
        direccion: 'Olas Altas 15, Centro',
        codigoPostal: '82000',
      });
    const summary = await say('Perdón, es 82000');
    expect(summary).toContain('Envío: $35.00');
    expect(summary).toContain('Responde «Confirmo»');
    const total = conversations()[0]!.draftTotalCents!;

    expect(await say('Todavía no confirmo')).not.toContain('¡Listo!');
    expect(orders()).toHaveLength(count);

    const done = await say('Confirmo');
    expect(done).toContain('¡Listo!');
    expect(done).toContain('https://restia.test/seguimiento?p=');
    expect(orders()).toHaveLength(count + 1);
    expect(orders()[0]).toMatchObject({
      channel: 'domicilio',
      deliveryFeeCents: 3500,
      elaborationStatus: 'enviado',
    });
    expect(total).toBe(
      orders()[0]!.items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0) + 3500,
    );
    model = () => answer('¡Gracias a ti!');
    await say('Confirmo');
    expect(orders()).toHaveLength(count + 1);
  });

  it('pregunta el tamaño antes de confirmar y vuelve a cotizar si cambió el precio', async () => {
    const product = catalog('prod-california');
    product.variants = [
      { id: 'v-chico', name: 'Chico', priceDeltaCents: 0 },
      { id: 'v-grande', name: 'Grande', priceDeltaCents: 4000 },
    ];
    model = () => answer('Claro.', { items: [item('prod-california')], entrega: 'recoger' });
    expect(await say('Un california para recoger')).toContain('Chico, Grande');
    model = () =>
      answer('Va.', {
        items: [item('prod-california', 1, { varianteId: 'v-grande' })],
        entrega: 'recoger',
      });
    expect(await say('Grande')).toContain('Responde «Confirmo»');
    product.variants[1]!.priceDeltaCents = 6000;
    expect(await say('Confirmo')).toContain('El pedido cambió');
    expect(await say('Confirmo')).toContain('¡Listo!');
    expect(db().ordersByBranch[BRANCH_ID]![0]!.items[0]).toMatchObject({
      unitPriceCents: product.basePriceCents + 6000,
    });
  });

  it('con la tienda cerrada no crea el pedido', async () => {
    model = () => answer('Claro.', { items: [item('prod-refresco')], entrega: 'recoger' });
    await say('Un refresco para recoger');
    db().storefrontByBranch[BRANCH_ID]!.listing = {
      listed: true,
      cuisine: 'Mariscos',
      paused: true,
      hours: null,
    };
    expect(await say('Confirmo')).toContain('está cerrado');
    expect(conversations()[0]!.confirmedOrderId).toBeNull();
  });

  it('un archivo pasa a una persona y un audio pide escribirlo', async () => {
    const send = async (message: object, expected: number) => {
      await postMeta(metaPayload(message)).expect(200);
      await settled(() => expect(sent).toHaveLength(expected));
    };
    await send({ type: 'audio', audio: { id: '1' } }, 1);
    expect(texts()[0]).toContain('no puedo escuchar audios');
    await send({ type: 'image', image: { id: '1', caption: 'mi pago' } }, 2);
    expect(conversations()[0]).toMatchObject({ botPaused: true });
    await postMeta(metaPayload({ type: 'reaction', reaction: { emoji: '👍' } })).expect(200);
    await postMeta(metaPayload({ type: 'text', text: { body: '¿Lo vieron?' } })).expect(200);
    await settled(() => expect(conversations()[0]!.messages.at(-1)!.content).toBe('¿Lo vieron?'));
    expect(sent).toHaveLength(2);

    // Nadie contestó en 12 horas: el asistente retoma
    const old = new Date(Date.now() - 13 * 3_600_000).toISOString();
    conversations()[0]!.pausedAt = old;
    for (const m of conversations()[0]!.messages) m.createdAt = old;
    await say('¿Hola?');
    expect(conversations()[0]!.botPaused).toBe(false);
  });

  it('la respuesta de una persona se envía de verdad o avisa que no salió', async () => {
    await say('Hola');
    const id = conversations()[0]!.id;
    const reply = (content: string) =>
      as(waiter, 'post', `/ai-whatsapp/conversations/${id}/human-reply`, { content });
    const ok = await reply('Enseguida te atiendo').expect(201);
    expect(texts().at(-1)).toBe('Enseguida te atiendo');
    expect(ok.body.conversation.botPaused).toBe(true);

    sendStatus = 500;
    const count = conversations()[0]!.messages.length;
    await reply('Otra').expect(409);
    expect(conversations()[0]!.messages).toHaveLength(count);

    const last = conversations()[0]!.messages.find((m) => m.direction === 'inbound')!;
    last.createdAt = new Date(Date.now() - 25 * 3_600_000).toISOString();
    expect((await reply('Tarde').expect(409)).body.message).toContain('24 horas');
  });

  it('marca como fallido lo que Meta no entregó', async () => {
    await say('Hola');
    const id = conversations()[0]!.messages.at(-1)!.providerMessageId;
    const payload = {
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: NUMBER_ID },
                statuses: [{ id, status: 'failed' }],
              },
            },
          ],
        },
      ],
    };
    await postMeta(payload).expect(200);
    expect(conversations()[0]!.messages.at(-1)!.delivery).toBe('fallido');
  });

  it('activa Meta con la dirección de esta sucursal', async () => {
    await as(waiter, 'post', '/ai-whatsapp/meta/activate').expect(403);
    const res = await as(owner, 'post', '/ai-whatsapp/meta/activate').expect(201);
    expect(res.body.phone).toBe('+52 669 100 0000');
    const call = sent.find((s) => s.url.endsWith('/987654321/subscribed_apps'))!;
    expect(call.body.override_callback_uri).toContain(`/webhooks/whatsapp/meta/${BRANCH_ID}`);
  });

  describe('celular vinculado por QR', () => {
    let hook: string;
    const instance = `evo-${BRANCH_ID}`;
    const deliver = (data: object, event = 'messages.upsert') =>
      api.post(hook).send({ event, instance, sender: '5216691000000@s.whatsapp.net', data });
    const message = (text: string, key: object = {}) => ({
      key: {
        remoteJid: `${CLIENT}@s.whatsapp.net`,
        fromMe: false,
        id: `EV${++counter}`,
        ...key,
      },
      pushName: 'Lupita',
      message: { conversation: text },
      messageTimestamp: Math.floor(Date.now() / 1000),
    });

    beforeEach(async () => {
      vi.stubEnv('EVOLUTION_API_URL', 'https://evolution.test');
      vi.stubEnv('EVOLUTION_API_KEY', 'clave');
      await as(owner, 'post', '/ai-whatsapp/qr/generate').expect(201);
      const registered = sent.find((s) => s.url.includes('/webhook/set/'))!;
      const { webhook } = registered.body as unknown as { webhook: { url: string } };
      hook = webhook.url.replace('https://api.restia.test', '');
      await deliver({ state: 'open' }, 'connection.update').expect(200);
      sent.length = 0;
    });

    it('conecta, contesta al cliente e ignora grupos y claves falsas', async () => {
      expect(cfg().qrSession).toMatchObject({
        status: 'connected',
        receivesMessages: true,
        connectedPhone: '+526691000000',
      });
      await api
        .post(`/api/v1/webhooks/whatsapp/evolution/${BRANCH_ID}/falsa`)
        .send({ event: 'messages.upsert', instance, data: message('Hola') })
        .expect(403);
      await deliver(message('Hola grupo', { remoteJid: '123@g.us' })).expect(200);
      await deliver(message('Hola')).expect(200);
      await settled(() => expect(sent).toHaveLength(1));
      expect(sent[0]!.url).toBe(`https://evolution.test/message/sendText/${instance}`);
      expect(sent[0]!.body.number).toBe(`${CLIENT}@s.whatsapp.net`);
      expect(conversations()).toHaveLength(1);
    });

    it('se calla cuando el equipo contesta desde el celular, no con su propio eco', async () => {
      await deliver(message('Hola')).expect(200);
      await settled(() => expect(conversations()[0]?.messages.at(-1)?.delivery).toBe('enviado'));
      await deliver(message('Hola, ¿qué te preparo?', { fromMe: true })).expect(200);
      expect(conversations()[0]!.botPaused).toBe(false);
      await deliver(message('Yo te atiendo', { fromMe: true })).expect(200);
      expect(conversations()[0]).toMatchObject({ botPaused: true });
      await deliver(message('Gracias')).expect(200);
      await settled(() => expect(conversations()[0]!.messages.at(-1)!.content).toBe('Gracias'));
      expect(sent).toHaveLength(1);
    });

    it('atiende a quien oculta su número y guarda sin contestar lo atrasado', async () => {
      await deliver(message('Hola', { remoteJid: '777@lid' })).expect(200);
      await settled(() => expect(sent).toHaveLength(1));
      expect(sent[0]!.body.number).toBe('777@lid');
      expect(conversations()[0]!.customerPhone).toBe('oculto:777');
      await deliver({ ...message('Hola de ayer'), messageTimestamp: 1_700_000_000 }).expect(200);
      await settled(() => expect(conversations()).toHaveLength(2));
      expect(sent).toHaveLength(1);
      await deliver({ state: 'close', statusReason: 401 }, 'connection.update').expect(200);
      expect(cfg().qrSession!.status).toBe('disconnected');
    });
  });

  it('solo una confirmación clara cuenta como confirmación', () => {
    for (const yes of ['Confirmo', 'sí, confirmo', 'Dale', 'confirmo por favor']) {
      expect(isOrderConfirmation(yes)).toBe(true);
    }
    for (const no of ['Todavía no confirmo', '¿puedo confirmar con tarjeta?', 'confirmo pero sin cebolla', 'hola']) {
      expect(isOrderConfirmation(no)).toBe(false);
    }
  });
});
