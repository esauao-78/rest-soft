import {
  benefitOfPromotion,
  giftDiscount,
  hasPromotionScope,
  promotionIncludes,
} from './promotion-rules';

export * from './identity';
export * from './catalog';
export * from './orders';
export * from './kds';
export * from './cash';
export * from './printing';
export * from './inventory';
export * from './finance';
export * from './finance-suite';
export * from './crm';
export * from './commerce';
export * from './store-design';
export * from './store-directory';
export * from './ai-whatsapp';
export * from './payments-cfdi';
export * from './saas-billing';
export * from './ops';
export * from './pilot';
export * from './hr';
export * from './attendance';
export * from './costing';
export * from './hr-schedules';
export * from './hr-incidents';
export * from './hr-payroll';
export * from './hr-portal';
export * from './equipment';
export * from './facturama-csd';
export * from './accounting';
export * from './fiscal-cycle';
export * from './cfdi-vault';
export * from './bank-reconciliation';
export * from './tax-workpapers';
export * from './portfolio';
export * from './v4-logistics';
export * from './v3-accounting-suite';
export * from './coupons';
export * from './invoicing';

export type TableStatus = 'libre' | 'ocupada' | 'reservada' | 'cuenta_solicitada';

export type TableShape = 'square' | 'round';

export type TableSize = 'chica' | 'mediana' | 'grande';

export type AreaId = string;

export type BenefitType =
  | 'descuento_porcentaje'
  | 'descuento_fijo'
  | 'cupon'
  | 'promocion';

/**
 * Productos que participan en una promoción. Basta con cumplir una de las listas;
 * sin ninguna, participa todo el menú.
 */
export interface PromotionScope {
  /** Id de las categorías completas */
  applicableCategories?: string[];
  /** Nombre de las subcategorías */
  applicableSubcategories?: string[];
  /** Productos elegidos uno por uno; participan aunque su ficha diga que no llevan promociones */
  applicableProductIds?: string[];
}

/** En la compra de lo que participa, una pieza sale gratis */
export interface PromotionGift {
  /** Vacío cuando el cliente elige dentro de categorías */
  productId: string;
  /** Id de las categorías de las que puede elegir */
  categories?: string[];
  /** Nombre de las subcategorías de las que puede elegir */
  subcategories?: string[];
  /** Cómo se le dice al regalo cuando se elige de categorías */
  name?: string;
  /** Un regalo por cada tantas piezas compradas */
  buyQty: number;
}

export interface AppliedBenefit extends PromotionScope {
  type: BenefitType;
  label: string;
  code?: string;
  /** Porcentaje entero 1..100 (si aplica) */
  percent?: number;
  /** Monto fijo en centavos MXN enteros (si aplica) */
  fixedCents?: number;
  /** Promoción N x M (ej. 3x2, 2x1): regala las piezas más baratas de cada grupo */
  buyQty?: number;
  payQty?: number;
  gift?: PromotionGift;
}

export interface DemoCoupon {
  code: string;
  label: string;
  description: string;
  percent?: number;
  fixedCents?: number;
  /** Regala una pieza: de ciertos productos, o cualquier platillo de la cuenta */
  freeItem?: 'product' | 'dish';
  freeProductIds?: string[];
  /** Id de las categorías que participan en «cualquier platillo» (vacío = todas) */
  freeCategories?: string[];
  /** Tope del descuento */
  maxDiscountCents?: number;
  /** Consumo mínimo de la cuenta antes del descuento */
  minPurchaseCents?: number;
  /** YYYY-MM-DD */
  startDate?: string;
  /** YYYY-MM-DD */
  endDate?: string;
  /** Solo para clientes registrados en su cumpleaños, una vez al año */
  birthdayOnly?: boolean;
  /** Días antes y después del cumpleaños en que también vale (0 = solo ese día) */
  birthdayWindowDays?: number;
  oncePerCustomer?: boolean;
  /** Pide PIN de gerente al usarlo */
  requiresManager?: boolean;
}

export type PromotionScheduleMode = 'always' | 'weekly' | 'dates';

export interface DemoPromotion extends PromotionScope {
  id: string;
  label: string;
  description: string;
  percent?: number;
  fixedCents?: number;
  /** Promociones de cantidad tipo 2x1 o 3x2 (lleva N, paga M) */
  buyQty?: number;
  payQty?: number;
  /** Vigencia / programación de la promoción */
  scheduleMode?: PromotionScheduleMode;
  /** 0=Dom, 1=Lun, 2=Mar, 3=Mié, 4=Jue, 5=Vie, 6=Sáb */
  daysOfWeek?: number[];
  /** true = se repite todas las semanas */
  repeatWeekly?: boolean;
  /** YYYY-MM-DD */
  startDate?: string;
  /** YYYY-MM-DD */
  endDate?: string;
  /** true = sugerir/aplicar automáticamente en Caja cuando esté vigente */
  autoApply?: boolean;
  /** true = la tienda en línea la muestra y la descuenta sola */
  onlineStore?: boolean;
  /** true = la caja necesita el PIN de un gerente para aplicarla (cortesías) */
  requiresManager?: boolean;
  gift?: PromotionGift;
}

