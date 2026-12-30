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

export type OperationalProfileKey =
  | 'propietario'
  | 'administrador'
  | 'gerente'
  | 'mesero'
  | 'cajero'
  | 'chef'
  | 'cocinero'
  | 'barra'
  | 'recepcionista'
  | 'repartidor'
  | 'almacenista'
  | 'mantenimiento'
  | 'contador';

export type OperationalActionKey =
  | 'mesas.ver'
  | 'comandas.enviar'
  | 'kds.preparar'
  | 'kds.marcar_listo'
  | 'caja.cobrar'
  | 'precios.editar'
  | 'descuentos.aplicar'
  | 'comandas.cancelar_enviada'
  | 'reparto.entregar'
  | 'inventario.editar'
  | 'admin.ver'
  | 'finanzas.ver'
  | 'rh.ver';

export interface OperationalProfileConfig {
  profileKey: OperationalProfileKey;
  homeRoute: string;
  allowedZones: string[];
  allowedStations: string[];
  allowedActions: OperationalActionKey[];
  accessStartTime?: string | null;
  accessEndTime?: string | null;
  validFrom?: string | null;
  validUntil?: string | null;
  strictWorkspaceMode: boolean;
}

export const OPERATIONAL_PROFILE_LABELS: Record<OperationalProfileKey, string> = {
  propietario: 'Propietario',
  administrador: 'Administrador',
  gerente: 'Gerente',
  mesero: 'Mesero',
  cajero: 'Cajero',
  chef: 'Chef',
  cocinero: 'Cocinero',
  barra: 'Bartender / Barra',
  recepcionista: 'Recepcionista',
  repartidor: 'Repartidor',
  almacenista: 'Almacenista',
  mantenimiento: 'Mantenimiento',
  contador: 'Contador',
};

export const OPERATIONAL_ACTION_LABELS: Record<OperationalActionKey, string> = {
  'mesas.ver': 'Ver mesas asignadas',
  'comandas.enviar': 'Capturar y enviar comandas',
  'kds.preparar': 'Iniciar preparación en KDS',
  'kds.marcar_listo': 'Marcar partidas listas en KDS',
  'caja.cobrar': 'Cobrar y cerrar cuentas',
  'precios.editar': 'Modificar precios del menú',
  'descuentos.aplicar': 'Aplicar descuentos y cortesías',
  'comandas.cancelar_enviada': 'Cancelar partidas ya enviadas',
  'reparto.entregar': 'Gestionar y confirmar entregas',
  'inventario.editar': 'Ajustar inventario y compras',
  'admin.ver': 'Ver configuración administrativa',
  'finanzas.ver': 'Ver finanzas, ventas y contabilidad',
  'rh.ver': 'Ver Recursos Humanos y nómina',
};

const ALL_OPERATIONAL_ACTIONS: OperationalActionKey[] = Object.keys(
  OPERATIONAL_ACTION_LABELS,
) as OperationalActionKey[];

export const OPERATIONAL_PROFILE_DEFAULTS: Record<
  OperationalProfileKey,
  Omit<OperationalProfileConfig, 'allowedZones' | 'allowedStations'>
