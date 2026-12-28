'use client';

import { useState } from 'react';
import { Package, ReceiptText, Users, type LucideIcon } from 'lucide-react';
import { DATA_RESET_WORD, type DataResetKind } from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { useBranchSession, useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Facts,
  Field,
  FormDialog,
  INPUT,
  Notice,
  SuiteShell,
} from '@/components/suite/kit';

const CARDS: Array<{
  kind: DataResetKind;
  title: string;
  icon: LucideIcon;
  removes: string;
  keeps: string;
}> = [
  {
    kind: 'ventas',
    title: 'Ventas',
    icon: ReceiptText,
    removes:
      'Pedidos, cobros, cajas, gastos, compras, conteos, movimientos de inventario y de cuentas, puntos y saldos de clientes. Las mesas quedan libres y los folios empiezan de nuevo.',
    keeps:
      'Se conservan productos, clientes, proveedores, personal, reservas, configuración y la existencia actual de tu inventario.',
  },
  {
    kind: 'productos',
    title: 'Productos',
    icon: Package,
    removes: 'Productos, categorías, extras, ingredientes, recetas y existencias.',
    keeps: 'Se conservan clientes, proveedores, personal y configuración.',
  },
  {
    kind: 'clientes',
    title: 'Clientes',
    icon: Users,
    removes:
      'Clientes, puntos y cupones. Las ventas que ya hicieron se quedan, pero sin su nombre.',
    keeps: 'Se conservan las conversaciones de WhatsApp, las facturas y las reservas que vienen.',
  },
];

export default function BorradoDatosPage() {
  const { session, label, error: sessionError } = useBranchSession();
  const isOwner = session?.role === 'owner';
  const { data, error, reload } = useResource(isOwner ? 'reset' : null, () =>
    suiteApi.dataReset(),
  );
  const [asking, setAsking] = useState<(typeof CARDS)[number] | null>(null);
  const [word, setWord] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <SuiteShell title="Borrado de datos" label={label}>
      {(sessionError ?? error) && <Notice kind="error">{sessionError ?? error}</Notice>}
      {session && !isOwner && (
        <Notice kind="warn">Solo el dueño puede borrar los datos del restaurante.</Notice>
      )}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {data && (
        <>
          <p className="max-w-3xl text-sm text-[#48606A]">
            Úsalo para empezar en limpio después de tus pruebas.{' '}
            {data.branches.length > 1
              ? `Borra los datos de tus ${data.branches.length} sucursales: ${data.branches.join(', ')}.`
              : 'No se puede deshacer desde aquí.'}
          </p>
          <div className="grid gap-4 lg:grid-cols-3">
            {CARDS.map((card) => {
              const { counts, blocked } = data.options[card.kind];
              const Icon = card.icon;
              return (
                <section
                  key={card.kind}
                  aria-labelledby={`borrar-${card.kind}`}
                  className="flex flex-col gap-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
                >
                  <h2
                    id={`borrar-${card.kind}`}
                    className="flex items-center gap-2 text-lg font-bold"
                  >
                    <Icon className="h-5 w-5 text-[#48606A]" aria-hidden="true" />
                    {card.title}
                  </h2>
                  <p className="text-sm">{card.removes}</p>
                  <p className="text-sm text-[#48606A]">{card.keeps}</p>
                  <Facts
                    rows={counts.map((c) => [c.label, c.count.toLocaleString('es-MX')] as const)}
                  />
                  <div className="mt-auto space-y-3 pt-1">
                    {blocked && <Notice kind="warn">{blocked}</Notice>}
                    <button
                      type="button"
                      disabled={blocked !== null || counts.every((c) => c.count === 0)}
                      onClick={() => {
                        setWord('');
                        setAsking(card);
                      }}
                      className={`${BUTTON.danger} w-full`}
                    >
                      Borrar {card.title.toLowerCase()}
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
      {asking && data && (
        <FormDialog
          title={`Borrar ${asking.title.toLowerCase()}`}
          submitLabel="Borrar"
          danger
          onClose={() => setAsking(null)}
          onSubmit={async () => {
            if (word.trim().toUpperCase() !== DATA_RESET_WORD) {
              throw new Error(`Escribe ${DATA_RESET_WORD} para confirmar.`);
            }
            await suiteApi.resetData(asking.kind, word);
            setNotice(`Listo: se borraron los datos de ${asking.title.toLowerCase()}.`);
            await reload();
          }}
        >
          <Notice kind="error">{asking.removes}</Notice>
          <p className="text-sm">
            {data.branches.length > 1 && 'Se borra en todas tus sucursales. '}
            No se puede deshacer desde Restia. Antes de borrar se guarda una copia en el servidor
            por si hay que recuperar algo con ayuda de soporte.
          </p>
          <Field label={`Escribe ${DATA_RESET_WORD} para confirmar`}>
            <input
              required
              autoComplete="off"
              value={word}
              onChange={(e) => setWord(e.target.value)}
              className={INPUT}
            />
          </Field>
        </FormDialog>
      )}
    </SuiteShell>
  );
}
