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
  ORDER_PRICE_CHANNEL,
  evaluateProductSelection,
  getProductPriceRangeCents,
  promoFieldsOf,
  isRemovableOrder,
  resolveProductBasePriceCents,
  splitAmountEvenlyCents,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderTotalCents,
  isOrderSettled,
  type KitchenTicket,
  type KitchenTicketLine,
  type OrderChannel,
  type OrderCustomerInfo,
  type OrderLineItem,
  type PersistedOrder,
  type PlannedPayment,
  type SalesChannel,
  type SplitPart,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import { KdsService } from '../kds/kds.service';
import { assertStock, consumeOrderStock, releaseLineStock } from '../inventory/order-stock';
import {
  applyDeliveryInput,
  cleanCustomer,
  cleanDeliveryFee,
  cleanPaymentPlan,
  ensureTrackingToken,
  type OrderDeliveryInput,
} from '../delivery/order-delivery';

export interface OrderItemRequestInput {
  productId: string;
  quantity: number;
  variantId?: string | null;
  selectedOptionIds?: string[];
  note?: string;
}

export interface CreateOrderInput {
  channel: OrderChannel;
  tableId?: string | null;
  guests?: number;
  customer?: OrderCustomerInfo | null;
  tag?: string | null;
  items?: OrderItemRequestInput[];
  sendRound?: boolean;
  /** Solo domicilio */
  delivery?: OrderDeliveryInput;
  deliveryFeeCents?: number;
}

export interface UpdateOrderDetailsInput {
  expectedVersion: number;
  customer?: OrderCustomerInfo | null;
  delivery?: OrderDeliveryInput;
  deliveryFeeCents?: number;
  paymentPlan?: PlannedPayment[];
}

export interface AddRoundInput {
  expectedVersion: number;
  items?: OrderItemRequestInput[];
  sendRound?: boolean;
}

export interface TransferTableInput {
  expectedVersion: number;
  targetTableId: string;
  mode: 'transfer' | 'merge';
}

export interface CancelLineInput {
  expectedVersion: number;
  lineItemId: string;
  reason: string;
  managerPin?: string;
}

export type CancelOrderInput = Omit<CancelLineInput, 'lineItemId'>;

