import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type {
  CfdiVaultClassification,
  CfdiVaultDirection,
  CfdiVaultOverviewResponse,
  CfdiVaultRecord,
  SatDownloadBatchRequest,
  SatDownloadConnectorConfig,
  SessionContext,
} from '@mesa-norte/contracts';
import { TenantStoreService } from '../store/tenant-store.service';

export interface ImportCfdiXmlInput {
  branchId: string;
  entityRfc?: string;
  xmlContent: string;
  /** Estado SAT reportado por consulta externa/sandbox */
  reportedSatStatus?: 'vigente' | 'cancelado' | 'desconocido';
  /** Referencia opcional a una compra ya recibida en inventario */
  matchedPurchaseRef?: string | null;
  expenseCategory?: string;
}

export interface RegisterMissingXmlInput {
  branchId: string;
  entityRfc?: string;
  uuid: string;
  issuerRfc: string;
  issuerName: string;
  totalCents: number;
  issueDate: string;
  notes?: string;
}

export interface ConfigureSatDownloadInput {
  branchId: string;
  entityRfc?: string;
  consentGranted: boolean;
  hasSeparateDownloadCredentials?: boolean;
  providerLabel?: string;
}

export interface CreateSatDownloadRequestInput {
  branchId: string;
  entityRfc?: string;
  dateFrom: string;
  dateTo: string;
  direction: CfdiVaultDirection;
}

const MAX_XML_BYTES = 2 * 1024 * 1024; // 2 MB acotado por archivo

function assertSafeXml(xml: string): void {
  if (!xml || Buffer.byteLength(xml, 'utf8') > MAX_XML_BYTES) {
    throw new BadRequestException('XML vacío o excede el límite seguro de 2 MB.');
  }
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new BadRequestException(
      'XML rechazado por seguridad: contiene definiciones DOCTYPE/ENTITY (protección XXE).',
    );
  }
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => XML_ENTITIES[name]!);

