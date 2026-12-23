/**
 * Los atajos de prueba (login solo con correo, claves de fábrica de /plataforma)
 * existen únicamente en desarrollo local y pruebas automatizadas.
 * Se cierran si CUALQUIER variable indica un entorno desplegado o Clerk activo,
 * incluso cuando falte CLERK_SECRET_KEY.
 */
export function testShortcutsAllowed(): boolean {
  const nodeEnv = (process.env.NODE_ENV ?? '').trim().toLowerCase();
  const appEnv = (process.env.APP_ENV ?? '').trim().toLowerCase();
  const authProvider = (process.env.AUTH_PROVIDER ?? '').trim().toLowerCase();
  return (
    nodeEnv !== 'production' &&
    appEnv !== 'production' &&
    appEnv !== 'staging' &&
    authProvider !== 'clerk'
  );
}