/** Todo pedido de Restia lleva el precio normal; el de plataformas ('domicilio') es solo para apps externas */
@Injectable()
export class OrdersService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(KdsService) private readonly kds: KdsService,
  ) {}

  private executeIdempotent<T>(
    organizationId: string,
    operation: string,
    idempotencyKey: string | undefined,
    payload: unknown,
    handler: () => T,
  ): T {
    if (!idempotencyKey || !idempotencyKey.trim()) {
      return handler();
    }

    const db = this.store.getRawDatabase();
    const compositeKey = `${organizationId}::${operation}::${idempotencyKey.trim()}`;
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload ?? {}))
      .digest('hex');

    const existing = db.idempotencyStore[compositeKey];
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException(
          'Conflicto de idempotencia: la misma Idempotency-Key fue enviada con datos distintos.',
        );
      }
      return existing.response as T;
    }

    const result = handler();
    db.idempotencyStore[compositeKey] = {
      requestHash,
      response: result,
    };
    this.store.persistAndAudit();
    return result;
  }

  /** Congela precios y valida extras y existencias; no cambia nada */
  resolveFrozenLineItems(
    organizationId: string,
    branchId: string,
    channel: OrderChannel,
    inputs: readonly OrderItemRequestInput[],
    priceChannel: SalesChannel = ORDER_PRICE_CHANNEL[channel],
  ): OrderLineItem[] {
    const db = this.store.getRawDatabase();
    const products = db.productsByOrg[organizationId] ?? [];
    const prepAreas = this.store.getBranchConfig(organizationId, branchId).prepAreas;
    const prepMap = new Map(prepAreas.map((p) => [p.id, p.name]));

    const lines = inputs.map<OrderLineItem>((req, idx) => {
      if (!Number.isInteger(req.quantity) || req.quantity <= 0) {
        throw new BadRequestException('La cantidad de cada producto debe ser mayor a cero.');
      }
      const product = products.find((p) => p.id === req.productId);
      if (!product) {
        throw new BadRequestException(`Producto no encontrado en el catálogo (${req.productId}).`);
      }
      if (!product.available) {
        throw new BadRequestException(`El producto «${product.name}» está agotado.`);
      }
      if (product.allowSellAlone === false) {
        throw new BadRequestException(`El producto «${product.name}» no se vende por separado.`);
      }

      let unitPriceCents = resolveProductBasePriceCents(product, branchId, priceChannel);
      let modNote = '';

      if (req.variantId || (req.selectedOptionIds && req.selectedOptionIds.length > 0)) {
        const evalRes = evaluateProductSelection(product, {
          branchId,
          channel: priceChannel,
          variantId: req.variantId,
          selectedOptionIds: req.selectedOptionIds ?? [],
        });
        if (!evalRes.ok || evalRes.unitPriceCents === undefined) {
          throw new BadRequestException(evalRes.error ?? 'Extras inválidos.');
        }
        unitPriceCents = evalRes.unitPriceCents;
        modNote = evalRes.summaryNote ?? '';
      }

      const fullNote = [modNote, req.note?.trim() ?? ''].filter(Boolean).join(' · ');
      const prepAreaName =
        (product.prepAreaId ? prepMap.get(product.prepAreaId) : null) ?? 'Cocina General';

      return {
        id: `line-${Date.now().toString(36)}-${idx + 1}-${Math.random().toString(36).slice(2, 5)}`,
        productId: product.id,
        name: product.name,
        unitPriceCents,
        quantity: req.quantity,
        note: fullNote,
        ...promoFieldsOf(product),
        minPriceCents: getProductPriceRangeCents(product, branchId, priceChannel).minCents,
        prepAreaName,
        isDraft: true,
        roundNumber: null,
        elaborationStatus: 'borrador',
        sentAt: null,
        canceledAt: null,
        cancelReason: null,
        canceledBy: null,
      };
    });
    assertStock(db, organizationId, branchId, lines);
    return lines;
  }

  private syncOrderToFloorTable(
    organizationId: string,
    branchId: string,
    order: PersistedOrder,
  ): void {
    if (order.channel !== 'mesa' || !order.tableId || isOrderSettled(order)) return;
    const db = this.store.getRawDatabase();
    const floor = db.floorsByBranch[branchId];
    if (!floor) return;

    const table = floor.tables.find((t) => t.id === order.tableId);
    if (!table) return;

    table.status = table.status === 'cuenta_solicitada' ? 'cuenta_solicitada' : 'ocupada';
    table.guests = order.guests;
    table.waiterName = order.waiterName;
    table.elapsedMinutes = table.elapsedMinutes ?? 1;
    table.orderItems = order.items
      .filter((i) => i.elaborationStatus !== 'cancelado')
      .map((i) => ({
        id: i.id,
        productId: i.productId,
        name: i.name,
        unitPriceCents: i.unitPriceCents,
        quantity: i.quantity,
        note: i.note,
        isDraft: i.isDraft,
        subcategory: i.subcategory ?? null,
        categoryId: i.categoryId ?? null,
        eligibleForPromos: i.eligibleForPromos !== false,
        minPriceCents: i.minPriceCents,
      }));
    table.discountCents = order.discountCents;
    table.appliedBenefit = order.appliedBenefit ?? null;
    table.updatedAt = new Date().toISOString();
    void organizationId;
  }

  listOrders(
    organizationId: string,
    branchId: string,
    channel?: OrderChannel,
  ): PersistedOrder[] {
    const db = this.store.getRawDatabase();
    const list = (db.ordersByBranch[branchId] ?? []).filter(
      (o) => o.organizationId === organizationId && !o.removedAt,
    );
    return channel ? list.filter((o) => o.channel === channel) : list;
  }

  getOrder(
    organizationId: string,
    branchId: string,
    orderId: string,
  ): PersistedOrder {
    const order = this.listOrders(organizationId, branchId).find(
      (o) => o.id === orderId,
    );
    if (!order) {
      throw new NotFoundException('Pedido no encontrado en esta sucursal.');
    }
    return order;
  }

  createOrder(
    organizationId: string,
    branchId: string,
    input: CreateOrderInput,
    actor: { userId: string; fullName: string },
    idempotencyKey?: string,
    /** La tienda en línea cobra el precio que muestra, también a domicilio */
    priceChannel?: SalesChannel,
    /** Promoción de la tienda, ya calculada por el servidor; queda fija en pesos */
    promotion?: { cents: number; label: string },
  ): { order: PersistedOrder; createdTickets: KitchenTicket[] } {
    return this.executeIdempotent(
      organizationId,
      `create_order:${branchId}`,
      idempotencyKey,
      input,
      () => {
        const db = this.store.getRawDatabase();
        const guests = input.guests ?? 1;
        if (!Number.isInteger(guests) || guests <= 0) {
          throw new BadRequestException('Ingresa al menos 1 comensal.');
        }

        let tableId: string | null = null;
        let tableNumber: number | null = null;
        let tableDiscountCents = 0;
        let tableBenefit: PersistedOrder['appliedBenefit'] = null;

        if (input.channel === 'mesa') {
          if (!input.tableId) {
            throw new BadRequestException('Selecciona una mesa para pedidos de salón.');
          }
          const floor = db.floorsByBranch[branchId];
          const table = floor?.tables.find((t) => t.id === input.tableId);
          if (!table) {
            throw new NotFoundException('Mesa no encontrada en esta sucursal.');
          }
          tableId = table.id;
          tableNumber = table.number;
          tableDiscountCents = table.discountCents ?? 0;
          tableBenefit = table.appliedBenefit ?? null;
        } else if (promotion && promotion.cents > 0) {
          tableDiscountCents = promotion.cents;
          tableBenefit = {
            type: 'promocion',
            label: promotion.label,
            fixedCents: promotion.cents,
          };
        }

        const customer = cleanCustomer(input.customer);
        if (input.channel === 'domicilio' && !customer?.address) {
          throw new BadRequestException(
            'Captura la dirección de entrega para pedidos a domicilio manual.',
          );
        }

        const existingList = db.ordersByBranch[branchId] ?? [];
        const now = new Date().toISOString();

        const frozenItems = this.resolveFrozenLineItems(
          organizationId,
          branchId,
          input.channel,
          input.items ?? [],
          priceChannel,
        );

        const order: PersistedOrder = {
          id: `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          folio: this.store.nextOrderFolio(organizationId, branchId),
          organizationId,
          branchId,
          channel: input.channel,
          tableId,
          tableNumber,
          guests,
          waiterName: actor.fullName,
          customer,
          tag: input.tag?.trim() ? input.tag.trim() : null,
          version: 1,
          elaborationStatus: 'borrador',
          paymentStatus: 'pendiente',
          roundsSent: 0,
          items: frozenItems,
          kitchenTickets: [],
          corrections: [],
          discountCents: tableDiscountCents,
          appliedBenefit: tableBenefit,
          ...(input.channel === 'domicilio'
            ? {
                delivery: applyDeliveryInput(
                  db,
                  organizationId,
                  branchId,
                  null,
                  input.delivery ?? {},
                ),
                ...(input.deliveryFeeCents !== undefined
                  ? { deliveryFeeCents: cleanDeliveryFee(input.deliveryFeeCents) }
                  : {}),
              }
            : {}),
          createdAt: now,
          updatedAt: now,
        };
        if (order.delivery) ensureTrackingToken(db, order);

        const createdTickets: KitchenTicket[] = [];
        if (input.sendRound && order.items.length > 0) {
          createdTickets.push(...this.freezeDraftsIntoRound(order, actor.fullName));
        }

        db.ordersByBranch[branchId] = [order, ...existingList];
        consumeOrderStock(db, order, actor.fullName);
        this.syncOrderToFloorTable(organizationId, branchId, order);
        if (createdTickets.length > 0) {
          this.kds.registerTicketsFromRound(order, createdTickets);
        }
        this.store.persistAndAudit({
          organizationId,
          branchId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          action: 'order.created',
          targetType: 'order',
          targetId: order.id,
          reason: `Pedido ${order.folio} (${order.channel}) creado con ${order.items.length} línea(s)`,
        });

        return { order, createdTickets };
      },
    );
  }

  /** Cambia cliente, envío o forma de pago acordada sin tocar los productos */
  updateDetails(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: UpdateOrderDetailsInput,
    actor: { userId: string; fullName: string },
  ): PersistedOrder {
    const db = this.store.getRawDatabase();
    const order = this.getOrder(organizationId, branchId, orderId);
    if (input.expectedVersion !== order.version) {
      throw new ConflictException('El pedido cambió. Actualiza la pantalla e inténtalo de nuevo.');
    }
    if (order.elaborationStatus === 'cancelado') {
      throw new ConflictException('Este pedido está cancelado.');
    }
    const isDelivery = order.channel === 'domicilio';
    // Todo se valida antes de guardar
    const customer = input.customer !== undefined ? cleanCustomer(input.customer) : order.customer;
    // Editar el teléfono no borra el punto del mapa; cambiar la dirección sí
    if (customer && !customer.location && customer.address === order.customer?.address) {
      const { location } = order.customer ?? {};
      if (location) customer.location = location;
    }
    if (isDelivery && !customer?.address) {
      throw new BadRequestException('Escribe el nombre y la dirección de entrega.');
    }
    const delivery =
      isDelivery && input.delivery
        ? applyDeliveryInput(db, organizationId, branchId, order.delivery, input.delivery)
        : order.delivery;
    let feeCents = order.deliveryFeeCents;
    if (isDelivery && input.deliveryFeeCents !== undefined) {
      const next = cleanDeliveryFee(input.deliveryFeeCents);
      if (next !== (order.deliveryFeeCents ?? 0)) {
        if (order.paymentStatus !== 'pendiente') {
          throw new ConflictException('Ya hay cobros en esta cuenta: no se puede cambiar el envío.');
        }
        feeCents = next;
      }
    }
    const paymentPlan =
      input.paymentPlan !== undefined ? cleanPaymentPlan(input.paymentPlan) : order.paymentPlan;

    order.customer = customer;
    order.delivery = delivery;
    order.deliveryFeeCents = feeCents;
    order.paymentPlan = paymentPlan;
    order.version += 1;
    order.updatedAt = new Date().toISOString();

    const trip = (db.deliveryTripsByBranch?.[branchId] ?? []).find(
      (t) => t.orderId === order.id && t.stage === 'en_entrega',
    );
    if (trip && delivery?.driverId) {
      if (trip.driverUserId !== delivery.driverId) {
        trip.lastLocation = null;
        trip.routed = false;
      }
      if (customer?.address && customer.address !== trip.customerAddress) {
        trip.destination = customer.location ?? null;
        trip.routed = false;
      }
      trip.driverUserId = delivery.driverId;
      trip.driverName = delivery.driverName ?? trip.driverName;
      trip.customerAddress = customer?.address ?? trip.customerAddress;
      trip.updatedAt = order.updatedAt;
    }
    this.kds.notifyOrderChanged(order);
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'order.details_updated',
      targetType: 'order',
      targetId: order.id,
      reason: `Datos de ${order.folio} actualizados`,
    });
    return order;
  }

  setOrderTag(
    organizationId: string,
    branchId: string,
    orderId: string,
    tag: string | null,
    actor: { userId: string; fullName: string },
  ): PersistedOrder {
    const order = this.getOrder(organizationId, branchId, orderId);
    const cleaned = tag?.trim() ? tag.trim() : null;
    order.tag = cleaned;
    order.version += 1;
    order.updatedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'order.tag_updated',
      targetType: 'order',
      targetId: order.id,
      reason: cleaned
        ? `Etiqueta "${cleaned}" asignada a pedido ${order.folio}`
        : `Etiqueta removida de pedido ${order.folio}`,
    });
    return order;
  }

  addRound(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: AddRoundInput,
    actor: { userId: string; fullName: string },
    idempotencyKey?: string,
  ): { order: PersistedOrder; createdTickets: KitchenTicket[] } {
    return this.executeIdempotent(
      organizationId,
      `order_round:${branchId}:${orderId}`,
      idempotencyKey,
      input,
      () => {
        const order = this.getOrder(organizationId, branchId, orderId);

        if (input.expectedVersion !== order.version) {
          throw new ConflictException(
            `Conflicto de versión: tu pantalla tenía la versión ${input.expectedVersion}, pero el pedido ya está en la versión ${order.version}. Actualiza para no sobrescribir cambios.`,
          );
        }

        if (isOrderSettled(order) && (input.items ?? []).length > 0) {
          throw new ConflictException(
            `La cuenta ${order.folio} ya se cobró. Abre un pedido nuevo para agregar productos.`,
          );
        }

        if (order.delivery?.dispatchedAt && (input.items ?? []).length > 0) {
          throw new ConflictException(
            `El pedido ${order.folio} ya salió a entregarse. Abre uno nuevo para agregar productos.`,
          );
        }

        const newLines = this.resolveFrozenLineItems(
          organizationId,
          branchId,
          order.channel,
          input.items ?? [],
        );

        if (input.sendRound) {
          const drafts = order.items.filter(
            (i) => i.isDraft && i.elaborationStatus !== 'cancelado',
          );
          assertStock(this.store.getRawDatabase(), organizationId, branchId, [
            ...drafts,
            ...newLines,
          ]);
        }
        order.items = [...order.items, ...newLines];

        const createdTickets: KitchenTicket[] = [];
        if (input.sendRound) {
          const drafts = order.items.filter(
            (i) => i.isDraft && i.elaborationStatus !== 'cancelado',
          );
          if (drafts.length === 0) {
            throw new BadRequestException(
              'No hay líneas nuevas en borrador para enviar en esta ronda.',
            );
          }
          createdTickets.push(...this.freezeDraftsIntoRound(order, actor.fullName));
        }

        consumeOrderStock(this.store.getRawDatabase(), order, actor.fullName);
        order.version += 1;
        order.updatedAt = new Date().toISOString();
        this.syncOrderToFloorTable(organizationId, branchId, order);
        if (createdTickets.length > 0) {
          this.kds.registerTicketsFromRound(order, createdTickets);
        }

        this.store.persistAndAudit({
          organizationId,
          branchId,
          actorUserId: actor.userId,
          actorName: actor.fullName,
          action: input.sendRound ? 'order.round_sent' : 'order.items_added',
          targetType: 'order',
          targetId: order.id,
          reason: input.sendRound
            ? `Ronda #${order.roundsSent} enviada (${createdTickets.length} comanda(s))`
            : `${newLines.length} producto(s) agregados a borrador`,
        });

        return { order, createdTickets };
      },
    );
  }

  /** Lo que ve cocina de una línea: cada producto de un combo sale en su propia barra */
  private kitchenLinesOf(
    order: PersistedOrder,
    item: OrderLineItem,
    round: readonly OrderLineItem[],
  ): Array<{ station: string; line: KitchenTicketLine }> {
    const products = this.store.getRawDatabase().productsByOrg[order.organizationId] ?? [];
    const product = products.find((p) => p.id === item.productId);
    const base = { lineItemId: item.id, quantity: item.quantity, note: item.note };
    const parts = (product?.isCombo ? (product.comboLines ?? []) : []).flatMap((l) => {
      const part = products.find((p) => p.id === l.productId);
      return part ? [{ part, quantity: l.quantity }] : [];
    });
    if (parts.length === 0) {
      const contents =
        product?.isCombo && product.comboItems.length > 0
          ? `Lleva: ${product.comboItems.join(' + ')}`
          : '';
      return [
        {
          station: item.prepAreaName,
          line: { ...base, name: item.name, note: [contents, item.note].filter(Boolean).join(' · ') },
        },
      ];
    }
    // El mismo combo pedido dos veces por separado se distingue con un número
    const same = round.filter((l) => l.productId === item.productId);
    const combo = same.length > 1 ? `${item.name} #${same.indexOf(item) + 1}` : item.name;
    return parts.map(({ part, quantity }) => ({
      station: this.store.resolvePrepAreaNameForFloorItem(
        order.organizationId,
        order.branchId,
        part.id,
        part.name,
      ),
      line: { ...base, name: part.name, quantity: quantity * item.quantity, combo },
    }));
  }

  private freezeDraftsIntoRound(
    order: PersistedOrder,
    actorName: string,
  ): KitchenTicket[] {
    const nextRound = order.roundsSent + 1;
    const now = new Date().toISOString();
    const sent: OrderLineItem[] = [];
    const byStation = new Map<string, KitchenTicketLine[]>();

    for (const item of order.items) {
      if (item.isDraft && item.elaborationStatus !== 'cancelado') {
        item.isDraft = false;
        item.roundNumber = nextRound;
        item.elaborationStatus = 'enviado';
        item.sentAt = now;
        sent.push(item);
      }
    }
    for (const item of sent) {
      const areas = new Set<string>();
      for (const { station, line } of this.kitchenLinesOf(order, item, sent)) {
        areas.add(station);
        byStation.set(station, [...(byStation.get(station) ?? []), line]);
      }
      item.prepAreaName = [...areas].join(' + ');
    }
    const tickets: KitchenTicket[] = [];
    for (const [stationName, lines] of byStation.entries()) {
      const ticket: KitchenTicket = {
        id: `tkt-${order.folio}-r${nextRound}-${tickets.length + 1}`,
        organizationId: order.organizationId,
        branchId: order.branchId,
        orderId: order.id,
        channel: order.channel,
        tableNumber: order.tableNumber,
        roundNumber: nextRound,
        stationName,
        items: lines,
        createdBy: actorName,
        createdAt: now,
      };
      tickets.push(ticket);
    }

    order.roundsSent = nextRound;
    order.elaborationStatus = 'enviado';
    order.kitchenTickets = [...order.kitchenTickets, ...tickets];
    return tickets;
  }

  transferOrMergeTable(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: TransferTableInput,
    actor: { userId: string; fullName: string },
  ): { order: PersistedOrder; freedTableNumber: number | null } {
    const order = this.getOrder(organizationId, branchId, orderId);
    if (order.channel !== 'mesa' || !order.tableId) {
      throw new BadRequestException('Solo se pueden trasladar o unir pedidos de mesa.');
    }
    if (isOrderSettled(order)) {
      throw new ConflictException(`La cuenta ${order.folio} ya se cobró; no se puede mover.`);
    }
    if (input.expectedVersion !== order.version) {
      throw new ConflictException(
        `Conflicto de versión (esperada ${input.expectedVersion}, actual ${order.version}).`,
      );
    }
    if (order.tableId === input.targetTableId) {
      throw new BadRequestException('Elige una mesa destino diferente a la actual.');
    }

    const db = this.store.getRawDatabase();
    const floor = db.floorsByBranch[branchId];
    const sourceTable = floor?.tables.find((t) => t.id === order.tableId);
    const targetTable = floor?.tables.find((t) => t.id === input.targetTableId);

    if (!sourceTable || !targetTable) {
      throw new NotFoundException('Mesa origen o destino no encontrada en esta sucursal.');
    }

    const freedTableNumber = sourceTable.number;
    const now = new Date().toISOString();

    if (input.mode === 'transfer') {
      if (targetTable.status !== 'libre') {
        throw new BadRequestException(
          `La Mesa ${targetTable.number} no está libre. Usa «Unir mesas» si deseas combinar cuentas.`,
        );
      }

      // Liberar mesa origen
      sourceTable.status = 'libre';
      sourceTable.guests = 0;
      sourceTable.waiterName = null;
      sourceTable.elapsedMinutes = null;
      sourceTable.orderItems = [];
      sourceTable.discountCents = 0;
      sourceTable.appliedBenefit = null;
      sourceTable.updatedAt = now;

      // Asignar pedido congelado a mesa destino
      order.tableId = targetTable.id;
      order.tableNumber = targetTable.number;
      order.version += 1;
      order.updatedAt = now;
      this.syncOrderToFloorTable(organizationId, branchId, order);

      this.store.persistAndAudit({
        organizationId,
        branchId,
        actorUserId: actor.userId,
        actorName: actor.fullName,
        action: 'order.table_transferred',
        targetType: 'order',
        targetId: order.id,
        reason: `Pedido ${order.folio} trasladado de Mesa ${freedTableNumber} a Mesa ${targetTable.number}`,
      });

      return { order, freedTableNumber };
    }

    // MODO UNIR MESAS (merge)
    const branchOrders = db.ordersByBranch[branchId] ?? [];
    const targetOrder = branchOrders.find(
      (o) =>
        o.id !== order.id &&
        o.tableId === targetTable.id &&
        o.elaborationStatus !== 'cancelado' &&
        !isOrderSettled(o),
    );
    if (!targetOrder) {
      throw new BadRequestException(
        `La Mesa ${targetTable.number} no tiene un pedido activo para unir. Usa «Trasladar».`,
      );
    }

    // Conservar descuentos y pagos parciales de ambas cuentas
    const sourceDiscountCents = calculatePersistedOrderDiscountCents(order);
    if (sourceDiscountCents > 0) {
      targetOrder.discountCents =
        calculatePersistedOrderDiscountCents(targetOrder) + sourceDiscountCents;
      targetOrder.appliedBenefit = {
        type: 'descuento_fijo',
        label: 'Descuentos de mesas unidas',
        fixedCents: targetOrder.discountCents,
      };
    }
    const movedEntries = [
      ...(db.paymentsByBranch[branchId] ?? []),
      ...(db.refundsByBranch[branchId] ?? []),
    ].filter((entry) => entry.orderId === order.id);
    for (const entry of movedEntries) {
      entry.orderId = targetOrder.id;
      entry.orderFolio = targetOrder.folio;
    }
    for (const record of db.arApByBranch[branchId] ?? []) {
      if (record.orderId === order.id) record.orderId = targetOrder.id;
    }
    if (order.paymentStatus === 'parcial') targetOrder.paymentStatus = 'parcial';

    targetOrder.items = [...targetOrder.items, ...order.items];
    targetOrder.guests += order.guests;
    targetOrder.kitchenTickets = [
      ...targetOrder.kitchenTickets,
      ...order.kitchenTickets,
    ];
    targetOrder.corrections = [...targetOrder.corrections, ...order.corrections];
    targetOrder.version += 1;
    targetOrder.updatedAt = now;

    // Eliminar pedido origen fusionado y liberar mesa origen
    db.ordersByBranch[branchId] = branchOrders.filter((o) => o.id !== order.id);
    sourceTable.status = 'libre';
    sourceTable.guests = 0;
    sourceTable.waiterName = null;
    sourceTable.elapsedMinutes = null;
    sourceTable.orderItems = [];
    sourceTable.discountCents = 0;
    sourceTable.appliedBenefit = null;
    sourceTable.updatedAt = now;

    this.syncOrderToFloorTable(organizationId, branchId, targetOrder);
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'order.tables_merged',
      targetType: 'order',
      targetId: targetOrder.id,
      reason: `Mesa ${freedTableNumber} unida a Mesa ${targetTable.number}`,
    });

    return { order: targetOrder, freedTableNumber };
  }

  cancelLine(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: CancelLineInput,
    actor: { userId: string; fullName: string },
    /** Autoriza la cancelación de líneas ya enviadas y devuelve quién autorizó */
    authorizeSentLine: () => string,
  ): PersistedOrder {
    const order = this.getOrder(organizationId, branchId, orderId);
    if (input.expectedVersion !== order.version) {
      throw new ConflictException(
        `Conflicto de versión (esperada ${input.expectedVersion}, actual ${order.version}).`,
      );
    }

    const line = order.items.find((i) => i.id === input.lineItemId);
    if (!line) {
      throw new NotFoundException('Línea de producto no encontrada en el pedido.');
    }
    if (line.elaborationStatus === 'cancelado') {
      throw new BadRequestException('Esta línea ya se encuentra cancelada.');
    }

    const cleanReason = (input.reason ?? '').trim();
    if (cleanReason.length < 3) {
      throw new BadRequestException(
        'Debes indicar el motivo de la cancelación (mínimo 3 caracteres).',
      );
    }

    // Cancelación de líneas enviadas/congeladas requiere permiso de gerencia o PIN autorizado
    const authorizedBy = line.isDraft ? actor.fullName : authorizeSentLine();

    const now = new Date().toISOString();
    releaseLineStock(this.store.getRawDatabase(), order, line, actor.fullName);
    line.elaborationStatus = 'cancelado';
    line.canceledAt = now;
    line.cancelReason = cleanReason;
    line.canceledBy = actor.fullName;

    order.corrections.push({
      id: `corr-${Date.now().toString(36)}`,
      orderId: order.id,
      lineItemId: line.id,
      lineName: line.name,
      type: 'cancelacion',
      quantityDelta: -line.quantity,
      amountDeltaCents: -(line.unitPriceCents * line.quantity),
      reason: cleanReason,
      authorizedBy,
      createdAt: now,
    });

    order.version += 1;
    order.updatedAt = now;
    this.syncOrderToFloorTable(organizationId, branchId, order);
    this.kds.syncCanceledLine(order, line.id, cleanReason);

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'order.line_canceled',
      targetType: 'order_item',
      targetId: line.id,
      reason: `Cancelado ${line.quantity}× ${line.name}: ${cleanReason}${authorizedBy !== actor.fullName ? ` · Autorizó: ${authorizedBy}` : ''}`,
    });

    return order;
  }

  /** Cancela todo lo pendiente del pedido y libera su mesa */
  cancelOrder(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: CancelOrderInput,
    actor: { userId: string; fullName: string },
    authorizeSentLine: () => string,
  ): PersistedOrder {
    const order = this.getOrder(organizationId, branchId, orderId);
    if (input.expectedVersion !== order.version) {
      throw new ConflictException('El pedido cambió. Actualiza la pantalla e inténtalo de nuevo.');
    }
    if (order.elaborationStatus === 'cancelado') {
      throw new BadRequestException('Este pedido ya está cancelado.');
    }
    if (order.paymentStatus !== 'pendiente') {
      throw new BadRequestException(
        'Este pedido ya tiene pagos. Reembolsa el dinero en Caja antes de cancelarlo.',
      );
    }
    const reason = (input.reason ?? '').trim();
    if (reason.length < 3) {
      throw new BadRequestException('Indica el motivo de la cancelación (mínimo 3 caracteres).');
    }

    const lines = order.items.filter((i) => i.elaborationStatus !== 'cancelado');
    const totalCents = calculatePersistedOrderTotalCents(order);
    const authorizedBy = lines.some((i) => !i.isDraft) ? authorizeSentLine() : actor.fullName;
    const now = new Date().toISOString();
    for (const line of lines) {
      releaseLineStock(this.store.getRawDatabase(), order, line, actor.fullName);
      line.elaborationStatus = 'cancelado';
      line.canceledAt = now;
      line.cancelReason = reason;
      line.canceledBy = actor.fullName;
      order.corrections.push({
        id: `corr-${Date.now().toString(36)}-${line.id}`,
        orderId: order.id,
        lineItemId: line.id,
        lineName: line.name,
        type: 'cancelacion',
        quantityDelta: -line.quantity,
        amountDeltaCents: -(line.unitPriceCents * line.quantity),
        reason,
        authorizedBy,
        createdAt: now,
      });
      this.kds.syncCanceledLine(order, line.id, reason);
    }
    order.elaborationStatus = 'cancelado';
    order.version += 1;
    order.updatedAt = now;
    this.releaseTable(branchId, order, now);
    for (const trip of this.store.getRawDatabase().deliveryTripsByBranch?.[branchId] ?? []) {
      if (trip.orderId !== order.id || trip.stage === 'entregado') continue;
      trip.stage = 'incidencia';
      trip.lastLocation = null;
      trip.incidentReason = `Pedido cancelado: ${reason}`;
      trip.updatedAt = now;
    }

    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'order.canceled',
      targetType: 'order',
      targetId: order.id,
      reason: `Pedido ${order.folio} cancelado ($${(totalCents / 100).toFixed(2)}): ${reason}${authorizedBy !== actor.fullName ? ` · Autorizó: ${authorizedBy}` : ''}`,
    });
    return order;
  }

  /** Quita cancelados de las listas y del historial de ventas. Todos o ninguno */
  removeCanceled(
    organizationId: string,
    branchId: string,
    orderIds: string[],
    actor: { userId: string; fullName: string },
  ): { removed: number } {
    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      throw new BadRequestException('Elige al menos un pedido cancelado.');
    }
    const db = this.store.getRawDatabase();
    const withMoney = new Set(
      [...(db.paymentsByBranch[branchId] ?? []), ...(db.refundsByBranch[branchId] ?? [])].map(
        (entry) => entry.orderId,
      ),
    );
    const orders = [...new Set(orderIds)].map((id) => this.getOrder(organizationId, branchId, id));
    for (const order of orders) {
      if (withMoney.has(order.id)) {
        throw new ConflictException(
          `El pedido ${order.folio} tiene pagos registrados y no se puede eliminar.`,
        );
      }
      if (!isRemovableOrder(order)) {
        throw new ConflictException(
          `El pedido ${order.folio} no está cancelado. Cancélalo antes de eliminarlo.`,
        );
      }
    }
    const now = new Date().toISOString();
    for (const order of orders) {
      order.removedAt = now;
      order.version += 1;
      order.updatedAt = now;
    }
    const folios = orders.map((o) => o.folio).join(', ');
    this.store.persistAndAudit({
      organizationId,
      branchId,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'order.removed',
      targetType: 'order',
      targetId: orders[0]!.id,
      reason: `${orders.length === 1 ? 'Pedido cancelado eliminado' : 'Pedidos cancelados eliminados'} del historial: ${folios}`,
    });
    return { removed: orders.length };
  }

  private releaseTable(branchId: string, order: PersistedOrder, now: string): void {
    if (order.channel !== 'mesa') return;
    const db = this.store.getRawDatabase();
    const table = db.floorsByBranch[branchId]?.tables.find((t) =>
      order.tableId ? t.id === order.tableId : t.number === order.tableNumber,
    );
    if (!table) return;
    const canceledIds = new Set(order.items.map((i) => i.id));
    // Si hay otra cuenta abierta en la mesa, solo se quitan los productos de esta
    const hasOtherOpenOrder = (db.ordersByBranch[branchId] ?? []).some(
      (o) =>
        o.id !== order.id &&
        o.channel === 'mesa' &&
        (o.tableId ? o.tableId === table.id : o.tableNumber === table.number) &&
        o.elaborationStatus !== 'cancelado' &&
        !isOrderSettled(o),
    );
    table.updatedAt = now;
    if (hasOtherOpenOrder) {
      table.orderItems = table.orderItems.filter((i) => !canceledIds.has(i.id));
      return;
    }
    table.status = 'libre';
    table.guests = 0;
    table.waiterName = null;
    table.elapsedMinutes = null;
    table.orderItems = [];
    table.discountCents = 0;
    table.appliedBenefit = null;
    table.tipCents = 0;
  }

  splitOrder(
    organizationId: string,
    branchId: string,
    orderId: string,
    input: { mode: 'personas' | 'productos'; people?: number; groups?: string[][] },
  ): { totalCents: number; parts: SplitPart[] } {
    const order = this.getOrder(organizationId, branchId, orderId);
    const totalCents = calculatePersistedOrderTotalCents(order);

    if (input.mode === 'personas') {
      const parts = splitAmountEvenlyCents(totalCents, input.people ?? order.guests);
      return { totalCents, parts };
    }

    // División por producto
    const activeItems = order.items.filter((i) => i.elaborationStatus !== 'cancelado');
    const groups = input.groups && input.groups.length > 0
      ? input.groups
      : activeItems.map((i) => [i.id]);

    const parts: SplitPart[] = groups.map((ids, idx) => {
      const matched = activeItems.filter((i) => ids.includes(i.id));
      const amountCents = matched.reduce(
        (sum, i) => sum + i.unitPriceCents * i.quantity,
        0,
      );
      return {
        index: idx + 1,
        label: `Subcuenta ${idx + 1}`,
        amountCents,
        itemNames: matched.map((i) => `${i.quantity}× ${i.name}`),
      };
    });

    return { totalCents, parts };
  }
}
