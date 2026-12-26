import { addDays, addMonths } from '@mesa-norte/contracts';

// ---------- Periodos ----------

export type PeriodKind = 'dia' | 'semana' | 'mes' | 'anio' | 'rango';

export const PERIOD_LABELS: Record<PeriodKind, string> = {
  dia: 'Diario',
  semana: 'Semanal',
  mes: 'Mensual',
  anio: 'Anual',
  rango: 'Entre fechas',
};

export interface Period {
  kind: PeriodKind;
  /** Un día dentro del periodo elegido */
  date: string;
  /** Solo para «Entre fechas» */
  from: string;
  to: string;
}

/** Hoy en la zona horaria del navegador */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** De un día anterior; una cuenta que cruza la medianoche sigue siendo de hoy */
export function isPastDay(iso: string, now = new Date()): boolean {
  const date = new Date(iso);
  return todayIso(date) < todayIso(now) && now.getTime() - date.getTime() > 12 * 3_600_000;
}

export function newPeriod(kind: PeriodKind, date = todayIso()): Period {
  return { kind, date, from: date, to: date };
}

export function periodRange(period: Period): { from: string; to: string } {
  const { kind, date } = period;
  if (kind === 'rango') {
    return period.from <= period.to
      ? { from: period.from, to: period.to }
      : { from: period.to, to: period.from };
  }
  if (kind === 'semana') {
    // Las semanas empiezan en lunes
    const from = addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  if (kind === 'mes') {
    const month = date.slice(0, 7);
    return { from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, -1) };
  }
  if (kind === 'anio') return { from: `${date.slice(0, 4)}-01-01`, to: `${date.slice(0, 4)}-12-31` };
  return { from: date, to: date };
}

export function movePeriod(period: Period, step: 1 | -1): Period {
  const { kind, date } = period;
  const moveMonths = (count: number) => `${addMonths(date.slice(0, 7), count)}-01`;
  if (kind === 'mes') return { ...period, date: moveMonths(step) };
  if (kind === 'anio') return { ...period, date: moveMonths(step * 12) };
  return { ...period, date: addDays(date, step * (kind === 'semana' ? 7 : 1)) };
}

const MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

export function monthLabel(month: string, short = false): string {
  const name = MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
  const text = short ? name.slice(0, 3) : name;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} ${month.slice(0, 4)}`;
}

export function dayLabel(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export function periodLabel(period: Period): string {
  const { from, to } = periodRange(period);
  if (period.kind === 'mes') return monthLabel(from);
  if (period.kind === 'anio') return from.slice(0, 4);
  return from === to ? dayLabel(from) : `${dayLabel(from)} al ${dayLabel(to)}`;
}

export const inRange = (day: string | null, range: { from: string; to: string }) =>
  day !== null && day >= range.from && day <= range.to;

// ---------- Texto e importes ----------

const plain = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function matchesText(query: string, ...fields: Array<string | number | null | undefined>) {
  const wanted = plain(query.trim());
  return !wanted || plain(fields.filter((f) => f != null).join(' ')).includes(wanted);
}

/** Importe escrito a mano; acepta «1,250.50» y negativos. null si no es un número */
export function parseMoney(raw: string): number | null {
  const clean = raw.replace(/[$\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d*)?$|^-?\.\d+$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export const sumBy = <T>(rows: readonly T[], value: (row: T) => number) =>
  rows.reduce((total, row) => total + value(row), 0);

// ---------- Exportar ----------

export type CsvCell = string | number | null | undefined;

/** CSV que abre bien en Excel; un texto que empieza con = + - @ no se ejecuta como fórmula */
export function toCsv(headers: string[], rows: CsvCell[][]): string {
  const cell = (value: CsvCell) => {
    if (typeof value === 'number') return String(value);
    let text = value ?? '';
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `\uFEFF${[headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`;
}

export function downloadCsv(name: string, headers: string[], rows: CsvCell[][]): void {
  const url = URL.createObjectURL(
    new Blob([toCsv(headers, rows)], { type: 'text/csv;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
