import type { MetaSignupOffer } from '@mesa-norte/contracts';

interface FacebookSdk {
  init(options: { appId: string; version: string; xfbml: boolean; autoLogAppEvents: boolean }): void;
  login(
    callback: (response: { authResponse?: { code?: string } | null }) => void,
    options: object,
  ): void;
}

declare global {
  interface Window {
    FB?: FacebookSdk;
  }
}

export interface MetaSignupResult {
  code: string;
  wabaId: string;
  phoneNumberId?: string;
  coexistence: boolean;
}

const SDK_URL = 'https://connect.facebook.net/es_LA/sdk.js';
/** Los datos de la cuenta llegan por un mensaje aparte, a veces después del permiso */
const DETAILS_WAIT_MS = 5_000;

let loading: Promise<void> | null = null;

/** Prepara la ventana de Meta. Debe estar lista antes del clic o el navegador la bloquea */
export function loadMetaSdk(offer: MetaSignupOffer): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SDK_URL;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => (window.FB ? resolve() : reject(new Error('sdk')));
    script.onerror = () => {
      script.remove();
      reject(new Error('sdk'));
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading.then(() =>
    window.FB!.init({
      appId: offer.appId,
      version: offer.graphVersion,
      xfbml: false,
      autoLogAppEvents: false,
    }),
  );
}

type Details = Omit<MetaSignupResult, 'code'>;

function isFacebook(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin);
    return (
      protocol === 'https:' && (hostname === 'facebook.com' || hostname.endsWith('.facebook.com'))
    );
  } catch {
    return false;
  }
}

/** Datos de la cuenta elegida en la ventana de Meta; null si el mensaje es de otra cosa */
export function readSignupMessage(origin: string, data: unknown): Details | null {
  if (!isFacebook(origin) || typeof data !== 'string') return null;
  try {
    const message = JSON.parse(data) as {
      type?: string;
      event?: string;
      data?: { waba_id?: string | number; phone_number_id?: string | number };
    };
    if (message.type !== 'WA_EMBEDDED_SIGNUP' || !message.event?.startsWith('FINISH')) return null;
    if (!message.data?.waba_id) return null;
    return {
      wabaId: String(message.data.waba_id),
      ...(message.data.phone_number_id
        ? { phoneNumberId: String(message.data.phone_number_id) }
        : {}),
      coexistence: message.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
    };
  } catch {
    return null;
  }
}

/** Abre la ventana de Meta; null si la persona la cerró sin terminar */
export function openMetaSignup(offer: MetaSignupOffer): Promise<MetaSignupResult | null> {
  return new Promise((resolve, reject) => {
    let code = '';
    let details: Details | null = null;
    let timer: number | undefined;
    const finish = (done: () => void) => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      done();
    };
    const complete = () => {
      const found = details;
      if (code && found) finish(() => resolve({ code, ...found }));
    };
    const onMessage = (event: MessageEvent) => {
      details = readSignupMessage(event.origin, event.data) ?? details;
      complete();
    };
    window.addEventListener('message', onMessage);
    window.FB!.login(
      (response) => {
        code = response.authResponse?.code ?? '';
        if (!code) return finish(() => resolve(null));
        timer = window.setTimeout(
          () =>
            finish(() =>
              reject(new Error('Meta no dijo qué número elegiste. Vuelve a intentarlo.')),
            ),
          DETAILS_WAIT_MS,
        );
        complete();
      },
      {
        config_id: offer.configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: { version: 'v5' },
      },
    );
  });
}