> = {
  propietario: {
    profileKey: 'propietario',
    homeRoute: '/operacion/mesas',
    allowedActions: [...ALL_OPERATIONAL_ACTIONS],
    strictWorkspaceMode: false,
  },
  administrador: {
    profileKey: 'administrador',
    homeRoute: '/operacion/mesas',
    allowedActions: [...ALL_OPERATIONAL_ACTIONS],
    strictWorkspaceMode: false,
  },
  gerente: {
    profileKey: 'gerente',
    homeRoute: '/operacion/mesas',
    allowedActions: [...ALL_OPERATIONAL_ACTIONS],
    strictWorkspaceMode: false,
  },
  mesero: {
    profileKey: 'mesero',
    homeRoute: '/mesero',
    allowedActions: ['mesas.ver', 'comandas.enviar'],
    strictWorkspaceMode: true,
  },
  cajero: {
    profileKey: 'cajero',
    homeRoute: '/operacion/caja',
    allowedActions: ['mesas.ver', 'comandas.enviar', 'caja.cobrar'],
    strictWorkspaceMode: false,
  },
  chef: {
    profileKey: 'chef',
    homeRoute: '/cocina-kds',
    allowedActions: ['kds.preparar', 'kds.marcar_listo'],
    strictWorkspaceMode: true,
  },
  cocinero: {
    profileKey: 'cocinero',
    homeRoute: '/cocina-kds',
    allowedActions: ['kds.preparar', 'kds.marcar_listo'],
    strictWorkspaceMode: true,
  },
  barra: {
    profileKey: 'barra',
    homeRoute: '/barra-kds',
    allowedActions: ['kds.preparar', 'kds.marcar_listo'],
    strictWorkspaceMode: true,
  },
  recepcionista: {
    profileKey: 'recepcionista',
    homeRoute: '/operacion/pedidos',
    allowedActions: ['mesas.ver', 'reparto.entregar'],
    strictWorkspaceMode: true,
  },
  repartidor: {
    profileKey: 'repartidor',
    homeRoute: '/repartidor',
    allowedActions: ['reparto.entregar'],
    strictWorkspaceMode: true,
  },
  almacenista: {
    profileKey: 'almacenista',
    homeRoute: '/administracion/inventario',
    allowedActions: ['inventario.editar'],
    strictWorkspaceMode: true,
  },
  mantenimiento: {
    profileKey: 'mantenimiento',
    homeRoute: '/operacion/equipos',
    allowedActions: [],
    strictWorkspaceMode: true,
  },
  contador: {
    profileKey: 'contador',
    homeRoute: '/administracion/contabilidad',
    allowedActions: ['finanzas.ver'],
    strictWorkspaceMode: true,
  },
};

export function defaultOperationalProfileKeyForRole(
  role: MembershipRole,
): OperationalProfileKey {
  switch (role) {
    case 'owner':
      return 'propietario';
    case 'manager':
      return 'gerente';
    case 'waiter':
      return 'mesero';
    case 'cashier':
      return 'cajero';
    case 'kitchen':
      return 'cocinero';
    case 'inventory':
      return 'almacenista';
    case 'accounting':
      return 'contador';
    case 'delivery':
      return 'repartidor';
    default:
      return 'mesero';
  }
}

