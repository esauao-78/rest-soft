import {
  calculateDiscountCents,
  isPromotionActiveOnDate,
  promotionRequiresManager,
  type DemoPromotion,
} from './index';
import type { CatalogProduct } from './catalog';

type Offer = Pick<
  DemoPromotion,
  'label' | 'percent' | 'fixedCents' | 'buyQty' | 'payQty' | 'applicableSubcategories'
>;
type OfferProduct = Pick<CatalogProduct, 'subcategory' | 'eligibleForPromos'>;

export interface StoreOfferLine extends OfferProduct {
  unitPriceCents: number;
  quantity: number;
}

/** Promociones que la tienda en línea aplica sola hoy, según la fecha del restaurante */
export function storePromotions(
  promotions: readonly DemoPromotion[],
  timezone: string,
  now: Date = new Date(),
): DemoPromotion[] {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: timezone })
    .format(now)
    .split('-')
    .map(Number);
  const today = new Date(y!, m! - 1, d!, 12);
  return promotions.filter(
    (promo) =>
      promo.onlineStore === true &&
      !promotionRequiresManager(promo) &&
      isPromotionActiveOnDate(promo, today),
  );
}

export function offerIncludes(offer: Offer, product: OfferProduct): boolean {
  if (product.eligibleForPromos === false) return false;
  const only = (offer.applicableSubcategories ?? [])
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return only.length === 0 || only.includes((product.subcategory ?? '').trim().toLowerCase());
}

const isPercent = (offer: Offer): boolean => !offer.buyQty && (offer.percent ?? 0) > 0;

/** El mejor porcentaje de un producto; cada producto recibe una sola promoción */
export function bestPercentOffer<T extends Offer>(offers: readonly T[], product: OfferProduct): T | null {
  return (
    offers
      .filter((o) => isPercent(o) && offerIncludes(o, product))
      .sort((a, b) => b.percent! - a.percent!)[0] ?? null
  );
}

/** Precio con la promoción de porcentaje; es el mismo que se cobra por pieza */
export function offerPriceCents(
  offers: readonly Offer[],
  product: OfferProduct,
  priceCents: number,
): number {
  const percent = Math.min(100, bestPercentOffer(offers, product)?.percent ?? 0);
  return priceCents - Math.round((priceCents * percent) / 100);
}

/**
 * Descuento de un carrito: los porcentajes de cada producto o una sola promoción de cantidad
 * o monto fijo, lo que más convenga al cliente. No se suman entre sí.
 */
export function storeDiscount(
  lines: readonly StoreOfferLine[],
  offers: readonly Offer[],
): { cents: number; label: string | null } {
  const used = new Set<string>();
  let cents = 0;
  for (const line of lines) {
    const off = line.unitPriceCents - offerPriceCents(offers, line, line.unitPriceCents);
    if (off <= 0) continue;
    cents += off * line.quantity;
    used.add(bestPercentOffer(offers, line)!.label);
  }
  let best = { cents, label: used.size > 0 ? [...used].join(' + ').slice(0, 90) : null };
  for (const offer of offers) {
    if (isPercent(offer)) continue;
    const { label, fixedCents, buyQty, payQty, applicableSubcategories } = offer;
    const total = calculateDiscountCents({
      orderItems: lines.map((line, index) => ({
        id: String(index),
        productId: '',
        name: '',
        note: '',
        isDraft: false,
        ...line,
      })),
      discountCents: 0,
      appliedBenefit: { type: 'promocion', label, fixedCents, buyQty, payQty, applicableSubcategories },
    });
    if (total > best.cents) best = { cents: total, label };
  }
  return best;
}
