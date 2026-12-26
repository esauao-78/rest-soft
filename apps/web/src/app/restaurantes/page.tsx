'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bike, Download, MapPin, Search, Share2, ShoppingBag, Store } from 'lucide-react';
import { formatMxn, type RestaurantCard } from '@mesa-norte/contracts';
import { AppOrders } from '@/components/store/AppOrders';
import { apiClient } from '@/lib/api-client';
import { readProfile, saveProfile } from '@/lib/restia-app';
import { usePwaInstall } from '@/lib/use-pwa-install';

type View = 'restaurantes' | 'pedidos';

const TAB =
  'inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold sm:flex-none';

export default function RestaurantesPage() {
  const [view, setView] = useState<View>('restaurantes');
  const [zip, setZip] = useState('');
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState<string | null>(null);
  const [cards, setCards] = useState<RestaurantCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [help, setHelp] = useState(false);
  const { installed, install } = usePwaInstall();

  useEffect(() => {
    setZip(readProfile().zip);
    setReady(true);
  }, []);

  const cp = zip.length === 5 ? zip : '';
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const timer = setTimeout(
      () =>
        apiClient
          .searchRestaurants(query.trim(), cp)
          .then(({ restaurants }) => {
            if (!active) return;
            setCards(restaurants);
            setError(null);
          })
          .catch((err: unknown) => {
            if (active) setError(err instanceof Error ? err.message : 'No se pudo cargar la lista.');
          }),
      query ? 300 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, cp, ready, attempt]);

  const cuisines = useMemo(
    () => [...new Set((cards ?? []).map((c) => c.cuisine))].sort((a, b) => a.localeCompare(b, 'es')),
    [cards],
  );
  // Si la búsqueda ya no trae ese tipo de comida, el filtro no debe dejar la lista vacía
  const filter = cuisines.some((c) => c === cuisine) ? cuisine : null;
  const shown = (cards ?? []).filter((c) => !filter || c.cuisine === filter);

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-10 text-[#162A32]">
      <header className="bg-[#103D40] px-4 pb-5 pt-4 text-white">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-xl font-extrabold">Restia</h1>
            {!installed && (
              <button
                type="button"
                onClick={async () => {
                  if (!(await install())) setHelp((v) => !v);
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/15 px-3 text-sm font-semibold hover:bg-white/25"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Instalar app
              </button>
            )}
          </div>
          {help && !installed && (
            <p role="status" className="flex items-start gap-2 rounded-xl bg-white p-3 text-sm text-[#162A32]">
              <Share2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                En iPhone, abre esta página en Safari, toca Compartir y elige «Agregar a pantalla de
                inicio». En Android, abre el menú ⋮ de Chrome y elige «Instalar aplicación».
              </span>
            </p>
          )}
          {view === 'restaurantes' && (
            <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
              <label className="relative block">
                <span className="sr-only">Tu código postal</span>
                <MapPin
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]"
                  aria-hidden="true"
                />
                <input
                  value={zip}
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="Tu código postal"
                  onChange={(e) => {
                    const next = e.target.value.replace(/\D/g, '').slice(0, 5);
                    setZip(next);
                    if (next.length === 5 || !next) saveProfile({ zip: next });
                  }}
                  className="h-12 w-full rounded-xl bg-white pl-9 pr-3 text-base text-[#162A32]"
                />
              </label>
              <label className="relative block">
                <span className="sr-only">Buscar restaurante o platillo</span>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  maxLength={60}
                  placeholder="Busca un restaurante o platillo"
                  onChange={(e) => setQuery(e.target.value)}
                  className="h-12 w-full rounded-xl bg-white pl-9 pr-3 text-base text-[#162A32]"
                />
              </label>
            </div>
          )}
        </div>
      </header>

      <main id="contenido-principal" className="mx-auto max-w-6xl space-y-4 p-4">
        <nav aria-label="Secciones" className="flex gap-2">
          {(
            [
              ['restaurantes', 'Restaurantes', Store],
              ['pedidos', 'Mis pedidos', ShoppingBag],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              aria-current={view === key ? 'page' : undefined}
              onClick={() => setView(key)}
              className={`${TAB} ${
                view === key ? 'bg-[#103D40] text-white' : 'border border-[#C3CDD2] bg-white'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>

        {view === 'pedidos' ? (
          <AppOrders onBrowse={() => setView('restaurantes')} />
        ) : (
          <>
            {cuisines.length > 1 && (
              <div
                role="group"
                aria-label="Tipo de comida"
                className="flex gap-2 overflow-x-auto [scrollbar-width:none]"
              >
                {[null, ...cuisines].map((option) => (
                  <button
                    key={option ?? 'todos'}
                    type="button"
                    aria-pressed={filter === option}
                    onClick={() => setCuisine(option)}
                    className={`min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-semibold ${
                      filter === option
                        ? 'border-[#103D40] bg-[#103D40] text-white'
                        : 'border-[#C3CDD2] bg-white'
                    }`}
                  >
                    {option ?? 'Todos'}
                  </button>
                ))}
              </div>
            )}

            {error ? (
              <div
                role="alert"
                className="space-y-3 rounded-2xl border border-[#F5B5B5] bg-[#FFF2F2] p-4 text-sm text-[#9B1C1C]"
              >
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => setAttempt((n) => n + 1)}
                  className="min-h-[44px] rounded-xl border border-[#F5B5B5] bg-white px-4 font-bold"
                >
                  Intentar de nuevo
                </button>
              </div>
            ) : cards === null ? (
              <p className="p-8 text-center text-sm">Buscando restaurantes…</p>
            ) : shown.length === 0 ? (
              <p className="rounded-2xl border border-[#DFE5E8] bg-white p-8 text-center text-sm">
                {query.trim()
                  ? `No encontramos «${query.trim()}». Prueba con otro platillo o restaurante.`
                  : 'Todavía no hay restaurantes disponibles. Vuelve pronto.'}
              </p>
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((card) => (
                  <li key={card.slug}>
                    <Restaurant card={card} zip={cp} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function deliveryText(card: RestaurantCard, zip: string): string {
  if (card.delivery) {
    const { feeCents, minOrderCents, etaMinutes } = card.delivery;
    return [
      feeCents ? `Envío ${formatMxn(feeCents)}` : 'Envío gratis',
      `${etaMinutes} min aprox.`,
      minOrderCents ? `mínimo ${formatMxn(minOrderCents)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (!card.delivers) return 'Solo para recoger';
  if (!zip) return 'Escribe tu código postal para ver el envío';
  return card.pickup ? `No entrega en ${zip}, puedes recoger` : `No entrega en ${zip}`;
}

function Restaurant({ card, zip }: { card: RestaurantCard; zip: string }) {
  const { open, message } = card.state;
  return (
    <Link
      href={`/tienda?slug=${encodeURIComponent(card.slug)}&app=1`}
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#DFE5E8] bg-white hover:border-[#103D40]"
    >
      <div className="relative h-36" style={{ backgroundColor: card.color }}>
        {card.heroId && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={apiClient.storeImageUrl(card.heroId)}
            alt=""
            loading="lazy"
            className={`h-full w-full object-cover ${open ? '' : 'grayscale'}`}
          />
        )}
        <div className="absolute bottom-3 left-3 flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl bg-white text-xl font-extrabold text-[#103D40]">
          {card.logoId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={apiClient.storeImageUrl(card.logoId)}
              alt=""
              loading="lazy"
              className="h-full w-full object-contain p-1"
            />
          ) : (
            card.name.charAt(0).toUpperCase()
          )}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4 text-sm">
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-base font-extrabold">{card.name}</h2>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
              open ? 'bg-[#E8F7F0] text-[#0B6640]' : 'bg-[#EEF1F3] text-[#48606A]'
            }`}
          >
            {open ? 'Abierto' : 'Cerrado'}
          </span>
        </div>
        <p className="text-[#48606A]">
          {[card.cuisine === 'Otra' ? '' : card.cuisine, card.city].filter(Boolean).join(' · ')}
        </p>
        {card.matches.length > 0 && <p>Tiene: {card.matches.join(', ')}</p>}
        <p className="flex items-center gap-1.5">
          <Bike className="h-4 w-4 shrink-0" aria-hidden="true" />
          {deliveryText(card, zip)}
        </p>
        {message && <p className="text-xs text-[#48606A]">{message}</p>}
      </div>
    </Link>
  );
}
