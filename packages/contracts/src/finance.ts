import type { PaymentMethod } from './cash';

export type ExpenseCategory =
  | 'renta'
  | 'nomina'
  | 'servicios'
  | 'mantenimiento'
  | 'insumos_operativos'
  | 'marketing'
  | 'comisiones'
  | 'otros';

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  renta: 'Renta y local',
  nomina: 'Nómina y propinas',
  servicios: 'Servicios (agua, luz, gas, internet)',
  mantenimiento: 'Mantenimiento',
  insumos_operativos: 'Insumos operativos',
  marketing: 'Marketing y publicidad',
  comisiones: 'Comisiones bancarias / plataformas',
  otros: 'Otros gastos',
};

export type RecurrencePeriod = 'semanal' | 'quincenal' | 'mensual';

export interface ExpenseRecord {
  id: string;
  organizationId: string;
  branchId: string;
  category: ExpenseCategory;
  description: string;
  amountCents: number;
  dueDate: string; // YYYY-MM-DD
  status: 'pendiente' | 'pagado' | 'vencido';
  isRecurring: boolean;
  recurrencePeriod: RecurrencePeriod | null;
  /** true = gasto operativo (impacta Resultado Operativo); false = movimiento no operativo */
  isOperating: boolean;
  /** Referencia de comprobante privado (nunca enlace público) */
  privateReceiptRef: string | null;
  bankAccountId: string | null;
  createdBy: string;
  createdAt: string;
  /** Categoría propia del restaurante; `category` queda para costeo y nómina */
  categoryId?: string;
  /** Día en que ocurrió el gasto (YYYY-MM-DD) */
  expenseDate?: string;
  supplierId?: string | null;
  supplierName?: string | null;
  documentType?: 'sin_comprobante' | 'ticket' | 'nota' | 'factura' | 'recibo';
  /** IVA acreditable ya incluido en `amountCents` */
  taxCents?: number;
  paidOn?: string | null;
  paymentMethod?: PaymentMethod | null;
  /** Folio fiscal de la factura del proveedor */
  cfdiUuid?: string | null;
  /** Parte de la nómina: se debe a los empleados, al SAT e IMSS, o ya se había entregado */
  payrollPart?: 'neto' | 'impuestos' | 'anticipos';
  /** Pagado con efectivo de este turno de caja */
  cashSessionId?: string | null;
}

export interface ReceivablePayableRecord {
  id: string;
  organizationId: string;
  branchId: string;
  kind: 'por_cobrar' | 'por_pagar';
  counterparty: string;
  description: string;
  dueDate: string;
  amountCents: number;
  settledCents: number;
  status: 'pendiente' | 'parcial' | 'liquidado';
  supplierId?: string;
  purchaseId?: string;
  /** Venta cobrada a la cuenta del cliente; la venta ya está registrada como cobro */
  orderId?: string;
  createdAt: string;
}

export interface BankAccountRecord {
  id: string;
  organizationId: string;
  name: string;
  bankName: string;
  last4: string;
  balanceCents: number;
  updatedAt: string;
  /** Sin valor = banco */
  kind?: 'banco' | 'efectivo';
  /** Sin valor = activa */
  active?: boolean;
  /** Día del saldo inicial (YYYY-MM-DD) */
  openedOn?: string;
}

export type BankMovementSource =
  | 'gasto'
  | 'compra'
  | 'por_cobrar_pagar'
  | 'traspaso'
  | 'liquidacion'
  | 'otra_transaccion'
  | 'movimiento_caja'
  | 'corte_caja';

export type BankMovementType =
  | 'venta_liquidacion'
  | 'gasto'
  | 'traspaso_interno'
  | 'comision'
  | 'no_operativo'
  | 'importado_estado';

export interface BankMovementRecord {
  id: string;
  organizationId: string;
  branchId: string | null;
  bankAccountId: string;
  bankAccountName: string;
  type: BankMovementType;
  /** Positivo = entrada, negativo = salida */
  amountCents: number;
  date: string;
  reference: string;
  description: string;
  reconciled: boolean;
  externalHash: string | null;
  createdBy: string;
  createdAt: string;
  /** Operación que lo generó */
  sourceType?: BankMovementSource;
  sourceId?: string;
}

export type FinancePeriodFilter =
  | 'dia'
  | 'semana'
  | 'quincena'
  | 'mensual'
  | 'anual';

