'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { InvoiceMode, InvoicingMode, PlatformInvoicingSettings } from '@mesa-norte/contracts';
import { BUTTON, Field, INPUT, Notice } from '@/components/suite/kit';
import { invoicingApi } from '@/lib/invoicing-api';

const ACCOUNTS: ReadonlyArray<readonly [InvoiceMode, string]> = [
  ['test', 'Cuenta de prueba (sandbox)'],
  ['live', 'Cuenta real'],
];
const NO_PASSWORDS = { test: '', live: '' };

/** Plataforma: cuenta de Facturama con la que timbran todos los restaurantes */
export function PlatformInvoicingCard({
  platformToken,
  tenants,
}: {
  platformToken: string;
  tenants: ReadonlyArray<{ organizationId: string; organizationName: string }>;
}) {
  const [settings, setSettings] = useState<PlatformInvoicingSettings | null>(null);
  const [mode, setMode] = useState<InvoicingMode>('off');
  const [users, setUsers] = useState(NO_PASSWORDS);
  const [passwords, setPasswords] = useState(NO_PASSWORDS);
  const [organizationId, setOrganizationId] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const show = (next: PlatformInvoicingSettings) => {
    setSettings(next);
    setMode(next.mode);
    setUsers({ test: next.accounts.test.user, live: next.accounts.live.user });
    setPasswords(NO_PASSWORDS);
  };
  useEffect(() => {
    let active = true;
    invoicingApi
      .platform(platformToken)
      .then((res) => active && show(res))
      .catch(
        () =>
          active && setResult({ kind: 'error', text: 'No se pudo cargar la facturación.' }),
      );
    return () => {
      active = false;
    };
  }, [platformToken]);

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setResult(null);
    try {
      setResult({ kind: 'ok', text: await work() });
    } catch (err) {
      setResult({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo completar.' });
    } finally {
      setBusy(false);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const account = (key: InvoiceMode) => ({ user: users[key].trim(), password: passwords[key] });
      show(
        await invoicingApi.savePlatform(platformToken, {
          mode,
          accounts: { test: account('test'), live: account('live') },
        }),
      );
      return 'Facturación guardada.';
    });
  };

  return (
    <section
      aria-labelledby="platform-invoicing"
      className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4"
    >
      <div>
        <h2 id="platform-invoicing" className="text-base font-bold">
          Facturación de los restaurantes (Facturama)
        </h2>
        <p className="text-sm text-[#48606A]">
          Requiere el plan API Multiemisor. Cada restaurante sube su sello digital y los timbres se
          descuentan de tu cuenta.
        </p>
      </div>
      {settings && (
        <>
          <form onSubmit={save} className="space-y-4">
            <Field label="Estado">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as InvoicingMode)}
                className={INPUT}
              >
                <option value="off">Apagada</option>
                <option value="test">Prueba: las facturas no valen ante el SAT</option>
                <option value="live">Real</option>
              </select>
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              {ACCOUNTS.map(([key, title]) => {
                const saved = settings.accounts[key];
                return (
                  <fieldset key={key} className="space-y-3 rounded-lg border border-[#DFE5E8] p-3">
                    <legend className="px-1 text-sm font-bold">{title}</legend>
                    <Field label="Usuario">
                      <input
                        autoComplete="off"
                        value={users[key]}
                        onChange={(e) => setUsers({ ...users, [key]: e.target.value })}
                        className={INPUT}
                      />
                    </Field>
                    <Field label={saved.hasPassword ? 'Contraseña nueva (opcional)' : 'Contraseña'}>
                      <input
                        type="password"
                        autoComplete="new-password"
                        placeholder={saved.hasPassword ? 'Ya guardada' : ''}
                        value={passwords[key]}
                        onChange={(e) => setPasswords({ ...passwords, [key]: e.target.value })}
                        className={INPUT}
                      />
                    </Field>
                    <button
                      type="button"
                      disabled={busy || !saved.hasPassword}
                      onClick={() =>
                        void run(async () => {
                          await invoicingApi.testPlatform(platformToken, key);
                          return `Conexión correcta: ${title.toLowerCase()}.`;
                        })
                      }
                      className={BUTTON.plain}
                    >
                      Probar conexión guardada
                    </button>
                  </fieldset>
                );
              })}
            </div>
            <button type="submit" disabled={busy} className={BUTTON.primary}>
              Guardar facturación
            </button>
          </form>
          <form
            aria-label="Timbres extra"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const { extra } = await invoicingApi.addStamps(
                  platformToken,
                  organizationId,
                  Number(amount),
                );
                setAmount('');
                return `Timbres extra del restaurante: ${extra}.`;
              });
            }}
            className="grid items-end gap-3 border-t border-[#DFE5E8] pt-4 sm:grid-cols-[1fr_8rem_auto]"
          >
            <Field label="Timbres extra para">
              <select
                required
                value={organizationId}
                onChange={(e) => setOrganizationId(e.target.value)}
                className={INPUT}
              >
                <option value="">Elige un restaurante</option>
                {tenants.map((t) => (
                  <option key={t.organizationId} value={t.organizationId}>
                    {t.organizationName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Cantidad">
              <input
                required
                type="number"
                step={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={INPUT}
              />
            </Field>
            <button type="submit" disabled={busy} className={BUTTON.plain}>
              Agregar
            </button>
          </form>
        </>
      )}
      {result && <Notice kind={result.kind}>{result.text}</Notice>}
    </section>
  );
}
