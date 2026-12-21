export interface V2HrWhatsappNotice {
  id: string;
  organizationId: string;
  branchId: string;
  recipientName: string;
  message: string;
  kind: 'comunicado' | 'aviso_turno' | 'solicitud_permiso';
  status: 'enviado_sandbox' | 'pendiente_revision';
  createdAt: string;
}

export interface V2CandidateRecord {
  id: string;
  organizationId: string;
  branchId: string;
  fullName: string;
  position: string;
  stage: 'postulado' | 'entrevista' | 'oferta' | 'contratado' | 'descartado';
  score: number | null;
  createdAt: string;
}

export interface V2ChecklistTemplate {
  id: string;
  organizationId: string;
  branchId: string;
  shift: 'apertura' | 'intermedio' | 'cierre';
  title: string;
  items: Array<{ id: string; label: string; done: boolean }>;
  completedBy: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface V2PurchaseOrderRecord {
  id: string;
  organizationId: string;
  branchId: string;
  supplierName: string;
  folio: string;
  items: Array<{ description: string; qtyOrdered: number; qtyReceived: number; unitCostCents: number }>;
  totalCents: number;
  status: 'requisicion' | 'emitida' | 'parcial' | 'recibida';
  createdAt: string;
}

export interface V2MenuRecommendation {
  productName: string;
  classification: 'estrella' | 'caballo_batalla' | 'rompecabezas' | 'perro';
  marginPct: number;
  suggestion: string;
}

export interface V2ReputationSurvey {
  id: string;
  organizationId: string;
  branchId: string;
  guestName: string;
  score: number; // 0..10 NPS
  comment: string;
  followUpStatus: 'abierta' | 'resuelta';
  createdAt: string;
}

export interface V2OrderDisplayTicket {
  id: string;
  folio: string;
  status: 'preparando' | 'listo' | 'entregado';
  updatedAt: string;
}

export interface V2AutomationRule {
  id: string;
  organizationId: string;
  name: string;
  trigger: 'stock_bajo' | 'retraso_kds' | 'cumpleanos_cliente';
  action: 'alerta_gerente' | 'whatsapp_sandbox' | 'cupon_lealtad';
  enabled: boolean;
  executionsCount: number;
  createdAt: string;
}

export interface V2ModulesOverviewResponse {
  requestId: string;
  organizationId: string;
  branchId: string;
  whatsappNotices: V2HrWhatsappNotice[]; // Fase 23
  candidates: V2CandidateRecord[]; // Fase 24
  checklists: V2ChecklistTemplate[]; // Fase 25
  activeEquipmentCount: number; // Fase 26 (reutiliza equipos 51-52 sin duplicar)
  purchaseOrders: V2PurchaseOrderRecord[]; // Fase 27
  menuRecommendations: V2MenuRecommendation[]; // Fase 28B
  surveys: V2ReputationSurvey[]; // Fase 29
  npsAverage: number;
  orderDisplayTickets: V2OrderDisplayTicket[]; // Fase 30
  automations: V2AutomationRule[]; // Fase 31
  summaryV2: {
    completedCount: number;
    pendingModules: string[];
  };
}
