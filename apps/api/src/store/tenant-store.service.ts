import { Injectable } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  AuditLogEntry,
  BranchSummary,
  FloorState,
  InvitationRecord,
  MemberRecord,
  MembershipRole,
  OnboardingState,
  OrganizationSummary,
  TestAccountSummary,
} from '@mesa-norte/contracts';
import { createSeedDatabase, type PersistedTenantDatabase } from './seed-data';

@Injectable()
export class TenantStoreService {
  private db: PersistedTenantDatabase;
  private readonly persistPath: string | null;

  constructor() {
    const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
    this.persistPath = isTest
      ? null
      : path.resolve(process.cwd(), '.data', 'mesa-norte-store.json');
    this.db = this.loadFromDiskOrSeed();
  }

  private loadFromDiskOrSeed(): PersistedTenantDatabase {
    if (!this.persistPath) {
      return createSeedDatabase();
    }
    try {
      if (fs.existsSync(this.persistPath)) {
        const raw = fs.readFileSync(this.persistPath, 'utf8');
        const parsed = JSON.parse(raw) as PersistedTenantDatabase;
        if (parsed && Array.isArray(parsed.organizations) && Array.isArray(parsed.memberships)) {
          return parsed;
        }
      }
    } catch {
      // Si el archivo está corrupto, regenerar semilla limpia
    }
    const seed = createSeedDatabase();
    this.saveToDisk(seed);
    return seed;
  }

