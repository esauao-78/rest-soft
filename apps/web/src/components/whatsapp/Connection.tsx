'use client';

import { useEffect, useState } from 'react';
import { QrCode, Unplug } from 'lucide-react';
import type {
  MetaSignupOffer,
  WhatsAppBotConfig,
  WhatsAppProviderKind,
  WhatsAppReceptionSetup,
} from '@mesa-norte/contracts';
import { Badge, BUTTON, Field, INPUT, Notice, Tabs } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { CopyRow } from './CopyRow';
import { MetaSignup } from './MetaSignup';

type Run = (action: () => Promise<unknown>, done?: string) => Promise<boolean>;

const CARD = 'space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5';

export function Connection({
  branchId,
  config,
  reception,
  metaSignup,
  busy,
  run,
}: {
  branchId: string;
  config: WhatsAppBotConfig;
  reception: WhatsAppReceptionSetup | null;
  metaSignup: MetaSignupOffer | null;
  busy: boolean;
  run: Run;
}) {
  const [mode, setMode] = useState<WhatsAppProviderKind>(config.whatsappProvider);
  return (
    <div className="space-y-4">
      <Tabs
        small
        label="Forma de conectar"
        value={mode}
        onChange={setMode}
        tabs={[
          ['evolution_api', 'Código QR'],
          ['whatsapp_cloud_api', 'API oficial de Meta'],
        ]}
      />
      {mode === 'evolution_api' ? (
        <QrConnection branchId={branchId} config={config} busy={busy} run={run} />
      ) : (
        <>
          {reception && (metaSignup || config.metaViaRestia) && (
            <MetaSignup
              branchId={branchId}
              config={config}
              offer={metaSignup}
              busy={busy}
              run={run}
            />
          )}
          {!config.metaViaRestia &&
            (metaSignup && reception ? (
              <details className="space-y-4">
                <summary className="cursor-pointer text-sm font-semibold">
                  Conectar con las claves de mi propia app de Meta
                </summary>
                <MetaConnection
                  branchId={branchId}
                  config={config}
                  reception={reception}
                  busy={busy}
                  run={run}
                />
              </details>
            ) : (
              <MetaConnection
                branchId={branchId}
                config={config}
                reception={reception}
                busy={busy}
                run={run}
              />
            ))}
        </>
      )}
    </div>
  );
}

