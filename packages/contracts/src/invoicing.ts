import type { PaymentMethod } from './cash';

/** Prueba usa el ambiente de pruebas del proveedor: sus facturas no valen ante el SAT */
export type InvoicingMode = 'off' | 'test' | 'live';
export type InvoiceMode = Exclude<InvoicingMode, 'off'>;

type PersonKind = 'moral' | 'fisica';

/** c_RegimenFiscal del SAT */
export const TAX_REGIMES: ReadonlyArray<{ code: string; label: string; for: readonly PersonKind[] }> = [
  { code: '601', label: 'General de Ley Personas Morales', for: ['moral'] },
  { code: '603', label: 'Personas Morales con Fines no Lucrativos', for: ['moral'] },
  { code: '605', label: 'Sueldos y Salarios', for: ['fisica'] },
  { code: '606', label: 'Arrendamiento', for: ['fisica'] },
  { code: '607', label: 'Enajenación o Adquisición de Bienes', for: ['fisica'] },
  { code: '608', label: 'Demás ingresos', for: ['fisica'] },
  { code: '610', label: 'Residentes en el Extranjero', for: ['moral', 'fisica'] },
  { code: '611', label: 'Ingresos por Dividendos', for: ['fisica'] },
  { code: '612', label: 'Actividades Empresariales y Profesionales', for: ['fisica'] },
  { code: '614', label: 'Ingresos por intereses', for: ['fisica'] },
  { code: '615', label: 'Obtención de premios', for: ['fisica'] },
  { code: '616', label: 'Sin obligaciones fiscales', for: ['fisica'] },
  { code: '620', label: 'Sociedades Cooperativas de Producción', for: ['moral'] },
  { code: '621', label: 'Incorporación Fiscal', for: ['fisica'] },
  { code: '622', label: 'Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras', for: ['moral'] },
  { code: '623', label: 'Opcional para Grupos de Sociedades', for: ['moral'] },
  { code: '624', label: 'Coordinados', for: ['moral'] },
  { code: '625', label: 'Ingresos a través de Plataformas Tecnológicas', for: ['fisica'] },
  { code: '626', label: 'Simplificado de Confianza (RESICO)', for: ['moral', 'fisica'] },
];

export type InvoiceUse = 'G03' | 'S01';
export const INVOICE_USE_LABELS: Record<InvoiceUse, string> = {
  G03: 'Gastos en general',
  S01: 'Sin efectos fiscales',
};
/** Regímenes a los que el SAT acepta «Gastos en general» */
const EXPENSE_REGIMES = '601 603 606 612 620 621 622 623 624 625 626'.split(' ');

export const personKindOf = (rfc: string): PersonKind | null =>
  rfc.length === 12 ? 'moral' : rfc.length === 13 ? 'fisica' : null;

export const regimesFor = (rfc: string) => {
  const kind = personKindOf(rfc.trim());
  return kind ? TAX_REGIMES.filter((r) => r.for.includes(kind)) : TAX_REGIMES;
};

export const invoiceUsesFor = (regime: string): InvoiceUse[] =>
  EXPENSE_REGIMES.includes(regime) ? ['G03', 'S01'] : ['S01'];

export const RFC_PATTERN = /^[A-ZÑ&]{3,4}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z\d]{2}[A\d]$/;
export const PUBLIC_RFC = 'XAXX010101000';

/** c_FormaPago del SAT que usa un restaurante */
export const PAYMENT_FORM_LABELS = {
  '01': 'Efectivo',
  '02': 'Cheque',
  '03': 'Transferencia',
  '04': 'Tarjeta de crédito',
  '08': 'Vales de despensa',
  '28': 'Tarjeta de débito',
} as const;
export type PaymentForm = keyof typeof PAYMENT_FORM_LABELS;

/** A cuenta del cliente aún no está pagado: requiere otro tipo de factura */
export const PAYMENT_FORM_OF: Record<PaymentMethod, PaymentForm | null> = {
  efectivo: '01',
  cheque: '02',
  transferencia: '03',
  tarjeta_credito: '04',
  tarjeta_externa: '04',
  tarjeta_debito: '28',
  voucher: '08',
  cta_cliente: null,
};

export interface InvoiceReceiver {
  rfc: string;
  name: string;
  zip: string;
  regime: string;
  use: InvoiceUse;
}

