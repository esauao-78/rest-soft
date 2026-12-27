import type { DeliveryZoneConfig } from './commerce';

export const STORE_CUISINES = [
  'Mexicana',
  'Tacos y antojitos',
  'Mariscos',
  'Sushi y asiática',
  'Hamburguesas',
  'Pizza e italiana',
  'Pollo y alitas',
  'Carnes y parrilla',
  'Desayunos',
  'Café y postres',
  'Saludable',
  'Bebidas',
  'Otra',
] as const;
export type StoreCuisine = (typeof STORE_CUISINES)[number];

/** Horario de un día en hora local, `HH:MM`. Si cierra antes de lo que abre, cierra al día siguiente */
export interface StoreDayHours {
  open: string;
  close: string;
}

/** Siete días, de domingo (0) a sábado (6); null es día cerrado */
export type StoreWeekHours = Array<StoreDayHours | null>;

export interface StoreListing {
  /** Aparece en la app de restaurantes de Restia */
  listed: boolean;
  cuisine: StoreCuisine;
  /** Deja de recibir pedidos a domicilio y para recoger hasta que se reactive */
  paused: boolean;
  /** Sin horario, la tienda recibe pedidos a cualquier hora */
  hours: StoreWeekHours | null;
}

export interface StoreListingSettings extends StoreListing {
  pickupEnabled: boolean;
  deliveryZones: DeliveryZoneConfig[];
}

export interface StoreListingOverview extends StoreListingSettings {
  slug: string;
  brandTitle: string;
  /** Por qué se puede pedir o no; falta si la API es anterior a la web */
  catalog?: StoreCatalogStatus;
}

/** Cuántos productos se pueden pedir en línea y por qué no los demás */
export interface StoreCatalogStatus {
  online: number;
  soldOut: number;
  /** Fuera del menú o que no se venden solos */
  inactive: number;
  /** Ocultos en integraciones externas, por producto o por categoría */
  hidden: number;
}

export const DEFAULT_STORE_LISTING: StoreListing = {
  listed: false,
  cuisine: 'Otra',
  paused: false,
  hours: null,
};

export interface StoreOpenState {
  open: boolean;
  /** «Cierra a las 22:00», «Abre mañana a las 12:00»; vacío si no hay horario */
  message: string;
}

export interface RestaurantCard {
  slug: string;
  name: string;
  city: string;
  cuisine: StoreCuisine;
  tagline: string;
  logoId: string | null;
  heroId: string | null;
  color: string;
  state: StoreOpenState;
  pickup: boolean;
  /** Entrega a domicilio en alguna zona */
  delivers: boolean;
  /** Entrega en el código postal consultado */
  delivery: { feeCents: number; minOrderCents: number; etaMinutes: number } | null;
  /** Platillos que coinciden con la búsqueda */
  matches: string[];
}

export const STORE_DAY_LABELS = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

const DAY = 1440;
const minutes = (time: string): number => {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return h * 60 + m;
};

function localClock(timezone: string, now: Date): { day: number; minute: number } {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(timezone);
  } catch {
    // Una zona horaria mal capturada no debe tirar la lista de todos
    parts = format('America/Mexico_City');
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '0';
  return {
    day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')),
    minute: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

export function storeOpenState(
  listing: Pick<StoreListing, 'paused' | 'hours'> | null | undefined,
  timezone: string,
  now = new Date(),
): StoreOpenState {
  if (listing?.paused) return { open: false, message: 'Por ahora no recibe pedidos' };
  const hours = listing?.hours;
  if (!hours) return { open: true, message: '' };
  const { day, minute } = localClock(timezone, now);
  // -1: el turno de ayer puede seguir abierto después de medianoche
  for (const offset of [-1, 0]) {
    const shift = hours[(day + offset + 7) % 7];
    if (!shift) continue;
    const start = minutes(shift.open) + offset * DAY;
    const length = (minutes(shift.close) - minutes(shift.open) + DAY) % DAY || DAY;
    if (minute >= start && minute < start + length) {
      return {
        open: true,
        message: length === DAY ? 'Abierto las 24 horas' : `Cierra a las ${shift.close}`,
      };
    }
  }
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const index = (day + ahead) % 7;
    const shift = hours[index];
    if (!shift || (ahead === 0 && minutes(shift.open) <= minute)) continue;
    const when =
      ahead === 0 ? 'hoy' : ahead === 1 ? 'mañana' : `el ${STORE_DAY_LABELS[index]!.toLowerCase()}`;
    return { open: false, message: `Abre ${when} a las ${shift.open}` };
  }
  return { open: false, message: 'Cerrado' };
}
