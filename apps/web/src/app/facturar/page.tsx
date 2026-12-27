'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  formatMxn,
  type InvoiceFileFormat,
  type PublicInvoiceTicket,
} from '@mesa-norte/contracts';
import { EMPTY_RECEIVER, ReceiverFields } from '@/components/invoicing/ReceiverFields';
import { BUTTON, Field, INPUT, Notice } from '@/components/suite/kit';
import { downloadInvoiceFile, invoicingApi } from '@/lib/invoicing-api';

/** El cliente factura su consumo con el código impreso en el ticket */
export default function FacturarPage() {
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState<PublicInvoiceTicket | null>(null);
  const [receiver, setReceiver] = useState(EMPTY_RECEIVER);
  const [email, setEmail] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };
  const lookup = (value: string) =>
    run(async () => {
      setTicket(null);
      setDone(null);
      setTicket(await invoicingApi.ticket(value));
    });

  useEffect(() => {
    const printed = new URLSearchParams(window.location.search).get('ticket')?.trim();
    if (!printed) return;
    setCode(printed);
    void lookup(printed);
    // Solo al abrir el enlace del ticket
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const issue = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { uuid, emailSent } = await invoicingApi.issuePublic(code, receiver, email);
      setDone(
        uuid
          ? `Factura lista.${emailSent ? ` La enviamos a ${email}.` : ''}`
          : 'Tu factura se está confirmando. Vuelve en unos minutos con este mismo código.',
      );
      setTicket(await invoicingApi.ticket(code));
    });
  };
  const download = (format: InvoiceFileFormat) =>
    void run(async () =>
      downloadInvoiceFile(await invoicingApi.filePublic(code, receiver.rfc, format)),
    );

  return (
    <div className="min-h-screen bg-[#F6F7F9] px-4 py-6 text-[#162A32] sm:py-10">
      <main className="mx-auto max-w-xl space-y-4">
        <h1 className="text-xl font-bold">Factura tu consumo</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookup(code);
          }}
          className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
        >
          <Field label="Código del ticket" hint="Está al final de tu ticket y empieza con TKT.">
            <input
              required
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={60}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                setTicket(null);
                setDone(null);
              }}
              className={INPUT}
            />
          </Field>
          <button type="submit" disabled={busy} className={`${BUTTON.dark} w-full`}>
            Buscar ticket
          </button>
        </form>

        {done && <Notice kind="ok">{done}</Notice>}
        {ticket && (
          <section
            aria-label="Tu consumo"
            className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words font-bold">{ticket.issuerName || ticket.branchName}</p>
                <p className="text-sm text-[#48606A]">
                  {ticket.branchName} · Cuenta {ticket.folio}
                </p>
              </div>
              {ticket.totalCents > 0 && (
                <p className="shrink-0 text-lg font-bold tabular-nums">
                  {formatMxn(ticket.totalCents)}
                </p>
              )}
            </div>
            {ticket.test && (
              <Notice kind="warn">Modo de prueba: esta factura no vale ante el SAT.</Notice>
            )}
            {ticket.message && !done && (
              <Notice kind={ticket.state === 'facturado' ? 'ok' : 'warn'}>{ticket.message}</Notice>
            )}
            {ticket.state === 'disponible' && (
              <form onSubmit={issue} className="space-y-4">
                <ReceiverFields
                  value={receiver}
                  onChange={setReceiver}
                  email={email}
                  onEmail={setEmail}
                />
                <button type="submit" disabled={busy} className={`${BUTTON.primary} w-full`}>
                  {busy ? 'Emitiendo…' : 'Emitir factura'}
                </button>
              </form>
            )}
            {ticket.state === 'facturado' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  download('pdf');
                }}
                className="space-y-3"
              >
                <Field label="RFC de la factura">
                  <input
                    required
                    autoComplete="off"
                    autoCapitalize="characters"
                    maxLength={13}
                    value={receiver.rfc}
                    onChange={(e) =>
                      setReceiver({ ...receiver, rfc: e.target.value.toUpperCase().trim() })
                    }
                    className={INPUT}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <button type="submit" disabled={busy} className={BUTTON.primary}>
                    Descargar PDF
                  </button>
                  <button
                    type="button"
                    disabled={busy || !receiver.rfc}
                    onClick={() => download('xml')}
                    className={BUTTON.plain}
                  >
                    Descargar XML
                  </button>
                </div>
              </form>
            )}
          </section>
        )}
        {error && <Notice kind="error">{error}</Notice>}
      </main>
    </div>
  );
}
