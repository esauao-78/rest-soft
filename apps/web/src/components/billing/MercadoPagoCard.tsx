'use client';

import { useState } from 'react';
import { formatMxn, type SaasPlanCode, type SaasSubscriptionRecord } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { leaveTo } from '@/lib/leave-page';

const PRIMARY =
  'min-h-[44px] rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
const SECONDARY =
  'min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50';

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

export function MercadoPagoCard({
  subscription,
  selection,
  busy,
  onRun,
}: {
  subscription: SaasSubscriptionRecord;
  selection: { planCode: SaasPlanCode; branchCount: number; couponCode: string | null };
  busy: boolean;
  onRun: (work: () => Promise<unknown>, done?: string) => void;
}) {
  const [email, setEmail] = useState('');
  const state = subscription.mercadoPago;
  const linked = state?.status === 'authorized' || state?.status === 'paused';

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-4">
      <h3 className="text-sm font-bold">Pago mensual con Mercado Pago</h3>
      {linked ? (
        <>
          <p className="text-sm">
            {state.status === 'paused'
              ? 'El cobro está en pausa. Reactívalo desde tu cuenta de Mercado Pago.'
              : state.lastPaidAt
                ? `Activo: ${formatMxn(state.quote.totalWithIvaCents)} al mes con IVA por ${state.quote.planName}.`
                : `Autorizado. ${state.quote.planName} se activa al confirmarse el primer cobro de ${formatMxn(state.quote.totalWithIvaCents)}.`}
            {state.nextPaymentDate && ` Próximo cobro: ${formatDay(state.nextPaymentDate)}.`}
          </p>
          <p className="text-xs text-[#48606A]">
            Si cambias de plan, el nuevo importe se cobra y el plan se activa en el próximo pago.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              className={PRIMARY}
              disabled={busy || state.status !== 'authorized'}
              onClick={() =>
                onRun(
                  () => apiClient.changeMercadoPagoPlan(selection),
                  'Cambio programado para tu próximo pago.',
                )
              }
            >
              Cambiar en el próximo pago
            </button>
            <button
              type="button"
              className={SECONDARY}
              disabled={busy}
              onClick={() => onRun(() => apiClient.syncMercadoPago(), 'Pago actualizado.')}
            >
              Actualizar pago
            </button>
            <button
              type="button"
              className={`${SECONDARY} text-red-700`}
              disabled={busy}
              onClick={() => {
                if (window.confirm('¿Cancelar el cobro mensual? Conservas lo que ya pagaste.')) {
                  onRun(() => apiClient.cancelMercadoPago(), 'Cobro mensual cancelado.');
                }
              }}
            >
              Cancelar suscripción
            </button>
          </div>
        </>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            onRun(async () => {
              const { url } = await apiClient.openMercadoPagoCheckout({
                ...selection,
                payerEmail: email.trim(),
              });
              await leaveTo(url);
            });
          }}
        >
          <label className="block text-xs font-semibold text-[#48606A]">
            Correo de tu cuenta de Mercado Pago
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm text-[#162A32]"
            />
          </label>
          <p className="text-xs text-[#48606A]">
            Debe ser el mismo correo con el que pagarás; si no coincide, Mercado Pago rechaza el
            cobro. Si te quedan días de prueba o pagados, el primer cobro es al terminar.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button type="submit" className={PRIMARY} disabled={busy}>
              Pagar con Mercado Pago
            </button>
            {state?.status === 'pending' && (
              <button
                type="button"
                className={SECONDARY}
                disabled={busy}
                onClick={() => onRun(() => apiClient.syncMercadoPago(), 'Pago actualizado.')}
              >
                Ya pagué, actualizar
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
