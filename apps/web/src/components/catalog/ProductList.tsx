'use client';

import { Pencil, Star, Utensils } from 'lucide-react';
import { formatMxn, type CatalogProduct } from '@mesa-norte/contracts';
import { productMargin } from '@/lib/product-margin';
import { DataTable, ExportButton, type Column } from '@/components/suite/kit';

export function ProductThumb({ product, size }: { product: CatalogProduct; size: 'sm' | 'lg' }) {
  const box = `${size === 'lg' ? 'h-24 w-24 rounded-xl' : 'h-11 w-11 rounded-lg'} shrink-0 border border-[#DFE5E8]`;
  return product.imageUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={product.imageUrl} alt={product.name} loading="lazy" className={`${box} object-cover`} />
  ) : (
    <span
      aria-hidden="true"
      className={`${box} flex items-center justify-center bg-[#F6F7F9] text-[#8A9BA3]`}
    >
      <Utensils className={size === 'lg' ? 'h-7 w-7' : 'h-4 w-4'} />
    </span>
  );
}

const percent = (value: number | null | undefined) =>
  value == null ? '—' : `${value.toLocaleString('es-MX')}%`;

/** Todos los productos en renglones, para comparar costo y ganancia de un vistazo */
export function ProductList({
  products,
  categoryName,
  priceOf,
  costOf,
  onEdit,
  onSheet,
  onFavorite,
  onAvailable,
}: {
  products: CatalogProduct[];
  categoryName: (id: string) => string;
  priceOf: (product: CatalogProduct) => number;
  costOf: (product: CatalogProduct) => number | null;
  onEdit: (product: CatalogProduct) => void;
  onSheet: (product: CatalogProduct) => void;
  onFavorite: (product: CatalogProduct) => void;
  onAvailable: (product: CatalogProduct) => void;
}) {
  const margin = (p: CatalogProduct) => productMargin(priceOf(p), costOf(p));
  const pesos = (cents: number | null | undefined) => (cents == null ? null : cents / 100);
  const money = (cents: number | null | undefined) => (cents == null ? '—' : formatMxn(cents));
  const columns: Array<Column<CatalogProduct>> = [
    { label: 'Cód.', value: (p) => p.sku, wide: true },
    {
      label: 'Producto',
      value: (p) => p.name,
      render: (p) => (
        <span className="flex items-center gap-3">
          <ProductThumb product={p} size="sm" />
          <button
            type="button"
            onClick={() => onEdit(p)}
            className="min-h-[44px] text-left font-semibold hover:underline"
          >
            {p.name}
            <span className="block text-xs font-normal text-[#48606A]">
              {categoryName(p.categoryId)}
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
      label: 'Margen $',
      value: (p) => pesos(margin(p)?.marginCents),
      render: (p) => money(margin(p)?.marginCents),
      right: true,
      wide: true,
    },
    {
      label: 'Margen %',
      value: (p) => margin(p)?.marginPercent,
      render: (p) => percent(margin(p)?.marginPercent),
      right: true,
      wide: true,
    },
    {
      label: 'Markup %',
      value: (p) => margin(p)?.markupPercent,
      render: (p) => percent(margin(p)?.markupPercent),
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
              Margen {percent(margin(p)?.marginPercent)}
            </span>
          )}
        </>
      ),
      right: true,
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
  const action =
    'flex h-10 w-10 items-center justify-center rounded-lg hover:bg-[#F6F7F9]';
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <ExportButton name="productos" rows={products} columns={columns} />
      </div>
      <DataTable
        rows={products}
        columns={[
          ...columns,
          {
            label: 'Acciones',
            value: () => null,
            right: true,
            render: (p) => (
              <span className="flex items-center justify-end">
                <button
                  type="button"
                  aria-label={
                    p.isFavorite ? `Quitar ${p.name} de favoritos` : `Marcar ${p.name} como favorito`
                  }
                  onClick={() => onFavorite(p)}
                  className={`${action} ${p.isFavorite ? 'text-[#8C4300]' : 'text-[#48606A]'}`}
                >
                  <Star className="h-4 w-4" fill={p.isFavorite ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  onClick={() => onSheet(p)}
                  className="hidden min-h-[40px] whitespace-nowrap rounded-lg px-2.5 text-xs font-bold text-[#103D40] hover:bg-[#F0F7F7] md:block"
                >
                  Ficha técnica
                </button>
                <button
                  type="button"
                  aria-label={`Configurar ${p.name}`}
                  onClick={() => onEdit(p)}
                  className={`${action} text-[#48606A]`}
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </span>
            ),
          },
        ]}
        rowKey={(p) => p.id}
        empty="Ningún producto coincide con tu búsqueda."
      />
    </div>
  );
}
