'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, Lock } from 'lucide-react';
import type { SessionContext } from '@mesa-norte/contracts';
import { PAYMENT_REQUIRED_EVENT } from '@/lib/api-client';

const PAY_HREF = '/administracion/suscripcion';

/** Pantallas que siguen activas aunque la suscripción venza */
const OPEN_SCREENS = [
  '/operacion/mesas',
  '/operacion/pedidos',
  '/operacion/caja',
  '/ventas',
  '/operacion/impresion',
  '/mesero',
  '/configuracion/equipo',
  '/configuracion/alta-guiada',
  '/acceso',
  PAY_HREF,
];

function daysLeft(endsAt: string | null): string {
  const days = endsAt ? Math.max(1, Math.ceil((Date.parse(endsAt) - Date.now()) / 86400000)) : 1;
  return days === 1 ? '1 día' : `${days} días`;
}

/** Aviso en Mesas: el dueño y el gerente lo ven antes de que algo se bloquee */
export function SubscriptionBanner({ session }: { session: SessionContext }) {
  const notice = session.subscriptionNotice;
  const canManage = session.role === 'owner' || session.role === 'manager';
  if (!notice || (!canManage && notice.kind !== 'bloqueado')) return null;

  const text = {
    prueba: `Tu prueba gratis termina en ${daysLeft(notice.endsAt)}.`,
    gracia: `Falta el pago de tu plan. Te quedan ${daysLeft(notice.endsAt)}; después solo seguirán activos mesas, pedidos y caja.`,
    bloqueado: 'Suscripción vencida: solo siguen activos mesas, pedidos y caja.',
  }[notice.kind];

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs font-semibold sm:px-4 ${
        notice.kind === 'bloqueado'
          ? 'border-[#F5B5B5] bg-[#FFF2F2] text-[#9B1C1C]'
          : 'border-[#F5C065] bg-[#FFFBF2] text-[#8C4300]'
      }`}
    >
      <span className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {text}
      </span>
      {canManage ? (
        <Link href={PAY_HREF} className="rounded-lg bg-[#BD400D] px-3 py-1.5 font-bold text-white">
          Ver plan y pagar
        </Link>
      ) : (
        <span>Avisa al dueño.</span>
      )}
    </div>
  );
}

/** Cubre la pantalla de un módulo bloqueado en lugar de dejarla a medias con errores */
export function SubscriptionBlockScreen() {
  const pathname = usePathname();
  const [blockedPath, setBlockedPath] = useState<string | null>(null);

  useEffect(() => {
    const onBlocked = () => setBlockedPath(window.location.pathname);
    window.addEventListener(PAYMENT_REQUIRED_EVENT, onBlocked);
    return () => window.removeEventListener(PAYMENT_REQUIRED_EVENT, onBlocked);
  }, []);

  if (blockedPath !== pathname || OPEN_SCREENS.includes(pathname)) return null;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="bloqueo-titulo"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#F6F7F9] p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-[#DFE5E8] bg-white p-6 text-center shadow-sm">
        <Lock className="mx-auto h-8 w-8 text-[#BD400D]" aria-hidden="true" />
        <h1 id="bloqueo-titulo" className="mt-3 text-lg font-bold text-[#162A32]">
          Módulo bloqueado
        </h1>
        <p className="mt-2 text-sm text-[#48606A]">
          La suscripción del restaurante venció. Tus datos están guardados y mesas, pedidos y caja
          siguen activos.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Link
            href={PAY_HREF}
            className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#BD400D] px-4 text-sm font-bold text-white"
          >
            Ver plan y pagar
          </Link>
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[#DFE5E8] px-4 text-sm font-semibold text-[#162A32]"
          >
            Ir a Mesas
          </Link>
        </div>
      </div>
    </div>
  );
}
