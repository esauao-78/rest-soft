'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  KeyRound,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Target,
  Wallet,
} from 'lucide-react';
import {
  formatMxn,
  type PortalDashboardResponse,
  type PortalDeviceKind,
  type PortalSensitiveProfile,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

const PORTAL_TOKEN_KEY = 'restia:portal:session-token:v1';
const PORTAL_DEVICE_ID_KEY = 'restia:portal:device-id:v1';
const PORTAL_ORG_HINT_KEY = 'restia:portal:org-hint:v1';

type PortalTab = 'horarios' | 'solicitudes' | 'recibos' | 'desarrollo';

function clearPrivatePortalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PORTAL_TOKEN_KEY);
    window.sessionStorage.removeItem(PORTAL_TOKEN_KEY);
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('restia:portal:') && k !== PORTAL_DEVICE_ID_KEY) {
        window.localStorage.removeItem(k);
      }
    }
    for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith('restia:portal:')) {
        window.sessionStorage.removeItem(k);
      }
    }
  } catch {
    // noop
  }
}

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'dev-ssr';
  let existing = window.localStorage.getItem(PORTAL_DEVICE_ID_KEY);
  if (!existing) {
    existing = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(PORTAL_DEVICE_ID_KEY, existing);
  }
  return existing;
}

