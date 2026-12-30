'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import {
  formatBaseQuantity,
  getIngredientAvailableBaseQty,
  type CatalogProduct,
  type InventoryIngredient,
  type OnlineVisibility,
  type PrepAreaConfig,
  type ProductRecipe,
  type SupplierRecord,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { BUTTON, Field, INPUT, Notice, Toggle } from '@/components/suite/kit';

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

export type StockInput = { onHand?: number; min?: number };

/** Lo que cambió de la existencia; una cifra sin tocar no pisa lo vendido mientras se editaba */
export function stockInput(values: SaleValues, before: SaleValues | null): StockInput | null {
  if (!values.trackStock) return null;
  const changed = (key: 'onHand' | 'min') =>
    values[key].trim() !== '' && values[key] !== before?.[key] ? Number(values[key]) : undefined;
  const onHand = changed('onHand');
  const min = changed('min');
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
}: FieldsProps & {
  suppliers: readonly SupplierRecord[];
  /** Existencias que descuenta: insumos de la receta, o piezas del propio producto */
  recipe: boolean;
  own?: InventoryIngredient | null;
}) {
  return (
    <div className="space-y-3">
      <Field label="Proveedor">
        <select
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
                label="Existencia actual"
                hint={
                  own && own.reservedBaseQty > 0
                    ? `Libres: ${formatBaseQuantity(getIngredientAvailableBaseQty(own), 'pza')}`
                    : 'Piezas'
                }
              >
                <input
                  type="number"
                  min={0}
                  step={1}
                  required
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
        </>
      )}
    </div>
  );
}
