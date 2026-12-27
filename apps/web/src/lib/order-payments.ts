import {
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOrderSettled,
  type OrderPaymentEntry,
  type OrderRefundEntry,
  type PersistedOrder,
  type PlannedPayment,
} from '@mesa-norte/contracts';
import type { CheckoutPayment } from './checkout';

export interface PaymentSplit {
  payments: CheckoutPayment[];
  changeCents: number;
  /** Por qué no cuadra todavía, o null si ya está */
  blocker: string | null;
}

/** Reparte lo que entrega el cliente. Solo el efectivo puede pasarse del total: eso es el cambio */
export function splitPayments(
  rows: ReadonlyArray<PlannedPayment & { reference?: string }>,
  dueCents: number,
): PaymentSplit {
  const sum = rows.reduce((total, r) => total + r.amountCents, 0);
  const cash = rows.filter((r) => r.method === 'efectivo').reduce((t, r) => t + r.amountCents, 0);
  let change = Math.max(0, sum - dueCents);
  const blocker = rows.some((r) => r.amountCents <= 0)
    ? 'Cada forma de pago necesita un importe.'
    : sum < dueCents
      ? `Faltan ${formatMxn(dueCents - sum)}.`
      : change > 0 && change >= cash
        ? `Sobran ${formatMxn(change)}. Solo el efectivo da cambio.`
        : null;
  const changeCents = blocker ? 0 : change;
  const payments = rows.map((r) => {
    const back = r.method === 'efectivo' ? Math.min(change, r.amountCents) : 0;
    change -= back;
    return {
      method: r.method,
      amountAppliedCents: r.amountCents - back,
      tenderedCents: r.method === 'efectivo' ? r.amountCents : undefined,
      externalReference: r.reference?.trim() || null,
    };
  });
  return { payments: payments.filter((p) => p.amountAppliedCents > 0), changeCents, blocker };
}

export function orderBalanceCents(
  order: PersistedOrder,
  payments: readonly OrderPaymentEntry[],
  refunds: readonly OrderRefundEntry[],
): number {
  if (isOrderSettled(order)) return 0;
  const paid = payments
    .filter((p) => p.orderId === order.id)
    .reduce((sum, p) => sum + p.amountAppliedCents, 0);
  const back = refunds
    .filter((r) => r.orderId === order.id)
    .reduce((sum, r) => sum + r.amountCents, 0);
  return Math.max(0, calculatePersistedOrderTotalCents(order) - (paid - back));
}
