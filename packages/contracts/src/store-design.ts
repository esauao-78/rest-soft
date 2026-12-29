import type { AiKeySource } from './ai-whatsapp';
import type { StoreContact } from './commerce';

export const STORE_FONTS = ['moderna', 'elegante', 'amigable', 'urbana', 'clasica'] as const;
export type StoreFont = (typeof STORE_FONTS)[number];

export const STORE_FONT_LABELS: Record<StoreFont, string> = {
  moderna: 'Moderna',
  elegante: 'Elegante',
  amigable: 'Amigable',
  urbana: 'Urbana',
  clasica: 'Clásica',
};

/** Aspecto de la tienda en línea; nunca incluye precios, menú ni cobros */
export interface StoreDesign {
  name: string;
  /** Colores `#RRGGBB` */
  primary: string;
  accent: string;
  background: string;
  font: StoreFont;
  logoId: string | null;
  /** Foto de portada */
  heroId: string | null;
  tagline: string;
  description: string;
}

export const STORE_DESIGN_LIMITS = {
  name: 40,
  tagline: 80,
  description: 240,
  photos: 12,
  /** Fotos que se envían a la IA */
  aiPhotos: 5,
  imageBytes: 1_500_000,
  brief: 400,
} as const;

export type StoreImageKind = 'logo' | 'foto';

export interface StoreImage {
  id: string;
  kind: StoreImageKind;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  createdAt: string;
}

export interface StoreDesignOverview {
  slug: string;
  images: StoreImage[];
  proposals: StoreDesign[];
  published: StoreDesign | null;
  /** Hay un diseño anterior al que se puede regresar */
  canRestore: boolean;
  /** Falta si la API es anterior a la web */
  contact?: StoreContact;
  /** El cliente ya puede facturar su ticket en Restia */
  selfInvoice?: boolean;
  ai: {
    source: AiKeySource | null;
    creditsLeft: number;
    /** Propuestas de ejemplo: solo en desarrollo local */
    simulated: boolean;
  };
}

export const DEFAULT_STORE_DESIGN: StoreDesign = {
  name: 'Diseño Restia',
  primary: '#103D40',
  accent: '#BD400D',
  background: '#F6F7F9',
  font: 'moderna',
  logoId: null,
  heroId: null,
  tagline: '',
  description: '',
};

export const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre dos colores: de 1 a 21 */
export function colorContrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

const mix = (from: string, to: string, amount: number): string => {
  const [a, b] = [toRgb(from), toRgb(to)];
  return toHex(a.map((c, i) => c + (b[i]! - c) * amount) as Rgb);
};

/** Acerca el color a `target` solo lo necesario para que se lea */
function shiftUntil(color: string, target: string, ok: (candidate: string) => boolean): string {
  for (let step = 0; step < 20; step += 1) {
    const candidate = mix(color, target, step / 20);
    if (ok(candidate)) return candidate;
  }
  return target;
}

const MIN_CONTRAST = 4.5;
const textOn = (color: string) =>
  colorContrast('#FFFFFF', color) >= MIN_CONTRAST ? '#FFFFFF' : '#000000';

export interface StoreTheme {
  primary: string;
  onPrimary: string;
  /** Color principal como texto sobre blanco */
  ink: string;
  /** Tinte claro del color principal */
  soft: string;
  accent: string;
  onAccent: string;
  background: string;
}

/** Colores finales: los textos siempre se leen, sin importar qué colores se elijan */
export function storeTheme(design: StoreDesign | null | undefined): StoreTheme {
  const colors = design ?? DEFAULT_STORE_DESIGN;
  const pick = (key: 'primary' | 'accent' | 'background') =>
    isHexColor(colors[key]) ? colors[key].toUpperCase() : DEFAULT_STORE_DESIGN[key];
  const primary = pick('primary');
  const accent = pick('accent');
  const soft = mix(primary, '#FFFFFF', 0.92);
  return {
    primary,
    onPrimary: textOn(primary),
    ink: shiftUntil(primary, '#000000', (c) => colorContrast(c, soft) >= MIN_CONTRAST),
    soft,
    accent,
    onAccent: textOn(accent),
    background: shiftUntil(
      pick('background'),
      '#FFFFFF',
      (c) => colorContrast('#48606A', c) >= MIN_CONTRAST,
    ),
  };
}
