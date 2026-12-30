'use client';

import { useMemo, useState } from 'react';
import { Check, Minus, Plus, X } from 'lucide-react';
import {
  formatMxn,
  requiredChoices,
  type CatalogProduct,
} from '@mesa-norte/contracts';

export interface ProductSelectionResult {
  productId: string;
  quantity: number;
  variantId?: string | null;
  selectedOptionIds: string[];
  unitPriceCents: number;
  summaryLabel: string;
  note?: string;
}

interface Props {
  product: CatalogProduct;
  basePriceCents: number;
  /** Promoción que se descuenta en el total del pedido */
  promoLabel?: string | null;
  onClose: () => void;
  onConfirm: (selection: ProductSelectionResult) => void;
}

export function ProductExtrasModal({
  product,
  basePriceCents,
  promoLabel,
  onClose,
  onConfirm,
}: Props) {
  const [variantId, setVariantId] = useState<string | null>(
    product.variants[0]?.id ?? null,
  );
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const selectedVariant = useMemo(
    () => product.variants.find((v) => v.id === variantId) ?? null,
    [product.variants, variantId],
  );

  const selectedOptionIds = useMemo(
    () => Object.values(selectedByGroup).flat(),
    [selectedByGroup],
  );

  const extrasTotalCents = useMemo(() => {
    let sum = 0;
    for (const grp of product.modifierGroups) {
      const picked = selectedByGroup[grp.id] ?? [];
      for (const optId of picked) {
        const opt = grp.options.find((o) => o.id === optId);
        if (opt) sum += opt.priceCents;
      }
    }
    return sum;
  }, [product.modifierGroups, selectedByGroup]);

  const unitPriceCents =
    basePriceCents + (selectedVariant?.priceDeltaCents ?? 0) + extrasTotalCents;

  const toggleOption = (groupId: string, optionId: string, maxSelect: number) => {
    setValidationError(null);
    setSelectedByGroup((prev) => {
      const current = prev[groupId] ?? [];
      if (current.includes(optionId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) };
      }
      if (maxSelect <= 1) {
        return { ...prev, [groupId]: [optionId] };
      }
      if (current.length >= maxSelect) {
        return prev;
      }
      return { ...prev, [groupId]: [...current, optionId] };
    });
  };

  const handleConfirm = () => {
    for (const grp of product.modifierGroups) {
      const picked = selectedByGroup[grp.id] ?? [];
      const minNeeded = requiredChoices(grp);
      if (picked.length < minNeeded) {
        setValidationError(
          `Selecciona al menos ${minNeeded} opción(es) en «${grp.name}».`,
        );
        return;
      }
    }

    const labels: string[] = [];
    if (selectedVariant) labels.push(selectedVariant.name);
    for (const grp of product.modifierGroups) {
      const picked = selectedByGroup[grp.id] ?? [];
      for (const optId of picked) {
        const opt = grp.options.find((o) => o.id === optId);
        if (opt) labels.push(opt.name);
      }
    }

    onConfirm({
      productId: product.id,
      quantity: qty,
      variantId: selectedVariant?.id ?? null,
      selectedOptionIds,
      unitPriceCents,
      summaryLabel: labels.join(', '),
      note: note.trim() || undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#162A32]/55 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-[#DFE5E8] px-4 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate text-base font-extrabold text-[#162A32]">
              {product.name}
            </h3>
            <p className="text-xs text-[#48606A]">
              Precio base: <strong className="font-mono">{formatMxn(basePriceCents)}</strong>
            </p>
            {promoLabel && (
              <p className="text-xs font-semibold text-[#0B6640]">
                «{promoLabel}» se descuenta en tu pedido.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#48606A] hover:bg-[#F6F7F9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
          {product.variants.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wide text-[var(--sf-ink,#103D40)]">
                Tamaño / Variante
              </div>
              <div className="space-y-1.5">
                {product.variants.map((v) => {
                  const active = variantId === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setVariantId(v.id)}
                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                        active
                          ? 'border-[var(--sf-ink,#103D40)] bg-[var(--sf-soft,#EBF4F4)] text-[var(--sf-ink,#103D40)]'
                          : 'border-[#DFE5E8] bg-white text-[#162A32]'
                      }`}
                    >
                      <span>{v.name}</span>
                      <span className="font-mono font-bold">
                        {v.priceDeltaCents > 0
                          ? `+${formatMxn(v.priceDeltaCents)}`
                          : 'Incluido'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {product.modifierGroups.map((grp) => {
            const picked = selectedByGroup[grp.id] ?? [];
            const availableOptions = grp.options.filter((o) => o.available !== false);
            if (availableOptions.length === 0) return null;
            return (
              <div key={grp.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-[var(--sf-ink,#103D40)]">
                    {grp.name}
                  </span>
                  <span className="rounded bg-[#F6F7F9] px-2 py-0.5 text-[10px] font-bold text-[#48606A]">
                    {requiredChoices(grp) > 0 ? 'Obligatorio' : 'Opcional'} · Máx. {grp.maxSelect || 1}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {availableOptions.map((opt) => {
                    const active = picked.includes(opt.id);
                    const disabled =
                      !active &&
                      (grp.maxSelect || 1) > 1 &&
                      picked.length >= (grp.maxSelect || 1);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleOption(grp.id, opt.id, grp.maxSelect || 1)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                          active
                            ? 'border-[var(--sf-ink,#103D40)] bg-[var(--sf-soft,#EBF4F4)] font-bold text-[var(--sf-ink,#103D40)]'
                            : 'border-[#DFE5E8] bg-white font-medium text-[#162A32] disabled:opacity-40'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded border ${
                              active
                                ? 'border-[var(--sf-ink,#103D40)] bg-[var(--sf-primary,#103D40)] text-[var(--sf-on-primary,#FFFFFF)]'
                                : 'border-[#CBD5E1] bg-white'
                            }`}
                          >
                            {active && <Check className="h-3 w-3" />}
                          </span>
                          <span>{opt.name}</span>
                        </span>
                        <span className="font-mono font-bold">
                          {opt.priceCents > 0 ? `+${formatMxn(opt.priceCents)}` : 'Gratis'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div>
            <label className="block text-[11px] font-bold text-[#48606A]">
              Nota para cocina (opcional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej. Sin cebolla, salsa aparte…"
              className="mt-1 h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs"
            />
          </div>

          {validationError && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-[#9B1C1C]">
              {validationError}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#DFE5E8] bg-[#F6F7F9] px-4 py-3">
          <div className="inline-flex items-center gap-2 rounded-xl border border-[#DFE5E8] bg-white px-2 py-1">
            <button
              type="button"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-5 text-center font-mono text-xs font-extrabold">{qty}</span>
            <button
              type="button"
              onClick={() => setQty((q) => q + 1)}
              className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={handleConfirm}
            className="h-11 flex-1 rounded-xl bg-[var(--sf-accent,#BD400D)] px-4 text-xs font-extrabold text-[var(--sf-on-accent,#FFFFFF)] hover:opacity-90"
          >
            Agregar · {formatMxn(unitPriceCents * qty)}
          </button>
        </div>
      </div>
    </div>
  );
}
