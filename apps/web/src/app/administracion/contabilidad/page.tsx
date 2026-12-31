'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import {
  formatMxn,
  type AccountNature,
  type AccountType,
  type AccountingOverviewResponse,
  type OpeningBalanceValidationResult,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { suiteApi } from '@/lib/suite-api';
import { JournalEntriesTab } from '@/components/accounting/JournalEntriesTab';
import { AccountingBooksTab } from '@/components/accounting/AccountingBooksTab';
import { TrialBalanceTab } from '@/components/accounting/TrialBalanceTab';
import { FinancialStatementsTab } from '@/components/accounting/FinancialStatementsTab';
import { InvoicesTab } from '@/components/accounting/InvoicesTab';
import { TaxWorkpapersTab } from '@/components/accounting/TaxWorkpapersTab';
import { PortfolioTab } from '@/components/accounting/PortfolioTab';
import { AccountingSuiteTab } from '@/components/accounting/AccountingSuiteTab';
import { monthLabel } from '@/components/accounting/months';
import { DateInputMx } from '@/components/common/DateInputMx';
import { AccountingMatchTab } from '@/components/finance/AccountingMatchTab';
import { useBranchSession, useResource, useUrlTab } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  FilterSelect,
  HEADER_LINK,
  Notice,
  SuiteShell,
  Tabs,
} from '@/components/suite/kit';

const SAMPLE_OPENING_CSV = `codigo,cargo,abono,rfc,auxiliar
102.01,60000,0,,Banco inicial
115.01,40000,0,,Inventario inicial
301.01,0,100000,,Capital social`;

const TABS = [
  ['resumen', 'Resumen'],
  ['polizas', 'Pólizas'],
  ['facturas', 'Facturas'],
  ['cartera', 'Por cobrar y pagar'],
  ['estados', 'Estados financieros'],
  ['balanza', 'Balanza'],
  ['libros', 'Diario y mayor'],
  ['impuestos', 'Impuestos'],
  ['suite', 'Equipo y archivos SAT'],
  ['catalogo', 'Catálogo'],
  ['apertura', 'Saldos iniciales'],
  ['periodos', 'Cierre de meses'],
] as const;

