'use client';

import { useState } from 'react';
import { Search } from 'lucide-react';
import { formatMxn, subcategoriesOf, type CatalogCategory, type CatalogProduct } from '@mesa-norte/contracts';

const plain = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Marcar varios productos a la vez, con buscador y por categoría */
export function ProductPicker({
  label,
  products,
  categories,
  selected,
  onChange,
}: {
  label: string;
  products: readonly CatalogProduct[];
  categories: readonly CatalogCategory[];
  selected: readonly string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const found = products.filter((p) => plain(`${p.name} ${p.sku ?? ''}`).includes(plain(query.trim())));
  const known = new Set(categories.map((c) => c.id));
  const groups = [
    ...categories.map((c) => ({
      id: c.id,
      name: c.name,
      subcategories: subcategoriesOf(c, products),
      items: found.filter((p) => p.categoryId === c.id),
    })),
    {
      id: '',
      name: 'Sin categoría',
      subcategories: [],
      items: found.filter((p) => !known.has(p.categoryId)),
    },
  ].filter((g) => g.items.length > 0);

  const toggleAll = (items: readonly CatalogProduct[], on: boolean) => {
    const ids = items.map((p) => p.id);
    const others = selected.filter((id) => !ids.includes(id));
    onChange(on ? [...others, ...ids] : others);
  };
  const header = (name: string, items: readonly CatalogProduct[], nested = false) => {
    const marked = items.filter((p) => selected.includes(p.id)).length;
    const all = marked === items.length;
    return (
      <label
        className={`flex min-h-[44px] cursor-pointer items-center gap-3 bg-[#F6F7F9] px-3 text-xs font-bold text-[#48606A] hover:bg-[#EDF1F3] ${nested ? 'pl-6' : ''}`}
      >
        <input
          type="checkbox"
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = marked > 0 && !all;
          }}
          onChange={() => toggleAll(items, !all)}
          aria-label={`Marcar todo ${name}`}
          className="h-5 w-5 shrink-0 accent-[#103D40]"
        />
        <span className="min-w-0 flex-1 break-words">{name}</span>
        <span className="shrink-0 font-semibold tabular-nums">
          {marked > 0 ? `${marked} de ${items.length}` : 'Marcar todos'}
        </span>
      </label>
    );
  };
  const row = (p: CatalogProduct) => (
    <label
      key={p.id}
      className="flex min-h-[44px] cursor-pointer items-center gap-3 px-3 text-sm hover:bg-[#F6F7F9]"
    >
      <input
        type="checkbox"
        checked={selected.includes(p.id)}
        onChange={(e) => toggleAll([p], e.target.checked)}
        className="h-5 w-5 shrink-0 accent-[#103D40]"
      />
      <span className="min-w-0 flex-1 break-words">{p.name}</span>
      <span className="shrink-0 tabular-nums text-[#48606A]">{formatMxn(p.basePriceCents)}</span>
    </label>
  );

  return (
    <fieldset className="min-w-0">
      <legend className="text-xs font-bold text-[#162A32]">
        {label}
        {selected.length > 0 && ` (${selected.length})`}
      </legend>
      <div className="mt-1 overflow-hidden rounded-xl border border-[#DFE5E8] bg-white">
        <div className="relative border-b border-[#DFE5E8]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            placeholder="Buscar producto"
            aria-label={`Buscar en ${label.toLowerCase()}`}
            className="h-11 w-full bg-transparent pl-9 pr-3 text-sm"
          />
        </div>
        <div className="max-h-64 overflow-y-auto pb-1">
          {groups.length === 0 && (
            <p className="p-3 text-sm text-[#48606A]">Ningún producto coincide.</p>
          )}
          {groups.map((group) => {
            const inSub = (p: CatalogProduct, sub: string) =>
              plain((p.subcategory ?? '').trim()) === plain(sub);
            return (
              <div key={group.id}>
                {header(group.name, group.items)}
                {group.items
                  .filter((p) => !group.subcategories.some((sub) => inSub(p, sub)))
                  .map(row)}
                {group.subcategories.map((sub) => {
                  const items = group.items.filter((p) => inSub(p, sub));
                  return items.length === 0 ? null : (
                    <div key={sub}>
                      {header(sub, items, true)}
                      {items.map(row)}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </fieldset>
  );
}
