'use client';

import { useState } from 'react';
import {
  CUSTOMER_GROUP_LABELS,
  type CustomerGroup,
  type CustomerRecord,
} from '@mesa-norte/contracts';
import { BirthdayField } from '@/components/crm/BirthdayField';
import { Field, FormDialog, INPUT, Toggle } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';

export function CustomerDialog({
  branchId,
  customer,
  canDiscount,
  onClose,
  onSaved,
}: {
  branchId: string;
  customer?: CustomerRecord;
  canDiscount: boolean;
  onClose: () => void;
  onSaved: (customer: CustomerRecord) => Promise<void>;
}) {
  const before = {
    whatsapp: customer?.consentRecords?.whatsapp?.granted ?? false,
    email: customer?.consentRecords?.email?.granted ?? false,
  };
  const [form, setForm] = useState({
    name: customer?.name ?? '',
    phone: customer?.phone ?? '',
    email: customer?.email ?? '',
    group: customer?.group ?? ('nuevo' as CustomerGroup),
    preferences: customer?.preferences ?? '',
    birthday: customer?.birthday ?? '',
    tags: customer?.tags?.join(', ') ?? '',
    discount: String(customer?.autoDiscountPercent ?? 0),
    whatsapp: before.whatsapp,
    emailPromos: before.email,
    doNotDisturb: customer?.doNotDisturb ?? false,
  });
  const set = (change: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...change }));

  return (
    <FormDialog
      title={customer ? `Editar a ${customer.name}` : 'Nuevo cliente'}
      submitLabel="Guardar cliente"
      onSubmit={async () => {
        const res = await apiClient.upsertCustomer(branchId, {
          id: customer?.id,
          name: form.name.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          group: form.group,
          preferences: form.preferences.trim(),
          birthday: form.birthday || null,
          tags: form.tags.split(','),
          doNotDisturb: form.doNotDisturb,
          ...(canDiscount
            ? { autoDiscountPercent: Math.min(100, Math.max(0, Number(form.discount) || 0)) }
            : {}),
          // Solo se registra lo que cambió: guardar otra cosa no toca su permiso
          ...(form.whatsapp !== before.whatsapp ? { consentWhatsapp: form.whatsapp } : {}),
          ...(form.emailPromos !== before.email ? { consentEmail: form.emailPromos } : {}),
        });
        await onSaved(res.customer);
      }}
      onClose={onClose}
    >
      <Field label="Nombre">
        <input
          type="text"
          required
          minLength={2}
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
          className={INPUT}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Teléfono o WhatsApp">
          <input
            type="tel"
            value={form.phone}
            onChange={(e) => set({ phone: e.target.value })}
            className={INPUT}
          />
        </Field>
        <Field label="Correo">
          <input
            type="email"
            value={form.email}
            onChange={(e) => set({ email: e.target.value })}
            className={INPUT}
          />
        </Field>
      </div>
      <fieldset className="rounded-lg border border-[#DFE5E8] px-3 pb-2">
        <legend className="px-1 text-sm font-semibold">Promociones</legend>
        <p className="text-sm text-[#48606A]">Marca solo lo que el cliente aceptó.</p>
        {customer?.unsubscribed ? (
          <p className="py-2 text-sm">
            Pidió no recibir promociones. Para cambiarlo, reactívalo desde su ficha.
          </p>
        ) : (
          <>
            <Toggle
              label="Aceptó promociones por WhatsApp"
              checked={form.whatsapp}
              onChange={(whatsapp) => set({ whatsapp })}
            />
            <Toggle
              label="Aceptó promociones por correo"
              checked={form.emailPromos}
              onChange={(emailPromos) => set({ emailPromos })}
            />
          </>
        )}
        <Toggle
          label="No molestar: ningún mensaje automático"
          checked={form.doNotDisturb}
          onChange={(doNotDisturb) => set({ doNotDisturb })}
        />
      </fieldset>
      <Field label="Etiquetas" hint="Separadas por comas. Ej. oficina, terraza">
        <input
          type="text"
          value={form.tags}
          onChange={(e) => set({ tags: e.target.value })}
          className={INPUT}
        />
      </Field>
      <Field label="Preferencias o alergias">
        <input
          type="text"
          value={form.preferences}
          onChange={(e) => set({ preferences: e.target.value })}
          className={INPUT}
        />
      </Field>
      <BirthdayField value={form.birthday} onChange={(birthday) => set({ birthday })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Grupo">
          <select
            value={form.group}
            onChange={(e) => set({ group: e.target.value as CustomerGroup })}
            className={INPUT}
          >
            {Object.entries(CUSTOMER_GROUP_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Descuento automático (%)"
          hint={canDiscount ? undefined : 'Necesitas permiso de descuentos.'}
        >
          <input
            type="number"
            min={0}
            max={100}
            disabled={!canDiscount}
            value={form.discount}
            onChange={(e) => set({ discount: e.target.value })}
            className={INPUT}
          />
        </Field>
      </div>
    </FormDialog>
  );
}
