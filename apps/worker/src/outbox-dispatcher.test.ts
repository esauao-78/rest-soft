import { describe, expect, it } from 'vitest';
import type { OutboxEvent } from '@mesa-norte/contracts';
import { OutboxDispatcher } from './outbox-dispatcher';

describe('apps/worker · OutboxDispatcher', () => {
  it('entrega eventos una sola vez (deduplicación) y manda a cola de fallos tras agotar reintentos', async () => {
    const dispatcher = new OutboxDispatcher(2);
    const ev1: OutboxEvent = {
      id: 'evt-1',
      organizationId: 'org-brisa',
      branchId: 'branch-brisa-centro',
      eventType: 'kds.ticket_created',
      payload: { ticketId: 'tkt-1' },
      status: 'pending',
      attempts: 0,
      createdAt: new Date().toISOString(),
      deliveredAt: null,
    };
    const ev2: OutboxEvent = {
      ...ev1,
      id: 'evt-fail',
    };

    const delivered: string[] = [];
    const first = await dispatcher.processBatch([ev1, ev2], async (ev) => {
      if (ev.id === 'evt-fail') throw new Error('Redis timeout simulado');
      delivered.push(ev.id);
    });

    expect(first.delivered).toBe(1);
    expect(first.failed).toBe(1);
    expect(first.deadLetterIds).toEqual(['evt-fail']);

    // Reprocesar ev1 no lo entrega de nuevo
    const second = await dispatcher.processBatch([ev1], async (ev) => {
      delivered.push(ev.id);
    });
    expect(second.deduplicated).toBe(1);
    expect(delivered).toEqual(['evt-1']);
  });
});
