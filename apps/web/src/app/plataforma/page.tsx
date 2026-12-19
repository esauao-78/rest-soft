'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Building2,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import {
  formatMxn,
  type PlatformOverviewResponse,
  type SaasPlanCode,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';

const PLATFORM_TOKEN_KEY = 'mesa-norte:platform:mfa-token:v1';

export default function PlataformaOwnerPage() {
  const [platformToken, setPlatformToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return window.sessionStorage.getItem(PLATFORM_TOKEN_KEY);
  });

  // MFA login state (campos vacíos por seguridad en producción)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaHint, setMfaHint] = useState<string | null>(null);

  const [overview, setOverview] = useState<PlatformOverviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Support grant form
  const [supportOrgId, setSupportOrgId] = useState('org-brisa');
  const [supportReason, setSupportReason] = useState('');
  const [supportMinutes, setSupportMinutes] = useState(30);

  const loadOverview = useCallback(async (token: string) => {
    const res = await apiClient.getPlatformOverview(token);
    setOverview(res);
  }, []);

  const handleLoginStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.platformLogin(email, password);
      setChallengeId(res.challengeId);
      setMfaHint(res.hint);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Credenciales inválidas.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.platformVerifyMfa(challengeId, mfaCode);
      setPlatformToken(res.platformToken);
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(PLATFORM_TOKEN_KEY, res.platformToken);
      }
      await loadOverview(res.platformToken);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Código MFA incorrecto.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = () => {
    setPlatformToken(null);
    setOverview(null);
    setChallengeId(null);
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(PLATFORM_TOKEN_KEY);
    }
  };

  const handleBumpPlanPrice = async (
    planCode: SaasPlanCode,
    nextCents: number,
  ) => {
    if (!platformToken) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.updatePlatformPlan(platformToken, planCode, {
        monthlyPricePerBranchCents: nextCents,
      });
      setNotice(
        `Plan ${res.plan.name} actualizado a versión v${res.plan.version} (${formatMxn(res.plan.monthlyPricePerBranchCents)}/sucursal).`,
      );
      await loadOverview(platformToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleGrantSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!platformToken) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.grantPlatformSupportAccess(platformToken, {
        organizationId: supportOrgId,
        reason: supportReason,
        durationMinutes: supportMinutes,
      });
      setSupportReason('');
      setNotice(
        `Acceso temporal auditado otorgado a ${res.grant.organizationName} hasta ${res.grant.expiresAt.slice(11, 16)} UTC.`,
      );
      await loadOverview(platformToken);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo otorgar acceso temporal.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeSupport = async (grantId: string) => {
    if (!platformToken) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.revokePlatformSupportAccess(platformToken, grantId);
      setNotice('Acceso temporal de soporte revocado.');
      await loadOverview(platformToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al revocar.');
    } finally {
      setBusy(false);
    }
  };

  if (!platformToken || !overview) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#162A32] p-4 text-white">
        <div className="w-full max-w-md rounded-2xl border border-white/15 bg-white p-6 text-[#162A32] shadow-xl">
          <div className="flex items-center gap-2.5 text-[#103D40]">
            <Lock className="h-6 w-6" aria-hidden="true" />
            <div>
              <h1 className="text-lg font-bold">Panel /plataforma · Propietario SaaS</h1>
              <p className="text-xs text-[#48606A]">
                Ámbito aislado con MFA obligatorio. Ningún dueño de restaurante tiene acceso aquí.
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900"
            >
              {error}
            </div>
          )}

          {!challengeId ? (
            <form onSubmit={handleLoginStep1} className="mt-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Correo propietario SaaS
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Contraseña
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] w-full rounded-xl bg-[#103D40] px-4 py-2 text-sm font-bold text-white hover:bg-[#0B2C2E] disabled:opacity-50"
              >
                Continuar a verificación MFA
              </button>
              {platformToken && (
                <button
                  type="button"
                  onClick={() => void loadOverview(platformToken)}
                  className="min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-4 py-2 text-xs font-semibold"
                >
                  Cargar sesión MFA activa
                </button>
              )}
            </form>
          ) : (
            <form onSubmit={handleVerifyMfa} className="mt-5 space-y-3">
              <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
                <KeyRound className="mb-1 inline h-4 w-4" aria-hidden="true" />{' '}
                {mfaHint}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Código MFA (6 dígitos)
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-center font-mono text-lg tracking-widest"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] w-full rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white"
              >
                Verificar MFA y entrar
              </button>
            </form>
          )}

          <div className="mt-5 text-center">
            <Link href="/planes" className="text-xs font-semibold text-[#103D40] underline">
              Volver a landing comercial
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="sticky top-0 z-20 border-b border-[#DFE5E8] bg-[#162A32] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            <div>
              <h1 className="text-base font-bold">
                Mesa Norte · Panel Global /plataforma (MFA verificado)
              </h1>
              <p className="text-xs text-white/75">
                Propietario del SaaS · Restaurantes, ingresos recurrentes, consumo y soporte auditado
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/plataforma/operaciones"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25"
            >
              <span>Seguridad y Respaldos</span>
            </Link>
            <Link
              href="/plataforma/piloto"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25"
            >
              <span>Piloto Mazatlán</span>
            </Link>
            <button
              type="button"
              onClick={() => void loadOverview(platformToken)}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Actualizar</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-bold text-white"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
          >
            {notice}
          </div>
        )}

        {/* KPIs globales */}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="flex items-center gap-1.5 text-xs text-[#48606A]">
              <TrendingUp className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>MRR antes de IVA</span>
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums text-[#103D40]">
              {formatMxn(overview.mrrBeforeIvaCents)}
            </div>
          </div>
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="text-xs text-[#48606A]">Restaurantes</div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {overview.activeRestaurants} activos · {overview.trialingRestaurants} prueba
            </div>
            <div className="text-xs text-[#48606A]">
              Impago/gracia: {overview.pastDueRestaurants} · Bajas: {overview.canceledRestaurants}
            </div>
          </div>
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="text-xs text-[#48606A]">Tasa de bajas (Churn)</div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {overview.churnRatePercent}%
            </div>
          </div>
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="text-xs text-[#48606A]">Margen estimado</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-emerald-700">
              {formatMxn(overview.estimatedMarginCents)} ({overview.estimatedMarginPercent}%)
            </div>
          </div>
        </section>

        {/* Restaurantes, sucursales y consumo */}
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
            <h2 className="text-base font-bold">
              Restaurantes, planes y medición de consumo ({overview.tenants.length})
            </h2>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#DFE5E8] text-[#48606A]">
                  <th className="py-2 pr-3">Restaurante</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3">Estado</th>
                  <th className="py-2 pr-3">Sucursales</th>
                  <th className="py-2 pr-3">MRR antes IVA</th>
                  <th className="py-2">Consumo (IA / WA / CFDI)</th>
                </tr>
              </thead>
              <tbody>
                {overview.tenants.map((t) => (
                  <tr key={t.organizationId} className="border-b border-[#F1F4F6]">
                    <td className="py-2 pr-3 font-semibold">{t.organizationName}</td>
                    <td className="py-2 pr-3 uppercase">{t.subscription.planCode}</td>
                    <td className="py-2 pr-3">{t.subscription.status}</td>
                    <td className="py-2 pr-3 tabular-nums">{t.subscription.branchCount}</td>
                    <td className="py-2 pr-3 font-bold tabular-nums">
                      {formatMxn(t.subscription.netBeforeIvaCents)}
                    </td>
                    <td className="py-2 tabular-nums">
                      {t.usage.aiRunsUsed}/{t.usage.aiRunsQuota} IA ·{' '}
                      {t.usage.whatsappMessagesUsed}/{t.usage.whatsappMessagesQuota} WA ·{' '}
                      {t.usage.cfdiStampsUsed}/{t.usage.cfdiStampsQuota} CFDI
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Planes versionados editables + Salud integraciones */}
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <h2 className="text-base font-bold">Planes versionados editables</h2>
            <p className="mt-1 text-xs text-[#48606A]">
              Precios no publicados ni excedentes automáticos activos sin aprobación expresa.
            </p>
            <div className="mt-3 space-y-2.5">
              {overview.plans.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F6F7F9] p-3 text-xs"
                >
                  <div>
                    <div className="font-bold">
                      {p.name} (v{p.version}) · {formatMxn(p.monthlyPricePerBranchCents)}/sucursal
                    </div>
                    <div className="text-[#48606A]">
                      Publicado: {p.published ? 'Sí' : 'No'} · Excedentes auto:{' '}
                      {p.autoOverageEnabled ? 'Sí' : 'No'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleBumpPlanPrice(
                        p.code,
                        p.monthlyPricePerBranchCents + 5000,
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-[#103D40] bg-white px-3 py-1 text-xs font-semibold text-[#103D40]"
                  >
                    + $50 (nueva versión)
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
              <h2 className="text-base font-bold">Salud de integraciones</h2>
            </div>
            <div className="mt-3 space-y-2.5">
              {overview.integrationHealth.map((h) => (
                <div
                  key={h.name}
                  className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold">{h.name}</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold uppercase text-amber-900">
                      {h.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[#48606A]">{h.detail}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Accesos de soporte temporales y auditados */}
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
          <h2 className="text-base font-bold">
            Accesos temporales de soporte (auditados y revocables)
          </h2>
          <form onSubmit={handleGrantSupport} className="mt-3 grid gap-3 md:grid-cols-4">
            <select
              value={supportOrgId}
              onChange={(e) => setSupportOrgId(e.target.value)}
              className="min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
            >
              {overview.tenants.map((t) => (
                <option key={t.organizationId} value={t.organizationId}>
                  {t.organizationName}
                </option>
              ))}
            </select>
            <input
              required
              type="text"
              placeholder="Motivo auditable (ej. Revisión ticket CFDI #104)"
              value={supportReason}
              onChange={(e) => setSupportReason(e.target.value)}
              className="min-h-[44px] rounded-xl border border-[#DFE5E8] px-3 text-sm md:col-span-2"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={5}
                max={120}
                value={supportMinutes}
                onChange={(e) => setSupportMinutes(Number(e.target.value) || 30)}
                className="min-h-[44px] w-20 rounded-xl border border-[#DFE5E8] px-2 text-sm"
                title="Duración en minutos"
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] flex-1 rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-bold text-white"
              >
                Otorgar acceso
              </button>
            </div>
          </form>

          {overview.supportGrants.length > 0 && (
            <div className="mt-3 space-y-2">
              {overview.supportGrants.map((g) => (
                <div
                  key={g.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F6F7F9] p-3 text-xs"
                >
                  <div>
                    <span className="font-bold">{g.organizationName}</span> · {g.reason} ·{' '}
                    <span className="text-[#48606A]">
                      Expira: {g.expiresAt.slice(0, 16).replace('T', ' ')} UTC
                    </span>
                  </div>
                  {g.revokedAt ? (
                    <span className="rounded-full bg-slate-200 px-2.5 py-0.5 font-semibold text-slate-700">
                      Revocado
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleRevokeSupport(g.id)}
                      className="rounded-lg border border-red-300 bg-white px-3 py-1 font-semibold text-red-700"
                    >
                      Revocar
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