function extractAttr(tagContent: string, attrName: string): string | null {
  // El nombre completo: «Total» no debe leer «SubTotal»
  const m = tagContent.match(new RegExp(`\\s${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  const value = m?.[1] ?? m?.[2];
  return value === undefined ? null : decodeXml(value).trim();
}

function parseCfdiXmlSafe(xml: string) {
  assertSafeXml(xml);
  const compMatch = xml.match(/<(?:cfdi:)?Comprobante\b[^>]*>/i);
  if (!compMatch) {
    throw new BadRequestException('El XML no contiene un nodo cfdi:Comprobante válido.');
  }
  const emisorMatch = xml.match(/<(?:cfdi:)?Emisor\b[^>]*>/i);
  const receptorMatch = xml.match(/<(?:cfdi:)?Receptor\b[^>]*>/i);
  const tfdMatch = xml.match(/<(?:tfd:)?TimbreFiscalDigital\b[^>]*>/i);
  const impuestosMatch = xml.match(/<(?:cfdi:)?Impuestos\b[^>]*TotalImpuestosTrasladados\s*=\s*["']([^"']+)["']/i);

  const uuid = (tfdMatch ? extractAttr(tfdMatch[0], 'UUID') : null)?.toUpperCase() ?? '';
  if (!uuid) {
    throw new BadRequestException('El XML no contiene TimbreFiscalDigital con UUID.');
  }

  const issuerRfc = (emisorMatch ? extractAttr(emisorMatch[0], 'Rfc') : null)?.toUpperCase() ?? '';
  const issuerName = (emisorMatch ? extractAttr(emisorMatch[0], 'Nombre') : null) ?? '';
  const recipientRfc = (receptorMatch ? extractAttr(receptorMatch[0], 'Rfc') : null)?.toUpperCase() ?? '';
  const recipientName = (receptorMatch ? extractAttr(receptorMatch[0], 'Nombre') : null) ?? '';
  const voucherType = (extractAttr(compMatch[0], 'TipoDeComprobante') ?? 'I').toUpperCase();
  const rawDate = extractAttr(compMatch[0], 'Fecha') ?? new Date().toISOString();
  const issueDate = rawDate.slice(0, 10);
  const subtotalCents = Math.round((Number.parseFloat(extractAttr(compMatch[0], 'SubTotal') ?? '0') || 0) * 100);
  const totalCents = Math.round((Number.parseFloat(extractAttr(compMatch[0], 'Total') ?? '0') || 0) * 100);
  // El resumen de impuestos puede traer IEPS además del IVA (002): solo el IVA se acredita
  const transferred = impuestosMatch
    ? (xml.slice(impuestosMatch.index).match(/<(?:cfdi:)?Traslado\b[^>]*>/gi) ?? [])
    : [];
  const vat = transferred.filter((tag) => extractAttr(tag, 'Impuesto') === '002');
  const amountOf = (value: string | null) => Math.round((Number.parseFloat(value ?? '0') || 0) * 100);
  const ivaCents =
    transferred.length > 0
      ? vat.reduce((sum, tag) => sum + amountOf(extractAttr(tag, 'Importe')), 0)
      : impuestosMatch?.[1]
        ? amountOf(impuestosMatch[1])
        : Math.max(0, totalCents - subtotalCents);

  return {
    uuid,
    issuerRfc,
    issuerName,
    recipientRfc,
    recipientName,
    voucherType,
    issueDate,
    subtotalCents,
    ivaCents,
    totalCents,
  };
}

@Injectable()
export class CfdiVaultService {
  constructor(
    @Inject(TenantStoreService) private readonly store: TenantStoreService,
  ) {}

  private assertRole(session: SessionContext): void {
    if (
      session.role !== 'owner' &&
      session.role !== 'manager' &&
      session.role !== 'accounting'
    ) {
      throw new ForbiddenException(
        'Solo Dueño, Gerente o Contador autorizado pueden gestionar la bóveda de CFDI.',
      );
    }
  }

  private assertBranch(session: SessionContext, branchId: string): void {
    if (!session.allowedBranches.some((b) => b.id === branchId)) {
      throw new ForbiddenException('Sin permiso sobre la sucursal solicitada.');
    }
  }

  private resolveEntityRfc(session: SessionContext, branchId: string, overrideRfc?: string): string {
    if (overrideRfc?.trim()) return overrideRfc.trim().toUpperCase();
    const db = this.store.getRawDatabase();
    const ent = db.fiscalEntitiesByOrg?.[session.organization.id]?.[0];
    if (ent?.rfc) return ent.rfc;
    const issuer = db.invoicing?.issuerByBranch[branchId];
    if (issuer?.rfc) return issuer.rfc;
    return db.cfdiTaxpayerConfigByBranch?.[branchId]?.issuerRfc || 'XAXX010101000';
  }

  private ensureCollections(orgId: string) {
    const db = this.store.getRawDatabase();
    db.cfdiVaultRecordsByOrg = db.cfdiVaultRecordsByOrg ?? {};
    db.satDownloadConfigsByOrg = db.satDownloadConfigsByOrg ?? {};
    db.satDownloadRequestsByOrg = db.satDownloadRequestsByOrg ?? {};
    db.cfdiVaultRecordsByOrg[orgId] = db.cfdiVaultRecordsByOrg[orgId] ?? [];
    db.satDownloadConfigsByOrg[orgId] = db.satDownloadConfigsByOrg[orgId] ?? [];
    db.satDownloadRequestsByOrg[orgId] = db.satDownloadRequestsByOrg[orgId] ?? [];
    return {
      db,
      records: db.cfdiVaultRecordsByOrg[orgId]!,
      satConfigs: db.satDownloadConfigsByOrg[orgId]!,
      satRequests: db.satDownloadRequestsByOrg[orgId]!,
    };
  }

  private ensureSatConfig(orgId: string, entityRfc: string): SatDownloadConnectorConfig {
    const { satConfigs } = this.ensureCollections(orgId);
    const rfc = entityRfc.toUpperCase();
    let cfg = satConfigs.find((c) => c.entityRfc === rfc);
    if (!cfg) {
      cfg = {
        organizationId: orgId,
        entityRfc: rfc,
        consentGranted: false,
        consentGrantedBy: null,
        consentGrantedAt: null,
        hasSeparateDownloadCredentials: false,
        providerLabel: 'SAT Descarga Masiva (conector independiente · Sandbox)',
        facturamaCoversMassiveDownload: false,
        updatedAt: new Date().toISOString(),
      };
      satConfigs.push(cfg);
    }
    return cfg;
  }

  getOverview(
    session: SessionContext,
    branchId: string,
    entityRfcOverride?: string,
    requestId = 'req-vault-ov',
  ): CfdiVaultOverviewResponse {
    this.assertRole(session);
    this.assertBranch(session, branchId);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, branchId, entityRfcOverride);
    const { records, satRequests } = this.ensureCollections(orgId);
    const scoped = records.filter((r) => r.branchId === branchId);

    return {
      requestId,
      organizationId: orgId,
      branchId,
      entityRfc,
      records: scoped,
      differencesCount: scoped.filter(
        (r) => r.classification === 'pendiente_revision_humana' || r.classification === 'ajeno_rfc_no_coincide',
      ).length,
      missingXmlCount: scoped.filter((r) => r.classification === 'xml_faltante_pendiente').length,
      duplicatesPreventedCount: scoped.filter(
        (r) => r.linkedExpensePreventedDuplicate || r.linkedInventoryPreventedDuplicate,
      ).length,
      satConnector: this.ensureSatConfig(orgId, entityRfc),
      satRequests: satRequests.filter((s) => s.entityRfc === entityRfc),
      notice:
        'Facturama Multiemisor NO cubre descarga masiva SAT. Usa importación XML segura (XXE-safe) o el conector SAT independiente.',
    };
  }

  importXml(
    session: SessionContext,
    input: ImportCfdiXmlInput,
  ): { record: CfdiVaultRecord; deduplicated: boolean } {
    this.assertRole(session);
    this.assertBranch(session, input.branchId);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, input.branchId, input.entityRfc);
    const { records } = this.ensureCollections(orgId);

    const parsed = parseCfdiXmlSafe(input.xmlContent);

    // 1. Deduplicación por (entityRfc, uuid) -> jamás duplica gasto, inventario ni IVA
    const existing = records.find(
      (r) => r.entityRfc === entityRfc && r.uuid === parsed.uuid,
    );
    if (existing) {
      // Volver a subirla corrige los importes que se leyeron mal, si aún no se usan
      if (!existing.linkedTo) {
        existing.subtotalCents = parsed.subtotalCents;
        existing.ivaCents = parsed.ivaCents;
        existing.totalCents = parsed.totalCents;
        existing.issuerName = parsed.issuerName;
        this.store.persistAndAudit();
      }
      return {
        record: {
          ...existing,
          classification: 'duplicado',
          linkedExpensePreventedDuplicate: true,
          linkedInventoryPreventedDuplicate: true,
          linkedIvaPreventedDuplicate: true,
        },
        deduplicated: true,
      };
    }

    const direction: CfdiVaultDirection =
      parsed.issuerRfc === entityRfc ? 'emitido' : 'recibido';
    const isForeign =
      parsed.issuerRfc !== entityRfc && parsed.recipientRfc !== entityRfc;
    const satStatus = input.reportedSatStatus ?? 'vigente';

    let classification: CfdiVaultClassification = 'vigente';
    let differenceNotes = '';
    let prevented = false;

    if (isForeign) {
      classification = 'ajeno_rfc_no_coincide';
      differenceNotes = `CFDI ajeno: emisor ${parsed.issuerRfc} y receptor ${parsed.recipientRfc} no coinciden con ${entityRfc}.`;
      prevented = true;
    } else if (satStatus === 'cancelado') {
      classification = 'cancelado_detectado';
      differenceNotes = 'CFDI reportado como CANCELADO: no se acumula gasto, inventario ni IVA.';
      prevented = true;
    } else if (input.matchedPurchaseRef?.trim()) {
      classification = 'conciliado_compra_existente';
      differenceNotes = `Vinculado a compra previa ${input.matchedPurchaseRef.trim()} sin duplicar inventario, gasto ni IVA.`;
      prevented = true;
    } else if (direction === 'recibido' && parsed.totalCents <= 0) {
      classification = 'pendiente_revision_humana';
      differenceNotes = 'Importe en cero o inválido: requiere revisión humana.';
    }

    const record: CfdiVaultRecord = {
      id: `cv-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: input.branchId,
      entityRfc,
      direction,
      uuid: parsed.uuid,
      issuerRfc: parsed.issuerRfc,
      issuerName: parsed.issuerName,
      recipientRfc: parsed.recipientRfc,
      recipientName: parsed.recipientName,
      voucherType: parsed.voucherType,
      issueDate: parsed.issueDate,
      subtotalCents: parsed.subtotalCents,
      ivaCents: parsed.ivaCents,
      totalCents: parsed.totalCents,
      satStatus,
      classification,
      linkedPurchaseRef: input.matchedPurchaseRef?.trim() || null,
      linkedExpensePreventedDuplicate: prevented,
      linkedInventoryPreventedDuplicate: prevented,
      linkedIvaPreventedDuplicate: prevented,
      expenseCategory: input.expenseCategory?.trim() || 'sin_clasificar',
      humanApproved: classification === 'vigente' || classification === 'conciliado_compra_existente',
      approvedBy: null,
      approvedAt: null,
      differenceNotes,
      source: 'xml_upload',
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    records.unshift(record);

    this.store.persistAndAudit({
      organizationId: orgId,
      branchId: input.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.vault_xml_imported',
      targetType: 'cfdi_vault_record',
      targetId: record.id,
      reason: `XML ${record.uuid} (${record.classification}) RFC entidad ${entityRfc}`,
    });

    return { record, deduplicated: false };
  }

  registerMissingXml(
    session: SessionContext,
    input: RegisterMissingXmlInput,
  ): { record: CfdiVaultRecord } {
    this.assertRole(session);
    this.assertBranch(session, input.branchId);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, input.branchId, input.entityRfc);
    const { records } = this.ensureCollections(orgId);
    const uuid = (input.uuid ?? '').trim().toUpperCase();
    if (!uuid) throw new BadRequestException('Captura el UUID pendiente del comprobante.');

    const record: CfdiVaultRecord = {
      id: `cv-miss-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      branchId: input.branchId,
      entityRfc,
      direction: 'recibido',
      uuid,
      issuerRfc: input.issuerRfc.trim().toUpperCase(),
      issuerName: input.issuerName.trim().toUpperCase(),
      recipientRfc: entityRfc,
      recipientName: session.organization.name,
      voucherType: 'I',
      issueDate: input.issueDate,
      subtotalCents: Math.round(input.totalCents / 1.16),
      ivaCents: input.totalCents - Math.round(input.totalCents / 1.16),
      totalCents: Math.round(input.totalCents),
      satStatus: 'desconocido',
      classification: 'xml_faltante_pendiente',
      linkedPurchaseRef: null,
      linkedExpensePreventedDuplicate: true,
      linkedInventoryPreventedDuplicate: true,
      linkedIvaPreventedDuplicate: true,
      expenseCategory: 'sin_clasificar',
      humanApproved: false,
      approvedBy: null,
      approvedAt: null,
      differenceNotes: input.notes?.trim() || 'XML faltante: pendiente de recepción y validación.',
      source: 'manual_missing_xml',
      createdBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    records.unshift(record);
    this.store.persistAndAudit();
    return { record };
  }

  approveRecord(
    session: SessionContext,
    recordId: string,
    notes?: string,
  ): { record: CfdiVaultRecord } {
    this.assertRole(session);
    const { records } = this.ensureCollections(session.organization.id);
    const record = records.find((r) => r.id === recordId);
    if (!record) throw new NotFoundException('Registro de bóveda CFDI no encontrado.');
    record.humanApproved = true;
    record.approvedBy = session.user.fullName;
    record.approvedAt = new Date().toISOString();
    if (notes?.trim()) record.differenceNotes = notes.trim();
    this.store.persistAndAudit({
      organizationId: session.organization.id,
      branchId: record.branchId,
      actorUserId: session.user.id,
      actorName: session.user.fullName,
      action: 'fiscal.vault_record_approved',
      targetType: 'cfdi_vault_record',
      targetId: record.id,
      reason: `Aprobación humana de CFDI ${record.uuid}`,
    });
    return { record };
  }

  configureSatDownload(
    session: SessionContext,
    input: ConfigureSatDownloadInput,
  ): { satConnector: SatDownloadConnectorConfig } {
    this.assertRole(session);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, input.branchId, input.entityRfc);
    const cfg = this.ensureSatConfig(orgId, entityRfc);
    cfg.consentGranted = Boolean(input.consentGranted);
    cfg.consentGrantedBy = input.consentGranted ? session.user.fullName : null;
    cfg.consentGrantedAt = input.consentGranted ? new Date().toISOString() : null;
    if (typeof input.hasSeparateDownloadCredentials === 'boolean') {
      cfg.hasSeparateDownloadCredentials = input.hasSeparateDownloadCredentials;
    }
    if (input.providerLabel?.trim()) cfg.providerLabel = input.providerLabel.trim();
    cfg.updatedAt = new Date().toISOString();
    this.store.persistAndAudit();
    return { satConnector: cfg };
  }

  createSatDownloadRequest(
    session: SessionContext,
    input: CreateSatDownloadRequestInput,
  ): { request: SatDownloadBatchRequest } {
    this.assertRole(session);
    const orgId = session.organization.id;
    const entityRfc = this.resolveEntityRfc(session, input.branchId, input.entityRfc);
    const cfg = this.ensureSatConfig(orgId, entityRfc);
    if (!cfg.consentGranted || !cfg.hasSeparateDownloadCredentials) {
      throw new ForbiddenException(
        'Se requiere consentimiento explícito y credenciales separadas de descarga SAT antes de solicitar paquetes.',
      );
    }
    const { satRequests } = this.ensureCollections(orgId);
    const req: SatDownloadBatchRequest = {
      id: `satreq-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      organizationId: orgId,
      entityRfc,
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      direction: input.direction,
      status: 'solicitud_enviada_sandbox',
      recoveredCount: 0,
      notes: 'Solicitud registrada en modo Sandbox (sin conexión real al SAT).',
      requestedBy: session.user.fullName,
      createdAt: new Date().toISOString(),
    };
    satRequests.unshift(req);
    this.store.persistAndAudit();
    return { request: req };
  }
}
