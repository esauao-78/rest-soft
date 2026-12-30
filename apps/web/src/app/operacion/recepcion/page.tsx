'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Settings, Star, Truck } from 'lucide-react';
import { sessionHasAction, type OrderServiceReviewRecord } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { DispatchSettings } from '@/components/delivery/DispatchSettings';
import { DriverCuts } from '@/components/delivery/DriverCuts';
import { OnTheWay, ReadyToGo } from '@/components/delivery/DispatchBoard';
import { useBranchSession, useResource, useUrlTab } from '@/components/suite/hooks';
import { HEADER_LINK, Notice, SuiteShell, Tabs } from '@/components/suite/kit';

const REFRESH_MS = 15_000;
const TABS = ['salida', 'camino', 'corte', 'evaluaciones'] as const;

export default function RecepcionPage() {
  const { session, branchId, label, error: sessionError } = useBranchSession();
  const [tab, setTab] = useUrlTab(TABS, 'salida');
  const logistics = useResource(branchId, () => apiClient.getLogistics(branchId!));
  const drivers = useResource(branchId, () => apiClient.listDeliveryDrivers(branchId!));
  const canCharge = sessionHasAction(session, 'caja.cobrar');
  const cash = useResource(canCharge ? branchId : null, () => apiClient.listDriverCash(branchId!));
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [configuring, setConfiguring] = useState(false);

  const { reload: reloadLogistics } = logistics;
  const { reload: reloadCash } = cash;
  useEffect(() => {
    if (!branchId) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      void reloadLogistics();
      if (canCharge) void reloadCash();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [branchId, canCharge, reloadLogistics, reloadCash]);

  const done = async (text: string) => {
    setMessage({ kind: 'ok', text });
    await Promise.all([reloadLogistics(), canCharge ? reloadCash() : undefined]);
  };
  const fail = (text: string) => setMessage({ kind: 'error', text });

  const data = logistics.data;
  const orders = (data?.orders ?? []).filter((o) => o.channel === 'domicilio');
  const active = (data?.trips ?? []).filter((t) => t.stage === 'en_entrega');
  const owed = cash.data?.drivers ?? [];
  const desk = { branchId: branchId ?? '', drivers: drivers.data?.drivers ?? [] };
  const failure = sessionError ?? logistics.error;

  return (
    <SuiteShell
      title="Recepción y despacho"
      label={label}
      actions={
        <>
          <button
            type="button"
            disabled={!data}
            onClick={() => setConfiguring(true)}
            className={HEADER_LINK}
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Ajustes de reparto
          </button>
          <Link href="/repartidor" className={HEADER_LINK}>
            <Truck className="h-4 w-4" aria-hidden="true" />
            App del repartidor
          </Link>
        </>
      }
    >
      <Tabs
        label="Secciones de recepción"
        tabs={[
          ['salida', 'Por salir'],
          ['camino', active.length > 0 ? `En camino (${active.length})` : 'En camino'],
          ['corte', owed.length > 0 ? `Corte de repartidores (${owed.length})` : 'Corte de repartidores'],
          ['evaluaciones', 'Evaluaciones'],
        ]}
        value={tab}
        onChange={setTab}
      />
      {failure && <Notice kind="error">{failure}</Notice>}
      {message && (
        <Notice kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
        </Notice>
      )}
      {!data && !failure && <p className="text-sm text-[#48606A]">Cargando los pedidos…</p>}
      {data && branchId && (
        <>
          {!data.policy.origin && (tab === 'salida' || tab === 'camino') && (
            <Notice kind="warn">
              Falta marcar dónde está tu restaurante. Con ese punto se arma la mejor ruta de entrega.{' '}
              <button
                type="button"
                onClick={() => setConfiguring(true)}
                className="font-bold underline"
              >
                Marcarlo en el mapa
              </button>
            </Notice>
          )}
          {tab === 'salida' && (
            <ReadyToGo desk={desk} orders={orders} onDone={done} onError={fail} />
          )}
          {tab === 'camino' && (
            <OnTheWay
              desk={desk}
              orders={orders}
              trips={active}
              origin={data.policy.origin ?? null}
              onDone={done}
              onError={fail}
            />
          )}
          {tab === 'corte' &&
            (canCharge ? (
              <DriverCuts
                branchId={branchId}
                drivers={cash.data?.drivers ?? null}
                error={cash.error}
                settlements={data.settlements}
                onDone={done}
              />
            ) : (
              <Notice kind="warn">Tu perfil no cobra en caja, por eso no puede hacer cortes.</Notice>
            ))}
          {tab === 'evaluaciones' && <Reviews reviews={data.reviews} />}
        </>
      )}
      {configuring && data && branchId && (
        <DispatchSettings
          branchId={branchId}
          policy={data.policy}
          onClose={() => setConfiguring(false)}
          onDone={done}
        />
      )}
    </SuiteShell>
  );
}

function Reviews({ reviews }: { reviews: OrderServiceReviewRecord[] }) {
  if (reviews.length === 0) {
    return (
      <p className="rounded-xl border border-[#DFE5E8] bg-white p-6 text-center text-sm text-[#48606A]">
        Todavía no hay evaluaciones de clientes.
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {reviews.map((r) => (
        <li key={r.id} className="rounded-xl border border-[#DFE5E8] bg-white p-4 text-sm">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong>{r.orderFolio}</strong>
            {(
              [
                ['Comida', r.foodScore],
                ['Presentación', r.presentationScore],
                ['Puntualidad', r.punctualityScore],
                ['Reparto', r.deliveryScore],
              ] as const
            ).map(
              ([name, score]) =>
                score !== null && (
                  <span key={name} className="inline-flex items-center gap-1">
                    {name} {score}
                    <Star className="h-4 w-4 fill-[#D98E04] text-[#D98E04]" aria-label="estrellas" />
                  </span>
                ),
            )}
          </p>
          {r.comment && <p className="mt-1 break-words text-[#48606A]">{r.comment}</p>}
        </li>
      ))}
    </ul>
  );
}
