import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// Next descarga las letras al compilar; en las pruebas basta con su nombre
vi.mock('next/font/google', () => {
  const font = (name: string) => () => ({ className: name, style: { fontFamily: name } });
  return {
    Bebas_Neue: font('Bebas Neue'),
    Inter: font('Inter'),
    Lora: font('Lora'),
    Nunito: font('Nunito'),
    Playfair_Display: font('Playfair Display'),
  };
});

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

if (
  typeof window !== 'undefined' &&
  (!window.localStorage || typeof window.localStorage.getItem !== 'function')
) {
  const mem = createMemoryStorage();
  Object.defineProperty(window, 'localStorage', {
    value: mem,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: mem,
    writable: true,
    configurable: true,
  });
}
