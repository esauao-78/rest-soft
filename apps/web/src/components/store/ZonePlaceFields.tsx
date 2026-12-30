'use client';

import { useEffect, useId, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { MEXICO_STATES } from '@mesa-norte/contracts';
import { BUTTON, Field, INPUT, Notice } from '@/components/suite/kit';
import {
  loadCities,
  loadCityZips,
  loadZipAreas,
  searchPlaces,
  splitZips,
  zipFitsState,
  type Place,
} from '@/lib/zip-areas';

/** País, estado y ciudad de una zona, y el buscador de sus colonias o códigos postales */
export function ZonePlaceFields({
  state,
  city,
  zips,
  wholeCity,
  onPlace,
  onAddZip,
  onWholeCity,
}: {
  state: string;
  city: string;
  zips: string;
  onPlace: (place: { state: string; city: string }) => void;
  onAddZip: (zip: string) => void;
  wholeCity: boolean;
  /** Códigos del municipio completo, o null al volver a elegirlos uno por uno */
  onWholeCity: (found: { zips: string[]; prefixes: string[] } | null) => void;
}) {
  const id = useId();
  const [cities, setCities] = useState<string[]>([]);
  /** Sin la lista del INEGI, la ciudad se escribe */
  const [typed, setTyped] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [loadingCity, setLoadingCity] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const added = splitZips(zips);

  useEffect(() => {
    let active = true;
    setCities([]);
    setTyped(false);
    if (!state) return;
    loadCities(state)
      .then((list) => active && setCities(list))
      .catch(() => active && setTyped(true));
    return () => {
      active = false;
    };
  }, [state]);

  const warn = (value: string) => setMessage({ ok: false, text: value });

  const search = async () => {
    const wanted = text.trim();
    if (busy) return;
    setMessage(null);
    setPlaces([]);
    if (/^\d+$/.test(wanted)) {
      if (wanted.length !== 5) return warn('El código postal tiene 5 números.');
      if (!zipFitsState(wanted, state)) return warn(`El código postal ${wanted} no es de ${state}.`);
      if (added.includes(wanted)) return warn(`El código postal ${wanted} ya está en esta zona.`);
    } else {
      if (!state || !city.trim()) return warn('Elige primero el estado y la ciudad.');
      if (wanted.length < 3) return warn('Escribe al menos 3 letras de la colonia.');
    }
    setBusy(true);
    try {
      if (/^\d+$/.test(wanted)) {
        const known = (await loadZipAreas([wanted])).has(wanted);
        if (!known) return warn(`No encontramos el código postal ${wanted}. Revisa que esté bien escrito.`);
        onAddZip(wanted);
        setText('');
        setMessage({ ok: true, text: `Se agregó el código postal ${wanted}.` });
        return;
      }
      const found = await searchPlaces(wanted, { state, city: city.trim() });
      setPlaces(found);
      if (found.length === 0) {
        warn(
          `No encontramos «${wanted}» en ${city}. Prueba con otro nombre, escribe su código postal o toca su área en el mapa.`,
        );
      }
    } catch {
      warn('No se pudo buscar. Intenta de nuevo en un momento.');
    } finally {
      setBusy(false);
    }
  };

  const takeWholeCity = async (on: boolean) => {
    setMessage(null);
    setPlaces([]);
    if (!on) return onWholeCity(null);
    if (!state || !city.trim()) return warn('Elige primero el estado y la ciudad.');
    setLoadingCity(true);
    try {
      onWholeCity(await loadCityZips({ state, city: city.trim() }));
    } catch {
      warn(`No se pudo cargar todo ${city}. Intenta de nuevo en un momento.`);
    } finally {
      setLoadingCity(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="País">
          <select className={INPUT} defaultValue="México">
            <option>México</option>
          </select>
        </Field>
        <Field label="Estado">
          <select
            value={state}
            disabled={loadingCity}
            onChange={(e) => {
              setPlaces([]);
              setMessage(null);
              onPlace({ state: e.target.value, city: '' });
            }}
            className={INPUT}
          >
            <option value="">Elige el estado</option>
            {MEXICO_STATES.map((s) => (
              <option key={s.id}>{s.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Ciudad o municipio">
          {typed ? (
            <input
              value={city}
              maxLength={80}
              onChange={(e) => onPlace({ state, city: e.target.value })}
              className={INPUT}
            />
          ) : (
            <select
              value={city}
              disabled={!state || loadingCity}
              onChange={(e) => {
                setPlaces([]);
                setMessage(null);
                onPlace({ state, city: e.target.value });
              }}
              className={INPUT}
            >
              <option value="">
                {!state ? 'Primero el estado' : cities.length > 0 ? 'Elige la ciudad' : 'Cargando…'}
              </option>
              {/* Una ciudad guardada se ve aunque la lista tarde o la nombre distinto */}
              {city && !cities.includes(city) && <option>{city}</option>}
              {cities.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-[#C3CDD2] bg-[#F6F7F9] px-3 py-2">
        <input
          type="checkbox"
          checked={wholeCity}
          disabled={loadingCity}
          onChange={(e) => void takeWholeCity(e.target.checked)}
          className="h-5 w-5 shrink-0 accent-[#103D40]"
        />
        <span className="text-sm">
          <strong>
            {city ? `Entregar en todo el municipio de ${city}` : 'Entregar en todo el municipio'}
          </strong>
          <span className="block text-[#48606A]">
            {loadingCity
              ? 'Cargando sus códigos postales…'
              : wholeCity
                ? `Incluye sus ${added.length} códigos postales. Si otra zona tiene códigos propios, ahí se cobra el envío de esa zona.`
                : 'Sin elegir código postal por código postal.'}
          </span>
        </span>
      </label>
      {!wholeCity && <div>
        <label htmlFor={id} className="mb-1 block text-sm font-semibold">
          Agregar colonia, barrio o código postal
        </label>
        <div className="flex gap-2">
          <input
            id={id}
            type="search"
            placeholder="Ej. Villa Galaxia o 82120"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              // Está dentro del formulario de la página
              e.preventDefault();
              void search();
            }}
            className={INPUT}
          />
          <button type="button" disabled={busy} onClick={() => void search()} className={BUTTON.dark}>
            <Search className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Buscando…' : 'Buscar'}
          </button>
        </div>
      </div>}
      {places.length > 0 && (
        <ul
          aria-label="Colonias encontradas"
          className="divide-y divide-[#EDF1F3] overflow-hidden rounded-xl border border-[#DFE5E8]"
        >
          {places.map((place) => {
            const done = added.includes(place.zip);
            const Icon = done ? Check : Plus;
            return (
              <li key={`${place.zip}${place.label}`}>
                <button
                  type="button"
                  disabled={done}
                  onClick={() => onAddZip(place.zip)}
                  className="flex min-h-[44px] w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-[#F6F7F9]"
                >
                  <span className="min-w-0 flex-1 break-words">
                    {place.label} · <strong>C.P. {place.zip}</strong>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 font-bold text-[#103D40]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {done ? 'Agregada' : 'Agregar'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {places.length > 0 && (
        <p className="text-xs text-[#48606A]">
          La entrega cubre todo el código postal, también las colonias vecinas que lo comparten.
        </p>
      )}
      {message && <Notice kind={message.ok ? 'ok' : 'warn'}>{message.text}</Notice>}
    </div>
  );
}
