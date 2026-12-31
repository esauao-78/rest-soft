export type CfdiVaultDirection = 'recibido' | 'emitido';

export type CfdiVaultClassification =
  | 'vigente'
  | 'duplicado'
  | 'ajeno_rfc_no_coincide'
  | 'cancelado_detectado'
  | 'conciliado_compra_existente'
  | 'pendiente_revision_humana'
  | 'xml_faltante_pendiente';

export type SatDownloadRequestStatus =
  | 'solicitud_enviada_sandbox'
  | 'en_proceso_sandbox'
  | 'paquete_listo_sandbox'
  | 'conciliado_sandbox';

export interface CfdiVaultRecord {
  id: string;
  organizationId: string;
  branchId: string;
  entityRfc: string;
  direction: CfdiVaultDirection;
  uuid: string;
  issuerRfc: string;
  issuerName: string;
  recipientRfc: string;
  recipientName: string;
  voucherType: string; // I, E, P, N, T
  issueDate: string; // YYYY-MM-DD
  subtotalCents: number;
  ivaCents: number;
  totalCents: number;
  satStatus: 'vigente' | 'cancelado' | 'desconocido';
  classification: CfdiVaultClassification;
  linkedPurchaseRef: string | null;
  /** Compra o gasto que ampara esta factura */
  linkedTo?: { kind: 'compra' | 'gasto'; id: string } | null;
  linkedExpensePreventedDuplicate: boolean;
  linkedInventoryPreventedDuplicate: boolean;
  linkedIvaPreventedDuplicate: boolean;
  expenseCategory: string;
  humanApproved: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  differenceNotes: string;
  source: 'xml_upload' | 'sat_connector_sandbox' | 'manual_missing_xml';
  createdBy: string;
  createdAt: string;
}

export interface SatDownloadConnectorConfig {
  organizationId: string;
  entityRfc: string;
  consentGranted: boolean;
  consentGrantedBy: string | null;
  consentGrantedAt: string | null;
  hasSeparateDownloadCredentials: boolean;
  providerLabel: string;
  facturamaCoversMassiveDownload: false;
  updatedAt: string;
}

export interface SatDownloadBatchRequest {
  id: string;
  organizationId: string;
  entityRfc: string;
  dateFrom: string;
  dateTo: string;
  direction: CfdiVaultDirection;
  status: SatDownloadRequestStatus;
  recoveredCount: number;
  notes: string;
  requestedBy: string;
  createdAt: string;
}

export interface CfdiVaultOverviewResponse {
  requestId: string;
  organizationId: string;
  branchId: string;
  entityRfc: string;
  records: CfdiVaultRecord[];
  differencesCount: number;
  missingXmlCount: number;
  duplicatesPreventedCount: number;
  satConnector: SatDownloadConnectorConfig;
  satRequests: SatDownloadBatchRequest[];
  notice: string;
}
