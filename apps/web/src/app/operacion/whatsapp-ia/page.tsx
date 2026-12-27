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
  QrCode,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Unplug,
} from 'lucide-react';
import {
  AI_AGENT_ROLE_LABELS,
  formatMxn,
  type AiAccountState,
  type AiAgentRole,
  type AiUsageMetric,
  type SpecialistAgentResponse,
  type WhatsAppBotConfig,
  type WhatsAppConversation,
  type WhatsAppProviderKind,
} from '@mesa-norte/contracts';
import { AiAccountCard } from '@/components/ai/AiAccountCard';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

type WaTab = 'qr' | 'bandeja' | 'agentes' | 'config';

function QrCodeMatrixSvg({ payload }: { payload: string }) {
  const size = 25;
  const cells: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const center = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        const row = cells[r0 + r];
        if (row) row[c0 + c] = border || center;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      hash ^= (r * 31 + c * 17 + payload.charCodeAt((r + c) % payload.length)) | 0;
      hash = Math.imul(hash, 16777619);
      const row = cells[r];
      if (row) row[c] = (hash & 1) === 1;
    }
  }

  return (
    <svg
      viewBox={`0 0 ${size + 2} ${size + 2}`}
      className="h-56 w-56 rounded-xl border border-[#DFE5E8] bg-white p-2 shadow-xs"
      role="img"
      aria-label="Código QR para vincular WhatsApp"
    >
      <rect x="0" y="0" width={size + 2} height={size + 2} fill="#FFFFFF" />
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? (
            <rect
              key={`${r}-${c}`}
              x={c + 1}
              y={r + 1}
              width="1"
              height="1"
              fill="#162A32"
            />
          ) : null,
        ),
      )}
    </svg>
  );
}

