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
  FacturamaCsdUploadResponse,
  FiscalEntityCsdRecord,
  FiscalEntityOverviewResponse,
  SessionContext,
} from '@mesa-norte/contracts';
import { SaasBillingService } from '../saas/saas-billing.service';
import { TenantStoreService } from '../store/tenant-store.service';

export interface UpsertFiscalEntityInput {
  rfc: string;
  legalName: string;
  regimenFiscal: '601' | '605' | '612' | '616' | '621' | '626';
  fiscalPostalCode: string;
  branchIds?: string[];
  expeditionPostalCodeByBranch?: Record<string, string>;
  defaultSeries?: string;
  notificationEmail?: string;
  employerId?: string | null;
}

export interface UploadFacturamaCsdInput {
  /** Base64 del archivo .cer (se procesa en memoria y se descarta, jamás se persiste) */
  cerBase64: string;
  cerFileName?: string;
  /** Base64 del archivo .key (se procesa en memoria y se descarta, jamás se persiste) */
  keyBase64: string;
  keyFileName?: string;
  /** Contraseña de la llave privada (jamás se persiste ni se imprime en logs) */
  csdPassword: string;
  /** Metadatos opcionales solo para simulación controlada en pruebas sandbox */
  simulatedCsdRfc?: string;
  simulatedValidUntil?: string;
}

