'use client';

import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import {
  formatMxn,
  type CatalogCategory,
  type CatalogProduct,
  type CouponInput,
  type DemoCoupon,
} from '@mesa-norte/contracts';
import { DateInputMx } from '@/components/common/DateInputMx';
import { BUTTON, Field, FormDialog, INPUT, MoneyInput } from '@/components/suite/kit';
import { centsToInput, pesosToCents } from '@/lib/checkout';
import { describeCoupon, describeCouponRules } from '@/lib/coupons';

type Kind = 'percent' | 'fixed' | 'product' | 'dish';

const KIND_LABELS: Record<Kind, string> = {
  percent: 'Porcentaje de descuento',
  fixed: 'Monto fijo de descuento',
  product: 'Producto gratis',
  dish: 'Un platillo gratis a elegir',
};

interface Draft {
  code: string;
  label: string;
  description: string;
  kind: Kind;
  percent: string;
  fixed: string;
  productIds: string[];
  categoryIds: string[];
  cap: string;
  minimum: string;
  startDate: string;
  endDate: string;
  birthdayOnly: boolean;
  windowDays: string;
  oncePerCustomer: boolean;
  requiresManager: boolean;
}

const EMPTY: Draft = {
  code: '',
  label: '',
  description: '',
  kind: 'percent',
  percent: '10',
  fixed: '',
  productIds: [],
  categoryIds: [],
  cap: '',
  minimum: '',
  startDate: '',
  endDate: '',
  birthdayOnly: false,
  windowDays: '0',
  oncePerCustomer: false,
  requiresManager: false,
};

/** Puntos de partida; todo se puede cambiar antes de guardar */
const TEMPLATES: Array<{ name: string; draft: Partial<Draft> }> = [
  { name: 'Nuevo cupón', draft: {} },
  {
    name: 'Cumpleaños: bebida gratis',
    draft: { code: 'CUMPLEBEBIDA', label: 'Bebida gratis de cumpleaños', kind: 'product', birthdayOnly: true },
  },
  {
    name: 'Cumpleaños: su platillo gratis',
    draft: { code: 'CUMPLEPLATILLO', label: 'El platillo del cumpleañero es gratis', kind: 'dish', birthdayOnly: true },
  },
];

const money = (value?: number) => (value ? centsToInput(value) : '');

const toDraft = (c: DemoCoupon): Draft => ({
  code: c.code,
  label: c.label,
  description: c.description,
  kind: c.freeItem ?? (c.percent ? 'percent' : 'fixed'),
  percent: String(c.percent ?? 10),
  fixed: money(c.fixedCents),
  productIds: c.freeProductIds ?? [],
  categoryIds: c.freeCategories ?? [],
  cap: money(c.maxDiscountCents),
  minimum: money(c.minPurchaseCents),
  startDate: c.startDate ?? '',
  endDate: c.endDate ?? '',
  birthdayOnly: Boolean(c.birthdayOnly),
  windowDays: String(c.birthdayWindowDays ?? 0),
  oncePerCustomer: Boolean(c.oncePerCustomer),
  requiresManager: Boolean(c.requiresManager),
});

const toInput = (d: Draft): CouponInput => ({
  code: d.code,
  label: d.label,
  description: d.description,
  percent: d.kind === 'percent' ? Number(d.percent) || 0 : undefined,
  fixedCents: d.kind === 'fixed' ? pesosToCents(d.fixed) : undefined,
  freeItem: d.kind === 'product' || d.kind === 'dish' ? d.kind : undefined,
  freeProductIds: d.kind === 'product' ? d.productIds : undefined,
  freeCategories: d.kind === 'dish' ? d.categoryIds : undefined,
  maxDiscountCents: d.kind === 'fixed' ? undefined : pesosToCents(d.cap),
  minPurchaseCents: pesosToCents(d.minimum),
  startDate: d.startDate || undefined,
  endDate: d.endDate || undefined,
  birthdayOnly: d.birthdayOnly,
  birthdayWindowDays: Number(d.windowDays) || 0,
  oncePerCustomer: d.oncePerCustomer,
  requiresManager: d.requiresManager,
});

function Check({
  checked,
  onChange,
  title,
  hint,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  hint: string;
}) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1.5 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 accent-[#103D40]"
      />
      <span>
        <span className="font-semibold text-[#162A32]">{title}</span>
        <span className="block text-[#48606A]">{hint}</span>
      </span>
    </label>
  );
}

