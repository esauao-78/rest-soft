/** Apps del personal que se instalan en el celular */
const STAFF_APPS = ['/repartidor', '/mesero'];
const KEY = 'restia:app-del-personal';

/** Antes de pedir la sesión, guarda qué app se abrió para regresar a ella */
export function rememberStaffApp(path: string): void {
  if (!STAFF_APPS.includes(path)) return;
  try {
    window.sessionStorage.setItem(KEY, path);
  } catch {
    // Sin almacenamiento se llega a Mesas, como siempre
  }
}

/** Pantalla a la que se entra al iniciar sesión */
export function takeLanding(): string {
  try {
    const path = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    if (path && STAFF_APPS.includes(path)) return path;
  } catch {
    // Sin almacenamiento
  }
  return '/operacion/mesas';
}
