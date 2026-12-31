'use client';

import { useEffect, useState } from 'react';
import { Gift } from 'lucide-react';
import { formatMxn, type CouponCheck, type PersistedOrder } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { BUTTON, INPUT } from '@/components/suite/kit';

/** Cupones de una cuenta: los que le tocan al cliente, sus premios por puntos y los que se escriben por código */
export function CouponBox({
  order,
  customerId,
  applied,
  onApply,
}: {
  order: PersistedOrder;
  customerId: string;
  applied: CouponCheck | null;
  onApply: (coupon: CouponCheck | null) => void;
}) {
  const [offers, setOffers] = useState<{ customerId: string; list: CouponCheck[] } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!customerId) return;
    let active = true;
    apiClient
      .getOrderCoupons(order.branchId, order.id, { customerId })
      .then((res) => active && setOffers({ customerId, list: res.coupons }))
      // Sin estas sugerencias se puede seguir cobrando y escribir el código
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [order.branchId, order.id, customerId]);

  const redeem = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { coupons } = await apiClient.getOrderCoupons(order.branchId, order.id, {
        code: code.trim(),
        customerId,
      });
      const coupon = coupons[0];
      if (!coupon || coupon.reason) setError(coupon?.reason ?? 'No se pudo revisar el cupón.');
      else {
        setCode('');
        onApply(coupon);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo revisar el cupón.');
    } finally {
      setBusy(false);
    }
  };

  const list = offers?.customerId === customerId ? offers.list : [];
  return (
    <div className="space-y-3">
      {list
        .filter((c) => c.code !== applied?.code)
        .map((c) => (
          <div
            key={c.code}
            className="flex items-center justify-between gap-3 rounded-lg bg-[#FFF5E0] px-3 py-2 text-sm text-[#6B3500]"
          >
            <span className="flex min-w-0 items-start gap-2">
              <Gift className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>{c.label}</strong>
                {c.reason ? <span className="block">{c.reason}</span> : ` · −${formatMxn(c.discountCents)}`}
                {c.pointsCost && !c.reason && (
                  <span className="block">Cuesta {c.pointsCost} puntos.</span>
                )}
                {c.birthday && !c.reason && (
                  <span className="block">Es su cumpleaños. Confírmalo con su identificación.</span>
                )}
              </span>
            </span>
            {!c.reason && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  onApply(c);
                }}
                className={BUTTON.dark}
              >
                {c.pointsCost ? 'Canjear' : 'Usar'}
              </button>
            )}
          </div>
        ))}

      {applied ? (
        <div className="space-y-2 rounded-lg bg-[#E8F7F0] px-3 py-2 text-sm text-[#0B6640]">
          <div className="flex items-center justify-between gap-3">
            <span>
              <strong>{applied.pointsCost ? `${applied.pointsCost} puntos` : applied.code}</strong> ·{' '}
              {applied.label} · −{formatMxn(applied.discountCents)}
            </span>
            <button
              type="button"
              onClick={() => onApply(null)}
              className="min-h-[44px] px-1 font-semibold underline"
            >
              Quitar
            </button>
          </div>
          {applied.pointsCost && <p>Sus puntos se descuentan al confirmar.</p>}
          {applied.choices.length > 1 && (
            <label className="block font-semibold">
              ¿Cuál es gratis?
              <select
                value={applied.lineId ?? ''}
                onChange={(e) => {
                  const choice = applied.choices.find((c) => c.lineId === e.target.value);
                  if (choice) {
                    onApply({ ...applied, lineId: choice.lineId, discountCents: choice.discountCents });
                  }
                }}
                className={`${INPUT} mt-1 font-normal`}
              >
                {applied.choices.map((c) => (
                  <option key={c.lineId} value={c.lineId}>
                    {c.name} · −{formatMxn(c.discountCents)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : (
        <div className="flex gap-2">
          <input
            type="text"
            aria-label="Código del cupón"
            autoComplete="off"
            placeholder="Código del cupón"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              // Enter valida el cupón, no cobra la cuenta
              e.preventDefault();
              void redeem();
            }}
            className={INPUT}
          />
          <button
            type="button"
            disabled={busy || !code.trim()}
            onClick={() => void redeem()}
            className={BUTTON.plain}
          >
            {busy ? 'Revisando…' : 'Aplicar'}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-[#9B1C1C]">
          {error}
        </p>
      )}
    </div>
  );
}
