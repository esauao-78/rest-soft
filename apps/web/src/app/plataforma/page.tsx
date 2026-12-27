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
  SAAS_MODULE_CATALOG,
  formatMxn,
  type ModuleEntitlementSource,
  type PlatformOverviewResponse,
  type SaasModuleKey,
  type SaasPlanCode,
  type SaasPlanVersion,
} from '@mesa-norte/contracts';

const ALL_SAAS_MODULES = SAAS_MODULE_CATALOG;
import { PlatformInvoicingCard } from '@/components/invoicing/PlatformInvoicingCard';
import { PlatformMetaCard } from '@/components/whatsapp/PlatformMetaCard';
import { PlatformAiCard } from '@/components/ai/PlatformAiCard';
import { StorePaymentsSettings } from '@/components/billing/StorePaymentsSettings';
import { PLATFORM_TOKEN_KEY } from '@/lib/platform-token';
import { apiClient, ApiClientError } from '@/lib/api-client';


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
  const [supportOrgId, setSupportOrgId] = useState('');
  const [supportReason, setSupportReason] = useState('');
  const [supportMinutes, setSupportMinutes] = useState(30);

  // Module entitlements (add-ons & exceptions por empresa/sucursal)
  const [entOrgId, setEntOrgId] = useState('');
  const [entModuleKey, setEntModuleKey] = useState<SaasModuleKey>('rh.base');
  const [entSource, setEntSource] = useState<ModuleEntitlementSource>('exception');
  const [entEnabled, setEntEnabled] = useState(true);
  const [entExpiresAt, setEntExpiresAt] = useState('');
  const [entReason, setEntReason] = useState('');

  // Plan editor state
  const [editingPlanCode, setEditingPlanCode] = useState<SaasPlanCode | null>(null);
  const [editPriceMxn, setEditPriceMxn] = useState('399');
  const [editTrialDays, setEditTrialDays] = useState('14');
  const [editAiRuns, setEditAiRuns] = useState('0');
  const [editWaMsgs, setEditWaMsgs] = useState('0');
  const [editCfdiStamps, setEditCfdiStamps] = useState('50');
  const [editPublished, setEditPublished] = useState(false);
  const [editAutoOverage, setEditAutoOverage] = useState(false);
  const [editModules, setEditModules] = useState<SaasModuleKey[]>([]);

  // Global payment gateways (SaaS level)
  const [gStripeEnabled, setGStripeEnabled] = useState(false);
  const [gStripeMode, setGStripeMode] = useState<'test' | 'live'>('test');
  const [gStripePk, setGStripePk] = useState('');
  const [gStripeSk, setGStripeSk] = useState('');
  const [gStripeWh, setGStripeWh] = useState('');
  const [gMpEnabled, setGMpEnabled] = useState(false);
  const [gMpPk, setGMpPk] = useState('');
  const [gMpToken, setGMpToken] = useState('');
  const [gMpWh, setGMpWh] = useState('');
  const [mpTest, setMpTest] = useState<string | null>(null);

  const loadOverview = useCallback(async (token: string) => {
    const res = await apiClient.getPlatformOverview(token);
    setOverview(res);
    if (res.globalPaymentConfig) {
      setGStripeEnabled(res.globalPaymentConfig.stripeEnabled);
      setGStripeMode(res.globalPaymentConfig.stripeMode);
      setGStripePk(res.globalPaymentConfig.stripePublishableKey);
      setGMpEnabled(res.globalPaymentConfig.mercadoPagoEnabled);
      setGMpPk(res.globalPaymentConfig.mercadoPagoPublicKey);
    }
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

  const handleStartEditPlan = (p: SaasPlanVersion) => {
    setEditingPlanCode(p.code);
    setEditPriceMxn(String(Math.round(p.monthlyPricePerBranchCents / 100)));
    setEditTrialDays(String(p.trialDays));
    setEditAiRuns(String(p.quotas.aiRunsMonthly));
    setEditWaMsgs(String(p.quotas.whatsappMessagesMonthly));
    setEditCfdiStamps(String(p.quotas.cfdiStampsMonthly));
    setEditPublished(p.published);
    setEditAutoOverage(p.autoOverageEnabled);
    setEditModules(p.modules.filter((key) => ALL_SAAS_MODULES.some((m) => m.key === key)));
    setError(null);
    setNotice(null);
  };

  const handleSavePlanChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!platformToken || !editingPlanCode) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const priceCents = Math.max(0, Math.round((Number.parseFloat(editPriceMxn) || 0) * 100));
      const res = await apiClient.updatePlatformPlan(platformToken, editingPlanCode, {
        monthlyPricePerBranchCents: priceCents,
        trialDays: Math.max(0, Number.parseInt(editTrialDays, 10) || 0),
        aiRunsMonthly: Math.max(0, Number.parseInt(editAiRuns, 10) || 0),
        whatsappMessagesMonthly: Math.max(0, Number.parseInt(editWaMsgs, 10) || 0),
        cfdiStampsMonthly: Math.max(0, Number.parseInt(editCfdiStamps, 10) || 0),
        published: editPublished,
        autoOverageEnabled: editAutoOverage,
        modules: editModules,
      });
      setEditingPlanCode(null);
      setNotice(
        `Plan ${res.plan.name} guardado como v${res.plan.version} (${formatMxn(res.plan.monthlyPricePerBranchCents)}/sucursal · ${res.plan.modules.length} módulos).`,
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
                Restia · Panel Global /plataforma (MFA verificado)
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
              <span>Respaldos</span>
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
                  <th className="py-2 pr-3">Consumo (IA / WA / CFDI)</th>
                  <th className="py-2 text-right">Acciones</th>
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
                    <td className="py-2 pr-3 tabular-nums">
                      {t.usage.aiRunsUsed}/{t.usage.aiRunsQuota} IA ·{' '}
                      {t.usage.whatsappMessagesUsed}/{t.usage.whatsappMessagesQuota} WA ·{' '}
                      {t.usage.cfdiStampsUsed}/{t.usage.cfdiStampsQuota} CFDI
                    </td>
                    <td className="py-2 text-right whitespace-nowrap space-x-1.5">
                      {t.subscription.status !== 'canceled' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            if (!platformToken) return;
                            const nextStatus =
                              t.subscription.status === 'past_due' ? 'active' : 'past_due';
                            setBusy(true);
                            setError(null);
                            try {
                              await apiClient.setPlatformTenantStatus(
                                platformToken,
                                t.organizationId,
                                nextStatus,
                                nextStatus === 'past_due' ? 'Marcado en impago' : 'Reactivado',
                              );
                              setNotice(
                                nextStatus === 'past_due'
                                  ? `${t.organizationName} marcado en impago.`
                                  : `${t.organizationName} reactivado.`,
                              );
                              await loadOverview(platformToken);
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'No se pudo cambiar estado.');
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900"
                        >
                          {t.subscription.status === 'past_due' ? 'Reactivar' : 'Suspender'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          if (!platformToken) return;
                          if (
                            !window.confirm(
                              `¿Eliminar permanentemente "${t.organizationName}" y todos sus datos? Esta acción no se puede deshacer.`,
                            )
                          ) {
                            return;
                          }
                          setBusy(true);
                          setError(null);
                          try {
                            await apiClient.deletePlatformTenant(platformToken, t.organizationId);
                            setNotice(`Restaurante "${t.organizationName}" eliminado.`);
                            await loadOverview(platformToken);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'No se pudo eliminar.');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded border border-red-200 bg-red-50 px-2 py-1 text-[10px] font-bold text-red-800"
                      >
                        Eliminar
                      </button>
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
              {overview.plans.map((p) => {
                const isEditing = editingPlanCode === p.code;
                return (
                  <div
                    key={p.id}
                    className="space-y-3 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#162A32]">
                          {p.name} (v{p.version}) · {formatMxn(p.monthlyPricePerBranchCents)}/sucursal
                        </div>
                        <div className="text-[#48606A]">
                          Prueba: {p.trialDays} días · Cuotas: {p.quotas.aiRunsMonthly} IA ·{' '}
                          {p.quotas.whatsappMessagesMonthly} WA · {p.quotas.cfdiStampsMonthly} CFDI
                        </div>
                        <div className="text-[#48606A]">
                          Módulos: {p.modules.length} · Publicado: {p.published ? 'Sí' : 'No'} ·
                          Excedentes auto: {p.autoOverageEnabled ? 'Sí' : 'No'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          isEditing ? setEditingPlanCode(null) : handleStartEditPlan(p)
                        }
                        className="min-h-[38px] rounded-lg border border-[#103D40] bg-white px-3 py-1 text-xs font-bold text-[#103D40] hover:bg-[#EBF4F4]"
                      >
                        {isEditing ? 'Cerrar editor' : 'Editar plan y límites'}
                      </button>
                    </div>

                    {isEditing && (
                      <form
                        onSubmit={(e) => void handleSavePlanChanges(e)}
                        className="space-y-3 border-t border-[#DFE5E8] bg-white p-3 rounded-xl"
                      >
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          <label className="text-[11px] font-bold text-[#48606A]">
                            Precio/sucursal ($ MXN)
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={editPriceMxn}
                              onChange={(e) => setEditPriceMxn(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 font-mono text-xs text-[#162A32]"
                            />
                          </label>
                          <label className="text-[11px] font-bold text-[#48606A]">
                            Días de prueba
                            <input
                              type="number"
                              min={0}
                              max={90}
                              value={editTrialDays}
                              onChange={(e) => setEditTrialDays(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 font-mono text-xs text-[#162A32]"
                            />
                          </label>
                          <label className="text-[11px] font-bold text-[#48606A]">
                            Ejecuciones IA / mes
                            <input
                              type="number"
                              min={0}
                              value={editAiRuns}
                              onChange={(e) => setEditAiRuns(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 font-mono text-xs text-[#162A32]"
                            />
                          </label>
                          <label className="text-[11px] font-bold text-[#48606A]">
                            Mensajes WhatsApp / mes
                            <input
                              type="number"
                              min={0}
                              value={editWaMsgs}
                              onChange={(e) => setEditWaMsgs(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 font-mono text-xs text-[#162A32]"
                            />
                          </label>
                          <label className="text-[11px] font-bold text-[#48606A]">
                            Timbres CFDI / mes
                            <input
                              type="number"
                              min={0}
                              value={editCfdiStamps}
                              onChange={(e) => setEditCfdiStamps(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 font-mono text-xs text-[#162A32]"
                            />
                          </label>
                        </div>

                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-[#48606A]">
                            Módulos habilitados en este plan ({editModules.length}/{ALL_SAAS_MODULES.length}):
                          </div>
                          <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                            {ALL_SAAS_MODULES.map((mod) => {
                              const checked = editModules.includes(mod.key);
                              const missingDeps = mod.dependsOn.filter(
                                (d) => !editModules.includes(d),
                              );
                              return (
                                <label
                                  key={mod.key}
                                  className={`flex cursor-pointer flex-col gap-0.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                                    checked
                                      ? 'border-[#103D40] bg-[#EBF4F4] text-[#103D40]'
                                      : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]'
                                  }`}
                                >
                                  <span className="flex items-center gap-1.5">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setEditModules((prev) =>
                                          prev.includes(mod.key)
                                            ? prev.filter((k) => k !== mod.key)
                                            : [...prev, mod.key],
                                        )
                                      }
                                      className="accent-[#103D40]"
                                    />
                                    <span>{mod.label}</span>
                                  </span>
                                  {mod.dependsOn.length > 0 && (
                                    <span
                                      className={`pl-5 text-[10px] ${
                                        checked && missingDeps.length > 0
                                          ? 'font-bold text-[#9B1C1C]'
                                          : 'text-[#48606A]'
                                      }`}
                                    >
                                      Requiere: {mod.dependsOn.join(', ')}
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-4 pt-1 text-[11px] font-bold text-[#162A32]">
                          <label className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={editPublished}
                              onChange={(e) => setEditPublished(e.target.checked)}
                              className="accent-[#103D40]"
                            />
                            <span>Plan publicado en /planes</span>
                          </label>
                          <label className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={editAutoOverage}
                              onChange={(e) => setEditAutoOverage(e.target.checked)}
                              className="accent-[#BD400D]"
                            />
                            <span>Permitir cobro de excedentes automáticos</span>
                          </label>
                        </div>

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingPlanCode(null)}
                            className="h-9 rounded-lg border border-[#DFE5E8] px-3 text-xs font-semibold text-[#48606A]"
                          >
                            Cancelar
                          </button>
                          <button
                            type="submit"
                            disabled={busy || editModules.length === 0}
                            className="h-9 rounded-lg bg-[#BD400D] px-4 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                          >
                            Guardar cambios (nueva versión)
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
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

        {/* Complementos y excepciones de módulos V2 por empresa/sucursal */}
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
          <h2 className="text-base font-bold">
            Módulos por empresa · Complementos y Excepciones (con vencimiento)
          </h2>
          <p className="mt-0.5 text-xs text-[#48606A]">
            Activa o desactiva individualmente cualquier módulo (RH, Costeo, Contabilidad, etc.) por empresa sin modificar tarifas contratadas previas.
          </p>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!platformToken) return;
              setBusy(true);
              setError(null);
              setNotice(null);
              try {
                const res = await apiClient.upsertPlatformModuleEntitlement(
                  platformToken,
                  {
                    organizationId: entOrgId,
                    moduleKey: entModuleKey,
                    source: entSource,
                    enabled: entEnabled,
                    expiresAt: entExpiresAt || null,
                    reason: entReason.trim() || undefined,
                  },
                );
                setEntReason('');
                setNotice(
                  `Módulo ${res.entitlement.moduleKey} ${
                    res.entitlement.enabled ? 'habilitado' : 'deshabilitado'
                  } (${res.entitlement.source}).${
                    res.missingDependencies.length > 0
                      ? ` Aviso: requiere también ${res.missingDependencies.join(', ')}.`
                      : ''
                  }`,
                );
                await loadOverview(platformToken);
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : 'No se pudo actualizar el permiso de módulo.',
                );
              } finally {
                setBusy(false);
              }
            }}
            className="mt-3 grid gap-2.5 md:grid-cols-6"
          >
            <select
              value={entOrgId}
              onChange={(e) => setEntOrgId(e.target.value)}
              className="h-10 rounded-xl border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold"
            >
              {overview.tenants.map((t) => (
                <option key={t.organizationId} value={t.organizationId}>
                  {t.organizationName}
                </option>
              ))}
            </select>
            <select
              value={entModuleKey}
              onChange={(e) => setEntModuleKey(e.target.value as SaasModuleKey)}
              className="h-10 rounded-xl border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold md:col-span-2"
            >
              {ALL_SAAS_MODULES.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label} ({m.key})
                </option>
              ))}
            </select>
            <select
              value={entSource}
              onChange={(e) => setEntSource(e.target.value as ModuleEntitlementSource)}
              className="h-10 rounded-xl border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold"
            >
              <option value="exception">Excepción / Piloto</option>
              <option value="addon">Complemento (Add-on)</option>
            </select>
            <select
              value={entEnabled ? 'on' : 'off'}
              onChange={(e) => setEntEnabled(e.target.value === 'on')}
              className="h-10 rounded-xl border border-[#DFE5E8] bg-white px-2.5 text-xs font-bold"
            >
              <option value="on">Habilitar</option>
              <option value="off">Bloquear / Retirar</option>
            </select>
            <input
              type="date"
              value={entExpiresAt}
              onChange={(e) => setEntExpiresAt(e.target.value)}
              title="Fecha de vencimiento opcional"
              className="h-10 rounded-xl border border-[#DFE5E8] px-2.5 text-xs"
            />
            <input
              type="text"
              value={entReason}
              onChange={(e) => setEntReason(e.target.value)}
              placeholder="Motivo auditable (ej. Piloto RH 30 días)"
              className="h-10 rounded-xl border border-[#DFE5E8] px-3 text-xs md:col-span-4"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-10 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white hover:bg-[#0B2D30] disabled:opacity-50 md:col-span-2"
            >
              Aplicar módulo a empresa
            </button>
          </form>

          {(overview.moduleEntitlements ?? []).length > 0 && (
            <div className="mt-3 space-y-1.5">
              {(overview.moduleEntitlements ?? []).map((ent) => {
                const tenant = overview.tenants.find(
                  (t) => t.organizationId === ent.organizationId,
                );
                return (
                  <div
                    key={ent.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F6F7F9] px-3 py-2 text-xs"
                  >
                    <div>
                      <strong>{tenant?.organizationName ?? ent.organizationId}</strong> ·{' '}
                      <code className="font-mono font-bold text-[#103D40]">
                        {ent.moduleKey}
                      </code>{' '}
                      ·{' '}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          ent.enabled
                            ? 'bg-[#E8F7F0] text-[#0B6640]'
                            : 'bg-[#FFF2F2] text-[#9B1C1C]'
                        }`}
                      >
                        {ent.enabled ? 'Habilitado' : 'Bloqueado'} ({ent.source})
                      </span>
                      {ent.expiresAt && (
                        <span className="ml-2 text-[#48606A]">
                          Vence: {ent.expiresAt.slice(0, 10)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!platformToken) return;
                        setBusy(true);
                        try {
                          await apiClient.deletePlatformModuleEntitlement(
                            platformToken,
                            ent.id,
                          );
                          await loadOverview(platformToken);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[11px] font-bold text-red-700"
                    >
                      Quitar
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Pasarelas globales de pago (Nivel SaaS: Stripe y Mercado Pago) */}
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE5E8] pb-3">
            <div>
              <h2 className="text-base font-bold">
                Pasarelas Globales de Pago (Stripe y Mercado Pago · Nivel SaaS)
              </h2>
              <p className="text-xs text-[#48606A]">
                Credenciales de Restia para cobrar suscripciones a los restaurantes. Mercado Pago cobra al activarlo con Access Token y clave de avisos; Stripe todavía solo se guarda. Más abajo se activa el cobro de cada restaurante en su propia tienda.
              </p>
            </div>
            <button
              type="button"
              disabled={busy || !platformToken}
              onClick={async () => {
                if (!platformToken) return;
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  await apiClient.updatePlatformPaymentGateways(platformToken, {
                    stripeEnabled: gStripeEnabled,
                    stripeMode: gStripeMode,
                    stripePublishableKey: gStripePk,
                    stripeSecretKey: gStripeSk.trim() || undefined,
                    stripeWebhookSecret: gStripeWh.trim() || undefined,
                    mercadoPagoEnabled: gMpEnabled,
                    mercadoPagoPublicKey: gMpPk,
                    mercadoPagoAccessToken: gMpToken.trim() || undefined,
                    mercadoPagoWebhookSecret: gMpWh.trim() || undefined,
                  });
                  setGStripeSk('');
                  setGStripeWh('');
                  setGMpToken('');
                  setGMpWh('');
                  setNotice('Pasarelas globales de Stripe y Mercado Pago guardadas correctamente.');
                  await loadOverview(platformToken);
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : 'No se pudieron guardar las pasarelas globales.',
                  );
                } finally {
                  setBusy(false);
                }
              }}
              className="min-h-[40px] rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
            >
              {busy ? 'Guardando...' : 'Guardar pasarelas globales'}
            </button>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold text-[#103D40]">Stripe Global (SaaS)</span>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={gStripeEnabled}
                    onChange={(e) => setGStripeEnabled(e.target.checked)}
                    className="accent-[#103D40]"
                  />
                  <span>Activo</span>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={gStripeMode}
                  onChange={(e) => setGStripeMode(e.target.value as 'test' | 'live')}
                  className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-bold"
                >
                  <option value="test">Test</option>
                  <option value="live">Live</option>
                </select>
                <input
                  type="text"
                  value={gStripePk}
                  onChange={(e) => setGStripePk(e.target.value)}
                  placeholder="Publishable Key (pk_...)"
                  className="col-span-2 h-9 rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                />
              </div>
              <input
                type="password"
                value={gStripeSk}
                onChange={(e) => setGStripeSk(e.target.value)}
                placeholder={
                  overview.globalPaymentConfig?.hasStripeSecretKey
                    ? `Secret Key guardada (${overview.globalPaymentConfig.stripeSecretKeyMasked})`
                    : 'Secret Key (sk_...)'
                }
                className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
              />
              <input
                type="password"
                value={gStripeWh}
                onChange={(e) => setGStripeWh(e.target.value)}
                placeholder={
                  overview.globalPaymentConfig?.hasStripeWebhookSecret
                    ? `Webhook Secret (${overview.globalPaymentConfig.stripeWebhookSecretMasked})`
                    : 'Webhook Secret (whsec_...)'
                }
                className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
              />
            </div>

            <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold text-[#103D40]">
                  Mercado Pago Global (SaaS)
                </span>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={gMpEnabled}
                    onChange={(e) => setGMpEnabled(e.target.checked)}
                    className="accent-[#103D40]"
                  />
                  <span>Activo</span>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={gMpPk}
                  onChange={(e) => setGMpPk(e.target.value)}
                  placeholder="Public Key (APP_USR-...)"
                  className="col-span-3 h-9 rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                />
              </div>
              <input
                type="password"
                value={gMpToken}
                onChange={(e) => setGMpToken(e.target.value)}
                placeholder={
                  overview.globalPaymentConfig?.hasMercadoPagoAccessToken
                    ? `Access Token guardado (${overview.globalPaymentConfig.mercadoPagoAccessTokenMasked})`
                    : 'Access Token'
                }
                className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
              />
              <input
                type="password"
                value={gMpWh}
                onChange={(e) => setGMpWh(e.target.value)}
                placeholder={
                  overview.globalPaymentConfig?.hasMercadoPagoWebhookSecret
                    ? `Webhook Secret (${overview.globalPaymentConfig.mercadoPagoWebhookSecretMasked})`
                    : 'Webhook Secret'
                }
                className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
              />
              <p className="text-xs text-[#48606A]">
                En Mercado Pago → Tus integraciones → Webhooks, activa{' '}
                <strong>Planes y suscripciones</strong> con esta dirección y copia aquí su clave
                secreta:
              </p>
              <code className="block break-all rounded-lg bg-white p-2 text-xs">
                {apiClient.mercadoPagoWebhookUrl}
              </code>
              <p className="text-xs text-[#48606A]">
                El Access Token decide si el cobro es de prueba o real. Compruébalo antes de activar:
              </p>
              <button
                type="button"
                disabled={busy || !overview.globalPaymentConfig?.hasMercadoPagoAccessToken}
                onClick={async () => {
                  if (!platformToken) return;
                  setBusy(true);
                  setMpTest(null);
                  try {
                    setMpTest((await apiClient.testPlatformMercadoPago(platformToken)).detail);
                  } catch (err) {
                    setMpTest(err instanceof Error ? err.message : 'No se pudo comprobar.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-4 text-xs font-bold disabled:opacity-50"
              >
                Probar conexión guardada
              </button>
              <p role="status" className="text-xs font-bold text-[#103D40]">
                {mpTest}
              </p>
              {platformToken && overview.globalPaymentConfig && (
                <StorePaymentsSettings
                  platformToken={platformToken}
                  config={overview.globalPaymentConfig}
                  onSaved={() => loadOverview(platformToken)}
                />
              )}
            </div>
          </div>
        </section>

        {platformToken && <PlatformAiCard platformToken={platformToken} />}
        {platformToken && (
          <PlatformInvoicingCard platformToken={platformToken} tenants={overview.tenants} />
        )}
        {platformToken && (
          <PlatformMetaCard platformToken={platformToken} tenants={overview.tenants} />
        )}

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
