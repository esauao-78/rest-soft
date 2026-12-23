'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  MapPin,
  Navigation,
  RefreshCw,
  Truck,
} from 'lucide-react';
import type { DeliveryTripRecord } from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId } from '@/lib/api-client';

export default function RestiaDriverPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [driverName, setDriverName] = useState('Repartidor');
  const [trips, setTrips] = useState<DeliveryTripRecord[]>([]);
  const [pinDrafts, setPinDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTrips = useCallback(async (targetBranchId: string) => {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1'}/branches/${encodeURIComponent(targetBranchId)}/logistics/overview`,
      {
        headers: {
          Authorization: `Bearer ${window.localStorage.getItem('mesa-norte:token:v1') ?? ''}`,
        },
      },
    );
    if (!res.ok) throw new Error('No se pudieron cargar tus viajes.');
    const json = (await res.json()) as { trips: DeliveryTripRecord[] };
    setTrips(json.trips.filter((t) => t.stage === 'en_entrega'));
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        setDriverName(me.session.user.fullName);
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) return;
        setBranchId(branch.id);
        await loadTrips(branch.id);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Inicia sesión.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadTrips]);

  const handleConfirmDelivery = async (trip: DeliveryTripRecord) => {
    if (!branchId) return;
    setBusyId(trip.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_BASE_URL || '/api/v1'}/branches/${encodeURIComponent(branchId)}/logistics/trips/${encodeURIComponent(trip.id)}/deliver`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${window.localStorage.getItem('mesa-norte:token:v1') ?? ''}`,
          },
          body: JSON.stringify({
            pin: trip.pinRequired ? (pinDrafts[trip.id] ?? '').trim() : undefined,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'No se pudo confirmar entrega.');
      await loadTrips(branchId);
      setNotice(`Entrega confirmada para ${trip.orderFolio}. Seguimiento GPS detenido.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al confirmar entrega.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-12 text-[#162A32]">
      <header className="bg-[#103D40] px-4 py-3.5 text-white">
        <div className="mx-auto flex max-w-lg items-center justify-between">
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-[#F4A261]" />
            <div>
              <h1 className="text-sm font-extrabold">Restia Driver · Mis Entregas</h1>
              <p className="text-[11px] text-white/75">{driverName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => branchId && void loadTrips(branchId)}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15"
            aria-label="Actualizar"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-4 p-4">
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
          <div className="rounded-2xl border border-[#DFE5E8] bg-white p-10 text-center text-xs text-[#48606A]">
            Cargando viajes asignados…
          </div>
        ) : trips.length === 0 ? (
          <div className="rounded-2xl border border-[#DFE5E8] bg-white p-8 text-center text-xs text-[#48606A]">
            No tienes entregas activas en este momento.
          </div>
        ) : (
          trips.map((trip) => (
            <article
              key={trip.id}
              className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-4 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-base font-black text-[#103D40]">{trip.orderFolio}</div>
                  <div className="mt-0.5 flex items-start gap-1 text-xs text-[#48606A]">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{trip.customerAddress}</span>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
                  EN ENTREGA
                </span>
              </div>

              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(trip.customerAddress)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#103D40] bg-[#EBF4F4] text-xs font-extrabold text-[#103D40]"
              >
                <Navigation className="h-4 w-4" />
                Abrir ruta en Google Maps
                <ExternalLink className="h-3.5 w-3.5" />
              </a>

              {trip.pinRequired && (
                <div>
                  <label className="flex items-center gap-1 text-[11px] font-bold text-[#48606A]">
                    <KeyRound className="h-3.5 w-3.5 text-[#BD400D]" />
                    Solicita el código de 4 dígitos al cliente
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinDrafts[trip.id] ?? ''}
                    onChange={(e) =>
                      setPinDrafts((prev) => ({
                        ...prev,
                        [trip.id]: e.target.value.replace(/\D/g, ''),
                      }))
                    }
                    placeholder="0000"
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-lg font-black tracking-widest"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={busyId === trip.id}
                onClick={() => void handleConfirmDelivery(trip)}
                className="h-12 w-full rounded-xl bg-[#BD400D] text-sm font-extrabold text-white hover:bg-[#9F350A] disabled:opacity-40"
              >
                {busyId === trip.id ? 'Confirmando…' : 'Confirmar entrega'}
              </button>
            </article>
          ))
        )}
      </main>
    </div>
  );
}
