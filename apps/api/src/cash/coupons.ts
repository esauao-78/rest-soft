import { randomUUID } from 'node:crypto';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  addDays,
  birthdayFromInput,
  calculateDiscountCents,
  calculatePersistedOrderSubtotalCents,
  couponIsActiveOn,
  daysFromBirthday,
  isBirthday,
  type CouponCheck,
  type CouponInput,
  type CouponItemChoice,
  type CustomerRecord,
  type DemoCoupon,
  type LoyaltyReward,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { localDate } from '../finance/bank-ledger';
import type { PersistedTenantDatabase } from '../store/seed-data';

/** Un beneficio de cumpleaños vuelve a estar disponible hasta el siguiente año */
const BIRTHDAY_COOLDOWN_DAYS = 300;

interface CouponContext {
  db: PersistedTenantDatabase;
  organizationId: string;
  branchId: string;
  order: PersistedOrder;
  customerId?: string | null;
  now?: Date;
}

interface ResolvedCoupon extends DemoCoupon {
  /** Premio por puntos: solo lo usa el cliente que lo canjeó, una vez */
  rewardOwnerId?: string;
  /** Premio que se puede canjear en ese momento por estos puntos */
  pointsCost?: number;
}

/** Código de un premio que todavía no se canjea; al aplicarlo se cambia por uno de un solo uso */
const redeemCode = (reward: Pick<LoyaltyReward, 'id'>) => `CANJE-${reward.id}`.toUpperCase();

const customersOf = (ctx: CouponContext) => ctx.db.customersByOrg[ctx.organizationId] ?? [];

/** Premio canjeado con puntos, convertido en un cupón de un solo uso */
function rewardCoupon(ctx: CouponContext, customer: CustomerRecord, code: string): ResolvedCoupon | null {
  if (!customer.assignedCoupons.includes(code)) return null;
  let reward = customer.rewardCoupons?.find((r) => r.code === code);
  if (!reward) {
    // Canjes anteriores a este registro: se reconocen por sus puntos
    const points = Number(/^PREMIO-(\d+)PTS-/.exec(code)?.[1]);
    const entry = (ctx.db.loyaltyLedgerByOrg[ctx.organizationId] ?? []).find((e) =>
      e.reference.includes(`(${code})`),
    );
    const rewards = ctx.db.loyaltyConfigByOrg[ctx.organizationId]?.rewards ?? [];
    const found =
      rewards.find((r) => r.pointsCost === points && entry?.reference.includes(r.name)) ??
      rewards.find((r) => r.pointsCost === points);
    if (!found) return null;
    reward = { ...found, code };
  }
  return {
    code,
    label: reward.name,
    description: 'Premio canjeado con puntos.',
    rewardOwnerId: customer.id,
    ...rewardBenefit(reward),
  };
}

const rewardBenefit = (reward: Pick<LoyaltyReward, 'rewardType' | 'productId' | 'discountCents'>) =>
  reward.rewardType === 'producto_gratis'
    ? { freeItem: 'product' as const, freeProductIds: reward.productId ? [reward.productId] : [] }
    : { fixedCents: reward.discountCents };

/** Premios del programa que se pueden canjear al cobrar */
function redeemableRewards(ctx: CouponContext): ResolvedCoupon[] {
  const config = ctx.db.loyaltyConfigByOrg[ctx.organizationId];
  if (!config?.enabled) return [];
  return config.rewards
    .filter((r) => r.active)
    .map((r) => ({
      code: redeemCode(r),
      label: r.name,
      description: 'Premio por puntos.',
      pointsCost: r.pointsCost,
      ...rewardBenefit(r),
    }));
}

/** Descuenta los puntos y entrega el premio como cupón de un solo uso */
export function redeemPoints(
  db: PersistedTenantDatabase,
  organizationId: string,
  customer: CustomerRecord,
  reward: LoyaltyReward,
): string {
  const code = `PREMIO-${reward.pointsCost}PTS-${randomUUID().slice(0, 6).toUpperCase()}`;
  const now = new Date().toISOString();
  customer.pointsBalance -= reward.pointsCost;
  customer.updatedAt = now;
  db.loyaltyLedgerByOrg[organizationId] = [
    {
      id: `loy-${randomUUID()}`,
      organizationId,
      customerId: customer.id,
      type: 'canje',
      pointsDelta: -reward.pointsCost,
      reference: `Canje: ${reward.name} (${code})`,
      eventKey: `redeem-${code}`,
      createdAt: now,
    },
    ...(db.loyaltyLedgerByOrg[organizationId] ?? []),
  ];
  customer.assignedCoupons = [code, ...customer.assignedCoupons];
  customer.rewardCoupons = [
    {
      code,
      name: reward.name,
      rewardType: reward.rewardType,
      productId: reward.productId,
      discountCents: reward.discountCents,
    },
    ...(customer.rewardCoupons ?? []),
  ];
  return code;
}

