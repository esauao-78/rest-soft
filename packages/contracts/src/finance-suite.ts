import type { PaymentMethod } from './cash';
import type { BankAccountRecord, ExpenseCategory, ExpenseRecord } from './finance';
import type { OrderChannel } from './orders';

// ---------- Categorías de gastos ----------

export type ExpenseFinancialGroup =
  | 'mercaderia'
  | 'operacionales'
  | 'administrativos'
  | 'financieros'
  | 'no_operativos';

export const EXPENSE_GROUP_LABELS: Record<ExpenseFinancialGroup, string> = {
  mercaderia: 'Compra de mercadería',
  operacionales: 'Gastos operacionales',
  administrativos: 'Gastos administrativos',
  financieros: 'Gastos financieros',
  no_operativos: 'Gastos no operativos',
};

/** Cuenta contable que usa una categoría nueva de cada grupo */
export const EXPENSE_GROUP_ACCOUNT: Record<ExpenseFinancialGroup, string> = {
  mercaderia: '115.01',
  operacionales: '601.10',
  administrativos: '601.11',
  financieros: '601.04',
  no_operativos: '703.01',
};

export interface ExpenseCategoryRecord {
  id: string;
  organizationId: string;
  name: string;
  parentId: string | null;
  group: ExpenseFinancialGroup;
  accountCode: string;
  /** Clasificación anterior: la usan costeo y nómina */
  legacyCategory: ExpenseCategory;
  active: boolean;
}

type DefaultCategory = Omit<ExpenseCategoryRecord, 'organizationId' | 'active'>;

const category = (
  key: string,
  name: string,
  group: ExpenseFinancialGroup,
  accountCode: string,
  legacyCategory: ExpenseCategory,
  children: Array<[key: string, name: string]> = [],
): DefaultCategory[] => [
  { id: `expcat-${key}`, name, parentId: null, group, accountCode, legacyCategory },
  ...children.map(([childKey, childName]) => ({
    id: `expcat-${childKey}`,
    name: childName,
    parentId: `expcat-${key}`,
    group,
    accountCode,
    legacyCategory,
  })),
];

export const DEFAULT_EXPENSE_CATEGORIES: readonly DefaultCategory[] = [
  ...category('oficina', 'Artículos de oficina', 'administrativos', '601.11', 'otros'),
  ...category('compras', 'Compras y proveedores', 'mercaderia', '115.01', 'insumos_operativos', [
    ['alimentos', 'Alimentos'],
    ['bebidas', 'Bebidas'],
    ['desechables', 'Desechables y empaques'],
  ]),
  ...category('empleados', 'Empleados', 'operacionales', '601.01', 'nomina', [
    ['sueldos', 'Sueldos'],
    ['imss', 'Seguro social e impuestos de nómina'],
    ['uniformes', 'Uniformes y capacitación'],
  ]),
  ...category('insumos', 'Insumos de operación', 'operacionales', '601.10', 'insumos_operativos'),
  ...category('limpieza', 'Limpieza y mantenimiento', 'administrativos', '601.05', 'mantenimiento'),
  ...category('marketing', 'Marketing y publicidad', 'operacionales', '601.07', 'marketing'),
  ...category('renta', 'Renta del local', 'operacionales', '601.02', 'renta'),
  ...category('servicios', 'Servicios', 'operacionales', '601.03', 'servicios', [
    ['agua', 'Agua'],
    ['luz', 'Luz'],
    ['gas', 'Gas'],
    ['internet', 'Internet y teléfono'],
  ]),
  ...category('contables', 'Servicios contables', 'administrativos', '601.11', 'otros'),
  ...category('software', 'Software', 'administrativos', '601.11', 'otros'),
  ...category('comisiones', 'Comisiones bancarias', 'financieros', '601.04', 'comisiones'),
  ...category('otros', 'Otros gastos', 'operacionales', '601.10', 'otros'),
];

/** Categoría que corresponde a un gasto capturado antes de que existieran las categorías propias */
export const LEGACY_CATEGORY_ID: Record<ExpenseCategory, string> = {
  renta: 'expcat-renta',
  nomina: 'expcat-empleados',
  servicios: 'expcat-servicios',
  mantenimiento: 'expcat-limpieza',
  insumos_operativos: 'expcat-insumos',
  marketing: 'expcat-marketing',
  comisiones: 'expcat-comisiones',
  otros: 'expcat-otros',
};

// ---------- Gastos ----------

export type ExpenseDocumentType = 'sin_comprobante' | 'ticket' | 'nota' | 'factura' | 'recibo';

