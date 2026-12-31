'use client';

import { useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  FileText,
  Landmark,
  Plus,
  Split,
  Ticket,
  Trash2,
  UserRound,
} from 'lucide-react';
import {
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  calculateDiscountCents,
  calculateOrderDeliveryFeeCents,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderSubtotalCents,
  calculatePersistedOrderTotalCents,
  calculatePolicyDiscountCents,
  formatMxn,
  isCardMethod,
  isPromotionActiveOnDate,
  linkedCustomer,
  promotionRequiresManager,
  benefitOfPromotion,
  pendingGifts,
  promoFieldsOf,
  splitAmountEvenlyCents,
  type CatalogProduct,
  type CouponCheck,
  type CustomerRecord,
  type DemoPromotion,
  type DiscountReasonRecord,
  type LoyaltyProgramConfig,
  type PaymentMethod,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { MemberCard } from '@/components/crm/MemberCard';
import { CouponBox } from './CouponBox';
import {
  buildPayments,
  centsToInput,
  changeCents,
  checkoutBlocker,
  itemsShareCents,
  pesosToCents,
  suggestCashAmounts,
  type CheckoutDraft,
  type CheckoutPayment,
} from '@/lib/checkout';

export interface CheckoutSubmit {
  payments: CheckoutPayment[];
  /** Descuento agregado en caja, además del que ya traía la cuenta */
  extraDiscountCents: number;
  /** Motivo o promoción del descuento */
  discountReason: string | null;
  couponCode?: string;
  /** Platillo que se regala */
  couponLineId?: string | null;
  customerId: string | null;
  managerPin?: string;
}

interface CheckoutPanelProps {
  order: PersistedOrder;
  /** Saldo antes de descuentos agregados aquí */
  balanceCents: number;
  promotions: DemoPromotion[];
  products: CatalogProduct[];
  /** Descuentos configurados en Ventas */
  discountReasons: DiscountReasonRecord[];
  customers: CustomerRecord[];
  loyaltyConfig: LoyaltyProgramConfig | null;
  canDiscount: boolean;
  /** Motivo externo que impide cobrar (caja cerrada, sin permiso) */
  disabledReason: string | null;
  submitting: boolean;
  error: string | null;
  onSubmit: (input: CheckoutSubmit) => void;
  onOpenTicket: () => void;
}

interface SplitDraftRow {
  id: string;
  method: PaymentMethod;
  amountMxn: string;
  reference: string;
}

type PayMode = PaymentMethod | 'mixto';

const PAY_MODES: Array<{ key: PayMode; label: string; icon: typeof Banknote }> = [
  { key: 'efectivo', label: 'Efectivo', icon: Banknote },
  { key: 'tarjeta_debito', label: 'Tarjeta débito', icon: CreditCard },
  { key: 'tarjeta_credito', label: 'Tarjeta crédito', icon: CreditCard },
  { key: 'transferencia', label: 'Transferencia', icon: Landmark },
  { key: 'cheque', label: 'Cheque', icon: FileText },
  { key: 'voucher', label: 'Voucher', icon: Ticket },
  { key: 'cta_cliente', label: 'Cta. cliente', icon: UserRound },
  { key: 'mixto', label: 'Mixto', icon: Split },
];

const INPUT =
  'h-11 w-full rounded-lg border border-[#C3CDD2] bg-white px-3 text-sm text-[#162A32]';

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-[44px] rounded-lg border px-3 text-sm font-semibold tabular-nums ${
        active
          ? 'border-[#103D40] bg-[#103D40] text-white'
          : 'border-[#C3CDD2] bg-white text-[#162A32] hover:border-[#103D40]'
      }`}
    >
      {children}
    </button>
  );
}

function Option({
  title,
  value,
  children,
}: {
  title: string;
  value: string | null;
  children: React.ReactNode;
}) {
  return (
    <details className="group border-t border-[#DFE5E8]">
      <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[#162A32] [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <span className="flex items-center gap-2 text-right font-normal text-[#48606A]">
          {value && <span className="font-semibold text-[#0B6640]">{value}</span>}
          <ChevronDown
            className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </span>
      </summary>
      <div className="space-y-3 pb-4">{children}</div>
    </details>
  );
}

export function toPromoItems(order: PersistedOrder, products: CatalogProduct[]) {
  return order.items
    .filter((it) => !it.canceledAt && it.elaborationStatus !== 'cancelado')
    .map((it) => {
      const product = products.find((p) => p.id === it.productId);
      return {
        id: it.id,
        productId: it.productId,
        name: it.name,
        unitPriceCents: it.unitPriceCents,
        quantity: it.quantity,
        note: it.note,
        isDraft: it.isDraft,
        ...promoFieldsOf(product),
        minPriceCents: it.minPriceCents,
      };
    });
}

export function promoDiscountCents(
  order: PersistedOrder,
  products: CatalogProduct[],
  promo: DemoPromotion,
): number {
  return calculateDiscountCents({
    orderItems: toPromoItems(order, products),
    discountCents: 0,
    appliedBenefit: benefitOfPromotion(promo),
  });
}

/**
 * Cobro de una cuenta. El padre lo monta con una `key` por cuenta y versión,
 * así cada cuenta (o cambio en ella) empieza con el formulario limpio.
 */
export function CheckoutPanel({
  order,
  balanceCents: baseBalanceCents,
  promotions,
  products,
  discountReasons,
  customers,
  loyaltyConfig,
  canDiscount,
  disabledReason,
  submitting,
  error,
  onSubmit,
  onOpenTicket,
}: CheckoutPanelProps) {
  const currentDiscountCents = calculatePersistedOrderDiscountCents(order);
  const deliveryFeeCents = calculateOrderDeliveryFeeCents(order);
  const activePromos = useMemo(
    () =>
      promotions
        .filter((promo) => isPromotionActiveOnDate(promo))
        .map((promo) => ({ promo, cents: promoDiscountCents(order, products, promo) })),
    [promotions, order, products],
  );
  const [autoPromo] = useState(() =>
    order.paymentStatus === 'pendiente' && currentDiscountCents === 0
      ? (activePromos
          .filter(({ promo, cents }) => promo.autoApply && cents > 0 && !promotionRequiresManager(promo))
          .sort((a, b) => b.cents - a.cents)[0] ?? null)
      : null,
  );

  /** Regalos ganados que nadie agregó a la cuenta */
  const missingGifts = activePromos.flatMap(({ promo }) => {
    const name =
      promo.gift?.name ?? products.find((p) => p.id === promo.gift?.productId)?.name;
    if (!name || !promo.autoApply || order.paymentStatus !== 'pendiente') return [];
    const quantity = pendingGifts(toPromoItems(order, products), promo);
    return quantity > 0 ? [`${promo.label}: ${quantity} × ${name}`] : [];
  });

  const [discountMxn, setDiscountMxn] = useState(autoPromo ? centsToInput(autoPromo.cents) : '');
  const [discountLabel, setDiscountLabel] = useState(autoPromo?.promo.label ?? '');
  const [coupon, setCoupon] = useState<CouponCheck | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  /** null = sin tocar: vale el cliente que ya trae el pedido */
  const [chosenId, setChosenId] = useState<string | null>(null);
  /** De la tarjeta leída: puede ser más nueva que la lista */
  const [card, setCard] = useState<CustomerRecord | null>(null);
  const customerId = chosenId ?? linkedCustomer(customers, order.customer)?.id ?? '';

  const [partMxn, setPartMxn] = useState<string | null>(null);
  const [partItemIds, setPartItemIds] = useState<string[]>([]);
  const [people, setPeople] = useState(1);

  const [mode, setMode] = useState<PayMode>('efectivo');
  const [receivedMxn, setReceivedMxn] = useState('');
  const [reference, setReference] = useState('');
  const [rows, setRows] = useState<SplitDraftRow[]>([]);
  const [tipRowId, setTipRowId] = useState<string | null>(null);

  const [tipPercent, setTipPercent] = useState<number | 'otra'>(0);
  const [tipMxn, setTipMxn] = useState('');

  const items = order.items.filter((i) => i.elaborationStatus !== 'cancelado');
  const unsent = items.filter((i) => i.isDraft).reduce((sum, i) => sum + i.quantity, 0);
  const extraDiscountCents = pesosToCents(discountMxn);
  const balanceCents = Math.max(0, baseBalanceCents - extraDiscountCents);
  const paidBeforeCents = Math.max(
    0,
    calculatePersistedOrderTotalCents(order) - baseBalanceCents,
  );
  const chargeCents =
    partMxn === null ? balanceCents : partMxn.trim() ? pesosToCents(partMxn) : 0;
  const tipCents =
    balanceCents === 0
      ? 0
      : tipPercent === 'otra'
        ? pesosToCents(tipMxn)
        : Math.round((chargeCents * tipPercent) / 100);

  const draft: CheckoutDraft = {
    balanceCents,
    chargeCents,
    tipCents,
    method: mode === 'mixto' ? 'efectivo' : mode,
    reference,
    receivedCents: receivedMxn.trim() ? pesosToCents(receivedMxn) : null,
    split:
      mode === 'mixto'
        ? rows.map((r) => ({
            id: r.id,
            method: r.method,
            amountCents: pesosToCents(r.amountMxn),
            reference: r.reference,
          }))
        : null,
    tipRowId,
  };
  const dueCents = chargeCents + tipCents;
  const change = changeCents(draft);

  const customer =
    customers.find((c) => c.id === customerId) ?? (card?.id === customerId ? card : null);
  const customerPercent = customer?.autoDiscountPercent ?? 0;
  // Mismo criterio que el servidor: promociones y descuento del cliente no piden PIN
  const needsPin =
    extraDiscountCents > 0 &&
    !canDiscount &&
    (coupon
      ? coupon.requiresManager
      : currentDiscountCents + extraDiscountCents >
        calculatePolicyDiscountCents({
          orderItems: toPromoItems(order, products),
          promotions,
          customerAutoDiscountPercent: customer?.autoDiscountPercent,
        }));
  const blocker =
    disabledReason ??
    (extraDiscountCents > baseBalanceCents ? 'El descuento es mayor al saldo.' : null) ??
    (needsPin && !pin.trim() ? 'El descuento necesita el PIN de un gerente.' : null) ??
    (balanceCents > 0 &&
    !customer &&
    !order.customer?.name &&
    (mode === 'cta_cliente' || (mode === 'mixto' && rows.some((r) => r.method === 'cta_cliente')))
      ? 'Elige abajo el cliente al que se le carga la cuenta.'
      : null) ??
    checkoutBlocker(draft);

  const setDiscount = (cents: number, label: string) => {
    setDiscountMxn(cents > 0 ? centsToInput(cents) : '');
    setDiscountLabel(cents > 0 ? label : '');
    setPin('');
    setCoupon(null);
    setCouponError(null);
    clearPart();
  };
  /** El cupón sustituye a cualquier otro descuento: no se acumulan */
  const applyCoupon = (next: CouponCheck | null) => {
    const extra = (next?.discountCents ?? 0) - currentDiscountCents;
    if (next && extra <= 0) {
      setCouponError(
        'La cuenta ya tiene un descuento igual o mayor. Los descuentos no se acumulan.',
      );
      return;
    }
    setDiscount(next ? extra : 0, next?.label ?? '');
    setCoupon(next);
  };
  const clearPart = () => {
    setPartMxn(null);
    setPartItemIds([]);
    setPeople(1);
    setRows([]);
    setMode((prev) => (prev === 'mixto' ? 'efectivo' : prev));
  };
  /** Un importe distinto obliga a repartir de nuevo el pago mixto */
  const setPart = (cents: number) => {
    setPartMxn(centsToInput(cents));
    setRows([]);
    setMode((prev) => (prev === 'mixto' ? 'efectivo' : prev));
  };

  const chooseMode = (next: PayMode) => {
    setMode(next);
    if (next === 'mixto' && rows.length === 0) {
      const half = Math.floor(chargeCents / 2);
      setRows([
        { id: 'r1', method: 'efectivo', amountMxn: centsToInput(half), reference: '' },
        {
          id: 'r2',
          method: 'tarjeta_debito',
          amountMxn: centsToInput(chargeCents - half),
          reference: '',
        },
      ]);
      setTipRowId('r1');
    }
  };
  const patchRow = (id: string, patch: Partial<SplitDraftRow>) =>
    setRows((prev) => {
      const next = prev.map((r) => (r.id === id ? { ...r, ...patch } : r));
      // Con dos métodos, al escribir uno se completa el otro
      if (patch.amountMxn === undefined || next.length !== 2) return next;
      const rest = Math.max(0, chargeCents - pesosToCents(patch.amountMxn));
      return next.map((r) => (r.id === id ? r : { ...r, amountMxn: centsToInput(rest) }));
    });

  const applyCustomerDiscount = (percent: number, replaced = extraDiscountCents) => {
    const cents = Math.round((baseBalanceCents * percent) / 100);
    if (cents > replaced) setDiscount(cents, `Cliente ${percent}%`);
  };
  const chooseCustomer = (id: string, percent: number) => {
    setChosenId(id);
    // El cupón se revisó con el cliente anterior
    if (coupon) setDiscount(0, '');
    applyCustomerDiscount(percent, coupon ? 0 : extraDiscountCents);
  };

  const title = `${ORDER_CHANNEL_LABELS[order.channel]}${order.tableNumber ? ` ${order.tableNumber}` : ''}`;
  const points =
    customer && loyaltyConfig?.enabled && loyaltyConfig.pesosPerPoint > 0
      ? Math.floor(chargeCents / (loyaltyConfig.pesosPerPoint * 100))
      : 0;

  return (
    <form
      aria-label={`Cobrar ${title}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (blocker || submitting) return;
        onSubmit({
          payments: buildPayments(draft),
          extraDiscountCents,
          discountReason: discountLabel || null,
          couponCode: coupon?.code,
          couponLineId: coupon?.lineId,
          // Vacío = se quitó a propósito: no usar el del pedido
          customerId: customerId || (chosenId === null ? null : ''),
          managerPin: needsPin ? pin.trim() : undefined,
        });
      }}
      className="rounded-xl border border-[#DFE5E8] bg-white"
    >
      <div className="space-y-5 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-[#162A32]">{title}</h2>
            <p className="text-sm text-[#48606A]">
              {order.folio} · {order.customer?.name ?? order.waiterName}
            </p>
          </div>
          <div className="text-right">
            <div className="text-sm text-[#48606A]">Por cobrar</div>
            <div className="text-3xl font-bold leading-tight tabular-nums text-[#162A32]">
              {formatMxn(balanceCents)}
            </div>
          </div>
        </div>

        {unsent > 0 && (
          <p className="rounded-lg bg-[#FFF5E0] px-3 py-2 text-sm text-[#8C4300]">
            {unsent === 1
              ? 'Hay 1 producto sin enviar a cocina.'
              : `Hay ${unsent} productos sin enviar a cocina.`}
          </p>
        )}

        {missingGifts.length > 0 && (
          <p className="rounded-lg bg-[#FFF5E0] px-3 py-2 text-sm text-[#8C4300]">
            Falta el regalo de {missingGifts.join('; ')}. Agrégalo al pedido antes de cobrar para que
            salga gratis.
          </p>
        )}

        <details open={items.length <= 5} className="group">
          <summary className="flex min-h-[36px] cursor-pointer list-none items-center justify-between text-sm font-semibold text-[#162A32] [&::-webkit-details-marker]:hidden">
            <span>Consumo</span>
            <ChevronDown
              className="h-4 w-4 text-[#48606A] transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <ul className="space-y-1 text-sm">
            {items.map((item) => (
              <li key={item.id} className="flex justify-between gap-3">
                <span className="min-w-0 text-[#162A32]">
                  {item.quantity} {item.name}
                  {item.note && <span className="text-[#48606A]"> · {item.note}</span>}
                </span>
                <span className="tabular-nums">
                  {formatMxn(item.unitPriceCents * item.quantity)}
                </span>
              </li>
            ))}
          </ul>
        </details>

        {currentDiscountCents + extraDiscountCents + paidBeforeCents + deliveryFeeCents > 0 && (
          <dl className="space-y-1 border-t border-[#DFE5E8] pt-3 text-sm tabular-nums">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{formatMxn(calculatePersistedOrderSubtotalCents(order.items))}</dd>
            </div>
            {deliveryFeeCents > 0 && (
              <div className="flex justify-between">
                <dt>Envío</dt>
                <dd>{formatMxn(deliveryFeeCents)}</dd>
              </div>
            )}
            {currentDiscountCents > 0 && (
              <div className="flex justify-between text-[#0B6640]">
                <dt>{order.appliedBenefit?.label ?? 'Descuento'}</dt>
                <dd>−{formatMxn(currentDiscountCents)}</dd>
              </div>
            )}
            {extraDiscountCents > 0 && (
              <div className="flex items-center justify-between text-[#0B6640]">
                <dt>
                  {discountLabel || 'Descuento en caja'}{' '}
                  <button
                    type="button"
                    onClick={() => setDiscount(0, '')}
                    className="min-h-[32px] px-1 text-[#48606A] underline"
                  >
                    Quitar
                  </button>
                </dt>
                <dd>−{formatMxn(extraDiscountCents)}</dd>
              </div>
            )}
            {paidBeforeCents > 0 && (
              <div className="flex items-center justify-between">
                <dt>
                  Ya pagado{' '}
                  <button
                    type="button"
                    onClick={onOpenTicket}
                    className="min-h-[32px] px-1 text-[#48606A] underline"
                  >
                    Ver ticket
                  </button>
                </dt>
                <dd>−{formatMxn(paidBeforeCents)}</dd>
              </div>
            )}
          </dl>
        )}

        {balanceCents > 0 && (
          <>
            {partMxn !== null && (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-[#EAF2FF] px-3 py-2 text-sm text-[#134B9A]">
                <span>
                  Cobrarás solo <strong className="tabular-nums">{formatMxn(chargeCents)}</strong>.
                  Quedarán {formatMxn(Math.max(0, balanceCents - chargeCents))}.
                </span>
                <button
                  type="button"
                  onClick={clearPart}
                  className="min-h-[36px] shrink-0 font-semibold underline"
                >
                  Cobrar todo
                </button>
              </div>
            )}

            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-[#162A32]">¿Cómo paga?</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PAY_MODES.map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={mode === key}
                    onClick={() => chooseMode(key)}
                    className={`flex min-h-[56px] items-center justify-center gap-2 rounded-lg border px-2 text-sm font-semibold ${
                      mode === key
                        ? 'border-[#103D40] bg-[#103D40] text-white'
                        : 'border-[#C3CDD2] bg-white text-[#162A32] hover:border-[#103D40]'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-[#162A32]">Propina</legend>
              <div className="flex flex-wrap items-center gap-2">
                {[0, 10, 15].map((percent) => (
                  <Chip
                    key={percent}
                    active={tipPercent === percent}
                    onClick={() => setTipPercent(percent)}
                  >
                    {percent === 0
                      ? 'Sin propina'
                      : `${percent}% · ${formatMxn(Math.round((chargeCents * percent) / 100))}`}
                  </Chip>
                ))}
                <Chip active={tipPercent === 'otra'} onClick={() => setTipPercent('otra')}>
                  Otra
                </Chip>
                {tipPercent === 'otra' && (
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    autoFocus
                    aria-label="Propina en pesos"
                    placeholder="$0.00"
                    value={tipMxn}
                    onChange={(e) => setTipMxn(e.target.value)}
                    className={`${INPUT} !w-28 text-right tabular-nums`}
                  />
                )}
              </div>
            </fieldset>

            {mode === 'efectivo' && (
              <div className="space-y-2">
                <label
                  htmlFor="checkout-received"
                  className="block text-sm font-semibold text-[#162A32]"
                >
                  ¿Con cuánto paga?
                </label>
                <div className="flex flex-wrap gap-2">
                  <Chip active={!receivedMxn.trim()} onClick={() => setReceivedMxn('')}>
                    Exacto
                  </Chip>
                  {suggestCashAmounts(dueCents).map((cents) => (
                    <Chip
                      key={cents}
                      active={pesosToCents(receivedMxn) === cents}
                      onClick={() => setReceivedMxn(centsToInput(cents))}
                    >
                      {formatMxn(cents).replace(/\.00$/, '')}
                    </Chip>
                  ))}
                  <input
                    id="checkout-received"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    placeholder="Otro importe"
                    value={receivedMxn}
                    onChange={(e) => setReceivedMxn(e.target.value)}
                    className={`${INPUT} !w-36 text-right tabular-nums`}
                  />
                </div>
                {change > 0 && (
                  <div className="flex items-baseline justify-between rounded-lg bg-[#E8F7F0] px-3 py-2 text-[#0B6640]">
                    <span className="text-sm font-semibold">Cambio</span>
                    <span className="text-2xl font-bold tabular-nums">{formatMxn(change)}</span>
                  </div>
                )}
              </div>
            )}

            {mode === 'cta_cliente' && (
              <p className="rounded-lg bg-[#FFF5E0] px-3 py-2 text-sm text-[#8C4300]">
                Queda por cobrar en Finanzas a nombre de{' '}
                {customer?.name ?? order.customer?.name ?? 'el cliente que elijas abajo'}.
              </p>
            )}

            {mode !== 'efectivo' && mode !== 'mixto' && mode !== 'cta_cliente' && (
              <div>
                <label
                  htmlFor="checkout-reference"
                  className="mb-1 block text-sm font-semibold text-[#162A32]"
                >
                  {isCardMethod(mode)
                    ? 'Folio de la terminal (opcional)'
                    : 'Folio o referencia (opcional)'}
                </label>
                <input
                  id="checkout-reference"
                  type="text"
                  autoComplete="off"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  className={INPUT}
                />
                {isCardMethod(mode) && (
                  <p className="mt-1 text-sm text-[#48606A]">
                    Cobra primero {formatMxn(dueCents)} en la terminal. Aquí solo se registra.
                  </p>
                )}
              </div>
            )}

            {mode === 'mixto' && (
              <div className="space-y-3">
                {rows.map((row, idx) => (
                  <div key={row.id} className="grid grid-cols-[1fr_8rem_auto] gap-2">
                    <select
                      aria-label={`Método ${idx + 1}`}
                      value={row.method}
                      onChange={(e) =>
                        patchRow(row.id, { method: e.target.value as PaymentMethod })
                      }
                      className={INPUT}
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {PAYMENT_METHOD_LABELS[m]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      aria-label={`Importe ${idx + 1}`}
                      value={row.amountMxn}
                      onChange={(e) => patchRow(row.id, { amountMxn: e.target.value })}
                      className={`${INPUT} text-right tabular-nums`}
                    />
                    <button
                      type="button"
                      aria-label={`Quitar método ${idx + 1}`}
                      disabled={rows.length <= 2}
                      onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                      className="flex h-11 w-11 items-center justify-center rounded-lg text-[#9B1C1C] disabled:invisible"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {row.method !== 'efectivo' && (
                      <input
                        type="text"
                        autoComplete="off"
                        aria-label={`Folio o referencia ${idx + 1}`}
                        placeholder="Folio o referencia (opcional)"
                        value={row.reference}
                        onChange={(e) => patchRow(row.id, { reference: e.target.value })}
                        className={`${INPUT} col-span-2`}
                      />
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const used = rows.reduce((sum, r) => sum + pesosToCents(r.amountMxn), 0);
                      setRows((prev) => [
                        ...prev,
                        {
                          id: `r${Date.now()}`,
                          method: 'transferencia',
                          amountMxn: centsToInput(Math.max(0, chargeCents - used)),
                          reference: '',
                        },
                      ]);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#103D40] underline"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Agregar método
                  </button>
                  {tipCents > 0 && (
                    <label className="flex items-center gap-2 text-sm">
                      Propina en
                      <select
                        value={rows.some((r) => r.id === tipRowId) ? (tipRowId ?? '') : rows[0]?.id}
                        onChange={(e) => setTipRowId(e.target.value)}
                        className={`${INPUT} !w-auto`}
                      >
                        {rows.map((r, idx) => (
                          <option key={r.id} value={r.id}>
                            {idx + 1}. {PAYMENT_METHOD_LABELS[r.method]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        <div className="space-y-2">
          <MemberCard
            branchId={order.branchId}
            customers={customer ? [customer, ...customers] : customers}
            linked={{ customerId }}
            onChange={(c) => {
              setCard(c);
              chooseCustomer(c?.id ?? '', c?.autoDiscountPercent ?? 0);
            }}
          />
          {customerPercent > 0 &&
            Math.round((baseBalanceCents * customerPercent) / 100) > extraDiscountCents && (
              <Chip active={false} onClick={() => applyCustomerDiscount(customerPercent, 0)}>
                Aplicar su {customerPercent}% de descuento
              </Chip>
            )}
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-[#162A32]">Cupones y premios</legend>
          <CouponBox
            order={order}
            customerId={customerId}
            applied={coupon}
            onApply={applyCoupon}
          />
          {couponError && (
            <p role="alert" className="mt-2 text-sm font-semibold text-[#9B1C1C]">
              {couponError}
            </p>
          )}
        </fieldset>

        {/* Enter en estos campos no debe cobrar la cuenta */}
        <div
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
          }}
          className="border-b border-[#DFE5E8]"
        >
          <Option
            title="Descuento o promoción"
            value={extraDiscountCents > 0 ? `−${formatMxn(extraDiscountCents)}` : null}
          >
            {activePromos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {activePromos.map(({ promo, cents }) => {
                  const active =
                    !coupon && extraDiscountCents > 0 && discountLabel === promo.label;
                  return (
                    <Chip
                      key={promo.id}
                      active={active}
                      onClick={() =>
                        setDiscount(active ? 0 : Math.min(cents, baseBalanceCents), promo.label)
                      }
                    >
                      {promo.label} · −{formatMxn(cents)}
                      {!canDiscount && promotionRequiresManager(promo) && ' · PIN de gerente'}
                    </Chip>
                  );
                })}
              </div>
            )}
            {discountReasons.length > 0 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Motivo del descuento">
                {discountReasons.map((reason) => {
                  const active = discountLabel === reason.name;
                  const cents =
                    reason.type === 'porcentaje'
                      ? Math.round((baseBalanceCents * reason.value) / 100)
                      : reason.value;
                  return (
                    <Chip
                      key={reason.id}
                      active={active}
                      onClick={() => {
                        if (reason.type === 'libre') setDiscountLabel(active ? '' : reason.name);
                        else setDiscount(active ? 0 : Math.min(cents, baseBalanceCents), reason.name);
                      }}
                    >
                      {reason.name}
                      {reason.type === 'porcentaje' && ` · ${reason.value}%`}
                      {reason.type === 'monto' && ` · −${formatMxn(reason.value)}`}
                    </Chip>
                  );
                })}
              </div>
            )}
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Importe del descuento
                {!canDiscount && <span className="text-[#48606A]"> (pide PIN de gerente)</span>}
              </span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="$0.00"
                value={discountMxn}
                onChange={(e) => {
                  setDiscountMxn(e.target.value);
                  setCoupon(null);
                  // El motivo libre se conserva al escribir su importe
                  if (!discountReasons.some((r) => r.type === 'libre' && r.name === discountLabel)) {
                    setDiscountLabel('');
                  }
                  clearPart();
                }}
                className={`${INPUT} !w-32 text-right tabular-nums`}
              />
            </label>
          </Option>

          <Option
            title="Elegir cliente de la lista"
            value={customer ? `${customer.name}${points > 0 ? ` · +${points} pts` : ''}` : null}
          >
            <select
              aria-label="Cliente"
              value={customerId}
              onChange={(e) => 
                chooseCustomer(
                  e.target.value,
                  customers.find((c) => c.id === e.target.value)?.autoDiscountPercent ?? 0,
                )
              }
              className={INPUT}
            >
              <option value="">Sin cliente</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.pointsBalance} pts
                  {(c.autoDiscountPercent ?? 0) > 0 ? ` · ${c.autoDiscountPercent}% desc.` : ''}
                </option>
              ))}
            </select>
          </Option>

          {balanceCents > 0 && (
            <Option
              title="Cobrar solo una parte"
              value={partMxn !== null ? formatMxn(chargeCents) : null}
            >
              <div className="flex items-center justify-between gap-3 text-sm">
                <span>Dividir en partes iguales</span>
                <select
                  aria-label="Número de personas"
                  value={people}
                  onChange={(e) => {
                    const count = Number(e.target.value);
                    if (count === 1) return clearPart();
                    setPart(splitAmountEvenlyCents(balanceCents, count)[0]?.amountCents ?? 0);
                    setPartItemIds([]);
                    setPeople(count);
                  }}
                  className={`${INPUT} !w-36`}
                >
                  <option value={1}>No dividir</option>
                  {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
                    <option key={n} value={n}>
                      {n} personas
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center justify-between gap-3 text-sm">
                <span>Otro importe</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="$0.00"
                  value={partMxn ?? ''}
                  onChange={(e) => {
                    if (!e.target.value) return clearPart();
                    setPart(0);
                    setPartMxn(e.target.value);
                    setPartItemIds([]);
                    setPeople(1);
                  }}
                  className={`${INPUT} !w-36 text-right tabular-nums`}
                />
              </label>
              <div>
                <p className="mb-1 text-sm">O elige los platillos que paga</p>
                {items.map((item) => (
                  <label
                    key={item.id}
                    className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 text-sm"
                  >
                    <span className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={partItemIds.includes(item.id)}
                        onChange={() => {
                          const next = partItemIds.includes(item.id)
                            ? partItemIds.filter((id) => id !== item.id)
                            : [...partItemIds, item.id];
                          if (next.length === 0) return clearPart();
                          setPart(
                            itemsShareCents(
                              order.items,
                              next,
                              balanceCents + paidBeforeCents,
                              balanceCents,
                            ),
                          );
                          setPartItemIds(next);
                          setPeople(1);
                        }}
                        className="h-5 w-5 accent-[#103D40]"
                      />
                      {item.quantity} {item.name}
                    </span>
                    <span className="tabular-nums">
                      {formatMxn(item.unitPriceCents * item.quantity)}
                    </span>
                  </label>
                ))}
              </div>
            </Option>
          )}
        </div>

        {needsPin && (
          <label className="flex items-center justify-between gap-3 rounded-lg bg-[#FFF5E0] p-3 text-sm font-semibold text-[#8C4300]">
            <span>PIN del gerente para el descuento</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className={`${INPUT} !w-28 text-center`}
            />
          </label>
        )}
      </div>

      <div className="sticky bottom-0 space-y-2 rounded-b-xl border-t border-[#DFE5E8] bg-white p-4 sm:px-5">
        {error && (
          <p role="alert" className="text-sm font-semibold text-[#9B1C1C]">
            {error}
          </p>
        )}
        {tipCents > 0 && (
          <p className="text-sm tabular-nums text-[#48606A]">
            Cuenta {formatMxn(chargeCents)} + propina {formatMxn(tipCents)}
          </p>
        )}
        <button
          type="submit"
          disabled={submitting || !!blocker}
          className="inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] px-4 text-lg font-bold tabular-nums text-white hover:bg-[#9F350A] disabled:bg-[#DFE5E8] disabled:text-[#48606A]"
        >
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          {submitting
            ? 'Registrando…'
            : balanceCents === 0
              ? 'Cerrar cuenta sin cobro'
              : `Cobrar ${formatMxn(dueCents)}`}
        </button>
        {blocker && <p className="text-center text-sm text-[#48606A]">{blocker}</p>}
      </div>
    </form>
  );
}
