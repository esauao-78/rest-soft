const formatters = new Map<string, Intl.DateTimeFormat>();

/** Fecha y hora locales de un instante: YYYY-MM-DD y HH:mm */
export function localClock(at: Date, timezone: string): { date: string; time: string } {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timezone, formatter);
  }
  const text = formatter.format(at);
  return { date: text.slice(0, 10), time: text.slice(-5) };
}

/**
 * Fecha y hora locales como número, para restarlas y compararlas entre sí.
 * No es un instante real: solo sirve frente a otro valor de esta función.
 */
export const wallMs = (date: string, time: string): number => Date.parse(`${date}T${time}:00Z`);

export const fromWallMs = (ms: number): { date: string; time: string } => {
  const iso = new Date(ms).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
};
