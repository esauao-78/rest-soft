import type { FloorDataSource, FloorState } from '@mesa-norte/contracts';
import { createInitialDemoState } from './demo-seed';

export const DEMO_STORAGE_KEY = 'mesa-norte:floor:demo:v2';

/**
 * Fuente de datos local intercambiable para Fase 01.
 * En Fase 02 se podrá sustituir por un adaptador conectado a /api/v1 sin cambiar la UI.
 */
export class LocalDemoDataSource implements FloorDataSource {
  private readonly storageKey: string;

  constructor(storageKey = DEMO_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  load(): FloorState {
    if (typeof window === 'undefined') {
      return createInitialDemoState();
    }

    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) {
        const seed = createInitialDemoState();
        this.save(seed);
        return seed;
      }

      const parsed = JSON.parse(raw) as Partial<FloorState>;
      if (
        !parsed ||
        parsed.version !== 1 ||
        !Array.isArray(parsed.tables) ||
        !Array.isArray(parsed.areas) ||
        !Array.isArray(parsed.catalog)
      ) {
        const seed = createInitialDemoState();
        this.save(seed);
        return seed;
      }

      const seed = createInitialDemoState();
      return {
        ...seed,
        ...(parsed as FloorState),
        coupons: parsed.coupons ?? seed.coupons,
        promotions: parsed.promotions ?? seed.promotions,
      };
    } catch {
      return createInitialDemoState();
    }
  }

  save(state: FloorState): void {
    if (typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(state));
    } catch {
      // Si el almacenamiento local está lleno o bloqueado, conservamos el estado en memoria.
    }
  }

  reset(): FloorState {
    const seed = createInitialDemoState();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(this.storageKey);
        window.localStorage.setItem(this.storageKey, JSON.stringify(seed));
      } catch {
        // Sin acción si localStorage no está disponible.
      }
    }
    return seed;
  }
}

export const defaultFloorDataSource: FloorDataSource = new LocalDemoDataSource();