export interface IncomeStatementSummary {
  /** Periodo aplicado al estado de resultados */
  period?: FinancePeriodFilter;
  /** Ventas brutas antes de descuentos, cupones y promociones */
  grossSalesBeforeDiscountsCents?: number;
  /** Total descontado en promociones, cupones y descuentos */
  discountsAndPromotionsCents?: number;
  /** Ventas netas sin impuestos ni propinas */
  netSalesCents: number;
  /** Costo vendido (COGS) — separado explícitamente de compras de inventario */
  costOfGoodsSoldCents: number;
  /** Margen bruto = netSalesCents - costOfGoodsSoldCents */
  grossMarginCents: number;
  /** Porcentaje de margen bruto obtenido sobre ventas netas */
  grossMarginPercent?: number;
  /** Gastos operativos (incluye comisiones; excluye traspasos internos y no operativos) */
  operatingExpensesCents: number;
  /** Resultado operativo = grossMarginCents - operatingExpensesCents */
  operatingResultCents: number;
  /** Movimientos no operativos (fuera de resultado operativo) */
  nonOperatingNetCents: number;
  /** Compras de inventario del periodo (informativo, separado de COGS) */
  inventoryPurchasesCents: number;
  /** Traspasos internos entre cuentas propias (impacto $0 en utilidad) */
  internalTransfersVolumeCents: number;
}

export interface CashFlowSummary {
  realizedInflowsCents: number;
  realizedOutflowsCents: number;
  realizedNetCents: number;
  projectedInflowsCents: number;
  projectedOutflowsCents: number;
  projectedNetCents: number;
}

export interface OperationalReportsSummary {
  byChannel: Array<{ channel: string; ordersCount: number; salesCents: number }>;
  byShiftOrRegister: Array<{ label: string; salesCents: number; tipsCents: number }>;
  byWaiter: Array<{ waiterName: string; ordersCount: number; salesCents: number }>;
  byProduct: Array<{ productName: string; quantity: number; salesCents: number }>;
  byTable: Array<{ tableLabel: string; ordersCount: number; salesCents: number }>;
  discountsTotalCents: number;
  kitchenSummary: { totalTickets: number; readyOrDelivered: number; canceled: number };
  inventorySummary: { totalIngredients: number; lowStockCount: number; inventoryValueCents: number };
  auditCount: number;
  byBranch: Array<{ branchId: string; branchName: string; salesCents: number }>;
  /** Serie para gráfico de líneas Ingresos vs Egresos vs Resultado */
  incomeExpenseSeries?: Array<{
    label: string;
    incomeCents: number;
    expenseCents: number;
    resultCents: number;
  }>;
  /** Compras agrupadas por categoría de insumo */
  purchasesByCategory?: Array<{
    category: string;
    totalCents: number;
    count: number;
  }>;
  /** Mapa de calor de mesas por volumen de ventas e ingresos */
  tableHeatmap?: Array<{
    tableLabel: string;
    ordersCount: number;
    salesCents: number;
    /** Intensidad relativa 0..100 */
    intensity: number;
  }>;
}

/**
 * Calcula estado de resultados gerencial garantizando:
 * - Margen bruto = Ventas netas - Costo vendido (COGS)
 * - Resultado operativo = Margen bruto - Gastos operativos
 * - Traspasos internos nunca modifican utilidad
 */
export function computeIncomeStatement(params: {
  netSalesCents: number;
  costOfGoodsSoldCents: number;
  operatingExpensesCents: number;
  nonOperatingNetCents?: number;
  inventoryPurchasesCents?: number;
  internalTransfersVolumeCents?: number;
}): IncomeStatementSummary {
  const grossMarginCents = params.netSalesCents - params.costOfGoodsSoldCents;
  const operatingResultCents = grossMarginCents - params.operatingExpensesCents;
  return {
    netSalesCents: params.netSalesCents,
    costOfGoodsSoldCents: params.costOfGoodsSoldCents,
    grossMarginCents,
    operatingExpensesCents: params.operatingExpensesCents,
    operatingResultCents,
    nonOperatingNetCents: params.nonOperatingNetCents ?? 0,
    inventoryPurchasesCents: params.inventoryPurchasesCents ?? 0,
    internalTransfersVolumeCents: params.internalTransfersVolumeCents ?? 0,
  };
}

/**
 * Protege celdas de exportación CSV/Excel contra inyección de fórmulas (=, +, -, @, tab, CR).
 */
export function sanitizeSpreadsheetCell(raw: string | number | null | undefined): string {
  const str = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function buildSafeCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
): string {
  const escape = (val: string | number | null | undefined) => {
    const safe = sanitizeSpreadsheetCell(val);
    if (/[",\n\r]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };
  return [
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ].join('\n');
}
