import type { AppliedBenefit, DemoPromotion, OrderItem, PromotionScope } from './index';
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

/** Cuántas piezas del regalo salen gratis si la cuenta tuviera `extra` piezas más de él */
function freeGifts(items: readonly OrderItem[], offer: GiftOffer, extra = 0): number {
  const { productId, buyQty } = offer.gift!;
  const perGift = Math.max(1, buyQty);
  let gifts = extra;
  let bought = 0;
  // Un regalo que también participa cuenta como compra cuando se paga
  let giftCounts = false;
  for (const item of items) {
    if (item.productId !== productId) {
      if (promotionIncludes(offer, item)) bought += item.quantity;
      continue;
    }
    gifts += item.quantity;
    giftCounts ||= promotionIncludes(offer, item);
  }
  let free = gifts;
  while (free > 0 && bought + (giftCounts ? gifts - free : 0) < free * perGift) free -= 1;
  return free;
}

export function giftDiscount(
  items: readonly OrderItem[],
  offer: GiftOffer,
): { cents: number; quantity: number } {
  if (!offer.gift) return { cents: 0, quantity: 0 };
  const quantity = freeGifts(items, offer);
  const cents = items
    .filter((i) => i.productId === offer.gift!.productId)
    .flatMap((i) =>
      Array<number>(i.quantity).fill(
        Math.max(0, Math.min(i.unitPriceCents, i.minPriceCents ?? i.unitPriceCents)),
      ),
    )
    .sort((a, b) => a - b)
    .slice(0, quantity)
    .reduce((sum, price) => sum + price, 0);
  return { cents, quantity };
}

/** Regalos ganados que faltan en la cuenta */
export function pendingGifts(items: readonly OrderItem[], offer: GiftOffer): number {
  if (!offer.gift || items.length === 0) return 0;
  const now = freeGifts(items, offer);
  let pending = 0;
  while (pending < 50 && freeGifts(items, offer, pending + 1) >= now + pending + 1) pending += 1;
  return pending;
}
