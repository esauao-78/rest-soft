/** Cada equipo tiene su impresora: se guarda en el navegador, no en el servidor */
export interface PrintSettings {
  widthMm: 58 | 80;
  copies: number;
  /** Caja: imprime el ticket al terminar de cobrar */
  autoTicket: boolean;
  /** Monitores de cocina y barra: imprimen cada comanda que llega */
  autoKitchen: boolean;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  widthMm: 80,
  copies: 1,
  autoTicket: false,
  autoKitchen: false,
};

const KEY = 'restia:print:v1';

export function parsePrintSettings(raw: string | null): PrintSettings {
  try {
    const saved = JSON.parse(raw ?? '{}') as Partial<PrintSettings>;
    return {
      widthMm: saved.widthMm === 58 ? 58 : 80,
      copies: Math.min(3, Math.max(1, Math.round(Number(saved.copies)) || 1)),
      autoTicket: saved.autoTicket === true,
      autoKitchen: saved.autoKitchen === true,
    };
  } catch {
    return DEFAULT_PRINT_SETTINGS;
  }
}

export function getPrintSettings(): PrintSettings {
  if (typeof window === 'undefined') return DEFAULT_PRINT_SETTINGS;
  return parsePrintSettings(window.localStorage.getItem(KEY));
}

export function savePrintSettings(settings: PrintSettings): void {
  window.localStorage.setItem(KEY, JSON.stringify(settings));
}
