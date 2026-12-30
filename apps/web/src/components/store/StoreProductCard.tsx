import { Clock, UtensilsCrossed } from 'lucide-react';
import {
  formatMxn,
  offerIncludes,
  offerPriceCents,
  requiredChoices,
  type CatalogProduct,
  type DemoPromotion,
} from '@mesa-norte/contracts';

export const hasExtras = (product: CatalogProduct) =>
  product.variants.length > 0 ||
  product.modifierGroups.some((g) => g.options.some((o) => o.available !== false));

/** Sin elegir algo (tamaño u opción obligatoria) no se puede agregar */
export const needsChoice = (product: CatalogProduct) =>
  product.variants.length > 0 || product.modifierGroups.some((g) => requiredChoices(g) > 0);

export function StoreProductCard({
  product: p,
  inCart = 0,
  withPhoto = true,
  promotions = [],
  onAdd,
  onExtras,
}: {
  product: CatalogProduct;
  inCart?: number;
  /** false cuando ningún platillo de la sección tiene foto: la tarjeta queda más baja */
  withPhoto?: boolean;
  promotions?: readonly DemoPromotion[];
  onAdd?: () => void;
  onExtras?: () => void;
}) {
  const priceCents = offerPriceCents(promotions, p, p.basePriceCents);
  const quantityPromo = promotions.find((o) => o.buyQty && o.payQty && offerIncludes(o, p));
  const withGift = promotions.some((o) => o.gift && o.gift.productId !== p.id && offerIncludes(o, p));
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-[#DFE5E8] bg-white shadow-sm transition-shadow hover:shadow-md">
      {withPhoto && (
        <div className="aspect-[3/2] w-full overflow-hidden bg-[var(--sf-soft)]">
          {p.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={p.imageUrl}
              alt={p.name}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[var(--sf-ink)]/35">
              <UtensilsCrossed className="h-10 w-10" aria-hidden="true" />
            </div>
          )}
        </div>
      )}
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex-1 space-y-1.5">
          <h3 className="text-base font-extrabold uppercase leading-snug text-[var(--sf-ink)]">
            {p.name}
          </h3>
          {p.description && <p className="text-sm text-[#48606A]">{p.description}</p>}
          {p.isCombo && p.comboItems.length > 0 && (
            <p className="text-sm text-[#48606A]">
              <span className="font-semibold">Incluye:</span> {p.comboItems.join(', ')}
            </p>
          )}
          {p.prepTimeMinutes && p.prepTimeMinutes > 0 ? (
            <p className="flex items-center gap-1 text-xs text-[#48606A]">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {p.prepTimeMinutes} min aprox.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap items-baseline gap-x-2 tabular-nums text-[#162A32]">
            {priceCents < p.basePriceCents && (
              <s className="text-sm text-[#48606A]">
                <span className="sr-only">Antes </span>
                {formatMxn(p.basePriceCents)}
              </s>
            )}
            <span className="text-lg font-extrabold">{formatMxn(priceCents)}</span>
          </span>
          {quantityPromo && (
            <span className="rounded-md bg-[var(--sf-accent)] px-2 py-1 text-xs font-bold text-[var(--sf-on-accent)]">
              {quantityPromo.buyQty}x{quantityPromo.payQty}
            </span>
          )}
          {withGift && (
            <span className="rounded-md bg-[var(--sf-accent)] px-2 py-1 text-xs font-bold text-[var(--sf-on-accent)]">
              Con regalo
            </span>
          )}
          {inCart > 0 && (
            <span className="rounded-md bg-[var(--sf-soft)] px-2 py-1 text-xs font-bold text-[var(--sf-ink)]">
              {inCart} en carrito
            </span>
          )}
        </div>
        <div className="flex gap-2">
          {hasExtras(p) && !needsChoice(p) && (
            <button
              type="button"
              onClick={onExtras}
              aria-label={`Elegir extras de ${p.name}`}
              className="min-h-[44px] rounded-xl border border-[#C3CDD2] bg-white px-3 text-sm font-bold text-[var(--sf-ink)]"
            >
              Extras
            </button>
          )}
          <button
            type="button"
            onClick={onAdd}
            aria-label={`+ Agregar ${p.name}`}
            className="min-h-[44px] flex-1 rounded-xl bg-[var(--sf-primary)] px-3 text-sm font-bold text-[var(--sf-on-primary)] hover:opacity-90"
          >
            + Agregar
          </button>
        </div>
      </div>
    </article>
  );
}
