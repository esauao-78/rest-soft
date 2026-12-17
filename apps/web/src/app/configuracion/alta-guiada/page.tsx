'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Save,
} from 'lucide-react';
import type { OnboardingState } from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';

const STEPS = [
  { step: 1, title: 'Datos del negocio' },
  { step: 2, title: 'Horarios de operación' },
  { step: 3, title: 'Zonas del salón' },
  { step: 4, title: 'Mesas y confirmación' },
];

export default function AltaGuiadaPage() {
  const [state, setState] = useState<OnboardingState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .getOnboarding()
      .then((res) => {
        setState(res.onboarding);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'No se pudo cargar el progreso del alta guiada.',
        );
        setLoading(false);
      });
  }, []);

  const handleSaveStep = async (nextStep: number, markCompleted = false) => {
    if (!state) return;
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await apiClient.updateOnboarding({
        ...state,
        currentStep: nextStep,
        completedSteps: [...state.completedSteps, state.currentStep],
        markCompleted,
      });
      setState(res.onboarding);
      setSavedMsg(
        markCompleted
          ? '¡Alta guiada completada y guardada en tu empresa!'
          : `Progreso guardado en paso ${res.onboarding.currentStep}. Puedes salir y retomar después.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar el progreso.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex h-16 items-center justify-between bg-[#103D40] px-4 text-white">
        <div className="flex items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Volver a Mesas</span>
          </Link>
          <h1 className="flex items-center gap-2 text-base font-bold">
            <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            <span>Alta guiada · Progreso recuperable</span>
          </h1>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-4 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {savedMsg && (
          <div
            role="status"
            className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-4 text-sm font-semibold text-[#0B6640]"
          >
            {savedMsg}
          </div>
        )}

        {loading || !state ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando progreso guardado...
          </div>
        ) : (
          <>
            {/* Barra de pasos */}
            <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STEPS.map((s) => {
                const done = state.completedSteps.includes(s.step);
                const active = state.currentStep === s.step;
                return (
                  <li key={s.step}>
                    <button
                      type="button"
                      onClick={() => setState({ ...state, currentStep: s.step })}
                      className={`flex min-h-[56px] w-full flex-col items-start justify-center rounded-xl border p-3 text-left transition-colors ${
                        active
                          ? 'border-[#103D40] bg-[#103D40] text-white'
                          : done
                            ? 'border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
                            : 'border-[#DFE5E8] bg-white text-[#48606A]'
                      }`}
                    >
                      <span className="flex items-center gap-1 text-[11px] font-bold">
                        {done && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        Paso {s.step}
                      </span>
                      <span className="text-xs font-semibold">{s.title}</span>
                    </button>
                  </li>
                );
              })}
            </ol>

            {/* Contenido del paso activo */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-6 shadow-2xs">
              {state.currentStep === 1 && (
                <div className="space-y-4">
                  <h2 className="text-lg font-bold">1. Datos del restaurante</h2>
                  <div>
                    <label
                      htmlFor="ob-business-name"
                      className="block text-sm font-semibold"
                    >
                      Nombre comercial
                    </label>
                    <input
                      id="ob-business-name"
                      type="text"
                      value={state.businessName}
                      onChange={(e) =>
                        setState({ ...state, businessName: e.target.value })
                      }
                      className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="ob-city" className="block text-sm font-semibold">
                        Ciudad
                      </label>
                      <input
                        id="ob-city"
                        type="text"
                        value={state.city}
                        onChange={(e) => setState({ ...state, city: e.target.value })}
                        className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="ob-tz" className="block text-sm font-semibold">
                        Zona horaria IANA
                      </label>
                      <select
                        id="ob-tz"
                        value={state.timezone}
                        onChange={(e) => setState({ ...state, timezone: e.target.value })}
                        className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                      >
                        <option value="America/Mazatlan">America/Mazatlan</option>
                        <option value="America/Mexico_City">America/Mexico_City</option>
                        <option value="America/Monterrey">America/Monterrey</option>
                        <option value="America/Tijuana">America/Tijuana</option>
                        <option value="America/Cancun">America/Cancun</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {state.currentStep === 2 && (
                <div className="space-y-4">
                  <h2 className="text-lg font-bold">2. Horarios de operación</h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="ob-open" className="block text-sm font-semibold">
                        Hora de apertura
                      </label>
                      <input
                        id="ob-open"
                        type="time"
                        value={state.openTime}
                        onChange={(e) => setState({ ...state, openTime: e.target.value })}
                        className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="ob-close" className="block text-sm font-semibold">
                        Hora de cierre
                      </label>
                      <input
                        id="ob-close"
                        type="time"
                        value={state.closeTime}
                        onChange={(e) => setState({ ...state, closeTime: e.target.value })}
                        className="mt-1.5 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}

              {state.currentStep === 3 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold">3. Zonas del salón</h2>
                  <p className="text-sm text-[#48606A]">
                    Tus zonas (Salón, Terraza y salas adicionales) se gestionan directamente en el plano interactivo de operación sin perder tu avance aquí.
                  </p>
                  <Link
                    href="/operacion/mesas"
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#103D40] px-4 py-2 text-sm font-bold text-[#103D40] hover:bg-[#F0F7F7]"
                  >
                    Abrir plano para revisar zonas
                  </Link>
                </div>
              )}

              {state.currentStep === 4 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold">4. Confirmación de mesas y alta</h2>
                  <p className="text-sm text-[#48606A]">
                    Empresa: <strong>{state.businessName}</strong> · {state.city} ({state.timezone}) · Horario {state.openTime} a {state.closeTime}.
                  </p>
                  <p className="text-xs text-[#48606A]">
                    Al finalizar, el banner de alta guiada desaparecerá del salón pero podrás volver a editar estos datos cuando quieras.
                  </p>
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#DFE5E8] pt-4">
                <button
                  type="button"
                  disabled={state.currentStep <= 1 || saving}
                  onClick={() =>
                    setState({ ...state, currentStep: Math.max(1, state.currentStep - 1) })
                  }
                  className="min-h-[44px] rounded-xl border border-[#DFE5E8] px-4 py-2 text-sm font-semibold text-[#162A32] hover:bg-[#F6F7F9] disabled:opacity-40"
                >
                  Paso anterior
                </button>

                {state.currentStep < 4 ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveStep(state.currentStep + 1, false)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-5 py-2 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" aria-hidden="true" />
                    <span>{saving ? 'Guardando...' : 'Guardar y continuar'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveStep(4, true)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F7A4D] px-5 py-2 text-sm font-bold text-white hover:bg-[#0B6640] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>{saving ? 'Guardando...' : 'Finalizar alta guiada'}</span>
                  </button>
                )}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
