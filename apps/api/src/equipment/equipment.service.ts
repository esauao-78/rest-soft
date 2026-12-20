import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  EquipmentAsset,
  EquipmentCategory,
  EquipmentCriticality,
  EquipmentOverviewResponse,
  EquipmentOwnership,
  EquipmentPublicQrInfo,
  EquipmentStatus,
  MaintenanceOrder,
  MaintenanceOrderKind,
  MaintenanceOrderPriority,
  MaintenanceOrderStatus,
  MaintenancePartLine,
  MaintenancePlan,
  SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface CreateEquipmentInput {
  code: string;
  serialNumber: string;
  name: string;
  category?: EquipmentCategory;
  brand?: string;
  model?: string;
  location: string;
  responsibleName?: string;
  supplierName?: string;
  ownership?: EquipmentOwnership;
  purchaseDate?: string | null;
  purchaseCostCents?: number;
  warrantyUntil?: string | null;
  criticality?: EquipmentCriticality;
  meterUnit?: 'horas' | 'ciclos' | 'ninguno';
  meterValue?: number;
  accountingAssetId?: string | null;
  affectedProductIds?: string[];
  photoUrl?: string | null;
  manualUrl?: string | null;
}

export interface CreateMaintenancePlanInput {
  equipmentId: string;
  title: string;
  triggerKind?: 'dias' | 'horas' | 'ciclos';
  intervalValue: number;
  nextDueDate: string;
  nextDueMeter?: number | null;
  defaultTechnician?: string;
  checklistSteps?: string[];
}

export interface CreateMaintenanceOrderInput {
  equipmentId: string;
  kind?: MaintenanceOrderKind;
  priority?: MaintenanceOrderPriority;
  title: string;
  diagnosis?: string;
  assignedTechnician?: string;
  downtimeStartedAt?: string | null;
  downtimeEndedAt?: string | null;
  estimatedQuoteCents?: number;
  laborCostCents?: number;
  externalServiceCostCents?: number;
  parts?: Array<{ description: string; quantity: number; unitCostCents: number }>;
  beforeEvidenceUrl?: string | null;
}

export interface UpdateMaintenanceOrderInput {
  status?: MaintenanceOrderStatus;
  diagnosis?: string;
  assignedTechnician?: string;
  downtimeStartedAt?: string | null;
  downtimeEndedAt?: string | null;
  laborCostCents?: number;
  externalServiceCostCents?: number;
  parts?: Array<{ description: string; quantity: number; unitCostCents: number }>;
  reconciledInvoiceFolio?: string | null;
  reconciledInvoiceAmountCents?: number | null;
  beforeEvidenceUrl?: string | null;
  afterEvidenceUrl?: string | null;
  returnEquipmentToService?: boolean;
  approveCapitalization?: boolean;
}

function computeHoursBetween(startIso: string | null, endIso: string | null): number {
  if (!startIso || !endIso) return 0;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 0;
  return Math.round(((e - s) / 3_600_000) * 100) / 100;
}

