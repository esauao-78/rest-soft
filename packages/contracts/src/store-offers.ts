import {
  calculateDiscountCents,
  isPromotionActiveOnDate,
  promotionRequiresManager,
  type DemoPromotion,
  type OrderItem,
  type PromotionGift,
  type PromotionScope,
} from './index';
import { benefitOfPromotion, pendingGifts, promotionIncludes } from './promotion-rules';
import type { CatalogProduct } from './catalog';

type Offer = Pick<DemoPromotion, 'label' | 'percent' | 'fixedCents' | 'buyQty' | 'payQty' | 'gift'> &
  PromotionScope;
type OfferProduct = Partial<Pick<CatalogProduct, 'id' | 'subcategory' | 'eligibleForPromos'>> & {
  categoryId?: string | null;
};

export interface StoreOfferLine extends OfferProduct {
  unitPriceCents: number;
  quantity: number;
  /** Precio sin extras: es lo que cubre un regalo */
  minPriceCents?: number;
}

const itemsOf = (lines: readonly StoreOfferLine[]): OrderItem[] =>
  lines.map(({ id, ...line }, index) => ({
    id: String(index),
    productId: id ?? '',
    name: '',
    note: '',
    isDraft: false,
    ...line,
  }));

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
  return promotionIncludes(offer, { ...product, productId: product.id });
}

const isPercent = (offer: Offer): boolean =>
  !offer.buyQty && !offer.gift && (offer.percent ?? 0) > 0;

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
 * Descuento de un carrito: los porcentajes de cada producto o una sola promoción de cantidad,
 * regalo o monto fijo, lo que más convenga al cliente. No se suman entre sí.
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
  const orderItems = itemsOf(lines);
  for (const offer of offers) {
    if (isPercent(offer)) continue;
    const total = calculateDiscountCents({
      orderItems,
      discountCents: 0,
      appliedBenefit: benefitOfPromotion(offer),
    });
    if (total > best.cents) best = { cents: total, label: offer.label };
  }
  return best;
}

/** Regalo que el cliente ya ganó y todavía no está en su carrito */
export function storePendingGift(
  lines: readonly StoreOfferLine[],
  offers: readonly Offer[],
): { gift: PromotionGift; label: string; quantity: number } | null {
  for (const offer of offers) {
    const quantity = pendingGifts(itemsOf(lines), offer);
    if (quantity > 0) return { gift: offer.gift!, label: offer.label, quantity };
  }
  return null;
}
