'use client';

import { useState } from 'react';
import type { SocialState } from '@mesa-norte/contracts';
import { BUTTON, Facts, Field, FormDialog, INPUT, Notice } from '@/components/suite/kit';
import { useResource } from '@/components/suite/hooks';
import { CopyRow } from '@/components/whatsapp/CopyRow';
import { suiteApi } from '@/lib/suite-api';

const CARD = 'space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4';
const LINK = 'font-semibold text-[#134B9A] underline';

/** Página de Facebook y cuenta de Instagram, con una app de Meta del restaurante */
export function SocialConnectionForm({
  branchId,
  isOwner,
  onChanged,
}: {
  branchId: string;
  isOwner: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const { data, error, reload } = useResource(isOwner ? branchId : null, () => suiteApi.social(branchId));
  const [pageToken, setPageToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [leaving, setLeaving] = useState(false);

  if (!isOwner) {
    return <Notice kind="warn">Solo el Dueño puede conectar Instagram y Messenger.</Notice>;
  }
  if (!data) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="p-8 text-center text-sm text-[#48606A]">Cargando conexión…</p>
    );
  }
  const { connection } = data;
  const connect = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const next: SocialState = await suiteApi.connectSocial(branchId, { pageToken, appSecret });
      setPageToken('');
      setAppSecret('');
      setMessage({
        kind: 'ok',
        text: next.connection?.instagramId
          ? 'Página e Instagram conectados.'
          : 'Página conectada. No tiene una cuenta profesional de Instagram vinculada.',
      });
      await Promise.all([reload(), onChanged()]);
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'No se pudo conectar. Intenta de nuevo.',
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="max-w-3xl space-y-4">
      <Notice kind="warn">
        Meta pone dos reglas: las promociones solo llegan a quien te escribió en las últimas 24 horas, y
        tu app de Meta debe estar aprobada para escribirles a tus clientes. Mientras no la aprueben solo
        funciona con las personas que tengan un rol en la app.
      </Notice>
      {message && <Notice kind={message.kind}>{message.text}</Notice>}
      {connection && (
        <section className={CARD}>
          <h2 className="text-base font-bold">Cuenta conectada</h2>
          <Facts
            rows={[
              ['Página de Facebook', connection.pageName],
              ['Instagram', connection.instagramName ? `@${connection.instagramName}` : 'Sin vincular'],
              [
                'Último mensaje recibido',
                connection.lastInboundAt
                  ? new Date(connection.lastInboundAt).toLocaleString('es-MX', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })
                  : 'Ninguno todavía',
              ],
            ]}
          />
          <button type="button" onClick={() => setLeaving(true)} className={BUTTON.danger}>
            Desconectar
          </button>
        </section>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
        className={CARD}
      >
        <h2 className="text-base font-bold">{connection ? 'Cambiar claves' : 'Conectar'}</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>
            En{' '}
            <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" className={LINK}>
              Meta for Developers
            </a>{' '}
            abre tu app y agrega Messenger e Instagram.
          </li>
          <li>
            En Webhooks pega esta dirección y esta clave, tanto en «Page» como en «Instagram», y activa el
            campo «messages».
          </li>
          <li>
            Genera el token de tu página con los permisos pages_messaging, pages_manage_metadata,
            instagram_basic e instagram_manage_messages.
          </li>
          <li>Pega aquí el token y la clave secreta de la app.</li>
        </ol>
        {data.callbackUrl ? (
          <CopyRow label="Dirección de avisos" value={data.callbackUrl} />
        ) : (
          <Notice kind="warn">Abre Restia desde su dirección pública para ver la dirección de avisos.</Notice>
        )}
        <CopyRow label="Clave de verificación" value={data.verifyToken} />
        <Field label="Token de la página" hint={connection ? 'Vacío = conservar el guardado.' : undefined}>
          <input
            type="password"
            autoComplete="off"
            required={!connection}
            value={pageToken}
            onChange={(e) => setPageToken(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field
          label="Clave secreta de la app"
          hint={connection ? 'Vacío = conservar la guardada.' : 'Está en Configuración, Información básica.'}
        >
          <input
            type="password"
            autoComplete="off"
            required={!connection}
            value={appSecret}
            onChange={(e) => setAppSecret(e.target.value)}
            className={INPUT}
          />
        </Field>
        <button type="submit" disabled={busy} className={BUTTON.primary}>
          {busy ? 'Conectando…' : connection ? 'Guardar claves' : 'Conectar'}
        </button>
      </form>
      {leaving && (
        <FormDialog
          title="Desconectar Instagram y Messenger"
          submitLabel="Desconectar"
          danger
          onSubmit={async () => {
            await suiteApi.disconnectSocial(branchId);
            await Promise.all([reload(), onChanged()]);
            setMessage({ kind: 'ok', text: 'La cuenta se desconectó.' });
          }}
          onClose={() => setLeaving(false)}
        >
          <p className="text-sm">
            Restia borra las claves y la lista de personas que te escribieron. Tus conversaciones en
            Facebook e Instagram no cambian.
          </p>
        </FormDialog>
      )}
    </div>
  );
}
