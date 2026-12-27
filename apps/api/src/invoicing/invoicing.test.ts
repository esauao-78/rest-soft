import 'reflect-metadata';
import * as crypto from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  PAYMENT_FORM_OF,
  RFC_PATTERN,
  calculatePersistedOrderTotalCents,
  type OrderPaymentEntry,
  type PaymentMethod,
} from '@mesa-norte/contracts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { readCertificate } from './certificate';
import { buildInvoiceDocument, globalRange, invoiceAmounts } from './invoice-document';
import { InvoicingService } from './invoicing.service';

type Json = Record<string, any>;
const ORG = 'org-brisa';
const BRANCH = 'branch-brisa-centro';
const RFC = 'EKU9003173C9';
const HOUR = 3_600_000;

// ---------- Sello digital de prueba, creado aquí mismo ----------

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const size =
    body.length < 128
      ? Buffer.from([body.length])
      : Buffer.from([0x82, body.length >> 8, body.length & 255]);
  return Buffer.concat([Buffer.from([tag]), size, body]);
};
const hex = (value: string) => Buffer.from(value, 'hex');
const seq = (...parts: Buffer[]) => der(0x30, ...parts);
const attribute = (oid: string, value: string) =>
  der(0x31, seq(der(0x06, hex(oid)), der(0x0c, Buffer.from(value))));
const utc = (date: Date) =>
  der(0x17, Buffer.from(date.toISOString().replace(/[-:T]|\.\d+/g, '').slice(2)));