export const EXPENSE_DOCUMENT_LABELS: Record<ExpenseDocumentType, string> = {
  sin_comprobante: 'Sin comprobante',
  ticket: 'Ticket',
  nota: 'Nota de remisión',
  factura: 'Factura',
  recibo: 'Recibo',
};

/** De dónde sale un renglón de la lista de gastos */
export type ExpenseSource = 'gasto' | 'compra' | 'caja' | 'por_pagar';

export const EXPENSE_SOURCE_LABELS: Record<ExpenseSource, string> = {
  gasto: 'Capturado en Gastos',
  compra: 'Compra de inventario',
  caja: 'Gasto registrado en caja',
  por_pagar: 'Cuenta por pagar',
};

export type ExpenseRowStatus = 'pagado' | 'pendiente' | 'vencido';

export interface ExpenseRow {
  id: string;
  source: ExpenseSource;
  /** Documento a liquidar cuando el renglón es una compra a crédito o una cuenta por pagar */
  payableId: string | null;
  date: string;
  dueDate: string;
  supplierId: string | null;
  supplierName: string | null;
  categoryId: string;
  description: string;
  status: ExpenseRowStatus;
  amountCents: number;
  paidCents: number;
  taxCents: number;
  paidOn: string | null;
  /** Caja, cuenta o "sin indicar" */
  paidFrom: string | null;
  paymentMethod: PaymentMethod | null;
  cashSessionId: string | null;
  registerName: string | null;
  bankAccountId: string | null;
  documentType: ExpenseDocumentType;
  documentRef: string | null;
  isRecurring: boolean;
  createdBy: string;
  createdAt: string;
  /** Los que vienen de otro módulo se corrigen allá */
  editable: boolean;
}

export interface ExpensesResponse {
  today: string;
  rows: ExpenseRow[];
  categories: ExpenseCategoryRecord[];
  suppliers: Array<{ id: string; name: string }>;
  accounts: Array<Pick<BankAccountRecord, 'id' | 'name' | 'kind'>>;
  openSessions: Array<{ id: string; registerName: string }>;
}

export interface SaveExpenseInput {
  description: string;
  amountCents: number;
  /** IVA de la factura, ya incluido en el importe */
  taxCents?: number;
  categoryId: string;
  expenseDate: string;
  dueDate?: string;
  supplierId?: string | null;
  supplierName?: string | null;
  documentType?: ExpenseDocumentType;
  documentRef?: string | null;
  isRecurring?: boolean;
  recurrencePeriod?: ExpenseRecord['recurrencePeriod'];
  /** Sin pago, el gasto queda pendiente */
  payment?: ExpensePaymentInput | null;
}

export interface ExpensePaymentInput {
  paidOn: string;
  paymentMethod: PaymentMethod;
  /** Una de las dos: caja abierta o cuenta */
  cashSessionId?: string | null;
  bankAccountId?: string | null;
}

// ---------- Cuentas a cobrar ----------

export type ReceivableChannel = 'tarjeta' | 'transferencia' | 'mercado_pago' | 'cliente';

export const RECEIVABLE_CHANNEL_LABELS: Record<ReceivableChannel, string> = {
  tarjeta: 'Terminal bancaria',
  transferencia: 'Transferencia',
  mercado_pago: 'Mercado Pago (tienda en línea)',
  cliente: 'Cliente a crédito',
};

export interface PaymentTerms {
  channel: Exclude<ReceivableChannel, 'cliente'>;
  feePercent: number;
  feeFixedCents: number;
  daysToSettle: number;
  bankAccountId: string | null;
}

export interface ReceivableRow {
  id: string;
  channel: ReceivableChannel;
  /** Fecha de la venta */
  date: string;
  dueDate: string;
  reference: string;
  status: 'por_cobrar' | 'cobrada';
  grossCents: number;
  feeCents: number;
  netCents: number;
  collectedOn: string | null;
  bankAccountId: string | null;
  settlementId: string | null;
}

export interface ReceivableSettlement {
  id: string;
  organizationId: string;
  branchId: string;
  bankAccountId: string;
  date: string;
  items: Array<{ sourceId: string; grossCents: number; feeCents: number }>;
  grossCents: number;
  feeCents: number;
  netCents: number;
  createdBy: string;
  createdAt: string;
}

export interface ReceivablesResponse {
  today: string;
  rows: ReceivableRow[];
  terms: PaymentTerms[];
  accounts: BankAccountRecord[];
}

export function receivableFeeCents(
  grossCents: number,
  terms: Pick<PaymentTerms, 'feePercent' | 'feeFixedCents'>,
): number {
  if (grossCents <= 0) return 0;
  return Math.min(
    grossCents,
    Math.round((grossCents * terms.feePercent) / 100) + terms.feeFixedCents,
  );
}

