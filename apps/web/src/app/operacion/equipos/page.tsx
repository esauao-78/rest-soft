'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  QrCode,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import {
  formatMxn,
  type EquipmentCategory,
  type EquipmentCriticality,
  type EquipmentOverviewResponse,
  type EquipmentOwnership,
} from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId, getStoredToken } from '@/lib/api-client';
import { DateInputMx, formatDateMx } from '@/components/common/DateInputMx';

export default function EquiposMantenimientoPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [overview, setOverview] = useState<EquipmentOverviewResponse | null>(null);
  const [activeTab, setActiveTab] = useState<'inventario' | 'ordenes' | 'planes'>('inventario');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Alta equipo
  const [code, setCode] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<EquipmentCategory>('refrigeracion');
  const [location, setLocation] = useState('Cocina caliente');
  const [ownership, setOwnership] = useState<EquipmentOwnership>('propio');
  const [criticality, setCriticality] = useState<EquipmentCriticality>('alta');

  // Nueva orden
  const [ordEqId, setOrdEqId] = useState('');
  const [ordTitle, setOrdTitle] = useState('');
  const [ordExtCostMxn, setOrdExtCostMxn] = useState('700');
  const [ordPartDesc, setOrdPartDesc] = useState('Refacción estándar');
  const [ordPartQty, setOrdPartQty] = useState('2');
  const [ordPartPriceMxn, setOrdPartPriceMxn] = useState('150');

  // Nuevo plan
  const [planEqId, setPlanEqId] = useState('');
  const [planTitle, setPlanTitle] = useState('');
  const [planDueDate, setPlanDueDate] = useState(() => new Date().toISOString().slice(0, 10));

  const loadAll = useCallback(async (targetBranchId: string) => {
    setError(null);
    try {
      const res = await apiClient.getEquipmentOverview(targetBranchId);
      setOverview(res);
      if (res.equipment[0]) {
        if (!ordEqId) setOrdEqId(res.equipment[0].id);
        if (!planEqId) setPlanEqId(res.equipment[0].id);
      }
    } catch (err) {
      setOverview(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Activa el módulo equipos.mantenimiento en /plataforma.',
      );
    }
  }, [ordEqId, planEqId]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    const storedBranch = getStoredBranchId();
    if (storedBranch) {
      setBranchId(storedBranch);
      void loadAll(storedBranch);
      return;
    }
    void apiClient.getMe().then((res) => {
      const firstBranch = res.session.allowedBranches[0]?.id ?? null;
      setBranchId(firstBranch);
      if (firstBranch) void loadAll(firstBranch);
    });
  }, [loadAll]);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex h-16 items-center justify-between bg-[#103D40] px-4 text-white">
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
              <Wrench className="h-4 w-4 text-amber-300" />
              <span>Equipos y Mantenimiento (Fases 51–52)</span>
            </h1>
            {overview && <p className="text-xs text-white/75">{overview.branchName}</p>}
          </div>
        </div>
        {branchId && (
          <button
            type="button"
            onClick={() => void loadAll(branchId)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-bold hover:bg-white/25"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Actualizar</span>
          </button>
        )}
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
                <p className="text-[11px] font-bold text-[#48606A]">Equipos registrados</p>
                <p className="font-mono text-2xl font-black text-[#103D40]">
                  {overview.kpis.totalEquipment}
                </p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <p className="text-[11px] font-bold text-[#48606A]">Órdenes abiertas</p>
                <p className="font-mono text-2xl font-black text-[#BD400D]">
                  {overview.kpis.openOrdersCount}
                </p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <p className="text-[11px] font-bold text-[#48606A]">Horas detenido</p>
                <p className="font-mono text-2xl font-black text-[#162A32]">
                  {overview.kpis.totalDowntimeHours} h
                </p>
              </div>
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <p className="text-[11px] font-bold text-[#48606A]">Costo mantenimiento</p>
                <p className="font-mono text-2xl font-black text-[#103D40]">
                  {formatMxn(overview.kpis.totalOperatingCostCents)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'inventario', label: `Inventario y QR (${overview.equipment.length})` },
                  { id: 'ordenes', label: `Órdenes (${overview.orders.length})` },
                  { id: 'planes', label: `Preventivos (${overview.plans.length})` },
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

            {activeTab === 'inventario' && branchId && (
              <div className="grid gap-5 lg:grid-cols-12">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setBusy(true);
                    setError(null);
                    try {
                      await apiClient.createEquipment(branchId, {
                        code,
                        serialNumber,
                        name,
                        category,
                        location,
                        ownership,
                        criticality,
                      });
                      setCode('');
                      setSerialNumber('');
                      setName('');
                      setNotice('Equipo registrado con QR revocable generado.');
                      await loadAll(branchId);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'No se pudo registrar.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs lg:col-span-4"
                >
                  <h2 className="text-sm font-bold text-[#103D40]">Alta de equipo</h2>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    required
                    placeholder="Código interno (ej. REF-001)"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 uppercase"
                  />
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="Nombre (ej. Refrigerador principal)"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5"
                  />
                  <input
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="Número de serie"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5"
                  />
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    required
                    placeholder="Ubicación"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as EquipmentCategory)}
                      className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
                    >
                      <option value="refrigeracion">Refrigeración</option>
                      <option value="coccion">Cocción</option>
                      <option value="extraccion">Extracción</option>
                      <option value="climatizacion">Climatización</option>
                      <option value="punto_venta">Punto de venta</option>
                      <option value="red_impresion">Red / Impresión</option>
                    </select>
                    <select
                      value={ownership}
                      onChange={(e) => setOwnership(e.target.value as EquipmentOwnership)}
                      className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
                    >
                      <option value="propio">Propio</option>
                      <option value="arrendado">Arrendado</option>
                    </select>
                  </div>
                  <select
                    value={criticality}
                    onChange={(e) => setCriticality(e.target.value as EquipmentCriticality)}
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2"
                  >
                    <option value="baja">Criticidad Baja</option>
                    <option value="media">Criticidad Media</option>
                    <option value="alta">Criticidad Alta</option>
                    <option value="critica">Criticidad Crítica</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-10 w-full rounded-xl bg-[#BD400D] font-bold text-white"
                  >
                    Guardar equipo
                  </button>
                </form>

                <div className="space-y-2.5 lg:col-span-8">
                  {overview.equipment.map((eq) => (
                    <div
                      key={eq.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#103D40]">
                          {eq.code} · {eq.name}{' '}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                            {eq.ownership}
                          </span>
                        </p>
                        <p className="text-[#48606A]">
                          {eq.location} · Serie {eq.serialNumber} · Estado: <strong>{eq.status}</strong>
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                          QR: {eq.qrRevoked ? 'REVOCADO' : eq.qrToken}
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await apiClient.rotateOrRevokeEquipmentQr(branchId, eq.id, 'rotate');
                            setNotice(`QR rotado para ${eq.code}.`);
                            await loadAll(branchId);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#103D40] px-2.5 py-1.5 text-[11px] font-bold text-[#103D40]"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>Rotar QR</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiClient.rotateOrRevokeEquipmentQr(branchId, eq.id, 'revoke');
                            setNotice(`QR revocado para ${eq.code}.`);
                            await loadAll(branchId);
                          }}
                          className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-800"
                        >
                          Revocar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'ordenes' && branchId && (
              <div className="grid gap-5 lg:grid-cols-12">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!ordEqId) return;
                    setBusy(true);
                    try {
                      await apiClient.createMaintenanceOrder(branchId, {
                        equipmentId: ordEqId,
                        title: ordTitle,
                        externalServiceCostCents: Math.round(
                          (Number.parseFloat(ordExtCostMxn) || 0) * 100,
                        ),
                        parts: [
                          {
                            description: ordPartDesc,
                            quantity: Number.parseFloat(ordPartQty) || 0,
                            unitCostCents: Math.round(
                              (Number.parseFloat(ordPartPriceMxn) || 0) * 100,
                            ),
                          },
                        ],
                      });
                      setOrdTitle('');
                      setNotice('Orden de mantenimiento creada.');
                      await loadAll(branchId);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs lg:col-span-4"
                >
                  <h2 className="text-sm font-bold text-[#103D40]">Nueva orden correctiva</h2>
                  <select
                    value={ordEqId}
                    onChange={(e) => setOrdEqId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2"
                  >
                    {overview.equipment.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.code} · {eq.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={ordTitle}
                    onChange={(e) => setOrdTitle(e.target.value)}
                    required
                    placeholder="Descripción de falla o reparación"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5"
                  />
                  <input
                    type="number"
                    value={ordExtCostMxn}
                    onChange={(e) => setOrdExtCostMxn(e.target.value)}
                    placeholder="Servicio externo ($)"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5"
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      value={ordPartDesc}
                      onChange={(e) => setOrdPartDesc(e.target.value)}
                      placeholder="Pieza"
                      className="h-9 rounded-lg border border-[#DFE5E8] px-2"
                    />
                    <input
                      type="number"
                      value={ordPartQty}
                      onChange={(e) => setOrdPartQty(e.target.value)}
                      placeholder="Cant."
                      className="h-9 rounded-lg border border-[#DFE5E8] px-2"
                    />
                    <input
                      type="number"
                      value={ordPartPriceMxn}
                      onChange={(e) => setOrdPartPriceMxn(e.target.value)}
                      placeholder="$/u"
                      className="h-9 rounded-lg border border-[#DFE5E8] px-2"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-10 w-full rounded-xl bg-[#103D40] font-bold text-white"
                  >
                    Crear orden
                  </button>
                </form>

                <div className="space-y-2.5 lg:col-span-8">
                  {overview.orders.map((ord) => (
                    <div
                      key={ord.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#103D40]">
                          {ord.folio} · {ord.title} ({ord.equipmentCode})
                        </p>
                        <p className="text-[#48606A]">
                          Estado: <strong>{ord.status}</strong> · Paro: {ord.downtimeHours} h · Total:{' '}
                          <strong>{formatMxn(ord.totalOperatingCostCents)}</strong>
                        </p>
                      </div>
                      {ord.status !== 'cerrada' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiClient.updateMaintenanceOrder(branchId, ord.id, {
                              status: 'cerrada',
                              returnEquipmentToService: true,
                            });
                            setNotice(`Orden ${ord.folio} cerrada y equipo disponible.`);
                            await loadAll(branchId);
                          }}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white"
                        >
                          Cerrar y devolver a servicio
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'planes' && branchId && (
              <div className="grid gap-5 lg:grid-cols-12">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!planEqId) return;
                    setBusy(true);
                    try {
                      await apiClient.createMaintenancePlan(branchId, {
                        equipmentId: planEqId,
                        title: planTitle,
                        intervalValue: 30,
                        nextDueDate: planDueDate,
                      });
                      setPlanTitle('');
                      setNotice('Plan preventivo creado.');
                      await loadAll(branchId);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs lg:col-span-4"
                >
                  <h2 className="text-sm font-bold text-[#103D40]">Nuevo plan preventivo</h2>
                  <select
                    value={planEqId}
                    onChange={(e) => setPlanEqId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2"
                  >
                    {overview.equipment.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.code} · {eq.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={planTitle}
                    onChange={(e) => setPlanTitle(e.target.value)}
                    required
                    placeholder="Ej. Limpieza de condensador"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5"
                  />
                  <DateInputMx
                    value={planDueDate}
                    onChange={setPlanDueDate}
                    title="Próximo vencimiento (DD/MM/AAAA)"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-10 w-full rounded-xl bg-[#103D40] font-bold text-white"
                  >
                    Guardar plan
                  </button>
                </form>

                <div className="space-y-3 lg:col-span-8">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiClient.runMaintenanceScheduler(branchId);
                      setNotice(
                        `Programador ejecutado: ${res.createdOrders.length} orden(es) creada(s), ${res.skippedDuplicates} duplicada(s) omitida(s).`,
                      );
                      await loadAll(branchId);
                    }}
                    className="rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white"
                  >
                    Ejecutar programador preventivo ahora (idempotente)
                  </button>
                  {overview.plans.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-[#DFE5E8] bg-white p-3.5 text-xs"
                    >
                      <p className="font-bold text-[#103D40]">{p.title}</p>
                      <p className="text-[#48606A]">
                        Próximo vencimiento: <strong>{formatDateMx(p.nextDueDate)}</strong> · Cada{' '}
                        {p.intervalValue} {p.triggerKind}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
