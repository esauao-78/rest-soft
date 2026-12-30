import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  buildLoyaltyCardCode,
  calculatePersistedOrderTotalCents,
  couponIsActiveOn,
  evaluateProductSelection,
  orderStage,
  resolveProductBasePriceCents,
  storeDiscount,
  isGiftChoice,
  isGiftItem,
  storePendingGift,
  promoFieldsOf,
  getProductPriceRangeCents,
  storeOpenState,
  storePromotions,
  type StoreOfferLine,
  type DeliveryAssignmentRecord,
  type ExternalDeliveryProvider,
  type OwnDriverRecord,
  type StorefrontConfig,
  type StorefrontPaymentMethod,
  type StorefrontPaymentMethodsInfo,
  findDeliveryZone,
  DEFAULT_PREP_MINUTES,
  type GeoPoint,
  type StorefrontQuoteResponse,
  type TableQrSession,
} from '@mesa-norte/contracts';
import { parseBirthday } from '../cash/coupons';
import { campaignOf } from '../crm/campaign-links';
import { localDate } from '../finance/bank-ledger';
import { applyDeliveryInput, ensureTrackingToken } from '../delivery/order-delivery';
import { OrdersService } from '../orders/orders.service';
import { testShortcutsAllowed } from '../common/runtime-env';
import { TenantStoreService } from '../store/tenant-store.service';
import { onlineProducts, popularProductIds, tableMenuProducts } from './online-products';
import { DELIVERY_ADAPTERS } from './delivery-adapters';

export interface StorefrontCartItemInput {
  productId: string;
  quantity: number;
  variantId?: string | null;
  selectedOptionIds?: string[];
  note?: string;
}

export interface StorefrontQuoteInput {
  fulfillment: 'domicilio' | 'recoleccion' | 'mesa';
  tableNumber?: number;
  zipCode?: string;
  items: StorefrontCartItemInput[];
}

export interface StorefrontCheckoutInput extends StorefrontQuoteInput {
  customerName: string;
  customerPhone: string;
  loyaltyCardCode?: string;
  address?: string;
  /** Punto que marcó en el mapa */
  location?: GeoPoint | null;
  notes?: string;
  paymentMethod?: StorefrontPaymentMethod;
  scheduledFor?: string | null;
  /** Código del enlace de campaña con el que llegó */
  campaign?: string;
}

/** «Precio Plataformas» es para apps externas: la tienda propia cobra el precio normal que muestra */
export const storePriceChannel = (fulfillment: StorefrontQuoteInput['fulfillment']) =>
  fulfillment === 'mesa' ? 'mesa' : 'mostrador';

export const ONLINE_PAYMENT_UNAVAILABLE =
  'El pago en línea todavía no está disponible. Elige pagar al recibir.';

