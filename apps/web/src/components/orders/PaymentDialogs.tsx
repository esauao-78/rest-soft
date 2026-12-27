'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  calculateOrderDeliveryFeeCents,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderSubtotalCents,
  calculatePolicyDiscountCents,
  formatMxn,
  isPromotionActiveOnDate,
  linkedCustomer,
  type CouponCheck,
  type PaymentMethod,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { centsToInput, pesosToCents } from '@/lib/checkout';
import { orderBalanceCents, splitPayments } from '@/lib/order-payments';
import { Field, FormDialog, INPUT, MoneyInput, Notice } from '@/components/suite/kit';
import { CouponBox } from '@/components/cash/CouponBox';
import { promoDiscountCents, toPromoItems } from '@/components/cash/CheckoutPanel';
import { MemberCard } from '@/components/crm/MemberCard';
import type { OrderDesk } from './desk';

interface DialogProps {
  desk: OrderDesk;
  order: PersistedOrder;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}

interface Row {
  id: number;
  method: PaymentMethod;
  amount: string;
  reference: string;
}

/** «Paga con»: guarda lo acordado con el cliente o registra el cobro */
export function PayDialog({
  desk,
  order,
  charge,
  onClose,
  onDone,
}: DialogProps & { charge: boolean }) {
  const dueCents = orderBalanceCents(order, desk.payments, desk.refunds);
  const [rows, setRows] = useState<Row[]>(() =>
    (order.paymentPlan?.length
      ? order.paymentPlan
      : [{ method: 'efectivo' as const, amountCents: dueCents }]
    ).map((p, id) => ({
      id,
      method: p.method,
      amount: centsToInput(p.amountCents),
      reference: '',
    })),
  );
  const [cardId, setCardId] = useState(order.customer?.customerId);
  const linked = { customerId: cardId, phone: order.customer?.phone };
  const [cashId, setCashId] = useState(desk.openSessions[0]?.id ?? '');
  const parsed = rows.map((r) => ({
    method: r.method,
    amountCents: pesosToCents(r.amount),
    reference: r.reference,
  }));
  const used = parsed.reduce((sum, r) => sum + r.amountCents, 0);
  const split =
    dueCents === 0 ? { payments: [], changeCents: 0, blocker: null } : splitPayments(parsed, dueCents);
  const patch = (id: number, change: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...change } : r)));
  const onAccount = rows.some((r) => r.method === 'cta_cliente');

  return (
    <FormDialog
      title={charge ? `Cobrar ${order.folio}` : `Paga con · ${order.folio}`}
      submitLabel={charge ? `Cobrar ${formatMxn(dueCents)}` : 'Guardar'}
      onClose={onClose}
      onSubmit={async () => {
        if (split.blocker) throw new Error(split.blocker);
        if (onAccount && !order.customer?.name) {
          throw new Error('Para cargarlo a su cuenta, edita el pedido y escribe el nombre del cliente.');
        }
        const change = split.changeCents > 0 ? ` Cambio: ${formatMxn(split.changeCents)}.` : '';
        if (!charge) {
          await apiClient.updateOrderDetails(desk.branchId, order.id, {
            expectedVersion: order.version,
            paymentPlan: parsed.map(({ method, amountCents }) => ({ method, amountCents })),
          });
          return onDone(`Forma de pago guardada.${change}`);
        }
        const paid = await apiClient.payOrder(
          desk.branchId,
          order.id,
          {
            cashSessionId: cashId,
            expectedBalanceCents: dueCents,
            // Vacío = se quitó a propósito: no usar el del pedido
            customerId:
              cardId ??
              linkedCustomer(desk.customers, linked)?.id ??
              (order.customer?.customerId ? '' : null),
            payments: split.payments,
          },
          `pay-${order.id}-v${order.version}`,
        );
        const points = paid.pointsEarned ? ` El cliente ganó ${paid.pointsEarned} puntos.` : '';
        await onDone(`Pedido ${order.folio} cobrado.${change}${points}`);
      }}
    >
      <p className="flex justify-between text-lg font-bold tabular-nums">
        <span>Por cobrar</span>
        <span>{formatMxn(dueCents)}</span>
      </p>
      {charge && (
        <MemberCard
          branchId={desk.branchId}
          customers={desk.customers}
          linked={linked}
          onChange={(c) => setCardId(c?.id)}
        />
      )}
      {charge && desk.openSessions.length > 1 && (
        <Field label="Caja">
          <select value={cashId} onChange={(e) => setCashId(e.target.value)} className={INPUT}>
            {desk.openSessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.registerName}
              </option>
            ))}
          </select>
        </Field>
      )}
      {dueCents > 0 &&
        rows.map((row, i) => (
          <div key={row.id} className="grid grid-cols-[1fr_8.5rem_2.75rem] gap-2">
            <select
              aria-label={`Forma de pago ${i + 1}`}
              value={row.method}
              onChange={(e) => patch(row.id, { method: e.target.value as PaymentMethod })}
              className={INPUT}
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
            <MoneyInput
              label={`Importe ${i + 1}`}
              value={row.amount}
              onChange={(amount) => patch(row.id, { amount })}
            />
            <button
              type="button"
              aria-label={`Quitar forma de pago ${i + 1}`}
              disabled={rows.length === 1}
              onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[#9B1C1C] disabled:invisible"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
            {charge && row.method !== 'efectivo' && row.method !== 'cta_cliente' && (
              <input
                type="text"
                aria-label={`Folio ${i + 1}`}
                placeholder="Folio o referencia (opcional)"
                value={row.reference}
                onChange={(e) => patch(row.id, { reference: e.target.value })}
                className={`${INPUT} col-span-2`}
              />
            )}
          </div>
        ))}
      {dueCents > 0 && (
        <button
          type="button"
          onClick={() =>
            setRows((prev) => [
              ...prev,
              {
                id: Math.max(...prev.map((r) => r.id)) + 1,
                method: 'tarjeta_debito',
                amount: used < dueCents ? centsToInput(dueCents - used) : '',
                reference: '',
              },
            ])
          }
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#103D40] underline"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Agregar otra forma de pago
        </button>
      )}
      {split.blocker ? (
        <p className="text-sm font-semibold text-[#8C4300]">{split.blocker}</p>
      ) : (
        split.changeCents > 0 && (
          <p className="flex justify-between rounded-lg bg-[#E8F7F0] px-3 py-2 font-bold tabular-nums text-[#0B6640]">
            <span>Cambio</span>
            <span>{formatMxn(split.changeCents)}</span>
          </p>
        )
      )}
      {onAccount && (
        <Notice kind="warn">
          Cta. cliente queda por cobrar en Finanzas
          {order.customer?.name ? ` a nombre de ${order.customer.name}` : ''}.
        </Notice>
      )}
    </FormDialog>
  );
}

