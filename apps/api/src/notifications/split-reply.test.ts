import { expect, it } from 'vitest';
import { splitReply } from './split-reply';

const sentence = 'Este rollo lleva camarón empanizado, aguacate y queso crema.';

it('deja completo un mensaje corto', () => {
  expect(splitReply('  Hola, ¿qué te preparo?  ')).toEqual(['Hola, ¿qué te preparo?']);
});

it('divide un mensaje largo en tres partes como máximo sin perder texto', () => {
  const text = Array.from({ length: 24 }, () => sentence).join(' ');
  const parts = splitReply(text);
  expect(parts).toHaveLength(3);
  expect(parts.join(' ')).toBe(text);
  expect(parts.every((p) => p.endsWith('.'))).toBe(true);
});

it('no parte la lista del pedido ni las direcciones', () => {
  const list = `Tu pedido:\n${'• 1× Rollo California: $150.00\n'.repeat(4)}Total: $600.00`;
  const text = `${sentence} ${sentence}\n\n${list}\n\nResponde «Confirmo» para enviarlo a cocina.`;
  const parts = splitReply(text);
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.some((p) => p.includes(list))).toBe(true);

  const address = `${sentence} ${sentence} ${sentence} Estamos en Av. Juárez 10 y Blvd. Camarón. ${sentence}`;
  expect(splitReply(address).some((p) => /(Av|Blvd)\.$/.test(p))).toBe(false);
});
