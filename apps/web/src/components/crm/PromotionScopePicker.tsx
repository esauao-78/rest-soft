'use client';

import {
  subcategoriesOf,
  type CatalogCategory,
  type CatalogProduct,
  type PromotionScope,
} from '@mesa-norte/contracts';
import { ProductPicker } from '@/components/catalog/ProductPicker';

export type ScopeMode = 'todo' | 'categoria' | 'productos';

export const scopeModeOf = (scope: PromotionScope | null): ScopeMode =>
  scope?.applicableProductIds?.length
    ? 'productos'
    : scope?.applicableCategories?.length || scope?.applicableSubcategories?.length
      ? 'categoria'
      : 'todo';

const MODES: Array<[ScopeMode, string]> = [
  ['todo', 'Todo el menú'],
  ['categoria', 'Por categoría'],
  ['productos', 'Productos específicos'],
];

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Categorías completas o solo algunas de sus subcategorías */
export function CategoryScopeList({
  value,
  onChange,
  categories,
  products,
}: {
  value: Required<PromotionScope>;
  onChange: (value: Required<PromotionScope>) => void;
  categories: readonly CatalogCategory[];
  products: readonly CatalogProduct[];
}) {
  const { applicableCategories: whole, applicableSubcategories: subs } = value;
  const groups = categories.map((category) => ({
    category,
    options: subcategoriesOf(category, products),
  }));
  /** Guardadas en la promoción pero ya sin categoría */
  const orphans = subs.filter((s) => !groups.some((g) => g.options.some((o) => same(o, s))));

  const toggleCategory = (id: string, options: string[]) =>
    onChange({
      ...value,
      applicableCategories: whole.includes(id) ? whole.filter((c) => c !== id) : [...whole, id],
      applicableSubcategories: subs.filter((s) => !options.some((o) => same(o, s))),
    });
  const toggleSub = (id: string, options: string[], sub: string) => {
    // Quitar una subcategoría de una categoría completa deja marcadas las demás
    if (whole.includes(id)) {
      onChange({
        ...value,
        applicableCategories: whole.filter((c) => c !== id),
        applicableSubcategories: [...subs, ...options.filter((o) => !same(o, sub))],
      });
      return;
    }
    onChange({
      ...value,
      applicableSubcategories: subs.some((s) => same(s, sub))
        ? subs.filter((s) => !same(s, sub))
        : [...subs, sub],
    });
  };
  const chip = (on: boolean) =>
    `min-h-[40px] rounded-full px-3 text-xs font-bold ${
      on
        ? 'bg-[#103D40] text-white'
        : 'border border-[#C3CDD2] bg-white text-[#48606A] hover:border-[#103D40]'
    }`;

  return (
    <ul className="divide-y divide-[#EDF1F3] rounded-lg border border-[#DFE5E8]">
      {groups.map(({ category, options }) => {
        const all = whole.includes(category.id);
        return (
          <li key={category.id} className="px-3 py-1">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                checked={all}
                onChange={() => toggleCategory(category.id, options)}
                className="h-5 w-5 shrink-0 accent-[#103D40]"
              />
              {category.name}
            </label>
            {options.length > 0 && (
              <div
                role="group"
                aria-label={`Subcategorías de ${category.name}`}
                className="flex flex-wrap gap-1.5 pb-2 pl-8"
              >
                {options.map((sub) => {
                  const on = all || subs.some((s) => same(s, sub));
                  return (
                    <button
                      key={sub}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleSub(category.id, options, sub)}
                      className={chip(on)}
                    >
                      {sub}
                    </button>
                  );
                })}
              </div>
            )}
          </li>
        );
      })}
      {orphans.length > 0 && (
        <li className="flex flex-wrap items-center gap-1.5 px-3 py-2">
          {orphans.map((sub) => (
            <button
              key={sub}
              type="button"
              aria-pressed
              onClick={() => toggleSub('', [], sub)}
              className={chip(true)}
            >
              {sub}
            </button>
          ))}
        </li>
      )}
    </ul>
  );
}

/** Qué productos participan en la promoción: todo el menú, categorías o productos sueltos */
export function PromotionScopePicker({
  title,
  mode,
  onMode,
  value,
  onChange,
  categories,
  products,
}: {
  title: string;
  mode: ScopeMode;
  onMode: (mode: ScopeMode) => void;
  value: Required<PromotionScope>;
  onChange: (value: Required<PromotionScope>) => void;
  categories: readonly CatalogCategory[];
  products: readonly CatalogProduct[];
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-bold text-[#103D40]">{title}</p>
      <div role="group" aria-label={title} className="flex flex-wrap gap-1.5">
        {MODES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => onMode(key)}
            className={`min-h-[40px] rounded-lg px-3 text-xs font-bold ${
              mode === key
                ? 'bg-[#103D40] text-white'
                : 'border border-[#DFE5E8] bg-white text-[#48606A] hover:bg-[#F6F7F9]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'todo' && (
        <p className="text-xs text-[#48606A]">
          Participan todos los productos que aceptan promociones en su ficha.
        </p>
      )}

      {mode === 'categoria' && (
        <>
          <CategoryScopeList
            value={value}
            onChange={onChange}
            categories={categories}
            products={products}
          />
          <p className="text-xs text-[#48606A]">
            También participan los productos que agregues después a esas categorías.
          </p>
        </>
      )}

      {mode === 'productos' && (
        <ProductPicker
          label="Productos que participan"
          products={products}
          categories={categories}
          selected={value.applicableProductIds}
          onChange={(applicableProductIds) => onChange({ ...value, applicableProductIds })}
        />
      )}
    </div>
  );
}
