'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pencil, Tag, Trash2 } from 'lucide-react';
import {
  formatMxn,
  isPromotionActiveOnDate,
  type CatalogCategory,
  type CatalogProduct,
  type CouponInput,
  type DemoPromotion,
  type FloorState,
  type ProductRecipe,
  promotionRequiresManager,
  unitCostCents,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { CouponsCard } from './CouponsCard';
import { PromotionForm } from './PromotionForm';
import { describeScope } from '@/lib/promotion-scope';
import { formatDateMx } from '@/components/common/DateInputMx';

function describeSchedule(p: DemoPromotion): string {
  const mode = p.scheduleMode ?? 'always';
  if (mode === 'weekly') {
    const names = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const days = (p.daysOfWeek ?? []).map((d) => names[d] ?? '').filter(Boolean).join(', ');
    return `${days || 'Todos los días'}${p.repeatWeekly !== false ? ' (cada semana)' : ''}`;
  }
  if (mode === 'dates') {
    if (p.startDate && p.endDate) return `${formatDateMx(p.startDate)} – ${formatDateMx(p.endDate)}`;
    if (p.startDate) return `Desde ${formatDateMx(p.startDate)}`;
    if (p.endDate) return `Hasta ${formatDateMx(p.endDate)}`;
  }
  return 'Todos los días';
}

interface Props {
  branchId: string;
  canEdit: boolean;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function PromotionsCouponsTab({ branchId, canEdit, onNotice, onError }: Props) {
  const [floor, setFloor] = useState<FloorState | null>(null);
  const [busy, setBusy] = useState(false);
  const [storeSlug, setStoreSlug] = useState('');
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);

  const [recipes, setRecipes] = useState<readonly ProductRecipe[]>([]);
  const [editing, setEditing] = useState<DemoPromotion | null>(null);
  /** Cambia al guardar para empezar otra promoción con el formulario limpio */
  const [formKey, setFormKey] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const [flRes, cfgRes, catRes, invRes] = await Promise.all([
        apiClient.getBranchFloor(branchId),
        apiClient.getBranchConfig(branchId).catch(() => null),
        apiClient.getBranchCatalog(branchId).catch(() => null),
        // Sin permiso o plan de inventario solo falta el costo por receta
        apiClient.getBranchInventory(branchId).catch(() => null),
      ]);
      setFloor(flRes.floor);
      setRecipes(invRes?.productRecipes ?? []);
      if (cfgRes?.profile?.slug) setStoreSlug(cfgRes.profile.slug);
      if (catRes?.products) {
        setProducts(
          [...catRes.products].sort((a, b) => a.name.localeCompare(b.name, 'es')),
        );
        setCategories(catRes.categories);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron cargar promociones y cupones.');
    }
  }, [branchId, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Solo guarda promociones y cupones: el estado de las mesas no se toca */
  const saveBenefits = async (
    change: { promotions?: DemoPromotion[]; coupons?: CouponInput[] },
    msg: string,
  ) => {
    const res = await apiClient.saveBenefits(branchId, change);
    setFloor((prev) => prev && { ...prev, ...res });
    onNotice(msg);
  };
  const savePromotions = async (next: DemoPromotion[], msg: string) => {
    setBusy(true);
    try {
      await saveBenefits({ promotions: next }, msg);
      return true;
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!floor) {
    return (
      <div className="rounded-xl border border-[#DFE5E8] bg-white p-5 text-xs text-[#48606A]">
        Cargando promociones y cupones del restaurante...
      </div>
    );
  }

  const promotions = floor.promotions ?? [];
  const coupons = floor.coupons ?? [];

  const openForm = (promo: DemoPromotion | null) => {
    setEditing(promo);
    setFormKey((k) => k + 1);
  };
  const handleSavePromo = async (item: DemoPromotion) => {
    const next = editing
      ? promotions.map((p) => (p.id === editing.id ? item : p))
      : [item, ...promotions];
    if (await savePromotions(next, editing ? 'Promoción actualizada.' : 'Promoción agregada.')) {
      openForm(null);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[11px] text-emerald-950">
        <span>
          Todo lo que captures aquí se sincroniza al instante con <strong>Mesas / Caja</strong> y con la app{' '}
          <strong>Mi Club QR</strong> de este restaurante (aislado de otros negocios).
        </span>
        {storeSlug && (
          <a
            href={`/mi-club?slug=${encodeURIComponent(storeSlug)}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-emerald-400 bg-white px-2.5 py-1 font-bold text-emerald-900"
          >
            Abrir Mi Club ({storeSlug})
          </a>
        )}
      </div>

      {!canEdit && (
        <p className="rounded-xl border border-[#F5C26B] bg-[#FFFBEB] px-4 py-2.5 font-semibold text-[#8C4300]">
          Solo consulta: crear o cambiar promociones y cupones requiere permiso de descuentos.
        </p>
      )}
      <fieldset disabled={!canEdit} className="contents disabled:[&_button]:opacity-50">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* PROMOCIONES */}
        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
          <h2 className="text-sm font-bold text-[#103D40] inline-flex items-center gap-1.5">
            <Tag className="h-4 w-4 text-[#BD400D]" /> Promociones vigentes ({promotions.length})
          </h2>
          <PromotionForm
            key={formKey}
            promo={editing}
            categories={categories}
            products={products}
            costOf={(p) => unitCostCents(p, products, recipes)}
            busy={busy}
            onSave={(item) => void handleSavePromo(item)}
            onCancel={() => openForm(null)}
            onError={onError}
          />

          {promotions.length === 0 ? (
            <p className="text-[11px] text-[#48606A]">
              No hay promociones capturadas todavía para este restaurante.
            </p>
          ) : (
            <div className="space-y-2">
              {promotions.map((p) => (
                <div
                  key={p.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-[#DFE5E8] p-3"
                >
                  <div>
                    <p className="font-bold text-[#103D40]">{p.label}</p>
                    <p className="text-[11px] text-[#48606A]">{p.description}</p>
                    <p className="mt-0.5 font-mono text-[10px] font-bold text-[#BD400D]">
                      {p.gift
                        ? `Gratis: ${p.gift.name ?? products.find((x) => x.id === p.gift!.productId)?.name ?? 'producto eliminado'} por cada ${p.gift.buyQty}`
                        : p.buyQty && p.payQty
                        ? `${p.buyQty}x${p.payQty} · Lleva ${p.buyQty}, paga ${p.payQty} (el más barato gratis)`
                        : typeof p.percent === 'number'
                          ? `-${p.percent}%`
                          : typeof p.fixedCents === 'number'
                            ? `-${formatMxn(p.fixedCents)}`
                            : ''}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span
                        className={`rounded-full px-2 py-0.5 font-bold ${
                          isPromotionActiveOnDate(p)
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-[#F0F2F4] text-[#48606A]'
                        }`}
                      >
                        {isPromotionActiveOnDate(p) ? 'Vigente hoy' : 'Programada'}
                      </span>
                      <span className="text-[#48606A]">{describeSchedule(p)}</span>
                      {p.autoApply && (
                        <span className="rounded-full bg-orange-100 px-2 py-0.5 font-bold text-[#BD400D]">
                          Auto en Caja
                        </span>
                      )}
                      {promotionRequiresManager(p) && (
                        <span className="rounded-full bg-[#F0F2F4] px-2 py-0.5 font-bold text-[#103D40]">
                          Pide PIN
                        </span>
                      )}
                      {describeScope(p, categories, products) && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-900">
                          Solo: {describeScope(p, categories, products)}
                        </span>
                      )}
                    </div>
                    {!promotionRequiresManager(p) && (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={p.onlineStore === true}
                        aria-label={`${p.label} en la tienda en línea`}
                        disabled={busy}
                        onClick={() =>
                          void savePromotions(
                            promotions.map((x) =>
                              x.id === p.id ? { ...x, onlineStore: !p.onlineStore } : x,
                            ),
                            p.onlineStore
                              ? 'La promoción ya no está en la tienda en línea.'
                              : 'La tienda en línea muestra y descuenta esta promoción.',
                          )
                        }
                        className={`mt-2 min-h-[36px] rounded-lg border px-3 text-xs font-bold ${
                          p.onlineStore
                            ? 'border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
                            : 'border-[#C3CDD2] bg-white text-[#103D40]'
                        }`}
                      >
                        {p.onlineStore ? 'En la tienda en línea · Quitar' : 'Poner en la tienda en línea'}
                      </button>
                    )}
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => openForm(p)}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#DFE5E8] text-[#103D40]"
                      title="Editar promoción"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (editing?.id === p.id) openForm(null);
                        void savePromotions(
                          promotions.filter((x) => x.id !== p.id),
                          'Promoción eliminada.',
                        );
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-red-200 text-red-700"
                      title="Eliminar promoción"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <CouponsCard
          coupons={coupons}
          products={products}
          categories={categories}
          onSave={(next, msg) => saveBenefits({ coupons: next }, msg)}
        />
      </div>
      </fieldset>
    </div>
  );
}
