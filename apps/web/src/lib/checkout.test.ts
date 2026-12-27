import { describe, expect, it } from 'vitest';
import type { OrderLineItem } from '@mesa-norte/contracts';
import {
  buildPayments,
  changeCents,
  checkoutBlocker,
  itemsShareCents,
  suggestCashAmounts,
  type CheckoutDraft,
} from './checkout';

const draft = (over: Partial<CheckoutDraft> = {}): CheckoutDraft => ({
  balanceCents: 37000,
  chargeCents: 37000,
  tipCents: 0,
  method: 'efectivo',
  reference: '',
  receivedCents: null,
  split: null,
  tipRowId: null,
  ...over,
});
const item = (id: string, cents: number, over: object = {}) =>
  ({ id, unitPriceCents: cents, quantity: 1, elaborationStatus: 'listo', ...over }) as OrderLineItem;

describe('checkout', () => {
  it('sugiere billetes mayores al importe y sin repetir', () => {
    expect(suggestCashAmounts(37000)).toEqual([40000, 50000, 100000]);
    expect(suggestCashAmounts(50000)).toEqual([60000, 100000]);
    expect(suggestCashAmounts(0)).toEqual([]);
  });

  it('calcula cambio con propina y avisa si falta efectivo', () => {
    const paid = draft({ tipCents: 3000, receivedCents: 50000 });
    expect(changeCents(paid)).toBe(10000);
    expect(checkoutBlocker(paid)).toBeNull();
    expect(checkoutBlocker(draft({ tipCents: 3000, receivedCents: 37000 }))).toContain('30.00');
    expect(buildPayments(draft({ tipCents: 3000 }))[0]?.tenderedCents).toBe(40000);
  });

  it('pide folio de terminal y no manda efectivo recibido con tarjeta', () => {
    expect(checkoutBlocker(draft({ method: 'tarjeta_externa' }))).toContain('folio');
    const ok = draft({ method: 'tarjeta_externa', reference: ' CLIP-1 ', receivedCents: 1 });
    expect(checkoutBlocker(ok)).toBeNull();
    expect(buildPayments(ok)[0]).toMatchObject({
      externalReference: 'CLIP-1',
      tenderedCents: undefined,
    });
  });

  it('débito y crédito no exigen folio', () => {
    expect(checkoutBlocker(draft({ method: 'tarjeta_debito' }))).toBeNull();
  });

  it('el pago mixto debe cuadrar y la propina va en un solo método', () => {
    const rows = (card: number) => [
      { id: 'a', method: 'efectivo' as const, amountCents: 20000, reference: '' },
      { id: 'b', method: 'tarjeta_externa' as const, amountCents: card, reference: 'CLIP-1' },
    ];
    expect(checkoutBlocker(draft({ split: rows(10000) }))).toContain('Faltan');
    expect(checkoutBlocker(draft({ split: rows(20000) }))).toContain('Sobran');
    const ok = draft({ split: rows(17000), tipCents: 500, tipRowId: 'b' });
    expect(checkoutBlocker(ok)).toBeNull();
    expect(buildPayments(ok).map((p) => p.tipCents)).toEqual([0, 500]);
  });

  it('reparte el descuento al cobrar solo algunos platillos', () => {
    const items = [item('a', 10000), item('b', 30000), item('c', 9000, { elaborationStatus: 'cancelado' })];
    expect(itemsShareCents(items, ['a'], 36000, 36000)).toBe(9000);
    expect(itemsShareCents(items, ['a', 'b'], 36000, 20000)).toBe(20000);
  });

  it('sin saldo cierra sin pagos', () => {
    const free = draft({ balanceCents: 0, chargeCents: 0 });
    expect(checkoutBlocker(free)).toBeNull();
    expect(buildPayments(free)).toEqual([]);
  });
});
