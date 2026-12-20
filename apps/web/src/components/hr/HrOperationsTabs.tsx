'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  formatMxn,
  type HrEmployeeView,
  type HrIncidentKind,
  type HrIncidentsOverviewResponse,
  type HrPayrollFrequency,
  type HrPayrollOverviewResponse,
  type HrSchedulesOverviewResponse,
  type HrShiftKind,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

interface Props {
  branchId: string;
  tab: 'horarios' | 'incidencias' | 'nomina';
  employees: HrEmployeeView[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function HrOperationsTabs({
  branchId,
  tab,
  employees,
  onNotice,
  onError,
}: Props) {
  const [schedulesOv, setSchedulesOv] = useState<HrSchedulesOverviewResponse | null>(null);
  const [incidentsOv, setIncidentsOv] = useState<HrIncidentsOverviewResponse | null>(null);
  const [payrollOv, setPayrollOv] = useState<HrPayrollOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);

  // Horarios forms
  const [weekStart, setWeekStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedScheduleId, setSelectedScheduleId] = useState('');
  const [asgEmpId, setAsgEmpId] = useState('');
  const [asgDate, setAsgDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [asgKind, setAsgKind] = useState<HrShiftKind>('fijo');
  const [asgStart, setAsgStart] = useState('09:00');
  const [asgEnd, setAsgEnd] = useState('17:00');

  // Incidencias / Vacaciones forms
  const [incEmpId, setIncEmpId] = useState('');
  const [incKind, setIncKind] = useState<HrIncidentKind>('horas_extra');
  const [incDate, setIncDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [incUnits, setIncUnits] = useState('2');
  const [incNotes, setIncNotes] = useState('');
  const [vacEmpId, setVacEmpId] = useState('');
  const [vacStart, setVacStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [vacEnd, setVacEnd] = useState(() => new Date().toISOString().slice(0, 10));

  // Propinas / Nómina forms
  const [tipTotalMxn, setTipTotalMxn] = useState('5000');
  const [tipPolicy, setTipPolicy] = useState('Reparto equitativo / puntos');
  const [payFreq, setPayFreq] = useState<HrPayrollFrequency>('quincenal');
  const [payStart, setPayStart] = useState('2026-12-01');
  const [payEnd, setPayEnd] = useState('2026-12-15');

  const refresh = useCallback(async () => {
    try {
      if (tab === 'horarios') {
        const res = await apiClient.getHrSchedulesOverview(branchId);
        setSchedulesOv(res);
        if (res.schedules[0] && !selectedScheduleId) {
          setSelectedScheduleId(res.schedules[0].id);
        }
      } else if (tab === 'incidencias') {
        const res = await apiClient.getHrIncidentsOverview(branchId);
        setIncidentsOv(res);
      } else {
        const res = await apiClient.getHrPayrollOverview(branchId);
        setPayrollOv(res);
      }
    } catch (err) {
      if (tab === 'horarios') setSchedulesOv(null);
      if (tab === 'incidencias') setIncidentsOv(null);
      if (tab === 'nomina') setPayrollOv(null);
      onError(err instanceof Error ? err.message : 'Módulo no habilitado en tu plan.');
    }
  }, [branchId, tab, selectedScheduleId, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const first = employees[0]?.employment.id ?? '';
    if (!asgEmpId && first) setAsgEmpId(first);
    if (!incEmpId && first) setIncEmpId(first);
    if (!vacEmpId && first) setVacEmpId(first);
  }, [employees, asgEmpId, incEmpId, vacEmpId]);

  if (tab === 'horarios') {
    if (!schedulesOv) {
      return (
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-center text-xs text-[#48606A]">
          Habilita el módulo <strong>rh.horarios</strong> desde <code>/plataforma</code> para usar Horarios Laborales.
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="space-y-4 lg:col-span-6">
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-3">
            <h2 className="text-sm font-extrabold">
              Horarios semanales ({schedulesOv.schedules.length})
            </h2>
            <div className="flex gap-2">
              <input
                type="date"
                value={weekStart}
                onChange={(e) => setWeekStart(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
              />
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await apiClient.createHrSchedule(branchId, {
                      weekStartDate: weekStart,
                    });
                    setSelectedScheduleId(r.schedule.id);
                    onNotice(`Horario borrador creado (${r.schedule.label}).`);
                    await refresh();
                  } catch (e) {
                    onError(e instanceof Error ? e.message : 'Error al crear horario.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="h-9 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
              >
                + Nueva semana
              </button>
            </div>
            {schedulesOv.schedules.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] p-3 text-xs"
              >
                <div>
                  <strong>{s.label}</strong> ·{' '}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      s.status === 'publicado'
                        ? 'bg-[#E8F7F0] text-[#0B6640]'
                        : 'bg-[#FFF5E0] text-[#8C4300]'
                    }`}
                  >
                    {s.status.toUpperCase()}
                  </span>
                </div>
                {s.status === 'borrador' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await apiClient.publishHrSchedule(branchId, s.id);
                        onNotice(`Horario ${s.label} publicado con autorización.`);
                        await refresh();
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-lg bg-[#BD400D] px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Publicar
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2">
            <h3 className="text-xs font-extrabold text-[#103D40]">
              Propuesta IA de cobertura (demanda POS + reservas)
            </h3>
            <p className="text-[11px] text-[#48606A]">
              {schedulesOv.aiCoverageProposal.sourceNote}
            </p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {schedulesOv.aiCoverageProposal.recommendedStaffPerDay.map((d) => (
                <div key={d.date} className="rounded-lg bg-[#F6F7F9] p-2 text-[11px]">
                  <div className="font-mono font-bold">{d.date.slice(5)}</div>
                  <div>{d.recommendedStaff} pers. (~{d.expectedOrders} ped.)</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-4 lg:col-span-6">
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2.5">
            <h2 className="text-sm font-extrabold">
              Asignar turno (fijo, nocturno que cruza medianoche o partido)
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={selectedScheduleId}
                onChange={(e) => setSelectedScheduleId(e.target.value)}
                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
              >
                <option value="">Selecciona semana...</option>
                {schedulesOv.schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <select
                value={asgEmpId}
                onChange={(e) => setAsgEmpId(e.target.value)}
                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
              >
                {employees.map((e) => (
                  <option key={e.employment.id} value={e.employment.id}>
                    {e.employment.employeeCode} · {e.person.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <input
                type="date"
                value={asgDate}
                onChange={(e) => setAsgDate(e.target.value)}
                className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
              />
              <select
                value={asgKind}
                onChange={(e) => setAsgKind(e.target.value as HrShiftKind)}
                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
              >
                <option value="fijo">Fijo</option>
                <option value="nocturno">Nocturno</option>
                <option value="rotativo">Rotativo</option>
                <option value="partido">Partido</option>
              </select>
              <input
                type="time"
                value={asgStart}
                onChange={(e) => setAsgStart(e.target.value)}
                className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
              />
              <input
                type="time"
                value={asgEnd}
                onChange={(e) => setAsgEnd(e.target.value)}
                className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
              />
            </div>
            <button
              type="button"
              disabled={busy || !selectedScheduleId || !asgEmpId}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await apiClient.addHrShiftAssignment(branchId, {
                    scheduleId: selectedScheduleId,
                    employmentId: asgEmpId,
                    date: asgDate,
                    shiftKind: asgKind,
                    startTime: asgStart,
                    endTime: asgEnd,
                  });
                  onNotice(
                    `Turno asignado (${Math.round(r.assignment.durationMinutes / 60)} h${
                      r.assignment.crossesMidnight ? ' · cruza medianoche' : ''
                    }).`,
                  );
                  await refresh();
                } catch (e) {
                  onError(e instanceof Error ? e.message : 'Conflicto al asignar turno.');
                } finally {
                  setBusy(false);
                }
              }}
              className="h-9 w-full rounded-lg bg-[#BD400D] text-xs font-bold text-white disabled:opacity-50"
            >
              Asignar turno
            </button>

            <div className="space-y-1.5 pt-2">
              {schedulesOv.assignments.map((a) => (
                <div
                  key={a.id}
                  className="flex justify-between rounded-lg bg-[#F6F7F9] px-3 py-2 text-xs"
                >
                  <span>
                    <strong>{a.employeeCode}</strong> · {a.date} ({a.startTime}–{a.endTime}
                    {a.crossesMidnight ? ' +1d' : ''})
                  </span>
                  <span className="font-mono font-bold text-[#103D40]">
                    {(a.durationMinutes / 60).toFixed(1)} h
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (tab === 'incidencias') {
    if (!incidentsOv) {
      return (
        <div className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-center text-xs text-[#48606A]">
          Habilita el módulo <strong>rh.incidencias</strong> desde <code>/plataforma</code> para gestionar Incidencias y Vacaciones.
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-6">
          <h2 className="text-sm font-extrabold">
            Incidencias ({incidentsOv.incidents.length}) — tolerancia {incidentsOv.policy.lateToleranceMinutes} min (sin descuentos automáticos)
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={incEmpId}
              onChange={(e) => setIncEmpId(e.target.value)}
              className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
            >
              {employees.map((e) => (
                <option key={e.employment.id} value={e.employment.id}>
                  {e.employment.employeeCode} · {e.person.fullName}
                </option>
              ))}
            </select>
            <select
              value={incKind}
              onChange={(e) => setIncKind(e.target.value as HrIncidentKind)}
              className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
            >
              <option value="horas_extra">Horas extra</option>
              <option value="justificante">Justificante</option>
              <option value="incapacidad_imss">Incapacidad IMSS</option>
              <option value="permiso_con_goce">Permiso con goce</option>
              <option value="permiso_sin_goce">Permiso sin goce</option>
              <option value="salida_olvidada_revision">Salida olvidada (revisión)</option>
              <option value="falta_confirmada">Falta confirmada</option>
            </select>
            <input
              type="date"
              value={incDate}
              onChange={(e) => setIncDate(e.target.value)}
              className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
            />
            <input
              type="number"
              step="0.5"
              value={incUnits}
              onChange={(e) => setIncUnits(e.target.value)}
              placeholder="Horas / días"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2 font-mono text-xs"
            />
          </div>
          <input
            type="text"
            value={incNotes}
            onChange={(e) => setIncNotes(e.target.value)}
            placeholder="Motivo / comentario"
            className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
          />
          <button
            type="button"
            disabled={busy || !incEmpId}
            onClick={async () => {
              setBusy(true);
              try {
                await apiClient.createHrIncident(branchId, {
                  employmentId: incEmpId,
                  kind: incKind,
                  date: incDate,
                  hoursOrUnits: Number.parseFloat(incUnits) || 0,
                  notes: incNotes,
                });
                setIncNotes('');
                onNotice('Incidencia registrada (pendiente de aprobación).');
                await refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="h-9 w-full rounded-lg bg-[#103D40] text-xs font-bold text-white"
          >
            Registrar incidencia
          </button>

          <div className="space-y-1.5 pt-2">
            {incidentsOv.incidents.map((inc) => (
              <div
                key={inc.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] p-2.5 text-xs"
              >
                <div>
                  <strong>{inc.employeeCode}</strong> · {inc.kind} ({inc.date}) ·{' '}
                  <span className="font-bold">{inc.status}</span>
                </div>
                {inc.status === 'pendiente' && (
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiClient.decideHrIncident(branchId, inc.id, 'aprobado');
                        await refresh();
                      }}
                      className="rounded bg-[#0B6640] px-2 py-1 text-[10px] font-bold text-white"
                    >
                      Aprobar
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiClient.decideHrIncident(branchId, inc.id, 'rechazado');
                        await refresh();
                      }}
                      className="rounded bg-[#9B1C1C] px-2 py-1 text-[10px] font-bold text-white"
                    >
                      Rechazar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-6">
          <h2 className="text-sm font-extrabold">
            Vacaciones y saldos ({incidentsOv.vacationBalances.length})
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              value={vacEmpId}
              onChange={(e) => setVacEmpId(e.target.value)}
              className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
            >
              {employees.map((e) => (
                <option key={e.employment.id} value={e.employment.id}>
                  {e.employment.employeeCode} · {e.person.fullName}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={vacStart}
              onChange={(e) => setVacStart(e.target.value)}
              className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
            />
            <input
              type="date"
              value={vacEnd}
              onChange={(e) => setVacEnd(e.target.value)}
              className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
            />
          </div>
          <button
            type="button"
            disabled={busy || !vacEmpId}
            onClick={async () => {
              setBusy(true);
              try {
                await apiClient.requestHrVacation(branchId, {
                  employmentId: vacEmpId,
                  startDate: vacStart,
                  endDate: vacEnd,
                });
                onNotice('Solicitud de vacaciones registrada y días reservados.');
                await refresh();
              } catch (e) {
                onError(e instanceof Error ? e.message : 'No se pudo solicitar vacaciones.');
              } finally {
                setBusy(false);
              }
            }}
            className="h-9 w-full rounded-lg bg-[#BD400D] text-xs font-bold text-white"
          >
            Solicitar vacaciones
          </button>

          <div className="space-y-1.5">
            {incidentsOv.vacationBalances.map((b) => (
              <div
                key={b.employmentId}
                className="flex justify-between rounded-lg bg-[#F6F7F9] px-3 py-2 text-xs"
              >
                <span>
                  <strong>{b.employeeCode}</strong> · {b.employeeName}
                </span>
                <span className="font-mono text-[#103D40]">
                  Disp: <strong>{b.availableDays}d</strong> (Dev {b.accruedDays} / Res {b.reservedDays} / Uso {b.usedDays})
                </span>
              </div>
            ))}
          </div>

          {incidentsOv.leaveRequests.map((l) => (
            <div
              key={l.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE5E8] px-3 py-2 text-xs"
            >
              <span>
                <strong>{l.employeeCode}</strong> · {l.startDate} a {l.endDate} ({l.daysCount} d) ·{' '}
                <strong>{l.status}</strong>
              </span>
              {l.status !== 'cancelado' && l.status !== 'rechazado' && (
                <div className="flex gap-1">
                  {l.status === 'pendiente' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiClient.decideOrCancelHrVacation(branchId, l.id, 'aprobado');
                        await refresh();
                      }}
                      className="rounded bg-[#0B6640] px-2 py-1 text-[10px] font-bold text-white"
                    >
                      Aprobar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await apiClient.decideOrCancelHrVacation(branchId, l.id, 'cancelado');
                      onNotice('Solicitud cancelada y saldo repuesto una sola vez.');
                      await refresh();
                    }}
                    className="rounded border border-[#F5B5B5] bg-white px-2 py-1 text-[10px] font-bold text-[#9B1C1C]"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      </div>
    );
  }

  // TAB NÓMINA MX, PRENÓMINA, PROPINAS Y CFDI 1.2
  if (!payrollOv) {
    return (
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-center text-xs text-[#48606A]">
        Habilita los módulos <strong>rh.prenomina</strong>, <strong>rh.propinas</strong> y <strong>rh.nomina_mx</strong> desde <code>/plataforma</code>.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-3 text-xs font-semibold text-[#8C4300]">
        Motor Fiscal MX versión <code>{payrollOv.fiscalParameters.version}</code> (Modo pruebas / sandbox · Validar tablas ISR/IMSS/ISN y certificados CSD con especialista fiscal antes de activar timbrado oficial).
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* PROPINAS DETERMINISTAS */}
        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-5">
          <h2 className="text-sm font-extrabold">
            Reparto determinista de propinas ({payrollOv.tipPools.length})
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              value={tipTotalMxn}
              onChange={(e) => setTipTotalMxn(e.target.value)}
              placeholder="Fondo $ MXN"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 font-mono text-xs"
            />
            <input
              type="text"
              value={tipPolicy}
              onChange={(e) => setTipPolicy(e.target.value)}
              placeholder="Política de reparto"
              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
            />
          </div>
          <button
            type="button"
            disabled={busy || employees.length === 0}
            onClick={async () => {
              setBusy(true);
              try {
                const cents = Math.round((Number.parseFloat(tipTotalMxn) || 0) * 100);
                await apiClient.createTipPool(branchId, {
                  periodLabel: new Date().toISOString().slice(0, 10),
                  policyName: tipPolicy,
                  poolTotalCents: cents,
                  participants: employees.map((e) => ({
                    employmentId: e.employment.id,
                    weight: 1,
                  })),
                });
                onNotice('Propinas repartidas exactamente al centavo (sin crear gasto operativo).');
                await refresh();
              } catch (e) {
                onError(e instanceof Error ? e.message : 'Error al repartir propinas.');
              } finally {
                setBusy(false);
              }
            }}
            className="h-9 w-full rounded-lg bg-[#103D40] text-xs font-bold text-white"
          >
            Repartir propinas entre personal activo
          </button>

          {payrollOv.tipPools.map((tp) => (
            <div key={tp.id} className="rounded-lg bg-[#F6F7F9] p-3 text-xs space-y-1">
              <div className="flex justify-between font-bold">
                <span>{tp.policyName}</span>
                <span className="font-mono text-[#103D40]">{formatMxn(tp.assignedTotalCents)}</span>
              </div>
              <div className="text-[11px] text-[#48606A]">
                POS recibido: {formatMxn(tp.posTipsReceivedCents)} · Estado: {tp.status}
              </div>
              {tp.status !== 'entregado' && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiClient.deliverTipPool(branchId, tp.id);
                    onNotice('Propinas marcadas como entregadas (fuera de gastos operativos).');
                    await refresh();
                  }}
                  className="rounded bg-[#0B6640] px-2.5 py-1 text-[10px] font-bold text-white"
                >
                  Marcar entregadas
                </button>
              )}
            </div>
          ))}
        </section>

        {/* PERIODOS DE NÓMINA MX Y CFDI 1.2 SANDBOX */}
        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-7">
          <h2 className="text-sm font-extrabold">
            Nómina Fiscal MX y CFDI 1.2 Sandbox ({payrollOv.periods.length})
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <select
              value={payFreq}
              onChange={(e) => setPayFreq(e.target.value as HrPayrollFrequency)}
              className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
            >
              <option value="semanal">Semanal (7d)</option>
              <option value="quincenal">Quincenal (15d)</option>
              <option value="mensual">Mensual (30d)</option>
            </select>
            <input
              type="date"
              value={payStart}
              onChange={(e) => setPayStart(e.target.value)}
              className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
            />
            <input
              type="date"
              value={payEnd}
              onChange={(e) => setPayEnd(e.target.value)}
              className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
            />
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await apiClient.createPayrollPeriod(branchId, {
                    payrollType: 'ordinaria',
                    frequency: payFreq,
                    startDate: payStart,
                    endDate: payEnd,
                  });
                  onNotice('Periodo de prenómina y cálculo fiscal MX generado.');
                  await refresh();
                } catch (e) {
                  onError(e instanceof Error ? e.message : 'Error al calcular nómina.');
                } finally {
                  setBusy(false);
                }
              }}
              className="h-9 rounded-lg bg-[#BD400D] px-3 text-xs font-bold text-white"
            >
              Calcular periodo
            </button>
          </div>

          {payrollOv.periods.map((per) => {
            const perReceipts = payrollOv.receipts.filter((r) => r.periodId === per.id);
            return (
              <div
                key={per.id}
                className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong>
                      {per.startDate} a {per.endDate} ({per.frequency})
                    </strong>{' '}
                    · Estado: <strong className="text-[#103D40]">{per.status.toUpperCase()}</strong>
                    <div className="font-mono text-[11px] text-[#48606A]">
                      Neto: {formatMxn(per.totalNetPayCents)} · Retenciones:{' '}
                      {formatMxn(per.totalWithholdingsCents)} · Cargas patronales:{' '}
                      {formatMxn(per.totalEmployerBurdenCents)} · Costo total:{' '}
                      <strong>{formatMxn(per.totalPayrollCostCents)}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {per.status === 'calculado' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiClient.authorizePayrollPeriod(branchId, per.id);
                          onNotice('Periodo autorizado para timbrado CFDI 1.2 sandbox.');
                          await refresh();
                        }}
                        className="rounded-lg bg-[#103D40] px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        Autorizar
                      </button>
                    )}
                    {(per.status === 'autorizado' || per.status === 'timbrado') &&
                      !per.reconciledToFinance && (
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await apiClient.reconcilePayrollToFinance(
                              branchId,
                              per.id,
                            );
                            onNotice(
                              `Conciliado con Finanzas una sola vez. SUA: ${r.suaSummaryText}`,
                            );
                            await refresh();
                          }}
                          className="rounded-lg bg-[#0B6640] px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          Conciliar Finanzas + SUA
                        </button>
                      )}
                  </div>
                </div>

                {perReceipts.length > 0 && (
                  <div className="space-y-1">
                    {perReceipts.map((rcp) => (
                      <div
                        key={rcp.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 text-[11px]"
                      >
                        <span>
                          <strong>{rcp.employeeCode}</strong> · {rcp.employeeName} · Neto{' '}
                          <strong className="font-mono">{formatMxn(rcp.netPayCents)}</strong> (ISR{' '}
                          {formatMxn(rcp.isrWithheldCents)}, IMSS {formatMxn(rcp.imssEmployeeCents)})
                        </span>
                        {rcp.activeCfdiUuid ? (
                          <span className="font-mono text-[10px] font-bold text-[#0B6640]">
                            UUID: {rcp.activeCfdiUuid.slice(0, 13)}…
                          </span>
                        ) : per.status === 'autorizado' || per.status === 'timbrado' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiClient.stampPayrollReceiptSandbox(branchId, rcp.id);
                              onNotice(`CFDI 1.2 sandbox timbrado para ${rcp.employeeCode}.`);
                              await refresh();
                            }}
                            className="rounded bg-[#BD400D] px-2 py-0.5 text-[10px] font-bold text-white"
                          >
                            Timbrar CFDI 1.2 (Sandbox)
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
