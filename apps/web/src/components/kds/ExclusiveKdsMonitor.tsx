'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChefHat,
  Clock,
  KeyRound,
  LogOut,
  Maximize2,
  Printer,
  Volume2,
  VolumeX,
  Wine,
} from 'lucide-react';
import {
  type KdsStationKind,
  type KdsTicket,
  type SessionContext,
} from '@mesa-norte/contracts';
import {
  apiClient,
  getStoredBranchId,
} from '@/lib/api-client';
import { printReceipt, stationHtml } from '@/lib/print-order';
import { getPrintSettings, savePrintSettings } from '@/lib/print-settings';
import { useLogout } from '@/components/auth/ClerkWrapper';
import { SwitchEmployeeModal } from '@/components/auth/SwitchEmployeeModal';

interface Props {
  stationKind: KdsStationKind; // 'cocina' | 'barra'
  title: string;
}

function formatCountdown(seconds: number): string {
  const abs = Math.max(0, Math.abs(Math.round(seconds)));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function isAllowedStation(ticket: KdsTicket, stations: string[] = []): boolean {
  if (stations.length === 0) return true;
  const name = ticket.stationName.toLowerCase();
  return stations.some((s) => name.includes(s.toLowerCase()) || s.toLowerCase().includes(name));
}

export function ExclusiveKdsMonitor({ stationKind, title }: Props) {
  const logout = useLogout();
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [tickets, setTickets] = useState<KdsTicket[]>([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [connected, setConnected] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const [autoPrint, setAutoPrint] = useState(false);
  useEffect(() => setAutoPrint(getPrintSettings().autoKitchen), []);

  const allowedStations = session?.operationalProfile?.allowedStations;
  const seenTicketIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const allowedStationsRef = useRef(allowedStations);
  allowedStationsRef.current = allowedStations;

  const playChime = useCallback(() => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.value = 0.12;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch {
      // Ignorar si el navegador bloquea autoplay de audio
    }
  }, [soundEnabled]);

  const fetchTickets = useCallback(
    async (targetBranchId: string) => {
      try {
        const res = await apiClient.listKdsTickets(targetBranchId, { stationKind });
        setConnected(true);
        const serverTs = Date.parse(res.serverTime);
        if (Number.isFinite(serverTs)) {
          setServerOffsetMs(serverTs - Date.now());
        }
        const activeTickets = res.tickets.filter(
          (t) => t.status !== 'listo' && t.status !== 'cancelado',
        );

        if (initializedRef.current) {
          const fresh: KdsTicket[] = [];
          for (const t of activeTickets) {
            if (!seenTicketIdsRef.current.has(t.id)) {
              fresh.push(t);
              seenTicketIdsRef.current.add(t.id);
            }
          }
          if (fresh.length > 0) playChime();
          const mine = fresh.filter((t) => isAllowedStation(t, allowedStationsRef.current));
          // Todas en un solo trabajo: el navegador no imprime dos a la vez
          if (mine.length > 0 && getPrintSettings().autoKitchen) {
            printReceipt(mine.map(stationHtml).join('<div style="break-after:page"></div>'));
          }
        } else {
          for (const t of activeTickets) seenTicketIdsRef.current.add(t.id);
          initializedRef.current = true;
        }
        setTickets(activeTickets);
      } catch (err) {
        setConnected(false);
        setError(err instanceof Error ? err.message : 'Error de conexión con KDS.');
      }
    },
    [playChime, stationKind],
  );

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        setSession(me.session);
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) return;
        setBranchId(branch.id);
        await fetchTickets(branch.id);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Inicia sesión.');
      });
    return () => {
      active = false;
    };
  }, [fetchTickets]);

  // Refresco periódico + reloj local cada segundo sincronizado con servidor
  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    if (!branchId) return;
    const poll = window.setInterval(() => {
      void fetchTickets(branchId);
    }, 5000);
    return () => window.clearInterval(poll);
  }, [branchId, fetchTickets]);

  const visibleTickets = useMemo(
    () => tickets.filter((t) => isAllowedStation(t, allowedStations)),
    [allowedStations, tickets],
  );

  const handleTransition = async (ticket: KdsTicket, nextStatus: 'en_preparacion' | 'listo') => {
    if (!branchId) return;
    setBusyId(ticket.id);
    setError(null);
    try {
      await apiClient.updateKitchenTicket(branchId, ticket.id, {
        status: nextStatus,
        expectedVersion: ticket.version,
        expectedStationKind: stationKind,
      });
      await fetchTickets(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la comanda.');
    } finally {
      setBusyId(null);
    }
  };

  const serverNow = nowMs + serverOffsetMs;

  return (
    <div className="min-h-screen bg-black text-white">
      {/* Barra superior minimalista sin menús administrativos ni precios */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950 px-4 py-3">
        <div className="flex items-center gap-3">
          {stationKind === 'barra' ? (
            <Wine className="h-6 w-6 text-amber-400" />
          ) : (
            <ChefHat className="h-6 w-6 text-emerald-400" />
          )}
          <div>
            <h1 className="text-lg font-black tracking-tight">{title}</h1>
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span
                className={`h-2 w-2 rounded-full ${
                  connected ? 'bg-emerald-400' : 'bg-red-500'
                }`}
              />
              <span>{connected ? 'En línea' : 'Reconectando…'}</span>
              <span>·</span>
              <span>{visibleTickets.length} comanda(s) activas</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={autoPrint}
            onClick={() => {
              savePrintSettings({ ...getPrintSettings(), autoKitchen: !autoPrint });
              setAutoPrint(!autoPrint);
            }}
            className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
              autoPrint
                ? 'border-emerald-500 bg-emerald-600 text-white'
                : 'border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800'
            }`}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            {autoPrint ? 'Imprime sola' : 'Imprimir al llegar'}
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
            aria-label="Sonido"
          >
            {soundEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
            aria-label="Pantalla completa"
          >
            <Maximize2 className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setShowSwitchModal(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-xs font-bold text-zinc-100 hover:bg-zinc-800"
          >
            <KeyRound className="h-4 w-4" />
            Cambiar
          </button>
          <button
            type="button"
            onClick={logout}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            aria-label="Salir"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </header>

      <main className="p-4">
        {error && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-700 bg-red-950/70 p-3 text-sm font-bold text-red-200">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {visibleTickets.length === 0 ? (
          <div className="flex min-h-[65vh] flex-col items-center justify-center text-center text-zinc-500">
            <CheckCircle2 className="mb-3 h-14 w-14 text-emerald-500/50" />
            <p className="text-2xl font-black text-zinc-300">Sin pedidos pendientes</p>
            <p className="mt-1 text-sm">
              Las nuevas comandas aparecerán aquí automáticamente.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleTickets.map((t) => {
              const targetSec = Math.max(60, (stationKind === 'barra' ? 5 : 15) * 60);
              const startedTs = Date.parse(t.createdAt);
              const elapsedSec = Math.max(0, Math.floor((serverNow - startedTs) / 1000));
              const remainingSec = targetSec - elapsedSec;
              const isOverdue = remainingSec < 0;
              const isWarn = !isOverdue && remainingSec <= targetSec * 0.25;
              const pctRemaining = Math.max(0, Math.min(100, (remainingSec / targetSec) * 100));

              const borderColor = isOverdue
                ? 'border-red-500'
                : isWarn
                  ? 'border-amber-400'
                  : 'border-emerald-500';
              const barColor = isOverdue
                ? 'bg-red-500'
                : isWarn
                  ? 'bg-amber-400'
                  : 'bg-emerald-500';

              return (
                <article
                  key={t.id}
                  className={`flex flex-col justify-between rounded-2xl border-2 bg-zinc-950 p-4 ${borderColor}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 border-b border-zinc-800 pb-3">
                      <div>
                        <div className="text-2xl font-black text-white">
                          {t.tableNumber ? `MESA #${t.tableNumber}` : t.channel.toUpperCase()}
                        </div>
                        <div className="font-mono text-xs text-zinc-400">
                          {t.orderFolio} · Ronda {t.roundNumber} · {t.stationName}
                        </div>
                      </div>
                      <div
                        className={`rounded-xl px-3 py-1.5 text-right font-mono ${
                          isOverdue
                            ? 'bg-red-600 text-white'
                            : isWarn
                              ? 'bg-amber-400 text-black'
                              : 'bg-emerald-600 text-white'
                        }`}
                      >
                        <div className="flex items-center gap-1 text-lg font-black">
                          <Clock className="h-4 w-4" />
                          {isOverdue ? `+${formatCountdown(remainingSec)}` : formatCountdown(remainingSec)}
                        </div>
                        <div className="text-[10px] font-bold uppercase">
                          {isOverdue ? 'Retraso' : 'Restante'}
                        </div>
                      </div>
                    </div>

                    {/* Barra descendente de tiempo restante */}
                    <div className="my-3 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full transition-all duration-500 ${barColor}`}
                        style={{ width: `${pctRemaining}%` }}
                      />
                    </div>

                    {/* Partidas sin precios ni datos privados del cliente */}
                    <ul className="space-y-2.5">
                      {t.items.map((it, idx) => (
                        <li key={`${it.name}-${idx}`} className="rounded-xl bg-zinc-900 px-3 py-2.5">
                          <div className="text-lg font-black text-white">
                            {it.quantity}× {it.name}
                          </div>
                          {it.combo && (
                            <div className="mt-1 rounded-md bg-violet-500/25 px-2 py-1 text-sm font-extrabold text-violet-200">
                              {it.combo}
                            </div>
                          )}
                          {it.note && (
                            <div className="mt-1 rounded-md bg-amber-500/20 px-2 py-1 text-sm font-extrabold text-amber-300">
                              ★ {it.note}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-4 grid grid-cols-[auto_1fr_1fr] gap-2 pt-2">
                    <button
                      type="button"
                      aria-label="Imprimir comanda"
                      title="Imprimir comanda"
                      onClick={() => printReceipt(stationHtml(t))}
                      className="flex h-14 w-14 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800"
                    >
                      <Printer className="h-5 w-5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === t.id || t.status === 'en_preparacion'}
                      onClick={() => void handleTransition(t, 'en_preparacion')}
                      className="h-14 rounded-xl bg-sky-600 text-sm font-black uppercase text-white hover:bg-sky-500 disabled:opacity-35"
                    >
                      En preparación
                    </button>
                    <button
                      type="button"
                      disabled={busyId === t.id}
                      onClick={() => void handleTransition(t, 'listo')}
                      className="h-14 rounded-xl bg-emerald-600 text-sm font-black uppercase text-white hover:bg-emerald-500 disabled:opacity-40"
                    >
                      Marcar listo
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {showSwitchModal && (
        <SwitchEmployeeModal
          currentUserName={session?.user.fullName ?? title}
          onClose={() => setShowSwitchModal(false)}
        />
      )}
    </div>
  );
}
