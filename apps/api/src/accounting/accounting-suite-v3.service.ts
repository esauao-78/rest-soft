import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  addDays,
  addMonths,
  type AccountingExportTarget,
  type BudgetLineRecord,
  type ExternalFirmGrant,
  type SessionContext,
} from '@mesa-norte/contracts';
import { TreasuryService } from '../finance/treasury.service';
import { TenantStoreService } from '../store/tenant-store.service';
import { AccountingService } from './accounting.service';
import { FixedAssetsService } from './fixed-assets.service';

const XML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};
const xml = (value: string) => value.replace(/[&<>"']/g, (char) => XML_ENTITIES[char]!);

@Injectable()
export class AccountingSuiteV3Service {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(AccountingService) private readonly accounting: AccountingService,
    @Inject(FixedAssetsService) private readonly assets: FixedAssetsService,
    @Inject(TreasuryService) private readonly treasury: TreasuryService,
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
      budgets: budgets.map((b) => this.withActual(session, b)),
      firmGrants,
      annex24Ready: ov.accounts.length > 0,
    };
  }

  // Fase 44 · Contabilidad electrónica Anexo 24 SAT (XML)
  exportAnnex24Xml(
    session: SessionContext,
    kind: 'catalogo' | 'balanza' | 'polizas',
    entityId?: string,
    periodLabel = this.treasury.today(session.organization.id).slice(0, 7),
  ): { fileName: string; xml: string } {
    this.assertAccess(session);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodLabel)) {
      throw new BadRequestException('Elige el mes que vas a exportar.');
    }
    const [year, month] = periodLabel.split('-');
    const dates = { dateFrom: `${periodLabel}-01`, dateTo: addDays(`${addMonths(periodLabel, 1)}-01`, -1) };
    const ov = this.accounting.getOverview(session, entityId);
    const rfc = ov.entityRfc || 'XAXX010101000';
    const money = (cents: number) => (cents / 100).toFixed(2);
    const document = (prefix: string, root: string, schema: string, extra: string, body: string) => {
      const space = `http://www.sat.gob.mx/esquemas/ContabilidadE/1_3/${schema}`;
      return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<${prefix}:${root} xmlns:${prefix}="${space}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${space} ${space}/${schema}_1_3.xsd" Version="1.3" RFC="${xml(rfc)}" Mes="${month}" Anio="${year}"${extra}>`,
        body,
        `</${prefix}:${root}>`,
      ].join('\n');
    };

    if (kind === 'catalogo') {
      const nodes = ov.accounts
        .map(
          (a) =>
            `  <catalogocuentas:Ctas CodAgrup="${xml(a.satGroupCode)}" NumCta="${xml(a.code)}" Desc="${xml(a.name)}"${a.parentCode ? ` SubCtaDe="${xml(a.parentCode)}"` : ''} Nivel="${a.level}" Natur="${a.nature === 'deudora' ? 'D' : 'A'}"/>`,
        )
        .join('\n');
      return {
        fileName: `${rfc}${year}${month}CT.xml`,
        xml: document('catalogocuentas', 'Catalogo', 'CatalogoCuentas', '', nodes),
      };
    }

    if (kind === 'balanza') {
      const nodes = this.accounting
        .getTrialBalance(session, { entityId, ...dates })
        .rows.map(
          (r) =>
            `  <BCE:Ctas NumCta="${xml(r.accountCode)}" SaldoIni="${money(r.openingNetCents)}" Debe="${money(r.periodDebitCents)}" Haber="${money(r.periodCreditCents)}" SaldoFin="${money(r.endingNetCents)}"/>`,
        )
        .join('\n');
      return {
        fileName: `${rfc}${year}${month}BN.xml`,
        xml: document('BCE', 'Balanza', 'BalanzaComprobacion', ' TipoEnvio="N"', nodes),
      };
    }

    const nodes = this.accounting
      .getJournalsOverview(session, entityId)
      .entries.filter(
        (e) =>
          (e.status === 'contabilizado' || e.status === 'revertido') &&
          e.entryDate.startsWith(periodLabel),
      )
      .map((e) =>
        [
          `  <PLZ:Poliza NumUnIdenPol="${xml(e.folio)}" Fecha="${e.entryDate}" Concepto="${xml(e.concept.slice(0, 300))}">`,
          ...e.lines.map((l) => {
            const uuid = l.cfdiUuid ?? e.cfdiUuid;
            const open = `    <PLZ:Transaccion NumCta="${xml(l.accountCode)}" DesCta="${xml(l.accountName.slice(0, 100))}" Concepto="${xml(l.description.slice(0, 200))}" Debe="${money(l.debitCents)}" Haber="${money(l.creditCents)}"`;
            return uuid && l.thirdPartyRfc
              ? `${open}><PLZ:CompNal UUID_CFDI="${xml(uuid)}" RFC="${xml(l.thirdPartyRfc)}" MontoTotal="${money(e.totalDebitCents)}"/></PLZ:Transaccion>`
              : `${open}/>`;
          }),
          '  </PLZ:Poliza>',
        ].join('\n'),
      )
      .join('\n');
    return {
      fileName: `${rfc}${year}${month}PL.xml`,
      xml: document('PLZ', 'Polizas', 'PolizasPeriodo', ' TipoSolicitud="AF"', nodes),
    };
  }

  /** Lo gastado sale de las pólizas; un centro de costos solo cuenta su sucursal */
  private withActual(session: SessionContext, budget: BudgetLineRecord): BudgetLineRecord {
    if (!/^\d{4}-\d{2}$/.test(budget.periodLabel)) return budget;
    const center = (
      this.store.getRawDatabase().accountingCostCentersByOrg?.[session.organization.id] ?? []
    ).find((c) => c.code === budget.costCenterCode);
    const ledger = this.accounting.getBooksOverview(session, {
      accountCode: budget.accountCode,
      dateFrom: `${budget.periodLabel}-01`,
      dateTo: `${budget.periodLabel}-31`,
      ...(center ? { branchId: center.branchId } : {}),
    }).generalLedger[0];
    if (!ledger) return budget;
    const net = ledger.periodDebitCents - ledger.periodCreditCents;
    const actualCents = ledger.nature === 'deudora' ? net : -net + 0;
    return { ...budget, actualCents, varianceCents: budget.budgetedCents - actualCents };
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
    const others = budgets.filter(
      (b) =>
        b.costCenterCode !== budget.costCenterCode ||
        b.periodLabel !== budget.periodLabel ||
        b.accountCode !== budget.accountCode,
    );
    budgets.splice(0, budgets.length, budget, ...others);
    this.store.persistAndAudit();
    return { budget: this.withActual(session, budget) };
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
