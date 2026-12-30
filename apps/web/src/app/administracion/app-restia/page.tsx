'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import {
  MEXICO_STATES,
  STORE_CUISINES,
  STORE_DAY_LABELS,
  type DeliveryZoneConfig,
  type StoreCatalogStatus,
  type StoreCuisine,
  type StoreListingOverview,
  type StoreWeekHours,
} from '@mesa-norte/contracts';
import {
  BUTTON,
  Field,
  HEADER_LINK,
  INPUT,
  MoneyInput,
  Notice,
  SuiteShell,
  Toggle,
  requireMoney,
} from '@/components/suite/kit';
import { DeliveryZonesMap } from '@/components/store/DeliveryZonesMap';
import { ZonePlaceFields } from '@/components/store/ZonePlaceFields';
import { apiClient, getStoredBranchId } from '@/lib/api-client';
import { parseMoney } from '@/lib/suite';
import { splitZips, toggleZip } from '@/lib/zip-areas';

interface ZoneForm {
  id: string;
  name: string;
  state: string;
  city: string;
  zips: string;
  wholeCity: boolean;
  prefixes: string[];
  fee: string;
  min: string;
  eta: string;
}

const CARD = 'space-y-4 rounded-2xl border border-[#DFE5E8] bg-white p-5';
/** De lunes a domingo, como se lee un horario */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DEFAULT_DAY = { open: '12:00', close: '22:00' };

const toForm = (zone: DeliveryZoneConfig): ZoneForm => ({
  id: zone.id,
  name: zone.name,
  state: zone.state ?? '',
  city: zone.city ?? '',
  zips: zone.zipCodes.join(', '),
  wholeCity: zone.wholeCity === true,
  prefixes: zone.zipPrefixes ?? [],
  fee: String(zone.deliveryFeeCents / 100),
  min: String(zone.minOrderCents / 100),
  eta: String(zone.etaMinutes),
});

const fromForm = (zone: ZoneForm): DeliveryZoneConfig => ({
  id: zone.id,
  name: zone.name.trim(),
  state: zone.state || undefined,
  city: zone.city.trim() || undefined,
  zipCodes: splitZips(zone.zips),
  ...(zone.wholeCity ? { wholeCity: true, zipPrefixes: zone.prefixes } : {}),
  deliveryFeeCents: requireMoney(parseMoney(zone.fee), `el envío de «${zone.name}»`, true),
  minOrderCents: requireMoney(parseMoney(zone.min), `el pedido mínimo de «${zone.name}»`, true),
  etaMinutes: Number(zone.eta),
});

