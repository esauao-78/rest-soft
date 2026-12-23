'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  type CleaningBranchSettings,
  type CleaningComplianceReport,
  type CleaningTask,
  type CleaningTaskType,
  type CleaningTemplate,
  type SessionContext,
} from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId } from '@/lib/api-client';

const TASK_TYPE_LABELS: Record<CleaningTaskType, string> = {
  apertura: 'Apertura',
  servicio: 'Durante servicio',
  cambio_turno: 'Cambio de turno',
  cierre: 'Cierre',
  profunda: 'Limpieza profunda',
  frecuencia: 'Por frecuencia',
  post_evento: 'Post-evento',
  mesa_liberada: 'Mesa liberada',
};

export default function OperacionLimpiezaPage() {
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [settings, setSettings] = useState<CleaningBranchSettings | null>(null);
  const [templates, setTemplates] = useState<CleaningTemplate[]>([]);
  const [tasks, setTasks] = useState<CleaningTask[]>([]);
  const [report, setReport] = useState<CleaningComplianceReport | null>(null);

  const [tplName, setTplName] = useState('');
  const [tplArea, setTplArea] = useState('Baños');
  const [tplType, setTplType] = useState<CleaningTaskType>('frecuencia');
  const [tplInterval, setTplInterval] = useState('120');
  const [tplStart, setTplStart] = useState('08:00');
  const [tplEnd, setTplEnd] = useState('14:00');
  const [tplVerify, setTplVerify] = useState(true);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async (targetBranchId: string, targetDate: string) => {
    const res = await apiClient.getCleaningOverview(targetBranchId, targetDate);
    setSettings(res.settings);
    setTemplates(res.templates);
    setTasks(res.tasks);
    setReport(res.report);
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        setSession(me.session);
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) {
          setError('No tienes una sucursal asignada.');
          setLoading(false);
          return;
        }
        setBranchId(branch.id);
        setBranchName(branch.name);
        await loadOverview(branch.id, date);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Error al cargar limpieza.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [date, loadOverview]);

  const isSupervisor =
    session?.role === 'owner' ||
    session?.role === 'manager' ||
    session?.operationalProfile?.allowedActions.includes('limpieza.supervisar');

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !tplName.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.createCleaningTemplate(branchId, {
        name: tplName.trim(),
        areaName: tplArea.trim() || 'General',
        taskType: tplType,
        intervalMinutes: tplInterval ? Number.parseInt(tplInterval, 10) : null,
        shiftStartTime: tplStart,
        shiftEndTime: tplEnd,
        requiresVerification: tplVerify,
      });
      setTplName('');
      await loadOverview(branchId, date);
      setNotice('Plantilla de limpieza creada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la plantilla.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateRotation = async () => {
    if (!branchId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.generateCleaningSchedule(branchId, { date });
      await loadOverview(branchId, date);
      setNotice(
        `Rotación ejecutada para ${date}: ${res.created.length} tarea(s) nuevas, ${res.skippedDuplicates} ya existentes.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la rotación.');
    } finally {
      setBusy(false);
    }
  };

  const handleTaskAction = async (
    taskId: string,
    action: 'start' | 'complete' | 'approve' | 'reject',
  ) => {
    if (!branchId) return;
    let rejectionReason: string | undefined;
    if (action === 'reject') {
      const input = window.prompt('Motivo de devolución para corrección:');
      if (!input?.trim()) return;
      rejectionReason = input.trim();
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.transitionCleaningTask(branchId, taskId, action, { rejectionReason });
      await loadOverview(branchId, date);
      setNotice('Estado de tarea actualizado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la tarea.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAutoTable = async () => {
    if (!branchId || !settings) return;
    setBusy(true);
    try {
      const res = await apiClient.updateCleaningSettings(branchId, {
        autoCleanOnTableFree: !settings.autoCleanOnTableFree,
      });
      setSettings(res.settings);
      setNotice(
        `Limpieza automática al liberar mesa: ${res.settings.autoCleanOnTableFree ? 'ACTIVADA' : 'DESACTIVADA'}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-12 text-[#162A32]">
      <header className="border-b border-[#DFE5E8] bg-[#103D40] px-4 py-3 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Link
              href="/operacion/mesas"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 hover:bg-white/25"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-sm font-extrabold">
                Roles de Limpieza y Supervisión · {branchName || 'Sucursal'}
              </h1>
              <p className="text-[11px] text-white/75">
                Planificador, rotación automática, QR por área y limpieza de mesas.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-9 rounded-xl bg-white/15 px-3 text-xs font-bold text-white"
            />
            {isSupervisor && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGenerateRotation()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 text-xs font-extrabold text-white hover:bg-[#9F350A] disabled:opacity-50"
              >
                <Calendar className="h-3.5 w-3.5" />
                Generar rotación hoy
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-[#9B1C1C]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-[#0B6640]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#DFE5E8] bg-white p-12 text-xs text-[#48606A]">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            Cargando tareas de limpieza…
          </div>
        ) : (
          <>
            {/* KPIs */}
            {report && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                  <div className="text-[10px] font-bold uppercase text-[#48606A]">Cumplimiento</div>
                  <div className="mt-1 font-mono text-2xl font-black text-[#0B6640]">
                    {report.compliancePct}%
                  </div>
                </div>
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                  <div className="text-[10px] font-bold uppercase text-[#48606A]">Aprobadas</div>
                  <div className="mt-1 font-mono text-2xl font-black text-[#103D40]">
                    {report.approved}/{report.totalTasks}
                  </div>
                </div>
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                  <div className="text-[10px] font-bold uppercase text-[#48606A]">Por verificar</div>
                  <div className="mt-1 font-mono text-2xl font-black text-sky-700">
                    {report.awaitingVerification}
                  </div>
                </div>
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                  <div className="text-[10px] font-bold uppercase text-[#48606A]">Atrasadas</div>
                  <div className="mt-1 font-mono text-2xl font-black text-[#9B1C1C]">
                    {report.delayed}
                  </div>
                </div>
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3">
                  <div className="text-[10px] font-bold uppercase text-[#48606A]">Sin cubrir</div>
                  <div className="mt-1 font-mono text-2xl font-black text-amber-700">
                    {report.uncovered}
                  </div>
                </div>
              </div>
            )}

            {/* Toggle limpieza de mesas */}
            {isSupervisor && settings && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DFE5E8] bg-white p-4">
                <div>
                  <div className="text-sm font-extrabold text-[#103D40]">
                    Limpieza automática al liberar mesa
                  </div>
                  <p className="text-xs text-[#48606A]">
                    Al cobrar/liberar una mesa cambia automáticamente a «En limpieza» y regresa a
                    «Disponible» al aprobarse la tarea (sin bloquear cobros).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleAutoTable()}
                  className={`h-10 rounded-xl px-4 text-xs font-extrabold text-white ${
                    settings.autoCleanOnTableFree ? 'bg-[#0B6640]' : 'bg-[#48606A]'
                  }`}
                >
                  {settings.autoCleanOnTableFree ? 'Activada ✓' : 'Desactivada'}
                </button>
              </div>
            )}

            {/* Tareas del día */}
            <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#BD400D]" />
                <h2 className="text-sm font-extrabold">
                  Tareas del {date} ({tasks.length})
                </h2>
              </div>

              {tasks.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#DFE5E8] bg-[#F6F7F9] p-6 text-center text-xs text-[#48606A]">
                  No hay tareas programadas para esta fecha. Crea una plantilla abajo y presiona
                  «Generar rotación hoy».
                </p>
              ) : (
                <div className="space-y-2">
                  {tasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-[#103D40]">
                            {t.scheduledTime}
                          </span>
                          <span className="text-sm font-extrabold text-[#162A32]">
                            {t.templateName}
                          </span>
                          <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-[#48606A]">
                            {t.areaName} · {TASK_TYPE_LABELS[t.taskType]}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                              t.status === 'aprobada'
                                ? 'bg-emerald-100 text-emerald-800'
                                : t.status === 'devuelta'
                                  ? 'bg-red-100 text-red-800'
                                  : t.status === 'por_verificar'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {t.status.replace('_', ' ')}
                          </span>
                          {t.delayed && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              <Clock className="h-3 w-3" /> Atrasada
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-[#48606A]">
                          Responsable:{' '}
                          <strong>{t.uncovered ? 'SIN CUBRIR' : t.assignedUserName}</strong>
                          {t.substituteUserName && ` · Suplente: ${t.substituteUserName}`}
                          {t.rejectionReason && (
                            <span className="ml-2 font-bold text-[#9B1C1C]">
                              Motivo devolución: {t.rejectionReason}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {(t.status === 'pendiente' || t.status === 'devuelta') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleTaskAction(t.id, 'start')}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                          >
                            <Play className="h-3 w-3" /> Iniciar
                          </button>
                        )}
                        {(t.status === 'pendiente' ||
                          t.status === 'en_curso' ||
                          t.status === 'devuelta') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleTaskAction(t.id, 'complete')}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0B6640] px-3 text-xs font-bold text-white"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Completar
                          </button>
                        )}
                        {isSupervisor && t.status === 'por_verificar' && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleTaskAction(t.id, 'approve')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0B6640] px-3 text-xs font-bold text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Aprobar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleTaskAction(t.id, 'reject')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#9B1C1C] px-3 text-xs font-bold text-white"
                            >
                              <XCircle className="h-3 w-3" /> Devolver
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Plantillas de limpieza */}
            {isSupervisor && (
              <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold">
                  Plantillas de limpieza y QR por área ({templates.length})
                </h2>
                <form
                  onSubmit={(e) => void handleCreateTemplate(e)}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-dashed border-[#DFE5E8] bg-[#F6F7F9] p-3 sm:grid-cols-6"
                >
                  <input
                    type="text"
                    required
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="Ej. Limpieza de baños *"
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs sm:col-span-2"
                  />
                  <input
                    type="text"
                    required
                    value={tplArea}
                    onChange={(e) => setTplArea(e.target.value)}
                    placeholder="Área (Baños, Cocina…)"
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                  />
                  <select
                    value={tplType}
                    onChange={(e) => setTplType(e.target.value as CleaningTaskType)}
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
                  >
                    {(Object.keys(TASK_TYPE_LABELS) as CleaningTaskType[]).map((k) => (
                      <option key={k} value={k}>
                        {TASK_TYPE_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0"
                    value={tplInterval}
                    onChange={(e) => setTplInterval(e.target.value)}
                    placeholder="Cada N min (120)"
                    title="Intervalo en minutos (ej. 120 = cada 2 horas)"
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> Plantilla
                  </button>
                  <div className="flex flex-wrap items-center gap-3 text-xs sm:col-span-6">
                    <label className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold text-[#48606A]">Turno:</span>
                      <input
                        type="time"
                        value={tplStart}
                        onChange={(e) => setTplStart(e.target.value)}
                        className="h-8 rounded border border-[#DFE5E8] bg-white px-2 text-xs"
                      />
                      <span>a</span>
                      <input
                        type="time"
                        value={tplEnd}
                        onChange={(e) => setTplEnd(e.target.value)}
                        className="h-8 rounded border border-[#DFE5E8] bg-white px-2 text-xs"
                      />
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={tplVerify}
                        onChange={(e) => setTplVerify(e.target.checked)}
                      />
                      Requiere verificación de supervisor
                    </label>
                  </div>
                </form>

                {templates.length > 0 && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {templates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="flex items-center justify-between rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-extrabold text-[#162A32]">{tpl.name}</div>
                          <div className="text-[11px] text-[#48606A]">
                            {tpl.areaName} · {tpl.shiftStartTime}–{tpl.shiftEndTime}
                            {tpl.intervalMinutes ? ` · cada ${tpl.intervalMinutes} min` : ''}
                          </div>
                        </div>
                        <code className="rounded bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-[#103D40]">
                          QR: {tpl.qrCodeToken}
                        </code>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
