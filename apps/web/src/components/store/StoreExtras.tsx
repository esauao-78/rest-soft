import { BadgePercent, Gift, RotateCcw } from 'lucide-react';
import {
  formatMxn,
  offerPriceCents,
  type CatalogProduct,
  type DemoPromotion,
} from '@mesa-norte/contracts';
import type { SavedLine } from '@/lib/restia-app';

/** Promociones que hoy se descuentan solas */
export function StorePromos({ promotions }: { promotions: readonly DemoPromotion[] }) {
  if (promotions.length === 0) return null;
  return (
    <section
      aria-label="Promociones de hoy"
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-[var(--sf-accent)] px-5 py-4 text-[var(--sf-on-accent)]"
    >
      <p className="flex items-center gap-2 text-sm font-bold">
        <BadgePercent className="h-6 w-6 shrink-0" aria-hidden="true" />
        Hoy en promoción
      </p>
      <ul className="flex min-w-0 flex-wrap gap-x-8 gap-y-2">
        {promotions.map((p) => (
          <li key={p.id} className="min-w-0">
            <p className="break-words text-lg font-extrabold leading-tight">{p.label}</p>
            {p.description && <p className="break-words text-sm">{p.description}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Repite el último pedido hecho en este dispositivo */
export function StoreReorder({
  lines,
  onRepeat,
}: {
  lines: readonly SavedLine[];
  onRepeat: () => void;
}) {
  return (
    <section
      aria-label="Tu último pedido"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DFE5E8] bg-white p-4"
    >
      <div className="min-w-[180px] flex-1">
        <h2 className="text-base font-extrabold">Tu último pedido</h2>
        <p className="break-words text-sm text-[#48606A]">
          {lines.map((l) => `${l.quantity} ${l.name}`).join(', ')}
        </p>
      </div>
      <button
        type="button"
        onClick={onRepeat}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--sf-primary)] px-5 text-sm font-bold text-[var(--sf-on-primary)] hover:opacity-90 sm:w-auto"
      >
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
        Pedir otra vez
      </button>
    </section>
  );
}

/** El cliente ya ganó un regalo: se agrega con un toque y sale gratis */
export function CartGift({
  label,
  product,
  quantity,
  onAdd,
}: {
  label: string;
  product: CatalogProduct;
  quantity: number;
  onAdd: () => void;
}) {
  return (
    <section
      aria-label="Tu regalo"
      className="flex items-center gap-3 rounded-xl bg-[var(--sf-accent)] p-3 text-[var(--sf-on-accent)]"
    >
      <Gift className="h-6 w-6 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 break-words text-sm">
        <span className="block font-extrabold">
          Te falta tu regalo: {quantity} × {product.name}
        </span>
        {label}
      </p>
      <button
        type="button"
        onClick={onAdd}
        className="min-h-[44px] shrink-0 rounded-xl bg-white px-4 text-sm font-bold text-[var(--sf-ink)]"
      >
        Agregar gratis
      </button>
    </section>
  );
}

/** Lo que suele faltar en un pedido, antes de pagar */
export function CartSuggestions({
  products,
  promotions,
  onAdd,
}: {
  products: readonly CatalogProduct[];
  promotions: readonly DemoPromotion[];
  onAdd: (product: CatalogProduct) => void;
}) {
  if (products.length === 0) return null;
  return (
    <section aria-label="¿Le agregas algo?" className="space-y-2 rounded-xl bg-[var(--sf-soft)] p-3">
      <h3 className="text-sm font-extrabold text-[var(--sf-ink)]">¿Le agregas…?</h3>
      <ul className="space-y-2">
        {products.map((p) => (
          <li key={p.id} className="flex items-center gap-3">
            {p.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.imageUrl} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
            )}
            <p className="min-w-0 flex-1 text-sm">
              <span className="block break-words font-bold">{p.name}</span>
              <span className="tabular-nums">
                {formatMxn(offerPriceCents(promotions, p, p.basePriceCents))}
              </span>
            </p>
            <button
              type="button"
              onClick={() => onAdd(p)}
              aria-label={`Agregar también ${p.name}`}
              className="min-h-[44px] shrink-0 rounded-xl border border-[var(--sf-ink)] bg-white px-4 text-sm font-bold text-[var(--sf-ink)]"
            >
              Agregar
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
