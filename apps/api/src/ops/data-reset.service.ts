import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as path from 'node:path';
import {
  DATA_RESET_WORD,
  type DataResetKind,
  type DataResetState,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import { BackupsService } from './backups.service';

interface Actor {
  userId: string;
  fullName: string;
}

const LABELS: Record<DataResetKind, string> = {
  ventas: 'ventas, gastos y registros relacionados',
  productos: 'productos, ingredientes y recetas',
  clientes: 'clientes',
};

const isKind = (value: string): value is DataResetKind => Object.hasOwn(LABELS, value);

/** Vacía por partes una empresa que se usó con datos de prueba, en todas sus sucursales */
@Injectable()
export class DataResetService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(BackupsService) private readonly backups: BackupsService,
  ) {}

  state(organizationId: string): DataResetState {
    const db = this.store.getRawDatabase();
    const branches = db.branches.filter((b) => b.organizationId === organizationId);
    const all = <T>(byBranch: Record<string, T[]> | undefined): T[] =>
      branches.flatMap((b) => byBranch?.[b.id] ?? []);
    const orders = all(db.ordersByBranch);
    const purchases = all(db.purchasesByBranch);
    const receivables = all(db.arApByBranch).filter(
      (r) => r.kind === 'por_cobrar' && r.settledCents < r.amountCents,
    );
    const customers = db.customersByOrg[organizationId] ?? [];
    const liveInvoices = (db.invoicesByOrg?.[organizationId] ?? []).some(
      (i) => i.mode === 'live' && i.status !== 'cancelada',
    );
    const closedMonth = (db.accountingPeriodsByOrg?.[organizationId] ?? []).find(
      (p) => p.status === 'cerrado',
    );
    const owes = customers.some((c) => c.creditBalanceCents > 0) || receivables.some((r) => r.orderId);
    return {
      branches: branches.map((b) => b.name),
      options: {
        ventas: {
          counts: [
            { label: 'Pedidos y ventas', count: orders.length },
            { label: 'Cobros', count: all(db.paymentsByBranch).length },
            { label: 'Cortes de caja', count: all(db.cashSessionsByBranch).length },
            { label: 'Gastos', count: all(db.expensesByBranch).length },
            { label: 'Compras', count: purchases.length },
            { label: 'Movimientos de stock', count: all(db.inventoryMovementsByBranch).length },
            {
              label: 'Movimientos de cuentas',
              count: (db.bankMovementsByOrg[organizationId] ?? []).length,
            },
          ],
          blocked: liveInvoices
            ? 'Hay facturas timbradas ante el SAT ligadas a tus ventas. Deben conservarse, así que no se pueden borrar las ventas.'
            : closedMonth
              ? `El mes contable ${closedMonth.label} está cerrado. Reábrelo en Contabilidad si de verdad son datos de prueba.`
              : null,
        },
        productos: {
          counts: [
            { label: 'Productos', count: (db.productsByOrg[organizationId] ?? []).length },
            { label: 'Categorías', count: (db.categoriesByOrg[organizationId] ?? []).length },
            { label: 'Ingredientes', count: all(db.ingredientsByBranch).length },
            {
              label: 'Recetas y subrecetas',
              count:
                (db.productRecipesByOrg[organizationId] ?? []).length +
                (db.subRecipesByOrg[organizationId] ?? []).length,
            },
            {
              label: 'Grupos de extras',
              count: (db.modifierTemplatesByOrg[organizationId] ?? []).length,
            },
          ],
          blocked:
            orders.length > 0 || purchases.length > 0
              ? 'Tienes ventas o compras registradas. Bórralas primero en «Ventas».'
              : null,
        },
        clientes: {
          counts: [
            { label: 'Clientes', count: customers.length },
            {
              label: 'Movimientos de puntos',
              count: (db.loyaltyLedgerByOrg[organizationId] ?? []).length,
            },
          ],
          blocked: owes
            ? 'Hay clientes con saldo por pagar. Cóbralo primero en Finanzas o borra las ventas.'
            : null,
        },
      },
    };
  }

  reset(organizationId: string, kind: string, word: unknown, actor: Actor): DataResetState {
    if (!isKind(kind)) throw new BadRequestException('Elige qué quieres borrar.');
    if (String(word ?? '').trim().toUpperCase() !== DATA_RESET_WORD) {
      throw new BadRequestException(`Escribe ${DATA_RESET_WORD} para confirmar.`);
    }
    const { blocked, counts } = this.state(organizationId).options[kind];
    if (blocked) throw new ConflictException(blocked);
    if (counts.some((c) => c.count > 0)) this.backUp();
    if (kind === 'ventas') this.clearSales(organizationId);
    else if (kind === 'productos') this.clearProducts(organizationId);
    else this.clearCustomers(organizationId);
    this.store.persistAndAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: `data_reset.${kind}`,
      targetType: 'organization',
      targetId: organizationId,
      reason: `Borrado de ${LABELS[kind]}: ${counts
        .filter((c) => c.count > 0)
        .map((c) => `${c.count} ${c.label.toLowerCase()}`)
        .join(', ') || 'no había registros'}`,
    });
    return this.state(organizationId);
  }

  /** Van aparte para no desplazar a las copias diarias */
  private backUp(): void {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) return;
    try {
      this.backups.create(path.join(this.backups.dir, 'antes-de-borrar'));
    } catch {
      throw new ServiceUnavailableException(
        'No se pudo guardar la copia de seguridad, así que no se borró nada. Intenta de nuevo.',
      );
    }
  }

  private branchIds(organizationId: string): string[] {
    return this.store
      .getRawDatabase()
      .branches.filter((b) => b.organizationId === organizationId)
      .map((b) => b.id);
  }

  private clearSales(organizationId: string): void {
    const db = this.store.getRawDatabase();
    const branchIds = this.branchIds(organizationId);
    const now = new Date().toISOString();
    const orderIds = new Set(
      branchIds.flatMap((id) => (db.ordersByBranch[id] ?? []).map((o) => o.id)),
    );

    const byBranch: Array<Record<string, unknown[]> | undefined> = [
      db.ordersByBranch,
      db.kdsTicketsByBranch,
      db.notificationsByBranch,
      db.cashSessionsByBranch,
      db.paymentsByBranch,
      db.refundsByBranch,
      db.printJobsByBranch,
      db.purchasesByBranch,
      db.inventoryMovementsByBranch,
      db.stockCountsByBranch,
      db.expensesByBranch,
      db.arApByBranch,
      db.qrSessionsByBranch,
      db.deliveryAssignmentsByBranch,
      db.deliveryRoutesByBranch,
      db.driverSettlementsByBranch,
      db.serviceReviewsByBranch,
      db.recoveryCasesByBranch,
      db.mpIntentsByBranch,
    ];
    for (const id of branchIds) {
      for (const trip of db.deliveryTripsByBranch?.[id] ?? []) {
        delete db.deliveryPinSecretsByTripId?.[trip.id];
      }
      if (db.deliveryTripsByBranch) db.deliveryTripsByBranch[id] = [];
      for (const records of byBranch) if (records) records[id] = [];
      // Lo que hay en el estante sigue ahí; lo apartado por pedidos se libera
      for (const item of db.ingredientsByBranch[id] ?? []) item.reservedBaseQty = 0;
      for (const reservation of db.reservationsByBranch[id] ?? []) reservation.linkedOrderId = null;
      const floor = db.floorsByBranch[id];
      if (!floor) continue;
      floor.version += 1;
      floor.tables = floor.tables.map((table) =>
        table.status === 'libre' || (table.status === 'reservada' && table.orderItems.length === 0)
          ? table
          : {
              ...table,
              status: 'libre',
              guests: 0,
              waiterName: null,
              elapsedMinutes: null,
              orderItems: [],
              discountCents: 0,
              appliedBenefit: null,
              tipCents: 0,
              updatedAt: now,
            },
      );
    }

    // Cada cuenta vuelve a su saldo inicial
    for (const account of db.bankAccountsByOrg[organizationId] ?? []) {
      account.balanceCents -= (db.bankMovementsByOrg[organizationId] ?? [])
        .filter((m) => m.bankAccountId === account.id)
        .reduce((sum, m) => sum + m.amountCents, 0);
      account.updatedAt = now;
    }
    for (const records of [
      db.bankMovementsByOrg,
      db.transfersByOrg,
      db.receivableSettlementsByOrg,
      db.otherTransactionsByOrg,
      db.accountReconciliationsByOrg,
      db.bankStatementLinesByOrg,
      db.bankImportBatchesByOrg,
      db.loyaltyLedgerByOrg,
    ] as Array<Record<string, unknown[]> | undefined>) {
      if (records) records[organizationId] = [];
    }
    delete db.orderCostsByOrg?.[organizationId];
    for (const supplier of db.suppliersByOrg[organizationId] ?? []) supplier.balanceCents = 0;
    for (const customer of db.customersByOrg[organizationId] ?? []) {
      Object.assign(customer, {
        visitsCount: 0,
        lastPurchaseAt: null,
        creditBalanceCents: 0,
        pointsBalance: 0,
        rewardCoupons: [],
      });
    }

    // Las pólizas automáticas salen de lo que se borró; las hechas a mano se conservan
    const entries = db.accountingJournalEntriesByOrg?.[organizationId];
    if (entries) {
      const automatic = new Set(
        entries.filter((e) => e.ruleApplied === 'sincronizacion').map((e) => e.id),
      );
      db.accountingJournalEntriesByOrg![organizationId] = entries.filter(
        (e) => !automatic.has(e.id) && !automatic.has(e.reversalOfEntryId ?? ''),
      );
    }

    for (const [token, target] of Object.entries(db.orderTrackingByToken)) {
      if (orderIds.has(target.orderId)) delete db.orderTrackingByToken[token];
    }
    // Los folios vuelven a empezar: una clave vieja no debe frenar un pedido nuevo
    for (const keys of [db.processedInventoryEventKeys, db.idempotencyStore]) {
      for (const key of Object.keys(keys)) {
        if (key.startsWith(`${organizationId}::`)) delete keys[key];
      }
    }
  }

  private clearProducts(organizationId: string): void {
    const db = this.store.getRawDatabase();
    db.productsByOrg[organizationId] = [];
    db.categoriesByOrg[organizationId] = [];
    db.modifierTemplatesByOrg[organizationId] = [];
    db.subRecipesByOrg[organizationId] = [];
    db.productRecipesByOrg[organizationId] = [];
    db.transfersByOrg[organizationId] = [];
    for (const id of this.branchIds(organizationId)) {
      db.ingredientsByBranch[id] = [];
      db.inventoryMovementsByBranch[id] = [];
      if (db.stockCountsByBranch) db.stockCountsByBranch[id] = [];
      const floor = db.floorsByBranch[id];
      if (floor) {
        floor.catalog = [];
        floor.version += 1;
      }
    }
    // Un premio que regalaba un producto borrado no se puede entregar
    for (const reward of db.loyaltyConfigByOrg[organizationId]?.rewards ?? []) {
      if (reward.rewardType === 'producto_gratis') reward.active = false;
    }
  }

  private clearCustomers(organizationId: string): void {
    const db = this.store.getRawDatabase();
    const today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    db.customersByOrg[organizationId] = [];
    db.loyaltyLedgerByOrg[organizationId] = [];
    for (const id of this.branchIds(organizationId)) {
      for (const order of db.ordersByBranch[id] ?? []) {
        delete order.paidByCustomerId;
        if (order.paymentStatus === 'pendiente' && order.elaborationStatus !== 'cancelado') {
          // Un pedido abierto todavía necesita a quién entregarse
          if (order.customer) delete order.customer.customerId;
        } else {
          order.customer = null;
        }
      }
      for (const trip of db.deliveryTripsByBranch?.[id] ?? []) {
        const order = (db.ordersByBranch[id] ?? []).find((o) => o.id === trip.orderId);
        if (!order?.customer) trip.customerAddress = '';
      }
      for (const reservation of db.reservationsByBranch[id] ?? []) {
        reservation.customerId = null;
        if (reservation.dateLocal < today) {
          reservation.customerName = 'Cliente eliminado';
          reservation.customerPhone = '';
        }
      }
      for (const task of db.tasksByBranch?.[id] ?? []) task.customerId = null;
      for (const response of db.formResponsesByBranch?.[id] ?? []) {
        Object.assign(response, { customerId: null, name: '', phone: '', email: '' });
      }
      for (const flow of db.flowsByBranch?.[id] ?? []) flow.entered = {};
      delete db.flowEnrollmentsByBranch?.[id];
      for (const campaign of db.emailCampaignsByBranch?.[id] ?? []) {
        for (const r of campaign.recipients) Object.assign(r, { customerId: '', name: '', email: '' });
      }
      for (const campaign of db.messageCampaignsByBranch?.[id] ?? []) {
        for (const r of campaign.recipients) Object.assign(r, { id: '', name: '', phone: '' });
      }
      delete db.socialContactsByBranch?.[id];
    }
    for (const run of db.automationRunsByOrg?.[organizationId] ?? []) {
      run.customerId = null;
    }
  }
}
