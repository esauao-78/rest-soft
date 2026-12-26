'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ChefHat,
  Clock,
  ExternalLink,
  Landmark,
  Plus,
  Save,
  Store,
  Trash2,
} from 'lucide-react';
import type { BranchOperationalConfig } from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

export default function ConfiguracionOperacionPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [config, setConfig] = useState<BranchOperationalConfig | null>(null);
  const [orgName, setOrgName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [scheduleLabel, setScheduleLabel] = useState('Lun–Dom 09:00 a 22:00');
  const [storeSlug, setStoreSlug] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Inputs rápidos
  const [newRegisterName, setNewRegisterName] = useState('');
  const [newShiftName, setNewShiftName] = useState('');
  const [newShiftStart, setNewShiftStart] = useState('12:00');
  const [newShiftEnd, setNewShiftEnd] = useState('22:00');
  const [newPrepName, setNewPrepName] = useState('');
  const [newPrepKind, setNewPrepKind] = useState<'cocina' | 'barra' | 'postres'>('cocina');

  useEffect(() => {
    apiClient
      .getMe()
      .then(async (me) => {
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
        const res = await apiClient.getBranchConfig(branch.id);
        setConfig(res.config);
        setOrgName(res.profile?.organizationName ?? me.session.organization.name);
        setBranchName(res.profile?.branchName ?? branch.name);
        setScheduleLabel(res.profile?.scheduleLabel ?? 'Lun–Dom 09:00 a 22:00');
        setStoreSlug(res.profile?.slug ?? me.session.organization.slug);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'No se pudo cargar la configuración operativa.',
        );
        setLoading(false);
      });
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setSavingProfile(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.updateBranchProfile(branchId, {
        organizationName: orgName,
        branchName,
        brandTitle: orgName,
        scheduleLabel,
        slug: storeSlug,
      });
      setBranchLabel(`${res.organization.name} · ${res.branch.name}`);
      setStoreSlug(res.storefrontSlug);
      setNotice(
        `Nombre del restaurante y tienda actualizados (${res.organization.name} · /tienda?slug=${res.storefrontSlug}).`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo actualizar el perfil.',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSave = async () => {
    if (!branchId || !config) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.saveBranchConfig(branchId, config);
      setConfig(res.config);
      setNotice('Configuración de cajas, turnos y áreas de preparación guardada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex h-16 items-center justify-between bg-[#103D40] px-4 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Volver a Mesas</span>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold">
              Cajas, Turnos y Áreas de Preparación
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={saving || !config}
          onClick={() => void handleSave()}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
        </button>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-4 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-4 text-sm font-semibold text-[#0B6640]"
          >
            {notice}
          </div>
        )}

        {loading || !config ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando configuración de la sucursal...
          </div>
        ) : (
          <div className="space-y-5">
            {/* DATOS DEL RESTAURANTE Y TIENDA EN LÍNEA */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE5E8] pb-3">
                <div className="flex items-center gap-2">
                  <Store className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-base font-bold">
                    Nombre del Restaurante, Sucursal y Tienda en Línea
                  </h2>
                </div>
                <Link
                  href="/administracion/diseno-tienda"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#BD400D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#9F350A]"
                >
                  Diseñar mi tienda con IA
                </Link>
                {storeSlug && (
                  <Link
                    href={`/tienda?slug=${encodeURIComponent(storeSlug)}`}
                    target="_blank"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#103D40] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0B2D30]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Abrir mi tienda pública</span>
                  </Link>
                )}
              </div>

              <form
                onSubmit={(e) => void handleSaveProfile(e)}
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
              >
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#48606A]">
                    Nombre comercial del restaurante
                  </label>
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Ej. Sushi El Pacífico"
                    className="h-10 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#48606A]">
                    Nombre de la sucursal
                  </label>
                  <input
                    type="text"
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="Ej. Sucursal Malecón"
                    className="h-10 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#48606A]">
                    Horario visible en tienda
                  </label>
                  <input
                    type="text"
                    value={scheduleLabel}
                    onChange={(e) => setScheduleLabel(e.target.value)}
                    placeholder="Lun–Dom 12:00 a 23:00"
                    className="h-10 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#48606A]">
                    Enlace corto de tienda (slug)
                  </label>
                  <input
                    type="text"
                    value={storeSlug}
                    onChange={(e) => setStoreSlug(e.target.value)}
                    placeholder="mi-restaurante"
                    className="h-10 w-full rounded-xl border border-[#DFE5E8] px-3 font-mono text-xs"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 sm:col-span-2 lg:col-span-4">
                  <span className="text-xs text-[#48606A]">
                    Tu tienda pública quedará en:{' '}
                    <code className="rounded bg-[#F6F7F9] px-1.5 py-0.5 font-mono font-bold text-[#103D40]">
                      /tienda?slug={storeSlug || 'mi-restaurante'}
                    </code>
                  </span>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {savingProfile ? 'Guardando...' : 'Guardar nombre y tienda'}
                    </span>
                  </button>
                </div>
              </form>
            </section>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* CAJAS */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-3">
                <Landmark className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-base font-bold">Cajas ({config.registers.length})</h2>
              </div>

              <ul className="mt-3 space-y-2">
                {config.registers.map((reg) => (
                  <li
                    key={reg.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-2 text-sm"
                  >
                    <span className="font-semibold">{reg.name}</span>
                    <button
                      type="button"
                      aria-label={`Eliminar ${reg.name}`}
                      onClick={() =>
                        setConfig({
                          ...config,
                          registers: config.registers.filter((r) => r.id !== reg.id),
                        })
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>

              <div className="mt-3 flex gap-1.5">
                <input
                  type="text"
                  value={newRegisterName}
                  onChange={(e) => setNewRegisterName(e.target.value)}
                  placeholder="Nueva caja..."
                  className="h-10 flex-1 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newRegisterName.trim() || !branchId) return;
                    setConfig({
                      ...config,
                      registers: [
                        ...config.registers,
                        {
                          id: `reg-${Date.now().toString(36)}`,
                          branchId,
                          name: newRegisterName.trim(),
                          active: true,
                        },
                      ],
                    });
                    setNewRegisterName('');
                  }}
                  className="flex h-10 items-center gap-1 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agregar
                </button>
              </div>
            </section>

            {/* TURNOS */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-3">
                <Clock className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-base font-bold">Turnos ({config.shifts.length})</h2>
              </div>

              <ul className="mt-3 space-y-2">
                {config.shifts.map((shift) => (
                  <li
                    key={shift.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-2 text-sm"
                  >
                    <div>
                      <div className="font-semibold">{shift.name}</div>
                      <div className="text-xs text-[#48606A] tabular-nums">
                        {shift.startTime} – {shift.endTime}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Eliminar ${shift.name}`}
                      onClick={() =>
                        setConfig({
                          ...config,
                          shifts: config.shifts.filter((s) => s.id !== shift.id),
                        })
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>

              <div className="mt-3 space-y-2">
                <input
                  type="text"
                  value={newShiftName}
                  onChange={(e) => setNewShiftName(e.target.value)}
                  placeholder="Nombre del turno (ej. Nocturno)"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                />
                <div className="flex gap-1.5">
                  <input
                    type="time"
                    value={newShiftStart}
                    onChange={(e) => setNewShiftStart(e.target.value)}
                    className="h-10 flex-1 rounded-lg border border-[#DFE5E8] px-2 text-xs"
                  />
                  <input
                    type="time"
                    value={newShiftEnd}
                    onChange={(e) => setNewShiftEnd(e.target.value)}
                    className="h-10 flex-1 rounded-lg border border-[#DFE5E8] px-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newShiftName.trim() || !branchId) return;
                      setConfig({
                        ...config,
                        shifts: [
                          ...config.shifts,
                          {
                            id: `shift-${Date.now().toString(36)}`,
                            branchId,
                            name: newShiftName.trim(),
                            startTime: newShiftStart,
                            endTime: newShiftEnd,
                          },
                        ],
                      });
                      setNewShiftName('');
                    }}
                    className="flex h-10 items-center gap-1 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </section>

            {/* ÁREAS DE PREPARACIÓN */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-3">
                <ChefHat className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-base font-bold">
                  Áreas de preparación ({config.prepAreas.length})
                </h2>
              </div>

              <ul className="mt-3 space-y-2">
                {config.prepAreas.map((prep) => (
                  <li
                    key={prep.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-2 text-sm"
                  >
                    <div>
                      <div className="font-semibold">{prep.name}</div>
                      <div className="text-xs uppercase text-[#48606A]">{prep.kind}</div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Eliminar ${prep.name}`}
                      onClick={() =>
                        setConfig({
                          ...config,
                          prepAreas: config.prepAreas.filter((p) => p.id !== prep.id),
                        })
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>

              <div className="mt-3 space-y-2">
                <input
                  type="text"
                  value={newPrepName}
                  onChange={(e) => setNewPrepName(e.target.value)}
                  placeholder="Ej. Barra de Postres"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                />
                <div className="flex gap-1.5">
                  <select
                    value={newPrepKind}
                    onChange={(e) =>
                      setNewPrepKind(e.target.value as 'cocina' | 'barra' | 'postres')
                    }
                    className="h-10 flex-1 rounded-lg border border-[#DFE5E8] px-2 text-xs"
                  >
                    <option value="cocina">Cocina</option>
                    <option value="barra">Barra</option>
                    <option value="postres">Postres</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newPrepName.trim() || !branchId) return;
                      setConfig({
                        ...config,
                        prepAreas: [
                          ...config.prepAreas,
                          {
                            id: `prep-${Date.now().toString(36)}`,
                            branchId,
                            name: newPrepName.trim(),
                            kind: newPrepKind,
                          },
                        ],
                      });
                      setNewPrepName('');
                    }}
                    className="flex h-10 items-center gap-1 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar
                  </button>
                </div>
              </div>
            </section>
          </div>
          </div>
        )}
      </main>
    </div>
  );
}
