import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  EXPENSE_GROUP_LABELS,
  addDays,
  addMonths,
  calculatePersistedOrderDiscountCents,
  isIsoDate,
  isOrderSettled,
  type AccountingMatchRow,
  type AccountingSyncResult,
  type CashFlowFrequency,
  type CashFlowPoint,
  type CashFlowResponse,
  type MonthlyStatement,
  type SessionContext,
  type StatementCostMode,
  type StatementRow,
} from '@mesa-norte/contracts';
import { AccountingService } from '../accounting/accounting.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { localDate } from './bank-ledger';
import {
  ACCOUNT,
  accountCodeOf,
  buildOperationEntries,
  drawerId,
  expenseDateOf,
  isTipPayout,
  sessionEndingCents,
  type ResultBucket,
} from './operation-entries';
import { ExpensesService } from './expenses.service';
import { TreasuryService } from './treasury.service';

const MAX_POINTS = 400;

/** Nombre del renglón de flujo de caja según lo que originó el movimiento */
const FLOW_LABELS: Record<string, string> = {
  ventas_dia: 'Ventas en efectivo',
  devoluciones_dia: 'Reembolsos en efectivo',
  liquidacion: 'Depósitos de tarjetas y transferencias',
  gasto: 'Gastos',
  compra: 'Compras de inventario',
  por_cobrar_pagar: 'Cuentas por cobrar y pagar',
  otra_transaccion: 'Otras transacciones',
  caja: 'Movimientos y diferencias de caja',
  importado_estado: 'Movimientos importados del banco',
};

interface FlowEvent {
  date: string;
  label: string;
  amountCents: number;
  isTransfer: boolean;
}

/** Negocio y sucursales cuyo dinero se suma */
export interface MoneyScope {
  organization: { id: string };
  allowedBranches: ReadonlyArray<{ id: string; name: string; timezone: string }>;
}

