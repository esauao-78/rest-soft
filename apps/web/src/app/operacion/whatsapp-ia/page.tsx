'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bot, RefreshCw } from 'lucide-react';
import {
  AI_AGENT_ROLE_LABELS,
  formatMxn,
  type AiAccountState,
  type AiAgentRole,
  type AiUsageMetric,
  type MetaSignupOffer,
  type OwnerAssistantState,
  type SpecialistAgentResponse,
  type WhatsAppBotConfig,
  type WhatsAppConversation,
  type WhatsAppReceptionSetup,
} from '@mesa-norte/contracts';
import { AiAccountCard } from '@/components/ai/AiAccountCard';
import { useBranchSession, useUrlTab } from '@/components/suite/hooks';
import { Badge, BUTTON, HEADER_LINK, Notice, SuiteShell, Tabs } from '@/components/suite/kit';
import { AssistantSettings } from '@/components/whatsapp/AssistantSettings';
import { Connection } from '@/components/whatsapp/Connection';
import { Inbox } from '@/components/whatsapp/Inbox';
import { OwnerAssistant } from '@/components/whatsapp/OwnerAssistant';
import { needsPerson } from '@/components/whatsapp/conversations';
import { apiClient } from '@/lib/api-client';

const TABS = ['bandeja', 'conexion', 'asistente', 'propietario', 'agentes'] as const;
type Tab = (typeof TABS)[number];
const POLL_MS = 8000;
const AGENT_HINT = {
  gerencia: 'Ventas de hoy, de ayer y de los últimos 30 días',
  compras: 'Ingredientes que están bajo su mínimo',
  marketing: 'Clientes a los que puedes escribir',
  auditoria: 'Diferencias de caja y correcciones',
};

interface State {
  config: WhatsAppBotConfig;
  conversations: WhatsAppConversation[];
  metrics: AiUsageMetric[];
  account: AiAccountState;
  reception?: WhatsAppReceptionSetup | null;
  metaSignup?: MetaSignupOffer | null;
  ownerAssistant?: OwnerAssistantState | null;
}

/** El número está listo para recibir y contestar mensajes */
function isConnected(config: WhatsAppBotConfig): boolean {
  return config.whatsappProvider === 'evolution_api'
    ? config.qrSession?.status === 'connected' && config.qrSession.mode === 'evolution_live'
    : Boolean(
        config.metaTokenConfigured &&
          (config.metaAppSecretConfigured || config.metaViaRestia) &&
          config.metaPhoneNumberId,
      );
}

