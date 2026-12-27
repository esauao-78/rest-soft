'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Gift,
  RefreshCw,
  Tag,
  Trash2,
  Upload,
  UserX,
  Users,
} from 'lucide-react';
import {
  CUSTOMER_GROUP_LABELS,
  formatMxn,
  sessionHasAction,
  type CatalogProduct,
  type CustomerGroup,
  type CustomerRecord,
  type LoyaltyProgramConfig,
  type LoyaltyReward,
  type PersistedOrder,
} from '@mesa-norte/contracts';
import { PointsDialog } from '@/components/crm/PointsDialog';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';
import { FormDialog } from '@/components/suite/kit';
import { BirthdayField } from '@/components/crm/BirthdayField';
import { formatBirthday } from '@/lib/coupons';
import { PromotionsCouponsTab } from '@/components/crm/PromotionsCouponsTab';

type CrmTab = 'clientes' | 'puntos' | 'promos' | 'importar';

export default function ClientesPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<CrmTab>('clientes');

  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loyaltyConfig, setLoyaltyConfig] = useState<LoyaltyProgramConfig | null>(null);
  const [products, setProducts] = useState<CatalogProduct[]>([]);

  // Configuración del programa de puntos y premios
  const [pesosPerPointInput, setPesosPerPointInput] = useState('10');
  const [newRewardName, setNewRewardName] = useState('');
  const [newRewardPoints, setNewRewardPoints] = useState('100');
  const [newRewardType, setNewRewardType] = useState<'producto_gratis' | 'descuento_fijo'>(
    'producto_gratis',
  );
  const [newRewardProductId, setNewRewardProductId] = useState('');
  const [newRewardDiscountMxn, setNewRewardDiscountMxn] = useState('50');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Nuevo / editar cliente
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custGroup, setCustGroup] = useState<CustomerGroup>('nuevo');
  const [custPrefs, setCustPrefs] = useState('');
  const [custBirthday, setCustBirthday] = useState('');
  /** Cambia al terminar de guardar para vaciar el selector de cumpleaños */
  const [formKey, setFormKey] = useState(0);
  const [canDiscount, setCanDiscount] = useState(false);
  const [custAutoDiscount, setCustAutoDiscount] = useState('0');
  const [lastOrderPreview, setLastOrderPreview] = useState<{
    customerId: string;
    order: PersistedOrder | null;
  } | null>(null);

  // Importar CSV
  const [csvText, setCsvText] = useState('');
  const [pointsFor, setPointsFor] = useState<CustomerRecord | null>(null);
  const [canDelete, setCanDelete] = useState(false);
  const [deleting, setDeleting] = useState<CustomerRecord | null>(null);

  const loadAll = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getBranchCrm(targetBranchId);
    setCustomers(res.customers);
    setLoyaltyConfig(res.loyaltyConfig);
    setPesosPerPointInput(String(res.loyaltyConfig.pesosPerPoint));
    setProducts(res.products);
    setNewRewardProductId((prev) => prev || res.products[0]?.id || '');
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        setCanDiscount(sessionHasAction(me.session, 'descuentos.aplicar'));
        setCanDelete(me.session.role === 'owner' || me.session.role === 'manager');
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) {
          setError('No tienes sucursales asignadas.');
          setLoading(false);
          return;
        }
        setBranchId(branch.id);
        setBranchLabel(`${me.session.organization.name} · ${branch.name}`);
        await loadAll(branch.id);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Inicia sesión para gestionar clientes.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const clearCustomerForm = () => {
    setEditingCustomerId(null);
    setCustName('');
    setCustPhone('');
    setCustEmail('');
    setCustPrefs('');
    setCustBirthday('');
    setFormKey((k) => k + 1);
    setCustAutoDiscount('0');
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const autoDisc = Math.max(0, Math.min(100, Number.parseFloat(custAutoDiscount) || 0));
      await apiClient.upsertCustomer(branchId, {
        id: editingCustomerId ?? undefined,
        name: custName.trim(),
        phone: custPhone.trim(),
        email: custEmail.trim(),
        group: custGroup,
        preferences: custPrefs.trim(),
        birthday: custBirthday || null,
        ...(canDiscount ? { autoDiscountPercent: autoDisc } : {}),
        consentEmail: Boolean(custEmail.trim()),
        consentWhatsapp: Boolean(custPhone.trim()),
      });
      clearCustomerForm();
      await loadAll(branchId);
      setNotice(
        editingCustomerId
          ? 'Cliente actualizado en el directorio.'
          : 'Cliente guardado en el directorio.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cliente.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadLastOrder = async (c: CustomerRecord) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.getCustomerLastOrder(branchId, c.id);
      setLastOrderPreview({ customerId: c.id, order: res.order });
      if (!res.order) {
        setNotice(`${c.name} aún no tiene pedidos registrados en esta sucursal.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo consultar el último pedido.');
    } finally {
      setBusy(false);
    }
  };

  const handleRepeatOrder = async (c: CustomerRecord, order: PersistedOrder) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const activeItems = order.items.filter((i) => i.elaborationStatus !== 'cancelado');
      if (activeItems.length === 0) {
        setError('El último pedido no tiene productos activos para repetir.');
        return;
      }
      const res = await apiClient.createOrder(branchId, {
        channel: order.channel === 'mesa' ? 'mostrador' : order.channel,
        customer: {
          name: c.name,
          phone: c.phone || undefined,
        },
        tag: 'Pedido repetido',
        items: activeItems.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          note: i.note || undefined,
        })),
        sendRound: true,
      });
      setNotice(
        `¡Pedido ${res.order.folio} creado repitiendo los ${activeItems.length} producto(s) de ${c.name}!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo repetir el pedido.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleUnsubscribe = async (c: CustomerRecord) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.upsertCustomer(branchId, {
        id: c.id,
        name: c.name,
        unsubscribed: !c.unsubscribed,
      });
      await loadAll(branchId);
      setNotice(
        !c.unsubscribed
          ? `${c.name} dado de baja: queda excluido de todas las campañas.`
          : `${c.name} reactivado.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar consentimiento.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.importCustomersCsv(branchId, csvText);
      await loadAll(branchId);
      setNotice(`${res.importedCount} cliente(s) importado(s) al directorio.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo importar CSV.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePointsRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !loyaltyConfig) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.updateLoyaltyConfig(branchId, {
        enabled: loyaltyConfig.enabled,
        pesosPerPoint: Math.max(1, Number.parseInt(pesosPerPointInput, 10) || 10),
        rewards: loyaltyConfig.rewards,
      });
      await loadAll(branchId);
      setNotice('Regla de acumulación de puntos guardada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la regla.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId || !loyaltyConfig) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const prod = products.find((p) => p.id === newRewardProductId);
      const reward: LoyaltyReward = {
        id: `rew-${Date.now().toString(36)}`,
        name:
          newRewardName.trim() ||
          (newRewardType === 'producto_gratis'
            ? `1 ${prod?.name ?? 'Producto'} gratis`
            : `$${newRewardDiscountMxn} MXN de descuento`),
        pointsCost: Math.max(1, Number.parseInt(newRewardPoints, 10) || 100),
        rewardType: newRewardType,
        productId: newRewardType === 'producto_gratis' ? newRewardProductId : null,
        discountCents:
          newRewardType === 'descuento_fijo'
            ? Math.round((Number.parseFloat(newRewardDiscountMxn) || 0) * 100)
            : 0,
        active: true,
      };
      await apiClient.updateLoyaltyConfig(branchId, {
        rewards: [...loyaltyConfig.rewards, reward],
      });
      setNewRewardName('');
      await loadAll(branchId);
      setNotice(`Premio «${reward.name}» (${reward.pointsCost} pts) agregado.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar el premio.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteReward = async (rewardId: string) => {
    if (!branchId || !loyaltyConfig) return;
    setError(null);
    setBusy(true);
    try {
      await apiClient.updateLoyaltyConfig(branchId, {
        rewards: loyaltyConfig.rewards.filter((r) => r.id !== rewardId),
      });
      await loadAll(branchId);
      setNotice('Premio eliminado del catálogo de puntos.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar.');
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemReward = async (customer: CustomerRecord, reward: LoyaltyReward) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.redeemLoyaltyReward(branchId, {
        customerId: customer.id,
        rewardId: reward.id,
      });
      await loadAll(branchId);
      setNotice(
        `¡Premio «${res.reward.name}» canjeado por ${res.customer.name}! Cupón: ${res.couponCode} · Saldo restante: ${res.customer.pointsBalance} pts.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo canjear el premio.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Mesas</span>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold">
              Clientes y fidelización
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/operacion/pedidos?canal=reservas"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-1.5 text-xs font-bold text-white"
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reservas</span>
          </Link>
          {branchId && (
            <button
              type="button"
              onClick={() => void loadAll(branchId)}
              className="inline-flex min-h-[40px] items-center rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3.5 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3.5 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        <div
          role="tablist"
          aria-label="Secciones de clientes"
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'clientes'}
            onClick={() => setActiveTab('clientes')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'clientes'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Directorio, Puntos y Campañas ({customers.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'puntos'}
            onClick={() => setActiveTab('puntos')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'puntos'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Gift className="h-4 w-4" aria-hidden="true" />
            <span>Configurar Puntos y Premios ({loyaltyConfig?.rewards.length ?? 0})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'promos'}
            onClick={() => setActiveTab('promos')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'promos'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Tag className="h-4 w-4" aria-hidden="true" />
            <span>Promos y Cupones (Mi Club)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'importar'}
            onClick={() => setActiveTab('importar')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'importar'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Importar CSV</span>
          </button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando directorio…
          </div>
        ) : activeTab === 'clientes' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="space-y-2.5 lg:col-span-7">
              {customers.map((c) => (
                <div
                  key={c.id}
                  className={`space-y-2 rounded-xl border p-4 text-xs ${
                    c.unsubscribed
                      ? 'border-[#F5B5B5] bg-[#FFF2F2]/50'
                      : 'border-[#DFE5E8] bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <strong className="text-sm text-[#162A32]">{c.name}</strong>{' '}
                      <span className="rounded bg-[#EAF2FF] px-2 py-0.5 text-[10px] font-bold text-[#134B9A]">
                        {CUSTOMER_GROUP_LABELS[c.group]}
                      </span>
                      {(c.autoDiscountPercent ?? 0) > 0 && (
                        <span className="ml-1 rounded bg-[#E6F6EC] px-2 py-0.5 text-[10px] font-bold text-[#0F6E3A]">
                          Desc. auto {c.autoDiscountPercent}%
                        </span>
                      )}
                      {c.unsubscribed && (
                        <span className="ml-1 rounded bg-[#9B1C1C] px-2 py-0.5 text-[10px] font-bold text-white">
                          Baja de campañas
                        </span>
                      )}
                      <div className="mt-1 text-[#48606A]">
                        {c.phone || 'Sin tel.'} · {c.email || 'Sin correo'} · Visitas:{' '}
                        {c.visitsCount}
                      </div>
                      {c.birthday && (
                        <div className="mt-0.5 text-[#48606A]">
                          Cumpleaños: {formatBirthday(c.birthday)}
                        </div>
                      )}
                      {c.preferences && (
                        <div className="mt-0.5 text-[11px] text-[#48606A]">
                          Preferencias: {c.preferences}
                        </div>
                      )}
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-sm font-extrabold text-[#103D40]">
                        {c.pointsBalance} pts
                      </div>
                      <div className="text-[11px] text-[#48606A]">
                        Crédito: {formatMxn(c.creditLimitCents)}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPointsFor(c)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#103D40] px-2.5 text-[11px] font-bold text-white"
                    >
                      <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ajustar puntos</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditingCustomerId(c.id);
                        setCustName(c.name);
                        setCustPhone(c.phone ?? '');
                        setCustEmail(c.email ?? '');
                        setCustGroup(c.group);
                        setCustPrefs(c.preferences ?? '');
                        setCustBirthday(c.birthday ?? '');
                        setFormKey((k) => k + 1);
                        setCustAutoDiscount(String(c.autoDiscountPercent ?? 0));
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-[11px] font-bold text-[#162A32]"
                    >
                      Editar / Desc. auto
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLoadLastOrder(c)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#103D40]/30 bg-[#EBF4F4] px-2.5 text-[11px] font-bold text-[#103D40]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ver / Repetir último pedido</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleUnsubscribe(c)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#F5B5B5] bg-white px-2.5 text-[11px] font-bold text-[#9B1C1C]"
                    >
                      <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{c.unsubscribed ? 'Reactivar campañas' : 'Dar de baja campañas'}</span>
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setDeleting(c)}
                        aria-label={`Eliminar a ${c.name}`}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#9B1C1C] px-2.5 text-[11px] font-bold text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Eliminar</span>
                      </button>
                    )}
                  </div>

                  {lastOrderPreview?.customerId === c.id && (
                    <div className="rounded-lg border border-[#103D40]/20 bg-[#F6FAF9] p-2.5 text-[11px]">
                      {lastOrderPreview.order ? (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <strong className="text-[#103D40]">
                              Último pedido: {lastOrderPreview.order.folio} (
                              {lastOrderPreview.order.channel})
                            </strong>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRepeatOrder(c, lastOrderPreview.order!)}
                              className="inline-flex h-7 items-center gap-1 rounded-md bg-[#BD400D] px-2.5 text-[11px] font-bold text-white"
                            >
                              Repetir pedido ahora
                            </button>
                          </div>
                          <ul className="space-y-0.5 text-[#48606A]">
                            {lastOrderPreview.order.items
                              .filter((i) => i.elaborationStatus !== 'cancelado')
                              .map((item) => (
                                <li key={item.id}>
                                  {item.quantity}x {item.name} ·{' '}
                                  {formatMxn(item.unitPriceCents * item.quantity)}
                                </li>
                              ))}
                          </ul>
                        </div>
                      ) : (
                        <div className="text-[#48606A]">
                          Sin pedidos previos registrados para este cliente.
                        </div>
                      )}
                    </div>
                  )}

                  {loyaltyConfig &&
                    loyaltyConfig.rewards.some((r) => r.active && c.pointsBalance >= r.pointsCost) && (
                      <div className="flex flex-wrap gap-1.5 border-t border-[#DFE5E8] pt-2">
                        {loyaltyConfig.rewards
                          .filter((r) => r.active && c.pointsBalance >= r.pointsCost)
                          .map((rew) => (
                            <button
                              key={rew.id}
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRedeemReward(c, rew)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#BD400D] px-2.5 text-[11px] font-bold text-white"
                            >
                              <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                Canjear: {rew.name} ({rew.pointsCost} pts)
                              </span>
                            </button>
                          ))}
                      </div>
                    )}
                </div>
              ))}
            </section>

            <section className="lg:col-span-5">
              <form
                onSubmit={(e) => void handleSaveCustomer(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-[#162A32]">
                    {editingCustomerId ? 'Editar cliente' : 'Nuevo cliente'}
                  </h2>
                  {editingCustomerId && (
                    <button
                      type="button"
                      onClick={clearCustomerForm}
                      className="text-[11px] font-bold text-[#BD400D]"
                    >
                      Cancelar edición
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="Nombre completo *"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                    placeholder="Teléfono / WhatsApp"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                  />
                  <input
                    type="email"
                    value={custEmail}
                    onChange={(e) => setCustEmail(e.target.value)}
                    placeholder="Correo"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                  />
                </div>
                <select
                  value={custGroup}
                  onChange={(e) => setCustGroup(e.target.value as CustomerGroup)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-bold"
                >
                  {(Object.keys(CUSTOMER_GROUP_LABELS) as CustomerGroup[]).map((g) => (
                    <option key={g} value={g}>
                      Grupo: {CUSTOMER_GROUP_LABELS[g]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={custPrefs}
                  onChange={(e) => setCustPrefs(e.target.value)}
                  placeholder="Preferencias / alergias..."
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                <BirthdayField key={formKey} value={custBirthday} onChange={setCustBirthday} />
                <label className="block space-y-1">
                  <span className="text-[11px] font-bold text-[#48606A]">
                    Descuento automático en caja (%)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="1"
                    disabled={!canDiscount}
                    title={canDiscount ? undefined : 'Requiere permiso de descuentos'}
                    value={custAutoDiscount}
                    onChange={(e) => setCustAutoDiscount(e.target.value)}
                    placeholder="Ej. 10 (0 = sin descuento automático)"
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#BD400D] text-xs font-bold text-white"
                >
                  {editingCustomerId ? 'Guardar cambios' : 'Guardar cliente'}
                </button>
              </form>
            </section>
          </div>
        ) : activeTab === 'promos' && branchId ? (
          <PromotionsCouponsTab
            branchId={branchId}
            canEdit={canDiscount}
            onNotice={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
          />
        ) : activeTab === 'puntos' && loyaltyConfig ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Regla de acumulación */}
            <section className="space-y-4 lg:col-span-5">
              <form
                onSubmit={(e) => void handleSavePointsRule(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
              >
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Regla de acumulación de puntos
                </h2>
                <p className="text-xs text-[#48606A]">
                  Al cobrar una cuenta en <strong>Caja (/operacion/caja)</strong>, selecciona al
                  cliente y el sistema le sumará puntos automáticamente según esta regla.
                </p>
                <label className="block text-xs font-bold text-[#48606A]">
                  ¿Cada cuántos pesos MXN de consumo gana 1 punto?
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold">$</span>
                  <input
                    type="number"
                    min={1}
                    value={pesosPerPointInput}
                    onChange={(e) => setPesosPerPointInput(e.target.value)}
                    className="h-10 w-28 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-sm font-bold"
                  />
                  <span className="text-xs text-[#48606A]">MXN = 1 punto</span>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#103D40] text-xs font-bold text-white"
                >
                  Guardar regla de puntos
                </button>
              </form>

              <form
                onSubmit={(e) => void handleAddReward(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
              >
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Crear nuevo premio canjeable
                </h2>
                <select
                  value={newRewardType}
                  onChange={(e) =>
                    setNewRewardType(e.target.value as 'producto_gratis' | 'descuento_fijo')
                  }
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  <option value="producto_gratis">Producto gratis </option>
                  <option value="descuento_fijo">Descuento en pesos ($ MXN)</option>
                </select>
                {newRewardType === 'producto_gratis' ? (
                  <select
                    required
                    aria-label="Producto gratis"
                    value={newRewardProductId}
                    onChange={(e) => setNewRewardProductId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold"
                  >
                    <option value="">Elige el producto</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatMxn(p.basePriceCents)})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="number"
                    min={1}
                    value={newRewardDiscountMxn}
                    onChange={(e) => setNewRewardDiscountMxn(e.target.value)}
                    placeholder="Monto de descuento ($ MXN)"
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs font-bold"
                  />
                )}
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    required
                    value={newRewardPoints}
                    onChange={(e) => setNewRewardPoints(e.target.value)}
                    placeholder="Puntos requeridos (ej. 100)"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 font-mono text-xs font-bold"
                  />
                  <input
                    type="text"
                    value={newRewardName}
                    onChange={(e) => setNewRewardName(e.target.value)}
                    placeholder="Nombre del premio (opcional)"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 w-full rounded-xl bg-[#BD400D] text-xs font-bold text-white"
                >
                  + Agregar premio
                </button>
              </form>
            </section>

            {/* Catálogo de premios activos */}
            <section className="space-y-2.5 lg:col-span-7">
              <div className="rounded-xl border border-[#DFE5E8] bg-white p-5">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Catálogo de premios por puntos ({loyaltyConfig.rewards.length})
                </h2>
                <p className="mt-0.5 text-xs text-[#48606A]">
                  Cuando un cliente alcanza estos puntos, aparece el botón directo «Canjear» en su
                  ficha del Directorio.
                </p>
                <div className="mt-3 space-y-2">
                  {loyaltyConfig.rewards.map((rew) => (
                    <div
                      key={rew.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                    >
                      <div>
                        <strong className="text-sm text-[#162A32]">{rew.name}</strong>
                        <div className="text-[11px] text-[#48606A]">
                          Tipo:{' '}
                          {rew.rewardType === 'producto_gratis'
                            ? 'Producto gratis'
                            : `Descuento fijo ${formatMxn(rew.discountCents)}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-[#103D40] px-3 py-1 font-mono text-xs font-extrabold text-white">
                          {rew.pointsCost} pts
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteReward(rew.id)}
                          className="rounded-lg border border-[#F5B5B5] bg-white px-2.5 py-1 text-[11px] font-bold text-[#9B1C1C]"
                        >
                          Quitar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleImportCsv(e)}
            className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5"
          >
            <h2 className="text-sm font-extrabold text-[#162A32]">
              Importar clientes por CSV (nombre,telefono,correo,grupo)
            </h2>
            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 font-mono text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-10 rounded-xl bg-[#103D40] px-5 text-xs font-bold text-white"
            >
              Importar al directorio
            </button>
          </form>
        )}
      </main>
      {pointsFor && branchId && (
        <PointsDialog
          customer={pointsFor}
          branchId={branchId}
          onClose={() => setPointsFor(null)}
          onSaved={async (text) => {
            setPointsFor(null);
            setNotice(text);
            await loadAll(branchId);
          }}
        />
      )}
      {deleting && branchId && (
        <FormDialog
          title={`¿Eliminar a ${deleting.name}?`}
          submitLabel="Eliminar cliente"
          danger
          onSubmit={async () => {
            setError(null);
            setNotice(null);
            await apiClient.deleteCustomer(branchId, deleting.id);
            if (editingCustomerId === deleting.id) clearCustomerForm();
            await loadAll(branchId);
            setNotice(`${deleting.name} se eliminó del directorio.`);
          }}
          onClose={() => setDeleting(null)}
        >
          <p className="text-sm">
            Se borran sus datos, cupones y{' '}
            {deleting.pointsBalance > 0 ? `sus ${deleting.pointsBalance} puntos` : 'puntos'}. No se
            puede deshacer.
          </p>
          <p className="text-sm text-[#48606A]">
            Sus ventas se conservan y, si debe algo, sigue en Finanzas, en cuentas por cobrar.
          </p>
        </FormDialog>
      )}
    </div>
  );
}
