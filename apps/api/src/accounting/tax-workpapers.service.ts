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
  TaxObligationsOverviewResponse,
  TaxRuleConfig,
  TaxWorkpaperRecord,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

export interface SaveTaxRuleInput {
  entityRfc: string;
  regimenFiscal: string;
  stateCode: string;
  ivaRateDecimal: number;
  isnRateDecimal: number;
  validFrom: string;
  validUntil?: string | null;
  sourceRef: string;
}

export interface GenerateTaxWorkpaperInput {
  entityRfc: string;
  periodLabel: string; // YYYY-MM
  ivaTransferredChargedCents?: number;
  ivaTransferredPendingCents?: number;
  ivaCreditablePaidCents?: number;
  ivaCreditablePendingCents?: number;
  isrProvisionalCents?: number;
  withholdingsCents?: number;
  imssInfonavitCents?: number;
  payrollBaseCents?: number;
  creditOperationTotalCents?: number;
  creditPartialPaidCents?: number;
}

@Injectable()
export class TaxWorkpapersService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private assertAccess(session: SessionContext): void {
    if (
      session.role !== 'owner' &&
      session.role !== 'manager' &&
      session.role !== 'accounting'
    ) {
      throw new ForbiddenException(
        'Solo Dueño, Gerente o Contador autorizado pueden acceder a Impuestos y obligaciones.',
      );
    }
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.taxRulesByOrg = db.taxRulesByOrg ?? {};
    db.taxWorkpapersByOrg = db.taxWorkpapersByOrg ?? {};
    db.taxRulesByOrg[orgId] = db.taxRulesByOrg[orgId] ?? [];
    db.taxWorkpapersByOrg[orgId] = db.taxWorkpapersByOrg[orgId] ?? [];
    return {
      rules: db.taxRulesByOrg[orgId]!,
      workpapers: db.taxWorkpapersByOrg[orgId]!,
    };
  }

  getOverview(
    session: SessionContext,
    entityRfcOverride?: string,
    requestId = 'req-tax-ov',
  ): TaxObligationsOverviewResponse {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const { rules, workpapers } = this.ensureCollections(orgId);
    const entityRfc = (entityRfcOverride?.trim() || rules[0]?.entityRfc || 'XAXX010101000').toUpperCase();

    return {
      requestId,
      organizationId: orgId,
      entityRfc,
      rules,
      workpapers,
      upcomingCalendar: [
        { obligation: 'Pago provisional ISR / definitivo IVA', dueDate: '2027-01-17', applicable: true },
        { obligation: 'DIOT mensual', dueDate: '2027-01-31', applicable: true },
        { obligation: 'Impuesto Estatal sobre Nómina (ISN)', dueDate: '2027-01-17', applicable: true },
      ],
    };
  }

  saveRule(
    session: SessionContext,
    input: SaveTaxRuleInput,
  ): { rule: TaxRuleConfig } {
    this.assertAccess(session);
    const rfc = input.entityRfc.trim().toUpperCase();
    if (!rfc || !input.validFrom || !input.sourceRef.trim()) {
      throw new BadRequestException('Captura RFC, vigencia inicial y fuente normativa.');
    }
    const { rules } = this.ensureCollections(session.organization.id);
    const idx = rules.findIndex((r) => r.entityRfc === rfc && r.stateCode === input.stateCode.toUpperCase());
    const rule: TaxRuleConfig = {
      entityRfc: rfc,
      regimenFiscal: input.regimenFiscal.trim() || '601',
      stateCode: input.stateCode.trim().toUpperCase(),
      ivaRateDecimal: Number(input.ivaRateDecimal ?? 0.16),
      isnRateDecimal: Number(input.isnRateDecimal ?? 0.03),
      validFrom: input.validFrom,
      validUntil: input.validUntil ?? null,
      sourceRef: input.sourceRef.trim(),
    };
    if (idx >= 0) rules[idx] = rule;
    else rules.unshift(rule);

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'tax.rule_saved',
      targetType: 'tax_rule',
      targetId: `${rfc}:${rule.stateCode}`,
      reason: `Regla fiscal vigente desde ${rule.validFrom} (fuente: ${rule.sourceRef})`,
    });
    return { rule };
  }

  generateWorkpaper(
    session: SessionContext,
    input: GenerateTaxWorkpaperInput,
  ): { workpaper: TaxWorkpaperRecord } {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const { rules, workpapers } = this.ensureCollections(orgId);
    const rfc = input.entityRfc.trim().toUpperCase();
    const periodDate = `${input.periodLabel}-01`;

    // Verificar si existe regla vigente para el periodo
    const activeRule = rules.find(
      (r) =>
        r.entityRfc === rfc &&
        r.validFrom <= periodDate &&
        (!r.validUntil || r.validUntil >= periodDate),
    );

    const charged = Math.round(Number(input.ivaTransferredChargedCents ?? 0));
    const pendingTransferred = Math.round(Number(input.ivaTransferredPendingCents ?? 0));
    const creditablePaid = Math.round(Number(input.ivaCreditablePaidCents ?? 0));
    const creditablePending = Math.round(Number(input.ivaCreditablePendingCents ?? 0));
    const creditTotal = Math.round(Number(input.creditOperationTotalCents ?? 0));
    const creditPaid = Math.round(Number(input.creditPartialPaidCents ?? 0));
    const creditDiff = Math.max(0, creditTotal - creditPaid);

    const payrollBase = Math.round(Number(input.payrollBaseCents ?? 0));
    const isnCents = activeRule ? Math.round(payrollBase * activeRule.isnRateDecimal) : 0;

    const workpaper: TaxWorkpaperRecord = {
      id: `twp-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      entityRfc: rfc,
      periodLabel: input.periodLabel,
      regimenFiscal: activeRule?.regimenFiscal ?? 'sin_regla',
      stateCode: activeRule?.stateCode ?? 'N/D',
      status: activeRule ? 'borrador' : 'bloqueado_regla_faltante',
      ivaTransferredChargedCents: charged,
      ivaTransferredPendingCents: pendingTransferred,
      ivaCreditablePaidCents: creditablePaid,
      ivaCreditablePendingCents: creditablePending,
      ivaNetPayableCents: charged - creditablePaid,
      isrProvisionalCents: Math.round(Number(input.isrProvisionalCents ?? 0)),
      withholdingsCents: Math.round(Number(input.withholdingsCents ?? 0)),
      imssInfonavitCents: Math.round(Number(input.imssInfonavitCents ?? 0)),
      statePayrollTaxIsnCents: isnCents,
      creditOperationTotalCents: creditTotal,
      creditPartialPaidCents: creditPaid,
      creditDifferenceCents: creditDiff,
      ruleSource: activeRule?.sourceRef ?? 'Falta regla fiscal vigente',
      blockedReason: activeRule
        ? null
        : `Bloqueado: no existe regla fiscal vigente para ${rfc} en ${input.periodLabel}.`,
      approvedBy: null,
      approvedAt: null,
      createdAt: new Date().toISOString(),
    };
    workpapers.unshift(workpaper);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'tax.workpaper_generated',
      targetType: 'tax_workpaper',
      targetId: workpaper.id,
      reason: `Papel de trabajo ${input.periodLabel} (${workpaper.status})`,
    });

    return { workpaper };
  }

  approveWorkpaper(
    session: SessionContext,
    workpaperId: string,
  ): { workpaper: TaxWorkpaperRecord } {
    this.assertAccess(session);
    const { workpapers } = this.ensureCollections(session.organization.id);
    const wp = workpapers.find((w) => w.id === workpaperId);
    if (!wp) throw new NotFoundException('Papel de trabajo no encontrado.');
    if (wp.status === 'bloqueado_regla_faltante') {
      throw new ForbiddenException(
        'No se puede aprobar un cálculo definitivo sin regla fiscal vigente.',
      );
    }
    wp.status = 'aprobado_contador';
    wp.approvedBy = session.user.fullName;
    wp.approvedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'tax.workpaper_approved',
      targetType: 'tax_workpaper',
      targetId: wp.id,
      reason: `Papel de trabajo ${wp.periodLabel} aprobado por ${wp.approvedBy}`,
    });
    return { workpaper: wp };
  }
}
