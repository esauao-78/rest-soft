import { addMonths } from '@mesa-norte/contracts';
import { todayIso } from '@/lib/suite';

export const currentMonth = () => todayIso().slice(0, 7);

export function monthLabel(month: string, length: 'long' | 'short' = 'long'): string {
  return new Date(`${month}-15T12:00:00`).toLocaleDateString('es-MX', {
    month: length,
    year: 'numeric',
  });
}

/** Los últimos dos años, del más reciente al más antiguo */
export function recentMonths(): Array<readonly [string, string]> {
  const now = currentMonth();
  return Array.from({ length: 24 }, (_, i) => {
    const month = addMonths(now, -i);
    return [month, monthLabel(month, 'short')] as const;
  });
}
