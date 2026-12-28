import type { AiKeySource } from './ai-whatsapp';
import type { DemoCoupon } from './index';
import type { StoreDesign, StoreFont, StoreImage } from './store-design';

export type PromoButtonKind =
  | 'pedir'
  | 'reservar'
  | 'whatsapp'
  | 'llamar'
  | 'formulario'
  | 'ninguno';

export const PROMO_BUTTON_LABELS: Record<PromoButtonKind, string> = {
  pedir: 'Pedir en tu tienda en línea',
  reservar: 'Reservar una mesa',
  whatsapp: 'Escribir por WhatsApp',
  llamar: 'Llamar por teléfono',
  formulario: 'Abrir un formulario o encuesta',
  ninguno: 'Sin botón',
};

/** Texto del botón si no se escribe otro */
export const PROMO_BUTTON_TEXT: Record<PromoButtonKind, string> = {
  pedir: 'Pedir ahora',
  reservar: 'Reservar mesa',
  whatsapp: 'Escríbenos por WhatsApp',
  llamar: 'Llamar',
  formulario: 'Contestar',
  ninguno: '',
};

export const PROMO_LIMITS = {
  pages: 50,
  title: 80,
  subtitle: 140,
  body: 800,
  highlights: 5,
  highlight: 100,
  terms: 500,
  buttonText: 30,
  brief: 500,
} as const;

/** Lo que se ve en la página */
export interface PromoContent {
  title: string;
  subtitle: string;
  body: string;
  /** Puntos clave, uno por renglón */
  highlights: string[];
  terms: string;
  /** Foto de la tienda en línea */
  imageId: string | null;
  /** Colores `#RRGGBB` */
  primary: string;
  accent: string;
  background: string;
  font: StoreFont;
  buttonText: string;
  /** YYYY-MM-DD, último día en que vale; vacío = sin fecha */
  endsOn: string;
}

export interface PromoPage extends PromoContent {
  id: string;
  organizationId: string;
  branchId: string;
  /** Parte del enlace; no cambia al editar */
  slug: string;
  buttonKind: PromoButtonKind;
  /** Teléfono de los botones de WhatsApp y llamar */
  phone: string;
  formId: string | null;
  /** Cupón que se muestra; se usa en caja */
  couponCode: string | null;
  published: boolean;
  visits: number;
  clicks: number;
  createdAt: string;
  updatedAt: string;
}

export type SavePromoInput = Partial<
  Omit<
    PromoPage,
    'id' | 'organizationId' | 'branchId' | 'slug' | 'visits' | 'clicks' | 'createdAt' | 'updatedAt'
  >
>;

export interface PromoPagesState {
  /** Día local YYYY-MM-DD */
  today: string;
  pages: PromoPage[];
  photos: StoreImage[];
  /** Diseño publicado de la tienda, para usar sus colores y su logo */
  design: StoreDesign | null;
  coupons: DemoCoupon[];
  forms: Array<{ id: string; title: string }>;
  hasStore: boolean;
  ai: { source: AiKeySource | null; creditsLeft: number; simulated: boolean };
}

export interface PublicPromo extends PromoContent {
  business: string;
  logoId: string | null;
  /** Ya pasó su último día: no se ofrece el cupón */
  ended: boolean;
  coupon: DemoCoupon | null;
  /** A dónde lleva el botón; null = sin botón */
  link: string | null;
}

/** Textos que propone la IA; se revisan antes de guardar */
export type PromoDraft = Pick<
  PromoContent,
  'title' | 'subtitle' | 'body' | 'highlights' | 'terms' | 'buttonText'
>;

export interface PromoTemplate {
  key: string;
  name: string;
  description: string;
  buttonKind: PromoButtonKind;
  content: Omit<PromoContent, 'imageId' | 'endsOn' | 'buttonText'>;
}

export const PROMO_TEMPLATES: readonly PromoTemplate[] = [
  {
    key: 'descuento',
    name: 'Descuento o cupón',
    description: 'Un cupón para enseñar en caja.',
    buttonKind: 'pedir',
    content: {
      title: 'Un descuento para ti',
      subtitle: 'Enseña este cupón en tu próxima visita',
      body: '',
      highlights: [],
      terms: '',
      primary: '#7A1F1F',
      accent: '#C2410C',
      background: '#FFF8F1',
      font: 'urbana',
    },
  },
  {
    key: 'platillo',
    name: 'Platillo nuevo',
    description: 'Presenta algo nuevo de tu carta con una buena foto.',
    buttonKind: 'pedir',
    content: {
      title: 'Nuevo en nuestra carta',
      subtitle: 'Ven a probarlo',
      body: '',
      highlights: [],
      terms: '',
      primary: '#1F4D3A',
      accent: '#B8500B',
      background: '#F7F5EF',
      font: 'elegante',
    },
  },
  {
    key: 'evento',
    name: 'Evento o noche especial',
    description: 'Música en vivo, cata, partido o cena temática.',
    buttonKind: 'reservar',
    content: {
      title: 'Noche especial',
      subtitle: 'Aparta tu mesa',
      body: '',
      highlights: [],
      terms: 'Cupo limitado.',
      primary: '#1B1B2F',
      accent: '#C2410C',
      background: '#F6F6FA',
      font: 'elegante',
    },
  },
  {
    key: 'temporada',
    name: 'Fecha especial',
    description: 'Día de las Madres, Navidad, 14 de febrero y más.',
    buttonKind: 'reservar',
    content: {
      title: 'Celebra con nosotros',
      subtitle: 'Reserva con tiempo para tu familia',
      body: '',
      highlights: [],
      terms: '',
      primary: '#8A1C4A',
      accent: '#B4235A',
      background: '#FFF5F8',
      font: 'clasica',
    },
  },
  {
    key: 'grupos',
    name: 'Eventos y grupos',
    description: 'Recibe solicitudes para fiestas y banquetes.',
    buttonKind: 'whatsapp',
    content: {
      title: 'Haz tu evento con nosotros',
      subtitle: 'Cumpleaños, reuniones y comidas de empresa',
      body: '',
      highlights: [],
      terms: '',
      primary: '#0A4D68',
      accent: '#0B7285',
      background: '#F3F9FB',
      font: 'amigable',
    },
  },
  {
    key: 'blanco',
    name: 'Empezar en blanco',
    description: 'Con los colores de Restia y tus propios textos.',
    buttonKind: 'ninguno',
    content: {
      title: '',
      subtitle: '',
      body: '',
      highlights: [],
      terms: '',
      primary: '#103D40',
      accent: '#BD400D',
      background: '#F6F7F9',
      font: 'moderna',
    },
  },
];
