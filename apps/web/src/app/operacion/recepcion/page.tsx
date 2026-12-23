'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Star,
  Truck,
} from 'lucide-react';
import {
  formatMxn,
  type DeliveryTripRecord,
  type DriverRecommendation,
  type DriverSettlementRecord,
  type LogisticsBranchPolicy,
  type OrderServiceReviewRecord,
  type PersistedOrder,
  type ServiceRecoveryCaseRecord,
} from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId } from '@/lib/api-client';

interface LogisticsOverviewData {
  policy: LogisticsBranchPolicy;
  orders: PersistedOrder[];
  trips: DeliveryTripRecord[];
  settlements: DriverSettlementRecord[];
  reviews: OrderServiceReviewRecord[];
  recoveryCases: ServiceRecoveryCaseRecord[];
  drivers: DriverRecommendation[];
}

export default function OperacionRecepcionDespachoPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState('');
  const [data, setData] = useState<LogisticsOverviewData | null>(null);
  const [tab, setTab] = useState<'despacho' | 'en_entrega' | 'liquidacion' | 'evaluacion'>('despacho');
  const [driverNameInput, setDriverNameInput] = useState('Repartidor Turno 1');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Liquidación
  const [stlFund, setStlFund] = useState('200');
  const [stlCash, setStlCash] = useState('1200');
  const [stlRefund, setStlRefund] = useState('0');
  const [stlExpense, setStlExpense] = useState('0');
  const [stlRemit, setStlRemit] = useState('0');
  const [stlDeclared, setStlDeclared] = useState('1400');
  const [stlTips, setStlTips] = useState('80');

  const loadData = useCallback(async (targetBranchId: string) => {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1'}/branches/${encodeURIComponent(targetBranchId)}/logistics/overview`,
      {
        headers: {
          Authorization: `Bearer ${window.localStorage.getItem('mesa-norte:token:v1') ?? ''}`,
        },
      },
    );
    if (!res.ok) throw new Error('No se pudo cargar recepción y despacho.');
    const json = (await res.json()) as LogisticsOverviewData;
    setData(json);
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
        if (!branch) return;
        setBranchId(branch.id);
        setBranchName(branch.name);
        await loadData(branch.id);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Error de sesión.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  const callApi = async (path: string, method: 'POST' | 'PATCH', body: unknown) => {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1'}${path}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${window.localStorage.getItem('mesa-norte:token:v1') ?? ''}`,
        },
        body: JSON.stringify(body),
      },
    );
    const json = await res.json();
    if (!res.ok) throw new Error(json?.message || 'Error en operación logística.');
    return json;
  };

  const handleTogglePin = async () => {
    if (!branchId || !data) return;
    setBusy(true);
    setError(null);
    try {
      await callApi(`/branches/${branchId}/logistics/policy`, 'PATCH', {
        requireDeliveryPin: !data.policy.requireDeliveryPin,
      });
      await loadData(branchId);
      setNotice('Política de PIN de entrega actualizada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar.');
    } finally {
      setBusy(false);
    }
  };

  const handleHandover = async (order: PersistedOrder) => {
    if (!branchId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await callApi(
        `/branches/${branchId}/logistics/dispatch/${order.id}/handover`,
        'POST',
        {
          driverUserId: data?.drivers[0]?.driverUserId ?? 'driver-own-1',
          driverName: driverNameInput.trim() || 'Repartidor',
        },
      );
      await loadData(branchId);
      setNotice(
        `Pedido ${order.folio} entregado físicamente a ${res.trip.driverName} → EN ENTREGA.${
          res.clientPinPreview ? ` PIN generado para el cliente: ${res.clientPinPreview}` : ''
        }`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo despachar.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await callApi(`/branches/${branchId}/logistics/settlements`, 'POST', {
        driverUserId: data?.drivers[0]?.driverUserId ?? 'driver-own-1',
        driverName: driverNameInput.trim() || 'Repartidor',
        shiftDate: new Date().toISOString().slice(0, 10),
        openingFundCents: Math.round((Number.parseFloat(stlFund) || 0) * 100),
        cashCollectedCents: Math.round((Number.parseFloat(stlCash) || 0) * 100),
        cashRefundsCents: Math.round((Number.parseFloat(stlRefund) || 0) * 100),
        authorizedExpensesCents: Math.round((Number.parseFloat(stlExpense) || 0) * 100),
        priorRemittancesCents: Math.round((Number.parseFloat(stlRemit) || 0) * 100),
        tipsCents: Math.round((Number.parseFloat(stlTips) || 0) * 100),
        declaredCashCents: Math.round((Number.parseFloat(stlDeclared) || 0) * 100),
        idempotencyKey: `stl-${Date.now()}`,
      });
      await loadData(branchId);
      setNotice(
        `Corte cerrado para ${res.settlement.driverName}. Esperado: ${formatMxn(res.settlement.expectedCashCents)} · Diferencia: ${formatMxn(res.settlement.differenceCents)}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cerrar liquidación.');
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
                Recepción, Despacho y Liquidación · {branchName || 'Sucursal'}
              </h1>
              <p className="text-[11px] text-white/75">
                Traspaso físico a repartidor, PIN de 4 dígitos, GPS en vivo y corte de efectivo.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/repartidor"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 text-xs font-extrabold text-white"
            >
              <Truck className="h-3.5 w-3.5" />
              App Repartidor
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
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

        {loading || !data ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#DFE5E8] bg-white p-12 text-xs text-[#48606A]">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            Cargando panel de recepción…
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DFE5E8] bg-white p-3.5">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { key: 'despacho', label: `Listos / Despacho (${data.orders.length})` },
                    { key: 'en_entrega', label: `Viajes (${data.trips.length})` },
                    { key: 'liquidacion', label: `Liquidación (${data.settlements.length})` },
                    { key: 'evaluacion', label: `Evaluación (${data.reviews.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`h-9 rounded-xl px-3 text-xs font-bold ${
                      tab === t.key
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTogglePin()}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white ${
                  data.policy.requireDeliveryPin ? 'bg-[#0B6640]' : 'bg-[#48606A]'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                PIN 4 dígitos: {data.policy.requireDeliveryPin ? 'ACTIVO' : 'Desactivado'}
              </button>
            </div>

            {tab === 'despacho' && (
              <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold">Confirmar traspaso físico al repartidor</h2>
                  <input
                    type="text"
                    value={driverNameInput}
                    onChange={(e) => setDriverNameInput(e.target.value)}
                    placeholder="Nombre del repartidor"
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs font-semibold"
                  />
                </div>
                <div className="space-y-2">
                  {data.orders.slice(0, 12).map((o) => {
                    const alreadyDispatched = data.trips.some((t) => t.orderId === o.id);
                    return (
                      <div
                        key={o.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                      >
                        <div>
                          <div className="font-extrabold text-[#162A32]">
                            {o.folio} · {o.channel.toUpperCase()}
                          </div>
                          <div className="text-[11px] text-[#48606A]">
                            {o.customer?.name ?? 'Cliente'} · Estado cocina: {o.elaborationStatus}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busy || alreadyDispatched}
                          onClick={() => void handleHandover(o)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#BD400D] px-3.5 text-xs font-bold text-white disabled:opacity-40"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          {alreadyDispatched ? 'En entrega / Entregado' : 'Entregar al repartidor'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {tab === 'en_entrega' && (
              <section className="space-y-2 rounded-2xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold">Viajes activos y completados</h2>
                {data.trips.map((tr) => (
                  <div
                    key={tr.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div>
                      <div className="font-extrabold text-[#162A32]">
                        {tr.orderFolio} · {tr.driverName} ·{' '}
                        <span className="uppercase text-[#103D40]">{tr.stage}</span>
                      </div>
                      <div className="text-[11px] text-[#48606A]">
                        <MapPin className="mr-1 inline h-3 w-3" />
                        {tr.customerAddress}
                        {tr.pinRequired && ' · Requiere PIN 4 dígitos'}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-[#48606A]">
                      {tr.deliveredAt ? `Entregado` : 'En ruta'}
                    </span>
                  </div>
                ))}
              </section>
            )}

            {tab === 'liquidacion' && (
              <section className="space-y-4 rounded-2xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold">Corte y liquidación de repartidor</h2>
                <form
                  onSubmit={(e) => void handleCloseSettlement(e)}
                  className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
                >
                  {[
                    { label: 'Fondo inicial ($)', val: stlFund, set: setStlFund },
                    { label: 'Efectivo cobrado ($)', val: stlCash, set: setStlCash },
                    { label: 'Devoluciones efvo ($)', val: stlRefund, set: setStlRefund },
                    { label: 'Gastos autorizados ($)', val: stlExpense, set: setStlExpense },
                    { label: 'Remesas previas ($)', val: stlRemit, set: setStlRemit },
                    { label: 'Propinas aparte ($)', val: stlTips, set: setStlTips },
                    { label: 'Conteo entregado ($)', val: stlDeclared, set: setStlDeclared },
                  ].map((f) => (
                    <label key={f.label} className="space-y-1">
                      <span className="block text-[10px] font-bold text-[#48606A]">{f.label}</span>
                      <input
                        type="number"
                        step="0.01"
                        value={f.val}
                        onChange={(e) => f.set(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 font-mono text-xs font-bold"
                      />
                    </label>
                  ))}
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-9 w-full rounded-lg bg-[#103D40] text-xs font-extrabold text-white"
                    >
                      Cerrar corte
                    </button>
                  </div>
                </form>

                {data.settlements.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div>
                      <strong>{s.driverName}</strong> ({s.shiftDate}) · Propinas:{' '}
                      {formatMxn(s.tipsCents)}
                    </div>
                    <div className="font-mono font-bold">
                      Esperado {formatMxn(s.expectedCashCents)} · Entregado{' '}
                      {formatMxn(s.declaredCashCents)} · Dif. {formatMxn(s.differenceCents)}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {tab === 'evaluacion' && (
              <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="flex items-center gap-1.5 text-sm font-extrabold">
                  <Star className="h-4 w-4 text-amber-500" />
                  Evaluaciones de servicio ({data.reviews.length}) y Casos de recuperación (
                  {data.recoveryCases.length})
                </h2>
                {data.reviews.length === 0 ? (
                  <p className="text-xs text-[#48606A]">
                    Aún no hay evaluaciones registradas para esta sucursal.
                  </p>
                ) : (
                  data.reviews.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                    >
                      <div className="font-extrabold">
                        {r.orderFolio} · Comida {r.foodScore}★ · Pres. {r.presentationScore}★ ·
                        Puntualidad {r.punctualityScore}★
                        {r.deliveryScore ? ` · Reparto ${r.deliveryScore}★` : ''}
                      </div>
                      {r.comment && <p className="mt-1 text-[#48606A]">{r.comment}</p>}
                      {r.recoveryCaseId && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                          <ShieldCheck className="h-3 w-3" /> Caso de recuperación abierto
                        </span>
                      )}
                    </div>
                  ))
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
