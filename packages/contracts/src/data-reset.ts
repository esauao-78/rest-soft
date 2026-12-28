/** Configuración → Borrado de datos: para dejar limpia una cuenta que se usó con datos de prueba */
export type DataResetKind = 'ventas' | 'productos' | 'clientes';

export const DATA_RESET_WORD = 'BORRAR';

export interface DataResetOption {
  /** Lo que hay guardado y se borraría */
  counts: Array<{ label: string; count: number }>;
  /** Por qué no se puede borrar todavía */
  blocked: string | null;
}

export interface DataResetState {
  branches: string[];
  options: Record<DataResetKind, DataResetOption>;
}