export function resolveOperationalProfile(
  role: MembershipRole,
  custom?: Partial<OperationalProfileConfig> | null,
): OperationalProfileConfig {
  const requested = custom?.profileKey ?? defaultOperationalProfileKeyForRole(role);
  // Un puesto que ya no existe (limpieza) pasa al perfil sin permisos, no al del rol
  const retired = !OPERATIONAL_PROFILE_DEFAULTS[requested];
  const key = retired ? 'mantenimiento' : requested;
  const base = OPERATIONAL_PROFILE_DEFAULTS[key];
  // Antes el repartidor llegaba a la administración de la tienda
  const oldHome = key === 'repartidor' && custom?.homeRoute === '/operacion/reparto';
  return {
    profileKey: key,
    homeRoute: (!retired && !oldHome && custom?.homeRoute?.trim()) || base.homeRoute,
    allowedZones: Array.isArray(custom?.allowedZones) ? custom.allowedZones : [],
    allowedStations: Array.isArray(custom?.allowedStations) ? custom.allowedStations : [],
    allowedActions:
      Array.isArray(custom?.allowedActions) && custom.allowedActions.length > 0
        ? custom.allowedActions.filter((action) => action in OPERATIONAL_ACTION_LABELS)
        : [...base.allowedActions],
    accessStartTime: custom?.accessStartTime ?? null,
    accessEndTime: custom?.accessEndTime ?? null,
    validFrom: custom?.validFrom ?? null,
    validUntil: custom?.validUntil ?? null,
    strictWorkspaceMode:
      typeof custom?.strictWorkspaceMode === 'boolean'
        ? custom.strictWorkspaceMode
        : base.strictWorkspaceMode,
  };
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
  | 'configuracion'
  | 'marketing'
  | 'copiloto';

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
  'marketing',
  'copiloto',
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
  inventario: 'Ingredientes, recetas e inventario',
  finanzas: 'Finanzas y reportes',
  pagos_cfdi: 'Pagos MP y CFDI 4.0',
  rh: 'Recursos Humanos (RH)',
  configuracion: 'Configuración y equipo',
  marketing: 'Marketing',
  copiloto: 'Copiloto con IA',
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

/** El Dueño siempre puede; los demás según las acciones de su perfil operativo. */
export function sessionHasAction(
  session: Pick<SessionContext, 'role' | 'operationalProfile'> | null | undefined,
  action: OperationalActionKey,
): boolean {
  if (!session) return false;
  return (
    session.role === 'owner' ||
    Boolean(session.operationalProfile?.allowedActions.includes(action))
  );
}

type RoleHolder = {
  role: MembershipRole;
  operationalProfile?: Pick<OperationalProfileConfig, 'profileKey'> | null;
};

/** Gerente con todas las pantallas, que también puede nombrar administradores y dar el copiloto */
export const isAdministrator = (member: RoleHolder): boolean =>
  member.role === 'manager' && member.operationalProfile?.profileKey === 'administrador';

/** Quien puede nombrar administradores y activar el copiloto de otra persona */
export const canManageAdministrators = (member: RoleHolder): boolean =>
  member.role === 'owner' || isAdministrator(member);

export const memberRoleLabel = (member: RoleHolder): string =>
  isAdministrator(member) ? OPERATIONAL_PROFILE_LABELS.administrador : ROLE_LABELS[member.role];

export function resolveMemberAllowedViews(
  role: MembershipRole,
  customViews?: UserViewKey[] | null,
  profile?: RoleHolder['operationalProfile'],
): UserViewKey[] {
  if (canManageAdministrators({ role, operationalProfile: profile })) return [...ALL_USER_VIEWS];
  if (Array.isArray(customViews) && customViews.length > 0) {
    return customViews.filter((v): v is UserViewKey =>
      (ALL_USER_VIEWS as readonly string[]).includes(v),
    );
  }
  return [...(DEFAULT_VIEWS_BY_ROLE[role] ?? ['mesas'])];
}

export interface SubscriptionNotice {
  kind: 'prueba' | 'gracia' | 'bloqueado';
  /** Fin de la prueba o de los días de gracia */
  endsAt: string | null;
}

export interface SessionContext {
  authProvider: 'local_test_adapter' | 'clerk';
  user: AuthUserProfile;
  organization: OrganizationSummary;
  role: MembershipRole;
  allowedBranches: BranchSummary[];
  /** Pantallas visibles asignadas al usuario según rol o personalización */
  allowedViews?: UserViewKey[];
  /** Perfil operativo V4 (Fase 69L): pantalla inicial, zonas, estaciones y acciones permitidas */
  operationalProfile?: OperationalProfileConfig;
  /** Código corto de empleado para cambio rápido en tablet compartida */
  deviceCode?: string | null;
  /** Módulos SaaS habilitados para la empresa (y sus sucursales) */
  enabledModules?: string[];
  subscriptionNotice?: SubscriptionNotice | null;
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
  /** Código corto de empleado (ej. MES-01) para cambio rápido en tablet compartida */
  deviceCode?: string | null;
  /** true si el empleado ya tiene PIN operativo con hash scrypt configurado (nunca expone el hash) */
  operationalPinConfigured?: boolean;
  /** Perfil operativo V4 (Fase 69L) */
  operationalProfile?: OperationalProfileConfig | null;
  /** Pantallas personalizadas visibles para este colaborador */
  allowedViews?: UserViewKey[] | null;
  /** 2: su lista ya contempla Marketing y Copiloto */
  viewsVersion?: number;
  revokedAt: string | null;
  /** Las sesiones iniciadas antes de este momento ya no sirven */
  sessionsValidAfter?: string | null;
}

export interface InvitationRecord {
  id: string;
  organizationId: string;
  email: string;
  role: MembershipRole;
  administrator?: boolean;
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