@Injectable()
export class EquipmentService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saasBilling: SaasBillingService,
  ) {}

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.equipmentByOrg = db.equipmentByOrg ?? {};
    db.equipmentTransfersByOrg = db.equipmentTransfersByOrg ?? {};
    db.maintenancePlansByOrg = db.maintenancePlansByOrg ?? {};
    db.maintenanceOrdersByOrg = db.maintenanceOrdersByOrg ?? {};

    db.equipmentByOrg[orgId] = db.equipmentByOrg[orgId] ?? [];
    db.equipmentTransfersByOrg[orgId] = db.equipmentTransfersByOrg[orgId] ?? [];
    db.maintenancePlansByOrg[orgId] = db.maintenancePlansByOrg[orgId] ?? [];
    db.maintenanceOrdersByOrg[orgId] = db.maintenanceOrdersByOrg[orgId] ?? [];

    return {
      db,
      equipment: db.equipmentByOrg[orgId]!,
      transfers: db.equipmentTransfersByOrg[orgId]!,
      plans: db.maintenancePlansByOrg[orgId]!,
      orders: db.maintenanceOrdersByOrg[orgId]!,
    };
  }

  private assertAccess(session: SessionContext, branchId: string): void {
    this.saasBilling.assertModuleEnabled(
      session.organization.id,
      branchId,
      'equipos.mantenimiento',
    );
    const allowed = session.allowedBranches.some((b) => b.id === branchId);
    if (!allowed) {
      throw new ForbiddenException('No tienes acceso a los equipos de esta sucursal.');
    }
  }

  private recalculateOrderTotals(order: MaintenanceOrder): void {
    order.partsCostCents = order.parts.reduce((sum, p) => sum + p.totalCostCents, 0);
    // Si hay factura externa conciliada, NO duplicar el costo de servicio externo ya capturado
    const externalCents = order.externalServiceCostCents;
    order.totalOperatingCostCents = order.partsCostCents + order.laborCostCents + externalCents;
    if (order.downtimeStartedAt && order.downtimeEndedAt) {
      order.downtimeHours = computeHoursBetween(
        order.downtimeStartedAt,
        order.downtimeEndedAt,
      );
    }
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    requestId = 'req-eq-ov',
  ): EquipmentOverviewResponse {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const branch = session.allowedBranches.find((b) => b.id === branchId);
    const { equipment, transfers, plans, orders } = this.ensureCollections(orgId);

    const branchEq = equipment.filter((e) => e.branchId === branchId);
    const branchEqIds = new Set(branchEq.map((e) => e.id));
    const branchTransfers = transfers.filter(
      (t) =>
        t.fromBranchId === branchId ||
        t.toBranchId === branchId ||
        branchEqIds.has(t.equipmentId),
    );
    const branchPlans = plans.filter((p) => p.branchId === branchId);
    const branchOrders = orders.filter((o) => o.branchId === branchId);

    const closedOrders = branchOrders.filter((o) => o.status === 'cerrada');
    const totalDowntimeHours =
      Math.round(branchOrders.reduce((s, o) => s + o.downtimeHours, 0) * 100) / 100;
    const totalOperatingCostCents = branchOrders.reduce(
      (s, o) => s + o.totalOperatingCostCents,
      0,
    );
    const mttrHours =
      closedOrders.length > 0
        ? Math.round(
            (closedOrders.reduce((s, o) => s + o.downtimeHours, 0) / closedOrders.length) *
              100,
          ) / 100
        : 0;
    const prevOrders = branchOrders.filter((o) => o.kind === 'preventivo');
    const prevClosed = prevOrders.filter((o) => o.status === 'cerrada').length;
    const preventiveCompliancePct =
      prevOrders.length > 0 ? Math.round((prevClosed / prevOrders.length) * 100) : 100;

    return {
      requestId,
      branchId,
      branchName: branch?.name ?? branchId,
      equipment: branchEq,
      transfers: branchTransfers,
      plans: branchPlans,
      orders: branchOrders,
      kpis: {
        totalEquipment: branchEq.length,
        outOfServiceCount: branchEq.filter(
          (e) => e.status === 'fuera_de_servicio' || e.status === 'en_reparacion',
        ).length,
        openOrdersCount: branchOrders.filter((o) => o.status !== 'cerrada').length,
        totalDowntimeHours,
        totalOperatingCostCents,
        mttrHours,
        preventiveCompliancePct,
      },
    };
  }

  createEquipment(
    session: SessionContext,
    branchId: string,
    input: CreateEquipmentInput,
  ): { equipment: EquipmentAsset } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { equipment } = this.ensureCollections(orgId);

    const code = (input.code ?? '').trim().toUpperCase();
    const name = (input.name ?? '').trim();
    const location = (input.location ?? '').trim();
    if (!code || !name || !location) {
      throw new BadRequestException('Captura código interno, nombre y ubicación del equipo.');
    }
    if (equipment.some((e) => e.code.toUpperCase() === code)) {
      throw new ConflictException(`Ya existe un equipo con el código ${code} en tu empresa.`);
    }

    const now = new Date().toISOString();
    const asset: EquipmentAsset = {
      id: `eq-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId,
      accountingAssetId: input.accountingAssetId ?? null,
      code,
      serialNumber: (input.serialNumber ?? '').trim() || `SN-${code}`,
      name,
      category: input.category ?? 'otro',
      brand: (input.brand ?? '').trim(),
      model: (input.model ?? '').trim(),
      location,
      responsibleName: (input.responsibleName ?? '').trim() || session.user.fullName,
      supplierName: (input.supplierName ?? '').trim(),
      ownership: input.ownership ?? 'propio',
      purchaseDate: input.purchaseDate ?? null,
      purchaseCostCents: Math.max(0, Math.round(Number(input.purchaseCostCents ?? 0))),
      warrantyUntil: input.warrantyUntil ?? null,
      criticality: input.criticality ?? 'media',
      meterUnit: input.meterUnit ?? 'horas',
      meterValue: Math.max(0, Number(input.meterValue ?? 0)),
      status: 'disponible',
      photoUrl: input.photoUrl ?? null,
      manualUrl: input.manualUrl ?? null,
      qrToken: `eqr_${crypto.randomBytes(16).toString('hex')}`,
      qrRevoked: false,
      affectedProductIds: input.affectedProductIds ?? [],
      createdAt: now,
      updatedAt: now,
    };

    equipment.unshift(asset);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'equipment.created',
      targetType: 'equipment_asset',
      targetId: asset.id,
      reason: `Alta de equipo ${asset.code} (${asset.name}) en ${location}`,
    });
    return { equipment: asset };
  }

  rotateOrRevokeQr(
    session: SessionContext,
    branchId: string,
    equipmentId: string,
    action: 'revoke' | 'rotate',
  ): { equipment: EquipmentAsset } {
    this.assertAccess(session, branchId);
    const { equipment } = this.ensureCollections(session.organization.id);
    const asset = equipment.find((e) => e.id === equipmentId && e.branchId === branchId);
    if (!asset) throw new NotFoundException('Equipo no encontrado en esta sucursal.');

    if (action === 'revoke') {
      asset.qrRevoked = true;
    } else {
      asset.qrToken = `eqr_${crypto.randomBytes(16).toString('hex')}`;
      asset.qrRevoked = false;
    }
    asset.updatedAt = new Date().toISOString();

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: action === 'revoke' ? 'equipment.qr_revoked' : 'equipment.qr_rotated',
      targetType: 'equipment_asset',
      targetId: asset.id,
      reason: `QR de equipo ${asset.code} ${action === 'revoke' ? 'revocado' : 'rotado'}`,
    });
    return { equipment: asset };
  }

  transferEquipment(
    session: SessionContext,
    branchId: string,
    equipmentId: string,
    input: { toBranchId: string; toLocation: string; reason: string },
  ): { equipment: EquipmentAsset } {
    this.assertAccess(session, branchId);
    const { equipment, transfers } = this.ensureCollections(session.organization.id);
    const asset = equipment.find((e) => e.id === equipmentId && e.branchId === branchId);
    if (!asset) throw new NotFoundException('Equipo no encontrado en esta sucursal.');
    const targetAllowed = session.allowedBranches.some((b) => b.id === input.toBranchId);
    if (!targetAllowed) {
      throw new ForbiddenException('No tienes acceso a la sucursal destino.');
    }

    const fromBranchId = asset.branchId;
    const fromLocation = asset.location;
    asset.branchId = input.toBranchId;
    asset.location = input.toLocation.trim() || asset.location;
    asset.updatedAt = new Date().toISOString();

    transfers.unshift({
      id: `eqt-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      equipmentId: asset.id,
      fromBranchId,
      toBranchId: input.toBranchId,
      fromLocation,
      toLocation: asset.location,
      reason: (input.reason ?? '').trim() || 'Traslado de equipo',
      movedBy: session.user.fullName,
      movedAt: asset.updatedAt,
    });

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: input.toBranchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'equipment.transferred',
      targetType: 'equipment_asset',
      targetId: asset.id,
      reason: `Traslado ${asset.code}: ${fromBranchId} -> ${input.toBranchId}`,
    });
    return { equipment: asset };
  }

  // ── QR público revocable (cero exposición de costos o datos internos) ─────

  getPublicQrInfo(qrToken: string): EquipmentPublicQrInfo {
    const clean = (qrToken ?? '').trim();
    const db = this.store.getRawDatabase();
    for (const [orgId, list] of Object.entries(db.equipmentByOrg ?? {})) {
      const asset = list.find((e) => e.qrToken === clean);
      if (asset) {
        if (asset.qrRevoked) {
          throw new ForbiddenException('Este código QR fue revocado y ya no está activo.');
        }
        const branch = db.branches.find((b) => b.id === asset.branchId);
        this.saasBilling.assertModuleEnabled(
          orgId,
          asset.branchId,
          'equipos.mantenimiento',
        );
        return {
          equipmentCode: asset.code,
          equipmentName: asset.name,
          branchName: branch?.name ?? asset.branchId,
          location: asset.location,
          status: asset.status,
        };
      }
    }
    throw new NotFoundException('Código QR de equipo no encontrado.');
  }

  reportFailureByQr(
    qrToken: string,
    input: { title: string; diagnosis?: string; photoUrl?: string | null; reporterName?: string },
  ): { orderFolio: string; status: MaintenanceOrderStatus } {
    const clean = (qrToken ?? '').trim();
    const db = this.store.getRawDatabase();
    for (const [orgId, list] of Object.entries(db.equipmentByOrg ?? {})) {
      const asset = list.find((e) => e.qrToken === clean);
      if (asset) {
        if (asset.qrRevoked) {
          throw new ForbiddenException('Este código QR fue revocado.');
        }
        const { orders } = this.ensureCollections(orgId);
        const now = new Date().toISOString();
        const folio = `MTO-${String(orders.length + 1).padStart(4, '0')}`;
        asset.status = asset.criticality === 'critica' ? 'fuera_de_servicio' : 'requiere_revision';
        asset.updatedAt = now;

        const order: MaintenanceOrder = {
          id: `mto-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
          folio,
          organizationId: orgId,
          branchId: asset.branchId,
          equipmentId: asset.id,
          equipmentCode: asset.code,
          equipmentName: asset.name,
          planId: null,
          scheduleDueKey: null,
          kind: 'correctivo',
          priority: asset.criticality === 'critica' ? 'urgente' : 'media',
          status: 'reportada',
          title: (input.title ?? '').trim() || 'Falla reportada vía QR',
          diagnosis: (input.diagnosis ?? '').trim(),
          assignedTechnician: '',
          downtimeStartedAt: now,
          downtimeEndedAt: null,
          downtimeHours: 0,
          estimatedQuoteCents: 0,
          approvalThresholdCents: 500000,
          approvedBy: null,
          approvedAt: null,
          laborCostCents: 0,
          externalServiceCostCents: 0,
          parts: [],
          partsCostCents: 0,
          totalOperatingCostCents: 0,
          reconciledInvoiceFolio: null,
          reconciledInvoiceAmountCents: null,
          capitalizedApproved: false,
          beforeEvidenceUrl: input.photoUrl ?? null,
          afterEvidenceUrl: null,
          closedBy: null,
          closedAt: null,
          createdBy: input.reporterName?.trim() || 'Reporte QR público',
          createdAt: now,
          updatedAt: now,
        };
        orders.unshift(order);
        this.store.persistAndAudit({
          organizationId: orgId,
          branchId: asset.branchId,
          actorUserId: 'qr-public',
          actorName: order.createdBy,
          action: 'maintenance.reported_qr',
          targetType: 'maintenance_order',
          targetId: order.id,
          reason: `Falla reportada en ${asset.code} (${folio})`,
        });
        return { orderFolio: folio, status: order.status };
      }
    }
    throw new NotFoundException('Código QR de equipo no encontrado.');
  }

  // ── Fase 52 · Planes preventivos (idempotentes) y órdenes de mantenimiento ─

  createPlan(
    session: SessionContext,
    branchId: string,
    input: CreateMaintenancePlanInput,
  ): { plan: MaintenancePlan } {
    this.assertAccess(session, branchId);
    const { equipment, plans } = this.ensureCollections(session.organization.id);
    const asset = equipment.find(
      (e) => e.id === input.equipmentId && e.branchId === branchId,
    );
    if (!asset) throw new NotFoundException('Equipo no encontrado en esta sucursal.');

    const plan: MaintenancePlan = {
      id: `mp-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      branchId,
      equipmentId: asset.id,
      title: input.title.trim(),
      triggerKind: input.triggerKind ?? 'dias',
      intervalValue: Math.max(1, Number(input.intervalValue || 30)),
      lastRunAt: null,
      nextDueDate: input.nextDueDate,
      nextDueMeter: input.nextDueMeter ?? null,
      defaultTechnician: (input.defaultTechnician ?? '').trim(),
      checklistSteps: input.checklistSteps ?? [],
      active: true,
      createdAt: new Date().toISOString(),
    };
    plans.unshift(plan);
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'maintenance.plan_created',
      targetType: 'maintenance_plan',
      targetId: plan.id,
      reason: `Plan preventivo "${plan.title}" para ${asset.code}`,
    });
    return { plan };
  }

  runPreventiveScheduler(
    session: SessionContext,
    branchId: string,
    asOfDate?: string,
  ): { createdOrders: MaintenanceOrder[]; skippedDuplicates: number } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { equipment, plans, orders } = this.ensureCollections(orgId);
    const today = asOfDate || new Date().toISOString().slice(0, 10);
    const createdOrders: MaintenanceOrder[] = [];
    let skippedDuplicates = 0;

    for (const plan of plans) {
      if (!plan.active || plan.branchId !== branchId) continue;
      if (plan.nextDueDate > today) continue;
      const dueKey = `${plan.id}|${plan.nextDueDate}`;
      if (orders.some((o) => o.scheduleDueKey === dueKey)) {
        skippedDuplicates += 1;
        continue;
      }
      const asset = equipment.find((e) => e.id === plan.equipmentId);
      if (!asset) continue;

      const now = new Date().toISOString();
      const order: MaintenanceOrder = {
        id: `mto-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
        folio: `MTO-${String(orders.length + 1).padStart(4, '0')}`,
        organizationId: orgId,
        branchId,
        equipmentId: asset.id,
        equipmentCode: asset.code,
        equipmentName: asset.name,
        planId: plan.id,
        scheduleDueKey: dueKey,
        kind: 'preventivo',
        priority: 'media',
        status: 'asignada',
        title: `Preventivo: ${plan.title}`,
        diagnosis: `Generada automáticamente por vencimiento ${plan.nextDueDate}`,
        assignedTechnician: plan.defaultTechnician,
        downtimeStartedAt: null,
        downtimeEndedAt: null,
        downtimeHours: 0,
        estimatedQuoteCents: 0,
        approvalThresholdCents: 500000,
        approvedBy: null,
        approvedAt: null,
        laborCostCents: 0,
        externalServiceCostCents: 0,
        parts: [],
        partsCostCents: 0,
        totalOperatingCostCents: 0,
        reconciledInvoiceFolio: null,
        reconciledInvoiceAmountCents: null,
        capitalizedApproved: false,
        beforeEvidenceUrl: null,
        afterEvidenceUrl: null,
        closedBy: null,
        closedAt: null,
        createdBy: session.user.fullName,
        createdAt: now,
        updatedAt: now,
      };
      orders.unshift(order);
      createdOrders.push(order);
    }

    if (createdOrders.length > 0) {
      this.store.persistAndAudit({
        organizationId: orgId,
        branchId,
        actorUserId: session.user.id,
        actorName: session.user.fullName,
        action: 'maintenance.scheduler_ran',
        targetType: 'maintenance_order',
        targetId: branchId,
        reason: `Programador generó ${createdOrders.length} orden(es), omitió ${skippedDuplicates} duplicada(s)`,
      });
    }
    return { createdOrders, skippedDuplicates };
  }

  createOrder(
    session: SessionContext,
    branchId: string,
    input: CreateMaintenanceOrderInput,
  ): { order: MaintenanceOrder } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { equipment, orders } = this.ensureCollections(orgId);
    const asset = equipment.find(
      (e) => e.id === input.equipmentId && e.branchId === branchId,
    );
    if (!asset) throw new NotFoundException('Equipo no encontrado en esta sucursal.');

    const parts: MaintenancePartLine[] = (input.parts ?? []).map((p, idx) => {
      const qty = Math.max(0, Number(p.quantity || 0));
      const unitCents = Math.max(0, Math.round(Number(p.unitCostCents || 0)));
      return {
        id: `pt-${Date.now().toString(36)}-${idx}`,
        description: p.description.trim(),
        quantity: qty,
        unitCostCents: unitCents,
        totalCostCents: Math.round(qty * unitCents),
      };
    });

    const now = new Date().toISOString();
    const order: MaintenanceOrder = {
      id: `mto-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      folio: `MTO-${String(orders.length + 1).padStart(4, '0')}`,
      organizationId: orgId,
      branchId,
      equipmentId: asset.id,
      equipmentCode: asset.code,
      equipmentName: asset.name,
      planId: null,
      scheduleDueKey: null,
      kind: input.kind ?? 'correctivo',
      priority: input.priority ?? 'media',
      status: 'reportada',
      title: input.title.trim(),
      diagnosis: (input.diagnosis ?? '').trim(),
      assignedTechnician: (input.assignedTechnician ?? '').trim(),
      downtimeStartedAt: input.downtimeStartedAt ?? null,
      downtimeEndedAt: input.downtimeEndedAt ?? null,
      downtimeHours: 0,
      estimatedQuoteCents: Math.max(0, Math.round(Number(input.estimatedQuoteCents ?? 0))),
      approvalThresholdCents: 500000,
      approvedBy: null,
      approvedAt: null,
      laborCostCents: Math.max(0, Math.round(Number(input.laborCostCents ?? 0))),
      externalServiceCostCents: Math.max(
        0,
        Math.round(Number(input.externalServiceCostCents ?? 0)),
      ),
      parts,
      partsCostCents: 0,
      totalOperatingCostCents: 0,
      reconciledInvoiceFolio: null,
      reconciledInvoiceAmountCents: null,
      capitalizedApproved: false,
      beforeEvidenceUrl: input.beforeEvidenceUrl ?? null,
      afterEvidenceUrl: null,
      closedBy: null,
      closedAt: null,
      createdBy: session.user.fullName,
      createdAt: now,
      updatedAt: now,
    };

    this.recalculateOrderTotals(order);
    if (order.kind === 'correctivo' && !order.downtimeEndedAt) {
      asset.status = 'en_reparacion';
      asset.updatedAt = now;
    }

    orders.unshift(order);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'maintenance.order_created',
      targetType: 'maintenance_order',
      targetId: order.id,
      reason: `Orden ${order.folio} (${order.kind}) para ${asset.code}`,
    });
    return { order };
  }

  updateOrder(
    session: SessionContext,
    branchId: string,
    orderId: string,
    input: UpdateMaintenanceOrderInput,
  ): { order: MaintenanceOrder; equipmentStatus: EquipmentStatus } {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { equipment, orders } = this.ensureCollections(orgId);
    const order = orders.find((o) => o.id === orderId && o.branchId === branchId);
    if (!order) throw new NotFoundException('Orden de mantenimiento no encontrada.');
    const asset = equipment.find((e) => e.id === order.equipmentId);
    if (!asset) throw new NotFoundException('Equipo asociado no encontrado.');

    if (input.diagnosis !== undefined) order.diagnosis = input.diagnosis.trim();
    if (input.assignedTechnician !== undefined) {
      order.assignedTechnician = input.assignedTechnician.trim();
    }
    if (input.downtimeStartedAt !== undefined) {
      order.downtimeStartedAt = input.downtimeStartedAt;
    }
    if (input.downtimeEndedAt !== undefined) {
      order.downtimeEndedAt = input.downtimeEndedAt;
    }
    if (input.laborCostCents !== undefined) {
      order.laborCostCents = Math.max(0, Math.round(input.laborCostCents));
    }
    if (input.externalServiceCostCents !== undefined) {
      order.externalServiceCostCents = Math.max(0, Math.round(input.externalServiceCostCents));
    }
    if (input.parts !== undefined) {
      order.parts = input.parts.map((p, idx) => ({
        id: `pt-${Date.now().toString(36)}-${idx}`,
        description: p.description.trim(),
        quantity: Math.max(0, Number(p.quantity || 0)),
        unitCostCents: Math.max(0, Math.round(Number(p.unitCostCents || 0))),
        totalCostCents: Math.round(
          Math.max(0, Number(p.quantity || 0)) * Math.max(0, Math.round(Number(p.unitCostCents || 0))),
        ),
      }));
    }
    // Conciliar factura externa sin duplicar costo operativo
    if (input.reconciledInvoiceFolio !== undefined) {
      order.reconciledInvoiceFolio = input.reconciledInvoiceFolio?.trim() || null;
      if (typeof input.reconciledInvoiceAmountCents === 'number') {
        order.reconciledInvoiceAmountCents = Math.max(
          0,
          Math.round(input.reconciledInvoiceAmountCents),
        );
        // Al conciliar la factura del servicio externo, el importe conciliado reemplaza (no suma) al servicio externo
        order.externalServiceCostCents = order.reconciledInvoiceAmountCents;
      }
    }
    if (input.beforeEvidenceUrl !== undefined) {
      order.beforeEvidenceUrl = input.beforeEvidenceUrl;
    }
    if (input.afterEvidenceUrl !== undefined) {
      order.afterEvidenceUrl = input.afterEvidenceUrl;
    }
    if (input.approveCapitalization) {
      if (asset.ownership === 'arrendado') {
        throw new BadRequestException(
          'Un equipo arrendado no puede capitalizarse automáticamente.',
        );
      }
      if (order.kind !== 'mejora_capitalizable') {
        throw new BadRequestException(
          'Solo las órdenes clasificadas como mejora_capitalizable pueden capitalizarse.',
        );
      }
      order.capitalizedApproved = true;
    }

    const now = new Date().toISOString();
    if (input.status) {
      order.status = input.status;
      if (input.status === 'autorizada' && !order.approvedBy) {
        order.approvedBy = session.user.fullName;
        order.approvedAt = now;
      }
      if (input.status === 'cerrada') {
        order.closedBy = session.user.fullName;
        order.closedAt = now;
        if (input.returnEquipmentToService !== false) {
          asset.status = 'disponible';
          asset.updatedAt = now;
        }
      }
    }
    order.updatedAt = now;
    this.recalculateOrderTotals(order);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'maintenance.order_updated',
      targetType: 'maintenance_order',
      targetId: order.id,
      reason: `Orden ${order.folio} actualizada (${order.status}, total $${(order.totalOperatingCostCents / 100).toFixed(2)})`,
    });
    return { order, equipmentStatus: asset.status };
  }
}
