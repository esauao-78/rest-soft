'use client';

import { apiClient } from '@/lib/api-client';
import { FormDialog } from '@/components/suite/kit';

/** Quita pedidos cancelados de las listas y del historial de ventas */
export function RemoveOrdersDialog({
  branchId,
  orders,
  onClose,
  onDone,
}: {
  branchId: string;
  orders: Array<{ id: string; folio: string }>;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const one = orders.length === 1 ? orders[0]! : null;
  const label = one ? `pedido ${one.folio}` : `${orders.length} pedidos cancelados`;
  return (
    <FormDialog
      danger
      title={`Eliminar ${label}`}
      submitLabel="Eliminar"
      dismissLabel="Volver"
      onClose={onClose}
      onSubmit={async () => {
        await apiClient.removeCanceledOrders(
          branchId,
          orders.map((o) => o.id),
        );
        await onDone(
          one
            ? `Pedido ${one.folio} eliminado del historial.`
            : `${orders.length} pedidos eliminados del historial.`,
        );
      }}
    >
      {!one && (
        <p className="max-h-32 overflow-y-auto text-sm font-semibold">
          {orders.map((o) => o.folio).join(', ')}
        </p>
      )}
      <p className="text-sm text-[#48606A]">
        {one ? 'Ya no aparecerá' : 'Ya no aparecerán'} en pedidos ni en el historial de ventas, y no
        se puede deshacer. Tus ventas no cambian. En la auditoría queda quién canceló, el motivo y
        quién eliminó.
      </p>
    </FormDialog>
  );
}
