import { BadRequestException } from '@nestjs/common';
import { subcategoriesOf, type DemoPromotion } from '@mesa-norte/contracts';
import type { PersistedTenantDatabase } from '../store/seed-data';

/** Quita de las promociones lo que ya no existe; nunca deja que una pase a cubrir todo el menú */
export function cleanPromotions(
  db: PersistedTenantDatabase,
  organizationId: string,
  list: DemoPromotion[],
): DemoPromotion[] {
  const products = db.productsByOrg[organizationId] ?? [];
  const categories = db.categoriesByOrg[organizationId] ?? [];
  return list.slice(0, 200).map((promo) => {
    const applicableCategories = (promo.applicableCategories ?? []).filter((id) =>
      categories.some((c) => c.id === id),
    );
    const applicableProductIds = (promo.applicableProductIds ?? []).filter((id) =>
      products.some((p) => p.id === id),
    );
    const before =
      (promo.applicableCategories?.length ?? 0) + (promo.applicableProductIds?.length ?? 0);
    if (
      before > 0 &&
      applicableCategories.length + applicableProductIds.length === 0 &&
      !promo.applicableSubcategories?.length
    ) {
      throw new BadRequestException(
        `Los productos de la promoción «${promo.label}» ya no existen. Vuelve a elegirlos.`,
      );
    }
    const clean: DemoPromotion = { ...promo, applicableCategories, applicableProductIds };
    if (!promo.gift) return clean;

    const giftCategories = categories.filter((c) => promo.gift!.categories?.includes(c.id));
    const giftSubcategories = (promo.gift.subcategories ?? []).filter((s) =>
      categories.some((c) =>
        subcategoriesOf(c, products).some((x) => x.toLowerCase() === s.trim().toLowerCase()),
      ),
    );
    const choice = giftCategories.length + giftSubcategories.length > 0;
    const gift = choice ? null : products.find((p) => p.id === promo.gift!.productId);
    if (!choice && !gift) {
      throw new BadRequestException(`Elige el producto o la categoría de regalo de «${promo.label}».`);
    }
    if (gift?.allowSellAlone === false) {
      throw new BadRequestException(
        `Activa «Permitir vender solo» en «${gift.name}» para poder agregarlo a la cuenta como regalo.`,
      );
    }
    const buyQty = Math.round(Number(promo.gift.buyQty));
    if (!(buyQty >= 1 && buyQty <= 50)) {
      throw new BadRequestException(`Revisa cuántas piezas hay que comprar en «${promo.label}».`);
    }
    return {
      ...clean,
      gift: gift
        ? { productId: gift.id, buyQty }
        : {
            productId: '',
            categories: giftCategories.map((c) => c.id),
            subcategories: giftSubcategories,
            name: `un producto de ${[...giftCategories.map((c) => c.name), ...giftSubcategories].join(' o ')}`,
            buyQty,
          },
      // Un solo tipo de beneficio por promoción
      percent: undefined,
      fixedCents: undefined,
      buyQty: undefined,
      payQty: undefined,
    };
  });
}
