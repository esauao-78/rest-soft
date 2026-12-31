import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import {
  addMonths,
  isIsoDate,
  type FixedAssetOwnership,
  type FixedAssetRecord,
  type SessionContext,
} from '@mesa-norte/contracts';
import { localDate } from '../finance/bank-ledger';
import { TenantStoreService } from '../store/tenant-store.service';

export interface CreateFixedAssetInput {
  equipmentId?: string | null;
  code: string;
  name: string;
  ownership: FixedAssetOwnership;
  inServiceDate: string;
  costCents: number;
  residualValueCents?: number;
  usefulLifeMonths: number;
  fiscalAnnualRateDecimal?: number;
  acquisition?: 'ya_registrada' | 'ya_lo_tenia';
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

@Injectable()
export class FixedAssetsService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private assertAccess(session: SessionContext): void {
    if (
      session.role !== 'owner' &&
      session.role !== 'manager' &&
      session.role !== 'accounting'
    ) {
      throw new ForbiddenException('Solo Dueño, Gerente o Contador pueden administrar activos.');
    }
  }

  private ensureAssets(orgId: string): FixedAssetRecord[] {
    const db = this.store.getRawDatabase();
    db.fixedAssetsByOrg = db.fixedAssetsByOrg ?? {};
    db.fixedAssetsByOrg[orgId] = db.fixedAssetsByOrg[orgId] ?? [];
    return db.fixedAssetsByOrg[orgId]!;
  }

  listAssets(session: SessionContext): FixedAssetRecord[] {
    this.assertAccess(session);
    return this.ensureAssets(session.organization.id);
  }