// ---------- Otras transacciones ----------

export type OtherTransactionCategory =
  | 'aportacion_socios'
  | 'prestamo_recibido'
  | 'otros_ingresos'
  | 'retiro_socios'
  | 'pago_prestamo'
  | 'impuestos'
  | 'compra_equipo'
  | 'otros_egresos';

export const OTHER_TRANSACTION_CATEGORIES: Record<
  OtherTransactionCategory,
  { label: string; sign: 1 | -1; accountCode: string }
> = {
  aportacion_socios: { label: 'Aportación de socios', sign: 1, accountCode: '301.01' },
  prestamo_recibido: { label: 'Préstamo recibido', sign: 1, accountCode: '202.01' },
  otros_ingresos: { label: 'Otros ingresos', sign: 1, accountCode: '704.01' },
  retiro_socios: { label: 'Retiro de socios', sign: -1, accountCode: '107.02' },
  pago_prestamo: { label: 'Pago de préstamo', sign: -1, accountCode: '202.01' },
  impuestos: { label: 'Pago de impuestos', sign: -1, accountCode: '213.01' },
  compra_equipo: { label: 'Compra de equipo', sign: -1, accountCode: '154.01' },
  otros_egresos: { label: 'Otros egresos', sign: -1, accountCode: '703.01' },
};

export interface OtherTransactionRecord {
  id: string;
  organizationId: string;
  branchId: string;
  date: string;
  category: OtherTransactionCategory;
  description: string;
  bankAccountId: string;
  /** Positivo = entrada, negativo = salida */
  amountCents: number;
  createdBy: string;
  createdAt: string;
}

// ---------- Conciliación bancaria ----------

export interface AccountReconciliation {
  id: string;
  organizationId: string;
  bankAccountId: string;
  from: string;
  to: string;
  statementBalanceCents: number;
  checkedMovementIds: string[];
  status: 'en_proceso' | 'conciliada';
  createdBy: string;
  createdAt: string;
  completedAt: string | null;
}

export interface ReconciliationDetail {
  reconciliation: AccountReconciliation;
  movements: Array<{
    id: string;
    date: string;
    description: string;
    reference: string;
    amountCents: number;
    checked: boolean;
  }>;
  /** Saldo en Restia al último día del periodo */
  bookBalanceCents: number;
  /** Movimientos que el banco todavía no refleja */
  outstandingCents: number;
  /** Estado de cuenta menos lo que debería decir; 0 = concilia */
  differenceCents: number;
}

// ---------- Estado de resultados ----------

export interface StatementRow {
  key: string;
  label: string;
  /** null = renglón principal */
  parentKey: string | null;
  kind: 'suma' | 'resta' | 'total';
  /** Un importe por mes, siempre positivo salvo en totales y renglones en contra */
  valuesCents: number[];
  totalCents: number;
}

export interface MonthlyStatement {
  months: string[];
  costMode: StatementCostMode;
  includeTips: boolean;
  rows: StatementRow[];
}

export type StatementCostMode = 'vendida' | 'comprada';

// ---------- Flujo de caja ----------

export type CashFlowFrequency = 'dia' | 'semana' | 'mes';

export interface CashFlowPoint {
  label: string;
  from: string;
  inflowCents: number;
  outflowCents: number;
  transferCents: number;
  balanceCents: number;
}

export interface CashFlowResponse {
  mode: 'realizado' | 'previsto';
  from: string;
  to: string;
  openingCents: number;
  inflowCents: number;
  outflowCents: number;
  transferCents: number;
  closingCents: number;
  points: CashFlowPoint[];
  lines: Array<{ label: string; inflowCents: number; outflowCents: number }>;
  accounts: Array<{ id: string; name: string }>;
}

// ---------- Cuadre con contabilidad ----------

export interface AccountingMatchRow {
  key: string;
  label: string;
  accountCodes: string;
  operationCents: number;
  accountingCents: number;
  /** Parte de Contabilidad que viene de pólizas capturadas a mano o saldos iniciales */
  manualCents: number;
  differenceCents: number;
}

export interface AccountingSyncResult {
  /** false = el plan no incluye Contabilidad */
  available: boolean;
  created: number;
  updated: number;
  reversed: number;
  /** Operaciones de meses cerrados: no se tocan */
  inClosedPeriods: number;
  /** Pólizas automáticas que alguien revirtió a mano: se respetan */
  manuallyReversed: number;
  matched: boolean;
  rows: AccountingMatchRow[];
  /** Efectivo que entró o salió de caja sin decir de dónde o a dónde */
  unexplainedCashCents: number;
  syncedAt: string;
}

// ---------- Ventas y cajas ----------

