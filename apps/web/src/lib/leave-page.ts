/**
 * Abre otra página y no termina: nada debe consultar la API mientras se sale,
 * porque el navegador corta esas consultas y parecen fallas de conexión.
 */
export function leaveTo(url: string): Promise<never> {
  window.location.assign(url);
  return new Promise<never>(() => {});
}
