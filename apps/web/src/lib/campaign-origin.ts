import { CAMPAIGN_SALE_DAYS } from '@mesa-norte/contracts';

const KEY = 'restia:campaign:v1';

/** Recuerda con qué enlace de campaña llegó el cliente. Sin almacenamiento solo se pierde el dato */
export function rememberCampaign(code: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Navegación privada o sin espacio
  }
}

export function currentCampaign(): string | undefined {
  try {
    const { code, at } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { code?: unknown; at?: unknown };
    const fresh = Date.now() - Number(at) < CAMPAIGN_SALE_DAYS * 86_400_000;
    return typeof code === 'string' && fresh ? code : undefined;
  } catch {
    return undefined;
  }
}
