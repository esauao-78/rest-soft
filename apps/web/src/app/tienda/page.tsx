'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  CreditCard,
  MapPin,
  ShoppingBag,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  bestPercentOffer,
  cleanPoint,
  formatMxn,
  isGiftItem,
  type CatalogCategory,
  type CatalogProduct,
  type DemoPromotion,
  type GeoPoint,
  type StoreOpenState,
  type StorefrontConfig,
  type StorefrontPaymentMethod,
  type StorefrontPaymentMethodsInfo,
  findDeliveryZone,
  type StorefrontQuoteResponse,
} from '@mesa-norte/contracts';
import {
  apiClient,
  getStoredBranchId,
  getStoredToken,
} from '@/lib/api-client';
import { currentCampaign } from '@/lib/campaign-origin';
import { leaveTo } from '@/lib/leave-page';
import {
  readLastCart,
  readOrders,
  readPayingCart,
  readProfile,
  recentOrder,
  rememberOrder,
  saveLastCart,
  savePayingCart,
  saveProfile,
  appVisit,
  type SavedLine,
} from '@/lib/restia-app';
import { cartSuggestions, rebuildCart } from '@/lib/store-cart';
import { STORE_TITLES, storeThemeStyle } from '@/lib/store-theme';
import { StoreFooter, StoreTopBar, StoreWhatsAppButton } from '@/components/store/StoreContactInfo';
import {
  CartGift,
  CartSuggestions,
  StorePromos,
  StoreReorder,
} from '@/components/store/StoreExtras';
import { StoreHero } from '@/components/store/StoreHero';
import { LocationPicker } from '@/components/maps/LocationPicker';
import { zipCenter } from '@/lib/geocode';
import { StoreMenu } from '@/components/store/StoreMenu';
import { needsChoice, StoreProductCard } from '@/components/store/StoreProductCard';
import { OrderProgress, useTracking } from '@/components/orders/OrderProgress';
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
  const [inRestiaApp, setInRestiaApp] = useState(false);
  const [recentToken, setRecentToken] = useState<string | null>(null);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<StorefrontPaymentMethodsInfo>({
    cashOnDelivery: true,
    mercadoPagoEnabled: false,
    mercadoPagoPublicKey: null,
    stripeEnabled: false,
    stripePublishableKey: null,
  });

  const [invoiceUrl, setInvoiceUrl] = useState<string | null>(null);
  const [promotions, setPromotions] = useState<DemoPromotion[]>([]);
  const [popularIds, setPopularIds] = useState<string[]>([]);
  const [lastCart, setLastCart] = useState<SavedLine[]>([]);
  const cart = useRef<HTMLElement>(null);
  const [cartInView, setCartInView] = useState(false);
  const [cartLines, setCartLines] = useState<StoreCartLine[]>([]);
  const [extrasModalProduct, setExtrasModalProduct] = useState<CatalogProduct | null>(null);
  const [tableNumber, setTableNumber] = useState<number | null>(null);
  const [fulfillment, setFulfillment] = useState<'domicilio' | 'recoleccion' | 'mesa'>('recoleccion');
  const [zipCode, setZipCode] = useState('');
  const [address, setAddress] = useState('');
  const [location, setLocation] = useState<GeoPoint | null>(null);
  const [zipPoint, setZipPoint] = useState<GeoPoint | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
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
  const { tracking: trackingInfo } = useTracking(trackingToken);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const addSelectionToCart = useCallback((sel: ProductSelectionResult) => {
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
  }, []);

  const repeatOrder = useCallback((lines: readonly SavedLine[], menu: readonly CatalogProduct[]) => {
    const { ready, missing } = rebuildCart(lines, menu);
    ready.forEach(addSelectionToCart);
    if (missing.length > 0) {
      setNotice(null);
      setError(
        `${ready.length > 0 ? 'Agregamos lo demás, pero hoy no' : 'Hoy no'} se puede repetir: ${missing.join(', ')}. Búscalo en el menú.`,
      );
    } else {
      setError(null);
      setNotice('Agregamos tu pedido anterior. Revísalo antes de confirmar.');
    }
  }, [addSelectionToCart]);

  useEffect(() => {
    let active = true;
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const track = params?.get('track');
    const urlSlug = params?.get('slug')?.trim();
    const urlMesa = Number.parseInt(params?.get('mesa') ?? '', 10);
    const visit = appVisit(params);
    const inApp = visit !== null;
    setFromApp(inApp);
    setInRestiaApp(visit === 'restia');
    // La app del restaurante no tiene «Mis pedidos»: su pedido del día se abre aquí
    if (visit === 'propia' && urlSlug) setRecentToken(recentOrder(urlSlug));
    if (inApp) {
      const profile = readProfile();
      setCustomerName(profile.name);
      setCustomerPhone(profile.phone);
      setAddress(profile.address);
      setZipCode(profile.zip);
      setLocation(cleanPoint(profile.location));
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
        setInvoiceUrl(res.invoiceUrl ?? null);
        // En mesa las promociones se aplican al cobrar la cuenta
        setPromotions(urlMesa > 0 ? [] : (res.promotions ?? []));
        setPopularIds(res.popularIds ?? []);
        setLastCart(readLastCart(targetSlug));
        const again = readOrders().find((o) => o.token === params?.get('repetir'))?.lines;
        if (again) repeatOrder(again, res.products);
        // Una api anterior no lo envía: la tienda sigue recibiendo pedidos
        if (res.openState) setOpenState(res.openState);
        if (!(urlMesa > 0)) {
          const { deliveryZones, pickupEnabled } = res.config;
          const zip = inApp ? readProfile().zip : '';
          const covered = findDeliveryZone(deliveryZones, zip) !== null;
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
  }, [repeatOrder]);

  // El botón flotante del celular estorba cuando ya se ve el pedido
  useEffect(() => {
    if (loading || !cart.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setCartInView(Boolean(entry?.isIntersecting)),
      { rootMargin: '0px 0px -40% 0px' },
    );
    observer.observe(cart.current);
    return () => observer.disconnect();
  }, [loading]);

  const handleAddProductClick = (p: CatalogProduct) => {
    if (needsChoice(p)) {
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

  const suggestions = useMemo(
    () =>
      cartSuggestions(
        categories,
        products,
        detailedCartItems.map((i) => i.productId),
        popularIds,
      ),
    [categories, products, detailedCartItems, popularIds],
  );

  const localSubtotalCents = useMemo(
    () => detailedCartItems.reduce((acc, i) => acc + i.lineTotalCents, 0),
    [detailedCartItems],
  );

  // El mapa abre cerca del domicilio
  useEffect(() => {
    if (!mapOpen) return;
    let active = true;
    zipCenter(zipCode.trim())
      .then((point) => active && setZipPoint(point))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [mapOpen, zipCode]);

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
              ? 'Pago con tarjeta débito o crédito (PRUEBA, no cobra)'
              : 'Pago con tarjeta débito o crédito',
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

  const savedLines = (): SavedLine[] =>
    detailedCartItems.map((i) => ({
      productId: i.productId,
      name: i.product.name,
      quantity: i.quantity,
      variantId: i.variantId ?? null,
      selectedOptionIds: i.selectedOptionIds,
    }));

  const remember = (token: string, lines: SavedLine[]) => {
    if (!storeSlug) return;
    if (lines.length > 0) {
      saveLastCart(storeSlug, lines);
      setLastCart(lines);
    }
    if (fromApp) {
      rememberOrder({
        token,
        slug: storeSlug,
        restaurant: config?.brandTitle ?? 'Restaurante',
        ...(lines.length > 0 ? { lines } : {}),
      });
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
        location: fulfillment === 'domicilio' && location ? location : undefined,
        notes: notes.trim() || undefined,
        paymentMethod,
        customerName: customerName.trim() || (tableNumber ? `Mesa #${tableNumber}` : ''),
        customerPhone: customerPhone.trim(),
        loyaltyCardCode: loyaltyCardCode.trim() || undefined,
        campaign: currentCampaign(),
        items: cartItems,
      };
      if (fromApp) {
        saveProfile({
          name: customerName.trim(),
          phone: customerPhone.trim(),
          ...(fulfillment === 'domicilio' ? { address: address.trim(), zip: zipCode.trim(), location } : {}),
        });
      }
      if (paymentMethod === 'mercadopago') {
        const { payment } = await apiClient.payPublicStorefront(
          storeSlug,
          payload,
          `pago-${crypto.randomUUID()}`,
        );
        savePayingCart(storeSlug, savedLines());
        await leaveTo(payment.url);
      }
      const res = await apiClient.checkoutPublicStorefront(storeSlug, payload, `sf-${Date.now()}`);
      setTrackingToken(res.trackingToken);
      remember(res.trackingToken, savedLines());
      setCartLines([]);
      setNotes('');
      setQuote(res.quote);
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

  const pendingGift = quote?.pendingGift;
  const giftProducts = pendingGift
    ? products.filter((p) => p.available && isGiftItem(pendingGift, { ...p, productId: p.id }))
    : [];
  const displayTotalCents = quote?.totalServerCents ?? localSubtotalCents;
  const deliveryFeeCents =
    fulfillment === 'domicilio' && quote ? quote.deliveryFeeCents : 0;

  const title = config?.brandTitle ?? 'Tienda en línea';
  const schedule = (openState.open && openState.message) || config?.scheduleLabel;
  const query = storeSlug ? `?slug=${encodeURIComponent(storeSlug)}` : '';

  return (
    <div
      className={`min-h-screen text-[#162A32] ${STORE_TITLES}`}
      style={storeThemeStyle(config?.design)}
    >
      <StoreTopBar contact={config?.contact} invoiceUrl={invoiceUrl} />
      <StoreHero title={title} schedule={schedule} design={config?.design}>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Link
            href={`/reservar${query}`}
            className="flex min-h-[44px] items-center rounded-xl bg-white px-4 text-sm font-bold text-[#162A32] hover:opacity-90"
          >
            Reservar mesa
          </Link>
          <Link
            href={`/mi-club${query}`}
            className="flex min-h-[44px] items-center rounded-xl bg-[var(--sf-accent)] px-4 text-sm font-bold text-[var(--sf-on-accent)] hover:opacity-90"
          >
            Mi Club y puntos
          </Link>
        </div>
      </StoreHero>

      <main className="mx-auto max-w-7xl space-y-4 p-4 pb-24 lg:pb-4">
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

        {inRestiaApp && (
          <Link
            href="/restaurantes"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#C3CDD2] bg-white px-4 text-sm font-semibold"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Todos los restaurantes
          </Link>
        )}
        {recentToken && !trackingToken && (
          <button
            type="button"
            onClick={() => setTrackingToken(recentToken)}
            className="min-h-[44px] rounded-xl bg-[#103D40] px-4 text-sm font-bold text-white"
          >
            Ver mi último pedido
          </button>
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
              remember(track, readPayingCart(storeSlug));
            }}
          />
        )}

        {trackingInfo && (
          <section className="rounded-2xl border-2 border-[var(--sf-ink)] bg-white p-5">
            <OrderProgress tracking={trackingInfo} />
          </section>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando menú en línea...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            {/* MENÚ */}
            <div className="min-w-0 space-y-4">
              <StorePromos promotions={promotions} />
              {lastCart.length > 0 && cartLines.length === 0 && !trackingInfo && !paymentReturn && (
                <StoreReorder lines={lastCart} onRepeat={() => repeatOrder(lastCart, products)} />
              )}
              <StoreMenu
                categories={categories}
                products={products}
                popularIds={popularIds}
                renderProduct={(p, withPhoto) => (
                  <StoreProductCard
                    key={p.id}
                    product={p}
                    withPhoto={withPhoto}
                    promotions={promotions}
                    inCart={cartLines
                      .filter((l) => l.productId === p.id)
                      .reduce((s, l) => s + l.quantity, 0)}
                    onAdd={() => handleAddProductClick(p)}
                    onExtras={() => setExtrasModalProduct(p)}
                  />
                )}
              />
            </div>

            {/* CARRITO DETALLADO, ENTREGA Y PAGO */}
            <section ref={cart} id="pedido" className="scroll-mt-4">
              <form
                onSubmit={(e) => void handleCheckout(e)}
                className="space-y-4 rounded-2xl border border-[#DFE5E8] bg-white p-5 shadow-sm lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto"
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

                    {pendingGift && giftProducts.length > 0 && (
                      <CartGift
                        label={pendingGift.label}
                        quantity={pendingGift.quantity}
                        name={pendingGift.name}
                        products={giftProducts}
                        onAdd={handleAddProductClick}
                      />
                    )}

                    <CartSuggestions
                      products={suggestions}
                      promotions={promotions}
                      onAdd={handleAddProductClick}
                    />

                    {/* RESUMEN DE TOTALES */}
                    <div className="space-y-1 rounded-xl border border-[#DFE5E8] bg-[#F9FAFB] p-3 text-xs">
                      <div className="flex justify-between text-[#48606A]">
                        <span>Subtotal ({totalUnits} art.):</span>
                        <span className="font-mono font-bold">
                          {formatMxn(quote?.subtotalServerCents ?? localSubtotalCents)}
                        </span>
                      </div>
                      {quote && (quote.discountCents ?? 0) > 0 && (
                        <div className="flex justify-between gap-3 font-bold text-[#0B6640]">
                          <span className="min-w-0 break-words">{quote.discountLabel}:</span>
                          <span className="shrink-0 font-mono">
                            -{formatMxn(quote.discountCents ?? 0)}
                          </span>
                        </div>
                      )}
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
                        onChange={(e) => {
                          setZipCode(e.target.value);
                          setLocation(null);
                        }}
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
                      onChange={(e) => {
                        setAddress(e.target.value);
                        setLocation(null);
                      }}
                      required
                      aria-label="Dirección de entrega"
                      placeholder="Dirección de entrega (calle, número, colonia)"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] px-3 text-xs"
                    />
                    <button
                      type="button"
                      aria-expanded={mapOpen}
                      onClick={() => setMapOpen((shown) => !shown)}
                      className="flex min-h-[44px] w-full items-center gap-2 rounded-lg border border-[#C3CDD2] bg-white px-3 text-left text-sm font-semibold"
                    >
                      <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {location ? 'Punto de entrega marcado' : 'Marca tu casa en el mapa (opcional)'}
                    </button>
                    {mapOpen && (
                      <>
                        <LocationPicker
                          value={location}
                          onChange={setLocation}
                          center={zipPoint}
                          label="Mapa para marcar tu domicilio"
                        />
                        <p className="text-xs text-[#48606A]">
                          Toca el mapa o mueve el marcador. El repartidor llega directo a ese punto.
                        </p>
                      </>
                    )}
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

      <StoreFooter
        title={title}
        schedule={config?.scheduleLabel}
        contact={config?.contact}
        invoiceUrl={invoiceUrl}
        clubUrl={`/mi-club${query}`}
        bookingUrl={`/reservar${query}`}
      />

      <StoreWhatsAppButton
        contact={config?.contact}
        raised={totalUnits > 0 && !cartInView}
        hiddenOnMobile={cartInView}
      />

      {totalUnits > 0 && !cartInView && (
        <a
          href="#pedido"
          className="fixed inset-x-4 bottom-4 z-30 flex min-h-[52px] items-center justify-between rounded-2xl bg-[var(--sf-accent)] px-5 text-base font-extrabold text-[var(--sf-on-accent)] shadow-lg lg:hidden"
        >
          <span>Ver pedido ({totalUnits})</span>
          <span>{formatMxn(displayTotalCents)}</span>
        </a>
      )}

      {extrasModalProduct && (
        <ProductExtrasModal
          product={extrasModalProduct}
          basePriceCents={extrasModalProduct.basePriceCents}
          promoLabel={bestPercentOffer(promotions, extrasModalProduct)?.label}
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
