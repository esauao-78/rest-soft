'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import {
  formatMxn,
  type AccountNature,
  type AccountType,
  type AccountingOverviewResponse,
  type OpeningBalanceValidationResult,
} from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId, getStoredToken } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';
import { JournalEntriesTab } from '@/components/accounting/JournalEntriesTab';
import { AccountingBooksTab } from '@/components/accounting/AccountingBooksTab';
import { TrialBalanceTab } from '@/components/accounting/TrialBalanceTab';
import { FinancialStatementsTab } from '@/components/accounting/FinancialStatementsTab';
import { BankReconciliationTab } from '@/components/accounting/BankReconciliationTab';
import { TaxWorkpapersTab } from '@/components/accounting/TaxWorkpapersTab';
import { PortfolioTab } from '@/components/accounting/PortfolioTab';
import { AccountingSuiteTab } from '@/components/accounting/AccountingSuiteTab';
import { DateInputMx, formatDateMx } from '@/components/common/DateInputMx';

const SAMPLE_OPENING_CSV = `codigo,cargo,abono,rfc,auxiliar
102.01,60000,0,,Banco inicial
115.01,40000,0,,Inventario inicial
301.01,0,100000,,Capital social`;

export default function ContabilidadPage() {
  const [overview, setOverview] = useState<AccountingOverviewResponse | null>(null);
  const [activeTab, setActiveTab] = useState<'catalogo' | 'polizas' | 'libros' | 'balanza' | 'estados' | 'bancos' | 'cartera' | 'impuestos' | 'suite' | 'apertura' | 'periodos'>('catalogo');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Nueva cuenta
  const [acctCode, setAcctCode] = useState('');
  const [acctName, setAcctName] = useState('');
  const [acctType, setAcctType] = useState<AccountType>('gasto');
  const [acctNature, setAcctNature] = useState<AccountNature>('deudora');
  const [acctSat, setAcctSat] = useState('');

  // Apertura CSV
  const [cutoffDate, setCutoffDate] = useState(() => `${new Date().toISOString().slice(0, 8)}01`);
  const [csvText, setCsvText] = useState(SAMPLE_OPENING_CSV);
  const [preview, setPreview] = useState<OpeningBalanceValidationResult | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const res = await apiClient.getAccountingOverview();
      setOverview(res);
    } catch (err) {
      setOverview(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Activa contabilidad.asistida o contabilidad.integral en /plataforma.',
      );
    }
  }, []);

  useEffect(() => {
    if (!getStoredToken()) return;
    // Primero trae las pólizas de lo que se vendió y gastó; si falla, igual abre lo que ya hay
    const branchId = getStoredBranchId();
    void (branchId ? suiteApi.syncAccounting(branchId).catch(() => null) : Promise.resolve()).then(
      loadAll,
    );
  }, [loadAll]);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex min-h-16 items-center justify-between gap-3 bg-[#103D40] px-4 py-2 text-white">
        <div className="flex items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-semibold hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Mesas</span>
          </Link>
          <div>
            <h1 className="flex items-center gap-2 text-base font-bold">
              <BookOpen className="h-4 w-4 text-amber-300" />
              <span>Contabilidad · Catálogo y Apertura</span>
            </h1>
            {overview && (
              <p className="text-xs text-white/75">
                RFC {overview.entityRfc} · Modalidad: {overview.mode} · Catálogo SAT{' '}
                {overview.satCatalogVersion}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-bold hover:bg-white/25"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Actualizar</span>
        </button>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {overview && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <p className="text-[11px] font-bold text-[#48606A]">Cuentas en catálogo</p>
                <p className="font-mono text-2xl font-black text-[#103D40]">
                  {overview.accounts.length}
                </p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <p className="text-[11px] font-bold text-[#48606A]">Centros de costos</p>
                <p className="font-mono text-2xl font-black text-[#162A32]">
                  {overview.costCenters.length}
                </p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <p className="text-[11px] font-bold text-[#48606A]">Estado apertura</p>
                <p className="mt-1 text-sm font-black text-[#103D40]">
                  {overview.openingCoverageVerified
                    ? `Verificada (${formatDateMx(overview.openingCutoffDate)})`
                    : 'Pendiente'}
                </p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <p className="text-[11px] font-bold text-[#48606A]">Estados completos</p>
                <p className="mt-1 text-sm font-bold">
                  {overview.canPublishFullStatements ? (
                    <span className="text-emerald-700">Habilitados</span>
                  ) : (
                    <span className="text-amber-700">Bloqueados hasta apertura</span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'catalogo', label: `Catálogo jerárquico (${overview.accounts.length})` },
                  { id: 'polizas', label: 'Pólizas y Reglas (35)' },
                  { id: 'libros', label: 'Diario y Mayor (36)' },
                  { id: 'balanza', label: 'Balanza (41)' },
                  { id: 'estados', label: 'Estados Financieros (42)' },
                  { id: 'bancos', label: 'Bancos (38)' },
                  { id: 'cartera', label: 'Cartera (39)' },
                  { id: 'impuestos', label: 'Impuestos (43)' },
                  { id: 'suite', label: 'Activos y Suite (40–50)' },
                  { id: 'apertura', label: `Apertura CSV (${overview.openingBalances.length})` },
                  { id: 'periodos', label: `Periodos 2026 (${overview.periods.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`rounded-xl px-4 py-2 text-xs font-bold ${
                    activeTab === t.id
                      ? 'bg-[#103D40] text-white'
                      : 'border border-[#DFE5E8] bg-white text-[#162A32]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {activeTab === 'catalogo' && (
              <div className="grid gap-5 lg:grid-cols-12">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!overview.entityId) return;
                    setBusy(true);
                    setError(null);
                    try {
                      await apiClient.createAccountingAccount({
                        entityId: overview.entityId,
                        code: acctCode,
                        name: acctName,
                        type: acctType,
                        nature: acctNature,
                        satGroupCode: acctSat || undefined,
                      });
                      setAcctCode('');
                      setAcctName('');
                      setAcctSat('');
                      setNotice('Cuenta contable creada.');
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'No se pudo crear la cuenta.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs lg:col-span-4"
                >
                  <h2 className="text-sm font-bold text-[#103D40]">Nueva cuenta contable</h2>
                  <input
                    value={acctCode}
                    onChange={(e) => setAcctCode(e.target.value)}
                    required
                    placeholder="Código (ej. 601.10)"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 font-mono"
                  />
                  <input
                    value={acctName}
                    onChange={(e) => setAcctName(e.target.value)}
                    required
                    placeholder="Nombre de la cuenta"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={acctType}
                      onChange={(e) => setAcctType(e.target.value as AccountType)}
                      className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
                    >
                      <option value="activo">Activo</option>
                      <option value="pasivo">Pasivo</option>
                      <option value="capital">Capital</option>
                      <option value="ingreso">Ingreso</option>
                      <option value="costo">Costo</option>
                      <option value="gasto">Gasto</option>
                    </select>
                    <select
                      value={acctNature}
                      onChange={(e) => setAcctNature(e.target.value as AccountNature)}
                      className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
                    >
                      <option value="deudora">Deudora</option>
                      <option value="acreedora">Acreedora</option>
                    </select>
                  </div>
                  <input
                    value={acctSat}
                    onChange={(e) => setAcctSat(e.target.value)}
                    placeholder="Código agrupador SAT (opcional)"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 font-mono"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-10 w-full rounded-xl bg-[#BD400D] font-bold text-white"
                  >
                    Agregar cuenta
                  </button>
                </form>

                <div className="overflow-x-auto rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-8">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#DFE5E8] text-[10px] uppercase text-[#48606A]">
                      <tr>
                        <th className="py-2 pr-2">Código</th>
                        <th className="py-2 pr-2">Cuenta</th>
                        <th className="py-2 pr-2">Tipo / Nat.</th>
                        <th className="py-2 pr-2">SAT</th>
                        <th className="py-2 pr-2 text-right">Apertura</th>
                        <th className="py-2 text-right">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F2F4]">
                      {overview.accounts.map((a) => (
                        <tr key={a.id}>
                          <td className="py-1.5 pr-2 font-mono font-bold">{a.code}</td>
                          <td className={`py-1.5 pr-2 ${a.level > 1 ? 'pl-4' : 'font-semibold'}`}>
                            {a.name}
                          </td>
                          <td className="py-1.5 pr-2 text-[#48606A]">
                            {a.type} · {a.nature}
                          </td>
                          <td className="py-1.5 pr-2 font-mono text-[11px]">{a.satGroupCode}</td>
                          <td className="py-1.5 pr-2 text-right font-mono">
                            {a.openingDebitCents > 0
                              ? formatMxn(a.openingDebitCents)
                              : a.openingCreditCents > 0
                                ? formatMxn(a.openingCreditCents)
                                : '—'}
                          </td>
                          <td className="py-1.5 text-right">
                            <button
                              type="button"
                              onClick={async () => {
                                await apiClient.toggleAccountingAccount(a.id, !a.active);
                                await loadAll();
                              }}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                a.active
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {a.active ? 'Activa' : 'Inactiva'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'polizas' && overview.entityId && (
              <JournalEntriesTab
                entityId={overview.entityId}
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'libros' && overview.entityId && (
              <AccountingBooksTab
                entityId={overview.entityId}
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'balanza' && overview.entityId && (
              <TrialBalanceTab
                entityId={overview.entityId}
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'estados' && overview.entityId && (
              <FinancialStatementsTab
                entityId={overview.entityId}
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'bancos' && (
              <BankReconciliationTab
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'cartera' && (
              <PortfolioTab
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'impuestos' && (
              <TaxWorkpapersTab
                entityRfc={overview.entityRfc ?? 'XAXX010101000'}
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'suite' && overview.entityId && (
              <AccountingSuiteTab
                entityId={overview.entityId}
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'apertura' && overview.entityId && (
              <div className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#103D40]">
                      Importación de saldos de apertura (CSV)
                    </h2>
                    <p className="text-[#48606A]">
                      Valida cuadre exacto (rechaza hasta $0.01 de diferencia), cuentas inactivas,
                      duplicados, RFC cruzado y periodo cerrado.
                    </p>
                  </div>
                  <DateInputMx
                    value={cutoffDate}
                    onChange={setCutoffDate}
                    title="Fecha de corte (DD/MM/AAAA)"
                    className="w-40"
                  />
                </div>
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  className="w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 font-mono text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const res = await apiClient.validateOpeningBalance({
                          entityId: overview.entityId!,
                          cutoffDate,
                          csvText,
                        });
                        setPreview(res);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Error al validar CSV.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-xl bg-[#103D40] px-4 py-2 font-bold text-white"
                  >
                    Previsualizar y validar
                  </button>
                  <button
                    type="button"
                    disabled={busy || !preview?.valid}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        await apiClient.commitOpeningBalance({
                          entityId: overview.entityId!,
                          cutoffDate,
                          csvText,
                        });
                        setPreview(null);
                        setNotice('Apertura contable validada y aplicada.');
                        await loadAll();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'No se pudo aplicar apertura.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-xl bg-[#BD400D] px-4 py-2 font-bold text-white disabled:opacity-40"
                  >
                    Confirmar apertura
                  </button>
                </div>

                {preview && (
                  <div
                    className={`rounded-xl border p-3 ${
                      preview.valid
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <p className="font-bold">
                      Cargos: {formatMxn(preview.totalDebitCents)} · Abonos:{' '}
                      {formatMxn(preview.totalCreditCents)} · Diferencia:{' '}
                      {formatMxn(preview.diffCents)}
                    </p>
                    {preview.errors.length > 0 && (
                      <ul className="mt-1 list-disc pl-4">
                        {preview.errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'periodos' && (
              <div className="grid gap-3 sm:grid-cols-3 md:grid-cols-4">
                {overview.periods.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl border border-[#DFE5E8] bg-white p-3.5 text-xs"
                  >
                    <div>
                      <p className="font-mono font-bold text-[#103D40]">{p.label}</p>
                      <p className="text-[11px] text-[#48606A]">{p.status}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiClient.setAccountingPeriodStatus(
                          p.id,
                          p.status === 'abierto' ? 'cerrado' : 'abierto',
                        );
                        await loadAll();
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                        p.status === 'abierto'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {p.status === 'abierto' ? 'Cerrar' : 'Reabrir'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
