'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  History,
  MailPlus,
  RotateCcw,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import {
  ROLE_LABELS,
  type AuditLogEntry,
  type BranchSummary,
  type InvitationRecord,
  type MemberRecord,
  type MembershipRole,
  type OrganizationSummary,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';

export default function EquipoAccesosPage() {
  const [organization, setOrganization] = useState<OrganizationSummary | null>(null);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Formulario de invitación
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<MembershipRole>('waiter');
  const [inviteBranchIds, setInviteBranchIds] = useState<string[]>([]);
  const [pinDrafts, setPinDrafts] = useState<Record<string, string>>({});
  const [savingPinId, setSavingPinId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [teamRes, auditRes] = await Promise.all([
        apiClient.listTeam(),
        apiClient.listAudit(),
      ]);
      setOrganization(teamRes.organization);
      setBranches(teamRes.branches);
      setMembers(teamRes.members);
      setPinDrafts(
        Object.fromEntries(
          teamRes.members.map((m) => [m.membershipId, m.pinCode ?? '']),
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
    try {
      await apiClient.createInvitation({
        email: inviteEmail,
        role: inviteRole,
        branchIds: inviteBranchIds,
      });
      setInviteEmail('');
      setNotice('Invitación registrada y auditada correctamente.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar invitación.');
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
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Volver a Mesas</span>
          </Link>
          <div>
            <h1 className="text-base font-bold">
              Equipo, Roles y Auditoría {organization ? `· ${organization.name}` : ''}
            </h1>
          </div>
        </div>
        <Link
          href="/acceso"
          className="rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
        >
          Cambiar cuenta
        </Link>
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
              <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-3">
                <ShieldCheck className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-base font-bold">Miembros de la empresa</h2>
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
                            {ROLE_LABELS[member.role]}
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
                      </div>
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
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
              >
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
                  onChange={(e) => setInviteRole(e.target.value as MembershipRole)}
                  aria-label="Rol del colaborador"
                  className="h-11 rounded-xl border border-[#DFE5E8] px-3 text-sm"
                >
                  <option value="waiter">Mesero</option>
                  <option value="cashier">Cajero</option>
                  <option value="manager">Gerente</option>
                  <option value="kitchen">Cocina</option>
                </select>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white hover:bg-[#9F350A]"
                >
                  Enviar invitación
                </button>
              </form>

              {invitations.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {invitations.map((inv) => (
                    <li
                      key={inv.id}
                      className="flex items-center justify-between rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3.5 py-2.5 text-xs"
                    >
                      <span>
                        <strong>{inv.email}</strong> · {ROLE_LABELS[inv.role]}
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
    </div>
  );
}
