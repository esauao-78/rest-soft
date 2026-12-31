'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatMxn, type TrialBalanceResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { todayIso } from '@/lib/suite';
import { DateInputMx } from '@/components/common/DateInputMx';

interface Props {
  entityId: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function TrialBalanceTab({ entityId, onNotice, onError }: Props) {
  const [data, setData] = useState<TrialBalanceResponse | null>(null);
  const [dateFrom, setDateFrom] = useState(() => `${todayIso().slice(0, 4)}-01-01`);
  const [dateTo, setDateTo] = useState(() => todayIso());

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getTrialBalance({
        entityId,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
      setData(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo calcular la balanza.');
    }
  }, [entityId, dateFrom, dateTo, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) return null;

  const t = data.totals;

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase text-[#48606A]">Desde</p>
            <DateInputMx value={dateFrom} onChange={setDateFrom} className="w-40" />
          </div>
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase text-[#48606A]">Hasta</p>
            <DateInputMx value={dateTo} onChange={setDateTo} className="w-40" />
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="h-9 rounded-lg bg-[#103D40] px-4 font-bold text-white"
          >
            Filtrar
          </button>
        </div>

        <button
          type="button"
          onClick={async () => {
            try {
              const res = await apiClient.exportTrialBalanceCsv({
                entityId,
                dateFrom: dateFrom || undefined,
                dateTo: dateTo || undefined,
              });
              const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = res.fileName;
              a.click();
              URL.revokeObjectURL(url);
              onNotice(`Balanza exportada: ${res.fileName}`);
            } catch (err) {
              onError(err instanceof Error ? err.message : 'No se pudo exportar CSV.');
            }
          }}
          className="h-9 rounded-lg border border-[#103D40] px-3 font-bold text-[#103D40]"
        >
          Exportar CSV
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Apertura (D = A)</p>
          <p className={`text-sm font-bold ${t.isOpeningBalanced ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatMxn(t.openingDebitCents)}
          </p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Movimientos (D = A)</p>
          <p className={`text-sm font-bold ${t.isMovementsBalanced ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatMxn(t.periodDebitCents)}
          </p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Saldo final (D = A)</p>
          <p className={`text-sm font-bold ${t.isEndingBalanced ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatMxn(t.endingDebitCents)}
          </p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Borradores / Anomalías</p>
          <p className="text-sm font-bold text-[#103D40]">
            {t.draftsExcludedCount} / {t.anomaliesCount}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#DFE5E8] bg-white p-4">
        <h3 className="mb-2 text-sm font-bold text-[#103D40]">
          Balanza de comprobación multinivel · {data.entityRfc}
        </h3>
        <table className="w-full text-[11px]">
          <thead>
            <tr className="border-b border-[#DFE5E8] text-left text-[#48606A]">
              <th className="py-1.5 pr-2">Código</th>
              <th className="py-1.5 pr-2">Cuenta</th>
              <th className="py-1.5 pr-2 text-right">Inicial</th>
              <th className="py-1.5 pr-2 text-right">Cargos</th>
              <th className="py-1.5 pr-2 text-right">Abonos</th>
              <th className="py-1.5 text-right">Saldo final</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F2F4]">
            {data.rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-4 text-center text-[#48606A]">
                  Sin movimientos ni saldos iniciales registrados para este periodo.
                </td>
              </tr>
            ) : (
              data.rows.map((r) => (
                <tr
                  key={r.accountCode}
                  className={r.isPostable ? '' : 'bg-[#F8FAFB] font-bold text-[#103D40]'}
                >
                  <td className="py-1.5 pr-2 font-mono">{r.accountCode}</td>
                  <td className="py-1.5 pr-2" style={{ paddingLeft: `${(r.level - 1) * 12}px` }}>
                    {r.accountName}
                    {r.anomalyInvertedNature && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                        Naturaleza invertida
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono">{formatMxn(r.openingNetCents)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono">{formatMxn(r.periodDebitCents)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono">{formatMxn(r.periodCreditCents)}</td>
                  <td className="py-1.5 text-right font-mono">{formatMxn(r.endingNetCents)}</td>
                </tr>
              ))
            )}
          </tbody>
          {data.rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-[#103D40] font-bold text-[#103D40]">
                <td colSpan={2} className="py-2 pr-2">
                  Totales globales (solo subcuentas afectables, sin duplicar padres)
                </td>
                <td className="py-2 pr-2 text-right font-mono">{formatMxn(t.openingDebitCents)}</td>
                <td className="py-2 pr-2 text-right font-mono">{formatMxn(t.periodDebitCents)}</td>
                <td className="py-2 pr-2 text-right font-mono">{formatMxn(t.periodCreditCents)}</td>
                <td className="py-2 text-right font-mono">{formatMxn(t.endingDebitCents)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
