import type { DemoCoupon } from './index';

/** Cumpleaños como MM-DD: basta el día y el mes */
export function isBirthday(value: string): boolean {
  const match = /^(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [month, day] = [Number(match[1]), Number(match[2])];
  // 2024 es bisiesto: acepta el 29 de febrero
  const date = new Date(Date.UTC(2024, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function birthdayFromInput(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

/** Días entre hoy (AAAA-MM-DD) y el cumpleaños más cercano, antes o después */
export function daysFromBirthday(birthday: string, today: string): number {
  const [month, day] = birthday.split('-').map(Number) as [number, number];
  const [year, ...rest] = today.split('-').map(Number) as [number, number, number];
  const now = Date.UTC(year, rest[0]! - 1, rest[1]);
  return Math.min(
    ...[year - 1, year, year + 1].map((y) => {
      const leap = new Date(Date.UTC(y, 1, 29)).getUTCMonth() === 1;
      // Quien nació el 29 de febrero celebra el 28 en años normales
      const d = month === 2 && day === 29 && !leap ? 28 : day;
      return Math.abs(Math.round((Date.UTC(y, month - 1, d) - now) / 86_400_000));
    }),
  );
}

export function couponIsActiveOn(
  coupon: Pick<DemoCoupon, 'startDate' | 'endDate'>,
  today: string,
): boolean {
  return (
    (!coupon.startDate || today >= coupon.startDate) && (!coupon.endDate || today <= coupon.endDate)
  );
}

/** Cupones con condiciones que solo la caja puede comprobar */
export function couponNeedsCheckout(coupon: DemoCoupon): boolean {
  return Boolean(
    coupon.freeItem ||
      coupon.birthdayOnly ||
      coupon.oncePerCustomer ||
      coupon.requiresManager ||
      coupon.minPurchaseCents ||
      coupon.maxDiscountCents ||
      coupon.startDate ||
      coupon.endDate,
  );
}

/** Lo que envía el formulario de cupones; el servidor valida y completa */
export type CouponInput = Omit<DemoCoupon, 'label' | 'description'> & {
  label?: string;
  description?: string;
};

export interface CouponItemChoice {
  lineId: string;
  name: string;
  discountCents: number;
}

export interface CouponCheck {
  code: string;
  label: string;
  description: string;
  birthday: boolean;
  requiresManager: boolean;
  discountCents: number;
  /** Platillos entre los que se puede elegir cuál es gratis */
  choices: CouponItemChoice[];
  /** Platillo que se regala con este cálculo */
  lineId: string | null;
  /** Por qué no se puede usar; null = aplica */
  reason: string | null;
  /** Se resuelve cambiando la cuenta (agregar el producto, llegar al mínimo) */
  fixable: boolean;
  /** Premio sin canjear: cuesta estos puntos, que se descuentan al aplicarlo */
  pointsCost?: number;
}

/** Cupón usado en una cuenta */
export interface OrderCoupon {
  code: string;
  label: string;
  customerId: string | null;
  redeemedAt: string;
}
