'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  formatBaseQuantity,
  formatMxn,
  getIngredientAvailableBaseQty,
  type CatalogProduct,
  type InventoryIngredient,
  type OnlineVisibility,
  type PrepAreaConfig,
  type ProductRecipe,
  type SupplierRecord,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { parseMoney, todayIso } from '@/lib/suite';
import { BUTTON, DateField, Field, INPUT, MoneyInput, Notice, Toggle } from '@/components/suite/kit';

export interface SaleValues {
  available: boolean;
  prepAreaId: string;
  allowSellAlone: boolean;
  onlineVisibility: OnlineVisibility;
  supplierId: string;
  trackStock: boolean;
  sellWithoutStock: boolean;
  onHand: string;
  min: string;
  /** De dónde salen las piezas que se agregan: ya estaban, o se compraron y son un gasto */
  origin: 'conteo' | 'compra';
  unitCost: string;
  payment: 'contado' | 'credito';
  dueDate: string;
  purchaseKey: string;
}

export function saleValuesOf(
  product: CatalogProduct | null,
  own: InventoryIngredient | null = null,
): SaleValues {
  return {
    available: product?.available ?? true,
    prepAreaId: product?.prepAreaId ?? '',
    allowSellAlone: product?.allowSellAlone ?? true,
    onlineVisibility: product?.onlineVisibility ?? 'by_category',
    supplierId: product?.supplierId ?? '',
    trackStock: product?.trackStock ?? false,
    sellWithoutStock: product?.sellWithoutStock ?? false,
    onHand: own ? String(own.onHandBaseQty) : '',
    min: own ? String(own.minStockBaseQty) : '',
    origin: 'conteo',
    unitCost: '',
    payment: 'contado',
    dueDate: '',
    purchaseKey: '',
  };
}

export const salePayload = (v: SaleValues): Partial<CatalogProduct> => ({
  available: v.available,
  prepAreaId: v.prepAreaId || null,
  allowSellAlone: v.allowSellAlone,
  onlineVisibility: v.onlineVisibility,
  supplierId: v.supplierId || null,
  trackStock: v.trackStock,
  sellWithoutStock: v.sellWithoutStock,
});

export type StockInput = Parameters<typeof apiClient.setProductStock>[2];

/** Piezas que se suman a las que ya había */
export const addedPieces = (values: SaleValues, before: number) =>
  Math.max(0, (Number(values.onHand) || 0) - before);

/** Lo que cambió de la existencia; una cifra sin tocar no pisa lo vendido mientras se editaba */
export function stockInput(values: SaleValues, before: SaleValues | null): StockInput | null {
  if (!values.trackStock) return null;
  const changed = (key: 'onHand' | 'min') =>
    values[key].trim() !== '' && values[key] !== before?.[key] ? Number(values[key]) : undefined;
  // Sin existencia registrada empieza en cero: vacía dejaría vender sin límite
  const empty = !before?.onHand && values.onHand.trim() === '';
  const onHand = empty ? 0 : changed('onHand');
  const min = changed('min');
  const quantity = addedPieces(values, Number(before?.onHand) || 0);
  if (values.origin === 'compra' && quantity > 0) {
    return {
      min,
      purchase: {
        quantity,
        unitCostCents: parseMoney(values.unitCost) ?? 0,
        supplierId: values.supplierId,
        paymentMode: values.payment,
        ...(values.payment === 'credito' ? { dueDate: values.dueDate } : {}),
        idempotencyKey: values.purchaseKey,
      },
    };
  }
  return onHand === undefined && min === undefined ? null : { onHand, min };
}

/** El producto descuenta insumos de una receta y no piezas propias */
export const usesInputs = (
  recipe: ProductRecipe | null,
  ingredients: readonly InventoryIngredient[],
  productId: string,
) =>
  (recipe?.lines ?? []).some((line) => {
    const source = ingredients.find((i) => i.id === line.refId);
    return line.kind === 'subrecipe' || (source !== undefined && source.productId !== productId);
  });

const AREA_KINDS: Array<[PrepAreaConfig['kind'], string]> = [
  ['cocina', 'Cocina'],
  ['barra', 'Barra o bebidas'],
  ['postres', 'Postres'],
  ['otro', 'Otra'],
];

interface FieldsProps {
  values: SaleValues;
  onChange: (change: Partial<SaleValues>) => void;
}

