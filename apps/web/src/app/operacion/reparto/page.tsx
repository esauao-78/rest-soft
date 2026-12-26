'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Store,
  Truck,
} from 'lucide-react';
import {
  EXTERNAL_PROVIDER_LABELS,
  formatMxn,
  type DeliveryAssignmentRecord,
  type DiningTable,
  type ExternalDeliveryConnectorState,
  type OwnDriverRecord,
  type PersistedOrder,
  type StorefrontConfig,
  type TableQrSession,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

export default function TiendaQrRepartoAdminPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [config, setConfig] = useState<StorefrontConfig | null>(null);
  const [qrSessions, setQrSessions] = useState<TableQrSession[]>([]);
  const [drivers, setDrivers] = useState<OwnDriverRecord[]>([]);
  const [assignments, setAssignments] = useState<DeliveryAssignmentRecord[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<PersistedOrder[]>([]);
  const [adapters, setAdapters] = useState<
    Array<ExternalDeliveryConnectorState & { adapterMessage: string }>
  >([]);

  const [selectedTableId, setSelectedTableId] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const driverVehicle = 'Motocicleta';
  const [assignOrderId, setAssignOrderId] = useState('');
  const [assignDriverId, setAssignDriverId] = useState('');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getBranchCommerce(targetBranchId);
    setConfig(res.config);
    setQrSessions(res.qrSessions);
    setDrivers(res.drivers);
    setAssignments(res.assignments);
    setTables(res.tables);
    setDeliveryOrders(res.deliveryOrders);
    setAdapters(res.adapters);
    setSelectedTableId((prev) => prev || res.tables[0]?.id || '');
    setAssignDriverId((prev) => prev || res.drivers[0]?.id || '');
    setAssignOrderId((prev) => prev || res.deliveryOrders[0]?.id || '');
  }, []);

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
            : 'Inicia sesión para gestionar tienda, QR y reparto.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const handleRotateQr = async (ttlMinutes: number) => {
    if (!branchId || !selectedTableId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.rotateTableQr(branchId, selectedTableId, ttlMinutes);
      await loadAll(branchId);
      setNotice(
        ttlMinutes > 0
          ? `QR activo generado para Mesa #${res.session.tableNumber} (token ${res.session.token}).`
          : `QR caducado generado para prueba en Mesa #${res.session.tableNumber}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar QR.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.createOwnDriver(branchId, {
        name: driverName.trim(),
        phone: driverPhone.trim(),
        vehicle: driverVehicle.trim(),
      });
      setDriverName('');
      setDriverPhone('');
      await loadAll(branchId);
      setNotice('Repartidor propio registrado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar repartidor.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !assignOrderId || !assignDriverId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.assignDriver(branchId, {
        orderId: assignOrderId,
        driverId: assignDriverId,
      });
      await loadAll(branchId);
      setNotice(
        `Pedido ${res.assignment.orderFolio} asignado a ${res.assignment.driverName}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo asignar repartidor.');
    } finally {
      setBusy(false);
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
              Tienda en Línea, Carta QR y Reparto
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={
              config
                ? `/tienda?slug=${encodeURIComponent(config.slug)}`
                : '/tienda'
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-1.5 text-xs font-bold text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Abrir Tienda Pública</span>
          </Link>
          {branchId && (
            <button
              type="button"
              onClick={() => void loadAll(branchId)}
              className="inline-flex min-h-[40px] items-center rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando tienda, QR y repartidores...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* IZQUIERDA: Tienda + Zonas + Carta QR rotatoria */}
            <section className="space-y-4 lg:col-span-6">
              {config && (
                <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
                  <div className="flex items-center gap-2">
                    <Store className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                    <h2 className="text-sm font-extrabold">
                      Tienda propia y zonas de entrega
                    </h2>
                  </div>
                  <p className="text-[#48606A]">
                    Subdominio: <strong>{config.subdomain}</strong> · Horario:{' '}
                    {config.scheduleLabel}
                  </p>
                  <Link
                    href="/administracion/app-restia"
                    className="inline-flex min-h-[44px] items-center rounded-lg border border-[#C3CDD2] px-3 text-sm font-semibold"
                  >
                    Editar horario y zonas de entrega
                  </Link>
                  <div className="space-y-1.5 pt-1">
                    {config.deliveryZones.map((z) => (
                      <div
                        key={z.id}
                        className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-2.5"
                      >
                        <strong>{z.name}</strong> · CPs: {z.zipCodes.join(', ')} · Mínimo{' '}
                        {formatMxn(z.minOrderCents)} · Envío {formatMxn(z.deliveryFeeCents)}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Carta QR rotatoria por mesa */}
              <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-sm font-extrabold">
                    Carta QR por mesa (sesión rotatoria)
                  </h2>
                </div>
                <select
                  value={selectedTableId}
                  onChange={(e) => setSelectedTableId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      Mesa #{t.number} ({t.status})
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRotateQr(120)}
                    className="h-10 rounded-lg bg-[#103D40] px-3.5 text-xs font-bold text-white"
                  >
                    Generar / Rotar QR activo (2h)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRotateQr(-5)}
                    className="h-10 rounded-lg border border-[#F5B5B5] bg-[#FFF2F2] px-3.5 text-xs font-bold text-[#9B1C1C]"
                  >
                    Generar QR caducado (prueba)
                  </button>
                </div>

                {qrSessions.slice(0, 4).map((q) => (
                  <div
                    key={q.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-2.5 text-xs"
                  >
                    <div>
                      <strong>Mesa #{q.tableNumber}</strong> ·{' '}
                      <code className="font-mono">{q.token}</code>
                    </div>
                    <Link
                      href={`/carta-qr?token=${encodeURIComponent(q.token)}`}
                      className="font-bold text-[#103D40] hover:underline"
                    >
                      Abrir Carta QR →
                    </Link>
                  </div>
                ))}
              </div>
            </section>

            {/* DERECHA: Repartidores propios + Adaptadores externos separados */}
            <section className="space-y-4 lg:col-span-6">
              <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-sm font-extrabold">
                    Repartidores propios ({drivers.length}) y asignación
                  </h2>
                </div>
                <form onSubmit={(e) => void handleCreateDriver(e)} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="Nombre repartidor"
                    className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    value={driverPhone}
                    onChange={(e) => setDriverPhone(e.target.value)}
                    placeholder="Teléfono"
                    className="h-9 w-32 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-9 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                  >
                    + Agregar
                  </button>
                </form>

                {deliveryOrders.length > 0 && drivers.length > 0 && (
                  <form
                    onSubmit={(e) => void handleAssign(e)}
                    className="flex flex-wrap gap-2 rounded-lg bg-[#F6F7F9] p-2.5"
                  >
                    <select
                      value={assignOrderId}
                      onChange={(e) => setAssignOrderId(e.target.value)}
                      className="h-9 flex-1 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-bold"
                    >
                      {deliveryOrders.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.folio} · {o.customer?.name ?? 'Domicilio'}
                        </option>
                      ))}
                    </select>
                    <select
                      value={assignDriverId}
                      onChange={(e) => setAssignDriverId(e.target.value)}
                      className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-bold"
                    >
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-9 rounded-lg bg-[#BD400D] px-3 text-xs font-bold text-white"
                    >
                      Asignar
                    </button>
                  </form>
                )}

                {assignments.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg border border-[#9AD8BC] bg-[#E8F7F0] p-2.5 text-xs text-[#0B6640]"
                  >
                    <strong>{a.orderFolio}</strong> → {a.driverName} ({a.status}) · {a.address}
                  </div>
                ))}
              </div>

              {/* Adaptadores externos separados (Uber Direct, Uber Eats, DiDi Food, Rappi) */}
              <div className="space-y-2 rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-4 text-xs">
                <div className="flex items-center gap-2 font-extrabold text-[#8C4300]">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  <span>Adaptadores separados de plataformas externas</span>
                </div>
                <p className="text-[11px] text-[#8C4300]">
                  Cada conector se activa únicamente al verificar acceso, cobertura y pruebas
                  autorizadas.
                </p>
                {adapters.map((a) => (
                  <div
                    key={a.provider}
                    className="rounded-lg border border-[#F5C26B] bg-white p-2.5 text-[#162A32]"
                  >
                    <div className="flex items-center justify-between">
                      <strong>{EXTERNAL_PROVIDER_LABELS[a.provider]}</strong>
                      <span className="rounded bg-[#FFF5E0] px-2 py-0.5 text-[10px] font-bold text-[#8C4300]">
                        {a.enabled ? 'Activo' : 'Inactivo'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#48606A]">{a.adapterMessage}</div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
