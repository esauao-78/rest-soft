'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMxn,
  type AccountingJournalsOverviewResponse,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { DateInputMx, formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  entityId: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function JournalEntriesTab({ entityId, onNotice, onError }: Props) {
  const [data, setData] = useState<AccountingJournalsOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [hideReversed, setHideReversed] = useState(false);

  // Simulador de evento contable
  const [eventKind, setEventKind] = useState('venta_cobrada');
  const [originRef, setOriginRef] = useState('TICKET-1001');
  const [amountMxn, setAmountMxn] = useState('1160');
  const [tipMxn, setTipMxn] = useState('0');
  const [eventDate, setEventDate] = useState('2026-12-20');

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getAccountingJournals(entityId);
      setData(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron cargar las pólizas.');
    }
  }, [entityId, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) return null;

  return (
    <div className="space-y-5 text-xs">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const res = await apiClient.processAccountingEvent({
              entityId,
              event: eventKind,
              eventDate,
              originRef: originRef.trim(),
              amountCents: Math.round((Number.parseFloat(amountMxn) || 0) * 100),
              tipCents: Math.round((Number.parseFloat(tipMxn) || 0) * 100),
              ivaRateDecimal: 0.16,
            });
            if (res.status === 'exception') {
              onError(`Enviado a bandeja de excepciones: ${res.exception?.reason}`);
            } else if (res.status === 'deduplicated') {
              onNotice(`Evento idempotente: póliza ${res.entry?.folio} ya existía (no duplicada).`);
            } else {
              onNotice(`Póliza ${res.entry?.folio} contabilizada automáticamente.`);
            }
            await refresh();
          } catch (err) {
            onError(err instanceof Error ? err.message : 'Error al procesar evento.');
          } finally {
            setBusy(false);
          }
        }}
        className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-3"
      >
        <h2 className="text-sm font-bold text-[#103D40]">
          Simulador de reglas automáticas (IVA 16% · idempotente)
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
          <select
            value={eventKind}
            onChange={(e) => setEventKind(e.target.value)}
            className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 sm:col-span-2"
          >
            <option value="venta_cobrada">Venta cobrada (IVA 16%)</option>
            <option value="salida_insumos">Salida de insumos (Costo)</option>
            <option value="compra_credito">Compra a crédito</option>
            <option value="transferencia_interna">Transferencia interna</option>
            <option value="evento_sin_regla">Evento sin regla (Excepción)</option>
          </select>
          <input
            value={originRef}
            onChange={(e) => setOriginRef(e.target.value)}
            required
            placeholder="Ref. origen"
            className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
          />
          <input
            type="number"
            step="0.01"
            value={amountMxn}
            onChange={(e) => setAmountMxn(e.target.value)}
            placeholder="Monto $"
            className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
          />
          <input
            type="number"
            step="0.01"
            value={tipMxn}
            onChange={(e) => setTipMxn(e.target.value)}
            placeholder="Propina $"
            className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
          />
          <DateInputMx
            value={eventDate}
            onChange={setEventDate}
            title="Fecha del evento (DD/MM/AAAA)"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-[#BD400D] px-4 py-2 font-bold text-white"
        >
          Ejecutar regla contable
        </button>
      </form>

      <div className="space-y-2.5">
        {(() => {
          const reversedCount = data.entries.filter((e) => e.status === 'revertido').length;
          const visibleEntries = hideReversed
            ? data.entries.filter((e) => e.status !== 'revertido')
            : data.entries;
          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#103D40]">
                  Pólizas ({visibleEntries.length}
                  {hideReversed && reversedCount > 0 ? ` de ${data.entries.length}` : ''})
                </h3>
                {reversedCount > 0 && (
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#DFE5E8] bg-white px-2.5 py-1 text-[11px] font-medium text-[#103D40]">
                    <input
                      type="checkbox"
                      checked={hideReversed}
                      onChange={(e) => setHideReversed(e.target.checked)}
                      className="rounded border-[#DFE5E8]"
                    />
                    Ocultar revertidas ({reversedCount})
                  </label>
                )}
              </div>
              {visibleEntries.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#DFE5E8] bg-white p-4 text-[#48606A]">
                  {data.entries.length === 0
                    ? 'Aún no hay pólizas registradas. Ejecuta el simulador de arriba para generar una póliza automática.'
                    : 'No hay pólizas visibles con el filtro actual.'}
                </p>
              ) : (
                visibleEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-[#103D40]">{entry.folio}</span> ·{' '}
                        <span className="font-semibold">{entry.concept}</span>
                        <p className="text-[11px] text-[#48606A]">
                          {formatDateMx(entry.entryDate)} · {entry.type} · Estado: <strong>{entry.status}</strong>
                          {entry.cfdiUuid ? ` · UUID ${entry.cfdiUuid}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#103D40]">
                          {formatMxn(entry.totalDebitCents)}
                        </span>
                        {entry.status === 'borrador' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await apiClient.deleteDraftJournalEntry(entry.id);
                                onNotice(`Borrador ${entry.folio} eliminado.`);
                                await refresh();
                              } catch (err) {
                                onError(err instanceof Error ? err.message : 'No se pudo eliminar el borrador.');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-800 hover:bg-red-100"
                          >
                            Eliminar
                          </button>
                        )}
                        {entry.status === 'contabilizado' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await apiClient.reverseJournalEntry(entry.id, 'Corrección auditada');
                                onNotice(`Póliza ${entry.folio} revertida con contrapartida vinculada.`);
                                await refresh();
                              } catch (err) {
                                onError(err instanceof Error ? err.message : 'No se pudo revertir.');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-800 hover:bg-red-100"
                          >
                            Revertir
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="overflow-x-auto border-t border-[#F0F2F4] pt-2">
                      <table className="w-full text-[11px]">
                        <tbody className="divide-y divide-[#F6F7F9]">
                          {entry.lines.map((l) => (
                            <tr key={l.id}>
                              <td className="py-1 pr-2 font-mono">{l.accountCode}</td>
                              <td className="py-1 pr-2">{l.accountName}</td>
                              <td className="py-1 pr-2 text-right font-mono">
                                {l.debitCents > 0 ? formatMxn(l.debitCents) : '—'}
                              </td>
                              <td className="py-1 text-right font-mono">
                                {l.creditCents > 0 ? formatMxn(l.creditCents) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))
              )}
            </>
          );
        })()}
      </div>

      {data.exceptions.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <h3 className="font-bold text-amber-950">
            Bandeja de excepciones de reglas ({data.exceptions.length})
          </h3>
          {data.exceptions.map((ex) => (
            <p key={ex.id} className="text-[11px] text-amber-900">
              <strong>{ex.operation}</strong> ({ex.originRef}): {ex.reason}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
