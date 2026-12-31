'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Eye,
  History,
  KeyRound,
  MailPlus,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Trash2,
  UserX,
} from 'lucide-react';
import {
  ALL_USER_VIEWS,
  DEFAULT_VIEWS_BY_ROLE,
  OPERATIONAL_ACTION_LABELS,
  OPERATIONAL_PROFILE_DEFAULTS,
  OPERATIONAL_PROFILE_LABELS,
  ROLE_LABELS,
  USER_VIEW_LABELS,
  canManageAdministrators,
  isAdministrator,
  memberRoleLabel,
  resolveMemberAllowedViews,
  resolveOperationalProfile,
  type AuditLogEntry,
  type BranchSummary,
  type InvitationRecord,
  type MemberRecord,
  type MembershipRole,
  type OperationalActionKey,
  type OperationalProfileConfig,
  type OperationalProfileKey,
  type OrganizationSummary,
  type UserViewKey,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';
import { OperationalProfilePreviewModal } from '@/components/auth/OperationalProfilePreviewModal';
import { SwitchEmployeeModal } from '@/components/auth/SwitchEmployeeModal';
import { ModuleNav } from '@/components/suite/ModuleNav';

type InviteRole = MembershipRole | 'administrador';

const defaultViewsOf = (role: InviteRole): UserViewKey[] =>
  role === 'administrador' ? [...ALL_USER_VIEWS] : [...DEFAULT_VIEWS_BY_ROLE[role]];

interface OpProfileDraft {
  profileKey: OperationalProfileKey;
  homeRoute: string;
  zonesText: string;
  stationsText: string;
  allowedActions: OperationalActionKey[];
  accessStartTime: string;
  accessEndTime: string;
  validFrom: string;
  validUntil: string;
  strictWorkspaceMode: boolean;
  deviceCode: string;
  operationalPin: string;
}

const COPILOT_HINT = (
  <p className="mt-2 text-xs text-[#48606A]">
    Con «Copiloto con IA», la persona consulta y hace cambios solo en las pantallas que tiene marcadas.
    Solo el dueño o un administrador puede activarlo.
  </p>
);

export default function EquipoAccesosPage() {
  const [organization, setOrganization] = useState<OrganizationSummary | null>(null);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  /** Dueño o administrador: nombra administradores y activa el copiloto */
  const [canGrant, setCanGrant] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Formulario de invitación
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<InviteRole>('waiter');
  const [inviteViews, setInviteViews] = useState<UserViewKey[]>([
    ...DEFAULT_VIEWS_BY_ROLE.waiter,
  ]);
  const [inviteBranchIds, setInviteBranchIds] = useState<string[]>([]);
  const [pinDrafts, setPinDrafts] = useState<Record<string, string>>({});
  const [savingPinId, setSavingPinId] = useState<string | null>(null);
  const [viewsDrafts, setViewsDrafts] = useState<Record<string, UserViewKey[]>>({});
  const [editingViewsId, setEditingViewsId] = useState<string | null>(null);
  const [savingViewsId, setSavingViewsId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Fase 69L: Perfiles operativos, vista previa y cambio de empleado en tablet
  const [editingOpId, setEditingOpId] = useState<string | null>(null);
  const [opDrafts, setOpDrafts] = useState<Record<string, OpProfileDraft>>({});
  const [savingOpId, setSavingOpId] = useState<string | null>(null);
  const [previewMember, setPreviewMember] = useState<{
    name: string;
    deviceCode?: string | null;
    branchNames: string[];
    profile: OperationalProfileConfig;
  } | null>(null);
  const [showSwitchModal, setShowSwitchModal] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [teamRes, auditRes, me] = await Promise.all([
        apiClient.listTeam(),
        apiClient.listAudit(),
        apiClient.getMe(),
      ]);
      setCanGrant(canManageAdministrators(me.session));
      setOrganization(teamRes.organization);
      setBranches(teamRes.branches);
      setMembers(teamRes.members);
      setPinDrafts(
        Object.fromEntries(
          teamRes.members.map((m) => [m.membershipId, m.pinCode ?? '']),
        ),
      );
      setViewsDrafts(
        Object.fromEntries(
          teamRes.members.map((m) => [
            m.membershipId,
            resolveMemberAllowedViews(m.role, m.allowedViews, m.operationalProfile),
          ]),
        ),
      );
      setOpDrafts(
        Object.fromEntries(
          teamRes.members.map((m) => {
            const prof = resolveOperationalProfile(m.role, m.operationalProfile);
            return [
              m.membershipId,
              {
                profileKey: prof.profileKey,
                homeRoute: prof.homeRoute,
                zonesText: prof.allowedZones.join(', '),
                stationsText: prof.allowedStations.join(', '),
                allowedActions: [...prof.allowedActions],
                accessStartTime: prof.accessStartTime ?? '',
                accessEndTime: prof.accessEndTime ?? '',
                validFrom: prof.validFrom ?? '',
                validUntil: prof.validUntil ?? '',
                strictWorkspaceMode: prof.strictWorkspaceMode,
                deviceCode: m.deviceCode ?? '',
                operationalPin: '',
              },
            ];
          }),
        ),
      );
      setInvitations(teamRes.invitations);
      setAuditLogs(auditRes.logs);
      setInviteBranchIds((prev) =>
        prev.length > 0 ? prev : teamRes.branches.map((b) => b.id),
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`${err.message} (${err.code})`);
      } else {
        setError('No se pudo cargar la información del equipo.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (inviteViews.length === 0) {
      setError('Selecciona al menos una pantalla visible para el colaborador.');
      return;
    }
    try {
      await apiClient.createInvitation({
        email: inviteEmail,
        fullName: inviteName.trim() || undefined,
        role: inviteRole,
        branchIds: inviteBranchIds,
        allowedViews: inviteViews,
      });
      setInviteName('');
      setInviteEmail('');
      setNotice(
        `Colaborador agregado con ${inviteViews.length} pantalla(s) autorizadas. Ya aparece en "Miembros de la empresa".`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar invitación.');
    }
  };

  const handleDeleteMember = async (member: MemberRecord) => {
    const confirmed = window.confirm(
      `¿Eliminar permanentemente a ${member.fullName} (${member.email})? Perderá todo acceso a la empresa.`,
    );
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    setDeletingId(member.membershipId);
    try {
      await apiClient.deleteMember(member.membershipId);
      setNotice(`Usuario ${member.fullName} eliminado correctamente.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el usuario.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSavePin = async (member: MemberRecord) => {
    setError(null);
    setNotice(null);
    setSavingPinId(member.membershipId);
    try {
      const pinValue = (pinDrafts[member.membershipId] ?? '').trim();
      await apiClient.updateMemberPin(member.membershipId, pinValue || null);
      setNotice(
        pinValue
          ? `PIN de autorización actualizado para ${member.fullName}.`
          : `PIN de autorización removido para ${member.fullName}.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el PIN.');
    } finally {
      setSavingPinId(null);
    }
  };

  const handleSaveViews = async (member: MemberRecord) => {
    setError(null);
    setNotice(null);
    setSavingViewsId(member.membershipId);
    try {
      const selected = viewsDrafts[member.membershipId] ?? [];
      await apiClient.updateMemberViews(member.membershipId, selected);
      setEditingViewsId(null);
      setNotice(
        `Permisos de pantallas actualizados para ${member.fullName} (${selected.length} pantalla(s) visibles).`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los permisos.');
    } finally {
      setSavingViewsId(null);
    }
  };

  const handleCloseSessions = async (member?: MemberRecord) => {
    const question = member
      ? `¿Cerrar la sesión de ${member.fullName} en todos sus dispositivos?`
      : '¿Cerrar la sesión de todos en todos los dispositivos? Tú también tendrás que entrar de nuevo.';
    if (!window.confirm(question)) return;
    setError(null);
    setNotice(null);
    try {
      if (member) {
        await apiClient.closeMemberSessions(member.membershipId);
        setNotice(`Se cerraron las sesiones de ${member.fullName}. Puede volver a entrar.`);
      } else {
        await apiClient.closeAllSessions();
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cerrar las sesiones.');
    }
  };

  const handleToggleRevoke = async (member: MemberRecord) => {
    setError(null);
    setNotice(null);
    try {
      if (member.status === 'active') {
        await apiClient.revokeMember(
          member.membershipId,
          `Revocación manual desde panel de equipo para ${member.email}`,
        );
        setNotice(
          `Acceso revocado para ${member.fullName}. Su siguiente operación será denegada inmediatamente.`,
        );
      } else {
        await apiClient.restoreMember(
          member.membershipId,
          `Reactivación manual desde panel de equipo para ${member.email}`,
        );
        setNotice(`Acceso reactivado para ${member.fullName}.`);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el acceso.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex h-16 items-center justify-between bg-[#103D40] px-4 text-white">
        <div className="flex items-center gap-3">
          <ModuleNav />
          <div>
            <h1 className="text-base font-bold">
              Equipo, Roles y Auditoría {organization ? `· ${organization.name}` : ''}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSwitchModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cambiar empleado (PIN)</span>
          </button>
          <Link
            href="/configuracion/apps"
            className="rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
          >
            Enviar apps
          </Link>
          <Link
            href="/acceso"
            className="rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
          >
            Cambiar cuenta
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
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
            className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-4 text-sm font-semibold text-[#0B6640]"
          >
            {notice}
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando miembros y registro de auditoría...
          </div>
        ) : (
          <>
            {/* Miembros activos y revocación inmediata */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex flex-wrap items-center gap-2 border-b border-[#DFE5E8] pb-3">
                <ShieldCheck className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-base font-bold">Miembros de la empresa</h2>
                <button
                  type="button"
                  onClick={() => void handleCloseSessions()}
                  className="ml-auto min-h-[44px] rounded-xl border border-[#DFE5E8] px-3.5 py-2 text-xs font-bold text-[#103D40] hover:bg-[#F6F7F9]"
                >
                  Cerrar todas las sesiones
                </button>
              </div>

              <ul className="mt-4 space-y-2.5">
                {members.map((member) => {
                  const branchNames = branches
                    .filter((b) => member.branchIds.includes(b.id))
                    .map((b) => b.name);

                  return (
                    <li
                      key={member.membershipId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#162A32]">
                            {member.fullName}
                          </span>
                          <span className="rounded-md bg-[#103D40]/10 px-2 py-0.5 text-xs font-bold text-[#103D40]">
                            {memberRoleLabel(member)}
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                              member.status === 'active'
                                ? 'bg-[#E8F7F0] text-[#0B6640]'
                                : 'bg-[#FFF2F2] text-[#9B1C1C]'
                            }`}
                          >
                            {member.status === 'active' ? 'Activo' : 'Revocado'}
                          </span>
                        </div>
                        <div className="text-xs text-[#48606A]">{member.email}</div>
                        <div className="mt-0.5 text-xs text-[#48606A]">
                          Sucursales: {branchNames.join(', ') || 'Sin asignar'}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-white px-2.5 py-1.5">
                          <span className="text-[11px] font-bold text-[#48606A]">PIN:</span>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            value={pinDrafts[member.membershipId] ?? ''}
                            onChange={(e) =>
                              setPinDrafts((prev) => ({
                                ...prev,
                                [member.membershipId]: e.target.value.replace(/\D/g, '').slice(0, 6),
                              }))
                            }
                            placeholder="4-6 dígitos"
                            aria-label={`PIN de autorización para ${member.fullName}`}
                            className="h-7 w-20 rounded border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-center font-mono text-xs font-bold"
                          />
                          <button
                            type="button"
                            disabled={savingPinId === member.membershipId}
                            onClick={() => void handleSavePin(member)}
                            className="h-7 rounded-lg bg-[#103D40] px-2.5 text-[11px] font-bold text-white hover:bg-[#0B2D30]"
                          >
                            {savingPinId === member.membershipId ? '...' : 'Guardar PIN'}
                          </button>
                        </div>

                        {member.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingOpId((prev) =>
                                prev === member.membershipId ? null : member.membershipId,
                              )
                            }
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#BD400D]/50 bg-orange-50 px-3 py-2 text-xs font-bold text-[#BD400D] hover:bg-orange-100"
                          >
                            <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {editingOpId === member.membershipId
                                ? 'Cerrar perfil'
                                : `Perfil: ${OPERATIONAL_PROFILE_LABELS[resolveOperationalProfile(member.role, member.operationalProfile).profileKey]}`}
                            </span>
                          </button>
                        )}

                        {member.role !== 'owner' && !isAdministrator(member) && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingViewsId((prev) =>
                                prev === member.membershipId ? null : member.membershipId,
                              )
                            }
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#103D40] bg-white px-3 py-2 text-xs font-bold text-[#103D40] hover:bg-[#EBF4F4]"
                          >
                            <span>
                              {editingViewsId === member.membershipId
                                ? 'Cerrar permisos'
                                : `Permisos (${(viewsDrafts[member.membershipId] ?? []).length})`}
                            </span>
                          </button>
                        )}

                        {member.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => void handleCloseSessions(member)}
                            className="min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-3.5 py-2 text-xs font-bold text-[#103D40] hover:bg-[#F6F7F9]"
                          >
                            Cerrar sesiones
                          </button>
                        )}

                        {member.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => void handleToggleRevoke(member)}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                              member.status === 'active'
                                ? 'border border-[#F5B5B5] bg-[#FFF2F2] text-[#9B1C1C] hover:bg-[#FEE4E4]'
                                : 'bg-[#103D40] text-white hover:bg-[#0B2D30]'
                            }`}
                          >
                            {member.status === 'active' ? (
                              <>
                                <UserX className="h-4 w-4" aria-hidden="true" />
                                <span>Revocar acceso</span>
                              </>
                            ) : (
                              <>
                                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                                <span>Reactivar acceso</span>
                              </>
                            )}
                          </button>
                        )}

                        {member.role !== 'owner' && (
                          <button
                            type="button"
                            disabled={deletingId === member.membershipId}
                            onClick={() => void handleDeleteMember(member)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#F5B5B5] bg-white px-3 py-2 text-xs font-bold text-[#9B1C1C] hover:bg-[#FFF2F2] disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {deletingId === member.membershipId ? 'Eliminando...' : 'Eliminar'}
                            </span>
                          </button>
                        )}
                      </div>

                      {editingOpId === member.membershipId &&
                        member.role !== 'owner' &&
                        opDrafts[member.membershipId] && (() => {
                          const d = opDrafts[member.membershipId]!;
                          const patchDraft = (patch: Partial<OpProfileDraft>) =>
                            setOpDrafts((prev) => ({
                              ...prev,
                              [member.membershipId]: { ...prev[member.membershipId]!, ...patch },
                            }));
                          const buildPreviewProfile = (): OperationalProfileConfig => ({
                            profileKey: d.profileKey,
                            homeRoute: d.homeRoute,
                            allowedZones: d.zonesText
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                            allowedStations: d.stationsText
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                            allowedActions: d.allowedActions,
                            accessStartTime: d.accessStartTime || null,
                            accessEndTime: d.accessEndTime || null,
                            validFrom: d.validFrom || null,
                            validUntil: d.validUntil || null,
                            strictWorkspaceMode: d.strictWorkspaceMode,
                          });
                          const handleSaveOpProfile = async () => {
                            setSavingOpId(member.membershipId);
                            setError(null);
                            setNotice(null);
                            try {
                              await apiClient.updateMemberOperationalProfile(member.membershipId, {
                                profileKey: d.profileKey,
                                homeRoute: d.homeRoute,
                                allowedZones: d.zonesText
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                                allowedStations: d.stationsText
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                                allowedActions: d.allowedActions,
                                accessStartTime: d.accessStartTime || null,
                                accessEndTime: d.accessEndTime || null,
                                validFrom: d.validFrom || null,
                                validUntil: d.validUntil || null,
                                strictWorkspaceMode: d.strictWorkspaceMode,
                                deviceCode: d.deviceCode || null,
                                ...(d.operationalPin.trim()
                                  ? { operationalPin: d.operationalPin.trim() }
                                  : {}),
                              });
                              setNotice(
                                `Perfil operativo (${OPERATIONAL_PROFILE_LABELS[d.profileKey]}) guardado para ${member.fullName}.`,
                              );
                              setEditingOpId(null);
                              await loadData();
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo guardar el perfil operativo.',
                              );
                            } finally {
                              setSavingOpId(null);
                            }
                          };

                          return (
                            <div className="mt-2 w-full space-y-3 rounded-xl border border-[#BD400D]/30 bg-white p-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <div className="text-xs font-extrabold text-[#103D40]">
                                    Perfil operativo · {member.fullName}
                                  </div>
                                  <div className="text-[11px] text-[#48606A]">
                                    Define la pantalla inicial, zonas/estaciones y cambio por PIN en tablet compartida.
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewMember({
                                      name: member.fullName,
                                      deviceCode: d.deviceCode || member.deviceCode,
                                      branchNames: branches
                                        .filter((b) => member.branchIds.includes(b.id))
                                        .map((b) => b.name),
                                      profile: buildPreviewProfile(),
                                    })
                                  }
                                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#103D40] bg-[#EBF4F4] px-3 text-xs font-bold text-[#103D40]"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Ver como este empleado
                                </button>
                              </div>

                              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    Perfil operativo
                                  </span>
                                  <select
                                    value={d.profileKey}
                                    onChange={(e) => {
                                      const nextKey = e.target.value as OperationalProfileKey;
                                      const def = OPERATIONAL_PROFILE_DEFAULTS[nextKey];
                                      patchDraft({
                                        profileKey: nextKey,
                                        homeRoute: def.homeRoute,
                                        allowedActions: [...def.allowedActions],
                                        strictWorkspaceMode: def.strictWorkspaceMode,
                                      });
                                    }}
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold"
                                  >
                                    {(
                                      Object.keys(
                                        OPERATIONAL_PROFILE_LABELS,
                                      ) as OperationalProfileKey[]
                                    ).filter(
                                      (k) =>
                                        k === d.profileKey ||
                                        (k !== 'propietario' && (k !== 'administrador' || canGrant)),
                                    ).map((k) => (
                                      <option key={k} value={k}>
                                        {OPERATIONAL_PROFILE_LABELS[k]}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    Código empleado (tablet)
                                  </span>
                                  <input
                                    type="text"
                                    value={d.deviceCode}
                                    onChange={(e) =>
                                      patchDraft({ deviceCode: e.target.value.toUpperCase() })
                                    }
                                    placeholder="Ej. MES-01, COC-02"
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 font-mono text-xs font-bold uppercase"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    PIN operativo (4-6 díg.){' '}
                                    {member.operationalPinConfigured ? '· Configurado ✓' : ''}
                                  </span>
                                  <input
                                    type="password"
                                    inputMode="numeric"
                                    maxLength={6}
                                    value={d.operationalPin}
                                    onChange={(e) =>
                                      patchDraft({
                                        operationalPin: e.target.value.replace(/\D/g, ''),
                                      })
                                    }
                                    placeholder={
                                      member.operationalPinConfigured
                                        ? 'Dejar vacío para conservar'
                                        : 'Nuevo PIN (cifrado)'
                                    }
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 font-mono text-xs"
                                  />
                                </label>
                              </div>

                              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    Zonas autorizadas (separadas por coma)
                                  </span>
                                  <input
                                    type="text"
                                    value={d.zonesText}
                                    onChange={(e) => patchDraft({ zonesText: e.target.value })}
                                    placeholder="Ej. Salón Principal, Terraza"
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    Estaciones autorizadas (cocina/barra)
                                  </span>
                                  <input
                                    type="text"
                                    value={d.stationsText}
                                    onChange={(e) => patchDraft({ stationsText: e.target.value })}
                                    placeholder="Ej. Cocina Caliente, Sushi, Barra"
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs"
                                  />
                                </label>
                              </div>

                              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    Vigente desde
                                  </span>
                                  <input
                                    type="date"
                                    value={d.validFrom}
                                    onChange={(e) => patchDraft({ validFrom: e.target.value })}
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    Vigente hasta
                                  </span>
                                  <input
                                    type="date"
                                    value={d.validUntil}
                                    onChange={(e) => patchDraft({ validUntil: e.target.value })}
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    Horario inicio
                                  </span>
                                  <input
                                    type="time"
                                    value={d.accessStartTime}
                                    onChange={(e) => patchDraft({ accessStartTime: e.target.value })}
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                    Horario fin
                                  </span>
                                  <input
                                    type="time"
                                    value={d.accessEndTime}
                                    onChange={(e) => patchDraft({ accessEndTime: e.target.value })}
                                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs"
                                  />
                                </label>
                              </div>

                              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#162A32]">
                                <input
                                  type="checkbox"
                                  checked={d.strictWorkspaceMode}
                                  onChange={(e) =>
                                    patchDraft({ strictWorkspaceMode: e.target.checked })
                                  }
                                  className="h-4 w-4 accent-[#103D40]"
                                />
                                <span>
                                  Modo pantalla exclusiva del puesto (ocultar menús administrativos)
                                </span>
                              </label>

                              <div className="space-y-1.5">
                                <span className="block text-[10px] font-bold uppercase text-[#48606A]">
                                  Acciones autorizadas (validadas también en backend):
                                </span>
                                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                                  {(
                                    Object.keys(
                                      OPERATIONAL_ACTION_LABELS,
                                    ) as OperationalActionKey[]
                                  ).map((act) => {
                                    const checked = d.allowedActions.includes(act);
                                    return (
                                      <label
                                        key={act}
                                        className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                                          checked
                                            ? 'border-[#103D40] bg-[#EBF4F4] text-[#103D40]'
                                            : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() =>
                                            patchDraft({
                                              allowedActions: checked
                                                ? d.allowedActions.filter((a) => a !== act)
                                                : [...d.allowedActions, act],
                                            })
                                          }
                                          className="accent-[#103D40]"
                                        />
                                        <span>{OPERATIONAL_ACTION_LABELS[act]}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingOpId(null)}
                                  className="h-8 rounded-lg border border-[#DFE5E8] px-3 text-xs font-semibold text-[#48606A]"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  disabled={savingOpId === member.membershipId}
                                  onClick={() => void handleSaveOpProfile()}
                                  className="h-8 rounded-lg bg-[#BD400D] px-4 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                                >
                                  {savingOpId === member.membershipId
                                    ? 'Guardando…'
                                    : 'Guardar perfil operativo'}
                                </button>
                              </div>
                            </div>
                          );
                        })()}

                      {editingViewsId === member.membershipId && member.role !== 'owner' && (
                        <div className="mt-2 w-full space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-[#162A32]">
                              Pantallas visibles para {member.fullName}:
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  { label: 'Preset Mesero', views: DEFAULT_VIEWS_BY_ROLE.waiter },
                                  { label: 'Preset Chef/Cocina', views: DEFAULT_VIEWS_BY_ROLE.kitchen },
                                  { label: 'Preset Cajero', views: DEFAULT_VIEWS_BY_ROLE.cashier },
                                  { label: 'Preset Almacén', views: DEFAULT_VIEWS_BY_ROLE.inventory },
                                  { label: 'Todas', views: [...ALL_USER_VIEWS] },
                                ] as const
                              ).map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() =>
                                    setViewsDrafts((prev) => ({
                                      ...prev,
                                      // Sin permiso para darlo, el copiloto se queda como estaba
                                      [member.membershipId]: canGrant
                                        ? [...preset.views]
                                        : [
                                            ...preset.views.filter((v) => v !== 'copiloto'),
                                            ...(prev[member.membershipId] ?? []).filter(
                                              (v) => v === 'copiloto',
                                            ),
                                          ],
                                    }))
                                  }
                                  className="rounded-md border border-[#DFE5E8] bg-[#F6F7F9] px-2 py-1 text-[10px] font-bold text-[#103D40] hover:bg-[#EBF4F4]"
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">
                            {ALL_USER_VIEWS.map((viewKey) => {
                              const selectedList = viewsDrafts[member.membershipId] ?? [];
                              const checked = selectedList.includes(viewKey);
                              return (
                                <label
                                  key={viewKey}
                                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                                    checked
                                      ? 'border-[#103D40] bg-[#EBF4F4] text-[#103D40]'
                                      : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={viewKey === 'copiloto' && !canGrant}
                                    onChange={() =>
                                      setViewsDrafts((prev) => {
                                        const cur = prev[member.membershipId] ?? [];
                                        const next = cur.includes(viewKey)
                                          ? cur.filter((k) => k !== viewKey)
                                          : [...cur, viewKey];
                                        return { ...prev, [member.membershipId]: next };
                                      })
                                    }
                                    className="accent-[#103D40]"
                                  />
                                  <span>{USER_VIEW_LABELS[viewKey]}</span>
                                </label>
                              );
                            })}
                          </div>
                          {COPILOT_HINT}

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingViewsId(null)}
                              className="h-8 rounded-lg border border-[#DFE5E8] px-3 text-xs font-semibold text-[#48606A]"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={
                                savingViewsId === member.membershipId ||
                                (viewsDrafts[member.membershipId] ?? []).length === 0
                              }
                              onClick={() => void handleSaveViews(member)}
                              className="h-8 rounded-lg bg-[#BD400D] px-4 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                            >
                              {savingViewsId === member.membershipId
                                ? 'Guardando...'
                                : 'Guardar permisos'}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Invitaciones */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-3">
                <MailPlus className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-base font-bold">Invitar colaborador</h2>
              </div>

              <form
                onSubmit={(e) => void handleInvite(e)}
                className="mt-4 space-y-4"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Nombre (ej. Juan Pérez)"
                    aria-label="Nombre del colaborador"
                    className="h-11 rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="correo@restaurante.mx"
                    aria-label="Correo del colaborador a invitar"
                    className="h-11 rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as InviteRole;
                      setInviteRole(nextRole);
                      setInviteViews(defaultViewsOf(nextRole));
                    }}
                    aria-label="Rol del colaborador"
                    className="h-11 rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  >
                    <option value="waiter">Mesero</option>
                    <option value="cashier">Cajero</option>
                    <option value="kitchen">Chef / Cocina / Barra</option>
                    <option value="inventory">Almacén</option>
                    <option value="accounting">Contabilidad</option>
                    <option value="delivery">Repartidor</option>
                    <option value="manager">Gerente</option>
                    {canGrant && <option value="administrador">Administrador</option>}
                  </select>
                  <button
                    type="submit"
                    className="min-h-[44px] rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white hover:bg-[#9F350A]"
                  >
                    Agregar colaborador
                  </button>
                </div>

                {/* Permisos de pantallas visibles configurables por rol antes de guardar */}
                {inviteRole === 'administrador' ? (
                  <p className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5 text-sm text-[#48606A]">
                    El administrador ve todas las pantallas, usa el copiloto y puede nombrar a otros
                    administradores. Las claves de tus servicios y el borrado de datos siguen siendo solo
                    del dueño.
                  </p>
                ) : (
                <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#162A32]">
                      Pantallas visibles para el rol «{ROLE_LABELS[inviteRole]}» ({inviteViews.length} seleccionadas):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setInviteViews(defaultViewsOf(inviteRole))
                        }
                        className="rounded-md border border-[#DFE5E8] bg-white px-2 py-1 text-[11px] font-bold text-[#103D40] hover:bg-[#EBF4F4]"
                      >
                        Restablecer rol
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setInviteViews(
                            ALL_USER_VIEWS.filter((v) => canGrant || v !== 'copiloto'),
                          )
                        }
                        className="rounded-md border border-[#DFE5E8] bg-white px-2 py-1 text-[11px] font-bold text-[#103D40] hover:bg-[#EBF4F4]"
                      >
                        Marcar todas
                      </button>
                      <button
                        type="button"
                        onClick={() => setInviteViews([])}
                        className="rounded-md border border-[#DFE5E8] bg-white px-2 py-1 text-[11px] font-bold text-[#9B1C1C] hover:bg-[#FFF2F2]"
                      >
                        Limpiar
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">
                    {ALL_USER_VIEWS.map((viewKey) => {
                      const checked = inviteViews.includes(viewKey);
                      return (
                        <label
                          key={viewKey}
                          className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold ${
                            checked
                              ? 'border-[#103D40] bg-[#EBF4F4] text-[#103D40]'
                              : 'border-[#DFE5E8] bg-white text-[#48606A]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={viewKey === 'copiloto' && !canGrant}
                            onChange={() =>
                              setInviteViews((prev) =>
                                prev.includes(viewKey)
                                  ? prev.filter((k) => k !== viewKey)
                                  : [...prev, viewKey],
                              )
                            }
                            className="accent-[#103D40]"
                          />
                          <span>{USER_VIEW_LABELS[viewKey]}</span>
                        </label>
                      );
                    })}
                  </div>
                  {COPILOT_HINT}
                </div>
                )}
              </form>

              {invitations.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {invitations.map((inv) => (
                    <li
                      key={inv.id}
                      className="flex items-center justify-between rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3.5 py-2.5 text-xs"
                    >
                      <span>
                        <strong>{inv.email}</strong> ·{' '}
                        {inv.administrator ? 'Administrador' : ROLE_LABELS[inv.role]}
                      </span>
                      <span className="rounded-md bg-[#FFF5E0] px-2 py-0.5 font-bold text-[#8C4300]">
                        Pendiente
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Registro de auditoría */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-3">
                <History className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-base font-bold">Auditoría reciente</h2>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#DFE5E8] text-[#48606A]">
                    <tr>
                      <th className="py-2 pr-3">Actor</th>
                      <th className="py-2 pr-3">Acción</th>
                      <th className="py-2 pr-3">Motivo / Detalle</th>
                      <th className="py-2">Fecha</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F3F5]">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-3 font-semibold text-[#162A32]">
                          {log.actorName}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-[#103D40]">
                          {log.action}
                        </td>
                        <td className="py-2.5 pr-3 text-[#48606A]">
                          {log.reason ?? log.targetId}
                        </td>
                        <td className="py-2.5 text-[#48606A] tabular-nums">
                          {new Date(log.createdAt).toLocaleString('es-MX')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>

      {previewMember && (
        <OperationalProfilePreviewModal
          employeeName={previewMember.name}
          deviceCode={previewMember.deviceCode}
          branchNames={previewMember.branchNames}
          profile={previewMember.profile}
          onClose={() => setPreviewMember(null)}
        />
      )}

      {showSwitchModal && (
        <SwitchEmployeeModal
          currentUserName={organization?.name ?? 'Sesión actual'}
          onClose={() => setShowSwitchModal(false)}
        />
      )}
    </div>
  );
}
