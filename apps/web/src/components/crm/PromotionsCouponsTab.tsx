'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pencil, Tag, Trash2 } from 'lucide-react';
import {
  formatMxn,
  isPromotionActiveOnDate,
  type DemoCoupon,
  type DemoPromotion,
  type FloorState,
  type PromotionScheduleMode,
  promotionRequiresManager,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { DateInputMx, formatDateMx } from '@/components/common/DateInputMx';

const WEEKDAY_LABELS = [
  { day: 1, short: 'L' },
  { day: 2, short: 'M' },
  { day: 3, short: 'X' },
  { day: 4, short: 'J' },
  { day: 5, short: 'V' },
  { day: 6, short: 'S' },
  { day: 0, short: 'D' },
] as const;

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
  const [catalogSubcategories, setCatalogSubcategories] = useState<string[]>([]);

  // Promoción
  const [editingPromoId, setEditingPromoId] = useState<string | null>(null);
  const [promoLabel, setPromoLabel] = useState('');
  const [promoDesc, setPromoDesc] = useState('');
  const [promoMode, setPromoMode] = useState<'percent' | 'fixed' | '2x1' | '3x2' | 'nxm'>('percent');
  const [promoValue, setPromoValue] = useState('15');
  const [promoBuyQty, setPromoBuyQty] = useState('3');
  const [promoPayQty, setPromoPayQty] = useState('2');
  const [promoScheduleMode, setPromoScheduleMode] = useState<PromotionScheduleMode>('always');
  const [promoDaysOfWeek, setPromoDaysOfWeek] = useState<number[]>([3]);
  const [promoRepeatWeekly, setPromoRepeatWeekly] = useState(true);
  const [promoStartDate, setPromoStartDate] = useState('');
  const [promoEndDate, setPromoEndDate] = useState('');
  const [promoAutoApply, setPromoAutoApply] = useState(true);
  const [promoRequiresManager, setPromoRequiresManager] = useState(false);
  const [promoSubcategories, setPromoSubcategories] = useState('');

  // Cupón
  const [editingCouponCode, setEditingCouponCode] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponLabel, setCouponLabel] = useState('');
  const [couponDesc, setCouponDesc] = useState('');
  const [couponMode, setCouponMode] = useState<'percent' | 'fixed'>('percent');
  const [couponValue, setCouponValue] = useState('10');

  const refresh = useCallback(async () => {
    try {
      const [flRes, cfgRes, catRes] = await Promise.all([
        apiClient.getBranchFloor(branchId),
        apiClient.getBranchConfig(branchId).catch(() => null),
        apiClient.getBranchCatalog(branchId).catch(() => null),
      ]);
      setFloor(flRes.floor);
      if (cfgRes?.profile?.slug) setStoreSlug(cfgRes.profile.slug);
      if (catRes?.products) {
        const uniq = new Map<string, string>();
        for (const p of catRes.products) {
          const clean = (p.subcategory ?? '').trim();
          if (!clean) continue;
          const key = clean.toLowerCase();
          if (!uniq.has(key)) uniq.set(key, clean);
        }
        setCatalogSubcategories(
          Array.from(uniq.values()).sort((a, b) => a.localeCompare(b, 'es')),
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron cargar promociones y cupones.');
    }
  }, [branchId, onError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveFloorLists = async (
    nextPromos: DemoPromotion[],
    nextCoupons: DemoCoupon[],
    msg: string,
  ) => {
    if (!floor) return;
    setBusy(true);
    try {
      const updated: FloorState = {
        ...floor,
        promotions: nextPromos,
        coupons: nextCoupons,
      };
      const res = await apiClient.saveBranchFloor(branchId, updated);
      setFloor(res.floor);
      onNotice(msg);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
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

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoLabel.trim()) {
      onError('Captura el nombre de la promoción.');
      return;
    }

    let item: DemoPromotion;
    if (promoMode === '2x1' || promoMode === '3x2' || promoMode === 'nxm') {
      const buyQty =
        promoMode === '2x1'
          ? 2
          : promoMode === '3x2'
            ? 3
            : Math.max(2, Math.floor(Number.parseInt(promoBuyQty, 10) || 3));
      const payQty =
        promoMode === '2x1'
          ? 1
          : promoMode === '3x2'
            ? 2
            : Math.min(buyQty - 1, Math.max(1, Math.floor(Number.parseInt(promoPayQty, 10) || 2)));
      item = {
        id: editingPromoId ?? `promo-${Date.now().toString(36)}`,
        label: promoLabel.trim(),
        description:
          promoDesc.trim() ||
          `Lleva ${buyQty} y paga ${payQty} (el más barato gratis en cada grupo).`,
        buyQty,
        payQty,
        scheduleMode: promoScheduleMode,
        daysOfWeek: promoScheduleMode === 'weekly' ? promoDaysOfWeek : undefined,
        repeatWeekly: promoScheduleMode === 'weekly' ? promoRepeatWeekly : undefined,
        startDate: promoStartDate || undefined,
        endDate: promoEndDate || undefined,
        autoApply: promoAutoApply && !promoRequiresManager,
        requiresManager: promoRequiresManager,
        applicableSubcategories: promoSubcategories
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
    } else {
      const num = Number.parseFloat(promoValue) || 0;
      if (num <= 0) {
        onError('Captura un valor mayor a 0.');
        return;
      }
      item = {
        id: editingPromoId ?? `promo-${Date.now().toString(36)}`,
        label: promoLabel.trim(),
        description:
          promoDesc.trim() ||
          (promoMode === 'percent' ? `${num}% de descuento.` : `$${num.toFixed(2)} MXN de descuento.`),
        ...(promoMode === 'percent'
          ? { percent: Math.min(100, Math.round(num)) }
          : { fixedCents: Math.round(num * 100) }),
        scheduleMode: promoScheduleMode,
        daysOfWeek: promoScheduleMode === 'weekly' ? promoDaysOfWeek : undefined,
        repeatWeekly: promoScheduleMode === 'weekly' ? promoRepeatWeekly : undefined,
        startDate: promoStartDate || undefined,
        endDate: promoEndDate || undefined,
        autoApply: promoAutoApply && !promoRequiresManager,
        requiresManager: promoRequiresManager,
        applicableSubcategories: promoSubcategories
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
    }
    const next = editingPromoId
      ? promotions.map((p) => (p.id === editingPromoId ? item : p))
      : [item, ...promotions];
    await saveFloorLists(next, coupons, editingPromoId ? 'Promoción actualizada.' : 'Promoción agregada y publicada en Caja y Mi Club.');
    setEditingPromoId(null);
    setPromoLabel('');
    setPromoDesc('');
    setPromoValue('15');
    setPromoScheduleMode('always');
    setPromoStartDate('');
    setPromoEndDate('');
    setPromoSubcategories('');
    setPromoRequiresManager(false);
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponCode.trim().toUpperCase();
    const num = Number.parseFloat(couponValue) || 0;
    if (!code || num <= 0) {
      onError('Captura el código del cupón y un valor mayor a 0.');
      return;
    }
    const item: DemoCoupon = {
      code,
      label:
        couponLabel.trim() ||
        `Cupón ${code} (${couponMode === 'percent' ? `${num}%` : `-$${num}`})`,
      description: couponDesc.trim() || (couponMode === 'percent' ? `${num}% de descuento.` : `$${num.toFixed(2)} MXN directo.`),
      ...(couponMode === 'percent'
        ? { percent: Math.min(100, Math.round(num)) }
        : { fixedCents: Math.round(num * 100) }),
    };
    const next = editingCouponCode
      ? coupons.map((c) => (c.code === editingCouponCode ? item : c))
      : [item, ...coupons.filter((c) => c.code !== code)];
    await saveFloorLists(promotions, next, editingCouponCode ? 'Cupón actualizado.' : 'Cupón creado y publicado en Mi Club.');
    setEditingCouponCode(null);
    setCouponCode('');
    setCouponLabel('');
    setCouponDesc('');
    setCouponValue('10');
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
          <form onSubmit={handleSavePromo} className="space-y-2 rounded-lg bg-[#F6F7F9] p-3">
            <input
              value={promoLabel}
              onChange={(e) => setPromoLabel(e.target.value)}
              placeholder="Ej. Martes 2x1 o Hora Feliz (-15%)"
              className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5"
              required
            />
            <input
              value={promoDesc}
              onChange={(e) => setPromoDesc(e.target.value)}
              placeholder="Descripción corta (ej. Válido de 4 a 7 pm)"
              className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={promoMode}
                onChange={(e) =>
                  setPromoMode(e.target.value as 'percent' | 'fixed' | '2x1' | '3x2' | 'nxm')
                }
                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
              >
                <option value="percent">Porcentaje (%)</option>
                <option value="fixed">Monto fijo ($ MXN)</option>
                <option value="2x1">2x1 (Lleva 2, paga 1)</option>
                <option value="3x2">3x2 (Lleva 3, paga 2)</option>
                <option value="nxm">Personalizado (N x M)</option>
              </select>
              {promoMode === 'percent' || promoMode === 'fixed' ? (
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={promoValue}
                  onChange={(e) => setPromoValue(e.target.value)}
                  className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5"
                />
              ) : promoMode === 'nxm' ? (
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    min="2"
                    value={promoBuyQty}
                    onChange={(e) => setPromoBuyQty(e.target.value)}
                    placeholder="Lleva"
                    title="Cantidad que lleva"
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
                  />
                  <input
                    type="number"
                    min="1"
                    value={promoPayQty}
                    onChange={(e) => setPromoPayQty(e.target.value)}
                    placeholder="Paga"
                    title="Cantidad que paga"
                    className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
                  />
                </div>
              ) : (
                <div className="flex h-9 items-center justify-center rounded-lg border border-dashed border-[#BD400D]/40 bg-orange-50 px-2 font-mono text-[11px] font-bold text-[#BD400D]">
                  {promoMode === '2x1'
                    ? '2x1 · El más barato gratis'
                    : '3x2 · El más barato gratis'}
                </div>
              )}
            </div>
            {/* Programación: siempre, días de la semana recurrentes o fechas de calendario */}
            <div className="space-y-2 rounded-lg border border-[#DFE5E8] bg-white p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#103D40]">¿Cuándo aplica?</span>
                <select
                  value={promoScheduleMode}
                  onChange={(e) => setPromoScheduleMode(e.target.value as PromotionScheduleMode)}
                  className="h-8 rounded-md border border-[#DFE5E8] bg-white px-2 text-[11px]"
                >
                  <option value="always">Todos los días</option>
                  <option value="weekly">Días de la semana (recurrente)</option>
                  <option value="dates">Fecha específica / rango</option>
                </select>
              </div>

              {promoScheduleMode === 'weekly' && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap gap-1">
                    {WEEKDAY_LABELS.map((w) => {
                      const active = promoDaysOfWeek.includes(w.day);
                      return (
                        <button
                          key={w.day}
                          type="button"
                          onClick={() =>
                            setPromoDaysOfWeek((prev) =>
                              prev.includes(w.day)
                                ? prev.filter((d) => d !== w.day)
                                : [...prev, w.day],
                            )
                          }
                          className={`h-8 w-8 rounded-lg text-[11px] font-bold ${
                            active
                              ? 'bg-[#103D40] text-white'
                              : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A]'
                          }`}
                        >
                          {w.short}
                        </button>
                      );
                    })}
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#48606A]">
                    <input
                      type="checkbox"
                      checked={promoRepeatWeekly}
                      onChange={(e) => setPromoRepeatWeekly(e.target.checked)}
                    />
                    Repetir todas las semanas
                  </label>
                </div>
              )}

              {promoScheduleMode === 'dates' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className="mb-0.5 text-[10px] text-[#48606A]">Desde (calendario)</p>
                    <DateInputMx value={promoStartDate} onChange={setPromoStartDate} />
                  </div>
                  <div>
                    <p className="mb-0.5 text-[10px] text-[#48606A]">Hasta (calendario)</p>
                    <DateInputMx value={promoEndDate} onChange={setPromoEndDate} />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-[#103D40]">
                    Subcategorías participantes
                  </span>
                  {promoSubcategories.trim() && (
                    <button
                      type="button"
                      onClick={() => setPromoSubcategories('')}
                      className="text-[10px] font-bold text-[#BD400D] hover:underline"
                    >
                      Todas (limpiar)
                    </button>
                  )}
                </div>
                {catalogSubcategories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {catalogSubcategories.map((sub) => {
                      const currentList = promoSubcategories
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean);
                      const isSelected = currentList.some(
                        (s) => s.toLowerCase() === sub.toLowerCase(),
                      );
                      return (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => {
                            const next = isSelected
                              ? currentList.filter(
                                  (s) => s.toLowerCase() !== sub.toLowerCase(),
                                )
                              : [...currentList, sub];
                            setPromoSubcategories(next.join(', '));
                          }}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                            isSelected
                              ? 'bg-[#103D40] text-white'
                              : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A] hover:border-[#103D40]/40'
                          }`}
                        >
                          {sub}
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  value={promoSubcategories}
                  onChange={(e) => setPromoSubcategories(e.target.value)}
                  placeholder="Subcategorías (ej. Naturales, Empanizados) · vacío = todas"
                  className="h-8 w-full rounded-md border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-[11px]"
                />
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 pt-1 text-[11px] font-semibold text-[#103D40]">
                <input
                  type="checkbox"
                  checked={promoAutoApply && !promoRequiresManager}
                  disabled={promoRequiresManager}
                  onChange={(e) => setPromoAutoApply(e.target.checked)}
                />
                Aplicar automáticamente en Caja cuando esté vigente
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 pt-1 text-[11px] font-semibold text-[#103D40]">
                <input
                  type="checkbox"
                  checked={promoRequiresManager}
                  onChange={(e) => setPromoRequiresManager(e.target.checked)}
                />
                Pedir PIN de gerente en Caja (cortesías)
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="h-9 flex-1 rounded-lg bg-[#BD400D] px-3 font-bold text-white"
              >
                {editingPromoId ? 'Guardar cambios' : '+ Agregar promoción'}
              </button>
              {editingPromoId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPromoId(null);
                    setPromoLabel('');
                    setPromoDesc('');
                    setPromoRequiresManager(false);
                  }}
                  className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-3 font-semibold"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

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
                      {p.buyQty && p.payQty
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
                      {p.applicableSubcategories && p.applicableSubcategories.length > 0 && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-900">
                          Solo: {p.applicableSubcategories.join(', ')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPromoId(p.id);
                        setPromoLabel(p.label);
                        setPromoDesc(p.description);
                        if (p.buyQty === 2 && p.payQty === 1) {
                          setPromoMode('2x1');
                        } else if (p.buyQty === 3 && p.payQty === 2) {
                          setPromoMode('3x2');
                        } else if (p.buyQty && p.payQty) {
                          setPromoMode('nxm');
                          setPromoBuyQty(String(p.buyQty));
                          setPromoPayQty(String(p.payQty));
                        } else if (typeof p.percent === 'number') {
                          setPromoMode('percent');
                          setPromoValue(String(p.percent));
                        } else if (typeof p.fixedCents === 'number') {
                          setPromoMode('fixed');
                          setPromoValue(String(p.fixedCents / 100));
                        }
                        setPromoScheduleMode(p.scheduleMode ?? 'always');
                        setPromoDaysOfWeek(p.daysOfWeek ?? [3]);
                        setPromoRepeatWeekly(p.repeatWeekly ?? true);
                        setPromoStartDate(p.startDate ?? '');
                        setPromoEndDate(p.endDate ?? '');
                        setPromoAutoApply(p.autoApply ?? true);
                        setPromoRequiresManager(promotionRequiresManager(p));
                        setPromoSubcategories((p.applicableSubcategories ?? []).join(', '));
                      }}
                      className="rounded border border-[#DFE5E8] p-1.5 text-[#103D40]"
                      title="Editar promoción"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void saveFloorLists(
                          promotions.filter((x) => x.id !== p.id),
                          coupons,
                          'Promoción eliminada.',
                        )
                      }
                      className="rounded border border-red-200 p-1.5 text-red-700"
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

        {/* CUPONES */}
        <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
          <h2 className="text-sm font-bold text-[#103D40]">
            Cupones con código ({coupons.length})
          </h2>
          <form onSubmit={handleSaveCoupon} className="space-y-2 rounded-lg bg-[#F6F7F9] p-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="Código (ej. SUSHI15)"
                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono uppercase"
                required
              />
              <input
                value={couponLabel}
                onChange={(e) => setCouponLabel(e.target.value)}
                placeholder="Título (opcional)"
                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5"
              />
            </div>
            <input
              value={couponDesc}
              onChange={(e) => setCouponDesc(e.target.value)}
              placeholder="Descripción (ej. Exclusivo socios Mi Club)"
              className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={couponMode}
                onChange={(e) => setCouponMode(e.target.value as 'percent' | 'fixed')}
                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2"
              >
                <option value="percent">Porcentaje (%)</option>
                <option value="fixed">Monto fijo ($ MXN)</option>
              </select>
              <input
                type="number"
                step="0.01"
                min="1"
                value={couponValue}
                onChange={(e) => setCouponValue(e.target.value)}
                className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-2.5"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="h-9 flex-1 rounded-lg bg-[#103D40] px-3 font-bold text-white"
              >
                {editingCouponCode ? 'Guardar cambios' : '+ Agregar cupón'}
              </button>
              {editingCouponCode && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCouponCode(null);
                    setCouponCode('');
                    setCouponLabel('');
                    setCouponDesc('');
                  }}
                  className="h-9 rounded-lg border border-[#DFE5E8] bg-white px-3 font-semibold"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          {coupons.length === 0 ? (
            <p className="text-[11px] text-[#48606A]">
              No hay cupones capturados todavía para este restaurante.
            </p>
          ) : (
            <div className="space-y-2">
              {coupons.map((c) => (
                <div
                  key={c.code}
                  className="flex items-start justify-between gap-2 rounded-lg border border-[#DFE5E8] p-3"
                >
                  <div>
                    <p className="font-mono font-bold text-[#103D40]">{c.code}</p>
                    <p className="text-[11px] font-semibold">{c.label}</p>
                    <p className="text-[11px] text-[#48606A]">{c.description}</p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCouponCode(c.code);
                        setCouponCode(c.code);
                        setCouponLabel(c.label);
                        setCouponDesc(c.description);
                        if (typeof c.percent === 'number') {
                          setCouponMode('percent');
                          setCouponValue(String(c.percent));
                        } else if (typeof c.fixedCents === 'number') {
                          setCouponMode('fixed');
                          setCouponValue(String(c.fixedCents / 100));
                        }
                      }}
                      className="rounded border border-[#DFE5E8] p-1.5 text-[#103D40]"
                      title="Editar cupón"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void saveFloorLists(
                          promotions,
                          coupons.filter((x) => x.code !== c.code),
                          'Cupón eliminado.',
                        )
                      }
                      className="rounded border border-red-200 p-1.5 text-red-700"
                      title="Eliminar cupón"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      </fieldset>
    </div>
  );
}
