export type EquipmentCategory =
  | 'refrigeracion'
  | 'coccion'
  | 'extraccion'
  | 'climatizacion'
  | 'punto_venta'
  | 'red_impresion'
  | 'otro';

export type EquipmentStatus =
  | 'disponible'
  | 'requiere_revision'
  | 'fuera_de_servicio'
  | 'en_reparacion'
  | 'retirado';

export type EquipmentOwnership = 'propio' | 'arrendado';

export type EquipmentCriticality = 'baja' | 'media' | 'alta' | 'critica';

export type MaintenanceOrderKind = 'preventivo' | 'correctivo' | 'mejora_capitalizable';

export type MaintenanceOrderPriority = 'baja' | 'media' | 'alta' | 'urgente';

export type MaintenanceOrderStatus =
  | 'reportada'
  | 'asignada'
  | 'autorizada'
  | 'en_ejecucion'
  | 'espera_piezas'
  | 'verificacion'
  | 'cerrada';

export interface EquipmentAsset {
  id: string;
  organizationId: string;
  branchId: string;
  /** Identificador común opcional con contabilidad / activos (Fase 40) */
  accountingAssetId: string | null;
  code: string;
  serialNumber: string;
  name: string;
  category: EquipmentCategory;
  brand: string;
  model: string;
  location: string;
  responsibleName: string;
  supplierName: string;
  ownership: EquipmentOwnership;
  purchaseDate: string | null;
  purchaseCostCents: number;
  warrantyUntil: string | null;
  criticality: EquipmentCriticality;
  meterUnit: 'horas' | 'ciclos' | 'ninguno';
  meterValue: number;
  status: EquipmentStatus;
  photoUrl: string | null;
  manualUrl: string | null;
  /** Token aleatorio revocable para reporte público de fallas por QR */
  qrToken: string;
  qrRevoked: boolean;
  /** Productos del menú afectados si este equipo es crítico y queda fuera de servicio */
  affectedProductIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EquipmentTransferRecord {
  id: string;
  organizationId: string;
  equipmentId: string;
  fromBranchId: string;
  toBranchId: string;
  fromLocation: string;
  toLocation: string;
  reason: string;
  movedBy: string;
  movedAt: string;
}

export interface MaintenancePartLine {
  id: string;
  description: string;
  quantity: number;
  unitCostCents: number;
  totalCostCents: number;
  /** Si se consume del inventario de refacciones, referencia única */
  inventoryRefId?: string | null;
}

export interface MaintenancePlan {
  id: string;
  organizationId: string;
  branchId: string;
  equipmentId: string;
  title: string;
  triggerKind: 'dias' | 'horas' | 'ciclos';
  intervalValue: number;
  lastRunAt: string | null;
  nextDueDate: string; // YYYY-MM-DD
  nextDueMeter: number | null;
  defaultTechnician: string;
  checklistSteps: string[];
  active: boolean;
  createdAt: string;
}

export interface MaintenanceOrder {
  id: string;
  folio: string;
  organizationId: string;
  branchId: string;
  equipmentId: string;
  equipmentCode: string;
  equipmentName: string;
  planId: string | null;
  /** Clave de deduplicación para evitar dos órdenes por el mismo vencimiento */
  scheduleDueKey: string | null;
  kind: MaintenanceOrderKind;
  priority: MaintenanceOrderPriority;
  status: MaintenanceOrderStatus;
  title: string;
  diagnosis: string;
  assignedTechnician: string;
  downtimeStartedAt: string | null;
  downtimeEndedAt: string | null;
  downtimeHours: number;
  estimatedQuoteCents: number;
  approvalThresholdCents: number;
  approvedBy: string | null;
  approvedAt: string | null;
  laborCostCents: number;
  externalServiceCostCents: number;
  parts: MaintenancePartLine[];
  partsCostCents: number;
  /** Costo operativo total de mantenimiento (sin duplicar facturas conciliadas) */
  totalOperatingCostCents: number;
  /** Si se marca como factura conciliada externa, impide duplicar el costo de servicio externo */
  reconciledInvoiceFolio: string | null;
  reconciledInvoiceAmountCents: number | null;
  /** Solo las mejoras aprobadas contablemente se capitalizan (nunca reparaciones ni equipos arrendados) */
  capitalizedApproved: boolean;
  beforeEvidenceUrl: string | null;
  afterEvidenceUrl: string | null;
  closedBy: string | null;
  closedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EquipmentPublicQrInfo {
  equipmentCode: string;
  equipmentName: string;
  branchName: string;
  location: string;
  status: EquipmentStatus;
}

export interface EquipmentOverviewResponse {
  requestId: string;
  branchId: string;
  branchName: string;
  equipment: EquipmentAsset[];
  transfers: EquipmentTransferRecord[];
  plans: MaintenancePlan[];
  orders: MaintenanceOrder[];
  kpis: {
    totalEquipment: number;
    outOfServiceCount: number;
    openOrdersCount: number;
    totalDowntimeHours: number;
    totalOperatingCostCents: number;
    mttrHours: number;
    preventiveCompliancePct: number;
  };
}
