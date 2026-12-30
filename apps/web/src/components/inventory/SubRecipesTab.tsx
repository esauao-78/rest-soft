'use client';

import { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import {
  INVENTORY_UNIT_LABELS,
  computeIngredientLineCostCents,
  convertToBaseUnit,
  formatBaseQuantity,
  formatMxn,
  type InventoryIngredient,
  type InventoryInputUnit,
  type SubRecipe,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { groupByCategory, subRecipeCostCents } from '@/lib/recipes';
import { Notice } from '@/components/suite/kit';
import { IngredientPicker, PickSeveralButton } from './IngredientPicker';

/** Lo que se prepara de antemano y se usa como insumo en las recetas */
export function SubRecipesTab({
  branchId,
  ingredients,
  subRecipes,
  onReload,
}: {
  branchId: string;
  ingredients: InventoryIngredient[];
  subRecipes: SubRecipe[];
  onReload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingSubRecipeId, setEditingSubRecipeId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [subRecipeSearch, setSubRecipeSearch] = useState('');
  const [expandedSubRecipeIds, setExpandedSubRecipeIds] = useState<string[]>([]);
  const [subName, setSubName] = useState('');
  const [subYieldQty, setSubYieldQty] = useState('1');
  const [subYieldUnit, setSubYieldUnit] = useState<InventoryInputUnit>('kg');
  const [subYieldPct, setSubYieldPct] = useState('100');
  const [subLineIngId, setSubLineIngId] = useState(ingredients[0]?.id ?? '');
  const [subLineQty, setSubLineQty] = useState('');
  const [subLineUnit, setSubLineUnit] = useState<InventoryInputUnit>(
    ingredients[0]?.baseUnit ?? 'g',
  );
  const [subLines, setSubLines] = useState<
    Array<{ ingredientId: string; quantityInput: string; unit: InventoryInputUnit }>
  >([]);

  const ingredientsByCategory = groupByCategory(ingredients);
  const query = subRecipeSearch.trim().toLowerCase();
  const found = subRecipes.filter((s) => s.name.toLowerCase().includes(query));

  const handleAddSubRecipeLine = () => {
    if (!subLineIngId) return;
    const qty = Number.parseFloat(subLineQty) || 0;
    if (qty <= 0) {
      setError('La cantidad del insumo en la subreceta debe ser mayor a 0.');
      return;
    }
    setError(null);
    setSubLines((prev) => [
      ...prev,
      { ingredientId: subLineIngId, quantityInput: subLineQty, unit: subLineUnit },
    ]);
  };

  const subDraftTotalCostCents = (() => {
    const raw = subLines.reduce((sum, l) => {
      const ing = ingredients.find((i) => i.id === l.ingredientId);
      if (!ing) return sum;
      const { baseQty } = convertToBaseUnit(
        Number.parseFloat(l.quantityInput) || 0,
        l.unit,
      );
      return sum + computeIngredientLineCostCents(ing, baseQty);
    }, 0);
    const yPct = Math.min(100, Math.max(1, Number.parseFloat(subYieldPct) || 100));
    return Math.round((raw * 100) / yPct);
  })();

  const handleSaveSubRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    if (subName.trim().length < 2) {
      setError('Escribe un nombre válido para la subreceta.');
      return;
    }
    if (subLines.length === 0) {
      setError('Agrega al menos un ingrediente a la subreceta.');
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const lines = subLines.map((l) => {
        const { baseQty } = convertToBaseUnit(
          Number.parseFloat(l.quantityInput) || 0,
          l.unit,
        );
        return { kind: 'ingredient' as const, refId: l.ingredientId, quantityBase: baseQty };
      });
      const yieldConverted = convertToBaseUnit(
        Number.parseFloat(subYieldQty) || 1,
        subYieldUnit,
      );
      await apiClient.saveSubRecipe(branchId, {
        id: editingSubRecipeId ?? undefined,
        name: subName.trim(),
        yieldBaseQty: Math.max(0.01, yieldConverted.baseQty),
        yieldUnit: yieldConverted.baseUnit,
        yieldPercent: Number.parseFloat(subYieldPct) || 100,
        lines,
      });
      const wasEdit = Boolean(editingSubRecipeId);
      setEditingSubRecipeId(null);
      setSubName('');
      setSubLines([]);
      await onReload();
      setNotice(
        `Subreceta ${wasEdit ? 'actualizada' : 'guardada'}. Ya aparece disponible dentro del menú de insumos al crear recetas de productos.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la subreceta.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartEditSubRecipe = (sr: SubRecipe) => {
    // En el celular el formulario queda arriba de la lista
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setEditingSubRecipeId(sr.id);
    setSubName(sr.name);
    setSubYieldQty(String(sr.yieldBaseQty));
    setSubYieldUnit(sr.yieldUnit);
    setSubYieldPct(String(sr.yieldPercent || 100));
    setSubLines(
      sr.lines
        .filter((l) => l.kind === 'ingredient')
        .map((l) => {
          const ing = ingredients.find((i) => i.id === l.refId);
          return {
            ingredientId: l.refId,
            quantityInput: String(l.quantityBase),
            unit: (ing?.baseUnit ?? 'g') as InventoryInputUnit,
          };
        }),
    );
    setError(null);
    setNotice(`Editando subreceta "${sr.name}".`);
  };

  const handleCancelEditSubRecipe = () => {
    setEditingSubRecipeId(null);
    setSubName('');
    setSubLines([]);
  };

  const handleDeleteSubRecipe = async (sr: SubRecipe) => {
    if (!branchId) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`¿Eliminar la subreceta "${sr.name}"?`)
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.deleteSubRecipe(branchId, sr.id);
      if (editingSubRecipeId === sr.id) handleCancelEditSubRecipe();
      await onReload();
      setNotice(`Subreceta "${sr.name}" eliminada.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la subreceta.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && <Notice kind="error">{error}</Notice>}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {picking && (
        <IngredientPicker
          ingredients={ingredients}
          used={subLines.map((l) => ({ kind: 'ingredient', refId: l.ingredientId }))}
          onClose={() => setPicking(false)}
          onAdd={(lines) => {
            setError(null);
            setSubLines((prev) => [
              ...prev,
              ...lines.map((l) => ({
                ingredientId: l.refId,
                quantityInput: l.quantity,
                unit: l.unit,
              })),
            ]);
          }}
        />
      )}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            <form
              onSubmit={(e) => void handleSaveSubRecipe(e)}
              className="space-y-3 rounded-xl border border-[#103D40]/30 bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-[#103D40]">
                  {editingSubRecipeId
                    ? 'Editando subreceta'
                    : 'Nueva subreceta (ej. Salsa Tampico, Arroz Avinagrado)'}
                </h2>
                {editingSubRecipeId && (
                  <button
                    type="button"
                    onClick={handleCancelEditSubRecipe}
                    className="rounded-lg border border-[#DFE5E8] bg-white px-2 py-0.5 text-[11px] font-bold text-[#48606A]"
                  >
                    Cancelar
                  </button>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="sm:col-span-3">
                  <input
                    type="text"
                    required
                    value={subName}
                    onChange={(e) => setSubName(e.target.value)}
                    placeholder="Nombre subreceta *"
                    aria-label="Nombre de la subreceta"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                  />
                </div>
                <label className="space-y-1">
                  <span className="block text-[11px] font-bold text-[#103D40]">
                    Cantidad ya preparada
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={subYieldQty}
                    onChange={(e) => setSubYieldQty(e.target.value)}
                    placeholder="Ej. 2"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-bold text-[#48606A]">Unidad</span>
                  <select
                    value={subYieldUnit}
                    onChange={(e) => setSubYieldUnit(e.target.value as InventoryInputUnit)}
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                  >
                    {(Object.keys(INVENTORY_UNIT_LABELS) as InventoryInputUnit[]).map((u) => (
                      <option key={u} value={u}>
                        {INVENTORY_UNIT_LABELS[u]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-bold text-[#48606A]">
                    Rendimiento %
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={subYieldPct}
                    onChange={(e) => setSubYieldPct(e.target.value)}
                    placeholder="100"
                    title="Rendimiento %"
                    className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#162A32]">Ingredientes que lleva:</span>
                <PickSeveralButton
                  onClick={() => setPicking(true)}
                  disabled={ingredients.length === 0}
                />
              </div>
              <div className="grid grid-cols-12 gap-1.5">
                <select
                  value={subLineIngId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSubLineIngId(nextId);
                    const found = ingredients.find((i) => i.id === nextId);
                    if (found) setSubLineUnit(found.baseUnit);
                  }}
                  className="col-span-12 h-9 sm:col-span-5 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                >
                  {ingredients.length === 0 ? (
                    <option value="">Crea insumos primero</option>
                  ) : (
                    ingredientsByCategory.map(([cat, list]) => (
                      <optgroup key={cat} label={cat}>
                        {list.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name} ({i.baseUnit})
                          </option>
                        ))}
                      </optgroup>
                    ))
                  )}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={subLineQty}
                  onChange={(e) => setSubLineQty(e.target.value)}
                  placeholder="Cant."
                  className="col-span-5 h-9 sm:col-span-3 rounded-lg border border-[#DFE5E8] bg-white px-2 font-mono text-xs font-bold"
                />
                <select
                  value={subLineUnit}
                  onChange={(e) => setSubLineUnit(e.target.value as InventoryInputUnit)}
                  className="col-span-3 h-9 sm:col-span-2 rounded-lg border border-[#DFE5E8] bg-white px-1 text-xs"
                >
                  <option value="g">g</option>
                  <option value="kg">kg</option>
                  <option value="ml">ml</option>
                  <option value="L">L</option>
                  <option value="pza">pza</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddSubRecipeLine}
                  disabled={!subLineIngId}
                  className="col-span-4 h-9 sm:col-span-2 rounded-lg bg-[#103D40] text-xs font-bold text-white disabled:opacity-50"
                >
                  + Insumo
                </button>
              </div>

              {subLines.length > 0 && (
                <ul className="space-y-1 text-xs">
                  {subLines.map((l, idx) => {
                    const ing = ingredients.find((i) => i.id === l.ingredientId);
                    return (
                      <li
                        key={`${l.ingredientId}-${idx}`}
                        className="flex items-center justify-between rounded-lg bg-[#F6F7F9] px-2.5 py-1.5"
                      >
                        <span>
                          <strong>{ing?.name ?? l.ingredientId}</strong> · {l.quantityInput}{' '}
                          {l.unit}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSubLines((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-[11px] font-bold text-red-700"
                        >
                          Quitar
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {(() => {
                const draftYield = convertToBaseUnit(
                  Number.parseFloat(subYieldQty) || 0,
                  subYieldUnit,
                );
                const costPerBaseUnitMxn =
                  draftYield.baseQty > 0
                    ? subDraftTotalCostCents / 100 / draftYield.baseQty
                    : 0;
                const majorLabel =
                  draftYield.baseUnit === 'g'
                    ? 'kg'
                    : draftYield.baseUnit === 'ml'
                      ? 'L'
                      : null;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5 text-[#48606A]">
                      <div>
                        Costo total subreceta:{' '}
                        <strong className="font-mono text-[#103D40]">
                          {formatMxn(subDraftTotalCostCents)}
                        </strong>
                      </div>
                      <div className="text-[11px]">
                        Costo por {draftYield.baseUnit}:{' '}
                        <strong className="font-mono text-[#103D40]">
                          ${costPerBaseUnitMxn.toFixed(4)} / {draftYield.baseUnit}
                        </strong>
                        {majorLabel && draftYield.baseQty > 0 && (
                          <span className="ml-1 font-mono text-[#48606A]">
                            (${(costPerBaseUnitMxn * 1000).toFixed(2)} / {majorLabel})
                          </span>
                        )}
                        <span className="ml-1 text-[10px] text-[#64748B]">
                          (Total ÷ cantidad ya preparada)
                        </span>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy || subLines.length === 0}
                      className="h-9 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white disabled:opacity-50"
                    >
                      Guardar subreceta
                    </button>
                  </div>
                );
              })()}
            </form>
        <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
          <h2 className="text-sm font-extrabold text-[#162A32]">Subrecetas ({subRecipes.length})</h2>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#48606A]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={subRecipeSearch}
                onChange={(e) => setSubRecipeSearch(e.target.value)}
                placeholder="Buscar subreceta por nombre..."
                aria-label="Buscar subreceta"
                className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] pl-8 pr-3 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              {found.length === 0 && (
                <p className="rounded-lg border border-dashed border-[#DFE5E8] p-4 text-center text-xs text-[#48606A]">
                  {subRecipes.length === 0
                    ? 'Aquí guardas lo que preparas de antemano, como salsas o arroz, para usarlo en tus recetas.'
                    : 'Ninguna subreceta coincide con tu búsqueda.'}
                </p>
              )}
              {found.map((s) => {
                  const isOpen = expandedSubRecipeIds.includes(s.id);
                  const subTotalCents = subRecipeCostCents(s, ingredients);
                  const subCostPerBaseMxn =
                    s.yieldBaseQty > 0 ? subTotalCents / 100 / s.yieldBaseQty : 0;
                  return (
                    <div
                      key={s.id}
                      className="overflow-hidden rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] text-xs"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setExpandedSubRecipeIds((prev) =>
                            prev.includes(s.id)
                              ? prev.filter((id) => id !== s.id)
                              : [...prev, s.id],
                          )
                        }
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-[#EDF2F4]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-extrabold text-[#162A32]">{s.name}</div>
                          <div className="text-[11px] text-[#48606A]">
                            Rinde {formatBaseQuantity(s.yieldBaseQty, s.yieldUnit)} ({s.yieldPercent}
                            %) · {s.lines.length} insumo(s) ·{' '}
                            <span className="font-mono font-bold text-[#103D40]">
                              ${subCostPerBaseMxn.toFixed(4)} / {s.yieldUnit}
                            </span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-bold text-[#103D40]">
                            {formatMxn(subTotalCents)}
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 text-[#48606A] transition-transform ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </div>
                      </button>

                      {isOpen && (
                        <div className="space-y-2 border-t border-[#DFE5E8] bg-white p-2.5">
                          <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[#162A32]">
                            {s.lines.map((l, idx) => {
                              const ing = ingredients.find((i) => i.id === l.refId);
                              return (
                                <li key={idx}>
                                  {ing?.name ?? l.refId}: {l.quantityBase} {ing?.baseUnit ?? ''}
                                </li>
                              );
                            })}
                          </ul>
                          <div className="flex flex-wrap gap-2 border-t border-[#DFE5E8] pt-1.5">
                            <button
                              type="button"
                              onClick={() => handleStartEditSubRecipe(s)}
                              disabled={busy}
                              className="h-7 rounded-lg border border-[#103D40] bg-white px-2.5 text-[11px] font-bold text-[#103D40] hover:bg-[#F0F7F7]"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSubRecipe(s)}
                              disabled={busy}
                              className="h-7 rounded-lg border border-red-300 bg-white px-2.5 text-[11px] font-bold text-red-700 hover:bg-red-50"
                            >
                              Eliminar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
      </div>
    </div>
  );
}
