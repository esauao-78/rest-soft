'use client';

import { useRef, useState } from 'react';
import { ListChecks } from 'lucide-react';
import type { InventoryIngredient, InventoryInputUnit, SubRecipe } from '@mesa-norte/contracts';
import { UNITS_OF, parseQuantity } from '@/lib/inventory-units';
import { groupByCategory } from '@/lib/recipes';
import { matchesText } from '@/lib/suite';
import { BUTTON, FormDialog, INPUT } from '@/components/suite/kit';

export interface PickedLine {
  kind: 'ingredient' | 'subrecipe';
  refId: string;
  quantity: string;
  unit: InventoryInputUnit;
}

const keyOf = (kind: PickedLine['kind'], refId: string) => `${kind}:${refId}`;

/**
 * Ventana para marcar varios ingredientes a la vez con su cantidad.
 * Va fuera del formulario de la receta: la ventana trae el suyo.
 */
export function IngredientPicker({
  ingredients,
  subRecipes = [],
  used,
  onAdd,
  onClose,
}: {
  ingredients: readonly InventoryIngredient[];
  subRecipes?: readonly SubRecipe[];
  /** Lo que ya lleva la receta */
  used: ReadonlyArray<{ kind: PickedLine['kind']; refId: string }>;
  onAdd: (lines: PickedLine[]) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<PickedLine[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const usedKeys = new Set(used.map((l) => keyOf(l.kind, l.refId)));
  const find = (key: string) => picked.find((l) => keyOf(l.kind, l.refId) === key);

  const groups = [
    ...groupByCategory(ingredients).map(([title, list]) => ({
      title,
      items: list.map((i) => ({
        kind: 'ingredient' as const,
        id: i.id,
        name: i.name,
        base: i.baseUnit,
      })),
    })),
    {
      title: 'Subrecetas',
      items: subRecipes.map((s) => ({
        kind: 'subrecipe' as const,
        id: s.id,
        name: s.name,
        base: s.yieldUnit,
      })),
    },
  ]
    .map((g) => ({ ...g, items: g.items.filter((i) => matchesText(search, i.name, g.title)) }))
    .filter((g) => g.items.length > 0);
  const found = groups.flatMap((g) => g.items);
  type Item = (typeof found)[number];

  const toggle = (item: Item) => {
    const key = keyOf(item.kind, item.id);
    setPicked((prev) =>
      prev.some((l) => keyOf(l.kind, l.refId) === key)
        ? prev.filter((l) => keyOf(l.kind, l.refId) !== key)
        : [...prev, { kind: item.kind, refId: item.id, quantity: '', unit: item.base }],
    );
  };
  const patch = (key: string, change: Partial<PickedLine>) =>
    setPicked((prev) =>
      prev.map((l) => (keyOf(l.kind, l.refId) === key ? { ...l, ...change } : l)),
    );

  return (
    <FormDialog
      title="Elegir ingredientes"
      submitLabel={picked.length > 0 ? `Agregar ${picked.length}` : 'Agregar'}
      onClose={onClose}
      onSubmit={async () => {
        if (picked.length === 0) throw new Error('Marca al menos un ingrediente.');
        const lines = picked.map((line) => {
          const quantity = parseQuantity(line.quantity);
          if (!quantity) {
            // El que falta puede estar oculto por la búsqueda
            setSearch('');
            const source = line.kind === 'ingredient' ? ingredients : subRecipes;
            throw new Error(
              `Escribe la cantidad de ${source.find((s) => s.id === line.refId)?.name ?? 'cada uno'}.`,
            );
          }
          return { ...line, quantity: String(quantity) };
        });
        onAdd(lines);
      }}
    >
      <div className="sticky -top-4 z-10 -mx-5 -mt-4 space-y-1 border-b border-[#DFE5E8] bg-white px-5 py-3">
        <input
          ref={searchRef}
          type="search"
          aria-label="Buscar ingrediente"
          placeholder="Buscar ingrediente o categoría"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const only = found.length === 1 ? found[0]! : null;
            if (!only) return;
            const key = keyOf(only.kind, only.id);
            if (!usedKeys.has(key) && !find(key)) toggle(only);
          }}
          className={INPUT}
        />
        <p className="text-xs text-[#48606A]">
          Marca los que lleva la receta y escribe cuánto usa cada uno.
        </p>
      </div>
      {groups.map((group) => (
        <fieldset key={group.title}>
          <legend className="text-xs font-bold text-[#48606A]">{group.title}</legend>
          <ul className="divide-y divide-[#EDF1F3]">
            {group.items.map((item) => {
              const key = keyOf(item.kind, item.id);
              const line = find(key);
              const already = usedKeys.has(key);
              return (
                <li key={key} className="flex min-h-[48px] items-center gap-2 py-1">
                  <label
                    className={`flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-sm ${
                      already ? 'text-[#48606A]' : 'cursor-pointer font-semibold'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={already}
                      checked={already || Boolean(line)}
                      onChange={() => toggle(item)}
                      className="h-5 w-5 shrink-0 accent-[#103D40]"
                    />
                    <span className="min-w-0 break-words">
                      {item.name}
                      {already && <span className="block text-xs">Ya está en la receta</span>}
                    </span>
                  </label>
                  {line && (
                    <span className="flex shrink-0 gap-1">
                      <input
                        autoFocus
                        inputMode="decimal"
                        aria-label={`Cantidad de ${item.name}`}
                        placeholder="Cant."
                        value={line.quantity}
                        onChange={(e) => patch(key, { quantity: e.target.value })}
                        onKeyDown={(e) => {
                          // Enter sigue con el siguiente en vez de cerrar la ventana
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          setSearch('');
                          searchRef.current?.focus();
                        }}
                        className={`${INPUT} !w-20 text-right tabular-nums`}
                      />
                      <select
                        aria-label={`Unidad de ${item.name}`}
                        value={line.unit}
                        onChange={(e) =>
                          patch(key, { unit: e.target.value as InventoryInputUnit })
                        }
                        className={`${INPUT} !w-[68px] px-1.5`}
                      >
                        {UNITS_OF[item.base].map((u) => (
                          <option key={u}>{u}</option>
                        ))}
                      </select>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
      {found.length === 0 && (
        <p className="text-sm text-[#48606A]">
          {search ? 'Nada coincide con tu búsqueda.' : 'Primero agrega tus ingredientes.'}
        </p>
      )}
    </FormDialog>
  );
}

export function PickSeveralButton({
  onClick,
  disabled = false,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={BUTTON.plain}>
      <ListChecks className="h-4 w-4" aria-hidden="true" />
      Elegir varios
    </button>
  );
}
