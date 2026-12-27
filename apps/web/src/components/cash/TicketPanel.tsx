'use client';

import { useState } from 'react';
import { Printer, RotateCcw } from 'lucide-react';
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  formatMxn,
  type PaymentMethod,
  type SaleTicketView,
} from '@mesa-norte/contracts';
import { printTicket } from '@/lib/print-order';
import { centsToInput, pesosToCents } from '@/lib/checkout';

export interface RefundSubmit {
  method: PaymentMethod;
  amountCents: number;
  reason: string;
  managerPin?: string;
}

interface TicketPanelProps {
  ticket: SaleTicketView;
  canRefund: boolean;
  needsPin: boolean;
  submitting: boolean;
  error: string | null;
  onRefund: (input: RefundSubmit) => void;
}

const INPUT =
  'h-11 w-full rounded-lg border border-[#C3CDD2] bg-white px-3 text-sm text-[#162A32]';

function Row({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? 'text-base font-bold' : ''}`}>
      <span>{label}</span>
      <span className="tabular-nums">
        {cents < 0 ? `−${formatMxn(-cents)}` : formatMxn(cents)}
      </span>
    </div>
  );
}

/** Ticket de la venta. El padre lo monta con una `key` que cambia tras cada reembolso. */
export function TicketPanel({
  ticket,
  canRefund,
  needsPin,
  submitting,
  error,
  onRefund,
}: TicketPanelProps) {
  const refundableCents = ticket.paidAppliedCents - ticket.refundedCents;
  const [refunding, setRefunding] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>(ticket.payments[0]?.method ?? 'efectivo');
  const [amountMxn, setAmountMxn] = useState(centsToInput(refundableCents));
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const amountCents = pesosToCents(amountMxn);
  const refunded = ticket.paymentStatus === 'reembolsado';
  const online = ticket.payments.some((p) => p.externalReference?.startsWith('MP:'));

  return (
    <section
      aria-label={`Ticket ${ticket.folio}`}
      className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#162A32]">
            {ticket.channelLabel}
            {ticket.tableNumber ? ` ${ticket.tableNumber}` : ''}
          </h2>
          <p className="text-sm text-[#48606A]">
            {ticket.folio} · {ticket.waiterName}
          </p>
        </div>
        <span
          className={`rounded-lg px-2.5 py-1 text-sm font-semibold ${
            ticket.paymentStatus === 'pagado'
              ? 'bg-[#E8F7F0] text-[#0B6640]'
              : 'bg-[#FFF5E0] text-[#8C4300]'
          }`}
        >
          {PAYMENT_STATUS_LABELS[ticket.paymentStatus]}
        </span>
      </div>

      {refunded && (
        <p className="rounded-lg bg-[#FFF5E0] px-3 py-2 text-sm text-[#8C4300]">
          Se devolvió todo el dinero. Si el cliente vuelve a pagar, crea un pedido nuevo.
        </p>
      )}

      <div className="space-y-1 text-sm">
        {ticket.items.map((item, idx) => (
          <Row
            key={idx}
            label={`${item.quantity} ${item.name}${item.note ? ` · ${item.note}` : ''}`}
            cents={item.lineTotalCents}
          />
        ))}
      </div>

      <div className="space-y-1 border-t border-[#DFE5E8] pt-3 text-sm">
        {ticket.discountCents + ticket.deliveryFeeCents > 0 && (
          <Row label="Subtotal" cents={ticket.subtotalCents} />
        )}
        {ticket.discountCents > 0 && <Row label="Descuento" cents={-ticket.discountCents} />}
        {ticket.deliveryFeeCents > 0 && <Row label="Envío" cents={ticket.deliveryFeeCents} />}
        <Row label="Total" cents={ticket.netSalesTotalCents} strong />
        {ticket.payments.map((p) => (
          <Row
            key={p.id}
            label={`${PAYMENT_METHOD_LABELS[p.method]}${p.externalReference ? ` · ${p.externalReference}` : ''}`}
            cents={p.amountAppliedCents}
          />
        ))}
        {ticket.tipsTotalCents > 0 && (
          <Row label="Propina (aparte)" cents={ticket.tipsTotalCents} />
        )}
        {ticket.changeTotalCents > 0 && (
          <Row label="Cambio entregado" cents={ticket.changeTotalCents} />
        )}
        {ticket.refunds.map((r) => (
          <div key={r.id} className="text-[#9B1C1C]">
            <Row label={`Reembolso · ${r.reason}`} cents={-r.amountCents} />
            <span className="text-[#48606A]">Autorizó {r.authorizedBy}</span>
          </div>
        ))}
        {ticket.balanceDueCents > 0 && (
          <Row label="Falta por cobrar" cents={ticket.balanceDueCents} strong />
        )}
      </div>

      <button
        type="button"
        onClick={() => printTicket(ticket)}
        className="mr-2 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#103D40] px-4 text-sm font-semibold text-white"
      >
        <Printer className="h-4 w-4" aria-hidden="true" />
        Imprimir ticket
      </button>

      {canRefund && refundableCents > 0 && !refunding && (
        <button
          type="button"
          onClick={() => setRefunding(true)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#C3CDD2] px-4 text-sm font-semibold text-[#9B1C1C]"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Reembolsar
        </button>
      )}

      {canRefund && refundableCents > 0 && refunding && (
        <form
          aria-label="Reembolso"
          onSubmit={(e) => {
            e.preventDefault();
            onRefund({
              method,
              amountCents,
              reason: reason.trim(),
              managerPin: pin.trim() || undefined,
            });
          }}
          className="space-y-3 border-t border-[#DFE5E8] pt-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">
              Importe a devolver
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={refundableCents / 100}
                required
                value={amountMxn}
                onChange={(e) => setAmountMxn(e.target.value)}
                className={`${INPUT} mt-1 text-right font-normal tabular-nums`}
              />
            </label>
            {online ? (
              <p className="self-end text-sm">
                Se devuelve en Mercado Pago, a la misma tarjeta o cuenta con la que pagó el cliente.
              </p>
            ) : (
            <label className="text-sm font-semibold">
              Se devuelve por
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className={`${INPUT} mt-1 font-normal`}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            )}
            <label className="text-sm font-semibold sm:col-span-2">
              Motivo
              <input
                type="text"
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={`${INPUT} mt-1 font-normal`}
              />
            </label>
            {needsPin && (
              <label className="text-sm font-semibold">
                PIN del gerente
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className={`${INPUT} mt-1 font-normal`}
                />
              </label>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm font-semibold text-[#9B1C1C]">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={submitting || amountCents <= 0}
              className="min-h-[44px] rounded-lg bg-[#9B1C1C] px-4 text-sm font-bold tabular-nums text-white disabled:opacity-50"
            >
              {submitting ? 'Registrando…' : `Reembolsar ${formatMxn(amountCents)}`}
            </button>
            <button
              type="button"
              onClick={() => setRefunding(false)}
              className="min-h-[44px] px-4 text-sm font-semibold text-[#48606A]"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
