'use client';

import { useState, type ReactNode } from 'react';
import {
  Archive,
  ArrowLeft,
  ChefHat,
  Copy,
  CreditCard,
  ExternalLink,
  MessageCircle,
  Pencil,
  Plus,
  ReceiptText,
  Trash2,
  X,
} from 'lucide-react';
import {
  ORDER_CHANNEL_LABELS,
  ORDER_STAGE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  calculateOrderDeliveryFeeCents,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderSubtotalCents,
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOrderSettled,
  isRemovableOrder,
  linkedCustomer,
  orderStage,
  type OrderLineItem,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { orderBalanceCents } from '@/lib/order-payments';
import { printBill, printDrawerSlip, printKitchen } from '@/lib/print-order';
import { BUTTON, Badge, Facts, Field, FormDialog, INPUT, Notice } from '@/components/suite/kit';
import { OpenCashDialog } from '@/components/cash/CashDialogs';
import { AdvanceButton, sendToKitchen } from './AdvanceButton';
import { CancelOrderDialog } from './CancelOrderDialog';
import { OrderForm } from './OrderForm';
import { DiscountDialog, PayDialog } from './PaymentDialogs';
import { ProductPicker, cartItems } from './products';
import { RemoveOrdersDialog } from './RemoveOrdersDialog';
import type { OrderDesk } from './desk';

type Dialog = 'products' | 'plan' | 'charge' | 'discount' | 'cancel' | 'remove' | 'cash' | null;

function IconButton({
  label,
  onClick,
  children,
  danger = false,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-11 w-11 items-center justify-center rounded-lg border border-[#DFE5E8] bg-white hover:bg-[#F6F7F9] ${
        danger ? 'text-[#9B1C1C]' : 'text-[#103D40]'
      }`}
    >
      {children}
    </button>
  );
}

/** Pedido que no es de mesa: datos, productos, cobro y avance */
export function OrderDetail({
  desk,
  order,
  orders,
  onBack,
  onRemoved,
}: {
  desk: OrderDesk;
  order: PersistedOrder;
  orders: PersistedOrder[];
  onBack: () => void;
  /** Ya no existe: quien lo muestra recarga y da el aviso */
  onRemoved: (message: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [removing, setRemoving] = useState<OrderLineItem | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const stage = orderStage(order);
  const canceled = stage === 'cancelado';
  const settled = isOrderSettled(order);
  const totalCents = calculatePersistedOrderTotalCents(order);
  const discountCents = calculatePersistedOrderDiscountCents(order);
  const feeCents = calculateOrderDeliveryFeeCents(order);
  const balanceCents = orderBalanceCents(order, desk.payments, desk.refunds);
  const drafts = order.items.some((i) => i.isDraft && i.elaborationStatus !== 'cancelado');
  const canAdd = !canceled && !settled && stage !== 'enviado' && stage !== 'entregado';
  const lines = order.items.filter((i) => i.elaborationStatus !== 'cancelado');
  const open = !canceled && !settled;
  const member = linkedCustomer(desk.customers, order.customer);
  const paid = desk.payments.filter((p) => p.orderId === order.id);
  const plan = open ? (order.paymentPlan ?? []) : [];
  const planChange = plan.reduce((sum, p) => sum + p.amountCents, 0) - balanceCents;

  const done = async (text: string) => {
    await desk.reload();
    setMessage({ kind: 'ok', text });
  };
  const fail = (text: string) => setMessage({ kind: 'error', text });
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Algo salió mal. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };
  const openDrawer = () => {
    if (!desk.canCharge) return fail('Tu usuario no tiene permiso para abrir el cajón.');
    if (desk.openSessions.length === 0) return setDialog('cash');
    void run(async () => {
      const { registerName } = await apiClient.recordDrawerOpen(desk.branchId);
      printDrawerSlip(registerName);
      setMessage({
        kind: 'ok',
        text: 'Quedó registrado. El cajón se abre al imprimir si está conectado a tu impresora.',
      });
    });
  };

  if (editing) {
    return (
      <OrderForm
        channel={order.channel}
        desk={desk}
        orders={orders}
        order={order}
        onCancel={() => setEditing(false)}
        onSubmit={async ({ tag, ...value }) => {
          const res = await apiClient.updateOrderDetails(desk.branchId, order.id, {
            expectedVersion: order.version,
            ...value,
          });
          if (tag !== (res.order.tag ?? null)) await apiClient.setOrderTag(desk.branchId, order.id, tag);
          setEditing(false);
          await done('Datos guardados.');
        }}
      />
    );
  }

  const trackingUrl =
    order.trackingToken && typeof window !== 'undefined'
      ? `${window.location.origin}/seguimiento?p=${order.trackingToken}`
      : null;
  const digits = (order.customer?.phone ?? '').replace(/\D/g, '');
  const whatsapp =
    trackingUrl && digits.length >= 10
      ? `https://wa.me/${digits.length === 10 ? `52${digits}` : digits}?text=${encodeURIComponent(
          `Hola, ${order.customer?.name}. Sigue tu pedido de ${desk.businessName} aquí: ${trackingUrl}`,
        )}`
      : null;

  return (
    <section
      aria-label={`Pedido ${order.folio}`}
      className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Cerrar pedido"
            className="-ml-2 flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <div>
            <h2 className="text-lg font-bold">{order.folio}</h2>
            <p className="text-sm text-[#48606A]">{ORDER_CHANNEL_LABELS[order.channel]}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <IconButton label="Imprimir comanda" onClick={() => printKitchen(order)}>
            <ChefHat className="h-5 w-5" aria-hidden="true" />
          </IconButton>
          <IconButton
            label="Imprimir control de mesa"
            onClick={() => printBill(order, desk.businessName)}
          >
            <ReceiptText className="h-5 w-5" aria-hidden="true" />
          </IconButton>
          <IconButton label="Abrir cajón de dinero" onClick={openDrawer}>
            <Archive className="h-5 w-5" aria-hidden="true" />
          </IconButton>
          {!canceled && (
            <IconButton label="Editar datos" onClick={() => setEditing(true)}>
              <Pencil className="h-5 w-5" aria-hidden="true" />
            </IconButton>
          )}
          {open && order.paymentStatus === 'pendiente' && (
            <IconButton label="Cancelar pedido" danger onClick={() => setDialog('cancel')}>
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </IconButton>
          )}
          {desk.canRemove && isRemovableOrder(order) && (
            <IconButton label="Eliminar del historial" danger onClick={() => setDialog('remove')}>
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </IconButton>
          )}
        </div>
      </div>

      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}

      <div className="flex flex-wrap gap-2">
        <Badge tone={canceled ? 'error' : stage === 'entregado' ? 'ok' : 'info'}>
          {ORDER_STAGE_LABELS[stage]}
        </Badge>
        {!(canceled && order.paymentStatus === 'pendiente') && (
          <Badge tone={settled ? 'ok' : 'warn'}>{PAYMENT_STATUS_LABELS[order.paymentStatus]}</Badge>
        )}
        {order.tag && <Badge tone="muted">{order.tag}</Badge>}
      </div>

      {(order.customer || order.delivery) && (
        <Facts
          rows={[
            order.customer && ['Cliente', order.customer.name],
            member !== undefined && [
              'Puntos',
              `${member.name} · ${member.pointsBalance}`,
            ],
            Boolean(order.customer?.phone) && ['Teléfono', order.customer!.phone!],
            Boolean(order.customer?.address) && ['Dirección', order.customer!.address!],
            order.channel === 'domicilio' && [
              'Repartidor',
              order.delivery?.driverName ?? 'Sin asignar',
            ],
            order.channel === 'domicilio' && [
              'Tiempo estimado',
              order.delivery?.estimatedMinutes
                ? `${order.delivery.estimatedMinutes} minutos`
                : 'Sin definir',
            ],
            Boolean(order.delivery?.comment) && ['Comentario', order.delivery!.comment],
          ]}
        />
      )}

      {trackingUrl && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="mr-auto font-semibold">Seguimiento del cliente</span>
          <a href={trackingUrl} target="_blank" rel="noreferrer" className={BUTTON.plain}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Ver
          </a>
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard
                .writeText(trackingUrl)
                .then(() => setMessage({ kind: 'ok', text: 'Enlace copiado.' }))
                .catch(() => fail('No se pudo copiar el enlace.'))
            }
            className={BUTTON.plain}
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copiar
          </button>
          {whatsapp && (
            <a href={whatsapp} target="_blank" rel="noreferrer" className={BUTTON.plain}>
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              WhatsApp
            </a>
          )}
        </div>
      )}

      <div className="border-t border-[#DFE5E8] pt-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold">Productos</h3>
          {canAdd && (
            <button
              type="button"
              aria-label="Agregar productos"
              title="Agregar productos"
              onClick={() => setDialog('products')}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#BD400D] text-white hover:bg-[#9F350A]"
            >
              <Plus className="h-6 w-6" aria-hidden="true" />
            </button>
          )}
        </div>
        {lines.length === 0 ? (
          <p className="py-4 text-sm text-[#48606A]">
            {canceled ? 'El pedido se canceló.' : 'Pulsa + para agregar productos.'}
          </p>
        ) : (
          <ul className="divide-y divide-[#DFE5E8]">
            {lines.map((line) => (
              <li key={line.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-6 text-center font-bold tabular-nums">{line.quantity}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{line.name}</span>
                  {line.note && <span className="block text-[#48606A]">{line.note}</span>}
                  {line.isDraft && (
                    <span className="block text-xs text-[#8C4300]">Sin enviar a cocina</span>
                  )}
                </span>
                <span className="tabular-nums">{formatMxn(line.unitPriceCents * line.quantity)}</span>
                {canAdd && (
                  <button
                    type="button"
                    aria-label={`Quitar ${line.name}`}
                    onClick={() => setRemoving(line)}
                    className="-mr-2 flex h-11 w-9 items-center justify-center text-[#9B1C1C]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <dl className="space-y-1 border-t border-[#DFE5E8] pt-3 text-sm tabular-nums">
        {discountCents + feeCents > 0 && (
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{formatMxn(calculatePersistedOrderSubtotalCents(order.items))}</dd>
          </div>
        )}
        {discountCents > 0 && (
          <div className="flex justify-between text-[#0B6640]">
            <dt>{order.discountReason ?? 'Descuento'}</dt>
            <dd>−{formatMxn(discountCents)}</dd>
          </div>
        )}
        {feeCents > 0 && (
          <div className="flex justify-between">
            <dt>Envío</dt>
            <dd>{formatMxn(feeCents)}</dd>
          </div>
        )}
        <div className="flex justify-between text-xl font-bold">
          <dt>Total</dt>
          <dd>{formatMxn(totalCents)}</dd>
        </div>
        {paid.map((p) => (
          <div key={p.id} className="flex justify-between text-[#0B6640]">
            <dt>Pagado con {PAYMENT_METHOD_LABELS[p.method].toLowerCase()}</dt>
            <dd>{formatMxn(p.amountAppliedCents)}</dd>
          </div>
        ))}
        {plan.map((p, i) => (
          <div key={i} className="flex justify-between text-[#48606A]">
            <dt>Paga con {PAYMENT_METHOD_LABELS[p.method].toLowerCase()}</dt>
            <dd>{formatMxn(p.amountCents)}</dd>
          </div>
        ))}
        {plan.length > 0 && planChange > 0 && (
          <div className="flex justify-between text-[#48606A]">
            <dt>Cambio</dt>
            <dd>{formatMxn(planChange)}</dd>
          </div>
        )}
      </dl>

      {open && lines.length > 0 && (
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => setDialog('discount')} className={BUTTON.plain}>
              Descuento o promoción
            </button>
            <button type="button" onClick={() => setDialog('plan')} className={BUTTON.plain}>
              {plan.length > 0 ? 'Cambiar forma de pago' : 'Forma de pago'}
            </button>
          </div>
          {drafts && stage !== 'pendiente' && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await sendToKitchen(desk.branchId, order);
                  await done('Productos nuevos enviados a cocina.');
                })
              }
              className={`${BUTTON.primary} w-full`}
            >
              Enviar ronda a cocina
            </button>
          )}
        </div>
      )}
      {!canceled && !(drafts && stage !== 'pendiente') && (
        <AdvanceButton desk={desk} order={order} onDone={done} onError={fail} />
      )}
      {open && desk.canCharge && lines.length > 0 && (
        <button
          type="button"
          onClick={() => setDialog(desk.openSessions.length > 0 ? 'charge' : 'cash')}
          className={`${BUTTON.dark} w-full`}
        >
          <CreditCard className="h-5 w-5" aria-hidden="true" />
          {desk.openSessions.length > 0
            ? `Cobrar ${formatMxn(balanceCents)}`
            : 'Abrir caja para cobrar'}
        </button>
      )}

      {dialog === 'products' && (
        <ProductPicker
          title={`Agregar a ${order.folio}`}
          branchId={desk.branchId}
          channel={order.channel}
          categories={desk.categories}
          products={desk.products}
          onClose={() => setDialog(null)}
          onConfirm={async (cart) => {
            await apiClient.addOrderRound(desk.branchId, order.id, {
              expectedVersion: order.version,
              items: cartItems(cart),
              sendRound: false,
            });
            await done('Productos agregados. Envíalos a cocina cuando estén completos.');
          }}
        />
      )}
      {(dialog === 'plan' || dialog === 'charge') && (
        <PayDialog
          desk={desk}
          order={order}
          charge={dialog === 'charge'}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog === 'discount' && (
        <DiscountDialog desk={desk} order={order} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog === 'cancel' && (
        <CancelOrderDialog
          branchId={desk.branchId}
          order={order}
          canCancelSent={desk.canCancelSent}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {dialog === 'remove' && (
        <RemoveOrdersDialog
          branchId={desk.branchId}
          orders={[order]}
          onClose={() => setDialog(null)}
          onDone={onRemoved}
        />
      )}
      {dialog === 'cash' && (
        <OpenCashDialog
          branchId={desk.branchId}
          registers={desk.registers}
          openSessions={desk.openSessions}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {removing && (
        <RemoveLineDialog
          line={removing}
          needsPin={!removing.isDraft && !desk.canCancelSent}
          onClose={() => setRemoving(null)}
          onSubmit={async (reason, managerPin) => {
            await apiClient.cancelOrderLine(desk.branchId, order.id, {
              expectedVersion: order.version,
              lineItemId: removing.id,
              reason,
              managerPin,
            });
            await done(`${removing.name} quitado del pedido.`);
          }}
        />
      )}
    </section>
  );
}

function RemoveLineDialog({
  line,
  needsPin,
  onClose,
  onSubmit,
}: {
  line: OrderLineItem;
  needsPin: boolean;
  onClose: () => void;
  onSubmit: (reason: string, pin?: string) => Promise<void>;
}) {
  const [reason, setReason] = useState(line.isDraft ? 'Quitado antes de enviar' : '');
  const [pin, setPin] = useState('');
  return (
    <FormDialog
      danger
      title={`Quitar ${line.quantity} ${line.name}`}
      submitLabel="Quitar"
      dismissLabel="Volver"
      onClose={onClose}
      onSubmit={() => onSubmit(reason.trim(), pin || undefined)}
    >
      {!line.isDraft && <p className="text-sm">Ya se envió a cocina. Se avisará que se canceló.</p>}
      <Field label="Motivo">
        <input
          type="text"
          required
          minLength={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={INPUT}
        />
      </Field>
      {needsPin && (
        <Field label="PIN de gerente">
          <input
            type="password"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className={INPUT}
          />
        </Field>
      )}
    </FormDialog>
  );
}
