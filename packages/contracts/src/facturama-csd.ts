export type FiscalEntityStatus = 'borrador' | 'csd_cargado_sandbox' | 'csd_vencido' | 'bloqueado';

export type FacturamaCsdCustodyMode = 'provider_custody_sandbox' | 'encrypted_server_sandbox';

export interface FiscalEntityCsdRecord {
  id: string;
  organizationId: string;
  /** Vínculo opcional con HrEmployer (reutilización para nómina y libros contables) */
  employerId: string | null;
  rfc: string;
  legalName: string;
  regimenFiscal: '601' | '605' | '612' | '616' | '621' | '626';
  fiscalPostalCode: string;
  branchIds: string[];
  expeditionPostalCodeByBranch: Record<string, string>;
  defaultSeries: string;
  nextFolio: number;
  notificationEmail: string;
  logoUrl: string | null;
  pacProvider: 'facturama_multiemisor_sandbox';
  environment: 'sandbox' | 'production_blocked';
  custodyMode: FacturamaCsdCustodyMode;
  status: FiscalEntityStatus;
  csdSerialNumber: string | null;
  csdValidFrom: string | null;
  csdValidUntil: string | null;
  csdFingerprintSha256: string | null;
  /** Nunca se almacenan ni devuelven archivos .cer/.key ni contraseña en texto plano */
  hasCerUploaded: boolean;
  hasKeyUploaded: boolean;
  hasPasswordVerified: boolean;
  rotationAlertDays: number;
  lastError: string | null;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
}

export interface FacturamaCsdUploadResponse {
  entity: FiscalEntityCsdRecord;
  cerRetainedInDb: false;
  keyRetainedInDb: false;
  passwordRetainedInDb: false;
  providerReferenceId: string;
  message: string;
}

export interface FiscalEntityOverviewResponse {
  requestId: string;
  organizationId: string;
  entities: FiscalEntityCsdRecord[];
  pacDocsReference: {
    provider: 'Facturama API Multiemisor (API Lite)';
    sandboxBaseUrl: string;
    officialDocsUrl: string;
    productionRequiresApproval: true;
  };
}
