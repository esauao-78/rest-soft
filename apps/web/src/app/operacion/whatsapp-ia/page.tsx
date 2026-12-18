'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  MessageSquare,
  Mic,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  AI_AGENT_ROLE_LABELS,
  formatMxn,
  type AiAgentRole,
  type AiUsageMetric,
  type LlmProviderKind,
  type SpecialistAgentResponse,
  type WhatsAppBotConfig,
  type WhatsAppConversation,
  type WhatsAppProviderKind,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

type WaTab = 'bandeja' | 'agentes' | 'config';

export default function WhatsappIaPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<WaTab>('bandeja');

  const [config, setConfig] = useState<WhatsAppBotConfig | null>(null);
  const [conversations, setConversations] = useState<WhatsAppConversation[]>([]);
  const [metrics, setMetrics] = useState<AiUsageMetric[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);

  // Simulador WhatsApp entrante
  const [simPhone, setSimPhone] = useState('+526691002001');
  const [simName, setSimName] = useState('Héctor Sinaloa');
  const [simText, setSimText] = useState('');
  const [humanReply, setHumanReply] = useState('');

  // Agentes especializados
  const [agentOutput, setAgentOutput] = useState<SpecialistAgentResponse | null>(null);

  // Configuración
  const [cfgProvider, setCfgProvider] = useState<WhatsAppProviderKind>('whatsapp_cloud_api');
  const [cfgLlm, setCfgLlm] = useState<LlmProviderKind>('gemini');
  const [cfgPhone, setCfgPhone] = useState('');
  const [cfgSecret, setCfgSecret] = useState('');
  const [cfgBudgetMxn, setCfgBudgetMxn] = useState('500');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getBranchAiWhatsapp(targetBranchId);
    setConfig(res.config);
    setConversations(res.conversations);
    setMetrics(res.metrics);
    setCfgProvider(res.config.whatsappProvider);
    setCfgLlm(res.config.llmProvider);
    setCfgPhone(res.config.phoneNumber);
    setCfgBudgetMxn(String(Math.round(res.config.monthlyBudgetCents / 100)));
    setSelectedConvId((prev) =>
      prev && res.conversations.some((c) => c.id === prev)
        ? prev
        : (res.conversations[0]?.id ?? null),
    );
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) {
          setError('No tienes sucursales asignadas.');
          setLoading(false);
          return;
        }
        setBranchId(branch.id);
        setBranchLabel(`${me.session.organization.name} · ${branch.name}`);
        await loadAll(branch.id);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Inicia sesión para gestionar WhatsApp y Agentes de IA.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) ?? null,
    [conversations, selectedConvId],
  );

  const handleSendInbound = async (params: {
    content: string;
    kind: 'text' | 'audio_transcript' | 'image_receipt';
    eventId?: string;
  }) => {
    if (!branchId || !params.content.trim()) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.sendInboundWhatsApp(branchId, {
        eventId: params.eventId ?? `wa-ui-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        customerPhone: simPhone.trim(),
        customerName: simName.trim(),
        kind: params.kind,
        content: params.content.trim(),
      });
      setSimText('');
      await loadAll(branchId);
      setSelectedConvId(res.conversation.id);
      if (res.duplicateIgnored) {
        setNotice('Evento duplicado ignorado (no duplica pedido ni respuesta).');
      } else if (!res.botReplied) {
        setNotice('Conversación en control humano: el bot permaneció en silencio.');
      } else if (res.createdOrderId) {
        setNotice(`Pedido confirmado y creado (${res.conversation.confirmedOrderFolio}).`);
      } else {
        setNotice('Mensaje procesado por Agente de Recepción.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo procesar el mensaje.');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePause = async (conv: WhatsAppConversation) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.toggleWhatsAppBotPause(branchId, conv.id, !conv.botPaused);
      await loadAll(branchId);
      setNotice(
        !conv.botPaused
          ? 'Control humano activado: el bot dejará de responder automáticamente.'
          : 'Bot reactivado en esta conversación.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar control.');
    } finally {
      setBusy(false);
    }
  };

  const handleHumanReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !selectedConv || !humanReply.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await apiClient.sendWhatsAppHumanReply(branchId, selectedConv.id, humanReply.trim());
      setHumanReply('');
      await loadAll(branchId);
      setNotice('Respuesta humana enviada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar respuesta.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunAgent = async (role: Exclude<AiAgentRole, 'recepcion'>) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.runSpecialistAgent(branchId, { agentRole: role });
      setAgentOutput(res.result);
      await loadAll(branchId);
      setNotice(`Agente ${AI_AGENT_ROLE_LABELS[role]} ejecutado con herramientas tipadas.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ejecutar el agente.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.updateWhatsAppConfig(branchId, {
        whatsappProvider: cfgProvider,
        llmProvider: cfgLlm,
        phoneNumber: cfgPhone,
        rawSecret: cfgSecret.trim() || undefined,
        monthlyBudgetCents: Math.round((Number.parseFloat(cfgBudgetMxn) || 500) * 100),
      });
      setCfgSecret('');
      await loadAll(branchId);
      setNotice('Configuración cifrada de WhatsApp e IA guardada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar configuración.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Mesas</span>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold">
              WhatsApp y Agentes de IA · Fase 12
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>
        {branchId && (
          <button
            type="button"
            onClick={() => void loadAll(branchId)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        )}
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        <div
          role="tablist"
          aria-label="Secciones de WhatsApp e IA"
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bandeja'}
            onClick={() => setActiveTab('bandeja')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'bandeja'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
            <span>Bandeja WhatsApp ({conversations.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'agentes'}
            onClick={() => setActiveTab('agentes')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'agentes'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Agentes Internos (4)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'config'}
            onClick={() => setActiveTab('config')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'config'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            <span>Configuración, Presupuesto y Métricas</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando bandeja WhatsApp y agentes de IA...
          </div>
        ) : activeTab === 'bandeja' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Simulador de entrada y lista de chats */}
            <section className="space-y-4 lg:col-span-5">
              <div className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Simular mensaje / nota de voz entrante
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={simPhone}
                    onChange={(e) => setSimPhone(e.target.value)}
                    placeholder="Teléfono"
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 font-mono text-xs"
                  />
                  <input
                    type="text"
                    value={simName}
                    onChange={(e) => setSimName(e.target.value)}
                    placeholder="Nombre"
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleSendInbound({
                        kind: 'audio_transcript',
                        content: 'Dos California, uno sin aguacate, y un refresco',
                      })
                    }
                    className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#103D40] px-2.5 text-[11px] font-bold text-white"
                  >
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Simular audio «Dos California...»</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleSendInbound({
                        kind: 'text',
                        content: 'Confirmo',
                        eventId: `confirm-fixed-${simPhone}`,
                      })
                    }
                    className="h-9 rounded-lg bg-[#BD400D] px-2.5 text-[11px] font-bold text-white"
                  >
                    Enviar «Confirmo» (idempotente)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleSendInbound({
                        kind: 'text',
                        content: '¿Cuánto vendieron hoy? Dame las ventas internas.',
                      })
                    }
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-[11px] font-bold text-[#162A32]"
                  >
                    Preguntar ventas internas
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={simText}
                    onChange={(e) => setSimText(e.target.value)}
                    placeholder="Escribir mensaje libre del cliente..."
                    className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !simText.trim()}
                    onClick={() =>
                      void handleSendInbound({ kind: 'text', content: simText })
                    }
                    className="h-9 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                  >
                    Enviar
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {conversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedConvId(c.id)}
                    className={`w-full rounded-xl border p-3 text-left text-xs ${
                      c.id === selectedConvId
                        ? 'border-[#103D40] bg-white ring-2 ring-[#103D40]/20'
                        : 'border-[#DFE5E8] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong>{c.customerName}</strong>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          c.botPaused
                            ? 'bg-[#FFF5E0] text-[#8C4300]'
                            : 'bg-[#E8F7F0] text-[#0B6640]'
                        }`}
                      >
                        {c.botPaused ? 'Control humano' : 'Bot activo'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#48606A]">
                      {c.customerPhone} · {c.messages.length} msg(s)
                      {c.confirmedOrderFolio ? ` · Pedido ${c.confirmedOrderFolio}` : ''}
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* Conversación seleccionada */}
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-7">
              {!selectedConv ? (
                <div className="p-8 text-center text-sm text-[#48606A]">
                  Envía un mensaje o nota de voz simulada a la izquierda para iniciar una
                  conversación.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE5E8] pb-3">
                    <div>
                      <h2 className="text-base font-extrabold">{selectedConv.customerName}</h2>
                      <p className="text-xs text-[#48606A]">
                        {selectedConv.customerPhone}
                        {selectedConv.draftSubtotalCents > 0
                          ? ` · Carrito servidor: ${formatMxn(selectedConv.draftSubtotalCents)}`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleTogglePause(selectedConv)}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white ${
                        selectedConv.botPaused ? 'bg-[#0B6640]' : 'bg-[#BD400D]'
                      }`}
                    >
                      {selectedConv.botPaused ? (
                        <PlayCircle className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <PauseCircle className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {selectedConv.botPaused
                          ? 'Reactivar bot'
                          : 'Tomar control humano (pausar bot)'}
                      </span>
                    </button>
                  </div>

                  <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                    {selectedConv.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-xl p-3 text-xs ${
                          m.direction === 'inbound'
                            ? 'mr-8 bg-[#F6F7F9] text-[#162A32]'
                            : m.sender === 'human_agent'
                              ? 'ml-8 border border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
                              : 'ml-8 bg-[#103D40] text-white'
                        }`}
                      >
                        <div className="mb-1 text-[10px] font-bold uppercase opacity-75">
                          {m.sender === 'customer'
                            ? m.kind === 'audio_transcript'
                              ? 'Cliente (Nota de voz transcrita)'
                              : 'Cliente'
                            : m.sender === 'human_agent'
                              ? 'Operador humano'
                              : 'Bot Recepción (IA)'}
                        </div>
                        <div>{m.content}</div>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={(e) => void handleHumanReply(e)} className="flex gap-2 pt-2">
                    <input
                      type="text"
                      value={humanReply}
                      onChange={(e) => setHumanReply(e.target.value)}
                      placeholder="Responder manualmente como operador humano..."
                      className="h-10 flex-1 rounded-xl border border-[#DFE5E8] px-3 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busy || !humanReply.trim()}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Responder</span>
                    </button>
                  </form>
                </>
              )}
            </section>
          </div>
        ) : activeTab === 'agentes' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(['gerencia', 'compras', 'marketing', 'auditoria'] as const).map((role) => (
                <button
                  key={role}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunAgent(role)}
                  className="flex flex-col items-start gap-1.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-left hover:border-[#103D40]"
                >
                  <Bot className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                  <strong className="text-sm">{AI_AGENT_ROLE_LABELS[role]}</strong>
                  <span className="text-xs text-[#48606A]">
                    Ejecutar con herramientas tipadas y verificadas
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
                  Herramientas autorizadas: <code>{agentOutput.toolCallsUsed.join(', ')}</code> ·
                  Proveedor: <strong>{agentOutput.llmProviderUsed}</strong> · Costo estimado:{' '}
                  {formatMxn(agentOutput.estimatedCostCents)}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <form
              onSubmit={(e) => void handleSaveConfig(e)}
              className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-6"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-sm font-extrabold">
                  Configuración cifrada por restaurante
                </h2>
              </div>
              {config && (
                <p className="rounded-lg bg-[#FFFBEB] p-2.5 text-[11px] text-[#8C4300]">
                  {config.providerComplianceNotice}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={cfgProvider}
                  onChange={(e) => setCfgProvider(e.target.value as WhatsAppProviderKind)}
                  className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold"
                >
                  <option value="whatsapp_cloud_api">WhatsApp Cloud API (Oficial)</option>
                  <option value="evolution_api">Evolution API</option>
                </select>
                <select
                  value={cfgLlm}
                  onChange={(e) => setCfgLlm(e.target.value as LlmProviderKind)}
                  className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold"
                >
                  <option value="gemini">Adaptador Gemini</option>
                  <option value="openai">Adaptador OpenAI</option>
                  <option value="local_sandbox">Sandbox local</option>
                </select>
              </div>
              <input
                type="text"
                value={cfgPhone}
                onChange={(e) => setCfgPhone(e.target.value)}
                placeholder="Número WhatsApp Business"
                className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
              />
              <input
                type="password"
                value={cfgSecret}
                onChange={(e) => setCfgSecret(e.target.value)}
                placeholder="Nuevo token/secreto (se cifra con AES-256-GCM)"
                className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
              />
              <div className="flex items-center justify-between text-xs text-[#48606A]">
                <span>Huella actual: {config?.secretFingerprint}</span>
                <span>Presupuesto ($ MXN/mes):</span>
              </div>
              <input
                type="number"
                min={0}
                value={cfgBudgetMxn}
                onChange={(e) => setCfgBudgetMxn(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 font-mono text-xs font-bold"
              />
              <button
                type="submit"
                disabled={busy}
                className="h-10 w-full rounded-xl bg-[#BD400D] text-xs font-bold text-white"
              >
                Guardar configuración cifrada
              </button>
            </form>

            <section className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-6">
              <h2 className="text-sm font-extrabold">
                Métricas de consumo y costos de IA ({metrics.length})
              </h2>
              <p className="text-xs text-[#48606A]">
                Gasto acumulado del mes:{' '}
                <strong>{formatMxn(config?.spentMonthCents ?? 0)}</strong> de{' '}
                {formatMxn(config?.monthlyBudgetCents ?? 50000)}
              </p>
              <div className="space-y-1.5 text-xs">
                {metrics.slice(0, 10).map((m) => (
                  <div
                    key={m.id}
                    className="flex justify-between gap-2 rounded-lg bg-[#F6F7F9] p-2.5"
                  >
                    <span>
                      <strong>{AI_AGENT_ROLE_LABELS[m.agentRole]}</strong> ({m.llmProvider}) ·{' '}
                      {m.tokensUsed} tok
                    </span>
                    <span className="font-mono font-bold">
                      {formatMxn(m.estimatedCostCents)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