/**
 * Código con el que el cupón queda en la cuenta. Un premio sin canjear se canjea aquí, cuando
 * el cobro ya es válido; si la cuenta se cancela, el cliente conserva el premio como cupón.
 */
export function claimCoupon(ctx: CouponContext, coupon: CouponCheck): string {
  if (!coupon.pointsCost) return coupon.code;
  const customer = customersOf(ctx).find((c) => c.id === ctx.customerId);
  const reward = ctx.db.loyaltyConfigByOrg[ctx.organizationId]?.rewards.find(
    (r) => redeemCode(r) === coupon.code,
  );
  if (!customer || !reward) throw new NotFoundException('Premio no encontrado.');
  return redeemPoints(ctx.db, ctx.organizationId, customer, reward);
}

function findCoupon(ctx: CouponContext, rawCode: string): ResolvedCoupon | null {
  const code = rawCode.trim().toUpperCase();
  if (!code) return null;
  const coupon = (ctx.db.floorsByBranch[ctx.branchId]?.coupons ?? []).find(
    (c) => c.code.toUpperCase() === code,
  );
  if (coupon) return coupon;
  for (const customer of customersOf(ctx)) {
    const reward = rewardCoupon(ctx, customer, code);
    if (reward) return reward;
  }
  return redeemableRewards(ctx).find((r) => r.code === code) ?? null;
}

/** Fechas en que ya se usó el cupón en otra cuenta (cancelar o devolver todo lo libera) */
function usesOf(ctx: CouponContext, code: string, customerId: string | null): string[] {
  return ctx.db.branches
    .filter((b) => b.organizationId === ctx.organizationId)
    .flatMap((b) => ctx.db.ordersByBranch[b.id] ?? [])
    .filter(
      (o) =>
        o.id !== ctx.order.id &&
        o.coupon?.code === code &&
        (customerId === null || o.coupon.customerId === customerId) &&
        o.elaborationStatus !== 'cancelado' &&
        o.paymentStatus !== 'reembolsado',
    )
    .map((o) => o.coupon!.redeemedAt);
}

/** Platillos de la cuenta que el cupón puede regalar, del más caro al más barato */
function freeChoices(ctx: CouponContext, coupon: DemoCoupon): CouponItemChoice[] {
  const products = ctx.db.productsByOrg[ctx.organizationId] ?? [];
  const cap = coupon.maxDiscountCents ?? 0;
  return ctx.order.items
    .filter((item) => {
      if (item.elaborationStatus === 'cancelado' || item.quantity < 1 || item.unitPriceCents <= 0) {
        return false;
      }
      if (coupon.freeItem === 'product') {
        return (coupon.freeProductIds ?? []).includes(item.productId);
      }
      const product = products.find((p) => p.id === item.productId);
      const categories = coupon.freeCategories ?? [];
      return (
        product?.eligibleForPromos !== false &&
        (categories.length === 0 || (product !== undefined && categories.includes(product.categoryId)))
      );
    })
    .map((item) => ({
      lineId: item.id,
      name: item.name,
      discountCents: cap > 0 ? Math.min(cap, item.unitPriceCents) : item.unitPriceCents,
    }))
    .sort((a, b) => b.discountCents - a.discountCents);
}

