'use client';

import { useEffect, useState } from 'react';
import { formatMxn, type StorePaymentsOverview } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { leaveTo } from '@/lib/leave-page';

const PRIMARY =
  'min-h-[44px] rounded-xl bg-[#BD400D] px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
const SECONDARY =
  'min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50';

/** Cuenta de Mercado Pago del restaurante para cobrar en su tienda en línea */
export function StorePaymentsCard({ isOwner }: { isOwner: boolean }) {
  const [data, setData] = useState<StorePaymentsOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    apiClient
      .getStorePayments()
      .then((res) => setData(res.storePayments))
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'No se pudo consultar Mercado Pago.'),
      );

  useEffect(() => {
    void load();
  }, []);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar.');
    }
    await load();
    setBusy(false);
  };
  const connect = () =>
    void run(async () => leaveTo((await apiClient.connectStorePayments()).url));

  const conn = data?.connection ?? null;
  const wrongMode = Boolean(conn && data && data.mode !== 'off' && conn.test !== (data.mode === 'test'));
  const reconnect = Boolean(conn && (conn.needsReconnect || wrongMode || !conn.accepting));

  return (
    <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-4 text-sm">
      <h3 className="font-extrabold text-[#103D40]">Mercado Pago en tu tienda en línea</h3>
      {error && (
        <p role="alert" className="font-semibold text-[#9B1C1C]">
          {error}
        </p>
      )}
      {data && (
        <>
          {conn ? (
            <p>
              {data.active ? 'Conectado' : 'Sin cobrar'}: cuenta <strong>{conn.accountName}</strong>
              {conn.test && ' (de prueba, no cobra dinero real)'}.{' '}
              {data.active
                ? 'Tus clientes ya pueden pagar en la tienda y el dinero llega a esta cuenta.'
                : data.mode === 'off'
                  ? 'Restia tiene en pausa el cobro en línea.'
                  : 'Conecta tu cuenta otra vez para seguir cobrando.'}
            </p>
          ) : data.mode === 'off' ? (
            <p>El cobro con Mercado Pago en tu tienda todavía no está disponible.</p>
          ) : (
            <p>
              Conecta tu cuenta y acepta el permiso. No necesitas copiar claves: el dinero llega
              directo a tu cuenta y Restia no cobra comisión. Mercado Pago cobra la suya.
            </p>
          )}

          {data.issues.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-[#FFF5E0] p-3 text-[#8C4300]">
              {data.issues.map((issue) => (
                <li key={issue.id}>
                  <strong>{formatMxn(issue.amountCents)}</strong>{' '}
                  {issue.status === 'refund_due' ? 'Devolución pendiente: ' : 'Revisar: '}
                  {issue.detail}
                </li>
              ))}
            </ul>
          )}

          {isOwner ? (
            <div className="flex flex-wrap gap-2.5">
              {data.mode !== 'off' && (!conn || reconnect) && (
                <button type="button" className={PRIMARY} disabled={busy} onClick={connect}>
                  {conn ? 'Volver a conectar' : 'Conectar Mercado Pago'}
                </button>
              )}
              {conn && (
                <button
                  type="button"
                  className={SECONDARY}
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        '¿Desconectar Mercado Pago? Tu tienda dejará de cobrar en línea y no podrás devolver pagos desde Restia hasta conectarla de nuevo.',
                      )
                    ) {
                      void run(() => apiClient.disconnectStorePayments());
                    }
                  }}
                >
                  Desconectar
                </button>
              )}
            </div>
          ) : (
            <p className="text-[#48606A]">Solo el Dueño puede conectar o desconectar la cuenta.</p>
          )}
        </>
      )}
    </div>
  );
}
