'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  UtensilsCrossed,
} from 'lucide-react';
import {
  ELABORATION_LABELS,
  formatMxn,
  type CatalogCategory,
  type CatalogProduct,
  type StorefrontConfig,
  type StorefrontPaymentMethod,
  type StorefrontPaymentMethodsInfo,
  type StorefrontQuoteResponse,
} from '@mesa-norte/contracts';
import {
  apiClient,
  getStoredBranchId,
  getStoredToken,
} from '@/lib/api-client';
import {
  ProductExtrasModal,
  type ProductSelectionResult,
} from '@/components/store/ProductExtrasModal';

interface StoreCartLine {
  lineKey: string;
  productId: string;
  quantity: number;
  variantId?: string | null;
  selectedOptionIds: string[];
  unitPriceCents: number;
  summaryLabel: string;
  note?: string;
}

export default function TiendaPublicaPage() {
  const [storeSlug, setStoreSlug] = useState<string>('');
  const [config, setConfig] = useState<StorefrontConfig | null>(null);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<StorefrontPaymentMethodsInfo>({
    cashOnDelivery: true,
    mercadoPagoEnabled: false,
    mercadoPagoPublicKey: null,
    stripeEnabled: false,
    stripePublishableKey: null,
  });

  const [search, setSearch] = useState('');
  const [cartLines, setCartLines] = useState<StoreCartLine[]>([]);
  const [extrasModalProduct, setExtrasModalProduct] = useState<CatalogProduct | null>(null);
  const [tableNumber, setTableNumber] = useState<number | null>(null);
  const [fulfillment, setFulfillment] = useState<'domicilio' | 'recoleccion' | 'mesa'>('recoleccion');
  const [zipCode, setZipCode] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] =
    useState<StorefrontPaymentMethod>('efectivo_entrega');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [loyaltyCardCode, setLoyaltyCardCode] = useState('');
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
    const urlSlug = params?.get('slug')?.trim();
    const urlMesa = Number.parseInt(params?.get('mesa') ?? '', 10);
    if (Number.isInteger(urlMesa) && urlMesa > 0) {
      setTableNumber(urlMesa);
      setFulfillment('mesa');
    }

    if (track) {
      setTrackingToken(track);
      apiClient
        .trackPublicOrder(track)
        .then((res) => {
          if (active) setTrackingInfo(res.tracking);
        })
        .catch(() => {});
    }

    const resolveSlugAndLoad = async () => {
      let targetSlug = urlSlug || '';
      if (!targetSlug && getStoredToken()) {
        try {
          const me = await apiClient.getMe();
          const stored = getStoredBranchId();
          const branch =
            me.session.allowedBranches.find((b) => b.id === stored) ??
            me.session.allowedBranches[0];
          if (branch) {
            const cfgRes = await apiClient.getBranchConfig(branch.id);
            if (cfgRes.profile?.slug) {
              targetSlug = cfgRes.profile.slug;
            }
          }
        } catch {
          // Si no es admin o expiró sesión, continuar con fallback
        }
      }
      if (!targetSlug) {
        targetSlug = 'brisa-del-puerto';
      }

      if (!active) return;
      setStoreSlug(targetSlug);

      try {
        const res = await apiClient.getPublicStorefront(targetSlug);
        if (!active) return;
        setConfig(res.config);
        setCategories(res.categories ?? []);
        setProducts(res.products);
        if (res.paymentMethods) {
          setPaymentMethods(res.paymentMethods);
        }
        setLoading(false);
      } catch (err: unknown) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar la tienda.');
        setLoading(false);
      }
    };

    void resolveSlugAndLoad();
    return () => {
      active = false;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat =
        selectedCategoryId === 'all' || p.categoryId === selectedCategoryId;
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [products, search, selectedCategoryId]);

  const addSelectionToCart = (sel: ProductSelectionResult) => {
    const lineKey = [
      sel.productId,
      sel.variantId ?? '',
      [...sel.selectedOptionIds].sort().join(','),
      sel.note ?? '',
    ].join('|');
    setCartLines((prev) => {
      const existing = prev.find((l) => l.lineKey === lineKey);
      if (existing) {
        return prev.map((l) =>
          l.lineKey === lineKey ? { ...l, quantity: l.quantity + sel.quantity } : l,
        );
      }
      return [...prev, { ...sel, lineKey }];
    });
  };

  const handleAddProductClick = (p: CatalogProduct) => {
    const hasCustomizations =
      p.variants.length > 0 ||
      p.modifierGroups.some((g) => g.options.some((o) => o.available !== false));
    if (hasCustomizations) {
      setExtrasModalProduct(p);
      return;
    }
    addSelectionToCart({
      productId: p.id,
      quantity: 1,
      variantId: null,
      selectedOptionIds: [],
      unitPriceCents: p.basePriceCents,
      summaryLabel: '',
    });
  };

  const detailedCartItems = useMemo(() => {
    return cartLines
      .filter((l) => l.quantity > 0)
      .map((line) => {
        const product = products.find((p) => p.id === line.productId);
        if (!product) return null;
        return {
          ...line,
          product,
          lineTotalCents: line.unitPriceCents * line.quantity,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [cartLines, products]);

  const cartItems = useMemo(
    () =>
      detailedCartItems.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        variantId: i.variantId ?? undefined,
        selectedOptionIds:
          i.selectedOptionIds.length > 0 ? i.selectedOptionIds : undefined,
        note: i.note,
      })),
    [detailedCartItems],
  );

  const totalUnits = useMemo(
    () => detailedCartItems.reduce((acc, i) => acc + i.quantity, 0),
    [detailedCartItems],
  );

  const localSubtotalCents = useMemo(
    () => detailedCartItems.reduce((acc, i) => acc + i.lineTotalCents, 0),
    [detailedCartItems],
  );

  // Recotizar automáticamente cuando cambie el carrito o modalidad
  useEffect(() => {
    if (!storeSlug || cartItems.length === 0) {
      setQuote(null);
      return;
    }
    let active = true;
    apiClient
      .quotePublicStorefront(storeSlug, {
        fulfillment,
        tableNumber: tableNumber ?? undefined,
        zipCode: zipCode.trim() || undefined,
        items: cartItems,
      })
      .then((res) => {
        if (active) setQuote(res.quote);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [storeSlug, cartItems, fulfillment, tableNumber, zipCode]);

  const handleQuote = async (nextFulfillment = fulfillment, nextZip = zipCode) => {
    if (!storeSlug || cartItems.length === 0) return;
    setError(null);
    try {
      const res = await apiClient.quotePublicStorefront(storeSlug, {
        fulfillment: nextFulfillment,
        tableNumber: tableNumber ?? undefined,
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
    if (!storeSlug || cartItems.length === 0) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.checkoutPublicStorefront(
        storeSlug,
        {
          fulfillment,
          tableNumber: tableNumber ?? undefined,
          zipCode,
          address,
          notes: notes.trim() || undefined,
          paymentMethod,
          customerName: customerName.trim() || (tableNumber ? `Mesa #${tableNumber}` : ''),
          customerPhone: customerPhone.trim(),
          loyaltyCardCode: loyaltyCardCode.trim() || undefined,
          items: cartItems,
        },
        `sf-${Date.now()}`,
      );
      setTrackingToken(res.trackingToken);
      setCartLines([]);
      setNotes('');
      setQuote(res.quote);
      const tr = await apiClient.trackPublicOrder(res.trackingToken);
      setTrackingInfo(tr.tracking);
      const payLabel =
        paymentMethod === 'mercadopago'
          ? 'Pago seleccionado: Mercado Pago'
          : paymentMethod === 'stripe'
            ? 'Pago seleccionado: Stripe'
            : 'Pago al recibir';
      const loyaltyMsg = res.loyalty?.pointsEarned
        ? ` · ¡+${res.loyalty.pointsEarned} pts sumados a tu tarjeta (saldo: ${res.loyalty.pointsBalance} pts)!`
        : res.loyalty?.pendingPoints
          ? ` · Al pagar acumularás +${res.loyalty.pendingPoints} pts en tu tarjeta.`
          : '';
      setNotice(
        `¡Pedido ${res.order.folio} confirmado y enviado a cocina! (${payLabel})${loyaltyMsg}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo confirmar el pedido.');
    } finally {
      setBusy(false);
    }
  };

  const displayTotalCents = quote?.totalServerCents ?? localSubtotalCents;
  const deliveryFeeCents =
    fulfillment === 'domicilio' && quote ? quote.deliveryFeeCents : 0;

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="bg-[#103D40] px-4 py-4 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs text-white/80">
              <Store className="h-4 w-4" aria-hidden="true" />
              <span>{config?.subdomain ?? 'tienda.restia.mx'}</span>
            </div>
            <h1 className="text-xl font-extrabold">
              {config?.brandTitle ?? 'Tienda en línea'}
            </h1>
            {config && <p className="text-xs text-white/80">{config.scheduleLabel}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={storeSlug ? `/mi-club?slug=${encodeURIComponent(storeSlug)}` : '/mi-club'}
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

      <main className="mx-auto max-w-6xl space-y-4 p-4">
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
            {trackingInfo.items.length > 0 && (
              <ul className="space-y-1 text-xs text-[#162A32]">
                {trackingInfo.items.map((item, idx) => (
                  <li key={idx}>
                    • <strong>{item.quantity}x</strong> {item.name}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-[#48606A]">
              Enlace de seguimiento:{' '}
              <code className="font-mono">
                /tienda?slug={storeSlug}&track={trackingToken}
              </code>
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

              {categories.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId('all')}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                      selectedCategoryId === 'all'
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-white text-[#48606A] hover:bg-[#EEF4F4]'
                    }`}
                  >
                    Todos ({products.length})
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                        selectedCategoryId === cat.id
                          ? 'bg-[#103D40] text-white'
                          : 'border border-[#DFE5E8] bg-white text-[#48606A] hover:bg-[#EEF4F4]'
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              )}

              {filteredProducts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
                  Aún no hay platillos publicados en esta tienda. Agrega productos desde{' '}
                  <strong>Administración → Productos y carta</strong>.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {filteredProducts.map((p) => {
                    const qty = cartLines
                      .filter((l) => l.productId === p.id)
                      .reduce((s, l) => s + l.quantity, 0);
                    const hasExtras =
                      p.variants.length > 0 ||
                      p.modifierGroups.some((g) => g.options.some((o) => o.available !== false));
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
                                <span className="rounded-md bg-[#EBF4F4] px-2 py-1 font-mono text-xs font-extrabold text-[#103D40]">
                                  {qty} en carrito
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleAddProductClick(p)}
                                className="h-8 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                              >
                                {hasExtras ? '+ Elegir extras' : '+ Agregar'}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* CARRITO DETALLADO, ENTREGA Y PAGO */}
            <section className="lg:col-span-5">
              <form
                onSubmit={(e) => void handleCheckout(e)}
                className="sticky top-4 space-y-4 rounded-2xl border border-[#DFE5E8] bg-white p-5 shadow-xs"
              >
                <div className="flex items-center justify-between border-b border-[#DFE5E8] pb-3">
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                    <h2 className="text-base font-extrabold">
                      Tu pedido ({totalUnits})
                    </h2>
                  </div>
                  {detailedCartItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCartLines([])}
                      className="text-xs font-bold text-[#9B1C1C] hover:underline"
                    >
                      Vaciar carrito
                    </button>
                  )}
                </div>

                {tableNumber && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-extrabold text-[#0B6640]">
                    Estás ordenando en Mesa #{tableNumber} · Tu pedido va directo a cocina.
                  </div>
                )}

                {/* DETALLE DE PLATILLOS AGREGADOS */}
                {detailedCartItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#DFE5E8] bg-[#F6F7F9] p-4 text-center text-xs text-[#48606A]">
                    Agrega platillos del menú para ver aquí el detalle de tu cuenta y pagar.
                  </div>
                ) : (
                  <div className="space-y-2">
                    <ul className="max-h-60 space-y-2 overflow-y-auto pr-1">
                      {detailedCartItems.map((item) => (
                        <li
                          key={item.lineKey}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-extrabold text-[#162A32]">
                              {item.product.name}
                            </div>
                            {item.summaryLabel && (
                              <div className="text-[10px] font-semibold text-[#103D40]">
                                Extras: {item.summaryLabel}
                              </div>
                            )}
                            {item.note && (
                              <div className="text-[10px] italic text-[#48606A]">
                                Nota: {item.note}
                              </div>
                            )}
                            <div className="font-mono text-[11px] text-[#48606A]">
                              {formatMxn(item.unitPriceCents)} c/u
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setCartLines((prev) =>
                                  prev
                                    .map((l) =>
                                      l.lineKey === item.lineKey
                                        ? { ...l, quantity: l.quantity - 1 }
                                        : l,
                                    )
                                    .filter((l) => l.quantity > 0),
                                )
                              }
                              className="h-7 w-7 rounded-md border border-[#DFE5E8] bg-white text-xs font-bold"
                            >
                              -
                            </button>
                            <span className="w-5 text-center font-mono text-xs font-bold">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setCartLines((prev) =>
                                  prev.map((l) =>
                                    l.lineKey === item.lineKey
                                      ? { ...l, quantity: l.quantity + 1 }
                                      : l,
                                  ),
                                )
                              }
                              className="h-7 w-7 rounded-md border border-[#DFE5E8] bg-white text-xs font-bold"
                            >
                              +
                            </button>
                          </div>
                          <div className="w-16 text-right font-mono text-xs font-extrabold text-[#103D40]">
                            {formatMxn(item.lineTotalCents)}
                          </div>
                          <button
                            type="button"
                            aria-label={`Quitar ${item.product.name}`}
                            onClick={() =>
                              setCartLines((prev) =>
                                prev.filter((l) => l.lineKey !== item.lineKey),
                              )
                            }
                            className="text-[#9B1C1C] hover:opacity-75"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>

                    {/* RESUMEN DE TOTALES */}
                    <div className="space-y-1 rounded-xl border border-[#DFE5E8] bg-[#F9FAFB] p-3 text-xs">
                      <div className="flex justify-between text-[#48606A]">
                        <span>Subtotal ({totalUnits} art.):</span>
                        <span className="font-mono font-bold">
                          {formatMxn(quote?.subtotalServerCents ?? localSubtotalCents)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[#48606A]">
                        <span>Envío:</span>
                        <span className="font-mono font-bold">
                          {fulfillment === 'recoleccion' || fulfillment === 'mesa'
                            ? 'Gratis'
                            : formatMxn(deliveryFeeCents)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-[#DFE5E8] pt-1.5 text-sm font-extrabold text-[#162A32]">
                        <span>Total a pagar:</span>
                        <span className="font-mono text-[#103D40]">
                          {formatMxn(displayTotalCents)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* MODALIDAD (oculta cuando se escanea QR fijo de mesa) */}
                {!tableNumber && (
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
                )}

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
                      placeholder="Dirección de entrega (calle, número, colonia)"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                    />
                  </div>
                )}

                {quote && !quote.inCoverage && (
                  <div className="rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-3 text-xs text-[#8C4300]">
                    <div className="font-bold">{quote.message}</div>
                    {quote.offerPickup && (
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
                  </div>
                )}

                {/* MÉTODO DE PAGO */}
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold text-[#162A32]">
                    Método de pago
                  </div>
                  <div className="space-y-1.5">
                    <label
                      className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-bold ${
                        paymentMethod === 'efectivo_entrega'
                          ? 'border-[#103D40] bg-[#EBF4F4] text-[#103D40]'
                          : 'border-[#DFE5E8] bg-white text-[#48606A]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="paymentMethod"
                          checked={paymentMethod === 'efectivo_entrega'}
                          onChange={() => setPaymentMethod('efectivo_entrega')}
                          className="accent-[#103D40]"
                        />
                        <Banknote className="h-4 w-4" aria-hidden="true" />
                        <span>Pagar al recibir (Efectivo / Terminal)</span>
                      </span>
                    </label>

                    <label
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-bold ${
                        !paymentMethods.mercadoPagoEnabled
                          ? 'cursor-not-allowed border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]/60'
                          : paymentMethod === 'mercadopago'
                            ? 'cursor-pointer border-[#103D40] bg-[#EBF4F4] text-[#103D40]'
                            : 'cursor-pointer border-[#DFE5E8] bg-white text-[#48606A]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="paymentMethod"
                          disabled={!paymentMethods.mercadoPagoEnabled}
                          checked={paymentMethod === 'mercadopago'}
                          onChange={() => setPaymentMethod('mercadopago')}
                          className="accent-[#103D40]"
                        />
                        <CreditCard className="h-4 w-4" aria-hidden="true" />
                        <span>Mercado Pago (Tarjeta / OXXO / SPEI)</span>
                      </span>
                      {!paymentMethods.mercadoPagoEnabled && (
                        <span className="text-[10px] font-semibold">No activado</span>
                      )}
                    </label>

                    <label
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-bold ${
                        !paymentMethods.stripeEnabled
                          ? 'cursor-not-allowed border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]/60'
                          : paymentMethod === 'stripe'
                            ? 'cursor-pointer border-[#103D40] bg-[#EBF4F4] text-[#103D40]'
                            : 'cursor-pointer border-[#DFE5E8] bg-white text-[#48606A]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="paymentMethod"
                          disabled={!paymentMethods.stripeEnabled}
                          checked={paymentMethod === 'stripe'}
                          onChange={() => setPaymentMethod('stripe')}
                          className="accent-[#103D40]"
                        />
                        <CreditCard className="h-4 w-4" aria-hidden="true" />
                        <span>Stripe (Tarjeta débito / crédito)</span>
                      </span>
                      {!paymentMethods.stripeEnabled && (
                        <span className="text-[10px] font-semibold">No activado</span>
                      )}
                    </label>
                  </div>
                </div>

                <input
                  type="text"
                  required={!tableNumber}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={tableNumber ? 'Tu nombre (opcional en mesa)' : 'Tu nombre *'}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                />
                <input
                  type="text"
                  required={!tableNumber}
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder={
                    tableNumber
                      ? 'Tu WhatsApp / teléfono (opcional para sumar puntos)'
                      : 'Tu WhatsApp / teléfono *'
                  }
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                />
                <input
                  type="text"
                  value={loyaltyCardCode}
                  onChange={(e) => setLoyaltyCardCode(e.target.value)}
                  placeholder="Código de cliente Mi Club (opcional, ej. MN-CLUB-000123)"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-xs uppercase"
                />
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notas para cocina o entrega (opcional)"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                />

                <button
                  type="submit"
                  disabled={busy || detailedCartItems.length === 0}
                  className="min-h-[46px] w-full rounded-xl bg-[#BD400D] text-sm font-extrabold text-white hover:bg-[#9F350A] disabled:opacity-50"
                >
                  {busy
                    ? 'Confirmando...'
                    : detailedCartItems.length > 0
                      ? `Confirmar pedido · ${formatMxn(displayTotalCents)}`
                      : 'Confirmar pedido'}
                </button>
              </form>
            </section>
          </div>
        )}
      </main>

      {extrasModalProduct && (
        <ProductExtrasModal
          product={extrasModalProduct}
          basePriceCents={extrasModalProduct.basePriceCents}
          onClose={() => setExtrasModalProduct(null)}
          onConfirm={(sel) => {
            addSelectionToCart(sel);
            setExtrasModalProduct(null);
          }}
        />
      )}
    </div>
  );
}
