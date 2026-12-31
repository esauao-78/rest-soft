'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatMxn, type FinancialStatementsResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { todayIso } from '@/lib/suite';
import { DateInputMx, formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  entityId: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function FinancialStatementsTab({ entityId, onNotice, onError }: Props) {
  const [data, setData] = useState<FinancialStatementsResponse | null>(null);
  const [dateFrom, setDateFrom] = useState(() => `${todayIso().slice(0, 4)}-01-01`);
  const [dateTo, setDateTo] = useState(() => todayIso());
  const [markReviewed, setMarkReviewed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getFinancialStatements({
        entityId,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        markReviewed,
      });
      setData(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron generar los estados financieros.');
    }
  }, [entityId, dateFrom, dateTo, markReviewed, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) return null;

  const { balanceSheet: bs, incomeStatement: is, cashFlow: cf, equityChanges: ec } = data;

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
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#DFE5E8] px-2.5 text-[11px]">
            <input
              type="checkbox"
              checked={markReviewed}
              onChange={(e) => setMarkReviewed(e.target.checked)}
            />
            Marcar revisado
          </label>
          <button
            type="button"
            onClick={() => void refresh()}
            className="h-9 rounded-lg bg-[#103D40] px-4 font-bold text-white"
          >
            Actualizar
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await apiClient.exportFinancialStatementsCsv({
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
                onNotice(`Exportado: ${res.fileName}`);
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Error al exportar CSV.');
              }
            }}
            className="h-9 rounded-lg border border-[#103D40] px-3 font-bold text-[#103D40]"
          >
            Exportar Excel (CSV)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 rounded-lg border border-[#DFE5E8] px-3 font-bold text-[#103D40]"
          >
            Imprimir / PDF
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F8FAFB] px-4 py-2.5 text-[11px]">
        <span>
          RFC <strong>{data.entityRfc}</strong> · Etiqueta:{' '}
          <strong className={data.label === 'revisado' ? 'text-emerald-700' : 'text-amber-700'}>
            {data.label.toUpperCase()}
          </strong>
          {data.reviewedBy && data.reviewedAt
            ? ` (${data.reviewedBy} · ${formatDateMx(data.reviewedAt.slice(0, 10))})`
            : ''}
        </span>
        <span className="text-[#48606A]">{data.coverageNote}</span>
      </div>

      {/* Balance General y Estado de Resultados */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#103D40]">Balance General</h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                bs.isBalanced ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-900'
              }`}
            >
              {bs.isBalanced ? 'Cuadrado (A = P + C)' : 'Descuadrado'}
            </span>
          </div>
          <div className="space-y-1">
            <p className="font-bold text-[#103D40]">Activo</p>
            {bs.assets.map((a) => (
              <div key={a.accountCode} className="flex justify-between">
                <span>
                  <span className="font-mono text-[#48606A]">{a.accountCode}</span> {a.accountName}
                </span>
                <span className="font-mono">{formatMxn(a.amountCents)}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-[#DFE5E8] pt-1 font-bold">
              <span>Total Activo</span>
              <span className="font-mono">{formatMxn(bs.totalAssetsCents)}</span>
            </div>
          </div>
          <div className="space-y-1 pt-2">
            <p className="font-bold text-[#103D40]">Pasivo</p>
            {bs.liabilities.map((l) => (
              <div key={l.accountCode} className="flex justify-between">
                <span>
                  <span className="font-mono text-[#48606A]">{l.accountCode}</span> {l.accountName}
                </span>
                <span className="font-mono">{formatMxn(l.amountCents)}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-[#DFE5E8] pt-1 font-bold">
              <span>Total Pasivo</span>
              <span className="font-mono">{formatMxn(bs.totalLiabilitiesCents)}</span>
            </div>
          </div>
          <div className="space-y-1 pt-2">
            <p className="font-bold text-[#103D40]">Capital</p>
            {bs.equityInitial.map((e) => (
              <div key={e.accountCode} className="flex justify-between">
                <span>
                  <span className="font-mono text-[#48606A]">{e.accountCode}</span> {e.accountName}
                </span>
                <span className="font-mono">{formatMxn(e.amountCents)}</span>
              </div>
            ))}
            <div className="flex justify-between">
              <span>Resultado del periodo</span>
              <span className="font-mono">{formatMxn(bs.currentPeriodResultCents)}</span>
            </div>
            <div className="flex justify-between border-t-2 border-[#103D40] pt-1 font-bold text-[#103D40]">
              <span>Total Pasivo + Capital</span>
              <span className="font-mono">{formatMxn(bs.totalLiabilitiesPlusEquityCents)}</span>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
            <h3 className="text-sm font-bold text-[#103D40]">Estado de Resultados</h3>
            <div className="flex justify-between">
              <span>Ingresos netos</span>
              <span className="font-mono">{formatMxn(is.totalRevenueCents)}</span>
            </div>
            <div className="flex justify-between">
              <span>Costo de ventas</span>
              <span className="font-mono">{formatMxn(-is.totalCostsCents || 0)}</span>
            </div>
            <div className="flex justify-between border-t border-[#DFE5E8] pt-1 font-semibold">
              <span>Utilidad bruta</span>
              <span className="font-mono">{formatMxn(is.grossProfitCents)}</span>
            </div>
            <div className="flex justify-between">
              <span>Gastos de operación</span>
              <span className="font-mono">{formatMxn(-is.totalExpensesCents || 0)}</span>
            </div>
            <div className="flex justify-between border-t-2 border-[#103D40] pt-1 font-bold text-[#103D40]">
              <span>Resultado neto</span>
              <span className="font-mono">{formatMxn(is.netIncomeCents)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
            <h3 className="text-sm font-bold text-[#103D40]">Flujo de Efectivo</h3>
            <div className="flex justify-between">
              <span>Efectivo inicial ({cf.cashAccounts.join(', ') || '101/102'})</span>
              <span className="font-mono">{formatMxn(cf.openingCashCents)}</span>
            </div>
            <div className="flex justify-between">
              <span>Efectivo final</span>
              <span className="font-mono">{formatMxn(cf.endingCashCents)}</span>
            </div>
            <div className="flex justify-between border-t border-[#DFE5E8] pt-1 font-bold text-emerald-700">
              <span>Variación neta de efectivo</span>
              <span className="font-mono">{formatMxn(cf.netCashChangeCents)}</span>
            </div>
            <p className="text-[11px] text-[#48606A]">
              Diferencia flujo vs resultado contable: <strong>{formatMxn(cf.diffResultVsCashCents)}</strong>
            </p>
          </div>

          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
            <h3 className="text-sm font-bold text-[#103D40]">Cambios en Capital</h3>
            <div className="flex justify-between">
              <span>Capital inicial</span>
              <span className="font-mono">{formatMxn(ec.openingEquityCents)}</span>
            </div>
            <div className="flex justify-between">
              <span>+ Resultado del periodo</span>
              <span className="font-mono">{formatMxn(ec.netIncomeCents)}</span>
            </div>
            <div className="flex justify-between border-t border-[#DFE5E8] pt-1 font-bold text-[#103D40]">
              <span>Capital final</span>
              <span className="font-mono">{formatMxn(ec.endingEquityCents)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