/** La cortesía de cumpleaños de fábrica pide gerente aunque se haya guardado sin la marca. */
export function promotionRequiresManager(promo: DemoPromotion): boolean {
  return promo.requiresManager ?? promo.id === 'promo-cumpleanero';
}

/**
 * Indica si una promoción aplica en la fecha indicada (por defecto hoy).
 */
export function isPromotionActiveOnDate(
  promo: DemoPromotion,
  refDate: Date = new Date(),
): boolean {
  const mode = promo.scheduleMode ?? 'always';
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const d = String(refDate.getDate()).padStart(2, '0');
  const todayIso = `${y}-${m}-${d}`;

  if (promo.startDate && todayIso < promo.startDate) return false;
  if (promo.endDate && todayIso > promo.endDate) return false;

  if (mode === 'weekly') {
    const days = promo.daysOfWeek ?? [];
    if (days.length === 0) return true;
    return days.includes(refDate.getDay());
  }

  return true;
}

export interface BranchInfo {
  id: string;
  organizationName: string;
  branchName: string;
  city: string;
  timezone: string; // e.g. 'America/Mazatlan'
  shiftLabel: string;
  cashRegisterOpen: boolean;
  isDemo: boolean;
}

export interface AreaDefinition {
  id: AreaId;
  name: string;
  sortOrder: number;
}

export interface ProductCatalogItem {
  id: string;
  name: string;
  category: string;
  categoryId?: string | null;
  /** Precio sin los extras elegidos; lo cubre un regalo */
  minPriceCents?: number;
  /** Precio unitario base en centavos MXN enteros */
  priceCents: number;
  subcategory?: string | null;
  eligibleForPromos?: boolean;
  description?: string;
  variants?: import('./catalog').ProductVariant[];
  modifierGroups?: import('./catalog').ModifierGroup[];
}

export interface OrderItem {
  id: string;
  productId: string;
  name: string;
  /** Precio unitario congelado al agregar, en centavos MXN enteros */
  unitPriceCents: number;
  quantity: number;
  note: string;
  isDraft: boolean;
  /** Subcategoría del producto para evaluar promos (opcional) */
  subcategory?: string | null;
  categoryId?: string | null;
  /** false = excluido de promos (3x2, 2x1, %) */
  eligibleForPromos?: boolean;
  /** Precio del producto sin extras: es lo que cubre un regalo */
  minPriceCents?: number;
}

export interface ReservationSummary {
  guestName: string;
  timeLabel: string;
  partySize: number;
  note?: string;
}

export interface DiningTable {
  id: string;
  number: number;
  areaId: AreaId;
  capacity: number;
  shape: TableShape;
  size: TableSize;
  /** Posición fija en rejilla del plano (columnas 1-6, filas 1-4) */
  gridCol: number;
  gridRow: number;
  status: TableStatus;
  guests: number;
  waiterName: string | null;
  /** Minutos transcurridos en la sesión demo */
  elapsedMinutes: number | null;
  orderItems: OrderItem[];
  /** Descuento en centavos MXN enteros (calculado o manual) */
  discountCents: number;
  /** Descuento, cupón o promoción aplicada actualmente */
  appliedBenefit?: AppliedBenefit | null;
  /** Propina sugerida o registrada por separado en centavos MXN enteros */
  tipCents: number;
  reservation: ReservationSummary | null;
  updatedAt: string;
}

export interface FloorState {
  version: number;
  branch: BranchInfo;
  areas: AreaDefinition[];
  tables: DiningTable[];
  catalog: ProductCatalogItem[];
  waiters: string[];
  coupons?: DemoCoupon[];
  promotions?: DemoPromotion[];
}

export interface FloorDataSource {
  load(): FloorState;
  save(state: FloorState): void;
  reset(): FloorState;
}

/**
 * Calcula subtotal de los artículos en centavos MXN enteros.
 */
export function calculateSubtotalCents(items: readonly OrderItem[]): number {
  return items.reduce((acc, item) => acc + item.unitPriceCents * item.quantity, 0);
}

/**
 * Calcula el descuento aplicable en centavos MXN enteros (nunca excede el subtotal).
 */
