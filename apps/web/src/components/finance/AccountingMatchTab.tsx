'use client';

import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import {
  formatMxn,
  type AccountingMatchRow,
  type AccountingSyncResult,
} from '@mesa-norte/contracts';
import { BUTTON, Badge, DataTable, Notice, type Column } from '@/components/suite/kit';

const explained = (r: AccountingMatchRow) =>
  r.differenceCents === 0 || r.differenceCents + r.manualCents === 0;
const money = (
  label: string,
  pick: (r: AccountingMatchRow) => number,
  wide = false,
): Column<AccountingMatchRow> => ({
  label,
  value: (r) => pick(r) / 100,
  render: (r) => formatMxn(pick(r)),
  right: true,
  wide,
});
const COLUMNS: Array<Column<AccountingMatchRow>> = [
  { label: 'Concepto', value: (r) => r.label },
  { label: 'Cuentas', value: (r) => r.accountCodes, wide: true },
  money('Operación', (r) => r.operationCents),
  money('Contabilidad', (r) => r.accountingCents),
  money('Capturado a mano', (r) => r.manualCents, true),
  {
    label: 'Resultado',
    value: (r) => (explained(r) ? 'Cuadra' : formatMxn(r.differenceCents)),
    render: (r) =>
      explained(r) ? (
        <Badge tone="ok">Cuadra</Badge>
      ) : (
        <Badge tone="error">Faltan {formatMxn(r.differenceCents)}</Badge>
      ),
  },
];

export function AccountingMatchTab({
  result,
  loading,
  error,
  onSync,
  inAccounting = false,
}: {
  result: AccountingSyncResult | null;
  loading: boolean;
  error: string | null;
  onSync: () => void;
  /** Ya se está en Contabilidad: no hace falta el enlace */
  inAccounting?: boolean;
}) {
  if (error) return <Notice kind="error">{error}</Notice>;
  if (result && !result.available) {
    return (
      <Notice kind="warn">
        Tu plan no incluye Contabilidad. Tus finanzas funcionan igual; al activar Contabilidad las
        pólizas se crean solas con todo lo que ya registraste.{' '}
        <Link href="/administracion/suscripcion" className="font-bold underline">
          Ver planes
        </Link>
      </Notice>
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-64 text-sm text-[#48606A]">
          Cada venta, gasto, cobro y transferencia crea su póliza. Aquí ves que ambos lados digan lo
          mismo.
        </p>
        <button type="button" disabled={loading} onClick={onSync} className={BUTTON.plain}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {loading ? 'Revisando…' : 'Revisar ahora'}
        </button>
        {!inAccounting && (
          <Link href="/administracion/contabilidad" className={BUTTON.plain}>
            Abrir Contabilidad
          </Link>
        )}
      </div>
      {result && (
        <Notice kind={result.matched ? 'ok' : 'warn'}>
          {result.matched
            ? 'Finanzas y Contabilidad cuadran.'
            : 'Hay conceptos que no cuadran. Revisa los marcados en la tabla.'}
        </Notice>
      )}
      {result && result.unexplainedCashCents !== 0 && (
        <Notice kind="warn">
          Hay {formatMxn(Math.abs(result.unexplainedCashCents))} de efectivo que{' '}
          {result.unexplainedCashCents > 0 ? 'entró a caja sin origen' : 'salió de caja sin destino'}
          , como fondos de apertura o retiros sin cuenta. Está en la cuenta 107.01. Al registrar
          un movimiento de caja, elige la cuenta de donde viene o a donde va.
        </Notice>
      )}
      {result && result.inClosedPeriods + result.manuallyReversed > 0 && (
        <Notice kind="warn">
          {result.inClosedPeriods > 0 &&
            `${result.inClosedPeriods} operaciones son de meses cerrados y no se tocaron. `}
          {result.manuallyReversed > 0 &&
            `${result.manuallyReversed} pólizas se revirtieron a mano y se respetaron.`}
        </Notice>
      )}
      <DataTable
        rows={result?.rows ?? []}
        columns={COLUMNS}
        rowKey={(r) => r.key}
        loading={loading}
        empty="Sin datos todavía."
      />
    </>
  );
}
