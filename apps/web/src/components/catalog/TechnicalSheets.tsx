'use client';

import { useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Printer, Trash2, X } from 'lucide-react';
import {
  computeIngredientLineCostCents,
  convertToBaseUnit,
  formatMxn,
  recipeOfProduct,
  type CatalogCategory,
  type CatalogProduct,
  type InventoryBaseUnit,
  type InventoryIngredient,
  type InventoryInputUnit,
  type ProductRecipe,
  type RecipeLine,
  type SubRecipe,
  type TechnicalSheet,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { subRecipeCostCents } from '@/lib/recipes';
import { matchesText, sumBy } from '@/lib/suite';
import { EMPTY_SHEET, printTechnicalSheet, shortQuantity } from '@/lib/technical-sheet';
import {
  BUTTON,
  Badge,
  DataTable,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  Notice,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { IngredientPicker, PickSeveralButton } from '@/components/inventory/IngredientPicker';

interface SheetsData {
  branchId: string;
  businessName: string;
  categories: readonly CatalogCategory[];
  recipes: readonly ProductRecipe[];
  ingredients: readonly InventoryIngredient[];
  subRecipes: readonly SubRecipe[];
  onSaved: (message: string) => Promise<void>;
}

/** Lo que puede tener ficha: un producto del menú o una subreceta */
interface Subject {
  id: string;
  name: string;
  sku: string;
  imageUrl: string | null;
  priceCents: number;
  /** Solo en subrecetas */
  sub?: SubRecipe;
}

interface Row {
  subject: Subject;
  recipe: Pick<ProductRecipe, 'lines' | 'yieldPercent' | 'sheet'> | null;
  requiresPreparation: boolean;
  costCents: number;
  category: string;
  categoryId: string;
  status: keyof typeof STATUS;
}

const statusOf = (recipe: Row['recipe']): Row['status'] =>
  recipe?.sheet && (recipe.sheet.steps.length > 0 || recipe.sheet.presentation)
    ? 'completa'
    : recipe?.lines.length
      ? 'receta'
      : 'vacia';

const SUB_RECIPES = 'Subrecetas';

const STATUS = {
  completa: ['Con ficha', 'ok'],
  receta: ['Solo receta', 'warn'],
  vacia: ['Sin ficha', 'muted'],
} as const;

const COLUMNS: Array<Column<Row>> = [
  { label: 'Producto o subreceta', value: (r) => r.subject.name },
  { label: 'Categoría', value: (r) => r.category, wide: true },
  {
    label: 'Tiempo',
    value: (r) => {
      const minutes = (r.recipe?.sheet?.prepMinutes ?? 0) + (r.recipe?.sheet?.cookMinutes ?? 0);
      return minutes ? `${minutes} min` : '—';
    },
    wide: true,
  },
  {
    label: 'Costo',
    value: (r) => (r.recipe?.lines.length ? r.costCents / 100 : null),
    render: (r) => (r.recipe?.lines.length ? formatMxn(r.costCents) : '—'),
    right: true,
    wide: true,
  },
  {
    label: 'Ficha técnica',
    value: (r) => STATUS[r.status][0],
    render: (r) => <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>,
  },
];

export function TechnicalSheets({
  products,
  productId,
  onOpen,
  loading,
  ...data
}: SheetsData & {
  products: readonly CatalogProduct[];
  productId: string | null;
  onOpen: (productId: string | null) => void;
  loading: boolean;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [creating, setCreating] = useState(false);
  const rows = [
    ...products.map<Row>((product) => {
      const recipe = recipeOfProduct(data.recipes, product);
      return {
        subject: {
          id: product.id,
          name: product.name,
          sku: product.sku,
          imageUrl: product.imageUrl ?? null,
          priceCents: product.basePriceCents,
        },
        recipe,
        requiresPreparation: recipe?.requiresPreparation ?? true,
        costCents: recipe?.computedCostCents ?? 0,
        category: data.categories.find((c) => c.id === product.categoryId)?.name ?? 'General',
        categoryId: product.categoryId,
        status: statusOf(recipe),
      };
    }),
    ...data.subRecipes.map<Row>((sub) => ({
      subject: { id: sub.id, name: sub.name, sku: '', imageUrl: null, priceCents: 0, sub },
      recipe: sub,
      requiresPreparation: true,
      costCents: subRecipeCostCents(sub, data.ingredients),
      category: SUB_RECIPES,
      categoryId: SUB_RECIPES,
      status: statusOf(sub),
    })),
  ].sort((a, b) => a.subject.name.localeCompare(b.subject.name, 'es'));
  const current = rows.find((r) => r.subject.id === productId);
  if (current) {
    return (
      <SheetEditor
        key={current.subject.id}
        {...data}
        product={current.subject}
        category={current.category}
        recipe={current.recipe}
        requiresPreparation={current.requiresPreparation}
        onClose={() => onOpen(null)}
      />
    );
  }
  const shown = rows
    .filter((r) => !status || r.status === status)
    .filter((r) => !categoryId || r.categoryId === categoryId)
    .filter((r) => matchesText(search, r.subject.name, r.subject.sku));
  return (
    <div className="space-y-4">
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar producto o subreceta' }}
        actions={
          <button type="button" onClick={() => setCreating(true)} className={BUTTON.primary}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Crear ficha técnica
          </button>
        }
        onClear={() => {
          setSearch('');
          setStatus('');
          setCategoryId('');
        }}
      >
        <FilterSelect
          label="Ficha técnica"
          all="Todas"
          value={status}
          onChange={setStatus}
          options={Object.entries(STATUS).map(([key, [text]]) => [key, text] as const)}
        />
        <FilterSelect
          label="Categoría"
          all="Todas"
          value={categoryId}
          onChange={setCategoryId}
          options={[
            ...data.categories.map((c) => [c.id, c.name] as const),
            [SUB_RECIPES, SUB_RECIPES] as const,
          ]}
        />
      </Toolbar>
      <DataTable
        rows={shown}
        columns={COLUMNS}
        rowKey={(r) => r.subject.id}
        rowLabel={(r) => `ficha de ${r.subject.name}`}
        onSelect={onOpen}
        loading={loading}
        empty={
          rows.length === 0
            ? 'Primero agrega productos a tu catálogo.'
            : 'Nada coincide con los filtros.'
        }
      />
      {creating && (
        <NewSheetDialog rows={rows} onClose={() => setCreating(false)} onChoose={onOpen} />
      )}
    </div>
  );
}

/** Elige a qué producto o subreceta se le hace la ficha */
function NewSheetDialog({
  rows,
  onChoose,
  onClose,
}: {
  rows: readonly Row[];
  onChoose: (id: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState('');
  const pending = rows.filter((r) => r.status !== 'completa');
  const found = pending.filter((r) => matchesText(search, r.subject.name, r.subject.sku));
  return (
    <FormDialog
      title="Crear ficha técnica"
      submitLabel="Continuar"
      onClose={onClose}
      onSubmit={async () => {
        if (!found.some((r) => r.subject.id === chosen)) {
          throw new Error('Elige un producto o una subreceta de la lista.');
        }
        onChoose(chosen);
      }}
    >
      {pending.length === 0 ? (
        <p className="text-sm">
          {rows.length === 0
            ? 'Primero agrega productos a tu catálogo con el botón Nuevo producto.'
            : 'Todos tus productos ya tienen ficha técnica. Toca uno en la lista para cambiarla.'}
        </p>
      ) : (
        <>
          <Field label="Elige el producto o la subreceta">
            <input
              type="search"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre"
              className={INPUT}
            />
          </Field>
          <div
            role="radiogroup"
            aria-label="Productos y subrecetas sin ficha"
            className="max-h-[45dvh] divide-y divide-[#EDF1F3] overflow-y-auto rounded-lg border border-[#DFE5E8]"
          >
            {found.map((r) => (
              <label
                key={r.subject.id}
                className="flex min-h-[48px] cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-[#F6F7F9] has-[:checked]:bg-[#E8F7F0]"
              >
                <input
                  type="radio"
                  name="ficha"
                  checked={chosen === r.subject.id}
                  onChange={() => setChosen(r.subject.id)}
                  className="h-4 w-4 shrink-0 accent-[#103D40]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{r.subject.name}</span>
                  <span className="block text-xs text-[#48606A]">{r.category}</span>
                </span>
              </label>
            ))}
            {found.length === 0 && (
              <p className="p-3 text-sm text-[#48606A]">
                Nada coincide. Si ya tiene ficha, búscala en la lista.
              </p>
            )}
          </div>
        </>
      )}
    </FormDialog>
  );
}

interface DraftLine {
  key: number;
  /** ing:id o sub:id */
  source: string;
  quantity: string;
  unit: InventoryInputUnit;
}

interface DraftStep {
  key: number;
  text: string;
}

const UNITS: Record<InventoryBaseUnit, InventoryInputUnit[]> = {
  g: ['g', 'kg'],
  ml: ['ml', 'L'],
  pza: ['pza'],
};

const minutesOf = (raw: string) => (raw.trim() === '' ? null : Number(raw));
const TEXTAREA =
  'w-full rounded-lg border border-[#C3CDD2] bg-white px-3 py-2 text-sm text-[#162A32]';
const CARD = 'rounded-xl border border-[#DFE5E8] bg-white p-4 sm:p-5';
const ICON_BUTTON =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-[#F6F7F9] disabled:opacity-30';

function SheetEditor({
  branchId,
  businessName,
  product,
  category,
  recipe,
  ingredients,
  subRecipes: allSubRecipes,
  requiresPreparation,
  onSaved,
  onClose,
}: SheetsData & {
  product: Subject;
  category: string;
  recipe: Row['recipe'];
  requiresPreparation: boolean;
  onClose: () => void;
}) {
  const nextKey = useRef(0);
  const subRecipes = allSubRecipes.filter((s) => s.id !== product.id);
  const saved = recipe?.sheet ?? EMPTY_SHEET;
  const [lines, setLines] = useState<DraftLine[]>(() =>
    (recipe?.lines ?? []).map((l) => ({
      key: nextKey.current++,
      source: `${l.kind === 'ingredient' ? 'ing' : 'sub'}:${l.refId}`,
      quantity: String(l.quantityBase),
      unit:
        l.kind === 'ingredient'
          ? (ingredients.find((i) => i.id === l.refId)?.baseUnit ?? 'g')
          : (subRecipes.find((s) => s.id === l.refId)?.yieldUnit ?? 'g'),
    })),
  );
  const [columns, setColumns] = useState<number[]>(saved.columns);
  const [steps, setSteps] = useState<DraftStep[]>(() =>
    saved.steps.map((text) => ({ key: nextKey.current++, text })),
  );
  const [prep, setPrep] = useState(saved.prepMinutes === null ? '' : String(saved.prepMinutes));
  const [cook, setCook] = useState(saved.cookMinutes === null ? '' : String(saved.cookMinutes));
  const [texts, setTexts] = useState({
    presentation: saved.presentation,
    portion: saved.portion,
    equipment: saved.equipment,
    storage: saved.storage,
    allergens: saved.allergens,
    notes: saved.notes,
  });
  const [yieldPercent, setYieldPercent] = useState(String(recipe?.yieldPercent ?? 100));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'column' | 'leave' | 'pick' | null>(null);
  const [factor, setFactor] = useState('');

  /** Todo cambio pasa por aquí para avisar antes de salir sin guardar */
  const edit = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setDirty(true);
  };
  const editLines = edit(setLines);
  const editSteps = edit(setSteps);
  const text = (key: keyof typeof texts) => ({
    value: texts[key],
    onChange: (e: { target: { value: string } }) =>
      edit(setTexts)({ ...texts, [key]: e.target.value }),
  });

  const resolve = (line: DraftLine) => {
    const refId = line.source.slice(4);
    const isSub = line.source.startsWith('sub:');
    const ingredient = isSub ? undefined : ingredients.find((i) => i.id === refId);
    const sub = isSub ? subRecipes.find((s) => s.id === refId) : undefined;
    const quantityBase = convertToBaseUnit(
      Number(line.quantity.replace(',', '.')),
      line.unit,
    ).baseQty;
    const subCost = sub
      ? (sumBy(sub.lines, (l) => {
          const source = ingredients.find((i) => i.id === l.refId);
          return source ? computeIngredientLineCostCents(source, l.quantityBase) : 0;
        }) *
          100) /
        Math.max(1, sub.yieldPercent || 100)
      : 0;
    return {
      kind: isSub ? ('subrecipe' as const) : ('ingredient' as const),
      refId,
      name:
        ingredient?.name ??
        sub?.name ??
        (line.source ? 'Ingrediente de otra sucursal' : ''),
      baseUnit: ingredient?.baseUnit ?? sub?.yieldUnit ?? convertToBaseUnit(1, line.unit).baseUnit,
      quantityBase,
      costCents: ingredient
        ? computeIngredientLineCostCents(ingredient, quantityBase)
        : sub && sub.yieldBaseQty > 0
          ? Math.round((subCost * quantityBase) / sub.yieldBaseQty)
          : 0,
    };
  };
  const resolved = lines.map((line) => ({ line, info: resolve(line) }));
  const recipeCents = Math.round(
    (sumBy(resolved, (r) => r.info.costCents) * 100) / Math.max(1, Number(yieldPercent) || 100),
  );

  const currentSheet = (): TechnicalSheet => ({
    ...texts,
    prepMinutes: minutesOf(prep),
    cookMinutes: minutesOf(cook),
    steps: steps.map((s) => s.text.trim()).filter(Boolean),
    columns,
  });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload = resolved.map<RecipeLine>(({ info }) => {
        if (!info.refId) throw new Error('Elige el ingrediente de cada renglón o quítalo.');
        if (!(info.quantityBase > 0)) throw new Error(`Escribe la cantidad de ${info.name}.`);
        return { kind: info.kind, refId: info.refId, quantityBase: info.quantityBase };
      });
      const shared = {
        yieldPercent: Number(yieldPercent) || 100,
        lines: payload,
        sheet: currentSheet(),
      };
      if (product.sub) {
        const { id, name, yieldBaseQty, yieldUnit } = product.sub;
        await apiClient.saveSubRecipe(branchId, { id, name, yieldBaseQty, yieldUnit, ...shared });
      } else {
        await apiClient.saveProductRecipe(branchId, product.id, { requiresPreparation, ...shared });
      }
      setDirty(false);
      await onSaved(`Ficha técnica de ${product.name} guardada.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la ficha.');
      setBusy(false);
    }
  };

  const move = (index: number, by: number) => {
    const next = [...steps];
    const [step] = next.splice(index, 1);
    next.splice(index + by, 0, step!);
    editSteps(next);
  };
  const close = () => (dirty ? setDialog('leave') : onClose());
  const sortedIngredients = [...ingredients].sort((a, b) => a.name.localeCompare(b.name, 'es'));

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={close} aria-label="Volver a fichas" className={BUTTON.plain}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            {product.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={product.imageUrl} alt="" className="h-14 w-14 rounded-xl object-cover" />
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-bold">Ficha técnica: {product.name}</h2>
              <p className="text-sm text-[#48606A]">{category}</p>
            </div>
          </div>
          <button
            type="button"
            title="Para guardarla en PDF elige «Guardar como PDF» en la ventana de impresión"
            onClick={() =>
              printTechnicalSheet({
                productName: product.name,
                category,
                businessName,
                imageUrl: product.imageUrl,
                lines: resolved
                  .filter(({ info }) => info.refId)
                  .map(({ info }) => ({
                    name: info.name,
                    quantityBase: info.quantityBase,
                    unit: info.baseUnit,
                  })),
                sheet: currentSheet(),
              })
            }
            className={BUTTON.plain}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Imprimir o guardar PDF
          </button>
        </div>

        <section className={CARD}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold">Receta</h3>
            <p className="text-sm text-[#48606A]">
              Costo <strong className="text-[#162A32]">{formatMxn(recipeCents)}</strong>
              {product.priceCents > 0 && recipeCents > 0 && (
                <> · {Math.round((recipeCents / product.priceCents) * 100)}% del precio</>
              )}
            </p>
          </div>
          {ingredients.length === 0 && (
            <Notice kind="warn">
              Aún no hay ingredientes. Agrégalos en Ingredientes, recetas e inventario para armar la receta.
            </Notice>
          )}
          {lines.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#DFE5E8] text-xs text-[#48606A]">
                    <th scope="col" className="py-2 pr-2 text-left font-semibold">
                      Ingrediente
                    </th>
                    <th scope="col" className="px-2 py-2 text-left font-semibold">
                      Cantidad × 1
                    </th>
                    {columns
                      .filter((n) => n !== 1)
                      .map((n) => (
                        <th
                          key={n}
                          scope="col"
                          className="whitespace-nowrap px-2 py-2 text-right font-semibold"
                        >
                          × {n}
                          <button
                            type="button"
                            aria-label={`Quitar columna por ${n}`}
                            onClick={() => edit(setColumns)(columns.filter((c) => c !== n))}
                            className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded align-middle hover:bg-[#FFF2F2] hover:text-[#9B1C1C]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </th>
                      ))}
                    <th scope="col" className="hidden px-2 py-2 text-right font-semibold sm:table-cell">
                      Costo
                    </th>
                    <th scope="col">
                      <span className="sr-only">Quitar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {resolved.map(({ line, info }, index) => {
                    const patch = (change: Partial<DraftLine>) =>
                      editLines(lines.map((l) => (l.key === line.key ? { ...l, ...change } : l)));
                    return (
                      <tr key={line.key} className="border-b border-[#EDF1F3] last:border-0">
                        <td className="min-w-[150px] py-2 pr-2">
                          <select
                            aria-label={`Ingrediente ${index + 1}`}
                            value={line.source}
                            onChange={(e) => {
                              const source = e.target.value;
                              const unit = resolve({ ...line, source }).baseUnit;
                              patch({ source, unit });
                            }}
                            className={INPUT}
                          >
                            <option value="">Elige un ingrediente</option>
                            {line.source && info.name === 'Ingrediente de otra sucursal' && (
                              <option value={line.source}>{info.name}</option>
                            )}
                            <optgroup label="Ingredientes">
                              {sortedIngredients.map((i) => (
                                <option key={i.id} value={`ing:${i.id}`}>
                                  {i.name}
                                </option>
                              ))}
                            </optgroup>
                            {subRecipes.length > 0 && (
                              <optgroup label="Subrecetas">
                                {subRecipes.map((s) => (
                                  <option key={s.id} value={`sub:${s.id}`}>
                                    {s.name}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <span className="flex min-w-[140px] gap-1">
                            <input
                              inputMode="decimal"
                              aria-label={`Cantidad de ${info.name || 'ingrediente'}`}
                              value={line.quantity}
                              onChange={(e) => patch({ quantity: e.target.value })}
                              className={`${INPUT} text-right tabular-nums`}
                            />
                            <select
                              aria-label={`Unidad de ${info.name || 'ingrediente'}`}
                              value={line.unit}
                              onChange={(e) => patch({ unit: e.target.value as InventoryInputUnit })}
                              className={`${INPUT} !w-[68px] shrink-0 px-1.5`}
                            >
                              {UNITS[info.baseUnit].map((u) => (
                                <option key={u}>{u}</option>
                              ))}
                            </select>
                          </span>
                        </td>
                        {columns
                          .filter((n) => n !== 1)
                          .map((n) => (
                            <td key={n} className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                              {shortQuantity(info.quantityBase * n, info.baseUnit)}
                            </td>
                          ))}
                        <td className="hidden px-2 py-2 text-right tabular-nums sm:table-cell">
                          {formatMxn(info.costCents)}
                        </td>
                        <td className="py-2">
                          <button
                            type="button"
                            aria-label={`Quitar ${info.name || 'ingrediente'}`}
                            onClick={() => editLines(lines.filter((l) => l.key !== line.key))}
                            className={`${ICON_BUTTON} text-[#9B1C1C]`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                editLines([...lines, { key: nextKey.current++, source: '', quantity: '', unit: 'g' }])
              }
              className={BUTTON.plain}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Ingrediente
            </button>
            <PickSeveralButton
              onClick={() => setDialog('pick')}
              disabled={ingredients.length === 0 && subRecipes.length === 0}
            />
            {lines.length > 0 && columns.length < 8 && (
              <button type="button" onClick={() => setDialog('column')} className={BUTTON.plain}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Columna
              </button>
            )}
          </div>
        </section>

        <section className={CARD}>
          <h3 className="mb-3 text-base font-bold">Detalles de elaboración</h3>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Tiempo de preparación" hint="Minutos">
              <input
                type="number"
                min={0}
                value={prep}
                onChange={(e) => edit(setPrep)(e.target.value)}
                className={INPUT}
              />
            </Field>
            <Field label="Tiempo de cocción" hint="Minutos">
              <input
                type="number"
                min={0}
                value={cook}
                onChange={(e) => edit(setCook)(e.target.value)}
                className={INPUT}
              />
            </Field>
            <Field label="Porción" hint="Para cuántos rinde o cuánto pesa">
              <input {...text('portion')} placeholder="1 pizza de 8 rebanadas" className={INPUT} />
            </Field>
          </div>
        </section>

        <section className={CARD}>
          <h3 className="mb-3 text-base font-bold">Procedimiento</h3>
          <ol className="space-y-2">
            {steps.map((step, index) => (
              <li key={step.key} className="flex items-start gap-1 sm:gap-2">
                <span className="flex h-11 w-6 shrink-0 items-center font-bold text-[#103D40]">
                  {index + 1}.
                </span>
                <textarea
                  rows={2}
                  aria-label={`Paso ${index + 1}`}
                  value={step.text}
                  autoFocus={step.text === '' && index === steps.length - 1}
                  onChange={(e) =>
                    editSteps(
                      steps.map((s) => (s.key === step.key ? { ...s, text: e.target.value } : s)),
                    )
                  }
                  className={TEXTAREA}
                />
                <div className="flex shrink-0 flex-col sm:flex-row">
                  <button
                    type="button"
                    disabled={index === 0}
                    aria-label={`Subir paso ${index + 1}`}
                    onClick={() => move(index, -1)}
                    className={ICON_BUTTON}
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={index === steps.length - 1}
                    aria-label={`Bajar paso ${index + 1}`}
                    onClick={() => move(index, 1)}
                    className={ICON_BUTTON}
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Eliminar paso ${index + 1}`}
                    onClick={() => editSteps(steps.filter((s) => s.key !== step.key))}
                    className={`${ICON_BUTTON} text-[#9B1C1C]`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => editSteps([...steps, { key: nextKey.current++, text: '' }])}
            className={`${BUTTON.plain} ${steps.length ? 'mt-3' : ''}`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nuevo paso
          </button>
        </section>

        <section className={CARD}>
          <Field label="Presentación" hint="Cómo se sirve: plato, guarnición, decoración.">
            <textarea rows={3} {...text('presentation')} className={TEXTAREA} />
          </Field>
        </section>

        <details className={CARD}>
          <summary className="min-h-[24px] cursor-pointer text-base font-bold">Más detalles</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Equipo y utensilios">
              <textarea rows={2} {...text('equipment')} className={TEXTAREA} />
            </Field>
            <Field label="Conservación">
              <textarea rows={2} {...text('storage')} className={TEXTAREA} />
            </Field>
            <Field label="Alérgenos">
              <textarea rows={2} {...text('allergens')} className={TEXTAREA} />
            </Field>
            <Field label="Notas">
              <textarea rows={2} {...text('notes')} className={TEXTAREA} />
            </Field>
            <Field
              label="Rendimiento de la receta (%)"
              hint="100 si no hay merma al cocinar; 90 si se pierde el 10%."
            >
              <input
                type="number"
                min={1}
                max={100}
                value={yieldPercent}
                onChange={(e) => edit(setYieldPercent)(e.target.value)}
                className={INPUT}
              />
            </Field>
          </div>
        </details>

        {error && <Notice kind="error">{error}</Notice>}
        <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-[#DFE5E8] bg-white px-4 py-3 sm:mx-0 sm:rounded-xl sm:border">
          <button type="button" onClick={close} disabled={busy} className={BUTTON.plain}>
            Cancelar
          </button>
          <button type="submit" disabled={busy} className={BUTTON.primary}>
            {busy ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
      {dialog === 'pick' && (
        <IngredientPicker
          ingredients={ingredients}
          subRecipes={subRecipes}
          used={resolved.map(({ info }) => info)}
          onClose={() => setDialog(null)}
          onAdd={(picked) =>
            editLines([
              // Los renglones que se quedaron sin ingrediente ya no hacen falta
              ...lines.filter((l) => l.source),
              ...picked.map((l) => ({
                key: nextKey.current++,
                source: `${l.kind === 'ingredient' ? 'ing' : 'sub'}:${l.refId}`,
                quantity: l.quantity,
                unit: l.unit,
              })),
            ])
          }
        />
      )}
      {dialog === 'column' && (
        <FormDialog
          title="Agregar columna"
          submitLabel="Agregar"
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            const n = Math.round(Number(factor.replace(',', '.')) * 100) / 100;
            if (!(n > 0 && n <= 1000)) throw new Error('Escribe un número entre 0.01 y 1000.');
            edit(setColumns)([...new Set([...columns, n])].sort((a, b) => a - b));
            setFactor('');
          }}
        >
          <Field
            label="Multiplicar la receta por"
            hint="Por ejemplo 10 para ver las cantidades de diez piezas."
          >
            <input
              required
              autoFocus
              inputMode="decimal"
              value={factor}
              onChange={(e) => setFactor(e.target.value)}
              className={INPUT}
            />
          </Field>
        </FormDialog>
      )}
      {dialog === 'leave' && (
        <FormDialog
          title="Salir sin guardar"
          submitLabel="Salir sin guardar"
          dismissLabel="Seguir editando"
          danger
          onClose={() => setDialog(null)}
          onSubmit={async () => onClose()}
        >
          <p className="text-sm">Los cambios de esta ficha se perderán.</p>
        </FormDialog>
      )}
    </>
  );
}
