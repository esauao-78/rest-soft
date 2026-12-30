'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  History,
  RefreshCw,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Wine,
} from 'lucide-react';
import {
  KDS_STATUS_LABELS,
  ORDER_CHANNEL_LABELS,
  type KdsStationKind,
  type KdsTicket,
  type KdsTicketStatus,
  type OrderChannel,
  type WaiterNotification,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';
import { ModuleNav } from '@/components/suite/ModuleNav';

function formatElapsed(createdAtIso: string, nowMs: number): {
  label: string;
  minutes: number;
} {
  const createdMs = new Date(createdAtIso).getTime();
  const diffSec = Math.max(0, Math.floor((nowMs - createdMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    minutes: mins,
  };
}

function playKdsChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    // Audio bloqueado hasta interacción del usuario
  }
}

export default function CocinaKdsPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [tickets, setTickets] = useState<KdsTicket[]>([]);
  const [notifications, setNotifications] = useState<WaiterNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filtros KDS
  const [stationFilter, setStationFilter] = useState<KdsStationKind | 'todas'>('todas');
  const [areaFilter, setAreaFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState<OrderChannel | 'todos'>('todos');
  const [showHistory, setShowHistory] = useState(false);

  // Alertas y sonido configurables
  const [warningMinutes, setWarningMinutes] = useState(8);
  const [urgentMinutes, setUrgentMinutes] = useState(15);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Sincronización de reloj desde hora de servidor + estado SSE
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [connected, setConnected] = useState(false);
  const prevTicketIdsRef = useRef<Set<string>>(new Set());

  const fetchTickets = useCallback(
    async (
      targetBranchId: string,
      opts?: { playSoundOnNew?: boolean },
    ) => {
      try {
        const res = await apiClient.listKdsTickets(targetBranchId, {
          stationKind: stationFilter,
          channel: channelFilter,
          includeHistory: showHistory,
        });
        const serverNow = new Date(res.serverTime).getTime();
        setServerOffsetMs(serverNow - Date.now());

        if (opts?.playSoundOnNew && soundEnabled) {
          const hasNew = res.tickets.some(
            (t) =>
              t.status === 'pendiente' && !prevTicketIdsRef.current.has(t.id),
          );
          if (hasNew) playKdsChime();
        }
        prevTicketIdsRef.current = new Set(res.tickets.map((t) => t.id));

        setTickets(res.tickets);
        setNotifications(res.notifications);
        setError(null);
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'No se pudieron cargar las comandas de cocina.',
        );
      }
    },
    [stationFilter, channelFilter, showHistory, soundEnabled],
  );

  // Cargar sesión y sucursal inicial
  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then((me) => {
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
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Inicia sesión para abrir el monitor de cocina KDS.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Recargar cuando cambien sucursal o filtros
  useEffect(() => {
    if (!branchId) return;
    void fetchTickets(branchId, { playSoundOnNew: false });
  }, [branchId, fetchTickets]);

  // Reloj en vivo sincronizado con hora de servidor (1s)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [serverOffsetMs]);

  // Suscripción en tiempo real via SSE con re-sincronización al reconectar
  useEffect(() => {
    if (!branchId) return;
    const streamUrl = apiClient.getKdsStreamUrl(branchId);
    if (!streamUrl) return;

    const es = new EventSource(streamUrl);
    es.onopen = () => {
      setConnected(true);
      void fetchTickets(branchId, { playSoundOnNew: false });
    };
    es.onmessage = () => {
      void fetchTickets(branchId, { playSoundOnNew: true });
    };
    es.onerror = () => {
      setConnected(false);
    };

    return () => {
      es.close();
      setConnected(false);
    };
  }, [branchId, fetchTickets]);

  const handleAdvanceStatus = async (
    ticket: KdsTicket,
    nextStatus: KdsTicketStatus,
  ) => {
    if (!branchId) return;
    setError(null);
    try {
      await apiClient.updateKitchenTicket(branchId, ticket.id, {
        status: nextStatus,
        expectedVersion: ticket.version,
        expectedStationKind: ticket.stationKind,
      });
      await fetchTickets(branchId, { playSoundOnNew: false });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar el estado de la comanda.',
      );
    }
  };

  const shown = areaFilter ? tickets.filter((t) => t.stationName === areaFilter) : tickets;
  const unreadNotifs = useMemo(
    () => notifications.filter((n) => !n.read),
    [notifications],
  );

  return (
    <div className="min-h-screen bg-[#0D171A] text-white">
      {/* Encabezado oscuro KDS */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#1E353C] bg-[#102126] px-4 py-3">
        <div className="flex items-center gap-3">
          <ModuleNav />
          <div className="flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#BD400D]">
              <ChefHat className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight">
                Monitor de Cocina (KDS)
              </h1>
              {branchLabel && (
                <p className="text-xs text-[#9BB3BA]">{branchLabel}</p>
              )}
            </div>
          </div>
        </div>

        {/* Controles: Conexión, Sonido, Alertas y Recarga */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
              connected
                ? 'bg-[#0F7A4D]/25 text-[#6EE7B7] ring-1 ring-[#0F7A4D]'
                : 'bg-[#9A4D00]/30 text-[#FCD34D] ring-1 ring-[#F59E0B]'
            }`}
          >
            {connected ? (
              <>
                <Wifi className="h-4 w-4" aria-hidden="true" />
                <span>Tiempo real</span>
              </>
            ) : (
              <>
                <WifiOff className="h-4 w-4" aria-hidden="true" />
                <span>Reconectando...</span>
              </>
            )}
          </span>

          <div className="hidden items-center gap-2 rounded-xl bg-[#162C33] px-3 py-1.5 text-xs text-[#C5D6DC] md:flex">
            <label className="flex items-center gap-1">
              <span>Alerta:</span>
              <input
                type="number"
                min={1}
                max={60}
                value={warningMinutes}
                onChange={(e) =>
                  setWarningMinutes(Math.max(1, Number.parseInt(e.target.value, 10) || 8))
                }
                aria-label="Minutos para alerta amarilla"
                className="w-11 rounded bg-[#0D171A] px-1.5 py-0.5 text-center font-bold text-white tabular-nums"
              />
              <span>m</span>
            </label>
            <label className="flex items-center gap-1">
              <span>Urgente:</span>
              <input
                type="number"
                min={2}
                max={120}
                value={urgentMinutes}
                onChange={(e) =>
                  setUrgentMinutes(Math.max(2, Number.parseInt(e.target.value, 10) || 15))
                }
                aria-label="Minutos para alerta roja urgente"
                className="w-11 rounded bg-[#0D171A] px-1.5 py-0.5 text-center font-bold text-white tabular-nums"
              />
              <span>m</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => setSoundEnabled((prev) => !prev)}
            aria-pressed={soundEnabled}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
              soundEnabled
                ? 'bg-[#103D40] text-white ring-1 ring-[#2B6E73]'
                : 'bg-[#162C33] text-[#9BB3BA]'
            }`}
          >
            {soundEnabled ? (
              <>
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                <span>Sonido ON</span>
              </>
            ) : (
              <>
                <VolumeX className="h-4 w-4" aria-hidden="true" />
                <span>Silenciado</span>
              </>
            )}
          </button>

          {branchId && (
            <button
              type="button"
              onClick={() => void fetchTickets(branchId, { playSoundOnNew: false })}
              aria-label="Sincronizar comandas"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sincronizar</span>
            </button>
          )}
        </div>
      </header>

      {/* Barra de estaciones y canales */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E353C] bg-[#122429] px-4 py-3">
        <div
          role="tablist"
          aria-label="Estaciones de preparación"
          className="flex flex-wrap gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={stationFilter === 'todas'}
            onClick={() => setStationFilter('todas')}
            className={`min-h-[44px] rounded-xl px-4 py-2 text-sm font-bold ${
              stationFilter === 'todas'
                ? 'bg-[#BD400D] text-white'
                : 'bg-[#1A333A] text-[#C5D6DC] hover:bg-[#22414A]'
            }`}
          >
            Todas las estaciones
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stationFilter === 'cocina'}
            onClick={() => setStationFilter('cocina')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold ${
              stationFilter === 'cocina'
                ? 'bg-[#BD400D] text-white'
                : 'bg-[#1A333A] text-[#C5D6DC] hover:bg-[#22414A]'
            }`}
          >
            <Flame className="h-4 w-4" aria-hidden="true" />
            <span>Cocina</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stationFilter === 'barra'}
            onClick={() => setStationFilter('barra')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold ${
              stationFilter === 'barra'
                ? 'bg-[#BD400D] text-white'
                : 'bg-[#1A333A] text-[#C5D6DC] hover:bg-[#22414A]'
            }`}
          >
            <Wine className="h-4 w-4" aria-hidden="true" />
            <span>Barra</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            aria-label="Filtrar por área"
            className="h-11 rounded-xl border border-[#2B4952] bg-[#0D171A] px-3 text-xs font-bold text-white"
          >
            <option value="">Todas las áreas</option>
            {[...new Set([areaFilter, ...tickets.map((t) => t.stationName)])]
              .filter(Boolean)
              .sort((a, b) => a.localeCompare(b, 'es'))
              .map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
          </select>
          <select
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value as OrderChannel | 'todos')}
            aria-label="Filtrar por canal"
            className="h-11 rounded-xl border border-[#2B4952] bg-[#0D171A] px-3 text-xs font-bold text-white"
          >
            <option value="todos">Todos los canales</option>
            <option value="mesa">Mesa</option>
            <option value="mostrador">Mostrador</option>
            <option value="express">Express</option>
            <option value="para_llevar">Para llevar</option>
            <option value="domicilio">Domicilio</option>
          </select>

          <button
            type="button"
            aria-pressed={showHistory}
            onClick={() => setShowHistory((prev) => !prev)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              showHistory
                ? 'bg-[#103D40] text-white ring-1 ring-[#6EE7B7]'
                : 'bg-[#1A333A] text-[#C5D6DC]'
            }`}
          >
            <History className="h-4 w-4" aria-hidden="true" />
            <span>{showHistory ? 'Mostrando historial' : 'Ver historial'}</span>
          </button>
        </div>
      </div>

      {/* Avisos recientes al mesero */}
      {unreadNotifs.length > 0 && (
        <div className="border-b border-[#1E353C] bg-[#0F2F28] px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#6EE7B7]">
              <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Aviso al mesero: {unreadNotifs[0]!.message}</span>
            </div>
            {branchId && (
              <button
                type="button"
                onClick={async () => {
                  await apiClient.markKdsNotificationRead(branchId, unreadNotifs[0]!.id);
                  await fetchTickets(branchId, { playSoundOnNew: false });
                }}
                className="rounded-lg bg-white/15 px-3 py-1 text-xs font-bold text-white hover:bg-white/25"
              >
                Enterado
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tablero de comandas */}
      <main className="p-4 sm:p-6">
        {error && (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-xl border border-[#F87171] bg-[#450A0A] p-4 text-sm font-bold text-[#FECACA]"
          >
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#1E353C] bg-[#15252B] p-12 text-center text-base font-semibold text-[#9BB3BA]">
            Conectando monitor de cocina...
          </div>
        ) : shown.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2B4952] bg-[#15252B] p-12 text-center">
            <CheckCircle2
              className="mx-auto h-12 w-12 text-[#6EE7B7]"
              aria-hidden="true"
            />
            <h2 className="mt-3 text-xl font-bold">Sin comandas pendientes</h2>
            <p className="mt-1 text-sm text-[#9BB3BA]">
              Cuando un mesero envíe una ronda desde{' '}
              <Link href="/operacion/pedidos" className="font-bold text-[#6EE7B7] underline">
                Pedidos y comandas
              </Link>
              , aparecerá aquí automáticamente.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {shown.map((ticket) => {
              const elapsed = formatElapsed(ticket.createdAt, nowMs);
              const isDone =
                ticket.status === 'entregado' || ticket.status === 'cancelado';
              const isUrgent = !isDone && elapsed.minutes >= urgentMinutes;
              const isWarning =
                !isDone && !isUrgent && elapsed.minutes >= warningMinutes;

              const headerColor =
                ticket.status === 'cancelado'
                  ? 'bg-[#7F1D1D]'
                  : ticket.status === 'listo'
                    ? 'bg-[#065F46]'
                    : ticket.status === 'entregado'
                      ? 'bg-[#1F2937]'
                      : isUrgent
                        ? 'bg-[#991B1B]'
                        : isWarning
                          ? 'bg-[#9A4D00]'
                          : ticket.status === 'en_preparacion'
                            ? 'bg-[#1E3A8A]'
                            : 'bg-[#103D40]';

              return (
                <article
                  key={ticket.id}
                  className={`flex flex-col justify-between overflow-hidden rounded-2xl border-2 bg-[#15252B] shadow-lg ${
                    isUrgent
                      ? 'border-[#EF4444]'
                      : isWarning
                        ? 'border-[#F59E0B]'
                        : ticket.status === 'listo'
                          ? 'border-[#10B981]'
                          : 'border-[#26424B]'
                  }`}
                >
                  <div>
                    {/* Cabecera grande de comanda */}
                    <div className={`flex items-center justify-between gap-2 px-4 py-3 ${headerColor}`}>
                      <div>
                        <div className="text-xl font-black leading-tight">
                          {ticket.tableNumber
                            ? `Mesa ${ticket.tableNumber}`
                            : ORDER_CHANNEL_LABELS[ticket.channel]}
                        </div>
                        <div className="text-xs font-bold text-white/90">
                          {ticket.orderFolio} · Ronda #{ticket.roundNumber} ·{' '}
                          {ticket.stationName}
                        </div>
                      </div>

                      <div className="text-right tabular-nums">
                        <div className="inline-flex items-center gap-1 rounded-lg bg-black/30 px-2.5 py-1 text-lg font-black">
                          <Clock className="h-4 w-4" aria-hidden="true" />
                          <span>{elapsed.label}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] font-bold uppercase text-white/90">
                          {KDS_STATUS_LABELS[ticket.status]}
                        </div>
                      </div>
                    </div>

                    {/* Partidas grandes legibles a distancia */}
                    <ul className="divide-y divide-[#233B43] p-4">
                      {ticket.items.map((item, index) => (
                        <li
                          key={`${item.lineItemId}-${index}`}
                          className={`py-2.5 first:pt-0 last:pb-0 ${
                            item.canceled ? 'opacity-60' : ''
                          }`}
                        >
                          <div
                            className={`text-lg font-extrabold leading-snug ${
                              item.canceled
                                ? 'line-through text-[#FCA5A5]'
                                : 'text-white'
                            }`}
                          >
                            {item.quantity}× {item.name}
                          </div>
                          {item.combo && (
                            <div className="mt-1 mr-1.5 inline-block rounded-md bg-[#7C3AED]/35 px-2 py-0.5 text-sm font-bold text-[#DDD6FE]">
                              {item.combo}
                            </div>
                          )}
                          {item.note && (
                            <div className="mt-1 inline-block rounded-md bg-[#F59E0B]/20 px-2 py-0.5 text-sm font-bold text-[#FCD34D]">
                              Nota: {item.note}
                            </div>
                          )}
                          {item.canceled && (
                            <div className="mt-1 text-xs font-bold text-[#FCA5A5]">
                              CANCELADA{item.cancelReason ? `: ${item.cancelReason}` : ''}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Botón grande táctil según estado */}
                  <div className="border-t border-[#233B43] p-3">
                    {ticket.status === 'pendiente' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleAdvanceStatus(ticket, 'en_preparacion')
                        }
                        className="min-h-[52px] w-full rounded-xl bg-[#2563EB] px-4 py-3 text-base font-extrabold text-white hover:bg-[#1D4ED8]"
                      >
                        Iniciar preparación
                      </button>
                    )}

                    {ticket.status === 'en_preparacion' && (
                      <button
                        type="button"
                        onClick={() => void handleAdvanceStatus(ticket, 'listo')}
                        className="min-h-[52px] w-full rounded-xl bg-[#059669] px-4 py-3 text-base font-extrabold text-white hover:bg-[#047857]"
                      >
                        Marcar LISTO
                      </button>
                    )}

                    {ticket.status === 'listo' && (
                      <button
                        type="button"
                        onClick={() => void handleAdvanceStatus(ticket, 'entregado')}
                        className="min-h-[52px] w-full rounded-xl bg-[#BD400D] px-4 py-3 text-base font-extrabold text-white hover:bg-[#9F350A]"
                      >
                        Marcar entregado
                      </button>
                    )}

                    {(ticket.status === 'entregado' ||
                      ticket.status === 'cancelado') && (
                      <div className="py-2 text-center text-xs font-bold uppercase tracking-wider text-[#9BB3BA]">
                        {ticket.status === 'entregado'
                          ? 'Comanda entregada'
                          : 'Comanda cancelada'}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