/** De «Mazatlán, Sinaloa», como se guarda en la sucursal */
function branchPlace(text: string): { state: string; city: string } {
  const parts = text.split(',').map((part) => part.trim());
  const state = MEXICO_STATES.find((s) => s.name === parts.at(-1))?.name;
  return state && parts.length > 1 ? { state, city: parts[0]! } : { state: '', city: '' };
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Por qué los clientes no pueden pedir nada, con lo que hay que cambiar */
function EmptyMenu({ catalog }: { catalog: StoreCatalogStatus }) {
  const { soldOut, inactive, hidden } = catalog;
  const reasons = [
    soldOut > 0 &&
      `${count(soldOut, 'agotado', 'agotados')}: captura su existencia o activa «Vender sin stock» en cada producto.`,
    inactive > 0 &&
      `${count(inactive, 'fuera del menú', 'fuera del menú')}: actívalos en el menú.`,
    hidden > 0 &&
      `${count(hidden, 'oculto', 'ocultos')} en línea: hazlos visibles en integraciones externas, en el producto o en su categoría.`,
  ].filter(Boolean);
  return (
    <Notice kind="warn">
      <p className="font-bold">
        Los clientes ven tu restaurante, pero no pueden pedir: no hay productos disponibles en línea.
      </p>
      {reasons.length > 0 ? (
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {reasons.map((reason) => (
            <li key={String(reason)}>{reason}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-1">Todavía no tienes productos.</p>
      )}
      <Link href="/administracion/productos" className="mt-2 inline-flex min-h-[44px] items-center font-bold underline">
        Ir a Productos
      </Link>
    </Notice>
  );
}

export default function AppRestiaPage() {
  const [branchId, setBranchId] = useState('');
  const [label, setLabel] = useState('');
  const [data, setData] = useState<StoreListingOverview | null>(null);
  const [listed, setListed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [pickup, setPickup] = useState(true);
  const [cuisine, setCuisine] = useState<StoreCuisine>('Otra');
  const [hours, setHours] = useState<StoreWeekHours | null>(null);
  const [zones, setZones] = useState<ZoneForm[]>([]);
  const [home, setHome] = useState({ state: '', city: '' });
  const [place, setPlace] = useState<{ state: string; city: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const show = (listing: StoreListingOverview) => {
    setData(listing);
    setListed(listing.listed);
    setPaused(listing.paused);
    setPickup(listing.pickupEnabled);
    setCuisine(listing.cuisine);
    setHours(listing.hours);
    setZones(listing.deliveryZones.map(toForm));
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const { session } = await apiClient.getMe();
      const branch =
        session.allowedBranches.find((b) => b.id === getStoredBranchId()) ??
        session.allowedBranches[0];
      if (!branch) throw new Error('No tienes sucursales asignadas.');
      const { listing } = await apiClient.getStoreListing(branch.id);
      if (!active) return;
      setBranchId(branch.id);
      setHome(branchPlace(branch.city));
      setLabel(`${session.organization.name} · ${branch.name}`);
      show(listing);
    })().catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'No se pudo cargar.');
    });
    return () => {
      active = false;
    };
  }, []);

  const setDay = (day: number, value: { open: string; close: string } | null) =>
    setHours((week) => (week ?? []).map((h, i) => (i === day ? value : h)));

  const setZone = (index: number, change: Partial<ZoneForm>) =>
    setZones((list) => list.map((z, i) => (i === index ? { ...z, ...change } : z)));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { listing } = await apiClient.saveStoreListing(branchId, {
        listed,
        paused,
        cuisine,
        hours,
        pickupEnabled: pickup,
        deliveryZones: zones.map(fromForm),
      });
      show(listing);
      setNotice(
        listing.listed
          ? 'Guardado. Tu restaurante aparece en la app de Restia.'
          : 'Guardado. Tu restaurante no aparece en la app de Restia.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SuiteShell
      title="App Restia y entregas"
      label={label}
      actions={
        <Link href="/restaurantes" target="_blank" className={HEADER_LINK}>
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          Abrir la app
        </Link>
      }
    >
      {!data && !error && <p className="p-8 text-center text-sm">Cargando…</p>}
      {!data && error && <Notice kind="error">{error}</Notice>}
      {data && (
        <form onSubmit={(e) => void save(e)} className="mx-auto max-w-3xl space-y-4">
          <section className={CARD}>
            <div>
              <h2 className="text-base font-extrabold">App de restaurantes</h2>
              <p className="text-sm text-[#48606A]">
                En la app, los clientes ven los restaurantes de Restia, eligen uno y piden. El pedido
                llega a tu cocina igual que los de tu tienda en línea.
              </p>
            </div>
            <Toggle label="Aparecer en la app de Restia" checked={listed} onChange={setListed} />
            {listed !== data.listed ? (
              <Notice kind="warn">
                Falta guardar: toca «Guardar cambios» al final de la página.
              </Notice>
            ) : data.listed && data.catalog?.online === 0 ? (
              <EmptyMenu catalog={data.catalog} />
            ) : data.listed ? (
              <Notice kind="ok">
                Tu restaurante aparece en la app
                {data.catalog
                  ? ` con ${count(data.catalog.online, 'producto', 'productos')}`
                  : ''}
                .
              </Notice>
            ) : null}
            <Field label="Tipo de comida">
              <select
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value as StoreCuisine)}
                className={INPUT}
              >
                {STORE_CUISINES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <p className="text-sm text-[#48606A]">
              El logo, la portada y los colores salen de{' '}
              <Link href="/administracion/diseno-tienda" className="font-semibold underline">
                Diseño de tu tienda
              </Link>
              .
            </p>
          </section>

          <section className={CARD}>
            <div>
              <h2 className="text-base font-extrabold">Horario para recibir pedidos</h2>
              <p className="text-sm text-[#48606A]">
                Fuera de este horario, tu tienda y la app muestran «Cerrado» y no reciben pedidos. No
                afecta a los pedidos en mesa.
              </p>
            </div>
            <Toggle
              label="Pausar pedidos en línea por ahora"
              checked={paused}
              onChange={setPaused}
            />
            <Toggle
              label="Usar horario"
              checked={hours !== null}
              onChange={(on) => setHours(on ? STORE_DAY_LABELS.map(() => ({ ...DEFAULT_DAY })) : null)}
            />
            {hours && (
              <ul className="divide-y divide-[#DFE5E8]">
                {DAY_ORDER.map((day) => {
                  const value = hours[day];
                  const name = STORE_DAY_LABELS[day]!;
                  return (
                    <li key={day} className="flex min-h-[60px] flex-wrap items-center gap-x-4 gap-y-1 py-2">
                      <div className="w-32">
                        <Toggle
                          label={name}
                          checked={Boolean(value)}
                          onChange={(on) => setDay(day, on ? { ...DEFAULT_DAY } : null)}
                        />
                      </div>
                      {value ? (
                        <div className="flex items-center gap-2 text-sm">
                          {(['open', 'close'] as const).map((edge) => (
                            <input
                              key={edge}
                              type="time"
                              required
                              aria-label={`${name}, ${edge === 'open' ? 'abre' : 'cierra'}`}
                              value={value[edge]}
                              onChange={(e) => setDay(day, { ...value, [edge]: e.target.value })}
                              className="h-11 rounded-lg border border-[#C3CDD2] bg-white px-2"
                            />
                          ))}
                        </div>
                      ) : (
                        <span className="text-sm text-[#48606A]">Cerrado</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className={CARD}>
            <div>
              <h2 className="text-base font-extrabold">Entregas</h2>
              <p className="text-sm text-[#48606A]">
                Las entregas las hacen tus propios repartidores. Solo se aceptan pedidos a domicilio de
                los lugares que agregues: códigos postales o todo un municipio.
              </p>
            </div>
            <Toggle label="Recoger en el local" checked={pickup} onChange={setPickup} />
            {zones.map((zone, index) => (
              <fieldset key={zone.id || index} className="space-y-3 rounded-xl border border-[#DFE5E8] p-4">
                <legend className="px-1 text-sm font-bold">{zone.name || 'Zona nueva'}</legend>
                <Field label="Nombre de la zona">
                  <input
                    required
                    maxLength={60}
                    value={zone.name}
                    onChange={(e) => setZone(index, { name: e.target.value })}
                    className={INPUT}
                  />
                </Field>
                <ZonePlaceFields
                  state={zone.state}
                  city={zone.city}
                  zips={zone.zips}
                  wholeCity={zone.wholeCity}
                  onWholeCity={(found) =>
                    setZone(
                      index,
                      found
                        ? {
                            wholeCity: true,
                            zips: found.zips.join(', '),
                            prefixes: found.prefixes,
                            ...(zone.name.trim() ? {} : { name: `Todo ${zone.city}`.slice(0, 60) }),
                          }
                        : { wholeCity: false, prefixes: [] },
                    )
                  }
                  onPlace={(next) => {
                    // Los códigos de todo un municipio no sirven para otro
                    setZone(index, {
                      ...next,
                      ...(zone.wholeCity ? { wholeCity: false, zips: '', prefixes: [] } : {}),
                    });
                    if (next.city) setPlace(next);
                  }}
                  onAddZip={(zip) =>
                    setZones((list) =>
                      list.map((z, i) =>
                        i === index && !splitZips(z.zips).includes(zip)
                          ? { ...z, zips: toggleZip(z.zips, zip) }
                          : z,
                      ),
                    )
                  }
                />
                {!zone.wholeCity && <Field label="Códigos postales de la zona" hint="Aquí se entrega. Puedes corregirlos a mano, separados con comas.">
                  <input
                    required
                    inputMode="text"
                    value={zone.zips}
                    onChange={(e) => setZone(index, { zips: e.target.value })}
                    className={INPUT}
                  />
                </Field>}
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Envío">
                    <MoneyInput value={zone.fee} onChange={(fee) => setZone(index, { fee })} />
                  </Field>
                  <Field label="Pedido mínimo">
                    <MoneyInput value={zone.min} onChange={(min) => setZone(index, { min })} />
                  </Field>
                  <Field label="Minutos de entrega">
                    <input
                      type="number"
                      required
                      min={5}
                      max={240}
                      value={zone.eta}
                      onChange={(e) => setZone(index, { eta: e.target.value })}
                      className={INPUT}
                    />
                  </Field>
                </div>
                <button
                  type="button"
                  onClick={() => setZones((list) => list.filter((_, i) => i !== index))}
                  className={BUTTON.danger}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Quitar zona
                </button>
              </fieldset>
            ))}
            <button
              type="button"
              onClick={() => {
                const last = zones.at(-1);
                const near = last?.city ? { state: last.state, city: last.city } : home;
                setZones((list) => [
                  ...list,
                  {
                    id: `zone-${crypto.randomUUID()}`,
                    name: '',
                    ...near,
                    zips: '',
                    wholeCity: false,
                    prefixes: [],
                    fee: '',
                    min: '0',
                    eta: '40',
                  },
                ]);
                if (near.city) setPlace(near);
              }}
              className={BUTTON.plain}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Agregar zona de entrega
            </button>
            {zones.length > 0 && (
              <DeliveryZonesMap
                zones={zones}
                place={place}
                onToggle={(index, zip) => setZone(index, { zips: toggleZip(zones[index]!.zips, zip) })}
              />
            )}
          </section>

          {error && <Notice kind="error">{error}</Notice>}
          {notice && <Notice kind="ok">{notice}</Notice>}
          <button type="submit" disabled={busy} className={`${BUTTON.primary} w-full sm:w-auto`}>
            {busy ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </form>
      )}
    </SuiteShell>
  );
}
