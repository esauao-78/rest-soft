import {
  resolveMemberAllowedViews,
  type SessionContext,
  type UserViewKey,
} from '@mesa-norte/contracts';

const VIEW_TO_ROUTE: Record<UserViewKey, string> = {
  mesas: '/operacion/mesas',
  pedidos: '/operacion/pedidos',
  cocina: '/operacion/cocina',
  caja: '/operacion/caja',
  impresion: '/operacion/impresion',
  clientes: '/operacion/clientes',
  tienda: '/operacion/reparto',
  whatsapp: '/operacion/whatsapp-ia',
  productos: '/administracion/productos',
  inventario: '/administracion/inventario',
  finanzas: '/administracion/finanzas',
  pagos_cfdi: '/administracion/pagos-cfdi',
  rh: '/rh',
  configuracion: '/configuracion/equipo',
  marketing: '/operacion/campanas',
  copiloto: '/copiloto',
};

const KITCHEN_MONITORS = ['/cocina-kds', '/barra-kds'];

/** Pantalla de llegada al iniciar sesión; null si la cuenta no tiene pantallas asignadas. */
export function landingRoute(
  session: Pick<SessionContext, 'role' | 'allowedViews' | 'operationalProfile'>,
): string | null {
  if (session.role === 'delivery' || session.operationalProfile?.profileKey === 'repartidor') {
    return '/repartidor';
  }
  const views = resolveMemberAllowedViews(session.role, session.allowedViews);
  if (views.includes('mesas')) return VIEW_TO_ROUTE.mesas;
  const profile = session.operationalProfile;
  // El monitor negro no tiene menú: solo para puestos con pantalla exclusiva
  if (
    views.includes('cocina') &&
    profile?.strictWorkspaceMode &&
    KITCHEN_MONITORS.includes(profile.homeRoute)
  ) {
    return profile.homeRoute;
  }
  return views[0] ? VIEW_TO_ROUTE[views[0]] : null;
}
