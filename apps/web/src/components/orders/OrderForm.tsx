'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  type OrderAddressParts,
  type OrderChannel,
  type OrderCustomerInfo,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import type { OrderDeliveryDraft } from '@/lib/api-client';
import { matchesText, parseMoney } from '@/lib/suite';
import { BUTTON, Field, INPUT, MoneyInput, Notice, requireMoney } from '@/components/suite/kit';
import { MemberCard } from '@/components/crm/MemberCard';
import { lastDigits, type OrderDesk } from './desk';

export interface OrderFormValue {
  customer: OrderCustomerInfo | null;
  tag: string | null;
  delivery?: OrderDeliveryDraft;
  deliveryFeeCents?: number;
}

const EMPTY: OrderAddressParts = { street: '', number: '', interior: '', neighborhood: '' };
const MINUTES = [15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 90, 120];

const partsOf = (customer: OrderCustomerInfo | null | undefined): OrderAddressParts =>
  customer?.addressParts ?? { ...EMPTY, street: customer?.address ?? '' };

/** Datos del pedido: completos para domicilio, solo cliente y etiqueta en los demás */
export function OrderForm({
  channel,
  desk,
  orders,
  order,
  onCancel,
  onSubmit,
}: {
  channel: OrderChannel;
  desk: OrderDesk;
  /** De aquí salen los clientes que ya pidieron y su última dirección */
  orders: PersistedOrder[];
  order: PersistedOrder | null;
  onCancel: () => void;
  onSubmit: (value: OrderFormValue) => Promise<void>;
}) {
  const isDelivery = channel === 'domicilio';
  const [search, setSearch] = useState('');
  const [name, setName] = useState(order?.customer?.name ?? '');
  const [phone, setPhone] = useState(order?.customer?.phone ?? '');
  const [customerId, setCustomerId] = useState(order?.customer?.customerId);
  const [address, setAddress] = useState(partsOf(order?.customer));
  const [driverId, setDriverId] = useState(order?.delivery?.driverId ?? '');
  const [minutes, setMinutes] = useState(String(order?.delivery?.estimatedMinutes ?? ''));
  const [fee, setFee] = useState(
    order?.deliveryFeeCents ? (order.deliveryFeeCents / 100).toFixed(2) : '',
  );
  const [comment, setComment] = useState(order?.delivery?.comment ?? '');
  const [tag, setTag] = useState(order?.tag ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const known = useMemo(() => {
    const byKey = new Map<string, OrderCustomerInfo>();
    const recent = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const { customer } of recent) {
      if (!customer?.name) continue;
      const key = lastDigits(customer.phone) || customer.name.toLowerCase();
      const seen = byKey.get(key);
      // Se queda con el pedido más reciente que sí tenga dirección
      if (!seen || (!seen.address && customer.address)) byKey.set(key, customer);
    }
    for (const c of desk.customers) {
      const key = lastDigits(c.phone) || c.name.toLowerCase();
      byKey.set(key, { ...byKey.get(key), name: c.name, phone: c.phone, customerId: c.id });
    }
    return [...byKey.values()];
  }, [orders, desk.customers]);
  const matches = search.trim()
    ? known.filter((c) => matchesText(search, c.name, c.phone)).slice(0, 6)
    : [];

  const choose = (c: OrderCustomerInfo) => {
    setName(c.name);
    setPhone(c.phone ?? '');
    setCustomerId(c.customerId);
    if (c.address) setAddress(partsOf(c));
    setSearch('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        customer: name.trim()
          ? {
              name: name.trim(),
              phone: phone.trim() || undefined,
              customerId,
              ...(isDelivery ? { addressParts: address } : {}),
            }
          : null,
        tag: tag.trim() || null,
        ...(isDelivery
          ? {
              delivery: {
                driverId: driverId || null,
                estimatedMinutes: minutes ? Number(minutes) : null,
                comment,
              },
              deliveryFeeCents: fee.trim()
                ? requireMoney(parseMoney(fee), 'el costo de envío', true)
                : 0,
            }
          : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Intenta de nuevo.');
      setBusy(false);
    }
  };
  const part = (key: keyof OrderAddressParts) => ({
    value: address[key],
    onChange: (e: { target: { value: string } }) =>
      setAddress((prev) => ({ ...prev, [key]: e.target.value })),
    className: INPUT,
  });

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4 sm:p-5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{order ? `Editar ${order.folio}` : 'Nuevo pedido'}</h2>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cerrar"
          className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <MemberCard
        branchId={desk.branchId}
        customers={desk.customers}
        linked={{ customerId, phone }}
        onChange={(c) => {
          if (!c) return setCustomerId(undefined);
          choose({
            ...known.find((k) => k.customerId === c.id),
            name: c.name,
            phone: c.phone,
            customerId: c.id,
          });
        }}
      />
      {known.length > 0 && (
        <div>
          <Field label="Buscar cliente">
            <input
              type="search"
              autoComplete="off"
              placeholder="Nombre o teléfono"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={INPUT}
            />
          </Field>
          {matches.length > 0 && (
            <ul className="mt-1 divide-y divide-[#DFE5E8] rounded-lg border border-[#C3CDD2]">
              {matches.map((c) => (
                <li key={`${c.name}|${c.phone}`}>
                  <button
                    type="button"
                    onClick={() => choose(c)}
                    className="min-h-[44px] w-full px-3 py-2 text-left text-sm hover:bg-[#F6F7F9]"
                  >
                    <span className="font-semibold">{c.name}</span> {c.phone}
                    {isDelivery && c.address && (
                      <span className="block text-[#48606A]">{c.address}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={isDelivery ? 'Teléfono' : 'Teléfono (opcional)'}>
          <input
            type="tel"
            required={isDelivery}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label={isDelivery ? 'Nombre' : 'Nombre (opcional)'}>
          <input
            type="text"
            required={isDelivery || Boolean(phone.trim())}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={INPUT}
          />
        </Field>
      </div>
      {isDelivery && (
        <>
          <Field label="Calle">
            <input type="text" required autoComplete="off" {...part('street')} />
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Número">
              <input type="text" {...part('number')} />
            </Field>
            <Field label="Interior">
              <input type="text" {...part('interior')} />
            </Field>
            <div className="col-span-2">
              <Field label="Colonia">
                <input type="text" {...part('neighborhood')} />
              </Field>
            </div>
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <Field label="Repartidor">
              <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className={INPUT}>
                <option value="">Sin asignar</option>
                {desk.drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tiempo estimado">
              <select value={minutes} onChange={(e) => setMinutes(e.target.value)} className={INPUT}>
                <option value="">Sin definir</option>
                {[...new Set([...MINUTES, Number(minutes) || 15])]
                  .sort((a, b) => a - b)
                  .map((m) => (
                    <option key={m} value={m}>
                      {m} minutos
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Costo de envío">
              <MoneyInput value={fee} onChange={setFee} required={false} />
            </Field>
          </div>
          <Field label="Comentario">
            <textarea
              rows={2}
              maxLength={300}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Ej. portón azul, tocar el timbre"
              className={`${INPUT} h-auto py-2`}
            />
          </Field>
          {desk.drivers.length === 0 && (
            <Notice kind="warn">
              Todavía no tienes repartidores. Dalos de alta en Equipo con el perfil Repartidor.
            </Notice>
          )}
        </>
      )}
      <Field label="Etiqueta (opcional)">
        <input
          type="text"
          maxLength={40}
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          placeholder="Ej. VIP"
          className={INPUT}
        />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" disabled={busy} className={`${BUTTON.primary} w-full`}>
        {busy ? 'Guardando…' : order ? 'Guardar cambios' : 'Crear pedido'}
      </button>
    </form>
  );
}
