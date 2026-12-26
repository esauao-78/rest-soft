'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  CreditCard,
  MapPin,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  ELABORATION_LABELS,
  formatMxn,
  type CatalogCategory,
  type CatalogProduct,
  type StoreOpenState,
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
import { leaveTo } from '@/lib/leave-page';
import { readProfile, rememberOrder, saveProfile, visitingFromApp } from '@/lib/restia-app';
import { STORE_TITLES, storeThemeStyle } from '@/lib/store-theme';
import { StoreHero } from '@/components/store/StoreHero';
import { hasExtras, StoreProductCard } from '@/components/store/StoreProductCard';
import { StorePaymentReturn } from '@/components/store/StorePaymentReturn';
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
  const [openState, setOpenState] = useState<StoreOpenState>({ open: true, message: '' });
  const [fromApp, setFromApp] = useState(false);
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
  const [chosenMethod, setPaymentMethod] =
    useState<StorefrontPaymentMethod>('efectivo_entrega');
  const [paymentReturn, setPaymentReturn] = useState<{ token: string; paymentId?: string } | null>(
    null,
  );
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
    const inApp = visitingFromApp(params);
    setFromApp(inApp);
    if (inApp) {
      const profile = readProfile();
      setCustomerName(profile.name);
      setCustomerPhone(profile.phone);
      setAddress(profile.address);
      setZipCode(profile.zip);
    }
    if (Number.isInteger(urlMesa) && urlMesa > 0) {
      setTableNumber(urlMesa);
      setFulfillment('mesa');
    }

    const payment = params?.get('pago');
    if (payment) {
      setPaymentReturn({ token: payment, paymentId: params?.get('payment_id') ?? undefined });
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
        // Una api anterior no lo envía: la tienda sigue recibiendo pedidos
        if (res.openState) setOpenState(res.openState);
        if (!(urlMesa > 0)) {
          const { deliveryZones, pickupEnabled } = res.config;
          const zip = inApp ? readProfile().zip : '';
          const covered = deliveryZones.some((z) => z.zipCodes.includes(zip));
          setFulfillment(
            deliveryZones.length && (covered || !pickupEnabled) ? 'domicilio' : 'recoleccion',
          );
        }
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
    if (hasExtras(p)) {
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

  // En mesa la cuenta sigue abierta: se paga en el restaurante
  const onlineMethods: Array<{ id: StorefrontPaymentMethod; label: string }> = [
    ...(paymentMethods.mercadoPagoEnabled && fulfillment !== 'mesa'
      ? [
          {
            id: 'mercadopago' as const,
            label: paymentMethods.mercadoPagoTest
              ? 'Mercado Pago (PRUEBA, no cobra)'
              : 'Mercado Pago (tarjeta o saldo)',
          },
        ]
      : []),
    ...(paymentMethods.stripeEnabled
      ? [{ id: 'stripe' as const, label: 'Stripe (Tarjeta débito / crédito)' }]
      : []),
  ];
  const paymentMethod: StorefrontPaymentMethod = onlineMethods.some((m) => m.id === chosenMethod)
    ? chosenMethod
    : 'efectivo_entrega';

  const remember = (token: string) => {
    if (fromApp && storeSlug) {
      rememberOrder({ token, slug: storeSlug, restaurant: config?.brandTitle ?? 'Restaurante' });
    }
  };

  const closed = !openState.open && !tableNumber;
  const pickupEnabled = config?.pickupEnabled !== false;
  const deliveryEnabled = Boolean(config?.deliveryZones.length);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeSlug || cartItems.length === 0) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const payload = {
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
      };
      if (fromApp) {
        saveProfile({
          name: customerName.trim(),
          phone: customerPhone.trim(),
          ...(fulfillment === 'domicilio' ? { address: address.trim(), zip: zipCode.trim() } : {}),
        });
      }
      if (paymentMethod === 'mercadopago') {
        const { payment } = await apiClient.payPublicStorefront(
          storeSlug,
          payload,
          `pago-${crypto.randomUUID()}`,
        );
        await leaveTo(payment.url);
      }
      const res = await apiClient.checkoutPublicStorefront(storeSlug, payload, `sf-${Date.now()}`);
      setTrackingToken(res.trackingToken);
      remember(res.trackingToken);
      setCartLines([]);
      setNotes('');
      setQuote(res.quote);
      const tr = await apiClient.trackPublicOrder(res.trackingToken);
      setTrackingInfo(tr.tracking);
      const payLabel =
        paymentMethod === 'stripe' ? 'Pago seleccionado: Stripe' : 'Pago al recibir';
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
    <div
      className={`min-h-screen text-[#162A32] ${STORE_TITLES}`}
      style={storeThemeStyle(config?.design)}
    >
      <StoreHero
        title={config?.brandTitle ?? 'Tienda en línea'}
        schedule={(openState.open && openState.message) || config?.scheduleLabel}
        design={config?.design}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={storeSlug ? `/mi-club?slug=${encodeURIComponent(storeSlug)}` : '/mi-club'}
            className="rounded-xl bg-[var(--sf-accent)] px-3 py-2 text-xs font-bold text-[var(--sf-on-accent)] hover:opacity-90"
          >
            Mi Club / QR Puntos
          </Link>
          <Link
            href={`/reservar${storeSlug ? `?slug=${encodeURIComponent(storeSlug)}` : ''}`}
            className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-[#162A32] hover:opacity-90"
          >
            Reservar mesa
          </Link>
        </div>
      </StoreHero>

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

        {fromApp && (
          <Link
            href="/restaurantes"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#C3CDD2] bg-white px-4 text-sm font-semibold"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Todos los restaurantes
          </Link>
        )}
        {closed && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-3 text-sm font-semibold text-[#8C4300]"
          >
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Cerrado. {openState.message}. Puedes ver el menú.</span>
          </div>
        )}

        {paymentReturn && !loading && (
          <StorePaymentReturn
            {...paymentReturn}
            onPaid={(track) => {
              setTrackingToken(track);
              remember(track);
              apiClient
                .trackPublicOrder(track)
                .then((res) => setTrackingInfo(res.tracking))
                .catch(() => {});
            }}
          />
        )}

        {trackingInfo && trackingToken && (
          <section className="space-y-2 rounded-2xl border-2 border-[var(--sf-ink)] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[var(--sf-ink)]">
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
                        ? 'bg-[var(--sf-primary)] text-[var(--sf-on-primary)]'
                        : 'border border-[#DFE5E8] bg-white text-[#48606A] hover:bg-[var(--sf-soft)]'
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
                          ? 'bg-[var(--sf-primary)] text-[var(--sf-on-primary)]'
                          : 'border border-[#DFE5E8] bg-white text-[#48606A] hover:bg-[var(--sf-soft)]'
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
                  {filteredProducts.map((p) => (
                    <StoreProductCard
                      key={p.id}
                      product={p}
                      inCart={cartLines
                        .filter((l) => l.productId === p.id)
                        .reduce((s, l) => s + l.quantity, 0)}
                      onAdd={() => handleAddProductClick(p)}
                    />
                  ))}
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
                    <ShoppingBag className="h-4 w-4 text-[var(--sf-ink)]" aria-hidden="true" />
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
                              <div className="text-[10px] font-semibold text-[var(--sf-ink)]">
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
                          <div className="w-16 text-right font-mono text-xs font-extrabold text-[var(--sf-ink)]">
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
                        <span className="font-mono text-[var(--sf-ink)]">
                          {formatMxn(displayTotalCents)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* MODALIDAD (oculta cuando se escanea QR fijo de mesa) */}
                {!tableNumber && pickupEnabled && deliveryEnabled && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFulfillment('domicilio');
                        void handleQuote('domicilio', zipCode);
                      }}
                      className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold ${
                        fulfillment === 'domicilio'
                          ? 'bg-[var(--sf-primary)] text-[var(--sf-on-primary)]'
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
                          ? 'bg-[var(--sf-primary)] text-[var(--sf-on-primary)]'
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
                        required
                        inputMode="numeric"
                        aria-label="Código postal"
                        placeholder="Código Postal (ej. 82000)"
                        className="h-10 flex-1 rounded-lg border border-[#DFE5E8] px-3 text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => void handleQuote('domicilio', zipCode)}
                        className="h-10 rounded-lg bg-[var(--sf-primary)] px-3 text-xs font-bold text-[var(--sf-on-primary)]"
                      >
                        Validar CP
                      </button>
                    </div>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      required
                      aria-label="Dirección de entrega"
                      placeholder="Dirección de entrega (calle, número, colonia)"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                    />
                  </div>
                )}

                {quote && (!quote.inCoverage || !quote.meetsMinimum) && (
                  <div className="rounded-xl border border-[#F5C26B] bg-[#FFFBEB] p-3 text-xs text-[#8C4300]">
                    <div className="font-bold">{quote.message}</div>
                    {!quote.inCoverage && quote.offerPickup && (
                      <button
                        type="button"
                        onClick={() => {
                          setFulfillment('recoleccion');
                          void handleQuote('recoleccion', zipCode);
                        }}
                        className="mt-2 rounded-lg bg-[var(--sf-primary)] px-3 py-1.5 text-xs font-bold text-[var(--sf-on-primary)]"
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
                          ? 'border-[var(--sf-ink)] bg-[var(--sf-soft)] text-[var(--sf-ink)]'
                          : 'border-[#DFE5E8] bg-white text-[#48606A]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="paymentMethod"
                          checked={paymentMethod === 'efectivo_entrega'}
                          onChange={() => setPaymentMethod('efectivo_entrega')}
                          className="accent-[var(--sf-ink)]"
                        />
                        <Banknote className="h-4 w-4" aria-hidden="true" />
                        <span>Pagar al recibir (Efectivo / Terminal)</span>
                      </span>
                    </label>

                    {onlineMethods.map((option) => (
                      <label
                        key={option.id}
                        className={`flex cursor-pointer items-center rounded-xl border px-3 py-2.5 text-xs font-bold ${
                          paymentMethod === option.id
                            ? 'border-[var(--sf-ink)] bg-[var(--sf-soft)] text-[var(--sf-ink)]'
                            : 'border-[#DFE5E8] bg-white text-[#48606A]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="paymentMethod"
                            checked={paymentMethod === option.id}
                            onChange={() => setPaymentMethod(option.id)}
                            className="accent-[var(--sf-ink)]"
                          />
                          <CreditCard className="h-4 w-4" aria-hidden="true" />
                          <span>{option.label}</span>
                        </span>
                      </label>
                    ))}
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
                  disabled={busy || closed || detailedCartItems.length === 0}
                  className="min-h-[46px] w-full rounded-xl bg-[var(--sf-accent)] text-sm font-extrabold text-[var(--sf-on-accent)] hover:opacity-90 disabled:opacity-50"
                >
                  {closed
                    ? 'Cerrado por ahora'
                    : busy
                    ? 'Confirmando...'
                    : detailedCartItems.length > 0
                      ? `${paymentMethod === 'mercadopago' ? 'Pagar' : 'Confirmar pedido'} · ${formatMxn(displayTotalCents)}`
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
