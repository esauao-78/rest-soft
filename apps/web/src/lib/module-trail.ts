/** Módulos visitados en esta pestaña del navegador, del primero al actual */
const TRAIL_KEY = 'mesa-norte:modulos:v1';
const MAX_TRAIL = 20;

const pathOf = (href: string) => href.split('?')[0]!;

/** Agrega la visita; si el módulo ya estaba, se regresa hasta él para no dar vueltas */
export function visitModule(trail: readonly string[], href: string): string[] {
  const index = trail.findIndex((visited) => pathOf(visited) === pathOf(href));
  return [...(index === -1 ? trail : trail.slice(0, index)), href].slice(-MAX_TRAIL);
}

export function readTrail(): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(TRAIL_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((h): h is string => typeof h === 'string') : [];
  } catch {
    return [];
  }
}

export function saveTrail(trail: readonly string[]): void {
  sessionStorage.setItem(TRAIL_KEY, JSON.stringify(trail));
}

/** Al cerrar sesión: la siguiente persona puede no tener los mismos módulos */
export function clearTrail(): void {
  sessionStorage.removeItem(TRAIL_KEY);
}