export function DiscountDialog({ desk, order, onClose, onDone }: DialogProps) {
  const subtotalCents = calculatePersistedOrderSubtotalCents(order.items);
  const currentCents = calculatePersistedOrderDiscountCents(order);
  const [amount, setAmount] = useState(currentCents > 0 ? centsToInput(currentCents) : '');
  const [label, setLabel] = useState(order.discountReason ?? '');
  const [pin, setPin] = useState('');
  const [coupon, setCoupon] = useState<CouponCheck | null>(null);
  const customer = linkedCustomer(desk.customers, order.customer);
  const cents = Math.min(pesosToCents(amount), subtotalCents);
  const promotions = desk.promotions
    .filter((p) => isPromotionActiveOnDate(p))
    .map((promo) => ({ label: promo.label, cents: promoDiscountCents(order, desk.products, promo) }))
    .filter((p) => p.cents > 0);
  const percent = customer?.autoDiscountPercent ?? 0;
  const options = [
    ...promotions,
    ...(percent > 0
      ? [{ label: `Cliente ${percent}%`, cents: Math.round((subtotalCents * percent) / 100) }]
      : []),
    ...desk.discountReasons.map((r) => ({
      label: r.name,
      cents:
        r.type === 'porcentaje'
          ? Math.round((subtotalCents * r.value) / 100)
          : r.type === 'monto'
            ? r.value
            : null,
    })),
  ];
  // Mismo criterio que el servidor: promociones y descuento del cliente no piden PIN
  const needsPin =
    !desk.canDiscount &&
    (coupon
      ? coupon.requiresManager
      : cents > currentCents &&
        cents >
          calculatePolicyDiscountCents({
            orderItems: toPromoItems(order, desk.products),
            promotions: desk.promotions,
            customerAutoDiscountPercent: percent,
          }));
  return (
    <FormDialog
      title="Descuento o promoción"
      submitLabel={
        cents > 0 ? `Aplicar −${formatMxn(cents)}` : currentCents > 0 ? 'Quitar descuento' : 'Aplicar'
      }
      onClose={onClose}
      onSubmit={async () => {
        await apiClient.setOrderDiscount(desk.branchId, order.id, {
          expectedVersion: order.version,
          discountCents: cents,
          discountReason: label.trim() || null,
          couponCode: coupon?.code,
          couponLineId: coupon?.lineId,
          customerId: customer?.id ?? null,
          managerPin: needsPin ? pin : undefined,
        });
        await onDone(cents > 0 ? `Descuento de ${formatMxn(cents)} aplicado.` : 'Descuento quitado.');
      }}
    >
      <CouponBox
        order={order}
        customerId={customer?.id ?? ''}
        applied={coupon}
        onApply={(next) => {
          setCoupon(next);
          setAmount(next ? centsToInput(next.discountCents) : '');
          setLabel(next?.label ?? '');
        }}
      />
      {options.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Promociones y descuentos">
          {options.map((o, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={label === o.label}
              onClick={() => {
                setCoupon(null);
                setLabel(o.label);
                if (o.cents !== null) setAmount(centsToInput(Math.min(o.cents, subtotalCents)));
              }}
              className={`min-h-[44px] rounded-lg border px-3 text-sm font-semibold ${
                label === o.label
                  ? 'border-[#103D40] bg-[#103D40] text-white'
                  : 'border-[#C3CDD2] bg-white'
              }`}
            >
              {o.label}
              {o.cents !== null && ` · −${formatMxn(o.cents)}`}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Porcentaje">
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            placeholder="%"
            onChange={(e) => {
              const value = Math.min(100, Math.max(0, Number(e.target.value) || 0));
              setCoupon(null);
              setAmount(centsToInput(Math.round((subtotalCents * value) / 100)));
            }}
            className={INPUT}
          />
        </Field>
        <Field label="Importe">
          <MoneyInput
            value={amount}
            onChange={(value) => {
              setCoupon(null);
              setAmount(value);
            }}
            required={false}
          />
        </Field>
      </div>
      <Field label="Motivo">
        <input
          type="text"
          maxLength={60}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className={INPUT}
        />
      </Field>
      {calculateOrderDeliveryFeeCents(order) > 0 && (
        <p className="text-sm text-[#48606A]">El descuento no incluye el envío.</p>
      )}
      {needsPin && (
        <Field label="PIN de gerente">
          <input
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className={INPUT}
          />
        </Field>
      )}
    </FormDialog>
  );
}