export function calculateDiscountCents(
  table: Pick<DiningTable, 'orderItems' | 'discountCents' | 'appliedBenefit'>,
): number {
  const subtotal = calculateSubtotalCents(table.orderItems);
  if (subtotal <= 0) return 0;

  const benefit = table.appliedBenefit;
  if (benefit) {
    if (benefit.gift) return Math.min(subtotal, giftDiscount(table.orderItems, benefit).cents);
    const eligibleItems = table.orderItems.filter((item) => promotionIncludes(benefit, item));

    // Promoción N x M (ej. 3x2, 2x1): descuenta exactamente las piezas más baratas de los productos elegibles
    if (
      typeof benefit.buyQty === 'number' &&
      typeof benefit.payQty === 'number' &&
      benefit.buyQty >= 2 &&
      benefit.payQty >= 1 &&
      benefit.buyQty > benefit.payQty
    ) {
      const unitPrices: number[] = [];
      for (const item of eligibleItems) {
        for (let q = 0; q < item.quantity; q += 1) {
          unitPrices.push(Math.max(0, Math.round(item.unitPriceCents)));
        }
      }
      unitPrices.sort((a, b) => a - b);
      const freePerGroup = benefit.buyQty - benefit.payQty;
      const groups = Math.floor(unitPrices.length / benefit.buyQty);
      const freeCount = groups * freePerGroup;
      let cheapestDiscount = 0;
      for (let i = 0; i < freeCount; i += 1) {
        cheapestDiscount += unitPrices[i] ?? 0;
      }
      return Math.min(subtotal, cheapestDiscount);
    }
    if (typeof benefit.percent === 'number' && benefit.percent > 0) {
      const eligibleSubtotal = eligibleItems.reduce(
        (acc, it) => acc + it.unitPriceCents * it.quantity,
        0,
      );
      const pct = Math.min(100, Math.max(0, benefit.percent));
      return Math.min(subtotal, Math.round((eligibleSubtotal * pct) / 100));
    }
    if (typeof benefit.fixedCents === 'number' && benefit.fixedCents > 0) {
      // Con productos elegidos, el monto fijo solo descuenta de los que participan
      const limit =
        hasPromotionScope(benefit)
          ? eligibleItems.reduce((sum, it) => sum + it.unitPriceCents * it.quantity, 0)
          : subtotal;
      return Math.min(limit, Math.round(benefit.fixedCents));
    }
  }

  return Math.min(subtotal, Math.max(0, Math.round(table.discountCents)));
}

/**
 * Descuento máximo que la caja puede aplicar sin autorización: la mejor promoción
 * vigente que no pide gerente o el descuento automático del cliente (no se acumulan).
 */
export function calculatePolicyDiscountCents(input: {
  orderItems: OrderItem[];
  promotions: readonly DemoPromotion[];
  customerAutoDiscountPercent?: number | null;
  now?: Date;
}): number {
  const subtotal = calculateSubtotalCents(input.orderItems);
  const customerPct = Math.min(100, Math.max(0, input.customerAutoDiscountPercent ?? 0));
  const promoDiscounts = input.promotions
    .filter(
      (promo) => isPromotionActiveOnDate(promo, input.now) && !promotionRequiresManager(promo),
    )
    .map((promo) =>
      calculateDiscountCents({
        orderItems: input.orderItems,
        discountCents: 0,
        appliedBenefit: benefitOfPromotion(promo),
      }),
    );
  return Math.max(0, Math.round((subtotal * customerPct) / 100), ...promoDiscounts);
}

/**
 * Calcula el total de consumo (subtotal - descuentos) sin sumar propina a ventas.
 */
export function calculateOrderTotalCents(
  table: Pick<DiningTable, 'orderItems' | 'discountCents' | 'appliedBenefit'>,
): number {
  const subtotal = calculateSubtotalCents(table.orderItems);
  const discount = calculateDiscountCents(table);
  return Math.max(0, subtotal - discount);
}

/**
 * Formatea centavos MXN enteros a moneda mexicana legible (ej. $335.00 o $335).
 */
export function formatMxn(cents: number, options?: { showDecimalsWhenWhole?: boolean }): string {
  const showDecimals = options?.showDecimalsWhenWhole ?? true;
  const isNegative = cents < 0;
  const absCents = Math.abs(Math.round(cents));
  const pesos = absCents / 100;
  const hasCents = absCents % 100 !== 0;

  const formatted = new Intl.NumberFormat('es-MX', {
    minimumFractionDigits: hasCents || showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(pesos);

  return `${isNegative ? '−' : ''}$${formatted}`;
}
export * from './marketing';
export * from './data-reset';
export * from './forms';
export * from './promo-pages';
export * from './email-campaigns';
export * from './flows';
export * from './campaigns';
export * from './copilot';
export * from './promotion-rules';
export * from './store-offers';
export * from './mexico-states';
