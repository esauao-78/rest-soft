import type { ReactNode } from 'react';
import type { StoreDesign } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

/**
 * Encabezado de la tienda; también se usa en las vistas previas del diseño. Los tamaños
 * dependen del ancho del propio encabezado, no de la pantalla.
 */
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
      className={`@container relative overflow-hidden ${
        hero ? 'text-white' : 'bg-[var(--sf-primary)] text-[var(--sf-on-primary)]'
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
          <div className="absolute inset-0 bg-black/55" />
        </>
      )}
      <div
        className={`relative mx-auto flex max-w-3xl flex-col items-center justify-center gap-3 px-4 text-center ${
          hero ? 'min-h-[260px] py-10 @3xl:min-h-[380px]' : 'py-8 @3xl:py-10'
        }`}
      >
        {design?.logoId && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={apiClient.storeImageUrl(design.logoId)}
            alt={`Logo de ${title}`}
            className="h-24 w-24 rounded-3xl bg-white object-contain p-2 shadow-lg @3xl:h-32 @3xl:w-32"
          />
        )}
        <h1 className="text-3xl font-extrabold leading-tight text-balance @3xl:text-5xl">{title}</h1>
        {design?.tagline && (
          <p className="text-lg font-semibold text-balance @3xl:text-xl">{design.tagline}</p>
        )}
        {design?.description && (
          <p className="max-w-xl text-sm text-pretty @3xl:text-base">{design.description}</p>
        )}
        {schedule && <p className="text-sm font-semibold">{schedule}</p>}
        {children}
      </div>
    </header>
  );
}
