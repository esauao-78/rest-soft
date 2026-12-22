'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import jsQR from 'jsqr';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  Copy,
  Download,
  Gift,
  Mail,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  buildLoyaltyCardCode,
  CUSTOMER_GROUP_LABELS,
  type CustomerRecord,
  type LoyaltyProgramConfig,
} from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId } from '@/lib/api-client';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function EscanearQrPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState('');
  const [orgName, setOrgName] = useState('Restia');
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loyaltyConfig, setLoyaltyConfig] = useState<LoyaltyProgramConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Escáner de cámara
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Búsqueda manual / cliente encontrado
  const [manualQuery, setManualQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null);

  // Sumar puntos
  const [earnMode, setEarnMode] = useState<'purchase' | 'points'>('purchase');
  const [purchaseAmount, setPurchaseAmount] = useState('');
  const [customPoints, setCustomPoints] = useState('10');

  // Instalación PWA y enlace compartible para meseros
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosTip, setShowIosTip] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareUrl, setShareUrl] = useState('');

  const loadCrm = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getBranchCrm(targetBranchId);
    setCustomers(res.customers);
    setLoyaltyConfig(res.loyaltyConfig);
    return res.customers;
  }, []);

  useEffect(() => {
    let active = true;
    // Asegurar manifest del escáner + Service Worker para que Chrome/Android permita instalarla como PWA
    let linkEl = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!linkEl) {
      linkEl = document.createElement('link');
      linkEl.rel = 'manifest';
      document.head.appendChild(linkEl);
    }
    linkEl.href = '/manifest-scanner.json';

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Ignorar si el navegador no soporta SW en este contexto
      });
    }

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);
    setShareUrl(`${window.location.origin}/operacion/escanear-qr`);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setInstallEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        setOrgName(me.session.organization.name);
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) {
          setError('No tienes una sucursal asignada.');
          setLoading(false);
          return;
        }
        setBranchId(branch.id);
        setBranchName(branch.name);
        await loadCrm(branch.id);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Inicia sesión con tu cuenta de restaurante para usar el escáner.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [loadCrm]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const findCustomerByCodeOrPhone = useCallback(
    (raw: string, list: CustomerRecord[] = customers): CustomerRecord | null => {
      const clean = raw.trim().toLowerCase();
      if (!clean) return null;
      const digits = clean.replace(/\D/g, '');
      return (
        list.find((c) => buildLoyaltyCardCode(c.id).toLowerCase() === clean) ??
        list.find((c) => c.id.toLowerCase() === clean) ??
        list.find((c) => digits.length >= 6 && c.phone.replace(/\D/g, '') === digits) ??
        list.find((c) => c.phone.toLowerCase() === clean) ??
        list.find((c) => c.email.toLowerCase() === clean) ??
        null
      );
    },
    [customers],
  );

  const handleQrDecoded = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code || !branchId) return;
      stopCamera();
      setError(null);
      setNotice(null);
      let found = findCustomerByCodeOrPhone(code);
      if (!found) {
        try {
          const fresh = await loadCrm(branchId);
          found = findCustomerByCodeOrPhone(code, fresh);
        } catch {
          // continuar con error claro
        }
      }
      if (!found) {
        setError(`No se encontró ningún cliente con el código «${code}» en este restaurante.`);
        return;
      }
      setSelectedCustomer(found);
      setManualQuery(buildLoyaltyCardCode(found.id));
      setNotice(`Cliente identificado: ${found.name} (${found.pointsBalance} pts).`);
    },
    [branchId, findCustomerByCodeOrPhone, loadCrm, stopCamera],
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Tu navegador no permite usar la cámara. Usa la búsqueda manual abajo.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      const tick = () => {
        const v = videoRef.current;
        const c = canvasRef.current;
        if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const imageData = ctx.getImageData(0, 0, c.width, c.height);
            const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'dontInvert',
            });
            if (decoded?.data) {
              void handleQrDecoded(decoded.data);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setCameraError(
        'No se pudo abrir la cámara. Verifica permisos en tu navegador o busca por teléfono.',
      );
      stopCamera();
    }
  }, [handleQrDecoded, stopCamera]);

  const pointsToAward = useMemo(() => {
    if (earnMode === 'points') {
      return Math.max(0, Math.round(Number.parseFloat(customPoints || '0') || 0));
    }
    const mxn = Math.max(0, Number.parseFloat(purchaseAmount || '0') || 0);
    const pesosPerPoint = Math.max(1, loyaltyConfig?.pesosPerPoint ?? 10);
    return Math.floor(mxn / pesosPerPoint);
  }, [customPoints, earnMode, loyaltyConfig?.pesosPerPoint, purchaseAmount]);

  const handleEarnPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !selectedCustomer || pointsToAward <= 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const refLabel =
        earnMode === 'purchase'
          ? `Escáner QR · Compra $${(Number.parseFloat(purchaseAmount || '0') || 0).toFixed(2)}`
          : `Escáner QR · Bono visita`;
      const res = await apiClient.applyLoyaltyEvent(branchId, {
        customerId: selectedCustomer.id,
        type: 'acumulacion',
        points: pointsToAward,
        reference: refLabel,
        eventKey: `qr-earn-${selectedCustomer.id}-${Date.now()}`,
      });
      setSelectedCustomer(res.customer);
      setCustomers((prev) =>
        prev.map((c) => (c.id === res.customer.id ? res.customer : c)),
      );
      setPurchaseAmount('');
      setNotice(
        `+${pointsToAward} pts sumados a ${res.customer.name}. Nuevo saldo: ${res.customer.pointsBalance} pts.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron sumar los puntos.');
    } finally {
      setBusy(false);
    }
  };

  const handleRedeem = async (rewardId: string, rewardName: string) => {
    if (!branchId || !selectedCustomer) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.redeemLoyaltyReward(branchId, {
        customerId: selectedCustomer.id,
        rewardId,
      });
      setSelectedCustomer(res.customer);
      setCustomers((prev) =>
        prev.map((c) => (c.id === res.customer.id ? res.customer : c)),
      );
      setNotice(
        `Premio «${rewardName}» canjeado para ${res.customer.name}. Saldo restante: ${res.customer.pointsBalance} pts.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo canjear el premio.');
    } finally {
      setBusy(false);
    }
  };

  const handleInstallClick = async () => {
    if (installEvent) {
      await installEvent.prompt();
      await installEvent.userChoice;
      setInstallEvent(null);
      return;
    }
    setShowIosTip((prev) => !prev);
  };

  const handleCopyShareLink = async () => {
    const url = shareUrl || `${window.location.origin}/operacion/escanear-qr`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setNotice(`Enlace para meseros: ${url}`);
    }
  };

  const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(
    `Instala la app Escáner QR de ${orgName} en tu celular para escanear clientes y sumar puntos:\n${shareUrl || ''}`,
  )}`;

  const mailShareHref = `mailto:?subject=${encodeURIComponent(
    `App Escáner QR · ${orgName}`,
  )}&body=${encodeURIComponent(
    `Hola, abre este enlace desde tu celular e instálalo en tu pantalla de inicio para escanear códigos QR de clientes:\n\n${shareUrl || ''}`,
  )}`;

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-12 text-[#162A32]">
      <header className="sticky top-0 z-20 border-b border-[#DFE5E8] bg-[#103D40] px-4 py-3 text-white">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/operacion/clientes"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
              aria-label="Volver a clientes"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold">Escáner QR de Clientes</div>
              <div className="truncate text-[11px] text-white/75">
                {orgName} · {branchName || 'Sucursal'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 text-xs font-bold text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Instalar
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-lg space-y-4 p-4">
        {/* Tarjeta PWA: Instalar y compartir con meseros */}
        <section className="space-y-2.5 rounded-2xl border border-[#DFE5E8] bg-white p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-xs font-extrabold text-[#103D40]">
                Instala y comparte el escáner con tus meseros
              </h2>
              <p className="text-[11px] text-[#48606A]">
                {isInstalled
                  ? 'App instalada en este celular · lista para escanear.'
                  : 'Comparte este enlace a tus meseros/cajeros para instalarlo en Android o iPhone.'}
              </p>
            </div>
            {isInstalled && (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#0B6640]" aria-hidden="true" />
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {!isInstalled && (
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#BD400D] px-2.5 text-[11px] font-bold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Instalar app
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-[11px] font-bold text-[#162A32]"
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedLink ? '¡Copiado!' : 'Copiar link'}
            </button>
            <a
              href={whatsappShareHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-[11px] font-bold text-[#0B6640]"
            >
              <Share2 className="h-3.5 w-3.5" />
              WhatsApp
            </a>
            <a
              href={mailShareHref}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-[11px] font-bold text-[#103D40]"
            >
              <Mail className="h-3.5 w-3.5" />
              Correo
            </a>
          </div>
          {showIosTip && (
            <div className="rounded-xl border border-[#103D40]/20 bg-[#EBF4F4] p-2.5 text-[11px] text-[#103D40]">
              <strong>Android (Chrome):</strong> menú ⋮ → <em>Instalar aplicación</em> o{' '}
              <em>Agregar a pantalla principal</em>.
              <br />
              <strong>iPhone (Safari):</strong> botón Compartir ↑ →{' '}
              <em>Agregar a pantalla de inicio</em>.
            </div>
          )}
        </section>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-[#9B1C1C]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-[#0B6640]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#DFE5E8] bg-white p-10 text-xs text-[#48606A]">
            <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            Cargando clientes del restaurante…
          </div>
        ) : !branchId ? (
          <div className="rounded-2xl border border-[#DFE5E8] bg-white p-6 text-center text-sm">
            <p className="font-bold">Inicia sesión con tu cuenta de restaurante</p>
            <Link
              href="/acceso"
              className="mt-3 inline-flex h-10 items-center justify-center rounded-xl bg-[#103D40] px-5 text-xs font-bold text-white"
            >
              Ir a iniciar sesión
            </Link>
          </div>
        ) : (
          <>
            {/* Visor de cámara QR */}
            <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-[#103D40]" />
                  <h2 className="text-sm font-extrabold">Escanear QR del cliente</h2>
                </div>
                <button
                  type="button"
                  onClick={() => (cameraActive ? stopCamera() : void startCamera())}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white ${
                    cameraActive ? 'bg-[#9B1C1C]' : 'bg-[#103D40]'
                  }`}
                >
                  {cameraActive ? (
                    <>
                      <CameraOff className="h-4 w-4" /> Detener
                    </>
                  ) : (
                    <>
                      <Camera className="h-4 w-4" /> Abrir cámara
                    </>
                  )}
                </button>
              </div>

              {cameraError && (
                <p className="rounded-lg bg-amber-50 p-2 text-[11px] font-medium text-amber-800">
                  {cameraError}
                </p>
              )}

              <div
                className={`relative overflow-hidden rounded-xl bg-[#162A32] ${
                  cameraActive ? 'block' : 'hidden'
                }`}
              >
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="h-64 w-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-44 w-44 rounded-2xl border-2 border-white/90 shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
                </div>
              </div>
              <canvas ref={canvasRef} className="hidden" />

              {/* Búsqueda manual por código o teléfono */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleQrDecoded(manualQuery);
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]" />
                  <input
                    type="text"
                    value={manualQuery}
                    onChange={(e) => setManualQuery(e.target.value)}
                    placeholder="O escribe código QR / teléfono…"
                    className="h-10 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] pl-9 pr-3 text-xs font-medium"
                  />
                </div>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white"
                >
                  Buscar
                </button>
              </form>
            </section>

            {/* Tarjeta del cliente encontrado */}
            {selectedCustomer && (
              <section className="space-y-4 rounded-2xl border border-[#103D40]/20 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2 border-b border-[#F0F3F5] pb-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B6640]">
                      <UserCheck className="h-4 w-4" />
                      {CUSTOMER_GROUP_LABELS[selectedCustomer.group]}
                    </div>
                    <h3 className="truncate text-lg font-extrabold text-[#162A32]">
                      {selectedCustomer.name}
                    </h3>
                    <p className="text-[11px] text-[#48606A]">
                      {selectedCustomer.phone} ·{' '}
                      <code className="font-mono font-bold text-[#103D40]">
                        {buildLoyaltyCardCode(selectedCustomer.id)}
                      </code>
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#E8F7F0] px-3 py-2 text-right">
                    <div className="text-[10px] font-bold uppercase text-[#0B6640]">Saldo</div>
                    <div className="font-mono text-xl font-extrabold text-[#0B6640]">
                      {selectedCustomer.pointsBalance} pts
                    </div>
                  </div>
                </div>

                {/* Sumar puntos */}
                <form onSubmit={(e) => void handleEarnPoints(e)} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#103D40]">
                      <Sparkles className="h-4 w-4 text-[#BD400D]" />
                      Sumar puntos
                    </span>
                    <div className="inline-flex rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-0.5 text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => setEarnMode('purchase')}
                        className={`rounded-md px-2 py-1 ${
                          earnMode === 'purchase' ? 'bg-[#103D40] text-white' : 'text-[#48606A]'
                        }`}
                      >
                        Por compra ($)
                      </button>
                      <button
                        type="button"
                        onClick={() => setEarnMode('points')}
                        className={`rounded-md px-2 py-1 ${
                          earnMode === 'points' ? 'bg-[#103D40] text-white' : 'text-[#48606A]'
                        }`}
                      >
                        Puntos directos
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    {earnMode === 'purchase' ? (
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        value={purchaseAmount}
                        onChange={(e) => setPurchaseAmount(e.target.value)}
                        placeholder="Total de la cuenta ($ MXN)"
                        className="h-11 flex-1 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-sm font-bold"
                      />
                    ) : (
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={customPoints}
                        onChange={(e) => setCustomPoints(e.target.value)}
                        placeholder="Puntos a sumar"
                        className="h-11 flex-1 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-sm font-bold"
                      />
                    )}
                    <button
                      type="submit"
                      disabled={busy || pointsToAward <= 0}
                      className="inline-flex h-11 items-center gap-1 rounded-xl bg-[#BD400D] px-4 text-xs font-extrabold text-white disabled:opacity-40"
                    >
                      <Plus className="h-4 w-4" />
                      {pointsToAward} pts
                    </button>
                  </div>
                </form>

                {/* Canjear premios */}
                {loyaltyConfig && loyaltyConfig.rewards.length > 0 && (
                  <div className="space-y-2 border-t border-[#F0F3F5] pt-3">
                    <div className="inline-flex items-center gap-1 text-xs font-extrabold text-[#103D40]">
                      <Gift className="h-4 w-4 text-[#BD400D]" />
                      Canjear premios
                    </div>
                    <div className="space-y-1.5">
                      {loyaltyConfig.rewards.map((rw) => {
                        const canRedeem = selectedCustomer.pointsBalance >= rw.pointsCost;
                        return (
                          <div
                            key={rw.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-[#162A32]">
                                {rw.name}
                              </div>
                              <div className="font-mono text-[11px] font-semibold text-[#48606A]">
                                {rw.pointsCost} pts
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busy || !canRedeem}
                              onClick={() => void handleRedeem(rw.id, rw.name)}
                              className="h-8 shrink-0 rounded-lg bg-[#103D40] px-3 text-[11px] font-bold text-white disabled:opacity-35"
                            >
                              Canjear
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomer(null);
                    setManualQuery('');
                    void startCamera();
                  }}
                  className="h-10 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] text-xs font-bold text-[#103D40]"
                >
                  Escanear siguiente cliente
                </button>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