@Injectable()
export class CommerceService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(OrdersService) private readonly orders: OrdersService,
  ) {}

  findStorefrontBySlug(slug: string): StorefrontConfig {
    const db = this.store.getRawDatabase();
    const match = Object.values(db.storefrontByBranch).find(
      (cfg) => cfg.slug === slug.trim().toLowerCase(),
    );
    if (!match) throw new NotFoundException('Tienda no encontrada.');
    return match;
  }

  storefrontOrganizationId(slug: string): string {
    const { branchId } = this.findStorefrontBySlug(slug);
    return this.store.getRawDatabase().branches.find((b) => b.id === branchId)?.organizationId ?? '';
  }

  getPublicStorefront(slug: string) {
    const config = this.findStorefrontBySlug(slug);
    const db = this.store.getRawDatabase();
    const categories = db.categoriesByOrg[config.organizationId] ?? [];
    const products = onlineProducts(db, config.organizationId, config.branchId);
    const merchantPay = db.merchantPaymentConfigByBranch[config.branchId];
    // Stripe aún no llega a la pasarela: solo se ofrece en pruebas locales
    const onlinePayments = testShortcutsAllowed();
    const paymentMethods: StorefrontPaymentMethodsInfo = {
      cashOnDelivery: true,
      // Lo decide StorePaymentsService según la cuenta conectada
      mercadoPagoEnabled: false,
      mercadoPagoPublicKey: null,
      stripeEnabled:
        onlinePayments &&
        Boolean(merchantPay?.stripeEnabled && merchantPay?.hasStripeSecretKey),
      stripePublishableKey: merchantPay?.stripePublishableKey || null,
    };
    return {
      config,
      categories,
      products,
      paymentMethods,
      openState: this.openState(config),
      promotions: this.activePromotions(config),
      popularIds: popularProductIds(db, config.branchId, products),
    };
  }

  activePromotions(config: StorefrontConfig) {
    const db = this.store.getRawDatabase();
    const branch = db.branches.find((b) => b.id === config.branchId);
    return storePromotions(
      db.floorsByBranch[config.branchId]?.promotions ?? [],
      branch?.timezone ?? 'America/Mexico_City',
    );
  }

  private openState(config: StorefrontConfig) {
    const branch = this.store.getRawDatabase().branches.find((b) => b.id === config.branchId);
    return storeOpenState(config.listing, branch?.timezone ?? 'America/Mexico_City');
  }

  getPublicClub(slug: string, query?: { phone?: string; code?: string }) {
    const config = this.findStorefrontBySlug(slug);
    const db = this.store.getRawDatabase();
    const categories = db.categoriesByOrg[config.organizationId] ?? [];
    const products = onlineProducts(db, config.organizationId, config.branchId);
    const floor = db.floorsByBranch[config.branchId];
    const branch = db.branches.find((b) => b.id === config.branchId);
    const today = localDate(new Date().toISOString(), branch?.timezone ?? 'America/Mexico_City');
    const coupons = (floor?.coupons ?? []).filter((c) => couponIsActiveOn(c, today));
    const promotions = (floor?.promotions ?? []).filter((p) => !p.endDate || p.endDate >= today);
    const loyaltyConfig = db.loyaltyConfigByOrg[config.organizationId] ?? {
      enabled: true,
      pesosPerPoint: 10,
      rewards: [],
    };
    const customers = db.customersByOrg[config.organizationId] ?? [];

    const cleanPhone = (query?.phone ?? '').replace(/\D/g, '');
    const cleanCode = (query?.code ?? '').trim().toUpperCase();

    const matched =
      cleanPhone || cleanCode
        ? customers.find((c) => {
            const cardCode = `MN-CLUB-${c.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(-8).padStart(6, '0')}`;
            if (cleanCode && (cardCode === cleanCode || c.id.toUpperCase() === cleanCode)) {
              return true;
            }
            // Con menos dígitos se podrían adivinar tarjetas de otras personas
            if (cleanPhone.length >= 8 && c.phone.replace(/\D/g, '').endsWith(cleanPhone.slice(-8))) {
              return true;
            }
            return false;
          }) ?? null
        : null;

    const branchOrders = db.ordersByBranch[config.branchId] ?? [];
    const lastOrder = matched
      ? branchOrders.find(
          (o) =>
            o.customer &&
            ((matched.phone &&
              o.customer.phone?.replace(/\D/g, '') === matched.phone.replace(/\D/g, '')) ||
              o.customer.name.toLowerCase() === matched.name.toLowerCase()),
        ) ?? null
      : null;

    return {
      config,
      categories,
      products,
      coupons,
      promotions,
      loyaltyConfig,
      member: matched
        ? {
            id: matched.id,
            name: matched.name,
            phone: matched.phone,
            email: matched.email,
            group: matched.group,
            pointsBalance: matched.pointsBalance,
            visitsCount: matched.visitsCount,
            autoDiscountPercent: matched.autoDiscountPercent ?? 0,
            birthday: matched.birthday ?? null,
            loyaltyCardCode: `MN-CLUB-${matched.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(-8).padStart(6, '0')}`,
          }
        : null,
      // Basta el teléfono para entrar: no se exponen dirección ni datos de contacto
      lastOrder: lastOrder ? { ...lastOrder, customer: null, delivery: null, trackingToken: undefined } : null,
    };
  }

  registerClubMember(
    slug: string,
    input: {
      name: string;
      phone: string;
      email?: string;
      birthday?: string;
      acceptsPromos?: boolean;
    },
  ) {
    const config = this.findStorefrontBySlug(slug);
    const db = this.store.getRawDatabase();
    const name = (input.name ?? '').trim();
    const phone = (input.phone ?? '').trim();
    const cleanDigits = phone.replace(/\D/g, '');
    if (name.length < 2 || cleanDigits.length < 8) {
      throw new BadRequestException(
        'Ingresa tu nombre y un teléfono/WhatsApp válido (mínimo 8 dígitos).',
      );
    }

    const list = db.customersByOrg[config.organizationId] ?? [];
    const existing = list.find(
      (c) => c.phone.replace(/\D/g, '').endsWith(cleanDigits.slice(-8)),
    );
    if (existing) {
      return this.getPublicClub(slug, { phone: existing.phone });
    }

    const now = new Date().toISOString();
    const accepts = input.acceptsPromos === true;
    const consent = { granted: true, at: now, source: 'mi_club' as const, by: name };
    const created = {
      id: `cust-${crypto.randomUUID()}`,
      organizationId: config.organizationId,
      name,
      phone,
      email: (input.email ?? '').trim(),
      group: 'nuevo' as const,
      visitsCount: 0,
      lastPurchaseAt: null,
      preferences: 'Registro desde App Mi Club QR',
      creditLimitCents: 0,
      creditBalanceCents: 0,
      pointsBalance: 20, // Bono de bienvenida
      autoDiscountPercent: 0,
      assignedCoupons: [] as string[],
      birthday: parseBirthday(input.birthday),
      consentEmail: accepts && Boolean(input.email?.trim()),
      consentWhatsapp: accepts,
      consentSms: false,
      consentRecords: accepts
        ? {
            whatsapp: consent,
            ...(input.email?.trim() ? { email: consent } : {}),
          }
        : {},
      unsubscribed: false,
      unsubscribedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    db.customersByOrg[config.organizationId] = [created, ...list];
    this.store.persistAndAudit({
      organizationId: config.organizationId,
      branchId: config.branchId,
      actorUserId: 'public-club',
      actorName: name,
      action: 'club.member_registered',
      targetType: 'customer',
      targetId: created.id,
      reason: `Alta de tarjeta virtual QR Mi Club para ${name} (+20 pts de bienvenida)`,
    });
    return this.getPublicClub(slug, { phone: created.phone });
  }

  quoteStorefront(slug: string, input: StorefrontQuoteInput): StorefrontQuoteResponse {
    const config = this.findStorefrontBySlug(slug);
    const db = this.store.getRawDatabase();
    const menu = input.fulfillment === 'mesa' ? tableMenuProducts : onlineProducts;
    const products = menu(db, config.organizationId, config.branchId);
    const names = new Map((db.productsByOrg[config.organizationId] ?? []).map((p) => [p.id, p.name]));

    let subtotalServerCents = 0;
    const unavailableProducts: string[] = [];
    const lines: StoreOfferLine[] = [];

    for (const item of input.items ?? []) {
      const prod = products.find((p) => p.id === item.productId);
      if (!prod) {
        unavailableProducts.push(names.get(item.productId) ?? item.productId);
        continue;
      }
      const priceChannel = storePriceChannel(input.fulfillment);
      let unitPriceCents = resolveProductBasePriceCents(
        prod,
        config.branchId,
        priceChannel,
      );
      if (item.variantId || (item.selectedOptionIds && item.selectedOptionIds.length > 0)) {
        const evalRes = evaluateProductSelection(prod, {
          branchId: config.branchId,
          channel: priceChannel,
          variantId: item.variantId,
          selectedOptionIds: item.selectedOptionIds ?? [],
        });
        if (evalRes.ok && evalRes.unitPriceCents !== undefined) {
          unitPriceCents = evalRes.unitPriceCents;
        }
      }
      const quantity = Math.max(1, item.quantity || 1);
      subtotalServerCents += unitPriceCents * quantity;
      lines.push({
        ...promoFieldsOf(prod),
        id: prod.id,
        unitPriceCents,
        quantity,
        minPriceCents: getProductPriceRangeCents(prod, config.branchId, priceChannel).minCents,
      });
    }
    // En mesa las promociones se aplican al cobrar la cuenta
    const discount =
      input.fulfillment === 'mesa'
        ? { cents: 0, label: null }
        : storeDiscount(lines, this.activePromotions(config));
    const gift =
      input.fulfillment === 'mesa' ? null : storePendingGift(lines, this.activePromotions(config));
    // Un regalo que no se vende en línea no se puede agregar al carrito
    const giftName =
      gift &&
      (isGiftChoice(gift.gift)
        ? products.some((p) => isGiftItem(gift.gift, { ...p, productId: p.id })) &&
          (gift.gift.name ?? 'un producto')
        : products.find((p) => p.id === gift.gift.productId)?.name);
    const promo = {
      discountCents: discount.cents,
      discountLabel: discount.label,
      pendingGift: 
        gift && giftName
          ? {
              productId: gift.gift.productId,
              categories: gift.gift.categories,
              subcategories: gift.gift.subcategories,
              name: giftName,
              label: gift.label,
              quantity: gift.quantity,
            }
          : null,
    };
    const productsCents = subtotalServerCents - discount.cents;

    if (input.fulfillment === 'mesa') {
      return {
        inCoverage: true,
        offerPickup: true,
        zoneName: input.tableNumber ? `Mesa #${input.tableNumber}` : 'Consumo en mesa',
        minOrderCents: 0,
        deliveryFeeCents: 0,
        subtotalServerCents,
        totalServerCents: subtotalServerCents,
        meetsMinimum: true,
        unavailableProducts,
        message: input.tableNumber
          ? `Pedido directo a cocina para Mesa #${input.tableNumber}.`
          : 'Pedido directo a cocina para consumo en mesa.',
      };
    }

    if (input.fulfillment === 'recoleccion') {
      return {
        inCoverage: true,
        offerPickup: true,
        zoneName: 'Recolección en sucursal',
        minOrderCents: 0,
        deliveryFeeCents: 0,
        subtotalServerCents,
        ...promo,
        totalServerCents: productsCents,
        meetsMinimum: true,
        unavailableProducts,
        message: 'Recolección disponible en sucursal sin costo de envío.',
      };
    }

    const zip = (input.zipCode ?? '').trim();
    const zone = findDeliveryZone(config.deliveryZones, zip);
    if (!zone) {
      return {
        inCoverage: false,
        offerPickup: config.pickupEnabled,
        zoneName: null,
        minOrderCents: 0,
        deliveryFeeCents: 0,
        subtotalServerCents,
        ...promo,
        totalServerCents: productsCents,
        meetsMinimum: false,
        unavailableProducts,
        message:
          'Tu dirección está fuera de nuestra zona de entrega. Puedes cambiar a Recolección en sucursal.',
      };
    }

    const meetsMinimum = subtotalServerCents >= zone.minOrderCents;
    return {
      inCoverage: true,
      offerPickup: config.pickupEnabled,
      zoneName: zone.name,
      minOrderCents: zone.minOrderCents,
      deliveryFeeCents: zone.deliveryFeeCents,
      subtotalServerCents,
      ...promo,
      totalServerCents: productsCents + zone.deliveryFeeCents,
      meetsMinimum,
      unavailableProducts,
      message: meetsMinimum
        ? `Cobertura confirmada en ${zone.name} (~${zone.etaMinutes} min).`
        : `El pedido mínimo para ${zone.name} es de $${(zone.minOrderCents / 100).toFixed(2)}.`,
    };
  }

  /** Precios, existencias y cobertura calculados en el servidor; no crea nada */
  prepareCheckout(
    slug: string,
    input: StorefrontCheckoutInput,
    /** Quien ya pagó recibe su pedido aunque la tienda acabe de cerrar */
    paid = false,
  ) {
    const config = this.findStorefrontBySlug(slug);
    if (!paid && input.fulfillment !== 'mesa') {
      const state = this.openState(config);
      if (!state.open) {
        throw new ConflictException(`${config.brandTitle} está cerrado. ${state.message}.`);
      }
      if (input.fulfillment === 'recoleccion' && !config.pickupEnabled) {
        throw new BadRequestException('Este restaurante solo entrega a domicilio.');
      }
    }
    const quote = this.quoteStorefront(slug, input);
    if (quote.unavailableProducts.length > 0) {
      throw new ConflictException(
        `Productos agotados al confirmar: ${quote.unavailableProducts.join(', ')}.`,
      );
    }
    if (input.fulfillment === 'domicilio' && !quote.inCoverage) {
      throw new BadRequestException(quote.message);
    }
    if (input.fulfillment === 'domicilio' && !quote.meetsMinimum) {
      throw new BadRequestException(quote.message);
    }
    const db = this.store.getRawDatabase();
    const isTableOrder = input.fulfillment === 'mesa' && Number(input.tableNumber) > 0;
    const matchedTable = isTableOrder
      ? (db.floorsByBranch[config.branchId]?.tables.find(
          (t) => t.number === Number(input.tableNumber),
        ) ?? null)
      : null;

    const cleanCustomerName =
      (input.customerName ?? '').trim() ||
      (isTableOrder ? `Mesa #${input.tableNumber}` : '');
    if (!cleanCustomerName) {
      throw new BadRequestException('Escribe tu nombre para confirmar el pedido.');
    }
    return { config, quote, isTableOrder, matchedTable, cleanCustomerName };
  }

  /**
   * Confirma pedido de tienda: recalcula precios y disponibilidad en servidor,
   * crea pedido con su canal, envía UNA SOLA VEZ a cocina KDS y genera enlace protegido.
   */
  checkoutStorefront(
    slug: string,
    input: StorefrontCheckoutInput,
    idempotencyKey?: string,
    /** Solo lo pasa StorePaymentsService, con el pago ya confirmado por Mercado Pago */
    prepaid?: { trackingToken: string; test: boolean },
    /** Quién lo tomó, cuando no fue la propia tienda */
    takenBy?: { userId: string; fullName: string },
  ) {
    const { config, quote, isTableOrder, matchedTable, cleanCustomerName } =
      this.prepareCheckout(slug, input, Boolean(prepaid));
    const db = this.store.getRawDatabase();

    const chosenPaymentMethod: StorefrontPaymentMethod =
      input.paymentMethod ?? 'efectivo_entrega';
    if (
      !prepaid &&
      (chosenPaymentMethod === 'mercadopago' ||
        (chosenPaymentMethod !== 'efectivo_entrega' && !testShortcutsAllowed()))
    ) {
      throw new BadRequestException(ONLINE_PAYMENT_UNAVAILABLE);
    }
    const paymentLabel = prepaid
      ? prepaid.test
        ? 'PRUEBA de Mercado Pago, no se cobró: NO PREPARAR'
        : 'PAGADO en línea · Mercado Pago'
      : chosenPaymentMethod === 'stripe'
        ? 'Pago en línea · Stripe'
        : isTableOrder
          ? 'Pagar en mesa / caja'
          : 'Pagar al recibir (Efectivo/Terminal)';

    const noteParts = [
      isTableOrder ? `QR Mesa #${input.tableNumber}` : '',
      paymentLabel,
      input.notes?.trim() || '',
    ].filter(Boolean);

    const created = this.orders.createOrder(
      config.organizationId,
      config.branchId,
      {
        channel: matchedTable
          ? 'mesa'
          : input.fulfillment === 'domicilio'
            ? 'domicilio'
            : 'para_llevar',
        tableId: matchedTable?.id ?? null,
        tag: isTableOrder ? `Mesa #${input.tableNumber}` : null,
        customer: {
          name: cleanCustomerName,
          phone: input.customerPhone?.trim() || undefined,
          address: isTableOrder
            ? `Mesa #${input.tableNumber}`
            : input.fulfillment === 'domicilio'
              ? `${input.address ?? ''} (CP ${input.zipCode ?? ''})`.trim()
              : 'Recolección en sucursal',
          ...(input.fulfillment === 'domicilio' && input.location
            ? { location: input.location }
            : {}),
        },
        items: input.items.map((item, idx) =>
          idx === 0 && noteParts.length > 0
            ? {
                ...item,
                note: [item.note, noteParts.join(' · ')].filter(Boolean).join(' | '),
              }
            : item,
        ),
        sendRound: true, // Llega UNA SOLA VEZ a cocina KDS (idempotente)
      },
      takenBy ?? {
        userId: 'public-storefront',
        fullName: isTableOrder ? `QR Mesa #${input.tableNumber}` : 'Tienda en línea',
      },
      idempotencyKey,
      storePriceChannel(input.fulfillment),
      { cents: quote.discountCents ?? 0, label: quote.discountLabel ?? '' },
    );
    // El cliente aceptó un total con envío: la cuenta debe cobrar lo mismo
    created.order.deliveryFeeCents ??= quote.deliveryFeeCents;
    const zone =
      input.fulfillment === 'domicilio'
        ? findDeliveryZone(config.deliveryZones, (input.zipCode ?? '').trim())
        : null;
    if (zone?.etaMinutes && created.order.delivery) {
      created.order.delivery.estimatedMinutes ??= zone.etaMinutes;
    }
    created.order.campaign ??= campaignOf(db, config.branchId, input.campaign);
    const existingToken = ensureTrackingToken(db, created.order, prepaid?.trackingToken);
    this.store.persistAndAudit();

    // Vinculación con tarjeta Mi Club / teléfono para acumulación de puntos
    const rawCode = (input.loyaltyCardCode ?? '').trim().toLowerCase();
    const cleanDigits = (input.customerPhone ?? '').replace(/\D/g, '');
    const orgCustomers = db.customersByOrg[config.organizationId] ?? [];
    const matchedCustomer =
      (rawCode
        ? orgCustomers.find(
            (c) =>
              buildLoyaltyCardCode(c.id).toLowerCase() === rawCode ||
              c.id.toLowerCase() === rawCode,
          )
        : undefined) ??
      (cleanDigits.length >= 7
        ? orgCustomers.find((c) =>
            c.phone.replace(/\D/g, '').endsWith(cleanDigits.slice(-8)),
          )
        : undefined);
    // Al pagar en caja los puntos van a su tarjeta aunque haya dado otro teléfono
    if (matchedCustomer && created.order.customer) {
      created.order.customer.customerId = matchedCustomer.id;
      this.store.persistAndAudit();
    }

    const loyaltyCfg = db.loyaltyConfigByOrg[config.organizationId];
    let pointsEarned = 0;
    let pendingPoints = 0;

    if (matchedCustomer && loyaltyCfg?.enabled && loyaltyCfg.pesosPerPoint > 0) {
      const calcPoints = Math.floor(
        (quote.subtotalServerCents - (quote.discountCents ?? 0)) / (loyaltyCfg.pesosPerPoint * 100),
      );
      if (calcPoints > 0) {
        // Con Mercado Pago los puntos se suman al registrar el pago en caja
        if (chosenPaymentMethod === 'stripe') {
          const eventKey = `store-pts-${created.order.id}`;
          const ledger = db.loyaltyLedgerByOrg[config.organizationId] ?? [];
          if (!ledger.some((e) => e.eventKey === eventKey)) {
            const now = new Date().toISOString();
            pointsEarned = calcPoints;
            matchedCustomer.pointsBalance += calcPoints;
            matchedCustomer.visitsCount += 1;
            matchedCustomer.lastPurchaseAt = now;
            matchedCustomer.updatedAt = now;
            db.loyaltyLedgerByOrg[config.organizationId] = [
              {
                id: `loy-${Date.now().toString(36)}`,
                organizationId: config.organizationId,
                customerId: matchedCustomer.id,
                type: 'acumulacion',
                pointsDelta: calcPoints,
                reference: `Pedido en línea ${created.order.folio} ($${(quote.subtotalServerCents / 100).toFixed(2)})`,
                eventKey,
                createdAt: now,
              },
              ...ledger,
            ];
            this.store.persistAndAudit();
          }
        } else {
          pendingPoints = calcPoints;
        }
      }
    }

    return {
      order: created.order,
      createdTickets: created.createdTickets,
      customerId: matchedCustomer?.id ?? null,
      quote,
      paymentMethod: chosenPaymentMethod,
      trackingToken: existingToken,
      trackingUrl: `/tienda?slug=${encodeURIComponent(config.slug)}&track=${existingToken}`,
      loyalty: matchedCustomer
        ? {
            customerName: matchedCustomer.name,
            loyaltyCardCode: buildLoyaltyCardCode(matchedCustomer.id),
            pointsEarned,
            pendingPoints,
            pointsBalance: matchedCustomer.pointsBalance,
          }
        : null,
    };
  }

  trackPublicOrder(trackingToken: string) {
    const db = this.store.getRawDatabase();
    const mapping = db.orderTrackingByToken[trackingToken.trim()];
    if (!mapping) throw new NotFoundException('Enlace de seguimiento inválido.');

    const order = (db.ordersByBranch[mapping.branchId] ?? []).find(
      (o) => o.id === mapping.orderId && o.organizationId === mapping.organizationId,
    );
    if (!order) throw new NotFoundException('Pedido no encontrado.');

    const assignment = (db.deliveryAssignmentsByBranch[mapping.branchId] ?? []).find(
      (a) => a.orderId === order.id,
    );
    const stage = orderStage(order);
    const trip = (db.deliveryTripsByBranch?.[mapping.branchId] ?? []).find(
      (t) => t.orderId === order.id && t.stage === 'en_entrega',
    );
    const pin = trip?.pinRequired ? db.deliveryPinSecretsByTripId?.[trip.id] : undefined;
    const minutes = order.delivery?.estimatedMinutes;
    const tickets = (db.kdsTicketsByBranch[mapping.branchId] ?? []).filter(
      (t) => t.orderId === order.id && t.status !== 'cancelado',
    );
    const prepMinutes =
      db.logisticsPoliciesByBranch?.[mapping.branchId]?.prepMinutes ?? DEFAULT_PREP_MINUTES;

    return {
      folio: order.folio,
      stage,
      businessName:
        db.organizations.find((o) => o.id === order.organizationId)?.name ?? 'Restaurante',
      createdAt: order.createdAt,
      /** Hora a la que cocina debería terminar */
      readyBy: new Date(Date.parse(order.createdAt) + prepMinutes * 60_000).toISOString(),
      readyAt:
        tickets.length > 0 && tickets.every((t) => t.readyAt)
          ? tickets.map((t) => t.readyAt!).sort().at(-1)!
          : null,
      dispatchedAt: order.delivery?.dispatchedAt ?? null,
      deliveredAt: order.delivery?.deliveredAt ?? null,
      estimatedAt: minutes
        ? new Date(Date.parse(order.createdAt) + minutes * 60_000).toISOString()
        : null,
      deliveryPin: pin && !pin.consumed ? pin.plainForClientView : null,
      totalCents: calculatePersistedOrderTotalCents(order),
      channel: order.channel,
      elaborationStatus: order.elaborationStatus,
      paymentStatus: order.paymentStatus,
      items: order.items
        .filter((i) => i.elaborationStatus !== 'cancelado')
        .map((i) => ({ name: i.name, quantity: i.quantity })),
      driver:
        order.delivery?.driverName && (stage === 'enviado' || stage === 'entregado')
          ? { name: order.delivery.driverName, status: stage }
          : assignment
            ? { name: assignment.driverName, status: assignment.status }
            : null,
      updatedAt: order.updatedAt,
    };
  }

  // ---------- Carta QR rotatoria por mesa ----------

  createOrRotateTableQr(
    organizationId: string,
    branchId: string,
    tableId: string,
    ttlMinutes: number,
    actor: { userId: string; fullName: string },
  ): { session: TableQrSession } {
    const db = this.store.getRawDatabase();
    const floor = db.floorsByBranch[branchId];
    const table = floor?.tables.find((t) => t.id === tableId);
    if (!table) throw new NotFoundException('Mesa no encontrada.');

    const list = db.qrSessionsByBranch[branchId] ?? [];
    for (const prev of list) {
      if (prev.tableId === table.id && prev.active) {
        prev.active = false;
      }
    }

    const now = Date.now();
    const expiresAt = new Date(now + ttlMinutes * 60_000).toISOString();
    const qr: TableQrSession = {
      id: `qr-${Date.now().toString(36)}`,
      organizationId,
      branchId,
      tableId: table.id,
      tableNumber: table.number,
      token: `qr-${table.number}-${crypto.randomBytes(6).toString('hex')}`,
      expiresAt,
      active: true,
      validatedByStaff: true,
      billRequested: false,
      createdAt: new Date(now).toISOString(),
    };

    db.qrSessionsByBranch[branchId] = [qr, ...list];
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'commerce.qr_rotated',
      targetType: 'table_qr',
      targetId: qr.id,
      reason: `QR rotado para Mesa ${table.number} (vigencia ${ttlMinutes} min)`,
    });

    return { session: qr };
  }

  private requireValidQrSession(token: string): TableQrSession {
    const db = this.store.getRawDatabase();
    for (const list of Object.values(db.qrSessionsByBranch)) {
      const qr = list.find((s) => s.token === token.trim());
      if (qr) {
        if (!qr.active || new Date(qr.expiresAt).getTime() <= Date.now()) {
          throw new ForbiddenException(
            'Este código QR ha caducado. Solicita al mesero activar un nuevo QR para tu mesa.',
          );
        }
        return qr;
      }
    }
    throw new NotFoundException('Sesión QR de mesa no encontrada.');
  }

  getPublicQrMenu(token: string) {
    const qr = this.requireValidQrSession(token);
    const db = this.store.getRawDatabase();
    const products = tableMenuProducts(db, qr.organizationId, qr.branchId);
    const org = db.organizations.find((o) => o.id === qr.organizationId);
    const branch = db.branches.find((b) => b.id === qr.branchId);
    const storefront = db.storefrontByBranch[qr.branchId];
    const restaurantName =
      storefront?.brandTitle?.trim() || org?.name?.trim() || 'Restia';
    return {
      qr,
      products,
      restaurantName,
      branchName: branch?.name?.trim() || '',
    };
  }

  placePublicQrOrder(
    token: string,
    items: StorefrontCartItemInput[],
    idempotencyKey?: string,
  ) {
    const qr = this.requireValidQrSession(token);
    if (!qr.validatedByStaff) {
      throw new ForbiddenException(
        'La sesión QR requiere validación del personal antes de enviar pedidos.',
      );
    }
    const created = this.orders.createOrder(
      qr.organizationId,
      qr.branchId,
      {
        channel: 'mesa',
        tableId: qr.tableId,
        guests: 2,
        items,
        sendRound: true,
      },
      { userId: 'qr-guest', fullName: `Carta QR Mesa ${qr.tableNumber}` },
      idempotencyKey,
    );
    return { qr, order: created.order, createdTickets: created.createdTickets };
  }

  requestBillFromQr(token: string) {
    const qr = this.requireValidQrSession(token);
    qr.billRequested = true;
    const db = this.store.getRawDatabase();
    const table = db.floorsByBranch[qr.branchId]?.tables.find((t) => t.id === qr.tableId);
    if (table) {
      table.status = 'cuenta_solicitada';
      table.updatedAt = new Date().toISOString();
    }
    this.store.persistAndAudit();
    return { ok: true, tableNumber: qr.tableNumber, billRequested: true };
  }

  // ---------- Panel administrativo de Tienda, QR y Reparto ----------

  getBranchCommerceState(organizationId: string, branchId: string) {
    const branch = this.store.findBranchScoped(organizationId, branchId);
    if (!branch) throw new NotFoundException('Sucursal no encontrada.');
    const db = this.store.getRawDatabase();
    const config = db.storefrontByBranch[branchId] ?? null;
    const qrSessions = db.qrSessionsByBranch[branchId] ?? [];
    const drivers = db.driversByBranch[branchId] ?? [];
    const assignments = db.deliveryAssignmentsByBranch[branchId] ?? [];
    const tables = db.floorsByBranch[branchId]?.tables ?? [];
    const deliveryOrders = (db.ordersByBranch[branchId] ?? []).filter(
      (o) => o.channel === 'domicilio' && o.elaborationStatus !== 'cancelado',
    );
    const adapters = (config?.connectors ?? []).map((c) => ({
      ...c,
      adapterMessage: DELIVERY_ADAPTERS[c.provider].describeStatus(c),
    }));

    return {
      branchId,
      config,
      qrSessions,
      drivers,
      assignments,
      tables,
      deliveryOrders,
      adapters,
    };
  }

  createOwnDriver(
    organizationId: string,
    branchId: string,
    input: { name: string; phone: string; vehicle: string },
    actor: { userId: string; fullName: string },
  ): { driver: OwnDriverRecord } {
    const name = (input.name ?? '').trim();
    if (name.length < 2) throw new BadRequestException('Escribe el nombre del repartidor.');
    const driver: OwnDriverRecord = {
      id: `drv-${Date.now().toString(36)}`,
      organizationId,
      branchId,
      name,
      phone: (input.phone ?? '').trim(),
      vehicle: (input.vehicle ?? '').trim() || 'Motocicleta',
      active: true,
    };
    const db = this.store.getRawDatabase();
    db.driversByBranch[branchId] = [driver, ...(db.driversByBranch[branchId] ?? [])];
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'commerce.driver_created',
      targetType: 'own_driver',
      targetId: driver.id,
      reason: `Repartidor propio registrado: ${driver.name}`,
    });
    return { driver };
  }

  assignDriverToOrder(
    organizationId: string,
    branchId: string,
    input: { orderId: string; driverId: string },
    actor: { userId: string; fullName: string },
  ): { assignment: DeliveryAssignmentRecord } {
    const db = this.store.getRawDatabase();
    const order = (db.ordersByBranch[branchId] ?? []).find(
      (o) => o.id === input.orderId && o.organizationId === organizationId,
    );
    if (!order) throw new NotFoundException('Pedido de entrega no encontrado.');
    const driver = (db.driversByBranch[branchId] ?? []).find(
      (d) => d.id === input.driverId && d.active,
    );
    if (!driver) throw new NotFoundException('Repartidor propio no encontrado.');

    const now = new Date().toISOString();
    const assignment: DeliveryAssignmentRecord = {
      id: `asg-${Date.now().toString(36)}`,
      organizationId,
      branchId,
      orderId: order.id,
      orderFolio: order.folio,
      driverId: driver.id,
      driverName: driver.name,
      address: order.customer?.address ?? 'Sin dirección',
      status: 'en_camino',
      trackingToken: ensureTrackingToken(db, order),
      assignedAt: now,
      updatedAt: now,
    };
    db.deliveryAssignmentsByBranch[branchId] = [
      assignment,
      ...(db.deliveryAssignmentsByBranch[branchId] ?? []),
    ];
    if (order.channel === 'domicilio') {
      order.delivery = applyDeliveryInput(db, organizationId, branchId, order.delivery, {
        driverId: driver.id,
      });
    }
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'commerce.driver_assigned',
      targetType: 'delivery_assignment',
      targetId: assignment.id,
      reason: `Pedido ${order.folio} asignado a repartidor ${driver.name}`,
    });
    return { assignment };
  }

  attemptEnableExternalConnector(
    organizationId: string,
    branchId: string,
    provider: ExternalDeliveryProvider,
  ) {
    const db = this.store.getRawDatabase();
    const cfg = db.storefrontByBranch[branchId];
    if (!cfg || cfg.organizationId !== organizationId) {
      throw new NotFoundException('Configuración de tienda no encontrada.');
    }
    const connector = cfg.connectors.find((c) => c.provider === provider);
    if (!connector) throw new NotFoundException('Conector no encontrado.');
    const adapter = DELIVERY_ADAPTERS[provider];
    if (!adapter.canActivate(connector)) {
      throw new ForbiddenException(adapter.describeStatus(connector));
    }
    connector.enabled = true;
    this.store.persistAndAudit();
    return { connector };
  }
}
