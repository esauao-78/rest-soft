/** Lectura de lo que un cliente escribe sobre su reserva. No usa IA */

import { fromWallMs, wallMs } from '../common/local-clock';

const DAY_MS = 86_400_000;
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export const plainText = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9:/.?\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const strip = (text: string) =>
  plainText(text)
    .replace(/[.?]/g, ' ')
    .replace(/\b(por favor|porfa|gracias|muchas|hola|buenas|buenos dias|tardes|noches)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** «BAJA» y frases equivalentes; no se confunde con otros usos de la palabra */
export const isOptOut = (text: string): boolean =>
  /^(baja|dar(me)? de baja|stop|ya no (quiero|me manden) (mas )?(promociones|mensajes|publicidad)|no quiero (recibir )?(mas )?(promociones|mensajes|publicidad))$/.test(
    strip(text),
  );

export const isYes = (text: string): boolean =>
  /^(1|si|si (confirmo|voy|vamos|asistire|asistiremos|cancela(la)?|cambia(la)?|esta bien|ahi (estare|estaremos))|confirm(o|ar|ado|amos|ada)|ok|okay|claro( que si)?|correcto|perfecto|de acuerdo|dale|ahi (estare|estaremos)|asistire|asistiremos)$/.test(
    strip(text),
  );

export const isNo = (text: string): boolean =>
  /^(no|no asi (dejala|esta bien)|dejala( asi)?|mejor no|asi (dejala|esta bien)|olvidalo|ninguna?)$/.test(
    strip(text),
  );

export interface ReservationIntent {
  action: 'confirmar' | 'cambiar' | 'cancelar';
  /** Sin lugar a dudas: no hace falta volver a preguntar */
  clear: boolean;
}

/**
 * Qué pide el cliente. `asked` indica que el mensaje anterior era sobre su reserva; sin eso debe
 * nombrarla, para no confundirla con un pedido.
 */
export function readIntent(text: string, asked: boolean): ReservationIntent | null {
  const plain = strip(text);
  if (asked) {
    if (isYes(text)) return { action: 'confirmar', clear: true };
    if (/^(2|cambiar(la)?|cambio|reagendar(la)?|moverla)$/.test(plain)) {
      return { action: 'cambiar', clear: true };
    }
    if (/^(3|cancelar(la)?|cancela(la)?|cancelen(la)?|cancelo)$/.test(plain)) {
      return { action: 'cancelar', clear: true };
    }
  }
  if (plain.length > 160 || /\b(pedido|orden|comida|cuenta|factura)\b/.test(plain)) return null;
  if (!asked && !/\breserv(a|as|acion|aciones)\b/.test(plain)) return null;
  if (/\bno (la |lo |quiero |voy a |vamos a )?(cancel|cambi|muev|mover)/.test(plain)) return null;
  if (/\bcancel(ar|arla|en|enla|o|a|ala|amos)\b|\bno (podre|podremos|vamos a poder) (ir|asistir|llegar)\b/.test(plain)) {
    return { action: 'cancelar', clear: false };
  }
  if (
    /\b(cambiar|cambiarla|cambien|cambio|mover|moverla|muevan|reagendar|reagendarla|reprogramar|reprogramarla|recorrer|recorrerla|pasar|pasarla)\b/.test(
      plain,
    )
  ) {
    return { action: 'cambiar', clear: false };
  }
  return null;
}

export interface WhenRead {
  date: string;
  time: string;
  people: number;
}

const valid = (year: number, month: number, day: number): string | null => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
};

/**
 * Día, hora y personas de un texto. Lo que no diga se toma de la reserva actual; null si no se
 * entiende ninguna fecha, hora ni cantidad de personas.
 */
