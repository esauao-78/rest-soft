export type PaperWidthMm = 58 | 80;

export type PrintDestination = 'caja' | 'cocina' | 'barra';

export const PRINT_DESTINATION_LABELS: Record<PrintDestination, string> = {
  caja: 'Caja (Ticket)',
  cocina: 'Cocina (Comanda)',
  barra: 'Barra (Bebidas)',
};

export type PrintJobStatus =
  | 'en_cola'
  | 'imprimiendo'
  | 'impreso'
  | 'estado_incierto'
  | 'error';

export const PRINT_JOB_STATUS_LABELS: Record<PrintJobStatus, string> = {
  en_cola: 'En cola',
  imprimiendo: 'Imprimiendo',
  impreso: 'Impreso',
  estado_incierto: 'Estado incierto (verificar papel)',
  error: 'Error / Impresora desconectada',
};

export type PrinterConnectionMode = 'windows_spooler' | 'tcp_raw' | 'virtual_test';

export interface PrinterDeviceConfig {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  destination: PrintDestination;
  paperWidthMm: PaperWidthMm;
  copies: number;
  physicalModel: string;
  connectionMode: PrinterConnectionMode;
  portOrQueue: string;
  allowed: boolean;
  connected: boolean;
  /** true si se verificó físicamente en hardware real; false si es registro pendiente/virtual */
  hardwareVerified: boolean;
  verifiedNotes: string;
  updatedAt: string;
}

export interface PrintAgentPairing {
  id: string;
  organizationId: string;
  branchId: string;
  deviceName: string;
  osPlatform: 'windows';
  tokenFingerprint: string;
  status: 'emparejado' | 'revocado';
  pairedBy: string;
  pairedAt: string;
  lastHeartbeatAt: string;
}

export interface PrintJobRecord {
  id: string;
  organizationId: string;
  branchId: string;
  printerId: string;
  printerName: string;
  destination: PrintDestination;
  paperWidthMm: PaperWidthMm;
  copies: number;
  documentTitle: string;
  orderFolio: string | null;
  isReprint: boolean;
  reprintCount: number;
  status: PrintJobStatus;
  /** Payload binario ESC/POS codificado en base64 */
  escposBase64: string;
  /** Vista previa fiel en texto plano al ancho 58mm (32 cols) u 80mm (48 cols) */
  previewText: string;
  attempts: number;
  lastError: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

export interface BranchContingencyPolicy {
  organizationId: string;
  branchId: string;
  /** Solo este dispositivo autorizado puede operar caja en contingencia */
  authorizedCashDeviceId: string;
  authorizedCashDeviceLabel: string;
  /** En contingencia solo se permite efectivo según política */
  allowOnlyCashWhenOffline: boolean;
  /** Nunca simular aprobación bancaria sin conexión */
  blockCardSimulationWhenOffline: boolean;
  updatedAt: string;
}

export type OfflineOpStatus =
  | 'pendiente_envio'
  | 'sincronizando'
  | 'sincronizado'
  | 'conflicto';

export interface OfflinePendingOrderOp {
  clientOpId: string;
  idempotencyKey: string;
  organizationId: string;
  branchId: string;
  deviceId: string;
  channel: 'mesa' | 'mostrador' | 'express' | 'para_llevar' | 'domicilio';
  tableNumber: number | null;
  customerName: string;
  items: Array<{
    productId: string;
    name: string;
    unitPriceCents: number;
    quantity: number;
    note: string;
  }>;
  /** Cobro opcional en efectivo SOLO si el dispositivo es el autorizado de caja */
  offlineCashPaidCents: number;
  status: OfflineOpStatus;
  conflictReason: string | null;
  serverOrderId: string | null;
  serverFolio: string | null;
  createdAt: string;
  syncedAt: string | null;
}

/**
 * Construye plantilla ESC/POS en texto plano (32 cols para 58mm, 48 cols para 80mm)
 * y su equivalente en bytes ESC/POS codificados en base64 (sin dependencias externas).
 */
export function buildEscPosTemplate(params: {
  paperWidthMm: PaperWidthMm;
  destination: PrintDestination;
  organizationName: string;
  branchName: string;
  documentTitle: string;
  folio: string;
  lines: Array<{ label: string; right?: string; note?: string }>;
  footerLines?: string[];
  isReprint?: boolean;
  reprintCount?: number;
  copyIndex?: number;
  totalCopies?: number;
}): { previewText: string; escposBase64: string } {
  const width = params.paperWidthMm === 58 ? 32 : 48;
  const sep = '-'.repeat(width);
  const center = (text: string) => {
    const t = text.slice(0, width);
    const pad = Math.max(0, Math.floor((width - t.length) / 2));
    return `${' '.repeat(pad)}${t}`;
  };
  const row = (left: string, right?: string) => {
    if (!right) return left.slice(0, width);
    const maxLeft = Math.max(1, width - right.length - 1);
    const l = left.slice(0, maxLeft);
    const spaces = Math.max(1, width - l.length - right.length);
    return `${l}${' '.repeat(spaces)}${right}`;
  };

  const out: string[] = [];
  if (params.isReprint) {
    out.push(center(`*** REIMPRESION #${params.reprintCount ?? 1} ***`));
  }
  out.push(center(params.organizationName.toUpperCase()));
  out.push(center(params.branchName));
  out.push(center(`[${PRINT_DESTINATION_LABELS[params.destination].toUpperCase()}]`));
  if ((params.totalCopies ?? 1) > 1) {
    out.push(center(`COPIA ${params.copyIndex ?? 1} DE ${params.totalCopies}`));
  }
  out.push(sep);
  out.push(row(params.documentTitle, params.folio));
  out.push(sep);

  const showPrices = params.destination === 'caja';

  for (const item of params.lines) {
    out.push(row(item.label, showPrices ? item.right : undefined));
    if (item.note && item.note.trim()) {
      out.push(`  * ${item.note.trim()}`.slice(0, width));
    }
  }

  if (showPrices && params.footerLines && params.footerLines.length > 0) {
    out.push(sep);
    for (const f of params.footerLines) {
      out.push(f.slice(0, width));
    }
  }
  out.push(sep);
  out.push(center(`ANCHO ${params.paperWidthMm}MM · MESA NORTE`));

  const previewText = out.join('\n');

  // Comandos ESC/POS reales: ESC @ (init) + texto ASCII limpio + LF LF LF + GS V 66 0 (cut)
  const cleanAscii = previewText
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n]/g, '?');
  const bytes: number[] = [0x1b, 0x40]; // ESC @
  for (let i = 0; i < cleanAscii.length; i += 1) {
    bytes.push(cleanAscii.charCodeAt(i) & 0xff);
  }
  bytes.push(0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00); // LF LF LF + GS V B 0

  const b64Chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let escposBase64 = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    const triplet = (b0 << 16) | ((b1 ?? 0) << 8) | (b2 ?? 0);
    escposBase64 += b64Chars[(triplet >> 18) & 0x3f];
    escposBase64 += b64Chars[(triplet >> 12) & 0x3f];
    escposBase64 += b1 !== undefined ? b64Chars[(triplet >> 6) & 0x3f] : '=';
    escposBase64 += b2 !== undefined ? b64Chars[triplet & 0x3f] : '=';
  }

  return { previewText, escposBase64 };
}
