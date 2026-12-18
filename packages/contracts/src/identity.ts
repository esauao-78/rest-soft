import type { FloorState } from './index';

export type MembershipRole =
  | 'owner'
  | 'manager'
  | 'waiter'
  | 'cashier'
  | 'kitchen'
  | 'inventory'
  | 'accounting'
  | 'delivery';

export type MembershipStatus = 'active' | 'revoked';

export type InvitationStatus = 'pending' | 'accepted' | 'revoked';

export const ROLE_LABELS: Record<MembershipRole, string> = {
  owner: 'Dueño',
  manager: 'Gerente',
  waiter: 'Mesero',
  cashier: 'Cajero',
  kitchen: 'Cocina',
  inventory: 'Almacén',
  accounting: 'Contabilidad',
  delivery: 'Repartidor',
};

export interface AuthUserProfile {
  id: string;
  email: string;
  fullName: string;
}

export interface OrganizationSummary {
  id: string;
  externalOrgId: string;
  name: string;
  slug: string;
  timezone: string;
}

export interface BranchSummary {
  id: string;
  organizationId: string;
  name: string;
  city: string;
  timezone: string;
  scheduleSummary?: string;
}

export interface SessionContext {
  authProvider: 'local_test_adapter' | 'clerk';
  user: AuthUserProfile;
  organization: OrganizationSummary;
  role: MembershipRole;
  allowedBranches: BranchSummary[];
  onboardingCompleted: boolean;
}

export interface MemberRecord {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  role: MembershipRole;
  status: MembershipStatus;
  branchIds: string[];
  /** PIN individual de autorización (4-6 dígitos) para proteger mesas del mesero */
  pinCode?: string | null;
  revokedAt: string | null;
}

export interface InvitationRecord {
  id: string;
  organizationId: string;
  email: string;
  role: MembershipRole;
  branchIds: string[];
  status: InvitationStatus;
  invitedByName: string;
  createdAt: string;
}

export interface OnboardingState {
  organizationId: string;
  currentStep: number;
  completedSteps: number[];
  businessName: string;
  city: string;
  timezone: string;
  openTime: string;
  closeTime: string;
  workDays: string[];
  completedAt: string | null;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  organizationId: string;
  branchId: string | null;
  actorUserId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  createdAt: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  requestId: string;
}

export interface BranchFloorResponse {
  requestId: string;
  branch: BranchSummary;
  floor: FloorState;
}

export interface TestAccountSummary {
  email: string;
  fullName: string;
  organizationName: string;
  role: MembershipRole;
  branchNames: string[];
  status: MembershipStatus;
}