/** Menú del restaurante con buscador; permite marcar varios */
function ProductPicker({
  products,
  selected,
  onChange,
}: {
  products: CatalogProduct[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const clean = query.trim().toLowerCase();
  const visible = products.filter(
    (p) => selected.includes(p.id) || !clean || p.name.toLowerCase().includes(clean),
  );
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-semibold text-[#162A32]">
        ¿Qué producto es gratis? {selected.length > 1 && `(uno de ${selected.length})`}
      </legend>
      <input
        type="search"
        aria-label="Buscar en el menú"
        placeholder="Buscar en el menú"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className={INPUT}
      />
      <div className="max-h-56 overflow-y-auto rounded-lg border border-[#C3CDD2]">
        {visible.map((p) => (
          <label
            key={p.id}
            className="flex min-h-[44px] cursor-pointer items-center gap-3 border-b border-[#EDF1F2] px-3 text-sm last:border-0"
          >
            <input
              type="checkbox"
              checked={selected.includes(p.id)}
              onChange={() =>
                onChange(
                  selected.includes(p.id)
                    ? selected.filter((id) => id !== p.id)
                    : [...selected, p.id],
                )
              }
              className="h-5 w-5 shrink-0 accent-[#103D40]"
            />
            <span className="min-w-0 flex-1">{p.name}</span>
            <span className="tabular-nums text-[#48606A]">{formatMxn(p.basePriceCents)}</span>
          </label>
        ))}
        {visible.length === 0 && (
          <p className="p-3 text-sm text-[#48606A]">
            {products.length === 0 ? 'Todavía no hay productos en el menú.' : 'Sin resultados.'}
          </p>
        )}
      </div>
    </fieldset>
  );
}

export function CouponsCard({
  coupons,
  products,
  categories,
  onSave,
}: {
  coupons: DemoCoupon[];
  products: CatalogProduct[];
  categories: CatalogCategory[];
  onSave: (next: CouponInput[], message: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Código del cupón que se edita; null = nuevo */
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<DemoCoupon | null>(null);
  const patch = (change: Partial<Draft>) => setDraft((prev) => prev && { ...prev, ...change });

  return (
    <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
      <div>
        <h2 className="text-base font-bold text-[#103D40]">Cupones ({coupons.length})</h2>
        <p className="text-sm text-[#48606A]">
          El cajero escribe el código al cobrar. Los de cumpleaños aparecen solos al elegir al
          cliente en su día.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {TEMPLATES.map((t, i) => (
          <button
            key={t.name}
            type="button"
            onClick={() => {
              setEditing(null);
              setDraft({ ...EMPTY, ...t.draft });
            }}
            className={i === 0 ? BUTTON.primary : BUTTON.plain}
          >
            {t.name}
          </button>
        ))}
      </div>

      {coupons.length === 0 ? (
        <p className="text-sm text-[#48606A]">Todavía no hay cupones.</p>
      ) : (
        <ul className="divide-y divide-[#DFE5E8]">
          {coupons.map((c) => (
            <li key={c.code} className="flex items-start justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="break-words font-bold text-[#103D40]">{c.code}</p>
                <p className="font-semibold text-[#162A32]">{c.label}</p>
                <p className="text-[#48606A]">{describeCoupon(c, products, categories)}</p>
                {describeCouponRules(c).map((rule) => (
                  <p key={rule} className="text-[#48606A]">
                    {rule}
                  </p>
                ))}
              </div>
              <div className="flex shrink-0">
                <button
                  type="button"
                  aria-label={`Editar ${c.code}`}
                  onClick={() => {
                    setEditing(c.code);
                    setDraft(toDraft(c));
                  }}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-[#103D40] hover:bg-[#F6F7F9]"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`Eliminar ${c.code}`}
                  onClick={() => setRemoving(c)}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <FormDialog
          title={editing ? `Editar ${editing}` : 'Nuevo cupón'}
          submitLabel="Guardar cupón"
          onClose={() => setDraft(null)}
          onSubmit={async () => {
            const item = toInput(draft);
            const code = item.code.trim().toUpperCase();
            if (item.freeItem === 'product' && !item.freeProductIds?.length) {
              throw new Error('Elige qué producto del menú es gratis.');
            }
            if (code !== editing && coupons.some((c) => c.code === code)) {
              throw new Error(`Ya existe un cupón con el código ${code}.`);
            }
            await onSave(
              editing
                ? coupons.map((c) => (c.code === editing ? item : c))
                : [item, ...coupons],
              `Cupón ${code} guardado. Ya se puede usar en Caja.`,
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Código">
              <input
                type="text"
                required
                maxLength={30}
                autoComplete="off"
                placeholder="Ej. SUSHI15"
                value={draft.code}
                onChange={(e) => patch({ code: e.target.value.toUpperCase().replace(/\s/g, '') })}
                className={INPUT}
              />
            </Field>
            <Field label="Nombre (opcional)">
              <input
                type="text"
                maxLength={60}
                value={draft.label}
                onChange={(e) => patch({ label: e.target.value })}
                className={INPUT}
              />
            </Field>
          </div>
          <Field label="¿Qué da el cupón?">
            <select
              value={draft.kind}
              onChange={(e) => patch({ kind: e.target.value as Kind })}
              className={INPUT}
            >
              {(Object.keys(KIND_LABELS) as Kind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>

          {draft.kind === 'percent' && (
            <Field label="Porcentaje">
              <input
                type="number"
                required
                min={1}
                max={100}
                value={draft.percent}
                onChange={(e) => patch({ percent: e.target.value })}
                className={INPUT}
              />
            </Field>
          )}
          {draft.kind === 'fixed' && (
            <Field label="Descuento en pesos">
              <MoneyInput value={draft.fixed} onChange={(fixed) => patch({ fixed })} />
            </Field>
          )}
          {draft.kind === 'product' && (
            <ProductPicker
              products={products}
              selected={draft.productIds}
              onChange={(productIds) => patch({ productIds })}
            />
          )}
          {draft.kind === 'dish' && (
            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-[#162A32]">
                Categorías que participan
              </legend>
              <p className="mb-2 text-sm text-[#48606A]">
                Sin marcar ninguna, vale cualquier platillo de la cuenta. El cajero elige cuál.
              </p>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => {
                  const on = draft.categoryIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        patch({
                          categoryIds: on
                            ? draft.categoryIds.filter((id) => id !== c.id)
                            : [...draft.categoryIds, c.id],
                        })
                      }
                      className={`min-h-[44px] rounded-lg border px-3 text-sm font-semibold ${
                        on
                          ? 'border-[#103D40] bg-[#103D40] text-white'
                          : 'border-[#C3CDD2] bg-white text-[#162A32]'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {draft.kind !== 'fixed' && (
              <Field label="Descuento máximo (opcional)">
                <MoneyInput value={draft.cap} onChange={(cap) => patch({ cap })} required={false} />
              </Field>
            )}
            <Field label="Consumo mínimo (opcional)">
              <MoneyInput
                value={draft.minimum}
                onChange={(minimum) => patch({ minimum })}
                required={false}
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['startDate', 'endDate'] as const).map((key) => {
              const label = `Válido ${key === 'startDate' ? 'desde' : 'hasta'} (opcional)`;
              return (
                <div key={key} className="min-w-0 text-sm font-semibold text-[#162A32]">
                  {label}
                  <DateInputMx
                    value={draft[key]}
                    title={label}
                    onChange={(date) => patch({ [key]: date })}
                    className={`${INPUT} mt-1 font-normal`}
                  />
                </div>
              );
            })}
          </div>

          <Check
            checked={draft.birthdayOnly}
            onChange={(birthdayOnly) => patch({ birthdayOnly })}
            title="Solo en el cumpleaños del cliente"
            hint="El cliente debe estar registrado con su cumpleaños. Se usa una vez al año."
          />
          {draft.birthdayOnly && (
            <Field label="¿Cuándo vale?">
              <select
                value={draft.windowDays}
                onChange={(e) => patch({ windowDays: e.target.value })}
                className={INPUT}
              >
                {[...new Set(['0', '3', '7', '15', draft.windowDays])].map((d) => (
                  <option key={d} value={d}>
                    {d === '0' ? 'Solo el día de su cumpleaños' : `Hasta ${d} días antes o después`}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {!draft.birthdayOnly && (
            <Check
              checked={draft.oncePerCustomer}
              onChange={(oncePerCustomer) => patch({ oncePerCustomer })}
              title="Una sola vez por cliente"
              hint="El cajero tendrá que elegir al cliente al cobrar."
            />
          )}
          <Check
            checked={draft.requiresManager}
            onChange={(requiresManager) => patch({ requiresManager })}
            title="Pedir PIN de gerente"
            hint="Para que alguien confirme, por ejemplo, la identificación del cumpleañero."
          />
          <Field label="Descripción para Mi Club (opcional)">
            <input
              type="text"
              maxLength={160}
              value={draft.description}
              onChange={(e) => patch({ description: e.target.value })}
              className={INPUT}
            />
          </Field>
        </FormDialog>
      )}

      {removing && (
        <FormDialog
          title={`Eliminar ${removing.code}`}
          submitLabel="Eliminar cupón"
          danger
          onClose={() => setRemoving(null)}
          onSubmit={async () => {
            await onSave(
              coupons.filter((c) => c.code !== removing.code),
              `Cupón ${removing.code} eliminado.`,
            );
          }}
        >
          <p className="text-sm">Ya no se podrá usar. Las cuentas ya cobradas no cambian.</p>
        </FormDialog>
      )}
    </section>
  );
}