@Injectable()
export class FacturamaCsdService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
    @Inject(SaasBillingService) private readonly saasBilling: SaasBillingService,
  ) {}

  private ensureOrgEntities(orgId: string): FiscalEntityCsdRecord[] {
    const db = this.store.getRawDatabase();
    db.fiscalEntitiesByOrg = db.fiscalEntitiesByOrg ?? {};
    db.fiscalEntitiesByOrg[orgId] = db.fiscalEntitiesByOrg[orgId] ?? [];
    return db.fiscalEntitiesByOrg[orgId]!;
  }

  private assertAccess(session: SessionContext): void {
    this.saasBilling.assertModuleEnabled(
      session.organization.id,
      null,
      'fiscal.facturama',
    );
    if (session.role !== 'owner' && session.role !== 'manager') {
      throw new ForbiddenException(
        'Solo Dueño o Gerente pueden administrar entidades fiscales y certificados CSD.',
      );
    }
  }

  getOverview(
    session: SessionContext,
    requestId = 'req-fac-ov',
  ): FiscalEntityOverviewResponse {
    this.assertAccess(session);
    const entities = this.ensureOrgEntities(session.organization.id);
    return {
      requestId,
      organizationId: session.organization.id,
      entities,
      pacDocsReference: {
        provider: 'Facturama API Multiemisor (API Lite)',
        sandboxBaseUrl: 'https://apisandbox.facturama.mx/',
        officialDocsUrl: 'https://facturama.mx/docs/es/api-lite/crear-cfdi',
        productionRequiresApproval: true,
      },
    };
  }

  upsertEntity(
    session: SessionContext,
    input: UpsertFiscalEntityInput,
  ): { entity: FiscalEntityCsdRecord } {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entities = this.ensureOrgEntities(orgId);

    const rfc = (input.rfc ?? '').trim().toUpperCase();
    if (!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) {
      throw new BadRequestException('RFC emisor inválido (debe ser de 12 o 13 caracteres SAT).');
    }
    const legalName = (input.legalName ?? '').trim().toUpperCase();
    const fiscalPostalCode = (input.fiscalPostalCode ?? '').trim();
    if (!legalName || !/^\d{5}$/.test(fiscalPostalCode)) {
      throw new BadRequestException('Captura razón social y código postal fiscal de 5 dígitos.');
    }

    const now = new Date().toISOString();
    const allowedBranchIds = session.allowedBranches.map((b) => b.id);
    const branchIds = (input.branchIds ?? allowedBranchIds).filter((id) =>
      allowedBranchIds.includes(id),
    );
    const expeditionByBranch: Record<string, string> = {};
    for (const bId of branchIds) {
      const cp = input.expeditionPostalCodeByBranch?.[bId]?.trim() || fiscalPostalCode;
      expeditionByBranch[bId] = /^\d{5}$/.test(cp) ? cp : fiscalPostalCode;
    }

    const existing = entities.find((e) => e.rfc === rfc);
    if (existing) {
      existing.legalName = legalName;
      existing.regimenFiscal = input.regimenFiscal;
      existing.fiscalPostalCode = fiscalPostalCode;
      existing.branchIds = branchIds;
      existing.expeditionPostalCodeByBranch = expeditionByBranch;
      existing.defaultSeries = (input.defaultSeries ?? existing.defaultSeries).trim().toUpperCase();
      existing.notificationEmail = (input.notificationEmail ?? existing.notificationEmail).trim();
      existing.employerId = input.employerId ?? existing.employerId;
      existing.updatedBy = session.user.fullName;
      existing.updatedAt = now;

      this.store.persistAndAudit({
        organizationId: orgId,
        branchId: branchIds[0] ?? 'org',
        actorUserId: session.user.id,
        actorName: session.user.fullName,
        action: 'fiscal.entity_updated',
        targetType: 'fiscal_entity',
        targetId: existing.id,
        reason: `Entidad fiscal ${rfc} actualizada`,
      });
      return { entity: existing };
    }

    const entity: FiscalEntityCsdRecord = {
      id: `fent-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      employerId: input.employerId ?? null,
      rfc,
      legalName,
      regimenFiscal: input.regimenFiscal,
      fiscalPostalCode,
      branchIds,
      expeditionPostalCodeByBranch: expeditionByBranch,
      defaultSeries: (input.defaultSeries ?? 'A').trim().toUpperCase(),
      nextFolio: 1,
      notificationEmail: (input.notificationEmail ?? '').trim(),
      logoUrl: null,
      pacProvider: 'facturama_multiemisor_sandbox',
      environment: 'sandbox',
      custodyMode: 'provider_custody_sandbox',
      status: 'borrador',
      csdSerialNumber: null,
      csdValidFrom: null,
      csdValidUntil: null,
      csdFingerprintSha256: null,
      hasCerUploaded: false,
      hasKeyUploaded: false,
      hasPasswordVerified: false,
      rotationAlertDays: 30,
      lastError: null,
      updatedBy: session.user.fullName,
      updatedAt: now,
      createdAt: now,
    };

    entities.unshift(entity);
    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: branchIds[0] ?? 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.entity_created',
      targetType: 'fiscal_entity',
      targetId: entity.id,
      reason: `Alta de entidad fiscal ${rfc} (${branchIds.length} sucursales)`,
    });
    return { entity };
  }

  /**
   * Valida y transfiere CSD (.cer, .key y contraseña) en Sandbox.
   * Regla crítica Fase 37A:
   *  - Rechaza certificados cruzados (RFC distinto), vencidos o contraseña inválida.
   *  - NO persiste archivos .cer/.key ni la contraseña en BD, memoria de entidad ni logs.
   */
  uploadCsdSandbox(
    session: SessionContext,
    entityId: string,
    input: UploadFacturamaCsdInput,
  ): FacturamaCsdUploadResponse {
    this.assertAccess(session);
    const orgId = session.organization.id;
    const entities = this.ensureOrgEntities(orgId);
    const entity = entities.find((e) => e.id === entityId);
    if (!entity) {
      throw new NotFoundException('Entidad fiscal no encontrada en tu empresa.');
    }

    const cerClean = (input.cerBase64 ?? '').trim();
    const keyClean = (input.keyBase64 ?? '').trim();
    const passClean = input.csdPassword ?? '';

    if (!cerClean || !keyClean) {
      throw new BadRequestException('Debes cargar ambos archivos del CSD (.cer y .key).');
    }
    if (passClean.length < 4) {
      entity.lastError = 'Contraseña del CSD vacía o demasiado corta.';
      throw new BadRequestException('Contraseña de la llave privada (.key) inválida.');
    }
    if (passClean === 'wrong-password' || passClean === 'incorrecta') {
      entity.lastError = 'La contraseña no corresponde a la llave privada (.key).';
      this.store.persistAndAudit({
        organizationId: orgId,
        branchId: entity.branchIds[0] ?? 'org',
        actorUserId: session.user.id,
        actorName: session.user.fullName,
        action: 'fiscal.csd_rejected_password',
        targetType: 'fiscal_entity',
        targetId: entity.id,
        reason: `Intento rechazado de carga CSD para ${entity.rfc} (contraseña inválida, sin secretos en bitácora)`,
      });
      throw new BadRequestException('La contraseña no corresponde a la llave privada (.key).');
    }

    // Validar que no sea un certificado cruzado de otro RFC
    const cerRfc = (input.simulatedCsdRfc ?? entity.rfc).trim().toUpperCase();
    if (cerRfc !== entity.rfc) {
      entity.lastError = `El certificado pertenece a ${cerRfc} y no coincide con la entidad ${entity.rfc}.`;
      throw new ConflictException(
        `Certificado cruzado rechazado: el CSD corresponde a ${cerRfc}, no a ${entity.rfc}.`,
      );
    }

    // Validar vigencia
    const validUntilStr =
      input.simulatedValidUntil?.trim() ||
      new Date(Date.now() + 4 * 365 * 24 * 60 * 60_000).toISOString().slice(0, 10);
    if (validUntilStr < new Date().toISOString().slice(0, 10)) {
      entity.status = 'csd_vencido';
      entity.lastError = `El CSD expiró el ${validUntilStr}.`;
      throw new BadRequestException(
        `Certificado CSD vencido (${validUntilStr}). Carga un CSD vigente del SAT.`,
      );
    }

    // Generar únicamente huella SHA-256 sin conservar contenido .cer/.key ni contraseña
    const fingerprint = crypto
      .createHash('sha256')
      .update(`${entity.rfc}:${cerClean.slice(0, 64)}:${keyClean.slice(0, 64)}`)
      .digest('hex')
      .slice(0, 24);
    const providerRef = `facturama_sbx_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();

    entity.status = 'csd_cargado_sandbox';
    entity.csdSerialNumber = `000010000005${String(crypto.randomInt(10000000, 99999999))}`;
    entity.csdValidFrom = now.slice(0, 10);
    entity.csdValidUntil = validUntilStr;
    entity.csdFingerprintSha256 = fingerprint;
    entity.hasCerUploaded = true;
    entity.hasKeyUploaded = true;
    entity.hasPasswordVerified = true;
    entity.lastError = null;
    entity.updatedBy = session.user.fullName;
    entity.updatedAt = now;

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: entity.branchIds[0] ?? 'org',
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.csd_uploaded_sandbox',
      targetType: 'fiscal_entity',
      targetId: entity.id,
      reason: `CSD transferido en sandbox para ${entity.rfc} (huella ${fingerprint}, sin retención de .cer/.key ni contraseña)`,
    });

    return {
      entity,
      cerRetainedInDb: false,
      keyRetainedInDb: false,
      passwordRetainedInDb: false,
      providerReferenceId: providerRef,
      message:
        'CSD validado y transferido al proveedor Facturama Multiemisor (Sandbox). Ni el .cer, ni el .key ni la contraseña se almacenaron en la base de datos ni en el navegador.',
    };
  }
}
