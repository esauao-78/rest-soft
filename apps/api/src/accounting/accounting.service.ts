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
  AccountingCostCenter,
  AccountingFiscalYear,
  AccountingMode,
  AccountingOverviewResponse,
  AccountingPeriod,
  OpeningBalanceBatch,
  OpeningBalanceLine,
  OpeningBalanceValidationResult,
  SessionContext,
} from '@mesa-norte/contracts';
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
  { code: '102', name: 'Bancos', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: false, satGroupCode: '102' },
  { code: '102.01', name: 'Bancos nacionales MXN', parentCode: '102', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '102.01' },
  { code: '105', name: 'Clientes y cuentas por liquidar', parentCode: null, level: 1, type: 'activo', nature: 'deudora', isPostable: false, satGroupCode: '105' },
  { code: '105.01', name: 'Clientes nacionales', parentCode: '105', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '105.01' },
  { code: '105.02', name: 'Terminales y delivery por liquidar', parentCode: '105', level: 2, type: 'activo', nature: 'deudora', isPostable: true, satGroupCode: '105.01' },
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
  { code: '205.01', name: 'Propinas por pagar al personal', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '205.06' },
  { code: '208.01', name: 'IVA trasladado cobrado', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '208.01' },
  { code: '209.01', name: 'IVA trasladado no cobrado', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '209.01' },
  { code: '210.01', name: 'Sueldos y nómina por pagar', parentCode: null, level: 1, type: 'pasivo', nature: 'acreedora', isPostable: true, satGroupCode: '210.01' },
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

  private assertAccess(session: SessionContext): AccountingMode {
    if (session.role !== 'owner' && session.role !== 'manager') {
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

  private ensureEntityBootstrapped(
    session: SessionContext,
    entityId: string,
    year = 2026,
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
    if (!accounts.some((a) => a.entityId === entityId)) {
      for (const tpl of RESTAURANT_CHART_TEMPLATE) {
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
      rfc: taxpayer?.issuerRfc || 'XAXX010101000',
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
    this.ensureEntityBootstrapped(session, entity.id, 2026);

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
    this.ensureEntityBootstrapped(session, entity.id, 2026);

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
    const year = Number.parseInt((input.cutoffDate ?? '').slice(0, 4), 10) || 2026;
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
}