function QrConnection({
  branchId,
  config,
  busy,
  run,
}: {
  branchId: string;
  config: WhatsAppBotConfig;
  busy: boolean;
  run: Run;
}) {
  const qr = config.qrSession;
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!qr?.expiresAt || qr.status !== 'qr_ready') return setSeconds(0);
    const update = () =>
      setSeconds(Math.max(0, Math.ceil((Date.parse(qr.expiresAt!) - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [qr?.expiresAt, qr?.status]);

  if (qr?.status === 'connected') {
    return (
      <section className={CARD}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold">Celular vinculado</h2>
          <Badge tone="ok">Conectado</Badge>
        </div>
        <p className="text-sm text-[#48606A]">
          {qr.connectedPhone ? `Número ${qr.connectedPhone}` : 'Tu WhatsApp'}
          {qr.connectedAt && `, desde el ${new Date(qr.connectedAt).toLocaleString('es-MX')}`}
        </p>
        {!qr.receivesMessages && (
          <Notice kind="warn">
            El celular está vinculado, pero Evolution API todavía no entrega los mensajes a Restia.
            Se vuelve a intentar solo cada minuto con esta pantalla abierta.
          </Notice>
        )}
        <button
          type="button"
          disabled={busy}
          className={BUTTON.danger}
          onClick={() =>
            void run(() => apiClient.disconnectWhatsAppQr(branchId), 'WhatsApp desvinculado.')
          }
        >
          <Unplug className="h-4 w-4" aria-hidden="true" />
          Desvincular
        </button>
      </section>
    );
  }

  const showQr = qr?.status === 'qr_ready' && qr.qrImageBase64 && seconds > 0;
  return (
    <section className={`${CARD} grid gap-5 md:grid-cols-[16rem_minmax(0,1fr)] md:space-y-0`}>
      <div className="flex flex-col items-center gap-3">
        {showQr ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qr.qrImageBase64!}
            alt="Código QR para vincular WhatsApp"
            className="h-56 w-56 rounded-xl border border-[#DFE5E8] bg-white p-2"
          />
        ) : (
          <div className="flex h-56 w-56 items-center justify-center rounded-xl bg-[#F6F7F9]">
            <QrCode className="h-14 w-14 text-[#48606A]/50" aria-hidden="true" />
          </div>
        )}
        {showQr && (
          <p className="text-center text-sm text-[#48606A]">
            Vence en {seconds} segundos.
            {qr.pairingCode && (
              <>
                {' '}
                Código alternativo: <strong>{qr.pairingCode}</strong>
              </>
            )}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          className={BUTTON.primary}
          onClick={() => void run(() => apiClient.generateWhatsAppQr(branchId))}
        >
          {qr?.status === 'qr_ready' ? 'Generar otro código' : 'Generar código QR'}
        </button>
      </div>
      <div className="space-y-3 text-sm">
        <h2 className="text-base font-bold">Vincula el celular del restaurante</h2>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Abre WhatsApp en ese celular.</li>
          <li>Entra a Dispositivos vinculados y toca Vincular un dispositivo.</li>
          <li>Apunta la cámara al código QR.</li>
        </ol>
        <p className="text-[#48606A]">
          Funciona con un servidor Evolution API configurado en Restia. No es un servicio oficial de
          WhatsApp: usa un número del negocio, porque WhatsApp puede suspender números que envían
          mensajes masivos.
        </p>
      </div>
    </section>
  );
}

function MetaConnection({
  branchId,
  config,
  reception,
  busy,
  run,
}: {
  branchId: string;
  config: WhatsAppBotConfig;
  reception: WhatsAppReceptionSetup | null;
  busy: boolean;
  run: Run;
}) {
  const [form, setForm] = useState({
    token: '',
    appSecret: '',
    phoneId: config.metaPhoneNumberId ?? '',
    businessId: config.metaBusinessId ?? '',
    template: config.metaTemplateName ?? '',
    language: config.metaTemplateLanguage ?? 'es_MX',
  });
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
  const ready = Boolean(
    config.metaTokenConfigured &&
      config.metaAppSecretConfigured &&
      config.metaPhoneNumberId &&
      config.metaBusinessId,
  );
  const saved = 'Guardado. Escribe solo si quieres cambiarlo';

  if (!reception) {
    return <Notice kind="warn">Solo el dueño o el gerente puede configurar la API de Meta.</Notice>;
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <form
        className={CARD}
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () =>
              apiClient.updateWhatsAppConfig(branchId, {
                whatsappProvider: 'whatsapp_cloud_api',
                rawSecret: form.token.trim() || undefined,
                metaAppSecret: form.appSecret.trim() || undefined,
                metaPhoneNumberId: form.phoneId.trim(),
                metaBusinessId: form.businessId.trim(),
                metaTemplateName: form.template.trim(),
                metaTemplateLanguage: form.language.trim(),
              }),
            'Datos de Meta guardados.',
          ).then((ok) => {
            if (ok) setForm((prev) => ({ ...prev, token: '', appSecret: '' }));
          });
        }}
      >
        <h2 className="text-base font-bold">1. Datos de tu app de Meta</h2>
        <Field label="Identificador del número (Phone number ID)">
          <input
            className={INPUT}
            inputMode="numeric"
            value={form.phoneId}
            onChange={set('phoneId')}
          />
        </Field>
        <Field label="Identificador de la cuenta de WhatsApp Business">
          <input
            className={INPUT}
            inputMode="numeric"
            value={form.businessId}
            onChange={set('businessId')}
          />
        </Field>
        <Field
          label="Token permanente"
          hint="Con los permisos whatsapp_business_messaging y whatsapp_business_management."
        >
          <input
            type="password"
            autoComplete="off"
            className={INPUT}
            placeholder={config.metaTokenConfigured ? saved : ''}
            value={form.token}
            onChange={set('token')}
          />
        </Field>
        <Field
          label="Clave secreta de la app"
          hint="En Meta: Configuración de la app, Información básica. Comprueba que los mensajes vienen de Meta."
        >
          <input
            type="password"
            autoComplete="off"
            className={INPUT}
            placeholder={config.metaAppSecretConfigured ? saved : ''}
            value={form.appSecret}
            onChange={set('appSecret')}
          />
        </Field>
        <details className="rounded-lg border border-[#DFE5E8] p-3">
          <summary className="cursor-pointer text-sm font-semibold">
            Plantilla para confirmar reservas (opcional)
          </summary>
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
            <Field
              label="Nombre"
              hint="Aprobada en Meta, con 5 datos en este orden: nombre, negocio, fecha, hora y personas."
            >
              <input
                className={INPUT}
                placeholder="reserva_confirmada"
                value={form.template}
                onChange={set('template')}
              />
            </Field>
            <Field label="Idioma">
              <input className={INPUT} value={form.language} onChange={set('language')} />
            </Field>
          </div>
        </details>
        <button type="submit" disabled={busy} className={BUTTON.dark}>
          Guardar
        </button>
      </form>

      <section className={CARD}>
        <h2 className="text-base font-bold">2. Pega esto en Meta</h2>
        <p className="text-sm text-[#48606A]">
          En tu app de Meta abre WhatsApp, Configuración, Webhook. Pega los dos datos y suscríbete al
          campo <strong>messages</strong>.
        </p>
        {reception.callbackUrl ? (
          <CopyRow label="URL de devolución de llamada" value={reception.callbackUrl} />
        ) : (
          <Notice kind="warn">Disponible cuando Restia está publicada en internet.</Notice>
        )}
        <CopyRow label="Token de verificación" value={reception.verifyToken} />
        <h2 className="pt-2 text-base font-bold">3. Activa la entrega de mensajes</h2>
        <button
          type="button"
          disabled={busy || !ready}
          className={BUTTON.primary}
          onClick={() =>
            void run(
              () => apiClient.activateWhatsAppMeta(branchId),
              'Meta reconoció tu número y entregará los mensajes a Restia. Escríbele desde otro celular para probar.',
            )
          }
        >
          Comprobar y activar
        </button>
        {!ready && (
          <p className="text-sm text-[#48606A]">Guarda antes los cuatro datos del paso 1.</p>
        )}
      </section>
    </div>
  );
}
