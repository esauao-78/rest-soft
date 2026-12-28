import {
  formatMxn,
  type CatalogCategory,
  type CatalogProduct,
  type DemoCoupon,
} from '@mesa-norte/contracts';
import { formatDateMx } from '@/components/common/DateInputMx';

export const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** «03-14» → «14 de marzo» */
export function formatBirthday(birthday: string): string {
  const [month, day] = birthday.split('-').map(Number);
  return `${day} de ${MONTHS[(month ?? 1) - 1]}`;
}

/** «2027-01-05» → «5 de enero de 2027» */
export const longDate = (iso: string): string =>
  `${formatBirthday(iso.slice(5))} de ${iso.slice(0, 4)}`;

/** Qué regala o descuenta el cupón */
export function describeCoupon(
  coupon: DemoCoupon,
  products: readonly Pick<CatalogProduct, 'id' | 'name'>[],
  categories: readonly Pick<CatalogCategory, 'id' | 'name'>[],
): string {
  const names = (ids: string[] | undefined, from: readonly { id: string; name: string }[]) =>
    (ids ?? []).map((id) => from.find((x) => x.id === id)?.name).filter(Boolean);
  if (coupon.freeItem === 'product') {
    const list = names(coupon.freeProductIds, products);
    return list.length > 0 ? `1 ${list.join(' o ')} gratis` : 'Producto gratis';
  }
  if (coupon.freeItem === 'dish') {
    const list = names(coupon.freeCategories, categories);
    return `Un platillo gratis${list.length > 0 ? ` de ${list.join(', ')}` : ''}`;
  }
  return coupon.percent
    ? `${coupon.percent}% de descuento`
    : `${formatMxn(coupon.fixedCents ?? 0)} de descuento`;
}

/** Condiciones para usarlo */
export function describeCouponRules(coupon: DemoCoupon): string[] {
  const days = coupon.birthdayWindowDays ?? 0;
  const from = coupon.startDate && formatDateMx(coupon.startDate);
  const to = coupon.endDate && formatDateMx(coupon.endDate);
  return [
    coupon.birthdayOnly &&
      (days > 0
        ? `En su cumpleaños, hasta ${days} días antes o después, una vez al año`
        : 'Solo el día de su cumpleaños, una vez al año'),
    coupon.oncePerCustomer && 'Una vez por cliente',
    coupon.maxDiscountCents && `Descuento máximo de ${formatMxn(coupon.maxDiscountCents)}`,
    coupon.minPurchaseCents && `Consumo mínimo de ${formatMxn(coupon.minPurchaseCents)}`,
    from && to ? `Del ${from} al ${to}` : from ? `Desde el ${from}` : to && `Hasta el ${to}`,
    coupon.requiresManager && 'Pide PIN de gerente',
  ].filter((rule): rule is string => Boolean(rule));
}
