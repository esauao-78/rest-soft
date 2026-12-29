import {
  PAYMENT_FORM_OF,
  calculatePersistedOrderTotalCents,
  isOrderSettled,
  type InvoiceCertificate,
  type InvoiceIssuer,
  type InvoiceMode,
  type InvoiceRecord,
  type InvoicingMode,
  type PaymentForm,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { localDate } from '../finance/bank-ledger';
import type { PersistedTenantDatabase } from '../store/seed-data';
import { ticketCode } from './ticket-code';

/** Factura con lo que solo necesita el servidor */
export interface StoredInvoice extends InvoiceRecord {
  /** Identificador del proveedor */
  providerId: string | null;
  stampSource: 'plan' | 'extra' | null;
  /** Solicitud sin respuesta definitiva: se repite idéntica para no timbrar dos veces */
  pending: { document: Record<string, unknown>; since: string } | null;
  cancellation: { requestedAt: string; expiresAt: string | null } | null;
}

export interface InvoicingState {
  mode: InvoicingMode;
  users: Record<InvoiceMode, string>;
  issuerByBranch: Record<string, InvoiceIssuer>;
  certificatesByOrg: Record<string, InvoiceCertificate[]>;
  /** Timbres comprados aparte del plan */
  extraStampsByOrg: Record<string, number>;
  lastFolioByOrg: Record<string, number>;
}

export const passwordKey = (mode: InvoiceMode) => `global:facturama:${mode}:password`;

export function invoicingState(db: PersistedTenantDatabase): InvoicingState {
  return (db.invoicing ??= {
    mode: 'off',
    users: { test: '', live: '' },
    issuerByBranch: {},
    certificatesByOrg: {},
    extraStampsByOrg: {},
    lastFolioByOrg: {},
  });
}

export function deleteInvoicingOf(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchIds: Iterable<string>,
): void {
  delete db.invoicesByOrg?.[organizationId];
  const state = db.invoicing;
  if (!state) return;
  delete state.certificatesByOrg[organizationId];
  delete state.extraStampsByOrg[organizationId];
  delete state.lastFolioByOrg[organizationId];
  for (const branchId of branchIds) delete state.issuerByBranch[branchId];
}

/** Timbres del plan usados en el mes; una factura cancelada también gastó el suyo */
export function planStampsUsed(db: PersistedTenantDatabase, organizationId: string): number {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  return (db.invoicesByOrg?.[organizationId] ?? []).filter(
    (i) => i.stampSource === 'plan' && i.createdAt >= monthStart,
  ).length;
}

/** Pedidos con factura que no está cancelada */
export function invoicedOrders(
  db: PersistedTenantDatabase,
  organizationId: string,
  mode: InvoiceMode,
): Map<string, StoredInvoice> {
  const orders = new Map<string, StoredInvoice>();
  for (const invoice of db.invoicesByOrg?.[organizationId] ?? []) {
    if (invoice.mode !== mode || invoice.status === 'cancelada') continue;
    for (const orderId of invoice.orderIds) orders.set(orderId, invoice);
  }
  return orders;
}

/** Con qué factura esta sucursal, o lo que le falta para hacerlo */
export function invoicingSetup(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
) {
  const mode = db.invoicing?.mode ?? 'off';
  const issuer = db.invoicing?.issuerByBranch[branchId] ?? null;
  const certificate =
    (db.invoicing?.certificatesByOrg[organizationId] ?? []).find(
      (c) => c.mode === mode && c.rfc === issuer?.rfc,
    ) ?? null;
  const missing: string[] = [];
  if (mode === 'off' || !db.encryptedPaymentSecrets?.[passwordKey(mode)]) {
    missing.push('Restia todavía no activa la facturación.');
  }
  if (!issuer) missing.push('Captura los datos fiscales de la sucursal.');
  if (!certificate) missing.push('Sube el sello digital (CSD) del restaurante.');
  else if (Date.parse(certificate.validUntil) <= Date.now()) {
    missing.push('El sello digital venció: sube el nuevo.');
  }
  return { mode, issuer, certificate, missing };
}

/** El cliente puede facturar su consumo en la página de Restia */
export function selfInvoiceActive(
  db: PersistedTenantDatabase,
  organizationId: string,
  branchId: string,
): boolean {
  const { mode, issuer, missing } = invoicingSetup(db, organizationId, branchId);
  return mode === 'live' && missing.length === 0 && issuer?.selfInvoice === true;
}

export interface OrderSale {
  order: PersistedOrder;
  totalCents: number;
  paidOn: string;
  paymentForm: PaymentForm;
  /** Quedó a cuenta del cliente: no está pagada */
  onCredit: boolean;
}

/** Ventas cobradas de la sucursal con su importe facturable: lo pagado menos lo reembolsado */
export function settledSales(
  db: PersistedTenantDatabase,
  branchId: string,
  timezone: string,
  only?: ReadonlySet<string>,
): OrderSale[] {
  const paidOf = new Map<string, { cents: number; last: string; forms: Map<PaymentForm, number>; credit: boolean }>();
  for (const payment of db.paymentsByBranch[branchId] ?? []) {
    if (only && !only.has(payment.orderId)) continue;
    let paid = paidOf.get(payment.orderId);
    if (!paid) paidOf.set(payment.orderId, (paid = { cents: 0, last: '', forms: new Map(), credit: false }));
    paid.cents += payment.amountAppliedCents;
    if (payment.createdAt > paid.last) paid.last = payment.createdAt;
    const form = PAYMENT_FORM_OF[payment.method];
    if (form) paid.forms.set(form, (paid.forms.get(form) ?? 0) + payment.amountAppliedCents);
    else if (payment.amountAppliedCents > 0) paid.credit = true;
  }
  for (const refund of db.refundsByBranch[branchId] ?? []) {
    const paid = paidOf.get(refund.orderId);
    if (paid) paid.cents -= refund.amountCents;
  }
  return (db.ordersByBranch[branchId] ?? []).flatMap((order): OrderSale[] => {
    const paid = paidOf.get(order.id);
    if (!paid || !isOrderSettled(order) || order.elaborationStatus === 'cancelado') return [];
    const totalCents = Math.min(calculatePersistedOrderTotalCents(order), paid.cents);
    if (totalCents <= 0) return [];
    const [largest] = [...paid.forms].sort((a, b) => b[1] - a[1]);
    return [
      {
        order,
        totalCents,
        paidOn: localDate(paid.last, timezone),
        paymentForm: largest?.[0] ?? '01',
        onCredit: paid.credit,
      },
    ];
  });
}

/** Código para el ticket impreso, solo si el cliente ya puede facturar con él */
export function printableInvoiceCode(
  db: PersistedTenantDatabase,
  order: PersistedOrder,
): string | null {
  const { organizationId, branchId, id } = order;
  if (!isOrderSettled(order) || !selfInvoiceActive(db, organizationId, branchId)) {
    return null;
  }
  const [sale] = settledSales(db, branchId, 'UTC', new Set([id])).filter((s) => s.order.id === id);
  return sale && !sale.onCredit ? ticketCode(organizationId, branchId, id) : null;
}
