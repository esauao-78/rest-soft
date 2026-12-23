'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Lock,
  Monitor,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  OPERATIONAL_ACTION_LABELS,
  OPERATIONAL_PROFILE_LABELS,
  type OperationalActionKey,
  type OperationalProfileConfig,
} from '@mesa-norte/contracts';

interface Props {
  employeeName: string;
  deviceCode?: string | null;
  branchNames: string[];
  profile: OperationalProfileConfig;
  onClose: () => void;
}

const ALL_ACTIONS = Object.keys(OPERATIONAL_ACTION_LABELS) as OperationalActionKey[];

export function OperationalProfilePreviewModal({
  employeeName,
  deviceCode,
  branchNames,
  profile,
  onClose,
}: Props) {
  const isKitchenOrBar =
    profile.profileKey === 'chef' ||
    profile.profileKey === 'cocinero' ||
    profile.profileKey === 'barra';
  const isWaiter = profile.profileKey === 'mesero';
  const isCleaning =
    profile.profileKey === 'limpieza' || profile.profileKey === 'supervisor_limpieza';

  const missingAssignment =
    (isWaiter && profile.allowedZones.length === 0) ||
    (isKitchenOrBar && profile.allowedStations.length === 0);

  const blockedActions = ALL_ACTIONS.filter((a) => !profile.allowedActions.includes(a));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162A32]/60 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-[#DFE5E8] bg-[#103D40] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <Eye className="h-5 w-5" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-extrabold">Así verá Restia este empleado</h2>
              <p className="text-[11px] text-white/75">
                Vista previa simulada (datos ficticios) · {employeeName}
                {deviceCode ? ` · Código ${deviceCode}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar vista previa"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {/* Resumen de aterrizaje */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
              <div className="text-[10px] font-bold uppercase text-[#48606A]">Perfil activo</div>
              <div className="mt-0.5 text-xs font-extrabold text-[#103D40]">
                {OPERATIONAL_PROFILE_LABELS[profile.profileKey]}
              </div>
            </div>
            <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
              <div className="text-[10px] font-bold uppercase text-[#48606A]">
                Primera pantalla
              </div>
              <div className="mt-0.5 font-mono text-xs font-extrabold text-[#162A32]">
                {profile.homeRoute}
              </div>
            </div>
            <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
              <div className="text-[10px] font-bold uppercase text-[#48606A]">Sucursales</div>
              <div className="mt-0.5 truncate text-xs font-bold text-[#162A32]">
                {branchNames.length > 0 ? branchNames.join(', ') : 'Sin asignar'}
              </div>
            </div>
          </div>

          {missingAssignment && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Sin zona o estación asignada: el empleado verá el aviso{' '}
                <strong>«Pide a tu encargado que te asigne una zona o estación»</strong> y no podrá
                operar áreas ajenas.
              </span>
            </div>
          )}

          {/* Simulación visual de la pantalla inicial */}
          <div
            className={`rounded-2xl border p-4 ${
              isKitchenOrBar
                ? 'border-zinc-700 bg-zinc-950 text-white'
                : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32]'
            }`}
          >
            <div className="mb-3 flex items-center justify-between border-b border-current/10 pb-2">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <Monitor className="h-4 w-4" />
                <span>
                  {isKitchenOrBar
                    ? `Monitor exclusivo ${profile.profileKey === 'barra' ? 'Barra' : 'Cocina'} (fondo negro)`
                    : isWaiter
                      ? 'Restia Meseros · Solo mesas autorizadas'
                      : isCleaning
                        ? 'Mis tareas de limpieza de hoy'
                        : `Espacio operativo · ${OPERATIONAL_PROFILE_LABELS[profile.profileKey]}`}
                </span>
              </div>
              <span className="rounded-md bg-current/10 px-2 py-0.5 text-[10px] font-bold">
                {profile.strictWorkspaceMode ? 'Sin menús administrativos' : 'Navegación estándar'}
              </span>
            </div>

            {isWaiter && (
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                {['Mesa 1 · Libre', 'Mesa 3 · Ocupada', 'Mesa 5 · Pedido listo'].map((m, i) => (
                  <div
                    key={m}
                    className={`rounded-xl border p-2.5 font-bold ${
                      i === 0
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : i === 1
                          ? 'border-sky-300 bg-sky-50 text-sky-900'
                          : 'border-orange-300 bg-orange-50 text-orange-900'
                    }`}
                  >
                    {m}
                  </div>
                ))}
              </div>
            )}

            {isKitchenOrBar && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-emerald-500/40 bg-zinc-900 p-3">
                  <div className="font-mono text-[10px] text-emerald-400">
                    ORD-DEMO-01 · Mesa #3 · 12:40 restante
                  </div>
                  <div className="mt-1 font-extrabold">2× Rollo California (1 sin aguacate)</div>
                </div>
                <div className="rounded-xl border border-amber-500/40 bg-zinc-900 p-3">
                  <div className="font-mono text-[10px] text-amber-400">
                    ORD-DEMO-02 · Domicilio · 04:10 restante
                  </div>
                  <div className="mt-1 font-extrabold">1× Limonada mineral</div>
                </div>
              </div>
            )}

            {isCleaning && (
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 font-semibold">
                  <span>08:00 · Revisión de baños</span>
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    Pendiente
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 font-semibold">
                  <span>10:00 · Sanitización de salón y mesas</span>
                  <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    En curso
                  </span>
                </div>
              </div>
            )}

            {!isWaiter && !isKitchenOrBar && !isCleaning && (
              <p className="text-xs opacity-80">
                Al iniciar sesión o cambiar de empleado con PIN, Restia abrirá directamente{' '}
                <code className="font-mono font-bold">{profile.homeRoute}</code>.
              </p>
            )}

            {(profile.allowedZones.length > 0 || profile.allowedStations.length > 0) && (
              <div className="mt-3 flex flex-wrap gap-1.5 text-[10px]">
                {profile.allowedZones.map((z) => (
                  <span key={z} className="rounded-full bg-[#103D40] px-2 py-0.5 font-bold text-white">
                    Zona: {z}
                  </span>
                ))}
                {profile.allowedStations.map((s) => (
                  <span key={s} className="rounded-full bg-[#BD400D] px-2 py-0.5 font-bold text-white">
                    Estación: {s}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Permisos permitidos vs bloqueados */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold text-[#0B6640]">
                <CheckCircle2 className="h-4 w-4" />
                Acciones permitidas ({profile.allowedActions.length})
              </div>
              <ul className="space-y-1 text-[11px] text-[#162A32]">
                {profile.allowedActions.map((a) => (
                  <li key={a}>• {OPERATIONAL_ACTION_LABELS[a]}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/50 p-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold text-[#9B1C1C]">
                <Lock className="h-4 w-4" />
                Bloqueadas en UI y servidor ({blockedActions.length})
              </div>
              <ul className="space-y-1 text-[11px] text-[#48606A]">
                {blockedActions.slice(0, 8).map((a) => (
                  <li key={a}>• {OPERATIONAL_ACTION_LABELS[a]}</li>
                ))}
                {blockedActions.length > 8 && (
                  <li className="font-semibold">+{blockedActions.length - 8} restricciones más</li>
                )}
              </ul>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[#DFE5E8] bg-[#F6F7F9] px-5 py-3">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#48606A]">
            <ShieldCheck className="h-4 w-4 text-[#103D40]" />
            Los permisos se validan también en el servidor API.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}
