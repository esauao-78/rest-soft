'use client';

import { useState } from 'react';
import { subcategoriesOf, type CatalogCategory, type CatalogProduct } from '@mesa-norte/contracts';

const OTHER = '__otra__';

/** Subcategoría del producto, de la lista de su categoría o una nueva */
export function SubcategoryField({
  category,
  products,
  value,
  onChange,
}: {
  category: CatalogCategory | undefined;
  products: readonly CatalogProduct[];
  value: string;
  onChange: (value: string) => void;
}) {
  const options = category ? subcategoriesOf(category, products) : [];
  const listed = options.find((o) => o.toLowerCase() === value.trim().toLowerCase());
  const [writing, setWriting] = useState(false);
  const other = writing || (value !== '' && !listed);

  return (
    <div>
      <label className="block text-xs font-bold text-[#162A32]">
        Subcategoría (opcional)
        <select
          value={other ? OTHER : (listed ?? '')}
          onChange={(e) => {
            setWriting(e.target.value === OTHER);
            onChange(e.target.value === OTHER ? '' : e.target.value);
          }}
          className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm font-normal"
        >
          <option value="">Sin subcategoría</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          <option value={OTHER}>Escribir otra…</option>
        </select>
      </label>
      {other && (
        <input
          aria-label="Nombre de la nueva subcategoría"
          maxLength={40}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Ej. Horneados"
          className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
        />
      )}
    </div>
  );
}
