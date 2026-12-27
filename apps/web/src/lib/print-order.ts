import {
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHOD_LABELS,
  calculateOrderDeliveryFeeCents,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderSubtotalCents,
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOrderSettled,
  type PersistedOrder,
} from '@mesa-norte/contracts';

export const esc = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/&#38;/g, '&amp;');
const moment = (iso: string | Date) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
const row = (left: string, right: string, cls = '') =>
  `<div class="r ${cls}"><span>${esc(left)}</span><span>${esc(right)}</span></div>`;
const line = (label: string, value: string | null | undefined) =>
  value ? `<p>${label}: <b>${esc(value)}</b></p>` : '';

const STYLE = `
  @page { size: 80mm auto; margin: 3mm }
  * { box-sizing: border-box; margin: 0 }
  body { width: 72mm; font: 13px/1.35 Arial, sans-serif; color: #000 }
  h1 { font-size: 20px; text-align: center } h2 { font-size: 15px; text-align: center }
  hr { border: 0; border-top: 1px dashed #000; margin: 6px 0 }
  .r { display: flex; justify-content: space-between; gap: 8px } .t { font-size: 17px; font-weight: 700 }
  .i { font-size: 16px; font-weight: 700; margin-top: 5px } .n { padding-left: 14px } .c { text-align: center }
`;

function header(order: PersistedOrder): string {
  return `<h1>${esc(order.folio)}</h1>
    <h2>${ORDER_CHANNEL_LABELS[order.channel]}${order.tableNumber ? ` ${order.tableNumber}` : ''}</h2>
    <p class="c">${moment(order.createdAt)}</p><hr>
    ${line('Cliente', order.customer?.name)}
    ${line('Teléfono', order.customer?.phone)}
    ${line('Dirección', order.customer?.address)}
    ${line('Repartidor', order.delivery?.driverName)}
    ${line('Tiempo estimado', order.delivery?.estimatedMinutes ? `${order.delivery.estimatedMinutes} min` : null)}
    ${line('Comentario', order.delivery?.comment)}
    ${line('Etiqueta', order.tag)}`;
}

const activeItems = (order: PersistedOrder) =>
  order.items.filter((i) => i.elaborationStatus !== 'cancelado');

export function kitchenHtml(order: PersistedOrder): string {
  return `${header(order)}<hr>${activeItems(order)
    .map(
      (i) =>
        `<p class="i">${i.quantity} ${esc(i.name)}</p>${i.note ? `<p class="n">${esc(i.note)}</p>` : ''}`,
    )
    .join('')}`;
}

export function billHtml(order: PersistedOrder, businessName: string): string {
  const totalCents = calculatePersistedOrderTotalCents(order);
  const discountCents = calculatePersistedOrderDiscountCents(order);
  const feeCents = calculateOrderDeliveryFeeCents(order);
  const settled = isOrderSettled(order);
  const plan = settled ? [] : (order.paymentPlan ?? []);
  const change = plan.reduce((sum, p) => sum + p.amountCents, 0) - totalCents;
  return `<h2>${esc(businessName)}</h2>${header(order)}<hr>${activeItems(order)
    .map((i) => row(`${i.quantity} ${i.name}`, formatMxn(i.unitPriceCents * i.quantity)))
    .join('')}<hr>
    ${discountCents + feeCents > 0 ? row('Subtotal', formatMxn(calculatePersistedOrderSubtotalCents(order.items))) : ''}
    ${discountCents > 0 ? row(order.discountReason ?? 'Descuento', `-${formatMxn(discountCents)}`) : ''}
    ${feeCents > 0 ? row('Envío', formatMxn(feeCents)) : ''}
    ${row('Total', formatMxn(totalCents), 't')}
    ${plan.map((p) => row(PAYMENT_METHOD_LABELS[p.method], formatMxn(p.amountCents))).join('')}
    ${plan.length > 0 && change > 0 ? row('Cambio', formatMxn(change)) : ''}
    <hr><p class="c">${settled ? 'Pagado' : 'Por cobrar'} · No es comprobante fiscal</p>`;
}

/** Imprime con el diálogo del navegador sin salir de la pantalla; por omisión, en papel de 80 mm */
export function printHtml(body: string, style = STYLE, title = ''): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.srcdoc = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${style}</style></head><body>${body}</body></html>`;
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return;
    win.onafterprint = () => setTimeout(() => frame.remove(), 500);
    win.focus();
    win.print();
  };
  document.body.appendChild(frame);
}

export const printKitchen = (order: PersistedOrder) => printHtml(kitchenHtml(order));
export const printBill = (order: PersistedOrder, businessName: string) =>
  printHtml(billHtml(order, businessName));
/** La impresora abre el cajón al imprimir si así está configurada */
export const printDrawerSlip = (registerName: string) =>
  printHtml(`<p class="c">Cajón abierto · ${esc(registerName)}<br>${moment(new Date())}</p>`);
