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
  type SessionContext,
  type V4ApprovalDraft,
  type V4CentralConsolidation,
  type V4ExecutiveBriefing,
  type V4ForecastMetrics,
  type V4InventoryTransfer,
  type V4LoyaltyWalletPass,
  type V4ProductionLot,
  type V4PurchaseSuggestion,
  type V4UpsellQuote,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

@Injectable()
export class V4SuiteService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private ensureCollections() {
    const db = this.store.getRawDatabase();
    if (!db.v4WalletPassesByOrg) db.v4WalletPassesByOrg = {};
    if (!db.v4ConsolidationsByOrg) db.v4ConsolidationsByOrg = {};
    if (!db.v4ProductionLotsByOrg) db.v4ProductionLotsByOrg = {};
    if (!db.v4TransfersByOrg) db.v4TransfersByOrg = {};
    if (!db.v4ApprovalDraftsByOrg) db.v4ApprovalDraftsByOrg = {};
    if (!db.v4LoyaltyTxKeysByOrg) db.v4LoyaltyTxKeysByOrg = {};
    return {
      db,
      passes: db.v4WalletPassesByOrg,
      consolidations: db.v4ConsolidationsByOrg,
      lots: db.v4ProductionLotsByOrg,
      transfers: db.v4TransfersByOrg,
      drafts: db.v4ApprovalDraftsByOrg,
      txKeys: db.v4LoyaltyTxKeysByOrg,
    };
  }

  private assertBranch(session: SessionContext, branchId: string): void {
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('No tienes acceso a esta sucursal.');
    }
  }

  getOverview(session: SessionContext, branchId: string) {
    this.assertBranch(session, branchId);
    const { passes, consolidations, lots, transfers, drafts } = this.ensureCollections();
    const orgId = session.organization.id;
    return {
      walletPasses: passes[orgId] ?? [],
      consolidations: consolidations[orgId] ?? [],
      productionLots: lots[orgId] ?? [],
      transfers: transfers[orgId] ?? [],
      approvalDrafts: drafts[orgId] ?? [],
      executiveBriefing: this.getExecutiveBriefing(session, branchId, {
        salesMxn: 20000,
        variableCostMxn: 8000,
        expensesComplete: false,
      }),
    };
  }

  /**
   * Fase 59 · Fidelización avanzada:
   * - $355 elegibles a 1 pt / $10 completos = 35 pts
   * - Devolución parcial $60 -> $295 -> 29 pts (-6 pts)
   * - Canje concurrente atómico e idempotente (evita doble canje)
   */
  applyAdvancedLoyalty(
    session: SessionContext,
    input: {
      customerId: string;
      action: 'earn' | 'partial_refund' | 'redeem';
      eligibleAmountMxn?: number;
      refundAmountMxn?: number;
      pesosPerPoint?: number;
      pointsToRedeem?: number;
      eventKey: string;
    },
  ) {
    const { db, txKeys } = this.ensureCollections();
    const orgId = session.organization.id;
    const customer = (db.customersByOrg[orgId] ?? []).find((c) => c.id === input.customerId);
    if (!customer) throw new NotFoundException('Cliente no encontrado en esta empresa.');

    const keys = txKeys[orgId] ?? [];
    if (keys.includes(input.eventKey)) {
      return { customer, duplicateIgnored: true, pointsDelta: 0 };
    }

    const rate = Math.max(1, input.pesosPerPoint ?? 10);
    let pointsDelta = 0;

    if (input.action === 'earn') {
      pointsDelta = Math.floor(Math.max(0, input.eligibleAmountMxn ?? 0) / rate);
      customer.pointsBalance += pointsDelta;
    } else if (input.action === 'partial_refund') {
      const orig = Math.max(0, input.eligibleAmountMxn ?? 0);
      const ref = Math.max(0, input.refundAmountMxn ?? 0);
      const origPts = Math.floor(orig / rate);
      const newPts = Math.floor(Math.max(0, orig - ref) / rate);
      pointsDelta = newPts - origPts; // negativo
      customer.pointsBalance = Math.max(0, customer.pointsBalance + pointsDelta);
    } else if (input.action === 'redeem') {
      const reqPts = Math.max(1, Math.round(input.pointsToRedeem ?? 0));
      if (customer.pointsBalance < reqPts) {
        throw new ConflictException(
          `Saldo insuficiente para canjear ${reqPts} pts (disponible: ${customer.pointsBalance} pts).`,
        );
      }
      pointsDelta = -reqPts;
      customer.pointsBalance -= reqPts;
    }

    customer.updatedAt = new Date().toISOString();
    txKeys[orgId] = [input.eventKey, ...keys].slice(0, 500);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: null,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: `v4.loyalty_${input.action}`,
      targetType: 'customer',
      targetId: customer.id,
      reason: `Fidelización V4 (${input.action}): delta ${pointsDelta} pts -> saldo ${customer.pointsBalance}`,
    });
    return { customer, duplicateIgnored: false, pointsDelta };
  }

  /** Fase 60 · Apple Wallet & Google Wallet (pases con QR opaco revocable, sin PII) */
  issueWalletPass(
    session: SessionContext,
    input: {
      customerId: string;
      provider: 'apple_wallet_sandbox' | 'google_wallet_sandbox' | 'web_card';
      programName?: string;
    },
  ): V4LoyaltyWalletPass {
    const { db, passes } = this.ensureCollections();
    const orgId = session.organization.id;
    const customer = (db.customersByOrg[orgId] ?? []).find((c) => c.id === input.customerId);
    if (!customer) throw new NotFoundException('Cliente no encontrado.');

    const list = passes[orgId] ?? [];
    const existing = list.find(
      (p) => p.customerId === customer.id && p.provider === input.provider && !p.revoked,
    );
    if (existing) {
      existing.pointsBalance = customer.pointsBalance;
      existing.updatedAt = new Date().toISOString();
      return existing;
    }

    const now = new Date().toISOString();
    const pass: V4LoyaltyWalletPass = {
      id: `wp-${Date.now().toString(36)}`,
      organizationId: orgId,
      customerId: customer.id,
      provider: input.provider,
      opaqueQrToken: `WP-${crypto.randomBytes(8).toString('hex').toUpperCase()}`,
      programName: input.programName?.trim() || `${session.organization.name} Club`,
      tierName: customer.pointsBalance >= 500 ? 'VIP' : 'Socio',
      pointsBalance: customer.pointsBalance,
      revoked: false,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    passes[orgId] = [pass, ...list];
    this.store.persistAndAudit();
    return pass;
  }

  revokeWalletPass(session: SessionContext, passId: string): V4LoyaltyWalletPass {
    const { passes } = this.ensureCollections();
    const orgId = session.organization.id;
    const pass = (passes[orgId] ?? []).find((p) => p.id === passId);
    if (!pass) throw new NotFoundException('Pase no encontrado.');
    pass.revoked = true;
    pass.revokedAt = new Date().toISOString();
    pass.updatedAt = pass.revokedAt;
    this.store.persistAndAudit();
    return pass;
  }

  /** Fase 61 · Pronóstico de demanda con métricas reales (MAE, WAPE, sesgo) */
  evaluateForecastMetrics(
    input: {
      points: Array<{ predicted: number; actual: number; extraordinaryClosure?: boolean }>;
    },
  ): V4ForecastMetrics {
    const valid = input.points.filter((p) => !p.extraordinaryClosure);
    const excludedClosures = input.points.length - valid.length;
    if (valid.length === 0) {
      return { mae: 0, wapePct: null, meanBias: 0, evaluatedPoints: 0, excludedClosures };
    }
    let absErrSum = 0;
    let biasSum = 0;
    let actualSum = 0;
    for (const p of valid) {
      const err = p.predicted - p.actual;
      absErrSum += Math.abs(err);
      biasSum += err;
      actualSum += p.actual;
    }
    const mae = Number((absErrSum / valid.length).toFixed(2));
    const meanBias = Number((biasSum / valid.length).toFixed(2));
    const wapePct = actualSum > 0 ? Number(((absErrSum / actualSum) * 100).toFixed(2)) : null;
    return { mae, wapePct, meanBias, evaluatedPoints: valid.length, excludedClosures };
  }

  /** Fase 62 · Planificación inteligente de compras (con empaque, seguridad y aprobación) */
  computePurchaseSuggestion(input: {
    ingredientName: string;
    forecastPortions: number;
    gramsPerPortion: number;
    safetyGrams: number;
    freeStockGrams: number;
    confirmedIncomingGrams: number;
    packSizeGrams: number;
  }): V4PurchaseSuggestion {
    const requiredBaseGrams = Math.max(0, input.forecastPortions * input.gramsPerPortion);
    const netMissingGrams = Math.max(
      0,
      requiredBaseGrams +
        Math.max(0, input.safetyGrams) -
        Math.max(0, input.freeStockGrams) -
        Math.max(0, input.confirmedIncomingGrams),
    );
    const pack = Math.max(1, input.packSizeGrams || 1000);
    const suggestedPacks = netMissingGrams > 0 ? Math.ceil(netMissingGrams / pack) : 0;
    const surplusGrams = Math.max(0, suggestedPacks * pack - netMissingGrams);

    return {
      ingredientName: input.ingredientName,
      requiredBaseGrams,
      safetyGrams: input.safetyGrams,
      freeStockGrams: input.freeStockGrams,
      confirmedIncomingGrams: input.confirmedIncomingGrams,
      netMissingGrams,
      packSizeGrams: pack,
      suggestedPacks,
      surplusGrams,
      requiresApproval: true,
      explanation: `Requerido ${(requiredBaseGrams / 1000).toFixed(2)} kg + seguridad ${(input.safetyGrams / 1000).toFixed(2)} kg - libre ${(input.freeStockGrams / 1000).toFixed(2)} kg - confirmado ${(input.confirmedIncomingGrams / 1000).toFixed(2)} kg = faltan ${(netMissingGrams / 1000).toFixed(2)} kg → sugerir ${suggestedPacks} paquete(s) (excedente ${(surplusGrams / 1000).toFixed(2)} kg).`,
    };
  }

  /** Fase 63 · Almacén central: consolidación de solicitudes y recepción parcial idempotente */
  consolidateCentralPurchase(
    session: SessionContext,
    input: { ingredientName: string; branchRequestsKg: number[]; centralFreeStockKg: number },
  ): V4CentralConsolidation {
    const { consolidations } = this.ensureCollections();
    const orgId = session.organization.id;
    const totalRequestedKg = input.branchRequestsKg.reduce((s, n) => s + Math.max(0, n), 0);
    const proposedPurchaseKg = Math.max(0, totalRequestedKg - Math.max(0, input.centralFreeStockKg));
    const rec: V4CentralConsolidation = {
      id: `cons-${Date.now().toString(36)}`,
      organizationId: orgId,
      ingredientName: input.ingredientName,
      totalRequestedKg,
      centralFreeStockKg: input.centralFreeStockKg,
      proposedPurchaseKg,
      receivedKg: 0,
      pendingKg: proposedPurchaseKg,
      processedReceiptKeys: [],
      createdAt: new Date().toISOString(),
    };
    consolidations[orgId] = [rec, ...(consolidations[orgId] ?? [])];
    this.store.persistAndAudit();
    return rec;
  }

  receiveCentralPurchase(
    session: SessionContext,
    consolidationId: string,
    input: { receivedKg: number; receiptKey: string },
  ) {
    const { consolidations } = this.ensureCollections();
    const orgId = session.organization.id;
    const rec = (consolidations[orgId] ?? []).find((c) => c.id === consolidationId);
    if (!rec) throw new NotFoundException('Consolidación no encontrada.');
    if (rec.processedReceiptKeys.includes(input.receiptKey)) {
      return { consolidation: rec, duplicateIgnored: true };
    }
    const add = Math.max(0, Math.min(rec.pendingKg, input.receivedKg));
    rec.receivedKg = Number((rec.receivedKg + add).toFixed(3));
    rec.pendingKg = Number(Math.max(0, rec.proposedPurchaseKg - rec.receivedKg).toFixed(3));
    rec.processedReceiptKeys.push(input.receiptKey);
    this.store.persistAndAudit();
    return { consolidation: rec, duplicateIgnored: false };
  }

  /** Fase 64 · Cocina central: lote con rendimiento real, costo útil y bloqueo cuarentena */
  createProductionLot(
    session: SessionContext,
    input: {
      productName: string;
      inputKg: number;
      inputCostMxn: number;
      usableOutputKg: number;
      quarantined?: boolean;
    },
  ): V4ProductionLot {
    const { lots } = this.ensureCollections();
    const orgId = session.organization.id;
    if (!(input.usableOutputKg > 0)) {
      throw new BadRequestException('El rendimiento utilizable debe ser mayor a 0.');
    }
    const normalWasteKg = Math.max(0, Number((input.inputKg - input.usableOutputKg).toFixed(3)));
    const unitCostPerKgMxn = Number((input.inputCostMxn / input.usableOutputKg).toFixed(4));
    const lot: V4ProductionLot = {
      id: `lot-${Date.now().toString(36)}`,
      organizationId: orgId,
      batchCode: `LOTE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      productName: input.productName,
      inputKg: input.inputKg,
      inputCostMxn: input.inputCostMxn,
      usableOutputKg: input.usableOutputKg,
      normalWasteKg,
      unitCostPerKgMxn,
      quarantined: Boolean(input.quarantined),
      recalled: false,
      affectedBranchIds: [],
      createdAt: new Date().toISOString(),
    };
    lots[orgId] = [lot, ...(lots[orgId] ?? [])];
    this.store.persistAndAudit();
    return lot;
  }

  /** Fase 65 · Traspasos entre sucursales (con diferencias e investigación) y retiro de lote */
  dispatchTransfer(
    session: SessionContext,
    input: {
      lotId: string;
      fromBranchId: string;
      toBranchId: string;
      dispatchedKg: number;
      differentRfc?: boolean;
    },
  ): V4InventoryTransfer {
    const { lots, transfers } = this.ensureCollections();
    const orgId = session.organization.id;
    const lot = (lots[orgId] ?? []).find((l) => l.id === input.lotId);
    if (!lot) throw new NotFoundException('Lote no encontrado.');
    if (lot.quarantined || lot.recalled) {
      throw new ConflictException('Lote en cuarentena o retirado: distribución bloqueada.');
    }
    const tr: V4InventoryTransfer = {
      id: `trf-${Date.now().toString(36)}`,
      organizationId: orgId,
      lotId: lot.id,
      fromBranchId: input.fromBranchId,
      toBranchId: input.toBranchId,
      crossRfcFiscalReviewRequired: Boolean(input.differentRfc),
      dispatchedKg: input.dispatchedKg,
      receivedKg: 0,
      investigationDiscrepancyKg: 0,
      status: 'en_transito',
      processedReceiptKeys: [],
      createdAt: new Date().toISOString(),
    };
    if (!lot.affectedBranchIds.includes(input.toBranchId)) {
      lot.affectedBranchIds.push(input.toBranchId);
    }
    transfers[orgId] = [tr, ...(transfers[orgId] ?? [])];
    this.store.persistAndAudit();
    return tr;
  }

  receiveTransfer(
    session: SessionContext,
    transferId: string,
    input: { receivedKg: number; receiptKey: string },
  ) {
    const { transfers } = this.ensureCollections();
    const orgId = session.organization.id;
    const tr = (transfers[orgId] ?? []).find((t) => t.id === transferId);
    if (!tr) throw new NotFoundException('Traspaso no encontrado.');
    if (tr.processedReceiptKeys.includes(input.receiptKey)) {
      return { transfer: tr, duplicateIgnored: true };
    }
    tr.receivedKg = Number(Math.max(0, input.receivedKg).toFixed(3));
    tr.investigationDiscrepancyKg = Number(
      Math.max(0, tr.dispatchedKg - tr.receivedKg).toFixed(3),
    );
    tr.status =
      tr.investigationDiscrepancyKg > 0 ? 'recibido_con_diferencia' : 'recibido_completo';
    tr.processedReceiptKeys.push(input.receiptKey);
    this.store.persistAndAudit();
    return { transfer: tr, duplicateIgnored: false };
  }

  recallLot(session: SessionContext, lotId: string) {
    const { lots } = this.ensureCollections();
    const orgId = session.organization.id;
    const lot = (lots[orgId] ?? []).find((l) => l.id === lotId);
    if (!lot) throw new NotFoundException('Lote no encontrado.');
    lot.recalled = true;
    lot.quarantined = true;
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: null,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'v4.lot_recalled',
      targetType: 'production_lot',
      targetId: lot.id,
      reason: `Retiro de lote ${lot.batchCode} · Sucursales afectadas: ${lot.affectedBranchIds.join(', ') || 'ninguna'}`,
    });
    return { lot, affectedBranchIds: lot.affectedBranchIds };
  }

  /** Fases 66–67 · Menú inteligente y venta complementaria con contribución verificada */
  evaluateUpsell(input: {
    baseTotalMxn: number;
    upsellItemPriceMxn: number;
    promoDiscountMxn: number;
    combinedVariableCostMxn?: number | null;
  }): V4UpsellQuote {
    const totalIfAcceptedMxn = Number(
      Math.max(0, input.baseTotalMxn + input.upsellItemPriceMxn - input.promoDiscountMxn).toFixed(2),
    );
    const hasCost =
      input.combinedVariableCostMxn !== undefined && input.combinedVariableCostMxn !== null;
    const contributionMxn = hasCost
      ? Number((totalIfAcceptedMxn - Number(input.combinedVariableCostMxn)).toFixed(2))
      : null;
    return {
      baseTotalMxn: input.baseTotalMxn,
      upsellItemPriceMxn: input.upsellItemPriceMxn,
      promoDiscountMxn: input.promoDiscountMxn,
      totalIfAcceptedMxn,
      totalIfSkippedMxn: input.baseTotalMxn,
      combinedVariableCostMxn: hasCost ? Number(input.combinedVariableCostMxn) : null,
      contributionMxn,
      marginVerified: hasCost,
    };
  }

  /** Fase 68 · Asistente ejecutivo de solo lectura (cálculos deterministas en servidor) */
  getExecutiveBriefing(
    session: SessionContext,
    branchId: string,
    input: { salesMxn: number; variableCostMxn: number; expensesComplete: boolean; fixedExpensesMxn?: number },
  ): V4ExecutiveBriefing {
    this.assertBranch(session, branchId);
    const contributionMxn = Number((input.salesMxn - input.variableCostMxn).toFixed(2));
    const netProfitMxn = input.expensesComplete
      ? Number((contributionMxn - (input.fixedExpensesMxn ?? 0)).toFixed(2))
      : null;

    return {
      organizationId: session.organization.id,
      branchId,
      asOfIso: new Date().toISOString(),
      salesMxn: input.salesMxn,
      variableCostMxn: input.variableCostMxn,
      contributionMxn,
      netProfitMxn,
      netProfitNote: input.expensesComplete
        ? 'Cifras calculadas con gastos completos del periodo.'
        : 'Gastos incompletos en el periodo: no se reporta utilidad neta estimada.',
      topIssues: [
        'Revisar insumos bajo stock mínimo en sucursal.',
        'Verificar pedidos de reparto pendientes de corte de efectivo.',
        'Confirmar tareas de limpieza por aprobar en turno actual.',
      ],
      readOnly: true,
    };
  }

  /** Fase 69 · Borrador de autorización desde WhatsApp (idempotente, nunca ejecuta pagos/fiscal) */
  createApprovalDraft(
    session: SessionContext,
    branchId: string,
    input: {
      kind: 'compra' | 'campana' | 'turno' | 'inventario';
      summary: string;
      estimatedImpactMxn: number;
      messageIdempotencyKey: string;
    },
  ): { draft: V4ApprovalDraft; duplicateIgnored: boolean } {
    this.assertBranch(session, branchId);
    const { drafts } = this.ensureCollections();
    const orgId = session.organization.id;
    const list = drafts[orgId] ?? [];
    const existing = list.find((d) => d.messageIdempotencyKey === input.messageIdempotencyKey);
    if (existing) return { draft: existing, duplicateIgnored: true };

    const draft: V4ApprovalDraft = {
      id: `drf-${Date.now().toString(36)}`,
      organizationId: orgId,
      branchId,
      channel: 'whatsapp_sandbox',
      kind: input.kind,
      summary: input.summary.trim(),
      estimatedImpactMxn: Number(input.estimatedImpactMxn || 0),
      status: 'pendiente',
      messageIdempotencyKey: input.messageIdempotencyKey,
      createdAt: new Date().toISOString(),
    };
    drafts[orgId] = [draft, ...list];
    this.store.persistAndAudit();
    return { draft, duplicateIgnored: false };
  }
}
