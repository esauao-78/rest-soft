'use client';

import { useState } from 'react';
import type { EmailSender, EmailState } from '@mesa-norte/contracts';
import { BUTTON, Field, FormDialog, INPUT, Notice } from '@/components/suite/kit';
import { suiteApi } from '@/lib/suite-api';

const LINK = 'font-semibold text-[#134B9A] underline';

/** Cuenta de Mailjet del restaurante: primero las claves, después quién envía */
export function EmailConnectionForm({
  branchId,
  state,
  onSaved,
}: {
  branchId: string;
  state: EmailState;
  onSaved: (state: EmailState, message: string) => void;
}) {
  const { connection } = state;
  const [keys, setKeys] = useState({ apiKey: '', apiSecret: '' });
  const [senders, setSenders] = useState<EmailSender[] | null>(null);
  const [form, setForm] = useState({
    fromEmail: connection?.fromEmail ?? '',
    fromName: connection?.fromName ?? state.business,
    replyTo: connection?.replyTo ?? '',
    address: connection?.address ?? '',
  });
  const [domainUser, setDomainUser] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  if (!state.isOwner) {
    return (
      <Notice kind="warn">
        {connection
          ? `Los correos salen de ${connection.fromEmail}. Solo el Dueño puede cambiar esta cuenta.`
          : 'El Dueño del restaurante debe conectar la cuenta de Mailjet.'}
      </Notice>
    );
  }
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo conectar. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };
  const readSenders = () =>
    run(async () => {
      const found = (await suiteApi.emailSenders(branchId, keys)).senders;
      setSenders(found);
      const current = found.find((s) => s.email === form.fromEmail);
      if (!current) {
        const domain = found.find((s) => form.fromEmail.endsWith(s.email.replace('*', '')));
        const pick = (form.fromEmail && domain) || found[0];
        setForm((prev) => ({ ...prev, fromEmail: pick?.email ?? '' }));
        if (pick === domain && domain) setDomainUser(form.fromEmail.split('@')[0]!);
      }
    });
  const isDomain = form.fromEmail.startsWith('*');
  const save = () =>
    run(async () => {
      const fromEmail = isDomain ? form.fromEmail.replace('*', domainUser.trim()) : form.fromEmail;
      const next = await suiteApi.connectEmail(branchId, { ...keys, ...form, fromEmail });
      onSaved(next, `Listo: tus correos saldrán de ${fromEmail}.`);
      setKeys({ apiKey: '', apiSecret: '' });
      setSenders(null);
    });

  return (
    <div className="max-w-2xl space-y-4">
      {connection && !senders && (
        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 text-sm">
          <h2 className="text-base font-bold">Mailjet conectado</h2>
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[170px_1fr]">
            {[
              ['Envía', `${connection.fromName} · ${connection.fromEmail}`],
              ['Respuestas a', connection.replyTo || connection.fromEmail],
              ['Dirección al pie', connection.address],
              ['Clave', connection.maskedKey],
            ].map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-[#48606A]">{label}</dt>
                <dd className="mb-2 break-words font-semibold sm:mb-0">{value}</dd>
              </div>
            ))}
          </dl>
          {!connection.tracking && <Notice kind="warn">{connection.trackingDetail}</Notice>}
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void readSenders()} className={BUTTON.plain}>
              {busy ? 'Un momento…' : 'Cambiar datos'}
            </button>
            <button type="button" disabled={busy} onClick={() => setLeaving(true)} className={BUTTON.danger}>
              Desconectar
            </button>
          </div>
        </section>
      )}

      {!connection && !senders && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void readSenders();
          }}
          className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4"
        >
          <h2 className="text-base font-bold">Conecta tu cuenta de Mailjet</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>
              Crea tu cuenta en{' '}
              <a href="https://www.mailjet.com/" target="_blank" rel="noreferrer" className={LINK}>
                mailjet.com
              </a>
              . El costo y el límite de envíos dependen del plan que elijas ahí.
            </li>
            <li>
              En{' '}
              <a href="https://app.mailjet.com/account/sender" target="_blank" rel="noreferrer" className={LINK}>
                Remitentes y dominios
              </a>{' '}
              verifica el correo que enviará. Con un correo de tu propio dominio es más difícil que
              caiga en no deseados que con uno de Gmail u Outlook.
            </li>
            <li>
              En{' '}
              <a href="https://app.mailjet.com/account/apikeys" target="_blank" rel="noreferrer" className={LINK}>
                Claves API
              </a>{' '}
              copia las dos claves y pégalas aquí.
            </li>
          </ol>
          <Field label="API Key">
            <input
              required
              autoComplete="off"
              spellCheck={false}
              value={keys.apiKey}
              onChange={(e) => setKeys({ ...keys, apiKey: e.target.value })}
              className={INPUT}
            />
          </Field>
          <Field label="Secret Key" hint="Se guarda cifrada y no se vuelve a mostrar.">
            <input
              required
              type="password"
              autoComplete="off"
              value={keys.apiSecret}
              onChange={(e) => setKeys({ ...keys, apiSecret: e.target.value })}
              className={INPUT}
            />
          </Field>
          {error && <Notice kind="error">{error}</Notice>}
          <button type="submit" disabled={busy} className={BUTTON.primary}>
            {busy ? 'Revisando…' : 'Continuar'}
          </button>
        </form>
      )}

      {senders && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-4"
        >
          <h2 className="text-base font-bold">Quién envía</h2>
          {senders.length === 0 ? (
            <Notice kind="warn">
              Tu cuenta todavía no tiene un correo verificado.{' '}
              <a href="https://app.mailjet.com/account/sender" target="_blank" rel="noreferrer" className={LINK}>
                Verifícalo en Mailjet
              </a>{' '}
              y vuelve a intentar.
            </Notice>
          ) : (
            <>
              <Field label="Correo que envía" hint="Aparecen los que ya verificaste en Mailjet.">
                <select
                  value={form.fromEmail}
                  onChange={(e) => setForm({ ...form, fromEmail: e.target.value })}
                  className={INPUT}
                >
                  {senders.map((s) => (
                    <option key={s.email} value={s.email}>
                      {s.email.startsWith('*') ? `Cualquiera de ${s.email.slice(2)}` : s.email}
                    </option>
                  ))}
                </select>
              </Field>
              {isDomain && (
                <Field label={`Antes de ${form.fromEmail.slice(1)}`}>
                  <input
                    required
                    pattern="[A-Za-z0-9._\-]+"
                    value={domainUser}
                    onChange={(e) => setDomainUser(e.target.value)}
                    placeholder="hola"
                    className={INPUT}
                  />
                </Field>
              )}
              <Field label="Nombre que ven tus clientes">
                <input
                  required
                  minLength={2}
                  maxLength={60}
                  value={form.fromName}
                  onChange={(e) => setForm({ ...form, fromName: e.target.value })}
                  className={INPUT}
                />
              </Field>
              <Field label="Correo para recibir respuestas (opcional)">
                <input
                  type="email"
                  value={form.replyTo}
                  onChange={(e) => setForm({ ...form, replyTo: e.target.value })}
                  className={INPUT}
                />
              </Field>
              <Field label="Dirección del negocio" hint="Aparece al pie de cada correo.">
                <input
                  required
                  minLength={8}
                  maxLength={200}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className={INPUT}
                />
              </Field>
              <p className="text-sm text-[#48606A]">
                Al guardar, Restia pide a Mailjet que le avise de aperturas, clics, rebotes y bajas. Si
                tu cuenta ya manda esos avisos a otro sistema, no se cambian.
              </p>
            </>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex flex-wrap gap-2">
            {senders.length > 0 && (
              <button type="submit" disabled={busy} className={BUTTON.primary}>
                {busy ? 'Guardando…' : 'Guardar conexión'}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => setSenders(null)} className={BUTTON.plain}>
              Regresar
            </button>
          </div>
        </form>
      )}
      {leaving && (
        <FormDialog
          title="Desconectar Mailjet"
          submitLabel="Desconectar"
          danger
          onSubmit={async () =>
            onSaved(await suiteApi.disconnectEmail(branchId), 'Mailjet quedó desconectado.')
          }
          onClose={() => setLeaving(false)}
        >
          <p className="text-sm">
            Los correos programados y los de tus flujos dejan de salir. Tus borradores y resultados se
            conservan.
          </p>
        </FormDialog>
      )}
    </div>
  );
}
