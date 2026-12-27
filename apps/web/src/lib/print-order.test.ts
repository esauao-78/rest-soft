import { describe, expect, it } from 'vitest';
import type { PersistedOrder } from '@mesa-norte/contracts';
import { billHtml, kitchenHtml } from './print-order';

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
});
