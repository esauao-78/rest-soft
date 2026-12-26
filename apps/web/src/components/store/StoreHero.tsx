import type { ReactNode } from 'react';
import type { StoreDesign } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

/** Encabezado de la tienda; también se usa en las vistas previas del diseño */
export function StoreHero({
  title,
  schedule,
  design,
  children,
}: {
  title: string;
  schedule?: string;
  design?: StoreDesign | null;
  children?: ReactNode;
}) {
  const hero = design?.heroId;
  return (
    <header
      className={`relative overflow-hidden px-4 ${
        hero ? 'py-10 text-white' : 'bg-[var(--sf-primary)] py-4 text-[var(--sf-on-primary)]'
      }`}
    >
      {hero && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={apiClient.storeImageUrl(hero)}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
          {/* Capa oscura: el texto blanco se lee sobre cualquier foto */}
          <div className="absolute inset-0 bg-black/60" />
        </>
      )}
      <div className="relative mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {design?.logoId && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={apiClient.storeImageUrl(design.logoId)}
              alt={`Logo de ${title}`}
              className="h-16 w-16 shrink-0 rounded-2xl bg-white object-contain p-1"
            />
          )}
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold">{title}</h1>
            {design?.tagline && <p className="text-sm font-semibold">{design.tagline}</p>}
            {schedule && <p className="text-xs">{schedule}</p>}
          </div>
        </div>
        {children}
      </div>
      {design?.description && (
        <p className="relative mx-auto mt-3 max-w-6xl text-sm">{design.description}</p>
      )}
    </header>
  );
}
