import type {
  AppliedBenefit,
  DemoPromotion,
  OrderItem,
  PromotionGift,
  PromotionScope,
} from './index';
import type { CatalogProduct } from './catalog';

type ScopedItem = Partial<
  Pick<OrderItem, 'productId' | 'categoryId' | 'subcategory' | 'eligibleForPromos'>
>;

const plain = (text: string | null | undefined) => (text ?? '').trim().toLowerCase();

export function hasPromotionScope(scope: PromotionScope): boolean {
  return Boolean(
    scope.applicableCategories?.length ||
      scope.applicableProductIds?.length ||
      scope.applicableSubcategories?.some((s) => s.trim()),
  );
}

export function promotionIncludes(scope: PromotionScope, item: ScopedItem): boolean {
  if (item.productId && scope.applicableProductIds?.includes(item.productId)) return true;
  if (item.eligibleForPromos === false) return false;
  if (!hasPromotionScope(scope)) return true;
  if (item.categoryId && scope.applicableCategories?.includes(item.categoryId)) return true;
  const sub = plain(item.subcategory);
  return sub !== '' && (scope.applicableSubcategories ?? []).some((s) => plain(s) === sub);
}

/** Lo que guarda una línea de pedido para poder evaluar promociones */
export function promoFieldsOf(product: CatalogProduct | undefined) {
  return {
    subcategory: product?.subcategory ?? null,
    categoryId: product?.categoryId ?? null,
    eligibleForPromos: product?.eligibleForPromos !== false,
  };
}

export function benefitOfPromotion(
  promo: Pick<DemoPromotion, 'label' | 'percent' | 'fixedCents' | 'buyQty' | 'payQty' | 'gift'> &
    PromotionScope,
): AppliedBenefit {
  return {
    type: 'promocion',
    label: promo.label,
    percent: promo.percent,
    fixedCents: promo.fixedCents,
    buyQty: promo.buyQty,
    payQty: promo.payQty,
    gift: promo.gift,
    applicableCategories: promo.applicableCategories,
    applicableSubcategories: promo.applicableSubcategories,
    applicableProductIds: promo.applicableProductIds,
  };
}

type GiftOffer = Pick<DemoPromotion, 'gift'> & PromotionScope;

type GiftTarget = Pick<PromotionGift, 'productId' | 'categories' | 'subcategories'>;

/** El regalo es cualquier producto de ciertas categorías, no uno fijo */
export const isGiftChoice = (gift: GiftTarget): boolean =>
  Boolean(gift.categories?.length || gift.subcategories?.length);

export function isGiftItem(gift: GiftTarget, item: ScopedItem): boolean {
  return isGiftChoice(gift)
    ? promotionIncludes(
        { applicableCategories: gift.categories, applicableSubcategories: gift.subcategories },
        item,
      )
    : item.productId === gift.productId;
}

/**
 * Cuántas piezas del regalo salen gratis si la cuenta tuviera `extra` piezas más de él.
 * Salen gratis las más baratas.
 */
function freeGifts(items: readonly OrderItem[], offer: GiftOffer, extra = 0) {
  const gift = offer.gift!;
  const perGift = Math.max(1, gift.buyQty);
  let bought = 0;
  const pieces: Array<{ cents: number; counts: boolean }> = [];
  for (const item of items) {
    // Un regalo que también participa cuenta como compra cuando se paga
    const counts = promotionIncludes(offer, item);
    if (!isGiftItem(gift, item)) {
      if (counts) bought += item.quantity;
      continue;
    }
    const cents = Math.max(0, Math.min(item.unitPriceCents, item.minPriceCents ?? item.unitPriceCents));
    for (let i = 0; i < item.quantity; i += 1) pieces.push({ cents, counts });
  }
  const extraCounts = pieces.some((p) => p.counts);
  for (let i = 0; i < extra; i += 1) pieces.push({ cents: 0, counts: extraCounts });
  pieces.sort((a, b) => a.cents - b.cents);

  let quantity = pieces.length;
  const paid = () => bought + pieces.slice(quantity).filter((p) => p.counts).length;
  while (quantity > 0 && paid() < quantity * perGift) quantity -= 1;
  return { quantity, cents: pieces.slice(0, quantity).reduce((sum, p) => sum + p.cents, 0) };
}

export function giftDiscount(
  items: readonly OrderItem[],
  offer: GiftOffer,
): { cents: number; quantity: number } {
  return offer.gift ? freeGifts(items, offer) : { cents: 0, quantity: 0 };
}

/** Regalos ganados que faltan en la cuenta */
export function pendingGifts(items: readonly OrderItem[], offer: GiftOffer): number {
  if (!offer.gift || items.length === 0) return 0;
  const now = freeGifts(items, offer).quantity;
  let pending = 0;
  while (pending < 50 && freeGifts(items, offer, pending + 1).quantity >= now + pending + 1) pending += 1;
  return pending;
}
