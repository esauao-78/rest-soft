'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  FileText,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  HR_CONTRACT_LABELS,
  HR_DOCUMENT_LABELS,
  formatMxn,
  type AttendanceOverviewResponse,
  type HrContractType,
  type HrDocumentKind,
  type HrEmployeeView,
  type HrOverviewResponse,
  type SessionContext,
} from '@mesa-norte/contracts';
import {
  apiClient,
  ApiClientError,
  getStoredBranchId,
  getStoredToken,
} from '@/lib/api-client';
import { HrOperationsTabs } from '@/components/hr/HrOperationsTabs';
import { HrPortalAdminTab } from '@/components/hr/HrPortalAdminTab';

type HrTab =
  | 'expedientes'
  | 'asistencia'
  | 'horarios'
  | 'incidencias'
  | 'nomina'
  | 'portal'
  | 'patrones'
  | 'documentos';

export default function RecursosHumanosPage() {
  const [session, setSession] = useState<SessionContext | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [overview, setOverview] = useState<HrOverviewResponse | null>(null);
  const [attOverview, setAttOverview] = useState<AttendanceOverviewResponse | null>(null);
  const [devName, setDevName] = useState('Tablet Entrada');
  const [devOffline, setDevOffline] = useState(true);
  const [pinDraftByEmp, setPinDraftByEmp] = useState<Record<string, string>>({});
  const [activeTab, setActiveTab] = useState<HrTab>('expedientes');
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Alta de Patrón
  const [patLegalName, setPatLegalName] = useState('');
  const [patRfc, setPatRfc] = useState('');
  const [patImss, setPatImss] = useState('');
  const [patState, setPatState] = useState('SIN');
  const [patIsn, setPatIsn] = useState('3.0');

  // Alta de Expediente
  const [empCode, setEmpCode] = useState('EMP-001');
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empMembershipId, setEmpMembershipId] = useState('');
  const [empEmployerId, setEmpEmployerId] = useState('');
  const [empDept, setEmpDept] = useState('Salón');
  const [empPosition, setEmpPosition] = useState('Mesero');
  const [empContract, setEmpContract] = useState<HrContractType>('indeterminado');
  const [empDailyMxn, setEmpDailyMxn] = useState('350');
  const [empCurp, setEmpCurp] = useState('');
  const [empRfc, setEmpRfc] = useState('');
  const [empNss, setEmpNss] = useState('');
  const [empBankName, setEmpBankName] = useState('');
  const [empClabe, setEmpClabe] = useState('');
  const [empEmergName, setEmpEmergName] = useState('');
  const [empEmergPhone, setEmpEmergPhone] = useState('');

  // Cambio salarial / documento rápido en expediente seleccionado
  const [newSalaryMxn, setNewSalaryMxn] = useState('');
  const [newSalaryReason, setNewSalaryReason] = useState('');
  const [docKind, setDocKind] = useState<HrDocumentKind>('contrato');
  const [docTitle, setDocTitle] = useState('');
  const [docFileName, setDocFileName] = useState('');
  const [docSourceMode, setDocSourceMode] = useState<'file' | 'link'>('file');
  const [docExternalUrl, setDocExternalUrl] = useState('');
  const [docFileDataUrl, setDocFileDataUrl] = useState<string | null>(null);
  const [docMimeType, setDocMimeType] = useState<string>('application/pdf');
  const [docFileSizeBytes, setDocFileSizeBytes] = useState<number | null>(null);
  const [docExpiresAt, setDocExpiresAt] = useState('');

  const loadAll = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getHrOverview(targetBranchId);
    setOverview(res);
    if (res.employers[0] && !empEmployerId) {
      setEmpEmployerId(res.employers[0].id);
    }
    try {
      const att = await apiClient.getAttendanceOverview(targetBranchId);
      setAttOverview(att);
    } catch {
      setAttOverview(null);
    }
  }, [empEmployerId]);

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
          setError('No tienes sucursales asignadas.');
          setLoading(false);
          return;
        }
        setBranchId(target);
        await loadAll(target);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? `${err.message} (${err.code})`
            : 'No se pudo cargar Recursos Humanos.',
        );
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadAll]);

  const selectedEmployee: HrEmployeeView | null =
    overview?.employees.find((e) => e.employment.id === selectedEmpId) ?? null;

  const handleCreateEmployer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.createHrEmployer(branchId, {
        legalName: patLegalName,
        rfc: patRfc,
        imssRegistryNumber: patImss,
        stateCode: patState,
        isnRatePercent: Number.parseFloat(patIsn) || 3,
      });
      setPatLegalName('');
      setPatRfc('');
      setPatImss('');
      setNotice('Patrón / Registro patronal registrado correctamente.');
      await loadAll(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el patrón.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const dailySalaryCents = Math.round((Number.parseFloat(empDailyMxn) || 0) * 100);
      const res = await apiClient.createHrEmployee(branchId, {
        employeeCode: empCode,
        fullName: empName,
        email: empEmail || undefined,
        phone: empPhone || undefined,
        membershipId: empMembershipId || null,
        employerId: empEmployerId || null,
        department: empDept,
        position: empPosition,
        contractType: empContract,
        dailySalaryCents,
        curp: empCurp || undefined,
        rfc: empRfc || undefined,
        nss: empNss || undefined,
        bankName: empBankName || undefined,
        bankClabe: empClabe || undefined,
        emergencyContactName: empEmergName || undefined,
        emergencyContactPhone: empEmergPhone || undefined,
      });
      setEmpName('');
      setEmpEmail('');
      setEmpPhone('');
      setEmpMembershipId('');
      setEmpCurp('');
      setEmpRfc('');
      setEmpNss('');
      setEmpClabe('');
      setSelectedEmpId(res.employee.employment.id);
      setNotice(
        `Expediente ${res.employee.employment.employeeCode} creado para ${res.employee.person.fullName}. Datos sensibles cifrados con AES-256-GCM.`,
      );
      await loadAll(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el expediente.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex h-16 items-center justify-between bg-[#103D40] px-4 text-white">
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
              Recursos Humanos · Expedientes y Patrones
            </h1>
            {session && overview && (
              <p className="truncate text-xs text-white/80">
                {session.organization.name} · {overview.branchName}
              </p>
            )}
          </div>
        </div>
        {branchId && (
          <button
            type="button"
            onClick={() => void loadAll(branchId)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Actualizar</span>
          </button>
        )}
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-4 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-4 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando dashboard de Recursos Humanos...
          </div>
        ) : !overview ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Este módulo requiere tener habilitado <strong>rh.base</strong> en tu plan o como complemento, y contar con rol de Dueño o Gerente.
          </div>
        ) : (
          <>
            {/* KPIs CON FÓRMULA, PERIODO Y COBERTURA */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {overview.kpis.metrics.map((m) => (
                <div
                  key={m.key}
                  className="rounded-xl border border-[#DFE5E8] bg-white p-4 shadow-2xs"
                >
                  <div className="flex items-center justify-between text-xs text-[#48606A]">
                    <span className="font-bold">{m.label}</span>
                    <span className="rounded bg-[#F6F7F9] px-2 py-0.5 font-mono text-[10px]">
                      {m.periodLabel}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-2xl font-extrabold text-[#103D40]">
                    {m.valueDisplay}
                  </div>
                  <p className="mt-1 text-[11px] text-[#48606A]">{m.formula}</p>
                  <p className="mt-0.5 text-[10px] font-semibold text-[#162A32]">
                    Cobertura: {m.coverageNote}
                  </p>
                </div>
              ))}
            </section>

            {/* TABS */}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'expedientes', label: `Expedientes (${overview.employees.length})`, icon: Users },
                  { id: 'asistencia', label: `Reloj Checador (${attOverview?.devices.length ?? 0})`, icon: ShieldCheck },
                  { id: 'horarios', label: 'Horarios (19)', icon: UserCheck },
                  { id: 'incidencias', label: 'Incidencias y Vacaciones (20)', icon: AlertCircle },
                  { id: 'nomina', label: 'Prenómina, Propinas y Nómina MX (21)', icon: FileText },
                  { id: 'portal', label: 'Portal Empleado (22)', icon: UserCheck },
                  { id: 'patrones', label: `Patrones / Registro IMSS (${overview.employers.length})`, icon: Building2 },
                  { id: 'documentos', label: `Vencimientos y Bitácora (${overview.expiringDocuments.length})`, icon: FileText },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold ${
                    activeTab === tab.id
                      ? 'bg-[#103D40] text-white'
                      : 'border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[#EEF4F4]'
                  }`}
                >
                  <tab.icon className="h-4 w-4" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {activeTab === 'expedientes' && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* LISTA DE EXPEDIENTES + MIEMBROS SIN VINCULAR */}
                <section className="space-y-4 lg:col-span-6">
                  {overview.unlinkedMembers.length > 0 && (
                    <div className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-4">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B6640]">
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Colaboradores de Equipo aún sin expediente RH ({overview.unlinkedMembers.length})
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#0B6640]">
                        Vincúlalos para reutilizar su cuenta sin duplicar personas.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {overview.unlinkedMembers.map((m) => (
                          <button
                            key={m.membershipId}
                            type="button"
                            onClick={() => {
                              setEmpMembershipId(m.membershipId);
                              setEmpName(m.fullName);
                              setEmpEmail(m.email);
                            }}
                            className="rounded-lg border border-[#0B6640]/30 bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B6640] hover:bg-[#F6F7F9]"
                          >
                            + Vincular {m.fullName}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4">
                    <h2 className="text-sm font-extrabold text-[#162A32]">
                      Expedientes de {overview.branchName}
                    </h2>
                    {overview.employees.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-[#DFE5E8] p-6 text-center text-xs text-[#48606A]">
                        Aún no hay expedientes laborales registrados en esta sucursal. Crea el primero desde el formulario derecho (pueden existir empleados operativos sin cuenta Clerk).
                      </p>
                    ) : (
                      overview.employees.map((item) => (
                        <div
                          key={item.employment.id}
                          onClick={() => setSelectedEmpId(item.employment.id)}
                          className={`cursor-pointer rounded-xl border p-3.5 transition ${
                            selectedEmpId === item.employment.id
                              ? 'border-[#103D40] bg-[#EBF4F4]'
                              : 'border-[#DFE5E8] bg-[#F6F7F9] hover:border-[#103D40]/50'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-extrabold text-[#103D40]">
                                  {item.employment.employeeCode}
                                </span>
                                <span className="text-sm font-bold text-[#162A32]">
                                  {item.person.fullName}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    item.employment.status === 'baja'
                                      ? 'bg-[#FFF2F2] text-[#9B1C1C]'
                                      : 'bg-[#E8F7F0] text-[#0B6640]'
                                  }`}
                                >
                                  {item.employment.status.toUpperCase()}
                                </span>
                              </div>
                              <div className="text-xs text-[#48606A]">
                                {item.employment.position} · {item.employment.department} ·{' '}
                                {HR_CONTRACT_LABELS[item.employment.contractType]}
                              </div>
                              <div className="mt-1 flex flex-wrap gap-2 text-[10px] text-[#48606A]">
                                <span>Patrón: {item.employerName ?? 'Sin asignar'}</span>
                                <span>· CURP: {item.person.curpMasked || 'Pendiente'}</span>
                                <span>· RFC: {item.person.rfcMasked || 'Pendiente'}</span>
                                <span>· NSS: {item.person.nssMasked || 'Pendiente'}</span>
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-mono text-sm font-extrabold text-[#103D40]">
                                {formatMxn(item.employment.dailySalaryCents)}/día
                              </div>
                              <div className="text-[11px] text-[#48606A]">
                                {formatMxn(item.employment.monthlySalaryCents)}/mes
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* DETALLE DEL EXPEDIENTE SELECCIONADO */}
                  {selectedEmployee && branchId && (
                    <div className="space-y-4 rounded-xl border-2 border-[#103D40] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE5E8] pb-2">
                        <div>
                          <h3 className="text-sm font-extrabold text-[#103D40]">
                            Ficha · {selectedEmployee.person.fullName} ({selectedEmployee.employment.employeeCode})
                          </h3>
                          <p className="text-[11px] text-[#48606A]">
                            Cuenta Clerk: {selectedEmployee.person.membershipId ? 'Vinculada' : 'Empleado operativo sin Clerk'} · CLABE: {selectedEmployee.person.bankClabeMasked || 'Sin capturar'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            const action =
                              selectedEmployee.employment.status === 'baja'
                                ? 'reingreso'
                                : 'baja';
                            const reason = window.prompt(
                              `Motivo documentado de ${action} para ${selectedEmployee.person.fullName}:`,
                            );
                            if (!reason || reason.trim().length < 3) return;
                            setBusy(true);
                            try {
                              await apiClient.terminateOrRehireHrEmployee(
                                branchId,
                                selectedEmployee.employment.id,
                                { action, reason },
                              );
                              setNotice(`Movimiento de ${action} registrado en historial.`);
                              await loadAll(branchId);
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : 'No se pudo actualizar estado.',
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                            selectedEmployee.employment.status === 'baja'
                              ? 'bg-[#103D40] text-white'
                              : 'border border-[#F5B5B5] bg-[#FFF2F2] text-[#9B1C1C]'
                          }`}
                        >
                          {selectedEmployee.employment.status === 'baja'
                            ? 'Registrar Reingreso'
                            : 'Registrar Baja'}
                        </button>
                      </div>

                      {/* HISTORIAL SALARIAL */}
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold text-[#162A32]">
                          Historial salarial ({selectedEmployee.salaryHistory.length})
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="number"
                            step="0.01"
                            value={newSalaryMxn}
                            onChange={(e) => setNewSalaryMxn(e.target.value)}
                            placeholder="Nuevo $/día"
                            className="h-9 w-28 rounded-lg border border-[#DFE5E8] px-2 font-mono text-xs"
                          />
                          <input
                            type="text"
                            value={newSalaryReason}
                            onChange={(e) => setNewSalaryReason(e.target.value)}
                            placeholder="Motivo del cambio salarial"
                            className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={busy || !newSalaryMxn}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await apiClient.addHrSalaryChange(
                                  branchId,
                                  selectedEmployee.employment.id,
                                  {
                                    dailySalaryCents: Math.round(
                                      (Number.parseFloat(newSalaryMxn) || 0) * 100,
                                    ),
                                    reason: newSalaryReason || 'Ajuste salarial',
                                  },
                                );
                                setNewSalaryMxn('');
                                setNewSalaryReason('');
                                setNotice('Cambio salarial agregado al historial.');
                                await loadAll(branchId);
                              } catch (err) {
                                setError(
                                  err instanceof Error ? err.message : 'Error al actualizar salario.',
                                );
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="h-9 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                          >
                            Aplicar cambio
                          </button>
                        </div>
                        <ul className="space-y-1 text-[11px] text-[#48606A]">
                          {selectedEmployee.salaryHistory.map((s) => (
                            <li key={s.id} className="flex justify-between rounded bg-[#F6F7F9] px-2.5 py-1">
                              <span>
                                {s.effectiveDate} · {s.reason} ({s.authorizedBy})
                              </span>
                              <strong className="font-mono text-[#162A32]">
                                {formatMxn(s.dailySalaryCents)}/día
                              </strong>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* DOCUMENTOS PRIVADOS */}
                      <div className="space-y-2 border-t border-[#DFE5E8] pt-3">
                        <div className="text-xs font-extrabold text-[#162A32]">
                          Documentos privados con bitácora de acceso ({selectedEmployee.documents.length})
                        </div>

                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setDocSourceMode('file')}
                            className={`rounded-lg px-2.5 py-1 font-bold ${
                              docSourceMode === 'file'
                                ? 'bg-[#103D40] text-white'
                                : 'border border-[#DFE5E8] bg-white text-[#48606A]'
                            }`}
                          >
                            Subir archivo desde PC
                          </button>
                          <button
                            type="button"
                            onClick={() => setDocSourceMode('link')}
                            className={`rounded-lg px-2.5 py-1 font-bold ${
                              docSourceMode === 'link'
                                ? 'bg-[#103D40] text-white'
                                : 'border border-[#DFE5E8] bg-white text-[#48606A]'
                            }`}
                          >
                            Agregar por enlace (URL)
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <select
                            value={docKind}
                            onChange={(e) => setDocKind(e.target.value as HrDocumentKind)}
                            className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
                          >
                            {(Object.keys(HR_DOCUMENT_LABELS) as HrDocumentKind[]).map((k) => (
                              <option key={k} value={k}>
                                {HR_DOCUMENT_LABELS[k]}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={docTitle}
                            onChange={(e) => setDocTitle(e.target.value)}
                            placeholder="Título (ej. Contrato 2026)"
                            className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                          />
                          <input
                            type="date"
                            value={docExpiresAt}
                            onChange={(e) => setDocExpiresAt(e.target.value)}
                            title="Fecha de vencimiento opcional"
                            className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
                          />
                        </div>

                        {docSourceMode === 'file' ? (
                          <div className="rounded-lg border border-dashed border-[#103D40]/40 bg-[#F6F7F9] p-2.5 text-xs">
                            <input
                              type="file"
                              accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) {
                                  setDocFileDataUrl(null);
                                  setDocFileSizeBytes(null);
                                  return;
                                }
                                if (file.size > 4 * 1024 * 1024) {
                                  setError(
                                    'El archivo supera 4 MB. Para archivos más pesados usa la pestaña "Agregar por enlace (URL)".',
                                  );
                                  e.target.value = '';
                                  return;
                                }
                                setError(null);
                                setDocFileName(file.name);
                                setDocMimeType(file.type || 'application/octet-stream');
                                setDocFileSizeBytes(file.size);
                                if (!docTitle.trim()) {
                                  setDocTitle(file.name.replace(/\.[^.]+$/, ''));
                                }
                                const reader = new FileReader();
                                reader.onload = () => {
                                  if (typeof reader.result === 'string') {
                                    setDocFileDataUrl(reader.result);
                                  }
                                };
                                reader.readAsDataURL(file);
                              }}
                              className="block w-full text-xs text-[#162A32] file:mr-3 file:rounded-lg file:border-0 file:bg-[#103D40] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white hover:file:bg-[#0D3235]"
                            />
                            <p className="mt-1 text-[10px] text-[#48606A]">
                              PDF, JPG, PNG, WEBP o Word (máx. 4 MB).{' '}
                              {docFileName && docFileSizeBytes
                                ? `Seleccionado: ${docFileName} (${(docFileSizeBytes / 1024).toFixed(0)} KB)`
                                : 'Se guarda de forma segura en el expediente.'}
                            </p>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="url"
                              value={docExternalUrl}
                              onChange={(e) => setDocExternalUrl(e.target.value)}
                              placeholder="https://drive.google.com/... o enlace seguro"
                              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                            />
                            <input
                              type="text"
                              value={docFileName}
                              onChange={(e) => setDocFileName(e.target.value)}
                              placeholder="Nombre opcional (ej. INE.pdf)"
                              className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                            />
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={
                            busy ||
                            !docTitle.trim() ||
                            (docSourceMode === 'file' ? !docFileName.trim() : !docExternalUrl.trim())
                          }
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            try {
                              await apiClient.uploadHrDocument(
                                branchId,
                                selectedEmployee.employment.id,
                                {
                                  kind: docKind,
                                  title: docTitle.trim(),
                                  fileName:
                                    docFileName.trim() ||
                                    (docSourceMode === 'link' ? 'Enlace externo' : ''),
                                  mimeType: docMimeType,
                                  externalUrl:
                                    docSourceMode === 'link' ? docExternalUrl.trim() : null,
                                  fileDataUrl: docSourceMode === 'file' ? docFileDataUrl : null,
                                  fileSizeBytes: docSourceMode === 'file' ? docFileSizeBytes : null,
                                  expiresAt: docExpiresAt || null,
                                },
                              );
                              setDocTitle('');
                              setDocFileName('');
                              setDocExternalUrl('');
                              setDocFileDataUrl(null);
                              setDocFileSizeBytes(null);
                              setDocExpiresAt('');
                              setNotice('Documento privado registrado y auditado.');
                              await loadAll(branchId);
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo registrar el documento.',
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#BD400D] px-3 text-xs font-bold text-white disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Registrar documento</span>
                        </button>

                        {selectedEmployee.documents.length > 0 && (
                          <ul className="space-y-1 text-[11px]">
                            {selectedEmployee.documents.map((doc) => (
                              <li
                                key={doc.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#F6F7F9] px-2.5 py-1.5"
                              >
                                <span className="min-w-0">
                                  <strong>{doc.title}</strong> ({doc.fileName})
                                  {doc.fileSizeBytes
                                    ? ` · ${(doc.fileSizeBytes / 1024).toFixed(0)} KB`
                                    : ''}
                                  {doc.expiresAt ? ` · Vence ${doc.expiresAt}` : ''}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {doc.externalUrl && (
                                    <a
                                      href={doc.externalUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="rounded border border-[#0B6640] bg-white px-2 py-0.5 text-[10px] font-bold text-[#0B6640] hover:bg-[#E8F7F0]"
                                    >
                                      Abrir enlace ↗
                                    </a>
                                  )}
                                  {doc.fileDataUrl && (
                                    <a
                                      href={doc.fileDataUrl}
                                      download={doc.fileName}
                                      className="rounded border border-[#0B6640] bg-white px-2 py-0.5 text-[10px] font-bold text-[#0B6640] hover:bg-[#E8F7F0]"
                                    >
                                      Descargar archivo
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const linkRes = await apiClient.issueHrDocumentLink(
                                        branchId,
                                        doc.id,
                                      );
                                      setNotice(
                                        `Enlace temporal privado emitido (expira ${linkRes.expiresAt.slice(11, 19)} UTC) y registrado en bitácora.`,
                                      );
                                      await loadAll(branchId);
                                    }}
                                    className="rounded border border-[#103D40] bg-white px-2 py-0.5 text-[10px] font-bold text-[#103D40]"
                                  >
                                    Generar enlace temporal (5 min)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={async () => {
                                      if (
                                        !window.confirm(
                                          `¿Eliminar el documento "${doc.title}" del expediente?`,
                                        )
                                      ) {
                                        return;
                                      }
                                      setBusy(true);
                                      setError(null);
                                      try {
                                        await apiClient.deleteHrDocument(branchId, doc.id);
                                        setNotice(`Documento "${doc.title}" eliminado del expediente.`);
                                        await loadAll(branchId);
                                      } catch (err) {
                                        setError(
                                          err instanceof Error
                                            ? err.message
                                            : 'No se pudo eliminar el documento.',
                                        );
                                      } finally {
                                        setBusy(false);
                                      }
                                    }}
                                    className="rounded border border-[#F5B5B5] bg-[#FFF2F2] px-2 py-0.5 text-[10px] font-bold text-[#9B1C1C] hover:bg-[#FDE2E2]"
                                  >
                                    Eliminar
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {/* FORMULARIO ALTA DE EXPEDIENTE */}
                <section className="lg:col-span-6">
                  <form
                    onSubmit={(e) => void handleCreateEmployee(e)}
                    className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs"
                  >
                    <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-2">
                      <UserPlus className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                      <h2 className="text-sm font-extrabold">
                        Nuevo Expediente Laboral (Persona + Relación Laboral)
                      </h2>
                    </div>

                    {empMembershipId && (
                      <div className="flex items-center justify-between rounded-lg bg-[#E8F7F0] px-3 py-1.5 text-xs font-bold text-[#0B6640]">
                        <span>Vinculando membresía Clerk existente (sin duplicar persona)</span>
                        <button
                          type="button"
                          onClick={() => setEmpMembershipId('')}
                          className="underline"
                        >
                          Quitar vínculo
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        value={empCode}
                        onChange={(e) => setEmpCode(e.target.value)}
                        placeholder="Código (EMP-001) *"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 font-mono text-xs font-bold"
                      />
                      <input
                        type="text"
                        required
                        value={empName}
                        onChange={(e) => setEmpName(e.target.value)}
                        placeholder="Nombre completo *"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 text-xs sm:col-span-2"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <input
                        type="email"
                        value={empEmail}
                        onChange={(e) => setEmpEmail(e.target.value)}
                        placeholder="Correo (opcional si es operativo sin Clerk)"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 text-xs"
                      />
                      <input
                        type="text"
                        value={empPhone}
                        onChange={(e) => setEmpPhone(e.target.value)}
                        placeholder="Teléfono / WhatsApp"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <input
                        type="text"
                        value={empDept}
                        onChange={(e) => setEmpDept(e.target.value)}
                        placeholder="Departamento"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 text-xs"
                      />
                      <input
                        type="text"
                        value={empPosition}
                        onChange={(e) => setEmpPosition(e.target.value)}
                        placeholder="Puesto"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 text-xs"
                      />
                      <select
                        value={empContract}
                        onChange={(e) => setEmpContract(e.target.value as HrContractType)}
                        className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs"
                      >
                        {(Object.keys(HR_CONTRACT_LABELS) as HrContractType[]).map((k) => (
                          <option key={k} value={k}>
                            {HR_CONTRACT_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <select
                        value={empEmployerId}
                        onChange={(e) => setEmpEmployerId(e.target.value)}
                        className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                      >
                        <option value="">Sin patrón asignado aún</option>
                        {overview.employers.map((pat) => (
                          <option key={pat.id} value={pat.id}>
                            {pat.legalName} ({pat.rfc})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={empDailyMxn}
                        onChange={(e) => setEmpDailyMxn(e.target.value)}
                        placeholder="Salario diario MXN *"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 font-mono text-xs font-bold"
                      />
                    </div>

                    <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#103D40]">
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        <span>Datos fiscales, IMSS y bancarios (cifrados AES-256-GCM)</span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          type="text"
                          value={empCurp}
                          onChange={(e) => setEmpCurp(e.target.value)}
                          placeholder="CURP"
                          className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs"
                        />
                        <input
                          type="text"
                          value={empRfc}
                          onChange={(e) => setEmpRfc(e.target.value)}
                          placeholder="RFC"
                          className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs"
                        />
                        <input
                          type="text"
                          value={empNss}
                          onChange={(e) => setEmpNss(e.target.value)}
                          placeholder="NSS (IMSS)"
                          className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={empBankName}
                          onChange={(e) => setEmpBankName(e.target.value)}
                          placeholder="Banco (ej. BBVA, Santander)"
                          className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                        />
                        <input
                          type="text"
                          value={empClabe}
                          onChange={(e) => setEmpClabe(e.target.value)}
                          placeholder="CLABE interbancaria (18 dígitos)"
                          className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={empEmergName}
                        onChange={(e) => setEmpEmergName(e.target.value)}
                        placeholder="Contacto de emergencia (Nombre)"
                        className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                      />
                      <input
                        type="text"
                        value={empEmergPhone}
                        onChange={(e) => setEmpEmergPhone(e.target.value)}
                        placeholder="Teléfono de emergencia"
                        className="h-9 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[44px] w-full rounded-xl bg-[#BD400D] text-sm font-extrabold text-white hover:bg-[#9F350A] disabled:opacity-50"
                    >
                      {busy ? 'Guardando...' : 'Crear expediente laboral'}
                    </button>
                  </form>
                </section>
              </div>
            )}

            {activeTab === 'asistencia' && branchId && (
              <div className="space-y-5">
                {!attOverview ? (
                  <div className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-center text-xs text-[#48606A]">
                    El módulo <strong>rh.asistencia</strong> (Reloj Checador) no está habilitado para esta empresa. Actívalo desde <code>/plataforma</code>.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                    <section className="space-y-4 lg:col-span-6">
                      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="text-sm font-extrabold">
                            Tablets Quiosco Autorizadas ({attOverview.devices.length})
                          </h2>
                          <Link
                            href="/checador"
                            target="_blank"
                            className="rounded-lg bg-[#103D40] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            Abrir /checador
                          </Link>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            value={devName}
                            onChange={(e) => setDevName(e.target.value)}
                            placeholder="Nombre tablet (ej. Tablet Entrada)"
                            className="h-9 flex-1 rounded-lg border border-[#DFE5E8] px-3 text-xs"
                          />
                          <label className="flex items-center gap-1.5 text-xs font-semibold">
                            <input
                              type="checkbox"
                              checked={devOffline}
                              onChange={(e) => setDevOffline(e.target.checked)}
                              className="accent-[#103D40]"
                            />
                            <span>Offline</span>
                          </label>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await apiClient.registerKioskDevice(branchId, {
                                  name: devName,
                                  offlineAllowed: devOffline,
                                });
                                setNotice('Tablet quiosco autorizada correctamente.');
                                await loadAll(branchId);
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="h-9 rounded-lg bg-[#BD400D] px-3 text-xs font-bold text-white"
                          >
                            + Autorizar tablet
                          </button>
                        </div>
                        {attOverview.devices.map((d) => (
                          <div
                            key={d.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] p-3 text-xs"
                          >
                            <div>
                              <strong>{d.name}</strong> · Offline: {d.offlineAllowed ? 'Sí' : 'No'}
                              <div className="font-mono text-[10px] text-[#48606A]">
                                Token: {d.deviceToken}
                              </div>
                            </div>
                            <Link
                              href={`/checador?token=${encodeURIComponent(d.deviceToken)}`}
                              target="_blank"
                              className="rounded-lg border border-[#103D40] bg-white px-2.5 py-1 text-[11px] font-bold text-[#103D40]"
                            >
                              Abrir en tablet
                            </Link>
                          </div>
                        ))}
                      </div>

                      <div className="rounded-xl border border-[#DFE5E8] bg-white p-4 space-y-2.5">
                        <h2 className="text-sm font-extrabold">
                          PIN individual (hash scrypt) por empleado
                        </h2>
                        {overview.employees.map((item) => (
                          <div
                            key={item.employment.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] px-3 py-2 text-xs"
                          >
                            <span>
                              <strong className="font-mono">{item.employment.employeeCode}</strong> ·{' '}
                              {item.person.fullName}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={6}
                                value={pinDraftByEmp[item.employment.id] ?? ''}
                                onChange={(e) =>
                                  setPinDraftByEmp((prev) => ({
                                    ...prev,
                                    [item.employment.id]: e.target.value
                                      .replace(/\D/g, '')
                                      .slice(0, 6),
                                  }))
                                }
                                placeholder="4-6 dígitos"
                                className="h-8 w-24 rounded border border-[#DFE5E8] bg-white px-2 text-center font-mono text-xs"
                              />
                              <button
                                type="button"
                                disabled={busy || (pinDraftByEmp[item.employment.id] ?? '').length < 4}
                                onClick={async () => {
                                  setBusy(true);
                                  try {
                                    await apiClient.setEmployeeAttendancePin(
                                      branchId,
                                      item.employment.id,
                                      pinDraftByEmp[item.employment.id] ?? '',
                                    );
                                    setPinDraftByEmp((prev) => ({
                                      ...prev,
                                      [item.employment.id]: '',
                                    }));
                                    setNotice(
                                      `PIN seguro (hash scrypt) guardado para ${item.employment.employeeCode}.`,
                                    );
                                    await loadAll(branchId);
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="h-8 rounded-lg bg-[#103D40] px-2.5 text-[11px] font-bold text-white disabled:opacity-50"
                              >
                                Guardar PIN
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:col-span-6">
                      <h2 className="text-sm font-extrabold">
                        Resumen de actividad del día ({attOverview.date})
                      </h2>
                      {attOverview.summaries.length === 0 ? (
                        <p className="text-xs text-[#48606A]">
                          Sin empleados registrados en esta sucursal.
                        </p>
                      ) : (
                        attOverview.summaries.map((s) => (
                          <div
                            key={s.employmentId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] p-3 text-xs"
                          >
                            <div>
                              <strong className="font-mono text-[#103D40]">{s.employeeCode}</strong> ·{' '}
                              <strong>{s.employeeName}</strong>
                              <div className="text-[11px] text-[#48606A]">
                                Estado: {s.currentState} · Descanso: {s.breakMinutes} min · Eventos: {s.eventCount}
                                {s.flaggedEventsCount > 0 && (
                                  <span className="ml-1 font-bold text-[#9B1C1C]">
                                    ({s.flaggedEventsCount} para revisión)
                                  </span>
                                )}
                              </div>
                            </div>
                            <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-xs font-extrabold text-[#103D40]">
                              {s.workedFormatted}
                            </span>
                          </div>
                        ))
                      )}
                    </section>
                  </div>
                )}
              </div>
            )}

            {(activeTab === 'horarios' ||
              activeTab === 'incidencias' ||
              activeTab === 'nomina') &&
              branchId && (
                <HrOperationsTabs
                  branchId={branchId}
                  tab={activeTab}
                  employees={overview.employees}
                  onNotice={(msg) => setNotice(msg)}
                  onError={(msg) => setError(msg)}
                />
              )}

            {activeTab === 'portal' && branchId && (
              <HrPortalAdminTab
                branchId={branchId}
                employees={overview.employees}
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {activeTab === 'patrones' && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <section className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-5">
                  <h2 className="text-sm font-extrabold">
                    Patrones / Registros Patronales ({overview.employers.length})
                  </h2>
                  {overview.employers.length === 0 ? (
                    <p className="text-xs text-[#48606A]">
                      Registra al menos un Patrón (razón social, RFC y registro patronal IMSS) para separar persona, relación laboral y entidad fiscal.
                    </p>
                  ) : (
                    overview.employers.map((pat) => (
                      <div
                        key={pat.id}
                        className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5 text-xs"
                      >
                        <div className="font-extrabold text-[#162A32]">{pat.legalName}</div>
                        <div className="mt-1 font-mono text-[#48606A]">
                          RFC: {pat.rfc} · Reg. IMSS: {pat.imssRegistryNumber || 'Pendiente'} · Estado: {pat.stateCode} (ISN {pat.isnRatePercent}%)
                        </div>
                      </div>
                    ))
                  )}
                </section>

                <section className="rounded-xl border border-[#DFE5E8] bg-white p-5">
                  <h2 className="text-sm font-extrabold">Alta de Patrón / Razón Social</h2>
                  <form
                    onSubmit={(e) => void handleCreateEmployer(e)}
                    className="mt-3 space-y-2.5"
                  >
                    <input
                      type="text"
                      required
                      value={patLegalName}
                      onChange={(e) => setPatLegalName(e.target.value)}
                      placeholder="Razón social (ej. Operadora Gastronómica SA de CV) *"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={patRfc}
                        onChange={(e) => setPatRfc(e.target.value)}
                        placeholder="RFC del patrón *"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 font-mono text-xs"
                      />
                      <input
                        type="text"
                        value={patImss}
                        onChange={(e) => setPatImss(e.target.value)}
                        placeholder="Registro patronal IMSS"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 font-mono text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={patState}
                        onChange={(e) => setPatState(e.target.value)}
                        placeholder="Entidad (ej. SIN)"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 font-mono text-xs"
                      />
                      <input
                        type="number"
                        step="0.1"
                        value={patIsn}
                        onChange={(e) => setPatIsn(e.target.value)}
                        placeholder="Tasa ISN (%)"
                        className="h-10 rounded-lg border border-[#DFE5E8] px-3 font-mono text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[42px] w-full rounded-xl bg-[#103D40] text-xs font-bold text-white"
                    >
                      Guardar Patrón
                    </button>
                  </form>
                </section>
              </div>
            )}

            {activeTab === 'documentos' && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <section className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-5">
                  <h2 className="text-sm font-extrabold">
                    Documentos próximos a vencer (30 días) o vencidos
                  </h2>
                  {overview.expiringDocuments.length === 0 ? (
                    <p className="text-xs text-[#48606A]">
                      Sin documentos próximos a vencer en esta sucursal.
                    </p>
                  ) : (
                    overview.expiringDocuments.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between rounded-lg bg-[#FFFBEB] p-3 text-xs text-[#8C4300]"
                      >
                        <span>
                          <strong>{d.employeeCode}</strong> · {d.employeeName} — {d.title}
                        </span>
                        <span className="font-mono font-bold">Vence {d.expiresAt}</span>
                      </div>
                    ))
                  )}
                </section>

                <section className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-5">
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                    <h2 className="text-sm font-extrabold">
                      Bitácora de consulta de documentos (sin PII)
                    </h2>
                  </div>
                  {overview.recentDocumentAccess.length === 0 ? (
                    <p className="text-xs text-[#48606A]">
                      Aún no hay consultas registradas.
                    </p>
                  ) : (
                    overview.recentDocumentAccess.map((log) => (
                      <div
                        key={log.id}
                        className="flex justify-between rounded-lg bg-[#F6F7F9] px-3 py-2 text-[11px] text-[#48606A]"
                      >
                        <span>
                          <strong>{log.actorName}</strong> · {log.action} (doc {log.documentId})
                        </span>
                        <span className="font-mono">{log.createdAt.slice(0, 16).replace('T', ' ')}</span>
                      </div>
                    ))
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