function check(ctx: CouponContext, coupon: ResolvedCoupon, lineId?: string | null): CouponCheck {
  const base = {
    code: coupon.code,
    label: coupon.label,
    description: coupon.description,
    birthday: Boolean(coupon.birthdayOnly),
    requiresManager: Boolean(coupon.requiresManager),
    choices: [] as CouponItemChoice[],
    lineId: null as string | null,
    discountCents: 0,
    ...(coupon.pointsCost ? { pointsCost: coupon.pointsCost } : {}),
  };
  const refuse = (reason: string, fixable = false): CouponCheck => ({ ...base, reason, fixable });
  const branch = ctx.db.branches.find((b) => b.id === ctx.branchId);
  const today = localDate((ctx.now ?? new Date()).toISOString(), branch?.timezone ?? 'America/Mexico_City');
  const customer = customersOf(ctx).find((c) => c.id === ctx.customerId) ?? null;

  if (!couponIsActiveOn(coupon, today)) return refuse('Este cupón no está vigente hoy.');
  if (coupon.rewardOwnerId) {
    if (customer?.id !== coupon.rewardOwnerId) {
      return refuse('Este premio es de otro cliente. Elige al cliente que lo canjeó.');
    }
    if (usesOf(ctx, coupon.code, null).length > 0) return refuse('Este premio ya se usó.');
  }
  if (coupon.pointsCost) {
    if (!customer) return refuse('Elige primero al cliente para canjear este premio.');
    if (customer.pointsBalance < coupon.pointsCost) {
      return refuse(
        `${customer.name} tiene ${customer.pointsBalance} puntos y este premio cuesta ${coupon.pointsCost}.`,
      );
    }
  }
  if ((coupon.birthdayOnly || coupon.oncePerCustomer) && !customer) {
    return refuse('Elige primero al cliente para usar este cupón.');
  }
  if (coupon.birthdayOnly && customer) {
    if (!customer.birthday) {
      return refuse(`Falta el cumpleaños de ${customer.name}. Agrégalo en Clientes.`);
    }
    if (daysFromBirthday(customer.birthday, today) > (coupon.birthdayWindowDays ?? 0)) {
      return refuse(`Hoy no es el cumpleaños de ${customer.name}.`);
    }
    const limit = addDays(today, -BIRTHDAY_COOLDOWN_DAYS);
    if (usesOf(ctx, coupon.code, customer.id).some((at) => at.slice(0, 10) >= limit)) {
      return refuse(`${customer.name} ya usó su beneficio de cumpleaños de este año.`);
    }
  } else if (coupon.oncePerCustomer && customer && usesOf(ctx, coupon.code, customer.id).length > 0) {
    return refuse(`${customer.name} ya usó este cupón.`);
  }

  const subtotalCents = calculatePersistedOrderSubtotalCents(ctx.order.items);
  if (coupon.minPurchaseCents && subtotalCents < coupon.minPurchaseCents) {
    return refuse(`Pide un consumo mínimo de $${(coupon.minPurchaseCents / 100).toFixed(2)}.`, true);
  }

  if (coupon.freeItem) {
    const choices = freeChoices(ctx, coupon);
    if (choices.length === 0) {
      const names = (ctx.db.productsByOrg[ctx.organizationId] ?? [])
        .filter((p) => coupon.freeProductIds?.includes(p.id))
        .map((p) => p.name);
      return refuse(
        coupon.freeItem === 'product' && names.length > 0
          ? `Agrega a la cuenta el producto gratis: ${names.join(' o ')}.`
          : 'La cuenta no tiene un platillo que participe.',
        true,
      );
    }
    const chosen = choices.find((c) => c.lineId === lineId) ?? choices[0]!;
    return {
      ...base,
      choices,
      lineId: chosen.lineId,
      discountCents: Math.min(subtotalCents, chosen.discountCents),
      reason: null,
      fixable: false,
    };
  }

  const products = ctx.db.productsByOrg[ctx.organizationId] ?? [];
  const cents = calculateDiscountCents({
    orderItems: ctx.order.items
      .filter((i) => i.elaborationStatus !== 'cancelado')
      .map((i) => ({
        ...i,
        eligibleForPromos: products.find((p) => p.id === i.productId)?.eligibleForPromos !== false,
      })),
    discountCents: 0,
    appliedBenefit: {
      type: 'cupon',
      label: coupon.label,
      percent: coupon.percent,
      fixedCents: coupon.fixedCents,
    },
  });
  if (cents <= 0) return refuse('El cupón no aplica a los productos de esta cuenta.');
  const cap = coupon.maxDiscountCents ?? 0;
  return {
    ...base,
    discountCents: cap > 0 ? Math.min(cap, cents) : cents,
    reason: null,
    fixable: false,
  };
}

/** Revisa un código contra la cuenta; `reason` dice por qué no aplica */
export function checkCoupon(
  ctx: CouponContext,
  code: string,
  lineId?: string | null,
): CouponCheck {
  const coupon = findCoupon(ctx, code);
  if (!coupon) throw new NotFoundException(`No existe el cupón «${code.trim().toUpperCase()}».`);
  return check(ctx, coupon, lineId);
}

