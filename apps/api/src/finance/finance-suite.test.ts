import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type {
  AccountingSyncResult,
  CashFlowResponse,
  MonthlyStatement,
  PersistedOrder,
  ReceivablesResponse,
} from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;

describe('Ventas, gastos y finanzas cuadran con contabilidad', () => {
  let app: INestApplication;
  let store: TenantStoreService;
  let token: string;
  let cash: string;
  let today: string;

  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  const send = (method: Method, path: string, body?: object, as = token) => {
    const req = request(app.getHttpServer())
      [method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${as}`);
    return body ? req.send(body) : req;
  };
  const login = async (email: string) =>
    (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email })).body
      .token as string;
  const sell = async (quantity: number, payment: object, extra: object = {}) => {
    const order = (
      await send('post', '/orders', {
        channel: 'mostrador',
        tableId: null,
        guests: 1,
        items: [{ productId: 'prod-refresco', quantity }],
        sendRound: true,
      }).expect(201)
    ).body.order as PersistedOrder;
    await send('post', `/orders/${order.id}/payments`, {
      cashSessionId: cash,
      payments: [payment],
      ...extra,
    }).expect(201);
    return order;
  };
  const sync = async () =>
    (await send('post', '/finance/accounting-sync').expect(200)).body as AccountingSyncResult;
  const expectMatched = async () => {
    const result = await sync();
    const wrong = result.rows.filter(
      (r) => r.differenceCents !== 0 && r.differenceCents + r.manualCents !== 0,
    );
    expect(result.available).toBe(true);
    expect(wrong).toEqual([]);
    return result;
  };
  const flow = async (query = '') =>
    (
      await send(
        'get',
        `/finance/cash-flow?mode=realizado&from=2020-01-01&to=${today}&frequency=mes${query}`,
      ).expect(200)
    ).body as CashFlowResponse;
  const money = async () => {
    const { body } = await send('get', '/finance/accounts').expect(200);
    const sum = (list: Array<{ balanceCents: number }>) =>
      list.reduce((total, a) => total + a.balanceCents, 0);
    return { ...body, total: sum(body.accounts) + sum(body.drawers) };
  };

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    store = app.get(TenantStoreService);
    token = await login('ana@brisadelpuerto.mx');
    for (const plan of store.getRawDatabase().saasPlans) {
      plan.modules = [...new Set([...plan.modules, 'contabilidad.asistida', 'contabilidad.integral'])] as typeof plan.modules;
    }
    const registerId = (await send('get', '/cash').expect(200)).body.registers[0].id;
    cash = (
      await send('post', '/cash/sessions', { registerId, openingFloatCents: 50_000 }).expect(201)
    ).body.session.id;
    today = (await money()).today;
  });
  afterEach(async () => {
    await app.close();
  });

  it('los datos de ejemplo cuadran y sincronizar dos veces no duplica pólizas', async () => {
    const first = await expectMatched();
    expect(first.created).toBeGreaterThan(0);
    const second = await sync();
    expect(second).toMatchObject({ created: 0, updated: 0, reversed: 0 });
  });

  it('un día completo cuadra en caja, bancos, propinas, IVA y utilidad', async () => {
    const account = (
      await send('post', '/finance/accounts', {
        name: 'Banco de prueba',
        bankName: 'BBVA',
        openingBalanceCents: 100_000,
      }).expect(201)
    ).body.account;
    const safe = (
      await send('post', '/finance/accounts', { name: 'Caja fuerte', kind: 'efectivo' }).expect(201)
    ).body.account;

    await sell(2, { method: 'efectivo', amountAppliedCents: 7000, tipCents: 700 });
    const card = await sell(
      4,
      { method: 'tarjeta_externa', amountAppliedCents: 13_000, tipCents: 1000, externalReference: 'VOU-1' },
      { discountCents: 1000, discountReason: 'Clientes' },
    );
    await send('post', `/cash/sessions/${cash}/movements`, {
      type: 'retiro', amountCents: 10_000, reason: 'A la caja fuerte', bankAccountId: safe.id,
    }).expect(201);
    await send('post', `/cash/sessions/${cash}/movements`, {
      type: 'retiro', amountCents: 700, reason: 'Reparto al personal', forTips: true,
    }).expect(201);
    await send('post', `/cash/sessions/${cash}/movements`, {
      type: 'gasto_caja', amountCents: 1500, reason: 'Hielo', categoryId: 'expcat-otros',
    }).expect(201);
    const expense = (
      await send('post', '/expenses', {
        description: 'Recibo de luz', amountCents: 11_600, taxCents: 1600,
        categoryId: 'expcat-servicios', expenseDate: today,
        payment: { paidOn: today, paymentMethod: 'transferencia', bankAccountId: account.id },
      })
    );
    expect(expense.status, JSON.stringify(expense.body)).toBe(201);
    await send('post', '/expenses', {
      description: 'Renta', amountCents: 40_000, categoryId: 'expcat-otros', expenseDate: today,
    }).expect(201);
    await send('post', '/finance/other-transactions', {
      date: today, category: 'aportacion_socios', description: 'Aportación', bankAccountId: account.id, amountCents: 5000,
    }).expect(201);
    await expectMatched();

    // Depósito de la tarjeta con comisión real
    const receivables = (await send('get', '/finance/receivables').expect(200))
      .body as ReceivablesResponse;
    const row = receivables.rows.find((r) => r.reference === card.folio)!;
    expect(row).toMatchObject({ channel: 'tarjeta', grossCents: 14_000, status: 'por_cobrar' });
    const settlement = (
      await send('post', '/finance/receivables/settlements', {
        ids: [row.id], bankAccountId: account.id, date: today, depositCents: 13_500,
      }).expect(201)
    ).body.settlement;
    expect(settlement).toMatchObject({ grossCents: 14_000, feeCents: 500, netCents: 13_500 });
    await send('post', '/finance/receivables/settlements', {
      ids: [row.id], bankAccountId: account.id, date: today,
    }).expect(409);
    await expectMatched();

    // Corte con faltante, conciliación con depósito y su reversa
    await send('post', `/cash/sessions/${cash}/close`, { declaredCashCents: 45_000 }).expect(201);
    await expectMatched();
    await send('post', `/cash/sessions/${cash}/reconciliation`, {
      cashCents: 45_200, depositCents: 30_000, depositAccountId: safe.id,
    }).expect(201);
    await expectMatched();
    const before = await money();
    expect(before.accounts.find((a: { id: string }) => a.id === safe.id).balanceCents).toBe(40_000);
    expect((await flow()).closingCents).toBe(before.total);
    expect((await flow(`&account=${account.id}`)).closingCents).toBe(
      100_000 - 11_600 + 5000 + 13_500,
    );
    await send('delete', `/cash/sessions/${cash}/reconciliation`).expect(200);
    await send('delete', `/finance/receivables/settlements/${settlement.id}`).expect(200);
    await send('delete', `/expenses/${expense.body.expense.id}`).expect(200);
    await expectMatched();
    expect((await flow()).closingCents).toBe((await money()).total);
  });

  it('compras a crédito, reembolsos, traspasos y gastos pagados con la caja también cuadran', async () => {
    const [from, to] = await Promise.all(
      ['Banco uno', 'Banco dos'].map(
        async (name) =>
          (await send('post', '/finance/accounts', { name, openingBalanceCents: 90_000 }).expect(201))
            .body.account.id as string,
      ),
    );
    const purchase = await send('post', '/inventory/purchases', {
      supplierId: 'sup-mar-tierra',
      invoiceRef: 'FAC-CUADRE-1',
      type: 'compra',
      paidCents: 1000,
      bankAccountId: from,
      items: [{ ingredientId: 'ing-arroz-sushi', quantityInput: 2, unit: 'kg', unitCostPerMajorCents: 4000 }],
    });
    expect(purchase.status, JSON.stringify(purchase.body)).toBe(201);
    const order = await sell(2, {
      method: 'tarjeta_externa', amountAppliedCents: 7000, externalReference: 'VOU-2',
    });
    await send('post', `/orders/${order.id}/refunds`, {
      cashSessionId: cash, method: 'tarjeta_externa', amountCents: 3500, reason: 'Llegó frío',
    }).expect(201);
    await send('post', '/finance/account-transfers', {
      fromAccountId: from, toAccountId: to, amountCents: 20_000,
    }).expect(201);
    await send('post', '/expenses', {
      description: 'Gas', amountCents: 3000, categoryId: 'expcat-otros', expenseDate: today,
      payment: { paidOn: today, paymentMethod: 'efectivo', cashSessionId: cash },
    }).expect(201);
    await expectMatched();
    const row = (await send('get', '/expenses').expect(200)).body.rows.find(
      (r: { documentRef: string }) => r.documentRef === 'FAC-CUADRE-1',
    );
    expect(row).toMatchObject({ source: 'compra', amountCents: 8000, paidCents: 1000 });
    await send('post', `/expenses/payables/${row.payableId}/pay`, {
      bankAccountId: to, paidOn: today,
    }).expect(200);
    await expectMatched();
    const result = await flow();
    expect(result.closingCents).toBe((await money()).total);
    // Entre cuentas propias se cancela: queda solo el fondo con que abrió la caja
    expect(result.transferCents).toBe(50_000);
  });

  it('el estado de resultados separa descuentos, IVA y propinas, y suma por renglón', async () => {
    await sell(
      4,
      { method: 'efectivo', amountAppliedCents: 11_600, tipCents: 900 },
      { discountCents: 2400 },
    );
    const month = today.slice(0, 7);
    const read = async (query = '') =>
      (await send('get', `/finance/statement?end=${month}&months=3&scope=sucursal${query}`).expect(200))
        .body as MonthlyStatement;
    const base = await read();
    expect(base.months).toHaveLength(3);
    const total = (s: MonthlyStatement, key: string) =>
      s.rows.find((r) => r.key === key)?.totalCents ?? 0;
    expect(total(base, 'descuentos')).toBeGreaterThanOrEqual(2400);
    expect(total(base, 'ventas_netas')).toBe(
      total(base, 'ventas_brutas') - total(base, 'descuentos') - total(base, 'devoluciones') - total(base, 'impuestos'),
    );
    for (const parent of base.rows.filter((r) => base.rows.some((c) => c.parentKey === r.key))) {
      const children = base.rows.filter((c) => c.parentKey === parent.key);
      expect(children.reduce((sum, c) => sum + c.totalCents, 0), parent.key).toBe(parent.totalCents);
    }
    const withTips = await read('&tips=1');
    expect(total(withTips, 'ganancia_neta') - total(base, 'ganancia_neta')).toBe(
      total(withTips, 'propinas'),
    );
  });

  it('la conciliación bancaria solo termina sin diferencia y bloquea lo conciliado', async () => {
    const account = (
      await send('post', '/finance/accounts', { name: 'Banco', openingBalanceCents: 10_000 }).expect(201)
    ).body.account;
    const add = async (amountCents: number) =>
      (
        await send('post', '/finance/other-transactions', {
          date: today, category: 'otros_ingresos', description: 'Venta de equipo', bankAccountId: account.id, amountCents,
        }).expect(201)
      ).body.transaction;
    const first = await add(3000);
    await add(500);
    const { id } = (
      await send('post', '/finance/reconciliations', {
        bankAccountId: account.id, from: `${today.slice(0, 7)}-01`, to: today, statementBalanceCents: 13_000,
      }).expect(201)
    ).body.reconciliation;
    const detail = (await send('get', `/finance/reconciliations/${id}`).expect(200)).body;
    expect(detail).toMatchObject({ bookBalanceCents: 13_500, outstandingCents: 3500, differenceCents: 3000 });
    await send('patch', `/finance/reconciliations/${id}`, { status: 'conciliada' }).expect(409);
    const movement = detail.movements.find((m: { amountCents: number }) => m.amountCents === 3000);
    await send('patch', `/finance/reconciliations/${id}`, {
      checkedMovementIds: [movement.id], status: 'conciliada',
    }).expect(200);
    await send('delete', `/finance/other-transactions/${first.id}`).expect(409);
  });

  it('eliminar movimientos y ajustes recalcula el corte, la cuenta y la contabilidad', async () => {
    const session = () =>
      store.getRawDatabase().cashSessionsByBranch[BRANCH_ID]!.find((s) => s.id === cash)!;
    const accountId = (await money()).accounts[0].id;
    const before = await money();
    const move = async (body: object) =>
      (await send('post', `/cash/sessions/${cash}/movements`, body).expect(201)).body.movement
        .id as string;
    const remove = (id: string, reason = 'Fue una prueba', as = token) =>
      send('post', `/cash/sessions/${cash}/movements/${id}/remove`, { reason }, as);

    const toBank = await move({
      type: 'retiro',
      amountCents: 10_000,
      reason: 'Al banco',
      bankAccountId: accountId,
    });
    const income = await move({ type: 'ingreso', amountCents: 2_000, reason: 'Cambio' });
    await send('post', `/cash/sessions/${cash}/close`, { declaredCashCents: 42_000 }).expect(201);
    expect(session()).toMatchObject({ expectedCashCents: 42_000, differenceCents: 0 });
    const adjustment = (
      await send('post', `/cash/sessions/${cash}/adjustments`, {
        deltaCents: 17_400,
        reason: 'pruebas',
      }).expect(201)
    ).body.adjustment.id as string;
    await expectMatched();

    await remove(adjustment, 'x').expect(400);
    await remove(adjustment, 'Fue una prueba', await login('carlos@brisadelpuerto.mx')).expect(403);
    await send('post', `/cash/sessions/${cash}/reconciliation`, { cashCents: 42_000 }).expect(201);
    await remove(adjustment).expect(409);
    await send('delete', `/cash/sessions/${cash}/reconciliation`).expect(200);

    await remove(adjustment).expect(200);
    await remove(adjustment).expect(404);
    expect(session().postCloseAdjustments).toEqual([]);
    await remove(income).expect(200);
    expect(session()).toMatchObject({ expectedCashCents: 40_000, differenceCents: 2_000 });
    await remove(toBank).expect(200);
    expect(session()).toMatchObject({
      expectedCashCents: 50_000,
      declaredCashCents: 42_000,
      differenceCents: -8_000,
      movements: [],
    });
    expect((await money()).accounts[0].balanceCents).toBe(before.accounts[0].balanceCents);
    await expectMatched();
    const { movements } = (
      await send('get', `/cash/history?from=${today}&to=${today}`).expect(200)
    ).body;
    expect(movements).toEqual([]);
    expect(JSON.stringify(store.getRawDatabase())).toContain('Motivo: Fue una prueba');
  });

  it('flujo previsto: suma lo pendiente a partir del saldo de hoy', async () => {
    const start = (await money()).total;
    await send('post', '/expenses', {
      description: 'Renta por pagar', amountCents: 25_000, categoryId: 'expcat-otros', expenseDate: today,
    }).expect(201);
    const { body } = await send(
      'get',
      `/finance/cash-flow?mode=previsto&from=${today}&to=${today}&frequency=dia`,
    ).expect(200);
    expect(body.openingCents).toBe(start);
    expect(body.outflowCents).toBeGreaterThanOrEqual(25_000);
    expect(body.closingCents).toBe(body.openingCents + body.inflowCents - body.outflowCents);
  });

  it('quien cobra no ve ventas ni propinas del turno abierto, ni las finanzas', async () => {
    await sell(1, { method: 'efectivo', amountAppliedCents: 3500, tipCents: 200 });
    const path = `/cash/history?from=${today}&to=${today}`;
    const owner = (await send('get', path).expect(200)).body;
    expect(owner.hidesOpenShift).toBe(false);
    expect(owner.tips).toHaveLength(1);
    store.getRawDatabase().memberships.find((m) => m.userId === 'user-carlos')!.role = 'cashier';
    const as = await login('carlos@brisadelpuerto.mx');
    const blind = (await send('get', path, undefined, as).expect(200)).body;
    expect(blind.hidesOpenShift).toBe(true);
    expect(blind.tips).toHaveLength(0);
    await send('get', '/expenses', undefined, as).expect(403);
    await send('get', '/finance/accounts', undefined, as).expect(403);
    await send('post', '/finance/accounting-sync', undefined, as).expect(403);
  });

  it('las reservas se pueden cambiar sin chocar consigo mismas', async () => {
    const body = { dateLocal: '2030-05-10', timeLocal: '20:00', partySize: 2, customerName: 'Luz' };
    const { reservation } = (await send('post', '/reservations', body).expect(201)).body;
    const changed = (
      await send('patch', `/reservations/${reservation.id}`, {
        ...body, tableId: reservation.tableId, timeLocal: '20:30', partySize: 3,
      }).expect(200)
    ).body.reservation;
    expect(changed).toMatchObject({ timeLocal: '20:30', partySize: 3, tableId: reservation.tableId });
    const other = (await send('post', '/reservations', { ...body, timeLocal: '14:00', customerName: 'Raúl' }).expect(201)).body.reservation;
    await send('patch', `/reservations/${other.id}`, {
      ...body, customerName: 'Raúl', tableId: reservation.tableId,
    }).expect(409);
  });

  it('el portal de reservas muestra la sucursal y no acepta fechas pasadas', async () => {
    const portal = `/api/v1/public/reservations/${BRANCH_ID}`;
    const server = app.getHttpServer();
    const info = (await request(server).get(portal).expect(200)).body;
    expect(info.branchId).toBe(BRANCH_ID);
    expect(info.businessName).not.toBe('');
    const body = { customerName: 'Rosa', partySize: 2, timeLocal: '20:00' };
    await request(server).post(portal).send({ ...body, dateLocal: '2020-01-01' }).expect(400);
    await request(server).post(portal).send({ ...body, dateLocal: 'ma�ana' }).expect(400);
    await request(server).post(portal).send({ ...body, dateLocal: today }).expect(201);
  });

  it('los reportes suman lo cobrado, sin las cuentas abiertas', async () => {
    await sell(2, { method: 'efectivo', amountAppliedCents: 7000, tipCents: 700 });
    const { reports } = (await send('get', '/finance/overview?period=mensual').expect(200)).body;
    const total = (rows: Array<{ salesCents: number }>) =>
      rows.reduce((sum, row) => sum + row.salesCents, 0);
    const branch = reports.byBranch.find((b: { branchId: string }) => b.branchId === BRANCH_ID);
    expect(branch.salesCents).toBe(7000);
    expect(total(reports.byChannel)).toBe(7000);
    expect(total(reports.byWaiter)).toBe(7000);
    expect(total(reports.tableHeatmap)).toBe(0);
  });
});
