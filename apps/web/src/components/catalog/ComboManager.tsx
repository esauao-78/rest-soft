'use client';

import { useMemo, useState } from 'react';
import { Layers, Pencil, Plus } from 'lucide-react';
import {
  formatMxn,
  resolveProductBasePriceCents,
  unitCostCents,
  type CatalogCategory,
  type CatalogProduct,
  type ComboLine,
  type ProductRecipe,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { productMargin } from '@/lib/product-margin';
import {
  BUTTON,
  DataTable,
  ExportButton,
  Field,
  FormDialog,
  INPUT,
  MoneyInput,
  type Column,
} from '@/components/suite/kit';
import { ComboFields } from './ComboFields';
import { ProductThumb } from './ProductList';
import { SubcategoryField } from './SubcategoryField';

const toCents = (pesos: string) => Math.max(0, Math.round((Number.parseFloat(pesos) || 0) * 100));
const percent = (value: number | null | undefined) =>
  value == null ? '—' : `${value.toLocaleString('es-MX')}%`;

/** Combos y paquetes: varios productos con un solo precio, su costo y su utilidad */
export function ComboManager({
  branchId,
  categories,
  products,
  recipes,
  onCreated,
  onEdit,
  onAvailable,
}: {
  branchId: string;
  categories: readonly CatalogCategory[];
  products: readonly CatalogProduct[];
  recipes: readonly ProductRecipe[];
  onCreated: (productId: string) => Promise<void>;
  onEdit: (product: CatalogProduct) => void;
  onAvailable: (product: CatalogProduct) => void;
}) {
  const [creating, setCreating] = useState(false);
  const combos = useMemo(() => products.filter((p) => p.isCombo), [products]);
  const priceOf = (p: CatalogProduct) => resolveProductBasePriceCents(p, branchId, 'mesa');
  const costOf = (p: CatalogProduct) => unitCostCents(p, products, recipes);
  const margin = (p: CatalogProduct) => productMargin(priceOf(p), costOf(p));
  const money = (cents: number | null | undefined) => (cents == null ? '—' : formatMxn(cents));
  const pesos = (cents: number | null | undefined) => (cents == null ? null : cents / 100);

  const columns: Array<Column<CatalogProduct>> = [
    {
      label: 'Combo o paquete',
      value: (p) => p.name,
      render: (p) => (
        <span className="flex items-center gap-3">
          <ProductThumb product={p} size="sm" />
          <button
            type="button"
            onClick={() => onEdit(p)}
            className="min-h-[44px] min-w-0 text-left font-semibold hover:underline"
          >
            {p.name}
            <span className="block text-xs font-normal text-[#48606A]">
              {p.comboItems.join(' + ') || 'Sin productos'}
            </span>
          </button>
        </span>
      ),
    },
    {
      label: 'Costo',
      value: (p) => pesos(costOf(p)),
      render: (p) => money(costOf(p)),
      right: true,
      wide: true,
    },
    {
      label: 'Precio',
      value: (p) => pesos(priceOf(p)),
      render: (p) => (
        <>
          <strong>{formatMxn(priceOf(p))}</strong>
          {margin(p) && (
            <span className="block text-xs text-[#48606A] md:hidden">
              Antes de gastos: {money(margin(p)?.marginCents)} ({percent(margin(p)?.marginPercent)})
            </span>
          )}
        </>
      ),
      right: true,
    },
    {
      label: 'Utilidad antes de gastos',
      value: (p) => pesos(margin(p)?.marginCents),
      render: (p) => money(margin(p)?.marginCents),
      right: true,
      wide: true,
    },
    {
      label: 'Margen',
      value: (p) => margin(p)?.marginPercent,
      render: (p) => percent(margin(p)?.marginPercent),
      right: true,
      wide: true,
    },
    {
      label: 'Menú',
      value: (p) => (p.available ? 'En el menú' : 'Fuera del menú'),
      render: (p) => (
        <button
          type="button"
          onClick={() => onAvailable(p)}
          className={`min-h-[40px] whitespace-nowrap rounded-lg px-2.5 text-xs font-bold ${
            p.available ? 'bg-[#E8F7F0] text-[#0B6640]' : 'bg-[#FFF2F2] text-[#9B1C1C]'
          }`}
        >
          {p.available ? 'En el menú' : 'Fuera del menú'}
        </button>
      ),
      wide: true,
    },
  ];

  return (
    <section aria-label="Combos y paquetes" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-[#48606A]">
          Junta varios productos con un solo precio. En cocina cada producto sale en su propia barra
          con el nombre del combo.
        </p>
        <div className="flex gap-2">
          {combos.length > 0 && <ExportButton name="combos" rows={combos} columns={columns} />}
          <button type="button" onClick={() => setCreating(true)} className={BUTTON.primary}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nuevo combo
          </button>
        </div>
      </div>

      {combos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-8 text-center">
          <Layers className="mx-auto h-9 w-9 text-[#48606A]" aria-hidden="true" />
          <p className="mt-2 font-bold">Todavía no hay combos</p>
          <p className="text-sm text-[#48606A]">
            Crea el primero con los productos que ya tienes dados de alta.
          </p>
        </div>
      ) : (
        <DataTable
          rows={combos}
          columns={[
            ...columns,
            {
              label: 'Acciones',
              value: () => null,
              right: true,
              render: (p) => (
                <button
                  type="button"
                  aria-label={`Editar ${p.name}`}
                  onClick={() => onEdit(p)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#48606A] hover:bg-[#F6F7F9]"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
              ),
            },
          ]}
          rowKey={(p) => p.id}
          empty="Sin combos."
        />
      )}

      {creating && (
        <NewCombo
          branchId={branchId}
          categories={categories}
          products={products}
          costOf={costOf}
          onCreated={onCreated}
          onClose={() => setCreating(false)}
        />
      )}
    </section>
  );
}

function NewCombo({
  branchId,
  categories,
  products,
  costOf,
  onCreated,
  onClose,
}: {
  branchId: string;
  categories: readonly CatalogCategory[];
  products: readonly CatalogProduct[];
  costOf: (product: CatalogProduct) => number | null;
  onCreated: (productId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(
    () => (categories.find((c) => /combo|paquete/i.test(c.name)) ?? categories[0])?.id ?? '',
  );
  const [subcategory, setSubcategory] = useState('');
  const [lines, setLines] = useState<ComboLine[]>([]);
  const [price, setPrice] = useState('');
  const [platform, setPlatform] = useState('');
  const [description, setDescription] = useState('');

  const save = async () => {
    if (lines.length === 0) throw new Error('Elige al menos un producto para el combo.');
    if (toCents(price) <= 0) throw new Error('Escribe el precio del combo.');
    const { product } = await apiClient.createProduct(branchId, {
      name: name.trim(),
      categoryId,
      subcategory: subcategory.trim() || null,
      basePriceCents: toCents(price),
      branchChannelPrices:
        toCents(platform) > 0
          ? [{ branchId, channel: 'domicilio', priceCents: toCents(platform) }]
          : [],
      costMode: 'manual',
      costCents: null,
      isCombo: true,
      comboLines: lines,
      description: description.trim(),
      modifierGroups: [],
    });
    await onCreated(product.id);
  };

  return (
    <FormDialog title="Nuevo combo o paquete" submitLabel="Crear combo" onSubmit={save} onClose={onClose}>
      <Field label="Nombre">
        <input
          required
          autoFocus
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ej. Combo 1"
          className={INPUT}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Categoría">
          <select
            required
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setSubcategory('');
            }}
            className={INPUT}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <SubcategoryField
          category={categories.find((c) => c.id === categoryId)}
          products={products}
          value={subcategory}
          onChange={setSubcategory}
        />
        <Field label="Precio del combo">
          <MoneyInput value={price} onChange={setPrice} />
        </Field>
        <Field label="Precio en plataformas" hint="Opcional: Uber, DiDi, Rappi.">
          <MoneyInput value={platform} onChange={setPlatform} required={false} />
        </Field>
      </div>
      <ComboFields
        products={products}
        categories={categories}
        lines={lines}
        onChange={setLines}
        costOf={costOf}
        priceCents={toCents(price)}
        platformCents={toCents(platform)}
      />
      <Field label="Descripción" hint="Opcional. La ven tus clientes en la tienda.">
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={`${INPUT} h-auto py-2`}
        />
      </Field>
    </FormDialog>
  );
}