/** Cupones que le tocan a este cliente: sus premios, los que le alcanzan por puntos y, si es su día, los de cumpleaños */
export function customerCoupons(ctx: CouponContext): CouponCheck[] {
  const customer = customersOf(ctx).find((c) => c.id === ctx.customerId);
  if (!customer) return [];
  const birthday = (ctx.db.floorsByBranch[ctx.branchId]?.coupons ?? [])
    .filter((c) => c.birthdayOnly)
    .map((c) => check(ctx, c))
    // Si no es su cumpleaños no hay nada que ofrecer; si falta el producto, se avisa
    .filter((c) => !c.reason || c.fixable);
  const assigned = customer.assignedCoupons
    .map((code) => findCoupon(ctx, code))
    .filter((c): c is ResolvedCoupon => c !== null && !c.birthdayOnly)
    .map((c) => check(ctx, c))
    .filter((c) => c.reason !== 'Este premio ya se usó.');
  const redeemable = redeemableRewards(ctx)
    .filter((r) => (r.pointsCost ?? 0) <= customer.pointsBalance)
    .map((r) => check(ctx, r));
  return [...birthday, ...assigned, ...redeemable];
}

const cents = (value: unknown) => {
  const n = Math.round(Number(value) || 0);
  return n > 0 ? n : undefined;
};
const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
const isoDate = (value: unknown) =>
  /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '')) ? String(value) : undefined;

/** Deja solo datos válidos antes de guardar los cupones de una sucursal */
export function cleanCoupons(
  db: PersistedTenantDatabase,
  organizationId: string,
  list: CouponInput[],
): DemoCoupon[] {
  const products = db.productsByOrg[organizationId] ?? [];
  const seen = new Set<string>();
  return list.slice(0, 200).map((raw) => {
    const code = text(raw.code, 30).toUpperCase().replace(/\s+/g, '');
    if (!code) throw new BadRequestException('Escribe el código del cupón.');
    if (seen.has(code)) throw new BadRequestException(`El código ${code} está repetido.`);
    seen.add(code);
    const freeItem = raw.freeItem === 'product' || raw.freeItem === 'dish' ? raw.freeItem : undefined;
    const freeProductIds = (raw.freeProductIds ?? []).filter((id) => products.some((p) => p.id === id));
    const percent = Math.min(100, Math.max(0, Number(raw.percent) || 0));
    const fixedCents = cents(raw.fixedCents);
    if (freeItem === 'product' && freeProductIds.length === 0) {
      throw new BadRequestException(`Elige el producto gratis del cupón ${code}.`);
    }
    if (!freeItem && !percent && !fixedCents) {
      throw new BadRequestException(`El cupón ${code} necesita un descuento mayor a 0.`);
    }
    const startDate = isoDate(raw.startDate);
    const endDate = isoDate(raw.endDate);
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException(`Las fechas del cupón ${code} están al revés.`);
    }
    return {
      code,
      label: text(raw.label, 60) || `Cupón ${code}`,
      description: text(raw.description, 160),
      ...(freeItem
        ? {
            freeItem,
            ...(freeItem === 'product'
              ? { freeProductIds }
              : { freeCategories: (raw.freeCategories ?? []).map((c) => text(c, 80)).filter(Boolean) }),
          }
        : percent
          ? { percent }
          : { fixedCents }),
      maxDiscountCents: cents(raw.maxDiscountCents),
      minPurchaseCents: cents(raw.minPurchaseCents),
      startDate,
      endDate,
      birthdayOnly: Boolean(raw.birthdayOnly),
      birthdayWindowDays: raw.birthdayOnly
        ? Math.min(31, Math.max(0, Math.round(Number(raw.birthdayWindowDays) || 0)))
        : undefined,
      oncePerCustomer: Boolean(raw.oncePerCustomer) && !raw.birthdayOnly,
      requiresManager: Boolean(raw.requiresManager),
    };
  });
}

/** Valida un cumpleaños capturado; vacío lo borra */
export function parseBirthday(value: string | null | undefined): string | null {
  const clean = birthdayFromInput(value);
  if (clean !== null && !isBirthday(clean)) {
    throw new BadRequestException('El día y el mes del cumpleaños no son válidos.');
  }
  return clean;
}

