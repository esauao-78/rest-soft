'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Calculator,
  CheckCircle2,
  Download,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  type CostingAllocationMethod,
  type CostingBudgetRecord,
  type CostingChannel,
  type CostingExpenseClassification,
  type CostingExpenseFrequency,
  type CostingOverheadItem,
  type CostingOverviewResponse,
  type CostingScenarioKey,
} from '@mesa-norte/contracts';
import {
  apiClient,
  ApiClientError,
  getStoredBranchId,
  getStoredToken,
} from '@/lib/api-client';

function mxn(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return val.toLocaleString('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function CosteoRentabilidadPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [periodMonth, setPeriodMonth] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [channel, setChannel] = useState<CostingChannel>('mesa_domicilio');
  const [activeScenario, setActiveScenario] = useState<CostingScenarioKey>('base');
  const [overview, setOverview] = useState<CostingOverviewResponse | null>(null);
  const [draft, setDraft] = useState<CostingBudgetRecord | null>(null);

  // Alta rápida de gasto del local
  const [newConcept, setNewConcept] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newFreq, setNewFreq] = useState<CostingExpenseFrequency>('mensual');
  const [newClass, setNewClass] = useState<CostingExpenseClassification>('fijo');
  const [newShare, setNewShare] = useState('100');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(
    async (
      targetBranchId: string,
      targetPeriod = periodMonth,
      targetChannel = channel,
    ) => {
      setError(null);
      const res = await apiClient.getCostingOverview(targetBranchId, {
        periodMonth: targetPeriod,
        channel: targetChannel,
      });
      setOverview(res);
      setDraft(res.budget);
    },
    [periodMonth, channel],
  );

  useEffect(() => {
    let active = true;
    if (!getStoredToken()) {
      setLoading(false);
      return;
    }
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        const stored = getStoredBranchId();
        const valid = me.session.allowedBranches.find((b) => b.id === stored);
        const target = valid?.id ?? me.session.allowedBranches[0]?.id ?? null;
        if (!target) {
          setError('No tienes sucursales asignadas.');
          setLoading(false);
          return;
        }
        setBranchId(target);
        await loadData(target, periodMonth, channel);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? `${err.message} (${err.code})`
            : 'No se pudo cargar Costeo y Rentabilidad.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData, periodMonth, channel]);

  const handleSaveBudget = async () => {
    if (!branchId || !draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.saveCostingBudget(branchId, {
        periodMonth: draft.periodMonth,
        channel: draft.channel,
        channelCommissionRateDecimal: draft.channelCommissionRateDecimal,
        openDaysPerMonth: draft.openDaysPerMonth,
        dailyUnitsLow: draft.dailyUnitsLow,
        dailyUnitsBase: draft.dailyUnitsBase,
        dailyUnitsHigh: draft.dailyUnitsHigh,
        allocationMethod: draft.allocationMethod,
        semaphoreLowMarginPct: draft.semaphoreLowMarginPct,
        semaphoreHealthyMarginPct: draft.semaphoreHealthyMarginPct,
        overheadItems: draft.overheadItems,
        recipes: draft.recipes,
      });
      setOverview(res);
      setDraft(res.budget);
      setNotice(
        `Presupuesto analítico v${res.budget.version} guardado y recalculado (sin alterar precios publicados ni Finanzas).`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar el presupuesto.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopyOverheadFromMesa = async () => {
    if (!branchId || !draft || channel === 'mesa_domicilio') return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const source = await apiClient.getCostingOverview(branchId, {
        periodMonth,
        channel: 'mesa_domicilio',
      });
      const sourceItems = source.budget.overheadItems ?? [];
      if (sourceItems.length === 0) {
        setError('Mesa / Domicilio no tiene gastos capturados para este periodo.');
        return;
      }
      const cloned = sourceItems.map((item, idx) => ({
        ...item,
        id: `ovh-copy-${Date.now().toString(36)}-${idx + 1}`,
      }));
      setDraft({ ...draft, overheadItems: cloned });
      setNotice(
        `Se copiaron ${cloned.length} gasto(s) desde Mesa / Domicilio. Da clic en «Guardar presupuesto» para confirmar y recalcular.`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudieron copiar los gastos desde Mesa / Domicilio.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (!overview) return;
    const sc = overview.scenarios[activeScenario];
    const headers = [
      'Platillo',
      'Categoria',
      'PrecioLista',
      'PrecioNeto',
      'CostoVariable',
      'FijoAsignado',
      'CostoTotal',
      'Contribucion',
      'ResultadoOperativo',
      'MargenOperativoPct',
      'PrecioNetoObjetivo',
    ];
    const rows = sc.recipes.map((r) => [
      `"${r.productName.replace(/"/g, '""')}"`,
      `"${r.categoryName.replace(/"/g, '""')}"`,
      r.listPriceMxn,
      r.netPriceMxn,
      r.totalVariableCostMxn,
      r.allocatedFixedUnitMxn,
      r.totalEstimatedCostMxn,
      r.unitContributionMxn,
      r.unitOperatingResultMxn,
      r.operatingMarginPct ?? 'N/A',
      r.targetNetPriceMxn ?? 'Bloqueado',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `restia-costeo-${overview.budget.periodMonth}-${overview.budget.channel}-${activeScenario}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sc = overview?.scenarios[activeScenario] ?? null;

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex items-center gap-3">
          <Link
            href="/administracion/inventario"
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Volver a Recetas</span>
          </Link>
          <div>
            <h1 className="text-base font-bold">
              Recetas · Costeo Avanzado y Rentabilidad
            </h1>
            {overview && (
              <p className="text-xs text-white/80">
                {overview.branchName} · Presupuesto v{overview.budget.version} · Modo analítico (no altera precios ni Finanzas)
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!overview}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            disabled={busy || !draft}
            onClick={() => void handleSaveBudget()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? 'Calculando...' : 'Guardar y recalcular'}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-4 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-4 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando motor de costeo y rentabilidad...
          </div>
        ) : !overview || !draft || !sc ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Este módulo requiere tener habilitado <strong>recetas.costeo</strong> en tu plan o como complemento (funciona sin contratar RH).
          </div>
        ) : (
          <>
            {/* BARRA DE FILTROS: MES, CANAL, MÉTODO Y ESCENARIOS */}
            <section className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#48606A]">
                    Mes / Periodo
                  </label>
                  <input
                    type="month"
                    value={periodMonth}
                    onChange={(e) => {
                      const next = e.target.value;
                      setPeriodMonth(next);
                      if (branchId) void loadData(branchId, next, channel);
                    }}
                    className="h-10 rounded-lg border border-[#DFE5E8] px-3 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#48606A]">
                    Canal de venta
                  </label>
                  <select
                    value={channel}
                    onChange={(e) => {
                      const next = e.target.value as CostingChannel;
                      setChannel(next);
                      if (branchId) void loadData(branchId, periodMonth, next);
                    }}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs font-bold"
                  >
                    <option value="mesa_domicilio">Mesa / Domicilio directo</option>
                    <option value="tienda_propia">Tienda en línea propia</option>
                    <option value="plataformas">Plataformas (Uber Eats / DiDi)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#48606A]">
                    Comisión canal (%)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="90"
                    value={Math.round(draft.channelCommissionRateDecimal * 100)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        channelCommissionRateDecimal:
                          Math.max(0, Math.min(90, Number(e.target.value) || 0)) / 100,
                      })
                    }
                    className="h-10 w-24 rounded-lg border border-[#DFE5E8] px-3 font-mono text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#48606A]">
                    Método de reparto fijos
                  </label>
                  <select
                    value={draft.allocationMethod}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        allocationMethod: e.target.value as CostingAllocationMethod,
                      })
                    }
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs font-bold"
                  >
                    <option value="simple">Simple (F / Q homogéneo)</option>
                    <option value="ponderado">Ponderado (por peso y mezcla)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { key: 'bajo', label: `Bajo (${overview.scenarios.bajo.dailyUnits}/día)` },
                    { key: 'base', label: `Base (${overview.scenarios.base.dailyUnits}/día)` },
                    { key: 'alto', label: `Alto (${overview.scenarios.alto.dailyUnits}/día)` },
                    { key: 'real', label: `Real POS (${overview.posHistoricalSuggestion.realPeriodUnitsToDate} u)` },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setActiveScenario(s.key)}
                    className={`h-10 rounded-xl px-3 text-xs font-bold ${
                      activeScenario === s.key
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </section>

            {/* KPIs DEL ESCENARIO ACTIVO */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <div className="text-xs font-bold text-[#48606A]">Bolsa de gastos fijos (F)</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-[#103D40]">
                  {mxn(sc.totalFixedPoolMxn)}
                </div>
                <div className="mt-1 text-[11px] text-[#48606A]">
                  Sin asignar: {mxn(sc.unassignedFixedMxn)}
                </div>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <div className="text-xs font-bold text-[#48606A]">Volumen mensual ({activeScenario.toUpperCase()})</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-[#103D40]">
                  {sc.monthlyUnits.toLocaleString('es-MX')} u
                </div>
                <div className="mt-1 text-[11px] text-[#48606A]">
                  POS histórico: {overview.posHistoricalSuggestion.avgDailyUnits} u/día ({overview.posHistoricalSuggestion.daysAnalyzed} días)
                </div>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <div className="text-xs font-bold text-[#48606A]">Punto de equilibrio del local</div>
                <div className="mt-1 font-mono text-xl font-extrabold text-[#BD400D]">
                  {sc.breakEvenMonthlyUnits !== null
                    ? `${sc.breakEvenMonthlyUnits.toLocaleString('es-MX')} u/mes`
                    : 'Sin equilibrio'}
                </div>
                <div className="mt-1 text-[11px] text-[#48606A]">{sc.breakEvenMessage}</div>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <div className="text-xs font-bold text-[#48606A]">Resultado operativo modelado</div>
                <div
                  className={`mt-1 font-mono text-2xl font-extrabold ${
                    sc.modeledOperatingResultMxn >= 0 ? 'text-[#0B6640]' : 'text-[#9B1C1C]'
                  }`}
                >
                  {mxn(sc.modeledOperatingResultMxn)}
                </div>
                <div className="mt-1 text-[11px] text-[#48606A]">
                  {overview.posHistoricalSuggestion.isPeriodOpen && activeScenario !== 'real'
                    ? 'Proyección analítica (separada de venta real acumulada)'
                    : 'Contribución ponderada menos bolsa fija'}
                </div>
              </div>
            </section>

            {sc.warnings.length > 0 && (
              <div className="rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-3 text-xs font-semibold text-[#8C4300]">
                {sc.warnings.map((w, idx) => (
                  <div key={idx}>• {w}</div>
                ))}
              </div>
            )}

            {/* GASTOS DEL LOCAL + VOLUMEN */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE5E8] pb-2">
                  <div className="flex items-center gap-2">
                    <Calculator className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                    <h2 className="text-sm font-extrabold">
                      Gastos del local ({draft.overheadItems.length}) — normalizados al mes
                    </h2>
                  </div>
                  {channel !== 'mesa_domicilio' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCopyOverheadFromMesa()}
                      className="rounded-lg border border-[#103D40]/30 bg-[#F6F7F9] px-2.5 py-1 text-[11px] font-bold text-[#103D40] transition hover:bg-[#EBF4F4] disabled:opacity-50"
                    >
                      Copiar gastos de Mesa / Domicilio
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
                  <input
                    type="text"
                    value={newConcept}
                    onChange={(e) => setNewConcept(e.target.value)}
                    placeholder="Concepto (ej. Renta, Sueldos)"
                    className="col-span-2 h-9 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={newAmount}
                    onChange={(e) => setNewAmount(e.target.value)}
                    placeholder="$ MXN"
                    className="h-9 rounded-lg border border-[#DFE5E8] px-2 font-mono text-xs"
                  />
                  <select
                    value={newFreq}
                    onChange={(e) => setNewFreq(e.target.value as CostingExpenseFrequency)}
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-1.5 text-xs"
                  >
                    <option value="mensual">Mensual</option>
                    <option value="quincenal">Quincenal</option>
                    <option value="semanal">Semanal</option>
                    <option value="diario">Diario</option>
                    <option value="anual">Anual</option>
                  </select>
                  <select
                    value={newClass}
                    onChange={(e) =>
                      setNewClass(e.target.value as CostingExpenseClassification)
                    }
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-1.5 text-xs"
                  >
                    <option value="fijo">Fijo</option>
                    <option value="mixto">Mixto</option>
                    <option value="variable">Variable</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={newShare}
                    onChange={(e) => setNewShare(e.target.value)}
                    title="% asignado a esta sucursal (renta compartida)"
                    placeholder="% suc."
                    className="h-9 rounded-lg border border-[#DFE5E8] px-2 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const amt = Number.parseFloat(newAmount) || 0;
                      if (!newConcept.trim() || amt <= 0) return;
                      const item: CostingOverheadItem = {
                        id: `ovh-${Date.now().toString(36)}`,
                        concept: newConcept.trim(),
                        amountMxn: amt,
                        frequency: newFreq,
                        classification: newClass,
                        branchSharePercent: Math.max(1, Math.min(100, Number(newShare) || 100)),
                        source: 'manual',
                        active: true,
                      };
                      setDraft({
                        ...draft,
                        overheadItems: [item, ...draft.overheadItems],
                      });
                      setNewConcept('');
                      setNewAmount('');
                    }}
                    className="inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-[#103D40] px-2 text-xs font-bold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Agregar</span>
                  </button>
                </div>

                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {draft.overheadItems.map((it) => (
                    <div
                      key={it.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] px-3 py-2 text-xs"
                    >
                      <div>
                        <strong>{it.concept}</strong> ·{' '}
                        <span className="text-[#48606A]">
                          {it.classification} · {it.frequency} · {it.branchSharePercent}% sucursal
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <strong className="font-mono">{mxn(it.amountMxn)}</strong>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              overheadItems: draft.overheadItems.filter((o) => o.id !== it.id),
                            })
                          }
                          className="text-[#9B1C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-5">
                <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-2">
                  <TrendingUp className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-sm font-extrabold">
                    Volumen y escenarios del local
                  </h2>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="font-bold text-[#48606A]">
                    Días abiertos / mes
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={draft.openDaysPerMonth}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          openDaysPerMonth: Math.max(1, Number(e.target.value) || 25),
                        })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 font-mono text-xs text-[#162A32]"
                    />
                  </label>
                  <label className="font-bold text-[#48606A]">
                    Escenario Bajo (u/día)
                    <input
                      type="number"
                      min="0"
                      value={draft.dailyUnitsLow}
                      onChange={(e) =>
                        setDraft({ ...draft, dailyUnitsLow: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 font-mono text-xs text-[#162A32]"
                    />
                  </label>
                  <label className="font-bold text-[#48606A]">
                    Escenario Base (u/día)
                    <input
                      type="number"
                      min="0"
                      value={draft.dailyUnitsBase}
                      onChange={(e) =>
                        setDraft({ ...draft, dailyUnitsBase: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 font-mono text-xs text-[#162A32]"
                    />
                  </label>
                  <label className="font-bold text-[#48606A]">
                    Escenario Alto (u/día)
                    <input
                      type="number"
                      min="0"
                      value={draft.dailyUnitsHigh}
                      onChange={(e) =>
                        setDraft({ ...draft, dailyUnitsHigh: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 font-mono text-xs text-[#162A32]"
                    />
                  </label>
                </div>
                <div className="rounded-lg bg-[#EBF4F4] p-3 text-[11px] text-[#103D40]">
                  <strong>Comparador rápido:</strong> Bajo {mxn(overview.scenarios.bajo.modeledOperatingResultMxn)} · Base{' '}
                  {mxn(overview.scenarios.base.modeledOperatingResultMxn)} · Alto{' '}
                  {mxn(overview.scenarios.alto.modeledOperatingResultMxn)}
                  <div className="mt-1 text-[#48606A]">
                    Real POS acumulado: {mxn(overview.posHistoricalSuggestion.realPeriodNetSalesMxn)} ventas · Mermas separadas:{' '}
                    {mxn(overview.posHistoricalSuggestion.realPeriodWasteMxn)}
                  </div>
                </div>
              </section>
            </div>

            {/* TABLA DE RENTABILIDAD POR PLATILLO */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold">
                  Rentabilidad por platillo · Escenario {activeScenario.toUpperCase()} ({sc.recipes.length})
                </h2>
                <button
                  type="button"
                  onClick={() => branchId && void loadData(branchId)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#103D40]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Recargar</span>
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#DFE5E8] text-[10px] uppercase text-[#48606A]">
                    <tr>
                      <th className="py-2 pr-3">Platillo</th>
                      <th className="py-2 pr-3 text-right">Precio Neto<br /><span className="font-normal normal-case">(sin IVA)</span></th>
                      <th className="py-2 pr-3 text-right">Insumos<br /><span className="font-normal normal-case">(Receta)</span></th>
                      <th className="py-2 pr-3 text-right">Var. / u<br /><span className="font-normal normal-case">(Gastos + Com.)</span></th>
                      <th className="py-2 pr-3 text-right">Fijo / u<br /><span className="font-normal normal-case">(Renta, nómina...)</span></th>
                      <th className="py-2 pr-3 text-right">Costo Total</th>
                      <th className="py-2 pr-3 text-right">Contrib.<br /><span className="font-normal normal-case">(P − Ins − Var)</span></th>
                      <th className="py-2 pr-3 text-right">Res. Op.</th>
                      <th className="py-2 pr-3 text-right">Margen %</th>
                      <th className="py-2 text-right">Precio Objetivo<br /><span className="font-normal normal-case">(sin IVA / c/IVA)</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F2F4]">
                    {sc.recipes.map((r) => {
                      const insMxn = r.ingredientsCostMxn ?? 0;
                      const otherVarMxn =
                        r.otherVariableCostMxn ?? Math.max(0, r.totalVariableCostMxn - insMxn);
                      return (
                        <tr key={r.productId}>
                          <td className="py-2 pr-3">
                            <div className="font-bold text-[#162A32]">{r.productName}</div>
                            <div className="text-[10px] text-[#48606A]">
                              Lista {mxn(r.listPriceMxn)} · {r.formulaSummary}
                            </div>
                          </td>
                          <td className="py-2 pr-3 text-right font-mono">{mxn(r.netPriceMxn)}</td>
                          <td className="py-2 pr-3 text-right font-mono text-[#103D40]">
                            {mxn(insMxn)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono text-[#48606A]">
                            {mxn(otherVarMxn)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono text-[#48606A]">
                            {mxn(r.allocatedFixedUnitMxn)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono font-bold">
                            {mxn(r.totalEstimatedCostMxn)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono">
                            {mxn(r.unitContributionMxn)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono font-bold">
                            {mxn(r.unitOperatingResultMxn)}
                          </td>
                          <td className="py-2 pr-3 text-right">
                            <span
                              className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                                r.semaphore === 'verde'
                                  ? 'bg-[#E8F7F0] text-[#0B6640]'
                                  : r.semaphore === 'amarillo'
                                    ? 'bg-[#FFF5E0] text-[#8C4300]'
                                    : 'bg-[#FFF2F2] text-[#9B1C1C]'
                              }`}
                            >
                              {r.operatingMarginPct !== null
                                ? `${r.operatingMarginPct.toFixed(2)}%`
                                : 'N/A'}
                            </span>
                          </td>
                          <td className="py-2 text-right font-mono">
                            {r.targetNetPriceMxn !== null ? (
                              <div>
                                <div className="font-bold text-[#103D40]">
                                  {mxn(r.targetNetPriceMxn)}
                                </div>
                                {r.suggestedListPriceMxn !== null && (
                                  <div className="text-[10px] text-[#48606A]">
                                    c/IVA {mxn(r.suggestedListPriceMxn)}
                                  </div>
                                )}
                              </div>
                            ) : (
                              'Bloqueado'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
