'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, List, Minus, Plus, Search, X } from 'lucide-react';
import {
  ORDER_PRICE_CHANNEL,
  evaluateProductSelection,
  formatMxn,
  resolveProductBasePriceCents,
  type CatalogCategory,
  type CatalogProduct,
  type OrderChannel,
} from '@mesa-norte/contracts';
import { matchesText } from '@/lib/suite';
import { BUTTON, Field, FormDialog, INPUT } from '@/components/suite/kit';

export interface CartLine {
  key: string;
  productId: string;
  name: string;
  /** Variante y extras elegidos */
  detail: string;
  variantId: string | null;
  selectedOptionIds: string[];
  note: string;
  quantity: number;
  unitCents: number;
}

export const cartItems = (lines: readonly CartLine[]) =>
  lines.map(({ productId, quantity, variantId, selectedOptionIds, note }) => ({
    productId,
    quantity,
    variantId,
    selectedOptionIds,
    note: note.trim(),
  }));

export function useCart(branchId: string, channel: OrderChannel) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const nextKey = useRef(0);
  /** Producto que espera variante o extras */
  const [choosing, setChoosing] = useState<CatalogProduct | null>(null);

  const add = (
    product: CatalogProduct,
    choice: Pick<CartLine, 'variantId' | 'selectedOptionIds' | 'note' | 'detail' | 'unitCents'>,
  ) => {
    const kind = (l: Pick<CartLine, 'variantId' | 'selectedOptionIds' | 'note'>) =>
      [l.variantId, ...l.selectedOptionIds, l.note.trim()].join('|');
    const key = `l${++nextKey.current}`;
    setLines((prev) => {
      const same = prev.find((l) => l.productId === product.id && kind(l) === kind(choice));
      return same
        ? prev.map((l) => (l === same ? { ...l, quantity: l.quantity + 1 } : l))
        : [...prev, { key, productId: product.id, name: product.name, quantity: 1, ...choice }];
    });
  };
  const pick = (product: CatalogProduct) => {
    if (product.variants.length + product.modifierGroups.length > 0) return setChoosing(product);
    add(product, {
      variantId: null,
      selectedOptionIds: [],
      note: '',
      detail: '',
      unitCents: resolveProductBasePriceCents(product, branchId, ORDER_PRICE_CHANNEL[channel]),
    });
  };
  return {
    lines,
    pick,
    clear: () => setLines([]),
    change: (key: string, delta: number) =>
      setLines((prev) =>
        prev
          .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
          .filter((l) => l.quantity > 0),
      ),
    setNote: (key: string, note: string) =>
      setLines((prev) => prev.map((l) => (l.key === key ? { ...l, note } : l))),
    countOf: (productId: string) =>
      lines.filter((l) => l.productId === productId).reduce((sum, l) => sum + l.quantity, 0),
    totalCents: lines.reduce((sum, l) => sum + l.unitCents * l.quantity, 0),
    options: choosing && (
      <OptionsDialog
        key={choosing.id}
        product={choosing}
        branchId={branchId}
        channel={channel}
        onClose={() => setChoosing(null)}
        onAdd={(choice) => add(choosing, choice)}
      />
    ),
  };
}
export type Cart = ReturnType<typeof useCart>;

