import { CalendarDays, Check } from 'lucide-react';
import { DEFAULT_STORE_DESIGN, type PublicPromo } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { describeCoupon, describeCouponRules, longDate } from '@/lib/coupons';
import { STORE_TITLES, storeThemeStyle } from '@/lib/store-theme';

/** La promoción como la ve el cliente. Se acomoda a su contenedor: también es la vista previa */
export function PromoView({
  promo,
  onClick,
  className = '',
}: {
  promo: PublicPromo;
  onClick?: () => void;
  className?: string;
}) {
  const { coupon } = promo;
  // El PIN de gerente es asunto de la caja, no del cliente
  const rules = coupon ? describeCouponRules({ ...coupon, requiresManager: false }) : [];
  return (
    <div
      style={storeThemeStyle({
        ...DEFAULT_STORE_DESIGN,
        primary: promo.primary,
        accent: promo.accent,
        background: promo.background,
        font: promo.font,
      })}
      className={`@container text-[#162A32] ${STORE_TITLES} ${className}`}
    >
      <div
        className={`mx-auto ${
          promo.imageId ? 'max-w-6xl @4xl:grid @4xl:grid-cols-2 @4xl:gap-10 @4xl:p-10' : 'max-w-2xl'
        }`}
      >
        {promo.imageId && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={apiClient.storeImageUrl(promo.imageId)}
            alt=""
            className="aspect-[4/3] w-full object-cover @4xl:sticky @4xl:top-10 @4xl:aspect-[4/5] @4xl:max-h-[calc(100dvh-5rem)] @4xl:rounded-3xl"
          />
        )}
        <div className="min-w-0">
          <header
            className={`space-y-3 bg-[var(--sf-primary)] px-5 py-6 text-[var(--sf-on-primary)] ${
              promo.imageId ? '@4xl:rounded-3xl @4xl:p-8' : '@2xl:mt-10 @2xl:rounded-3xl @2xl:p-8'
            }`}
          >
            <p className="flex items-center gap-3 text-sm font-semibold">
              {promo.logoId && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={apiClient.storeImageUrl(promo.logoId)}
                  alt=""
                  className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain p-1"
                />
              )}
              <span className="min-w-0 break-words">{promo.business}</span>
            </p>
            <h1 className="text-balance break-words text-3xl font-extrabold leading-tight @2xl:text-4xl">
              {promo.title}
            </h1>
            {promo.subtitle && <p className="break-words text-lg">{promo.subtitle}</p>}
            {promo.endsOn && !promo.ended && (
              <p className="flex items-center gap-2 text-sm font-semibold">
                <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
                Hasta el {longDate(promo.endsOn)}
              </p>
            )}
          </header>
          <div className="space-y-6 px-5 py-6 @4xl:px-0">
            {promo.ended && (
              <p role="status" className="rounded-xl border border-[#C3CDD2] bg-white p-4 text-base font-semibold">
                Esta promoción terminó el {longDate(promo.endsOn)}.
              </p>
            )}
            {promo.link && (
              <a
                href={promo.link}
                onClick={onClick}
                {...(promo.link.startsWith('https:') ? { target: '_blank', rel: 'noreferrer' } : {})}
                className="flex min-h-[56px] w-full items-center justify-center break-words rounded-xl bg-[var(--sf-accent)] px-5 py-2 text-center text-lg font-bold text-[var(--sf-on-accent)] hover:brightness-95"
              >
                {promo.buttonText}
              </a>
            )}
            {coupon && (
              <section className="rounded-2xl border-2 border-dashed border-[var(--sf-ink)] bg-white p-5 text-center">
                <h2 className="break-words text-xl font-bold">{coupon.label}</h2>
                <p className="mt-1 text-base">{describeCoupon(coupon, [], [])}</p>
                <p className="mt-3 text-sm text-[#48606A]">Enseña este código en caja</p>
                <p className="break-all font-mono text-2xl font-bold tracking-widest">{coupon.code}</p>
                {rules.length > 0 && (
                  <ul className="mt-3 text-sm text-[#48606A]">
                    {rules.map((rule) => (
                      <li key={rule}>{rule}</li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {promo.highlights.length > 0 && (
              <ul className="space-y-3 text-base">
                {promo.highlights.map((text, index) => (
                  <li key={index} className="flex gap-3">
                    <Check className="mt-0.5 h-5 w-5 shrink-0 text-[var(--sf-ink)]" aria-hidden="true" />
                    <span className="min-w-0 break-words">{text}</span>
                  </li>
                ))}
              </ul>
            )}
            {promo.body && (
              <p className="whitespace-pre-line break-words text-base leading-relaxed">{promo.body}</p>
            )}
            {promo.terms && (
              <p className="whitespace-pre-line break-words border-t border-[#C3CDD2] pt-4 text-sm text-[#48606A]">
                {promo.terms}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
