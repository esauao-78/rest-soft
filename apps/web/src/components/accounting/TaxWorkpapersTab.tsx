'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatMxn, type TaxObligationsOverviewResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  entityRfc: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function TaxWorkpapersTab({ entityRfc, onNotice, onError }: Props) {
  const [data, setData] = useState<TaxObligationsOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const [stateCode, setStateCode] = useState('SIN');
  const [isnPct, setIsnPct] = useState('3');
  const [sourceRef, setSourceRef] = useState('LIF / LIVA / Ley Hacienda Estatal 2026');
  const [periodLabel, setPeriodLabel] = useState(() => new Date().toISOString().slice(0, 7));

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getTaxObligationsOverview(entityRfc);
      setData(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron cargar obligaciones fiscales.');
    }
  }, [entityRfc, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) return null;

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await apiClient.saveTaxRule({
                entityRfc,
                regimenFiscal: '601',
                stateCode,
                ivaRateDecimal: 0.16,
                isnRateDecimal: (Number.parseFloat(isnPct) || 0) / 100,
                validFrom: '2026-01-01',
                sourceRef,
              });
              onNotice(`Regla fiscal vigente guardada para ${entityRfc} (${stateCode}).`);
              await refresh();
            } catch (err) {
              onError(err instanceof Error ? err.message : 'No se pudo guardar regla.');
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
        >
          <h3 className="text-sm font-bold text-[#103D40]">Regla fiscal vigente ({entityRfc})</h3>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              placeholder="Entidad (SIN)"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
            />
            <input
              type="number"
              step="0.1"
              value={isnPct}
              onChange={(e) => setIsnPct(e.target.value)}
              placeholder="% ISN estatal"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
            />
            <input
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
              placeholder="Fuente normativa"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 col-span-2"
            />
          </div>
          <button type="submit" disabled={busy} className="rounded-lg bg-[#103D40] px-4 py-2 font-bold text-white">
            Guardar regla vigente
          </button>
        </form>

        <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-[#103D40]">Calendario de obligaciones</h3>
          {data.upcomingCalendar.map((c) => (
            <div key={c.obligation} className="flex justify-between border-b border-[#F0F2F4] py-1">
              <span>{c.obligation}</span>
              <span className="font-mono">{formatDateMx(c.dueDate)}</span>
            </div>
          ))}
          <div className="flex gap-2 pt-2">
            <input
              value={periodLabel}
              onChange={(e) => setPeriodLabel(e.target.value)}
              placeholder="AAAA-MM"
              className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5"
            />
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await apiClient.generateTaxWorkpaper({
                    entityRfc,
                    periodLabel,
                    ivaTransferredChargedCents: 16000,
                    ivaCreditablePaidCents: 0,
                  });
                  onNotice(`Papel de trabajo ${periodLabel}: ${res.workpaper.status}.`);
                  await refresh();
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Error al generar papel.');
                } finally {
                  setBusy(false);
                }
              }}
              className="h-9 rounded-lg bg-[#BD400D] px-3 font-bold text-white"
            >
              Generar papel
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
        <h3 className="text-sm font-bold text-[#103D40]">Papeles de trabajo ({data.workpapers.length})</h3>
        {data.workpapers.map((w) => (
          <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F0F2F4] pt-2">
            <div>
              <strong>{w.periodLabel}</strong> · {w.status} · IVA neto:{' '}
              <span className="font-mono">{formatMxn(w.ivaNetPayableCents)}</span> · Fuente: {w.ruleSource}
            </div>
            {w.status === 'borrador' && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await apiClient.approveTaxWorkpaper(w.id);
                    onNotice(`Papel ${w.periodLabel} aprobado por contador.`);
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-900"
              >
                Aprobar
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
