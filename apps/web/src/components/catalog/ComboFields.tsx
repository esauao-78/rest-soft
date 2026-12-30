'use client';

import { Minus, Plus, X } from 'lucide-react';
import {
  formatMxn,
  type CatalogCategory,
  type CatalogProduct,
  type ComboLine,
} from '@mesa-norte/contracts';
import { productMargin } from '@/lib/product-margin';
import { ProductPicker } from './ProductPicker';

const percent = (value: number | null | undefined) =>
  value == null ? '—' : `${value.toLocaleString('es-MX')}%`;

/** Elegir los productos del combo y ver en vivo su costo, utilidad y margen */
export function ComboFields({
  products,
  categories,
  ownId,
  lines,
  onChange,
  costOf,
  priceCents,
  platformCents,
}: {
  products: readonly CatalogProduct[];
  categories: readonly CatalogCategory[];
  ownId?: string;
  lines: readonly ComboLine[];
  onChange: (lines: ComboLine[]) => void;
  costOf: (product: CatalogProduct) => number | null;
  priceCents: number;
  platformCents: number;
}) {
  const options = products.filter((p) => p.id !== ownId && !p.isCombo);
  const parts = lines.flatMap((line) => {
    const product = products.find((p) => p.id === line.productId);
    return product ? [{ line, product, cost: costOf(product) }] : [];
  });
  const costCents = parts.reduce((sum, p) => sum + (p.cost ?? 0) * p.line.quantity, 0);
  const separateCents = parts.reduce((sum, p) => sum + p.product.basePriceCents * p.line.quantity, 0);
  const withoutCost = parts.filter((p) => p.cost === null).map((p) => p.product.name);
  const margin = productMargin(priceCents, costCents);
  const platform = platformCents > 0 ? productMargin(platformCents, costCents) : null;
  const setQuantity = (productId: string, quantity: number) =>
    onChange(
      lines.map((l) =>
        l.productId === productId ? { ...l, quantity: Math.min(50, Math.max(1, quantity)) } : l,
      ),
    );

  return (
    <div className="space-y-3">
      <ProductPicker
        label="Productos del combo"
        products={options}
        categories={categories}
        selected={lines.map((l) => l.productId)}
        onChange={(ids) =>
          onChange(ids.map((id) => lines.find((l) => l.productId === id) ?? { productId: id, quantity: 1 }))
        }
      />

      {parts.length > 0 && (
        <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
          {parts.map(({ line, product, cost }) => (
            <li key={product.id} className="flex items-center gap-2 px-3 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{product.name}</p>
                <p className="text-xs text-[#48606A] tabular-nums">
                  {cost === null
                    ? 'Sin costo capturado'
                    : `Costo ${formatMxn(cost * line.quantity)}`}
                </p>
              </div>
              <button
                type="button"
                aria-label={`Quitar uno de ${product.name}`}
                disabled={line.quantity <= 1}
                onClick={() => setQuantity(product.id, line.quantity - 1)}
                className="flex h-11 w-9 items-center justify-center rounded-lg hover:bg-[#F6F7F9] disabled:opacity-30"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span
                className="w-6 text-center text-sm font-bold tabular-nums"
                aria-label={`Cantidad de ${product.name}`}
              >
                {line.quantity}
              </span>
              <button
                type="button"
                aria-label={`Agregar otro ${product.name}`}
                onClick={() => setQuantity(product.id, line.quantity + 1)}
                className="flex h-11 w-9 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={`Sacar ${product.name} del combo`}
                onClick={() => onChange(lines.filter((l) => l.productId !== product.id))}
                className="flex h-11 w-9 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {parts.length > 0 && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-xl bg-[#F6F7F9] p-3 text-sm tabular-nums">
          <dt className="text-[#48606A]">Por separado se venden en</dt>
          <dd className="text-right">{formatMxn(separateCents)}</dd>
          <dt className="font-bold">Costo de ingredientes</dt>
          <dd className="text-right font-bold">{formatMxn(costCents)}</dd>
          {priceCents > 0 ? (
            <>
              <dt className="font-bold">Utilidad antes de gastos</dt>
              <dd
                className={`text-right font-bold ${margin && margin.marginCents < 0 ? 'text-[#9B1C1C]' : 'text-[#0B6640]'}`}
              >
                {formatMxn(margin?.marginCents ?? 0)}
              </dd>
              <dt className="font-bold">Margen antes de gastos</dt>
              <dd className="text-right font-bold">{percent(margin?.marginPercent)}</dd>
              {platform && (
                <>
                  <dt className="text-[#48606A]">En plataformas, antes de comisión</dt>
                  <dd className="text-right text-[#48606A]">
                    {formatMxn(platform.marginCents)} ({percent(platform.marginPercent)})
                  </dd>
                </>
              )}
            </>
          ) : (
            <dt className="col-span-2 text-[#48606A]">
              Escribe el precio del combo para ver su utilidad y margen.
            </dt>
          )}
        </dl>
      )}
      {withoutCost.length > 0 && (
        <p className="text-xs font-semibold text-[#8C4300]">
          Falta el costo de {withoutCost.join(', ')}: la utilidad real es menor.
        </p>
      )}
    </div>
  );
}
