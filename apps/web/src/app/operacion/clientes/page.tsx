'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Gift,
  RefreshCw,
  Upload,
  UserX,
  Users,
} from 'lucide-react';
import {
  CUSTOMER_GROUP_LABELS,
  RESERVATION_STATUS_LABELS,
  formatMxn,
  type CustomerGroup,
  type CustomerRecord,
  type DiningTable,
  type ReservationRecord,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

type CrmTab = 'clientes' | 'reservas' | 'importar';

export default function ClientesReservasPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<CrmTab>('clientes');

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Nuevo cliente
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custGroup, setCustGroup] = useState<CustomerGroup>('nuevo');
  const [custPrefs, setCustPrefs] = useState('');

  // Nueva reserva
  const [resDate, setResDate] = useState('2026-12-24');
  const [resTime, setResTime] = useState('20:00');
  const [resParty, setResParty] = useState('4');
  const [resTableId, setResTableId] = useState('');
  const [resName, setResName] = useState('');
  const [resPhone, setResPhone] = useState('');
  const [resNotes, setResNotes] = useState('');
  const [resAllowWaitlist, setResAllowWaitlist] = useState(false);

  // Importar CSV
  const [csvText, setCsvText] = useState(
    'nombre,telefono,correo,grupo\nLucía Beltrán,669-300-1122,lucia@ejemplo.mx,vip\nJorge Tirado,669-400-3344,jorge@ejemplo.mx,frecuente',
  );

  const loadAll = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getBranchCrm(targetBranchId);
    setCustomers(res.customers);
    setReservations(res.reservations);
    setTables(res.tables);
    setResTableId((prev) => prev || res.tables[0]?.id || '');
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
            : 'Inicia sesión para gestionar clientes y reservas.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.upsertCustomer(branchId, {
        name: custName.trim(),
        phone: custPhone.trim(),
        email: custEmail.trim(),
        group: custGroup,
        preferences: custPrefs.trim(),
        consentEmail: Boolean(custEmail.trim()),
        consentWhatsapp: Boolean(custPhone.trim()),
      });
      setCustName('');
      setCustPhone('');
      setCustEmail('');
      setCustPrefs('');
      await loadAll(branchId);
      setNotice('Cliente guardado en el directorio.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cliente.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleUnsubscribe = async (c: CustomerRecord) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.upsertCustomer(branchId, {
        id: c.id,
        name: c.name,
        unsubscribed: !c.unsubscribed,
      });
      await loadAll(branchId);
      setNotice(
        !c.unsubscribed
          ? `${c.name} dado de baja: queda excluido de todas las campañas.`
          : `${c.name} reactivado.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar consentimiento.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoyaltyAction = async (
    customer: CustomerRecord,
    type: 'acumulacion' | 'reversion_reembolso',
  ) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.applyLoyaltyEvent(branchId, {
        customerId: customer.id,
        type,
        points: 20,
        reference: type === 'acumulacion' ? 'COMPRA-DEMO' : 'REEMBOLSO-DEMO',
        eventKey:
          type === 'reversion_reembolso'
            ? `rev-${customer.id}-demo`
            : `acc-${customer.id}-${Date.now()}`,
      });
      await loadAll(branchId);
      setNotice(
        res.duplicateIgnored
          ? `Reversión ya aplicada anteriormente para ${customer.name} (no revierte puntos dos veces).`
          : `Puntos de ${customer.name} actualizados: ${res.customer.pointsBalance} pts.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar puntos.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.createReservation(branchId, {
        dateLocal: resDate,
        timeLocal: resTime,
        partySize: Number.parseInt(resParty, 10) || 2,
        tableId: resTableId || null,
        customerName: resName.trim(),
        customerPhone: resPhone.trim(),
        notes: resNotes.trim(),
        allowWaitlist: resAllowWaitlist,
      });
      setResName('');
      setResPhone('');
      setResNotes('');
      await loadAll(branchId);
      setNotice(
        `Reserva ${RESERVATION_STATUS_LABELS[res.reservation.status]} para ${res.reservation.customerName}${res.reservation.tableNumber ? ` (Mesa #${res.reservation.tableNumber})` : ''}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la reserva.');
    } finally {
      setBusy(false);
    }
  };

  const handleReservationAction = async (
    reservationId: string,
    action: 'llegada' | 'cancelada' | 'ausencia' | 'recordatorio',
  ) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.updateReservationStatus(branchId, reservationId, action);
      await loadAll(branchId);
      setNotice(
        action === 'llegada'
          ? `Llegada confirmada y cuenta vinculada (${res.linkedOrderId ?? 'OK'}).`
          : action === 'cancelada'
            ? 'Reserva cancelada: disponibilidad liberada inmediatamente.'
            : action === 'recordatorio'
              ? 'Recordatorio marcado como enviado.'
              : 'Reserva marcada como ausencia.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar reserva.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.importCustomersCsv(branchId, csvText);
      await loadAll(branchId);
      setNotice(`${res.importedCount} cliente(s) importado(s) al directorio.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo importar CSV.');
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
              Clientes, Fidelización y Reservas · Fase 10
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/reservar"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-1.5 text-xs font-bold text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Portal público de reservas</span>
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

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3.5 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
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

        <div
          role="tablist"
          aria-label="Secciones de clientes y reservas"
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'clientes'}
            onClick={() => setActiveTab('clientes')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'clientes'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Directorio, Puntos y Campañas ({customers.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'reservas'}
            onClick={() => setActiveTab('reservas')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'reservas'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            <span>Reservas y Lista de Espera ({reservations.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'importar'}
            onClick={() => setActiveTab('importar')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'importar'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Importar CSV</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando directorio y reservas...
          </div>
        ) : activeTab === 'clientes' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="space-y-2.5 lg:col-span-7">
              {customers.map((c) => (
                <div
                  key={c.id}
                  className={`space-y-2 rounded-xl border p-4 text-xs ${
                    c.unsubscribed
                      ? 'border-[#F5B5B5] bg-[#FFF2F2]/50'
                      : 'border-[#DFE5E8] bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <strong className="text-sm text-[#162A32]">{c.name}</strong>{' '}
                      <span className="rounded bg-[#EAF2FF] px-2 py-0.5 text-[10px] font-bold text-[#134B9A]">
                        {CUSTOMER_GROUP_LABELS[c.group]}
                      </span>
                      {c.unsubscribed && (
                        <span className="ml-1 rounded bg-[#9B1C1C] px-2 py-0.5 text-[10px] font-bold text-white">
                          Baja de campañas
                        </span>
                      )}
                      <div className="mt-1 text-[#48606A]">
                        {c.phone || 'Sin tel.'} · {c.email || 'Sin correo'} · Visitas:{' '}
                        {c.visitsCount}
                      </div>
                      {c.preferences && (
                        <div className="mt-0.5 text-[11px] text-[#48606A]">
                          Preferencias: {c.preferences}
                        </div>
                      )}
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-sm font-extrabold text-[#103D40]">
                        {c.pointsBalance} pts
                      </div>
                      <div className="text-[11px] text-[#48606A]">
                        Crédito: {formatMxn(c.creditLimitCents)}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLoyaltyAction(c, 'acumulacion')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#103D40] px-2.5 text-[11px] font-bold text-white"
                    >
                      <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>+20 pts</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLoyaltyAction(c, 'reversion_reembolso')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-[11px] font-bold text-[#162A32]"
                    >
                      Revertir 20 pts (reembolso único)
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleUnsubscribe(c)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#F5B5B5] bg-white px-2.5 text-[11px] font-bold text-[#9B1C1C]"
                    >
                      <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{c.unsubscribed ? 'Reactivar campañas' : 'Dar de baja campañas'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </section>

            <section className="lg:col-span-5">
              <form
                onSubmit={(e) => void handleSaveCustomer(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <h2 className="text-sm font-extrabold text-[#162A32]">Nuevo cliente</h2>
                <input
                  type="text"
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="Nombre completo *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    placeholder="Teléfono / WhatsApp"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                  />
                  <input
                    type="email"
                    value={custEmail}
                    onChange={(e) => setCustEmail(e.target.value)}
                    placeholder="Correo"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                  />
                </div>
                <select
                  value={custGroup}
                  onChange={(e) => setCustGroup(e.target.value as CustomerGroup)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-bold"
                >
                  {(Object.keys(CUSTOMER_GROUP_LABELS) as CustomerGroup[]).map((g) => (
                    <option key={g} value={g}>
                      Grupo: {CUSTOMER_GROUP_LABELS[g]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={custPrefs}
                  onChange={(e) => setCustPrefs(e.target.value)}
                  placeholder="Preferencias / alergias..."
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#BD400D] text-xs font-bold text-white"
                >
                  Guardar cliente
                </button>
              </form>
            </section>
          </div>
        ) : activeTab === 'reservas' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="lg:col-span-5">
              <form
                onSubmit={(e) => void handleCreateReservation(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Nueva reserva (bloqueo transaccional por franja)
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    required
                    value={resDate}
                    onChange={(e) => setResDate(e.target.value)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                  />
                  <input
                    type="time"
                    required
                    value={resTime}
                    onChange={(e) => setResTime(e.target.value)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={resParty}
                    onChange={(e) => setResParty(e.target.value)}
                    placeholder="Personas"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-bold"
                  />
                  <select
                    value={resTableId}
                    onChange={(e) => setResTableId(e.target.value)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold"
                  >
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        Mesa #{t.number} (cap. {t.capacity})
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  required
                  value={resName}
                  onChange={(e) => setResName(e.target.value)}
                  placeholder="Nombre de quien reserva *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                <input
                  type="text"
                  value={resPhone}
                  onChange={(e) => setResPhone(e.target.value)}
                  placeholder="Teléfono"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                <input
                  type="text"
                  value={resNotes}
                  onChange={(e) => setResNotes(e.target.value)}
                  placeholder="Observaciones (ej. cumpleaños, terraza)"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={resAllowWaitlist}
                    onChange={(e) => setResAllowWaitlist(e.target.checked)}
                  />
                  <span>Si no hay mesa libre, enviar a lista de espera</span>
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#BD400D] text-xs font-bold text-white"
                >
                  Confirmar reserva
                </button>
              </form>
            </section>

            <section className="space-y-2.5 lg:col-span-7">
              {reservations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
                  Aún no hay reservas registradas. Crea una a la izquierda o prueba el portal
                  público.
                </div>
              ) : (
                reservations.map((r) => (
                  <div
                    key={r.id}
                    className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <strong className="text-sm">{r.customerName}</strong> ·{' '}
                        <span>
                          {r.dateLocal} {r.timeLocal} ({r.partySize} pax)
                        </span>{' '}
                        ·{' '}
                        <strong>
                          {r.tableNumber ? `Mesa #${r.tableNumber}` : 'Lista de espera'}
                        </strong>
                      </div>
                      <span className="rounded-full bg-[#EAF2FF] px-2.5 py-0.5 text-[10px] font-bold text-[#134B9A]">
                        {RESERVATION_STATUS_LABELS[r.status]}
                      </span>
                    </div>
                    {r.linkedOrderId && (
                      <div className="font-semibold text-[#0B6640]">
                        Cuenta vinculada: {r.linkedOrderId}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {r.status === 'confirmada' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleReservationAction(r.id, 'llegada')}
                            className="h-8 rounded-lg bg-[#0B6640] px-2.5 text-[11px] font-bold text-white"
                          >
                            Marcar llegada (vincular cuenta)
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReservationAction(r.id, 'recordatorio')}
                            className="h-8 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-[11px] font-bold"
                          >
                            {r.reminderSent ? 'Recordatorio enviado' : 'Enviar recordatorio'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReservationAction(r.id, 'cancelada')}
                            className="h-8 rounded-lg border border-[#F5B5B5] bg-white px-2.5 text-[11px] font-bold text-[#9B1C1C]"
                          >
                            Cancelar (liberar)
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReservationAction(r.id, 'ausencia')}
                            className="h-8 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-[11px] font-bold text-[#48606A]"
                          >
                            Ausencia
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleImportCsv(e)}
            className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
          >
            <h2 className="text-sm font-extrabold text-[#162A32]">
              Importar clientes por CSV (nombre,telefono,correo,grupo)
            </h2>
            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 font-mono text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-10 rounded-xl bg-[#103D40] px-5 text-xs font-bold text-white"
            >
              Importar al directorio
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
