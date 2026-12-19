'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Landmark,
  Receipt,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  EXPENSE_CATEGORY_LABELS,
  formatMxn,
  type BankAccountRecord,
  type BankMovementRecord,
  type CashFlowSummary,
  type ExpenseCategory,
  type ExpenseRecord,
  type FinancePeriodFilter,
  type IncomeStatementSummary,
  type OperationalReportsSummary,
  type ReceivablePayableRecord,
  type RecurrencePeriod,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

type FinanceTab = 'resultados' | 'gastos' | 'bancos' | 'reportes';

export default function FinanzasReportesPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<FinanceTab>('resultados');
  const [period, setPeriod] = useState<FinancePeriodFilter>('mensual');

  const [incomeStatement, setIncomeStatement] = useState<IncomeStatementSummary | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlowSummary | null>(null);
  const [reports, setReports] = useState<OperationalReportsSummary | null>(null);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [arAp, setArAp] = useState<ReceivablePayableRecord[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRecord[]>([]);
  const [bankMovements, setBankMovements] = useState<BankMovementRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Nuevo gasto
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('servicios');
  const [expDesc, setExpDesc] = useState('');
  const [expAmountMxn, setExpAmountMxn] = useState('20.00');
  const [expDueDate, setExpDueDate] = useState('2026-12-20');
  const [expStatus, setExpStatus] = useState<'pendiente' | 'pagado'>('pagado');
  const [expRecurring, setExpRecurring] = useState(false);
  const [expPeriod, setExpPeriod] = useState<RecurrencePeriod>('mensual');
  const [expOperating, setExpOperating] = useState(true);
  const [expReceiptRef, setExpReceiptRef] = useState('');
  const [expBankId, setExpBankId] = useState('');

  // CxC / CxP
  const [arapKind, setArapKind] = useState<'por_cobrar' | 'por_pagar'>('por_pagar');
  const [arapParty, setArapParty] = useState('');
  const [arapDesc, setArapDesc] = useState('');
  const [arapAmountMxn, setArapAmountMxn] = useState('');

  // Traspaso interno
  const [trfFromId, setTrfFromId] = useState('');
  const [trfToId, setTrfToId] = useState('');
  const [trfAmountMxn, setTrfAmountMxn] = useState('100.00');
  const [trfDesc, setTrfDesc] = useState('Traspaso interno a bóveda');

  // Conciliación bancaria CSV
  const [importBankId, setImportBankId] = useState('');
  const [importCsv, setImportCsv] = useState(
    'fecha,referencia,descripcion,monto_pesos\n2026-12-17,SPEI-101,Liquidación terminal,335.00\n2026-12-17,COM-101,Comisión terminal,-12.00',
  );

  const loadAll = useCallback(
    async (targetBranchId: string, targetPeriod: FinancePeriodFilter = period) => {
      const res = await apiClient.getFinanceOverview(targetBranchId, targetPeriod);
      setIncomeStatement(res.incomeStatement);
      setCashFlow(res.cashFlow);
      setReports(res.reports);
      setExpenses(res.expenses);
      setArAp(res.arAp);
      setBankAccounts(res.bankAccounts);
      setBankMovements(res.bankMovements);

      setExpBankId((prev) => prev || res.bankAccounts[0]?.id || '');
      setTrfFromId((prev) => prev || res.bankAccounts[0]?.id || '');
      setTrfToId((prev) => prev || res.bankAccounts[1]?.id || res.bankAccounts[0]?.id || '');
      setImportBankId((prev) => prev || res.bankAccounts[0]?.id || '');
    },
    [period],
  );

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) {
          setError('No tienes sucursales asignadas.');
          setLoading(false);
          return;
        }
        setBranchId(branch.id);
        setBranchLabel(`${me.session.organization.name} · ${branch.name}`);
        await loadAll(branch.id);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Inicia sesión como Dueño o Gerente para acceder a finanzas y reportes.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const amountCents = Math.round((Number.parseFloat(expAmountMxn) || 0) * 100);
      await apiClient.createExpense(branchId, {
        category: expCategory,
        description: expDesc.trim(),
        amountCents,
        dueDate: expDueDate,
        status: expStatus,
        isRecurring: expRecurring,
        recurrencePeriod: expRecurring ? expPeriod : null,
        isOperating: expOperating,
        privateReceiptRef: expReceiptRef.trim() || null,
        bankAccountId: expBankId || null,
      });
      setExpDesc('');
      setExpReceiptRef('');
      await loadAll(branchId);
      setNotice('Gasto registrado y reflejado en el estado de resultados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el gasto.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateArAp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const amountCents = Math.round((Number.parseFloat(arapAmountMxn) || 0) * 100);
      await apiClient.createArAp(branchId, {
        kind: arapKind,
        counterparty: arapParty.trim(),
        description: arapDesc.trim(),
        dueDate: expDueDate,
        amountCents,
      });
      setArapParty('');
      setArapDesc('');
      setArapAmountMxn('');
      await loadAll(branchId);
      setNotice('Documento de CxC / CxP registrado en flujo previsto.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el registro.');
    } finally {
      setBusy(false);
    }
  };

  const handleInternalTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const amountCents = Math.round((Number.parseFloat(trfAmountMxn) || 0) * 100);
      await apiClient.transferInternalBank(branchId, {
        fromAccountId: trfFromId,
        toAccountId: trfToId,
        amountCents,
        description: trfDesc.trim(),
      });
      await loadAll(branchId);
      setNotice(
        `Traspaso interno de ${formatMxn(amountCents)} completado (sin impacto en utilidad ni resultado operativo).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo realizar el traspaso.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.importBankStatement(branchId, {
        bankAccountId: importBankId,
        csvText: importCsv,
      });
      await loadAll(branchId);
      setNotice(
        `Conciliación bancaria: ${res.importedCount} movimiento(s) importado(s), ${res.duplicatesSkipped} duplicado(s) omitido(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo importar el estado bancario.');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (format: 'csv' | 'excel' | 'pdf') => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.exportFinanceReport(branchId, format);
      const blob = new Blob([res.content], { type: res.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(
        `Exportación ${format.toUpperCase()} generada (${res.filename}) con protección anti-fórmulas.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo exportar.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Mesas</span>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold">
              Gastos, Finanzas y Reportes · Fase 09
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleExport('csv')}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport('excel')}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport('pdf')}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>PDF</span>
          </button>
          {branchId && (
            <button
              type="button"
              onClick={() => void loadAll(branchId)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3.5 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3.5 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        <div
          role="tablist"
          aria-label="Secciones financieras"
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'resultados'}
            onClick={() => setActiveTab('resultados')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'resultados'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
            <span>Estado de Resultados y Flujo</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'gastos'}
            onClick={() => setActiveTab('gastos')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'gastos'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Receipt className="h-4 w-4" aria-hidden="true" />
            <span>Gastos y CxC / CxP ({expenses.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bancos'}
            onClick={() => setActiveTab('bancos')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'bancos'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Landmark className="h-4 w-4" aria-hidden="true" />
            <span>Bancos, Traspasos y Conciliación ({bankAccounts.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'reportes'}
            onClick={() => setActiveTab('reportes')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'reportes'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            <span>Reportes Operativos (10)</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando estado de resultados, bancos y reportes...
          </div>
        ) : activeTab === 'resultados' && incomeStatement && cashFlow ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Estado de Resultados Gerencial */}
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-[#162A32]">
                  Estado de Resultados Gerencial
                </h2>
                <div
                  role="group"
                  aria-label="Filtro por periodo financiero"
                  className="flex flex-wrap gap-1 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-1"
                >
                  {(
                    [
                      { id: 'dia', label: 'Día' },
                      { id: 'semana', label: 'Semana' },
                      { id: 'quincena', label: 'Quincena' },
                      { id: 'mensual', label: 'Mensual' },
                      { id: 'anual', label: 'Anual' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPeriod(p.id);
                        if (branchId) void loadAll(branchId, p.id);
                      }}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                        period === p.id
                          ? 'bg-[#103D40] text-white'
                          : 'text-[#48606A] hover:bg-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2 text-sm tabular-nums">
                <div className="flex justify-between rounded-lg bg-[#F6F7F9] px-3 py-2">
                  <span>Ventas brutas (antes de descuentos y promociones)</span>
                  <strong className="font-mono">
                    {formatMxn(
                      incomeStatement.grossSalesBeforeDiscountsCents ??
                        incomeStatement.netSalesCents,
                    )}
                  </strong>
                </div>
                <div className="flex justify-between rounded-lg bg-[#FFF5F0] px-3 py-2 text-[#BD400D]">
                  <span>(-) Descuentos, cupones y promociones aplicadas</span>
                  <strong className="font-mono">
                    -{formatMxn(incomeStatement.discountsAndPromotionsCents ?? 0)}
                  </strong>
                </div>
                <div className="flex justify-between rounded-lg bg-[#F6F7F9] px-3 py-2">
                  <span>(=) Ventas netas cobradas (sin impuestos ni propinas)</span>
                  <strong className="font-mono">
                    {formatMxn(incomeStatement.netSalesCents)}
                  </strong>
                </div>
                <div className="flex justify-between rounded-lg bg-[#F6F7F9] px-3 py-2 text-[#9B1C1C]">
                  <span>(-) Costo vendido (COGS — separado de compras)</span>
                  <strong className="font-mono">
                    -{formatMxn(incomeStatement.costOfGoodsSoldCents)}
                  </strong>
                </div>
                <div className="flex justify-between rounded-lg border border-[#103D40]/20 bg-[#E8F7F0] px-3 py-2.5 font-extrabold text-[#0B6640]">
                  <span>
                    (=) Margen bruto obtenido total (tras descuentos y costo)
                  </span>
                  <span className="font-mono">
                    {formatMxn(incomeStatement.grossMarginCents)} (
                    {incomeStatement.grossMarginPercent ?? 0}%)
                  </span>
                </div>
                <div className="flex justify-between rounded-lg bg-[#F6F7F9] px-3 py-2 text-[#9B1C1C]">
                  <span>(-) Gastos operativos y comisiones</span>
                  <strong className="font-mono">
                    -{formatMxn(incomeStatement.operatingExpensesCents)}
                  </strong>
                </div>
                <div className="flex justify-between rounded-lg bg-[#103D40] px-3 py-3 text-base font-extrabold text-white">
                  <span>(=) Resultado operativo</span>
                  <span className="font-mono">
                    {formatMxn(incomeStatement.operatingResultCents)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 pt-2 text-xs sm:grid-cols-3">
                <div className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-2.5">
                  <div className="text-[#48606A]">Compras inventario (aparte)</div>
                  <div className="font-mono text-sm font-extrabold">
                    {formatMxn(incomeStatement.inventoryPurchasesCents)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-2.5">
                  <div className="text-[#48606A]">No operativos</div>
                  <div className="font-mono text-sm font-extrabold">
                    {formatMxn(incomeStatement.nonOperatingNetCents)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-2.5">
                  <div className="text-[#48606A]">Traspasos internos ($0 utilidad)</div>
                  <div className="font-mono text-sm font-extrabold text-[#134B9A]">
                    {formatMxn(incomeStatement.internalTransfersVolumeCents)}
                  </div>
                </div>
              </div>
            </section>

            {/* Flujo Realizado y Previsto */}
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-5">
              <h2 className="text-base font-extrabold text-[#162A32]">
                Flujo de efectivo (Realizado vs Previsto)
              </h2>
              <div className="space-y-2 rounded-xl bg-[#F6F7F9] p-3.5 text-xs tabular-nums">
                <div className="font-bold uppercase text-[#103D40]">Flujo realizado</div>
                <div className="flex justify-between">
                  <span>Entradas cobradas</span>
                  <strong className="font-mono text-[#0B6640]">
                    +{formatMxn(cashFlow.realizedInflowsCents)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Salidas pagadas</span>
                  <strong className="font-mono text-[#9B1C1C]">
                    -{formatMxn(cashFlow.realizedOutflowsCents)}
                  </strong>
                </div>
                <div className="flex justify-between border-t border-[#DFE5E8] pt-1.5 font-extrabold">
                  <span>Flujo neto realizado</span>
                  <span className="font-mono">{formatMxn(cashFlow.realizedNetCents)}</span>
                </div>
              </div>

              <div className="space-y-2 rounded-xl bg-[#F5F9FF] p-3.5 text-xs tabular-nums">
                <div className="font-bold uppercase text-[#134B9A]">Flujo previsto</div>
                <div className="flex justify-between">
                  <span>Cuentas por cobrar</span>
                  <strong className="font-mono text-[#0B6640]">
                    +{formatMxn(cashFlow.projectedInflowsCents)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Cuentas por pagar y gastos pendientes</span>
                  <strong className="font-mono text-[#9B1C1C]">
                    -{formatMxn(cashFlow.projectedOutflowsCents)}
                  </strong>
                </div>
                <div className="flex justify-between border-t border-[#B5D1FB] pt-1.5 font-extrabold">
                  <span>Flujo neto previsto</span>
                  <span className="font-mono">{formatMxn(cashFlow.projectedNetCents)}</span>
                </div>
              </div>
            </section>

            {/* Gráfico de líneas Ingresos vs Egresos vs Resultado */}
            {reports?.incomeExpenseSeries && reports.incomeExpenseSeries.length > 0 && (
              <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-12">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-[#162A32]">
                      Balance histórico: Ingresos vs Egresos vs Resultado (últimos 7 días)
                    </h2>
                    <p className="text-xs text-[#48606A]">
                      Comparativo diario de ventas cobradas, gastos/compras y resultado neto.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 text-[#0B6640]">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#0B6640]" />
                      Ingresos
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[#BD400D]">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#BD400D]" />
                      Egresos
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[#134B9A]">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#134B9A]" />
                      Resultado
                    </span>
                  </div>
                </div>

                {(() => {
                  const series = reports.incomeExpenseSeries;
                  const allVals = series.flatMap((p) => [
                    p.incomeCents,
                    p.expenseCents,
                    p.resultCents,
                    0,
                  ]);
                  const minVal = Math.min(...allVals);
                  const maxVal = Math.max(100, ...allVals);
                  const span = Math.max(1, maxVal - minVal);
                  const w = 680;
                  const h = 190;
                  const padX = 44;
                  const padY = 18;
                  const plotW = w - padX * 2;
                  const plotH = h - padY * 2;

                  const xFor = (i: number) =>
                    padX + (series.length > 1 ? (i / (series.length - 1)) * plotW : plotW / 2);
                  const yFor = (val: number) => padY + plotH - ((val - minVal) / span) * plotH;

                  const toPath = (getter: (p: (typeof series)[number]) => number) =>
                    series
                      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(getter(p)).toFixed(1)}`)
                      .join(' ');

                  const zeroY = yFor(0);

                  return (
                    <div className="overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${w} ${h + 24}`}
                        className="h-52 w-full min-w-[520px]"
                        role="img"
                        aria-label="Gráfico de líneas de ingresos, egresos y resultado"
                      >
                        <line
                          x1={padX}
                          y1={zeroY}
                          x2={w - padX}
                          y2={zeroY}
                          stroke="#CBD5E1"
                          strokeDasharray="4 4"
                        />
                        <path
                          d={toPath((p) => p.incomeCents)}
                          fill="none"
                          stroke="#0B6640"
                          strokeWidth="2.5"
                        />
                        <path
                          d={toPath((p) => p.expenseCents)}
                          fill="none"
                          stroke="#BD400D"
                          strokeWidth="2.5"
                        />
                        <path
                          d={toPath((p) => p.resultCents)}
                          fill="none"
                          stroke="#134B9A"
                          strokeWidth="2.5"
                          strokeDasharray="5 3"
                        />
                        {series.map((p, i) => {
                          const cx = xFor(i);
                          return (
                            <g key={p.label}>
                              <circle cx={cx} cy={yFor(p.incomeCents)} r="4" fill="#0B6640" />
                              <circle cx={cx} cy={yFor(p.expenseCents)} r="4" fill="#BD400D" />
                              <circle cx={cx} cy={yFor(p.resultCents)} r="4" fill="#134B9A" />
                              <text
                                x={cx}
                                y={h + 14}
                                textAnchor="middle"
                                fontSize="11"
                                fill="#48606A"
                                fontWeight="600"
                              >
                                {p.label}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  );
                })()}
              </section>
            )}
          </div>
        ) : activeTab === 'gastos' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Registrar gasto */}
            <section className="space-y-4 lg:col-span-5">
              <form
                onSubmit={(e) => void handleCreateExpense(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Registrar gasto (comprobante privado y recurrencia)
                </h2>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  {(Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {EXPENSE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Descripción del gasto..."
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={expAmountMxn}
                    onChange={(e) => setExpAmountMxn(e.target.value)}
                    placeholder="Monto ($ MXN)"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                  />
                  <input
                    type="date"
                    value={expDueDate}
                    onChange={(e) => setExpDueDate(e.target.value)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={expStatus}
                    onChange={(e) => setExpStatus(e.target.value as 'pendiente' | 'pagado')}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                  >
                    <option value="pagado">Pagado</option>
                    <option value="pendiente">Pendiente</option>
                  </select>
                  <input
                    type="text"
                    value={expReceiptRef}
                    onChange={(e) => setExpReceiptRef(e.target.value)}
                    placeholder="Ref. comprobante privado"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={expOperating}
                      onChange={(e) => setExpOperating(e.target.checked)}
                    />
                    <span>Gasto operativo</span>
                  </label>
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={expRecurring}
                      onChange={(e) => setExpRecurring(e.target.checked)}
                    />
                    <span>Recurrente</span>
                  </label>
                  {expRecurring && (
                    <select
                      value={expPeriod}
                      onChange={(e) => setExpPeriod(e.target.value as RecurrencePeriod)}
                      className="rounded border border-[#DFE5E8] px-2 py-0.5 text-xs"
                    >
                      <option value="semanal">Semanal</option>
                      <option value="quincenal">Quincenal</option>
                      <option value="mensual">Mensual</option>
                    </select>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#BD400D] text-xs font-bold text-white"
                >
                  Guardar gasto
                </button>
              </form>

              {/* Alta CxC / CxP */}
              <form
                onSubmit={(e) => void handleCreateArAp(e)}
                className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <h3 className="text-sm font-extrabold text-[#162A32]">
                  Nueva Cuenta por Cobrar / Por Pagar
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={arapKind}
                    onChange={(e) => setArapKind(e.target.value as 'por_cobrar' | 'por_pagar')}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-bold"
                  >
                    <option value="por_pagar">Cuenta por pagar</option>
                    <option value="por_cobrar">Cuenta por cobrar</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={arapAmountMxn}
                    onChange={(e) => setArapAmountMxn(e.target.value)}
                    placeholder="Monto ($ MXN)"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={arapParty}
                  onChange={(e) => setArapParty(e.target.value)}
                  placeholder="Contraparte (Proveedor / Cliente)"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                <input
                  type="text"
                  value={arapDesc}
                  onChange={(e) => setArapDesc(e.target.value)}
                  placeholder="Concepto..."
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#103D40] text-xs font-bold text-white"
                >
                  Guardar documento
                </button>
              </form>
            </section>

            {/* Listados de gastos y CxC/CxP */}
            <section className="space-y-4 lg:col-span-7">
              <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Gastos registrados ({expenses.length})
                </h2>
                {expenses.length === 0 ? (
                  <p className="text-xs text-[#48606A]">No hay gastos registrados aún.</p>
                ) : (
                  expenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                    >
                      <div>
                        <strong>{exp.description}</strong>
                        <div className="text-[11px] text-[#48606A]">
                          {EXPENSE_CATEGORY_LABELS[exp.category]} · Vence: {exp.dueDate} ·{' '}
                          {exp.isOperating ? 'Operativo' : 'No operativo'}
                          {exp.isRecurring ? ` · Recurrente (${exp.recurrencePeriod})` : ''}
                          {exp.privateReceiptRef ? ` · Comprobante: ${exp.privateReceiptRef}` : ''}
                        </div>
                      </div>
                      <span className="font-mono text-sm font-extrabold text-[#9B1C1C]">
                        -{formatMxn(exp.amountCents)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {arAp.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4">
                  <h3 className="text-sm font-extrabold text-[#162A32]">
                    Cuentas por cobrar y por pagar ({arAp.length})
                  </h3>
                  {arAp.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] p-2.5 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-[#103D40]">
                            {r.kind === 'por_cobrar' ? 'CxC' : 'CxP'}
                          </strong>
                          <span>· {r.counterparty}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r.status === 'liquidado'
                                ? 'bg-[#E8F7F0] text-[#0B6640]'
                                : 'bg-[#FFF5E0] text-[#8C4300]'
                            }`}
                          >
                            {r.status === 'liquidado' ? 'Liquidada' : `Vence ${r.dueDate}`}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#48606A]">{r.description}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <strong className="font-mono">{formatMxn(r.amountCents)}</strong>
                        {r.status !== 'liquidado' && branchId && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              setError(null);
                              setNotice(null);
                              try {
                                await apiClient.settleArAp(branchId, r.id);
                                await loadAll(branchId);
                                setNotice(
                                  `${r.kind === 'por_cobrar' ? 'Cobro' : 'Pago'} liquidado con ${r.counterparty} (${formatMxn(r.amountCents)}). Saldo del proveedor y flujo actualizados.`,
                                );
                              } catch (err) {
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : 'No se pudo liquidar la cuenta.',
                                );
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="rounded-lg bg-[#103D40] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0B2D30] disabled:opacity-50"
                          >
                            {r.kind === 'por_cobrar' ? 'Marcar cobrada' : 'Liquidar pago'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : activeTab === 'bancos' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Cuentas + Traspaso interno */}
            <section className="space-y-4 lg:col-span-6">
              <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Cuentas bancarias y bóvedas ({bankAccounts.length})
                </h2>
                {bankAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex items-center justify-between rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div>
                      <strong className="text-sm">{acc.name}</strong>
                      <div className="text-[11px] text-[#48606A]">
                        {acc.bankName} ···{acc.last4}
                      </div>
                    </div>
                    <div className="font-mono text-base font-extrabold text-[#103D40]">
                      {formatMxn(acc.balanceCents)}
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => void handleInternalTransfer(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <h3 className="text-sm font-extrabold text-[#162A32]">
                    Traspaso interno entre cuentas (no altera utilidad)
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={trfFromId}
                    onChange={(e) => setTrfFromId(e.target.value)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold"
                  >
                    {bankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        Origen: {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={trfToId}
                    onChange={(e) => setTrfToId(e.target.value)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold"
                  >
                    {bankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        Destino: {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={trfAmountMxn}
                    onChange={(e) => setTrfAmountMxn(e.target.value)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                  />
                  <input
                    type="text"
                    value={trfDesc}
                    onChange={(e) => setTrfDesc(e.target.value)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#103D40] text-xs font-bold text-white"
                >
                  Ejecutar traspaso interno
                </button>
              </form>
            </section>

            {/* Conciliación por archivo CSV (idempotente) */}
            <section className="space-y-4 lg:col-span-6">
              <form
                onSubmit={(e) => void handleImportBank(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <div className="flex items-center gap-2">
                  <Upload className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-sm font-extrabold text-[#162A32]">
                    Conciliación bancaria por archivo CSV (sin duplicados)
                  </h2>
                </div>
                <select
                  value={importBankId}
                  onChange={(e) => setImportBankId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  {bankAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      Cuenta: {a.name}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={4}
                  value={importCsv}
                  onChange={(e) => setImportCsv(e.target.value)}
                  className="w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-2.5 font-mono text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#BD400D] text-xs font-bold text-white"
                >
                  Importar y conciliar estado de cuenta
                </button>
              </form>

              <div className="space-y-1.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
                <h3 className="font-extrabold text-[#162A32]">
                  Movimientos bancarios recientes ({bankMovements.length})
                </h3>
                {bankMovements.slice(0, 8).map((m) => (
                  <div key={m.id} className="flex justify-between gap-2 text-[#48606A]">
                    <span>
                      [{m.type}] {m.bankAccountName} · {m.description}
                    </span>
                    <strong
                      className={`font-mono ${m.amountCents >= 0 ? 'text-[#0B6640]' : 'text-[#9B1C1C]'}`}
                    >
                      {m.amountCents >= 0 ? '+' : '-'}
                      {formatMxn(Math.abs(m.amountCents))}
                    </strong>
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : reports ? (
          /* REPORTES OPERATIVOS (10 VISTAS) */
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
              <h3 className="font-extrabold text-[#103D40]">1. Por canal</h3>
              {reports.byChannel.map((c) => (
                <div key={c.channel} className="mt-1.5 flex justify-between">
                  <span>
                    {c.channel} ({c.ordersCount})
                  </span>
                  <strong className="font-mono">{formatMxn(c.salesCents)}</strong>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
              <h3 className="font-extrabold text-[#103D40]">2. Por mesero</h3>
              {reports.byWaiter.map((w) => (
                <div key={w.waiterName} className="mt-1.5 flex justify-between">
                  <span>
                    {w.waiterName} ({w.ordersCount})
                  </span>
                  <strong className="font-mono">{formatMxn(w.salesCents)}</strong>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
              <h3 className="font-extrabold text-[#103D40]">3. Por producto</h3>
              {reports.byProduct.slice(0, 6).map((p) => (
                <div key={p.productName} className="mt-1.5 flex justify-between">
                  <span>
                    {p.quantity}× {p.productName}
                  </span>
                  <strong className="font-mono">{formatMxn(p.salesCents)}</strong>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
              <h3 className="font-extrabold text-[#103D40]">4. Por mesa y descuentos</h3>
              {reports.byTable.map((t) => (
                <div key={t.tableLabel} className="mt-1.5 flex justify-between">
                  <span>{t.tableLabel}</span>
                  <strong className="font-mono">{formatMxn(t.salesCents)}</strong>
                </div>
              ))}
              <div className="mt-2 flex justify-between border-t border-[#DFE5E8] pt-1.5 text-[#9B1C1C]">
                <span>Total descuentos otorgados</span>
                <strong className="font-mono">{formatMxn(reports.discountsTotalCents)}</strong>
              </div>
            </div>
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
              <h3 className="font-extrabold text-[#103D40]">5. Cocina, Inventario y Auditoría</h3>
              <div className="mt-1.5 space-y-1 text-[#48606A]">
                <div>
                  KDS: {reports.kitchenSummary.totalTickets} comandas ({reports.kitchenSummary.readyOrDelivered} listas/entregadas)
                </div>
                <div>
                  Inventario: {reports.inventorySummary.totalIngredients} ingredientes · Valor{' '}
                  <strong>{formatMxn(reports.inventorySummary.inventoryValueCents)}</strong>
                </div>
                <div>Eventos en auditoría: {reports.auditCount}</div>
              </div>
            </div>
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
              <h3 className="font-extrabold text-[#103D40]">6. Por sucursal y turno/caja</h3>
              {reports.byBranch.map((b) => (
                <div key={b.branchId} className="mt-1.5 flex justify-between">
                  <span>{b.branchName}</span>
                  <strong className="font-mono">{formatMxn(b.salesCents)}</strong>
                </div>
              ))}
              {reports.byShiftOrRegister.map((s, idx) => (
                <div key={idx} className="mt-1 flex justify-between text-[#48606A]">
                  <span>{s.label}</span>
                  <span className="font-mono">{formatMxn(s.salesCents)}</span>
                </div>
              ))}
            </div>

            {/* 7. Compras por categoría de proveedor */}
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs md:col-span-2 lg:col-span-1">
              <h3 className="font-extrabold text-[#103D40]">
                7. Compras por categoría de proveedor
              </h3>
              {!reports.purchasesByCategory || reports.purchasesByCategory.length === 0 ? (
                <p className="mt-2 text-[#48606A]">
                  Aún no hay compras registradas en esta sucursal.
                </p>
              ) : (
                <div className="mt-2 space-y-2">
                  {(() => {
                    const maxCat = Math.max(
                      1,
                      ...reports.purchasesByCategory.map((c) => c.totalCents),
                    );
                    return reports.purchasesByCategory.map((c) => (
                      <div key={c.category} className="space-y-1">
                        <div className="flex justify-between">
                          <span className="font-semibold text-[#162A32]">
                            {c.category} ({c.count})
                          </span>
                          <strong className="font-mono">{formatMxn(c.totalCents)}</strong>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2F4]">
                          <div
                            className="h-full rounded-full bg-[#103D40]"
                            style={{ width: `${Math.max(8, Math.round((c.totalCents / maxCat) * 100))}%` }}
                          />
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>

            {/* 8. Mapa de calor visual de mesas */}
            <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs md:col-span-2 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-extrabold text-[#103D40]">
                    8. Mapa de calor visual de mesas
                  </h3>
                  <p className="text-[11px] text-[#48606A]">
                    Intensidad de ventas y rotación por mesa en el salón.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#48606A]">
                  <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5">Sin ventas</span>
                  <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[#92400E]">Baja</span>
                  <span className="rounded bg-[#FDBA74] px-1.5 py-0.5 text-[#7C2D12]">Media</span>
                  <span className="rounded bg-[#BD400D] px-1.5 py-0.5 text-white">Alta</span>
                </div>
              </div>
              {!reports.tableHeatmap || reports.tableHeatmap.length === 0 ? (
                <p className="mt-2 text-[#48606A]">No hay mesas configuradas en esta sucursal.</p>
              ) : (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5">
                  {reports.tableHeatmap.map((t) => {
                    const tileClass =
                      t.intensity >= 70
                        ? 'border-[#9F350A] bg-[#BD400D] text-white'
                        : t.intensity >= 35
                          ? 'border-[#FB923C] bg-[#FDBA74] text-[#7C2D12]'
                          : t.intensity > 0
                            ? 'border-[#FCD34D] bg-[#FEF3C7] text-[#92400E]'
                            : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]';
                    return (
                      <div
                        key={t.tableLabel}
                        className={`rounded-xl border p-2.5 text-center ${tileClass}`}
                      >
                        <div className="truncate text-xs font-extrabold">{t.tableLabel}</div>
                        <div className="mt-1 font-mono text-xs font-bold">
                          {formatMxn(t.salesCents)}
                        </div>
                        <div className="text-[10px] opacity-80">{t.ordersCount} pedido(s)</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