@Injectable()
export class FinanceReportsService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(TreasuryService) private readonly treasury: TreasuryService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Inject(AccountingService) private readonly accounting: AccountingService,
  ) {}

  /** Efectivo que hoy debe haber en las cajas de una sucursal */
  drawerBalanceCents(branchId: string): number {
    const db = this.store.getRawDatabase();
    const latest = new Map<string, (typeof sessions)[number]>();
    const sessions = db.cashSessionsByBranch[branchId] ?? [];
    for (const session of sessions) {
      const current = latest.get(session.registerId);
      if (!current || session.openedAt > current.openedAt) latest.set(session.registerId, session);
    }
    let total = 0;
    for (const session of latest.values()) {
      if (session.status === 'cerrada') {
        total += sessionEndingCents(session);
        continue;
      }
      const cash = <T extends { cashSessionId: string; method: string }>(list: T[] | undefined) =>
        (list ?? []).filter((x) => x.cashSessionId === session.id && x.method === 'efectivo');
      total += session.openingFloatCents;
      total += cash(db.paymentsByBranch[branchId]).reduce(
        (sum, p) => sum + p.amountAppliedCents + p.tipCents,
        0,
      );
      total -= cash(db.refundsByBranch[branchId]).reduce((sum, r) => sum + r.amountCents, 0);
      total += session.movements.reduce(
        (sum, m) => sum + (m.type === 'ingreso' ? m.amountCents : -m.amountCents),
        0,
      );
    }
    return total;
  }

  private moneyAccounts(session: MoneyScope) {
    return [
      ...session.allowedBranches.map((b) => ({
        id: drawerId(b.id),
        name: session.allowedBranches.length > 1 ? `Caja física · ${b.name}` : 'Caja física',
      })),
      ...this.treasury
        .accounts(session.organization.id)
        .map(({ id, name }) => ({ id, name })),
    ];
  }

  cashFlow(
    session: MoneyScope,
    input: {
      mode: 'realizado' | 'previsto';
      from: string;
      to: string;
      frequency: CashFlowFrequency;
      accountId?: string;
    },
  ): CashFlowResponse {
    if (!isIsoDate(input.from) || !isIsoDate(input.to) || input.from > input.to) {
      throw new BadRequestException('El rango de fechas no es válido.');
    }
    const orgId = session.organization.id;
    const accounts = this.moneyAccounts(session);
    if (input.accountId && !accounts.some((a) => a.id === input.accountId)) {
      throw new NotFoundException('Cuenta no encontrada.');
    }
    const scope = new Set(input.accountId ? [input.accountId] : accounts.map((a) => a.id));
    const entries = buildOperationEntries(this.store.getRawDatabase(), orgId);
    const today = this.treasury.today(orgId);

    let openingCents = 0;
    const events: FlowEvent[] = [];
    for (const entry of entries) {
      const amountCents = entry.lines
        .filter((l) => l.moneyId && scope.has(l.moneyId))
        .reduce((sum, l) => sum + l.debitCents - l.creditCents, 0);
      if (amountCents === 0) continue;
      if (entry.originType === 'saldo_inicial' || (input.mode === 'previsto' && entry.date <= today)) {
        openingCents += amountCents;
        continue;
      }
      if (input.mode === 'previsto') continue;
      events.push({
        date: entry.date,
        label: FLOW_LABELS[entry.originType] ?? 'Otros movimientos',
        amountCents,
        isTransfer: entry.lines.every((l) => l.moneyId || l.accountCode === ACCOUNT.unexplained),
      });
    }
    if (input.mode === 'previsto') {
      events.push(...this.expectedEvents(session, input.to, today, input.accountId));
    }

    const points: CashFlowPoint[] = [];
    for (let from = input.from; from <= input.to; ) {
      const next = this.nextPeriod(from, input.frequency);
      points.push({
        label: input.frequency === 'mes' ? from.slice(0, 7) : from,
        from,
        inflowCents: 0,
        outflowCents: 0,
        transferCents: 0,
        balanceCents: 0,
      });
      if (points.length > MAX_POINTS) {
        throw new BadRequestException('Elige un rango más corto o agrupa por semana o mes.');
      }
      from = next;
    }
    const lines = new Map<string, { label: string; inflowCents: number; outflowCents: number }>();
    for (const event of events) {
      if (event.date > input.to) continue;
      if (event.date < input.from) {
        openingCents += event.amountCents;
        continue;
      }
      const point = points.filter((p) => p.from <= event.date).at(-1)!;
      if (event.isTransfer) {
        point.transferCents += event.amountCents;
        continue;
      }
      const line = lines.get(event.label) ?? { label: event.label, inflowCents: 0, outflowCents: 0 };
      if (event.amountCents > 0) {
        point.inflowCents += event.amountCents;
        line.inflowCents += event.amountCents;
      } else {
        point.outflowCents -= event.amountCents;
        line.outflowCents -= event.amountCents;
      }
      lines.set(event.label, line);
    }
    let balance = openingCents;
    for (const point of points) {
      balance += point.inflowCents - point.outflowCents + point.transferCents;
      point.balanceCents = balance;
    }
    const total = (key: 'inflowCents' | 'outflowCents' | 'transferCents') =>
      points.reduce((sum, p) => sum + p[key], 0);
    return {
      mode: input.mode,
      from: input.from,
      to: input.to,
      openingCents,
      inflowCents: total('inflowCents'),
      outflowCents: total('outflowCents'),
      transferCents: total('transferCents'),
      closingCents: balance,
      points,
      lines: [...lines.values()].sort(
        (a, b) => b.inflowCents + b.outflowCents - (a.inflowCents + a.outflowCents),
      ),
      accounts,
    };
  }

  private nextPeriod(from: string, frequency: CashFlowFrequency): string {
    if (frequency === 'dia') return addDays(from, 1);
    if (frequency === 'mes') return `${addMonths(from.slice(0, 7), 1)}-01`;
    // Las semanas empiezan en lunes
    const weekday = (new Date(`${from}T12:00:00Z`).getUTCDay() + 6) % 7;
    return addDays(from, 7 - weekday);
  }

  /** Lo que falta por cobrar y por pagar; lo vencido se espera hoy */
  private expectedEvents(
    session: MoneyScope,
    to: string,
    today: string,
    accountId?: string,
  ): FlowEvent[] {
    const orgId = session.organization.id;
    const branchIds = session.allowedBranches.map((b) => b.id);
    const due = (date: string) => (date < today ? today : date);
    const events: FlowEvent[] = this.treasury
      .receivables(orgId, branchIds)
      .rows.filter((r) => r.status === 'por_cobrar' && (!accountId || r.bankAccountId === accountId))
      .map((r) => ({
        date: due(r.dueDate),
        label: r.channel === 'cliente' ? 'Clientes a crédito' : 'Tarjetas y transferencias por depositar',
        amountCents: r.netCents,
        isTransfer: false,
      }));
    // No se sabe con qué cuenta se pagarán: solo cuentan al ver todas
    if (accountId) return events;
    for (const branch of session.allowedBranches) {
      const { rows } = this.expenses.list(orgId, branch.id);
      for (const row of rows) {
        const pending = row.amountCents - row.paidCents;
        if (pending <= 0) continue;
        events.push({
          date: due(row.dueDate),
          label: row.source === 'compra' ? 'Compras a crédito' : 'Gastos por pagar',
          amountCents: -pending,
          isTransfer: false,
        });
      }
      const db = this.store.getRawDatabase();
      const latest = new Map<string, { date: string; amountCents: number; period: string }>();
      for (const expense of db.expensesByBranch[branch.id] ?? []) {
        if (!expense.isRecurring) continue;
        const key = `${expense.categoryId ?? expense.category}|${expense.description.toLowerCase()}`;
        const date = expenseDateOf(expense, branch.timezone);
        if (date > (latest.get(key)?.date ?? '')) {
          latest.set(key, {
            date,
            amountCents: expense.amountCents,
            period: expense.recurrencePeriod ?? 'mensual',
          });
        }
      }
      for (const { date, amountCents, period } of latest.values()) {
        for (let step = 1; step <= MAX_POINTS; step += 1) {
          const next =
            period === 'mensual'
              ? this.sameDayMonths(date, step)
              : addDays(date, step * (period === 'semanal' ? 7 : 15));
          if (next > to) break;
          if (next <= today) continue;
          events.push({
            date: next,
            label: 'Gastos recurrentes',
            amountCents: -amountCents,
            isTransfer: false,
          });
        }
      }
    }
    return events;
  }

  /** El 31 de enero más un mes es el 28 de febrero */
  private sameDayMonths(date: string, months: number): string {
    const month = addMonths(date.slice(0, 7), months);
    const lastDay = addDays(`${addMonths(month, 1)}-01`, -1);
    const target = `${month}-${date.slice(8)}`;
    return target > lastDay ? lastDay : target;
  }

  statement(
    session: SessionContext,
    input: {
      branchIds: readonly string[];
      endMonth: string;
      count: number;
      costMode: StatementCostMode;
      includeTips: boolean;
    },
  ): MonthlyStatement {
    if (!isIsoDate(`${input.endMonth}-01`)) throw new BadRequestException('El mes no es válido.');
    const count = Math.min(24, Math.max(1, Math.round(input.count) || 1));
    const months = Array.from({ length: count }, (_, i) =>
      addMonths(input.endMonth, i - count + 1),
    );
    const db = this.store.getRawDatabase();
    const orgId = session.organization.id;
    const branches = new Set(input.branchIds);
    const today = this.treasury.today(orgId);
    const entries = buildOperationEntries(db, orgId).filter(
      (e) => (!e.branchId || branches.has(e.branchId)) && e.date <= today,
    );

    const rows: StatementRow[] = [];
    const empty = () => months.map(() => 0);
    const add = (
      key: string,
      label: string,
      kind: StatementRow['kind'],
      valuesCents: number[],
      parentKey: string | null = null,
    ) => {
      rows.push({
        key,
        label,
        kind,
        parentKey,
        valuesCents,
        totalCents: valuesCents.reduce((sum, v) => sum + v, 0),
      });
      return valuesCents;
    };
    const plus = (...lists: number[][]) => months.map((_, i) => lists.reduce((s, l) => s + l[i]!, 0));
    const minus = (a: number[], ...rest: number[][]) =>
      months.map((_, i) => rest.reduce((s, l) => s - l[i]!, a[i]!));

    /** Suma por mes de un renglón, con el detalle que lo compone */
    const collect = (bucket: ResultBucket, side: 'debe' | 'haber') => {
      const details = new Map<string, number[]>();
      for (const entry of entries) {
        const month = months.indexOf(entry.date.slice(0, 7));
        if (month < 0) continue;
        for (const line of entry.lines) {
          if (line.bucket !== bucket) continue;
          const name = line.detail ?? '';
          const values = details.get(name) ?? empty();
          const signed = line.debitCents - line.creditCents;
          values[month] = values[month]! + (side === 'debe' ? signed : -signed);
          details.set(name, values);
        }
      }
      return details;
    };
    const total = (details: Map<string, number[]>) => plus(empty(), ...details.values());
    const addDetails = (key: string, details: Map<string, number[]>, kind: StatementRow['kind']) => {
      const list = [...details].filter(([, values]) => values.some((v) => v !== 0));
      for (const [name, values] of list.sort(([a], [b]) => a.localeCompare(b))) {
        add(`${key}:${name}`, name, kind, values, key);
      }
    };

    const channels = collect('ventas', 'haber');
    const taxes = total(collect('impuestos', 'haber'));
    const refundTaxes = total(collect('impuestos_devueltos', 'debe'));
    const refunds = plus(total(collect('devoluciones', 'debe')), refundTaxes);
    const discounts = empty();
    for (const branchId of branches) {
      const timezone = db.branches.find((b) => b.id === branchId)?.timezone ?? 'America/Mazatlan';
      const paidAt = new Map<string, string>();
      for (const p of db.paymentsByBranch[branchId] ?? []) {
        if (p.createdAt > (paidAt.get(p.orderId) ?? '')) paidAt.set(p.orderId, p.createdAt);
      }
      for (const order of db.ordersByBranch[branchId] ?? []) {
        if (!isOrderSettled(order)) continue;
        const cents = calculatePersistedOrderDiscountCents(order);
        const on = localDate(paidAt.get(order.id) ?? order.createdAt, timezone);
        const month = months.indexOf(on.slice(0, 7));
        if (cents > 0 && month >= 0) discounts[month] = discounts[month]! + cents;
      }
    }
    const collected = plus(total(channels), taxes);
    const gross = add('ventas_brutas', 'Ventas brutas', 'suma', plus(collected, discounts));
    // El detalle por canal incluye el IVA para que sume lo mismo que el cliente pagó
    const channelTotals = total(channels);
    const taxShare = new Map(
      [...channels].map(([name, values]) => [
        name,
        values.map((v, i) => v + Math.round((v * taxes[i]!) / (channelTotals[i] || 1))),
      ]),
    );
    const roundingGap = minus(collected, ...taxShare.values());
    const firstChannel = [...taxShare.values()][0];
    if (firstChannel) roundingGap.forEach((gap, i) => (firstChannel[i] = firstChannel[i]! + gap));
    addDetails('ventas_brutas', taxShare, 'suma');
    if (discounts.some((v) => v !== 0)) {
      add('ventas_brutas:descuentos', 'Descontado al cobrar', 'suma', discounts, 'ventas_brutas');
    }
    add('descuentos', 'Descuentos', 'resta', discounts);
    add('devoluciones', 'Reembolsos', 'resta', refunds);
    const netTaxes = add('impuestos', 'Impuestos sobre ventas (IVA)', 'resta', minus(taxes, refundTaxes));
    const net = add('ventas_netas', 'Ventas netas', 'total', minus(gross, discounts, refunds, netTaxes));
    let income = net;
    if (input.includeTips) {
      income = plus(net, add('propinas', 'Propinas recibidas', 'suma', total(collect('propinas', 'haber'))));
    }

    const sold = input.costMode === 'vendida';
    const costDetails = sold
      ? new Map([...collect('costo', 'debe'), ...collect('merma', 'debe')])
      : collect('compras', 'debe');
    const cost = add(
      'costo',
      sold ? 'Costo de mercadería vendida' : 'Costo de mercadería comprada',
      'resta',
      total(costDetails),
    );
    addDetails('costo', costDetails, 'resta');
    const margin = add('ganancia_bruta', 'Ganancia bruta', 'total', minus(income, cost));

    const expenseTotals = (['operacionales', 'administrativos', 'financieros'] as const).map(
      (group) => {
        const details = collect(group, 'debe');
        const values = add(group, EXPENSE_GROUP_LABELS[group], 'resta', total(details));
        addDetails(group, details, 'resta');
        return values;
      },
    );
    const operating = add('resultado_operativo', 'Resultado operativo', 'total', minus(margin, ...expenseTotals));
    const otherIncome = collect('otros_ingresos', 'haber');
    const incomes = add('otros_ingresos', 'Otros ingresos', 'suma', total(otherIncome));
    addDetails('otros_ingresos', otherIncome, 'suma');
    const otherExpense = collect('no_operativos', 'debe');
    const outcomes = add('no_operativos', EXPENSE_GROUP_LABELS.no_operativos, 'resta', total(otherExpense));
    addDetails('no_operativos', otherExpense, 'resta');
    add('ganancia_neta', 'Ganancia neta', 'total', minus(plus(operating, incomes), outcomes));
    return { months, costMode: input.costMode, includeTips: input.includeTips, rows };
  }

  /** Pasa la operación a pólizas y compara los saldos de los dos lados */
  syncAccounting(session: SessionContext): AccountingSyncResult {
    const orgId = session.organization.id;
    const unavailable: AccountingSyncResult = {
      available: false,
      created: 0,
      updated: 0,
      reversed: 0,
      inClosedPeriods: 0,
      manuallyReversed: 0,
      matched: false,
      rows: [],
      unexplainedCashCents: 0,
      syncedAt: new Date().toISOString(),
    };
    if (!this.accounting.canUse(session)) return unavailable;
    const db = this.store.getRawDatabase();
    const today = this.treasury.today(orgId);
    const operations = buildOperationEntries(db, orgId, this.accounting.manuallyPostedRefs(session));
    const counts = this.accounting.syncOperations(session, operations, today);
    const rows = this.matchRows(session, today);
    return {
      ...unavailable,
      ...counts,
      available: true,
      rows,
      matched: rows.every((r) => r.differenceCents === 0 || r.differenceCents + r.manualCents === 0),
      unexplainedCashCents: -(this.accounting.accountBalances(session).get(ACCOUNT.unexplained) ?? 0),
    };
  }

  private matchRows(session: SessionContext, today: string): AccountingMatchRow[] {
    const db = this.store.getRawDatabase();
    const orgId = session.organization.id;
    const branches = db.branches.filter((b) => b.organizationId === orgId);
    const branchIds = branches.map((b) => b.id);
    const balances = this.accounting.accountBalances(session);
    const month = today.slice(0, 7);
    const range = { from: `${month}-01`, to: today };
    const monthBalances = this.accounting.accountBalances(session, range);
    const manual = this.accounting.accountBalances(session, undefined, true);
    const monthManual = this.accounting.accountBalances(session, range, true);
    const sum = <T>(list: readonly T[], value: (item: T) => number) =>
      list.reduce((acc, item) => acc + value(item), 0);
    const all = <T>(byBranch: Record<string, T[]>) => branchIds.flatMap((id) => byBranch[id] ?? []);
    const ledger = (codes: readonly string[], sign: 1 | -1, monthly = false) => {
      const of = (source: Map<string, number>) => sign * sum(codes, (code) => source.get(code) ?? 0) + 0;
      return {
        accountingCents: of(monthly ? monthBalances : balances),
        manualCents: of(monthly ? monthManual : manual),
      };
    };

    const accounts = this.treasury.accounts(orgId);
    const receivables = this.treasury.receivables(orgId, branchIds).rows.filter((r) => r.status === 'por_cobrar');
    const pendingPayables = all(db.arApByBranch).filter((r) => r.kind === 'por_pagar');
    const returns = all(db.purchasesByBranch).filter((p) => p.type === 'devolucion');
    const pendingExpenses = branches.flatMap((b) =>
      (db.expensesByBranch[b.id] ?? []).filter(
        (e) => e.status !== 'pagado' && expenseDateOf(e, b.timezone) <= today,
      ),
    );
    const payouts = all(db.cashSessionsByBranch)
      .flatMap((s) => s.movements)
      .filter((m) => isTipPayout(m) && !m.bankAccountId);
    const result = this.statement(session, {
      branchIds,
      endMonth: month,
      count: 1,
      costMode: 'vendida',
      includeTips: false,
    }).rows;
    const value = (key: string) => result.find((r) => r.key === key)?.totalCents ?? 0;
    const resultCodes = [...monthBalances.keys()].filter((code) => /^[4-7]/.test(code));

    const rows: Array<Omit<AccountingMatchRow, 'differenceCents'>> = [
      { key: 'ventas', label: 'Ventas netas del mes', accountCodes: '401.01, 402.01', operationCents: value('ventas_netas'), ...ledger([ACCOUNT.sales, ACCOUNT.returns], -1, true) },
      { key: 'utilidad', label: 'Ganancia neta del mes', accountCodes: '4 a 7', operationCents: value('ganancia_neta'), ...ledger(resultCodes, -1, true) },
      { key: 'cajas', label: 'Efectivo en cajas', accountCodes: ACCOUNT.drawer, operationCents: sum(branchIds, (id) => this.drawerBalanceCents(id)), ...ledger([ACCOUNT.drawer], 1) },
      { key: 'efectivo', label: 'Cuentas de efectivo', accountCodes: ACCOUNT.safe, operationCents: sum(accounts.filter((a) => accountCodeOf(a) === ACCOUNT.safe), (a) => a.balanceCents), ...ledger([ACCOUNT.safe], 1) },
      { key: 'bancos', label: 'Bancos', accountCodes: ACCOUNT.bank, operationCents: sum(accounts.filter((a) => accountCodeOf(a) === ACCOUNT.bank), (a) => a.balanceCents), ...ledger([ACCOUNT.bank], 1) },
      { key: 'por_depositar', label: 'Tarjetas y transferencias por depositar', accountCodes: ACCOUNT.toSettle, operationCents: sum(receivables.filter((r) => r.channel !== 'cliente'), (r) => r.grossCents), ...ledger([ACCOUNT.toSettle], 1) },
      { key: 'clientes', label: 'Clientes por cobrar', accountCodes: ACCOUNT.customers, operationCents: sum(receivables.filter((r) => r.channel === 'cliente'), (r) => r.grossCents), ...ledger([ACCOUNT.customers], 1) },
      { key: 'por_pagar', label: 'Proveedores y gastos por pagar', accountCodes: '201.01, 205.02, 210.01, 216.01', operationCents: sum(pendingPayables, (r) => r.amountCents - r.settledCents) + sum(pendingExpenses, (e) => e.amountCents) - sum(returns, (r) => r.totalCents), ...ledger([ACCOUNT.suppliers, ACCOUNT.creditors, ACCOUNT.payroll, ACCOUNT.payrollTaxes], -1) },
      { key: 'propinas', label: 'Propinas por repartir', accountCodes: ACCOUNT.tips, operationCents: sum(all(db.paymentsByBranch), (p) => p.tipCents) - sum(payouts, (m) => m.amountCents), ...ledger([ACCOUNT.tips], -1) },
    ];
    return rows.map((r) => ({ ...r, differenceCents: r.operationCents - r.accountingCents }));
  }
}
