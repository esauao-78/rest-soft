'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, CheckCircle2, AlertCircle, UtensilsCrossed } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { currentCampaign } from '@/lib/campaign-origin';
import { dayLabel, todayIso } from '@/lib/suite';

export default function PortalReservarPublicoPage() {
  const [portal, setPortal] = useState<{
    branchId: string;
    branchName: string;
    businessName: string;
  } | null>(null);
  const [slug, setSlug] = useState('');
  const [busy, setBusy] = useState(false);
  const [dateLocal, setDateLocal] = useState('');
  const [timeLocal, setTimeLocal] = useState('19:30');
  const [partySize, setPartySize] = useState('2');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [allowWaitlist, setAllowWaitlist] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  useEffect(() => {
    setDateLocal(todayIso());
    const params = new URLSearchParams(window.location.search);
    const storeSlug = params.get('slug')?.trim() ?? '';
    setSlug(storeSlug);
    const ref = params.get('sucursal')?.trim() || storeSlug;
    if (!ref) {
      setError('Este enlace está incompleto. Pide al restaurante su enlace de reservas.');
      return;
    }
    apiClient
      .getPublicReservationPortal(ref)
      .then(setPortal)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'No se pudo abrir el portal de reservas.'),
      );
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portal) return;
    setBusy(true);
    setError(null);
    setConfirmation(null);
    try {
      const res = await apiClient.createPublicReservation(portal.branchId, {
        dateLocal,
        timeLocal,
        partySize: Number.parseInt(partySize, 10) || 2,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        notes: notes.trim(),
        allowWaitlist,
        campaign: currentCampaign(),
      });
      setConfirmation(
        `${
          res.reservation.tableNumber
            ? `Reserva confirmada en la mesa ${res.reservation.tableNumber}`
            : 'Quedaste en lista de espera'
        }, ${res.reservation.customerName}: ${dayLabel(res.reservation.dateLocal)} a las ${res.reservation.timeLocal}.`,
      );
      setCustomerName('');
      setCustomerPhone('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la reserva.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] px-4 py-8 text-[#162A32]">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="rounded-2xl bg-[#103D40] p-6 text-white">
          <div className="flex items-center gap-2">
            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-wider text-white/80">
              {portal ? `${portal.businessName} · ${portal.branchName}` : 'Reservaciones en línea'}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-extrabold">Reserva tu mesa en línea</h1>
          <p className="mt-1 text-xs text-white/80">
            Confirmación instantánea o lista de espera.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {confirmation && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{confirmation}</span>
          </div>
        )}

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-6 shadow-sm"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#48606A]">Fecha</label>
              <input
                type="date"
                required
                min={todayIso()}
                value={dateLocal}
                onChange={(e) => setDateLocal(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#48606A]">Hora</label>
              <input
                type="time"
                required
                value={timeLocal}
                onChange={(e) => setTimeLocal(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#48606A]">Comensales</label>
            <input
              type="number"
              min={1}
              max={30}
              value={partySize}
              onChange={(e) => setPartySize(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm font-bold"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#48606A]">Tu nombre *</label>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Ej. Andrea López"
              className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#48606A]">WhatsApp / Teléfono</label>
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="669-123-4567"
              className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#48606A]">Observaciones</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Silla para bebé, mesa en terraza..."
              className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={allowWaitlist}
              onChange={(e) => setAllowWaitlist(e.target.checked)}
            />
            <span>Acepto ingresar a lista de espera si la franja está llena</span>
          </label>

          <button
            type="submit"
            disabled={!portal || busy}
            className="disabled:opacity-50 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] text-sm font-extrabold text-white"
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            <span>Confirmar reserva</span>
          </button>

          <div className="pt-2 text-center text-xs text-[#48606A]">
            <Link
              href={slug ? `/tienda?slug=${encodeURIComponent(slug)}` : '/tienda'}
              className="font-bold text-[#103D40] hover:underline">
              ¿Prefieres pedir a domicilio o recoger? Ir a la Tienda en línea →
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
