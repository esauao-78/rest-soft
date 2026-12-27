'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  QrCode,
  RefreshCw,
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
import { Notice } from '@/components/suite/kit';
import { AiAccountCard } from '@/components/ai/AiAccountCard';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

type WaTab = 'qr' | 'bandeja' | 'agentes' | 'config';

export default function WhatsappIaPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<WaTab>('qr');
  const [qrSecondsLeft, setQrSecondsLeft] = useState(0);

  const [config, setConfig] = useState<WhatsAppBotConfig | null>(null);
  const [conversations, setConversations] = useState<WhatsAppConversation[]>([]);
  const [metrics, setMetrics] = useState<AiUsageMetric[]>([]);
  const [account, setAccount] = useState<AiAccountState | null>(null);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);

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

        <Notice kind="warn">
          Hoy WhatsApp solo envía la confirmación de tus reservas. Todavía no recibe ni contesta
          mensajes de clientes.
        </Notice>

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
                      WhatsApp vinculado: envía la confirmación de tus reservas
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
                  qrSession.qrImageBase64 &&
                  qrSecondsLeft > 0 ? (
                    <>
                      {
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={qrSession.qrImageBase64}
                          alt="Código QR de WhatsApp (Evolution API)"
                          className="h-56 w-56 rounded-xl border border-[#DFE5E8] bg-white p-2 shadow-xs"
                        />
                      }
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
                          Escanéalo con tu WhatsApp. Vence en {qrSecondsLeft} segundos.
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
                  <strong>3. Apunta la cámara al código QR</strong> (o ingresa el código de 8 dígitos) para que tus reservas se confirmen solas.
                </li>
              </ol>

              <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-[11px] text-[#48606A]">
                <ShieldCheck className="mb-1 inline h-4 w-4 text-[#103D40]" aria-hidden="true" />{' '}
                Necesitas un servidor <strong>Evolution API</strong> propio. Si usas la API oficial de Meta, no hace falta el código QR: configúrala en la pestaña Configuración.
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
            <section className="space-y-4 lg:col-span-5">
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
                  Aún no hay conversaciones.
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
