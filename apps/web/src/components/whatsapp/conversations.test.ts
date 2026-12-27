import { describe, expect, it } from 'vitest';
import type { ConversationMessage, WhatsAppConversation } from '@mesa-norte/contracts';
import { needsPerson, sortInbox } from './conversations';

const conv = (
  id: string,
  botPaused: boolean,
  senders: ConversationMessage['sender'][],
  updatedAt: string,
) =>
  ({
    id,
    botPaused,
    updatedAt,
    messages: senders.map((sender) => ({ sender })),
  }) as unknown as WhatsAppConversation;

describe('bandeja de WhatsApp', () => {
  it('marca a quien espera a una persona', () => {
    expect(needsPerson(conv('a', true, ['customer', 'bot'], ''))).toBe(true);
    expect(needsPerson(conv('b', true, ['customer', 'human_agent'], ''))).toBe(false);
    expect(needsPerson(conv('c', false, ['customer'], ''))).toBe(false);
  });

  it('pone primero a quien espera y luego lo reciente', () => {
    const list = [
      conv('viejo', false, ['customer', 'bot'], '2026-01-01'),
      conv('nuevo', false, ['customer', 'bot'], '2026-01-03'),
      conv('espera', true, ['customer', 'bot'], '2026-01-02'),
    ];
    expect(sortInbox(list).map((c) => c.id)).toEqual(['espera', 'nuevo', 'viejo']);
  });
});
