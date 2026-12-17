'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  CloudOff,
  Copy,
  KeyRound,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  PRINT_DESTINATION_LABELS,
  PRINT_JOB_STATUS_LABELS,
  formatMxn,
  type BranchContingencyPolicy,
  type CatalogProduct,
  type OfflinePendingOrderOp,
  type PaperWidthMm,
  type PrintAgentPairing,
  type PrintDestination,
  type PrintJobRecord,
  type PrinterDeviceConfig,
  type SessionContext,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';
import {
  deleteOfflineOperation,
  getLocalDeviceId,
  listOfflineOperations,
  saveOfflineOperation,
  setLocalDeviceId,
} from '@/lib/offline-queue';

type TabMode = 'impresion' | 'contingencia' | 'manual_cocina';

export default function ImpresionContingenciasPage() {
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<TabMode>('impresion');

  const [pairings, setPairings] = useState<PrintAgentPairing[]>([]);
  const [printers, setPrinters] = useState<PrinterDeviceConfig[]>([]);
  const [jobs, setJobs] = useState<PrintJobRecord[]>([]);
  const [policy, setPolicy] = useState<BranchContingencyPolicy | null>(null);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Emparejamiento Windows
  const [pairDeviceName, setPairDeviceName] = useState('CAJA-WIN-PRINCIPAL');
  const [lastPairingSecret, setLastPairingSecret] = useState<string | null>(null);

  // Impresión de prueba / vista previa ESC/POS
  const [selectedPrinterId, setSelectedPrinterId] = useState('');
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);

  // Contingencia Offline (PWA + IndexedDB)
  const [browserOnline, setBrowserOnline] = useState(true);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [localDeviceId, setLocalDeviceIdState] = useState('CAJA-WIN-PRINCIPAL');
  const [offlineOps, setOfflineOps] = useState<OfflinePendingOrderOp[]>([]);
  const [offlineCustomer, setOfflineCustomer] = useState('');
  const [offlineProductId, setOfflineProductId] = useState('');
  const [offlineCashMxn, setOfflineCashMxn] = useState('0.00');

  const isEffectivelyOffline = !browserOnline || simulateOffline;

  const refreshOfflineQueue = useCallback(async (targetBranchId: string) => {
    const ops = await listOfflineOperations(targetBranchId);
    setOfflineOps(ops);
  }, []);

  const loadAll = useCallback(
    async (targetBranchId: string) => {
      const [printRes, catRes] = await Promise.all([
        apiClient.getBranchPrinting(targetBranchId),
        apiClient.getBranchCatalog(targetBranchId),
      ]);
      setPairings(printRes.pairings);
      setPrinters(printRes.printers);
      setJobs(printRes.jobs);
      setPolicy(printRes.policy);
      setCatalog(catRes.products.filter((p) => p.available));
      setSelectedPrinterId((prev) =>
        prev && printRes.printers.some((p) => p.id === prev)
          ? prev
          : (printRes.printers[0]?.id ?? ''),
      );
      setOfflineProductId((prev) => prev || catRes.products[0]?.id || '');
      await refreshOfflineQueue(targetBranchId);
    },
    [refreshOfflineQueue],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setBrowserOnline(window.navigator.onLine);
    setLocalDeviceIdState(getLocalDeviceId());
    if ('serviceWorker' in window.navigator) {
      window.navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        setSession(me.session);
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
            : 'Inicia sesión para administrar impresión y contingencias.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const previewJob = useMemo(
    () => jobs.find((j) => j.id === previewJobId) ?? jobs[0] ?? null,
    [jobs, previewJobId],
  );

  const isAuthorizedCashDevice =
    policy !== null && localDeviceId.trim() === policy.authorizedCashDeviceId.trim();

  const handlePairAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.pairWindowsPrintAgent(branchId, pairDeviceName);
      setLastPairingSecret(res.pairingSecretOnce);
      await loadAll(branchId);
      setNotice(
        `Agente Windows «${res.pairing.deviceName}» emparejado (huella ${res.pairing.tokenFingerprint}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo emparejar el agente.');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePrinterConnection = async (printer: PrinterDeviceConfig) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.upsertPrinter(branchId, {
        ...printer,
        connected: !printer.connected,
      });
      await loadAll(branchId);
      setNotice(
        `Impresora «${printer.name}» marcada como ${!printer.connected ? 'CONECTADA' : 'DESCONECTADA'}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la impresora.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePrinterMeta = async (
    printer: PrinterDeviceConfig,
    patch: {
      paperWidthMm?: PaperWidthMm;
      copies?: number;
      destination?: PrintDestination;
    },
  ) => {
    if (!branchId) return;
    setError(null);
    try {
      await apiClient.upsertPrinter(branchId, { ...printer, ...patch });
      await loadAll(branchId);
      setNotice(`Configuración de «${printer.name}» guardada.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la impresora.');
    }
  };

  const handleSendTestPrint = async (simulateNoConfirmation: boolean) => {
    if (!branchId || !selectedPrinterId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const printer = printers.find((p) => p.id === selectedPrinterId);
      const isCashTicket = printer?.destination === 'caja';
      const res = await apiClient.enqueuePrintJob(branchId, {
        printerId: selectedPrinterId,
        documentTitle:
          printer?.destination === 'caja'
            ? 'TICKET DE CAJA'
            : printer?.destination === 'barra'
              ? 'COMANDA BARRA'
              : 'COMANDA COCINA',
        orderFolio: 'BP-0001',
        lines: isCashTicket
          ? [
              { label: '2x California', right: '$300.00', note: '1 sin aguacate' },
              { label: '1x Refresco', right: '$35.00', note: 'Con hielo' },
            ]
          : printer?.destination === 'barra'
            ? [{ label: '1x Refresco', note: 'Con hielo' }]
            : [{ label: '2x California', note: '1 sin aguacate' }],
        footerLines: isCashTicket
          ? ['TOTAL VENTAS: $335.00 MXN', 'PROPINA VOLUNTARIA: $0.00']
          : undefined,
        simulateNoConfirmation,
      });
      setPreviewJobId(res.job.id);
      await loadAll(branchId);
      setNotice(
        `Trabajo enviado a ${res.job.printerName}: ${PRINT_JOB_STATUS_LABELS[res.job.status]}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar impresión.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveJob = async (jobId: string, mode: 'retry' | 'confirm_printed') => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.resolvePrintJob(branchId, jobId, mode);
      setPreviewJobId(res.job.id);
      await loadAll(branchId);
      setNotice(`Trabajo actualizado: ${PRINT_JOB_STATUS_LABELS[res.job.status]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo resolver el trabajo.');
    } finally {
      setBusy(false);
    }
  };

  const handleReprintJob = async (jobId: string) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.reprintJob(branchId, jobId);
      setPreviewJobId(res.job.id);
      await loadAll(branchId);
      setNotice(
        `Reimpresión #${res.job.reprintCount} marcada y enviada (${PRINT_JOB_STATUS_LABELS[res.job.status]}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo reimprimir.');
    } finally {
      setBusy(false);
    }
  };

  // Captura de pedido en IndexedDB cuando NO hay internet
  const handleCaptureOfflineOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !session) return;
    setError(null);
    setNotice(null);

    const product = catalog.find((p) => p.id === offlineProductId) ?? catalog[0];
    if (!product) {
      setError('No hay productos cargados para captura offline.');
      return;
    }

    const cashParsed = Number.parseFloat(offlineCashMxn.replace(',', '.'));
    const offlineCashPaidCents =
      Number.isFinite(cashParsed) && cashParsed > 0 ? Math.round(cashParsed * 100) : 0;

    if (offlineCashPaidCents > 0 && !isAuthorizedCashDevice) {
      setError(
        `Este dispositivo (${localDeviceId}) NO está autorizado para cobrar efectivo en contingencia. Solo ${policy?.authorizedCashDeviceLabel ?? 'el equipo autorizado'} puede hacerlo.`,
      );
      return;
    }

    const now = new Date().toISOString();
    const clientOpId = `off-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const op: OfflinePendingOrderOp = {
      clientOpId,
      idempotencyKey: `idem-${clientOpId}`,
      organizationId: session.organization.id,
      branchId,
      deviceId: localDeviceId,
      channel: 'mostrador',
      tableNumber: null,
      customerName: offlineCustomer.trim() || `Cliente contingencia ${offlineOps.length + 1}`,
      items: [
        {
          productId: product.id,
          name: product.name,
          unitPriceCents: product.basePriceCents,
          quantity: 1,
          note: 'Capturado sin internet',
        },
      ],
      offlineCashPaidCents,
      status: 'pendiente_envio',
      conflictReason: null,
      serverOrderId: null,
      serverFolio: null,
      createdAt: now,
      syncedAt: null,
    };

    await saveOfflineOperation(op);
    setOfflineCustomer('');
    setOfflineCashMxn('0.00');
    await refreshOfflineQueue(branchId);
    setNotice(
      `Pedido guardado localmente en IndexedDB (${op.clientOpId}). Marcado como «Pendiente de envío — NO enviado a cocina».`,
    );
  };

  // Sincronizar operaciones pendientes (idempotente: reconectar 2 veces nunca duplica)
  const handleSyncOfflineOperations = async () => {
    if (!branchId) return;
    if (isEffectivelyOffline) {
      setError(
        'Sigue sin conexión a internet. Restaura la conexión antes de sincronizar los pendientes.',
      );
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const current = await listOfflineOperations(branchId);
      let syncedNow = 0;
      let alreadySynced = 0;

      for (const op of current) {
        if (op.status === 'sincronizado') {
          // Reenviar idempotente para comprobar que reconectar 2 veces no duplica
          await apiClient.createOrder(
            branchId,
            {
              channel: op.channel,
              customer: { name: op.customerName },
              items: op.items.map((i) => ({
                productId: i.productId,
                quantity: i.quantity,
                note: i.note,
              })),
            },
            op.idempotencyKey,
          );
          alreadySynced += 1;
          continue;
        }

        try {
          const res = await apiClient.createOrder(
            branchId,
            {
              channel: op.channel,
              customer: { name: op.customerName },
              items: op.items.map((i) => ({
                productId: i.productId,
                quantity: i.quantity,
                note: i.note,
              })),
            },
            op.idempotencyKey,
          );
          await saveOfflineOperation({
            ...op,
            status: 'sincronizado',
            conflictReason: null,
            serverOrderId: res.order.id,
            serverFolio: res.order.folio,
            syncedAt: new Date().toISOString(),
          });
          syncedNow += 1;
        } catch (err) {
          await saveOfflineOperation({
            ...op,
            status: 'conflicto',
            conflictReason:
              err instanceof Error ? err.message : 'Conflicto al sincronizar operación.',
          });
        }
      }

      await refreshOfflineQueue(branchId);
      setNotice(
        `Sincronización completada sin duplicados: ${syncedNow} enviado(s) ahora, ${alreadySynced} ya confirmados por Idempotency-Key.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error durante la sincronización.');
    } finally {
      setBusy(false);
    }
  };

  const isAdmin = session?.role === 'owner' || session?.role === 'manager';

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
              Impresión ESC/POS y Contingencias · Fase 07
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              isEffectivelyOffline
                ? 'bg-[#BD400D] text-white'
                : 'bg-[#16A34A]/25 text-[#BBF7D0]'
            }`}
          >
            {isEffectivelyOffline ? (
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isEffectivelyOffline ? 'Modo sin internet' : 'En línea (PWA)'}</span>
          </span>
          <button
            type="button"
            onClick={() => setSimulateOffline((prev) => !prev)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            <CloudOff className="h-4 w-4" aria-hidden="true" />
            <span>{simulateOffline ? 'Restaurar internet' : 'Simular corte de internet'}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3.5 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3.5 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        <div
          role="tablist"
          aria-label="Secciones de impresión y contingencia"
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'impresion'}
            onClick={() => setActiveTab('impresion')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'impresion'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Impresión ESC/POS y Agente Windows</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'contingencia'}
            onClick={() => setActiveTab('contingencia')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'contingencia'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <CloudOff className="h-4 w-4" aria-hidden="true" />
            <span>
              Contingencia Offline · IndexedDB ({offlineOps.filter((o) => o.status !== 'sincronizado').length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'manual_cocina'}
            onClick={() => setActiveTab('manual_cocina')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'manual_cocina'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>Procedimiento manual de cocina</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando impresoras, cola persistente y política de contingencia...
          </div>
        ) : activeTab === 'impresion' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* IZQUIERDA: Emparejamiento + Impresoras permitidas */}
            <section className="space-y-4 lg:col-span-6">
              {isAdmin && (
                <form
                  onSubmit={(e) => void handlePairAgent(e)}
                  className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
                >
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                    <h2 className="text-sm font-extrabold text-[#162A32]">
                      Emparejamiento seguro · Agente Windows (puerto local 4310)
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      required
                      value={pairDeviceName}
                      onChange={(e) => setPairDeviceName(e.target.value)}
                      placeholder="Nombre del equipo Windows (ej. CAJA-WIN-PRINCIPAL)"
                      className="h-10 flex-1 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs font-semibold"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-10 rounded-lg bg-[#103D40] px-4 text-xs font-bold text-white"
                    >
                      Generar emparejamiento
                    </button>
                  </div>
                  {lastPairingSecret && (
                    <div className="rounded-lg border border-[#9AD8BC] bg-[#E8F7F0] p-2.5 text-xs text-[#0B6640]">
                      <strong>Token de un solo uso (copiar al agente Windows):</strong>{' '}
                      <code className="font-mono">{lastPairingSecret}</code>
                    </div>
                  )}
                  {pairings.length > 0 && (
                    <div className="space-y-1 text-xs text-[#48606A]">
                      {pairings.slice(0, 2).map((p) => (
                        <div key={p.id}>
                          Equipo <strong>{p.deviceName}</strong> · Huella{' '}
                          <code className="font-mono">{p.tokenFingerprint}</code> · {p.status}
                        </div>
                      ))}
                    </div>
                  )}
                </form>
              )}

              {/* Impresoras permitidas y registro de modelos físicos */}
              <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Impresoras permitidas y modelos físicos ({printers.length})
                </h2>
                {printers.map((prn) => (
                  <div
                    key={prn.id}
                    className="space-y-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-[#162A32]">{prn.name}</div>
                        <div className="text-[11px] text-[#48606A]">
                          {PRINT_DESTINATION_LABELS[prn.destination]} · Modelo:{' '}
                          <strong>{prn.physicalModel}</strong> · Puerto: {prn.portOrQueue}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          prn.connected
                            ? 'bg-[#E8F7F0] text-[#0B6640]'
                            : 'bg-[#FFF2F2] text-[#9B1C1C]'
                        }`}
                      >
                        {prn.connected ? 'Conectada' : 'Desconectada'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={prn.paperWidthMm}
                        aria-label={`Ancho de papel ${prn.name}`}
                        onChange={(e) =>
                          void handleUpdatePrinterMeta(prn, {
                            paperWidthMm: Number(e.target.value) as PaperWidthMm,
                          })
                        }
                        className="h-8 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-bold"
                      >
                        <option value={58}>58 mm (32 cols)</option>
                        <option value={80}>80 mm (48 cols)</option>
                      </select>

                      <select
                        value={prn.copies}
                        aria-label={`Copias ${prn.name}`}
                        onChange={(e) =>
                          void handleUpdatePrinterMeta(prn, {
                            copies: Number(e.target.value),
                          })
                        }
                        className="h-8 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-bold"
                      >
                        {[1, 2, 3].map((c) => (
                          <option key={c} value={c}>
                            {c} copia(s)
                          </option>
                        ))}
                      </select>

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleTogglePrinterConnection(prn)}
                          className="h-8 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-bold text-[#162A32] hover:bg-[#EAF2FF]"
                        >
                          {prn.connected ? 'Simular desconexión' : 'Reconectar impresora'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* DERECHA: Cola persistente, Reimpresión marcada y Vista previa ESC/POS */}
            <section className="space-y-4 lg:col-span-6">
              <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Enviar prueba ESC/POS a cola persistente
                </h2>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={selectedPrinterId}
                    onChange={(e) => setSelectedPrinterId(e.target.value)}
                    aria-label="Impresora de prueba"
                    className="h-10 flex-1 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                  >
                    {printers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.paperWidthMm}mm · {p.connected ? 'Conectada' : 'Desconectada'})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSendTestPrint(false)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#BD400D] px-3.5 text-xs font-bold text-white"
                  >
                    <Printer className="h-4 w-4" aria-hidden="true" />
                    <span>Imprimir prueba ESC/POS</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSendTestPrint(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#F5C26B] bg-[#FFFBEB] px-3.5 text-xs font-bold text-[#8C4300]"
                  >
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    <span>Simular sin confirmación (estado incierto)</span>
                  </button>
                </div>
              </div>

              {previewJob && (
                <div className="space-y-2 rounded-xl border-2 border-[#103D40] bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold text-[#103D40]">
                      Vista previa ESC/POS ({previewJob.paperWidthMm} mm · {previewJob.printerName})
                    </span>
                    <span className="font-mono text-[11px] text-[#48606A]">
                      {PRINT_JOB_STATUS_LABELS[previewJob.status]}
                    </span>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-[#0D171A] p-3 font-mono text-[11px] leading-relaxed text-[#F1F5F7]">
                    {previewJob.previewText}
                  </pre>
                </div>
              )}

              <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Cola persistente de trabajos ({jobs.length})
                </h2>
                {jobs.length === 0 ? (
                  <p className="text-xs text-[#48606A]">
                    No hay trabajos en cola todavía. Envía una prueba arriba.
                  </p>
                ) : (
                  jobs.slice(0, 8).map((job) => (
                    <div
                      key={job.id}
                      className="space-y-1.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewJobId(job.id)}
                          className="text-left font-bold text-[#162A32] hover:underline"
                        >
                          {job.documentTitle} · {job.printerName} ({job.paperWidthMm}mm)
                          {job.isReprint ? ` [REIMPRESIÓN #${job.reprintCount}]` : ''}
                        </button>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            job.status === 'impreso'
                              ? 'bg-[#E8F7F0] text-[#0B6640]'
                              : job.status === 'estado_incierto'
                                ? 'bg-[#FFF5E0] text-[#8C4300]'
                                : 'bg-[#FFF2F2] text-[#9B1C1C]'
                          }`}
                        >
                          {PRINT_JOB_STATUS_LABELS[job.status]}
                        </span>
                      </div>
                      {job.lastError && (
                        <p className="text-[11px] font-semibold text-[#9B1C1C]">
                          {job.lastError}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        {job.status !== 'impreso' && (
                          <button
                            type="button"
                            onClick={() => void handleResolveJob(job.id, 'retry')}
                            className="inline-flex h-7 items-center gap-1 rounded bg-[#103D40] px-2 text-[11px] font-bold text-white"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Reintentar</span>
                          </button>
                        )}
                        {job.status === 'estado_incierto' && (
                          <button
                            type="button"
                            onClick={() => void handleResolveJob(job.id, 'confirm_printed')}
                            className="inline-flex h-7 items-center gap-1 rounded bg-[#0B6640] px-2 text-[11px] font-bold text-white"
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            <span>Confirmar que sí salió</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleReprintJob(job.id)}
                          className="inline-flex h-7 items-center gap-1 rounded border border-[#DFE5E8] bg-white px-2 text-[11px] font-bold text-[#162A32]"
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Reimprimir (marcado)</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        ) : activeTab === 'contingencia' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* IZQUIERDA: Política y Captura offline */}
            <section className="space-y-4 lg:col-span-5">
              <div className="space-y-2 rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-4 text-xs text-[#8C4300]">
                <div className="flex items-center gap-2 font-extrabold">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  <span>Política estricta de contingencia offline</span>
                </div>
                <ul className="list-disc space-y-1 pl-4">
                  <li>
                    Dispositivo autorizado de caja:{' '}
                    <strong>{policy?.authorizedCashDeviceId ?? 'CAJA-WIN-PRINCIPAL'}</strong>
                  </li>
                  <li>
                    En contingencia <strong>solo se permite efectivo</strong> en el dispositivo
                    autorizado.
                  </li>
                  <li>
                    <strong>Prohibido simular aprobación bancaria sin conexión</strong> (tarjeta
                    deshabilitada offline).
                  </li>
                  <li>
                    Los pedidos capturados offline se señalan como{' '}
                    <strong>Pendiente de envío — NO enviado a cocina</strong> hasta reconectar.
                  </li>
                </ul>
                <div className="pt-1">
                  <label className="block font-bold">Identificador de este dispositivo:</label>
                  <input
                    type="text"
                    value={localDeviceId}
                    onChange={(e) => {
                      setLocalDeviceIdState(e.target.value);
                      setLocalDeviceId(e.target.value);
                    }}
                    className="mt-1 h-9 w-full rounded-lg border border-[#F5C26B] bg-white px-2.5 font-mono text-xs font-bold text-[#162A32]"
                  />
                </div>
              </div>

              <form
                onSubmit={(e) => void handleCaptureOfflineOrder(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Capturar pedido en cola IndexedDB (sin internet)
                </h2>
                <div>
                  <label className="block text-xs font-bold text-[#48606A]">
                    Cliente / Referencia
                  </label>
                  <input
                    type="text"
                    value={offlineCustomer}
                    onChange={(e) => setOfflineCustomer(e.target.value)}
                    placeholder="Ej. Pedido Offline 1"
                    className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#48606A]">Producto</label>
                  <select
                    value={offlineProductId}
                    onChange={(e) => setOfflineProductId(e.target.value)}
                    aria-label="Producto para captura offline"
                    className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-semibold"
                  >
                    {catalog.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatMxn(p.basePriceCents)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#48606A]">
                    Cobro en efectivo contingencia ($ MXN, solo efectivo)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={offlineCashMxn}
                    onChange={(e) => setOfflineCashMxn(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs font-bold"
                  />
                  <p className="mt-1 text-[11px] font-semibold text-[#9B1C1C]">
                    Tarjeta bancaria bloqueada sin conexión (nunca se simula aprobación).
                  </p>
                </div>
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#BD400D] px-4 text-xs font-bold text-white"
                >
                  <CloudOff className="h-4 w-4" aria-hidden="true" />
                  <span>Guardar pedido pendiente en IndexedDB</span>
                </button>
              </form>
            </section>

            {/* DERECHA: Operaciones pendientes identificadas y sincronización idempotente */}
            <section className="space-y-3 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <div>
                  <h2 className="text-sm font-extrabold text-[#162A32]">
                    Operaciones guardadas en IndexedDB ({offlineOps.length})
                  </h2>
                  <p className="text-xs text-[#48606A]">
                    Sobreviven recargas de página. Reconectar 2 veces mantiene exactamente los
                    mismos pedidos sin duplicados.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy || isEffectivelyOffline || offlineOps.length === 0}
                  onClick={() => void handleSyncOfflineOperations()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white disabled:opacity-50"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Sincronizar con servidor</span>
                </button>
              </div>

              {offlineOps.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
                  No hay operaciones offline guardadas en IndexedDB. Activa «Simular corte de
                  internet» y captura pedidos para probar la contingencia.
                </div>
              ) : (
                offlineOps.map((op) => (
                  <div
                    key={op.clientOpId}
                    className={`space-y-2 rounded-xl border p-4 text-xs ${
                      op.status === 'sincronizado'
                        ? 'border-[#9AD8BC] bg-[#E8F7F0]/50'
                        : op.status === 'conflicto'
                          ? 'border-[#F5B5B5] bg-[#FFF2F2]'
                          : 'border-[#F5C26B] bg-[#FFFBEB]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-[#103D40]">
                          {op.clientOpId}
                        </span>{' '}
                        · <strong>{op.customerName}</strong>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          op.status === 'sincronizado'
                            ? 'bg-[#E8F7F0] text-[#0B6640]'
                            : op.status === 'conflicto'
                              ? 'bg-[#FFF2F2] text-[#9B1C1C]'
                              : 'bg-[#FFF5E0] text-[#8C4300]'
                        }`}
                      >
                        {op.status === 'sincronizado'
                          ? `Sincronizado (${op.serverFolio ?? 'OK'})`
                          : op.status === 'conflicto'
                            ? 'Conflicto — revisar'
                            : 'Pendiente de envío — NO enviado a cocina'}
                      </span>
                    </div>
                    <div className="text-[#48606A]">
                      {op.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} · Clave
                      idempotente: <code className="font-mono">{op.idempotencyKey}</code>
                    </div>
                    {op.conflictReason && (
                      <div className="font-semibold text-[#9B1C1C]">
                        Conflicto: {op.conflictReason}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteOfflineOperation(op.clientOpId);
                          if (branchId) await refreshOfflineQueue(branchId);
                        }}
                        className="rounded border border-[#DFE5E8] bg-white px-2.5 py-1 text-[11px] font-bold text-[#48606A]"
                      >
                        Descartar registro local
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        ) : (
          /* PROCEDIMIENTO MANUAL PARA COCINA */
          <div className="space-y-4 rounded-xl border border-[#DFE5E8] bg-white p-6 text-sm leading-relaxed">
            <h2 className="text-lg font-extrabold text-[#162A32]">
              Procedimiento manual de cocina durante contingencia sin internet
            </h2>
            <p className="text-xs text-[#48606A]">
              Documento operativo replicado en <code>docs/PROCEDIMIENTO_MANUAL_COCINA.md</code>.
            </p>
            <ol className="list-decimal space-y-2.5 pl-5 text-sm text-[#162A32]">
              <li>
                <strong>Declarar contingencia visible:</strong> El encargado anuncia a salón,
                cocina y barra que el local opera en modo sin internet. Ningún mesero debe
                asumir que un pedido marcado como <em>«Pendiente de envío»</em> llegó al KDS.
              </li>
              <li>
                <strong>Comandas foliadas en papel (copia carbón):</strong> Cada mesero anota
                mesa/cliente, hora, platillos y notas en block foliado físico (original para
                Cocina/Barra, copia para Caja).
              </li>
              <li>
                <strong>Caja limitada a un solo dispositivo autorizado y efectivo:</strong> Solo
                el equipo Windows autorizado (<code>CAJA-WIN-PRINCIPAL</code>) registra cobros en
                efectivo. <strong>Nunca</strong> se simula aprobación de tarjeta sin conexión.
              </li>
              <li>
                <strong>Reconexión y conciliación idempotente:</strong> Al volver el internet,
                se pulsa <em>«Sincronizar con servidor»</em> en la pestaña Contingencia Offline.
                El sistema garantiza mediante <code>Idempotency-Key</code> que cada pedido se
                registre una sola vez. Los platillos ya entregados manualmente se marcan
                directamente como entregados para evitar prepararlos dos veces.
              </li>
            </ol>
          </div>
        )}
      </main>
    </div>
  );
}
