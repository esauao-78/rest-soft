'use client';

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  ORDER_CHANNEL_LABELS,
  formatMxn,
  isOpenAccount,
  isOrderSettled,
  orderStage,
  type CatalogProduct,
  type OrderChannel,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { isPastDay } from '@/lib/suite';
import { BUTTON, Field, INPUT, Notice, Tabs } from '@/components/suite/kit';
import { MemberCard } from '@/components/crm/MemberCard';
import { OrderDetail } from './OrderDetail';
import { OrderForm, type OrderFormValue } from './OrderForm';
import { CartLines, CounterCatalog, cartItems, useCart } from './products';
import { StageBoard, counterGroups, deliveryGroups } from './StageBoard';
import type { OrderDesk } from './desk';

const newKey = () => `create-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Pantalla de un solo tipo de pedido. Se monta con una `key` por canal: al cambiar empieza limpia */
export function ChannelWorkspace({
  channel,
  desk,
  orders: allOrders,
  startNew = false,
}: {
  channel: Exclude<OrderChannel, 'mesa'>;
  desk: OrderDesk;
  orders: PersistedOrder[];
  /** Abre directo el formulario de pedido nuevo */
  startNew?: boolean;
}) {
  const isDelivery = channel === 'domicilio';
  const history = useMemo(
    () => allOrders.filter((o) => o.channel === channel),
    [allOrders, channel],
  );
  // Los de hoy y los atrasados que siguen sin terminar
  const orders = useMemo(
    () =>
      history.filter(
        (o) =>
          !isPastDay(o.createdAt) ||
          isOpenAccount(o) ||
          (o.delivery && !['entregado', 'cancelado'].includes(orderStage(o))),
      ),
    [history],
  );
  const [tab, setTab] = useState<'pedidos' | 'historial'>('pedidos');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(startNew);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  /** Al avanzar desde el tablero, el detalle abierto empieza limpio: su aviso ya no aplica */
  const [advances, setAdvances] = useState(0);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [customerId, setCustomerId] = useState<string>();
  const cart = useCart(desk.branchId, channel);
  const selected = history.find((o) => o.id === selectedId) ?? null;

  const select = (id: string | null) => {
    setSelectedId(id);
    setCreating(false);
    setMessage(null);
  };
  const done = async (text: string) => {
    await desk.reload();
    setAdvances((n) => n + 1);
    setMessage({ kind: 'ok', text });
  };
  const fail = (text: string) => setMessage({ kind: 'error', text });

  const create = async (value: OrderFormValue, sendRound: boolean) => {
    const { order } = await apiClient.createOrder(
      desk.branchId,
      { channel, guests: 1, ...value, items: cartItems(cart.lines), sendRound },
      newKey(),
    );
    await desk.reload();
    cart.clear();
    setName('');
    setPhone('');
    setCustomerId(undefined);
    select(order.id);
  };
  const createCounter = async (sendRound: boolean) => {
    setBusy(true);
    setMessage(null);
    try {
      if (phone.trim() && !name.trim()) throw new Error('Escribe también el nombre del cliente.');
      await create(
        {
          customer: name.trim()
            ? { name: name.trim(), phone: phone.trim() || undefined, customerId }
            : null,
          tag: null,
        },
        sendRound,
      );
    } catch (err) {
      fail(err instanceof Error ? err.message : 'No se pudo crear el pedido.');
    } finally {
      setBusy(false);
    }
  };
  /** Con un pedido cerrado a la vista, tocar un producto empieza otro */
  const pick = (product: CatalogProduct) => {
    if (selected) select(null);
    cart.pick(product);
  };

  const detail = selected && (
    <OrderDetail
      key={`${selected.id}:${advances}`}
      desk={desk}
      order={selected}
      orders={history}
      onBack={() => select(null)}
      onRemoved={async (text) => {
        select(null);
        await done(text);
      }}
    />
  );
  const board = (
    <StageBoard
      desk={desk}
      groups={isDelivery ? deliveryGroups(orders) : counterGroups(orders, history)}
      delivery={isDelivery}
      selectedId={selectedId}
      onSelect={select}
      onDone={done}
      onError={fail}
    />
  );
  const panelOpen = Boolean(selected) || creating;
  const waiting = orders.filter(
    (o) => orderStage(o) !== 'cancelado' && !(orderStage(o) === 'entregado' && isOrderSettled(o)),
  ).length;

  if (isDelivery) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Pedidos a domicilio</h2>
          <button
            type="button"
            onClick={() => {
              select(null);
              setCreating(true);
            }}
            className={BUTTON.primary}
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            Nuevo pedido
          </button>
        </div>
        {message && (
          <Notice kind={message.kind} onClose={() => setMessage(null)}>
            {message.text}
          </Notice>
        )}
        <div className={`grid grid-cols-1 gap-5 ${panelOpen ? 'lg:grid-cols-[minmax(0,1fr)_26rem]' : ''}`}>
          <div className={panelOpen ? 'hidden lg:block' : ''}>{board}</div>
          {creating ? (
            <div>
              <OrderForm
                channel={channel}
                desk={desk}
                orders={history}
                order={null}
                onCancel={() => setCreating(false)}
                onSubmit={(value) => create(value, false)}
              />
            </div>
          ) : (
            detail && <div>{detail}</div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label={`${ORDER_CHANNEL_LABELS[channel]}: pedidos e historial`}
          tabs={[
            ['pedidos', 'Pedidos'],
            ['historial', waiting > 0 ? `Historial (${waiting})` : 'Historial'],
          ]}
          value={tab}
          onChange={setTab}
        />
        <button
          type="button"
          onClick={() => {
            select(null);
            cart.clear();
            setTab('pedidos');
          }}
          className={BUTTON.primary}
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          Nuevo pedido
        </button>
      </div>
      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      <div
        className={`grid grid-cols-1 gap-5 ${
          tab === 'pedidos' || selected ? 'lg:grid-cols-[minmax(0,1fr)_25rem]' : ''
        }`}
      >
        <div className={selected ? 'hidden lg:block' : ''}>
          {tab === 'historial' ? (
            board
          ) : (
            <CounterCatalog
              branchId={desk.branchId}
              channel={channel}
              categories={desk.categories}
              products={desk.products}
              countOf={cart.countOf}
              onPick={pick}
            />
          )}
        </div>
        {detail ? (
          <div>{detail}</div>
        ) : (
          tab === 'pedidos' && (
            <section
              aria-label="Pedido nuevo"
              className="space-y-4 self-start rounded-xl border border-[#DFE5E8] bg-white p-4 lg:sticky lg:top-4"
            >
              <h2 className="text-lg font-bold">Pedido nuevo</h2>
              {cart.lines.length === 0 ? (
                <p className="py-4 text-sm text-[#48606A]">Toca un producto para agregarlo.</p>
              ) : (
                <CartLines cart={cart} />
              )}
              <MemberCard
                branchId={desk.branchId}
                customers={desk.customers}
                linked={{ customerId, phone }}
                onChange={(c) => {
                  setCustomerId(c?.id);
                  if (!c) return;
                  setName(c.name);
                  setPhone(c.phone);
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Cliente (opcional)">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={INPUT}
                  />
                </Field>
                <Field label="Teléfono (opcional)">
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={INPUT}
                  />
                </Field>
              </div>
              <p className="flex justify-between text-xl font-bold tabular-nums">
                <span>Total</span>
                <span>{formatMxn(cart.totalCents)}</span>
              </p>
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={busy || cart.lines.length === 0}
                  onClick={() => void createCounter(true)}
                  className={`${BUTTON.primary} w-full`}
                >
                  Enviar ronda a cocina
                </button>
                <button
                  type="button"
                  disabled={busy || cart.lines.length === 0}
                  onClick={() => void createCounter(false)}
                  className={`${BUTTON.plain} w-full`}
                >
                  Guardar sin enviar
                </button>
              </div>
            </section>
          )
        )}
      </div>
      {cart.options}
    </div>
  );
}
