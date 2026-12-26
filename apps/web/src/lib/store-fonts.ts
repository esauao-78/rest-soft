import { Bebas_Neue, Lora, Nunito, Playfair_Display } from 'next/font/google';
import type { StoreFont } from '@mesa-norte/contracts';

// Sin precarga: el navegador descarga solo la letra que usa cada tienda
const elegante = Playfair_Display({ subsets: ['latin'], display: 'swap', preload: false });
const amigable = Nunito({ subsets: ['latin'], display: 'swap', preload: false });
const urbana = Bebas_Neue({ subsets: ['latin'], display: 'swap', preload: false, weight: '400' });
const clasica = Lora({ subsets: ['latin'], display: 'swap', preload: false });

export const STORE_FONT_FAMILY: Record<StoreFont, string> = {
  moderna: 'inherit',
  elegante: elegante.style.fontFamily,
  amigable: amigable.style.fontFamily,
  urbana: urbana.style.fontFamily,
  clasica: clasica.style.fontFamily,
};
