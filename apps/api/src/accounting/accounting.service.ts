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
  AccountNature,
  AccountType,
  AccountingAccount,
  AccountingBooksResponse,
  AccountingCostCenter,
  AccountingFiscalYear,
  AccountingJournalsOverviewResponse,
  AccountingMode,
  AccountingOperationEvent,
  AccountingOverviewResponse,
  AccountingPeriod,
  AccountingSyncResult,
  AccountingRuleException,
  FinancialStatementLine,
  FinancialStatementsResponse,
  GeneralLedgerAccountSummary,
  JournalEntry,
  JournalEntryLine,
  JournalEntryType,
  LedgerJournalRow,
  OpeningBalanceBatch,
  OpeningBalanceLine,
  OpeningBalanceValidationResult,
  SessionContext,
  TrialBalanceResponse,
  TrialBalanceRow,
} from '@mesa-norte/contracts';
import { localDate } from '../finance/bank-ledger';
import type { OperationEntry } from '../finance/operation-entries';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export const SAT_CATALOG_VERSION = 'SAT-A24-2026.1';

const RESTAURANT_CHART_TEMPLATE: ReadonlyArray<{
  code: string;
  name: string;
  parentCode: string | null;
  level: number;
  type: AccountType;
  nature: AccountNature;
  isPostable: boolean;
  satGroupCode: string;
}> = [
  // Activos
  { code: '101', name: 'Caja', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: false, satGroupCode: '101' },
  { code: '101.01', name: 'Caja general y POS', parentCode: '101', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '101.01' },
  { code: '101.02', name: 'Efectivo en caja fuerte', parentCode: '101', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '101.01' },
  { code: '102', name: 'Bancos', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: false, satGroupCode: '102' },
  { code: '102.01', name: 'Bancos nacionales MXN', parentCode: '102', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '102.01' },
  { code: '105', name: 'Clientes y cuentas por liquidar', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: false, satGroupCode: '105' },
  { code: '105.01', name: 'Clientes nacionales', parentCode: '105', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '105.01' },
  { code: '105.02', name: 'Terminales y delivery por liquidar', parentCode: '105', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '105.01' },
  { code: '107', name: 'Deudores diversos', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: false, satGroupCode: '107' },
  { code: '107.01', name: 'Fondos y retiros de caja por comprobar', parentCode: '107', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '107.05' },
  { code: '107.02', name: 'Socios y accionistas', parentCode: '107', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '107.02' },
  { code: '115', name: 'Inventarios', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: false, satGroupCode: '115' },
  { code: '115.01', name: 'Inventario de alimentos', parentCode: '115', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '115.01' },
  { code: '115.02', name: 'Inventario de bebidas', parentCode: '115', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '115.01' },
  { code: '115.03', name: 'Inventario de empaques y desechables', parentCode: '115', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '115.02' },
  { code: '118', name: 'Impuestos acreditables', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: false, satGroupCode: '118' },
  { code: '118.01', name: 'IVA acreditable pagado', parentCode: '118', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '118.01' },
  { code: '119.01', name: 'IVA pendiente de acreditar', parentCode: '118', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '119.01' },
  { code: '154.01', name: 'Equipo de cocina y mobiliario', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '154.01' },
  { code: '171.01', name: 'Depreciación acumulada de equipo', parentCode: null, level: 1, type: 'activo', nature: 'acreedora', isPostable: true, satGroupCode: '171.01' },
  // Pasivos
  { code: '201', name: 'Proveedores', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: false, satGroupCode: '201' },
  { code: '201.01', name: 'Proveedores nacionales', parentCode: '201', level: 2, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '201.01' },
  { code: '202.01', name: 'Préstamos por pagar', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '202.01' },
  { code: '205.01', name: 'Propinas por pagar al personal', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '205.06' },
  { code: '205.02', name: 'Acreedores diversos', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '205.06' },
  { code: '208.01', name: 'IVA trasladado cobrado', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '208.01' },
  { code: '209.01', name: 'IVA trasladado no cobrado', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '209.01' },
  { code: '210.01', name: 'Sueldos y nómina por pagar', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '210.01' },
  { code: '213.01', name: 'Impuestos por pagar', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '213.01' },
  { code: '216.01', name: 'Impuestos y cuotas retenidas por pagar', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '216.01' },
  // Capital
  { code: '301.01', name: 'Capital social / aportaciones', parentCode: null, level: 1, type: 'capital', nature: 'acreedora', isPostable: true, satGroupCode: '301.01' },
  { code: '304.01', name: 'Resultados acumulados', parentCode: null, level: 1, type: 'capital', nature: 'acreedora', isPostable: true, satGroupCode: '304.01' },
  // Ingresos, Costos y Gastos
  { code: '401.01', name: 'Ventas de alimentos y bebidas', parentCode: null, level: 1, type: 'ingreso', nature: 'acreedora', isPostable: true, satGroupCode: '401.01' },
  { code: '402.01', name: 'Devoluciones y descuentos sobre ventas', parentCode: null, level: 1, type: 'ingreso', nature: 'deudora', isPostable: true, satGroupCode: '402.01' },
  { code: '501.01', name: 'Costo de venta alimentos y bebidas', parentCode: null, level: 1, type: 'costo', nature: 'deudora', isPostable: true, satGroupCode: '501.01' },
  { code: '501.02', name: 'Mermas y desperdicios operativos', parentCode: null, level: 1, type: 'costo', nature: 'deudora', isPostable: true, satGroupCode: '501.01' },
  { code: '601.01', name: 'Sueldos, salarios y cargas sociales', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.01' },
  { code: '601.02', name: 'Renta y arrendamiento de local', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.46' },
  { code: '601.03', name: 'Servicios (luz, agua, gas, internet)', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.52' },
  { code: '601.04', name: 'Comisiones bancarias y plataformas', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.73' },
  { code: '601.05', name: 'Mantenimiento de equipos', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.56' },
  { code: '601.06', name: 'Depreciación contable del periodo', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '613.01' },
  { code: '601.07', name: 'Marketing y publicidad', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.61' },
  { code: '601.10', name: 'Gastos de operación', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.84' },
  { code: '601.11', name: 'Gastos de administración', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.84' },
  { code: '601.12', name: 'Diferencias de caja', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '601.84' },
  { code: '703.01', name: 'Otros gastos', parentCode: null, level: 1, type: 'gasto', nature: 'deudora', isPostable: true, satGroupCode: '703.21' },
  { code: '704.01', name: 'Otros ingresos', parentCode: null, level: 1, type: 'ingreso', nature: 'acreedora', isPostable: true, satGroupCode: '704.23' },
];

export interface CreateAccountInput {
  entityId: string;
  code: string;
  name: string;
  parentCode?: string | null;
  type: AccountType;
  nature: AccountNature;
  isPostable?: boolean;
  satGroupCode?: string;
}

export interface ImportOpeningBalanceInput {
  entityId: string;
  cutoffDate: string; // YYYY-MM-DD
  currency?: 'MXN' | 'USD';
  csvText?: string;
  lines?: OpeningBalanceLine[];
}

export interface CreateJournalEntryInput {
  entityId?: string;
  entryDate: string; // YYYY-MM-DD
  type: JournalEntryType;
  concept: string;
  currency?: 'MXN' | 'USD';
  idempotencyKey?: string | null;
  originType?: string | null;
  originRef?: string | null;
  cfdiUuid?: string | null;
  ruleApplied?: string | null;
  evidenceRef?: string | null;
  autoPost?: boolean;
  lines: Array<{
    accountCode: string;
    description?: string;
    debitCents: number;
    creditCents: number;
    branchId?: string | null;
    costCenterCode?: string | null;
    thirdPartyRfc?: string | null;
    cfdiUuid?: string | null;
  }>;
}

export interface ProcessAccountingEventInput {
  entityId?: string;
  event: AccountingOperationEvent | string;
  eventDate: string; // YYYY-MM-DD
  originRef: string;
  amountCents: number;
  ivaRateDecimal?: number; // ej. 0.16
  tipCents?: number;
  isPartialRefund?: boolean;
  cfdiUuid?: string | null;
  description?: string;
}

export interface AccountingBooksFilterInput {
  entityId?: string;
  dateFrom?: string;
  dateTo?: string;
  folio?: string;
  accountCode?: string;
  thirdPartyRfc?: string;
  cfdiUuid?: string;
  branchId?: string;
  costCenterCode?: string;
}

function sanitizeCsvCell(raw: string): string {
  const s = String(raw ?? '');
  const trimmed = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${trimmed.replace(/"/g, '""')}"`;
}

function parseOpeningCsv(csvText: string): OpeningBalanceLine[] {
  const rows = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (rows.length === 0) return [];

  const startIdx = /^codigo|account|cuenta/i.test(rows[0]!) ? 1 : 0;
  const result: OpeningBalanceLine[] = [];
  for (let i = startIdx; i < rows.length; i += 1) {
    const cols = rows[i]!.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const accountCode = cols[0] ?? '';
    if (!accountCode) continue;
    const debitMxn = Number.parseFloat(cols[1] ?? '0') || 0;
    const creditMxn = Number.parseFloat(cols[2] ?? '0') || 0;
    const rfc = (cols[3] ?? '').toUpperCase() || undefined;
    const auxiliaryRef = cols[4] || null;
    result.push({
      accountCode,
      debitCents: Math.round(Math.max(0, debitMxn) * 100),
      creditCents: Math.round(Math.max(0, creditMxn) * 100),
      rfc,
      auxiliaryRef,
    });
  }
  return result;
}

@Injectable()
export class AccountingService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saasBilling: SaasBillingService,
  ) {}

  private resolveMode(organizationId: string): AccountingMode {
    try {
      this.saasBilling.assertModuleEnabled(
        organizationId,
        null,
        'contabilidad.integral',
      );
      return 'integral';
    } catch {
      this.saasBilling.assertModuleEnabled(
        organizationId,
        null,
        'contabilidad.asistida',
      );
      return 'asistida';
    }
  }

  assertAccess(session: SessionContext): AccountingMode {
    if (session.role !== 'owner' && session.role !== 'manager' && session.role !== 'accounting') {
      throw new ForbiddenException(
        'Solo Dueño, Gerente o Contador autorizado pueden acceder a Contabilidad.',
      );
    }
    return this.resolveMode(session.organization.id);
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.accountingFiscalYearsByOrg = db.accountingFiscalYearsByOrg ?? {};
    db.accountingPeriodsByOrg = db.accountingPeriodsByOrg ?? {};
    db.accountingCostCentersByOrg = db.accountingCostCentersByOrg ?? {};
    db.accountingAccountsByOrg = db.accountingAccountsByOrg ?? {};
    db.accountingOpeningBatchesByOrg = db.accountingOpeningBatchesByOrg ?? {};

    db.accountingFiscalYearsByOrg[orgId] = db.accountingFiscalYearsByOrg[orgId] ?? [];
    db.accountingPeriodsByOrg[orgId] = db.accountingPeriodsByOrg[orgId] ?? [];
    db.accountingCostCentersByOrg[orgId] = db.accountingCostCentersByOrg[orgId] ?? [];
    db.accountingAccountsByOrg[orgId] = db.accountingAccountsByOrg[orgId] ?? [];
    db.accountingOpeningBatchesByOrg[orgId] = db.accountingOpeningBatchesByOrg[orgId] ?? [];

    return {
      db,
      fiscalYears: db.accountingFiscalYearsByOrg[orgId]!,
      periods: db.accountingPeriodsByOrg[orgId]!,
      costCenters: db.accountingCostCentersByOrg[orgId]!,
      accounts: db.accountingAccountsByOrg[orgId]!,
      openingBatches: db.accountingOpeningBatchesByOrg[orgId]!,
    };
  }

  private today(session: SessionContext): string {
    const branch = this.store
      .getRawDatabase()
      .branches.find((b) => b.organizationId === session.organization.id);
    return localDate(new Date().toISOString(), branch?.timezone ?? 'America/Mazatlan');
  }

  private currentYear(session: SessionContext): number {
    return Number(this.today(session).slice(0, 4));
  }

  /** En enero todavía se cierra diciembre: el año anterior queda a la mano */
  private ensureCurrentYears(session: SessionContext, entityId: string): void {
    const year = this.currentYear(session);
    this.ensureEntityBootstrapped(session, entityId, year - 1);
    this.ensureEntityBootstrapped(session, entityId, year);
  }

  /** Consecutivo que no se repite aunque se borren borradores */
  private nextFolioNumber(entries: readonly JournalEntry[]): number {
    return entries.reduce((max, e) => Math.max(max, Number(/(\d+)$/.exec(e.folio)?.[1] ?? 0)), 0) + 1;
  }

  /**
   * Saldo inicial y movimientos de cada cuenta. Lo anterior a `from` entra en el saldo
   * inicial; ingresos, costos y gastos empiezan en cero cada año y su resultado pasa a
   * 304.01 Resultados acumulados.
   */
  private accountTotals(
    accounts: readonly AccountingAccount[],
    entries: readonly JournalEntry[],
    cutoffDate: string | null,
    filter: { dateFrom?: string; dateTo?: string },
  ) {
    const totals = new Map<string, { openD: number; openC: number; movD: number; movC: number }>();
    const yearStart = filter.dateFrom ? `${filter.dateFrom.slice(0, 4)}-01-01` : '';
    const isResult = new Map(
      accounts.map((a) => [a.code, a.type === 'ingreso' || a.type === 'costo' || a.type === 'gasto']),
    );
    const of = (code: string) => {
      let row = totals.get(code);
      if (!row) totals.set(code, (row = { openD: 0, openC: 0, movD: 0, movC: 0 }));
      return row;
    };
    const prior = new Map<string, number>();
    const addPrior = (code: string, date: string, signed: number) => {
      const target = isResult.get(code) && date < yearStart ? '304.01' : code;
      prior.set(target, (prior.get(target) ?? 0) + signed);
    };
    for (const account of accounts) {
      if (!account.isPostable) continue;
      const signed = account.openingDebitCents - account.openingCreditCents;
      if (isResult.get(account.code) && cutoffDate && cutoffDate < yearStart) {
        addPrior(account.code, cutoffDate, signed);
        of(account.code);
      } else {
        const row = of(account.code);
        row.openD += account.openingDebitCents;
        row.openC += account.openingCreditCents;
      }
    }
    for (const entry of entries) {
      if (entry.status !== 'contabilizado' && entry.status !== 'revertido') continue;
      if (filter.dateTo && entry.entryDate > filter.dateTo) continue;
      const before = Boolean(filter.dateFrom && entry.entryDate < filter.dateFrom);
      for (const line of entry.lines) {
        if (before) {
          addPrior(line.accountCode, entry.entryDate, line.debitCents - line.creditCents);
        } else {
          const row = of(line.accountCode);
          row.movD += line.debitCents;
          row.movC += line.creditCents;
        }
      }
    }
    for (const [code, signed] of prior) {
      const row = of(code);
      const net = row.openD - row.openC + signed;
      row.openD = Math.max(0, net);
      row.openC = Math.max(0, -net);
    }
    return totals;
  }

  private openingCutoff(orgId: string, entityId: string): string | null {
    return (
      this.ensureCollections(orgId)
        .openingBatches.filter((b) => b.entityId === entityId)
        .map((b) => b.cutoffDate)
        .sort()
        .at(-1) ?? null
    );
  }

  private assertOpenPeriod(orgId: string, entry: JournalEntry): void {
    const period = this.ensureCollections(orgId).periods.find((p) => p.id === entry.periodId);
    if (period?.status === 'cerrado') {
      throw new ForbiddenException(`El periodo ${period.label} está cerrado. Reábrelo para contabilizar.`);
    }
  }

  private ensureEntityBootstrapped(
    session: SessionContext,
    entityId: string,
    year: number,
  ): void {
    const orgId = session.organization.id;
    const { fiscalYears, periods, costCenters, accounts } = this.ensureCollections(orgId);

    // 1. Ejercicio y 12 periodos mensuales
    let fy = fiscalYears.find((f) => f.entityId === entityId && f.year === year);
    if (!fy) {
      fy = {
        id: `afy-${entityId}-${year}`,
        organizationId: orgId,
        entityId,
        year,
        currency: 'MXN',
        status: 'abierto',
        createdAt: new Date().toISOString(),
      };
      fiscalYears.push(fy);
      for (let m = 1; m <= 12; m += 1) {
        const mm = String(m).padStart(2, '0');
        periods.push({
          id: `aper-${entityId}-${year}-${mm}`,
          organizationId: orgId,
          entityId,
          fiscalYearId: fy.id,
          year,
          month: m,
          label: `${year}-${mm}`,
          status: 'abierto',
          closedAt: null,
          closedBy: null,
        });
      }
    }

    // 2. Centros de costos por sucursal
    for (const b of session.allowedBranches) {
      if (!costCenters.some((cc) => cc.branchId === b.id)) {
        costCenters.push({
          id: `acc-cc-${b.id}`,
          organizationId: orgId,
          branchId: b.id,
          code: `CC-${b.id.slice(-4).toUpperCase()}`,
          name: b.name,
          active: true,
        });
      }
    }

    // 3. Catálogo de cuentas plantilla para restaurantes con códigos SAT versionados
    // y las cuentas de la plantilla que se hayan agregado después
    const existingCodes = new Set(
      accounts.filter((a) => a.entityId === entityId).map((a) => a.code),
    );
    if (RESTAURANT_CHART_TEMPLATE.some((tpl) => !existingCodes.has(tpl.code))) {
      for (const tpl of RESTAURANT_CHART_TEMPLATE) {
        if (existingCodes.has(tpl.code)) continue;
        accounts.push({
          id: `acct-${entityId}-${tpl.code.replace(/\./g, '_')}`,
          organizationId: orgId,
          entityId,
          code: tpl.code,
          name: tpl.name,
          parentCode: tpl.parentCode,
          level: tpl.level,
          type: tpl.type,
          nature: tpl.nature,
          isPostable: tpl.isPostable,
          satGroupCode: tpl.satGroupCode,
          satCatalogVersion: SAT_CATALOG_VERSION,
          active: true,
          openingDebitCents: 0,
          openingCreditCents: 0,
        });
      }
    }
  }

  private resolveEntity(
    session: SessionContext,
    entityIdParam?: string,
  ): { id: string; rfc: string } {
    const db = this.store.getRawDatabase();
    const fiscalEntities = db.fiscalEntitiesByOrg?.[session.organization.id] ?? [];
    if (entityIdParam) {
      const found = fiscalEntities.find(
        (e) => e.id === entityIdParam || e.rfc.toUpperCase() === entityIdParam.toUpperCase(),
      );
      if (found) return { id: found.id, rfc: found.rfc };
    }
    if (fiscalEntities[0]) {
      return { id: fiscalEntities[0].id, rfc: fiscalEntities[0].rfc };
    }
    // Fallback compatible usando RFC de la organización / configuración fiscal
    const firstBranchId = session.allowedBranches[0]?.id ?? '';
    const taxpayer = db.cfdiTaxpayerConfigByBranch?.[firstBranchId];
    return {
      id: `ent-default-${session.organization.id}`,
      rfc: db.invoicing?.issuerByBranch[firstBranchId]?.rfc || taxpayer?.issuerRfc || 'XAXX010101000',
    };
  }

  getOverview(
    session: SessionContext,
    entityIdParam?: string,
    requestId = 'req-acc-ov',
  ): AccountingOverviewResponse {
    const mode = this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session, entityIdParam);
    this.ensureCurrentYears(session, entity.id);

    const { fiscalYears, periods, costCenters, accounts, openingBatches } =
      this.ensureCollections(orgId);

    const entityBatches = openingBatches.filter((b) => b.entityId === entity.id);
    const latestBatch = entityBatches[0] ?? null;

    return {
      requestId,
      organizationId: orgId,
      mode,
      entityId: entity.id,
      entityRfc: entity.rfc,
      fiscalYears: fiscalYears.filter((f) => f.entityId === entity.id),
      periods: periods
        .filter((p) => p.entityId === entity.id)
        .sort((a, b) => a.label.localeCompare(b.label)),
      costCenters,
      accounts: accounts
        .filter((a) => a.entityId === entity.id)
        .sort((a, b) => a.code.localeCompare(b.code)),
      openingBalances: entityBatches,
      openingCoverageVerified: Boolean(latestBatch),
      openingCutoffDate: latestBatch?.cutoffDate ?? null,
      canPublishFullStatements: Boolean(latestBatch),
      satCatalogVersion: SAT_CATALOG_VERSION,
    };
  }

  createAccount(
    session: SessionContext,
    input: CreateAccountInput,
  ): { account: AccountingAccount } {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session, input.entityId);
    this.ensureCurrentYears(session, entity.id);

    const { accounts } = this.ensureCollections(orgId);
    const code = (input.code ?? '').trim();
    const name = (input.name ?? '').trim();
    if (!code || !name) {
      throw new BadRequestException('Captura código y nombre de la cuenta contable.');
    }
    if (accounts.some((a) => a.entityId === entity.id && a.code === code)) {
      throw new ConflictException(`Ya existe la cuenta ${code} en la entidad ${entity.rfc}.`);
    }

    const level = code.includes('.') ? code.split('.').length : 1;
    const account: AccountingAccount = {
      id: `acct-${entity.id}-${code.replace(/\./g, '_')}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      entityId: entity.id,
      code,
      name,
      parentCode: input.parentCode?.trim() || null,
      level,
      type: input.type,
      nature: input.nature,
      isPostable: input.isPostable ?? true,
      satGroupCode: input.satGroupCode?.trim() || code,
      satCatalogVersion: SAT_CATALOG_VERSION,
      active: true,
      openingDebitCents: 0,
      openingCreditCents: 0,
    };
    accounts.push(account);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'accounting.account_created',
      targetType: 'accounting_account',
      targetId: account.id,
      reason: `Cuenta ${account.code} - ${account.name} creada en entidad ${entity.rfc}`,
    });
    return { account };
  }

  toggleAccountActive(
    session: SessionContext,
    accountId: string,
    active: boolean,
  ): { account: AccountingAccount } {
    this.assertAccess(session);
    const { accounts } = this.ensureCollections(session.organization.id);
    const acct = accounts.find((a) => a.id === accountId);
    if (!acct) throw new NotFoundException('Cuenta contable no encontrada.');
    acct.active = active;
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: active ? 'accounting.account_activated' : 'accounting.account_deactivated',
      targetType: 'accounting_account',
      targetId: acct.id,
      reason: `Cuenta ${acct.code} ${active ? 'activada' : 'inactivada'}`,
    });
    return { account: acct };
  }

  setPeriodStatus(
    session: SessionContext,
    periodId: string,
    status: 'abierto' | 'cerrado',
  ): { period: AccountingPeriod } {
    this.assertAccess(session);
    const { periods } = this.ensureCollections(session.organization.id);
    const period = periods.find((p) => p.id === periodId);
    if (!period) throw new NotFoundException('Periodo contable no encontrado.');
    period.status = status;
    period.closedAt = status === 'cerrado' ? new Date().toISOString() : null;
    period.closedBy = status === 'cerrado' ? session.user.fullName : null;
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: status === 'cerrado' ? 'accounting.period_closed' : 'accounting.period_reopened',
      targetType: 'accounting_period',
      targetId: period.id,
      reason: `Periodo ${period.label} marcado como ${status}`,
    });
    return { period };
  }

  validateOpeningBalance(
    session: SessionContext,
    input: ImportOpeningBalanceInput,
  ): OpeningBalanceValidationResult {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session, input.entityId);
    const year = Number.parseInt((input.cutoffDate ?? '').slice(0, 4), 10) || this.currentYear(session);
    this.ensureEntityBootstrapped(session, entity.id, year);

    const { periods, accounts } = this.ensureCollections(orgId);
    const errors: string[] = [];

    const cutoffDate = (input.cutoffDate ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffDate)) {
      errors.push('La fecha de corte debe tener formato YYYY-MM-DD.');
    }

    const periodLabel = cutoffDate.slice(0, 7);
    const period = periods.find((p) => p.entityId === entity.id && p.label === periodLabel);
    if (!period) {
      errors.push(`No existe periodo contable para ${periodLabel}.`);
    } else if (period.status === 'cerrado') {
      errors.push(`El periodo ${periodLabel} está cerrado y no admite apertura.`);
    }

    const rawLines = input.lines?.length
      ? input.lines
      : input.csvText
        ? parseOpeningCsv(input.csvText)
        : [];

    if (rawLines.length === 0) {
      errors.push('No se encontraron líneas de saldos iniciales para validar.');
    }

    const seenCodes = new Set<string>();
    const normalizedLines: OpeningBalanceLine[] = [];
    let totalDebitCents = 0;
    let totalCreditCents = 0;

    for (const line of rawLines) {
      const code = (line.accountCode ?? '').trim();
      if (seenCodes.has(code)) {
        errors.push(`Cuenta duplicada en la importación de apertura: ${code}.`);
        continue;
      }
      seenCodes.add(code);

      if (line.rfc && line.rfc.trim().toUpperCase() !== entity.rfc.toUpperCase()) {
        errors.push(
          `RFC cruzado rechazado en cuenta ${code}: se recibió ${line.rfc}, se esperaba ${entity.rfc}.`,
        );
        continue;
      }

      const acct = accounts.find((a) => a.entityId === entity.id && a.code === code);
      if (!acct) {
        errors.push(`La cuenta ${code} no existe en el catálogo de ${entity.rfc}.`);
        continue;
      }
      if (!acct.active) {
        errors.push(`La cuenta ${code} (${acct.name}) está inactiva.`);
        continue;
      }
      if (!acct.isPostable) {
        errors.push(`La cuenta ${code} (${acct.name}) es acumulativa; usa una subcuenta afectable.`);
        continue;
      }

      const debitCents = Math.max(0, Math.round(Number(line.debitCents || 0)));
      const creditCents = Math.max(0, Math.round(Number(line.creditCents || 0)));
      totalDebitCents += debitCents;
      totalCreditCents += creditCents;

      normalizedLines.push({
        accountCode: code,
        accountName: acct.name,
        rfc: entity.rfc,
        branchId: line.branchId ?? null,
        costCenterCode: line.costCenterCode ?? null,
        debitCents,
        creditCents,
        auxiliaryRef: line.auxiliaryRef ?? null,
      });
    }

    const diffCents = Math.abs(totalDebitCents - totalCreditCents);
    if (diffCents !== 0) {
      errors.push(
        `Descuadre de apertura: cargos $${(totalDebitCents / 100).toFixed(2)} vs abonos $${(totalCreditCents / 100).toFixed(2)} (diferencia $${(diffCents / 100).toFixed(2)}).`,
      );
    }

    const valid = errors.length === 0 && totalDebitCents > 0;
    return {
      valid,
      totalDebitCents,
      totalCreditCents,
      diffCents,
      errors,
      normalizedLines,
      canPublishFullStatements: valid,
    };
  }

  commitOpeningBalance(
    session: SessionContext,
    input: ImportOpeningBalanceInput,
  ): { batch: OpeningBalanceBatch; canPublishFullStatements: true } {
    const validation = this.validateOpeningBalance(session, input);
    if (!validation.valid) {
      throw new BadRequestException({
        message: validation.errors.join(' | '),
        errors: validation.errors,
      });
    }

    const orgId = session.organization.id;
    const entity = this.resolveEntity(session, input.entityId);
    const periodLabel = input.cutoffDate.slice(0, 7);
    const { periods, accounts, openingBatches } = this.ensureCollections(orgId);
    const period = periods.find((p) => p.entityId === entity.id && p.label === periodLabel)!;

    if (
      openingBatches.some(
        (b) => b.entityId === entity.id && b.cutoffDate === input.cutoffDate,
      )
    ) {
      throw new ConflictException(
        `Ya existe una apertura registrada para ${entity.rfc} con fecha de corte ${input.cutoffDate}.`,
      );
    }

    // Aplicar saldos iniciales a las cuentas afectables
    for (const line of validation.normalizedLines) {
      const acct = accounts.find(
        (a) => a.entityId === entity.id && a.code === line.accountCode,
      );
      if (acct) {
        acct.openingDebitCents += line.debitCents;
        acct.openingCreditCents += line.creditCents;
      }
    }

    const batch: OpeningBalanceBatch = {
      id: `opb-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      entityId: entity.id,
      entityRfc: entity.rfc,
      cutoffDate: input.cutoffDate,
      periodId: period.id,
      currency: input.currency ?? 'MXN',
      totalDebitCents: validation.totalDebitCents,
      totalCreditCents: validation.totalCreditCents,
      lines: validation.normalizedLines,
      status: 'validado_publicado',
      importedBy: session.user.fullName,
      importedAt: new Date().toISOString(),
    };
    openingBatches.unshift(batch);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'accounting.opening_balance_committed',
      targetType: 'accounting_opening_batch',
      targetId: batch.id,
      reason: `Apertura ${entity.rfc} al ${batch.cutoffDate}: $${(batch.totalDebitCents / 100).toFixed(2)} cuadrado`,
    });

    return { batch, canPublishFullStatements: true };
  }

  // ── Fase 35 · Pólizas manuales y automáticas (partida doble atómica) ─────

  private ensureJournalCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.accountingJournalEntriesByOrg = db.accountingJournalEntriesByOrg ?? {};
    db.accountingRuleExceptionsByOrg = db.accountingRuleExceptionsByOrg ?? {};
    db.accountingJournalEntriesByOrg[orgId] = db.accountingJournalEntriesByOrg[orgId] ?? [];
    db.accountingRuleExceptionsByOrg[orgId] = db.accountingRuleExceptionsByOrg[orgId] ?? [];
    return {
      entries: db.accountingJournalEntriesByOrg[orgId]!,
      exceptions: db.accountingRuleExceptionsByOrg[orgId]!,
    };
  }

  getJournalsOverview(
    session: SessionContext,
    entityIdParam?: string,
    requestId = 'req-acc-je-ov',
  ): AccountingJournalsOverviewResponse {
    this.assertAccess(session);
    const entity = this.resolveEntity(session, entityIdParam);
    this.ensureCurrentYears(session, entity.id);
    const { entries, exceptions } = this.ensureJournalCollections(session.organization.id);
    return {
      requestId,
      entityId: entity.id,
      entityRfc: entity.rfc,
      entries: entries.filter((e) => e.entityId === entity.id),
      exceptions: exceptions.filter((x) => x.entityId === entity.id),
    };
  }

  createJournalEntry(
    session: SessionContext,
    input: CreateJournalEntryInput,
  ): { entry: JournalEntry; deduplicated: boolean } {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session, input.entityId);
    const year = Number.parseInt((input.entryDate ?? '').slice(0, 4), 10) || this.currentYear(session);
    this.ensureEntityBootstrapped(session, entity.id, year);

    const { periods, accounts } = this.ensureCollections(orgId);
    const { entries } = this.ensureJournalCollections(orgId);

    const idemKey = input.idempotencyKey?.trim() || null;
    if (idemKey) {
      const existing = entries.find(
        (e) => e.entityId === entity.id && e.idempotencyKey === idemKey,
      );
      if (existing) {
        return { entry: existing, deduplicated: true };
      }
    }

    const periodLabel = (input.entryDate ?? '').slice(0, 7);
    const period = periods.find((p) => p.entityId === entity.id && p.label === periodLabel);
    if (!period) {
      throw new BadRequestException(`No existe periodo contable para ${periodLabel}.`);
    }
    if (period.status === 'cerrado') {
      throw new ForbiddenException(
        `El periodo ${periodLabel} está cerrado; no se pueden registrar pólizas.`,
      );
    }

    if (!input.lines || input.lines.length < 2) {
      throw new BadRequestException('Una póliza requiere al menos 2 líneas contables.');
    }

    let totalDebitCents = 0;
    let totalCreditCents = 0;
    const normalizedLines: JournalEntryLine[] = [];

    for (let i = 0; i < input.lines.length; i += 1) {
      const raw = input.lines[i]!;
      const acct = accounts.find(
        (a) => a.entityId === entity.id && a.code === raw.accountCode.trim(),
      );
      if (!acct) {
        throw new BadRequestException(`La cuenta ${raw.accountCode} no existe en ${entity.rfc}.`);
      }
      if (!acct.active || !acct.isPostable) {
        throw new BadRequestException(
          `La cuenta ${acct.code} (${acct.name}) no está activa o no es afectable.`,
        );
      }
      const debitCents = Math.max(0, Math.round(Number(raw.debitCents || 0)));
      const creditCents = Math.max(0, Math.round(Number(raw.creditCents || 0)));
      totalDebitCents += debitCents;
      totalCreditCents += creditCents;
      normalizedLines.push({
        id: `jel-${Date.now().toString(36)}-${i}`,
        accountCode: acct.code,
        accountName: acct.name,
        description: raw.description?.trim() || input.concept.trim(),
        debitCents,
        creditCents,
        branchId: raw.branchId ?? null,
        costCenterCode: raw.costCenterCode ?? null,
        thirdPartyRfc: raw.thirdPartyRfc ?? null,
        cfdiUuid: raw.cfdiUuid ?? input.cfdiUuid ?? null,
      });
    }

    if (totalDebitCents <= 0 || totalDebitCents !== totalCreditCents) {
      throw new BadRequestException(
        `Póliza descuadrada: cargos $${(totalDebitCents / 100).toFixed(2)} vs abonos $${(totalCreditCents / 100).toFixed(2)}.`,
      );
    }

    const now = new Date().toISOString();
    const folio = `${input.type.slice(0, 3).toUpperCase()}-${String(this.nextFolioNumber(entries)).padStart(5, '0')}`;
    const entry: JournalEntry = {
      id: `je-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      folio,
      organizationId: orgId,
      entityId: entity.id,
      periodId: period.id,
      entryDate: input.entryDate,
      type: input.type,
      status: input.autoPost ? 'contabilizado' : 'borrador',
      currency: input.currency ?? 'MXN',
      concept: input.concept.trim(),
      idempotencyKey: idemKey,
      originType: input.originType ?? null,
      originRef: input.originRef ?? null,
      cfdiUuid: input.cfdiUuid ?? null,
      ruleApplied: input.ruleApplied ?? null,
      evidenceRef: input.evidenceRef ?? null,
      totalDebitCents,
      totalCreditCents,
      lines: normalizedLines,
      reversalOfEntryId: null,
      reversedByEntryId: null,
      postedBy: input.autoPost ? session.user.fullName : null,
      postedAt: input.autoPost ? now : null,
      createdBy: session.user.fullName,
      createdAt: now,
    };

    entries.unshift(entry);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: input.autoPost ? 'accounting.journal_posted' : 'accounting.journal_created',
      targetType: 'accounting_journal_entry',
      targetId: entry.id,
      reason: `${entry.folio} (${entry.type}) $${(totalDebitCents / 100).toFixed(2)} - ${entry.concept}`,
    });
    return { entry, deduplicated: false };
  }

  postJournalEntry(
    session: SessionContext,
    entryId: string,
  ): { entry: JournalEntry } {
    this.assertAccess(session);
    const { entries } = this.ensureJournalCollections(session.organization.id);
    const entry = entries.find((e) => e.id === entryId);
    if (!entry) throw new NotFoundException('Póliza no encontrada.');
    if (entry.status === 'contabilizado') {
      return { entry };
    }
    if (entry.status === 'revertido') {
      throw new ConflictException('Una póliza revertida no puede volver a contabilizarse.');
    }
    if (entry.totalDebitCents !== entry.totalCreditCents) {
      throw new BadRequestException('No se puede contabilizar una póliza descuadrada.');
    }
    this.assertOpenPeriod(session.organization.id, entry);
    entry.status = 'contabilizado';
    entry.postedBy = session.user.fullName;
    entry.postedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'accounting.journal_posted',
      targetType: 'accounting_journal_entry',
      targetId: entry.id,
      reason: `Póliza ${entry.folio} contabilizada de forma atómica`,
    });
    return { entry };
  }

  updateJournalConcept(
    session: SessionContext,
    entryId: string,
    concept: string,
  ): { entry: JournalEntry } {
    this.assertAccess(session);
    const { entries } = this.ensureJournalCollections(session.organization.id);
    const entry = entries.find((e) => e.id === entryId);
    if (!entry) throw new NotFoundException('Póliza no encontrada.');
    if (entry.status === 'contabilizado' || entry.status === 'revertido') {
      throw new ForbiddenException(
        'Inmutabilidad contable: una póliza contabilizada o revertida no se puede editar. Genera una póliza de reversión.',
      );
    }
    entry.concept = concept.trim() || entry.concept;
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'accounting.journal_updated',
      targetType: 'accounting_journal_entry',
      targetId: entry.id,
      reason: `Concepto actualizado en borrador ${entry.folio}`,
    });
    return { entry };
  }

  deleteDraftJournalEntry(
    session: SessionContext,
    entryId: string,
  ): { deletedId: string; folio: string } {
    this.assertAccess(session);
    const { entries } = this.ensureJournalCollections(session.organization.id);
    const idx = entries.findIndex((e) => e.id === entryId);
    if (idx < 0) throw new NotFoundException('Póliza no encontrada.');
    const entry = entries[idx]!;
    if (entry.status !== 'borrador') {
      throw new ForbiddenException(
        'Inmutabilidad contable: solo se pueden eliminar pólizas en borrador. Las contabilizadas se corrigen mediante póliza de reversión.',
      );
    }
    entries.splice(idx, 1);
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'accounting.journal_draft_deleted',
      targetType: 'accounting_journal_entry',
      targetId: entry.id,
      reason: `Borrador de póliza ${entry.folio} eliminado (${entry.concept})`,
    });
    return { deletedId: entry.id, folio: entry.folio };
  }

  reverseJournalEntry(
    session: SessionContext,
    entryId: string,
    reason: string,
  ): { original: JournalEntry; reversal: JournalEntry } {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const { entries } = this.ensureJournalCollections(orgId);
    const original = entries.find((e) => e.id === entryId);
    if (!original) throw new NotFoundException('Póliza no encontrada.');
    if (original.status !== 'contabilizado') {
      throw new BadRequestException('Solo se pueden revertir pólizas en estado contabilizado.');
    }
    if (original.reversedByEntryId) {
      const existingRev = entries.find((e) => e.id === original.reversedByEntryId);
      if (existingRev) return { original, reversal: existingRev };
    }

    // Un mes cerrado no se toca: la corrección se registra hoy
    const closed =
      this.ensureCollections(orgId).periods.find((p) => p.id === original.periodId)?.status === 'cerrado';
    const revRes = this.createJournalEntry(session, {
      entityId: original.entityId,
      entryDate: closed ? this.today(session) : original.entryDate,
      type: 'reversion',
      concept: `Reversión de ${original.folio}: ${reason.trim() || 'Ajuste auditado'}`,
      currency: original.currency,
      idempotencyKey: `rev:${original.id}`,
      originType: 'reversion',
      originRef: original.id,
      cfdiUuid: original.cfdiUuid,
      ruleApplied: 'reversion_vinculada',
      autoPost: true,
      lines: original.lines.map((l) => ({
        accountCode: l.accountCode,
        description: `Contrapartida ${l.description}`,
        debitCents: l.creditCents,
        creditCents: l.debitCents,
        branchId: l.branchId,
        costCenterCode: l.costCenterCode,
        thirdPartyRfc: l.thirdPartyRfc,
        cfdiUuid: l.cfdiUuid,
      })),
    });

    revRes.entry.reversalOfEntryId = original.id;
    original.status = 'revertido';
    original.reversedByEntryId = revRes.entry.id;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'accounting.journal_reversed',
      targetType: 'accounting_journal_entry',
      targetId: original.id,
      reason: `Póliza ${original.folio} revertida con contrapartida ${revRes.entry.folio}`,
    });

    return { original, reversal: revRes.entry };
  }

  /**
   * Motor de reglas automáticas por operación (Fase 35).
   * - Idempotente por `(organizationId, entityId, operation, originRef)`.
   * - CFDI de venta ya contabilizada adjunta evidencia UUID SIN duplicar ingresos.
   * - Si falta configuración o evento desconocido, envía a bandeja de excepciones.
   */
  processAccountingEvent(
    session: SessionContext,
    input: ProcessAccountingEventInput,
  ): {
    status: 'posted' | 'deduplicated' | 'evidence_attached' | 'exception';
    entry?: JournalEntry;
    exception?: AccountingRuleException;
  } {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session, input.entityId);
    const year = Number.parseInt((input.eventDate ?? '').slice(0, 4), 10) || this.currentYear(session);
    this.ensureEntityBootstrapped(session, entity.id, year);

    const { entries, exceptions } = this.ensureJournalCollections(orgId);
    const ev = input.event;

    // Caso especial: CFDI de venta ya registrada -> adjunta UUID sin volver a reconocer ingreso
    if (ev === 'cfdi_venta_evidencia') {
      const target = entries.find(
        (e) =>
          e.entityId === entity.id &&
          e.originType === 'venta_cobrada' &&
          e.originRef === input.originRef,
      );
      if (target) {
        if (!target.cfdiUuid && input.cfdiUuid) {
          target.cfdiUuid = input.cfdiUuid;
          target.evidenceRef = `CFDI:${input.cfdiUuid}`;
          this.store.persistAndAudit({
            organizationId: orgId,
            branchId: 'org',
            actorUserId: session.user.fullName,
            actorName: session.user.fullName,
            action: 'accounting.cfdi_evidence_attached',
            targetType: 'accounting_journal_entry',
            targetId: target.id,
            reason: `UUID ${input.cfdiUuid} adjuntado como evidencia sin duplicar ingreso`,
          });
        }
        return { status: 'evidence_attached', entry: target };
      }
    }

    const totalCents = Math.max(0, Math.round(Number(input.amountCents || 0)));
    const tipCents = Math.max(0, Math.round(Number(input.tipCents || 0)));
    const ivaRate =
      typeof input.ivaRateDecimal === 'number' ? Math.max(0, input.ivaRateDecimal) : 0.16;
    const idemKey = `${orgId}:${entity.id}:${ev}:${input.originRef}:${input.isPartialRefund ? 'refund' : 'v1'}`;

    if (ev === 'venta_cobrada' && totalCents > 0) {
      const baseCents = Math.round(totalCents / (1 + ivaRate));
      const ivaCents = totalCents - baseCents;
      const lines: CreateJournalEntryInput['lines'] = [];

      if (input.isPartialRefund) {
        lines.push(
          { accountCode: '402.01', debitCents: baseCents, creditCents: 0, description: 'Devolución sobre venta' },
          { accountCode: '208.01', debitCents: ivaCents, creditCents: 0, description: 'Reversión IVA cobrado' },
          { accountCode: '101.01', debitCents: 0, creditCents: totalCents, description: 'Reembolso desde caja' },
        );
      } else {
        lines.push(
          { accountCode: '101.01', debitCents: totalCents + tipCents, creditCents: 0, description: 'Cobro en caja' },
          { accountCode: '401.01', debitCents: 0, creditCents: baseCents, description: 'Venta neta' },
          { accountCode: '208.01', debitCents: 0, creditCents: ivaCents, description: 'IVA trasladado cobrado' },
        );
        if (tipCents > 0) {
          lines.push({
            accountCode: '205.01',
            debitCents: 0,
            creditCents: tipCents,
            description: 'Propina recibida como obligación por pagar',
          });
        }
      }

      const res = this.createJournalEntry(session, {
        entityId: entity.id,
        entryDate: input.eventDate,
        type: input.isPartialRefund ? 'egreso' : 'ingreso',
        concept:
          input.description ||
          (input.isPartialRefund
            ? `Reembolso parcial ${input.originRef}`
            : `Venta cobrada ${input.originRef}`),
        idempotencyKey: idemKey,
        originType: ev,
        originRef: input.originRef,
        cfdiUuid: input.cfdiUuid ?? null,
        ruleApplied: `regla_${ev}_iva_${Math.round(ivaRate * 100)}`,
        autoPost: true,
        lines,
      });
      return { status: res.deduplicated ? 'deduplicated' : 'posted', entry: res.entry };
    }

    if (ev === 'salida_insumos' && totalCents > 0) {
      const res = this.createJournalEntry(session, {
        entityId: entity.id,
        entryDate: input.eventDate,
        type: 'diario',
        concept: input.description || `Consumo de insumos ${input.originRef}`,
        idempotencyKey: idemKey,
        originType: ev,
        originRef: input.originRef,
        ruleApplied: 'regla_salida_insumos_costo_venta',
        autoPost: true,
        lines: [
          { accountCode: '501.01', debitCents: totalCents, creditCents: 0, description: 'Costo de venta alimentos y bebidas' },
          { accountCode: '115.01', debitCents: 0, creditCents: totalCents, description: 'Salida de inventario' },
        ],
      });
      return { status: res.deduplicated ? 'deduplicated' : 'posted', entry: res.entry };
    }

    if (ev === 'compra_credito' && totalCents > 0) {
      const baseCents = Math.round(totalCents / (1 + ivaRate));
      const ivaCents = totalCents - baseCents;
      const res = this.createJournalEntry(session, {
        entityId: entity.id,
        entryDate: input.eventDate,
        type: 'diario',
        concept: input.description || `Compra a crédito ${input.originRef}`,
        idempotencyKey: idemKey,
        originType: ev,
        originRef: input.originRef,
        cfdiUuid: input.cfdiUuid ?? null,
        ruleApplied: 'regla_compra_credito_proveedor',
        autoPost: true,
        lines: [
          { accountCode: '115.01', debitCents: baseCents, creditCents: 0, description: 'Entrada inventario' },
          { accountCode: '119.01', debitCents: ivaCents, creditCents: 0, description: 'IVA pendiente de acreditar' },
          { accountCode: '201.01', debitCents: 0, creditCents: totalCents, description: 'Proveedor nacional' },
        ],
      });
      return { status: res.deduplicated ? 'deduplicated' : 'posted', entry: res.entry };
    }

    if (ev === 'transferencia_interna' && totalCents > 0) {
      const res = this.createJournalEntry(session, {
        entityId: entity.id,
        entryDate: input.eventDate,
        type: 'diario',
        concept: input.description || `Transferencia interna ${input.originRef}`,
        idempotencyKey: idemKey,
        originType: ev,
        originRef: input.originRef,
        ruleApplied: 'regla_transferencia_interna_sin_ingreso',
        autoPost: true,
        lines: [
          { accountCode: '102.01', debitCents: totalCents, creditCents: 0, description: 'Entrada a bancos' },
          { accountCode: '101.01', debitCents: 0, creditCents: totalCents, description: 'Salida de caja' },
        ],
      });
      return { status: res.deduplicated ? 'deduplicated' : 'posted', entry: res.entry };
    }

    // Regla no configurada -> enviar a bandeja de excepciones (nunca inventar asientos)
    const ex: AccountingRuleException = {
      id: `aex-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      entityId: entity.id,
      operation: String(ev),
      originRef: input.originRef,
      reason: `Sin regla contable configurada para operación "${ev}" o importe inválido.`,
      payloadSummary: JSON.stringify({ amountCents: totalCents, eventDate: input.eventDate }),
      status: 'pendiente',
      createdAt: new Date().toISOString(),
    };
    exceptions.unshift(ex);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'accounting.rule_exception_created',
      targetType: 'accounting_rule_exception',
      targetId: ex.id,
      reason: ex.reason,
    });
    return { status: 'exception', exception: ex };
  }

  // ── Pólizas automáticas de la operación diaria ────────────────────────────

  /** false = el plan no incluye Contabilidad o la persona no tiene acceso */
  canUse(session: SessionContext): boolean {
    try {
      this.assertAccess(session);
      return true;
    } catch {
      return false;
    }
  }

  /** Operaciones que alguien ya registró a mano con el motor de eventos */
  manuallyPostedRefs(session: SessionContext): Set<string> {
    const entity = this.resolveEntity(session);
    const { entries } = this.ensureJournalCollections(session.organization.id);
    return new Set(
      entries
        .filter(
          (e) =>
            e.entityId === entity.id &&
            e.status === 'contabilizado' &&
            (e.originType === 'venta_cobrada' || e.originType === 'compra_credito') &&
            e.originRef,
        )
        .map((e) => e.originRef!),
    );
  }

  /**
   * Deja las pólizas automáticas igual que la operación: crea las que faltan, corrige las
   * que cambiaron (con reversión, salvo las del día en curso) y revierte las que ya no existen.
   */
  syncOperations(
    session: SessionContext,
    operations: readonly OperationEntry[],
    today: string,
  ): Pick<
    AccountingSyncResult,
    'created' | 'updated' | 'reversed' | 'inClosedPeriods' | 'manuallyReversed'
  > {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session);
    for (const year of new Set([today, ...operations.map((o) => o.date)].map((d) => d.slice(0, 4)))) {
      this.ensureEntityBootstrapped(session, entity.id, Number(year));
    }
    const { periods, accounts, openingBatches } = this.ensureCollections(orgId);
    const { entries } = this.ensureJournalCollections(orgId);
    const periodByLabel = new Map(
      periods.filter((p) => p.entityId === entity.id).map((p) => [p.label, p]),
    );
    const accountName = new Map(
      accounts.filter((a) => a.entityId === entity.id).map((a) => [a.code, a.name]),
    );
    const isOpen = (date: string) => periodByLabel.get(date.slice(0, 7))?.status !== 'cerrado';
    // Lo anterior a la apertura ya viene en los saldos iniciales
    const cutoff = openingBatches
      .filter((b) => b.entityId === entity.id)
      .reduce((max, b) => (b.cutoffDate > max ? b.cutoffDate : max), '');

    const entryById = new Map(entries.map((e) => [e.id, e]));
    const posted = new Map<string, { active: JournalEntry | null; revision: number; byHand: boolean }>();
    for (const entry of entries) {
      const match = /^op:(.+)#(\d+)$/.exec(entry.idempotencyKey ?? '');
      if (!match || entry.entityId !== entity.id) continue;
      const revision = Number(match[2]);
      const state = posted.get(match[1]!) ?? { active: null, revision: 0, byHand: false };
      if (entry.status === 'contabilizado') state.active = entry;
      if (revision >= state.revision) {
        state.revision = revision;
        state.byHand =
          entry.status === 'revertido' &&
          entryById.get(entry.reversedByEntryId ?? '')?.ruleApplied !== 'sincronizacion';
      }
      posted.set(match[1]!, state);
    }

    const result = { created: 0, updated: 0, reversed: 0, inClosedPeriods: 0, manuallyReversed: 0 };
    const now = new Date().toISOString();
    const added: JournalEntry[] = [];
    let folioNumber = this.nextFolioNumber(entries);
    let evidenceChanged = false;
    const toLines = (operation: OperationEntry): JournalEntryLine[] =>
      operation.lines.map((line) => ({
        id: `jel-${crypto.randomUUID()}`,
        accountCode: line.accountCode,
        accountName: accountName.get(line.accountCode) ?? line.accountCode,
        description: line.description,
        debitCents: line.debitCents,
        creditCents: line.creditCents,
        branchId: operation.branchId,
        costCenterCode: null,
        thirdPartyRfc: operation.thirdPartyRfc ?? null,
        cfdiUuid: operation.cfdiUuid ?? null,
      }));
    const totalOf = (lines: readonly { debitCents: number }[]) =>
      lines.reduce((sum, l) => sum + l.debitCents, 0);
    const signature = (date: string, lines: ReadonlyArray<Pick<JournalEntryLine, 'accountCode' | 'debitCents' | 'creditCents'>>) =>
      `${date}|${lines.map((l) => `${l.accountCode}:${l.debitCents - l.creditCents}`).sort().join('|')}`;
    const add = (
      data: Pick<
        JournalEntry,
        | 'type' | 'entryDate' | 'concept' | 'idempotencyKey' | 'originType' | 'originRef' | 'lines'
        | 'reversalOfEntryId' | 'cfdiUuid'
      >,
    ): JournalEntry => {
      const total = totalOf(data.lines);
      const entry: JournalEntry = {
        ...data,
        id: `je-${crypto.randomUUID()}`,
        folio: `${data.type.slice(0, 3).toUpperCase()}-${String(folioNumber++).padStart(5, '0')}`,
        organizationId: orgId,
        entityId: entity.id,
        periodId: periodByLabel.get(data.entryDate.slice(0, 7))!.id,
        status: 'contabilizado',
        currency: 'MXN',
        ruleApplied: 'sincronizacion',
        evidenceRef: null,
        totalDebitCents: total,
        totalCreditCents: total,
        reversedByEntryId: null,
        postedBy: 'Restia (automático)',
        postedAt: now,
        createdBy: 'Restia (automático)',
        createdAt: now,
      };
      added.push(entry);
      return entry;
    };
    const reverse = (original: JournalEntry) => {
      const reversal = add({
        type: 'reversion',
        entryDate: original.entryDate,
        concept: `Reversión de ${original.folio}: la operación cambió`,
        idempotencyKey: `rev:${original.id}`,
        originType: 'reversion',
        originRef: original.id,
        reversalOfEntryId: original.id,
        cfdiUuid: original.cfdiUuid,
        lines: original.lines.map((l) => ({
          ...l,
          id: `jel-${crypto.randomUUID()}`,
          debitCents: l.creditCents,
          creditCents: l.debitCents,
        })),
      });
      original.status = 'revertido';
      original.reversedByEntryId = reversal.id;
      result.reversed += 1;
    };

    const current = new Set<string>();
    for (const operation of operations) {
      if (operation.date <= cutoff || operation.date > today) continue;
      current.add(operation.key);
      const state = posted.get(operation.key);
      const active = state?.active ?? null;
      if (active && signature(active.entryDate, active.lines) === signature(operation.date, operation.lines)) {
        // La factura solo es comprobante: ligarla no cambia los importes de la póliza
        const uuid = operation.cfdiUuid ?? null;
        const rfc = operation.thirdPartyRfc ?? null;
        if (active.cfdiUuid !== uuid || active.lines.some((l) => (l.thirdPartyRfc ?? null) !== rfc)) {
          active.cfdiUuid = uuid;
          for (const line of active.lines) {
            line.cfdiUuid = uuid;
            line.thirdPartyRfc = rfc;
          }
          evidenceChanged = true;
        }
        continue;
      }
      if (!active && state?.byHand) {
        result.manuallyReversed += 1;
        continue;
      }
      if (!isOpen(operation.date) || (active && !isOpen(active.entryDate))) {
        result.inClosedPeriods += 1;
        continue;
      }
      if (active) {
        result.updated += 1;
        // El día en curso sigue abierto: su póliza se completa en lugar de acumular reversiones
        if (active.entryDate === today && operation.date === today) {
          active.lines = toLines(operation);
          active.concept = operation.concept;
          active.cfdiUuid = operation.cfdiUuid ?? null;
          active.totalDebitCents = totalOf(active.lines);
          active.totalCreditCents = active.totalDebitCents;
          active.postedAt = now;
          continue;
        }
        reverse(active);
      } else {
        result.created += 1;
      }
      add({
        type: operation.type,
        entryDate: operation.date,
        concept: operation.concept,
        idempotencyKey: `op:${operation.key}#${(state?.revision ?? 0) + 1}`,
        originType: operation.originType,
        originRef: operation.originRef,
        reversalOfEntryId: null,
        cfdiUuid: operation.cfdiUuid ?? null,
        lines: toLines(operation),
      });
    }
    for (const [key, state] of posted) {
      if (!state.active || current.has(key)) continue;
      if (isOpen(state.active.entryDate)) reverse(state.active);
      else result.inClosedPeriods += 1;
    }

    if (added.length > 0 || result.updated > 0 || evidenceChanged) {
      entries.unshift(...added.reverse());
      this.store.persistAndAudit({
        organizationId: orgId,
        branchId: 'org',
        actorUserId: session.user.id,
        actorName: session.user.fullName,
        action: 'accounting.operations_synced',
        targetType: 'accounting_journal_entry',
        targetId: entity.id,
        reason: `Pólizas automáticas: ${result.created} nuevas, ${result.updated} actualizadas, ${result.reversed} revertidas`,
      });
    }
    return result;
  }

  /** Cargos menos abonos por cuenta; sin fechas incluye los saldos iniciales */
  accountBalances(
    session: SessionContext,
    range?: { from: string; to: string },
    /** Solo lo capturado a mano: ni pólizas automáticas ni ventas y compras del motor */
    onlyManual = false,
  ): Map<string, number> {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session);
    const balances = new Map<string, number>();
    if (!range) {
      for (const account of this.ensureCollections(orgId).accounts) {
        if (account.entityId !== entity.id) continue;
        balances.set(account.code, account.openingDebitCents - account.openingCreditCents);
      }
    }
    for (const entry of this.ensureJournalCollections(orgId).entries) {
      if (entry.entityId !== entity.id) continue;
      if (entry.status !== 'contabilizado' && entry.status !== 'revertido') continue;
      if (range && (entry.entryDate < range.from || entry.entryDate > range.to)) continue;
      if (
        onlyManual &&
        (entry.ruleApplied === 'sincronizacion' ||
          entry.originType === 'venta_cobrada' ||
          entry.originType === 'compra_credito')
      ) {
        continue;
      }
      for (const line of entry.lines) {
        balances.set(
          line.accountCode,
          (balances.get(line.accountCode) ?? 0) + line.debitCents - line.creditCents,
        );
      }
    }
    return balances;
  }

  // ── Fase 36 · Libro diario, mayor y auxiliares ────────────────────────────

  getBooksOverview(
    session: SessionContext,
    filter: AccountingBooksFilterInput = {},
    requestId = 'req-acc-books',
  ): AccountingBooksResponse {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session, filter.entityId);
    this.ensureCurrentYears(session, entity.id);

    const { accounts } = this.ensureCollections(orgId);
    const { entries } = this.ensureJournalCollections(orgId);

    const entityEntries = entries.filter((e) => e.entityId === entity.id);
    const pendingExcludedCount = entityEntries.filter(
      (e) => e.status === 'borrador' || e.status === 'pendiente' || e.status === 'aprobado',
    ).length;

    // Solo pólizas contabilizadas o revertidas (con su contrapartida) afectan el saldo oficial
    const officialEntries = entityEntries.filter(
      (e) => e.status === 'contabilizado' || e.status === 'revertido',
    );

    const folioQ = filter.folio?.trim().toLowerCase() || '';
    const acctQ = filter.accountCode?.trim() || '';
    const rfcQ = filter.thirdPartyRfc?.trim().toUpperCase() || '';
    const uuidQ = filter.cfdiUuid?.trim().toLowerCase() || '';
    const branchQ = filter.branchId?.trim() || '';
    const ccQ = filter.costCenterCode?.trim().toUpperCase() || '';

    const dailyJournal: LedgerJournalRow[] = [];
    for (const entry of officialEntries) {
      if (filter.dateFrom && entry.entryDate < filter.dateFrom) continue;
      if (filter.dateTo && entry.entryDate > filter.dateTo) continue;
      if (folioQ && !entry.folio.toLowerCase().includes(folioQ)) continue;

      for (const line of entry.lines) {
        if (acctQ && line.accountCode !== acctQ) continue;
        if (rfcQ && (line.thirdPartyRfc ?? '').toUpperCase() !== rfcQ) continue;
        if (
          uuidQ &&
          !(line.cfdiUuid ?? entry.cfdiUuid ?? '').toLowerCase().includes(uuidQ)
        ) {
          continue;
        }
        if (branchQ && line.branchId !== branchQ) continue;
        if (ccQ && (line.costCenterCode ?? '').toUpperCase() !== ccQ) continue;

        dailyJournal.push({
          entryId: entry.id,
          folio: entry.folio,
          entryDate: entry.entryDate,
          type: entry.type,
          status: entry.status,
          concept: entry.concept,
          lineId: line.id,
          accountCode: line.accountCode,
          accountName: line.accountName,
          description: line.description,
          debitCents: line.debitCents,
          creditCents: line.creditCents,
          originRef: entry.originRef,
          cfdiUuid: line.cfdiUuid ?? entry.cfdiUuid,
          thirdPartyRfc: line.thirdPartyRfc ?? null,
          branchId: line.branchId ?? null,
          costCenterCode: line.costCenterCode ?? null,
        });
      }
    }

    const dailyDebitTotalCents = dailyJournal.reduce((s, r) => s + r.debitCents, 0);
    const dailyCreditTotalCents = dailyJournal.reduce((s, r) => s + r.creditCents, 0);

    const entityAccounts = accounts
      .filter((a) => a.entityId === entity.id && a.isPostable)
      .sort((a, b) => a.code.localeCompare(b.code));

    // Con filtros de sucursal, folio, etc. no hay saldo inicial: solo se ve lo filtrado
    const isPartial = Boolean(folioQ || rfcQ || uuidQ || branchQ || ccQ);
    const totals = this.accountTotals(
      entityAccounts,
      entityEntries,
      this.openingCutoff(orgId, entity.id),
      filter,
    );
    const generalLedger: GeneralLedgerAccountSummary[] = entityAccounts
      .filter((a) => !acctQ || a.code === acctQ)
      .map((acct) => {
        const lines = dailyJournal.filter((r) => r.accountCode === acct.code);
        const periodDebitCents = lines.reduce((s, r) => s + r.debitCents, 0);
        const periodCreditCents = lines.reduce((s, r) => s + r.creditCents, 0);
        const total = totals.get(acct.code);
        const openingNet = total && !isPartial ? total.openD - total.openC : 0;
        const openingBalanceCents = acct.nature === 'deudora' ? openingNet : -openingNet + 0;
        const endingBalanceCents =
          acct.nature === 'deudora'
            ? openingBalanceCents + periodDebitCents - periodCreditCents
            : openingBalanceCents + periodCreditCents - periodDebitCents;

        return {
          accountCode: acct.code,
          accountName: acct.name,
          type: acct.type,
          nature: acct.nature,
          openingBalanceCents,
          periodDebitCents,
          periodCreditCents,
          endingBalanceCents,
          movementsCount: lines.length,
        };
      });

    const ledgerDebitTotalCents = generalLedger.reduce((s, a) => s + a.periodDebitCents, 0);
    const ledgerCreditTotalCents = generalLedger.reduce((s, a) => s + a.periodCreditCents, 0);

    return {
      requestId,
      entityId: entity.id,
      entityRfc: entity.rfc,
      dailyJournal,
      generalLedger,
      reconciliation: {
        dailyDebitTotalCents,
        dailyCreditTotalCents,
        ledgerDebitTotalCents,
        ledgerCreditTotalCents,
        isBalanced:
          (Boolean(acctQ || rfcQ || uuidQ || branchQ || ccQ) ||
            dailyDebitTotalCents === dailyCreditTotalCents) &&
          dailyDebitTotalCents === ledgerDebitTotalCents &&
          dailyCreditTotalCents === ledgerCreditTotalCents,
        pendingExcludedCount,
      },
    };
  }

  exportBooksCsv(
    session: SessionContext,
    filter: AccountingBooksFilterInput = {},
  ): { fileName: string; csv: string } {
    const books = this.getBooksOverview(session, filter);
    const header = [
      'Fecha',
      'Folio',
      'Tipo',
      'Estado',
      'Cuenta',
      'NombreCuenta',
      'Concepto',
      'CargoMXN',
      'AbonoMXN',
      'Origen',
      'UUID',
    ].join(',');
    const rows = books.dailyJournal.map((r) =>
      [
        sanitizeCsvCell(r.entryDate),
        sanitizeCsvCell(r.folio),
        sanitizeCsvCell(r.type),
        sanitizeCsvCell(r.status),
        sanitizeCsvCell(r.accountCode),
        sanitizeCsvCell(r.accountName),
        sanitizeCsvCell(r.description),
        (r.debitCents / 100).toFixed(2),
        (r.creditCents / 100).toFixed(2),
        sanitizeCsvCell(r.originRef ?? ''),
        sanitizeCsvCell(r.cfdiUuid ?? ''),
      ].join(','),
    );
    return {
      fileName: `libro-diario-${books.entityRfc}.csv`,
      csv: [header, ...rows].join('\n'),
    };
  }

  // ── Fase 41 · Balanza de comprobación multinivel (sin duplicar padres) ───

  getTrialBalance(
    session: SessionContext,
    filter: { entityId?: string; dateFrom?: string; dateTo?: string } = {},
    requestId = 'req-acc-tb',
  ): TrialBalanceResponse {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entity = this.resolveEntity(session, filter.entityId);
    this.ensureCurrentYears(session, entity.id);

    const { accounts } = this.ensureCollections(orgId);
    const { entries } = this.ensureJournalCollections(orgId);

    const entityAccounts = accounts
      .filter((a) => a.entityId === entity.id)
      .sort((a, b) => a.code.localeCompare(b.code));

    const entityEntries = entries.filter((e) => e.entityId === entity.id);
    const draftsExcludedCount = entityEntries.filter(
      (e) => e.status !== 'contabilizado' && e.status !== 'revertido',
    ).length;
    const leafMap = this.accountTotals(
      entityAccounts,
      entityEntries,
      this.openingCutoff(orgId, entity.id),
      filter,
    );

    // Construir filas (las cuentas padre agregan sus hijas para vista jerárquica, sin duplicar totales)
    const rows: TrialBalanceRow[] = entityAccounts
      .map((acct) => {
        let openD = 0;
        let openC = 0;
        let movD = 0;
        let movC = 0;

        if (acct.isPostable) {
          const leaf = leafMap.get(acct.code);
          if (leaf) {
            openD = leaf.openD;
            openC = leaf.openC;
            movD = leaf.movD;
            movC = leaf.movC;
          }
        } else {
          // Roll-up de subcuentas hijas que inician con `<code.>`
          const prefix = `${acct.code}.`;
          for (const [childCode, vals] of leafMap.entries()) {
            if (childCode.startsWith(prefix)) {
              openD += vals.openD;
              openC += vals.openC;
              movD += vals.movD;
              movC += vals.movC;
            }
          }
        }

        const totalD = openD + movD;
        const totalC = openC + movC;
        const endingDebitCents = totalD >= totalC ? totalD - totalC : 0;
        const endingCreditCents = totalC > totalD ? totalC - totalD : 0;
        const openingNetCents = acct.nature === 'deudora' ? openD - openC : openC - openD;
        const endingNetCents = acct.nature === 'deudora' ? totalD - totalC : totalC - totalD;
        const anomalyInvertedNature = endingNetCents < 0;

        return {
          accountCode: acct.code,
          accountName: acct.name,
          parentCode: acct.parentCode,
          level: acct.level,
          type: acct.type,
          nature: acct.nature,
          isPostable: acct.isPostable,
          openingDebitCents: openD,
          openingCreditCents: openC,
          openingNetCents,
          periodDebitCents: movD,
          periodCreditCents: movC,
          endingDebitCents,
          endingCreditCents,
          endingNetCents,
          anomalyInvertedNature,
          includedInGrandTotal: acct.isPostable,
        };
      })
      .filter(
        (r) =>
          r.openingDebitCents !== 0 ||
          r.openingCreditCents !== 0 ||
          r.periodDebitCents !== 0 ||
          r.periodCreditCents !== 0,
      );

    // Totales globales solo desde hojas afectables (jamás sumar padres dos veces)
    let openingDebitCents = 0;
    let openingCreditCents = 0;
    let periodDebitCents = 0;
    let periodCreditCents = 0;
    let endingDebitCents = 0;
    let endingCreditCents = 0;
    let anomaliesCount = 0;

    for (const r of rows) {
      if (!r.includedInGrandTotal) continue;
      openingDebitCents += r.openingDebitCents;
      openingCreditCents += r.openingCreditCents;
      periodDebitCents += r.periodDebitCents;
      periodCreditCents += r.periodCreditCents;
      endingDebitCents += r.endingDebitCents;
      endingCreditCents += r.endingCreditCents;
      if (r.anomalyInvertedNature) anomaliesCount += 1;
    }

    return {
      requestId,
      entityId: entity.id,
      entityRfc: entity.rfc,
      dateFrom: filter.dateFrom ?? null,
      dateTo: filter.dateTo ?? null,
      rows,
      totals: {
        openingDebitCents,
        openingCreditCents,
        periodDebitCents,
        periodCreditCents,
        endingDebitCents,
        endingCreditCents,
        isOpeningBalanced: openingDebitCents === openingCreditCents,
        isMovementsBalanced: periodDebitCents === periodCreditCents,
        isEndingBalanced: endingDebitCents === endingCreditCents,
        draftsExcludedCount,
        anomaliesCount,
      },
    };
  }

  exportTrialBalanceCsv(
    session: SessionContext,
    filter: { entityId?: string; dateFrom?: string; dateTo?: string } = {},
  ): { fileName: string; csv: string } {
    const tb = this.getTrialBalance(session, filter);
    const header = [
      'Nivel',
      'Codigo',
      'Cuenta',
      'Naturaleza',
      'Afectable',
      'SaldoInicialDeudor',
      'SaldoInicialAcreedor',
      'Cargos',
      'Abonos',
      'SaldoFinalDeudor',
      'SaldoFinalAcreedor',
    ].join(',');
    const lines = tb.rows.map((r) =>
      [
        r.level,
        sanitizeCsvCell(r.accountCode),
        sanitizeCsvCell(r.accountName),
        r.nature,
        r.isPostable ? 'SI' : 'NO',
        (r.openingDebitCents / 100).toFixed(2),
        (r.openingCreditCents / 100).toFixed(2),
        (r.periodDebitCents / 100).toFixed(2),
        (r.periodCreditCents / 100).toFixed(2),
        (r.endingDebitCents / 100).toFixed(2),
        (r.endingCreditCents / 100).toFixed(2),
      ].join(','),
    );
    return {
      fileName: `balanza-comprobacion-${tb.entityRfc}.csv`,
      csv: [header, ...lines].join('\n'),
    };
  }

  // ── Fase 42 · Estados financieros (BG, ER, Flujo, Capital) ───────────────

  getFinancialStatements(
    session: SessionContext,
    filter: {
      entityId?: string;
      dateFrom?: string;
      dateTo?: string;
      markReviewed?: boolean;
    } = {},
    requestId = 'req-acc-fs',
  ): FinancialStatementsResponse {
    this.assertAccess(session);
    const tb = this.getTrialBalance(session, filter, requestId);
    const postable = tb.rows.filter((r) => r.isPostable);

    /** Las cuentas complementarias (depreciación, devoluciones) restan a su grupo */
    const toLine = (r: TrialBalanceRow, usePeriod = false): FinancialStatementLine => {
      const signed = usePeriod
        ? r.periodDebitCents - r.periodCreditCents
        : r.endingDebitCents - r.endingCreditCents;
      const isDebitGroup = r.type === 'activo' || r.type === 'costo' || r.type === 'gasto';
      return {
        accountCode: r.accountCode,
        accountName: r.accountName,
        amountCents: isDebitGroup ? signed : -signed + 0,
      };
    };

    const assets = postable.filter((r) => r.type === 'activo').map((r) => toLine(r));
    const liabilities = postable.filter((r) => r.type === 'pasivo').map((r) => toLine(r));
    const equityInitial = postable.filter((r) => r.type === 'capital').map((r) => toLine(r));

    const revenue = postable.filter((r) => r.type === 'ingreso').map((r) => toLine(r, true));
    const costs = postable.filter((r) => r.type === 'costo').map((r) => toLine(r, true));
    const expenses = postable.filter((r) => r.type === 'gasto').map((r) => toLine(r, true));
    // El balance lleva el resultado acumulado del año, aunque se consulte un solo mes
    const yearResultCents = postable
      .filter((r) => r.type === 'ingreso' || r.type === 'costo' || r.type === 'gasto')
      .reduce((total, r) => total + r.endingCreditCents - r.endingDebitCents, 0);

    const sum = (items: FinancialStatementLine[]) =>
      items.reduce((s, i) => s + i.amountCents, 0);

    const totalRevenueCents = sum(revenue);
    const totalCostsCents = sum(costs);
    const grossProfitCents = totalRevenueCents - totalCostsCents;
    const totalExpensesCents = sum(expenses);
    const netIncomeCents = grossProfitCents - totalExpensesCents;

    const totalAssetsCents = sum(assets);
    const totalLiabilitiesCents = sum(liabilities);
    const totalInitialEquityCents = sum(equityInitial);
    const totalEquityCents = totalInitialEquityCents + yearResultCents;
    const totalLiabilitiesPlusEquityCents = totalLiabilitiesCents + totalEquityCents;

    // Flujo de efectivo sobre cuentas de Caja (101.*) y Bancos (102.*)
    const cashRows = postable.filter(
      (r) => r.accountCode.startsWith('101') || r.accountCode.startsWith('102'),
    );
    const openingCashCents = cashRows.reduce((s, r) => s + r.openingNetCents, 0);
    const endingCashCents = cashRows.reduce((s, r) => s + r.endingNetCents, 0);
    const netCashChangeCents = endingCashCents - openingCashCents;

    const isReviewed = Boolean(filter.markReviewed);
    const reviewedAt = isReviewed ? new Date().toISOString() : null;

    return {
      requestId,
      entityId: tb.entityId,
      entityRfc: tb.entityRfc,
      dateFrom: tb.dateFrom,
      dateTo: tb.dateTo,
      label: isReviewed ? 'revisado' : 'preliminar',
      reviewedBy: isReviewed ? session.user.fullName : null,
      reviewedAt,
      coverageNote:
        tb.totals.draftsExcludedCount > 0
          ? `Excluye ${tb.totals.draftsExcludedCount} póliza(s) en borrador. Libro fiscal separado por RFC.`
          : '100% de pólizas contabilizadas incluidas. Libro fiscal separado por RFC.',
      bookScope: 'libro_fiscal_separado',
      balanceSheet: {
        assets,
        liabilities,
        equityInitial,
        currentPeriodResultCents: yearResultCents,
        totalAssetsCents,
        totalLiabilitiesCents,
        totalInitialEquityCents,
        totalEquityCents,
        totalLiabilitiesPlusEquityCents,
        isBalanced: totalAssetsCents === totalLiabilitiesPlusEquityCents,
      },
      incomeStatement: {
        revenue,
        costs,
        expenses,
        totalRevenueCents,
        totalCostsCents,
        grossProfitCents,
        totalExpensesCents,
        netIncomeCents,
      },
      cashFlow: {
        cashAccounts: cashRows.map((r) => r.accountCode),
        openingCashCents,
        endingCashCents,
        netCashChangeCents,
        diffResultVsCashCents: netCashChangeCents - netIncomeCents,
      },
      equityChanges: {
        openingEquityCents: totalEquityCents - netIncomeCents,
        netIncomeCents,
        endingEquityCents: totalEquityCents,
      },
    };
  }

  exportFinancialStatementsCsv(
    session: SessionContext,
    filter: { entityId?: string; dateFrom?: string; dateTo?: string } = {},
  ): { fileName: string; csv: string } {
    const fs = this.getFinancialStatements(session, filter);
    const rows: string[] = ['Seccion,Codigo,Concepto,ImporteMXN'];
    const push = (sec: string, code: string, label: string, cents: number) => {
      rows.push(
        [sanitizeCsvCell(sec), sanitizeCsvCell(code), sanitizeCsvCell(label), (cents / 100).toFixed(2)].join(','),
      );
    };
    for (const a of fs.balanceSheet.assets) push('Activo', a.accountCode, a.accountName, a.amountCents);
    push('Resumen', '', 'Total Activo', fs.balanceSheet.totalAssetsCents);
    for (const l of fs.balanceSheet.liabilities) push('Pasivo', l.accountCode, l.accountName, l.amountCents);
    push('Resumen', '', 'Total Pasivo', fs.balanceSheet.totalLiabilitiesCents);
    for (const e of fs.balanceSheet.equityInitial) push('Capital', e.accountCode, e.accountName, e.amountCents);
    push('Capital', '', 'Resultado del ejercicio', fs.balanceSheet.currentPeriodResultCents);
    push('Resumen', '', 'Total Pasivo + Capital', fs.balanceSheet.totalLiabilitiesPlusEquityCents);
    push('Flujo', '', 'Efectivo inicial', fs.cashFlow.openingCashCents);
    push('Flujo', '', 'Efectivo final', fs.cashFlow.endingCashCents);
    push('Flujo', '', 'Cambio neto en efectivo', fs.cashFlow.netCashChangeCents);
    return {
      fileName: `estados-financieros-${fs.entityRfc}.csv`,
      csv: rows.join('\n'),
    };
  }
}
