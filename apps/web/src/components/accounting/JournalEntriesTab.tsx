'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMxn,
  type AccountingJournalsOverviewResponse,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { matchesText } from '@/lib/suite';
import { formatDateMx } from '@/components/common/DateInputMx';

const STATUS = { borrador: 'Borrador', pendiente: 'Pendiente', aprobado: 'Aprobada', contabilizado: 'Registrada', revertido: 'Revertida' } as const;
const PAGE = 50;

interface Props {
  entityId: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function JournalEntriesTab({ entityId, onNotice, onError }: Props) {
  const [data, setData] = useState<AccountingJournalsOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [hideReversed, setHideReversed] = useState(true);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);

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
      <div className="space-y-2.5">
        {(() => {
          const reversedCount = data.entries.filter((e) => e.status === 'revertido').length;
          // Una reversión y su original se cancelan: se ocultan juntas
          const visibleEntries = data.entries.filter(
            (e) =>
              (!hideReversed || (e.status !== 'revertido' && !e.reversalOfEntryId)) &&
              matchesText(search, e.folio, e.concept, e.cfdiUuid ?? '', formatDateMx(e.entryDate)),
          );
          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#103D40]">
                  Pólizas ({visibleEntries.length}
                  {visibleEntries.length < data.entries.length ? ` de ${data.entries.length}` : ''})
                </h3>
                <input
                  type="search"
                  aria-label="Buscar póliza"
                  placeholder="Buscar por folio, concepto o fecha"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-11 min-w-0 flex-1 basis-56 rounded-lg border border-[#C3CDD2] bg-white px-3 text-sm sm:max-w-sm"
                />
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
                    ? 'Aún no hay pólizas. Se crean solas con tus ventas, compras y gastos.'
                    : 'No hay pólizas visibles con el filtro actual.'}
                </p>
              ) : (
                visibleEntries.slice(0, shown).map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-[#103D40]">{entry.folio}</span> ·{' '}
                        <span className="font-semibold">{entry.concept}</span>
                        <p className="text-[11px] text-[#48606A]">
                          {formatDateMx(entry.entryDate)} · {STATUS[entry.status]}
                          {entry.cfdiUuid ? ` · Factura ${entry.cfdiUuid}` : ''}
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
                                await apiClient.postJournalEntry(entry.id);
                                onNotice(`Póliza ${entry.folio} registrada.`);
                                await refresh();
                              } catch (err) {
                                onError(err instanceof Error ? err.message : 'No se pudo registrar la póliza.');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="min-h-[36px] rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                          >
                            Registrar
                          </button>
                        )}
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
                                onNotice(`Póliza ${entry.folio} revertida.`);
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
              {visibleEntries.length > shown && (
                <button
                  type="button"
                  onClick={() => setShown(shown + PAGE)}
                  className="min-h-[44px] rounded-lg border border-[#C3CDD2] bg-white px-4 text-sm font-semibold"
                >
                  Ver más
                </button>
              )}
            </>
          );
        })()}
      </div>

      {data.exceptions.length > 0 && (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <h3 className="font-bold text-amber-950">
            Operaciones que no se pudieron registrar ({data.exceptions.length})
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
