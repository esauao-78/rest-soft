import { describe, expect, it, vi } from 'vitest';
import type { KdsTicket, PersistedOrder, SaleTicketView } from '@mesa-norte/contracts';
import { billHtml, kitchenHtml, stationHtml, ticketHtml } from './print-order';
import { parsePrintSettings } from './print-settings';

const order = {
  folio: 'S-0001',
  channel: 'domicilio',
  tableNumber: null,
  waiterName: 'Caja',
  customer: { name: '<b>Eva</b>', phone: '6691234567', address: 'Calle 1' },
  items: [
    { id: '1', name: 'Taco & salsa', quantity: 2, unitPriceCents: 5000, note: 'sin cebolla', elaborationStatus: 'enviado' },
    { id: '2', name: 'Agua', quantity: 1, unitPriceCents: 2000, note: '', elaborationStatus: 'cancelado' },
  ],
  discountCents: 0,
  deliveryFeeCents: 4000,
  delivery: { driverName: 'Luis', estimatedMinutes: 40, comment: 'Timbre' },
  paymentPlan: [{ method: 'efectivo', amountCents: 20000 }],
  paymentStatus: 'pendiente',
  createdAt: '2026-12-26T18:00:00.000Z',
} as unknown as PersistedOrder;

describe('impresión de pedidos', () => {
  it('la comanda lleva notas y datos de envío, sin precios ni cancelados', () => {
    const html = kitchenHtml(order);
    expect(html).toContain('Taco &amp; salsa');
    expect(html).toContain('sin cebolla');
    expect(html).toContain('Luis');
    expect(html).not.toContain('Agua');
    expect(html).not.toContain('$');
    expect(html).not.toContain('<b>Eva</b>');
  });

  it('el control de mesa lleva envío, total y cambio', () => {
    const html = billHtml(order, 'Mi negocio');
    expect(html).toContain('$140.00');
    expect(html).toContain('$60.00');
  });

  it('el ticket lleva lo recibido, el cambio y la propina', () => {
    const html = ticketHtml({
      organizationName: 'Mi negocio', branchName: 'Centro', folio: 'S-1', channelLabel: 'Mesa',
      tableNumber: 4, waiterName: 'Eva', generatedAt: '2026-12-26T18:00:00.000Z',
      items: [{ name: 'Taco', quantity: 2, unitPriceCents: 5000, lineTotalCents: 10000, note: '' }],
      subtotalCents: 10000, discountCents: 0, deliveryFeeCents: 0, netSalesTotalCents: 10000,
      tipsTotalCents: 1000, changeTotalCents: 9000, refundedCents: 0, balanceDueCents: 0,
      payments: [{ method: 'efectivo', tenderedCents: 20000, amountAppliedCents: 10000 }],
    } as unknown as SaleTicketView);
    for (const text of ['Mesa 4', '$100.00', '$200.00', '$90.00', '$10.00']) expect(html).toContain(text);
  });

  it('invita a facturar solo si el servidor mandó el código', () => {
    vi.stubGlobal('window', { location: { origin: 'https://restia.mx', host: 'restia.mx' } });
    const ticket = {
      organizationName: 'Mi negocio', branchName: 'Centro', folio: 'S-1', channelLabel: 'Mesa',
      waiterName: 'Eva', generatedAt: '2026-12-26T18:00:00.000Z', items: [], payments: [],
    } as unknown as SaleTicketView;
    expect(ticketHtml(ticket)).not.toContain('factura?');
    const html = ticketHtml({ ...ticket, invoiceCode: 'TKT-ABC123-0123456789AB' });
    expect(html).toContain('TKT-ABC123-0123456789AB');
    expect(html).toContain('<svg');
    vi.unstubAllGlobals();
  });

  it('la comanda de estación escapa el texto y no lleva precios', () => {
    const html = stationHtml({
      tableNumber: null, channel: 'mostrador', stationName: 'Barra', orderFolio: 'S-2', roundNumber: 1,
      createdAt: '2026-12-26T18:00:00.000Z', createdBy: 'Eva',
      items: [{ name: 'Agua <b>', quantity: 1, note: 'sin hielo' }],
    } as unknown as KdsTicket);
    expect(html).toContain('sin hielo');
    expect(html).not.toContain('Agua <b>');
    expect(html).not.toContain('$');
  });

  it('una configuración dañada usa los valores normales', () => {
    expect(parsePrintSettings('{')).toMatchObject({ widthMm: 80, copies: 1, autoKitchen: false });
    expect(parsePrintSettings('{"widthMm":58,"copies":9}')).toMatchObject({ widthMm: 58, copies: 3 });
  });
});
