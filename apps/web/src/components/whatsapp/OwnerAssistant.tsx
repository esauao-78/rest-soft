'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { OwnerAlertLevel, OwnerAssistantState } from '@mesa-norte/contracts';
import { Badge, BUTTON, Field, INPUT, Notice, Toggle } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { CopyRow } from './CopyRow';
import { phoneLabel } from './conversations';

const ALERTS: Array<[OwnerAlertLevel, string]> = [
  ['todas', 'Quejas y clientes que esperan a una persona'],
  ['quejas', 'Solo quejas'],
  ['ninguna', 'No avisarme'],
];
const DELIVERY = { resumen: 'Resumen', aviso: 'Aviso de cliente', respuesta: 'Respuesta' };
export const OWNER_TEMPLATE =
  'Aviso de Restia para {{1}}: {{2}} Responde a este mensaje para ver el detalle.';

const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** WhatsApp del dueño: resumen diario, preguntas y avisos. Solo lo ve el Dueño */
export function OwnerAssistant({
  branchId,
  state,
  connected,
  botOn,
  aiStopped,
  usesMeta,
  busy,
  run,
}: {
  branchId: string;
  state: OwnerAssistantState;
  connected: boolean;
  botOn: boolean;
  aiStopped: boolean;
  usesMeta: boolean;
  busy: boolean;
  run: (action: () => Promise<unknown>, done?: string) => Promise<boolean>;
}) {
  const [form, setForm] = useState({
    dailyEnabled: state.dailyEnabled,
    hour: state.hour,
    alerts: state.alerts,
    templateName: state.templateName,
    templateLanguage: state.templateLanguage,
  });
  const [preview, setPreview] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const link = state.pending?.link ?? null;

  useEffect(() => {
    let active = true;
    setQr(null);
    if (link) {
      QRCode.toDataURL(link, { width: 320, margin: 1 }).then(
        (image) => active && setQr(image),
        () => undefined,
      );
    }
    return () => {
      active = false;
    };
  }, [link]);

  const newCode = () => void run(() => apiClient.createOwnerCode(branchId));
  const last = state.lastDelivery;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold">Tu número</h2>
          <Badge tone={state.phone ? 'ok' : 'warn'}>
            {state.phone ? 'Registrado' : 'Sin registrar'}
          </Badge>
        </div>
        <p className="text-sm text-[#48606A]">
          Desde tu WhatsApp hablas con el copiloto: pregúntale cuál es tu platillo más rentable o
          pídele crear un producto o programar una campaña, por texto, nota de voz o foto. Siempre te
          pide confirmar antes de cambiar algo. Solo contesta al número que registres aquí, y no puede
          cobrar, pagar ni borrar nada.
        </p>

        {state.phone && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] p-3">
            <div>
              <p className="font-semibold">
                {state.phone.startsWith('oculto:') ? 'Número oculto en WhatsApp' : phoneLabel(state.phone)}
              </p>
              {state.verifiedAt && (
                <p className="text-xs text-[#48606A]">
                  Registrado el {new Date(state.verifiedAt).toLocaleDateString('es-MX')}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              className={BUTTON.plain}
              onClick={() => {
                if (window.confirm('¿Quitar este número? Dejará de recibir información del negocio.')) {
                  void run(() => apiClient.removeOwnerNumber(branchId), 'Número quitado.');
                }
              }}
            >
              Quitar
            </button>
          </div>
        )}

        {state.pending ? (
          <div className="space-y-3 rounded-lg border border-[#DFE5E8] p-4">
            <p className="text-sm">
              Envía este código <strong>desde tu WhatsApp</strong> al número del restaurante. Vence a
              las{' '}
              {new Date(state.pending.expiresAt).toLocaleTimeString('es-MX', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}
              .
            </p>
            <CopyRow label="Código" value={state.pending.code} />
            {link && (
              <div className="flex flex-wrap items-center gap-4">
                {qr && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qr} alt="QR para enviar el código" className="h-36 w-36" />
                )}
                <div className="space-y-2 text-sm">
                  <p>Escanéalo con tu celular o, si ya estás en él:</p>
                  <a href={link} target="_blank" rel="noreferrer" className={BUTTON.primary}>
                    Abrir WhatsApp
                  </a>
                </div>
              </div>
            )}
            <p className="text-xs text-[#48606A]">
              No compartas este código: quien lo envíe verá las finanzas y podrá hacer cambios. Esta pantalla cambia sola
              al recibirlo.
            </p>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy || !connected}
            className={state.phone ? BUTTON.plain : BUTTON.primary}
            onClick={newCode}
          >
            {state.phone ? 'Cambiar de número' : 'Registrar mi número'}
          </button>
        )}
        {!connected && (
          <p className="text-sm text-[#8C4300]">Primero conecta el WhatsApp del restaurante.</p>
        )}
        <p className="text-xs text-[#48606A]">
          Usa un celular distinto al del restaurante. Tus mensajes no aparecen en la Bandeja; para
          probar el asistente de clientes escribe desde otro número.
        </p>
        {aiStopped && (
          <Notice kind="warn">
            Sin créditos ni clave de IA no puede contestar preguntas, pero sí manda el resumen.
          </Notice>
        )}
      </section>

      <form
        className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => apiClient.updateOwnerAssistant(branchId, form), 'Avisos guardados.');
        }}
      >
        <h2 className="text-base font-bold">Resumen y avisos</h2>
        <Toggle
          label="Mandarme cada mañana cómo va el negocio"
          checked={form.dailyEnabled}
          onChange={(dailyEnabled) => setForm((prev) => ({ ...prev, dailyEnabled }))}
        />
        <Field label="Hora del resumen" hint="Hora de la sucursal.">
          <select
            className={INPUT}
            disabled={!form.dailyEnabled}
            value={form.hour}
            onChange={(e) => setForm((prev) => ({ ...prev, hour: Number(e.target.value) }))}
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>
                {hourLabel(hour)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Avisarme de clientes" hint="Incluye qué pasó y su teléfono.">
          <select
            className={INPUT}
            value={form.alerts}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, alerts: e.target.value as OwnerAlertLevel }))
            }
          >
            {ALERTS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {form.alerts !== 'ninguna' && !botOn && (
          <p className="text-sm text-[#8C4300]">
            Los avisos de clientes necesitan el asistente encendido.
          </p>
        )}

        {usesMeta && (
          <details className="rounded-lg border border-[#DFE5E8] p-3" open={state.needsTemplate}>
            <summary className="cursor-pointer text-sm font-semibold">
              Plantilla de Meta {state.needsTemplate ? '(falta)' : ''}
            </summary>
            <div className="mt-3 space-y-3">
              <p className="text-sm text-[#48606A]">
                Si llevas más de 24 horas sin escribirle, Meta solo deja mandarte una plantilla
                aprobada. Créala en tu cuenta de Meta como <strong>Utilidad</strong> con este texto y
                escribe aquí su nombre.
              </p>
              <CopyRow label="Texto de la plantilla" value={OWNER_TEMPLATE} />
              <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                <Field label="Nombre">
                  <input
                    className={INPUT}
                    placeholder="aviso_propietario"
                    value={form.templateName}
                    onChange={(e) => setForm((prev) => ({ ...prev, templateName: e.target.value }))}
                  />
                </Field>
                <Field label="Idioma">
                  <input
                    className={INPUT}
                    value={form.templateLanguage}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, templateLanguage: e.target.value }))
                    }
                  />
                </Field>
              </div>
            </div>
          </details>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={BUTTON.primary}>
            Guardar
          </button>
          <button
            type="button"
            disabled={busy}
            className={BUTTON.plain}
            onClick={() =>
              void run(async () => setPreview((await apiClient.ownerSummary(branchId, false)).text))
            }
          >
            Ver resumen
          </button>
          {state.phone && (
            <button
              type="button"
              disabled={busy}
              className={BUTTON.plain}
              onClick={() =>
                void run(async () => {
                  const { state: after } = await apiClient.ownerSummary(branchId, true);
                  if (!after.lastDelivery?.ok) {
                    throw new Error(`No se envió. ${after.lastDelivery?.detail ?? ''}`.trim());
                  }
                }, 'Resumen enviado a tu WhatsApp.')
              }
            >
              Enviármelo ahora
            </button>
          )}
        </div>
        {last && (
          <p className={`text-sm ${last.ok ? 'text-[#48606A]' : 'text-[#9B1C1C]'}`}>
            Último envío: {DELIVERY[last.kind]},{' '}
            {new Date(last.at).toLocaleString('es-MX', {
              dateStyle: 'medium',
              timeStyle: 'short',
              hour12: false,
            })}
            . {last.ok ? 'Enviado.' : `No salió: ${last.detail}`}
          </p>
        )}
        {preview && (
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-[#E8F7F0] p-4 font-sans text-sm">
            {preview.replace(/\*/g, '')}
          </pre>
        )}
      </form>
    </div>
  );
}
