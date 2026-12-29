'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  EMAIL_CAMPAIGN_LABELS,
  type EmailCampaignSummary,
  type EmailRecipient,
  type EmailState,
} from '@mesa-norte/contracts';
import { formatDateMx } from '@/components/common/DateInputMx';
import { EmailConnectionForm } from '@/components/email/EmailConnectionForm';
import { EmailEditor } from '@/components/email/EmailEditor';
import { Badge, BUTTON, DataTable, FormDialog, Notice, Tabs, type Column } from '@/components/suite/kit';
import { useResource, useUrlTab } from '@/components/suite/hooks';
import { suiteApi } from '@/lib/suite-api';

type Screen =
  | { name: 'lista' }
  | { name: 'editor'; campaign: EmailCampaignSummary | null; copy: EmailCampaignSummary | null }
  | { name: 'resultado'; id: string };

const TONE = {
  borrador: 'muted',
  programada: 'info',
  enviando: 'info',
  detenida: 'warn',
  enviada: 'ok',
} as const;
const whenText = (iso: string) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
const share = (part: number, total: number) => (total > 0 ? ` (${Math.round((part / total) * 100)}%)` : '');

export function EmailsPanel({ branchId }: { branchId: string }) {
  const { data, error, reload } = useResource(branchId, () => suiteApi.email(branchId));
  const [tab, setTab] = useUrlTab(['campanas', 'conexion'] as const, 'campanas');
  const [screen, setScreen] = useState<Screen>({ name: 'lista' });
  const [removing, setRemoving] = useState<EmailCampaignSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const sending = data?.campaigns.some((c) => c.status === 'enviando') ?? false;
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => void reload(), 10_000);
    return () => clearInterval(timer);
  }, [sending, reload]);

  if (!data) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="p-8 text-center text-sm text-[#48606A]">Cargando correos…</p>
    );
  }
  const change = async (c: EmailCampaignSummary, action: 'cancelar' | 'detener' | 'continuar') => {
    setBusy(true);
    setMessage(null);
    try {
      await suiteApi.changeEmailCampaign(branchId, c.id, action);
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo cambiar.' });
    } finally {
      await reload();
      setBusy(false);
    }
  };

  if (screen.name === 'editor') {
    return (
      <EmailEditor
        branchId={branchId}
        state={data}
        campaign={screen.campaign}
        copy={screen.copy}
        onReload={reload}
        onDone={(text) => {
          setScreen({ name: 'lista' });
          setMessage({ kind: 'ok', text });
          void reload();
        }}
        onCancel={() => {
          setScreen({ name: 'lista' });
          void reload();
        }}
      />
    );
  }
  const shown = screen.name === 'resultado' && data.campaigns.find((c) => c.id === screen.id);
  if (shown) {
    return (
      <CampaignResult
        branchId={branchId}
        campaign={shown}
        tracking={data.connection?.tracking ?? false}
        onBack={() => setScreen({ name: 'lista' })}
      />
    );
  }

  return (
    <div className="space-y-4">
      {error && <Notice kind="error">{error}</Notice>}
      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      <Tabs
        label="Secciones"
        value={tab}
        onChange={setTab}
        tabs={[
          ['campanas', 'Campañas'],
          ['conexion', 'Conexión'],
        ]}
      />
      {tab === 'conexion' ? (
        <EmailConnectionForm
          key={data.connection?.connectedAt ?? 'sin'}
          branchId={branchId}
          state={data}
          onSaved={(_: EmailState, text) => {
            setMessage({ kind: 'ok', text });
            void reload();
          }}
        />
      ) : (
        <>
          {!data.connection && (
            <Notice kind="warn">
              Para enviar correos conecta tu cuenta de Mailjet.{' '}
              <button
                type="button"
                onClick={() => setTab('conexion')}
                className="min-h-[24px] font-semibold underline"
              >
                Conectar Mailjet
              </button>
            </Notice>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setScreen({ name: 'editor', campaign: null, copy: null })}
              className={BUTTON.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Crear correo
            </button>
            <p className="text-sm text-[#48606A]">
              {data.reach.todos === 1
                ? '1 cliente acepta correos.'
                : `${data.reach.todos} clientes aceptan correos.`}
            </p>
          </div>
          {data.campaigns.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
              Escribe un correo, elige a qué clientes y envíalo ahora o en otra fecha. Aquí verás
              cuántos lo abrieron.
            </p>
          ) : (
            <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
              {data.campaigns.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="break-words text-sm font-bold">{c.name}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#48606A]">
                      <Badge tone={TONE[c.status]}>{EMAIL_CAMPAIGN_LABELS[c.status]}</Badge>
                      {c.scheduledFor && (
                        <span>
                          {formatDateMx(c.scheduledFor)} a las {c.scheduledFor.slice(11)}
                        </span>
                      )}
                      {c.startedAt && (
                        <>
                          <span>{whenText(c.startedAt)}</span>
                          <span>
                            {c.stats.sent} de {c.stats.total} enviados
                          </span>
                          {c.stats.opened > 0 && (
                            <span>
                              {c.stats.opened} abiertos{share(c.stats.opened, c.stats.sent)}
                            </span>
                          )}
                        </>
                      )}
                    </p>
                    {c.detail && <p className="mt-1 text-sm text-[#8C4300]">{c.detail}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {c.status === 'borrador' && (
                      <button
                        type="button"
                        onClick={() => setScreen({ name: 'editor', campaign: c, copy: null })}
                        aria-label={`Editar ${c.name}`}
                        className={BUTTON.plain}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        Editar
                      </button>
                    )}
                    {c.status === 'programada' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void change(c, 'cancelar')}
                        className={BUTTON.plain}
                      >
                        Cancelar programación
                      </button>
                    )}
                    {c.status === 'enviando' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void change(c, 'detener')}
                        className={BUTTON.plain}
                      >
                        Detener
                      </button>
                    )}
                    {c.status === 'detenida' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void change(c, 'continuar')}
                        className={BUTTON.plain}
                      >
                        Continuar envío
                      </button>
                    )}
                    {c.startedAt && (
                      <button
                        type="button"
                        onClick={() => setScreen({ name: 'resultado', id: c.id })}
                        aria-label={`Resultados de ${c.name}`}
                        className={BUTTON.plain}
                      >
                        Resultados
                      </button>
                    )}
                    {c.status !== 'borrador' && (
                      <button
                        type="button"
                        onClick={() => setScreen({ name: 'editor', campaign: null, copy: c })}
                        aria-label={`Hacer una copia de ${c.name}`}
                        className={BUTTON.plain}
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        Copiar
                      </button>
                    )}
                    {c.status !== 'enviando' && (
                      <button
                        type="button"
                        onClick={() => setRemoving(c)}
                        aria-label={`Eliminar ${c.name}`}
                        className={BUTTON.danger}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {removing && (
        <FormDialog
          title="Eliminar correo"
          submitLabel="Eliminar"
          danger
          onSubmit={async () => {
            await suiteApi.deleteEmailCampaign(branchId, removing.id);
            await reload();
            setMessage({ kind: 'ok', text: `«${removing.name}» se eliminó.` });
          }}
          onClose={() => setRemoving(null)}
        >
          <p className="text-sm">
            Se elimina «{removing.name}»
            {removing.startedAt ? ' con sus resultados. Los correos ya enviados no se borran' : ''}. No se
            puede deshacer.
          </p>
        </FormDialog>
      )}
    </div>
  );
}

const RESULT: Record<EmailRecipient['status'], string> = {
  pendiente: 'Pendiente',
  enviando: 'Enviando',
  enviado: 'Enviado',
  omitido: 'No se envió',
  fallido: 'Falló',
};
const resultOf = (r: EmailRecipient) =>
  r.unsubscribed
    ? 'Se dio de baja'
    : r.bounced
      ? 'Rebotó'
      : r.clicked
        ? 'Tocó un enlace'
        : r.opened
          ? 'Abrió'
          : RESULT[r.status];
const COLUMNS: Array<Column<EmailRecipient>> = [
  { label: 'Cliente', value: (r) => r.name || 'Cliente eliminado' },
  { label: 'Correo', value: (r) => r.email, wide: true },
  {
    label: 'Resultado',
    value: resultOf,
    render: (r) => (
      <div className="space-y-1">
        <Badge
          tone={
            r.status === 'fallido' || r.bounced
              ? 'error'
              : r.unsubscribed || r.status === 'omitido'
                ? 'warn'
                : r.opened
                  ? 'ok'
                  : 'muted'
          }
        >
          {resultOf(r)}
        </Badge>
        {r.detail && <p className="max-w-xs text-xs text-[#48606A]">{r.detail}</p>}
      </div>
    ),
  },
];

function CampaignResult({
  branchId,
  campaign,
  tracking,
  onBack,
}: {
  branchId: string;
  campaign: EmailCampaignSummary;
  tracking: boolean;
  onBack: () => void;
}) {
  const { stats } = campaign;
  const { data, error, loading } = useResource(`${campaign.id}:${stats.sent}`, () =>
    suiteApi.emailRecipients(branchId, campaign.id),
  );
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={BUTTON.plain}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Todos los correos
      </button>
      <h2 className="break-words text-lg font-bold">{campaign.name}</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {(
          [
            ['Enviados', `${stats.sent} de ${stats.total}`],
            ['Abiertos', `${stats.opened}${share(stats.opened, stats.sent)}`],
            ['Tocaron un enlace', `${stats.clicked}${share(stats.clicked, stats.sent)}`],
            ['Rebotaron', String(stats.bounced)],
            ['Se dieron de baja', String(stats.unsubscribed)],
            ['No salieron', String(stats.failed + stats.skipped)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl border border-[#DFE5E8] bg-white p-3">
            <dt className="text-xs text-[#48606A]">{label}</dt>
            <dd className="text-lg font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-[#48606A]">
        {tracking
          ? 'Las aperturas son aproximadas: algunos programas de correo las ocultan y otros las marcan solos.'
          : 'Las aperturas, los clics y los rebotes no se están registrando. Revisa la pestaña Conexión.'}
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      <DataTable
        rows={data?.recipients ?? []}
        columns={COLUMNS}
        rowKey={(r) => r.customerId || r.email}
        loading={loading}
        empty="La lista de quién lo recibió se borra a los 100 días. Las cifras se conservan."
      />
    </div>
  );
}
