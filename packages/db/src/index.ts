/**
 * Utilidades y constantes del esquema PostgreSQL + RLS para Mesa Norte.
 * La migración SQL con claves foráneas compuestas (organization_id, id) y políticas RLS
 * vive en prisma/migrations/0001_phase02_identity_isolation/migration.sql.
 */
export const TENANT_RLS_SETTING = 'app.current_org_id';

export const TENANT_APP_ROLE = 'mesa_norte_app';

export function buildSetTenantContextSql(organizationId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(organizationId)) {
    throw new Error('Identificador de organización inválido para contexto RLS.');
  }
  return `SET LOCAL ${TENANT_RLS_SETTING} = '${organizationId}';`;
}
