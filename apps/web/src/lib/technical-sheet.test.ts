import { describe, expect, it } from 'vitest';
import { EMPTY_SHEET, shortQuantity, technicalSheetHtml } from './technical-sheet';

describe('ficha técnica', () => {
  it('escribe cantidades cortas', () => {
    expect(shortQuantity(150, 'g')).toBe('150 g');
    expect(shortQuantity(1500, 'g')).toBe('1.5 kg');
    expect(shortQuantity(2000, 'ml')).toBe('2 L');
    expect(shortQuantity(0.5, 'pza')).toBe('0.5 pza');
  });

  it('multiplica cada columna, numera pasos y no deja pasar HTML', () => {
    const html = technicalSheetHtml({
      productName: 'Pizza <b>',
      category: 'Pizzas',
      businessName: 'Demo',
      imageUrl: null,
      lines: [{ name: 'Queso', quantityBase: 250, unit: 'g' }],
      sheet: { ...EMPTY_SHEET, columns: [1, 10], steps: ['Amasar', 'Hornear'], cookMinutes: 15 },
    });
    expect(html).toContain('<td>250 g</td><td>2.5 kg</td>');
    expect(html).toContain('<li>Amasar</li><li>Hornear</li>');
    expect(html).toContain('15 min');
    expect(html).not.toContain('Pizza <b>');
    expect(html).not.toContain('Presentación');
  });
});