function OptionsDialog({
  product,
  branchId,
  channel,
  onClose,
  onAdd,
}: {
  product: CatalogProduct;
  branchId: string;
  channel: OrderChannel;
  onClose: () => void;
  onAdd: (choice: Omit<CartLine, 'key' | 'productId' | 'name' | 'quantity'>) => void;
}) {
  const [variantId, setVariantId] = useState<string | null>(product.variants[0]?.id ?? null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const groups = product.modifierGroups;
  const unitCents =
    resolveProductBasePriceCents(product, branchId, ORDER_PRICE_CHANNEL[channel]) +
    (product.variants.find((v) => v.id === variantId)?.priceDeltaCents ?? 0) +
    groups
      .flatMap((g) => g.options)
      .filter((o) => chosen.includes(o.id))
      .reduce((sum, o) => sum + o.priceCents, 0);

  const toggle = (groupId: string, optionId: string) => {
    const group = groups.find((g) => g.id === groupId)!;
    const inGroup = chosen.filter((id) => group.options.some((o) => o.id === id));
    if (chosen.includes(optionId)) return setChosen(chosen.filter((id) => id !== optionId));
    if (group.maxSelect === 1) {
      return setChosen([...chosen.filter((id) => !inGroup.includes(id)), optionId]);
    }
    if (inGroup.length < group.maxSelect) setChosen([...chosen, optionId]);
  };
  const option = (active: boolean) =>
    `min-h-[44px] rounded-lg border px-3 text-sm font-semibold ${
      active
        ? 'border-[#103D40] bg-[#103D40] text-white'
        : 'border-[#C3CDD2] bg-white text-[#162A32]'
    }`;

  return (
    <FormDialog
      title={product.name}
      submitLabel={`Agregar · ${formatMxn(unitCents)}`}
      onClose={onClose}
      onSubmit={async () => {
        const result = evaluateProductSelection(product, {
          branchId,
          channel: ORDER_PRICE_CHANNEL[channel],
          variantId,
          selectedOptionIds: chosen,
        });
        if (!result.ok) throw new Error(result.error);
        onAdd({
          variantId,
          selectedOptionIds: chosen,
          note: note.trim(),
          unitCents,
          detail: [
            product.variants.find((v) => v.id === variantId)?.name,
            ...groups.flatMap((g) => g.options.filter((o) => chosen.includes(o.id)).map((o) => o.name)),
          ]
            .filter(Boolean)
            .join(', '),
        });
      }}
    >
      {product.variants.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Tamaño o variante</legend>
          <div className="flex flex-wrap gap-2">
            {product.variants.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={variantId === v.id}
                onClick={() => setVariantId(v.id)}
                className={option(variantId === v.id)}
              >
                {v.name}
                {v.priceDeltaCents !== 0 &&
                  ` ${v.priceDeltaCents > 0 ? '+' : '−'}${formatMxn(Math.abs(v.priceDeltaCents))}`}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {groups.map((group) => (
        <fieldset key={group.id}>
          <legend className="mb-2 text-sm font-semibold">
            {group.name}{' '}
            <span className="font-normal text-[#48606A]">
              {group.required ? 'obligatorio' : 'opcional'}, máximo {group.maxSelect}
            </span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {group.options
              .filter((o) => o.available)
              .map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={chosen.includes(o.id)}
                  onClick={() => toggle(group.id, o.id)}
                  className={option(chosen.includes(o.id))}
                >
                  {o.name}
                  {o.priceCents > 0 && ` +${formatMxn(o.priceCents)}`}
                </button>
              ))}
          </div>
        </fieldset>
      ))}
      <Field label="Nota para cocina">
        <input
          type="text"
          maxLength={120}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ej. sin cebolla"
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}

function ProductImage({ product, className }: { product: CatalogProduct; className: string }) {
  const [failed, setFailed] = useState(false);
  if (product.imageUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={product.imageUrl}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className={`object-cover ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`flex items-center justify-center bg-[#EDF1F3] text-xl font-bold text-[#48606A] ${className}`}
    >
      {product.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

type View = 'lista' | 'imagenes';
const VIEW_KEY = 'restia:productos:vista';

function useProductView(): [View, (view: View) => void] {
  const [view, setView] = useState<View>('imagenes');
  useEffect(() => {
    if (window.localStorage.getItem(VIEW_KEY) === 'lista') setView('lista');
  }, []);
  return [
    view,
    (next) => {
      setView(next);
      window.localStorage.setItem(VIEW_KEY, next);
    },
  ];
}

function ViewToggle({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <div role="group" aria-label="Ver productos" className="flex shrink-0 rounded-lg border border-[#C3CDD2] bg-white">
      {(
        [
          ['lista', 'Ver en lista', List],
          ['imagenes', 'Ver con imágenes', LayoutGrid],
        ] as const
      ).map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={view === key}
          onClick={() => onChange(key)}
          className={`flex h-11 w-11 items-center justify-center rounded-lg ${
            view === key ? 'bg-[#103D40] text-white' : 'text-[#48606A]'
          }`}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

const FAVORITES = 'favoritos';

/** Categorías con productos a la venta, con Favoritos al inicio */
function useProductFilter(categories: CatalogCategory[], products: CatalogProduct[]) {
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const groups = useMemo(() => {
    const list = [...categories]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => ({ id: c.id, name: c.name, products: products.filter((p) => p.categoryId === c.id) }));
    const known = new Set(categories.map((c) => c.id));
    return [
      { id: FAVORITES, name: 'Favoritos', products: products.filter((p) => p.isFavorite) },
      ...list,
      { id: 'otros', name: 'Otros', products: products.filter((p) => !known.has(p.categoryId)) },
    ].filter((g) => g.products.length > 0);
  }, [categories, products]);
  const current = groups.find((g) => g.id === category) ?? groups[0] ?? null;
  const shown = search.trim()
    ? products.filter((p) => matchesText(search, p.name, p.sku))
    : (current?.products ?? []);
  return { groups, current, shown, search, setSearch, setCategory };
}

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <span className="relative block min-w-0 flex-1">
      <Search
        className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]"
        aria-hidden="true"
      />
      <input
        type="search"
        aria-label="Buscar producto"
        placeholder="Buscar por nombre o código"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} pl-9`}
      />
    </span>
  );
}

function Products({
  products,
  view,
  branchId,
  channel,
  countOf,
  onPick,
}: {
  products: CatalogProduct[];
  view: View;
  branchId: string;
  channel: OrderChannel;
  countOf: (productId: string) => number;
  onPick: (product: CatalogProduct) => void;
}) {
  if (products.length === 0) {
    return <p className="py-8 text-center text-sm text-[#48606A]">No hay productos con ese nombre.</p>;
  }
  const price = (p: CatalogProduct) =>
    formatMxn(resolveProductBasePriceCents(p, branchId, ORDER_PRICE_CHANNEL[channel]));
  const badge = (count: number, cls = '') =>
    count > 0 && (
      <span
        className={`flex h-7 min-w-7 items-center justify-center rounded-full bg-[#BD400D] px-1.5 text-sm font-bold tabular-nums text-white ${cls}`}
      >
        {count}
      </span>
    );
  return view === 'lista' ? (
    <ul className="divide-y divide-[#DFE5E8] rounded-xl border border-[#DFE5E8] bg-white">
      {products.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            onClick={() => onPick(p)}
            className="flex min-h-[52px] w-full items-center gap-3 px-3 text-left text-sm hover:bg-[#F6F7F9]"
          >
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{p.name}</span>
              {p.sku && <span className="ml-2 text-xs text-[#48606A]">{p.sku}</span>}
            </span>
            <span className="tabular-nums">{price(p)}</span>
            {badge(countOf(p.id)) || <Plus className="h-5 w-5 text-[#BD400D]" aria-hidden="true" />}
          </button>
        </li>
      ))}
    </ul>
  ) : (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
      {products.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            onClick={() => onPick(p)}
            className="relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-[#DFE5E8] bg-white text-left text-sm hover:border-[#103D40]"
          >
            <ProductImage product={p} className="h-24 w-full" />
            {badge(countOf(p.id), 'absolute right-2 top-2')}
            <span className="flex flex-1 flex-col justify-between gap-1 p-2.5">
              <span className="font-semibold leading-snug">{p.name}</span>
              <span className="tabular-nums text-[#48606A]">{price(p)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CartLines({ cart }: { cart: Cart }) {
  return (
    <ul className="divide-y divide-[#DFE5E8]">
      {cart.lines.map((line) => (
        <li key={line.key} className="space-y-2 py-2.5 text-sm">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`Quitar uno de ${line.name}`}
              onClick={() => cart.change(line.key, -1)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#C3CDD2]"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="w-6 text-center font-bold tabular-nums">{line.quantity}</span>
            <button
              type="button"
              aria-label={`Agregar otro ${line.name}`}
              onClick={() => cart.change(line.key, 1)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#C3CDD2]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{line.name}</span>
              {line.detail && <span className="block text-[#48606A]">{line.detail}</span>}
            </span>
            <span className="tabular-nums">{formatMxn(line.unitCents * line.quantity)}</span>
          </div>
          <input
            type="text"
            maxLength={120}
            aria-label={`Nota de ${line.name}`}
            placeholder="Nota para cocina"
            value={line.note}
            onChange={(e) => cart.setNote(line.key, e.target.value)}
            className="h-9 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-sm"
          />
        </li>
      ))}
    </ul>
  );
}

/** Ventana para agregar productos a un pedido */
export function ProductPicker({
  title,
  branchId,
  channel,
  categories,
  products,
  onClose,
  onConfirm,
}: {
  title: string;
  branchId: string;
  channel: OrderChannel;
  categories: CatalogCategory[];
  products: CatalogProduct[];
  onClose: () => void;
  onConfirm: (lines: CartLine[]) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cart = useCart(branchId, channel);
  const filter = useProductFilter(categories, products);
  const [view, setView] = useProductView();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const count = cart.lines.reduce((sum, l) => sum + l.quantity, 0);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(cart.lines);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron agregar los productos.');
      setBusy(false);
    }
  };
  return (
    <>
      <dialog
        ref={ref}
        aria-label={title}
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) onClose();
        }}
        className="m-auto h-[92dvh] w-[calc(100%-1rem)] max-w-5xl rounded-2xl bg-white p-0 text-[#162A32] backdrop:bg-black/50"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-[#DFE5E8] px-4 py-2">
            <h2 className="text-base font-bold">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            <nav
              aria-label="Categorías"
              className="flex shrink-0 overflow-x-auto bg-[#103D40] md:w-52 md:flex-col md:overflow-y-auto"
            >
              {filter.groups.map((g) => {
                const active = !filter.search.trim() && g.id === filter.current?.id;
                const picked = g.products.some((p) => cart.countOf(p.id) > 0);
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-current={active || undefined}
                    onClick={() => {
                      filter.setSearch('');
                      filter.setCategory(g.id);
                    }}
                    className={`flex min-h-[48px] shrink-0 items-center justify-between gap-2 whitespace-nowrap px-4 text-left text-sm font-semibold text-white md:whitespace-normal ${
                      active ? 'bg-[#BD400D]' : 'hover:bg-white/10'
                    }`}
                  >
                    {g.name}
                    {picked && (
                      <span className="h-2.5 w-2.5 rounded-full bg-white">
                        <span className="sr-only">con productos elegidos</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto bg-[#F6F7F9] p-3 sm:p-4">
              <div className="flex gap-2">
                <SearchBox value={filter.search} onChange={filter.setSearch} />
                <ViewToggle view={view} onChange={setView} />
              </div>
              <Products
                products={filter.shown}
                view={view}
                branchId={branchId}
                channel={channel}
                countOf={cart.countOf}
                onPick={cart.pick}
              />
            </div>
          </div>
          <div className="space-y-2 border-t border-[#DFE5E8] px-4 py-3">
            {error && (
              <p role="alert" className="text-sm font-semibold text-[#9B1C1C]">
                {error}
              </p>
            )}
            {count > 0 && (
              <details>
                <summary className="flex min-h-[40px] cursor-pointer items-center text-sm font-semibold">
                  {count} {count === 1 ? 'producto' : 'productos'} · {formatMxn(cart.totalCents)} · Ver o
                  editar
                </summary>
                <div className="max-h-52 overflow-y-auto">
                  <CartLines cart={cart} />
                </div>
              </details>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} disabled={busy} className={BUTTON.plain}>
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirm()}
                disabled={busy || count === 0}
                className={BUTTON.primary}
              >
                {busy ? 'Agregando…' : 'Continuar'}
              </button>
            </div>
          </div>
        </div>
      </dialog>
      {cart.options}
    </>
  );
}

const CARD_COLORS = ['#BD400D', '#103D40', '#134B9A', '#0B6640', '#6B21A8', '#8C4300'];

/** Catálogo a la vista para mostrador, express y para llevar */
export function CounterCatalog({
  branchId,
  channel,
  categories,
  products,
  countOf,
  onPick,
}: {
  branchId: string;
  channel: OrderChannel;
  categories: CatalogCategory[];
  products: CatalogProduct[];
  countOf: (productId: string) => number;
  onPick: (product: CatalogProduct) => void;
}) {
  const filter = useProductFilter(categories, products);
  const [view, setView] = useProductView();
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <SearchBox value={filter.search} onChange={filter.setSearch} />
        <ViewToggle view={view} onChange={setView} />
      </div>
      {!filter.search.trim() && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3" role="group" aria-label="Categorías">
          {filter.groups.map((g, i) => {
            const active = g.id === filter.current?.id;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={active}
                onClick={() => filter.setCategory(g.id)}
                style={{ borderLeftColor: CARD_COLORS[i % CARD_COLORS.length] }}
                className={`min-h-[64px] rounded-lg border border-l-[6px] px-3 text-left text-sm font-bold ${
                  active
                    ? 'border-[#103D40] bg-[#E3EDED] ring-1 ring-[#103D40]'
                    : 'border-[#DFE5E8] bg-white hover:border-[#103D40]'
                }`}
              >
                {g.name}
              </button>
            );
          })}
        </div>
      )}
      <h2 className="text-base font-bold">
        {filter.search.trim() ? 'Resultados' : filter.current?.name} ({filter.shown.length})
      </h2>
      <Products
        products={filter.shown}
        view={view}
        branchId={branchId}
        channel={channel}
        countOf={countOf}
        onPick={onPick}
      />
    </div>
  );
}
