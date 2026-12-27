import type { OrderPaymentStatus } from './orders';

export type PaymentMethod =
  | 'efectivo'
  | 'tarjeta_debito'
  | 'tarjeta_credito'
  /** Tarjeta sin distinguir débito o crédito: cobros anteriores */
  | 'tarjeta_externa'
  | 'transferencia'
  | 'cheque'
  | 'voucher'
  | 'cta_cliente';

/** Formas de cobro que se ofrecen al capturar, en orden */
export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  'efectivo',
  'tarjeta_debito',
  'tarjeta_credito',
  'transferencia',
  'cheque',
  'voucher',
  'cta_cliente',
];

export const isCardMethod = (method: PaymentMethod): boolean => method.startsWith('tarjeta_');

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  tarjeta_debito: 'Tarjeta de débito',
  tarjeta_credito: 'Tarjeta de crédito',
  tarjeta_externa: 'Tarjeta externa (manual)',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  voucher: 'Voucher',
  cta_cliente: 'Cta. cliente',
};

export type PaymentConfirmationSource = 'manual' | 'automatica';

export type CashSessionStatus = 'abierta' | 'cerrada';

export type CashMovementType = 'ingreso' | 'retiro' | 'gasto_caja';

export const CASH_MOVEMENT_LABELS: Record<CashMovementType, string> = {
  ingreso: 'Ingreso de efectivo',
  retiro: 'Retiro de efectivo',
  gasto_caja: 'Gasto de caja',
};

export interface CashMovement {
  id: string;
  organizationId: string;
  branchId: string;
  cashSessionId: string;
  type: CashMovementType;
  amountCents: number;
  reason: string;
  createdBy: string;
  createdAt: string;
  /** Cuenta a la que va un retiro o de la que viene un ingreso */
  bankAccountId?: string | null;
  /** Retiro para repartir propinas al personal */
  forTips?: boolean;
  /** Categoría de un gasto de caja */
  categoryId?: string | null;
  /** Gasto capturado en Gastos que se pagó con esta caja */
  expenseId?: string;
}

/** Revisión de un turno cerrado por quien administra el dinero */
export interface CashSessionReconciliation {
  cashCents: number;
  depositCents: number;
  depositAccountId: string | null;
  note: string | null;
  reconciledBy: string;
  reconciledAt: string;
}

export interface OrderPaymentEntry {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  cashSessionId: string;
  method: PaymentMethod;
  /** Distingue registro manual de tarjeta externa frente a confirmación bancaria automática */
  confirmationSource: PaymentConfirmationSource;
  /** Referencia obligatoria cuando method === 'tarjeta_externa' */
  externalReference: string | null;
  /** Monto aplicado al saldo de la venta (sin propina) en centavos MXN */
  amountAppliedCents: number;
  /** Efectivo recibido del cliente (solo aplica en efectivo) */
  tenderedCents: number;
  /** Cambio entregado al cliente (tenderedCents - (amountAppliedCents + tipCents)) */
  changeCents: number;
  /** Propina voluntaria registrada aparte; NUNCA suma a ventas netas */
  tipCents: number;
  createdBy: string;
  createdAt: string;
}

export interface OrderRefundEntry {
  id: string;
  organizationId: string;
  branchId: string;
  orderId: string;
  orderFolio: string;
  cashSessionId: string;
  method: PaymentMethod;
  amountCents: number;
  reason: string;
  authorizedBy: string;
  createdAt: string;
}

export interface CashPostCloseAdjustment {
  id: string;
  organizationId: string;
  branchId: string;
  cashSessionId: string;
  /** Delta en centavos MXN (+ o -) auditado sobre un cierre ya confirmado */
  deltaCents: number;
  reason: string;
  authorizedBy: string;
  createdAt: string;
}

export interface CashSessionTotals {
  /**
   * Ventas netas cobradas (EXCLUYE propinas voluntarias).
   * null en caja abierta para quien no ve finanzas: con esto se deduce el efectivo esperado.
   */
  netSalesCents: number | null;
  /** Propinas voluntarias acumuladas aparte (null: misma regla) */
  tipsCents: number | null;
  /** Propinas en efectivo: están en el cajón hasta que se retiran (null: misma regla) */
  cashTipsCents: number | null;
  /** null: misma regla */
  cashPaymentsCents: number | null;
  externalCardPaymentsCents: number;
  transferPaymentsCents: number;
  /** Cheques, vouchers y lo cargado a cuentas de clientes */
  otherPaymentsCents: number;
  ingresosCents: number;
  retirosCents: number;
  gastosCajaCents: number;
  cashRefundsCents: number;
  otherRefundsCents: number;
  /** Efectivo esperado en caja física (solo se revela al cerrar para garantizar arqueo ciego) */
  expectedCashCents: number | null;
}

export interface CashSession {
  id: string;
  organizationId: string;
  branchId: string;
  registerId: string;
  registerName: string;
  status: CashSessionStatus;
  openingFloatCents: number;
  openedBy: string;
  openedAt: string;
  closedBy: string | null;
  closedAt: string | null;
  /** Solo presente tras confirmar el arqueo ciego */
  expectedCashCents: number | null;
  declaredCashCents: number | null;
  /** declaredCashCents - expectedCashCents (negativo = faltante, positivo = sobrante) */
  differenceCents: number | null;
  closeNote: string | null;
  movements: CashMovement[];
  postCloseAdjustments: CashPostCloseAdjustment[];
  reconciliation?: CashSessionReconciliation | null;
}

export interface CashSessionView extends CashSession {
  /** Totales calculados; expectedCashCents viene en null mientras status === 'abierta' (arqueo ciego) */
  totals: CashSessionTotals;
}

export interface SaleTicketView {
  orderId: string;
  folio: string;
  organizationName: string;
  branchName: string;
  channelLabel: string;
  tableNumber: number | null;
  waiterName: string;
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  /** Total de ventas netas (sin propina) */
  netSalesTotalCents: number;
  /** Propina voluntaria total */
  tipsTotalCents: number;
  /** Total desembolsado por el cliente (netSalesTotalCents + tipsTotalCents) */
  grandTotalWithTipsCents: number;
  paidAppliedCents: number;
  refundedCents: number;
  balanceDueCents: number;
  changeTotalCents: number;
  paymentStatus: OrderPaymentStatus;
  items: Array<{
    name: string;
    quantity: number;
    unitPriceCents: number;
    lineTotalCents: number;
    note: string;
  }>;
  payments: OrderPaymentEntry[];
  refunds: OrderRefundEntry[];
  /** Para que el cliente facture en línea; null si no está disponible */
  invoiceCode?: string | null;
  generatedAt: string;
}
