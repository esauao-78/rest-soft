'use client';

import { useState } from 'react';
import { Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import {
  INVENTORY_UNIT_LABELS,
  formatMxn,
  tracksStock,
  type InventoryIngredient,
  type InventoryInputUnit,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import {
  UNITS_OF,
  bigUnit,
  costPerMajorCents,
  inUnit,
  parseQuantity,
} from '@/lib/inventory-units';
import { matchesText, parseMoney } from '@/lib/suite';
import { shortQuantity } from '@/lib/technical-sheet';
import {
  BUTTON,
  Badge,
  DataTable,
  ExportButton,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  MoneyInput,
  Notice,
  Toggle,
  Toolbar,
  requireMoney,
  type Column,
} from '@/components/suite/kit';

const NEW_CATEGORY = '__nueva__';

export const categoryOf = (ing: InventoryIngredient) => ing.category?.trim() || 'General';
export const categoriesOf = (list: readonly InventoryIngredient[]) =>
  [...new Set(list.map(categoryOf))].sort((a, b) => a.localeCompare(b, 'es'));

const costLabel = (ing: InventoryIngredient) =>
  `${formatMxn(ing.avgCostPerMajorUnitCents)} / ${bigUnit(ing.baseUnit)}`;

export function IngredientsTab({
  branchId,
  ingredients,
  categories,
  loading,
  onDone,
}: {
  branchId: string;
  ingredients: InventoryIngredient[];
  /** Todas las de la sucursal, también las que aún no se usan */
  categories: string[];
  loading: boolean;
  onDone: (message: string) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [control, setControl] = useState('');
  const [editing, setEditing] = useState<InventoryIngredient | 'new' | null>(null);
  const [removing, setRemoving] = useState<InventoryIngredient | null>(null);
  const [managing, setManaging] = useState(false);

  const rows = ingredients.filter(
    (i) =>
      matchesText(search, i.name, i.sku, i.category) &&
      (!category || categoryOf(i) === category) &&
      (!control || (control === 'si') === tracksStock(i)),
  );
  const columns: Array<Column<InventoryIngredient>> = [
    {
      label: 'Ingrediente',
      value: (i) => i.name,
      render: (i) => (
        <>
          {i.name}
          <span className="block text-xs font-normal text-[#48606A]">
            {i.sku}
            <span className="md:hidden">
              {' '}
              · {costLabel(i)} · {categoryOf(i)}
            </span>
          </span>
        </>
      ),
    },
    { label: 'Categoría', value: categoryOf, wide: true },
    { label: 'Se mide en', value: (i) => bigUnit(i.baseUnit), wide: true },
    {
      label: 'Costo',
      value: (i) => i.avgCostPerMajorUnitCents / 100,
      render: costLabel,
      right: true,
      wide: true,
    },
    {
      label: 'Merma',
      value: (i) => i.wastePercent ?? 0,
      render: (i) => `${i.wastePercent ?? 0}%`,
      right: true,
      wide: true,
    },
    {
      label: 'Control de inventario',
      value: (i) => (tracksStock(i) ? 'Sí' : 'No'),
      render: (i) =>
        tracksStock(i) ? (
          <Badge tone="ok">Con control</Badge>
        ) : (
          <Badge tone="muted">Solo costo</Badge>
        ),
      wide: true,
    },
  ];

  return (
    <div className="space-y-4">
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar ingrediente' }}
        onClear={
          category || control
            ? () => {
                setCategory('');
                setControl('');
              }
            : undefined
        }
        actions={
          <>
            <ExportButton name="ingredientes" rows={rows} columns={columns} />
            <button type="button" onClick={() => setManaging(true)} className={BUTTON.plain}>
              <Tags className="h-4 w-4" aria-hidden="true" />
              Agregar categoría
            </button>
            <button type="button" onClick={() => setEditing('new')} className={BUTTON.primary}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nuevo ingrediente
            </button>
          </>
        }
      >
        <FilterSelect
          label="Categoría"
          all="Todas"
          value={category}
          onChange={setCategory}
          options={categories.map((c) => [c, c] as const)}
        />
        <FilterSelect
          label="Control de inventario"
          value={control}
          onChange={setControl}
          options={[
            ['si', 'Con control'],
            ['no', 'Solo costo'],
          ]}
        />
      </Toolbar>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(i) => i.id}
        rowLabel={(i) => i.name}
        onSelect={(key) => setEditing(ingredients.find((i) => i.id === key) ?? null)}
        loading={loading}
        empty={
          ingredients.length === 0
            ? 'Agrega lo que compras para cocinar. Con su costo, Restia calcula cuánto te cuesta cada receta.'
            : 'Ningún ingrediente coincide con tu búsqueda.'
        }
      />
      {editing && (
        <IngredientDialog
          key={editing === 'new' ? 'new' : editing.id}
          branchId={branchId}
          ingredient={editing === 'new' ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onDone={onDone}
          onRemove={(ing) => {
            setEditing(null);
            setRemoving(ing);
          }}
        />
      )}
      {managing && (
        <CategoriesDialog
          branchId={branchId}
          categories={categories}
          ingredients={ingredients}
          onClose={() => setManaging(false)}
          onDone={async (message) => {
            setCategory('');
            await onDone(message);
          }}
        />
      )}
      {removing && (
        <FormDialog
          title={`¿Eliminar ${removing.name}?`}
          submitLabel="Eliminar"
          danger
          onClose={() => setRemoving(null)}
          onSubmit={async () => {
            await apiClient.deleteIngredient(branchId, removing.id);
            await onDone(`Se eliminó ${removing.name}.`);
          }}
        >
          <p className="text-sm">
            Se quita de esta sucursal junto con su existencia. Si alguna receta lo usa, primero hay
            que quitarlo de ahí.
          </p>
        </FormDialog>
      )}
    </div>
  );
}

function CategoriesDialog({
  branchId,
  categories,
  ingredients,
  onClose,
  onDone,
}: {
  branchId: string;
  categories: string[];
  ingredients: InventoryIngredient[];
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const uses = (category: string) => ingredients.filter((i) => categoryOf(i) === category).length;
  const count = (n: number) => `${n} ${n === 1 ? 'ingrediente' : 'ingredientes'}`;

  if (removing) {
    return (
      <FormDialog
        key="eliminar"
        title={`¿Eliminar la categoría ${removing}?`}
        submitLabel="Eliminar"
        danger
        onClose={onClose}
        onSubmit={async () => {
          await apiClient.deleteIngredientCategory(branchId, removing);
          await onDone(`Se eliminó la categoría ${removing}.`);
        }}
      >
        <p className="text-sm">
          {uses(removing) > 0
            ? `No se borra ningún ingrediente: ${count(uses(removing))} de esta categoría ${uses(removing) === 1 ? 'pasa' : 'pasan'} a General.`
            : 'Ningún ingrediente la usa.'}
        </p>
      </FormDialog>
    );
  }
  return (
    <FormDialog
      key="lista"
      title="Categorías de ingredientes"
      submitLabel={renaming ? 'Cambiar nombre' : 'Agregar'}
      dismissLabel="Cerrar"
      onClose={onClose}
      onSubmit={async () => {
        const next = name.trim();
        await apiClient.saveIngredientCategory(branchId, next, renaming ?? undefined);
        await onDone(
          renaming
            ? `La categoría ${renaming} ahora se llama ${next}.`
            : `Se agregó la categoría ${next}.`,
        );
      }}
    >
      <Field label={renaming ? `Nuevo nombre para ${renaming}` : 'Nueva categoría'}>
        <input
          key={renaming ?? 'nueva'}
          autoFocus
          required
          minLength={2}
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ej. Mariscos"
          className={INPUT}
        />
      </Field>
      {renaming && (
        <button
          type="button"
          onClick={() => {
            setRenaming(null);
            setName('');
          }}
          className={BUTTON.plain}
        >
          Mejor agregar una nueva
        </button>
      )}
      <ul className="divide-y divide-[#EDF1F3] rounded-lg border border-[#DFE5E8]">
        {categories.map((category) => (
          <li key={category} className="flex min-h-[48px] items-center gap-1 pl-3 text-sm">
            <span className="min-w-0 flex-1 break-words">
              <span className="font-semibold">{category}</span>
              <span className="block text-xs text-[#48606A]">{count(uses(category))}</span>
            </span>
            {category !== 'General' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setRenaming(category);
                    setName(category);
                  }}
                  aria-label={`Cambiar nombre de ${category}`}
                  className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setRemoving(category)}
                  aria-label={`Eliminar ${category}`}
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </FormDialog>
  );
}

function IngredientDialog({
  branchId,
  ingredient,
  categories,
  onClose,
  onDone,
  onRemove,
}: {
  branchId: string;
  ingredient: InventoryIngredient | null;
  categories: string[];
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
  onRemove: (ingredient: InventoryIngredient) => void;
}) {
  const initialUnit = ingredient ? bigUnit(ingredient.baseUnit) : 'kg';
  const initialWaste = ingredient?.wastePercent ?? 0;
  const initialPrice = ingredient
    ? ((ingredient.avgCostPerMajorUnitCents * (1 - initialWaste / 100)) / 100).toFixed(2)
    : '';
  const [name, setName] = useState(ingredient?.name ?? '');
  const [category, setCategory] = useState(ingredient ? categoryOf(ingredient) : 'General');
  const [newCategory, setNewCategory] = useState('');
  const [unit, setUnit] = useState<InventoryInputUnit>(initialUnit);
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState(initialPrice);
  const [waste, setWaste] = useState(String(initialWaste));
  const [track, setTrack] = useState(ingredient ? tracksStock(ingredient) : true);
  const [stock, setStock] = useState('');
  const [min, setMin] = useState(
    ingredient ? String(inUnit(ingredient.minStockBaseQty, initialUnit)) : '',
  );

  const bought = parseQuantity(quantity);
  const wastePercent = Math.min(95, parseQuantity(waste) ?? 0);
  // Sin tocar el costo se conserva el promedio exacto que dejaron las compras
  const sameCost =
    ingredient !== null &&
    unit === initialUnit &&
    quantity === '1' &&
    price === initialPrice &&
    wastePercent === initialWaste;
  const cost = sameCost
    ? ingredient.avgCostPerMajorUnitCents
    : costPerMajorCents(parseMoney(price) ?? 0, bought ?? 0, unit, wastePercent);
  const major = unit === 'g' ? 'kg' : unit === 'ml' ? 'L' : unit;
  const units = ingredient
    ? UNITS_OF[ingredient.baseUnit]
    : (Object.keys(INVENTORY_UNIT_LABELS) as InventoryInputUnit[]);

  const save = async () => {
    if (name.trim().length < 2) throw new Error('Escribe el nombre del ingrediente.');
    const picked = category === NEW_CATEGORY ? newCategory.trim() : category;
    if (picked.length < 2) throw new Error('Escribe el nombre de la nueva categoría.');
    if (!bought) throw new Error('Escribe cuánto compras por ese precio.');
    requireMoney(parseMoney(price), 'cuánto pagas', true);
    const initial = stock.trim() === '' ? 0 : parseQuantity(stock);
    const minimum = min.trim() === '' ? 0 : parseQuantity(min);
    if (track && (initial === null || minimum === null)) {
      throw new Error('Revisa las cantidades del inventario.');
    }
    await apiClient.upsertIngredient(branchId, {
      id: ingredient?.id,
      name: name.trim(),
      category: picked,
      quantityInput: track ? (initial ?? 0) : 0,
      unit,
      minStockInput: minimum ?? 0,
      minStockUnit: unit,
      wastePercent,
      avgCostPerMajorUnitCents: cost,
      trackStock: track,
    });
    await onDone(`Se guardó ${name.trim()}.`);
  };

  return (
    <FormDialog
      title={ingredient ? ingredient.name : 'Nuevo ingrediente'}
      submitLabel="Guardar"
      onSubmit={save}
      onClose={onClose}
    >
      <Field label="Nombre">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ej. Camarón cristal"
          className={INPUT}
        />
      </Field>
      <Field label="Categoría">
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={INPUT}>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value={NEW_CATEGORY}>+ Nueva categoría…</option>
        </select>
      </Field>
      {category === NEW_CATEGORY && (
        <Field label="Nombre de la nueva categoría">
          <input
            autoFocus
            required
            minLength={2}
            maxLength={40}
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            placeholder="Ej. Mariscos"
            className={INPUT}
          />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Compras">
          <input
            required
            inputMode="decimal"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Unidad">
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as InventoryInputUnit)}
            className={INPUT}
          >
            {units.map((u) => (
              <option key={u} value={u}>
                {INVENTORY_UNIT_LABELS[u]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Por este precio">
          <MoneyInput value={price} onChange={setPrice} />
        </Field>
        <Field label="Merma al limpiar (%)">
          <input
            inputMode="decimal"
            value={waste}
            onChange={(e) => setWaste(e.target.value)}
            className={INPUT}
          />
        </Field>
      </div>
      <p className="rounded-lg bg-[#F6F7F9] px-3 py-2.5 text-sm">
        Costo para tus recetas:{' '}
        <strong>
          {formatMxn(cost)} por {major}
        </strong>
      </p>
      <div className="space-y-3 rounded-lg border border-[#DFE5E8] px-3 py-2">
        <Toggle label="Controlar inventario" checked={track} onChange={setTrack} />
        {track ? (
          <div className="grid grid-cols-2 gap-3 pb-1">
            {ingredient ? (
              <div className="text-sm font-semibold">
                Existencia
                <p className="mt-1 flex h-11 items-center font-normal">
                  {shortQuantity(ingredient.onHandBaseQty, ingredient.baseUnit)}
                </p>
              </div>
            ) : (
              <Field label={`Existencia actual (${unit})`}>
                <input
                  inputMode="decimal"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  placeholder="0"
                  className={INPUT}
                />
              </Field>
            )}
            <Field label={`Avisar al llegar a (${unit})`}>
              <input
                inputMode="decimal"
                value={min}
                onChange={(e) => setMin(e.target.value)}
                placeholder="0"
                className={INPUT}
              />
            </Field>
          </div>
        ) : (
          <p className="pb-2 text-xs text-[#48606A]">
            Solo cuenta para el costo de tus recetas: no se descuenta al vender ni avisa cuando se
            acaba.
          </p>
        )}
      </div>
      {ingredient && track && !tracksStock(ingredient) && (
        <Notice kind="warn">Después de guardar, haz un conteo físico para poner su existencia.</Notice>
      )}
      {ingredient && (
        <button type="button" onClick={() => onRemove(ingredient)} className={BUTTON.danger}>
          Eliminar ingrediente
        </button>
      )}
    </FormDialog>
  );
}
