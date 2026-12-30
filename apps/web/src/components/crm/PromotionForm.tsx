'use client';

import { useState } from 'react';
import {
  formatMxn,
  isGiftChoice,
  isGiftItem,
  promotionRequiresManager,
  type CatalogCategory,
  type CatalogProduct,
  type DemoPromotion,
  type PromotionScheduleMode,
  type PromotionScope,
} from '@mesa-norte/contracts';
import { DateInputMx } from '@/components/common/DateInputMx';
import { describeScope, lowestGiftProfit } from '@/lib/promotion-scope';
import {
  CategoryScopeList,
  PromotionScopePicker,
  scopeModeOf,
  type ScopeMode,
} from './PromotionScopePicker';

const WEEKDAY_LABELS = [
  { day: 1, short: 'L', name: 'Lunes' },
  { day: 2, short: 'M', name: 'Martes' },
  { day: 3, short: 'X', name: 'Miércoles' },
  { day: 4, short: 'J', name: 'Jueves' },
  { day: 5, short: 'V', name: 'Viernes' },
  { day: 6, short: 'S', name: 'Sábado' },
  { day: 0, short: 'D', name: 'Domingo' },
] as const;

type Mode = 'percent' | 'fixed' | '2x1' | '3x2' | 'nxm' | 'regalo';

function modeOf(promo: DemoPromotion | null): Mode {
  if (promo?.gift) return 'regalo';
  if (promo?.buyQty === 2 && promo.payQty === 1) return '2x1';
  if (promo?.buyQty === 3 && promo.payQty === 2) return '3x2';
  if (promo?.buyQty && promo.payQty) return 'nxm';
  return typeof promo?.fixedCents === 'number' ? 'fixed' : 'percent';
}

const INPUT = 'h-11 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-sm';

