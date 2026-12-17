import type { OutboxEvent } from '@mesa-norte/contracts';

export interface DispatchOutcome {
  delivered: number;
  deduplicated: number;
  failed: number;
  deadLetterIds: string[];
}

/**
 * Despachador de eventos Outbox para procesos asíncronos (KDS, notificaciones, integraciones).
 * Garantiza deduplicación por ID de evento, reintentos acotados y cola de fallos (DLQ)
 * respetando el aislamiento por empresa y sucursal.
 */
export class OutboxDispatcher {
  private readonly deliveredIds = new Set<string>();
  private readonly deadLetters: OutboxEvent[] = [];

  constructor(private readonly maxAttempts = 3) {}

  async processBatch(
    events: OutboxEvent[],
    deliver: (event: OutboxEvent) => Promise<void>,
  ): Promise<DispatchOutcome> {
    let delivered = 0;
    let deduplicated = 0;
    let failed = 0;
    const deadLetterIds: string[] = [];

    for (const event of events) {
      if (this.deliveredIds.has(event.id) || event.status === 'delivered') {
        deduplicated += 1;
        continue;
      }

      let success = false;
      while (event.attempts < this.maxAttempts && !success) {
        event.attempts += 1;
        try {
          await deliver(event);
          event.status = 'delivered';
          event.deliveredAt = new Date().toISOString();
          this.deliveredIds.add(event.id);
          delivered += 1;
          success = true;
        } catch {
          if (event.attempts >= this.maxAttempts) {
            event.status = 'failed';
            this.deadLetters.push(event);
            deadLetterIds.push(event.id);
            failed += 1;
          }
        }
      }
    }

    return { delivered, deduplicated, failed, deadLetterIds };
  }

  getDeadLetters(): readonly OutboxEvent[] {
    return this.deadLetters;
  }
}
