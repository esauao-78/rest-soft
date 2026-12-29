'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  QrCode,
  RefreshCw,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Tag,
  Truck,
  UserCheck,
  UtensilsCrossed,
} from 'lucide-react';
import {
  CUSTOMER_GROUP_LABELS,
  formatMxn,
  type CatalogProduct,
  type CustomerGroup,
  type DemoCoupon,
  type DemoPromotion,
  type LoyaltyProgramConfig,
  type PersistedOrder,
  type StorefrontConfig,
} from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId, getStoredToken } from '@/lib/api-client';
import { BirthdayField } from '@/components/crm/BirthdayField';
import { describeCoupon, describeCouponRules } from '@/lib/coupons';
import { PwaInstallShareBar } from '@/components/club/PwaInstallShareBar';
import { hasExtras, needsChoice } from '@/components/store/StoreProductCard';
import {
  ProductExtrasModal,
  type ProductSelectionResult,
} from '@/components/store/ProductExtrasModal';
import QRCode from 'qrcode';

interface ClubCartLine {
  lineKey: string;
  productId: string;
  quantity: number;
  variantId?: string | null;
  selectedOptionIds: string[];
  unitPriceCents: number;
  summaryLabel: string;
  note?: string;
}

type ClubTab = 'tarjeta' | 'promos' | 'pedir' | 'mas';

interface ClubMember {
  id: string;
  name: string;
  phone: string;
  email: string;
  group: CustomerGroup;
  pointsBalance: number;
  visitsCount: number;
  autoDiscountPercent: number;
  loyaltyCardCode: string;
}

const CLUB_STORAGE_KEY = 'mesa-norte:club-phone:v1';
const CLUB_LAST_SLUG_KEY = 'mesa-norte:club-last-slug:v1';

