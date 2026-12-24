'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileCode2,
  FileText,
  Globe,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  formatMxn,
  type CfdiGlobalPeriodicity,
  type CfdiInvoiceRecord,
  type CfdiRegimenFiscal,
  type CfdiTaxpayerConfig,
  type CfdiUso,
  type GlobalCfdiPreview,
  type MercadoPagoChannel,
  type MercadoPagoIntentRecord,
  type MercadoPagoPaymentStatus,
  type MercadoPagoReconciliationSummary,
  type MercadoPagoWebhookLog,
  type MerchantPaymentConfig,
  type PacProviderKind,
  type SessionContext,
} from '@mesa-norte/contracts';
import {
  apiClient,
  ApiClientError,
  getStoredBranchId,
  getStoredToken,
} from '@/lib/api-client';
import { FacturamaCsdPanel } from '@/components/fiscal/FacturamaCsdPanel';
import { FiscalCyclePanel } from '@/components/fiscal/FiscalCyclePanel';
import { CfdiVaultPanel } from '@/components/fiscal/CfdiVaultPanel';

type TabKey = 'mercadopago' | 'cfdi' | 'global' | 'fiscal_saas' | 'ciclo_timbres' | 'boveda_cfdi';

interface OrderOption {
  id: string;
  folio: string;
  status: string;
  paymentStatus: string;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  ticketToken: string;
  invoicedUuid: string | null;
}

