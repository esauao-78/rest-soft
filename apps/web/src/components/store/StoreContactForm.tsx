'use client';

import { useState } from 'react';
import type { StoreContact } from '@mesa-norte/contracts';
import { BUTTON, Field, INPUT } from '@/components/suite/kit';
import { DEFAULT_WHATSAPP_MESSAGE } from './StoreContactInfo';

const FIELDS: Array<{
  key: keyof StoreContact;
  label: string;
  placeholder: string;
  hint?: string;
  mode?: 'tel' | 'url';
}> = [
  { key: 'phone', label: 'Teléfono', placeholder: '669 100 0000', mode: 'tel' },
  {
    key: 'address',
    label: 'Dirección',
    placeholder: 'Calle, número, colonia y ciudad',
    hint: 'Abre Google Maps al tocarla.',
  },
  { key: 'facebook', label: 'Facebook', placeholder: 'facebook.com/mirestaurante', mode: 'url' },
  { key: 'instagram', label: 'Instagram', placeholder: '@mirestaurante', mode: 'url' },
];

/** Teléfono, dirección, redes y enlace para facturar que ve el cliente en la tienda */
export function StoreContactForm({
  saved,
  selfInvoice,
  busy,
  onSave,
}: {
  saved: StoreContact;
  selfInvoice: boolean;
  busy: boolean;
  onSave: (contact: StoreContact) => Promise<StoreContact | null>;
}) {
  const [draft, setDraft] = useState(saved);
  const changed = (Object.keys(draft) as Array<keyof StoreContact>).some(
    (key) => draft[key] !== saved[key],
  );
  const input = (
    key: keyof StoreContact,
    placeholder: string,
    mode?: 'tel' | 'url',
    maxLength = 300,
  ) => (
    <input
      value={draft[key]}
      inputMode={mode}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      className={INPUT}
    />
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(draft).then((next) => next && setDraft(next));
      }}
      className="space-y-4"
    >
      <p className="text-sm text-[#48606A]">
        Aparecen arriba y al final de tu tienda. Lo que dejes vacío no se muestra.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map(({ key, label, placeholder, hint, mode }) => (
          <Field key={key} label={label} hint={hint}>
            {input(key, placeholder, mode)}
          </Field>
        ))}
      </div>
      <fieldset className="grid gap-3 rounded-xl border border-[#DFE5E8] p-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-bold">Botón de WhatsApp</legend>
        <Field
          label="Número de WhatsApp"
          hint="El botón aparece en la tienda de esta sucursal. Déjalo vacío para quitarlo."
        >
          {input('whatsapp', '669 100 0000', 'tel')}
        </Field>
        <Field label="Mensaje inicial" hint="Opcional. El cliente lo puede cambiar antes de enviarlo.">
          {input('whatsappMessage', DEFAULT_WHATSAPP_MESSAGE, undefined, 200)}
        </Field>
      </fieldset>
      {selfInvoice ? (
        <p className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-sm text-[#0B6640]">
          Tu tienda ya muestra «Factura tu consumo». Tus clientes facturan en Restia con el código de
          su ticket.
        </p>
      ) : (
        <Field
          label="Página para facturar"
          hint="Pon la dirección de tu sistema de facturación actual. Cuando actives las facturas de Restia y permitas que el cliente facture su ticket, el enlace cambia solo."
        >
          {input('invoiceUrl', 'https://…', 'url')}
        </Field>
      )}
      <button type="submit" disabled={busy || !changed} className={BUTTON.primary}>
        {busy ? 'Guardando…' : changed ? 'Guardar datos' : 'Datos guardados'}
      </button>
    </form>
  );
}