  createAsset(
    session: SessionContext,
    input: CreateFixedAssetInput,
  ): { asset: FixedAssetRecord } {
    this.assertAccess(session);
    const assets = this.ensureAssets(session.organization.id);
    if (!(input.code ?? '').trim() || !(input.name ?? '').trim()) {
      throw new BadRequestException('Escribe la clave y el nombre del equipo.');
    }
    if (!isIsoDate(input.inServiceDate)) {
      throw new BadRequestException('Elige desde cuándo se usa el equipo.');
    }
    // Regla Fase 40: un equipo arrendado nunca se capitaliza automáticamente
    const isLeased = input.ownership === 'arrendado';
    const costCents = isLeased ? 0 : Math.max(0, Math.round(Number(input.costCents || 0)));
    const usefulLifeMonths = Math.max(1, Math.floor(Number(input.usefulLifeMonths || 60)));

    const asset: FixedAssetRecord = {
      id: `fa-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: session.organization.id,
      equipmentId: input.equipmentId ?? null,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      ownership: input.ownership,
      capitalized: !isLeased && costCents > 0,
      inServiceDate: input.inServiceDate,
      costCents,
      residualValueCents: isLeased ? 0 : Math.max(0, Math.round(Number(input.residualValueCents || 0))),
      usefulLifeMonths,
      fiscalAnnualRateDecimal: Number(input.fiscalAnnualRateDecimal ?? 0.1),
      acquisition: input.acquisition === 'ya_lo_tenia' ? 'ya_lo_tenia' : 'ya_registrada',
      accumulatedAccountingDepCents: 0,
      accumulatedFiscalDedCents: 0,
      status: 'activo',
      disposedAt: null,
      depreciationHistory: [],
      createdAt: new Date().toISOString(),
    };
    assets.unshift(asset);
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'asset.created',
      targetType: 'fixed_asset',
      targetId: asset.id,
      reason: `Activo ${asset.code} (${asset.ownership}, capitalizado=${asset.capitalized})`,
    });
    return { asset };
  }

  /**
   * Depreciación lineal mensual idempotente por periodo.
   * No deprecia activos dados de baja, vendidos ni arrendados no capitalizados.
   */
  runMonthlyDepreciation(
    session: SessionContext,
    assetId: string,
    periodLabel: string,
  ): { asset: FixedAssetRecord; skipped: boolean; reason?: string } {
    this.assertAccess(session);
    const assets = this.ensureAssets(session.organization.id);
    const asset = assets.find((a) => a.id === assetId);
    if (!asset) throw new NotFoundException('Activo fijo no encontrado.');

    if (asset.status !== 'activo') {
      return { asset, skipped: true, reason: `Activo en estado ${asset.status}: no se deprecia.` };
    }
    if (!asset.capitalized) {
      return { asset, skipped: true, reason: 'Activo arrendado / no capitalizado: no se deprecia.' };
    }
    if (!MONTH.test(periodLabel ?? '')) throw new BadRequestException('Elige el mes a depreciar.');
    if (periodLabel > this.currentMonth(session)) {
      throw new BadRequestException('Ese mes todavía no llega.');
    }
    if (periodLabel < asset.inServiceDate.slice(0, 7)) {
      return { asset, skipped: true, reason: 'En ese mes el equipo todavía no se usaba.' };
    }
    if (asset.depreciationHistory.some((h) => h.periodLabel === periodLabel)) {
      return { asset, skipped: true, reason: `El periodo ${periodLabel} ya fue depreciado (idempotente).` };
    }

    const depreciableBase = Math.max(0, asset.costCents - asset.residualValueCents);
    const remaining = Math.max(0, depreciableBase - asset.accumulatedAccountingDepCents);
    if (remaining === 0) {
      return { asset, skipped: true, reason: 'El equipo ya está totalmente depreciado.' };
    }
    const monthlyAccounting = Math.min(
      remaining,
      Math.round(depreciableBase / asset.usefulLifeMonths),
    );
    const monthlyFiscal = Math.round((asset.costCents * asset.fiscalAnnualRateDecimal) / 12);

    asset.accumulatedAccountingDepCents += monthlyAccounting;
    asset.accumulatedFiscalDedCents += monthlyFiscal;
    asset.depreciationHistory.unshift({
      periodLabel,
      accountingDepreciationCents: monthlyAccounting,
      fiscalDeductionCents: monthlyFiscal,
      runAt: new Date().toISOString(),
    });

    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'asset.depreciation_run',
      targetType: 'fixed_asset',
      targetId: asset.id,
      reason: `Depreciación ${periodLabel}: contable $${(monthlyAccounting / 100).toFixed(2)}, fiscal $${(monthlyFiscal / 100).toFixed(2)}`,
    });

    return { asset, skipped: false };
  }

  private currentMonth(session: SessionContext): string {
    const branch = this.store
      .getRawDatabase()
      .branches.find((b) => b.organizationId === session.organization.id);
    return localDate(new Date().toISOString(), branch?.timezone ?? 'America/Mazatlan').slice(0, 7);
  }

  /** Pone al corriente todo el equipo propio hasta el mes elegido */
  depreciateAll(session: SessionContext, periodLabel: string): { months: number; assets: number } {
    this.assertAccess(session);
    if (!MONTH.test(periodLabel ?? '')) throw new BadRequestException('Elige el mes a depreciar.');
    if (periodLabel > this.currentMonth(session)) {
      throw new BadRequestException('Ese mes todavía no llega.');
    }
    let months = 0;
    let assets = 0;
    for (const asset of this.ensureAssets(session.organization.id)) {
      if (asset.status !== 'activo' || !asset.capitalized) continue;
      const before = months;
      for (let month = asset.inServiceDate.slice(0, 7); month <= periodLabel; month = addMonths(month, 1)) {
        if (asset.accumulatedAccountingDepCents >= asset.costCents - asset.residualValueCents) break;
        if (!this.runMonthlyDepreciation(session, asset.id, month).skipped) months += 1;
      }
      if (months > before) assets += 1;
    }
    return { months, assets };
  }

  disposeAsset(
    session: SessionContext,
    assetId: string,
    status: 'baja' | 'vendido' = 'baja',
  ): { asset: FixedAssetRecord } {
    this.assertAccess(session);
    const assets = this.ensureAssets(session.organization.id);
    const asset = assets.find((a) => a.id === assetId);
    if (!asset) throw new NotFoundException('Activo fijo no encontrado.');
    if (asset.status !== 'activo') {
      throw new BadRequestException('El activo ya fue dado de baja o vendido.');
    }
    asset.status = status;
    asset.disposedAt = new Date().toISOString();
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: `asset.${status}`,
      targetType: 'fixed_asset',
      targetId: asset.id,
      reason: `Activo ${asset.code} marcado como ${status}`,
    });
    return { asset };
  }
}
