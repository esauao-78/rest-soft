import {
  DEFAULT_EXPENSE_CATEGORIES,
  LEGACY_CATEGORY_ID,
  ORDER_CHANNEL_LABELS,
  OTHER_TRANSACTION_CATEGORIES,
  addDays,
  addMonths,
  bankAccountKind,
  isOrderSettled,
  splitIncludedTax,
  unitCostCents,
  type BankAccountRecord,
  type BankMovementRecord,
  type BranchSummary,
  type CashMovement,
  type CashSession,
  type ExpenseCategoryRecord,
  type ExpenseFinancialGroup,
  type ExpenseRecord,
  type InventoryMovement,
  type JournalEntryType,
  type PaymentMethod,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import type { PersistedTenantDatabase } from '../store/seed-data';
import { localDate } from './bank-ledger';

/**
 * Traduce la operación del restaurante (cobros, gastos, compras, caja y bancos) a asientos
 * de partida doble. El flujo de caja, el estado de resultados y las pólizas salen de aquí,
 * por eso siempre cuentan lo mismo.
 */

export const ACCOUNT = {
  drawer: '101.01',
  safe: '101.02',
  bank: '102.01',
  customers: '105.01',
  toSettle: '105.02',
  /** Efectivo que entró o salió sin decir de dónde o a dónde */
  unexplained: '107.01',
  inventory: '115.01',
  taxCredit: '118.01',
  taxCreditPending: '119.01',
  suppliers: '201.01',
  tips: '205.01',
  creditors: '205.02',
  taxCharged: '208.01',
  payroll: '210.01',
  payrollTaxes: '216.01',
  equipment: '154.01',
  depreciationReserve: '171.01',
  openingCapital: '304.01',
  sales: '401.01',
  returns: '402.01',
  cost: '501.01',
  waste: '501.02',
  depreciation: '601.06',
  fees: '601.04',
  drawerDifference: '601.12',
  otherExpense: '703.01',
  otherIncome: '704.01',
} as const;

export type ResultBucket =
  | 'ventas'
  | 'impuestos'
  | 'devoluciones'
  | 'impuestos_devueltos'
  | 'propinas'
  | 'costo'
  | 'merma'
  | 'compras'
  | 'otros_ingresos'
  | Exclude<ExpenseFinancialGroup, 'mercaderia'>;

export interface OperationLine {
  accountCode: string;
  description: string;
  debitCents: number;
  creditCents: number;
  /** Caja (`caja:<sucursal>`) o cuenta que se mueve con este renglón */
  moneyId?: string;
  bucket?: ResultBucket;
  detail?: string;
}

export interface OperationEntry {
  key: string;
  date: string;
  branchId: string | null;
  type: JournalEntryType;
  originType: string;
  originRef: string;
  concept: string;
  /** Factura que ampara la operación */
  cfdiUuid?: string | null;
  thirdPartyRfc?: string | null;
  lines: OperationLine[];
}

export const drawerId = (branchId: string) => `caja:${branchId}`;

export function accountCodeOf(account: BankAccountRecord): string {
  return bankAccountKind(account) === 'efectivo' ? ACCOUNT.safe : ACCOUNT.bank;
}

export function expenseCategories(
  db: PersistedTenantDatabase,
  organizationId: string,
): ExpenseCategoryRecord[] {
  db.expenseCategoriesByOrg ??= {};
  return (db.expenseCategoriesByOrg[organizationId] ??= DEFAULT_EXPENSE_CATEGORIES.map((c) => ({
    ...c,
    organizationId,
    active: true,
  })));
}

export function expenseCategoryId(expense: ExpenseRecord): string {
  return expense.categoryId ?? LEGACY_CATEGORY_ID[expense.category] ?? 'expcat-otros';
}

/** Día del gasto; los capturados antes de tener este dato usan su vencimiento si ya pasó */
export function expenseDateOf(expense: ExpenseRecord, timezone: string): string {
  if (expense.expenseDate) return expense.expenseDate;
  const captured = localDate(expense.createdAt, timezone);
  return expense.dueDate && expense.dueDate < captured ? expense.dueDate : captured;
}

export function expensePaidOn(expense: ExpenseRecord, timezone: string): string | null {
  if (expense.status !== 'pagado') return null;
  return expense.paidOn ?? expenseDateOf(expense, timezone);
}

/** A quién se le debe un gasto pendiente */
function creditorOf(expense: ExpenseRecord | undefined): string {
  if (expense?.payrollPart === 'neto') return ACCOUNT.payroll;
  if (expense?.payrollPart === 'impuestos') return ACCOUNT.payrollTaxes;
  return ACCOUNT.creditors;
}

const lastDayOf = (month: string) => addDays(`${addMonths(month, 1)}-01`, -1);

export function isTipPayout(movement: CashMovement): boolean {
  return movement.type === 'retiro' && (movement.forTips ?? /propina/i.test(movement.reason));
}

/** Movimiento con el que se pagó un gasto desde una cuenta */
export function movementOfExpense(
  movements: readonly BankMovementRecord[],
  expense: ExpenseRecord,
): BankMovementRecord | undefined {
  return movements.find(
    (m) =>
      (m.sourceType === 'gasto' && m.sourceId === expense.id) ||
      (!m.sourceType &&
        (m.type === 'gasto' || m.type === 'no_operativo') &&
        m.bankAccountId === expense.bankAccountId &&
        m.amountCents === -expense.amountCents &&
        m.reference === (expense.privateReceiptRef || expense.id)),
  );
}

/**
 * Costo de receta de una cuenta cobrada. Se guarda la primera vez: si mañana sube el
 * insumo, la utilidad de ayer no cambia.
 */
export function orderCostCents(
  db: PersistedTenantDatabase,
  organizationId: string,
  order: PersistedOrder,
): number {
  db.orderCostsByOrg ??= {};
  const costs = (db.orderCostsByOrg[organizationId] ??= {});
  const saved = costs[order.id];
  if (saved !== undefined) return saved;
  const products = db.productsByOrg[organizationId] ?? [];
  const recipes = db.productRecipesByOrg[organizationId] ?? [];
  let total = 0;
  for (const item of order.items) {
    if (item.elaborationStatus === 'cancelado') continue;
    const product = products.find((p) => p.id === item.productId);
    const unit = (product && unitCostCents(product, products, recipes)) ?? 0;
    total += unit * item.quantity;
  }
  costs[order.id] = total;
  return total;
}

/** Efectivo con el que quedó la caja después del corte, los ajustes y lo que se depositó */
export function sessionEndingCents(session: CashSession): number {
  const counted =
    session.reconciliation?.cashCents ??
    (session.declaredCashCents ?? 0) +
      session.postCloseAdjustments.reduce((sum, a) => sum + a.deltaCents, 0);
  return counted - (session.reconciliation?.depositCents ?? 0);
}

class EntryBuilder {
  private readonly lines = new Map<string, OperationLine>();

  /** Positivo = cargo, negativo = abono; junta los renglones iguales */
  add(
    accountCode: string,
    signedCents: number,
    description: string,
    extra: Pick<OperationLine, 'moneyId' | 'bucket' | 'detail'> = {},
  ): this {
    if (signedCents === 0) return this;
    const id = [accountCode, extra.moneyId, extra.bucket, extra.detail].join('|');
    const current = this.lines.get(id);
    const total = (current ? current.debitCents - current.creditCents : 0) + signedCents;
    this.lines.set(id, {
      accountCode,
      description,
      ...extra,
      debitCents: Math.max(0, total),
      creditCents: Math.max(0, -total),
    });
    return this;
  }

  build(): OperationLine[] {
    const lines = [...this.lines.values()].filter((l) => l.debitCents !== l.creditCents);
    const diff = lines.reduce((sum, l) => sum + l.debitCents - l.creditCents, 0);
    if (diff !== 0) throw new Error(`Asiento descuadrado por ${diff} centavos.`);
    return lines;
  }
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export function buildOperationEntries(
  db: PersistedTenantDatabase,
  organizationId: string,
  /** Cuentas o compras que alguien ya registró a mano en Contabilidad */
  alreadyPosted: ReadonlySet<string> = new Set(),
): OperationEntry[] {
  const entries: OperationEntry[] = [];
  const push = (
    entry: Omit<OperationEntry, 'lines'>,
    builder: EntryBuilder,
  ) => {
    const lines = builder.build();
    if (lines.length > 1) entries.push({ ...entry, lines });
  };

  const branches = db.branches.filter((b) => b.organizationId === organizationId);
  const orgTimezone = branches[0]?.timezone ?? 'America/Mazatlan';
  const categories = new Map(expenseCategories(db, organizationId).map((c) => [c.id, c]));
  const accounts = db.bankAccountsByOrg[organizationId] ?? [];
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const movements = db.bankMovementsByOrg[organizationId] ?? [];

  /** Cuenta contable y renglón del estado de resultados de una categoría */
  const categoryLine = (categoryId: string) => {
    const category = categories.get(categoryId) ?? categories.get('expcat-otros')!;
    const root = categories.get(category.parentId ?? '') ?? category;
    return {
      accountCode: category.accountCode,
      extra: {
        bucket: category.group === 'mercaderia' ? ('compras' as const) : category.group,
        detail: root.name,
      },
    };
  };

  const expenseOfMovement = new Map<string, ExpenseRecord>();
  /** Factura de cada compra, gasto o cuenta por pagar, para la póliza de su pago */
  const evidenceOf = new Map<string, Pick<OperationEntry, 'cfdiUuid' | 'thirdPartyRfc'>>();
  const payables = branches.flatMap((b) => db.arApByBranch[b.id] ?? []);
  const payableById = new Map(payables.map((r) => [r.id, r]));
  const payableByPurchase = new Map(payables.map((r) => [r.purchaseId, r]));
  const settledDocuments = new Set(
    (db.receivableSettlementsByOrg?.[organizationId] ?? []).flatMap((s) =>
      s.items.map((i) => i.sourceId),
    ),
  );
  const movementBySource = new Map(movements.map((m) => [m.sourceId, m]));
  const legacyMovements = movements.filter((m) => !m.sourceType);
  const expenseById = new Map(
    branches.flatMap((b) => db.expensesByBranch[b.id] ?? []).map((e) => [e.id, e]),
  );
  const supplierRfc = new Map(
    (db.suppliersByOrg[organizationId] ?? []).map((s) => [s.id, s.rfc || null]),
  );
  const today = localDate(new Date().toISOString(), orgTimezone);
  const dateOf = (m: BankMovementRecord) =>
    m.date && m.date <= today ? m.date : localDate(m.createdAt, orgTimezone);

  for (const branch of branches) {
    addBranchEntries(branch);
  }
  addBankEntries();
  addFixedAssets();
  return entries;

  function addBranchEntries(branch: BranchSummary) {
    const day = (iso: string) => localDate(iso, branch.timezone);
    const drawer = drawerId(branch.id);
    const base = { branchId: branch.id };
    const orders = new Map((db.ordersByBranch[branch.id] ?? []).map((o) => [o.id, o]));
    // En la franja fronteriza se cobra 8 %; es la tasa con la que factura la sucursal
    const vatRate = (db.invoicing?.issuerByBranch[branch.id]?.vatPercent ?? 16) / 100;
    const isPosted = (orderId: string) =>
      alreadyPosted.size > 0 &&
      (alreadyPosted.has(orderId) || alreadyPosted.has(orders.get(orderId)?.folio ?? orderId));

    const moneyLine = (builder: EntryBuilder, method: PaymentMethod, signedCents: number) =>
      method === 'efectivo'
        ? builder.add(ACCOUNT.drawer, signedCents, 'Efectivo en caja', { moneyId: drawer })
        : method === 'cta_cliente'
          ? builder.add(ACCOUNT.customers, signedCents, 'Ventas a cuenta de clientes')
          : builder.add(ACCOUNT.toSettle, signedCents, 'Tarjetas y transferencias por liquidar');
    const channelOf = (orderId: string) => {
      const order = orders.get(orderId);
      return order ? ORDER_CHANNEL_LABELS[order.channel] : 'Sin canal';
    };

    // Ventas cobradas: un asiento por día
    const payments = (db.paymentsByBranch[branch.id] ?? []).filter((p) => !isPosted(p.orderId));
    for (const [date, list] of groupBy(payments, (p) => day(p.createdAt))) {
      const builder = new EntryBuilder();
      for (const p of list) {
        moneyLine(builder, p.method, p.amountAppliedCents + p.tipCents);
        builder.add(ACCOUNT.tips, -p.tipCents, 'Propinas por repartir', { bucket: 'propinas' });
      }
      for (const [channel, group] of groupBy(list, (p) => channelOf(p.orderId))) {
        const tax = splitIncludedTax(group.reduce((sum, p) => sum + p.amountAppliedCents, 0), vatRate);
        builder.add(ACCOUNT.sales, -tax.baseCents, `Ventas · ${channel}`, {
          bucket: 'ventas',
          detail: channel,
        });
        builder.add(ACCOUNT.taxCharged, -tax.taxCents, 'IVA cobrado', { bucket: 'impuestos' });
      }
      push(
        {
          ...base,
          key: `ventas:${branch.id}:${date}`,
          date,
          type: 'ingreso',
          originType: 'ventas_dia',
          originRef: `${branch.id}:${date}`,
          concept: `Ventas del día · ${branch.name} (${list.length} ${list.length === 1 ? 'cobro' : 'cobros'})`,
        },
        builder,
      );
    }

    const refunds = (db.refundsByBranch[branch.id] ?? []).filter((r) => !isPosted(r.orderId));
    for (const [date, list] of groupBy(refunds, (r) => day(r.createdAt))) {
      const builder = new EntryBuilder();
      for (const r of list) moneyLine(builder, r.method, -r.amountCents);
      const tax = splitIncludedTax(list.reduce((sum, r) => sum + r.amountCents, 0), vatRate);
      builder.add(ACCOUNT.returns, tax.baseCents, 'Devoluciones sobre ventas', {
        bucket: 'devoluciones',
      });
      builder.add(ACCOUNT.taxCharged, tax.taxCents, 'IVA devuelto', {
        bucket: 'impuestos_devueltos',
      });
      push(
        {
          ...base,
          key: `devoluciones:${branch.id}:${date}`,
          date,
          type: 'egreso',
          originType: 'devoluciones_dia',
          originRef: `${branch.id}:${date}`,
          concept: `Reembolsos del día · ${branch.name}`,
        },
        builder,
      );
    }

    // Costo de lo vendido, el día en que se terminó de cobrar cada cuenta
    const lastPaidOn = new Map<string, string>();
    for (const p of db.paymentsByBranch[branch.id] ?? []) {
      const on = day(p.createdAt);
      if (on > (lastPaidOn.get(p.orderId) ?? '')) lastPaidOn.set(p.orderId, on);
    }
    const costByDay = new Map<string, number>();
    for (const order of orders.values()) {
      if (!isOrderSettled(order)) continue;
      const on = lastPaidOn.get(order.id) ?? day(order.createdAt);
      costByDay.set(on, (costByDay.get(on) ?? 0) + orderCostCents(db, organizationId, order));
    }
    for (const [date, cost] of costByDay) {
      push(
        {
          ...base,
          key: `costo:${branch.id}:${date}`,
          date,
          type: 'diario',
          originType: 'costo_dia',
          originRef: `${branch.id}:${date}`,
          concept: `Costo de lo vendido · ${branch.name}`,
        },
        new EntryBuilder()
          .add(ACCOUNT.cost, cost, 'Costo de recetas vendidas', {
            bucket: 'costo',
            detail: 'Recetas vendidas',
          })
          .add(ACCOUNT.inventory, -cost, 'Salida de inventario'),
      );
    }

    const ingredients = new Map(
      (db.ingredientsByBranch[branch.id] ?? []).map((i) => [i.id, i.baseUnit]),
    );
    const stockValue = (m: InventoryMovement, quantity: number) =>
      Math.round(
        (quantity * m.unitCostPerMajorCents) / (ingredients.get(m.ingredientId) === 'pza' ? 1 : 1000),
      );
    const wasted = (m: InventoryMovement) =>
      m.type === 'merma_manual'
        ? Math.max(0, -m.deltaOnHandBase)
        : m.type === 'merma_cancelacion'
          ? (m.wastedBaseQty ?? 0)
          : 0;
    const stockMovements = db.inventoryMovementsByBranch[branch.id] ?? [];
    const waste = stockMovements.filter((m) => wasted(m) > 0);
    for (const [date, list] of groupBy(waste, (m) => day(m.createdAt))) {
      const cost = list.reduce((sum, m) => sum + stockValue(m, wasted(m)), 0);
      push(
        {
          ...base,
          key: `merma:${branch.id}:${date}`,
          date,
          type: 'diario',
          originType: 'merma_dia',
          originRef: `${branch.id}:${date}`,
          concept: `Merma del día · ${branch.name}`,
        },
        new EntryBuilder()
          .add(ACCOUNT.waste, cost, 'Merma de insumos', { bucket: 'merma', detail: 'Merma' })
          .add(ACCOUNT.inventory, -cost, 'Salida de inventario'),
      );
    }

    // Conteos: lo que se cuenta por primera vez ya existía; lo demás es faltante o sobrante
    const known = new Set<string>();
    const opening = new Set<string>();
    for (const m of [...stockMovements].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      if (m.type === 'conteo_ajuste' && m.deltaOnHandBase > 0 && !known.has(m.ingredientId)) {
        opening.add(m.id);
      }
      known.add(m.ingredientId);
    }
    // Eliminar una compra también ajusta existencias, pero su póliza ya se revierte sola
    const counts = stockMovements.filter(
      (m) => m.type === 'conteo_ajuste' && m.deltaOnHandBase !== 0 && m.reference === 'CONTEO',
    );
    for (const [date, list] of groupBy(counts, (m) => day(m.createdAt))) {
      const builder = new EntryBuilder();
      for (const m of list) {
        const value = stockValue(m, m.deltaOnHandBase);
        builder.add(ACCOUNT.inventory, value, 'Ajuste por conteo');
        if (opening.has(m.id)) {
          builder.add(ACCOUNT.openingCapital, -value, 'Existencia inicial');
        } else {
          builder.add(ACCOUNT.waste, -value, 'Diferencias de conteo', {
            bucket: 'merma',
            detail: 'Diferencias de conteo',
          });
        }
      }
      push(
        {
          ...base,
          key: `conteo:${branch.id}:${date}`,
          date,
          type: 'ajuste',
          originType: 'conteo_dia',
          originRef: `${branch.id}:${date}`,
          concept: `Conteo de inventario · ${branch.name}`,
        },
        builder,
      );
    }

    addCashSessions(branch, day);

    // Compras: el pago va aparte, con su cuenta
    for (const purchase of db.purchasesByBranch[branch.id] ?? []) {
      if (alreadyPosted.has(purchase.id) || alreadyPosted.has(purchase.invoiceRef)) continue;
      const date = day(purchase.createdAt);
      const sign = purchase.type === 'compra' ? 1 : -1;
      const tax = purchase.taxCents ?? 0;
      const meta = {
        ...base,
        date,
        originRef: purchase.id,
        type: 'diario' as const,
        originType: purchase.type,
        cfdiUuid: purchase.cfdiUuid ?? null,
        thirdPartyRfc: supplierRfc.get(purchase.supplierId) ?? null,
      };
      const payable = payableByPurchase.get(purchase.id);
      for (const id of [purchase.id, payable?.id]) if (id) evidenceOf.set(id, meta);
      const paidAtPurchase = payable
        ? purchase.totalCents - payable.amountCents
        : purchase.type === 'compra'
          ? purchase.paidCents
          : 0;
      const taxOf = (cents: number) =>
        purchase.totalCents > 0 ? Math.round((tax * cents) / purchase.totalCents) : 0;
      // El IVA se acredita conforme se paga
      const taxPaid = purchase.type === 'compra' ? taxOf(paidAtPurchase) : tax;
      push(
        {
          ...meta,
          key: `compra:${purchase.id}`,
          concept: `${sign > 0 ? 'Compra' : 'Devolución'} ${purchase.invoiceRef} · ${purchase.supplierName}`,
        },
        new EntryBuilder()
          .add(ACCOUNT.inventory, sign * (purchase.totalCents - tax), 'Inventario', {
            bucket: 'compras',
            detail: 'Compras de inventario',
          })
          .add(ACCOUNT.taxCredit, sign * taxPaid, 'IVA de la factura')
          .add(ACCOUNT.taxCreditPending, sign * (tax - taxPaid), 'IVA de la factura')
          .add(ACCOUNT.suppliers, -sign * purchase.totalCents, purchase.supplierName),
      );
      if (tax > 0 && payable) {
        const payments = movements
          .filter((m) => (m.sourceId ?? m.reference) === payable.id)
          .map((m) => ({ id: m.id, date: dateOf(m), cents: -m.amountCents }))
          .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
        const unmatched = payable.settledCents - payments.reduce((sum, p) => sum + p.cents, 0);
        if (unmatched > 0) payments.push({ id: 'sin-cuenta', date: day(payable.createdAt), cents: unmatched });
        let paid = paidAtPurchase;
        for (const payment of payments) {
          const credit = taxOf(paid + payment.cents) - taxOf(paid);
          paid += payment.cents;
          push(
            {
              ...meta,
              date: payment.date,
              key: `compra-iva:${purchase.id}:${payment.id}`,
              concept: `IVA acreditable · ${purchase.invoiceRef} · ${purchase.supplierName}`,
            },
            new EntryBuilder()
              .add(ACCOUNT.taxCredit, credit, 'IVA pagado')
              .add(ACCOUNT.taxCreditPending, -credit, 'IVA pendiente'),
          );
        }
      }
      const hasMovement =
        movementBySource.has(purchase.id) ||
        legacyMovements.some(
          (m) =>
            m.id.startsWith('bmov-pur-') &&
            m.reference === purchase.invoiceRef &&
            m.amountCents === -paidAtPurchase,
        );
      if (paidAtPurchase > 0 && !hasMovement) {
        push(
          {
            ...meta,
            type: 'egreso',
            key: `compra-pago:${purchase.id}`,
            concept: `Pago sin cuenta indicada · ${purchase.supplierName}`,
          },
          new EntryBuilder()
            .add(ACCOUNT.suppliers, paidAtPurchase, purchase.supplierName)
            .add(ACCOUNT.unexplained, -paidAtPurchase, 'Pago sin cuenta indicada'),
        );
      }
    }

    // Cuentas por cobrar y por pagar capturadas a mano
    for (const record of db.arApByBranch[branch.id] ?? []) {
      const isPayable = record.kind === 'por_pagar';
      const meta = {
        ...base,
        date: day(record.createdAt),
        originType: record.kind,
        originRef: record.id,
        type: 'diario' as const,
      };
      const owed = record.purchaseId ? ACCOUNT.suppliers : ACCOUNT.creditors;
      // Lo cargado a un cliente al cobrar ya entró con las ventas del día
      if (!record.purchaseId && !record.orderId) {
        const builder = new EntryBuilder();
        if (isPayable) {
          const other = categoryLine('expcat-otros');
          builder
            .add(other.accountCode, record.amountCents, record.description, other.extra)
            .add(owed, -record.amountCents, record.counterparty);
        } else {
          builder
            .add(ACCOUNT.customers, record.amountCents, record.counterparty)
            .add(ACCOUNT.otherIncome, -record.amountCents, record.description, {
              bucket: 'otros_ingresos',
              detail: 'Clientes a crédito',
            });
        }
        push(
          {
            ...meta,
            key: `documento:${record.id}`,
            concept: `${isPayable ? 'Por pagar a' : 'Por cobrar a'} ${record.counterparty}`,
          },
          builder,
        );
      }
      const hasMovement =
        movementBySource.has(record.id) ||
        settledDocuments.has(record.id) ||
        legacyMovements.some((m) => m.id.startsWith('bmov-arap-') && m.reference === record.id);
      if (record.settledCents > 0 && !hasMovement) {
        const signed = isPayable ? record.settledCents : -record.settledCents;
        push(
          {
            ...meta,
            key: `documento-pago:${record.id}`,
            concept: `Liquidación sin cuenta indicada · ${record.counterparty}`,
          },
          new EntryBuilder()
            .add(isPayable ? owed : ACCOUNT.customers, signed, record.counterparty)
            .add(ACCOUNT.unexplained, -signed, 'Sin cuenta indicada'),
        );
      }
    }

    for (const expense of db.expensesByBranch[branch.id] ?? []) {
      const date = expenseDateOf(expense, branch.timezone);
      const paidOn = expensePaidOn(expense, branch.timezone);
      const tax = expense.taxCents ?? 0;
      const line = expense.isOperating || expense.categoryId
        ? categoryLine(expenseCategoryId(expense))
        : { accountCode: '703.01', extra: { bucket: 'no_operativos' as const, detail: 'Otros egresos' } };
      const who = expense.supplierName || expense.description;
      const owed = creditorOf(expense);
      const meta = {
        ...base,
        originType: 'gasto',
        originRef: expense.id,
        cfdiUuid: expense.cfdiUuid ?? null,
        thirdPartyRfc: supplierRfc.get(expense.supplierId ?? '') ?? null,
      };
      evidenceOf.set(expense.id, meta);
      const paidSameDay = paidOn === date;
      push(
        { ...meta, key: `gasto:${expense.id}`, date, type: 'diario', concept: `Gasto · ${expense.description}` },
        new EntryBuilder()
          .add(line.accountCode, expense.amountCents - tax, expense.description, line.extra)
          .add(paidSameDay ? ACCOUNT.taxCredit : ACCOUNT.taxCreditPending, tax, 'IVA de la factura')
          .add(owed, -expense.amountCents, who),
      );
      if (!paidOn) continue;
      if (tax > 0 && !paidSameDay) {
        push(
          { ...meta, key: `gasto-iva:${expense.id}`, date: paidOn, type: 'diario', concept: `IVA acreditable · ${expense.description}` },
          new EntryBuilder()
            .add(ACCOUNT.taxCredit, tax, 'IVA pagado')
            .add(ACCOUNT.taxCreditPending, -tax, 'IVA pendiente'),
        );
      }
      const movement =
        movementBySource.get(expense.id) ?? movementOfExpense(legacyMovements, expense);
      if (movement) {
        expenseOfMovement.set(movement.id, expense);
      } else if (!expense.cashSessionId) {
        push(
          { ...meta, key: `gasto-pago:${expense.id}`, date: paidOn, type: 'egreso', concept: `Pago sin cuenta indicada · ${expense.description}` },
          new EntryBuilder()
            .add(owed, expense.amountCents, who)
            .add(ACCOUNT.unexplained, -expense.amountCents, 'Pago sin cuenta indicada'),
        );
      }
    }
  }

  function addCashSessions(branch: BranchSummary, day: (iso: string) => string) {
    const money = { moneyId: drawerId(branch.id) };
    const sessions = [...(db.cashSessionsByBranch[branch.id] ?? [])].sort((a, b) =>
      a.openedAt.localeCompare(b.openedAt),
    );
    const lastEnding = new Map<string, number>();
    for (const session of sessions) {
      const meta = { branchId: branch.id, originType: 'caja', originRef: session.id };
      const name = `${session.registerName} · ${branch.name}`;
      const openedOn = day(session.openedAt);
      const opening = session.openingFloatCents - (lastEnding.get(session.registerId) ?? 0);
      push(
        { ...meta, key: `caja-apertura:${session.id}`, date: openedOn, type: 'diario', concept: `Fondo de caja · ${name}` },
        new EntryBuilder()
          .add(ACCOUNT.drawer, opening, 'Fondo de caja', money)
          .add(ACCOUNT.unexplained, -opening, 'Efectivo entre turnos'),
      );
      for (const movement of session.movements) {
        // Los que van a una cuenta se registran con el movimiento de esa cuenta
        if (movement.bankAccountId) continue;
        const signed = movement.type === 'ingreso' ? movement.amountCents : -movement.amountCents;
        const builder = new EntryBuilder().add(ACCOUNT.drawer, signed, movement.reason, money);
        if (movement.expenseId) {
          builder.add(creditorOf(expenseById.get(movement.expenseId)), -signed, movement.reason);
        } else if (movement.type === 'gasto_caja') {
          const line = categoryLine(movement.categoryId ?? 'expcat-otros');
          builder.add(line.accountCode, -signed, movement.reason, line.extra);
        } else if (isTipPayout(movement)) {
          builder.add(ACCOUNT.tips, -signed, 'Propinas repartidas');
        } else {
          builder.add(ACCOUNT.unexplained, -signed, movement.reason);
        }
        push(
          {
            ...meta,
            key: `caja-movimiento:${movement.id}`,
            date: day(movement.createdAt),
            type: signed > 0 ? 'ingreso' : 'egreso',
            concept: `${movement.reason} · ${session.registerName}`,
          },
          builder,
        );
      }
      if (session.status !== 'cerrada' || !session.closedAt) continue;

      const difference = (key: string, iso: string, cents: number, concept: string) =>
        push(
          { ...meta, key, date: day(iso), type: 'ajuste', concept: `${concept} · ${name}` },
          new EntryBuilder()
            .add(ACCOUNT.drawer, cents, concept, money)
            .add(ACCOUNT.drawerDifference, -cents, concept, {
              bucket: 'operacionales',
              detail: 'Diferencias de caja',
            }),
        );
      difference(`caja-corte:${session.id}`, session.closedAt, session.differenceCents ?? 0, 'Diferencia de corte');
      let counted = session.declaredCashCents ?? 0;
      for (const adjustment of session.postCloseAdjustments) {
        difference(`caja-ajuste:${adjustment.id}`, adjustment.createdAt, adjustment.deltaCents, 'Ajuste de corte');
        counted += adjustment.deltaCents;
      }
      if (session.reconciliation) {
        difference(
          `caja-conciliacion:${session.id}`,
          session.reconciliation.reconciledAt,
          session.reconciliation.cashCents - counted,
          'Diferencia al conciliar',
        );
      }
      lastEnding.set(session.registerId, sessionEndingCents(session));
    }
  }

  function addBankEntries() {
    for (const account of accounts) {
      const own = movements.filter((m) => m.bankAccountId === account.id);
      const opening = account.balanceCents - own.reduce((sum, m) => sum + m.amountCents, 0);
      account.openedOn ??= own.map(dateOf).sort()[0] ?? localDate(account.updatedAt, orgTimezone);
      push(
        {
          key: `saldo:${account.id}`,
          date: account.openedOn,
          branchId: null,
          type: 'apertura',
          originType: 'saldo_inicial',
          originRef: account.id,
          concept: `Saldo inicial · ${account.name}`,
        },
        new EntryBuilder()
          .add(accountCodeOf(account), opening, account.name, { moneyId: account.id })
          .add(ACCOUNT.openingCapital, -opening, 'Saldo inicial'),
      );
    }

    const isTransfer = (m: BankMovementRecord) =>
      m.sourceType === 'traspaso' || (!m.sourceType && m.type === 'traspaso_interno');
    for (const [ref, list] of groupBy(movements.filter(isTransfer), (m) => m.sourceId ?? m.reference)) {
      const builder = new EntryBuilder();
      for (const m of list) addMoney(builder, m);
      builder.add(ACCOUNT.unexplained, -list.reduce((sum, m) => sum + m.amountCents, 0), 'Traspaso incompleto');
      push(
        {
          key: `traspaso:${ref}`,
          date: dateOf(list[0]!),
          branchId: list[0]!.branchId,
          type: 'diario',
          originType: 'traspaso',
          originRef: ref,
          concept: list[0]!.description,
        },
        builder,
      );
    }

    for (const movement of movements) {
      if (isTransfer(movement)) continue;
      const builder = addMoney(new EntryBuilder(), movement);
      addCounterpart(builder, movement);
      const evidence = evidenceOf.get(movement.sourceId ?? movement.reference);
      push(
        {
          key: `banco:${movement.id}`,
          date: dateOf(movement),
          branchId: movement.branchId,
          type: movement.amountCents > 0 ? 'ingreso' : 'egreso',
          originType: movement.sourceType ?? movement.type,
          originRef: movement.sourceId ?? movement.reference,
          concept: movement.description,
          cfdiUuid: evidence?.cfdiUuid ?? null,
          thirdPartyRfc: evidence?.thirdPartyRfc ?? null,
        },
        builder,
      );
    }
  }

  /** Equipo propio: su alta, la depreciación de cada mes y su baja */
  function addFixedAssets() {
    for (const asset of db.fixedAssetsByOrg?.[organizationId] ?? []) {
      if (!asset.capitalized) continue;
      const meta = {
        branchId: null,
        type: 'diario' as const,
        originType: 'activo_fijo',
        originRef: asset.id,
      };
      if (asset.acquisition === 'ya_lo_tenia') {
        push(
          { ...meta, key: `activo:${asset.id}`, date: asset.inServiceDate, concept: `Alta de equipo · ${asset.name}` },
          new EntryBuilder()
            .add(ACCOUNT.equipment, asset.costCents, asset.name)
            .add(ACCOUNT.openingCapital, -asset.costCents, 'Equipo que ya se tenía'),
        );
      }
      const disposedOn = asset.disposedAt ? localDate(asset.disposedAt, orgTimezone) : null;
      for (const run of asset.depreciationHistory) {
        const monthEnd = lastDayOf(run.periodLabel);
        push(
          {
            ...meta,
            key: `depreciacion:${asset.id}:${run.periodLabel}`,
            // Un equipo vendido a medio mes se deprecia hasta ese día
            date: disposedOn && disposedOn < monthEnd ? disposedOn : monthEnd,
            concept: `Depreciación ${run.periodLabel} · ${asset.name}`,
          },
          new EntryBuilder()
            .add(ACCOUNT.depreciation, run.accountingDepreciationCents, asset.name, {
              bucket: 'operacionales',
              detail: 'Depreciación',
            })
            .add(ACCOUNT.depreciationReserve, -run.accountingDepreciationCents, asset.name),
        );
      }
      if (!disposedOn) continue;
      const depreciated = asset.accumulatedAccountingDepCents;
      push(
        {
          ...meta,
          key: `activo-baja:${asset.id}`,
          date: disposedOn,
          concept: `${asset.status === 'vendido' ? 'Venta' : 'Baja'} de equipo · ${asset.name}`,
        },
        new EntryBuilder()
          .add(ACCOUNT.equipment, -asset.costCents, asset.name)
          .add(ACCOUNT.depreciationReserve, depreciated, 'Depreciación acumulada')
          .add(ACCOUNT.otherExpense, asset.costCents - depreciated, 'Valor pendiente de depreciar', {
            bucket: 'no_operativos',
            detail: 'Baja de equipo',
          }),
      );
    }
  }

  function addMoney(builder: EntryBuilder, movement: BankMovementRecord): EntryBuilder {
    const account = accountById.get(movement.bankAccountId);
    return builder.add(
      account ? accountCodeOf(account) : ACCOUNT.bank,
      movement.amountCents,
      movement.bankAccountName,
      { moneyId: movement.bankAccountId },
    );
  }

  function addCounterpart(builder: EntryBuilder, movement: BankMovementRecord) {
    const signed = -movement.amountCents;
    const legacy = !movement.sourceType;

    if (movement.sourceType === 'movimiento_caja' || movement.sourceType === 'corte_caja') {
      builder.add(ACCOUNT.drawer, signed, 'Caja', { moneyId: drawerId(movement.branchId ?? '') });
      return;
    }
    if (movement.sourceType === 'liquidacion') {
      const settlement = (db.receivableSettlementsByOrg?.[organizationId] ?? []).find(
        (s) => s.id === movement.sourceId,
      );
      if (settlement) {
        for (const item of settlement.items) {
          const isCustomer = payableById.has(item.sourceId);
          builder.add(
            isCustomer ? ACCOUNT.customers : ACCOUNT.toSettle,
            -item.grossCents,
            isCustomer ? 'Clientes' : 'Tarjetas y transferencias liquidadas',
          );
        }
        builder.add(ACCOUNT.fees, settlement.feeCents, 'Comisiones de cobro', {
          bucket: 'financieros',
          detail: 'Comisiones de cobro',
        });
        return;
      }
    }
    if (movement.sourceType === 'otra_transaccion') {
      const record = (db.otherTransactionsByOrg?.[organizationId] ?? []).find(
        (t) => t.id === movement.sourceId,
      );
      if (record) {
        const { accountCode, label } = OTHER_TRANSACTION_CATEGORIES[record.category];
        const bucket =
          record.category === 'otros_ingresos'
            ? 'otros_ingresos'
            : record.category === 'otros_egresos'
              ? 'no_operativos'
              : undefined;
        builder.add(accountCode, signed, record.description, { bucket, detail: label });
        return;
      }
    }
    const expense = expenseOfMovement.get(movement.id);
    if (expense) {
      builder.add(creditorOf(expense), signed, expense.supplierName || expense.description);
      return;
    }
    if (movement.sourceType === 'compra' || (legacy && movement.id.startsWith('bmov-pur-'))) {
      builder.add(ACCOUNT.suppliers, signed, movement.description);
      return;
    }
    const document = payableById.get(movement.sourceId ?? movement.reference);
    if (document) {
      const owed = document.purchaseId ? ACCOUNT.suppliers : ACCOUNT.creditors;
      builder.add(document.kind === 'por_pagar' ? owed : ACCOUNT.customers, signed, document.counterparty);
      return;
    }
    builder.add(ACCOUNT.unexplained, signed, movement.description);
  }
}
