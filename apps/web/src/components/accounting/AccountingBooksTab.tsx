'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { formatMxn, type AccountingBooksResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { formatDateMx } from '@/components/common/DateInputMx';

interface Props {
  entityId: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AccountingBooksTab({ entityId, onNotice, onError }: Props) {
  const [books, setBooks] = useState<AccountingBooksResponse | null>(null);
  const [accountFilter, setAccountFilter] = useState('');
  const [uuidFilter, setUuidFilter] = useState('');
  const [view, setView] = useState<'mayor' | 'diario'>('mayor');

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getAccountingBooks({
        entityId,
        accountCode: accountFilter.trim() || undefined,
        cfdiUuid: uuidFilter.trim() || undefined,
      });
      setBooks(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron cargar los libros.');
    }
  }, [entityId, accountFilter, uuidFilter, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!books) return null;

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setView('mayor')}
            className={`rounded-lg px-3 py-1.5 font-bold ${
              view === 'mayor' ? 'bg-[#103D40] text-white' : 'bg-[#F6F7F9] text-[#162A32]'
            }`}
          >
            Libro Mayor ({books.generalLedger.length})
          </button>
          <button
            type="button"
            onClick={() => setView('diario')}
            className={`rounded-lg px-3 py-1.5 font-bold ${
              view === 'diario' ? 'bg-[#103D40] text-white' : 'bg-[#F6F7F9] text-[#162A32]'
            }`}
          >
            Libro Diario ({books.dailyJournal.length})
          </button>
          <input
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            placeholder="Filtrar cuenta (ej. 101.01)"
            className="h-8 rounded-lg border border-[#DFE5E8] px-2.5 font-mono"
          />
          <input
            value={uuidFilter}
            onChange={(e) => setUuidFilter(e.target.value)}
            placeholder="Filtrar UUID CFDI"
            className="h-8 rounded-lg border border-[#DFE5E8] px-2.5 font-mono"
          />
        </div>
        <button
          type="button"
          onClick={async () => {
            const res = await apiClient.exportAccountingBooksCsv({
              entityId,
              accountCode: accountFilter.trim() || undefined,
            });
            const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = res.fileName;
            a.click();
            URL.revokeObjectURL(url);
            onNotice(`Exportado ${res.fileName} (protegido contra inyección de fórmulas).`);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#BD400D] px-3 py-1.5 font-bold text-white"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Exportar CSV seguro</span>
        </button>
      </div>

      <div
        className={`rounded-xl border p-3 font-semibold ${
          books.reconciliation.isBalanced
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-red-200 bg-red-50 text-red-900'
        }`}
      >
        Conciliación Diario vs Mayor: Cargos {formatMxn(books.reconciliation.dailyDebitTotalCents)} ·
        Abonos {formatMxn(books.reconciliation.dailyCreditTotalCents)} ·{' '}
        {books.reconciliation.isBalanced ? 'CUADRADO' : 'DESCUADRADO'} · Pólizas pendientes excluidas:{' '}
        {books.reconciliation.pendingExcludedCount}
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#DFE5E8] bg-white p-4">
        {view === 'mayor' ? (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#DFE5E8] text-[10px] uppercase text-[#48606A]">
              <tr>
                <th className="py-2 pr-2">Cuenta</th>
                <th className="py-2 pr-2">Nombre</th>
                <th className="py-2 pr-2 text-right">Saldo Inicial</th>
                <th className="py-2 pr-2 text-right">Cargos</th>
                <th className="py-2 pr-2 text-right">Abonos</th>
                <th className="py-2 text-right">Saldo Final</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F2F4]">
              {books.generalLedger
                .filter(
                  (a) =>
                    a.openingBalanceCents !== 0 ||
                    a.periodDebitCents !== 0 ||
                    a.periodCreditCents !== 0,
                )
                .map((a) => (
                  <tr key={a.accountCode}>
                    <td className="py-1.5 pr-2 font-mono font-bold">{a.accountCode}</td>
                    <td className="py-1.5 pr-2">{a.accountName}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">
                      {formatMxn(a.openingBalanceCents)}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono">
                      {formatMxn(a.periodDebitCents)}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono">
                      {formatMxn(a.periodCreditCents)}
                    </td>
                    <td className="py-1.5 text-right font-mono font-bold text-[#103D40]">
                      {formatMxn(a.endingBalanceCents)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#DFE5E8] text-[10px] uppercase text-[#48606A]">
              <tr>
                <th className="py-2 pr-2">Fecha</th>
                <th className="py-2 pr-2">Folio</th>
                <th className="py-2 pr-2">Cuenta</th>
                <th className="py-2 pr-2">Descripción / Origen</th>
                <th className="py-2 pr-2 text-right">Cargo</th>
                <th className="py-2 text-right">Abono</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F2F4]">
              {books.dailyJournal.map((r) => (
                <tr key={r.lineId}>
                  <td className="py-1.5 pr-2 font-mono">{formatDateMx(r.entryDate)}</td>
                  <td className="py-1.5 pr-2 font-mono font-bold">{r.folio}</td>
                  <td className="py-1.5 pr-2 font-mono">
                    {r.accountCode} · {r.accountName}
                  </td>
                  <td className="py-1.5 pr-2">
                    {r.description}
                    {r.originRef ? (
                      <span className="ml-1 text-[10px] text-[#48606A]">({r.originRef})</span>
                    ) : null}
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono">
                    {r.debitCents > 0 ? formatMxn(r.debitCents) : '—'}
                  </td>
                  <td className="py-1.5 text-right font-mono">
                    {r.creditCents > 0 ? formatMxn(r.creditCents) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
