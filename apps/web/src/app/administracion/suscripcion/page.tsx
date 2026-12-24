'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  formatMxn,
  type SaasBillingEvent,
  type SaasCoupon,
  type SaasPlanCode,
  type SaasPlanVersion,
  type SaasSubscriptionRecord,
  type SaasUsageSummary,
} from '@mesa-norte/contracts';
import { MercadoPagoCard } from '@/components/billing/MercadoPagoCard';
import { apiClient, ApiClientError, getStoredToken } from '@/lib/api-client';
import { leaveTo } from '@/lib/leave-page';

export default function SuscripcionPage() {
  const [stripe, setStripe] = useState({ sandbox: false, simulator: false, linked: false, locked: false });
  const [mpAvailable, setMpAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [subscription, setSubscription] = useState<SaasSubscriptionRecord | null>(null);
  const [usage, setUsage] = useState<SaasUsageSummary | null>(null);
  const [plans, setPlans] = useState<SaasPlanVersion[]>([]);
  const [coupons, setCoupons] = useState<SaasCoupon[]>([]);
  const [events, setEvents] = useState<SaasBillingEvent[]>([]);
  const [policySummary, setPolicySummary] = useState('');

  const [targetPlan, setTargetPlan] = useState<SaasPlanCode>('profesional');
  const [targetBranches, setTargetBranches] = useState(2);
  const [targetCoupon, setTargetCoupon] = useState('');
  const [exportPreview, setExportPreview] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const res = await apiClient.getTenantSubscription();
    setStripe({ sandbox: res.stripeSandbox, simulator: res.stripeSimulator, linked: res.stripeLinked, locked: res.stripeLocked });
    setMpAvailable(res.mercadoPagoAvailable);
    setSubscription(res.subscription);
    setUsage(res.usage);
    setPlans(res.plans);
    setCoupons(res.coupons);
    setEvents(res.events);
    setPolicySummary(res.policy.summary);
    setTargetPlan(res.subscription.planCode);
    setTargetBranches(res.subscription.branchCount);
    setTargetCoupon(res.subscription.couponCode ?? '');
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    // Al volver de pagar se consulta a Mercado Pago sin esperar su aviso
    const returning = new URLSearchParams(window.location.search).get('mp') === 'regreso';
    const synced = returning ? apiClient.syncMercadoPago().catch(() => undefined) : Promise.resolve();
    synced
      .then(() => loadData())
      .catch((err: unknown) => {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'No se pudo cargar tu suscripción.',
        );
      })
      .finally(() => setLoading(false));
  }, [loadData]);

  // Al volver con «Atrás» el navegador restaura la página como estaba, con los botones en espera
  useEffect(() => {
    const refresh = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', refresh);
    return () => window.removeEventListener('pageshow', refresh);
  }, []);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  const openStripe = (action: 'checkout' | 'portal' | 'connect' | 'direct' | 'discard') => void runAction(async () => {
    const { url } = await apiClient.openStripe(action);
    await leaveTo(url);
  });

  const handleChangePlan = () =>
    runAction(async () => {
      const res = await apiClient.changeTenantPlan({
        planCode: targetPlan,
        branchCount: targetBranches,
        couponCode: targetCoupon.trim() ? targetCoupon.trim() : null,
      });
      setNotice(
        res.subscription.lastProrationSummary ??
          `Plan actualizado a ${res.subscription.planCode}.`,
      );
    });

  const handleWebhookSim = (
    type:
      | 'invoice.paid'
      | 'invoice.payment_failed'
      | 'subscription.trial_expired'
      | 'customer.subscription.deleted',
    duplicateLast = false,
  ) =>
    runAction(async () => {
      if (!subscription) return;
      const eventId = duplicateLast
        ? events[0]?.eventId ?? `evt_dup_${subscription.organizationId}`
        : `evt_sim_${type}_${Date.now()}`;
      const res = await apiClient.sendStripeTestWebhook({
        eventId,
        organizationId: subscription.organizationId,
        type,
      });
      setNotice(res.detail);
    });

  const handleCancel = () =>
    runAction(async () => {
      await apiClient.cancelTenantSubscription(false);
      setNotice('Cancelación programada al fin del periodo. Conservas acceso de lectura y exportación.');
    });

  const handleReactivate = () =>
    runAction(async () => {
      await apiClient.reactivateTenantSubscription();
      setNotice('Suscripción reactivada exitosamente.');
    });

  const handleExport = () =>
    runAction(async () => {
      const res = await apiClient.exportTenantSubscriptionData();
      setExportPreview(
        `Exportación generada (${res.exportBundle.exportedAt}): ${res.exportBundle.counts.branches} sucursales, ${res.exportBundle.counts.orders} pedidos, ${res.exportBundle.counts.customers} clientes y ${res.exportBundle.counts.invoices} facturas.`,
      );
    });

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] text-sm">
        Cargando suscripción y consumo...
      </div>
    );
  }

  if (!subscription) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] p-6">
        <div className="w-full max-w-md rounded-xl border border-[#DFE5E8] bg-white p-6 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-[#BD400D]" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold">Sesión requerida</h1>
          <Link
            href="/acceso"
            className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white"
          >
            Ir a acceso
          </Link>
        </div>
      </div>
    );
  }

  const mpActive = Boolean(
    subscription.mercadoPago && subscription.mercadoPago.status !== 'cancelled',
  );
  const useMercadoPago = mpAvailable || mpActive;
  const ended = subscription.status === 'expired' || subscription.status === 'canceled';

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="sticky top-0 z-20 border-b border-[#DFE5E8] bg-[#103D40] text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/operacion/mesas"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Salón</span>
            </Link>
            <div>
              <h1 className="text-base font-bold">
                Suscripción, Plan y Consumo · {subscription.organizationName}
              </h1>
              <p className="text-xs text-white/80">
                {mpAvailable || mpActive
                  ? 'Pago mensual con Mercado Pago'
                  : 'Modo de prueba · Sin cargos reales'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/planes"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>Ver landing comercial</span>
            </Link>
            <button
              type="button"
              onClick={() => void runAction(loadData)}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-bold text-white"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Actualizar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
        {(subscription.status === 'grace_period' || ended) && (
          <div
            role="status"
            className={`flex items-start gap-2 rounded-xl border p-3.5 text-sm ${
              ended
                ? 'border-[#F5B5B5] bg-[#FFF2F2] text-[#9B1C1C]'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {ended ? (
                <strong>Suscripción vencida.</strong>
              ) : (
                <strong>
                  Falta tu pago. Todo sigue activo hasta el{' '}
                  {subscription.gracePeriodEndsAt
                    ? new Date(subscription.gracePeriodEndsAt).toLocaleDateString('es-MX', {
                        day: 'numeric',
                        month: 'long',
                      })
                    : 'fin de los 7 días'}
                  .
                </strong>
              )}{' '}
              {ended ? 'Solo siguen activos' : 'Después solo seguirán activos'} mesas, pedidos y
              caja. Tus datos no se borran.
            </span>
          </div>
        )}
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

        {/* Resumen actual */}
        <section className="grid gap-4 md:grid-cols-4">
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="text-xs text-[#48606A]">Plan actual</div>
            <div className="mt-1 text-lg font-bold uppercase text-[#103D40]">
              {subscription.planCode.replace('_', ' ')}
            </div>
            <div className="text-xs text-[#48606A]">
              Estado: <strong>{subscription.status}</strong> · {subscription.branchCount}{' '}
              sucursal(es)
            </div>
          </div>
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="text-xs text-[#48606A]">Neto mensual antes de IVA</div>
            <div className="mt-1 text-lg font-bold tabular-nums">
              {formatMxn(subscription.netBeforeIvaCents)}
            </div>
            <div className="text-xs text-[#48606A]">
              Total con IVA 16%: {formatMxn(subscription.totalWithIvaCents)}
            </div>
          </div>
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="text-xs text-[#48606A]">Consumo IA / WhatsApp</div>
            <div className="mt-1 text-lg font-bold tabular-nums">
              {usage?.aiRunsUsed ?? 0}/{usage?.aiRunsQuota ?? 0} IA
            </div>
            <div className="text-xs text-[#48606A]">
              {usage?.whatsappMessagesUsed ?? 0}/{usage?.whatsappMessagesQuota ?? 0} msgs WA
            </div>
          </div>
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="text-xs text-[#48606A]">Timbres CFDI del mes</div>
            <div className="mt-1 text-lg font-bold tabular-nums">
              {usage?.cfdiStampsUsed ?? 0}/{usage?.cfdiStampsQuota ?? 0}
            </div>
            <div className="text-xs text-[#48606A]">
              Excedentes automáticos: Desactivados
            </div>
          </div>
        </section>

        {/* Cambiar plan y prorrateo explícito */}
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-5">
          <h2 className="text-base font-bold">
            {useMercadoPago ? 'Elegir plan y sucursales' : 'Cambiar plan, sucursales o cupón (con prorrateo explícito)'}
          </h2>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-[#48606A]">
                Plan destino
              </label>
              <select
                value={targetPlan}
                onChange={(e) => setTargetPlan(e.target.value as SaasPlanCode)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.code}>
                    {p.name} — {formatMxn(p.monthlyPricePerBranchCents)}/sucursal
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#48606A]">
                Sucursales facturadas
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={targetBranches}
                onChange={(e) => setTargetBranches(Number(e.target.value) || 1)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#48606A]">
                Cupón (opcional · {coupons.map((c) => c.code).join(', ')})
              </label>
              <input
                type="text"
                value={targetCoupon}
                onChange={(e) => setTargetCoupon(e.target.value.toUpperCase())}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
              />
            </div>
          </div>

          {subscription.lastProrationSummary && (
            <p className="mt-3 rounded-xl bg-[#F6F7F9] p-3 text-xs text-[#162A32]">
              {subscription.lastProrationSummary}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2.5">
            {!useMercadoPago && (
              <button
                type="button"
                onClick={() => void handleChangePlan()}
                disabled={busy || stripe.locked}
                className="min-h-[44px] rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white"
              >
                Aplicar cambio con prorrateo
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-white px-4 py-2 text-sm font-semibold"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Exportar mis datos</span>
            </button>
            {useMercadoPago ? null : subscription.status !== 'canceled' ? (
              <button
                type="button"
                onClick={() => void handleCancel()}
                disabled={busy || stripe.locked}
                className="min-h-[44px] rounded-xl border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700"
              >
                Programar cancelación
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleReactivate()}
                disabled={busy || stripe.locked}
                className="min-h-[44px] rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white"
              >
                Reactivar suscripción
              </button>
            )}
          </div>

          {useMercadoPago && (
            <MercadoPagoCard
              subscription={subscription}
              busy={busy}
              selection={{
                planCode: targetPlan,
                branchCount: targetBranches,
                couponCode: targetCoupon.trim() || null,
              }}
              onRun={(work, done) =>
                void runAction(async () => {
                  await work();
                  if (done) setNotice(done);
                })
              }
            />
          )}

          {exportPreview && (
            <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
              {exportPreview}
            </p>
          )}
        </section>

        {stripe.sandbox ? (
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-5">
            <h2 className="text-base font-bold">Stripe · Entorno de pruebas</h2>
            <p className="mt-1 text-sm text-[#48606A]">
              {stripe.linked ? 'Consulta tus facturas y administra tu suscripción en Stripe.'
                : 'La suscripción de prueba inicia al pagar. Solo el propietario puede continuar.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white"
                disabled={busy} onClick={() => openStripe(stripe.linked ? 'portal' : 'checkout')}>
                {stripe.linked ? 'Suscripción y facturas' : stripe.locked ? 'Continuar pago' : 'Probar pago mensual'}
              </button>
              {stripe.locked && !stripe.linked && (
                <button type="button" className="rounded-lg border px-4 py-2 text-sm font-semibold"
                  disabled={busy} onClick={() => openStripe('discard')}>Descartar pago pendiente</button>
              )}
              <button type="button" className="rounded-lg border px-4 py-2 text-sm font-semibold"
                disabled={busy} onClick={() => openStripe('connect')}>Vincular restaurante con Connect</button>
              <button type="button" className="rounded-lg border px-4 py-2 text-sm font-semibold"
                disabled={busy} onClick={() => openStripe('direct')}>Probar Connect · 20 MXN sin pedido</button>
            </div>
          </section>
        ) : stripe.simulator && (
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-5">
          <h2 className="text-base font-bold">
            Simulador de ciclo de vida Stripe Billing (modo prueba)
          </h2>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleWebhookSim('invoice.payment_failed')}
              disabled={busy}
              className="min-h-[40px] rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950"
            >
              Simular impago (entra en gracia sin cortar caja)
            </button>
            <button
              type="button"
              onClick={() => void handleWebhookSim('invoice.paid')}
              disabled={busy}
              className="min-h-[40px] rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white"
            >
              Simular recuperación / renovación pagada
            </button>
            <button
              type="button"
              onClick={() => void handleWebhookSim('invoice.paid', true)}
              disabled={busy}
              className="min-h-[40px] rounded-lg border border-[#DFE5E8] bg-white px-3 py-1.5 text-xs font-semibold"
            >
              Repetir último webhook (deduplicar)
            </button>
            <button
              type="button"
              onClick={() => void handleWebhookSim('subscription.trial_expired')}
              disabled={busy}
              className="min-h-[40px] rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
            >
              Simular expiración de prueba
            </button>
          </div>
        </section>
        )}

        {/* Política y eventos */}
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold">
            <ShieldCheck className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
            <span>Política de impago y conservación de datos</span>
          </div>
          <p className="mt-1 text-xs text-[#48606A]">{policySummary}</p>

          <h3 className="mt-4 text-sm font-bold">
            Historial de eventos de facturación ({events.length})
          </h3>
          <div className="mt-2 space-y-2">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold">{ev.type}</span> · {ev.detail}
                </div>
                <span className="font-bold tabular-nums">{formatMxn(ev.amountCents)}</span>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
