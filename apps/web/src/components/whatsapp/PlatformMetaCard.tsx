'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { MetaSignupMode, MetaSignupPlatformState } from '@mesa-norte/contracts';
import { BUTTON, Field, INPUT, Notice } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { CopyRow } from './CopyRow';

/** Plataforma: app de Meta con la que los restaurantes conectan su WhatsApp sin copiar claves */
export function PlatformMetaCard({
  platformToken,
  tenants,
}: {
  platformToken: string;
  tenants: ReadonlyArray<{ organizationId: string; organizationName: string }>;
}) {
  const [saved, setSaved] = useState<MetaSignupPlatformState | null>(null);
  const [mode, setMode] = useState<MetaSignupMode>('off');
  const [appId, setAppId] = useState('');
  const [configId, setConfigId] = useState('');
  const [secret, setSecret] = useState('');
  const [pilot, setPilot] = useState('');
  const [origin, setOrigin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const show = (next: MetaSignupPlatformState) => {
    setSaved(next);
    setMode(next.mode);
    setAppId(next.appId);
    setConfigId(next.configId);
    setPilot(next.pilotOrganizationId);
    setSecret('');
  };
  useEffect(() => {
    let active = true;
    setOrigin(window.location.origin);
    apiClient
      .getPlatformMetaSignup(platformToken)
      .then((res) => active && show(res))
      .catch(
        () => active && setResult({ kind: 'error', text: 'No se pudo cargar la conexión con Meta.' }),
      );
    return () => {
      active = false;
    };
  }, [platformToken]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      show(
        await apiClient.updatePlatformMetaSignup(platformToken, {
          mode,
          appId: appId.trim(),
          configId: configId.trim(),
          pilotOrganizationId: pilot,
          appSecret: secret.trim() || undefined,
        }),
      );
      setResult({ kind: 'ok', text: 'Conexión con Meta guardada.' });
    } catch (err) {
      setResult({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="platform-meta"
      className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4"
    >
      <div>
        <h2 id="platform-meta" className="text-base font-bold">
          WhatsApp de los restaurantes (botón Conectar con Meta)
        </h2>
        <p className="text-sm text-[#48606A]">
          Cada restaurante conecta su número desde una ventana de Meta, sin copiar claves. Requiere que
          Meta apruebe tu app como proveedor de tecnología.
          {saved && saved.connectedBranches > 0 && ` Sucursales conectadas: ${saved.connectedBranches}.`}
        </p>
      </div>
      {result && <Notice kind={result.kind}>{result.text}</Notice>}
      {saved && (
        <div className="grid gap-4 lg:grid-cols-2">
          <form onSubmit={(e) => void save(e)} className="space-y-4">
            <Field label="Estado">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as MetaSignupMode)}
                className={INPUT}
              >
                <option value="off">Apagado: nadie ve el botón</option>
                <option value="pilot">Prueba con un solo restaurante</option>
                <option value="live">Activo para todos</option>
              </select>
            </Field>
            {mode === 'pilot' && (
              <Field
                label="Restaurante de la prueba"
                hint="Antes de la aprobación, solo pueden conectar las personas con un rol en tu app de Meta."
              >
                <select value={pilot} onChange={(e) => setPilot(e.target.value)} className={INPUT}>
                  <option value="">Elige uno</option>
                  {tenants.map((t) => (
                    <option key={t.organizationId} value={t.organizationId}>
                      {t.organizationName}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Identificador de la app">
              <input
                className={INPUT}
                inputMode="numeric"
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
              />
            </Field>
            <Field
              label="Identificador de la configuración"
              hint="En Meta: Inicio de sesión con Facebook para empresas, Configuraciones."
            >
              <input
                className={INPUT}
                inputMode="numeric"
                value={configId}
                onChange={(e) => setConfigId(e.target.value)}
              />
            </Field>
            <Field
              label="Clave secreta de la app"
              hint="En Meta: Configuración de la app, Información básica."
            >
              <input
                type="password"
                autoComplete="off"
                className={INPUT}
                placeholder={saved.hasAppSecret ? 'Guardada. Escribe solo si quieres cambiarla' : ''}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </Field>
            <button type="submit" disabled={busy} className={BUTTON.primary}>
              {busy ? 'Guardando…' : 'Guardar conexión con Meta'}
            </button>
          </form>
          <div className="space-y-4">
            <h3 className="text-sm font-bold">Pega esto en tu app de Meta</h3>
            <CopyRow label="Dominio permitido y URI de redireccionamiento" value={origin} />
            {saved.callbackUrl ? (
              <CopyRow label="Webhook: URL de devolución de llamada" value={saved.callbackUrl} />
            ) : (
              <Notice kind="warn">Disponible cuando Restia está publicada en internet.</Notice>
            )}
            <CopyRow label="Webhook: token de verificación" value={saved.verifyToken} />
            <p className="text-sm text-[#48606A]">
              Suscribe el webhook a <strong>messages</strong>, <strong>smb_message_echoes</strong> y{' '}
              <strong>account_update</strong>.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
