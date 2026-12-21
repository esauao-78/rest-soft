'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatMxn, type BankReconciliationOverviewResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const SAMPLE_CSV = `Fecha,Descripcion,Referencia,Tercero,Importe
2026-12-20,Liquidacion terminal POS,LIQ-1001,CLIP,970.00`;

export function BankReconciliationTab({ onNotice, onError }: Props) {
  const [data, setData] = useState<BankReconciliationOverviewResponse | null>(null);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getBankReconciliationOverview('default');
      setData(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cargar bancos.');
    }
  }, [onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) return null;

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Pendientes</p>
          <p className="text-lg font-extrabold text-amber-700">{data.pendingCount}</p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Conciliados</p>
          <p className="text-lg font-extrabold text-emerald-700">{data.reconciledCount}</p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Revisión ambigua</p>
          <p className="text-lg font-extrabold text-red-700">{data.ambiguousCount}</p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Residual cuenta puente</p>
          <p className="text-lg font-extrabold text-[#103D40]">
            {formatMxn(data.totalBridgeResidualCents)}
          </p>
        </div>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const res = await apiClient.importBankCsv({
              bankAccountId: 'default',
              fileName: 'estado-cuenta.csv',
              csvText,
            });
            onNotice(
              `Importadas: ${res.batch.importedCount} · Duplicadas omitidas: ${res.batch.duplicatesSkippedCount}`,
            );
            await refresh();
          } catch (err) {
            onError(err instanceof Error ? err.message : 'No se pudo importar CSV.');
          } finally {
            setBusy(false);
          }
        }}
        className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
      >
        <h3 className="text-sm font-bold text-[#103D40]">
          Importar estado de cuenta CSV (idempotente, sin duplicar)
        </h3>
        <textarea
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          rows={3}
          className="w-full rounded-lg border border-[#DFE5E8] p-2 font-mono text-[11px]"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-[#103D40] px-4 py-2 font-bold text-white"
        >
          Importar CSV bancario
        </button>
      </form>

      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 overflow-x-auto">
        <h3 className="mb-2 text-sm font-bold text-[#103D40]">
          Movimientos bancarios ({data.lines.length})
        </h3>
        <table className="w-full text-[11px]">
          <thead>
            <tr className="border-b border-[#DFE5E8] text-left text-[#48606A]">
              <th className="py-1 pr-2">Fecha</th>
              <th className="py-1 pr-2">Descripción</th>
              <th className="py-1 pr-2">Tercero</th>
              <th className="py-1 pr-2 text-right">Importe</th>
              <th className="py-1 pr-2">Estado</th>
              <th className="py-1 text-right">Puente</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F2F4]">
            {data.lines.map((l) => (
              <tr key={l.id}>
                <td className="py-1.5 pr-2 whitespace-nowrap">{formatDateMx(l.txDate)}</td>
                <td className="py-1.5 pr-2">{l.description}</td>
                <td className="py-1.5 pr-2">{l.thirdParty}</td>
                <td className="py-1.5 pr-2 text-right font-mono">{formatMxn(l.amountCents)}</td>
                <td className="py-1.5 pr-2 font-semibold">{l.status}</td>
                <td className="py-1.5 text-right font-mono">{formatMxn(l.bridgeResidualCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
