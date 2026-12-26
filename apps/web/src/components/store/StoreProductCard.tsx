import { Clock, UtensilsCrossed } from 'lucide-react';
import { formatMxn, type CatalogProduct } from '@mesa-norte/contracts';

export const hasExtras = (product: CatalogProduct) =>
  product.variants.length > 0 ||
  product.modifierGroups.some((g) => g.options.some((o) => o.available !== false));

export function StoreProductCard({
  product: p,
  inCart = 0,
  onAdd,
}: {
  product: CatalogProduct;
  inCart?: number;
  onAdd?: () => void;
}) {
  return (
    <div className="flex flex-col justify-between overflow-hidden rounded-xl border border-[#DFE5E8] bg-white shadow-2xs">
      <div className="relative h-36 w-full bg-[var(--sf-soft)]">
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-[#48606A]/70">
            <UtensilsCrossed className="h-7 w-7" aria-hidden="true" />
            <span className="text-[11px] font-semibold">Sin imagen</span>
          </div>
        )}
        {p.prepTimeMinutes && p.prepTimeMinutes > 0 ? (
          <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[var(--sf-ink)] shadow-xs backdrop-blur-xs">
            <Clock className="h-3 w-3" aria-hidden="true" />~{p.prepTimeMinutes} min
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col justify-between p-4">
        <div>
          <h3 className="text-sm font-extrabold text-[#162A32]">{p.name}</h3>
          <p className="mt-1 text-xs text-[#48606A]">{p.description}</p>
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className="font-mono text-sm font-extrabold text-[var(--sf-ink)]">
            {formatMxn(p.basePriceCents)}
          </span>
          <div className="flex items-center gap-1.5">
            {inCart > 0 && (
              <span className="rounded-md bg-[var(--sf-soft)] px-2 py-1 font-mono text-xs font-extrabold text-[var(--sf-ink)]">
                {inCart} en carrito
              </span>
            )}
            <button
              type="button"
              onClick={onAdd}
              className="h-8 rounded-lg bg-[var(--sf-primary)] px-3 text-xs font-bold text-[var(--sf-on-primary)]"
            >
              {hasExtras(p) ? '+ Elegir extras' : '+ Agregar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