export default function WhatsappIaPage() {
  const { branchId, label, session, error: sessionError } = useBranchSession();
  const [tab, setTab] = useUrlTab<Tab>(TABS, 'bandeja');
  const [state, setState] = useState<State | null>(null);
  const [agentOutput, setAgentOutput] = useState<SpecialistAgentResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (branchId) setState(await apiClient.getBranchAiWhatsapp(branchId));
  }, [branchId]);

  useEffect(() => {
    let active = true;
    load().catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'No se pudo cargar WhatsApp.');
    });
    // Los mensajes llegan mientras la pantalla está abierta; un fallo pasajero no se muestra
    const timer = window.setInterval(() => {
      if (!document.hidden) void load().catch(() => undefined);
    }, POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [load]);

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      await load();
      if (done) setNotice(done);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Algo salió mal. Intenta de nuevo.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const runAgent = (role: Exclude<AiAgentRole, 'recepcion'>) =>
    run(async () => {
      setAgentOutput((await apiClient.runSpecialistAgent(branchId!, { agentRole: role })).result);
    });

  const isAdmin = session?.role === 'owner' || session?.role === 'manager';
  const waiting = state?.conversations.filter(needsPerson).length ?? 0;
  const connected = state ? isConnected(state.config) : false;
  const botOn = Boolean(state?.config.autoReply);
  const aiStopped = Boolean(state && !state.account.activeSource && !state.account.simulated);

  return (
    <SuiteShell
      title="WhatsApp y asistente"
      label={label}
      actions={
        <button type="button" className={HEADER_LINK} onClick={() => void run(async () => null)}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Actualizar
        </button>
      }
    >
      {(error ?? sessionError) && (
        <Notice kind="error" onClose={error ? () => setError(null) : undefined}>
          {error ?? sessionError}
        </Notice>
      )}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}

      {state && branchId && (
        <>
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold">
                  {botOn ? 'El asistente contesta a tus clientes' : 'El asistente está apagado'}
                </h2>
                <Badge tone={connected ? 'ok' : 'warn'}>
                  {connected ? 'WhatsApp conectado' : 'WhatsApp sin conectar'}
                </Badge>
              </div>
              <p className="text-sm text-[#48606A]">
                {!connected
                  ? 'Primero conecta tu número en la pestaña Conexión.'
                  : botOn
                    ? 'Responde preguntas, toma pedidos y te pasa la conversación cuando hace falta.'
                    : 'Los mensajes llegan a la bandeja y los contesta tu equipo.'}
                {connected &&
                  (state.config.lastInboundAt
                    ? ` Último mensaje recibido: ${new Date(state.config.lastInboundAt).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short', hour12: false })}.`
                    : ' Todavía no llega ningún mensaje: escríbele desde otro celular para probar.')}
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                disabled={busy || (!connected && !botOn)}
                className={botOn ? BUTTON.plain : BUTTON.primary}
                onClick={() =>
                  void run(
                    () => apiClient.updateWhatsAppConfig(branchId, { autoReply: !botOn }),
                    botOn
                      ? 'Asistente apagado.'
                      : 'Asistente encendido: contestará a cualquiera que escriba a este número.',
                  )
                }
              >
                {botOn ? 'Apagar asistente' : 'Encender asistente'}
              </button>
            )}
          </section>

          {aiStopped && (
            <Notice kind="warn">
              No hay créditos ni clave de IA, así que el asistente pasa cada conversación a tu
              equipo. Agrega una clave en la pestaña Asistente.
            </Notice>
          )}

          <Tabs
            label="Secciones de WhatsApp"
            value={tab}
            onChange={setTab}
            tabs={[
              ['bandeja', waiting > 0 ? `Bandeja (${waiting} por atender)` : 'Bandeja'],
              ['conexion', 'Conexión'],
              ['asistente', 'Asistente'],
              ...(state.ownerAssistant ? [['propietario', 'Propietario'] as const] : []),
              ['agentes', 'Análisis del negocio'],
            ]}
          />

          {tab === 'bandeja' && (
            <Inbox
              branchId={branchId}
              conversations={state.conversations}
              botOn={botOn}
              onChanged={load}
            />
          )}
          {tab === 'conexion' && (
            <Connection
              branchId={branchId}
              config={state.config}
              metaSignup={state.metaSignup ?? null}
              reception={state.reception ?? null}
              busy={busy}
              run={run}
            />
          )}
          {tab === 'asistente' && (
            <div className="space-y-4">
              {isAdmin && (
                <AssistantSettings
                  branchId={branchId}
                  config={state.config}
                  metrics={state.metrics}
                  hasVoiceKey={state.account.keys.some(
                    (k) => k.provider === 'elevenlabs' && k.configured,
                  )}
                  busy={busy}
                  run={run}
                />
              )}
              <AiAccountCard
                account={state.account}
                onSaveKey={async (provider, key) => {
                  await apiClient.updateAiProviderKey(branchId, provider, key);
                  await load();
                }}
              />
            </div>
          )}
          {tab === 'propietario' &&
            (state.ownerAssistant ? (
              <OwnerAssistant
                branchId={branchId}
                state={state.ownerAssistant}
                connected={connected}
                botOn={botOn}
                aiStopped={aiStopped}
                usesMeta={state.config.whatsappProvider === 'whatsapp_cloud_api'}
                busy={busy}
                run={run}
              />
            ) : (
              <Notice kind="warn">Solo el Dueño puede ver y configurar esta sección.</Notice>
            ))}
          {tab === 'agentes' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(['gerencia', 'compras', 'marketing', 'auditoria'] as const).map((role) => (
                  <button
                    key={role}
                    type="button"
                    disabled={busy}
                    onClick={() => void runAgent(role)}
                    className="flex flex-col items-start gap-1.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-left hover:border-[#103D40]"
                  >
                    <Bot className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                    <strong className="text-sm">{AI_AGENT_ROLE_LABELS[role]}</strong>
                    <span className="text-xs text-[#48606A]">
                      {AGENT_HINT[role]}
                    </span>
                  </button>
                ))}
              </div>

              {agentOutput && (
                <div className="space-y-3 rounded-xl border-2 border-[#103D40] bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-[#103D40]">
                      {AI_AGENT_ROLE_LABELS[agentOutput.agentRole]}
                    </h2>
                    <span className="rounded-full bg-[#EAF2FF] px-3 py-1 text-xs font-bold text-[#134B9A]">
                      {agentOutput.requiresHumanApproval
                        ? 'Sujeto a revisión / aprobación humana'
                        : 'Consulta verificada'}
                    </span>
                  </div>
                  <p className="text-sm text-[#162A32]">{agentOutput.summary}</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {agentOutput.dataPoints.map((d, idx) => (
                      <div key={idx} className="rounded-lg bg-[#F6F7F9] p-3 text-xs">
                        <div className="text-[#48606A]">{d.label}</div>
                        <div className="font-mono text-sm font-extrabold">{d.value}</div>
                      </div>
                    ))}
                  </div>
                  <div className="text-[11px] text-[#48606A]">
                    Costo estimado:{' '}
                    {formatMxn(agentOutput.estimatedCostCents)}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {!state && !error && !sessionError && (
        <p className="p-8 text-center text-sm text-[#48606A]">Cargando WhatsApp…</p>
      )}
    </SuiteShell>
  );
}
