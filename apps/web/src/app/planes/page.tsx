'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  Store,
} from 'lucide-react';
import {
  formatMxn,
  type SaasCoupon,
  type SaasPlanCode,
  type SaasPlanVersion,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';

export default function PlanesLandingPage() {
  const [plans, setPlans] = useState<SaasPlanVersion[]>([]);
  const [coupons, setCoupons] = useState<SaasCoupon[]>([]);
  const [pricingNotice, setPricingNotice] = useState('');
  const [policySummary, setPolicySummary] = useState('');
  const [loading, setLoading] = useState(true);

  const [restaurantName, setRestaurantName] = useState('');
  const [city, setCity] = useState('Mazatlán, Sin.');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<SaasPlanCode>('profesional');
  const [branchCount, setBranchCount] = useState(1);
  const [couponCode, setCouponCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<{
    organizationId: string;
    ownerEmail: string;
    loginHint: string;
    netBeforeIvaCents: number;
  } | null>(null);

  useEffect(() => {
    apiClient
      .getPublicSaasPlans()
      .then((res) => {
        setPlans(res.plans);
        setCoupons(res.coupons);
        setPricingNotice(res.pricingNotice);
        setPolicySummary(res.policy.summary);
      })
      .catch(() => {
        setError('No se pudieron cargar los planes en este momento.');
      })
      .finally(() => setLoading(false));
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.registerSelfServiceRestaurant({
        restaurantName,
        city,
        ownerName,
        ownerEmail,
        planCode: selectedPlan,
        branchCount,
        couponCode: couponCode.trim() || undefined,
      });
      setCreatedInfo({
        organizationId: res.organizationId,
        ownerEmail: res.ownerEmail,
        loginHint: res.loginHint,
        netBeforeIvaCents: res.subscription.netBeforeIvaCents,
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'No se pudo completar el registro.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="border-b border-[#DFE5E8] bg-[#103D40] text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-2.5">
            <Store className="h-6 w-6 text-[#FF9966]" aria-hidden="true" />
            <div>
              <div className="text-base font-bold">Mesa Norte · Plataforma SaaS</div>
              <div className="text-xs text-white/80">
                Administración integral para restaurantes en México
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/demo"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold hover:bg-white/20"
            >
              Ver demo interactiva
            </Link>
            <Link
              href="/acceso"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
            >
              Iniciar sesión
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <section className="rounded-2xl border border-[#DFE5E8] bg-white p-6 md:p-8">
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-950">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Prueba gratuita de 14 días · Stripe Billing modo prueba</span>
          </div>
          <h1 className="mt-3 text-2xl font-bold md:text-3xl">
            Opera salón, cocina, caja, inventario, CFDI e IA desde un solo lugar
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[#48606A]">
            Diseñado para meseros en hora pico, gerentes con múltiples sucursales y dueños que necesitan claridad financiera en pesos mexicanos.
          </p>
          {pricingNotice && (
            <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
              {pricingNotice}
            </p>
          )}
        </section>

        {/* Planes */}
        <section>
          <h2 className="text-lg font-bold">
            Planes iniciales por sucursal (MXN mensuales antes de IVA)
          </h2>
          {loading ? (
            <p className="mt-3 text-sm text-[#48606A]">Cargando planes...</p>
          ) : (
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {plans.map((plan) => {
                const isSelected = selectedPlan === plan.code;
                return (
                  <div
                    key={plan.id}
                    className={`flex flex-col justify-between rounded-2xl border bg-white p-5 transition ${
                      isSelected
                        ? 'border-[#BD400D] ring-2 ring-[#BD400D]/20'
                        : 'border-[#DFE5E8]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-bold">{plan.name}</h3>
                        <span className="rounded-full bg-[#F6F7F9] px-2.5 py-0.5 text-[11px] font-semibold text-[#48606A]">
                          v{plan.version} · {plan.published ? 'Publicado' : 'Borrador editable'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#48606A]">{plan.tagline}</p>
                      <div className="mt-4 flex items-baseline gap-1">
                        <span className="text-2xl font-bold tabular-nums text-[#103D40]">
                          {formatMxn(plan.monthlyPricePerBranchCents, {
                            showDecimalsWhenWhole: false,
                          })}
                        </span>
                        <span className="text-xs text-[#48606A]">
                          MXN / sucursal / mes + IVA
                        </span>
                      </div>

                      <ul className="mt-4 space-y-1.5 text-xs text-[#162A32]">
                        {plan.modules.map((m) => (
                          <li key={m} className="flex items-center gap-1.5">
                            <CheckCircle2
                              className="h-3.5 w-3.5 shrink-0 text-emerald-700"
                              aria-hidden="true"
                            />
                            <span>{m.replace(/_/g, ' ')}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-4 rounded-xl bg-[#F6F7F9] p-2.5 text-[11px] text-[#48606A]">
                        Cuotas/sucursal: {plan.quotas.aiRunsMonthly} ejecuciones IA ·{' '}
                        {plan.quotas.whatsappMessagesMonthly} msgs WhatsApp ·{' '}
                        {plan.quotas.cfdiStampsMonthly} timbres CFDI
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedPlan(plan.code)}
                      className={`mt-5 min-h-[44px] w-full rounded-xl px-4 py-2 text-sm font-bold ${
                        isSelected
                          ? 'bg-[#BD400D] text-white'
                          : 'border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9]'
                      }`}
                    >
                      {isSelected ? 'Plan seleccionado' : `Elegir ${plan.name}`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Registro autoservicio */}
        <section className="rounded-2xl border border-[#DFE5E8] bg-white p-6">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              Alta autoservicio · Inicia tu prueba de 14 días
            </h2>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-900"
            >
              {error}
            </div>
          )}

          {createdInfo ? (
            <div className="mt-4 space-y-2 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950">
              <p className="font-bold">¡Restaurante registrado con prueba de 14 días!</p>
              <p className="text-xs">{createdInfo.loginHint}</p>
              <p className="text-xs">
                Total estimado al finalizar prueba:{' '}
                <strong>{formatMxn(createdInfo.netBeforeIvaCents)} MXN antes de IVA</strong>.
              </p>
              <Link
                href="/acceso"
                className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white"
              >
                <span>Ir a iniciar sesión</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleRegister} className="mt-4 grid gap-3 md:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Nombre del restaurante *
                </label>
                <input
                  required
                  type="text"
                  placeholder="Ej. Mariscos La Ola"
                  value={restaurantName}
                  onChange={(e) => setRestaurantName(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Ciudad
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Nombre del dueño *
                </label>
                <input
                  required
                  type="text"
                  placeholder="Ej. Laura Mendoza"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Correo electrónico *
                </label>
                <input
                  required
                  type="email"
                  placeholder="laura@laola.mx"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Sucursales iniciales
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={branchCount}
                  onChange={(e) => setBranchCount(Number(e.target.value) || 1)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#48606A]">
                  Cupón promocional (opcional · ej. {coupons[0]?.code ?? 'LANZAMIENTO20'})
                </label>
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                >
                  <span>Crear cuenta con 14 días de prueba</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </form>
          )}
        </section>

        {policySummary && (
          <section className="rounded-2xl border border-[#DFE5E8] bg-white p-5 text-xs text-[#48606A]">
            <div className="flex items-center gap-2 font-bold text-[#162A32]">
              <ShieldCheck className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
              <span>Política de continuidad operativa y conservación de datos</span>
            </div>
            <p className="mt-1.5">{policySummary}</p>
          </section>
        )}
      </main>
    </div>
  );
}
