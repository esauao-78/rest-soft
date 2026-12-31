import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  addMonths,
  type AccountingInvoicesResponse,
  type AccountingSyncResult,
  type FinancialStatementsResponse,
  type JournalEntry,
  type PersistedOrder,
  type PortfolioAccountDocument,
  type PurchaseRecord,
  type TrialBalanceResponse,
} from '@mesa-norte/contracts';
import type { StoredInvoice } from '../invoicing/invoicing-state';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const ORG = 'org-brisa';
const BRANCH = 'branch-brisa-centro';
const RFC = 'BPU200101AB1';

describe('La contabilidad está ligada a compras, ventas, nómina, equipo y facturas', () => {
  let app: INestApplication;
  let store: TenantStoreService;
  let token: string;
  let today: string;
  let month: string;

  type Method = 'get' | 'post' | 'patch' | 'delete';
  const send = (method: Method, path: string, body?: object) => {
    const req = request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const branch = (method: Method, path: string, body?: object) =>
    send(method, `/branches/${BRANCH}${path}`, body);
  const sync = async () => {
    const result = (await branch('post', '/finance/accounting-sync').expect(200))
      .body as AccountingSyncResult;
    const wrong = result.rows.filter(
      (r) => r.differenceCents !== 0 && r.differenceCents + r.manualCents !== 0,
    );
    expect(wrong).toEqual([]);
    return result;
  };
  const trial = async (query = '') =>
    (await send('get', `/accounting/trial-balance${query}`).expect(200)).body as TrialBalanceResponse;
  const statements = async (query = '') =>
    (await send('get', `/accounting/financial-statements${query}`).expect(200))
      .body as FinancialStatementsResponse;
  /** Saldo de cada cuenta: positivo es cargo */
  const balances = async () => {
    await sync();
    const { rows } = await trial();
    return (code: string) => {
      const row = rows.find((r) => r.accountCode === code);
      return row ? row.endingNetCents * (row.nature === 'deudora' ? 1 : -1) + 0 : 0;
    };
  };
  const journals = async () =>
    (await send('get', '/accounting/journals').expect(200)).body.entries as JournalEntry[];
  const buy = async (extra: object, cost = 10_000, status = 201) => {
    const db = store.getRawDatabase();
    const { purchase } = (
      await branch('post', '/inventory/purchases', {
        type: 'compra',
        supplierId: db.suppliersByOrg[ORG]![0]!.id,
        invoiceRef: `F-${Math.random()}`,
        items: [
          {
            ingredientId: db.ingredientsByBranch[BRANCH]![0]!.id,
            quantityInput: 1,
            unit: 'kg',
            unitCostPerMajorCents: cost,
          },
        ],
        ...extra,
      }).expect(status)
    ).body as { purchase: PurchaseRecord };
    return purchase;
  };
  const receive = (uuid: string, taxes: string, total: string, status = 'vigente') =>
    send('post', '/fiscal/vault/import-xml', {
      branchId: BRANCH,
      entityRfc: RFC,
      reportedSatStatus: status,
      xmlContent: `<cfdi:Comprobante Version="4.0" Fecha="${today}T10:00:00" SubTotal="100.00" Total="${total}" TipoDeComprobante="I"><cfdi:Emisor Rfc="PRO010101AAA" Nombre="PROVEEDOR &amp; HIJOS"/><cfdi:Receptor Rfc="${RFC}" Nombre="BRISA"/>${taxes}<cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${uuid}"/></cfdi:Complemento></cfdi:Comprobante>`,
    }).expect(201);
  const invoices = async () =>
    (await send('get', `/accounting/invoices?month=${month}`).expect(200))
      .body as AccountingInvoicesResponse;

  const sell = async () => {
    const registerId = (await branch('get', '/cash').expect(200)).body.registers[0].id;
    const cashSessionId = (
      await branch('post', '/cash/sessions', { registerId, openingFloatCents: 50_000 }).expect(201)
    ).body.session.id;
    const order = (
      await branch('post', '/orders', {
        channel: 'mostrador',
        tableId: null,
        guests: 1,
        items: [{ productId: 'prod-refresco', quantity: 2 }],
        sendRound: true,
      }).expect(201)
    ).body.order as PersistedOrder;
    await branch('post', `/orders/${order.id}/payments`, {
      cashSessionId,
      payments: [{ method: 'efectivo', amountAppliedCents: 7000, tipCents: 0 }],
    }).expect(201);
    return order;
  };

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    store = app.get(TenantStoreService);
    token = (
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'ana@brisadelpuerto.mx' })
    ).body.token;
    for (const plan of store.getRawDatabase().saasPlans) {
      plan.modules = [...new Set([...plan.modules, 'contabilidad.asistida', 'contabilidad.integral'])] as typeof plan.modules;
    }
    today = (await branch('get', '/finance/accounts').expect(200)).body.today;
    month = today.slice(0, 7);
  });
  afterEach(async () => {
    await app.close();
  });

  it('el IVA de una compra se acredita conforme se paga', async () => {
    const before = await balances();
    const cash = await buy({ paymentMode: 'contado', taxCents: 1600 });
    expect(cash).toMatchObject({ totalCents: 11_600, taxCents: 1600 });
    let after = await balances();
    expect(after('118.01') - before('118.01')).toBe(1600);
    expect(after('119.01') - before('119.01')).toBe(0);

    const credit = await buy({ paymentMode: 'credito', dueDate: addMonths(month, 1) + '-15', taxCents: 1600 });
    after = await balances();
    expect(after('118.01') - before('118.01')).toBe(1600);
    expect(after('119.01') - before('119.01')).toBe(1600);
    expect(before('201.01') - after('201.01')).toBe(11_600);

    const payable = store.getRawDatabase().arApByBranch[BRANCH]!.find((r) => r.purchaseId === credit.id)!;
    const bank = store.getRawDatabase().bankAccountsByOrg[ORG]![0]!;
    await branch('post', `/expenses/payables/${payable.id}/pay`, {
      bankAccountId: bank.id, paidOn: today, amountCents: 5800,
    }).expect(200);
    after = await balances();
    expect(after('118.01') - before('118.01')).toBe(2400);
    expect(after('119.01') - before('119.01')).toBe(800);

    await buy({ paymentMode: 'contado', taxCents: -1 }, 10_000, 400);
  });

  it('un reembolso baja las ventas y los estados siguen cuadrando', async () => {
    const order = await sell();
    await sync();
    const range = `?dateFrom=${today}&dateTo=${today}`;
    const before = await statements(range);
    store.getRawDatabase().refundsByBranch[BRANCH] = [
      ...(store.getRawDatabase().refundsByBranch[BRANCH] ?? []),
      {
        ...(store.getRawDatabase().refundsByBranch[BRANCH]?.[0] ?? {}),
        id: 'ref-prueba',
        orderId: order.id,
        method: 'efectivo',
        amountCents: 1160,
        createdAt: new Date().toISOString(),
      } as never,
    ];
    await branch('post', '/finance/accounting-sync').expect(200);
    const after = await statements(range);
    expect(before.incomeStatement.totalRevenueCents - after.incomeStatement.totalRevenueCents).toBe(1000);
    expect(after.balanceSheet.isBalanced).toBe(true);
    const { totals } = await trial(range);
    expect(totals).toMatchObject({ isOpeningBalanced: true, isMovementsBalanced: true, isEndingBalanced: true });
  });

  it('al cambiar de año el resultado pasa a capital y el balance sigue cuadrando', async () => {
    await sync();
    const year = Number(today.slice(0, 4));
    for (const [date, cents] of [[`${year - 1}-12-15`, 5000], [`${year}-01-01`, 3000]] as const) {
      await send('post', '/accounting/journals', {
        entryDate: date,
        type: 'ingreso',
        concept: 'Ingreso de prueba',
        autoPost: true,
        lines: [
          { accountCode: '101.01', description: 'Caja', debitCents: cents, creditCents: 0 },
          { accountCode: '401.01', description: 'Venta', debitCents: 0, creditCents: cents },
        ],
      }).expect(201);
    }
    const day = `?dateFrom=${year}-01-01&dateTo=${year}-01-01`;
    const { rows, totals } = await trial(day);
    expect(totals).toMatchObject({ isOpeningBalanced: true, isEndingBalanced: true });
    expect(rows.find((r) => r.accountCode === '401.01')?.openingNetCents ?? 0).toBe(0);
    const { balanceSheet, incomeStatement } = await statements(day);
    expect(balanceSheet.isBalanced).toBe(true);
    expect(incomeStatement.totalRevenueCents).toBeGreaterThanOrEqual(3000);
  });

  it('la depreciación del equipo llega a las pólizas, y su baja lo saca de los libros', async () => {
    const before = await balances();
    const start = addMonths(month, -3);
    const { asset } = (
      await send('post', '/accounting/assets', {
        code: 'HORNO-9', name: 'Horno', category: 'Cocina', ownership: 'propio',
        costCents: 120_000, residualValueCents: 0, usefulLifeMonths: 12,
        inServiceDate: `${start}-10`, acquisition: 'ya_lo_tenia',
      }).expect(201)
    ).body;
    const done = await send('post', '/accounting/assets/depreciate-all', { periodLabel: month }).expect(200);
    expect(done.body).toEqual({ months: 4, assets: 1 });
    expect(
      (await send('post', '/accounting/assets/depreciate-all', { periodLabel: month })).body.months,
    ).toBe(0);
    await send('post', '/accounting/assets/depreciate-all', { periodLabel: addMonths(month, 1) }).expect(400);

    // La póliza del mes en curso se registra al terminar el mes
    const posted = today === lastDay(month) ? 4 : 3;
    let after = await balances();
    expect(after('154.01') - before('154.01')).toBe(120_000);
    expect(after('171.01') - before('171.01')).toBe(-10_000 * posted);
    expect((await statements()).balanceSheet.isBalanced).toBe(true);

    await send('post', `/accounting/assets/${asset.id}/dispose`, { status: 'baja' }).expect(201);
    after = await balances();
    expect(after('154.01') - before('154.01')).toBe(0);
    expect(after('171.01') - before('171.01')).toBe(0);
  });

  it('una factura recibida se liga una sola vez y solo acredita su IVA', async () => {
    const taxes =
      '<cfdi:Impuestos TotalImpuestosTrasladados="24.00"><cfdi:Traslados><cfdi:Traslado Impuesto="002" Importe="16.00"/><cfdi:Traslado Impuesto="003" Importe="8.00"/></cfdi:Traslados></cfdi:Impuestos>';
    const purchase = await buy({ paymentMode: 'contado' }, 12_400);
    const before = await balances();
    await receive('AAAA-1', taxes, '124.00');
    await receive('AAAA-2', taxes, '124.00');
    await receive('AAAA-3', taxes, '124.00', 'cancelado');
    const find = async (uuid: string) => (await invoices()).received.find((r) => r.uuid === uuid)!;
    const first = await find('AAAA-1');
    expect(first).toMatchObject({ taxCents: 1600, linked: null, cancelled: false });
    expect(first.suggestions.map((s) => s.id)).toContain(purchase.id);
    expect((await find('AAAA-3')).suggestions).toEqual([]);

    const target = { kind: 'compra', id: purchase.id };
    await send('post', `/accounting/invoices/${first.id}/link`, target).expect(200);
    expect((await find('AAAA-1')).linked?.id).toBe(purchase.id);
    const second = await find('AAAA-2');
    await send('post', `/accounting/invoices/${second.id}/link`, target).expect(409);
    await send('post', `/accounting/invoices/${(await find('AAAA-3')).id}/link`, target).expect(409);
    let after = await balances();
    expect(after('118.01') - before('118.01')).toBe(1600);
    // El comprobante acompaña a la compra y a su pago
    const entries = (await journals()).filter((e) => e.originRef === purchase.id && e.status === 'contabilizado');
    expect(entries.map((e) => e.cfdiUuid)).toEqual(['AAAA-1', 'AAAA-1']);

    // La otra no estaba capturada: nace como gasto pendiente
    await send('post', `/accounting/invoices/${second.id}/expense`, { categoryId: 'expcat-otros' }).expect(201);
    const expense = store.getRawDatabase().expensesByBranch[BRANCH]!.find((e) => e.cfdiUuid === 'AAAA-2')!;
    expect(expense).toMatchObject({ status: 'pendiente', amountCents: 12_400, taxCents: 1600 });
    after = await balances();
    expect(after('119.01') - before('119.01')).toBe(1600);
    const { documents } = (await send('get', '/accounting/portfolio/overview').expect(200)).body as {
      documents: PortfolioAccountDocument[];
    };
    expect(documents.find((d) => d.id === expense.id)).toMatchObject({
      source: 'gasto', direction: 'cxp', balanceCents: 12_400, fiscalUuid: 'AAAA-2',
    });

    await send('post', `/accounting/invoices/${first.id}/unlink`).expect(200);
    after = await balances();
    expect(after('118.01') - before('118.01')).toBe(0);
    const xml = (await send('get', '/accounting/annex24/xml?kind=polizas').expect(200)).body.xml as string;
    expect(xml).toContain('<PLZ:Transaccion ');
    expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
  });

  it('las facturas emitidas muestran las pólizas de sus ventas y no suman las canceladas', async () => {
    const order = await sell();
    await sync();
    const db = store.getRawDatabase();
    const invoice = (id: string, extra: Partial<StoredInvoice>) =>
      ({
        id, organizationId: ORG, branchId: BRANCH, mode: 'live', kind: 'individual', status: 'vigente',
        uuid: id, series: 'A', folio: id, orderIds: [order.id], receiver: { name: 'CLIENTE' },
        vatCents: 1600, totalCents: 11_600, createdAt: new Date().toISOString(), stampedAt: null, ...extra,
      }) as StoredInvoice;
    (db.invoicesByOrg ??= {})[ORG] = [
      invoice('1', {}),
      invoice('2', { status: 'cancelada' }),
      invoice('3', { mode: 'test' }),
    ];
    const result = await invoices();
    expect(result.issued.map((i) => i.id).sort()).toEqual(['1', '2']);
    expect(result.invoicedCents).toBe(11_600);
    expect(result.issued[0]!.entryFolios.length).toBeGreaterThan(0);
  });

  it('el papel de impuestos toma los importes de las pólizas del mes', async () => {
    await sell();
    await buy({ paymentMode: 'contado', taxCents: 1600 });
    const read = async () =>
      (await send('post', '/accounting/tax/workpapers', { periodLabel: month }).expect(201)).body.workpaper;
    const paper = await read();
    expect(paper.fromLedger).toBe(true);
    const { rows } = await trial(`?dateFrom=${month}-01&dateTo=${lastDay(month)}`);
    const net = (code: string) => {
      const row = rows.find((r) => r.accountCode === code);
      return (row?.periodDebitCents ?? 0) - (row?.periodCreditCents ?? 0);
    };
    expect(paper.ivaCreditablePaidCents).toBe(net('118.01'));
    expect(paper.ivaTransferredChargedCents).toBe(-net('208.01'));
    await read();
    const overview = (await send('get', '/accounting/tax/overview').expect(200)).body;
    expect(
      overview.workpapers.filter((w: { periodLabel: string }) => w.periodLabel === month),
    ).toHaveLength(1);
  });

  it('una póliza de un mes cerrado se corrige con fecha de hoy, y los folios no se repiten', async () => {
    const previous = addMonths(month, -1);
    const { entry } = (
      await send('post', '/accounting/journals', {
        entryDate: `${previous}-10`, type: 'diario', concept: 'Prueba', autoPost: true,
        lines: [
          { accountCode: '101.01', description: 'Caja', debitCents: 100, creditCents: 0 },
          { accountCode: '401.01', description: 'Venta', debitCents: 0, creditCents: 100 },
        ],
      }).expect(201)
    ).body as { entry: JournalEntry };
    const { periods } = (await send('get', '/accounting/overview').expect(200)).body;
    const period = periods.find((p: { label: string }) => p.label === previous);
    await send('patch', `/accounting/periods/${period.id}/status`, { status: 'cerrado' }).expect(200);
    const { reversal } = (
      await send('post', `/accounting/journals/${entry.id}/reverse`, { reason: 'Error' }).expect(201)
    ).body as { reversal: JournalEntry };
    expect(reversal.entryDate).toBe(today);
    await sync();
    const folios = (await journals()).map((e) => e.folio);
    expect(new Set(folios).size).toBe(folios.length);
  });
});

function lastDay(month: string): string {
  const date = new Date(`${addMonths(month, 1)}-01T12:00:00Z`);
  date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}
