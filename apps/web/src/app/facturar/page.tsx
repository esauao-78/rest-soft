'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, FileCode2, ReceiptText, Search } from 'lucide-react';
import {
  formatMxn,
  type CfdiInvoiceRecord,
  type CfdiRegimenFiscal,
  type CfdiUso,
  type SelfInvoiceTicketInfo,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';

function SelfInvoiceContent() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get('ticket') ?? '';

  const [ticketToken, setTicketToken] = useState(initialToken);
  const [ticketInfo, setTicketInfo] = useState<SelfInvoiceTicketInfo | null>(null);
  const [issuedInvoice, setIssuedInvoice] = useState<CfdiInvoiceRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [recipientRfc, setRecipientRfc] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientCp, setRecipientCp] = useState('');
  const [recipientRegimen, setRecipientRegimen] = useState<CfdiRegimenFiscal>('612');
  const [usoCfdi, setUsoCfdi] = useState<CfdiUso>('G03');

  const handleLookup = async (tokenToCheck: string) => {
    const clean = tokenToCheck.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    setIssuedInvoice(null);
    try {
      const res = await apiClient.lookupPublicSelfInvoiceTicket(clean);
      setTicketInfo(res.ticket);
    } catch (err) {
      setTicketInfo(null);
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo consultar el ticket.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialToken) {
      void handleLookup(initialToken);
    }
  }, [initialToken]);

  const handleEmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketInfo) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.issuePublicSelfInvoice({
        ticketToken: ticketInfo.ticketToken,
        recipientRfc,
        recipientName,
        recipientPostalCode: recipientCp,
        recipientRegimenFiscal: recipientRegimen,
        usoCfdi,
      });
      setIssuedInvoice(res.invoice);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo timbrar tu factura.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] px-4 py-8 text-[#162A32]">
      <div className="mx-auto max-w-xl space-y-5">
        <div className="rounded-2xl bg-[#103D40] p-5 text-white">
          <div className="flex items-center gap-2.5">
            <ReceiptText className="h-6 w-6" aria-hidden="true" />
            <h1 className="text-lg font-bold">Portal de Autofacturación CFDI 4.0</h1>
          </div>
          <p className="mt-1 text-xs text-white/80">
            Ingresa el código protegido de tu ticket de consumo para generar tu XML y resumen PDF (Entorno de pruebas PAC).
          </p>
        </div>

        <div className="rounded-2xl border border-[#DFE5E8] bg-white p-5 shadow-xs">
          <label
            htmlFor="ticket-token"
            className="block text-xs font-semibold text-[#48606A]"
          >
            Código protegido de ticket
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="ticket-token"
              type="text"
              placeholder="Ej. TKT-0001-ABCDEF123456"
              value={ticketToken}
              onChange={(e) => setTicketToken(e.target.value.toUpperCase())}
              className="min-h-[44px] flex-1 rounded-xl border border-[#DFE5E8] px-3 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleLookup(ticketToken)}
              disabled={loading || !ticketToken.trim()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Buscar</span>
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900"
            >
              {error}
            </div>
          )}

          {ticketInfo && !issuedInvoice && (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl bg-[#F6F7F9] p-3.5 text-xs">
                <div className="flex justify-between font-bold text-[#162A32]">
                  <span>
                    {ticketInfo.issuerName} · {ticketInfo.branchName}
                  </span>
                  <span className="tabular-nums">
                    {formatMxn(ticketInfo.totalCents)} MXN
                  </span>
                </div>
                <div className="mt-1 text-[#48606A]">
                  Folio: {ticketInfo.orderFolio} · Subtotal:{' '}
                  {formatMxn(ticketInfo.subtotalCents)} · IVA 16%:{' '}
                  {formatMxn(ticketInfo.ivaCents)}
                </div>
              </div>

              {!ticketInfo.eligible ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950">
                  {ticketInfo.reasonIfIneligible}
                </div>
              ) : (
                <form onSubmit={handleEmit} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#48606A]">
                      RFC *
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="Ej. GODE561231GR8"
                      value={recipientRfc}
                      onChange={(e) => setRecipientRfc(e.target.value.toUpperCase())}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#48606A]">
                      Nombre o Razón Social (como aparece en Constancia SAT) *
                    </label>
                    <input
                      required
                      type="text"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-[#48606A]">
                        Código Postal *
                      </label>
                      <input
                        required
                        type="text"
                        maxLength={5}
                        value={recipientCp}
                        onChange={(e) => setRecipientCp(e.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#48606A]">
                        Uso CFDI
                      </label>
                      <select
                        value={usoCfdi}
                        onChange={(e) => setUsoCfdi(e.target.value as CfdiUso)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                      >
                        <option value="G03">G03 - Gastos en general</option>
                        <option value="S01">S01 - Sin efectos fiscales</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#48606A]">
                      Régimen Fiscal
                    </label>
                    <select
                      value={recipientRegimen}
                      onChange={(e) =>
                        setRecipientRegimen(e.target.value as CfdiRegimenFiscal)
                      }
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                    >
                      <option value="612">612 - Actividades Empresariales y Profesionales</option>
                      <option value="601">601 - General de Ley Personas Morales</option>
                      <option value="626">626 - RESICO</option>
                      <option value="605">605 - Sueldos y Salarios</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                  >
                    Emitir factura CFDI 4.0
                  </button>
                </form>
              )}
            </div>
          )}

          {issuedInvoice && (
            <div className="mt-4 space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4">
              <div className="flex items-center gap-2 text-emerald-900">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                <span className="text-sm font-bold">¡Factura CFDI 4.0 timbrada!</span>
              </div>
              <p className="text-xs text-emerald-950">
                Folio Fiscal (UUID): <code className="font-bold">{issuedInvoice.uuid}</code>
              </p>
              <p className="rounded-lg bg-white p-2.5 text-xs text-[#162A32]">
                {issuedInvoice.pdfSummaryText}
              </p>
              <details className="text-xs">
                <summary className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#103D40]">
                  <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ver XML CFDI 4.0</span>
                </summary>
                <pre className="mt-2 max-h-52 overflow-auto rounded-lg bg-[#162A32] p-3 text-[11px] text-emerald-200">
                  {issuedInvoice.xmlContent}
                </pre>
              </details>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function FacturarPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] text-sm">
          Cargando portal de autofacturación...
        </div>
      }
    >
      <SelfInvoiceContent />
    </Suspense>
  );
}
