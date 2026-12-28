import { describe, expect, it } from 'vitest';
import { isOptOut, readIntent, readWhen } from './reservation-text';

// Lunes 28 de diciembre de 2026
const TODAY = '2026-12-28';
const CURRENT = { date: '2026-12-30', time: '20:00', people: 2 };
const when = (text: string) => readWhen(text, TODAY, CURRENT);

describe('Lectura de mensajes sobre reservas', () => {
  it.each([
    ['viernes a las 8 pm', '2027-01-01', '20:00', 2],
    ['mañana a las 9', '2026-12-29', '21:00', 2],
    ['mañana a las 9 de la mañana', '2026-12-29', '09:00', 2],
    ['pasado mañana 14:30, somos 4', '2026-12-30', '14:30', 4],
    ['15 de enero, 20:30, 4 personas', '2027-01-15', '20:30', 4],
    ['el 31/12 a las 7:30 pm', '2026-12-31', '19:30', 2],
    ['el sábado 9 a las 3', '2027-01-09', '15:00', 2],
    ['a las 8 y media', '2026-12-30', '20:30', 2],
    ['somos 6', '2026-12-30', '20:00', 6],
    ['el 5 a mediodía', '2027-01-05', '12:00', 2],
    ['lunes 1:00 pm', '2027-01-04', '13:00', 2],
  ])('«%s»', (text, date, time, people) => {
    expect(when(text)).toEqual({ date, time, people });
  });

  it.each(['no sé todavía', '31 de febrero a las 8', '32/01', 'a las 45'])(
    'no inventa una fecha con «%s»',
    (text) => expect(when(text)).toBeNull(),
  );

  it('solo entiende respuestas cortas cuando se le preguntó por su reserva', () => {
    expect(readIntent('1', true)).toEqual({ action: 'confirmar', clear: true });
    expect(readIntent('3', true)).toEqual({ action: 'cancelar', clear: true });
    expect(readIntent('Cancelar', true)).toEqual({ action: 'cancelar', clear: true });
    for (const text of ['1', '2', '3', 'sí', 'cancelar']) expect(readIntent(text, false)).toBeNull();
  });

  it('distingue la reserva de un pedido y respeta las negaciones', () => {
    expect(readIntent('quiero cancelar mi reserva', false)?.action).toBe('cancelar');
    expect(readIntent('¿puedo cambiar la reservación?', false)?.action).toBe('cambiar');
    expect(readIntent('quiero cancelar mi pedido', true)).toBeNull();
    expect(readIntent('no la canceles, ahí estaremos', true)).toBeNull();
    expect(readIntent('no quiero cancelar', true)).toBeNull();
    expect(readIntent('quiero una hamburguesa', true)).toBeNull();
  });

  it('la baja no se confunde con otros usos de la palabra', () => {
    for (const text of ['BAJA', 'baja por favor', 'Ya no quiero promociones']) {
      expect(isOptOut(text)).toBe(true);
    }
    for (const text of ['baja el volumen', 'planta baja', 'baja california']) {
      expect(isOptOut(text)).toBe(false);
    }
  });
});