export function readWhen(text: string, today: string, current: WhenRead): WhenRead | null {
  let rest = ` ${plainText(text)} `;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const match = pattern.exec(rest);
    if (match) rest = rest.replace(match[0], ' | ');
    return match;
  };
  const plus = (days: number) => fromWallMs(wallMs(today, '12:00') + days * DAY_MS).date;
  const year = Number(today.slice(0, 4));

  const people = take(/\b(?:para |somos |seremos |seriamos )?(\d{1,2}) personas?\b/) ??
    take(/\b(?:somos|seremos|seriamos) (\d{1,2})\b/);

  // La mañana del día se quita antes de buscar «mañana» como fecha
  let half: 'am' | 'pm' | null = null;
  if (take(/\b(?:de|en|por) la manana\b/)) half = 'am';
  else if (take(/\b(?:de|en|por) la (?:tarde|noche)\b/)) half = 'pm';

  let date: string | null = null;
  let badDate = false;
  let match: RegExpExecArray | null;
  if (take(/\bpasado manana\b/)) date = plus(2);
  else if (take(/\bmanana\b/)) date = plus(1);
  else if (take(/\b(?:hoy|esta noche)\b/)) date = today;
  else if ((match = take(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?\b/))) {
    const given = match[3] ? Number(match[3].length === 2 ? `20${match[3]}` : match[3]) : null;
    date = valid(given ?? year, Number(match[2]), Number(match[1]));
    if (date && !given && date < today) date = valid(year + 1, Number(match[2]), Number(match[1]));
    badDate = !date;
  } else if ((match = take(new RegExp(`\\b(\\d{1,2}) (?:de )?(${MONTHS.join('|')})\\b`)))) {
    const month = MONTHS.indexOf(match[2]!) + 1;
    date = valid(year, month, Number(match[1]));
    if (date && date < today) date = valid(year + 1, month, Number(match[1]));
    badDate = !date;
  } else if ((match = take(/\b(?:el|dia) (?:dia )?(\d{1,2})\b(?! ?(?:am|pm|hrs|horas|:))/))) {
    const month = Number(today.slice(5, 7));
    date = valid(year, month, Number(match[1]));
    if (!date || date < today) {
      date = month === 12 ? valid(year + 1, 1, Number(match[1])) : valid(year, month + 1, Number(match[1]));
    }
    badDate = !date;
  }
  // «el viernes 15»: con fecha exacta, el día de la semana solo acompaña
  if ((match = take(new RegExp(`\\b(${WEEKDAYS.join('|')})\\b`))) && !date) {
    const now = new Date(`${today}T12:00:00Z`).getUTCDay();
    const near = take(/\|\s*(\d{1,2})\b(?! ?(?:am|pm|hrs|horas|:|\.\d))/);
    const gap = (WEEKDAYS.indexOf(match[1]!) - now + 7) % 7 || 7;
    date = plus(gap);
    if (near) {
      // Se busca la próxima fecha que sea ese día de la semana y ese número
      date = null;
      for (let days = gap; days < 370 && !date; days += 7) {
        if (Number(plus(days).slice(8)) === Number(near[1])) date = plus(days);
      }
      badDate = !date;
    }
  }
  if (badDate) return null;

  let hour: number | null = null;
  let minute = 0;
  if (take(/\bmedio ?dia\b/)) hour = 12;
  else if (
    (match =
      take(/\b(\d{1,2})[:.](\d{2}) ?(am|pm|a\.? ?m\.?|p\.? ?m\.?)?(?=\W)/) ??
      take(/\b(\d{1,2})() ?(am|pm|a\. ?m\.?|p\. ?m\.?|hrs|horas)(?=\W)/) ??
      take(/\ba las? (\d{1,2})()(?=\W)/) ??
      take(/\blas? (\d{1,2})()(?=\W)/))
  ) {
    hour = Number(match[1]);
    minute = Number(match[2] || 0);
    if (!match[2]) {
      if (/\by media\b/.test(rest)) minute = 30;
      else if (/\by cuarto\b/.test(rest)) minute = 15;
    }
    const mark = match[3]?.[0];
    if (mark === 'a' || mark === 'p') half = mark === 'a' ? 'am' : 'pm';
    if (hour > 23 || minute > 59) return null;
    if (half === 'pm' && hour < 12) hour += 12;
    else if (half === 'am' && hour === 12) hour = 0;
    // «a las 9» se entiende en la misma mitad del día que su reserva
    else if (!half && hour > 0 && hour < 12 && Number(current.time.slice(0, 2)) >= 12) hour += 12;
  }

  if (!date && hour === null && !people) return null;
  return {
    date: date ?? current.date,
    time:
      hour === null
        ? current.time
        : `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    people: people ? Number(people[1]) : current.people,
  };
}
