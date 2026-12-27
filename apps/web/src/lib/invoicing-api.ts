import type {
  GlobalInvoicePreview,
  GlobalPeriod,
  InvoiceCertificate,
  InvoiceFile,
  InvoiceFileFormat,
  InvoiceIssuer,
  InvoiceMode,
  InvoiceReceiver,
  InvoiceRecord,
  InvoiceableSale,
  InvoicingMode,
  InvoicingOverview,
  PaymentForm,
  PlatformInvoicingSettings,
  PublicInvoiceTicket,
} from '@mesa-norte/contracts';
import { apiFetch } from './api-client';

export interface InvoiceDraft {
  receiver: InvoiceReceiver;
  paymentForm: PaymentForm;
  email: string;
}

const base = (branchId: string, rest = '') =>
  `/branches/${encodeURIComponent(branchId)}/invoicing${rest}`;
const send = <T>(method: 'POST' | 'PUT', url: string, body: object, token?: string | null) =>
  apiFetch<T>(url, { method, body: JSON.stringify(body) }, token);

export const invoicingApi = {
  overview: (branchId: string) => apiFetch<InvoicingOverview>(base(branchId)),
  saveIssuer: (branchId: string, body: InvoiceIssuer & { allBranches: boolean }) =>
    send<InvoiceIssuer>('PUT', base(branchId, '/issuer'), body),
  saveCertificate: (
    branchId: string,
    body: { certificate: string; privateKey: string; password: string },
  ) => send<InvoiceCertificate>('PUT', base(branchId, '/certificate'), body),
  sales: (branchId: string, date: string) =>
    apiFetch<{ sales: InvoiceableSale[] }>(base(branchId, `/sales?date=${date}`)),
  issue: (branchId: string, orderId: string, draft: InvoiceDraft) =>
    send<InvoiceRecord>('POST', base(branchId, '/invoices'), { orderId, ...draft }),
  substitute: (branchId: string, id: string, draft: InvoiceDraft) =>
    send<InvoiceRecord>('POST', base(branchId, `/invoices/${id}/substitute`), draft),
  cancel: (branchId: string, id: string, reason: string) =>
    send<InvoiceRecord>('POST', base(branchId, `/invoices/${id}/cancel`), { reason }),
  refresh: (branchId: string, id: string) =>
    send<InvoiceRecord>('POST', base(branchId, `/invoices/${id}/refresh`), {}),
  email: (branchId: string, id: string, email: string) =>
    send<InvoiceRecord>('POST', base(branchId, `/invoices/${id}/email`), { email }),
  file: (branchId: string, id: string, format: InvoiceFileFormat) =>
    apiFetch<InvoiceFile>(base(branchId, `/invoices/${id}/files/${format}`)),
  previewGlobal: (branchId: string, period: GlobalPeriod, date: string) =>
    apiFetch<GlobalInvoicePreview>(base(branchId, `/global?period=${period}&date=${date}`)),
  issueGlobal: (branchId: string, body: { period: GlobalPeriod; date: string; totalCents: number }) =>
    send<InvoiceRecord>('POST', base(branchId, '/global'), body),

  // Sin sesión: el código del ticket es el permiso
  ticket: (code: string) =>
    send<PublicInvoiceTicket>('POST', '/public/invoicing/ticket', { code }, null),
  issuePublic: (code: string, receiver: InvoiceReceiver, email: string) =>
    send<{ uuid: string | null; emailSent: boolean }>(
      'POST',
      '/public/invoicing/invoices',
      { code, receiver, email },
      null,
    ),
  filePublic: (code: string, rfc: string, format: InvoiceFileFormat) =>
    send<InvoiceFile>('POST', '/public/invoicing/files', { code, rfc, format }, null),

  platform: (token: string) =>
    apiFetch<PlatformInvoicingSettings>('/platform/invoicing', {}, token),
  savePlatform: (
    token: string,
    body: {
      mode: InvoicingMode;
      accounts: Record<InvoiceMode, { user: string; password: string }>;
    },
  ) => send<PlatformInvoicingSettings>('PUT', '/platform/invoicing', body, token),
  testPlatform: (token: string, mode: InvoiceMode) =>
    send<{ ok: true }>('POST', '/platform/invoicing/test', { mode }, token),
  addStamps: (token: string, organizationId: string, amount: number) =>
    send<{ extra: number }>('POST', '/platform/invoicing/stamps', { organizationId, amount }, token),
};

export function downloadInvoiceFile(file: InvoiceFile): void {
  const bytes = Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.contentType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  URL.revokeObjectURL(url);
}

export async function readAsBase64(file: File): Promise<string> {
  let binary = '';
  for (const byte of new Uint8Array(await file.arrayBuffer())) binary += String.fromCharCode(byte);
  return btoa(binary);
}
