import QRCode from 'qrcode';
import {
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHOD_LABELS,
  calculateOrderDeliveryFeeCents,
  calculatePersistedOrderDiscountCents,
  calculatePersistedOrderSubtotalCents,
  calculatePersistedOrderTotalCents,
  formatMxn,
  isOrderSettled,
  type KdsTicket,
  type PersistedOrder,
  type SaleTicketView,
} from '@mesa-norte/contracts';
import { getPrintSettings } from './print-settings';

export const esc = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/&#38;/g, '&amp;');
const moment = (iso: string | Date) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
const row = (left: string, right: string, cls = '') =>
  `<div class="r ${cls}"><span>${esc(left)}</span><span>${esc(right)}</span></div>`;
const line = (label: string, value: string | null | undefined) =>
  value ? `<p>${label}: <b>${esc(value)}</b></p>` : '';

const receiptStyle = (widthMm: number) => `
  @page { size: ${widthMm}mm auto; margin: 3mm }
  * { box-sizing: border-box; margin: 0 }
  body { width: ${widthMm - 8}mm; font: 13px/1.35 Arial, sans-serif; color: #000 }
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

/** QR y código para que el cliente facture desde su teléfono */
function invoiceInvitation(code: string): string {
  const url = `${window.location.origin}/facturar?ticket=${encodeURIComponent(code)}`;
  const { data, size } = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules;
  let path = '';
  data.forEach((dark, i) => {
    if (dark) path += `M${i % size} ${Math.floor(i / size)}h1v1h-1z`;
  });
  return `<p class="c"><b>¿Necesitas factura?</b></p>
    <svg viewBox="-2 -2 ${size + 4} ${size + 4}" shape-rendering="crispEdges" style="display:block;width:32mm;margin:2mm auto"><path d="${path}"/></svg>
    <p class="c">Código: <b>${esc(code)}</b></p><p class="c">${esc(window.location.host)}/facturar</p>`;
}

/** Ticket de una venta con lo pagado, el cambio y la propina */
export function ticketHtml(ticket: SaleTicketView): string {
  return `<h2>${esc(ticket.organizationName)}</h2><p class="c">${esc(ticket.branchName)}</p>
    <h1>${esc(ticket.folio)}</h1>
    <p class="c">${esc(ticket.channelLabel)}${ticket.tableNumber ? ` ${ticket.tableNumber}` : ''} · ${moment(ticket.generatedAt)}</p>
    <p class="c">Atendió ${esc(ticket.waiterName)}</p><hr>
    ${ticket.items.map((i) => row(`${i.quantity} ${i.name}`, formatMxn(i.lineTotalCents))).join('')}<hr>
    ${ticket.discountCents + ticket.deliveryFeeCents > 0 ? row('Subtotal', formatMxn(ticket.subtotalCents)) : ''}
    ${ticket.discountCents > 0 ? row('Descuento', `-${formatMxn(ticket.discountCents)}`) : ''}
    ${ticket.deliveryFeeCents > 0 ? row('Envío', formatMxn(ticket.deliveryFeeCents)) : ''}
    ${row('Total', formatMxn(ticket.netSalesTotalCents), 't')}
    ${ticket.payments
      .map((p) =>
        row(
          PAYMENT_METHOD_LABELS[p.method],
          formatMxn(p.method === 'efectivo' && p.tenderedCents > 0 ? p.tenderedCents : p.amountAppliedCents),
        ),
      )
      .join('')}
    ${ticket.tipsTotalCents > 0 ? row('Propina', formatMxn(ticket.tipsTotalCents)) : ''}
    ${ticket.changeTotalCents > 0 ? row('Cambio', formatMxn(ticket.changeTotalCents)) : ''}
    ${ticket.refundedCents > 0 ? row('Reembolsado', `-${formatMxn(ticket.refundedCents)}`) : ''}
    ${ticket.balanceDueCents > 0 ? row('Por cobrar', formatMxn(ticket.balanceDueCents), 't') : ''}
    <hr><p class="c">¡Gracias por tu visita!</p>
    ${ticket.invoiceCode ? invoiceInvitation(ticket.invoiceCode) : ''}
    <p class="c">No es comprobante fiscal</p>`;
}

/** Comanda de una estación: solo lo que se prepara ahí */
export function stationHtml(ticket: KdsTicket): string {
  return `<h1>${ticket.tableNumber ? `Mesa ${ticket.tableNumber}` : ORDER_CHANNEL_LABELS[ticket.channel]}</h1>
    <h2>${esc(ticket.stationName)}</h2>
    <p class="c">${esc(ticket.orderFolio)} · Ronda ${ticket.roundNumber} · ${moment(ticket.createdAt)}</p>
    ${line('Pidió', ticket.createdBy)}<hr>${ticket.items
      .map(
        (i) =>
          `<p class="i">${i.quantity} ${esc(i.name)}</p>${i.combo ? `<p class="n">${esc(i.combo)}</p>` : ''}${i.note ? `<p class="n">${esc(i.note)}</p>` : ''}`,
      )
      .join('')}`;
}

/** Imprime en la impresora de tickets con el ancho y las copias de este equipo */
export function printReceipt(body: string): void {
  const { widthMm, copies } = getPrintSettings();
  printHtml(
    Array.from({ length: copies }, () => `<section>${body}</section>`).join(''),
    `${receiptStyle(widthMm)} section + section { break-before: page }`,
  );
}

/** Imprime con el diálogo del navegador sin salir de la pantalla */
export function printHtml(body: string, style: string, title = ''): void {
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

export const printKitchen = (order: PersistedOrder) => printReceipt(kitchenHtml(order));
export const printBill = (order: PersistedOrder, businessName: string) =>
  printReceipt(billHtml(order, businessName));
export const printTicket = (ticket: SaleTicketView) => printReceipt(ticketHtml(ticket));
/** La impresora abre el cajón al imprimir si así está configurada */
export const printDrawerSlip = (registerName: string) =>
  printReceipt(`<p class="c">Cajón abierto · ${esc(registerName)}<br>${moment(new Date())}</p>`);
