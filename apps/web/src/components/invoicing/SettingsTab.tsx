'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import type { InvoiceIssuer, InvoicingOverview } from '@mesa-norte/contracts';
import { BUTTON, Facts, Field, INPUT, Notice, Toggle } from '@/components/suite/kit';
import { invoicingApi, readAsBase64 } from '@/lib/invoicing-api';
import { TaxpayerFields } from './ReceiverFields';

const NEW_ISSUER: InvoiceIssuer = {
  rfc: '',
  legalName: '',
  regime: '',
  zip: '',
  series: '',
  vatPercent: 16,
  selfInvoice: true,
  selfInvoiceDays: 3,
};

function Card({
  title,
  submitLabel,
  disabled = false,
  onSubmit,
  children,
}: {
  title: string;
  submitLabel: string;
  disabled?: boolean;
  onSubmit: () => Promise<unknown>;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      aria-label={title}
      onSubmit={(e) => void submit(e)}
      className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5"
    >
      <h2 className="text-base font-bold">{title}</h2>
      {children}
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" disabled={busy || disabled} className={BUTTON.primary}>
        {busy ? 'Guardando…' : submitLabel}
      </button>
    </form>
  );
}

export function SettingsTab({
  branchId,
  data,
  canUploadCertificate,
  manyBranches,
  onDone,
}: {
  branchId: string;
  data: InvoicingOverview;
  canUploadCertificate: boolean;
  manyBranches: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const [issuer, setIssuer] = useState(data.issuer ?? NEW_ISSUER);
  const [allBranches, setAllBranches] = useState(manyBranches && !data.issuer);
  const [certificate, setCertificate] = useState<File | null>(null);
  const [privateKey, setPrivateKey] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [round, setRound] = useState(0);
  const { used, quota, extra } = data.stamps;
  const current = data.certificate;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card
        title="1. Datos fiscales"
        submitLabel="Guardar datos fiscales"
        onSubmit={async () => {
          setIssuer(await invoicingApi.saveIssuer(branchId, { ...issuer, allBranches }));
          await onDone('Datos fiscales guardados.');
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field
              label="Razón social o nombre"
              hint="Igual que en la constancia de situación fiscal, sin «S.A. de C.V.»."
            >
              <input
                required
                maxLength={254}
                value={issuer.legalName}
                onChange={(e) => setIssuer({ ...issuer, legalName: e.target.value })}
                className={INPUT}
              />
            </Field>
          </div>
          <TaxpayerFields value={issuer} onChange={setIssuer} />
          <Field label="IVA">
            <select
              value={issuer.vatPercent}
              onChange={(e) =>
                setIssuer({ ...issuer, vatPercent: e.target.value === '8' ? 8 : 16 })
              }
              className={INPUT}
            >
              <option value={16}>16 %</option>
              <option value={8}>8 % (estímulo de la frontera)</option>
            </select>
          </Field>
          <Field label="Serie (opcional)">
            <input
              maxLength={10}
              pattern="[A-Za-z0-9]*"
              title="Letras y números"
              value={issuer.series}
              onChange={(e) => setIssuer({ ...issuer, series: e.target.value.toUpperCase() })}
              className={INPUT}
            />
          </Field>
        </div>
        <Toggle
          label="El cliente puede facturar con el código de su ticket"
          checked={issuer.selfInvoice}
          onChange={(selfInvoice) => setIssuer({ ...issuer, selfInvoice })}
        />
        {issuer.selfInvoice && (
          <Field
            label="Días para facturar"
            hint="Después del cobro. Emite la factura global cuando termine este plazo."
          >
            <input
              required
              type="number"
              min={1}
              max={31}
              value={issuer.selfInvoiceDays}
              onChange={(e) => setIssuer({ ...issuer, selfInvoiceDays: Number(e.target.value) })}
              className={INPUT}
            />
          </Field>
        )}
        {manyBranches && (
          <Toggle
            label="Usar en todas mis sucursales"
            checked={allBranches}
            onChange={setAllBranches}
          />
        )}
      </Card>

      <div className="space-y-4">
        {canUploadCertificate ? (
          <Card
            key={round}
            title="2. Sello digital (CSD)"
            submitLabel={current ? 'Cambiar sello digital' : 'Subir sello digital'}
            disabled={!data.issuer || data.mode === 'off'}
            onSubmit={async () => {
              if (!certificate || !privateKey) throw new Error('Elige los dos archivos.');
              await invoicingApi.saveCertificate(branchId, {
                certificate: await readAsBase64(certificate),
                privateKey: await readAsBase64(privateKey),
                password,
              });
              setCertificate(null);
              setPrivateKey(null);
              setPassword('');
              setRound(round + 1);
              await onDone('Sello digital guardado.');
            }}
          >
            {current && (
              <Facts
                rows={[
                  ['Titular', current.holder],
                  ['RFC', current.rfc],
                  ['Vence', new Date(current.validUntil).toLocaleDateString('es-MX')],
                ]}
              />
            )}
            {(!data.issuer || data.mode === 'off') && (
              <Notice kind="warn">
                {data.mode === 'off'
                  ? 'Podrás subirlo cuando Restia active la facturación.'
                  : 'Primero guarda los datos fiscales.'}
              </Notice>
            )}
            <p className="text-sm text-[#48606A]">
              Es el que tramitas en el SAT para facturar, no tu e.firma. Los archivos y la contraseña
              se envían a Facturama, el proveedor que timbra; Restia no los guarda.
            </p>
            <Field label="Archivo .cer">
              <input
                required
                type="file"
                accept=".cer"
                onChange={(e) => setCertificate(e.target.files?.[0] ?? null)}
                className={`${INPUT} py-2`}
              />
            </Field>
            <Field label="Archivo .key">
              <input
                required
                type="file"
                accept=".key"
                onChange={(e) => setPrivateKey(e.target.files?.[0] ?? null)}
                className={`${INPUT} py-2`}
              />
            </Field>
            <Field label="Contraseña del sello digital">
              <input
                required
                type="password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={INPUT}
              />
            </Field>
          </Card>
        ) : (
          <Notice kind="warn">El dueño o gerente debe subir el sello digital.</Notice>
        )}
        <section className="rounded-xl border border-[#DFE5E8] bg-white p-5">
          <h2 className="mb-2 text-base font-bold">Timbres</h2>
          <Facts
            rows={[
              ['Usados este mes', `${used} de ${quota}`],
              ['Extra disponibles', extra],
            ]}
          />
          <p className="mt-2 text-xs text-[#48606A]">
            Cada factura usa un timbre, aunque después se cancele.
          </p>
        </section>
      </div>
    </div>
  );
}
