'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { HrEmployeeView, PortalAdminOverviewResponse } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

interface Props {
  branchId: string;
  employees: HrEmployeeView[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function HrPortalAdminTab({ branchId, employees, onNotice, onError }: Props) {
  const [overview, setOverview] = useState<PortalAdminOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPriority, setAnnPriority] = useState<'normal' | 'importante'>('normal');

  const [objEmpId, setObjEmpId] = useState('');
  const [objTitle, setObjTitle] = useState('');
  const [objTarget, setObjTarget] = useState('');
  const [objDue, setObjDue] = useState(() => new Date().toISOString().slice(0, 10));

  const [crsEmpId, setCrsEmpId] = useState('');
  const [crsTitle, setCrsTitle] = useState('');
  const [crsCategory, setCrsCategory] = useState('Higiene y Servicio');

  const [issued, setIssued] = useState<{ employeeName: string; code: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await apiClient.getHrPortalAdminOverview(branchId);
      setOverview(res);
    } catch (err) {
      setOverview(null);
      onError(err instanceof Error ? err.message : 'El módulo Portal del Empleado no está activo.');
    }
  }, [branchId, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (employees[0]) {
      if (!objEmpId) setObjEmpId(employees[0].employment.id);
      if (!crsEmpId) setCrsEmpId(employees[0].employment.id);
    }
  }, [employees, objEmpId, crsEmpId]);

  if (!overview) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-950">
        Activa el módulo <strong>RH · Portal del Empleado PWA</strong> (<code>rh.portal</code>) desde{' '}
        <strong>/plataforma</strong> para administrar comunicados, objetivos, cursos y entregas documentales.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
        <div>
          <h2 className="text-sm font-bold text-[#103D40]">
            Portal del Empleado PWA · Código negocio: <span className="font-mono">{overview.organizationSlug}</span>
          </h2>
          <p className="text-xs text-[#48606A]">
            Sesiones activas en esta sucursal: <strong>{overview.activeSessionsCount}</strong> · Verificación reforzada obligatoria para recibos y datos bancarios.
          </p>
        </div>
        <Link
          href={`/portal-empleado?org=${encodeURIComponent(overview.organizationSlug)}`}
          target="_blank"
          className="rounded-xl bg-[#C2410C] px-4 py-2 text-xs font-bold text-white hover:bg-[#9A3412]"
        >
          Abrir Portal del Empleado ↗
        </Link>
      </div>

      {(issued || (overview.pendingStepUps?.length ?? 0) > 0) && (
        <section className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <h3 className="font-bold">Códigos por entregar</h3>
          <p>Entrega el código en persona. Sirve 15 minutos para ver recibos y datos bancarios.</p>
          {issued && (
            <p role="status" className="rounded-lg bg-white p-3">
              {issued.employeeName}: <strong className="font-mono text-xl">{issued.code}</strong>
            </p>
          )}
          {overview.pendingStepUps?.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3">
              <span>{p.employeeName}</span>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    setIssued(await apiClient.issueHrStepUpCode(branchId, p.id));
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'No se pudo crear el código.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="min-h-[44px] rounded-xl bg-[#103D40] px-4 text-sm font-bold text-white"
              >
                Ver código
              </button>
            </div>
          ))}
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Publicar comunicado */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await apiClient.createHrPortalAnnouncement(branchId, {
                title: annTitle,
                body: annBody,
                priority: annPriority,
              });
              setAnnTitle('');
              setAnnBody('');
              onNotice('Comunicado publicado en el Portal del Empleado.');
              await refresh();
            } catch (err) {
              onError(err instanceof Error ? err.message : 'No se pudo publicar comunicado.');
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4"
        >
          <h3 className="text-xs font-bold uppercase text-[#103D40]">Publicar comunicado</h3>
          <input
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            required
            placeholder="Título del aviso"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <textarea
            value={annBody}
            onChange={(e) => setAnnBody(e.target.value)}
            required
            rows={2}
            placeholder="Mensaje para el equipo..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={annPriority}
            onChange={(e) => setAnnPriority(e.target.value as 'normal' | 'importante')}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="normal">Prioridad normal</option>
            <option value="importante">Importante</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#103D40] py-2 text-xs font-bold text-white"
          >
            Publicar
          </button>
        </form>

        {/* Asignar objetivo */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!objEmpId) return;
            setBusy(true);
            try {
              await apiClient.createHrPortalObjective(branchId, {
                employmentId: objEmpId,
                title: objTitle,
                targetLabel: objTarget,
                dueDate: objDue,
              });
              setObjTitle('');
              setObjTarget('');
              onNotice('Objetivo asignado al colaborador.');
              await refresh();
            } catch (err) {
              onError(err instanceof Error ? err.message : 'No se pudo asignar objetivo.');
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4"
        >
          <h3 className="text-xs font-bold uppercase text-[#103D40]">Asignar objetivo</h3>
          <select
            value={objEmpId}
            onChange={(e) => setObjEmpId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            {employees.map((e) => (
              <option key={e.employment.id} value={e.employment.id}>
                {e.employment.employeeCode} · {e.person.fullName}
              </option>
            ))}
          </select>
          <input
            value={objTitle}
            onChange={(e) => setObjTitle(e.target.value)}
            required
            placeholder="Ej. Ticket promedio de bebidas"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              value={objTarget}
              onChange={(e) => setObjTarget(e.target.value)}
              required
              placeholder="Meta (ej. +15%)"
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
            <input
              type="date"
              value={objDue}
              onChange={(e) => setObjDue(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#103D40] py-2 text-xs font-bold text-white"
          >
            Asignar objetivo
          </button>
        </form>

        {/* Asignar curso */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!crsEmpId) return;
            setBusy(true);
            try {
              await apiClient.assignHrPortalCourse(branchId, {
                employmentId: crsEmpId,
                title: crsTitle,
                category: crsCategory,
              });
              setCrsTitle('');
              onNotice('Curso asignado al colaborador.');
              await refresh();
            } catch (err) {
              onError(err instanceof Error ? err.message : 'No se pudo asignar curso.');
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4"
        >
          <h3 className="text-xs font-bold uppercase text-[#103D40]">Asignar curso</h3>
          <select
            value={crsEmpId}
            onChange={(e) => setCrsEmpId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          >
            {employees.map((e) => (
              <option key={e.employment.id} value={e.employment.id}>
                {e.employment.employeeCode} · {e.person.fullName}
              </option>
            ))}
          </select>
          <input
            value={crsTitle}
            onChange={(e) => setCrsTitle(e.target.value)}
            required
            placeholder="Ej. Manejo higiénico de alimentos"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            value={crsCategory}
            onChange={(e) => setCrsCategory(e.target.value)}
            placeholder="Categoría"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#103D40] py-2 text-xs font-bold text-white"
          >
            Asignar curso
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Correcciones de checadas pendientes */}
        <section className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
          <h3 className="font-bold text-[#103D40]">
            Correcciones de checadas ({overview.corrections.length})
          </h3>
          {overview.corrections.length === 0 ? (
            <p className="text-[#48606A]">Sin solicitudes de corrección.</p>
          ) : (
            overview.corrections.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5"
              >
                <div>
                  <p className="font-semibold">
                    {c.employeeCode} · {c.employeeName} ({c.kind} {c.workDate} {c.requestedTime})
                  </p>
                  <p className="text-[11px] text-[#48606A]">
                    {c.reason} · Estado: <strong>{c.status}</strong>
                  </p>
                </div>
                {c.status === 'pendiente' && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiClient.reviewHrPortalCorrection(branchId, c.id, 'aprobada');
                        onNotice('Corrección aprobada.');
                        await refresh();
                      }}
                      className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white"
                    >
                      Aprobar
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiClient.reviewHrPortalCorrection(branchId, c.id, 'rechazada');
                        onNotice('Corrección rechazada.');
                        await refresh();
                      }}
                      className="rounded bg-red-600 px-2 py-1 text-[11px] font-bold text-white"
                    >
                      Rechazar
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>

        {/* Entregas documentales autorizadas por baja */}
        <section className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
          <h3 className="font-bold text-[#103D40]">
            Entregas documentales por baja laboral ({overview.documentDeliveries.length})
          </h3>
          {overview.documentDeliveries.length === 0 ? (
            <p className="text-[#48606A]">
              Cuando se registra una baja laboral, se revoca el acceso operativo y se genera aquí el enlace autorizado de entrega documental.
            </p>
          ) : (
            overview.documentDeliveries.map((d) => (
              <div key={d.id} className="rounded-lg border border-slate-200 p-2.5">
                <p className="font-semibold text-[#103D40]">
                  {d.employeeCode} · {d.employeeName} ({d.status})
                </p>
                <p className="text-[11px] text-[#48606A]">
                  {d.reason} · Recibos: {d.allowedReceiptIds.length} · Descargas: {d.downloadedCount}
                </p>
                <p className="mt-1 font-mono text-[10px] text-slate-600">
                  Token: {d.deliveryToken}
                </p>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
