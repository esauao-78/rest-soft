import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  AccountingExportTarget,
  BudgetLineRecord,
  ExternalFirmGrant,
  SessionContext,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';
import { AccountingService } from './accounting.service';
import { FixedAssetsService } from './fixed-assets.service';

@Injectable()
export class AccountingSuiteV3Service {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(AccountingService) private readonly accounting: AccountingService,
    @Inject(FixedAssetsService) private readonly assets: FixedAssetsService,
  ) {}

  private assertAccess(session: SessionContext): void {
    if (
      session.role !== 'owner' &&
      session.role !== 'manager' &&
      session.role !== 'accounting'
    ) {
      throw new ForbiddenException('Sin permiso para suite contable V3.');
    }
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.accountingBudgetsByOrg = db.accountingBudgetsByOrg ?? {};
    db.accountingFirmGrantsByOrg = db.accountingFirmGrantsByOrg ?? {};
    db.accountingBudgetsByOrg[orgId] = db.accountingBudgetsByOrg[orgId] ?? [];
    db.accountingFirmGrantsByOrg[orgId] = db.accountingFirmGrantsByOrg[orgId] ?? [];
    return {
      budgets: db.accountingBudgetsByOrg[orgId]!,
      firmGrants: db.accountingFirmGrantsByOrg[orgId]!,
    };
  }

  getOverview(session: SessionContext, entityId?: string, requestId = 'req-suite-ov') {
    this.assertAccess(session);
    const { budgets, firmGrants } = this.ensureCollections(session.organization.id);
    const ov = this.accounting.getOverview(session, entityId, requestId);
    return {
      requestId,
      organizationId: session.organization.id,
      entityRfc: ov.entityRfc,
      assets: this.assets.listAssets(session),
      budgets,
      firmGrants,
      annex24Ready: ov.accounts.length > 0,
    };
  }

  // Fase 44 · Contabilidad electrónica Anexo 24 SAT (XML)
  exportAnnex24Xml(
    session: SessionContext,
    kind: 'catalogo' | 'balanza' | 'polizas',
    entityId?: string,
    periodLabel = '2026-12',
  ): { fileName: string; xml: string } {
    this.assertAccess(session);
    const [year, month] = periodLabel.split('-');
    const ov = this.accounting.getOverview(session, entityId);
    const rfc = ov.entityRfc || 'XAXX010101000';

    if (kind === 'catalogo') {
      const nodes = ov.accounts
        .map(
          (a) =>
            `  <catalogocuentas:Ctas CodAgrup="${a.satGroupCode}" NumCta="${a.code}" Desc="${a.name.replace(/"/g, '')}" Nivel="${a.level}" Natur="${a.nature === 'deudora' ? 'D' : 'A'}"/>`,
        )
        .join('\n');
      return {
        fileName: `${rfc}${year}${month}CT.xml`,
        xml: `<?xml version="1.0" encoding="UTF-8"?>\n<catalogocuentas:Catalogo Version="1.3" RFC="${rfc}" Mes="${month}" Anio="${year}">\n${nodes}\n</catalogocuentas:Catalogo>`,
      };
    }

    if (kind === 'balanza') {
      const tb = this.accounting.getTrialBalance(session, { entityId });
      const nodes = tb.rows
        .filter((r) => r.isPostable)
        .map(
          (r) =>
            `  <BCE:Ctas NumCta="${r.accountCode}" SaldoIni="${(r.openingNetCents / 100).toFixed(2)}" Debe="${(r.periodDebitCents / 100).toFixed(2)}" Haber="${(r.periodCreditCents / 100).toFixed(2)}" SaldoFin="${(r.endingNetCents / 100).toFixed(2)}"/>`,
        )
        .join('\n');
      return {
        fileName: `${rfc}${year}${month}BN.xml`,
        xml: `<?xml version="1.0" encoding="UTF-8"?>\n<BCE:Balanza Version="1.3" RFC="${rfc}" Mes="${month}" Anio="${year}" TipoEnvio="N">\n${nodes}\n</BCE:Balanza>`,
      };
    }

    const journals = this.accounting.getJournalsOverview(session, entityId);
    const nodes = journals.entries
      .filter(
        (e) =>
          (e.status === 'contabilizado' || e.status === 'revertido') &&
          e.entryDate.startsWith(`${year}-${month}`),
      )
      .map(
        (e) => `  <PLZ:Poliza NumUnIdenPol="${e.folio}" Fecha="${e.entryDate}" Concepto="${e.concept.replace(/["<>]/g, '').replace(/&/g, '&amp;')}"/>`,
      )
      .join('\n');
    return {
      fileName: `${rfc}${year}${month}PL.xml`,
      xml: `<?xml version="1.0" encoding="UTF-8"?>\n<PLZ:Polizas Version="1.3" RFC="${rfc}" Mes="${month}" Anio="${year}" TipoSolicitud="AF">\n${nodes}\n</PLZ:Polizas>`,
    };
  }

  // Fase 45 · Presupuestos y centros de costos
  upsertBudget(
    session: SessionContext,
    input: { costCenterCode: string; periodLabel: string; accountCode: string; budgetedCents: number; actualCents?: number },
  ): { budget: BudgetLineRecord } {
    this.assertAccess(session);
    const { budgets } = this.ensureCollections(session.organization.id);
    const budgetedCents = Math.round(Number(input.budgetedCents || 0));
    const actualCents = Math.round(Number(input.actualCents || 0));
    const budget: BudgetLineRecord = {
      id: `bdg-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      costCenterCode: input.costCenterCode.trim().toUpperCase(),
      periodLabel: input.periodLabel,
      accountCode: input.accountCode.trim(),
      budgetedCents,
      actualCents,
      varianceCents: budgetedCents - actualCents,
      createdAt: new Date().toISOString(),
    };
    budgets.unshift(budget);
    this.store.persistAndAudit();
    return { budget };
  }

  // Fase 47 · Portal de despachos (solo lectura por empresa/RFC)
  grantFirmAccess(
    session: SessionContext,
    input: { firmName: string; contactEmail: string; entityRfc: string },
  ): { grant: ExternalFirmGrant } {
    this.assertAccess(session);
    if (!input.firmName.trim() || !input.contactEmail.trim()) {
      throw new BadRequestException('Captura nombre y correo del despacho.');
    }
    const { firmGrants } = this.ensureCollections(session.organization.id);
    const grant: ExternalFirmGrant = {
      id: `firm-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      firmName: input.firmName.trim(),
      contactEmail: input.contactEmail.trim().toLowerCase(),
      entityRfc: input.entityRfc.trim().toUpperCase(),
      readOnly: true,
      active: true,
      grantedBy: session.user.fullName,
      grantedAt: new Date().toISOString(),
    };
    firmGrants.unshift(grant);
    this.store.persistAndAudit();
    return { grant };
  }

  // Fase 48 · Contador IA (solo lectura, funciones tipadas)
  askReadOnlyAccountant(
    session: SessionContext,
    question: string,
    entityId?: string,
  ): { readOnly: true; answer: string; metrics: Record<string, number> } {
    this.assertAccess(session);
    const fs = this.accounting.getFinancialStatements(session, { entityId });
    const q = (question ?? '').toLowerCase();
    const answer = q.includes('efectivo') || q.includes('flujo')
      ? `Consulta de solo lectura: efectivo final $${(fs.cashFlow.endingCashCents / 100).toFixed(2)} (variación $${(fs.cashFlow.netCashChangeCents / 100).toFixed(2)}).`
      : `Consulta de solo lectura (${fs.entityRfc}): Activo $${(fs.balanceSheet.totalAssetsCents / 100).toFixed(2)}, Pasivo $${(fs.balanceSheet.totalLiabilitiesCents / 100).toFixed(2)}, Resultado $${(fs.incomeStatement.netIncomeCents / 100).toFixed(2)}.`;
    return {
      readOnly: true,
      answer,
      metrics: {
        totalAssetsCents: fs.balanceSheet.totalAssetsCents,
        totalLiabilitiesCents: fs.balanceSheet.totalLiabilitiesCents,
        netIncomeCents: fs.incomeStatement.netIncomeCents,
        endingCashCents: fs.cashFlow.endingCashCents,
      },
    };
  }

  // Fase 49 · Intercambio contable (CONTPAQi, COI, LibrePAQ, Alegra)
  exportForExternalSoftware(
    session: SessionContext,
    target: AccountingExportTarget,
    entityId?: string,
  ): { target: AccountingExportTarget; fileName: string; content: string } {
    this.assertAccess(session);
    const books = this.accounting.exportBooksCsv(session, { entityId });
    return {
      target,
      fileName: `export-${target}-${books.fileName}`,
      content: `# FORMATO=${target.toUpperCase()}\n${books.csv}`,
    };
  }
}