export default function ContabilidadPage() {
  const [overview, setOverview] = useState<AccountingOverviewResponse | null>(null);
  const { branchId, label, error: sessionError } = useBranchSession();
  const sync = useResource(branchId, () => suiteApi.syncAccounting(branchId!));
  const [activeTab, setActiveTab] = useUrlTab(
    TABS.map(([key]) => key),
    'resumen',
  );
  const [version, setVersion] = useState(0);
  const [year, setYear] = useState('');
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
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState<OpeningBalanceValidationResult | null>(null);

  const loadAll = useCallback(async () => {
    try {
      setOverview(await apiClient.getAccountingOverview());
      setVersion((v) => v + 1);
    } catch (err) {
      setOverview(null);
      setError(err instanceof Error ? err.message : 'No se pudo abrir Contabilidad.');
    }
  }, []);

  // Primero trae las pólizas de lo que se vendió y gastó; si falla, igual abre lo que ya hay
  const refresh = async () => {
    setError(null);
    await sync.reload();
    await loadAll();
  };
  const synced = !sync.loading && (sync.data !== null || sync.error !== null);
  const available = sync.data?.available !== false;
  const opened = useRef(false);
  useEffect(() => {
    if (!synced || !available || opened.current) return;
    opened.current = true;
    void loadAll();
  }, [synced, available, loadAll]);

  const years = [...new Set((overview?.periods ?? []).map((p) => p.label.slice(0, 4)))].sort().reverse();
  const shownYear = years.includes(year) ? year : (years[0] ?? '');
  /** Guarda, avisa y vuelve a leer; el error se queda a la vista */
  const save = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setNotice(message);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SuiteShell
      title="Contabilidad"
      label={overview ? `${label} · RFC ${overview.entityRfc ?? 'sin capturar'}` : label}
      actions={
        <>
          <Link href="/administracion/finanzas?ver=conciliacion" className={HEADER_LINK}>
            Conciliar bancos
          </Link>
          <button type="button" disabled={sync.loading} onClick={() => void refresh()} className={HEADER_LINK}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {sync.loading ? 'Actualizando…' : 'Actualizar'}
          </button>
        </>
      }
    >
      {(error ?? sessionError) && (
        <Notice kind="error" onClose={() => setError(null)}>
          {error ?? sessionError}
        </Notice>
      )}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      <Tabs
        label="Secciones de contabilidad"
        tabs={overview ? TABS : TABS.slice(0, 1)}
        value={overview ? activeTab : 'resumen'}
        onChange={(next) => {
          setActiveTab(next);
          setNotice(null);
          setError(null);
        }}
      />
      {(!overview || activeTab === 'resumen') && (
        <AccountingMatchTab
          inAccounting
          result={sync.data}
          loading={sync.loading}
          error={sync.error}
          onSync={() => void refresh()}
        />
      )}
      {overview && (
        // Al terminar de actualizar, cada pestaña vuelve a leer las pólizas nuevas
        <div key={version} className="space-y-4">
            {activeTab === 'resumen' && !overview.openingCoverageVerified && (
              <Notice kind="warn">
                Faltan tus saldos iniciales: lo que tenías y debías antes de usar Restia. Tu contador
                puede cargarlos en{' '}
                <button type="button" onClick={() => setActiveTab('apertura')} className="font-bold underline">
                  Saldos iniciales
                </button>
                .
              </Notice>
            )}

            {activeTab === 'facturas' && branchId && (
              <InvoicesTab
                branchId={branchId}
                onDone={async (message) => {
                  setNotice(message);
                  await sync.reload();
                }}
              />
            )}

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
                              disabled={busy}
                              aria-label={`${a.active ? 'Desactivar' : 'Activar'} ${a.name}`}
                              onClick={() =>
                                void save(
                                  () => apiClient.toggleAccountingAccount(a.id, !a.active),
                                  `${a.name} quedó ${a.active ? 'inactiva' : 'activa'}.`,
                                )
                              }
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
                onNotice={setNotice}
                onError={setError}
              />
            )}

            {activeTab === 'libros' && overview.entityId && (
              <AccountingBooksTab
                entityId={overview.entityId}
                onNotice={setNotice}
                onError={setError}
              />
            )}

            {activeTab === 'balanza' && overview.entityId && (
              <TrialBalanceTab
                entityId={overview.entityId}
                onNotice={setNotice}
                onError={setError}
              />
            )}

            {activeTab === 'estados' && overview.entityId && (
              <FinancialStatementsTab
                entityId={overview.entityId}
                onNotice={setNotice}
                onError={setError}
              />
            )}

            {activeTab === 'cartera' && (
              <PortfolioTab onError={setError} />
            )}

            {activeTab === 'impuestos' && (
              <TaxWorkpapersTab
                entityRfc={overview.entityRfc ?? 'XAXX010101000'}
                onNotice={setNotice}
                onError={setError}
              />
            )}

            {activeTab === 'suite' && overview.entityId && (
              <AccountingSuiteTab
                entityId={overview.entityId}
                onNotice={setNotice}
                onError={setError}
              />
            )}

            {activeTab === 'apertura' && overview.entityId && (
              <div className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#103D40]">
                      Saldos iniciales
                    </h2>
                    <p className="text-[#48606A]">
                      Lo que tenías y debías a la fecha de corte, una cuenta por renglón: código,
                      cargo, abono, RFC, auxiliar. Cargos y abonos deben sumar lo mismo.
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
                  aria-label="Saldos iniciales"
                  placeholder={SAMPLE_OPENING_CSV}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  className="w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 font-mono text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || !csvText.trim()}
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
                    Revisar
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
                        setNotice('Saldos iniciales guardados.');
                        await loadAll();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'No se pudo aplicar apertura.');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-xl bg-[#BD400D] px-4 py-2 font-bold text-white disabled:opacity-40"
                  >
                    Guardar saldos iniciales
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
              <>
                <p className="text-sm text-[#48606A]">
                  Cierra un mes cuando tu contador ya lo revisó: sus pólizas no vuelven a cambiar.
                </p>
                <FilterSelect
                  label="Año"
                  value={shownYear}
                  onChange={setYear}
                  options={years.map((y) => [y, y] as const)}
                  all={null}
                />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {overview.periods
                    .filter((p) => p.label.startsWith(shownYear))
                    .sort((a, b) => a.label.localeCompare(b.label))
                    .map((p) => {
                      const open = p.status !== 'cerrado';
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-white p-3"
                        >
                          <div className="space-y-1">
                            <p className="text-sm font-bold first-letter:uppercase">{monthLabel(p.label)}</p>
                            <Badge tone={open ? 'ok' : 'muted'}>{open ? 'Abierto' : 'Cerrado'}</Badge>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void save(
                                () => apiClient.setAccountingPeriodStatus(p.id, open ? 'cerrado' : 'abierto'),
                                `${monthLabel(p.label)} quedó ${open ? 'cerrado' : 'abierto'}.`,
                              )
                            }
                            className={BUTTON.plain}
                          >
                            {open ? 'Cerrar' : 'Reabrir'}
                          </button>
                        </div>
                      );
                    })}
                </div>
              </>
            )}
        </div>
      )}
    </SuiteShell>
  );
}
