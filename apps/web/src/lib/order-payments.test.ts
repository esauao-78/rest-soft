import { describe, expect, it } from 'vitest';
import { splitPayments } from './order-payments';

describe('reparto de formas de pago', () => {
  it('el cambio sale del efectivo', () => {
    const res = splitPayments(
      [
        { method: 'tarjeta_debito', amountCents: 10000, reference: ' A1 ' },
        { method: 'efectivo', amountCents: 20000 },
      ],
      25000,
    );
    expect(res).toMatchObject({ blocker: null, changeCents: 5000 });
    expect(res.payments).toEqual([
      expect.objectContaining({ amountAppliedCents: 10000, externalReference: 'A1' }),
      expect.objectContaining({ amountAppliedCents: 15000, tenderedCents: 20000 }),
    ]);
  });

  it('avisa si falta, si sobra en tarjeta o si hay un importe vacío', () => {
    expect(splitPayments([{ method: 'efectivo', amountCents: 100 }], 200).blocker).toContain('Faltan');
    expect(splitPayments([{ method: 'voucher', amountCents: 300 }], 200).blocker).toContain('Sobran');
    expect(splitPayments([{ method: 'efectivo', amountCents: 0 }], 0).blocker).toContain('importe');
  });
});
