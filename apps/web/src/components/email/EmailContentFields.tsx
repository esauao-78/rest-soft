'use client';

import { useMemo, useState } from 'react';
import {
  EMAIL_LIMITS as LIMITS,
  EMAIL_VARIABLES,
  renderEmail,
  type EmailContent,
  type EmailState,
} from '@mesa-norte/contracts';
import { PhotoPicker } from '@/components/promos/PhotoPicker';
import { Field, INPUT } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';

type Source = Pick<EmailState, 'photos' | 'hasStore' | 'pages'>;

/** Lo que se escribe en un correo, sea de una campaña o de un flujo */
export function EmailContentFields({
  branchId,
  source,
  value,
  onChange,
  onReload,
}: {
  branchId: string;
  source: Source;
  value: EmailContent;
  onChange: (next: EmailContent) => void;
  onReload: () => Promise<unknown>;
}) {
  const edit = (next: Partial<EmailContent>) => onChange({ ...value, ...next });
  const links = source.pages.map((p) => ({ ...p, url: `${window.location.origin}${p.path}` }));
  const [custom, setCustom] = useState(
    () => value.buttonUrl !== '' && !links.some((l) => l.url === value.buttonUrl),
  );
  const [wanted, setWanted] = useState(value.buttonUrl !== '' || value.buttonText !== '');
  return (
    <div className="space-y-4">
      <Field label="Asunto">
        <input
          maxLength={LIMITS.subject}
          value={value.subject}
          onChange={(e) => edit({ subject: e.target.value })}
          placeholder="{nombre}, este miércoles hay 2x1"
          className={INPUT}
        />
      </Field>
      <Field label="Texto junto al asunto (opcional)" hint="Se ve en la bandeja antes de abrir el correo.">
        <input
          maxLength={LIMITS.preheader}
          value={value.preheader}
          onChange={(e) => edit({ preheader: e.target.value })}
          className={INPUT}
        />
      </Field>
      <Field label="Título (opcional)">
        <input
          maxLength={LIMITS.title}
          value={value.title}
          onChange={(e) => edit({ title: e.target.value })}
          className={INPUT}
        />
      </Field>
      <div className="space-y-2">
        <Field label="Mensaje">
          <textarea
            rows={7}
            maxLength={LIMITS.body}
            value={value.body}
            onChange={(e) => edit({ body: e.target.value })}
            className={`${INPUT} h-auto py-2`}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Agregar dato:</span>
          {EMAIL_VARIABLES.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => edit({ body: `${value.body} {${name}}` })}
              className="min-h-[44px] rounded-lg border border-[#C3CDD2] px-3 text-sm font-semibold"
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold">Foto</p>
        <PhotoPicker
          branchId={branchId}
          photos={source.photos}
          canUpload={source.hasStore}
          value={value.imageId}
          onChange={(imageId) => edit({ imageId })}
          onReload={onReload}
        />
      </div>
      <Field label="Botón">
        <select
          value={!wanted ? 'no' : custom ? 'otro' : value.buttonUrl}
          onChange={(e) => {
            const picked = e.target.value;
            setWanted(picked !== 'no');
            setCustom(picked === 'otro');
            edit(
              picked === 'no'
                ? { buttonUrl: '', buttonText: '' }
                : {
                    buttonUrl: picked === 'otro' ? '' : picked,
                    buttonText: value.buttonText || 'Ver más',
                  },
            );
          }}
          className={INPUT}
        >
          <option value="no">Sin botón</option>
          {links.map((l) => (
            <option key={l.path} value={l.url}>
              {l.title}
            </option>
          ))}
          <option value="otro">Otro enlace</option>
        </select>
      </Field>
      {wanted && custom && (
        <Field label="Enlace del botón">
          <input
            type="url"
            required
            maxLength={LIMITS.buttonUrl}
            value={value.buttonUrl}
            onChange={(e) => edit({ buttonUrl: e.target.value })}
            placeholder="https://"
            className={INPUT}
          />
        </Field>
      )}
      {wanted && (
        <Field label="Texto del botón">
          <input
            required
            maxLength={LIMITS.buttonText}
            value={value.buttonText}
            onChange={(e) => edit({ buttonText: e.target.value })}
            className={INPUT}
          />
        </Field>
      )}
    </div>
  );
}

/** El mismo correo que recibe el cliente, sin poder tocar sus enlaces */
export function EmailPreview({
  content,
  state,
}: {
  content: EmailContent;
  state: Pick<EmailState, 'business' | 'connection' | 'design'>;
}) {
  const { subject, html } = useMemo(() => {
    const url = (id: string | null | undefined) => (id ? apiClient.storeImageUrl(id) : null);
    return renderEmail(
      { ...content, body: content.body || 'Aquí va tu mensaje.' },
      {
        business: state.business,
        name: 'Lupita',
        address: state.connection?.address ?? 'Dirección de tu negocio',
        design: state.design,
        logoUrl: url(state.design?.logoId),
        imageUrl: url(content.imageId),
        unsubscribeUrl: '#',
      },
    );
  }, [content, state.business, state.connection?.address, state.design]);
  return (
    <div className="overflow-hidden rounded-2xl border border-[#C3CDD2] bg-white">
      <p className="break-words border-b border-[#DFE5E8] px-4 py-3 text-sm font-semibold">
        {subject || 'Asunto del correo'}
      </p>
      <iframe
        title="Vista previa del correo"
        sandbox=""
        srcDoc={html}
        className="h-[560px] w-full bg-[#F3F5F6]"
      />
    </div>
  );
}
