export interface FinanceTabProps {
  branchId: string;
  /** Muestra el aviso y pone Contabilidad al día */
  onDone: (message: string) => Promise<void>;
}
