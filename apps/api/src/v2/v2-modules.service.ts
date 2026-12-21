import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  SessionContext,
  V2AutomationRule,
  V2CandidateRecord,
  V2ChecklistTemplate,
  V2HrWhatsappNotice,
  V2MenuRecommendation,
  V2ModulesOverviewResponse,
  V2PurchaseOrderRecord,
  V2ReputationSurvey,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

@Injectable()
export class V2ModulesService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private assertAccess(session: SessionContext, branchId: string): void {
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('Sin acceso a la sucursal solicitada.');
    }
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.v2WhatsappNoticesByOrg = db.v2WhatsappNoticesByOrg ?? {};
    db.v2CandidatesByOrg = db.v2CandidatesByOrg ?? {};
    db.v2ChecklistsByOrg = db.v2ChecklistsByOrg ?? {};
    db.v2PurchaseOrdersByOrg = db.v2PurchaseOrdersByOrg ?? {};
    db.v2SurveysByOrg = db.v2SurveysByOrg ?? {};
    db.v2AutomationsByOrg = db.v2AutomationsByOrg ?? {};

    db.v2WhatsappNoticesByOrg[orgId] = db.v2WhatsappNoticesByOrg[orgId] ?? [];
    db.v2CandidatesByOrg[orgId] = db.v2CandidatesByOrg[orgId] ?? [];
    db.v2ChecklistsByOrg[orgId] = db.v2ChecklistsByOrg[orgId] ?? [];
    db.v2PurchaseOrdersByOrg[orgId] = db.v2PurchaseOrdersByOrg[orgId] ?? [];
    db.v2SurveysByOrg[orgId] = db.v2SurveysByOrg[orgId] ?? [];
    db.v2AutomationsByOrg[orgId] = db.v2AutomationsByOrg[orgId] ?? [];

    return {
      db,
      whatsappNotices: db.v2WhatsappNoticesByOrg[orgId]!,
      candidates: db.v2CandidatesByOrg[orgId]!,
      checklists: db.v2ChecklistsByOrg[orgId]!,
      purchaseOrders: db.v2PurchaseOrdersByOrg[orgId]!,
      surveys: db.v2SurveysByOrg[orgId]!,
      automations: db.v2AutomationsByOrg[orgId]!,
    };
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    requestId = 'req-v2-ov',
  ): V2ModulesOverviewResponse {
    this.assertAccess(session, branchId);
    const orgId = session.organization.id;
    const { db, whatsappNotices, candidates, checklists, purchaseOrders, surveys, automations } =
      this.ensureCollections(orgId);

    // Fase 26: reutiliza directamente equipmentByOrg (Fases 51-52) sin duplicar
    const activeEquipmentCount = (db.equipmentByOrg?.[orgId] ?? []).filter(
      (e) => e.status === 'disponible',
    ).length;

    // Fase 28B: recomendaciones de ingeniería de menú basadas en catálogo real
    const products = db.productsByOrg?.[orgId] ?? [];
    const menuRecommendations: V2MenuRecommendation[] = products.slice(0, 6).map((p) => {
      const price = p.basePriceCents ?? 15000;
      const cost = p.costCents ?? Math.round(price * 0.35);
      const marginPct = price > 0 ? Math.round(((price - cost) / price) * 1000) / 10 : 0;
      const classification: V2MenuRecommendation['classification'] =
        marginPct >= 65 ? 'estrella' : marginPct >= 50 ? 'caballo_batalla' : marginPct >= 35 ? 'rompecabezas' : 'perro';
      const suggestion =
        classification === 'estrella'
          ? 'Destacar en carta QR y tienda en línea.'
          : classification === 'caballo_batalla'
            ? 'Sugerir extras/complementos para subir ticket.'
            : classification === 'rompecabezas'
              ? 'Revisar porción o precio de venta.'
              : 'Evaluar rediseño de receta o retiro.';
      return { productName: p.name, classification, marginPct, suggestion };
    });

    // Fase 30: pantalla de pedidos (reutiliza ordersByBranch)
    const orderDisplayTickets = (db.ordersByBranch?.[branchId] ?? [])
      .slice(0, 12)
      .map((o) => ({
        id: o.id,
        folio: o.folio,
        status: (o.elaborationStatus === 'listo'
          ? 'listo'
          : o.elaborationStatus === 'entregado'
            ? 'entregado'
            : 'preparando') as 'preparando' | 'listo' | 'entregado',
        updatedAt: o.updatedAt,
      }));

    const scopedSurveys = surveys.filter((s) => s.branchId === branchId);
    const npsAverage =
      scopedSurveys.length > 0
        ? Math.round((scopedSurveys.reduce((s, x) => s + x.score, 0) / scopedSurveys.length) * 10) / 10
        : 0;

    return {
      requestId,
      organizationId: orgId,
      branchId,
      whatsappNotices: whatsappNotices.filter((w) => w.branchId === branchId),
      candidates: candidates.filter((c) => c.branchId === branchId),
      checklists: checklists.filter((c) => c.branchId === branchId),
      activeEquipmentCount,
      purchaseOrders: purchaseOrders.filter((p) => p.branchId === branchId),
      menuRecommendations,
      surveys: scopedSurveys,
      npsAverage,
      orderDisplayTickets,
      automations,
      summaryV2: {
        completedCount: 10,
        pendingModules: [],
      },
    };
  }

  // Fase 23 · RH WhatsApp (Sandbox)
  createWhatsappNotice(
    session: SessionContext,
    input: { branchId: string; recipientName: string; message: string; kind: V2HrWhatsappNotice['kind'] },
  ): { notice: V2HrWhatsappNotice } {
    this.assertAccess(session, input.branchId);
    const { whatsappNotices } = this.ensureCollections(session.organization.id);
    const notice: V2HrWhatsappNotice = {
      id: `v2wa-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      branchId: input.branchId,
      recipientName: input.recipientName.trim(),
      message: input.message.trim(),
      kind: input.kind,
      status: 'enviado_sandbox',
      createdAt: new Date().toISOString(),
    };
    whatsappNotices.unshift(notice);
    this.store.persistAndAudit();
    return { notice };
  }

  // Fase 24 · Talento y reclutamiento
  createCandidate(
    session: SessionContext,
    input: { branchId: string; fullName: string; position: string; score?: number | null },
  ): { candidate: V2CandidateRecord } {
    this.assertAccess(session, input.branchId);
    const { candidates } = this.ensureCollections(session.organization.id);
    const candidate: V2CandidateRecord = {
      id: `v2cand-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      branchId: input.branchId,
      fullName: input.fullName.trim(),
      position: input.position.trim(),
      stage: 'postulado',
      score: typeof input.score === 'number' ? input.score : null,
      createdAt: new Date().toISOString(),
    };
    candidates.unshift(candidate);
    this.store.persistAndAudit();
    return { candidate };
  }

  // Fase 25 · Checklists operativos
  createChecklist(
    session: SessionContext,
    input: { branchId: string; shift: V2ChecklistTemplate['shift']; title: string; labels: string[] },
  ): { checklist: V2ChecklistTemplate } {
    this.assertAccess(session, input.branchId);
    const { checklists } = this.ensureCollections(session.organization.id);
    const checklist: V2ChecklistTemplate = {
      id: `v2chk-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      branchId: input.branchId,
      shift: input.shift,
      title: input.title.trim(),
      items: input.labels.map((l, idx) => ({ id: `ci-${idx + 1}`, label: l.trim(), done: false })),
      completedBy: null,
      completedAt: null,
      createdAt: new Date().toISOString(),
    };
    checklists.unshift(checklist);
    this.store.persistAndAudit();
    return { checklist };
  }

  toggleChecklistItem(
    session: SessionContext,
    checklistId: string,
    itemId: string,
  ): { checklist: V2ChecklistTemplate } {
    const { checklists } = this.ensureCollections(session.organization.id);
    const chk = checklists.find((c) => c.id === checklistId);
    if (!chk) throw new NotFoundException('Checklist no encontrado.');
    const item = chk.items.find((i) => i.id === itemId);
    if (!item) throw new NotFoundException('Ítem no encontrado.');
    item.done = !item.done;
    if (chk.items.every((i) => i.done)) {
      chk.completedBy = session.user.fullName;
      chk.completedAt = new Date().toISOString();
    } else {
      chk.completedBy = null;
      chk.completedAt = null;
    }
    this.store.persistAndAudit();
    return { checklist: chk };
  }

  // Fase 27 · Compras avanzadas (requisición / OC / recepción parcial)
  createPurchaseOrder(
    session: SessionContext,
    input: {
      branchId: string;
      supplierName: string;
      items: Array<{ description: string; qtyOrdered: number; unitCostCents: number }>;
    },
  ): { purchaseOrder: V2PurchaseOrderRecord } {
    this.assertAccess(session, input.branchId);
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException('Agrega al menos un artículo a la orden de compra.');
    }
    const { purchaseOrders } = this.ensureCollections(session.organization.id);
    const items = input.items.map((it) => ({
      description: it.description.trim(),
      qtyOrdered: Number(it.qtyOrdered || 0),
      qtyReceived: 0,
      unitCostCents: Math.round(Number(it.unitCostCents || 0)),
    }));
    const totalCents = items.reduce((s, it) => s + Math.round(it.qtyOrdered * it.unitCostCents), 0);
    const purchaseOrder: V2PurchaseOrderRecord = {
      id: `v2po-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      branchId: input.branchId,
      supplierName: input.supplierName.trim(),
      folio: `OC-${String(purchaseOrders.length + 1).padStart(4, '0')}`,
      items,
      totalCents,
      status: 'emitida',
      createdAt: new Date().toISOString(),
    };
    purchaseOrders.unshift(purchaseOrder);
    this.store.persistAndAudit();
    return { purchaseOrder };
  }

  // Fase 29 · Reputación y NPS
  createSurvey(
    session: SessionContext,
    input: { branchId: string; guestName: string; score: number; comment: string },
  ): { survey: V2ReputationSurvey } {
    this.assertAccess(session, input.branchId);
    const score = Math.min(10, Math.max(0, Math.round(Number(input.score || 0))));
    const { surveys } = this.ensureCollections(session.organization.id);
    const survey: V2ReputationSurvey = {
      id: `v2nps-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      branchId: input.branchId,
      guestName: input.guestName.trim() || 'Comensal',
      score,
      comment: input.comment.trim(),
      followUpStatus: score <= 6 ? 'abierta' : 'resuelta',
      createdAt: new Date().toISOString(),
    };
    surveys.unshift(survey);
    this.store.persistAndAudit();
    return { survey };
  }

  // Fase 31 · Automatizaciones
  createAutomation(
    session: SessionContext,
    input: { name: string; trigger: V2AutomationRule['trigger']; action: V2AutomationRule['action'] },
  ): { rule: V2AutomationRule } {
    const { automations } = this.ensureCollections(session.organization.id);
    const rule: V2AutomationRule = {
      id: `v2aut-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      name: input.name.trim(),
      trigger: input.trigger,
      action: input.action,
      enabled: true,
      executionsCount: 0,
      createdAt: new Date().toISOString(),
    };
    automations.unshift(rule);
    this.store.persistAndAudit();
    return { rule };
  }
}