export default function MiClubAppPage() {
  const [slug, setSlug] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ClubTab>('tarjeta');
  const [config, setConfig] = useState<StorefrontConfig | null>(null);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [coupons, setCoupons] = useState<DemoCoupon[]>([]);
  const [promotions, setPromotions] = useState<DemoPromotion[]>([]);
  const [loyaltyConfig, setLoyaltyConfig] = useState<LoyaltyProgramConfig | null>(null);
  const [member, setMember] = useState<ClubMember | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [lastOrder, setLastOrder] = useState<PersistedOrder | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Acceso / registro rápido
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [phoneInput, setPhoneInput] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regBirthday, setRegBirthday] = useState('');
  const [regPromos, setRegPromos] = useState(false);

  // Pedido rápido en pestaña Pedir
  const [search, setSearch] = useState('');
  const [cartLines, setCartLines] = useState<ClubCartLine[]>([]);
  const [extrasModalProduct, setExtrasModalProduct] = useState<CatalogProduct | null>(null);
  const [fulfillment, setFulfillment] = useState<'domicilio' | 'recoleccion'>('recoleccion');
  const [zipCode, setZipCode] = useState('');
  const [address, setAddress] = useState('');

  const loadClub = useCallback(async (phone?: string, targetSlug?: string) => {
    const activeSlug = targetSlug ?? slug;
    if (!activeSlug) return;
    setError(null);
    try {
      const res = await apiClient.getPublicClub(activeSlug, phone ? { phone } : undefined);
      setConfig(res.config);
      setProducts(res.products);
      setCoupons(res.coupons);
      setPromotions(res.promotions);
      setLoyaltyConfig(res.loyaltyConfig);
      setMember(res.member);
      setLastOrder(res.lastOrder);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar Mi Club.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    let active = true;
    async function resolveSlugAndLoad() {
      let targetSlug = '';
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        targetSlug = (params.get('slug') ?? '').trim();
        if (!targetSlug) {
          targetSlug = (window.localStorage.getItem(CLUB_LAST_SLUG_KEY) ?? '').trim();
        }
      }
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
          // Si expiró sesión, continuar con fallback
        }
      }
      if (targetSlug && typeof window !== 'undefined') {
        window.localStorage.setItem(CLUB_LAST_SLUG_KEY, targetSlug);
      }
      if (!targetSlug) {
        if (!active) return;
        setLoading(false);
        setError(
          'Abre la app desde el enlace o código QR de tu restaurante para vincular tu tarjeta (ej. /mi-club?slug=tu-restaurante).',
        );
        return;
      }
      if (!active) return;
      setSlug(targetSlug);
      const storageKey = `${CLUB_STORAGE_KEY}:${targetSlug}`;
      const savedPhone =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(storageKey) ||
            window.localStorage.getItem(CLUB_STORAGE_KEY) ||
            ''
          : '';
      if (savedPhone) setPhoneInput(savedPhone);
      try {
        const res = await apiClient.getPublicClub(targetSlug, savedPhone ? { phone: savedPhone } : undefined);
        if (!active) return;
        setConfig(res.config);
        setProducts(res.products);
        setCoupons(res.coupons);
        setPromotions(res.promotions);
        setLoyaltyConfig(res.loyaltyConfig);
        setMember(res.member);
        setLastOrder(res.lastOrder);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar Mi Club.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void resolveSlugAndLoad();
    return () => {
      active = false;
    };
  }, []);

  const handleLoginByPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.getPublicClub(slug, { phone: phoneInput.trim() });
      if (!res.member) {
        setError('No encontramos una tarjeta con ese teléfono. Crea tu tarjeta gratis en 10 segundos.');
        setAuthMode('register');
        return;
      }
      setMember(res.member);
      setLastOrder(res.lastOrder);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(`${CLUB_STORAGE_KEY}:${slug}`, res.member.phone);
        window.localStorage.setItem(CLUB_LAST_SLUG_KEY, slug);
      }
      setNotice(`¡Bienvenido de vuelta, ${res.member.name}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al consultar tu tarjeta.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.registerPublicClubMember(slug, {
        name: regName.trim(),
        phone: phoneInput.trim(),
        email: regEmail.trim() || undefined,
        birthday: regBirthday || undefined,
        acceptsPromos: regPromos,
      });
      if (res.member) {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(`${CLUB_STORAGE_KEY}:${slug}`, res.member.phone);
          window.localStorage.setItem(CLUB_LAST_SLUG_KEY, slug);
        }
        await loadClub(res.member.phone);
        setNotice(`¡Tarjeta creada para ${res.member.name}! Ya tienes ${res.member.pointsBalance} puntos.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear tu tarjeta.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCode = async (code: string, label: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(code);
      }
      setNotice(`${label} copiado: ${code}`);
    } catch {
      setNotice(`Código listo: ${code}`);
    }
  };

  const addSelectionToClubCart = (sel: ProductSelectionResult) => {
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

  const handleAddClubProduct = (p: CatalogProduct) => {
    if (needsChoice(p)) {
      setExtrasModalProduct(p);
      return;
    }
    addSelectionToClubCart({
      productId: p.id,
      quantity: 1,
      variantId: null,
      selectedOptionIds: [],
      unitPriceCents: p.basePriceCents,
      summaryLabel: '',
    });
  };

  const cartItems = useMemo(
    () =>
      cartLines
        .filter((l) => l.quantity > 0)
        .map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          variantId: l.variantId ?? undefined,
          selectedOptionIds:
            l.selectedOptionIds.length > 0 ? l.selectedOptionIds : undefined,
          note: l.note,
        })),
    [cartLines],
  );

  const cartSubtotalCents = useMemo(
    () => cartLines.reduce((acc, item) => acc + item.unitPriceCents * item.quantity, 0),
    [cartLines],
  );

  const handlePlaceClubOrder = async () => {
    if (cartItems.length === 0) return;
    if (!member) {
      setActiveTab('tarjeta');
      setError('Primero ingresa o crea tu tarjeta Mi Club para acumular puntos con tu pedido.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.checkoutPublicStorefront(
        slug,
        {
          fulfillment,
          customerName: member.name,
          customerPhone: member.phone,
          loyaltyCardCode: member.loyaltyCardCode,
          zipCode: fulfillment === 'domicilio' ? zipCode : undefined,
          address: fulfillment === 'domicilio' ? address : undefined,
          items: cartItems,
        },
        `club-order-${Date.now()}`,
      );
      setCartLines([]);
      setNotice(
        `¡Pedido ${res.order.folio} enviado a cocina! Total: ${formatMxn(res.quote.totalServerCents)}.`,
      );
      await loadClub(member.phone);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo confirmar tu pedido.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let active = true;
    const code = member?.loyaltyCardCode;
    if (!code) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(code, {
      width: 320,
      margin: 2,
      color: { dark: '#103D40', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [member?.loyaltyCardCode]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? products.filter(
          (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
        )
      : products;
  }, [products, search]);

  return (
    <div className="min-h-screen bg-[#E9EFF1] pb-24 text-[#162A32]">
      <div className="mx-auto min-h-screen max-w-md bg-[#F6F7F9] shadow-xl">
        {/* App Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between bg-[#103D40] px-4 py-3.5 text-white">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Club de Lealtad</span>
            </div>
            <h1 className="text-base font-extrabold leading-tight">
              {config?.brandTitle ?? 'Restia · Club de Lealtad'}
            </h1>
          </div>
          {member && (
            <button
              type="button"
              onClick={() => void loadClub(member.phone)}
              className="flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 font-mono text-xs font-extrabold text-amber-200 hover:bg-white/25"
            >
              <Gift className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{member.pointsBalance} pts</span>
            </button>
          )}
        </header>

        {slug && (
          <PwaInstallShareBar
            slug={slug}
            brandTitle={config?.brandTitle ?? 'Restia Club'}
          />
        )}

        <main className="space-y-4 p-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-xs font-semibold text-[#9B1C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-xs font-semibold text-[#0B6640]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
              Cargando tu Club de Lealtad...
            </div>
          ) : activeTab === 'tarjeta' ? (
            <div className="space-y-4">
              {!member ? (
                <section className="space-y-3 rounded-2xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                    <h2 className="text-base font-extrabold text-[#162A32]">
                      {authMode === 'login'
                        ? 'Abre tu Tarjeta Virtual QR'
                        : 'Crea tu Tarjeta Gratis (+20 pts)'}
                    </h2>
                  </div>
                  <p className="text-xs text-[#48606A]">
                    Muestra tu QR en cada visita para sumar puntos automáticamente y canjear
                    platillos gratis.
                  </p>

                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#F6F7F9] p-1 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setAuthMode('login')}
                      className={`h-9 rounded-lg ${
                        authMode === 'login' ? 'bg-[#103D40] text-white' : 'text-[#48606A]'
                      }`}
                    >
                      Ya soy socio
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthMode('register')}
                      className={`h-9 rounded-lg ${
                        authMode === 'register' ? 'bg-[#BD400D] text-white' : 'text-[#48606A]'
                      }`}
                    >
                      Registrarme
                    </button>
                  </div>

                  {authMode === 'login' ? (
                    <form onSubmit={(e) => void handleLoginByPhone(e)} className="space-y-2.5">
                      <input
                        type="tel"
                        required
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="Tu teléfono / WhatsApp"
                        className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="h-11 w-full rounded-xl bg-[#103D40] text-sm font-bold text-white"
                      >
                        Ver mi QR y mis puntos
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={(e) => void handleRegisterMember(e)} className="space-y-2.5">
                      <input
                        type="text"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Tu nombre completo *"
                        className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-sm"
                      />
                      <input
                        type="tel"
                        required
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="Tu WhatsApp / teléfono *"
                        className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-sm"
                      />
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="Tu correo (opcional)"
                        className="h-11 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-sm"
                      />
                      <BirthdayField value={regBirthday} onChange={setRegBirthday} />
                      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
                        <input
                          type="checkbox"
                          checked={regPromos}
                          onChange={(e) => setRegPromos(e.target.checked)}
                          className="h-5 w-5 shrink-0 accent-[#103D40]"
                        />
                        Quiero recibir promociones de este restaurante por WhatsApp o correo
                        (opcional)
                      </label>
                      <button
                        type="submit"
                        disabled={busy}
                        className="h-11 w-full rounded-xl bg-[#BD400D] text-sm font-bold text-white"
                      >
                        Activar mi tarjeta (+20 pts de regalo)
                      </button>
                    </form>
                  )}
                </section>
              ) : (
                <>
                  {/* Tarjeta virtual estilo Cinépolis / Starbucks */}
                  <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#0D3235] via-[#103D40] to-[#1A5D61] p-5 text-white shadow-lg">
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-200">
                          <UserCheck className="h-3 w-3" aria-hidden="true" />
                          Socio {CUSTOMER_GROUP_LABELS[member.group]}
                        </span>
                        <h2 className="mt-1.5 text-lg font-extrabold">{member.name}</h2>
                        <p className="text-xs text-white/75">{member.phone}</p>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] uppercase text-white/70">Saldo actual</div>
                        <div className="font-mono text-2xl font-black text-amber-300">
                          {member.pointsBalance}
                          <span className="ml-1 text-xs font-bold">pts</span>
                        </div>
                      </div>
                    </div>

                    {member.autoDiscountPercent > 0 && (
                      <div className="mt-2.5 inline-flex items-center gap-1 rounded-lg bg-emerald-400/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                        <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                        Tienes {member.autoDiscountPercent}% de descuento automático en caja
                      </div>
                    )}

                    {/* Código QR escaneable */}
                    <div className="mt-4 flex flex-col items-center rounded-2xl bg-white p-4 text-[#162A32]">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-[#48606A]">
                        Muestra este QR al pagar en caja
                      </div>
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`Código QR de lealtad ${member.loyaltyCardCode}`}
                          className="my-2.5 h-44 w-44 rounded-lg border border-[#DFE5E8] bg-white p-1"
                        />
                      ) : (
                        <div className="my-2.5 flex h-44 w-44 items-center justify-center rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] text-xs text-[#48606A]">
                          Generando QR…
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <code className="rounded-lg bg-[#F6F7F9] px-3 py-1 font-mono text-xs font-extrabold text-[#103D40]">
                          {member.loyaltyCardCode}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyCode(member.loyaltyCardCode, 'Código QR')}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DFE5E8] px-2 text-[11px] font-bold text-[#162A32]"
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          Copiar
                        </button>
                      </div>
                      <p className="mt-1.5 text-[11px] text-[#48606A]">
                        Acumulas 1 punto por cada ${loyaltyConfig?.pesosPerPoint ?? 10} MXN de consumo.
                      </p>
                    </div>

                    <div className="mt-3 flex items-center justify-between text-[11px] text-white/75">
                      <span>Visitas registradas: {member.visitsCount}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setMember(null);
                          if (typeof window !== 'undefined') {
                            window.localStorage.removeItem(CLUB_STORAGE_KEY);
                          }
                        }}
                        className="font-bold text-white/90 underline"
                      >
                        Cambiar cuenta
                      </button>
                    </div>
                  </section>

                  {/* Premios canjeables */}
                  <section className="space-y-2.5 rounded-2xl border border-[#DFE5E8] bg-white p-4">
                    <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-[#162A32]">
                      <Gift className="h-4 w-4 text-[#BD400D]" aria-hidden="true" />
                      Tus premios y metas de puntos
                    </h3>
                    {(loyaltyConfig?.rewards ?? []).filter((r) => r.active).length === 0 ? (
                      <p className="text-xs text-[#48606A]">
                        Sigue acumulando puntos en cada visita.
                      </p>
                    ) : (
                      (loyaltyConfig?.rewards ?? [])
                        .filter((r) => r.active)
                        .map((rew) => {
                          const pct = Math.min(
                            100,
                            Math.round((member.pointsBalance / Math.max(1, rew.pointsCost)) * 100),
                          );
                          const unlocked = member.pointsBalance >= rew.pointsCost;
                          return (
                            <div
                              key={rew.id}
                              className={`space-y-1.5 rounded-xl border p-3 text-xs ${
                                unlocked
                                  ? 'border-[#9AD8BC] bg-[#E8F7F0]'
                                  : 'border-[#DFE5E8] bg-[#F6F7F9]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <strong className="text-[#162A32]">{rew.name}</strong>
                                <span className="font-mono font-extrabold text-[#103D40]">
                                  {rew.pointsCost} pts
                                </span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-white">
                                <div
                                  className={`h-full rounded-full ${
                                    unlocked ? 'bg-[#0B6640]' : 'bg-[#BD400D]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <div className="text-[11px] font-semibold text-[#48606A]">
                                {unlocked
                                  ? '¡Listo para canjear! Muestra tu QR en caja para pedir este premio gratis.'
                                  : `Te faltan ${rew.pointsCost - member.pointsBalance} puntos.`}
                              </div>
                            </div>
                          );
                        })
                    )}
                  </section>
                </>
              )}
            </div>
          ) : activeTab === 'promos' ? (
            <div className="space-y-3">
              <h2 className="text-base font-extrabold text-[#162A32]">
                Promociones y Cupones Activos
              </h2>
              {promotions.map((promo) => (
                <div
                  key={promo.id}
                  className="rounded-2xl bg-gradient-to-r from-[#BD400D] to-[#D95B26] p-4 text-white shadow-sm"
                >
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
                    Promoción vigente
                  </div>
                  <h3 className="mt-0.5 text-base font-extrabold">{promo.label}</h3>
                  <p className="mt-1 text-xs text-white/90">{promo.description}</p>
                </div>
              ))}

              <h3 className="pt-2 text-xs font-extrabold uppercase text-[#48606A]">
                Cupones exclusivos de socios
              </h3>
              {coupons.map((c) => (
                <div
                  key={c.code}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-[#103D40]/40 bg-white p-4 text-xs"
                >
                  <div>
                    <div className="font-mono text-sm font-black text-[#103D40]">{c.code}</div>
                    <div className="font-semibold">{c.label}</div>
                    <div className="text-[#48606A]">
                      {c.description || describeCoupon(c, products, [])}
                    </div>
                    {describeCouponRules({ ...c, requiresManager: false }).map((rule) => (
                      <div key={rule} className="text-[#48606A]">
                        {rule}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(c.code, 'Cupón')}
                    className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#103D40] px-3 text-xs font-bold text-white"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copiar
                  </button>
                </div>
              ))}
            </div>
          ) : activeTab === 'pedir' ? (
            <div className="space-y-3">
              {lastOrder && (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#103D40]/30 bg-[#EBF4F4] p-3 text-xs">
                  <div>
                    <strong className="text-[#103D40]">Repetir tu último pedido</strong>
                    <div className="text-[11px] text-[#48606A]">
                      Folio {lastOrder.folio} · {lastOrder.items.length} producto(s)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const nextLines: ClubCartLine[] = [];
                      for (const it of lastOrder.items) {
                        if (it.elaborationStatus !== 'cancelado') {
                          const p = products.find((pr) => pr.id === it.productId);
                          nextLines.push({
                            lineKey: `${it.productId}|||`,
                            productId: it.productId,
                            quantity: it.quantity,
                            variantId: null,
                            selectedOptionIds: [],
                            unitPriceCents: p?.basePriceCents ?? it.unitPriceCents,
                            summaryLabel: '',
                          });
                        }
                      }
                      setCartLines(nextLines);
                      setNotice('Último pedido cargado en tu carrito.');
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#103D40] px-2.5 text-[11px] font-bold text-white"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    Cargar
                  </button>
                </div>
              )}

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

              <div className="grid grid-cols-1 gap-3">
                {filteredProducts.map((p) => {
                  const qty = cartLines
                    .filter((l) => l.productId === p.id)
                    .reduce((s, l) => s + l.quantity, 0);
                  return (
                    <div
                      key={p.id}
                      className="flex overflow-hidden rounded-2xl border border-[#DFE5E8] bg-white shadow-2xs"
                    >
                      <div className="relative h-28 w-28 shrink-0 bg-[#EEF4F4]">
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#48606A]/60">
                            <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col justify-between p-3">
                        <div>
                          <div className="flex items-start justify-between gap-1">
                            <h3 className="text-sm font-extrabold text-[#162A32]">{p.name}</h3>
                            {p.prepTimeMinutes ? (
                              <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold text-[#48606A]">
                                <Clock className="h-3 w-3" aria-hidden="true" />~{p.prepTimeMinutes}m
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11px] text-[#48606A]">
                            {p.description}
                          </p>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                          <span className="font-mono text-sm font-extrabold text-[#103D40]">
                            {formatMxn(p.basePriceCents)}
                          </span>
                          <div className="ml-auto flex items-center gap-1">
                            {qty > 0 && (
                              <span className="rounded bg-[#EBF4F4] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#103D40]">
                                {qty}
                              </span>
                            )}
                            {hasExtras(p) && !needsChoice(p) && (
                              <button
                                type="button"
                                onClick={() => setExtrasModalProduct(p)}
                                aria-label={`Elegir extras de ${p.name}`}
                                className="h-10 rounded-lg border border-[#C3CDD2] bg-white px-2.5 text-[11px] font-bold text-[#103D40]"
                              >
                                Extras
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleAddClubProduct(p)}
                              aria-label={`+ Agregar ${p.name}`}
                              className="h-10 rounded-lg bg-[#103D40] px-2.5 text-[11px] font-bold text-white"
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

              {cartLines.length > 0 && (
                <section className="space-y-2.5 rounded-2xl border-2 border-[#103D40] bg-white p-4">
                  <div className="flex items-center justify-between text-sm font-extrabold">
                    <span>
                      Tu carrito ({cartLines.reduce((s, l) => s + l.quantity, 0)})
                    </span>
                    <span className="font-mono text-[#103D40]">
                      {formatMxn(cartSubtotalCents)}
                    </span>
                  </div>
                  <ul className="space-y-1.5 text-xs">
                    {cartLines.map((line) => {
                      const prod = products.find((pr) => pr.id === line.productId);
                      return (
                        <li
                          key={line.lineKey}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] px-2.5 py-1.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-bold text-[#162A32]">
                              {line.quantity}× {prod?.name ?? line.productId}
                            </div>
                            {line.summaryLabel && (
                              <div className="text-[10px] font-semibold text-[#103D40]">
                                Extras: {line.summaryLabel}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-[#103D40]">
                              {formatMxn(line.unitPriceCents * line.quantity)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setCartLines((prev) =>
                                  prev.filter((l) => l.lineKey !== line.lineKey),
                                )
                              }
                              className="text-[10px] font-bold text-[#9B1C1C]"
                            >
                              Quitar
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="grid grid-cols-2 gap-1.5 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setFulfillment('recoleccion')}
                      className={`h-9 rounded-lg ${
                        fulfillment === 'recoleccion'
                          ? 'bg-[#103D40] text-white'
                          : 'bg-[#F6F7F9] text-[#48606A]'
                      }`}
                    >
                      Recoger en sucursal
                    </button>
                    <button
                      type="button"
                      onClick={() => setFulfillment('domicilio')}
                      className={`inline-flex h-9 items-center justify-center gap-1 rounded-lg ${
                        fulfillment === 'domicilio'
                          ? 'bg-[#103D40] text-white'
                          : 'bg-[#F6F7F9] text-[#48606A]'
                      }`}
                    >
                      <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                      Domicilio
                    </button>
                  </div>
                  {fulfillment === 'domicilio' && (
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={zipCode}
                        onChange={(e) => setZipCode(e.target.value)}
                        placeholder="CP"
                        className="h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
                      />
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Dirección de entrega"
                        className="col-span-2 h-9 rounded-lg border border-[#DFE5E8] px-2 text-xs"
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePlaceClubOrder()}
                    className="h-11 w-full rounded-xl bg-[#BD400D] text-sm font-bold text-white"
                  >
                    Confirmar pedido ({formatMxn(cartSubtotalCents)})
                  </button>
                </section>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <h2 className="text-base font-extrabold text-[#162A32]">Servicios y App Móvil</h2>
              <Link
                href={`/reservar?slug=${encodeURIComponent(slug)}`}
                className="flex items-center justify-between rounded-2xl border border-[#DFE5E8] bg-white p-4 text-sm font-bold"
              >
                <span className="flex items-center gap-2.5">
                  <CalendarClock className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                  Reservar mesa
                </span>
                <span className="text-xs text-[#BD400D]">Abrir →</span>
              </Link>
              <Link
                href="/tienda"
                className="flex items-center justify-between rounded-2xl border border-[#DFE5E8] bg-white p-4 text-sm font-bold"
              >
                <span className="flex items-center gap-2.5">
                  <ShoppingBag className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                  Tienda web completa
                </span>
                <span className="text-xs text-[#BD400D]">Abrir →</span>
              </Link>

              <div className="space-y-1.5 rounded-2xl border border-[#B5D1FB] bg-[#F5F9FF] p-4 text-xs text-[#134B9A]">
                <div className="flex items-center gap-2 font-extrabold">
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  Instala Mi Club en tu celular (PWA / lista para APK)
                </div>
                <p>
                  En Android (Chrome) toca <strong>Menú ⋮ → Instalar aplicación</strong>. En iPhone
                  (Safari) toca <strong>Compartir → Agregar a inicio</strong>. Esta misma interfaz
                  está lista para empaquetarse en <code>.apk</code> con Capacitor o Bubblewrap.
                </p>
              </div>
            </div>
          )}
        </main>

        {/* Barra de navegación inferior fija estilo App Móvil */}
        <nav
          aria-label="Navegación de Mi Club"
          className="fixed bottom-0 left-1/2 z-30 grid w-full max-w-md -translate-x-1/2 grid-cols-4 border-t border-[#DFE5E8] bg-white px-1 py-1.5 shadow-lg"
        >
          {(
            [
              { id: 'tarjeta', label: 'Mi QR', icon: QrCode },
              { id: 'promos', label: 'Promos', icon: Tag },
              { id: 'pedir', label: 'Pedir', icon: ShoppingBag },
              { id: 'mas', label: 'Más', icon: Smartphone },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold ${
                  active ? 'bg-[#EBF4F4] text-[#103D40]' : 'text-[#48606A]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
      {extrasModalProduct && (
        <ProductExtrasModal
          product={extrasModalProduct}
          basePriceCents={extrasModalProduct.basePriceCents}
          onClose={() => setExtrasModalProduct(null)}
          onConfirm={(sel) => {
            addSelectionToClubCart(sel);
            setExtrasModalProduct(null);
          }}
        />
      )}
    </div>
  );
}