  private saveToDisk(data: PersistedTenantDatabase): void {
    if (!this.persistPath) return;
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      fs.writeFileSync(this.persistPath, JSON.stringify(data, null, 2), 'utf8');
    } catch {
      // Sin fallo fatal en disco de solo lectura
    }
  }

  resetForTesting(): void {
    this.db = createSeedDatabase();
    this.saveToDisk(this.db);
  }

  listTestAccounts(): TestAccountSummary[] {
    return this.db.memberships.map((m) => {
      const org = this.db.organizations.find((o) => o.id === m.organizationId);
      const branchNames = this.db.branches
        .filter((b) => b.organizationId === m.organizationId && m.branchIds.includes(b.id))
        .map((b) => b.name);
      return {
        email: m.email,
        fullName: m.fullName,
        organizationName: org?.name ?? m.organizationId,
        role: m.role,
        branchNames,
        status: m.status,
      };
    });
  }

  findMembershipByEmail(email: string) {
    const clean = email.trim().toLowerCase();
    return this.db.memberships.find((m) => m.email.toLowerCase() === clean) ?? null;
  }

  findMembershipById(membershipId: string) {
    return this.db.memberships.find((m) => m.membershipId === membershipId) ?? null;
  }

  findOrganizationById(organizationId: string): OrganizationSummary | null {
    return this.db.organizations.find((o) => o.id === organizationId) ?? null;
  }

  getBranchesForMembership(organizationId: string, role: MembershipRole, branchIds: string[]): BranchSummary[] {
    return this.db.branches.filter(
      (b) =>
        b.organizationId === organizationId &&
        (role === 'owner' || branchIds.includes(b.id)),
    );
  }

  findBranchScoped(organizationId: string, branchId: string): BranchSummary | null {
    return (
      this.db.branches.find(
        (b) => b.organizationId === organizationId && b.id === branchId,
      ) ?? null
    );
  }

  getFloorScoped(organizationId: string, branchId: string): FloorState | null {
    const branch = this.findBranchScoped(organizationId, branchId);
    if (!branch) return null;
    return this.db.floorsByBranch[branch.id] ?? null;
  }

  saveFloorScoped(
    organizationId: string,
    branchId: string,
    floor: FloorState,
    actor: { userId: string; fullName: string },
  ): FloorState | null {
    const branch = this.findBranchScoped(organizationId, branchId);
    if (!branch) return null;

    const org = this.findOrganizationById(organizationId);
    const sanitized: FloorState = {
      ...floor,
      branch: {
        ...floor.branch,
        id: branch.id,
        organizationName: org?.name ?? floor.branch.organizationName,
        branchName: branch.name,
        city: branch.city,
        timezone: branch.timezone,
        isDemo: false,
      },
    };

    this.db.floorsByBranch[branch.id] = sanitized;
    this.appendAudit({
      organizationId,
      branchId: branch.id,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: 'floor.updated',
      targetType: 'branch_floor',
      targetId: branch.id,
      reason: `Actualización de salón (${sanitized.tables.length} mesas, ${sanitized.areas.length} salas)`,
    });
    this.saveToDisk(this.db);
    return sanitized;
  }

  listOrganizationMembers(organizationId: string): MemberRecord[] {
    return this.db.memberships
      .filter((m) => m.organizationId === organizationId)
      .map(({ organizationId: _org, ...rest }) => {
        void _org;
        return rest;
      });
  }

  listOrganizationInvitations(organizationId: string): InvitationRecord[] {
    return this.db.invitations.filter((inv) => inv.organizationId === organizationId);
  }

  createInvitation(params: {
    organizationId: string;
    email: string;
    role: MembershipRole;
    branchIds: string[];
    actor: { userId: string; fullName: string };
  }): InvitationRecord {
    const validBranchIds = this.db.branches
      .filter(
        (b) =>
          b.organizationId === params.organizationId &&
          params.branchIds.includes(b.id),
      )
      .map((b) => b.id);

    const invitation: InvitationRecord = {
      id: `inv-${Date.now().toString(36)}`,
      organizationId: params.organizationId,
      email: params.email.trim().toLowerCase(),
      role: params.role,
      branchIds: validBranchIds,
      status: 'pending',
      invitedByName: params.actor.fullName,
      createdAt: new Date().toISOString(),
    };

    this.db.invitations.unshift(invitation);
    this.appendAudit({
      organizationId: params.organizationId,
      branchId: validBranchIds[0] ?? null,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action: 'invitation.created',
      targetType: 'invitation',
      targetId: invitation.id,
      reason: `Invitación a ${invitation.email} con rol ${invitation.role}`,
    });
    this.saveToDisk(this.db);
    return invitation;
  }

  setMembershipStatus(params: {
    organizationId: string;
    membershipId: string;
    status: 'active' | 'revoked';
    reason: string;
    actor: { userId: string; fullName: string };
  }): { ok: boolean; error?: string; member?: MemberRecord } {
    const target = this.db.memberships.find(
      (m) =>
        m.organizationId === params.organizationId &&
        m.membershipId === params.membershipId,
    );

    if (!target) {
      return { ok: false, error: 'Miembro no encontrado en tu empresa.' };
    }
    if (target.role === 'owner' && params.status === 'revoked') {
      return { ok: false, error: 'No se puede revocar al dueño de la empresa.' };
    }

    target.status = params.status;
    target.revokedAt = params.status === 'revoked' ? new Date().toISOString() : null;

    this.appendAudit({
      organizationId: params.organizationId,
      branchId: target.branchIds[0] ?? null,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action:
        params.status === 'revoked' ? 'membership.revoked' : 'membership.restored',
      targetType: 'membership',
      targetId: target.membershipId,
      reason: params.reason || `Cambio de estado a ${params.status} para ${target.email}`,
    });
    this.saveToDisk(this.db);
    const { organizationId: _org, ...clean } = target;
    void _org;
    return { ok: true, member: clean };
  }

  updateMembershipBranches(params: {
    organizationId: string;
    membershipId: string;
    branchIds: string[];
    actor: { userId: string; fullName: string };
  }): { ok: boolean; error?: string; member?: MemberRecord } {
    const target = this.db.memberships.find(
      (m) =>
        m.organizationId === params.organizationId &&
        m.membershipId === params.membershipId,
    );
    if (!target) {
      return { ok: false, error: 'Miembro no encontrado en tu empresa.' };
    }

    const validBranchIds = this.db.branches
      .filter(
        (b) =>
          b.organizationId === params.organizationId &&
          params.branchIds.includes(b.id),
      )
      .map((b) => b.id);

    target.branchIds = validBranchIds;
    this.appendAudit({
      organizationId: params.organizationId,
      branchId: validBranchIds[0] ?? null,
      actorUserId: params.actor.userId,
      actorName: params.actor.fullName,
      action: 'membership.branches_updated',
      targetType: 'membership',
      targetId: target.membershipId,
      reason: `Sucursales asignadas actualizadas (${validBranchIds.length})`,
    });
    this.saveToDisk(this.db);
    const { organizationId: _org, ...clean } = target;
    void _org;
    return { ok: true, member: clean };
  }

  getOnboarding(organizationId: string): OnboardingState {
    const existing = this.db.onboardingByOrg[organizationId];
    if (existing) return existing;

    const org = this.findOrganizationById(organizationId);
    const fresh: OnboardingState = {
      organizationId,
      currentStep: 1,
      completedSteps: [],
      businessName: org?.name ?? 'Mi Restaurante',
      city: 'Mazatlán, Sinaloa',
      timezone: org?.timezone ?? 'America/Mazatlan',
      openTime: '12:00',
      closeTime: '23:00',
      workDays: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
      completedAt: null,
      updatedAt: new Date().toISOString(),
    };
    this.db.onboardingByOrg[organizationId] = fresh;
    return fresh;
  }

  updateOnboarding(
    organizationId: string,
    patch: Partial<OnboardingState> & { markCompleted?: boolean },
    actor: { userId: string; fullName: string },
  ): OnboardingState {
    const current = this.getOnboarding(organizationId);
    const now = new Date().toISOString();

    const completedSet = new Set<number>([
      ...current.completedSteps,
      ...(patch.completedSteps ?? []),
    ]);

    const next: OnboardingState = {
      ...current,
      currentStep: patch.currentStep ?? current.currentStep,
      completedSteps: Array.from(completedSet).sort((a, b) => a - b),
      businessName: patch.businessName?.trim() || current.businessName,
      city: patch.city?.trim() || current.city,
      timezone: patch.timezone || current.timezone,
      openTime: patch.openTime || current.openTime,
      closeTime: patch.closeTime || current.closeTime,
      workDays: patch.workDays ?? current.workDays,
      completedAt: patch.markCompleted ? now : current.completedAt,
      updatedAt: now,
    };

    this.db.onboardingByOrg[organizationId] = next;

    // Actualizar nombre en organización si cambió en paso 1
    const org = this.findOrganizationById(organizationId);
    if (org && patch.businessName?.trim()) {
      org.name = patch.businessName.trim();
    }

    this.appendAudit({
      organizationId,
      branchId: null,
      actorUserId: actor.userId,
      actorName: actor.fullName,
      action: patch.markCompleted ? 'onboarding.completed' : 'onboarding.step_saved',
      targetType: 'onboarding',
      targetId: organizationId,
      reason: `Paso ${next.currentStep} guardado en alta guiada`,
    });
    this.saveToDisk(this.db);
    return next;
  }

  listAuditLogs(organizationId: string): AuditLogEntry[] {
    return this.db.auditLogs
      .filter((log) => log.organizationId === organizationId)
      .slice(0, 50);
  }

  private appendAudit(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): void {
    this.db.auditLogs.unshift({
      ...entry,
      id: `audit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    });
  }
}