export default function PortalEmpleadoPage() {
  const [token, setToken] = useState<string>('');
  const [dashboard, setDashboard] = useState<PortalDashboardResponse | null>(null);
  const [activeTab, setActiveTab] = useState<PortalTab>('horarios');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Login form
  const [orgCode, setOrgCode] = useState('brisa-del-puerto');
  const [empCode, setEmpCode] = useState('');
  const [pin, setPin] = useState('');
  const [deviceKind, setDeviceKind] = useState<PortalDeviceKind>('personal_mobile');

  // Step-up MFA
  const [stepUpChallengeId, setStepUpChallengeId] = useState<string | null>(null);
  const [stepUpDest, setStepUpDest] = useState<string>('');
  const [stepUpSandboxCode, setStepUpSandboxCode] = useState<string | undefined>(undefined);
  const [stepUpCodeInput, setStepUpCodeInput] = useState('');
  const [sensitiveProfile, setSensitiveProfile] = useState<PortalSensitiveProfile | null>(null);
  const [bankNameInput, setBankNameInput] = useState('');
  const [bankClabeInput, setBankClabeInput] = useState('');
  const [rfcInput, setRfcInput] = useState('');
  const [downloadedReceiptPreview, setDownloadedReceiptPreview] = useState<{
    periodLabel: string;
    netPayCents: number;
    cfdiUuid: string | null;
    xmlPreview: string | null;
  } | null>(null);

  // Solicitudes operativas
  const [leaveKind, setLeaveKind] = useState<
    'vacaciones' | 'permiso_con_goce' | 'permiso_sin_goce'
  >('vacaciones');
  const [leaveStart, setLeaveStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveEnd, setLeaveEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveReason, setLeaveReason] = useState('');

  const [corrDate, setCorrDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [corrTime, setCorrTime] = useState('09:00');
  const [corrKind, setCorrKind] = useState<
    'entrada' | 'salida' | 'inicio_descanso' | 'fin_descanso'
  >('salida');
  const [corrReason, setCorrReason] = useState('');

  // Entrega documental por baja laboral
  const [offboardingMode, setOffboardingMode] = useState(false);
  const [deliveryTokenInput, setDeliveryTokenInput] = useState('');
  const [offboardingData, setOffboardingData] = useState<{
    delivery: {
      employeeCode: string;
      employeeName: string;
      reason: string;
      status: string;
      expiresAt: string;
      authorizedBy: string;
    };
    receipts: Array<{
      id: string;
      periodId: string;
      netPayCents: number;
      cfdiUuid: string | null;
      status: string;
    }>;
    documents: Array<{ id: string; kind: string; title: string; fileName: string }>;
  } | null>(null);

  const loadDashboard = useCallback(async (activeToken: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.portalGetDashboard(activeToken);
      setDashboard(res);
      if (res.session.stepUpActive) {
        const prof = await apiClient.portalGetSensitiveProfile(activeToken);
        setSensitiveProfile(prof.profile);
        setBankNameInput(prof.profile.bankName || '');
      } else {
        setSensitiveProfile(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el portal.');
      clearPrivatePortalStorage();
      setToken('');
      setDashboard(null);
      setSensitiveProfile(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const orgParam = params.get('org');
    if (orgParam) setOrgCode(orgParam);
    const delToken = params.get('entrega');
    if (delToken) {
      setOffboardingMode(true);
      setDeliveryTokenInput(delToken);
    }
    const saved = window.sessionStorage.getItem(PORTAL_TOKEN_KEY);
    if (saved) {
      setToken(saved);
      void loadDashboard(saved);
    }
  }, [loadDashboard]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const deviceId = getOrCreateDeviceId();
      const res = await apiClient.portalEmployeeLogin({
        organizationSlugOrId: orgCode.trim(),
        employeeCode: empCode.trim().toUpperCase(),
        pin: pin.trim(),
        deviceId,
        deviceKind,
        deviceName:
          deviceKind === 'shared_tablet' ? 'Tablet compartida sucursal' : 'Teléfono personal PWA',
      });
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(PORTAL_TOKEN_KEY, res.portalToken);
        window.localStorage.setItem(PORTAL_ORG_HINT_KEY, orgCode.trim());
      }
      setToken(res.portalToken);
      setPin('');
      await loadDashboard(res.portalToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      if (token) {
        await apiClient.portalEmployeeLogout(token).catch(() => null);
      }
    } finally {
      clearPrivatePortalStorage();
      setToken('');
      setDashboard(null);
      setSensitiveProfile(null);
      setStepUpChallengeId(null);
      setStepUpCodeInput('');
      setStepUpSandboxCode(undefined);
      setDownloadedReceiptPreview(null);
      setPin('');
      setNotice('Sesión cerrada y datos privados locales eliminados del dispositivo.');
      setBusy(false);
    }
  };

  const handleRequestStepUp = async (channel: 'email' | 'sms') => {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.portalRequestStepUp(token, channel);
      setStepUpChallengeId(res.challengeId);
      setStepUpDest(res.maskedDestination);
      setStepUpSandboxCode(res.sandboxCodePreview);
      setNotice(`Código de verificación enviado a ${res.maskedDestination}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar verificación reforzada.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyStepUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !stepUpChallengeId) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.portalVerifyStepUp(token, stepUpChallengeId, stepUpCodeInput.trim());
      setStepUpChallengeId(null);
      setStepUpCodeInput('');
      setStepUpSandboxCode(undefined);
      setNotice('Verificación reforzada aprobada por 10 minutos.');
      await loadDashboard(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código incorrecto.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSensitive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.portalUpdateSensitiveProfile(token, {
        bankName: bankNameInput.trim() || undefined,
        bankClabe: bankClabeInput.trim() || undefined,
        rfc: rfcInput.trim() || undefined,
      });
      setSensitiveProfile(res.profile);
      setBankClabeInput('');
      setRfcInput('');
      setNotice('Datos bancarios/fiscales actualizados y cifrados correctamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron actualizar los datos.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadReceipt = async (receiptId: string) => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.portalDownloadReceipt(token, receiptId);
      setDownloadedReceiptPreview({
        periodLabel: res.periodLabel,
        netPayCents: res.receipt.netPayCents,
        cfdiUuid: res.receipt.activeCfdiUuid,
        xmlPreview: res.xmlPreview,
      });
      setNotice(`Recibo propio descargado (${res.periodLabel}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo descargar el recibo.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.portalCreateLeaveRequest(token, {
        kind: leaveKind,
        startDate: leaveStart,
        endDate: leaveEnd,
        reason: leaveReason || 'Solicitud desde portal móvil',
      });
      setLeaveReason('');
      setNotice('Solicitud registrada y enviada a revisión de RH.');
      await loadDashboard(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.portalCreateCorrection(token, {
        workDate: corrDate,
        requestedTime: corrTime,
        kind: corrKind,
        reason: corrReason,
      });
      setCorrReason('');
      setNotice('Corrección de checada enviada a revisión.');
      await loadDashboard(token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la corrección.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadOffboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.portalGetOffboardingDelivery(deliveryTokenInput.trim());
      setOffboardingData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Token de entrega inválido.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadOffboardingReceipt = async (receiptId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.portalDownloadOffboardingReceipt(
        deliveryTokenInput.trim(),
        receiptId,
      );
      setDownloadedReceiptPreview({
        periodLabel: res.receipt.periodId,
        netPayCents: res.receipt.netPayCents,
        cfdiUuid: res.receipt.activeCfdiUuid,
        xmlPreview: res.receipt.cfdiHistory[0]?.xmlPreview ?? null,
      });
      setNotice('Recibo entregado por procedimiento autorizado de baja laboral.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo descargar el recibo.');
    } finally {
      setBusy(false);
    }
  };

  // ── Vista de Login / Entrega documental ──────────────────────────────────

  if (!dashboard) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
        <header className="flex h-16 items-center justify-between bg-[#103D40] px-4 text-white">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-amber-300" />
            <div>
              <h1 className="text-sm font-bold leading-tight">Restia · Portal del Empleado</h1>
              <p className="text-[11px] text-white/75">PWA de autoservicio laboral</p>
            </div>
          </div>
          <Link
            href="/checador"
            className="rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25"
          >
            Reloj Checador
          </Link>
        </header>

        <main className="mx-auto max-w-md space-y-4 p-4 sm:p-6">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <div className="flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200">
            <button
              type="button"
              onClick={() => setOffboardingMode(false)}
              className={`flex-1 rounded-lg py-2 text-xs font-bold ${
                !offboardingMode ? 'bg-[#103D40] text-white' : 'text-slate-600'
              }`}
            >
              Acceso empleado
            </button>
            <button
              type="button"
              onClick={() => setOffboardingMode(true)}
              className={`flex-1 rounded-lg py-2 text-xs font-bold ${
                offboardingMode ? 'bg-[#103D40] text-white' : 'text-slate-600'
              }`}
            >
              Entrega por baja
            </button>
          </div>

          {!offboardingMode ? (
            <form
              onSubmit={handleLogin}
              className="space-y-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
            >
              <div>
                <h2 className="text-base font-bold text-[#103D40]">Inicia sesión operativa</h2>
                <p className="text-xs text-slate-500">
                  Usa el código de tu restaurante, tu número de empleado y tu PIN de RH.
                </p>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Código del restaurante</span>
                <input
                  value={orgCode}
                  onChange={(e) => setOrgCode(e.target.value)}
                  required
                  placeholder="ej. brisa-del-puerto"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Código de empleado</span>
                <input
                  value={empCode}
                  onChange={(e) => setEmpCode(e.target.value)}
                  required
                  placeholder="ej. EMP-001"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm uppercase"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">PIN personal</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  required
                  placeholder="4 a 6 dígitos"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tracking-widest"
                />
              </label>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Tipo de dispositivo</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeviceKind('personal_mobile')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      deviceKind === 'personal_mobile'
                        ? 'border-[#103D40] bg-[#103D40]/10 text-[#103D40]'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Mi celular</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceKind('shared_tablet')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      deviceKind === 'shared_tablet'
                        ? 'border-amber-600 bg-amber-50 text-amber-900'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    <Tablet className="h-4 w-4" />
                    <span>Tablet compartida</span>
                  </button>
                </div>
                {deviceKind === 'shared_tablet' && (
                  <p className="text-[11px] text-amber-800">
                    Modo seguro: en tablet compartida se bloquean datos bancarios, fiscales y descarga de recibos.
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#C2410C] py-3 text-sm font-bold text-white hover:bg-[#9A3412] disabled:opacity-50"
              >
                {busy ? 'Verificando...' : 'Entrar al Portal'}
              </button>
            </form>
          ) : (
            <div className="space-y-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <div>
                <h2 className="text-base font-bold text-[#103D40]">
                  Entrega documental autorizada
                </h2>
                <p className="text-xs text-slate-500">
                  Si concluiste tu relación laboral, ingresa el token de entrega autorizado por RH para descargar tus recibos y constancias.
                </p>
              </div>
              <form onSubmit={handleLoadOffboarding} className="space-y-3">
                <input
                  value={deliveryTokenInput}
                  onChange={(e) => setDeliveryTokenInput(e.target.value)}
                  required
                  placeholder="del_..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-[#103D40] py-2.5 text-xs font-bold text-white"
                >
                  Consultar documentos autorizados
                </button>
              </form>

              {offboardingData && (
                <div className="space-y-3 border-t border-slate-100 pt-3 text-xs">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="font-bold text-[#103D40]">
                      {offboardingData.delivery.employeeName} ({offboardingData.delivery.employeeCode})
                    </p>
                    <p className="text-slate-600">{offboardingData.delivery.reason}</p>
                    <p className="text-[11px] text-slate-500">
                      Autorizó: {offboardingData.delivery.authorizedBy} · Vigente hasta{' '}
                      {offboardingData.delivery.expiresAt.slice(0, 10)}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-700">
                      Recibos disponibles ({offboardingData.receipts.length})
                    </p>
                    {offboardingData.receipts.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 p-2.5"
                      >
                        <div>
                          <p className="font-semibold">{r.periodId}</p>
                          <p className="text-[11px] text-slate-500">
                            Neto: {formatMxn(r.netPayCents)} · {r.cfdiUuid ?? r.status}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDownloadOffboardingReceipt(r.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#C2410C] px-2.5 py-1.5 text-[11px] font-bold text-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Descargar</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    );
  }

  // ── Vista autenticada del Portal ─────────────────────────────────────────

  const s = dashboard.session;

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-16 text-[#162A32]">
      <header className="bg-[#103D40] px-4 py-3 text-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs text-white/75">
              {s.organizationName} · {s.branchName}
            </p>
            <h1 className="truncate text-base font-bold">
              {s.fullName}{' '}
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-[11px] font-mono">
                {s.employeeCode}
              </span>
            </h1>
            <p className="text-[11px] text-white/80">
              {s.position} · {s.department}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold hover:bg-white/25"
          >
            <LogOut className="h-4 w-4" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 p-4">
        {s.isSharedTablet && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Estás en una <strong>tablet compartida</strong>. Por seguridad, datos bancarios, fiscales y descarga de recibos están deshabilitados aquí. Recuerda cerrar sesión al terminar.
            </span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Navegación principal del portal */}
        <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              { id: 'horarios', label: 'Horarios y Turnos', icon: CalendarDays },
              { id: 'solicitudes', label: 'Checadas y Permisos', icon: Clock },
              { id: 'recibos', label: 'Propinas y Recibos', icon: Wallet },
              { id: 'desarrollo', label: 'Objetivos y Cursos', icon: Target },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold shadow-sm transition ${
                  activeTab === tab.id
                    ? 'bg-[#103D40] text-white'
                    : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* TAB 1: Horarios y Turnos */}
        {activeTab === 'horarios' && (
          <section className="space-y-4">
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="mb-3 text-sm font-bold text-[#103D40]">
                Mis horarios asignados ({dashboard.schedules.length})
              </h2>
              {dashboard.schedules.length === 0 ? (
                <p className="text-xs text-slate-500">Aún no tienes turnos publicados.</p>
              ) : (
                <div className="space-y-2">
                  {dashboard.schedules.map((sh) => (
                    <div
                      key={sh.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#103D40]">
                          {sh.workDate} · {sh.startTime} – {sh.endTime}
                        </p>
                        <p className="text-slate-500">
                          {sh.roleName} · {Math.round((sh.durationMinutes / 60) * 10) / 10} h
                          {sh.crossesMidnight ? ' (turno nocturno)' : ''}
                        </p>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        {sh.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {dashboard.vacationBalance && (
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200">
                  <p className="text-[11px] text-slate-500">Vacaciones {dashboard.vacationBalance.year}</p>
                  <p className="text-xl font-black text-[#103D40]">
                    {dashboard.vacationBalance.availableDays}
                  </p>
                  <p className="text-[11px] text-slate-500">días disponibles</p>
                </div>
                <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200">
                  <p className="text-[11px] text-slate-500">Tomados</p>
                  <p className="text-xl font-black text-slate-700">
                    {dashboard.vacationBalance.takenDays}
                  </p>
                  <p className="text-[11px] text-slate-500">días</p>
                </div>
                <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200">
                  <p className="text-[11px] text-slate-500">Pendientes</p>
                  <p className="text-xl font-black text-amber-700">
                    {dashboard.vacationBalance.pendingDays}
                  </p>
                  <p className="text-[11px] text-slate-500">por aprobar</p>
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: Checadas, Permisos y Correcciones */}
        {activeTab === 'solicitudes' && (
          <section className="grid gap-4 md:grid-cols-2">
            <form
              onSubmit={handleCreateLeave}
              className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200"
            >
              <h2 className="text-sm font-bold text-[#103D40]">Solicitar vacaciones o permiso</h2>
              <select
                value={leaveKind}
                onChange={(e) =>
                  setLeaveKind(
                    e.target.value as 'vacaciones' | 'permiso_con_goce' | 'permiso_sin_goce',
                  )
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="vacaciones">Vacaciones</option>
                <option value="permiso_con_goce">Permiso con goce</option>
                <option value="permiso_sin_goce">Permiso sin goce</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={leaveStart}
                  onChange={(e) => setLeaveStart(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="date"
                  value={leaveEnd}
                  onChange={(e) => setLeaveEnd(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <input
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value)}
                placeholder="Motivo de la solicitud"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#C2410C] py-2 text-xs font-bold text-white"
              >
                Enviar solicitud
              </button>
            </form>

            <form
              onSubmit={handleCreateCorrection}
              className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200"
            >
              <h2 className="text-sm font-bold text-[#103D40]">Solicitar corrección de checada</h2>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="date"
                  value={corrDate}
                  onChange={(e) => setCorrDate(e.target.value)}
                  className="rounded-xl border border-slate-300 px-2 py-2 text-xs"
                />
                <input
                  type="time"
                  value={corrTime}
                  onChange={(e) => setCorrTime(e.target.value)}
                  className="rounded-xl border border-slate-300 px-2 py-2 text-xs"
                />
                <select
                  value={corrKind}
                  onChange={(e) =>
                    setCorrKind(
                      e.target.value as
                        | 'entrada'
                        | 'salida'
                        | 'inicio_descanso'
                        | 'fin_descanso',
                    )
                  }
                  className="rounded-xl border border-slate-300 px-2 py-2 text-xs"
                >
                  <option value="entrada">Entrada</option>
                  <option value="salida">Salida</option>
                  <option value="inicio_descanso">Inicio descanso</option>
                  <option value="fin_descanso">Fin descanso</option>
                </select>
              </div>
              <input
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                required
                placeholder="Explica qué ocurrió con la checada"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#103D40] py-2 text-xs font-bold text-white"
              >
                Enviar corrección
              </button>
            </form>

            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 md:col-span-2">
              <h3 className="mb-2 text-sm font-bold text-[#103D40]">
                Mis checadas recientes ({dashboard.attendanceEvents.length})
              </h3>
              <div className="space-y-1.5 text-xs">
                {dashboard.attendanceEvents.length === 0 ? (
                  <p className="text-slate-500">Sin checadas registradas aún.</p>
                ) : (
                  dashboard.attendanceEvents.slice(0, 10).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2"
                    >
                      <span className="font-semibold capitalize">{ev.kind}</span>
                      <span className="font-mono text-slate-600">{ev.capturedAtLocal}</span>
                      <span className="text-[11px] text-slate-500">{ev.reviewStatus}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: Propinas, Recibos y Datos Bancarios/Fiscales */}
        {activeTab === 'recibos' && (
          <section className="space-y-4">
            {/* Propinas */}
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="mb-2 text-sm font-bold text-[#103D40]">
                Mis propinas ({dashboard.tips.length})
              </h2>
              {dashboard.tips.length === 0 ? (
                <p className="text-xs text-slate-500">Sin repartos de propinas registrados.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {dashboard.tips.map((t) => (
                    <div
                      key={t.poolId}
                      className="flex items-center justify-between rounded-xl border border-slate-200 p-2.5"
                    >
                      <div>
                        <p className="font-semibold">{t.periodLabel}</p>
                        <p className="text-[11px] text-slate-500">{t.status}</p>
                      </div>
                      <span className="font-bold text-emerald-700">
                        {formatMxn(t.amountCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Zona sensible: Verificación reforzada */}
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {s.stepUpActive ? (
                    <ShieldCheck className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <KeyRound className="h-5 w-5 text-[#C2410C]" />
                  )}
                  <div>
                    <h2 className="text-sm font-bold text-[#103D40]">
                      Recibos CFDI, Datos Bancarios y Fiscales
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {s.isSharedTablet
                        ? 'Bloqueado en tablet compartida.'
                        : s.stepUpActive
                          ? `Verificación reforzada activa hasta ${s.elevatedUntil?.slice(11, 19)} UTC`
                          : 'Requiere verificación reforzada independiente (código OTP).'}
                    </p>
                  </div>
                </div>

                {!s.isSharedTablet && !s.stepUpActive && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRequestStepUp('email')}
                      className="rounded-xl bg-[#103D40] px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Verificar por correo
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRequestStepUp('sms')}
                      className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Verificar por SMS
                    </button>
                  </div>
                )}
              </div>

              {stepUpChallengeId && !s.stepUpActive && (
                <form
                  onSubmit={handleVerifyStepUp}
                  className="mb-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs"
                >
                  <p className="font-semibold text-amber-950">
                    Ingresa el código de 6 dígitos enviado a {stepUpDest}
                  </p>
                  {stepUpSandboxCode && (
                    <p className="font-mono text-[11px] text-amber-800">
                      Código de prueba (sandbox): <strong>{stepUpSandboxCode}</strong>
                    </p>
                  )}
                  <div className="flex gap-2">
                    <input
                      value={stepUpCodeInput}
                      onChange={(e) => setStepUpCodeInput(e.target.value)}
                      required
                      placeholder="123456"
                      className="w-36 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-sm"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-[#C2410C] px-4 py-1.5 font-bold text-white"
                    >
                      Confirmar código
                    </button>
                  </div>
                </form>
              )}

              {/* Lista de recibos propios */}
              <div className="space-y-2 text-xs">
                <p className="font-semibold text-slate-700">
                  Mis recibos de nómina ({dashboard.receipts.length})
                </p>
                {dashboard.receipts.length === 0 ? (
                  <p className="text-slate-500">Sin recibos generados aún.</p>
                ) : (
                  dashboard.receipts.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
                    >
                      <div>
                        <p className="font-bold text-[#103D40]">{r.periodLabel}</p>
                        <p className="text-[11px] text-slate-500">
                          Neto: <strong>{formatMxn(r.netPayCents)}</strong> · {r.status}
                          {r.cfdiUuid ? ` · UUID ${r.cfdiUuid.slice(0, 12)}...` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy || s.isSharedTablet || !s.stepUpActive}
                        onClick={() => void handleDownloadReceipt(r.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#C2410C] px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Descargar</span>
                      </button>
                    </div>
                  ))
                )}
              </div>

              {downloadedReceiptPreview && (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs">
                  <p className="font-bold text-emerald-900">
                    Recibo descargado: {downloadedReceiptPreview.periodLabel} · Neto{' '}
                    {formatMxn(downloadedReceiptPreview.netPayCents)}
                  </p>
                  {downloadedReceiptPreview.cfdiUuid && (
                    <p className="font-mono text-[11px] text-emerald-800">
                      UUID: {downloadedReceiptPreview.cfdiUuid}
                    </p>
                  )}
                </div>
              )}

              {/* Datos bancarios y fiscales (solo visibles con Step-Up activo) */}
              {sensitiveProfile && (
                <form
                  onSubmit={handleUpdateSensitive}
                  className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-xs"
                >
                  <h3 className="font-bold text-[#103D40]">
                    Datos bancarios y fiscales (protegidos con AES-256-GCM)
                  </h3>
                  <div className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
                    <p>RFC actual: <strong>{sensitiveProfile.rfcMasked || 'Sin capturar'}</strong></p>
                    <p>CURP: <strong>{sensitiveProfile.curpMasked || 'Sin capturar'}</strong></p>
                    <p>NSS: <strong>{sensitiveProfile.nssMasked || 'Sin capturar'}</strong></p>
                    <p>
                      CLABE: <strong>{sensitiveProfile.bankClabeMasked || 'Sin capturar'}</strong>
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      value={bankNameInput}
                      onChange={(e) => setBankNameInput(e.target.value)}
                      placeholder="Banco (ej. BBVA)"
                      className="rounded-xl border border-slate-300 px-3 py-2"
                    />
                    <input
                      value={bankClabeInput}
                      onChange={(e) => setBankClabeInput(e.target.value)}
                      placeholder="Nueva CLABE (18 dígitos)"
                      className="rounded-xl border border-slate-300 px-3 py-2 font-mono"
                    />
                    <input
                      value={rfcInput}
                      onChange={(e) => setRfcInput(e.target.value)}
                      placeholder="Actualizar RFC"
                      className="rounded-xl border border-slate-300 px-3 py-2 uppercase"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-[#103D40] px-4 py-2 font-bold text-white"
                  >
                    Guardar cambios sensibles
                  </button>
                </form>
              )}
            </div>
          </section>
        )}

        {/* TAB 4: Objetivos, Comunicados, Cursos y Documentos */}
        {activeTab === 'desarrollo' && (
          <section className="space-y-4">
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-[#103D40]">
                <Bell className="h-4 w-4 text-[#C2410C]" />
                <span>Comunicados ({dashboard.announcements.length})</span>
              </h2>
              {dashboard.announcements.length === 0 ? (
                <p className="text-xs text-slate-500">No hay comunicados nuevos.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {dashboard.announcements.map((a) => (
                    <div key={a.id} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-[#103D40]">{a.title}</p>
                        {!a.isRead && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiClient.portalMarkAnnouncementRead(token, a.id);
                              await loadDashboard(token);
                            }}
                            className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700"
                          >
                            Marcar leído
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-slate-600">{a.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-[#103D40]">
                  <Target className="h-4 w-4 text-[#C2410C]" />
                  <span>Mis objetivos ({dashboard.objectives.length})</span>
                </h2>
                {dashboard.objectives.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin objetivos asignados.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {dashboard.objectives.map((o) => (
                      <div key={o.id} className="rounded-xl border border-slate-200 p-3">
                        <p className="font-bold">{o.title}</p>
                        <p className="text-slate-500">
                          Meta: {o.targetLabel} · Avance {o.progressPercent}%
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-[#103D40]">
                  <BookOpen className="h-4 w-4 text-[#C2410C]" />
                  <span>Mis cursos ({dashboard.courses.length})</span>
                </h2>
                {dashboard.courses.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin cursos asignados.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {dashboard.courses.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 p-3"
                      >
                        <div>
                          <p className="font-bold">{c.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {c.category} · {c.durationMinutes} min · {c.status}
                          </p>
                        </div>
                        {c.status !== 'completado' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiClient.portalCompleteCourse(token, c.id);
                              await loadDashboard(token);
                            }}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                          >
                            Completar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-[#103D40]">
                <FileText className="h-4 w-4 text-[#C2410C]" />
                <span>Mis documentos ({dashboard.documents.length})</span>
              </h2>
              {dashboard.documents.length === 0 ? (
                <p className="text-xs text-slate-500">Sin documentos cargados en tu expediente.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {dashboard.documents.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"
                    >
                      <span>
                        <strong>{d.title}</strong> ({d.fileName})
                      </span>
                      <span className="text-[11px] text-slate-500">{d.kind}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
