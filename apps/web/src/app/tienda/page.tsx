'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MapPin,
  Search,
  ShoppingBag,
  Store,
  Truck,
  UtensilsCrossed,
} from 'lucide-react';
import {
  ELABORATION_LABELS,
  formatMxn,
  type CatalogProduct,
  type StorefrontConfig,
  type StorefrontQuoteResponse,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';

export default function TiendaPublicaPage() {
  const [config, setConfig] = useState<StorefrontConfig | null>(null);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [fulfillment, setFulfillment] = useState<'domicilio' | 'recoleccion'>('domicilio');
  const [zipCode, setZipCode] = useState('82000');
  const [address, setAddress] = useState('Av. Olas Altas 120');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [quote, setQuote] = useState<StorefrontQuoteResponse | null>(null);
  const [trackingToken, setTrackingToken] = useState<string | null>(null);
  const [trackingInfo, setTrackingInfo] = useState<{
    folio: string;
    channel: string;
    elaborationStatus: string;
    items: Array<{ name: string; quantity: number }>;
    driver: { name: string; status: string } | null;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const track = params?.get('track');
    if (track) {
      setTrackingToken(track);
      apiClient
        .trackPublicOrder(track)
        .then((res) => {
          if (active) setTrackingInfo(res.tracking);
        })
        .catch(() => {});
    }

    apiClient
      .getPublicStorefront('brisa-del-puerto')
      .then((res) => {
        if (!active) return;
        setConfig(res.config);
        setProducts(res.products);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar la tienda.');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? products.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q),
        )
      : products;
  }, [products, search]);

  const cartItems = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, qty]) => qty > 0)
        .map(([productId, quantity]) => ({ productId, quantity })),
    [cart],
  );

  const handleQuote = async (nextFulfillment = fulfillment, nextZip = zipCode) => {
    if (cartItems.length === 0) return;
    setError(null);
    try {
      const res = await apiClient.quotePublicStorefront('brisa-del-puerto', {
        fulfillment: nextFulfillment,
        zipCode: nextZip,
        items: cartItems,
      });
      setQuote(res.quote);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cotizar.');
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartItems.length === 0) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.checkoutPublicStorefront(
        'brisa-del-puerto',
        {
          fulfillment,
          zipCode,
          address,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          items: cartItems,
        },
        `sf-${Date.now()}`,
      );
      setTrackingToken(res.trackingToken);
      setCart({});
      setQuote(res.quote);
      const tr = await apiClient.trackPublicOrder(res.trackingToken);
      setTrackingInfo(tr.tracking);
      setNotice(
        `¡Pedido ${res.order.folio} confirmado y enviado a cocina! Enlace de seguimiento activo.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo confirmar el pedido.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="bg-[#103D40] px-4 py-4 text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs text-white/80">
              <Store className="h-4 w-4" aria-hidden="true" />
              <span>{config?.subdomain ?? 'brisa-del-puerto.mesanorte.mx'}</span>
            </div>
            <h1 className="text-xl font-extrabold">
              {config?.brandTitle ?? 'Brisa del Puerto · Tienda en línea'}
            </h1>
            {config && <p className="text-xs text-white/80">{config.scheduleLabel}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/mi-club"
              className="rounded-xl bg-[#BD400D] px-3 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
            >
              Mi Club / QR Puntos
            </Link>
            <Link
              href="/reservar"
              className="rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25"
            >
              Reservar mesa
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 p-4">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {trackingInfo && trackingToken && (
          <section className="space-y-2 rounded-2xl border-2 border-[#103D40] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[#103D40]">
                Seguimiento en vivo · Pedido {trackingInfo.folio}
              </h2>
              <span className="rounded-full bg-[#E8F7F0] px-3 py-1 text-xs font-bold text-[#0B6640]">
                {ELABORATION_LABELS[
                  trackingInfo.elaborationStatus as keyof typeof ELABORATION_LABELS
                ] ?? trackingInfo.elaborationStatus}
              </span>
            </div>
            <p className="text-xs text-[#48606A]">
              Enlace protegido: <code className="font-mono">/tienda?track={trackingToken}</code>
            </p>
            {trackingInfo.driver && (
              <p className="text-xs font-bold text-[#134B9A]">
                Repartidor asignado: {trackingInfo.driver.name} ({trackingInfo.driver.status})
              </p>
            )}
          </section>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando menú en línea...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* MENÚ */}
            <section className="space-y-3 lg:col-span-7">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#48606A]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar platillo o bebida..."
                  className="h-10 w-full rounded-xl border border-[#DFE5E8] bg-white pl-9 pr-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {filteredProducts.map((p) => {
                  const qty = cart[p.id] ?? 0;
                  return (
                    <div
                      key={p.id}
                      className="flex flex-col justify-between overflow-hidden rounded-xl border border-[#DFE5E8] bg-white shadow-2xs"
                    >
                      <div className="relative h-36 w-full bg-gradient-to-br from-[#EEF4F4] to-[#DCE8E8]">
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-[#48606A]/70">
                            <UtensilsCrossed className="h-7 w-7" aria-hidden="true" />
                            <span className="text-[11px] font-semibold">Sin imagen</span>
                          </div>
                        )}
                        {p.prepTimeMinutes && p.prepTimeMinutes > 0 ? (
                          <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#103D40] shadow-xs backdrop-blur-xs">
                            <Clock className="h-3 w-3" aria-hidden="true" />~{p.prepTimeMinutes} min
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-1 flex-col justify-between p-4">
                        <div>
                          <h3 className="text-sm font-extrabold text-[#162A32]">{p.name}</h3>
                          <p className="mt-1 text-xs text-[#48606A]">{p.description}</p>
                        </div>
                        <div className="mt-3 flex items-center justify-between">
                          <span className="font-mono text-sm font-extrabold text-[#103D40]">
                            {formatMxn(p.basePriceCents)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {qty > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) => ({
                                    ...prev,
                                    [p.id]: Math.max(0, (prev[p.id] ?? 0) - 1),
                                  }))
                                }
                                className="h-8 w-8 rounded-lg border border-[#DFE5E8] font-bold"
                              >
                                -
                              </button>
                            )}
                            {qty > 0 && (
                              <span className="w-6 text-center font-mono text-xs font-bold">
                                {qty}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) => ({ ...prev, [p.id]: (prev[p.id] ?? 0) + 1 }))
                              }
                              className="h-8 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                            >
                              + Agregar
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* CARRITO Y COBERTURA */}
            <section className="lg:col-span-5">
              <form
                onSubmit={(e) => void handleCheckout(e)}
                className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-5"
              >
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-base font-extrabold">Tu pedido ({cartItems.length})</h2>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFulfillment('domicilio');
                      void handleQuote('domicilio', zipCode);
                    }}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold ${
                      fulfillment === 'domicilio'
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-[#F6F7F9]'
                    }`}
                  >
                    <Truck className="h-4 w-4" aria-hidden="true" />
                    <span>Domicilio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFulfillment('recoleccion');
                      void handleQuote('recoleccion', zipCode);
                    }}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold ${
                      fulfillment === 'recoleccion'
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-[#F6F7F9]'
                    }`}
                  >
                    <MapPin className="h-4 w-4" aria-hidden="true" />
                    <span>Recolección</span>
                  </button>
                </div>

                {fulfillment === 'domicilio' && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={zipCode}
                        onChange={(e) => setZipCode(e.target.value)}
                        placeholder="Código Postal (ej. 82000)"
                        className="h-10 flex-1 rounded-lg border border-[#DFE5E8] px-3 text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => void handleQuote('domicilio', zipCode)}
                        className="h-10 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                      >
                        Validar CP
                      </button>
                    </div>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Dirección de entrega"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                    />
                  </div>
                )}

                {quote && (
                  <div
                    className={`rounded-xl border p-3 text-xs ${
                      quote.inCoverage
                        ? 'border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
                        : 'border-[#F5C26B] bg-[#FFFBEB] text-[#8C4300]'
                    }`}
                  >
                    <div className="font-bold">{quote.message}</div>
                    {!quote.inCoverage && quote.offerPickup && (
                      <button
                        type="button"
                        onClick={() => {
                          setFulfillment('recoleccion');
                          void handleQuote('recoleccion', zipCode);
                        }}
                        className="mt-2 rounded-lg bg-[#103D40] px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Cambiar a Recolección en sucursal
                      </button>
                    )}
                    <div className="mt-2 flex justify-between font-mono font-extrabold text-[#162A32]">
                      <span>Total recalculado en servidor:</span>
                      <span>{formatMxn(quote.totalServerCents)}</span>
                    </div>
                  </div>
                )}

                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Tu nombre *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                />
                <input
                  type="text"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Tu WhatsApp / teléfono *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                />

                <button
                  type="submit"
                  disabled={busy || cartItems.length === 0}
                  className="min-h-[46px] w-full rounded-xl bg-[#BD400D] text-sm font-extrabold text-white disabled:opacity-50"
                >
                  Confirmar pedido
                </button>
              </form>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
