'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  DatabaseBackup,
  Gauge,
  HardDrive,
  Lock,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { formatMxn, type OpsStatusOverview } from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';

type OpsTab = 'salud' | 'respaldos' | 'resiliencia';

export default function OperacionesSeguridadPage() {
  const [activeTab, setActiveTab] = useState<OpsTab>('salud');
  const [overview, setOverview] = useState<OpsStatusOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Parámetros de prueba de carga y rollback
  const [benchCompanies, setBenchCompanies] = useState('10');
  const [benchOperators, setBenchOperators] = useState('5');
  const [rollbackReason, setRollbackReason] = useState(
    'Reversión preventiva tras verificación en pruebas',
  );

  const loadOverview = useCallback(async () => {
    setError(null);
    try {
      const res = await apiClient.getOpsOverview();
      setOverview(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Inicia sesión como Dueño o Gerente para acceder al panel de Seguridad y Recuperación.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleCreateBackup = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.createOpsBackup();
      setNotice(
        `Copia cifrada ${res.backup.id} creada (${res.backup.sizeBytes} bytes, AES-256-GCM, SHA-256 ${res.backup.sha256.slice(0, 12)}...).`,
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el respaldo cifrado.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreDrill = async (backupId: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.runOpsRestoreDrill(backupId);
      setNotice(
        `Simulacro completado en ${res.drill.targetDatabase} (${res.drill.durationMs} ms): saldos cuadrados con diferencia de ${formatMxn(res.drill.discrepancyCents)}.`,
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error en simulacro de restauración.');
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateResilience = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.simulateOpsResilience();
      setNotice(
        `Resiliencia verificada: reinicio Worker (${res.simulation.workerRestartRecoveryMs} ms) y reconexión Redis (${res.simulation.redisReconnectRecoveryMs} ms). Perdidos: ${res.simulation.lostEvents}, duplicados: ${res.simulation.duplicateEvents}.`,
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al simular contingencia.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunLoadBenchmark = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.runOpsLoadBenchmark({
        companies: Number.parseInt(benchCompanies, 10) || 10,
        operatorsPerCompany: Number.parseInt(benchOperators, 10) || 5,
        roundsPerOperator: 4,
      });
      setNotice(
        `Prueba de carga completada (${res.benchmark.totalConcurrentOperators} operadores concurrentes): p95 = ${res.benchmark.p95Ms} ms (objetivo < ${res.benchmark.p95TargetMs} ms), errores = ${res.benchmark.errorsCount}, duplicados = ${res.benchmark.duplicateOrders}.`,
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ejecutar la prueba de carga.');
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.rollbackOpsDeployment(rollbackReason);
      setNotice(
        `Rollback controlado completado hacia versión ${res.deployment.currentVersion}. Salud verificada.`,
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ejecutar el rollback.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Mesas</span>
          </Link>
          <div>
            <h1 className="text-sm font-bold sm:text-base">
              Seguridad, Despliegue y Recuperación · Fase 15
            </h1>
            <p className="text-[11px] text-white/80">
              Contenedores sin privilegios · EasyPanel · Respaldos AES-256-GCM · PITR · Pruebas de carga
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/plataforma"
            className="inline-flex min-h-[38px] items-center rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            Panel SaaS
          </Link>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={busy}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/25"
            aria-label="Actualizar estado operativo"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3.5 text-sm font-semibold text-[#9B1C1C]"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              {error}
            </span>
            <Link
              href="/acceso"
              className="rounded-lg bg-[#9B1C1C] px-3 py-1.5 text-xs font-bold text-white"
            >
              Ir a iniciar sesión
            </Link>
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

        {/* Advertencia permanente de punto único de fallo (SPOF) */}
        {overview && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <strong>Aviso de arquitectura (SPOF):</strong> {overview.recovery.singleVpsRiskNotice}
            </div>
          </div>
        )}

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Secciones de seguridad y recuperación"
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'salud'}
            onClick={() => setActiveTab('salud')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'salud'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>Salud, Seguridad y Alertas</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'respaldos'}
            onClick={() => setActiveTab('respaldos')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'respaldos'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <DatabaseBackup className="h-4 w-4" aria-hidden="true" />
            <span>Copias Cifradas, PITR y Restauración ({overview?.backups.length ?? 0})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'resiliencia'}
            onClick={() => setActiveTab('resiliencia')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'resiliencia'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Gauge className="h-4 w-4" aria-hidden="true" />
            <span>Resiliencia, Carga (10×5) y Rollback</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Verificando salud de servicios, alertas y objetivos de recuperación...
          </div>
        ) : overview && activeTab === 'salud' ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Comprobación de salud */}
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#162A32]">
                  <Server className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  Comprobación de salud (/api/v1/health/ready)
                </h2>
                <span className="rounded-full bg-[#E8F7F0] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0B6640]">
                  {overview.health.environment.toUpperCase()} · {overview.health.releaseVersion}
                </span>
              </div>
              <div className="space-y-2">
                {overview.health.components.map((c) => (
                  <div
                    key={c.name}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-[#162A32]">{c.name}</div>
                      <div className="text-[11px] text-[#48606A]">{c.detail}</div>
                    </div>
                    <div className="text-right font-mono">
                      <span className="rounded bg-[#E8F7F0] px-2 py-0.5 text-[10px] font-bold text-[#0B6640]">
                        {c.status.toUpperCase()}
                      </span>
                      <div className="mt-0.5 text-[11px] text-[#48606A]">{c.latencyMs} ms</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Controles de seguridad */}
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-6">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#162A32]">
                <ShieldCheck className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                Controles de seguridad y endurecimiento (EasyPanel)
              </h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                {[
                  {
                    label: 'Contenedores sin privilegios (UID 1001)',
                    ok: overview.deployment.nonRootContainer,
                  },
                  {
                    label: 'Red privada para Postgres y Redis',
                    ok: overview.deployment.privateNetworkEnforced,
                  },
                  {
                    label: 'Errores y logs sin datos personales (PII)',
                    ok: overview.deployment.piiScrubbingEnabled,
                  },
                  {
                    label: 'Migraciones compatibles (expand/contract)',
                    ok: overview.deployment.migrationsCompatible,
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0]/60 p-3 font-semibold text-[#0B6640]"
                  >
                    <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </div>
                ))}
              </div>

              <h3 className="pt-2 text-xs font-extrabold uppercase text-[#48606A]">
                Alertas operativas monitoreadas
              </h3>
              <div className="space-y-2">
                {overview.alerts.map((a) => (
                  <div
                    key={a.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
                      a.severity === 'ok'
                        ? 'border-[#DFE5E8] bg-[#F6F7F9]'
                        : 'border-amber-300 bg-amber-50'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-[#162A32]">{a.title}</div>
                      <div className="text-[11px] text-[#48606A]">{a.detail}</div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="font-bold text-[#103D40]">{a.metricValue}</div>
                      <div className="text-[10px] text-[#48606A]">{a.threshold}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : overview && activeTab === 'respaldos' ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Objetivos RPO/RTO y creación de respaldo */}
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-5">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#162A32]">
                <HardDrive className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                Objetivos de recuperación (RPO / RTO) y PITR
              </h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-[#F6F7F9] p-3">
                  <div className="text-[#48606A]">RPO objetivo</div>
                  <div className="font-mono text-lg font-extrabold text-[#103D40]">
                    ≤ {overview.recovery.rpoTargetMinutes} min
                  </div>
                </div>
                <div className="rounded-xl bg-[#F6F7F9] p-3">
                  <div className="text-[#48606A]">RTO objetivo</div>
                  <div className="font-mono text-lg font-extrabold text-[#103D40]">
                    ≤ {overview.recovery.rtoTargetMinutes} min
                  </div>
                </div>
              </div>
              <div className="space-y-1 rounded-xl border border-[#DFE5E8] bg-[#FAFBFD] p-3 text-xs text-[#48606A]">
                <div>
                  <strong>PITR (archivado WAL):</strong>{' '}
                  {overview.recovery.pitrEnabled ? 'Activo' : 'Inactivo'} (retención{' '}
                  {overview.recovery.walRetentionHours} h)
                </div>
                <div>
                  <strong>Destino fuera del VPS:</strong>{' '}
                  <span className="font-mono">{overview.recovery.offsiteDestination}</span>
                </div>
                <div>
                  <strong>Cifrado:</strong> {overview.recovery.encryptionAlgorithm} + SHA-256
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCreateBackup()}
                className="min-h-[44px] w-full rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
              >
                Generar copia cifrada fuera del VPS ahora
              </button>

              {overview.lastRestoreDrill && (
                <div className="space-y-1 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3.5 text-xs text-[#0B6640]">
                  <div className="font-extrabold">
                    Último simulacro en base separada: {overview.lastRestoreDrill.balanceMatched ? 'CUADRADO ($0 diferencia)' : 'CON DIFERENCIA'}
                  </div>
                  <div>Base destino: {overview.lastRestoreDrill.targetDatabase}</div>
                  <div>
                    Empresas: {overview.lastRestoreDrill.restoredOrganizationsCount} /{' '}
                    {overview.lastRestoreDrill.sourceOrganizationsCount} · Pagos:{' '}
                    {formatMxn(overview.lastRestoreDrill.restoredPaymentsTotalCents)}
                  </div>
                  <div>
                    Duración: {overview.lastRestoreDrill.durationMs} ms · Cumple RTO:{' '}
                    {overview.lastRestoreDrill.meetsRtoTarget ? 'Sí' : 'No'}
                  </div>
                </div>
              )}
            </section>

            {/* Lista de respaldos cifrados */}
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-7">
              <h2 className="text-sm font-extrabold text-[#162A32]">
                Copias cifradas disponibles ({overview.backups.length})
              </h2>
              {overview.backups.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DFE5E8] p-6 text-center text-xs text-[#48606A]">
                  Aún no hay copias cifradas en esta sesión. Pulsa{' '}
                  <strong>«Generar copia cifrada fuera del VPS ahora»</strong> para crear una y
                  correr el simulacro de restauración.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {overview.backups.map((b) => (
                    <div
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="font-mono text-[#103D40]">{b.id}</strong>
                          <span className="rounded bg-[#E8F7F0] px-2 py-0.5 text-[10px] font-bold text-[#0B6640]">
                            {b.encryption} · {b.status}
                          </span>
                        </div>
                        <div className="truncate font-mono text-[11px] text-[#48606A]">
                          {b.destination}
                        </div>
                        <div className="text-[11px] text-[#48606A]">
                          {b.organizationsCount} empresa(s) · {b.ordersCount} pedido(s) · Saldos:{' '}
                          {formatMxn(b.paymentsTotalCents)} · {b.sizeBytes} bytes
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRestoreDrill(b.id)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#103D40] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0B2D30] disabled:opacity-50"
                      >
                        Simulacro de restauración
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : overview && activeTab === 'resiliencia' ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Prueba de carga multiempresa */}
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-7">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#162A32]">
                <Gauge className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                Prueba de carga multiempresa (Objetivo p95 &lt; 800 ms, 0 perdidos/duplicados)
              </h2>
              <form
                onSubmit={(e) => void handleRunLoadBenchmark(e)}
                className="grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                <label className="text-xs font-bold text-[#48606A]">
                  Empresas ficticias
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={benchCompanies}
                    onChange={(e) => setBenchCompanies(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-xs text-[#162A32]"
                  />
                </label>
                <label className="text-xs font-bold text-[#48606A]">
                  Operadores / empresa
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={benchOperators}
                    onChange={(e) => setBenchOperators(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-xs text-[#162A32]"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-10 w-full rounded-xl bg-[#BD400D] px-4 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                  >
                    Ejecutar prueba de carga
                  </button>
                </div>
              </form>

              {overview.lastLoadBenchmark && (
                <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>
                      Resultado: {overview.lastLoadBenchmark.fictionalCompanies} empresas ×{' '}
                      {overview.lastLoadBenchmark.operatorsPerCompany} operadores (
                      {overview.lastLoadBenchmark.operationsExecuted} ops en{' '}
                      {overview.lastLoadBenchmark.durationMs} ms)
                    </strong>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        overview.lastLoadBenchmark.meetsObjective
                          ? 'bg-[#E8F7F0] text-[#0B6640]'
                          : 'bg-[#FFF2F2] text-[#9B1C1C]'
                      }`}
                    >
                      {overview.lastLoadBenchmark.meetsObjective
                        ? 'CUMPLE OBJETIVO'
                        : 'FUERA DE OBJETIVO'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono sm:grid-cols-4">
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[10px] text-[#48606A]">Latencia p50</div>
                      <div className="font-bold">{overview.lastLoadBenchmark.p50Ms} ms</div>
                    </div>
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[10px] text-[#48606A]">Latencia p95</div>
                      <div className="font-bold text-[#0B6640]">
                        {overview.lastLoadBenchmark.p95Ms} ms
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[10px] text-[#48606A]">Errores / Perdidos</div>
                      <div className="font-bold">
                        {overview.lastLoadBenchmark.errorsCount} /{' '}
                        {overview.lastLoadBenchmark.lostOrders}
                      </div>
                    </div>
                    <div className="rounded-lg bg-white p-2">
                      <div className="text-[10px] text-[#48606A]">Duplicados</div>
                      <div className="font-bold">{overview.lastLoadBenchmark.duplicateOrders}</div>
                    </div>
                  </div>
                  <div className="text-[11px] text-[#48606A]">
                    <strong>Hardware medido:</strong> {overview.lastLoadBenchmark.hardware.cpuModel}{' '}
                    ({overview.lastLoadBenchmark.hardware.cpuCores} hilos,{' '}
                    {overview.lastLoadBenchmark.hardware.totalMemoryGb} GB RAM,{' '}
                    {overview.lastLoadBenchmark.hardware.platform}, Node{' '}
                    {overview.lastLoadBenchmark.hardware.nodeVersion})
                  </div>
                  <div className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-950">
                    {overview.lastLoadBenchmark.capacityDisclaimer}
                  </div>
                </div>
              )}
            </section>

            {/* Resiliencia Worker/Redis + Rollback */}
            <section className="space-y-4 lg:col-span-5">
              <div className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-5">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Simulacro: Reinicio de Worker y Desconexión de Redis
                </h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSimulateResilience()}
                  className="min-h-[40px] w-full rounded-xl bg-[#103D40] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B2D30] disabled:opacity-50"
                >
                  Simular reinicio de Worker y corte Redis
                </button>
                {overview.lastResilienceSimulation && (
                  <div className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-xs text-[#0B6640]">
                    <div className="font-bold">
                      Estado: {overview.lastResilienceSimulation.passed ? 'PASÓ (0 pérdidas, 0 duplicados)' : 'FALLÓ'}
                    </div>
                    <div>
                      Recuperación Worker: {overview.lastResilienceSimulation.workerRestartRecoveryMs} ms ·
                      Redis: {overview.lastResilienceSimulation.redisReconnectRecoveryMs} ms
                    </div>
                    <div>
                      Eventos procesados: {overview.lastResilienceSimulation.processedJobsAfterRecovery} /{' '}
                      {overview.lastResilienceSimulation.queuedJobsBeforeFault}
                    </div>
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => void handleRollback(e)}
                className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-5"
              >
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#162A32]">
                  <RotateCcw className="h-4 w-4 text-[#BD400D]" aria-hidden="true" />
                  Reversión controlada de despliegue (Rollback)
                </h2>
                <div className="text-xs text-[#48606A]">
                  Versión activa: <strong className="font-mono">{overview.deployment.currentVersion}</strong> ·
                  Anterior: <strong className="font-mono">{overview.deployment.previousVersion}</strong>
                </div>
                <input
                  type="text"
                  required
                  value={rollbackReason}
                  onChange={(e) => setRollbackReason(e.target.value)}
                  placeholder="Motivo auditado del rollback"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] w-full rounded-xl border border-[#BD400D] bg-white px-4 py-2 text-xs font-bold text-[#BD400D] hover:bg-[#FFF5F0] disabled:opacity-50"
                >
                  Ejecutar rollback a {overview.deployment.previousVersion}
                </button>
              </form>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
