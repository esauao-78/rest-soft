import {
  calculatePersistedOrderSubtotalCents,
  formatMxn,
  type OrderLineItem,
  type PaymentMethod,
} from '@mesa-norte/contracts';

export function pesosToCents(raw: string): number {
  const n = Number.parseFloat(raw.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export interface CheckoutPayment {
  method: PaymentMethod;
  amountAppliedCents: number;
  tenderedCents?: number;
  tipCents?: number;
  externalReference?: string | null;
}

export interface SplitRow {
  id: string;
  method: PaymentMethod;
  amountCents: number;
  reference: string;
}

export interface CheckoutDraft {
  /** Saldo de la cuenta con los descuentos ya restados */
  balanceCents: number;
  /** Lo que se cobra ahora; menor al saldo en un cobro parcial */
  chargeCents: number;
  tipCents: number;
  method: PaymentMethod;
  reference: string;
  /** Efectivo entregado por el cliente; null = importe exacto */
  receivedCents: number | null;
  /** Pago con varios métodos; null = un solo método */
  split: SplitRow[] | null;
  /** Fila del pago mixto que recibe la propina */
  tipRowId: string | null;
}

/** Billetes con los que un cliente suele pagar ese importe (sin incluir el exacto) */
export function suggestCashAmounts(dueCents: number): number[] {
  if (dueCents <= 0) return [];
  const options = [5000, 10000, 20000, 50000, 100000].map(
    (bill) => Math.ceil(dueCents / bill) * bill,
  );
  return [...new Set(options)].filter((cents) => cents > dueCents).slice(0, 4);
}

/** Parte del saldo que corresponde a ciertos platillos, con el descuento repartido */
export function itemsShareCents(
  items: readonly OrderLineItem[],
  selectedIds: readonly string[],
  totalAfterDiscountCents: number,
  balanceCents: number,
): number {
  const subtotal = calculatePersistedOrderSubtotalCents(items);
  if (subtotal <= 0) return 0;
  const selected = calculatePersistedOrderSubtotalCents(
    items.filter((item) => selectedIds.includes(item.id)),
  );
  return Math.min(balanceCents, Math.round((selected * totalAfterDiscountCents) / subtotal));
}

export function changeCents(draft: CheckoutDraft): number {
  if (draft.split || draft.method !== 'efectivo' || draft.receivedCents === null) return 0;
  return Math.max(0, draft.receivedCents - draft.chargeCents - draft.tipCents);
}

/** Motivo por el que todavía no se puede cobrar, o null si está listo */
export function checkoutBlocker(draft: CheckoutDraft): string | null {
  if (draft.balanceCents === 0) return null;
  if (draft.chargeCents <= 0) return 'Escribe cuánto vas a cobrar.';
  if (draft.chargeCents > draft.balanceCents) {
    return `El cobro es mayor al saldo (${formatMxn(draft.balanceCents)}).`;
  }
  if (draft.split) {
    if (draft.split.some((row) => row.amountCents <= 0)) {
      return 'Cada método del pago mixto necesita un importe.';
    }
    const sum = draft.split.reduce((total, row) => total + row.amountCents, 0);
    if (sum < draft.chargeCents) return `Faltan ${formatMxn(draft.chargeCents - sum)} por repartir.`;
    if (sum > draft.chargeCents) return `Sobran ${formatMxn(sum - draft.chargeCents)} en el reparto.`;
    if (draft.split.some((r) => r.method === 'tarjeta_externa' && r.reference.trim().length < 3)) {
      return 'Escribe el folio de la terminal en el pago con tarjeta.';
    }
    return null;
  }
  if (draft.method === 'tarjeta_externa' && draft.reference.trim().length < 3) {
    return 'Escribe el folio de la terminal.';
  }
  const due = draft.chargeCents + draft.tipCents;
  if (draft.method === 'efectivo' && draft.receivedCents !== null && draft.receivedCents < due) {
    return `Faltan ${formatMxn(due - draft.receivedCents)} de efectivo.`;
  }
  return null;
}

export function buildPayments(draft: CheckoutDraft): CheckoutPayment[] {
  if (draft.balanceCents === 0) return [];
  const line = (
    method: PaymentMethod,
    amountAppliedCents: number,
    tipCents: number,
    reference: string,
    receivedCents: number | null,
  ): CheckoutPayment => ({
    method,
    amountAppliedCents,
    tipCents,
    tenderedCents:
      method === 'efectivo' ? (receivedCents ?? amountAppliedCents + tipCents) : undefined,
    externalReference: method === 'efectivo' ? null : reference.trim() || null,
  });

  if (!draft.split) {
    return [
      line(draft.method, draft.chargeCents, draft.tipCents, draft.reference, draft.receivedCents),
    ];
  }
  const tipRowId = draft.split.some((row) => row.id === draft.tipRowId)
    ? draft.tipRowId
    : draft.split[0]?.id;
  return draft.split.map((row) =>
    line(
      row.method,
      row.amountCents,
      row.id === tipRowId ? draft.tipCents : 0,
      row.reference,
      null,
    ),
  );
}