export default function PagosCfdiPage() {
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('mercadopago');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [merchantConfig, setMerchantConfig] = useState<MerchantPaymentConfig | null>(null);
  const [simulatorEnabled, setSimulatorEnabled] = useState(false);
  const [intents, setIntents] = useState<MercadoPagoIntentRecord[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<MercadoPagoWebhookLog[]>([]);
  const [reconciliation, setReconciliation] =
    useState<MercadoPagoReconciliationSummary | null>(null);
  const [taxpayerConfig, setTaxpayerConfig] = useState<CfdiTaxpayerConfig | null>(null);
  const [restaurantInvoices, setRestaurantInvoices] = useState<CfdiInvoiceRecord[]>([]);
  const [saasInvoices, setSaasInvoices] = useState<CfdiInvoiceRecord[]>([]);
  const [globalPreview, setGlobalPreview] = useState<GlobalCfdiPreview | null>(null);
  const [orders, setOrders] = useState<OrderOption[]>([]);

  // Form states - Mercado Pago y Stripe del restaurante
  const [mpOrderId, setMpOrderId] = useState('');
  const [mpChannel, setMpChannel] = useState<MercadoPagoChannel>('payment_link');
  const [mpEnabled, setMpEnabled] = useState(false);
  const [mpPublicKey, setMpPublicKey] = useState('');
  const [mpAccessToken, setMpAccessToken] = useState('');
  const [mpWebhookSecret, setMpWebhookSecret] = useState('');
  const [stripeEnabled, setStripeEnabled] = useState(false);
  const [stripeMode, setStripeMode] = useState<'test' | 'live'>('test');
  const [stripePublishableKey, setStripePublishableKey] = useState('');
  const [stripeSecretKey, setStripeSecretKey] = useState('');
  const [stripeWebhookSecret, setStripeWebhookSecret] = useState('');
  const [terminalModel, setTerminalModel] = useState('');
  const [terminalContractRef, setTerminalContractRef] = useState('');
  const [terminalApiCompatible, setTerminalApiCompatible] = useState(false);
  const [physicalTerminalEnabled, setPhysicalTerminalEnabled] = useState(false);

  // Form states - CFDI Individual
  const [cfdiOrderId, setCfdiOrderId] = useState('');
  const [recipientRfc, setRecipientRfc] = useState('XAXX010101000');
  const [recipientName, setRecipientName] = useState('COMENSAL DE PRUEBA SA DE CV');
  const [recipientCp, setRecipientCp] = useState('82000');
  const [recipientRegimen, setRecipientRegimen] = useState<CfdiRegimenFiscal>('601');
  const [usoCfdi, setUsoCfdi] = useState<CfdiUso>('G03');
  const [simulatePacTimeout, setSimulatePacTimeout] = useState(false);
  const [selectedXmlInvoice, setSelectedXmlInvoice] = useState<CfdiInvoiceRecord | null>(
    null,
  );

  // Form states - Global CFDI
  const [globalPeriodicity, setGlobalPeriodicity] = useState<CfdiGlobalPeriodicity>('01');

  // Form states - Taxpayer config
  const [issuerRfc, setIssuerRfc] = useState('');
  const [issuerLegalName, setIssuerLegalName] = useState('');
  const [issuerRegimen, setIssuerRegimen] = useState<CfdiRegimenFiscal>('601');
  const [issuerCp, setIssuerCp] = useState('');
  const [pacProvider, setPacProvider] = useState<PacProviderKind>('sw_sapien_sandbox');
  const [csdSerial, setCsdSerial] = useState('');

  const loadData = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getPaymentsCfdiOverview(targetBranchId);
    setMerchantConfig(res.merchantConfig);
    setSimulatorEnabled(res.paymentSimulatorEnabled === true);
    setIntents(res.intents);
    setWebhookLogs(res.webhookLogs);
    setReconciliation(res.reconciliation);
    setTaxpayerConfig(res.taxpayerConfig);
    setRestaurantInvoices(res.restaurantInvoices);
    setSaasInvoices(res.saasInvoices);
    setGlobalPreview(res.globalPreview);
    setOrders(res.orders);

    setMpEnabled(Boolean(res.merchantConfig.mercadoPagoEnabled ?? res.merchantConfig.hasAccessToken));
    setMpPublicKey(res.merchantConfig.mercadoPagoPublicKey ?? '');
    setStripeEnabled(Boolean(res.merchantConfig.stripeEnabled));
    setStripeMode(res.merchantConfig.stripeMode ?? 'test');
    setStripePublishableKey(res.merchantConfig.stripePublishableKey ?? '');
    setTerminalModel(res.merchantConfig.terminalModel);
    setTerminalContractRef(res.merchantConfig.terminalContractRef);
    setTerminalApiCompatible(res.merchantConfig.terminalApiCompatible);
    setPhysicalTerminalEnabled(res.merchantConfig.physicalTerminalEnabled);

    setIssuerRfc(res.taxpayerConfig.issuerRfc);
    setIssuerLegalName(res.taxpayerConfig.issuerLegalName);
    setIssuerRegimen(res.taxpayerConfig.issuerRegimenFiscal);
    setIssuerCp(res.taxpayerConfig.issuerPostalCode);
    setPacProvider(res.taxpayerConfig.pacProvider);
    setCsdSerial(res.taxpayerConfig.csdCertificateSerial);

    const firstUnpaid = res.orders.find((o) => o.balanceCents > 0);
    if (firstUnpaid) setMpOrderId((prev) => prev || firstUnpaid.id);
    const firstPaidUninvoiced = res.orders.find(
      (o) => o.paymentStatus === 'pagado' && !o.invoicedUuid,
    );
    if (firstPaidUninvoiced) setCfdiOrderId((prev) => prev || firstPaidUninvoiced.id);
  }, []);

  useEffect(() => {
    let active = true;
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    apiClient
      .getMe()
      .then(async (res) => {
        if (!active) return;
        setSession(res.session);
        const stored = getStoredBranchId();
        const valid = res.session.allowedBranches.find((b) => b.id === stored);
        const target = valid?.id ?? res.session.allowedBranches[0]?.id ?? null;
        if (!target) {
          setError('No hay sucursales asignadas a tu cuenta.');
          setLoading(false);
          return;
        }
        setBranchId(target);
        await loadData(target);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'No se pudo cargar Pagos y CFDI.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadData]);

  const unpaidOrders = useMemo(
    () => orders.filter((o) => o.balanceCents > 0),
    [orders],
  );
  const paidOrders = useMemo(
    () => orders.filter((o) => o.paymentStatus === 'pagado'),
    [orders],
  );

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (branchId) await loadData(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ocurrió un error al procesar.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIntent = () =>
    runAction(async () => {
      if (!branchId || !mpOrderId) {
        throw new Error('Selecciona un pedido con saldo pendiente.');
      }
      const res = await apiClient.createMercadoPagoIntent(branchId, {
        orderId: mpOrderId,
        channel: mpChannel,
      });
      setNotice(
        `Enlace/QR sandbox creado (${res.intent.externalReference}) por ${formatMxn(res.intent.expectedAmountCents)}. Ningún dato de tarjeta se guarda en Restia.`,
      );
    });

  const handleBrowserReturn = (intentId: string) =>
    runAction(async () => {
      if (!branchId) return;
      const res = await apiClient.recordMercadoPagoBrowserReturn(
        branchId,
        intentId,
        'success',
      );
      setNotice(res.message);
    });

  const handleSimulateWebhook = (
    intent: MercadoPagoIntentRecord,
    scenario:
      | 'pending'
      | 'approved'
      | 'duplicate'
      | 'out_of_order'
      | 'wrong_amount'
      | 'chargeback',
  ) =>
    runAction(async () => {
      if (!branchId || !merchantConfig) return;
      const baseSeq =
        scenario === 'out_of_order'
          ? Math.max(1, intent.lastEventSequence)
          : intent.lastEventSequence + 1;
      const eventId =
        scenario === 'duplicate'
          ? webhookLogs.find((l) => l.externalReference === intent.externalReference)
              ?.eventId ?? `evt-dup-${intent.id}`
          : `evt-${scenario}-${Date.now()}`;
      const providerStatus: MercadoPagoPaymentStatus =
        scenario === 'pending'
          ? 'pending'
          : scenario === 'chargeback'
            ? 'charged_back'
            : 'approved';
      const amountCents =
        scenario === 'wrong_amount'
          ? intent.expectedAmountCents + 100
          : intent.expectedAmountCents;

      const payload = {
        eventId,
        eventType:
          scenario === 'chargeback'
            ? ('chargeback.created' as const)
            : ('payment.updated' as const),
        eventSequence: baseSeq,
        providerPaymentId: intent.providerPaymentId ?? `mp-pay-${intent.id.slice(-6)}`,
        externalReference: intent.externalReference,
        merchantAccountId: merchantConfig.merchantAccountId,
        currency: 'MXN',
        amountCents,
        providerStatus,
        chargebackReason:
          scenario === 'chargeback'
            ? 'Contracargo simulado: cargo no reconocido por tarjetahabiente.'
            : undefined,
      };

      const { signature } = await apiClient.signSandboxMercadoPagoWebhook(
        branchId,
        payload,
      );
      const res = await apiClient.sendMercadoPagoWebhook(branchId, payload, signature);
      setNotice(`[${res.outcome}] ${res.detail}`);
    });

  const handleRefundIntent = (intentId: string) =>
    runAction(async () => {
      if (!branchId) return;
      await apiClient.refundMercadoPagoIntent(
        branchId,
        intentId,
        'Reembolso sandbox solicitado desde Pagos y CFDI',
      );
      setNotice('Reembolso Mercado Pago sandbox aplicado y reflejado en Caja.');
    });

  const handleSaveTerminalConfig = () =>
    runAction(async () => {
      if (!branchId) return;
      await apiClient.updateMerchantPaymentConfig(branchId, {
        terminalModel,
        terminalContractRef,
        terminalApiCompatible,
        physicalTerminalEnabled,
      });
      setNotice('Configuración de comercio Mercado Pago guardada.');
    });

  const handleStampIndividual = () =>
    runAction(async () => {
      if (!branchId || !cfdiOrderId) {
        throw new Error('Selecciona un pedido pagado para facturar.');
      }
      const res = await apiClient.stampIndividualCfdi(branchId, {
        orderId: cfdiOrderId,
        recipientRfc,
        recipientName,
        recipientPostalCode: recipientCp,
        recipientRegimenFiscal: recipientRegimen,
        usoCfdi,
        simulatePacTimeout,
      });
      if (res.pacTimedOut) {
        setNotice(
          `Timeout simulado con PAC. Factura guardada como PENDIENTE_VERIFICACION_PAC (${res.invoice.pacRequestId}). Usa "Consultar estado en PAC" para recuperar el único UUID sin duplicar.`,
        );
      } else {
        setNotice(
          `CFDI 4.0 timbrado en pruebas: UUID ${res.invoice.uuid} (${res.invoice.series}-${res.invoice.folio}).`,
        );
      }
    });

  const handleVerifyPac = (invoiceId: string) =>
    runAction(async () => {
      if (!branchId) return;
      const res = await apiClient.verifyPendingPacInvoice(branchId, invoiceId);
      setNotice(res.invoice.lastPacMessage);
    });

  const handleCancelCfdi = (invoiceId: string) =>
    runAction(async () => {
      if (!branchId) return;
      const res = await apiClient.cancelCfdiInvoice(branchId, invoiceId, '02');
      setNotice(`CFDI ${res.invoice.uuid} cancelado en PAC sandbox (Motivo 02).`);
    });

  const handleSubstituteCfdi = (invoiceId: string) =>
    runAction(async () => {
      if (!branchId) return;
      const res = await apiClient.substituteCfdiInvoice(branchId, invoiceId, {
        recipientRfc,
        recipientName,
        recipientPostalCode: recipientCp,
        recipientRegimenFiscal: recipientRegimen,
        usoCfdi,
      });
      setNotice(
        `Sustitución emitida (TipoRelacion 04): nuevo UUID ${res.replacement.uuid} sustituye a ${res.previous.uuid}.`,
      );
    });

  const handleIssueGlobal = () =>
    runAction(async () => {
      if (!branchId) return;
      const res = await apiClient.issueGlobalCfdi(branchId, globalPeriodicity);
      setNotice(
        `Factura Global ${res.invoice.uuid} timbrada por ${formatMxn(res.invoice.totalCents)}. Se excluyeron ${res.excludedOrderIds.length} ticket(s) ya facturados.`,
      );
    });

  const handleSaveTaxpayerConfig = () =>
    runAction(async () => {
      if (!branchId) return;
      await apiClient.updateCfdiTaxpayerConfig(branchId, {
        pacProvider,
        issuerRfc,
        issuerLegalName,
        issuerRegimenFiscal: issuerRegimen,
        issuerPostalCode: issuerCp,
        csdCertificateSerial: csdSerial,
      });
      setNotice('Configuración fiscal y certificados CSD protegidos actualizados.');
    });

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] p-6">
        <p className="text-sm font-semibold text-[#162A32]">
          Cargando Pagos Mercado Pago y Facturación CFDI 4.0...
        </p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] p-6">
        <div className="w-full max-w-md rounded-xl border border-[#DFE5E8] bg-white p-6 text-center shadow-xs">
          <ShieldAlert className="mx-auto h-8 w-8 text-[#BD400D]" aria-hidden="true" />
          <h1 className="mt-3 text-lg font-bold text-[#162A32]">Sesión requerida</h1>
          <p className="mt-1 text-sm text-[#48606A]">
            Inicia sesión para gestionar pagos en línea y facturación CFDI.
          </p>
          <Link
            href="/acceso"
            className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white"
          >
            Ir a acceso
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="sticky top-0 z-20 border-b border-[#DFE5E8] bg-[#103D40] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/operacion/mesas"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Salón</span>
            </Link>
            <div>
              <h1 className="text-base font-bold leading-tight">
                Pagos del Restaurante y CFDI 4.0 · Fase 13
              </h1>
              <p className="text-xs text-white/80">
                {session.organization.name} · Entorno Sandbox / Pruebas PAC (sin cobros ni timbres reales)
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/facturar"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>Portal autofacturación (/facturar)</span>
            </Link>
            <button
              type="button"
              onClick={() => branchId && void runAction(() => loadData(branchId))}
              disabled={busy}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Actualizar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4 md:p-6">
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-bold">
                Modo Sandbox y PAC de pruebas — Requiere validación fiscal y aprobación antes de producción
              </p>
              <p className="mt-0.5 text-xs">
                Mercado Pago opera en flujo alojado sin guardar datos de tarjeta. El retorno del navegador nunca liquida una cuenta por sí solo: solo un webhook firmado y verificado contra el proveedor impacta Caja una única vez.
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-950"
          >
            {notice}
          </div>
        )}

        {/* Pestañas */}
        <div className="flex flex-wrap gap-2 border-b border-[#DFE5E8] pb-3">
          {(
            [
              { id: 'mercadopago', label: 'Mercado Pago (Sandbox)', icon: CreditCard },
              { id: 'cfdi', label: 'CFDI 4.0 Comensales', icon: FileText },
              { id: 'global', label: 'Factura Global', icon: Globe },
              { id: 'fiscal_saas', label: 'Fiscal, CSD y Facturas SaaS', icon: ShieldCheck },
              { id: 'ciclo_timbres', label: 'Ciclo fiscal y timbres', icon: FileCode2 },
              { id: 'boveda_cfdi', label: 'Bóveda CFDI (XML)', icon: FileText },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? 'bg-[#103D40] text-white'
                    : 'border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#F6F7F9]'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: MERCADO PAGO SANDBOX */}
        {activeTab === 'mercadopago' && (
          <div className="space-y-5">
            {reconciliation && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3.5">
                  <div className="text-xs text-[#48606A]">Aprobados MP</div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-emerald-700">
                    {formatMxn(reconciliation.approvedCents)}
                  </div>
                  <div className="text-xs text-[#48606A]">
                    {reconciliation.approvedCount} pagos
                  </div>
                </div>
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3.5">
                  <div className="text-xs text-[#48606A]">Liquidados en Caja</div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-[#103D40]">
                    {formatMxn(reconciliation.settledInCashCents)}
                  </div>
                  <div className="text-xs text-[#48606A]">
                    Diferencia: {formatMxn(reconciliation.discrepancyCents)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3.5">
                  <div className="text-xs text-[#48606A]">Pendientes</div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-amber-700">
                    {reconciliation.pendingCount}
                  </div>
                  <div className="text-xs text-[#48606A]">Sin impacto en caja</div>
                </div>
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3.5">
                  <div className="text-xs text-[#48606A]">Reembolsos</div>
                  <div className="mt-1 text-lg font-bold tabular-nums">
                    {formatMxn(reconciliation.refundedCents)}
                  </div>
                  <div className="text-xs text-[#48606A]">
                    {reconciliation.refundedCount} eventos
                  </div>
                </div>
                <div className="rounded-xl border border-[#DFE5E8] bg-white p-3.5">
                  <div className="text-xs text-[#48606A]">Contracargos</div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-red-700">
                    {formatMxn(reconciliation.chargebackCents)}
                  </div>
                  <div className="text-xs text-[#48606A]">
                    {reconciliation.chargebackCount} disputas
                  </div>
                </div>
              </div>
            )}

            {/* CUENTAS PROPIAS DE PAGO DEL RESTAURANTE (MERCADO PAGO Y STRIPE) */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE5E8] pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#162A32]">
                    Cuentas de Pago de tu Restaurante (Mercado Pago y Stripe)
                  </h2>
                  <p className="text-xs text-[#48606A]">
                    Conecta tus propias credenciales cifradas con AES-256-GCM para recibir cobros en tu Tienda en Línea y enlaces de pago.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy || !branchId}
                  onClick={async () => {
                    if (!branchId) return;
                    setBusy(true);
                    setError(null);
                    setNotice(null);
                    try {
                      await apiClient.updateMerchantPaymentConfig(branchId, {
                        mercadoPagoEnabled: mpEnabled,
                        mercadoPagoPublicKey: mpPublicKey,
                        accessToken: mpAccessToken.trim() || undefined,
                        webhookSecret: mpWebhookSecret.trim() || undefined,
                        stripeEnabled,
                        stripeMode,
                        stripePublishableKey,
                        stripeSecretKey: stripeSecretKey.trim() || undefined,
                        stripeWebhookSecret: stripeWebhookSecret.trim() || undefined,
                      });
                      setMpAccessToken('');
                      setMpWebhookSecret('');
                      setStripeSecretKey('');
                      setStripeWebhookSecret('');
                      setNotice('Cuentas de Mercado Pago y Stripe del restaurante guardadas correctamente.');
                      await loadData(branchId);
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : 'No se pudieron guardar las pasarelas.',
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                >
                  <CreditCard className="h-4 w-4" aria-hidden="true" />
                  <span>{busy ? 'Guardando...' : 'Guardar cuentas MP / Stripe'}</span>
                </button>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {/* MERCADO PAGO PROPIO */}
                <div className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold text-[#103D40]">
                      Mercado Pago (Cuenta del restaurante)
                    </span>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold">
                      <input
                        type="checkbox"
                        checked={mpEnabled}
                        onChange={(e) => setMpEnabled(e.target.checked)}
                        className="accent-[#103D40]"
                      />
                      <span>Activo en tienda</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    value={mpPublicKey}
                    onChange={(e) => setMpPublicKey(e.target.value)}
                    placeholder="Public Key (APP_USR-... o TEST-...)"
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                  />
                  <input
                    type="password"
                    value={mpAccessToken}
                    onChange={(e) => setMpAccessToken(e.target.value)}
                    placeholder={
                      merchantConfig?.hasAccessToken
                        ? `Access Token guardado (${merchantConfig.accessTokenMasked}) — escribe para reemplazar`
                        : 'Access Token de Mercado Pago'
                    }
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                  />
                  <input
                    type="password"
                    value={mpWebhookSecret}
                    onChange={(e) => setMpWebhookSecret(e.target.value)}
                    placeholder={
                      merchantConfig?.hasWebhookSecret
                        ? `Webhook Secret guardado (${merchantConfig.webhookSecretMasked})`
                        : 'Webhook Secret (opcional)'
                    }
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                  />
                </div>

                {/* STRIPE PROPIO */}
                <div className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold text-[#103D40]">
                      Stripe (Cuenta del restaurante)
                    </span>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold">
                      <input
                        type="checkbox"
                        checked={stripeEnabled}
                        onChange={(e) => setStripeEnabled(e.target.checked)}
                        className="accent-[#103D40]"
                      />
                      <span>Activo en tienda</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={stripeMode}
                      onChange={(e) => setStripeMode(e.target.value as 'test' | 'live')}
                      className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-bold"
                    >
                      <option value="test">Modo Pruebas</option>
                      <option value="live">Producción</option>
                    </select>
                    <input
                      type="text"
                      value={stripePublishableKey}
                      onChange={(e) => setStripePublishableKey(e.target.value)}
                      placeholder="Publishable Key (pk_...)"
                      className="col-span-2 h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                    />
                  </div>
                  <input
                    type="password"
                    value={stripeSecretKey}
                    onChange={(e) => setStripeSecretKey(e.target.value)}
                    placeholder={
                      merchantConfig?.hasStripeSecretKey
                        ? `Secret Key guardada (${merchantConfig.stripeSecretKeyMasked}) — escribe para reemplazar`
                        : 'Secret Key (sk_test_... o sk_live_...)'
                    }
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                  />
                  <input
                    type="password"
                    value={stripeWebhookSecret}
                    onChange={(e) => setStripeWebhookSecret(e.target.value)}
                    placeholder={
                      merchantConfig?.hasStripeWebhookSecret
                        ? `Webhook Secret guardado (${merchantConfig.stripeWebhookSecretMasked})`
                        : 'Webhook Secret (whsec_...)'
                    }
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                  />
                </div>
              </div>
            </section>

            <div className="grid gap-5 lg:grid-cols-2">
              {simulatorEnabled ? (
                <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                  <h2 className="text-base font-bold">
                    Crear enlace de pago o QR (Mercado Pago Sandbox)
                  </h2>
                  <p className="mt-1 text-xs text-[#48606A]">
                    Comercio activo: <code>{merchantConfig?.merchantAccountId}</code> · Secreto webhook cifrado:{' '}
                    <code>{merchantConfig?.webhookSecretMasked}</code>
                  </p>

                  <div className="mt-4 space-y-3">
                    <div>
                      <label
                        htmlFor="mp-order"
                        className="block text-xs font-semibold text-[#48606A]"
                      >
                        Pedido con saldo pendiente
                      </label>
                      <select
                        id="mp-order"
                        value={mpOrderId}
                        onChange={(e) => setMpOrderId(e.target.value)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                      >
                        <option value="">Selecciona un pedido...</option>
                        {unpaidOrders.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.folio} · Saldo {formatMxn(o.balanceCents)} (Total{' '}
                            {formatMxn(o.totalCents)})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="mp-channel"
                        className="block text-xs font-semibold text-[#48606A]"
                      >
                        Canal de cobro alojado
                      </label>
                      <select
                        id="mp-channel"
                        value={mpChannel}
                        onChange={(e) => setMpChannel(e.target.value as MercadoPagoChannel)}
                        className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                      >
                        <option value="payment_link">Enlace de pago (WhatsApp / Mesa)</option>
                        <option value="storefront">Tienda en línea</option>
                        <option value="qr_table">QR de mesa</option>
                        <option value="point_terminal">
                          Terminal física Point (requiere verificación)
                        </option>
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCreateIntent()}
                      disabled={busy || !mpOrderId}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                    >
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                      <span>Generar enlace / QR alojado</span>
                    </button>
                  </div>
                </section>
              ) : (
                <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                  <h2 className="text-base font-bold">Enlaces de pago y QR</h2>
                  <p className="mt-2 text-sm text-[#48606A]">
                    Todavía no están disponibles, ni el pago en línea en tu tienda. Mientras
                    tanto, cobra en caja o al entregar.
                  </p>
                </section>
              )}

              <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-base font-bold">
                  Terminal física (solo con modelo, contrato y API compatibles)
                </h2>
                <p className="mt-1 text-xs text-[#48606A]">
                  Por política de seguridad, el canal de terminal física permanece bloqueado hasta verificar compatibilidad formal.
                </p>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Modelo (ej. Point Smart N950)"
                    value={terminalModel}
                    onChange={(e) => setTerminalModel(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Referencia contrato"
                    value={terminalContractRef}
                    onChange={(e) => setTerminalContractRef(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={terminalApiCompatible}
                      onChange={(e) => setTerminalApiCompatible(e.target.checked)}
                    />
                    <span>API oficial verificada</span>
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={physicalTerminalEnabled}
                      onChange={(e) => setPhysicalTerminalEnabled(e.target.checked)}
                    />
                    <span>Habilitar terminal física</span>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveTerminalConfig()}
                  disabled={busy}
                  className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#103D40] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B2C2E] disabled:opacity-50"
                >
                  Guardar verificación de terminal
                </button>
              </section>
            </div>

            {/* Intenciones de pago y simulador de webhooks */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
              <h2 className="text-base font-bold">
                {simulatorEnabled
                  ? 'Intenciones de pago y simulador de webhooks firmados'
                  : 'Intenciones de pago'}
              </h2>
              {intents.length === 0 ? (
                <p className="mt-2 text-sm text-[#48606A]">
                  Aún no hay enlaces o QR generados.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {intents.map((intent) => (
                    <div
                      key={intent.id}
                      className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold">{intent.externalReference}</span>{' '}
                          <span className="text-xs text-[#48606A]">
                            ({intent.orderFolio} · {intent.channel})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold tabular-nums">
                            {formatMxn(intent.expectedAmountCents)} MXN
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              intent.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : intent.status === 'pending'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {intent.status}
                          </span>
                        </div>
                      </div>

                      {simulatorEnabled && (
                        <div className="mt-1.5 break-all text-xs text-[#48606A]">
                          Flujo alojado: <code>{intent.hostedCheckoutUrl}</code>
                        </div>
                      )}
                      <div className="mt-1 text-xs text-[#48606A]">
                        Retorno navegador: <strong>{intent.browserReturnStatus ?? 'Sin retorno'}</strong> · Pago en Caja:{' '}
                        <strong>{intent.cashPaymentId ?? 'No liquidado'}</strong> · Secuencia webhook:{' '}
                        <strong>#{intent.lastEventSequence}</strong>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        {simulatorEnabled && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleBrowserReturn(intent.id)}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg border border-[#DFE5E8] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                            >
                              1. Retorno navegador (NO liquida)
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSimulateWebhook(intent, 'pending')}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900"
                            >
                              2. Webhook Pendiente
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSimulateWebhook(intent, 'wrong_amount')}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-900"
                            >
                              3. Webhook Importe Distinto
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSimulateWebhook(intent, 'approved')}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white"
                            >
                              4. Webhook Aprobado (Liquida Caja)
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSimulateWebhook(intent, 'duplicate')}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg border border-[#DFE5E8] bg-white px-3 py-1.5 text-xs font-semibold"
                            >
                              5. Repetir Webhook
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSimulateWebhook(intent, 'out_of_order')}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg border border-[#DFE5E8] bg-white px-3 py-1.5 text-xs font-semibold"
                            >
                              6. Fuera de orden
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSimulateWebhook(intent, 'chargeback')}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
                            >
                              Contracargo
                            </button>
                          </>
                        )}
                        {intent.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => void handleRefundIntent(intent.id)}
                            disabled={busy}
                            className="min-h-[38px] rounded-lg bg-[#103D40] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            Reembolsar
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Bitácora de webhooks */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
              <h2 className="text-base font-bold">
                Bitácora verificada de Webhooks ({webhookLogs.length})
              </h2>
              {webhookLogs.length === 0 ? (
                <p className="mt-2 text-xs text-[#48606A]">Sin webhooks recibidos todavía.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DFE5E8] text-[#48606A]">
                        <th className="py-2 pr-3">Evento</th>
                        <th className="py-2 pr-3">Referencia</th>
                        <th className="py-2 pr-3">Seq</th>
                        <th className="py-2 pr-3">Firma</th>
                        <th className="py-2 pr-3">Resultado</th>
                        <th className="py-2">Detalle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {webhookLogs.map((log) => (
                        <tr key={log.id} className="border-b border-[#F1F4F6]">
                          <td className="py-2 pr-3 font-mono">{log.eventId}</td>
                          <td className="py-2 pr-3">{log.externalReference}</td>
                          <td className="py-2 pr-3 tabular-nums">#{log.eventSequence}</td>
                          <td className="py-2 pr-3">
                            {log.signatureValid ? 'Válida' : 'Inválida'}
                          </td>
                          <td className="py-2 pr-3 font-semibold">{log.outcome}</td>
                          <td className="py-2">{log.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: CFDI 4.0 COMENSALES */}
        {activeTab === 'cfdi' && (
          <div className="space-y-5">
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
              <h2 className="text-base font-bold">
                Timbrar CFDI 4.0 individual (Restaurante → Comensal)
              </h2>
              <p className="mt-1 text-xs text-[#48606A]">
                PAC configurado: <strong>{taxpayerConfig?.pacProvider}</strong> (entorno pruebas). Los tickets pagados también generan un token protegido para autofacturación en{' '}
                <Link href="/facturar" className="font-semibold text-[#BD400D] underline">
                  /facturar
                </Link>
                .
              </p>

              <div className="mt-4 grid gap-3 md:grid-cols-3">
                <div className="md:col-span-3">
                  <label
                    htmlFor="cfdi-order"
                    className="block text-xs font-semibold text-[#48606A]"
                  >
                    Ticket pagado
                  </label>
                  <select
                    id="cfdi-order"
                    value={cfdiOrderId}
                    onChange={(e) => setCfdiOrderId(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                  >
                    <option value="">Selecciona un ticket pagado...</option>
                    {paidOrders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.folio} · {formatMxn(o.totalCents)} · Token: {o.ticketToken}{' '}
                        {o.invoicedUuid ? `(Ya facturado: ${o.invoicedUuid.slice(0, 8)}...)` : '(Disponible)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    RFC Receptor
                  </label>
                  <input
                    type="text"
                    value={recipientRfc}
                    onChange={(e) => setRecipientRfc(e.target.value.toUpperCase())}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    Razón Social / Nombre Fiscal
                  </label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    Código Postal Fiscal
                  </label>
                  <input
                    type="text"
                    value={recipientCp}
                    onChange={(e) => setRecipientCp(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    Régimen Fiscal Receptor
                  </label>
                  <select
                    value={recipientRegimen}
                    onChange={(e) =>
                      setRecipientRegimen(e.target.value as CfdiRegimenFiscal)
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                  >
                    <option value="601">601 - General de Ley Personas Morales</option>
                    <option value="612">612 - Personas Físicas con Actividades Empresariales</option>
                    <option value="626">626 - RESICO</option>
                    <option value="605">605 - Sueldos y Salarios</option>
                    <option value="616">616 - Sin obligaciones fiscales</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    Uso CFDI
                  </label>
                  <select
                    value={usoCfdi}
                    onChange={(e) => setUsoCfdi(e.target.value as CfdiUso)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                  >
                    <option value="G03">G03 - Gastos en general</option>
                    <option value="S01">S01 - Sin efectos fiscales</option>
                    <option value="D01">D01 - Honorarios médicos</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="flex min-h-[44px] items-center gap-2 text-xs font-semibold text-amber-900">
                    <input
                      type="checkbox"
                      checked={simulatePacTimeout}
                      onChange={(e) => setSimulatePacTimeout(e.target.checked)}
                    />
                    <span>Simular timeout PAC (probar consulta previa)</span>
                  </label>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void handleStampIndividual()}
                  disabled={busy || !cfdiOrderId}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-5 py-2 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Timbrar CFDI 4.0 (Pruebas)</span>
                </button>
              </div>
            </section>

            {/* Facturas Restaurante -> Comensal */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
              <h2 className="text-base font-bold">
                CFDI emitidos a comensales ({restaurantInvoices.length})
              </h2>
              {restaurantInvoices.length === 0 ? (
                <p className="mt-2 text-sm text-[#48606A]">
                  Aún no hay facturas emitidas en esta sucursal.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {restaurantInvoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold">
                            {inv.series}-{inv.folio}
                          </span>{' '}
                          <span className="text-xs text-[#48606A]">
                            ({inv.invoiceKind}) · {inv.recipientName} ({inv.recipientRfc})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold tabular-nums">
                            {formatMxn(inv.totalCents)}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              inv.status === 'timbrado'
                                ? 'bg-emerald-100 text-emerald-800'
                                : inv.status === 'pendiente_verificacion_pac'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </div>
                      </div>
                      <div className="mt-1 text-xs text-[#48606A]">
                        UUID: <code className="font-semibold">{inv.uuid ?? 'PENDIENTE VERIFICACIÓN PAC'}</code>
                      </div>
                      <div className="mt-0.5 text-xs text-[#48606A]">{inv.lastPacMessage}</div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        {inv.status === 'pendiente_verificacion_pac' && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyPac(inv.id)}
                            disabled={busy}
                            className="min-h-[38px] rounded-lg bg-[#BD400D] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            Consultar estado en PAC (recuperar UUID único)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedXmlInvoice(inv)}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#DFE5E8] bg-white px-3 py-1.5 text-xs font-semibold"
                        >
                          <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ver XML / PDF</span>
                        </button>
                        {inv.status === 'timbrado' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleSubstituteCfdi(inv.id)}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg border border-[#103D40] bg-white px-3 py-1.5 text-xs font-semibold text-[#103D40]"
                            >
                              Sustituir (Relación 04)
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCancelCfdi(inv.id)}
                              disabled={busy}
                              className="min-h-[38px] rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
                            >
                              Cancelar CFDI
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {selectedXmlInvoice && (
              <section className="rounded-xl border border-[#103D40] bg-white p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">
                    Vista previa XML y Resumen PDF · {selectedXmlInvoice.series}-
                    {selectedXmlInvoice.folio}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSelectedXmlInvoice(null)}
                    className="rounded-lg border border-[#DFE5E8] px-3 py-1 text-xs font-semibold"
                  >
                    Cerrar
                  </button>
                </div>
                <p className="mt-2 rounded-lg bg-[#F6F7F9] p-3 text-xs">
                  {selectedXmlInvoice.pdfSummaryText}
                </p>
                <pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-[#162A32] p-3 text-xs text-emerald-200">
                  {selectedXmlInvoice.xmlContent}
                </pre>
              </section>
            )}
          </div>
        )}

        {/* TAB 3: FACTURA GLOBAL */}
        {activeTab === 'global' && globalPreview && (
          <div className="space-y-5">
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
              <h2 className="text-base font-bold">
                Factura Global Público en General (XAXX010101000) sin duplicidad
              </h2>
              <p className="mt-1 text-xs text-[#48606A]">
                Solo incluye tickets pagados que NO cuentan con factura individual vigente ni pertenecen a otra factura global.
              </p>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                  <h3 className="text-sm font-bold text-emerald-950">
                    Tickets elegibles ({globalPreview.eligibleOrders.length}) ·{' '}
                    {formatMxn(globalPreview.totalEligibleCents)}
                  </h3>
                  {globalPreview.eligibleOrders.length === 0 ? (
                    <p className="mt-2 text-xs text-[#48606A]">
                      No hay tickets pendientes por incluir en global.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1 text-xs">
                      {globalPreview.eligibleOrders.map((o) => (
                        <li key={o.orderId} className="flex justify-between">
                          <span>{o.orderFolio}</span>
                          <span className="font-bold tabular-nums">
                            {formatMxn(o.totalCents)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                  <h3 className="text-sm font-bold text-amber-950">
                    Tickets excluidos automáticamente ({globalPreview.excludedInvoicedOrders.length})
                  </h3>
                  {globalPreview.excludedInvoicedOrders.length === 0 ? (
                    <p className="mt-2 text-xs text-[#48606A]">
                      Ningún ticket excluido todavía.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1 text-xs">
                      {globalPreview.excludedInvoicedOrders.map((o) => (
                        <li key={o.orderId} className="flex justify-between gap-2">
                          <span>{o.orderFolio}</span>
                          <code className="text-[11px]">{o.invoiceUuid}</code>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    Periodicidad SAT
                  </label>
                  <select
                    value={globalPeriodicity}
                    onChange={(e) =>
                      setGlobalPeriodicity(e.target.value as CfdiGlobalPeriodicity)
                    }
                    className="mt-1 min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                  >
                    <option value="01">01 - Diaria</option>
                    <option value="02">02 - Semanal</option>
                    <option value="03">03 - Quincenal</option>
                    <option value="04">04 - Mensual</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void handleIssueGlobal()}
                  disabled={busy || globalPreview.eligibleOrders.length === 0}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-5 py-2 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Emitir Factura Global (Pruebas)</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: FISCAL, CSD Y FACTURAS SAAS */}
        {activeTab === 'fiscal_saas' && taxpayerConfig && (
          <div className="space-y-5">
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
              <h2 className="text-base font-bold">
                Contribuyente emisor, Certificados CSD protegidos y PAC
              </h2>
              <p className="mt-1 text-xs text-[#48606A]">
                Los archivos .cer / .key y contraseñas se almacenan cifrados (AES-256-GCM) y nunca se muestran al navegador. Rotación recomendada de CSD antes de:{' '}
                <strong>{taxpayerConfig.csdRotationDueAt.slice(0, 10)}</strong>.
              </p>

              <div className="mt-4 grid gap-3 md:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    RFC Emisor
                  </label>
                  <input
                    type="text"
                    value={issuerRfc}
                    onChange={(e) => setIssuerRfc(e.target.value.toUpperCase())}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    Razón Social Emisor
                  </label>
                  <input
                    type="text"
                    value={issuerLegalName}
                    onChange={(e) => setIssuerLegalName(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    CP Expedición
                  </label>
                  <input
                    type="text"
                    value={issuerCp}
                    onChange={(e) => setIssuerCp(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    Régimen Fiscal Emisor
                  </label>
                  <select
                    value={issuerRegimen}
                    onChange={(e) =>
                      setIssuerRegimen(e.target.value as CfdiRegimenFiscal)
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                  >
                    <option value="601">601 - General de Ley Personas Morales</option>
                    <option value="612">612 - Personas Físicas con Actividades Empresariales</option>
                    <option value="626">626 - RESICO</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    PAC Autorizado (Pruebas)
                  </label>
                  <select
                    value={pacProvider}
                    onChange={(e) => setPacProvider(e.target.value as PacProviderKind)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                  >
                    <option value="sw_sapien_sandbox">SW Sapien (Sandbox)</option>
                    <option value="facturama_sandbox">Facturama (Sandbox)</option>
                    <option value="finkok_sandbox">Finkok (Sandbox)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#48606A]">
                    No. Certificado CSD
                  </label>
                  <input
                    type="text"
                    value={csdSerial}
                    onChange={(e) => setCsdSerial(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleSaveTaxpayerConfig()}
                disabled={busy}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#103D40] px-5 py-2 text-sm font-bold text-white hover:bg-[#0B2C2E] disabled:opacity-50"
              >
                Guardar datos fiscales y CSD
              </button>
            </section>

            <FacturamaCsdPanel />

            <section className="rounded-xl border border-[#DFE5E8] bg-white p-4">
              <h2 className="text-base font-bold">
                Facturas del SaaS al Restaurante (separadas de facturas a comensales)
              </h2>
              <p className="mt-1 text-xs text-[#48606A]">
                Ámbito aislado <code>saas_to_restaurant</code>: nunca se mezcla con tickets de venta ni con la factura global del restaurante.
              </p>
              <div className="mt-3 space-y-2.5">
                {saasInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        {inv.series}-{inv.folio} · Emisor: {inv.issuerName} ({inv.issuerRfc})
                      </span>
                      <span className="font-bold tabular-nums">
                        {formatMxn(inv.totalCents)} MXN
                      </span>
                    </div>
                    <div className="mt-1 text-[#48606A]">
                      UUID: <code>{inv.uuid}</code> · Receptor: {inv.recipientName} (
                      {inv.recipientRfc})
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'ciclo_timbres' && branchId && (
          <div className="space-y-4">
            <FiscalCyclePanel branchId={branchId} />
          </div>
        )}

        {activeTab === 'boveda_cfdi' && branchId && (
          <div className="space-y-4">
            <CfdiVaultPanel branchId={branchId} />
          </div>
        )}
      </main>
    </div>
  );
}
