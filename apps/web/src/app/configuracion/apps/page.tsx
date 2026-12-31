'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bike, MessageCircle, QrCode, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import type { MemberRecord } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { installUrl, inviteText, whatsappUrl, type AppKey } from '@/lib/installable-apps';
import { QrDialog } from '@/components/forms/QrDialog';
import { useBranchSession, useResource } from '@/components/suite/hooks';
import { BUTTON, Field, HEADER_LINK, INPUT, Notice, SuiteShell } from '@/components/suite/kit';

const CARDS = [
  {
    key: 'repartidor',
    title: 'App del repartidor',
    text: 'Mapa con sus entregas, mejor ruta y el efectivo que debe entregar.',
    icon: Bike,
    people: 'repartidores',
    uses: (m: MemberRecord) =>
      m.role === 'delivery' || m.operationalProfile?.profileKey === 'repartidor',
  },
  {
    key: 'mesero',
    title: 'App del mesero',
    text: 'Toma la comanda en la mesa y la manda a cocina.',
    icon: UtensilsCrossed,
    people: 'meseros',
    uses: (m: MemberRecord) =>
      m.role === 'waiter' || m.operationalProfile?.profileKey === 'mesero',
  },
  {
    key: 'clientes',
    title: 'App para tus clientes',
    text: 'Abre directo en tu tienda, con el nombre de tu restaurante. Piden y siguen su pedido.',
    icon: ShoppingBag,
    people: null,
    uses: null,
  },
] as const;

export default function AppsPage() {
  const { session, branchId, label, error } = useBranchSession();
  const store = useResource(branchId, () => apiClient.getBranchConfig(branchId!));
  const team = useResource(branchId, () => apiClient.listTeam());
  const [origin, setOrigin] = useState('');
  const [phones, setPhones] = useState<Partial<Record<AppKey, string>>>({});
  const [qr, setQr] = useState<{ title: string; url: string } | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);

  const business = session?.organization.name ?? '';
  const slug = store.data?.profile?.slug ?? null;
  const members = team.data?.members.filter((m) => m.status === 'active');

  return (
    <SuiteShell
      title="Apps para instalar"
      label={label}
      actions={
        <Link href="/configuracion/equipo" className={HEADER_LINK}>
          Equipo y accesos
        </Link>
      }
    >
      {error && <Notice kind="error">{error}</Notice>}
      <p className="max-w-3xl text-sm">
        Manda el enlace por WhatsApp o enseña el código QR. Se instala desde el navegador, sin App
        Store ni Play Store, y se actualiza sola.
      </p>
      <ul className="grid gap-4 lg:grid-cols-3">
        {CARDS.map(({ key, title, text, icon: Icon, people, uses }) => {
          const url = installUrl(origin, key, slug);
          const phone = phones[key] ?? '';
          const users = uses && members?.filter(uses);
          const ready = Boolean(origin && session && (key !== 'clientes' || !store.loading));
          return (
            <li
              key={key}
              className="flex flex-col gap-4 rounded-xl border border-[#DFE5E8] bg-white p-5 text-sm"
            >
              <div className="flex-1 space-y-2">
                <h2 className="flex items-center gap-2 text-base font-bold">
                  <Icon className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                  {title}
                </h2>
                <p className="text-[#48606A]">{text}</p>
                {users && users.length > 0 && (
                  <p>
                    <strong>Ya tienen cuenta:</strong> {users.map((m) => m.fullName).join(', ')}
                  </p>
                )}
                {users?.length === 0 && (
                  <Notice kind="warn">
                    Todavía no tienes {people} con cuenta. Sin cuenta no pueden entrar.{' '}
                    <Link href="/configuracion/equipo" className="font-bold underline">
                      Darlos de alta
                    </Link>
                  </Notice>
                )}
                {key === 'clientes' && store.data && !slug && (
                  <Notice kind="warn">
                    Tu tienda todavía no tiene enlace, así que se manda la app general de Restia.
                  </Notice>
                )}
              </div>
              <Field label="WhatsApp (opcional)" hint="Vacío: eliges el contacto o grupo en WhatsApp.">
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="10 dígitos"
                  value={phone}
                  onChange={(e) => setPhones((p) => ({ ...p, [key]: e.target.value }))}
                  className={INPUT}
                />
              </Field>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                <a
                  href={ready ? whatsappUrl(phone, inviteText(key, url, business)) : undefined}
                  target="_blank"
                  rel="noreferrer"
                  aria-disabled={!ready}
                  className={`${BUTTON.primary} aria-disabled:opacity-50`}
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  Enviar
                </a>
                <button
                  type="button"
                  disabled={!ready}
                  onClick={() => setQr({ title, url })}
                  className={BUTTON.plain}
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  Enlace y QR
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {qr && (
        <QrDialog
          title={qr.title}
          url={qr.url}
          businessName={business}
          onClose={() => setQr(null)}
        />
      )}
    </SuiteShell>
  );
}
