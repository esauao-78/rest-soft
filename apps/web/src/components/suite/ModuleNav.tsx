'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Menu, X } from 'lucide-react';
import { resolveMemberAllowedViews, type SessionContext } from '@mesa-norte/contracts';
import { menuItemOf, SidebarMenu } from '@/components/floor/SidebarMenu';
import { apiClient } from '@/lib/api-client';
import { readTrail, visitModule } from '@/lib/module-trail';

const HOME = { href: '/operacion/mesas', label: 'Mesas' };
const BUTTON =
  'inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25';

/** Encabezado de los módulos: abre el menú y regresa al módulo de donde se viene */
export function ModuleNav() {
  const [back, setBack] = useState(HOME);
  const [here, setHere] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const { pathname } = window.location;
    const previous = visitModule(readTrail(), pathname).at(-2);
    const item = previous ? menuItemOf(previous) : null;
    if (previous && item) setBack({ href: previous, label: item.label });
  }, []);
  return (
    <div className="flex shrink-0 items-center gap-2">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label="Abrir menú"
        onClick={() => {
          setHere(menuItemOf(window.location.pathname + window.location.search)?.href ?? '');
          setOpen(true);
        }}
        className={BUTTON}
      >
        <Menu className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">Menú</span>
      </button>
      <Link href={back.href} aria-label={`Regresar a ${back.label}`} className={BUTTON}>
        <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden max-w-[160px] truncate sm:inline">{back.label}</span>
      </Link>
      {open && <MenuDrawer currentHref={here} onClose={() => setOpen(false)} />}
    </div>
  );
}

function MenuDrawer({ currentHref, onClose }: { currentHref: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState<SessionContext | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
    let active = true;
    apiClient
      .getMe()
      .then((res) => active && setSession(res.session))
      .catch(() => active && setError(true));
    return () => {
      active = false;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Menú"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 h-dvh max-h-none w-[300px] max-w-[88vw] bg-white p-0 text-[#162A32] backdrop:bg-black/50"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-[#DFE5E8] py-2 pl-4 pr-2">
          <span className="text-base font-bold">Menú</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {session ? (
            <SidebarMenu
              currentHref={currentHref}
              views={resolveMemberAllowedViews(session.role, session.allowedViews)}
              enabledModules={session.enabledModules}
              onNavigate={onClose}
            />
          ) : error ? (
            <p role="alert" className="p-2 text-sm">
              No se pudo cargar el menú.{' '}
              <Link href={HOME.href} className="font-semibold text-[#134B9A] underline">
                Ir a Mesas
              </Link>
            </p>
          ) : (
            <p className="p-2 text-sm text-[#48606A]">Cargando…</p>
          )}
        </div>
      </div>
    </dialog>
  );
}