/** Datos con los que factura una sucursal */
export interface InvoiceIssuer {
  rfc: string;
  legalName: string;
  regime: string;
  zip: string;
  series: string;
  /** 8 solo en la franja fronteriza con el estímulo autorizado */
  vatPercent: 16 | 8;
  selfInvoice: boolean;
  selfInvoiceDays: number;
}

/** Sello digital que el restaurante cargó; sus archivos y contraseña no se guardan en Restia */
export interface InvoiceCertificate {
  rfc: string;
  /** Titular según el certificado */
  holder: string;
  serial: string;
  validUntil: string;
  mode: InvoiceMode;
  uploadedAt: string;
}

export type InvoiceStatus =
  | 'por_confirmar'
  | 'vigente'
  | 'cancelacion_pendiente'
  | 'cancelada';
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  por_confirmar: 'Por confirmar',
  vigente: 'Vigente',
  cancelacion_pendiente: 'Cancelación en proceso',
  cancelada: 'Cancelada',
};

/** El motivo 01 solo se usa al sustituir una factura */
export type CancelReason = '02' | '03' | '04';
export const CANCEL_REASON_LABELS: Record<CancelReason, string> = {
  '02': 'Tiene errores y no se va a sustituir',
  '03': 'La venta no se realizó',
  '04': 'Un cliente pidió factura de un ticket de esta factura global',
};

export type GlobalPeriod = 'dia' | 'semana' | 'quincena' | 'mes';
export const GLOBAL_PERIOD_LABELS: Record<GlobalPeriod, string> = {
  dia: 'Día',
  semana: 'Semana',
  quincena: 'Quincena',
  mes: 'Mes',
};

export interface InvoiceRecord {
  id: string;
  organizationId: string;
  branchId: string;
  mode: InvoiceMode;
  kind: 'individual' | 'global';
  status: InvoiceStatus;
  uuid: string | null;
  series: string;
  folio: string;
  orderIds: string[];
  orderFolios: string[];
  issuerRfc: string;
  issuerName: string;
  receiver: InvoiceReceiver;
  paymentForm: PaymentForm;
  subtotalCents: number;
  vatCents: number;
  totalCents: number;
  period: { kind: GlobalPeriod; from: string; to: string } | null;
  email: string | null;
  emailSent: boolean;
  /** Factura a la que corrige, y la que la corrigió */
  replacesId: string | null;
  replacedById: string | null;
  /** Lo que el restaurante debe saber o hacer; vacío si todo va bien */
  detail: string;
  createdBy: string;
  createdAt: string;
  stampedAt: string | null;
  cancelledAt: string | null;
}

export interface InvoiceStamps {
  used: number;
  quota: number;
  /** Comprados aparte: no vencen con el mes */
  extra: number;
}

export interface InvoicingOverview {
  mode: InvoicingMode;
  issuer: InvoiceIssuer | null;
  certificate: InvoiceCertificate | null;
  /** Lo que falta para poder facturar; vacío cuando está listo */
  missing: string[];
  stamps: InvoiceStamps;
  invoices: InvoiceRecord[];
  canManage: boolean;
}

/** Venta que se puede facturar, o el motivo por el que no */
export interface InvoiceableSale {
  orderId: string;
  folio: string;
  customerName: string | null;
  paidOn: string;
  totalCents: number;
  paymentForm: PaymentForm;
  /** Código que el cliente usa para facturar por su cuenta */
  code: string;
}

export interface GlobalInvoicePreview {
  from: string;
  to: string;
  sales: Array<Pick<InvoiceableSale, 'orderId' | 'folio' | 'paidOn' | 'totalCents'>>;
  totalCents: number;
  alreadyInvoiced: number;
  /** Ventas a cuenta de clientes: necesitan otro tipo de factura */
  onCredit: number;
}

/** Lo único que ve quien tiene el ticket */
export interface PublicInvoiceTicket {
  folio: string;
  branchName: string;
  issuerName: string;
  totalCents: number;
  state: 'disponible' | 'facturado' | 'no_disponible';
  message: string;
  test: boolean;
}

export interface PlatformInvoicingSettings {
  mode: InvoicingMode;
  accounts: Record<InvoiceMode, { user: string; hasPassword: boolean }>;
}

export type InvoiceFileFormat = 'pdf' | 'xml';
export interface InvoiceFile {
  name: string;
  contentType: string;
  /** Base64 */
  content: string;
}
