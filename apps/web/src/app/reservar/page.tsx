'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarClock, CheckCircle2, AlertCircle, UtensilsCrossed } from 'lucide-react';
import { apiClient } from '@/lib/api-client';

export default function PortalReservarPublicoPage() {
  const [dateLocal, setDateLocal] = useState('2026-12-25');
  const [timeLocal, setTimeLocal] = useState('19:30');
  const [partySize, setPartySize] = useState('2');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [allowWaitlist, setAllowWaitlist] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfirmation(null);
    try {
      const res = await apiClient.createPublicReservation('branch-brisa-centro', {
        dateLocal,
        timeLocal,
        partySize: Number.parseInt(partySize, 10) || 2,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        notes: notes.trim(),
        allowWaitlist,
      });
      setConfirmation(
        `¡Reserva registrada (${res.reservation.status}) para ${res.reservation.customerName} el ${res.reservation.dateLocal} a las ${res.reservation.timeLocal}${res.reservation.tableNumber ? ` · Mesa #${res.reservation.tableNumber}` : ' · Lista de espera'}!`,
      );
      setCustomerName('');
      setCustomerPhone('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la reserva.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] px-4 py-8 text-[#162A32]">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="rounded-2xl bg-[#103D40] p-6 text-white">
          <div className="flex items-center gap-2">
            <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-wider text-white/80">
              Brisa del Puerto · Mazatlán
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-extrabold">Reserva tu mesa en línea</h1>
          <p className="mt-1 text-xs text-white/80">
            Hora local de Mazatlán · Confirmación instantánea o lista de espera.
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
              max={12}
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
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] text-sm font-extrabold text-white"
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            <span>Confirmar reserva</span>
          </button>

          <div className="pt-2 text-center text-xs text-[#48606A]">
            <Link href="/tienda" className="font-bold text-[#103D40] hover:underline">
              ¿Prefieres pedir a domicilio o recoger? Ir a la Tienda en línea →
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
