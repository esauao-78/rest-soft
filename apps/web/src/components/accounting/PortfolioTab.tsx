'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatMxn, type PortfolioOverviewResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { DateInputMx, formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function PortfolioTab({ onNotice, onError }: Props) {
  const [data, setData] = useState<PortfolioOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const [direction, setDirection] = useState<'cxc' | 'cxp'>('cxc');
  const [name, setName] = useState('');
  const [reference, setReference] = useState('');
  const [amountMxn, setAmountMxn] = useState('');
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().slice(0, 10));

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getPortfolioOverview();
      setData(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cargar la cartera.');
    }
  }, [onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!data) return null;

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Por cobrar (CxC)</p>
          <p className="text-lg font-extrabold text-[#103D40]">
            {formatMxn(data.totalReceivableCents)}
          </p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Por pagar (CxP)</p>
          <p className="text-lg font-extrabold text-[#BD400D]">
            {formatMxn(data.totalPayableCents)}
          </p>
        </div>
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
          <p className="text-[10px] uppercase text-[#48606A]">Pagos no aplicados</p>
          <p className="text-lg font-extrabold text-amber-700">
            {formatMxn(data.totalUnappliedCents)}
          </p>
        </div>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await apiClient.createPortfolioDocument({
              direction,
              counterpartyName: name.trim() || 'Cliente / Proveedor',
              reference: reference.trim(),
              issueDate: '2026-12-20',
              dueDate,
              originalAmountCents: Math.round((Number.parseFloat(amountMxn) || 0) * 100),
            });
            onNotice(`Documento ${reference} agregado a cartera.`);
            setName('');
            await refresh();
          } catch (err) {
            onError(err instanceof Error ? err.message : 'No se pudo crear documento.');
          } finally {
            setBusy(false);
          }
        }}
        className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2"
      >
        <h3 className="text-sm font-bold text-[#103D40]">Registrar documento de cartera</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as 'cxc' | 'cxp')}
            className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
          >
            <option value="cxc">Por cobrar (CxC)</option>
            <option value="cxp">Por pagar (CxP)</option>
          </select>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="Cliente / Proveedor"
            className="h-9 rounded-lg border border-[#DFE5E8] px-2.5"
          />
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            required
            placeholder="Referencia"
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
          <DateInputMx value={dueDate} onChange={setDueDate} />
        </div>
        <button type="submit" disabled={busy} className="rounded-lg bg-[#103D40] px-4 py-2 font-bold text-white">
          + Agregar a cartera
        </button>
      </form>

      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 overflow-x-auto">
        <h3 className="mb-2 text-sm font-bold text-[#103D40]">Documentos ({data.documents.length})</h3>
        <table className="w-full text-[11px]">
          <thead>
            <tr className="border-b border-[#DFE5E8] text-left text-[#48606A]">
              <th className="py-1 pr-2">Tipo</th>
              <th className="py-1 pr-2">Tercero</th>
              <th className="py-1 pr-2">Ref.</th>
              <th className="py-1 pr-2">Vence</th>
              <th className="py-1 pr-2 text-right">Original</th>
              <th className="py-1 pr-2 text-right">Saldo</th>
              <th className="py-1">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F2F4]">
            {data.documents.map((d) => (
              <tr key={d.id}>
                <td className="py-1.5 pr-2 uppercase font-bold">{d.direction}</td>
                <td className="py-1.5 pr-2">{d.counterpartyName}</td>
                <td className="py-1.5 pr-2 font-mono">{d.reference}</td>
                <td className="py-1.5 pr-2 whitespace-nowrap">{formatDateMx(d.dueDate)}</td>
                <td className="py-1.5 pr-2 text-right font-mono">{formatMxn(d.originalAmountCents)}</td>
                <td className="py-1.5 pr-2 text-right font-mono font-bold">{formatMxn(d.balanceCents)}</td>
                <td className="py-1.5">{d.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