function certificateFiles(
  options: { rfc?: string; unit?: string; days?: number; password?: string } = {},
) {
  const { rfc = RFC, unit = 'Matriz', days = 30, password = 'clave-del-sello' } = options;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const algorithm = seq(der(0x06, hex('2a864886f70d01010b')), der(0x05));
  const name = seq(
    attribute('550403', 'ESCUELA KEMPER URGATE'),
    attribute('55042d', `${rfc} / VADA800927DJ3`),
    ...(unit ? [attribute('55040b', unit)] : []),
  );
  const body = seq(
    der(0xa0, der(0x02, hex('02'))),
    der(0x02, Buffer.from('30001000000500003416')),
    algorithm,
    name,
    seq(utc(new Date(Date.now() - 60 * 24 * HOUR)), utc(new Date(Date.now() + days * 24 * HOUR))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = crypto.sign('sha256', body, privateKey);
  return {
    certificate: seq(body, algorithm, der(0x03, hex('00'), signature)).toString('base64'),
    privateKey: privateKey
      .export({ type: 'pkcs8', format: 'der', cipher: 'aes-256-cbc', passphrase: password })
      .toString('base64'),
    password,
  };
}
const csd = certificateFiles();

describe('Reglas de la factura', () => {
  const issuer = {
    rfc: RFC,
    legalName: 'ESCUELA KEMPER URGATE',
    regime: '601',
    zip: '82000',
    series: 'A',
    vatPercent: 16 as const,
    selfInvoice: true,
    selfInvoiceDays: 3,
  };

  it('base más IVA siempre da lo cobrado', () => {
    for (let totalCents = 1; totalCents < 60_000; totalCents += 37) {
      const amounts = invoiceAmounts([{ totalCents }], 16);
      expect(amounts.subtotalCents + amounts.vatCents).toBe(totalCents);
      const document = buildInvoiceDocument({
        folio: '1ABCD',
        date: '2026-12-26T10:00:00',
        issuer,
        receiver: { rfc: 'X', name: 'X', zip: '1', regime: '601', use: 'G03' },
        paymentForm: '01',
        lines: [{ totalCents }],
      });
      const [item] = document.Items as Json[];
      expect(Math.abs(item!.Subtotal + item!.Taxes[0].Total - totalCents / 100)).toBeLessThan(1e-5);
    }
  });

  it('muchos tickets no descuadran ni un centavo', () => {
    const lines = Array.from({ length: 1000 }, (_, i) => ({ totalCents: 9_999 + i }));
    const { subtotalCents, vatCents, totalCents } = invoiceAmounts(lines, 16);
    expect(totalCents).toBe(lines.reduce((sum, l) => sum + l.totalCents, 0));
    expect(subtotalCents + vatCents).toBe(totalCents);
  });

  it('la semana no cruza de mes y la quincena termina en 15 o fin de mes', () => {
    expect(globalRange('dia', '2026-12-26')).toEqual({ from: '2026-12-26', to: '2026-12-26' });
    expect(globalRange('semana', '2026-12-02')).toEqual({ from: '2026-12-01', to: '2026-12-06' });
    expect(globalRange('semana', '2026-12-30')).toEqual({ from: '2026-12-28', to: '2026-12-31' });
    expect(globalRange('quincena', '2028-02-20')).toEqual({ from: '2028-02-16', to: '2028-02-29' });
    expect(globalRange('mes', '2026-02-03')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('reconoce RFC de empresas y personas', () => {
    for (const ok of [RFC, 'XAXX010101000', 'ÑAÑ010203AB1', 'GODE561231GR8']) {
      expect(ok).toMatch(RFC_PATTERN);
    }
    for (const bad of ['EKU9013173C9', 'EKU90031', 'eku9003173c9']) expect(bad).not.toMatch(RFC_PATTERN);
  });

  it('lee el sello y explica por qué no sirve otro archivo', () => {
    expect(readCertificate(csd, RFC)).toMatchObject({
      rfc: RFC,
      holder: 'ESCUELA KEMPER URGATE',
      serial: '30001000000500003416',
    });
    expect(readCertificate(certificateFiles({ rfc: 'ÑAÑ010203AB1' }), 'ÑAÑ010203AB1').rfc).toBe(
      'ÑAÑ010203AB1',
    );
    const fails = (files: typeof csd, message: RegExp, rfc = RFC) =>
      expect(() => readCertificate(files, rfc)).toThrow(message);
    fails(csd, /es del RFC EKU9003173C9/, 'GODE561231GR8');
    fails(certificateFiles({ unit: '' }), /e\.firma/);
    fails(certificateFiles({ days: -1 }), /venció/);
    fails({ ...csd, password: 'otra' }, /contraseña/);
    fails({ ...csd, privateKey: certificateFiles().privateKey }, /no son del mismo sello/);
    fails({ ...csd, certificate: 'bm8gZXM=' }, /no es un certificado/);
  });
});

describe('Facturación del restaurante', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  let platform: string;
  /** Lo que tiene el proveedor */
  let remote: Map<string, Json>;
  let created: Json[];
  let cancels: URLSearchParams[];
  let emails: string[];
  let csdCalls: string[];
  let onCreate: 'ok' | 'reject' | 'lost' | 'down';
  let onCancel: 'canceled' | 'pending' | 'active' | 'lost';

  const store = () => app.get(TenantStoreService);
  const db = () => store().getRawDatabase();
  const service = () => app.get(InvoicingService);
  const call = (method: 'get' | 'post' | 'put', path: string, token = owner) =>
    api[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  const branch = (method: 'get' | 'post' | 'put', path = '') =>
    call(method, `/branches/${BRANCH}/invoicing${path}`);
  const login = async (email: string) =>
    (await api.post('/api/v1/auth/login').send({ email }).expect(201)).body.token as string;
  const receiver = {
    rfc: 'gode561231gr8',
    name: 'Diana  Gómez Pérez',
    zip: '82010',
    regime: '612',
    use: 'G03',
  };
  const issuer = {
    rfc: RFC,
    legalName: 'Escuela Kemper Urgate',
    regime: '601',
    zip: '82000',
    series: 'A',
    vatPercent: 16,
    selfInvoice: true,
    selfInvoiceDays: 3,
  };
  const today = () =>
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: db().branches.find((b) => b.id === BRANCH)!.timezone,
    }).format(new Date());

  let sold = 0;
  /** Venta cobrada: copia de un pedido de muestra con su pago */
  const sale = (method: PaymentMethod = 'efectivo', at = new Date()) => {
    const data = db();
    const base = Object.values(data.ordersByBranch)
      .flat()
      .find((o) => o.items.length > 0)!;
    const id = `ord-venta-${String((sold += 1)).padStart(6, '0')}`;
    const order = {
      ...structuredClone(base),
      id,
      folio: `V-${sold}`,
      organizationId: ORG,
      branchId: BRANCH,
      paymentStatus: 'pagado' as const,
      elaborationStatus: 'entregado' as const,
      createdAt: at.toISOString(),
      updatedAt: at.toISOString(),
    };
    data.ordersByBranch[BRANCH]!.unshift(order);
    const totalCents = calculatePersistedOrderTotalCents(order);
    (data.paymentsByBranch[BRANCH] ??= []).push({
      id: `pago-${id}`,
      organizationId: ORG,
      branchId: BRANCH,
      orderId: id,
      method,
      amountAppliedCents: totalCents,
      tipCents: 5_000,
      createdAt: at.toISOString(),
    } as OrderPaymentEntry);
    return { id, folio: order.folio, totalCents };
  };
  const refund = (orderId: string, amountCents: number) =>
    (db().refundsByBranch[BRANCH] ??= []).push({ orderId, amountCents } as never);
  const issue = (orderId: string, body: Json = {}) =>
    branch('post', '/invoices').send({ orderId, receiver, ...body });
  const invoices = () => db().invoicesByOrg?.[ORG] ?? [];
  const settings = (mode: string) =>
    call('put', '/platform/invoicing', platform).send({
      mode,
      accounts: { test: { user: 'restia-prueba', password: 'p1' }, live: { user: 'restia', password: 'p2' } },
    });

  beforeEach(async () => {
    remote = new Map();
    created = [];
    cancels = [];
    emails = [];
    csdCalls = [];
    onCreate = 'ok';
    onCancel = 'canceled';
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
      const url = new URL(input);
      const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      const live = url.host === 'api.facturama.mx';
      const expected = live ? 'restia:p2' : 'restia-prueba:p1';
      const { Authorization } = init.headers as Record<string, string>;
      if (Authorization !== `Basic ${Buffer.from(expected).toString('base64')}`) return reply({}, 401);
      const { pathname, searchParams } = url;
      const id = decodeURIComponent(pathname.split('/').at(-1)!);
      if (pathname.startsWith('/api-lite/csds')) {
        csdCalls.push(init.method!);
        if (init.method === 'POST' && csdCalls.filter((m) => m === 'POST').length > 1) {
          return reply({ Message: 'Ya existe' }, 400);
        }
        return reply([]);
      }
      if (pathname === '/api-lite/4/cfdis') {
        const document = JSON.parse(String(init.body)) as Json;
        created.push(document);
        if (onCreate === 'reject') {
          return reply({ Message: 'Inválido', ModelState: { 'Receiver.Name': ['El nombre no coincide.'] } }, 400);
        }
        if (onCreate === 'down') return reply({}, 503);
        const invoice = {
          Id: `fac-${remote.size + 1}`,
          Folio: document.Folio,
          Status: 'active',
          TaxStamp: { Uuid: crypto.randomUUID() },
        };
        remote.set(invoice.Id, invoice);
        if (onCreate === 'lost') throw new Error('sin respuesta');
        return reply(invoice, 201);
      }
      if (pathname === '/cfdi') {
        expect(searchParams.get('rfcIssuer')).toBe(RFC);
        // La búsqueda no trae el folio fiscal
        return reply(
          [...remote.values()]
            .filter((i) => i.Folio === searchParams.get('folio'))
            .map(({ Id, Folio }) => ({ Id, Folio })),
        );
      }
      if (pathname.startsWith('/api-lite/cfdis/')) {
        const found = remote.get(id)!;
        if (init.method === 'DELETE') {
          cancels.push(searchParams);
          if (onCancel === 'canceled' || onCancel === 'lost') found.Status = 'canceled';
          if (onCancel === 'lost') throw new Error('sin respuesta');
          return reply({ Status: onCancel });
        }
        const { TaxStamp, ...rest } = found;
        return reply({ ...rest, Complement: { TaxStamp } });
      }
      if (pathname === '/Cfdi') {
        emails.push(searchParams.get('Email')!);
        return reply({ success: true });
      }
      if (/^\/cfdi\/(pdf|xml)\/issuedLite\//.test(pathname)) return reply({ Content: 'QUJD' });
      throw new Error(`Ruta no simulada: ${pathname}`);
    });
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = await login('ana@brisadelpuerto.mx');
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
    await settings('live').expect(200);
    await branch('put', '/issuer').send(issuer).expect(200);
    await branch('put', '/certificate').send(csd).expect(200);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await app.close();
  });

  it('factura una venta sin la propina y guarda el folio fiscal', async () => {
    const { id, totalCents } = sale('tarjeta_debito');
    const { body } = await issue(id, { email: 'diana@ejemplo.mx' }).expect(201);
    expect(body).toMatchObject({
      status: 'vigente',
      totalCents,
      paymentForm: '28',
      emailSent: true,
      receiver: { rfc: 'GODE561231GR8', name: 'DIANA GÓMEZ PÉREZ' },
    });
    expect(body.uuid).toBeTruthy();
    expect(body).not.toHaveProperty('pending');
    expect(body).not.toHaveProperty('providerId');
    expect(emails).toEqual(['diana@ejemplo.mx']);
    expect(created[0]).toMatchObject({
      PaymentForm: '28',
      ExpeditionPlace: '82000',
      Issuer: { Rfc: RFC, FiscalRegime: '601' },
      Items: [{ Total: totalCents / 100, Quantity: 1 }],
    });
    await issue(id).expect(409);
    expect(created).toHaveLength(1);

    const history = await call(
      'get',
      `/branches/${BRANCH}/cash/history?from=${today()}&to=${today()}`,
    ).expect(200);
    expect(JSON.stringify(history.body)).toContain('"invoiced":true');
  });

  it('dos clics a la vez solo timbran una', async () => {
    const { id } = sale();
    const results = await Promise.all([issue(id), issue(id)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(remote.size).toBe(1);
  });

  it('si el SAT rechaza los datos lo dice, y la venta y el timbre quedan libres', async () => {
    const { id } = sale();
    onCreate = 'reject';
    const { body } = await issue(id).expect(400);
    expect(body.message).toContain('El nombre no coincide.');
    expect(invoices()).toHaveLength(0);
    onCreate = 'ok';
    await issue(id).expect(201);
  });

  it('una respuesta perdida se recupera sin timbrar dos veces', async () => {
    const { id } = sale();
    onCreate = 'lost';
    const { body } = await issue(id).expect(201);
    expect(body.status).toBe('por_confirmar');
    await issue(id).expect(409);
    await service().sweep();
    expect(invoices()[0]).toMatchObject({ status: 'vigente', detail: '', pending: null });
    expect(created).toHaveLength(1);
  });

  it('si el proveedor estaba caído repite la misma solicitud, y pasado el plazo la libera', async () => {
    const { id } = sale();
    onCreate = 'down';
    await issue(id).expect(201);
    await service().sweep();
    expect(created).toHaveLength(2);
    expect(created[1]).toEqual(created[0]);
    invoices()[0]!.pending!.since = new Date(Date.now() - 71 * HOUR).toISOString();
    await service().sweep();
    expect(invoices()).toHaveLength(0);
  });

  it('valida RFC, régimen, uso y correo antes de enviar', async () => {
    const { id } = sale();
    const bad = (change: Json) => issue(id, { receiver: { ...receiver, ...change } }).expect(400);
    await bad({ rfc: 'NO' });
    await bad({ regime: '601' });
    await bad({ regime: '605' });
    await bad({ zip: '82' });
    await bad({ name: ' ' });
    await issue(id, { email: 'no-es-correo' }).expect(400);
    await issue(id, { paymentForm: '99' }).expect(400);
    expect(created).toHaveLength(0);
  });

  it('no factura lo pendiente, lo reembolsado completo ni lo que quedó a crédito', async () => {
    const credit = sale('cta_cliente');
    await issue(credit.id).expect(409);
    const returned = sale();
    refund(returned.id, returned.totalCents);
    await issue(returned.id).expect(409);
    await issue('no-existe').expect(409);
    expect(PAYMENT_FORM_OF.cta_cliente).toBeNull();
  });

  it('avisa cuando se reembolsa algo ya facturado', async () => {
    const { id } = sale();
    await issue(id).expect(201);
    refund(id, 100);
    const { body } = await branch('get').expect(200);
    expect(body.invoices[0].detail).toContain('Se reembolsó');
  });

  it('usa los timbres del plan, luego los extra y después se detiene', async () => {
    const usage = (await branch('get').expect(200)).body.stamps;
    expect(usage.quota).toBeGreaterThan(0);
    const { id } = sale();
    await issue(id).expect(201);
    const [first] = invoices();
    for (let i = 1; i < usage.quota; i += 1) {
      invoices().push({ ...first!, id: `x${i}`, orderIds: [] });
    }
    await issue(sale().id).expect(409);
    await call('post', '/platform/invoicing/stamps', platform)
      .send({ organizationId: ORG, amount: 1 })
      .expect(200);
    await call('post', '/platform/invoicing/stamps').send({ organizationId: ORG, amount: 9 }).expect(403);
    onCreate = 'reject';
    const next = sale();
    await issue(next.id).expect(400);
    onCreate = 'ok';
    await issue(next.id).expect(201);
    expect((await branch('get')).body.stamps).toEqual({ ...usage, used: usage.quota, extra: 0 });
    await issue(sale().id).expect(409);
  });

  it('la global junta lo no facturado del día y exige el total que se revisó', async () => {
    // Las ventas de muestra se marcan como ya canceladas para partir de cero
    for (const o of db().ordersByBranch[BRANCH]!) o.elaborationStatus = 'cancelado';
    const own = sale();
    const a = sale('tarjeta_credito');
    const b = sale('tarjeta_credito');
    sale('cta_cliente');
    await issue(own.id).expect(201);
    const { body } = await branch('get', `/global?period=dia&date=${today()}`).expect(200);
    expect(body).toMatchObject({
      totalCents: a.totalCents + b.totalCents,
      alreadyInvoiced: 1,
      onCredit: 1,
    });
    const send = (totalCents: number) =>
      branch('post', '/global').send({ period: 'dia', date: today(), totalCents });
    await send(1).expect(409);
    const global = (await send(body.totalCents).expect(201)).body;
    expect(global).toMatchObject({ kind: 'global', receiver: { rfc: 'XAXX010101000' }, paymentForm: '04' });
    expect(created.at(-1)).toMatchObject({
      GlobalInformation: { Periodicity: '01', Months: today().slice(5, 7), Year: today().slice(0, 4) },
      Receiver: { FiscalRegime: '616', CfdiUse: 'S01', TaxZipCode: '82000' },
    });
    expect(created.at(-1)!.Items.map((i: Json) => i.IdentificationNumber).sort()).toEqual(
      [a.folio, b.folio].sort(),
    );
    await issue(a.id).expect(409);
    await send(0).expect(409);
    await branch('post', `/invoices/${global.id}/cancel`).send({ reason: '04' }).expect(200);
    await issue(a.id).expect(201);
  });

  it('cancela según lo que responde el SAT', async () => {
    const { id } = sale();
    const invoice = (await issue(id).expect(201)).body;
    const cancel = (reason?: string) =>
      branch('post', `/invoices/${invoice.id}/cancel`).send({ reason });
    await cancel().expect(400);
    await cancel('04').expect(400);
    onCancel = 'active';
    await cancel('02').expect(409);
    onCancel = 'pending';
    expect((await cancel('02').expect(200)).body.status).toBe('cancelacion_pendiente');
    await issue(id).expect(409);
    // El cliente no aceptó
    invoices()[0]!.cancellation!.expiresAt = new Date(0).toISOString();
    await service().sweep();
    expect(invoices()[0]).toMatchObject({ status: 'vigente' });
    onCancel = 'lost';
    expect((await cancel('03').expect(200)).body.status).toBe('cancelacion_pendiente');
    const { body } = await branch('post', `/invoices/${invoice.id}/refresh`).expect(200);
    expect(body.status).toBe('cancelada');
    await issue(id).expect(201);
  });

  it('corrige una factura: emite la nueva relacionada y cancela la anterior', async () => {
    const { id } = sale();
    const first = (await issue(id).expect(201)).body;
    onCancel = 'active';
    const second = (
      await branch('post', `/invoices/${first.id}/substitute`)
        .send({ receiver: { ...receiver, name: 'Otra Razón' } })
        .expect(201)
    ).body;
    expect(created[1]!.Relations).toEqual({ Type: '04', Cfdis: [{ Uuid: first.uuid }] });
    expect(invoices()[0]).toMatchObject({ status: 'vigente', replacedById: second.id });
    await branch('post', `/invoices/${first.id}/substitute`).send({ receiver }).expect(409);
    onCancel = 'canceled';
    await branch('post', `/invoices/${first.id}/cancel`).send({}).expect(200);
    expect(Object.fromEntries(cancels.at(-1)!)).toEqual({ motive: '01', uuidReplacement: second.uuid });
    await issue(id).expect(409);
  });

  it('el cliente factura con su ticket y solo descarga con su RFC', async () => {
    const { id } = sale();
    const listed = (await branch('get', `/sales?date=${today()}`).expect(200)).body.sales as Json[];
    const { code } = listed.find((s) => s.orderId === id)!;
    const pub = (path: string, body: Json) => api.post(`/api/v1/public/invoicing${path}`).send(body);
    const ticket = await pub('/ticket', { code: code.toLowerCase() }).expect(200);
    expect(ticket.body).toMatchObject({ state: 'disponible', test: false });
    expect(JSON.stringify(ticket.body)).not.toContain(ORG);
    await pub('/ticket', { code: `${code.slice(0, -1)}?` }).expect(404);
    await pub('/ticket', {}).expect(404);

    const done = await pub('/invoices', { code, receiver }).expect(201);
    expect(Object.keys(done.body).sort()).toEqual(['emailSent', 'uuid']);
    await pub('/invoices', { code, receiver }).expect(409);
    expect((await pub('/ticket', { code }).expect(200)).body.state).toBe('facturado');
    await pub('/files', { code, rfc: 'EKU9003173C9', format: 'pdf' }).expect(404);
    await pub('/files', { code, rfc: receiver.rfc, format: 'exe' }).expect(400);
    const file = await pub('/files', { code, rfc: receiver.rfc, format: 'pdf' }).expect(200);
    expect(file.body).toMatchObject({ contentType: 'application/pdf', content: 'QUJD' });
  });

  it('respeta el plazo y el interruptor de la autofactura', async () => {
    const old = sale('efectivo', new Date(Date.now() - 6 * 24 * HOUR));
    const fresh = sale();
    const codeOf = async (id: string, at: Date) => {
      const day = new Intl.DateTimeFormat('sv-SE', {
        timeZone: db().branches.find((b) => b.id === BRANCH)!.timezone,
      }).format(at);
      const { sales } = (await branch('get', `/sales?date=${day}`).expect(200)).body;
      return sales.find((s: Json) => s.orderId === id).code as string;
    };
    const lookup = async (code: string) =>
      (await api.post('/api/v1/public/invoicing/ticket').send({ code }).expect(200)).body;
    const late = await lookup(await codeOf(old.id, new Date(Date.now() - 6 * 24 * HOUR)));
    expect(late).toMatchObject({ state: 'no_disponible' });
    expect(late.message).toContain('plazo');
    const code = await codeOf(fresh.id, new Date());
    await branch('put', '/issuer').send({ ...issuer, selfInvoice: false }).expect(200);
    expect(await lookup(code)).toMatchObject({ state: 'no_disponible' });
    await api.post('/api/v1/public/invoicing/invoices').send({ code, receiver }).expect(409);
  });

  it('no guarda los archivos del sello y reemplaza el que ya existía', async () => {
    const state = JSON.stringify(db());
    for (const secret of [csd.certificate, csd.privateKey, csd.password]) {
      expect(state).not.toContain(secret);
    }
    expect(state).not.toContain('"p2"');
    await branch('put', '/certificate').send(csd).expect(200);
    expect(csdCalls).toEqual(['POST', 'POST', 'PUT']);
    await branch('put', '/certificate').send({ ...csd, password: 'otra' }).expect(400);
    // Con otro RFC se necesita su propio sello
    await branch('put', '/issuer').send({ ...issuer, rfc: 'AAA010101AAA' }).expect(200);
    expect((await branch('get').expect(200)).body.missing).toHaveLength(1);
    await issue(sale().id).expect(409);
  });

  it('prueba y real no se mezclan, y la prueba no gasta timbres', async () => {
    const { id } = sale();
    await issue(id).expect(201);
    await settings('test').expect(200);
    expect((await branch('get').expect(200)).body).toMatchObject({ mode: 'test', invoices: [], certificate: null });
    await branch('put', '/certificate').send(csd).expect(200);
    await issue(id).expect(201);
    const { body } = await branch('get').expect(200);
    expect(body.invoices).toHaveLength(1);
    expect(body.stamps.used).toBe(1);
  });

  it('protege la cuenta de la plataforma', async () => {
    await call('get', '/platform/invoicing').expect(403);
    const { body } = await call('get', '/platform/invoicing', platform).expect(200);
    expect(body).toEqual({
      mode: 'live',
      accounts: {
        test: { user: 'restia-prueba', hasPassword: true },
        live: { user: 'restia', hasPassword: true },
      },
    });
    const save = (live: Json) =>
      call('put', '/platform/invoicing', platform).send({
        mode: 'live',
        accounts: { test: { user: 'restia-prueba' }, live },
      });
    await save({ user: 'otra' }).expect(400);
    await save({ user: 'restia' }).expect(200);
    await call('post', '/platform/invoicing/test', platform).send({ mode: 'live' }).expect(200);
    await save({ user: 'otra', password: 'mala' }).expect(200);
    await call('post', '/platform/invoicing/test', platform).send({ mode: 'live' }).expect(400);
    expect((await branch('get').expect(200)).body.certificate).toBeNull();
  });

  it('cada puesto hace solo lo suyo', async () => {
    const member = db().memberships.find((m) => m.organizationId === ORG && m.role === 'owner')!;
    const asRole = (role: string) => (member.role = role as never);
    const { id } = sale();
    asRole('cashier');
    expect((await branch('get').expect(200)).body.canManage).toBe(false);
    const { body } = await issue(id).expect(201);
    await branch('post', `/invoices/${body.id}/cancel`).send({ reason: '02' }).expect(403);
    await branch('put', '/issuer').send(issuer).expect(403);
    await branch('get', `/global?period=dia&date=${today()}`).expect(403);
    asRole('waiter');
    await branch('get').expect(403);
    await api.get(`/api/v1/branches/${BRANCH}/invoicing`).expect(401);
  });

  it('el ticket impreso lleva el código solo cuando ya se puede facturar', async () => {
    const { id } = sale();
    const ticket = async () =>
      (await call('get', `/branches/${BRANCH}/orders/${id}/ticket`).expect(200)).body;
    expect(JSON.stringify(await ticket())).toMatch(/"invoiceCode":"TKT-/);
    await settings('test').expect(200);
    expect(JSON.stringify(await ticket())).toContain('"invoiceCode":null');
  });
});
