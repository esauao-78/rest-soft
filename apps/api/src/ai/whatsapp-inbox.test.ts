import 'reflect-metadata';
import * as crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { localHour } from '../finance/bank-ledger';
import { WhatsappSenderService } from '../notifications/whatsapp-sender.service';
import { OwnerAssistantService } from './owner-assistant.service';
import { isOrderConfirmation, soundsLikeComplaint } from './reception';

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
  /** Mensajes del cliente en los que se mostró «escribiendo…» */
  let typing: string[];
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
    typing = [];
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
      if (body.typing_indicator || url.includes('/chat/sendPresence/')) {
        typing.push(body.message_id ?? body.number);
        return json({ success: true });
      }
      if (url.endsWith('/media')) return json({ id: 'foto-meta' });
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
    vi.spyOn(app.get(WhatsappSenderService), 'wait').mockResolvedValue();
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

  it('aplica la promoción de la tienda y el pedido cobra lo que se dijo', async () => {
    db().floorsByBranch[BRANCH_ID]!.promotions = [
      { id: 'p1', label: 'Sushi -20%', description: '', percent: 20, onlineStore: true },
    ];
    const varianteId = catalog('prod-california').variants[0]!.id;
    model = () =>
      answer('Claro.', {
        items: [item('prod-california', 1, { varianteId })],
        entrega: 'recoger',
      });
    const summary = await say('Un california para recoger');
    expect(summary).toContain('Sushi -20%: -$30.00');
    expect(summary).toContain('Total: $120.00');
    expect(await say('Confirmo')).toContain('por $120.00');
    expect(db().ordersByBranch[BRANCH_ID]![0]).toMatchObject({ discountCents: 3000 });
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

  describe('notas de voz e imágenes', () => {
    const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    let heard: string;
    let spoken: Buffer;
    let request: string;

    beforeEach(async () => {
      heard = '¿Tienen California?';
      spoken = Buffer.from('OggS-audio');
      request = '';
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith('https://api.elevenlabs.io/')) {
          if (url.includes('/speech-to-text')) {
            return new Response(JSON.stringify({ text: heard, words: [{ end: 4 }] }));
          }
          if (url.includes('/text-to-speech/voz12345')) return new Response(new Uint8Array(spoken));
          return new Response(JSON.stringify({ voices: [{ voice_id: 'voz12345', name: 'Lucía' }] }));
        }
        if (/graph\.facebook\.com\/[^/]+\/77$/.test(url)) {
          return new Response(JSON.stringify({ url: 'https://archivos.test/77', file_size: 7 }));
        }
        if (url === 'https://archivos.test/77') return new Response(new Uint8Array(JPG));
        if (url.startsWith('https://openrouter.ai/')) request = String(init?.body ?? '');
        return real(input, init);
      });
      await as(owner, 'patch', '/ai-whatsapp/provider-key', {
        provider: 'elevenlabs',
        key: 'sk_voz_000000000000000001111',
      }).expect(200);
      await as(owner, 'patch', '/ai-whatsapp/config', { voiceReplies: true }).expect(200);
    });
    const send = async (message: object, count = 1) => {
      const before = sent.length;
      await postMeta(metaPayload(message)).expect(200);
      await settled(() => {
        expect(sent).toHaveLength(before + count);
        expect(conversations()[0]!.messages.at(-1)!.delivery).toBeDefined();
      });
    };
    const voice = { type: 'audio', audio: { id: '77' } };

    it('escucha la nota y contesta con voz', async () => {
      await send(voice);
      expect(sent[0]!.body).toMatchObject({ type: 'audio', audio: { id: 'foto-meta', voice: true } });
      const [asked, answered] = conversations()[0]!.messages.slice(-2);
      expect(asked).toMatchObject({ kind: 'audio_transcript', content: heard });
      expect(answered).toMatchObject({ spoken: true, content: 'Hola, ¿qué te preparo?' });
      const { voices } = (await as(owner, 'get', '/ai-whatsapp/voices').expect(200)).body;
      expect(voices).toEqual([{ id: 'voz12345', name: 'Lucía', spanish: false }]);
      await as(waiter, 'get', '/ai-whatsapp/voices').expect(403);
    });

    it('manda por escrito el pedido por confirmar, y lo confirma de voz', async () => {
      model = () => answer('Va.', { items: [item('prod-tacos-gobernador')], entrega: 'recoger' });
      await send(voice, 2);
      expect(sent[1]!.body.type).toBe('text');
      heard = 'Confirmo.';
      await send(voice, 2);
      expect(conversations()[0]!.confirmedOrderId).toBeTruthy();
    });

    it('si el audio no sirve como nota de voz contesta por escrito', async () => {
      spoken = Buffer.from('otro formato');
      await send(voice);
      expect(sent[0]!.body.type).toBe('text');
    });

    it('reconoce el platillo de una foto y sigue con el pedido', async () => {
      model = () =>
        answer('Se parece a nuestro California. ¿Te lo agrego?', {
          imagen: 'platillo',
          descripcionImagen: 'rollo de sushi con pepino',
        });
      await send({ type: 'image', image: { id: '77', caption: '¿Tienen este?' } });
      expect(request).toContain(`data:image/jpeg;base64,${JPG.toString('base64')}`);
      expect(texts()[0]).toContain('California');
      const conv = conversations()[0]!;
      expect(conv.botPaused).toBe(false);
      expect(conv.messages[0]!.content).toContain('se ve: rollo de sushi');
      expect(JSON.stringify(conv)).not.toContain(JPG.toString('base64'));
    });

    it('un comprobante lo revisa una persona', async () => {
      model = () => answer('Gracias', { imagen: 'comprobante' });
      await send({ type: 'image', image: { id: '77' } });
      expect(conversations()[0]!.botPaused).toBe(true);
      expect(texts()[0]).toContain('Lo revisa una persona');
    });
  });

  describe('asistente del propietario', () => {
    const BOSS = '5216699998877';
    const from = (phone: string, body: string, id = `wamid.o${++counter}`) => {
      const payload = metaPayload({ type: 'text', text: { body }, from: phone, id });
      payload.entry[0]!.changes[0]!.value.contacts = [{ wa_id: phone, profile: { name: 'Ana' } }];
      return postMeta(payload).expect(200);
    };
    const sentTo = (to: string) => sent.filter((s) => s.body.to === to);
    const bossText = () => (sentTo('526699998877').at(-1)?.body.text as unknown as { body?: string } | undefined)?.body;
    const record = () => db().ownerAssistantByBranch![BRANCH_ID]!;
    const register = async () => {
      const { pending } = (await as(owner, 'post', '/ai-whatsapp/owner/code').expect(201)).body;
      await from(BOSS, pending.code);
      await settled(() => expect(bossText()).toContain('quedó registrado'));
    };
    const pay = (daysAgo: number, amountAppliedCents: number, orderId: string) => {
      (db().paymentsByBranch[BRANCH_ID] ??= []).push({
        id: `pay-${orderId}`,
        organizationId: cfg().organizationId,
        branchId: BRANCH_ID,
        orderId,
        orderFolio: orderId,
        cashSessionId: 'cs-x',
        method: 'efectivo',
        confirmationSource: 'manual',
        externalReference: null,
        amountAppliedCents,
        tenderedCents: amountAppliedCents,
        changeCents: 0,
        tipCents: 500,
        createdBy: 'x',
        createdAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
      } as never);
    };

    it('solo el Dueño da de alta el número, con un código de un solo uso', async () => {
      const manager = (await api.post('/api/v1/auth/login').send({ email: 'carlos@brisadelpuerto.mx' }))
        .body.token;
      await as(manager, 'post', '/ai-whatsapp/owner/code').expect(403);
      await as(manager, 'post', '/ai-whatsapp/owner/summary', { send: false }).expect(403);
      expect((await as(waiter, 'get', '/ai-whatsapp').expect(200)).body.ownerAssistant).toBeNull();

      const { pending } = (await as(owner, 'post', '/ai-whatsapp/owner/code').expect(201)).body;
      expect(pending.code).toMatch(/^RESTIA \d{8}$/);
      const digits = Number(pending.code.slice(7));
      await from(CLIENT, `RESTIA ${digits === 10_000_000 ? digits + 1 : digits - 1}`);
      await settled(() => expect(sent).toHaveLength(1));
      expect(record().phone).toBe('');

      await from(BOSS, pending.code.toLowerCase());
      await settled(() => expect(bossText()).toContain('quedó registrado'));
      expect(record().phone).toBe('+526699998877');
      // Otro número con el mismo código ya no entra
      await from(CLIENT, pending.code);
      await settled(() => expect(sentTo('526691234567')).toHaveLength(2));
      expect(record().phone).toBe('+526699998877');
      expect(conversations().some((c) => c.customerPhone === '+526699998877')).toBe(false);
    });

    it('contesta al dueño con cifras del negocio y a un cliente se las niega', async () => {
      await register();
      pay(1, 123_400, 'o-ayer');
      let prompt = '';
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
        if (String(input).startsWith('https://openrouter.ai/')) prompt = String(init?.body);
        return real(input, init);
      });
      model = () => ({ respuesta: 'Ayer vendiste $1,234.00.' });
      const id = 'wamid.repetido';
      await from(BOSS, '¿Cuánto vendí ayer?', id);
      await from(BOSS, '¿Cuánto vendí ayer?', id);
      await settled(() => expect(bossText()).toBe('Ayer vendiste $1,234.00.'));
      expect(sentTo('526699998877')).toHaveLength(2);
      expect(prompt).toContain('$1,234.00');
      expect(db().aiUsageMetricsByBranch[BRANCH_ID]![0]).toMatchObject({ agentRole: 'gerencia' });

      await from(CLIENT, '¿Cuánto vendieron ayer?');
      await settled(() => expect(sentTo('526691234567')).toHaveLength(1));
      expect(JSON.stringify(sentTo('526691234567'))).toContain('no puedo compartir ventas');
    });

    it('el dueño crea un producto desde WhatsApp cuando confirma', async () => {
      await register();
      const { categories } = app
        .get(TenantStoreService)
        .getBranchCatalog(cfg().organizationId, BRANCH_ID);
      model = () => ({
        respuesta: 'Esto haré:',
        acciones: [
          {
            tipo: 'producto_crear',
            datos: JSON.stringify({ nombre: 'Aguachile', precio: 185, categoria: categories[0]!.name }),
          },
        ],
      });
      const created = () =>
        db().productsByOrg[cfg().organizationId]!.filter((p) => p.name === 'Aguachile');
      await from(BOSS, 'Crea el aguachile en 185');
      await settled(() => expect(bossText()).toContain('Responde *confirmo*'));
      expect(created()).toHaveLength(0);
      // Un cliente no puede confirmar por el dueño
      model = () => answer('¿Qué te preparo?');
      await from(CLIENT, 'confirmo');
      await settled(() => expect(sentTo('526691234567')).toHaveLength(1));
      expect(created()).toHaveLength(0);
      await from(BOSS, 'Confirmo');
      await settled(() => expect(created()).toHaveLength(1));
    });

    it('manda un resumen al día, a su hora, y nunca dos', async () => {
      await register();
      const service = app.get(OwnerAssistantService);
      const { timezone } = db().branches.find((b) => b.id === BRANCH_ID)!;
      // Primer instante de hoy cuya hora local sea la pedida
      const at = (hour: number) => {
        const base = new Date();
        base.setUTCMinutes(10, 0, 0);
        const now = localHour(base.toISOString(), timezone);
        return new Date(base.getTime() + (hour - now) * 3_600_000);
      };
      pay(0, 50_000, 'o-hoy');
      const count = sent.length;
      await service.sweep(at(7));
      expect(sent).toHaveLength(count);
      await service.sweep(at(8));
      expect(bossText()).toContain('Resumen del');
      expect(bossText()).toContain('*Faltantes*');
      await service.sweep(at(9));
      expect(sent).toHaveLength(count + 1);
      delete record().lastSummaryOn;
      await service.sweep(at(15));
      expect(sent).toHaveLength(count + 1);
    });

    it('después de 24 horas Meta exige plantilla: la usa o explica por qué no salió', async () => {
      await register();
      record().lastMessageAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
      const now = () => as(owner, 'post', '/ai-whatsapp/owner/summary', { send: true }).expect(201);
      const count = sent.length;
      expect((await now()).body.state.lastDelivery).toMatchObject({ ok: false });
      expect(sent).toHaveLength(count);
      await as(owner, 'patch', '/ai-whatsapp/owner', { templateName: 'aviso_propietario' }).expect(200);
      expect((await now()).body.state.lastDelivery).toMatchObject({ ok: true });
      const template = sent.at(-1)!.body.template as unknown as {
        name: string;
        components: Array<{ parameters: Array<{ text: string }> }>;
      };
      expect(template.name).toBe('aviso_propietario');
      expect(template.components[0]!.parameters).toHaveLength(2);
      expect(template.components[0]!.parameters.every((p) => !p.text.includes('\n'))).toBe(true);
      await as(owner, 'patch', '/ai-whatsapp/owner', { hour: 30 }).expect(400);
    });

    it('avisa de una queja una sola vez, con el teléfono del cliente', async () => {
      await register();
      await as(owner, 'patch', '/ai-whatsapp/owner', { alerts: 'quejas' }).expect(200);
      const count = sentTo('526699998877').length;
      model = () => answer('', { necesitaPersona: true, esQueja: false, resumenParaEquipo: 'Quiere hablar.' });
      await from('5216690000001', 'Quiero hablar con alguien');
      await settled(() => expect(sentTo('526690000001')).toHaveLength(1));
      model = () =>
        answer('', { necesitaPersona: true, esQueja: true, resumenParaEquipo: 'Su pedido llegó frío.' });
      await from(CLIENT, 'Mi pedido llegó frío, qué mal');
      await settled(() => expect(bossText()).toContain('*Queja de un cliente*'));
      expect(bossText()).toContain('+526691234567');
      expect(bossText()).toContain('Su pedido llegó frío.');
      await from(CLIENT, '¿Hola?');
      await settled(() => expect(conversations()[0]!.messages.at(-1)!.content).toBe('¿Hola?'));
      expect(sentTo('526699998877')).toHaveLength(count + 1);
    });

    it('al quitar el número deja de recibir datos', async () => {
      await register();
      await as(owner, 'post', '/ai-whatsapp/owner/remove').expect(201);
      await from(BOSS, 'resumen');
      await settled(() => expect(bossText()).toBe('Hola, ¿qué te preparo?'));
    });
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

  it('divide una respuesta larga y muestra que está escribiendo', async () => {
    const parts = ['A', 'B', 'C'].map((letter) => `${letter}${' muy rico'.repeat(30)}.`);
    model = () => answer(parts.join('\n\n'));
    await postMeta(metaPayload({ type: 'text', text: { body: '¿Qué recomiendas?' } })).expect(200);
    await settled(() => expect(conversations()[0]!.messages.at(-1)!.delivery).toBe('enviado'));
    expect(texts()).toEqual(parts);
    expect(typing).toHaveLength(3);
    // En la bandeja es un solo mensaje, y se sabe si falló cualquiera de sus partes
    const reply = conversations()[0]!.messages.at(-1)!;
    expect(reply.content).toBe(parts.join('\n\n'));
    expect([reply.providerMessageId, ...reply.morePartIds!]).toEqual(['out-1', 'out-2', 'out-3']);
  });

  it('manda la foto del platillo solo si la tiene y WhatsApp la acepta', async () => {
    const photo = (head: number[]) =>
      `data:image/png;base64,${Buffer.concat([Buffer.from(head), Buffer.alloc(20)]).toString('base64')}`;
    catalog('prod-california').imageUrl = photo([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    catalog('prod-refresco').imageUrl = null;
    model = () =>
      answer('Mira, así viene.', { fotos: ['prod-california', 'prod-refresco', 'inventado'] });
    await postMeta(metaPayload({ type: 'text', text: { body: '¿Cómo es el California?' } }));
    await settled(() => expect(conversations()[0]!.messages.at(-1)!.delivery).toBe('enviado'));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.body).toMatchObject({
      type: 'image',
      image: { id: 'foto-meta', caption: expect.stringMatching(/California · \$/) },
    });
    expect(conversations()[0]!.messages.at(-1)!.content).toMatch(/^\[Foto\] /);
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

it('reconoce quejas y no confunde pedidos', () => {
  for (const text of ['Quiero poner una queja', 'La comida llegó fría', 'Mi pedido está incompleto', 'Pésimo servicio']) {
    expect(soundsLikeComplaint(text)).toBe(true);
  }
  for (const text of ['Quiero dos california', '¿Tienen té frío?', '¿A qué hora cierran?']) {
    expect(soundsLikeComplaint(text)).toBe(false);
  }
});
