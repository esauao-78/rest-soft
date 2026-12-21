'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMxn,
  type FiscalCycleOverviewResponse,
  type GlobalPreviewV3Response,
} from '@mesa-norte/contracts';
import { AlertTriangle, CheckCircle2, Layers, RefreshCw } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { DateInputMx, formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  branchId: string;
}

export function FiscalCyclePanel({ branchId }: Props) {
  const [data, setData] = useState<FiscalCycleOverviewResponse | null>(null);
  const [globalPreview, setGlobalPreview] = useState<GlobalPreviewV3Response | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Recarga y conciliación de timbres
  const [topUpQty, setTopUpQty] = useState('10');
  const [providerBalance, setProviderBalance] = useState('');

  // Complemento de pago PPD
  const [pcOriginRef, setPcOriginRef] = useState('FAC-PPD-1001');
  const [pcTotalMxn, setPcTotalMxn] = useState('1000');
  const [pcPaidMxn, setPcPaidMxn] = useState('600');
  const [pcDate, setPcDate] = useState('2026-12-20');

  // Nota de crédito
  const [ncRfc, setNcRfc] = useState('XAXX010101000');
  const [ncAmountMxn, setNcAmountMxn] = useState('250');
  const [ncReason, setNcReason] = useState('Bonificación comercial');
  const [ncRefundMoney, setNcRefundMoney] = useState(false);
  const [ncReverseAcc, setNcReverseAcc] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [ov, gp] = await Promise.all([
        apiClient.getFiscalCycleOverview(branchId),
        apiClient.getFiscalGlobalPreviewV3(branchId, '01', '2026-12'),
      ]);
      setData(ov);
      setGlobalPreview(gp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el ciclo fiscal.');
    }
  }, [branchId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) {
    return (
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-xs text-[#48606A]">
        Cargando ciclo fiscal y libro de timbres...
      </div>
    );
  }

  const pool = data.stampPool;

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[11px] text-amber-950">
        <span>{data.sandboxNotice}</span>
        <button
          type="button"
          onClick={() => void refresh()}
          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-semibold"
        >
          <RefreshCw className="h-3 w-3" /> Actualizar
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-red-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Libro de Timbres */}
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#103D40] inline-flex items-center gap-1.5">
              <Layers className="h-4 w-4" /> Libro de timbres fiscales · RFC {data.entityRfc}
            </h2>
            <p className="text-[11px] text-[#48606A]">
              Folios comerciales separados de series fiscales. Sin cobro en reintentos o rechazos.
            </p>
          </div>
          {data.lowBalanceAlert && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-[10px] font-bold text-amber-900">
              Saldo bajo (umbral {pool.lowBalanceThreshold})
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#DFE5E8] bg-[#F8FAFB] p-3">
            <p className="text-[10px] uppercase text-[#48606A]">Disponibles</p>
            <p className="text-lg font-extrabold text-[#103D40]">{pool.available}</p>
          </div>
          <div className="rounded-lg border border-[#DFE5E8] bg-[#F8FAFB] p-3">
            <p className="text-[10px] uppercase text-[#48606A]">Reservados</p>
            <p className="text-lg font-extrabold text-amber-700">{pool.reserved}</p>
          </div>
          <div className="rounded-lg border border-[#DFE5E8] bg-[#F8FAFB] p-3">
            <p className="text-[10px] uppercase text-[#48606A]">Consumidos</p>
            <p className="text-lg font-extrabold text-emerald-700">{pool.consumed}</p>
          </div>
          <div className="rounded-lg border border-[#DFE5E8] bg-[#F8FAFB] p-3">
            <p className="text-[10px] uppercase text-[#48606A]">Costo / Precio</p>
            <p className="text-sm font-bold text-[#103D40]">
              {formatMxn(pool.providerCostCents)} / {formatMxn(pool.salePriceCents)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              setNotice(null);
              try {
                await apiClient.topUpFiscalStamps({
                  branchId,
                  entityRfc: data.entityRfc,
                  quantity: Number.parseInt(topUpQty, 10) || 1,
                });
                setNotice(`Recarga de ${topUpQty} timbres registrada.`);
                await refresh();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'No se pudo recargar.');
              } finally {
                setBusy(false);
              }
            }}
            className="flex gap-2"
          >
            <input
              type="number"
              min="1"
              value={topUpQty}
              onChange={(e) => setTopUpQty(e.target.value)}
              className="h-9 w-28 rounded-lg border border-[#DFE5E8] px-2.5"
              placeholder="Cantidad"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-9 rounded-lg bg-[#103D40] px-4 font-bold text-white"
            >
              + Recargar timbres
            </button>
          </form>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              setNotice(null);
              try {
                const res = await apiClient.reconcileFiscalStamps({
                  branchId,
                  entityRfc: data.entityRfc,
                  providerReportedBalance: Number.parseInt(providerBalance, 10) || 0,
                });
                setNotice(
                  `Conciliación guardada (${formatDateMx(res.pool.lastReconciledAt?.slice(0, 10) ?? '')}). Diferencia: ${res.diff}.`,
                );
                await refresh();
              } catch (err) {
                setError(err instanceof Error ? err.message : 'No se pudo conciliar.');
              } finally {
                setBusy(false);
              }
            }}
            className="flex gap-2"
          >
            <input
              type="number"
              min="0"
              value={providerBalance}
              onChange={(e) => setProviderBalance(e.target.value)}
              className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5"
              placeholder="Saldo reportado proveedor"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-9 rounded-lg border border-[#103D40] px-3 font-bold text-[#103D40]"
            >
              Conciliar
            </button>
          </form>
        </div>

        {data.stampLedger.length > 0 && (
          <div className="overflow-x-auto border-t border-[#F0F2F4] pt-2">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-[#48606A]">
                  <th className="py-1 pr-2">Fecha</th>
                  <th className="py-1 pr-2">Tipo</th>
                  <th className="py-1 pr-2">Folio com. / Serie</th>
                  <th className="py-1 pr-2 text-right">Disp.</th>
                  <th className="py-1">Notas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F6F7F9]">
                {data.stampLedger.slice(0, 8).map((l) => (
                  <tr key={l.id}>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {formatDateMx(l.createdAt.slice(0, 10))}
                    </td>
                    <td className="py-1 pr-2 font-mono font-semibold">{l.kind}</td>
                    <td className="py-1 pr-2 font-mono">
                      {l.commercialFolio ? `${l.commercialFolio} (${l.fiscalSeries})` : '—'}
                    </td>
                    <td className="py-1 pr-2 text-right font-mono">{l.balanceAvailableAfter}</td>
                    <td className="py-1 text-[#48606A]">{l.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Previsualización Global V3 */}
      {globalPreview && (
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-[#103D40]">
            Previsualización Factura Global ({globalPreview.periodLabel})
          </h3>
          <p className="text-[11px] text-[#48606A]">
            Evaluados: <strong>{globalPreview.totalTicketsEvaluated}</strong> · Elegibles:{' '}
            <strong className="text-emerald-700">{globalPreview.eligibleCount}</strong> · Excluidos:{' '}
            <strong className="text-amber-700">{globalPreview.excludedCount}</strong> · Total elegible:{' '}
            <strong>{formatMxn(globalPreview.totalEligibleCents)}</strong>
          </p>
        </div>
      )}

      {/* Complementos de pago PPD y Notas de crédito */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            setNotice(null);
            try {
              const res = await apiClient.createFiscalPaymentComplement({
                branchId,
                originRef: pcOriginRef.trim(),
                totalOperationCents: Math.round((Number.parseFloat(pcTotalMxn) || 0) * 100),
                paidAmountCents: Math.round((Number.parseFloat(pcPaidMxn) || 0) * 100),
                paymentDate: pcDate,
              });
              setNotice(
                `Complemento #${res.complement.installmentNumber} timbrado (${res.complement.commercialFolio}). Saldo restante: ${formatMxn(res.complement.remainingBalanceCents)}.`,
              );
              await refresh();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'No se pudo emitir el complemento.');
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-[#103D40]">Complemento de pago (PPD)</h3>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={pcOriginRef}
              onChange={(e) => setPcOriginRef(e.target.value)}
              placeholder="Ref. factura origen"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 col-span-2"
            />
            <input
              type="number"
              step="0.01"
              value={pcTotalMxn}
              onChange={(e) => setPcTotalMxn(e.target.value)}
              placeholder="Total operación $"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
            />
            <input
              type="number"
              step="0.01"
              value={pcPaidMxn}
              onChange={(e) => setPcPaidMxn(e.target.value)}
              placeholder="Monto pago $"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
            />
            <div className="col-span-2">
              <DateInputMx value={pcDate} onChange={setPcDate} />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#BD400D] py-2 font-bold text-white"
          >
            Timbrar complemento (Sandbox)
          </button>
          {data.paymentComplements.length > 0 && (
            <div className="space-y-1 border-t border-[#F0F2F4] pt-2 text-[11px]">
              {data.paymentComplements.slice(0, 5).map((c) => (
                <p key={c.id}>
                  <strong>{c.commercialFolio}</strong> · Parc. #{c.installmentNumber} ·{' '}
                  {formatMxn(c.paidAmountCents)} (Resta {formatMxn(c.remainingBalanceCents)}) ·{' '}
                  {formatDateMx(c.paymentDate)}
                </p>
              ))}
            </div>
          )}
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            setNotice(null);
            try {
              const res = await apiClient.createFiscalCreditNote({
                branchId,
                recipientRfc: ncRfc.trim().toUpperCase(),
                amountCents: Math.round((Number.parseFloat(ncAmountMxn) || 0) * 100),
                reason: ncReason.trim(),
                refundMoneyExecuted: ncRefundMoney,
                accountingReversalExecuted: ncReverseAcc,
              });
              setNotice(`Nota de crédito ${res.creditNote.commercialFolio} timbrada en Sandbox.`);
              await refresh();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'No se pudo emitir la nota de crédito.');
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-[#103D40]">Nota de crédito</h3>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={ncRfc}
              onChange={(e) => setNcRfc(e.target.value)}
              placeholder="RFC receptor"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
            />
            <input
              type="number"
              step="0.01"
              value={ncAmountMxn}
              onChange={(e) => setNcAmountMxn(e.target.value)}
              placeholder="Monto $"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
            />
            <input
              value={ncReason}
              onChange={(e) => setNcReason(e.target.value)}
              placeholder="Motivo"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 col-span-2"
            />
          </div>
          <div className="flex flex-wrap gap-3 text-[11px] text-[#48606A]">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={ncRefundMoney}
                onChange={(e) => setNcRefundMoney(e.target.checked)}
              />
              Devolución de dinero ejecutada
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={ncReverseAcc}
                onChange={(e) => setNcReverseAcc(e.target.checked)}
              />
              Reversión contable ejecutada
            </label>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#103D40] py-2 font-bold text-white"
          >
            Emitir nota de crédito (Sandbox)
          </button>
          {data.creditNotes.length > 0 && (
            <div className="space-y-1 border-t border-[#F0F2F4] pt-2 text-[11px]">
              {data.creditNotes.slice(0, 5).map((n) => (
                <p key={n.id}>
                  <strong>{n.commercialFolio}</strong> · {n.recipientRfc} ·{' '}
                  {formatMxn(n.amountCents)} · Dinero: {n.refundMoneyExecuted ? 'Sí' : 'No'} · Cont.:{' '}
                  {n.accountingReversalExecuted ? 'Sí' : 'No'}
                </p>
              ))}
            </div>
          )}
        </form>
      </div>

      {/* Nómina RH 21A-C vinculada */}
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
        <h3 className="text-sm font-bold text-[#103D40]">
          Recibos de nómina RH 21A–C (sin recalcular ISR/IMSS)
        </h3>
        {data.availablePayrollReceipts.length === 0 ? (
          <p className="text-[11px] text-[#48606A]">
            No hay recibos generados aún en RH → Nómina MX. Cuando existan, aquí podrás timbrarlos en Sandbox consumiendo 1 timbre.
          </p>
        ) : (
          <div className="divide-y divide-[#F0F2F4]">
            {data.availablePayrollReceipts.map((r) => (
              <div key={r.receiptId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <strong>{r.employeeName}</strong> · Neto {formatMxn(r.netPayCents)} ·{' '}
                  <span className="text-[#48606A]">{r.status}</span>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    setNotice(null);
                    try {
                      const res = await apiClient.stampFiscalPayrollReceipt({
                        branchId,
                        payrollPeriodId: r.periodId,
                        payrollReceiptId: r.receiptId,
                      });
                      setNotice(
                        `Recibo de ${res.payrollStamp.employeeName} timbrado (${res.payrollStamp.commercialFolio}).`,
                      );
                      await refresh();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'No se pudo timbrar.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="rounded-lg bg-[#103D40] px-3 py-1 text-[10px] font-bold text-white"
                >
                  Timbrar (Sandbox)
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
