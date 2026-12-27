'use client';

import {
  INVOICE_USE_LABELS,
  invoiceUsesFor,
  regimesFor,
  type InvoiceReceiver,
  type InvoiceUse,
} from '@mesa-norte/contracts';
import { Field, INPUT } from '@/components/suite/kit';

export const EMPTY_RECEIVER: InvoiceReceiver = { rfc: '', name: '', zip: '', regime: '', use: 'G03' };

/** RFC, régimen y código postal: iguales para quien emite y quien recibe */
export function TaxpayerFields<T extends { rfc: string; regime: string; zip: string }>({
  value,
  onChange,
}: {
  value: T;
  onChange: (value: T) => void;
}) {
  const regimes = regimesFor(value.rfc);
  return (
    <>
      <Field label="RFC">
        <input
          required
          minLength={12}
          maxLength={13}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          value={value.rfc}
          onChange={(e) => {
            const rfc = e.target.value.toUpperCase().trim();
            const fits = regimesFor(rfc).some((r) => r.code === value.regime);
            onChange({ ...value, rfc, regime: fits ? value.regime : '' });
          }}
          className={INPUT}
        />
      </Field>
      <Field label="Código postal fiscal">
        <input
          required
          inputMode="numeric"
          pattern="\d{5}"
          title="5 dígitos"
          maxLength={5}
          value={value.zip}
          onChange={(e) => onChange({ ...value, zip: e.target.value.replace(/\D/g, '') })}
          className={INPUT}
        />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Régimen fiscal">
          <select
            required
            value={value.regime}
            onChange={(e) => onChange({ ...value, regime: e.target.value })}
            className={INPUT}
          >
            <option value="">Elige el régimen</option>
            {regimes.map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} · {r.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </>
  );
}

export function ReceiverFields({
  value,
  onChange,
  email,
  onEmail,
}: {
  value: InvoiceReceiver;
  onChange: (value: InvoiceReceiver) => void;
  email: string;
  onEmail: (value: string) => void;
}) {
  const uses = invoiceUsesFor(value.regime);
  const change = (next: InvoiceReceiver) => {
    const allowed = invoiceUsesFor(next.regime);
    // Al elegir régimen se propone el uso más común que el SAT le permite
    onChange(next.regime !== value.regime ? { ...next, use: allowed[0]! } : next);
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field
          label="Nombre o razón social"
          hint="Igual que en la constancia de situación fiscal, sin «S.A. de C.V.»."
        >
          <input
            required
            maxLength={254}
            value={value.name}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
            className={INPUT}
          />
        </Field>
      </div>
      <TaxpayerFields value={value} onChange={change} />
      <Field label="Uso de la factura">
        <select
          value={value.use}
          onChange={(e) => onChange({ ...value, use: e.target.value as InvoiceUse })}
          className={INPUT}
        >
          {uses.map((use) => (
            <option key={use} value={use}>
              {use} · {INVOICE_USE_LABELS[use]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Correo (opcional)">
        <input
          type="email"
          maxLength={150}
          value={email}
          onChange={(e) => onEmail(e.target.value)}
          className={INPUT}
        />
      </Field>
    </div>
  );
}
