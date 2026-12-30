'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  DELIVERY_PAYMENT_METHODS,
  formatMxn,
  PAYMENT_METHOD_LABELS,
  type DriverCashSummary,
  type DriverSettlementRecord,
  type PaymentMethod,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { parseMoney, sumBy } from '@/lib/suite';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Facts,
  Field,
  FormDialog,
  INPUT,
  MoneyInput,
  Notice,
  requireMoney,
} from '@/components/suite/kit';

const HISTORY = 30;

const difference = (cents: number) =>
  cents === 0
    ? 'Cuadra exacto'
    : cents < 0
      ? `Faltan ${formatMxn(-cents)}`
      : `Sobran ${formatMxn(cents)}`;

const countOrders = (count: number) => (count === 1 ? '1 pedido' : `${count} pedidos`);

/** Dinero que traen los repartidores y los cortes ya hechos */
export function DriverCuts({
  branchId,
  drivers,
  error,
  settlements,
  onDone,
}: {
  branchId: string;
  drivers: DriverCashSummary[] | null;
  error: string | null;
  settlements: DriverSettlementRecord[];
  onDone: (message: string) => Promise<void>;
}) {
  const [cutting, setCutting] = useState<DriverCashSummary | null>(null);
  return (
    <div className="space-y-5">
      {error && <Notice kind="error">{error}</Notice>}
      {!drivers && !error && <p className="text-sm text-[#48606A]">Cargando…</p>}
      {drivers?.length === 0 && (
        <p className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-center text-sm text-[#48606A]">
          Ningún repartidor debe dinero a caja.
        </p>
      )}
      {drivers && drivers.length > 0 && (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {drivers.map((driver) => (
            <li
              key={driver.driverUserId}
              className="flex flex-col gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4 text-sm"
            >
              <div className="flex-1">
                <h2 className="break-words text-base font-bold">{driver.driverName}</h2>
                <p className="text-[#48606A]">
                  {countOrders(driver.collections.length)} por registrar en caja
                </p>
                <p className="mt-2 text-xs font-semibold text-[#48606A]">Debe entregar en efectivo</p>
                <p className="text-2xl font-bold tabular-nums">{formatMxn(driver.cashCents)}</p>
              </div>
              <button type="button" onClick={() => setCutting(driver)} className={BUTTON.primary}>
                Hacer corte
              </button>
            </li>
          ))}
        </ul>
      )}

      {settlements.length > 0 && (
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-sm">
          <h2 className="text-base font-bold">Cortes hechos</h2>
          <ul className="mt-2 divide-y divide-[#EDF1F3]">
            {settlements.slice(0, HISTORY).map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <span className="min-w-0 break-words">
                  <strong>{s.driverName}</strong>{' '}
                  <span className="text-[#48606A]">
                    {new Date(s.closedAt).toLocaleString('es-MX', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                    {s.orders && ` · ${countOrders(s.orders.length)}`}
                  </span>
                </span>
                <span className="tabular-nums">
                  Entregó {formatMxn(s.declaredCashCents)} de {formatMxn(s.expectedCashCents)} ·{' '}
                  <strong className={s.differenceCents < 0 ? 'text-[#9B1C1C]' : 'text-[#0B6640]'}>
                    {difference(s.differenceCents)}
                  </strong>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {cutting && (
        <CutDialog
          branchId={branchId}
          driver={cutting}
          onClose={() => setCutting(null)}
          onDone={onDone}
        />
      )}
    </div>
  );
}

export function CutDialog({
  branchId,
  driver,
  onClose,
  onDone,
}: {
  branchId: string;
  driver: DriverCashSummary;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const cash = useResource(branchId, () => apiClient.getCashState(branchId));
  const sessions = cash.data?.openSessions ?? [];
  const [chosen, setChosen] = useState('');
  const sessionId = chosen || sessions[0]?.id || '';
  const [methods, setMethods] = useState<Record<string, PaymentMethod>>(() =>
    Object.fromEntries(driver.collections.map((c) => [c.orderId, c.method])),
  );
  const [fund, setFund] = useState('');
  const [declared, setDeclared] = useState('');
  // Reintentar el mismo corte no debe cobrar dos veces
  const [key] = useState(() => `corte-${crypto.randomUUID()}`);

  const cashOrders = driver.collections.filter((c) => methods[c.orderId] === 'efectivo');
  const cashCents = sumBy(cashOrders, (c) => c.amountCents);
  const otherCents = sumBy(driver.collections, (c) => c.amountCents) - cashCents;
  const fundCents = fund.trim() ? parseMoney(fund) : 0;
  const expected = cashCents + (fundCents ?? 0);
  const declaredCents = parseMoney(declared);

  return (
    <FormDialog
      title={`Corte de ${driver.driverName}`}
      submitLabel="Recibir y cerrar corte"
      onClose={onClose}
      onSubmit={async () => {
        if (!sessionId) throw new Error('Abre una caja antes de hacer el corte.');
        const { settlement } = await apiClient.closeDriverCut(
          branchId,
          {
            driverUserId: driver.driverUserId,
            cashSessionId: sessionId,
            openingFundCents: requireMoney(fundCents, 'el cambio que llevaba', true),
            declaredCashCents: requireMoney(declaredCents, 'el efectivo que entrega', true),
            orders: driver.collections.map((c) => ({
              orderId: c.orderId,
              method: methods[c.orderId]!,
              amountCents: c.amountCents,
            })),
          },
          key,
        );
        await onDone(
          `Corte de ${settlement.driverName} cerrado y ${countOrders(driver.collections.length)} en caja. ${difference(settlement.differenceCents)}.`,
        );
      }}
    >
      {cash.error && <Notice kind="error">{cash.error}</Notice>}
      {cash.data && sessions.length === 0 && (
        <Notice kind="warn">
          No hay una caja abierta.{' '}
          <Link href="/operacion/caja" className="font-bold underline">
            Abrir caja
          </Link>
        </Notice>
      )}
      <ul className="divide-y divide-[#EDF1F3] text-sm">
        {driver.collections.map((c) => (
          <li key={c.orderId} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="min-w-0 flex-1 break-words">
              <strong>{c.folio}</strong> · {c.customerName}
              <span className="block tabular-nums">{formatMxn(c.amountCents)}</span>
            </span>
            <select
              aria-label={`Cómo pagó ${c.folio}`}
              value={methods[c.orderId]}
              onChange={(e) =>
                setMethods((m) => ({ ...m, [c.orderId]: e.target.value as PaymentMethod }))
              }
              className={`${INPUT} !w-44`}
            >
              {DELIVERY_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {sessions.length > 1 && (
        <Field label="Caja que recibe">
          <select value={sessionId} onChange={(e) => setChosen(e.target.value)} className={INPUT}>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.registerName}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field
        label="Cambio que llevaba (opcional)"
        hint="Lo que le diste al salir y ahora regresa junto con las ventas."
      >
        <MoneyInput value={fund} onChange={setFund} required={false} />
      </Field>
      <Facts
        rows={[
          ['Ventas en efectivo', formatMxn(cashCents)],
          ...(otherCents > 0
            ? [['Tarjeta y transferencia', formatMxn(otherCents)] as const]
            : []),
          ['Debe entregar en efectivo', formatMxn(expected)],
        ]}
      />
      <Field label="Efectivo que entrega">
        <MoneyInput value={declared} onChange={setDeclared} />
      </Field>
      {declaredCents !== null && declaredCents !== expected && (
        <Notice kind="warn">
          {difference(declaredCents - expected)}. La diferencia queda anotada en el corte. La caja
          registra las ventas completas, así que su arqueo mostrará lo mismo.
        </Notice>
      )}
    </FormDialog>
  );
}