/** Alta y edición de una promoción; se monta con `key` para empezar limpia */
export function PromotionForm({
  promo,
  categories,
  products,
  costOf,
  busy,
  onSave,
  onCancel,
  onError,
}: {
  promo: DemoPromotion | null;
  categories: readonly CatalogCategory[];
  products: readonly CatalogProduct[];
  costOf: (product: CatalogProduct) => number | null;
  busy: boolean;
  onSave: (promo: DemoPromotion) => void;
  onCancel: () => void;
  onError: (message: string) => void;
}) {
  const [label, setLabel] = useState(promo?.label ?? '');
  const [description, setDescription] = useState(promo?.description ?? '');
  const [mode, setMode] = useState<Mode>(() => modeOf(promo));
  const [value, setValue] = useState(
    String(promo?.percent ?? (promo?.fixedCents ? promo.fixedCents / 100 : 15)),
  );
  const [buyQty, setBuyQty] = useState(String(promo?.buyQty ?? 3));
  const [payQty, setPayQty] = useState(String(promo?.payQty ?? 2));
  const [giftId, setGiftId] = useState(promo?.gift?.productId ?? '');
  const [giftByCategory, setGiftByCategory] = useState(
    Boolean(promo?.gift && isGiftChoice(promo.gift)),
  );
  const [giftScope, setGiftScope] = useState<Required<PromotionScope>>({
    applicableCategories: promo?.gift?.categories ?? [],
    applicableSubcategories: promo?.gift?.subcategories ?? [],
    applicableProductIds: [],
  });
  const [giftBuyQty, setGiftBuyQty] = useState(String(promo?.gift?.buyQty ?? 1));
  const [schedule, setSchedule] = useState<PromotionScheduleMode>(promo?.scheduleMode ?? 'always');
  const [days, setDays] = useState<number[]>(promo?.daysOfWeek ?? []);
  const [repeatWeekly, setRepeatWeekly] = useState(promo?.repeatWeekly ?? true);
  const [startDate, setStartDate] = useState(promo?.startDate ?? '');
  const [endDate, setEndDate] = useState(promo?.endDate ?? '');
  const [autoApply, setAutoApply] = useState(promo?.autoApply ?? true);
  const [requiresManager, setRequiresManager] = useState(promo ? promotionRequiresManager(promo) : false);
  const [online, setOnline] = useState(promo ? promo.onlineStore === true : true);
  const [scopeMode, setScopeMode] = useState<ScopeMode>(() => scopeModeOf(promo));
  const [scopeValue, setScopeValue] = useState<Required<PromotionScope>>({
    applicableCategories: promo?.applicableCategories ?? [],
    applicableSubcategories: promo?.applicableSubcategories ?? [],
    applicableProductIds: promo?.applicableProductIds ?? [],
  });

  const scope: Required<PromotionScope> = {
    applicableCategories: scopeMode === 'categoria' ? scopeValue.applicableCategories : [],
    applicableSubcategories: scopeMode === 'categoria' ? scopeValue.applicableSubcategories : [],
    applicableProductIds: scopeMode === 'productos' ? scopeValue.applicableProductIds : [],
  };
  const scopeText = describeScope(scope, categories, products);
  const giftTarget = giftByCategory
    ? {
        productId: '',
        categories: giftScope.applicableCategories,
        subcategories: giftScope.applicableSubcategories,
      }
    : { productId: giftId };
  const giftReady = giftByCategory ? isGiftChoice(giftTarget) : Boolean(giftId);
  const gifts = giftReady
    ? products.filter((p) => isGiftItem(giftTarget, { ...p, productId: p.id }))
    : [];
  const giftName = giftByCategory
    ? `un producto de ${describeScope(giftScope, categories, products) ?? ''}`
    : (gifts[0]?.name ?? '');
  const pieces = Math.min(50, Math.max(1, Math.floor(Number(giftBuyQty)) || 1));

  const benefit = (): Partial<DemoPromotion> | string => {
    if (mode === 'regalo') {
      if (!giftReady) {
        return giftByCategory
          ? 'Elige la categoría o subcategoría que se regala.'
          : 'Elige el producto que se regala.';
      }
      if (gifts.length === 0) return 'No hay productos que se puedan regalar en lo que elegiste.';
      return {
        gift: { ...giftTarget, buyQty: pieces },
        description: `En la compra de ${pieces > 1 ? `${pieces} de ` : ''}${scopeText ?? 'cualquier producto'}, gratis ${giftName}.`,
      };
    }
    if (mode === 'percent' || mode === 'fixed') {
      const num = Number.parseFloat(value) || 0;
      if (num <= 0) return 'Captura un valor mayor a 0.';
      return mode === 'percent'
        ? { percent: Math.min(100, Math.round(num)), description: `${num}% de descuento.` }
        : { fixedCents: Math.round(num * 100), description: `$${num.toFixed(2)} MXN de descuento.` };
    }
    const buy = mode === '2x1' ? 2 : mode === '3x2' ? 3 : Math.max(2, Math.floor(Number(buyQty)) || 3);
    const pay =
      mode === '2x1' ? 1 : mode === '3x2' ? 2 : Math.min(buy - 1, Math.max(1, Math.floor(Number(payQty)) || 1));
    return {
      buyQty: buy,
      payQty: pay,
      description: `Lleva ${buy} y paga ${pay} (el más barato gratis en cada grupo).`,
    };
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return onError('Captura el nombre de la promoción.');
    if (scopeMode === 'categoria' && !scopeText) return onError('Elige al menos una categoría o subcategoría.');
    if (scopeMode === 'productos' && !scopeText) return onError('Elige al menos un producto que participe.');
    if (schedule === 'weekly' && days.length === 0) return onError('Elige al menos un día de la semana.');
    const result = benefit();
    if (typeof result === 'string') return onError(result);
    onSave({
      id: promo?.id ?? `promo-${Date.now().toString(36)}`,
      label: label.trim(),
      ...result,
      description: description.trim() || result.description!,
      scheduleMode: schedule,
      daysOfWeek: schedule === 'weekly' ? days : undefined,
      repeatWeekly: schedule === 'weekly' ? repeatWeekly : undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      autoApply: autoApply && !requiresManager,
      requiresManager,
      onlineStore: online && !requiresManager,
      ...scope,
    });
  };

  const check = 'flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-semibold text-[#103D40]';

  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg bg-[#F6F7F9] p-3">
      <input
        aria-label="Nombre de la promoción"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder="Ej. Martes de ramen con regalo"
        className={INPUT}
        required
      />
      <input
        aria-label="Descripción"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Descripción corta (opcional)"
        className={INPUT}
      />
      <div className={`grid gap-2 ${mode === 'regalo' ? '' : 'sm:grid-cols-2'}`}>
        <select
          aria-label="Tipo de promoción"
          value={mode}
          onChange={(e) => setMode(e.target.value as Mode)}
          className={INPUT}
        >
          <option value="percent">Porcentaje (%)</option>
          <option value="fixed">Monto fijo ($ MXN)</option>
          <option value="2x1">2x1 (Lleva 2, paga 1)</option>
          <option value="3x2">3x2 (Lleva 3, paga 2)</option>
          <option value="nxm">Personalizado (N x M)</option>
          <option value="regalo">Producto gratis (regalo)</option>
        </select>
        {(mode === 'percent' || mode === 'fixed') && (
          <input
            type="number"
            step="0.01"
            min="0.01"
            aria-label={mode === 'percent' ? 'Porcentaje' : 'Monto en pesos'}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={INPUT}
          />
        )}
        {mode === 'nxm' && (
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="number"
              min="2"
              aria-label="Cantidad que lleva"
              value={buyQty}
              onChange={(e) => setBuyQty(e.target.value)}
              className={INPUT}
            />
            <input
              type="number"
              min="1"
              aria-label="Cantidad que paga"
              value={payQty}
              onChange={(e) => setPayQty(e.target.value)}
              className={INPUT}
            />
          </div>
        )}
        {(mode === '2x1' || mode === '3x2') && (
          <p className="flex min-h-[44px] items-center rounded-lg bg-orange-50 px-3 text-xs font-bold text-[#BD400D]">
            {mode} · El más barato gratis
          </p>
        )}
      </div>

      <div className="space-y-3 rounded-lg border border-[#DFE5E8] bg-white p-3">
        <PromotionScopePicker
          title={mode === 'regalo' ? '¿Qué tiene que comprar?' : '¿En qué productos aplica?'}
          mode={scopeMode}
          onMode={setScopeMode}
          value={scopeValue}
          onChange={setScopeValue}
          categories={categories}
          products={products}
        />
        {mode === 'regalo' && (
          <div className="space-y-3 border-t border-[#EDF1F3] pt-3">
            <label className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#103D40]">
              Piezas que debe comprar por cada regalo
              <input
                type="number"
                min="1"
                max="50"
                value={giftBuyQty}
                onChange={(e) => setGiftBuyQty(e.target.value)}
                className="h-11 w-20 rounded-lg border border-[#DFE5E8] px-2.5 text-sm font-normal"
              />
            </label>
            <div className="space-y-2">
              <p className="text-xs font-bold text-[#103D40]">¿Qué se regala?</p>
              <div role="group" aria-label="¿Qué se regala?" className="flex flex-wrap gap-1.5">
                {[
                  [false, 'Un producto'],
                  [true, 'Cualquiera de una categoría'],
                ].map(([byCategory, text]) => (
                  <button
                    key={String(text)}
                    type="button"
                    aria-pressed={giftByCategory === byCategory}
                    onClick={() => setGiftByCategory(byCategory === true)}
                    className={`min-h-[40px] rounded-lg px-3 text-xs font-bold ${
                      giftByCategory === byCategory
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-white text-[#48606A] hover:bg-[#F6F7F9]'
                    }`}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
            {giftByCategory ? (
              <>
                <CategoryScopeList
                  value={giftScope}
                  onChange={setGiftScope}
                  categories={categories}
                  products={products}
                />
                <p className="text-xs text-[#48606A]">
                  El cliente elige cuál. Si en la cuenta hay varios, sale gratis el más barato.
                </p>
              </>
            ) : (
              <select
                aria-label="Producto que se regala"
                value={giftId}
                onChange={(e) => setGiftId(e.target.value)}
                className={INPUT}
              >
                <option value="">Elige un producto…</option>
                {categories.map((c) => {
                  const inside = products.filter(
                    (p) => p.categoryId === c.id && (p.allowSellAlone !== false || p.id === giftId),
                  );
                  return inside.length === 0 ? null : (
                    <optgroup key={c.id} label={c.name}>
                      {inside.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {formatMxn(p.basePriceCents)}
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            )}
            {gifts.length > 0 && (
              <GiftSummary
                gifts={gifts}
                buyQty={pieces}
                scope={scope}
                products={products}
                costOf={costOf}
              />
            )}
          </div>
        )}
      </div>

      <div className="space-y-2 rounded-lg border border-[#DFE5E8] bg-white p-3">
        <label className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#103D40]">
          ¿Cuándo aplica?
          <select
            value={schedule}
            onChange={(e) => setSchedule(e.target.value as PromotionScheduleMode)}
            className="h-11 rounded-lg border border-[#DFE5E8] bg-white px-2 font-normal"
          >
            <option value="always">Todos los días</option>
            <option value="weekly">Días de la semana</option>
            <option value="dates">Fecha específica o rango</option>
          </select>
        </label>

        {schedule === 'weekly' && (
          <>
            <div className="flex flex-wrap gap-1">
              {WEEKDAY_LABELS.map((w) => {
                const active = days.includes(w.day);
                return (
                  <button
                    key={w.day}
                    type="button"
                    aria-label={w.name}
                    aria-pressed={active}
                    onClick={() => setDays(active ? days.filter((d) => d !== w.day) : [...days, w.day])}
                    className={`h-10 w-10 rounded-lg text-xs font-bold ${
                      active
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]'
                    }`}
                  >
                    {w.short}
                  </button>
                );
              })}
            </div>
            <label className={check}>
              <input
                type="checkbox"
                checked={repeatWeekly}
                onChange={(e) => setRepeatWeekly(e.target.checked)}
              />
              Repetir todas las semanas
            </label>
          </>
        )}

        {schedule === 'dates' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="mb-0.5 text-xs text-[#48606A]">Desde</p>
              <DateInputMx value={startDate} onChange={setStartDate} />
            </div>
            <div>
              <p className="mb-0.5 text-xs text-[#48606A]">Hasta</p>
              <DateInputMx value={endDate} onChange={setEndDate} />
            </div>
          </div>
        )}

        <label className={check}>
          <input
            type="checkbox"
            checked={autoApply && !requiresManager}
            disabled={requiresManager}
            onChange={(e) => setAutoApply(e.target.checked)}
          />
          Aplicar automáticamente en Caja cuando esté vigente
        </label>
        <label className={check}>
          <input
            type="checkbox"
            checked={online && !requiresManager}
            disabled={requiresManager}
            onChange={(e) => setOnline(e.target.checked)}
          />
          Mostrar y descontar en la tienda en línea
        </label>
        <label className={check}>
          <input
            type="checkbox"
            checked={requiresManager}
            onChange={(e) => setRequiresManager(e.target.checked)}
          />
          Pedir PIN de gerente en Caja (cortesías)
        </label>
      </div>

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="min-h-[44px] flex-1 rounded-lg bg-[#BD400D] px-3 text-sm font-bold text-white"
        >
          {promo ? 'Guardar cambios' : '+ Agregar promoción'}
        </button>
        {promo && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-lg border border-[#DFE5E8] bg-white px-3 text-sm font-semibold"
          >
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

/** Lo que deja la venta después de pagar también el costo del regalo */
function GiftSummary({
  gifts,
  buyQty,
  scope,
  products,
  costOf,
}: {
  gifts: readonly CatalogProduct[];
  buyQty: number;
  scope: PromotionScope;
  products: readonly CatalogProduct[];
  costOf: (product: CatalogProduct) => number | null;
}) {
  // Con varios posibles, la cuenta se hace con el que más te cuesta
  const gift = gifts.reduce((a, b) => ((costOf(b) ?? 0) > (costOf(a) ?? 0) ? b : a));
  const several = gifts.length > 1;
  const withoutCost = gifts.filter((p) => costOf(p) === null).length;
  const withoutStock = gifts.filter((p) => !p.trackStock && !p.isCombo);
  const profit = lowestGiftProfit(scope, gift, buyQty, products, costOf);
  return (
    <div className="space-y-2 rounded-lg bg-[#F6F7F9] p-3 text-xs">
      {profit ? (
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm tabular-nums">
          <dt>
            {buyQty > 1 && `${buyQty} × `}
            {profit.product.name}
          </dt>
          <dd className="text-right">{formatMxn(profit.priceCents)}</dd>
          <dt className="text-[#48606A]">Su costo</dt>
          <dd className="text-right text-[#48606A]">−{formatMxn(profit.costCents)}</dd>
          <dt className="text-[#48606A]">
            Costo del regalo{several && ` más caro (${gift.name})`}
          </dt>
          <dd className="text-right text-[#48606A]">−{formatMxn(profit.giftCostCents)}</dd>
          <dt className="font-bold">Te queda, como mínimo</dt>
          <dd
            className={`text-right font-bold ${profit.profitCents < 0 ? 'text-[#9B1C1C]' : 'text-[#0B6640]'}`}
          >
            {formatMxn(profit.profitCents)}
          </dd>
        </dl>
      ) : (
        <p className="font-semibold text-[#8C4300]">
          Captura el costo o la receta de {several ? 'lo que se regala' : gift.name} y de lo que participa para ver cuánto te queda.
        </p>
      )}
      {profit && withoutCost > 0 && (
        <p className="font-semibold text-[#8C4300]">
          Hay {withoutCost} producto(s) de regalo sin costo capturado; no entran en esta cuenta.
        </p>
      )}
      <p className="text-[#48606A]">
        No necesitas darlo de alta en cero: {several ? 'el producto elegido' : gift.name} se agrega a la cuenta y sale gratis. Su costo
        se suma al de esa venta, no lo registres como gasto.
      </p>
      {withoutStock.length > 0 && (
        <p className="font-semibold text-[#8C4300]">
          {withoutStock.length === 1
            ? `${withoutStock[0]!.name} no controla stock.`
            : `${withoutStock.length} productos de regalo no controlan stock.`}{' '}
          Activa «Controlar stock» en su ficha para descontar sus ingredientes.
        </p>
      )}
    </div>
  );
}
