import { describe, expect, it } from 'vitest';
import { isPastDay, movePeriod, newPeriod, parseMoney, periodRange, toCsv, matchesText } from './suite';

describe('periodos', () => {
  it('calcula semana de lunes a domingo, mes y año', () => {
    expect(periodRange(newPeriod('semana', '2026-12-27'))).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    expect(periodRange(newPeriod('mes', '2028-02-10'))).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange(newPeriod('anio', '2026-05-10'))).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
  it('avanza de mes sin saltarse los cortos y ordena un rango al revés', () => {
    expect(movePeriod(newPeriod('mes', '2026-01-31'), 1).date).toBe('2026-02-01');
    expect(periodRange({ kind: 'rango', date: '', from: '2026-03-09', to: '2026-03-01' })).toEqual({
      from: '2026-03-01',
      to: '2026-03-09',
    });
  });
});

describe('importes, búsqueda y CSV', () => {
  it('lee importes escritos a mano', () => {
    expect(parseMoney('$1,250.50')).toBe(125_050);
    expect(parseMoney('12,5')).toBe(1250);
    expect(parseMoney('-30')).toBe(-3000);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('doce')).toBeNull();
  });
  it('busca sin acentos', () => {
    expect(matchesText('jose', 'José Pérez', null)).toBe(true);
    expect(matchesText('ana', 'José')).toBe(false);
  });
  it('neutraliza fórmulas y respeta comas', () => {
    expect(toCsv(['a', 'b'], [['=1+1', -5], ['x, "y"', null]])).toBe(
      '\uFEFFa,b\r\n\'=1+1,-5\r\n"x, ""y""",',
    );
  });

  it('un pedido pasa a d�as anteriores al siguiente d�a, no al cruzar la medianoche', () => {
    const at = (day: number, hour: number) => new Date(2026, 11, day, hour);
    expect(isPastDay(at(25, 23).toISOString(), at(26, 1))).toBe(false);
    expect(isPastDay(at(25, 20).toISOString(), at(26, 10))).toBe(true);
    expect(isPastDay(at(26, 1).toISOString(), at(26, 23))).toBe(false);
  });
});
