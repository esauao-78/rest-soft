'use client';

import { useState } from 'react';
import type { WhatsAppBotConfig } from '@mesa-norte/contracts';
import { BUTTON, Field, INPUT } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';

/** Plantilla de Meta para confirmar reservas a quien no ha escrito antes */
export function TemplateFields({
  branchId,
  config,
  busy,
  run,
}: {
  branchId: string;
  config: WhatsAppBotConfig;
  busy: boolean;
  run: (action: () => Promise<unknown>, done?: string) => Promise<boolean>;
}) {
  const [template, setTemplate] = useState(config.metaTemplateName ?? '');
  const [language, setLanguage] = useState(config.metaTemplateLanguage ?? 'es_MX');
  return (
    <details className="rounded-lg border border-[#DFE5E8] p-3">
      <summary className="cursor-pointer text-sm font-semibold">
        Plantilla para confirmar reservas (opcional)
      </summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () =>
              apiClient.updateWhatsAppConfig(branchId, {
                metaTemplateName: template.trim(),
                metaTemplateLanguage: language.trim(),
              }),
            'Plantilla guardada.',
          );
        }}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
          <Field
            label="Nombre"
            hint="Aprobada en Meta, con 5 datos en este orden: nombre, negocio, fecha, hora y personas."
          >
            <input
              className={INPUT}
              placeholder="reserva_confirmada"
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
            />
          </Field>
          <Field label="Idioma">
            <input
              className={INPUT}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            />
          </Field>
        </div>
        <button type="submit" disabled={busy} className={BUTTON.dark}>
          Guardar plantilla
        </button>
      </form>
    </details>
  );
}
