'use client';

import { useState } from 'react';
import { Search } from 'lucide-react';
import { formatMxn, type CatalogCategory, type CatalogProduct } from '@mesa-norte/contracts';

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
    ...categories.map((c) => ({ id: c.id, name: c.name, items: found.filter((p) => p.categoryId === c.id) })),
    { id: '', name: 'Sin categoría', items: found.filter((p) => !known.has(p.categoryId)) },
  ].filter((g) => g.items.length > 0);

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
          {groups.map((group) => (
            <div key={group.id}>
              <p className="bg-[#F6F7F9] px-3 py-1.5 text-xs font-bold text-[#48606A]">{group.name}</p>
              {group.items.map((p) => (
                <label
                  key={p.id}
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 px-3 text-sm hover:bg-[#F6F7F9]"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(p.id)}
                    onChange={(e) =>
                      onChange(
                        e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id),
                      )
                    }
                    className="h-5 w-5 shrink-0 accent-[#103D40]"
                  />
                  <span className="min-w-0 flex-1 break-words">{p.name}</span>
                  <span className="shrink-0 tabular-nums text-[#48606A]">
                    {formatMxn(p.basePriceCents)}
                  </span>
                </label>
              ))}
            </div>
          ))}
        </div>
      </div>
    </fieldset>
  );
}
