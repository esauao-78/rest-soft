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

export type UserViewKey =
  | 'mesas'
  | 'pedidos'
  | 'cocina'
  | 'caja'
  | 'impresion'
  | 'clientes'
  | 'tienda'
  | 'whatsapp'
  | 'productos'
  | 'inventario'
  | 'finanzas'
  | 'pagos_cfdi'
  | 'rh'
  | 'configuracion';

export const ALL_USER_VIEWS: readonly UserViewKey[] = [
  'mesas',
  'pedidos',
  'cocina',
  'caja',
  'impresion',
  'clientes',
  'tienda',
  'whatsapp',
  'productos',
  'inventario',
  'finanzas',
  'pagos_cfdi',
  'rh',
  'configuracion',
];

export const USER_VIEW_LABELS: Record<UserViewKey, string> = {
  mesas: 'Mesas / Salón',
  pedidos: 'Pedidos y comandas',
  cocina: 'Cocina KDS / Barra',
  caja: 'Caja y ventas',
  impresion: 'Impresión y contingencia',
  clientes: 'Clientes y reservas',
  tienda: 'Tienda, QR y reparto',
  whatsapp: 'WhatsApp y Agentes IA',
  productos: 'Productos y catálogo',
  inventario: 'Recetas e inventario',
  finanzas: 'Finanzas y reportes',
  pagos_cfdi: 'Pagos MP y CFDI 4.0',
  rh: 'Recursos Humanos (RH)',
  configuracion: 'Configuración y equipo',
};

export const DEFAULT_VIEWS_BY_ROLE: Record<MembershipRole, UserViewKey[]> = {
  owner: [...ALL_USER_VIEWS],
  manager: [...ALL_USER_VIEWS],
  waiter: ['mesas', 'pedidos', 'clientes'],
  cashier: ['mesas', 'pedidos', 'caja', 'impresion', 'clientes'],
  kitchen: ['cocina'],
  inventory: ['inventario', 'productos'],
  accounting: ['finanzas', 'pagos_cfdi', 'caja'],
  delivery: ['tienda', 'pedidos'],
};

export function resolveMemberAllowedViews(
  role: MembershipRole,
  customViews?: UserViewKey[] | null,
): UserViewKey[] {
  if (role === 'owner') return [...ALL_USER_VIEWS];
  if (Array.isArray(customViews) && customViews.length > 0) {
    return customViews.filter((v): v is UserViewKey =>
      (ALL_USER_VIEWS as readonly string[]).includes(v),
    );
  }
  return [...(DEFAULT_VIEWS_BY_ROLE[role] ?? ['mesas'])];
}

export interface SessionContext {
  authProvider: 'local_test_adapter' | 'clerk';
  user: AuthUserProfile;
  organization: OrganizationSummary;
  role: MembershipRole;
  allowedBranches: BranchSummary[];
  /** Pantallas visibles asignadas al usuario según rol o personalización */
  allowedViews?: UserViewKey[];
  /** Módulos SaaS habilitados para la empresa (y sus sucursales) */
  enabledModules?: string[];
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
  /** Pantallas personalizadas visibles para este colaborador */
  allowedViews?: UserViewKey[] | null;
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