export type SaleStatus = 'abierta' | 'cerrada' | 'cancelada' | 'reembolsada';

export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  abierta: 'Abierta',
  cerrada: 'Cerrada',
  cancelada: 'Cancelada',
  reembolsada: 'Reembolsada',
};

export type DayShift = 'manana' | 'tarde' | 'noche';

export const DAY_SHIFT_LABELS: Record<DayShift, string> = {
  manana: 'Mañana (5 a 12 h)',
  tarde: 'Tarde (12 a 18 h)',
  noche: 'Noche (18 a 5 h)',
};

export function dayShiftOf(hour: number): DayShift {
  if (hour >= 5 && hour < 12) return 'manana';
  return hour >= 12 && hour < 18 ? 'tarde' : 'noche';
}

export interface SaleRow {
  orderId: string;
  folio: string;
  channel: OrderChannel;
  tableNumber: number | null;
  guests: number;
  attendedBy: string;
  customerName: string | null;
  openedAt: string;
  closedAt: string | null;
  /** Fecha y hora locales de la sucursal: día de apertura y de cierre */
  openedOn: string;
  closedOn: string | null;
  openedHour: number;
  closedHour: number | null;
  status: SaleStatus;
  subtotalCents: number;
  discountCents: number;
  discountName: string | null;
  deliveryFeeCents: number;
  totalCents: number;
  paidCents: number;
  refundedCents: number;
  tipCents: number;
  methods: PaymentMethod[];
  registerNames: string[];
  invoiced: boolean;
  items: Array<{ name: string; quantity: number; totalCents: number }>;
}

export interface TipRow {
  id: string;
  orderId: string;
  at: string;
  on: string;
  hour: number;
  channel: OrderChannel;
  tableNumber: number | null;
  attendedBy: string;
  customerName: string | null;
  method: PaymentMethod;
  saleTotalCents: number;
  tipCents: number;
}

export interface CashMovementRow {
  id: string;
  sessionId: string;
  at: string;
  on: string;
  hour: number;
  registerName: string;
  type: 'ingreso' | 'retiro' | 'gasto_caja' | 'ajuste';
  /** Por qué no se puede eliminar; sin él, sí se puede */
  lockedReason?: string;
  /** Con signo: positivo entra a la caja */
  amountCents: number;
  comment: string;
  accountName: string | null;
  createdBy: string;
}

export interface DiscountReasonRecord {
  id: string;
  organizationId: string;
  name: string;
  type: 'libre' | 'porcentaje' | 'monto';
  /** Porcentaje 1..100 o centavos, según el tipo */
  value: number;
  active: boolean;
}

export const DEFAULT_DISCOUNT_REASONS: ReadonlyArray<
  Omit<DiscountReasonRecord, 'organizationId' | 'active'>
> = [
  { id: 'disc-empleados', name: 'Empleados', type: 'libre', value: 0 },
  { id: 'disc-clientes', name: 'Clientes', type: 'libre', value: 0 },
  { id: 'disc-efectivo', name: 'Pago en efectivo', type: 'libre', value: 0 },
];

export interface SalesHistoryResponse {
  today: string;
  sales: SaleRow[];
  tips: TipRow[];
  movements: CashMovementRow[];
  discountReasons: DiscountReasonRecord[];
  accounts: Array<Pick<BankAccountRecord, 'id' | 'name' | 'kind'>>;
  expenseCategories: ExpenseCategoryRecord[];
  /** Hay ventas del turno abierto que esta persona no puede ver antes del conteo */
  hidesOpenShift: boolean;
}

export interface ReconcileSessionInput {
  /** Efectivo que contó quien concilia */
  cashCents: number;
  /** Lo que se lleva a una cuenta (caja fuerte o banco) */
  depositCents?: number;
  depositAccountId?: string | null;
  note?: string;
}

// ---------- Cálculo ----------

/** Separa el IVA de un importe que ya lo incluye */
export function splitIncludedTax(
  totalCents: number,
  rate = 0.16,
): { baseCents: number; taxCents: number } {
  const baseCents = Math.round(totalCents / (1 + rate));
  return { baseCents, taxCents: totalCents - baseCents };
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addMonths(month: string, count: number): string {
  const [year, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year!, m! - 1 + count, 1));
  return date.toISOString().slice(0, 7);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Las cuentas anteriores a este campo se clasifican por su nombre */
export function bankAccountKind(
  account: Pick<BankAccountRecord, 'kind' | 'name' | 'bankName'>,
): 'banco' | 'efectivo' {
  if (account.kind) return account.kind;
  return /efectivo|b[oó]veda|caja/i.test(`${account.name} ${account.bankName}`)
    ? 'efectivo'
    : 'banco';
}
