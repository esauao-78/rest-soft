'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  ATTENDANCE_EVENT_LABELS,
  type AttendanceEventKind,
  type HrQrChallenge,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

const KIOSK_TOKEN_STORAGE = 'restia:kiosk:device-token:v1';
const KIOSK_OFFLINE_QUEUE = 'restia:kiosk:offline-queue:v1';

interface QueuedClockItem {
  employeeCode: string;
  pin: string;
  kind: AttendanceEventKind;
  clientEventId: string;
  offlineCapturedAt: string;
  offlineSequence: number;
}

export default function RelojChecadorKioskPage() {
  const [deviceToken, setDeviceToken] = useState<string>('');
  const [tokenInput, setTokenInput] = useState<string>('');
  const [status, setStatus] = useState<{
    deviceName: string;
    organizationName: string;
    branchName: string;
    timezone: string;
    offlineAllowed: boolean;
  } | null>(null);

  const [nowStr, setNowStr] = useState('');
  const [online, setOnline] = useState(true);
  const [queueCount, setQueueCount] = useState(0);

  // Marcación por Código + PIN
  const [employeeCode, setEmployeeCode] = useState('');
  const [pin, setPin] = useState('');
  const [selectedKind, setSelectedKind] = useState<AttendanceEventKind>('entrada');

  // QR dinámico de 30s
  const [qrChallenge, setQrChallenge] = useState<HrQrChallenge | null>(null);
  const [qrSecondsLeft, setQrSecondsLeft] = useState(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ephemeralConfirm, setEphemeralConfirm] = useState<string | null>(null);

  // Reloj en vivo + estado de red
  useEffect(() => {
    const updateClock = () => {
      setNowStr(
        new Intl.DateTimeFormat('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(new Date()),
      );
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Cargar token desde URL (?token=...) o localStorage
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('token')?.trim();
    const saved = fromUrl || window.localStorage.getItem(KIOSK_TOKEN_STORAGE) || '';
    if (saved) {
      setDeviceToken(saved);
      window.localStorage.setItem(KIOSK_TOKEN_STORAGE, saved);
    }
    try {
      const rawQ = window.localStorage.getItem(KIOSK_OFFLINE_QUEUE);
      const parsed = rawQ ? (JSON.parse(rawQ) as QueuedClockItem[]) : [];
      setQueueCount(parsed.length);
    } catch {
      setQueueCount(0);
    }
  }, []);

  const loadKioskStatus = useCallback(async (tok: string) => {
    if (!tok) return;
    try {
      const res = await apiClient.getKioskAttendanceStatus(tok);
      setStatus({
        deviceName: res.deviceName,
        organizationName: res.organizationName,
        branchName: res.branchName,
        timezone: res.timezone,
        offlineAllowed: res.offlineAllowed,
      });
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo autenticar esta tablet quiosco.',
      );
    }
  }, []);

  useEffect(() => {
    if (deviceToken) {
      void loadKioskStatus(deviceToken);
    }
  }, [deviceToken, loadKioskStatus]);

  // Refrescar QR dinámico cada 30 segundos cuando está en línea
  const refreshQr = useCallback(async () => {
    if (!deviceToken || !online) return;
    try {
      const res = await apiClient.issueKioskQrChallenge(deviceToken);
      setQrChallenge(res.challenge);
      setQrSecondsLeft(30);
    } catch {
      // Silencioso en caso de pérdida de red
    }
  }, [deviceToken, online]);

  useEffect(() => {
    if (!status || !online) return;
    void refreshQr();
    const id = window.setInterval(() => {
      setQrSecondsLeft((prev) => {
        if (prev <= 1) {
          void refreshQr();
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [status, online, refreshQr]);

  // Confirmación breve que se borra automáticamente a los 3.5 segundos
  const showBriefConfirm = (msg: string) => {
    setEphemeralConfirm(msg);
    setEmployeeCode('');
    setPin('');
    window.setTimeout(() => {
      setEphemeralConfirm(null);
    }, 3500);
  };

  const handleSyncOffline = async () => {
    if (!deviceToken || !online) return;
    try {
      const rawQ = window.localStorage.getItem(KIOSK_OFFLINE_QUEUE);
      const list = rawQ ? (JSON.parse(rawQ) as QueuedClockItem[]) : [];
      if (list.length === 0) return;
      setBusy(true);
      const res = await apiClient.syncKioskOfflineQueue(deviceToken, list);
      window.localStorage.setItem(KIOSK_OFFLINE_QUEUE, '[]');
      setQueueCount(0);
      showBriefConfirm(
        `Cola sincronizada: ${res.synced} registradas, ${res.deduplicated} duplicadas omitidas${
          res.flagged > 0 ? `, ${res.flagged} marcadas para revisión` : ''
        }.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al sincronizar cola offline.');
    } finally {
      setBusy(false);
    }
  };

  const handleClockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceToken) return;
    setError(null);

    const cleanCode = employeeCode.trim().toUpperCase();
    const cleanPin = pin.trim();
    if (!cleanCode || !cleanPin) {
      setError('Ingresa tu código de empleado y tu PIN individual.');
      return;
    }

    const clientEventId = `ksk-${cleanCode}-${selectedKind}-${Date.now()}`;

    if (!online) {
      if (!status?.offlineAllowed) {
        setError(
          'Sin conexión y este dispositivo no tiene modo offline autorizado. Solicita incidencia manual supervisada.',
        );
        return;
      }
      const rawQ = window.localStorage.getItem(KIOSK_OFFLINE_QUEUE);
      const list = rawQ ? (JSON.parse(rawQ) as QueuedClockItem[]) : [];
      list.push({
        employeeCode: cleanCode,
        pin: cleanPin,
        kind: selectedKind,
        clientEventId,
        offlineCapturedAt: new Date().toISOString(),
        offlineSequence: list.length + 1,
      });
      window.localStorage.setItem(KIOSK_OFFLINE_QUEUE, JSON.stringify(list));
      setQueueCount(list.length);
      showBriefConfirm(
        `Guardado en cola offline (#${list.length}) · ${ATTENDANCE_EVENT_LABELS[selectedKind]} (${cleanCode})`,
      );
      return;
    }

    setBusy(true);
    try {
      const res = await apiClient.clockByKioskPin(deviceToken, {
        employeeCode: cleanCode,
        pin: cleanPin,
        kind: selectedKind,
        clientEventId,
      });
      showBriefConfirm(
        `✓ ${ATTENDANCE_EVENT_LABELS[res.event.kind]} registrada · ${res.event.employeeCode} · ${res.event.branchLocalTime}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar marcación.');
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  if (!deviceToken || !status) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B2D30] p-4 text-white">
        <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 text-[#162A32] shadow-xl">
          <div className="flex items-center gap-2 text-[#103D40]">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            <h1 className="text-lg font-extrabold">
              Reloj Checador Restia · Vincular Tablet
            </h1>
          </div>
          <p className="text-xs text-[#48606A]">
            Este modo quiosco es exclusivo para registro de asistencia del personal (separado del autoservicio de clientes). Ingresa el token del dispositivo autorizado desde <strong>RH → Reloj Checador</strong>.
          </p>
          {error && (
            <div className="rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-xs font-bold text-[#9B1C1C]">
              {error}
            </div>
          )}
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="ksk_tok_..."
            className="h-12 w-full rounded-xl border border-[#DFE5E8] px-3 font-mono text-sm"
          />
          <button
            type="button"
            onClick={() => {
              const clean = tokenInput.trim();
              if (!clean) return;
              window.localStorage.setItem(KIOSK_TOKEN_STORAGE, clean);
              setDeviceToken(clean);
            }}
            className="h-12 w-full rounded-xl bg-[#BD400D] text-sm font-extrabold text-white hover:bg-[#9F350A]"
          >
            Autorizar tablet checador
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B2D30] text-white">
      {/* ENCABEZADO ALTO CONTRASTE */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 bg-[#103D40] px-6 py-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-white/75">
            {status.organizationName} · {status.deviceName}
          </div>
          <h1 className="text-2xl font-extrabold">{status.branchName}</h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 rounded-xl bg-black/30 px-4 py-2 font-mono text-2xl font-extrabold">
            <Clock className="h-6 w-6 text-[#F5C26B]" aria-hidden="true" />
            <span>{nowStr}</span>
          </div>
          <div
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold ${
              online ? 'bg-[#0B6640] text-white' : 'bg-[#BD400D] text-white'
            }`}
          >
            {online ? (
              <>
                <Wifi className="h-4 w-4" aria-hidden="true" />
                <span>En línea</span>
              </>
            ) : (
              <>
                <WifiOff className="h-4 w-4" aria-hidden="true" />
                <span>Offline ({queueCount})</span>
              </>
            )}
          </div>
          {online && queueCount > 0 && (
            <button
              type="button"
              onClick={() => void handleSyncOffline()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-extrabold text-white"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Sincronizar ({queueCount})</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl grid-cols-1 gap-6 p-6 lg:grid-cols-12">
        {/* CONFIRMACIÓN EFÍMERA (SE BORRA SOLA) */}
        {ephemeralConfirm && (
          <div
            role="status"
            className="flex items-center justify-center gap-3 rounded-2xl border-2 border-[#9AD8BC] bg-[#0B6640] p-5 text-center text-lg font-extrabold text-white lg:col-span-12"
          >
            <CheckCircle2 className="h-7 w-7 shrink-0" aria-hidden="true" />
            <span>{ephemeralConfirm}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-2xl border-2 border-[#F5B5B5] bg-[#9B1C1C] p-4 text-sm font-extrabold text-white lg:col-span-12"
          >
            <AlertCircle className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* PANEL IZQUIERDO: CÓDIGO + PIN + BOTONES GRANDES */}
        <section className="rounded-2xl bg-white p-6 text-[#162A32] shadow-xl lg:col-span-7">
          <form onSubmit={(e) => void handleClockSubmit(e)} className="space-y-4">
            <h2 className="text-lg font-extrabold text-[#103D40]">
              Registrar asistencia (Código + PIN)
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              {(
                ['entrada', 'inicio_descanso', 'fin_descanso', 'salida'] as AttendanceEventKind[]
              ).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setSelectedKind(kind)}
                  className={`min-h-[58px] rounded-xl px-4 text-sm font-extrabold transition ${
                    selectedKind === kind
                      ? 'bg-[#103D40] text-white ring-4 ring-[#103D40]/25'
                      : 'border-2 border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32]'
                  }`}
                >
                  {ATTENDANCE_EVENT_LABELS[kind]}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-extrabold text-[#48606A]">
                  Código de empleado
                </label>
                <input
                  type="text"
                  required
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                  placeholder="EMP-001"
                  className="h-14 w-full rounded-xl border-2 border-[#DFE5E8] px-4 font-mono text-lg font-extrabold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-extrabold text-[#48606A]">
                  PIN individual (4-6 dígitos)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••"
                  className="h-14 w-full rounded-xl border-2 border-[#DFE5E8] px-4 text-center font-mono text-2xl font-extrabold tracking-widest"
                />
              </div>
            </div>

            {/* Teclado numérico táctil rápido para PIN */}
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Limpiar', '0', 'Borrar'].map(
                (key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (key === 'Limpiar') setPin('');
                      else if (key === 'Borrar') setPin((p) => p.slice(0, -1));
                      else setPin((p) => (p.length < 6 ? `${p}${key}` : p));
                    }}
                    className="min-h-[52px] rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] font-mono text-lg font-extrabold text-[#162A32] active:bg-[#103D40] active:text-white"
                  >
                    {key}
                  </button>
                ),
              )}
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[60px] w-full rounded-2xl bg-[#BD400D] text-lg font-extrabold text-white hover:bg-[#9F350A] disabled:opacity-50"
            >
              {busy
                ? 'Registrando...'
                : `Confirmar ${ATTENDANCE_EVENT_LABELS[selectedKind]}`}
            </button>
          </form>
        </section>

        {/* PANEL DERECHO: QR DINÁMICO 30 SEGUNDOS (SIN PII) */}
        <section className="flex flex-col items-center justify-between rounded-2xl bg-white p-6 text-center text-[#162A32] shadow-xl lg:col-span-5">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF4F4] px-3 py-1 text-xs font-extrabold text-[#103D40]">
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>QR Dinámico (30 segundos)</span>
            </div>
            <h2 className="text-base font-extrabold">
              Escanea desde tu Portal del Empleado
            </h2>
            <p className="text-xs text-[#48606A]">
              Reto aleatorio vinculado a esta sucursal sin datos personales. Caduca automáticamente.
            </p>
          </div>

          <div className="my-4 w-full rounded-2xl border-2 border-dashed border-[#103D40] bg-[#F6F7F9] p-6">
            {online && qrChallenge ? (
              <>
                <div className="mx-auto flex h-40 w-40 items-center justify-center rounded-xl bg-[#103D40] text-white">
                  <QrCode className="h-28 w-28" aria-hidden="true" />
                </div>
                <div className="mt-3 font-mono text-xs font-extrabold text-[#103D40]">
                  {qrChallenge.challengeCode}
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#DFE5E8]">
                  <div
                    className="h-full bg-[#BD400D] transition-all duration-1000"
                    style={{ width: `${Math.round((qrSecondsLeft / 30) * 100)}%` }}
                  />
                </div>
                <div className="mt-1 text-xs font-bold text-[#48606A]">
                  Renueva en {qrSecondsLeft} s
                </div>
              </>
            ) : (
              <div className="py-10 text-xs font-bold text-[#9B1C1C]">
                QR dinámico pausado sin internet. Usa Código + PIN en modo offline.
              </div>
            )}
          </div>

          <p className="text-[11px] text-[#48606A]">
            Confirmación efímera automática (3.5 s). Nunca se muestran datos bancarios ni expedientes en esta pantalla.
          </p>
        </section>
      </main>
    </div>
  );
}
