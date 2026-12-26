import type { CSSProperties } from 'react';
import { storeTheme, type StoreDesign } from '@mesa-norte/contracts';
import { STORE_FONT_FAMILY } from './store-fonts';

/** Letra elegida, solo en títulos: el resto conserva la letra más legible */
export const STORE_TITLES =
  '[font-synthesis:none] [&_h1]:[font-family:var(--sf-font)] [&_h2]:[font-family:var(--sf-font)] [&_h3]:[font-family:var(--sf-font)]';

/** Variables CSS que usan la tienda y sus vistas previas */
export function storeThemeStyle(design: StoreDesign | null | undefined): CSSProperties {
  const theme = storeTheme(design);
  return {
    '--sf-primary': theme.primary,
    '--sf-on-primary': theme.onPrimary,
    '--sf-ink': theme.ink,
    '--sf-soft': theme.soft,
    '--sf-accent': theme.accent,
    '--sf-on-accent': theme.onAccent,
    '--sf-font': STORE_FONT_FAMILY[design?.font ?? 'moderna'] ?? 'inherit',
    backgroundColor: theme.background,
  } as CSSProperties;
}
