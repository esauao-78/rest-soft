'use client';

import { useEffect, useState } from 'react';
import { MessageCircle, Unplug } from 'lucide-react';
import type { MetaSignupOffer, WhatsAppBotConfig } from '@mesa-norte/contracts';
import { Badge, BUTTON, Notice } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { loadMetaSdk, openMetaSignup } from '@/lib/meta-signup';
import { TemplateFields } from './TemplateFields';

const CARD = 'space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5';
const SOON_MS = 10 * 86_400_000;

/** Conexión con la ventana de Meta: el restaurante no copia claves */
export function MetaSignup({
  branchId,
  config,
  offer,
  busy,
  run,
}: {
  branchId: string;
  config: WhatsAppBotConfig;
  offer: MetaSignupOffer | null;
  busy: boolean;
  run: (action: () => Promise<unknown>, done?: string) => Promise<boolean>;
}) {
  const [sdk, setSdk] = useState<'loading' | 'ready' | 'blocked'>('loading');
  const [pin, setPin] = useState<string | null>(null);
  const [canceled, setCanceled] = useState(false);
  const { appId, configId, graphVersion } = offer ?? {};

  useEffect(() => {
    if (!appId || !configId || !graphVersion) return;
    let active = true;
    loadMetaSdk({ appId, configId, graphVersion }).then(
      () => active && setSdk('ready'),
      () => active && setSdk('blocked'),
    );
    return () => {
      active = false;
    };
  }, [appId, configId, graphVersion]);

  const connect = () => {
    if (!offer) return;
    setCanceled(false);
    setPin(null);
    // La ventana se abre en el mismo clic; si se espera algo antes, el navegador la bloquea
    const signup = openMetaSignup(offer);
    void run(async () => {
      const result = await signup;
      if (!result) return setCanceled(true);
      setPin((await apiClient.connectWhatsAppMeta(branchId, result)).pin);
    });
  };

  const connected = Boolean(config.metaViaRestia);
  const active = config.whatsappProvider === 'whatsapp_cloud_api';
  const expires = config.metaTokenExpiresAt ? Date.parse(config.metaTokenExpiresAt) : null;
  const expiring = expires !== null && expires - Date.now() < SOON_MS;

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold">
          {connected ? 'WhatsApp conectado con Meta' : 'Conecta tu WhatsApp Business'}
        </h2>
        {connected && <Badge tone={active ? 'ok' : 'warn'}>{active ? 'Conectado' : 'En pausa'}</Badge>}
      </div>

      {connected ? (
        <>
          <p className="text-sm text-[#48606A]">
            {config.phoneNumber && `Número ${config.phoneNumber}. `}
            {config.metaCoexistence
              ? 'Puedes seguir usándolo en la app de WhatsApp Business. Si contestas desde el celular, el asistente se hace a un lado.'
              : 'Los mensajes de este número se atienden desde Restia.'}
          </p>
          {expiring && (
            <Notice kind="warn">
              {expires <= Date.now()
                ? 'El permiso de Meta venció. '
                : `El permiso de Meta vence el ${new Date(expires).toLocaleDateString('es-MX')}. `}
              Toca Volver a conectar para seguir recibiendo mensajes.
            </Notice>
          )}
        </>
      ) : (
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          <li>Toca Conectar con Meta e inicia sesión con tu cuenta de Facebook.</li>
          <li>Escribe tu número de WhatsApp Business y confírmalo desde tu celular.</li>
          <li>Acepta el permiso para Restia. No tienes que copiar ninguna clave.</li>
        </ol>
      )}

      {pin && (
        <Notice kind="warn">
          Guarda este PIN: <strong>{pin}</strong>. Meta lo pide si algún día mueves tu número a otro
          servicio.
        </Notice>
      )}
      {canceled && <Notice kind="warn">Cerraste la ventana de Meta sin terminar la conexión.</Notice>}
      {offer && sdk === 'blocked' && (
        <Notice kind="warn">
          No se pudo cargar la ventana de Meta. Desactiva el bloqueador de anuncios en esta página y
          vuelve a abrirla.
        </Notice>
      )}

      <div className="flex flex-wrap gap-2.5">
        {offer && (!connected || expiring) && (
          <button
            type="button"
            disabled={busy || sdk !== 'ready'}
            className={BUTTON.primary}
            onClick={connect}
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {connected ? 'Volver a conectar' : 'Conectar con Meta'}
          </button>
        )}
        {connected && !active && (
          <button
            type="button"
            disabled={busy}
            className={BUTTON.dark}
            onClick={() =>
              void run(
                () =>
                  apiClient.updateWhatsAppConfig(branchId, {
                    whatsappProvider: 'whatsapp_cloud_api',
                  }),
                'Restia volvió a usar este número.',
              )
            }
          >
            Usar este número
          </button>
        )}
        {connected && (
          <button
            type="button"
            disabled={busy}
            className={BUTTON.danger}
            onClick={() => {
              if (window.confirm('¿Desconectar este número? Restia dejará de recibir sus mensajes.')) {
                void run(() => apiClient.disconnectWhatsAppMeta(branchId), 'WhatsApp desconectado.');
              }
            }}
          >
            <Unplug className="h-4 w-4" aria-hidden="true" />
            Desconectar
          </button>
        )}
      </div>

      {connected ? (
        <TemplateFields branchId={branchId} config={config} busy={busy} run={run} />
      ) : (
        <p className="text-sm text-[#48606A]">
          Necesitas la app WhatsApp Business, no la de WhatsApp normal. Al conectar se cierran WhatsApp
          Web y los demás dispositivos vinculados. Meta cobra los mensajes que envía Restia; los que
          escribes desde tu celular no tienen costo.
        </p>
      )}
    </section>
  );
}
