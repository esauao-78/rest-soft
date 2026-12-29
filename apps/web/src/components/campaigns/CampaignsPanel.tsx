'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  CAMPAIGN_CHANNEL_LABELS,
  EMAIL_CAMPAIGN_LABELS,
  type CampaignRecipient,
  type MessageCampaignSummary,
} from '@mesa-norte/contracts';
import { CampaignEditor } from '@/components/campaigns/CampaignEditor';
import { LinksTab } from '@/components/campaigns/LinksTab';
import { ReportTab } from '@/components/campaigns/ReportTab';
import { SocialConnectionForm } from '@/components/campaigns/SocialConnectionForm';
import { formatDateMx } from '@/components/common/DateInputMx';
import { Badge, BUTTON, DataTable, FormDialog, Kpis, Notice, Tabs, type Column } from '@/components/suite/kit';
import { useResource, useUrlTab } from '@/components/suite/hooks';
import { suiteApi } from '@/lib/suite-api';

type Screen =
  | { name: 'lista' }
  | { name: 'editor'; campaign: MessageCampaignSummary | null; copy: MessageCampaignSummary | null }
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

export function CampaignsPanel({ branchId }: { branchId: string }) {
  const { data, error, reload } = useResource(branchId, () => suiteApi.campaigns(branchId));
  const [tab, setTab] = useUrlTab(['campanas', 'enlaces', 'ventas', 'conexion'] as const, 'campanas');
  const [screen, setScreen] = useState<Screen>({ name: 'lista' });
  const [removing, setRemoving] = useState<MessageCampaignSummary | null>(null);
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
      <p className="p-8 text-center text-sm text-[#48606A]">Cargando campañas…</p>
    );
  }
  const change = async (c: MessageCampaignSummary, action: 'cancelar' | 'detener' | 'continuar') => {
    setBusy(true);
    setMessage(null);
    try {
      await suiteApi.changeCampaign(branchId, c.id, action);
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'No se pudo cambiar.' });
    } finally {
      await reload();
      setBusy(false);
    }
  };

  if (screen.name === 'editor') {
    return (
      <CampaignEditor
        branchId={branchId}
        state={data}
        campaign={screen.campaign}
        copy={screen.copy}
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
        usesMeta={data.whatsapp.usesMeta}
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
          ['campanas', 'Mensajes'],
          ['enlaces', 'Enlaces'],
          ['ventas', 'Ventas generadas'],
          ['conexion', 'Instagram y Messenger'],
        ]}
      />
      {tab === 'conexion' && (
        <SocialConnectionForm branchId={branchId} isOwner={data.isOwner} onChanged={reload} />
      )}
      {tab === 'ventas' && <ReportTab branchId={branchId} />}
      {tab === 'enlaces' && <LinksTab branchId={branchId} state={data} onChanged={reload} />}
      {tab === 'campanas' && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setScreen({ name: 'editor', campaign: null, copy: null })}
              className={BUTTON.primary}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Crear campaña
            </button>
            <p className="text-sm text-[#48606A]">
              {data.reach.todos === 1
                ? '1 cliente acepta promociones por WhatsApp.'
                : `${data.reach.todos} clientes aceptan promociones por WhatsApp.`}
            </p>
          </div>
          {data.campaigns.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
              Escribe un mensaje, elige por dónde se envía y a quién. Después verás aquí cuántos lo
              recibieron y cuánto vendió.
            </p>
          ) : (
            <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
              {data.campaigns.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="break-words text-sm font-bold">{c.name}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#48606A]">
                      <Badge tone={TONE[c.status]}>{EMAIL_CAMPAIGN_LABELS[c.status]}</Badge>
                      <span>{CAMPAIGN_CHANNEL_LABELS[c.channel]}</span>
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
                        </>
                      )}
                      {c.link && c.link.visits > 0 && (
                        <span>
                          {c.link.visits} {c.link.visits === 1 ? 'visita' : 'visitas'}
                        </span>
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
                    {(
                      [
                        ['programada', 'cancelar', 'Cancelar programación'],
                        ['enviando', 'detener', 'Detener'],
                        ['detenida', 'continuar', 'Continuar envío'],
                      ] as const
                    )
                      .filter(([status]) => status === c.status)
                      .map(([, action, label]) => (
                        <button
                          key={action}
                          type="button"
                          disabled={busy}
                          onClick={() => void change(c, action)}
                          className={BUTTON.plain}
                        >
                          {label}
                        </button>
                      ))}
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
          title="Eliminar campaña"
          submitLabel="Eliminar"
          danger
          onSubmit={async () => {
            await suiteApi.deleteCampaign(branchId, removing.id);
            await reload();
            setMessage({ kind: 'ok', text: `«${removing.name}» se eliminó.` });
          }}
          onClose={() => setRemoving(null)}
        >
          <p className="text-sm">
            Se elimina «{removing.name}»
            {removing.startedAt &&
              '. Sus ventas salen del reporte y su enlace deja de abrir; los mensajes enviados no se borran'}
            . No se puede deshacer.
          </p>
        </FormDialog>
      )}
    </div>
  );
}

const RESULT: Record<CampaignRecipient['status'], string> = {
  pendiente: 'Pendiente',
  enviando: 'Enviando',
  enviado: 'Enviado',
  omitido: 'No se envió',
  fallido: 'Falló',
};
const resultOf = (r: CampaignRecipient) =>
  r.status !== 'enviado' ? RESULT[r.status] : r.read ? 'Leído' : r.delivered ? 'Entregado' : 'Enviado';
const COLUMNS: Array<Column<CampaignRecipient>> = [
  { label: 'Persona', value: (r) => r.name || 'Sin nombre' },
  { label: 'Teléfono', value: (r) => r.phone, wide: true },
  {
    label: 'Resultado',
    value: resultOf,
    render: (r) => (
      <div className="space-y-1">
        <Badge
          tone={
            r.status === 'fallido'
              ? 'error'
              : r.status === 'omitido'
                ? 'warn'
                : r.delivered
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
  usesMeta,
  onBack,
}: {
  branchId: string;
  campaign: MessageCampaignSummary;
  usesMeta: boolean;
  onBack: () => void;
}) {
  const { stats, link } = campaign;
  // Solo la API oficial de WhatsApp avisa si se entregó y se leyó
  const receipts = campaign.channel === 'whatsapp' && usesMeta;
  const { data, error, loading } = useResource(
    `${campaign.id}:${stats.sent}:${stats.failed}:${stats.delivered}:${stats.read}`,
    () => suiteApi.campaignRecipients(branchId, campaign.id),
  );
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className={BUTTON.plain}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Todas las campañas
      </button>
      <h2 className="break-words text-lg font-bold">{campaign.name}</h2>
      <Kpis
        items={[
          { label: 'Enviados', value: `${stats.sent} de ${stats.total}` },
          ...(receipts
            ? [
                { label: 'Entregados', value: String(stats.delivered) },
                { label: 'Leídos', value: String(stats.read) },
              ]
            : []),
          ...(link ? [{ label: 'Visitas al enlace', value: String(link.visits) }] : []),
          { label: 'No salieron', value: String(stats.failed + stats.skipped) },
        ]}
      />
      {error && <Notice kind="error">{error}</Notice>}
      <DataTable
        rows={data?.recipients ?? []}
        columns={COLUMNS}
        rowKey={(r) => r.id || `${r.at}${r.messageId}`}
        loading={loading}
        empty="La lista de quién lo recibió se borra a los 100 días. Las cifras se conservan."
      />
    </div>
  );
}