export default function WhatsappIaPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<WaTab>('qr');
  const [qrPhoneInput, setQrPhoneInput] = useState('+52 669 912 0000');
  const [qrDeviceInput, setQrDeviceInput] = useState('WhatsApp Business · Celular de Caja');
  const [qrSecondsLeft, setQrSecondsLeft] = useState(0);

  const [config, setConfig] = useState<WhatsAppBotConfig | null>(null);
  const [conversations, setConversations] = useState<WhatsAppConversation[]>([]);
  const [metrics, setMetrics] = useState<AiUsageMetric[]>([]);
  const [account, setAccount] = useState<AiAccountState | null>(null);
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
  const [cfgPhone, setCfgPhone] = useState('');
  const [cfgSecret, setCfgSecret] = useState('');
  const [metaPhoneId, setMetaPhoneId] = useState('');
  const [metaTemplate, setMetaTemplate] = useState('');
  const [metaLanguage, setMetaLanguage] = useState('es_MX');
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
    setAccount(res.account);
    setCfgPhone(res.config.phoneNumber);
    setMetaPhoneId(res.config.metaPhoneNumberId ?? '');
    setMetaTemplate(res.config.metaTemplateName ?? '');
    setMetaLanguage(res.config.metaTemplateLanguage ?? 'es_MX');
    setQrPhoneInput(res.config.phoneNumber);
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

  const qrSession = config?.qrSession;

  useEffect(() => {
    if (!qrSession?.expiresAt || qrSession.status !== 'qr_ready') {
      setQrSecondsLeft(0);
      return;
    }
    const updateTimer = () => {
      const diff = Math.max(
        0,
        Math.ceil((new Date(qrSession.expiresAt!).getTime() - Date.now()) / 1000),
      );
      setQrSecondsLeft(diff);
    };
    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [qrSession?.expiresAt, qrSession?.status]);

  // Sondeo automático cada 5s cuando Evolution API real está esperando escaneo
  useEffect(() => {
    if (!branchId || qrSession?.status !== 'qr_ready' || qrSession.mode !== 'evolution_live') {
      return;
    }
    const poller = window.setInterval(() => {
      void loadAll(branchId);
    }, 5000);
    return () => window.clearInterval(poller);
  }, [branchId, qrSession?.status, qrSession?.mode, loadAll]);

  const handleGenerateQr = async () => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.generateWhatsAppQr(branchId);
      await loadAll(branchId);
      setNotice('Código QR generado (vigencia 60 segundos). Escanéalo desde WhatsApp → Dispositivos vinculados.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el código QR.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmQrScan = async () => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.confirmWhatsAppQr(branchId, {
        phoneNumber: qrPhoneInput,
        deviceLabel: qrDeviceInput,
      });
      await loadAll(branchId);
      setNotice('¡WhatsApp vinculado correctamente por código QR!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo confirmar la vinculación QR.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectQr = async () => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.disconnectWhatsAppQr(branchId);
      await loadAll(branchId);
      setNotice('Dispositivo de WhatsApp desvinculado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo desvincular WhatsApp.');
    } finally {
      setBusy(false);
    }
  };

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
        phoneNumber: cfgPhone,
        rawSecret: cfgSecret.trim() || undefined,
        ...(cfgProvider === 'whatsapp_cloud_api'
          ? {
              metaPhoneNumberId: metaPhoneId.trim(),
              metaTemplateName: metaTemplate.trim(),
              metaTemplateLanguage: metaLanguage.trim(),
            }
          : {}),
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
              WhatsApp y Agentes de IA
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              qrSession?.status === 'connected'
                ? 'bg-emerald-500/20 text-emerald-100'
                : qrSession?.status === 'qr_ready'
                  ? 'bg-amber-400/20 text-amber-100'
                  : 'bg-white/15 text-white/85'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {qrSession?.status === 'connected'
                ? `WhatsApp conectado (${qrSession.connectedPhone})`
                : qrSession?.status === 'qr_ready'
                  ? 'Esperando escaneo QR'
                  : 'WhatsApp sin vincular'}
            </span>
          </span>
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
        </div>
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
            aria-selected={activeTab === 'qr'}
            onClick={() => setActiveTab('qr')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'qr'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            <span>Conectar por QR</span>
          </button>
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

        {activeTab === 'qr' && (
          <div className="grid gap-4 lg:grid-cols-12">
            <section className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-base font-extrabold">
                    Vincular WhatsApp del Restaurante por Código QR
                  </h2>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    qrSession?.status === 'connected'
                      ? 'bg-emerald-100 text-emerald-800'
                      : qrSession?.status === 'qr_ready'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {qrSession?.status === 'connected'
                    ? 'Conectado'
                    : qrSession?.status === 'qr_ready'
                      ? `QR activo (${qrSecondsLeft}s)`
                      : qrSession?.status === 'expired'
                        ? 'QR expirado'
                        : 'Desconectado'}
                </span>
              </div>

              <p className="text-xs text-[#48606A]">
                Conecta tu número de WhatsApp Business mediante <strong>Evolution API</strong> escaneando el código QR igual que en WhatsApp Web. Instancia:{' '}
                <code>{qrSession?.instanceName ?? `evo-${branchId ?? 'sucursal'}`}</code>.
              </p>

              {qrSession?.status === 'connected' ? (
                <div className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    <span className="text-sm font-bold">
                      WhatsApp vinculado y escuchando mensajes para los Agentes de IA
                    </span>
                  </div>
                  <div className="text-xs text-emerald-950">
                    <div>
                      Número conectado: <strong>{qrSession.connectedPhone}</strong>
                    </div>
                    <div>
                      Dispositivo: <strong>{qrSession.connectedDeviceLabel}</strong>
                    </div>
                    {qrSession.connectedAt && (
                      <div>
                        Vinculado el:{' '}
                        <strong>
                          {new Date(qrSession.connectedAt).toLocaleString('es-MX')}
                        </strong>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab('bandeja')}
                      className="min-h-[44px] rounded-xl bg-[#103D40] px-4 py-2 text-xs font-bold text-white"
                    >
                      Ir a Bandeja WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnectQr()}
                      disabled={busy}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-700"
                    >
                      <Unplug className="h-4 w-4" aria-hidden="true" />
                      <span>Desconectar WhatsApp</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-5 text-center">
                  {qrSession?.status === 'qr_ready' &&
                  (qrSession.qrImageBase64 || qrSession.qrPayload) &&
                  qrSecondsLeft > 0 ? (
                    <>
                      {qrSession.qrImageBase64 ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={qrSession.qrImageBase64}
                          alt="Código QR de WhatsApp (Evolution API)"
                          className="h-56 w-56 rounded-xl border border-[#DFE5E8] bg-white p-2 shadow-xs"
                        />
                      ) : qrSession.qrPayload ? (
                        <QrCodeMatrixSvg payload={qrSession.qrPayload} />
                      ) : null}
                      <div className="space-y-1">
                        {qrSession.pairingCode && (
                          <p className="text-xs font-bold text-[#162A32]">
                            Código de vinculación alternativo:{' '}
                            <code className="rounded bg-white px-2 py-0.5 font-mono text-sm text-[#BD400D]">
                              {qrSession.pairingCode}
                            </code>
                          </p>
                        )}
                        <p className="text-[11px] text-[#48606A]">
                          {qrSession.mode === 'evolution_live'
                            ? `Evolution API en vivo · Escanea con tu WhatsApp (${qrSecondsLeft}s)`
                            : `El QR expira automáticamente en ${qrSecondsLeft}s por seguridad.`}
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="py-8">
                      <QrCode
                        className="mx-auto h-12 w-12 text-[#48606A]/50"
                        aria-hidden="true"
                      />
                      <p className="mt-2 text-xs font-semibold text-[#48606A]">
                        Haz clic en «Generar código QR» para vincular el WhatsApp de esta sucursal.
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleGenerateQr()}
                      disabled={busy}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-5 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                    >
                      <QrCode className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {qrSession?.status === 'qr_ready'
                          ? 'Generar nuevo QR'
                          : 'Generar código QR'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            <section className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-5 lg:col-span-6">
              <h2 className="text-base font-extrabold">
                ¿Cómo conectar tu celular por QR?
              </h2>
              <ol className="space-y-2.5 text-xs text-[#162A32]">
                <li className="rounded-lg bg-[#F6F7F9] p-3">
                  <strong>1. Abre WhatsApp o WhatsApp Business</strong> en el celular del restaurante.
                </li>
                <li className="rounded-lg bg-[#F6F7F9] p-3">
                  <strong>2. Toca Menú (⋮) o Configuración</strong> y selecciona{' '}
                  <strong>Dispositivos vinculados → Vincular un dispositivo</strong>.
                </li>
                <li className="rounded-lg bg-[#F6F7F9] p-3">
                  <strong>3. Apunta la cámara al código QR</strong> (o ingresa el código de 8 dígitos) para activar al instante el Agente de Recepción IA.
                </li>
              </ol>

              {qrSession?.status === 'qr_ready' && qrSecondsLeft > 0 && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-xs font-bold text-amber-950">
                    Modo pruebas local (Sandbox): simula el escaneo desde tu celular
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={qrPhoneInput}
                      onChange={(e) => setQrPhoneInput(e.target.value)}
                      placeholder="Teléfono WhatsApp (+52...)"
                      className="min-h-[40px] rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={qrDeviceInput}
                      onChange={(e) => setQrDeviceInput(e.target.value)}
                      placeholder="Nombre del dispositivo"
                      className="min-h-[40px] rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleConfirmQrScan()}
                    disabled={busy}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Smartphone className="h-4 w-4" aria-hidden="true" />
                    <span>Simular escaneo QR y conectar WhatsApp</span>
                  </button>
                </div>
              )}

              <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-[11px] text-[#48606A]">
                <ShieldCheck className="mb-1 inline h-4 w-4 text-[#103D40]" aria-hidden="true" />{' '}
                Nota: En producción, esta instancia se conecta a tu servidor <strong>Evolution API</strong> configurado con secretos cifrados (AES-256-GCM) en la pestaña Configuración.
              </div>
            </section>
          </div>
        )}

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
            {account && branchId && (
              <AiAccountCard
                account={account}
                onSaveKey={async (provider, key) => {
                  setAccount((await apiClient.updateAiProviderKey(branchId, provider, key)).account);
                }}
              />
            )}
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
              <div className="grid gap-2">
                <select
                  value={cfgProvider}
                  onChange={(e) => setCfgProvider(e.target.value as WhatsAppProviderKind)}
                  className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold"
                >
                  <option value="whatsapp_cloud_api">WhatsApp Cloud API (Oficial)</option>
                  <option value="evolution_api">Evolution API</option>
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
              {cfgProvider === 'whatsapp_cloud_api' && (
                <fieldset className="space-y-2 rounded-lg border border-[#DFE5E8] p-3 text-xs">
                  <legend className="px-1 font-bold">Aviso automático de reservas</legend>
                  <p className="text-[#48606A]">
                    {config?.metaTokenConfigured
                      ? 'Token guardado.'
                      : 'Escribe arriba el token permanente de tu app de Meta.'}{' '}
                    La plantilla debe estar aprobada en Meta y llevar 5 datos en este orden: nombre,
                    negocio, fecha, hora y personas.
                  </p>
                  <label className="block font-semibold">
                    Identificador del número (Phone number ID)
                    <input
                      type="text"
                      inputMode="numeric"
                      value={metaPhoneId}
                      onChange={(e) => setMetaPhoneId(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] px-3 font-normal"
                    />
                  </label>
                  <div className="grid grid-cols-[1fr_6rem] gap-2">
                    <label className="block font-semibold">
                      Nombre de la plantilla
                      <input
                        type="text"
                        placeholder="reserva_confirmada"
                        value={metaTemplate}
                        onChange={(e) => setMetaTemplate(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] px-3 font-normal"
                      />
                    </label>
                    <label className="block font-semibold">
                      Idioma
                      <input
                        type="text"
                        value={metaLanguage}
                        onChange={(e) => setMetaLanguage(e.target.value)}
                        className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] px-3 font-normal"
                      />
                    </label>
                  </div>
                </fieldset>
              )}
              {cfgProvider === 'evolution_api' && (
                <p className="text-xs text-[#48606A]">
                  Con el código QR conectado, cada reserva nueva se confirma sola por WhatsApp.
                </p>
              )}
              <div className="flex items-center justify-between text-xs text-[#48606A]">
                <span>Huella actual: {config?.secretFingerprint}</span>
                <span>Presupuesto con tus claves ($ MXN/mes):</span>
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
                Gasto estimado del mes con tus claves:{' '}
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
                      {m.keySource && (m.keySource === 'restia' ? ' · 1 crédito' : ' · clave propia')}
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