export function SaleFields({
  values,
  onChange,
  branchId,
  prepAreas,
  onAreaCreated,
  withArea = true,
}: FieldsProps & {
  branchId: string;
  prepAreas: readonly PrepAreaConfig[];
  onAreaCreated: () => Promise<void>;
  /** false en combos: cada producto sale en su propia área */
  withArea?: boolean;
}) {
  const [draft, setDraft] = useState<{ name: string; kind: PrepAreaConfig['kind'] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createArea = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { prepArea } = await apiClient.createPrepArea(branchId, draft);
      await onAreaCreated();
      onChange({ prepAreaId: prepArea.id });
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el área.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <Toggle
          label="Activo en el menú"
          checked={values.available}
          onChange={(available) => onChange({ available })}
        />
        <Toggle
          label="Permitir vender solo"
          checked={values.allowSellAlone}
          onChange={(allowSellAlone) => onChange({ allowSellAlone })}
        />
        {!values.allowSellAlone && (
          <p className="text-xs text-[#48606A]">
            Solo se ofrecerá como parte de un combo o extra, no por separado.
          </p>
        )}
      </div>
      <Field
        label="Visible en integraciones externas"
        hint="Tienda en línea, app Restia y WhatsApp."
      >
        <select
          value={values.onlineVisibility}
          onChange={(e) => onChange({ onlineVisibility: e.target.value as OnlineVisibility })}
          className={INPUT}
        >
          <option value="by_category">Según categoría</option>
          <option value="visible">Siempre visible</option>
          <option value="hidden">Oculto</option>
        </select>
      </Field>
      {withArea && (
        <>
          <Field label="Área de impresión" hint="Donde sale su comanda y el monitor en que aparece.">
            <select
              value={values.prepAreaId}
              onChange={(e) => onChange({ prepAreaId: e.target.value })}
              className={INPUT}
            >
              <option value="">Sin asignar</option>
              {prepAreas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          {draft ? (
            <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Nombre del área">
                  <input
                    autoFocus
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      void createArea();
                    }}
                    placeholder="Bebidas, Parrilla…"
                    className={INPUT}
                  />
                </Field>
                <Field label="Sale en el monitor de">
                  <select
                    value={draft.kind}
                    onChange={(e) =>
                      setDraft({ ...draft, kind: e.target.value as PrepAreaConfig['kind'] })
                    }
                    className={INPUT}
                  >
                    {AREA_KINDS.map(([kind, text]) => (
                      <option key={kind} value={kind}>
                        {text}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {error && <Notice kind="error">{error}</Notice>}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy || draft.name.trim().length < 2}
                  onClick={() => void createArea()}
                  className={BUTTON.dark}
                >
                  {busy ? 'Guardando…' : 'Agregar área'}
                </button>
                <button type="button" onClick={() => setDraft(null)} className={BUTTON.plain}>
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setDraft({ name: '', kind: 'cocina' })}
              className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-[#134B9A] underline"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nueva área de impresión
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function StockFields({
  values,
  onChange,
  suppliers,
  recipe,
  own = null,
  branchId,
  cost,
  onSupplierCreated,
}: FieldsProps & {
  suppliers: readonly SupplierRecord[];
  branchId: string;
  /** Costo capturado en el producto, para proponerlo como precio de compra */
  cost: string;
  onSupplierCreated: (supplier: SupplierRecord) => void;
  /** Existencias que descuenta: insumos de la receta, o piezas del propio producto */
  recipe: boolean;
  own?: InventoryIngredient | null;
}) {
  const added = recipe || !values.trackStock ? 0 : addedPieces(values, own?.onHandBaseQty ?? 0);
  const buying = added > 0 && values.origin === 'compra';
  return (
    <div className="space-y-3">
      <Field label="Proveedor">
        <select
          required={buying}
          value={values.supplierId}
          onChange={(e) => onChange({ supplierId: e.target.value })}
          className={INPUT}
        >
          <option value="">Sin proveedor</option>
          {suppliers
            .filter((s) => s.active || s.id === values.supplierId)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </Field>
      <NewSupplier
        branchId={branchId}
        onCreated={(supplier) => {
          onSupplierCreated(supplier);
          onChange({ supplierId: supplier.id });
        }}
      />
      <div>
        <Toggle
          label="Controlar stock"
          checked={values.trackStock}
          onChange={(trackStock) => onChange({ trackStock })}
        />
        {values.trackStock && (
          <Toggle
            label="Vender sin stock"
            checked={values.sellWithoutStock}
            onChange={(sellWithoutStock) => onChange({ sellWithoutStock })}
          />
        )}
      </div>
      {values.trackStock && (
        <>
          <p className="text-xs text-[#48606A]">
            {recipe
              ? 'Cada venta descuenta los ingredientes de su receta en Inventario.'
              : 'Cada venta descuenta una pieza.'}{' '}
            {values.sellWithoutStock
              ? 'Se puede vender aunque se acabe.'
              : 'Cuando se acabe ya no se podrá vender.'}
          </p>
          {!recipe && (
            <div className="grid grid-cols-2 gap-3">
              <Field
                label={own ? 'Existencia actual' : 'Existencia actual (opcional)'}
                hint={
                  own && own.reservedBaseQty > 0
                    ? `Libres: ${formatBaseQuantity(getIngredientAvailableBaseQty(own), 'pza')}`
                    : own
                      ? 'Piezas'
                      : 'Piezas. Vacío empieza en 0.'
                }
              >
                <input
                  type="number"
                  min={0}
                  step={1}
                  required={own !== null}
                  value={values.onHand}
                  onChange={(e) => onChange({ onHand: e.target.value })}
                  className={INPUT}
                />
              </Field>
              <Field label="Avisar cuando queden" hint="Piezas">
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={values.min}
                  onChange={(e) => onChange({ min: e.target.value })}
                  className={INPUT}
                />
              </Field>
            </div>
          )}
          {added > 0 && (
            <fieldset className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
              <legend className="px-1 text-sm font-semibold">
                {added === 1 ? '¿De dónde sale esa pieza?' : `¿De dónde salen esas ${added} piezas?`}
              </legend>
              {(
                [
                  ['conteo', 'Ya las tenía', 'Solo suma existencia. No es un gasto nuevo.'],
                  ['compra', 'Las compré', 'Se registra como compra y aparece en Gastos.'],
                ] as const
              ).map(([origin, title, hint]) => (
                <label key={origin} className="flex min-h-[44px] cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="radio"
                    name="stock-origin"
                    checked={values.origin === origin}
                    onChange={() =>
                      onChange({
                        origin,
                        ...(origin === 'compra'
                          ? {
                              unitCost: values.unitCost || cost,
                              dueDate:
                                values.dueDate || todayIso(new Date(Date.now() + 15 * 86_400_000)),
                              purchaseKey: `pur-${crypto.randomUUID()}`,
                            }
                          : {}),
                      })
                    }
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#103D40]"
                  />
                  <span>
                    <span className="font-semibold">{title}</span>
                    <span className="block text-xs text-[#48606A]">{hint}</span>
                  </span>
                </label>
              ))}
              {buying && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Pagaste por pieza">
                      <MoneyInput
                        value={values.unitCost}
                        onChange={(unitCost) => onChange({ unitCost })}
                      />
                    </Field>
                    <Field label="¿Cómo se paga?">
                      <select
                        value={values.payment}
                        onChange={(e) =>
                          onChange({ payment: e.target.value as SaleValues['payment'] })
                        }
                        className={INPUT}
                      >
                        <option value="contado">Ya se pagó</option>
                        <option value="credito">A crédito</option>
                      </select>
                    </Field>
                  </div>
                  {values.payment === 'credito' && (
                    <DateField
                      label="Vence el"
                      value={values.dueDate}
                      onChange={(dueDate) => onChange({ dueDate })}
                    />
                  )}
                  <p className="text-sm">
                    Compra de <strong>{formatMxn(added * (parseMoney(values.unitCost) ?? 0))}</strong>.{' '}
                    {values.payment === 'contado'
                      ? 'Sale de tu cuenta bancaria principal.'
                      : 'Queda en la cuenta corriente del proveedor.'}
                  </p>
                  {!values.supplierId && (
                    <p className="text-sm font-semibold text-[#8A4B00]">
                      Elige arriba a qué proveedor se lo compraste.
                    </p>
                  )}
                </div>
              )}
            </fieldset>
          )}
        </>
      )}
    </div>
  );
}

function NewSupplier({
  branchId,
  onCreated,
}: {
  branchId: string;
  onCreated: (supplier: SupplierRecord) => void;
}) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (name === null) {
    return (
      <button
        type="button"
        onClick={() => setName('')}
        className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-[#134B9A] underline"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        Nuevo proveedor
      </button>
    );
  }
  const create = async () => {
    if (busy || name.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const { supplier } = await apiClient.createSupplier(branchId, { name: name.trim() });
      onCreated(supplier);
      setName(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar el proveedor.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
      <Field label="Nombre del proveedor">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            void create();
          }}
          className={INPUT}
        />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || name.trim().length < 2}
          onClick={() => void create()}
          className={BUTTON.dark}
        >
          {busy ? 'Guardando…' : 'Agregar proveedor'}
        </button>
        <button type="button" onClick={() => setName(null)} className={BUTTON.plain}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
