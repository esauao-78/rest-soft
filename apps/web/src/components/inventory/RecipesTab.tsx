'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Plus, Search } from 'lucide-react';
import {
  INVENTORY_UNIT_LABELS,
  computeIngredientLineCostCents,
  convertToBaseUnit,
  formatBaseQuantity,
  formatMxn,
  type CatalogProduct,
  type InventoryIngredient,
  type InventoryInputUnit,
  type ProductRecipe,
  type SubRecipe,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { Notice } from '@/components/suite/kit';

interface Props {
  branchId: string;
  ingredients: InventoryIngredient[];
  subRecipes: SubRecipe[];
  recipes: ProductRecipe[];
  products: CatalogProduct[];
  onReload: () => Promise<void>;
}

export function RecipesTab({
  branchId,
  ingredients,
  subRecipes,
  recipes,
  products,
  onReload,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Creador / Editor de recetas de productos (soporta ingredientes agrupados por categoría + subrecetas)
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [recTargetProductId, setRecTargetProductId] = useState('new');
  const [recCustomName, setRecCustomName] = useState('');
  const [recRequiresPrep, setRecRequiresPrep] = useState(true);
  const [recYieldPct, setRecYieldPct] = useState('100');
  const [recLines, setRecLines] = useState<
    Array<{
      kind: 'ingredient' | 'subrecipe';
      refId: string;
      quantityInput: string;
      unit: InventoryInputUnit;
    }>
  >([]);
  const [recLineSelection, setRecLineSelection] = useState('');
  const [recLineQty, setRecLineQty] = useState('');
  const [recLineUnit, setRecLineUnit] = useState<InventoryInputUnit>('g');

  // Creador / Editor de subrecetas
  const [editingSubRecipeId, setEditingSubRecipeId] = useState<string | null>(null);
  const [recipeSearch, setRecipeSearch] = useState('');
  const [expandedRecipeIds, setExpandedRecipeIds] = useState<string[]>([]);
  const [subRecipeSearch, setSubRecipeSearch] = useState('');
  const [expandedSubRecipeIds, setExpandedSubRecipeIds] = useState<string[]>([]);
  const [subName, setSubName] = useState('');
  const [subYieldQty, setSubYieldQty] = useState('1');
  const [subYieldUnit, setSubYieldUnit] = useState<InventoryInputUnit>('kg');
  const [subYieldPct, setSubYieldPct] = useState('100');
  const [subLineIngId, setSubLineIngId] = useState('');
  const [subLineQty, setSubLineQty] = useState('');
  const [subLineUnit, setSubLineUnit] = useState<InventoryInputUnit>('g');
  const [subLines, setSubLines] = useState<
    Array<{ ingredientId: string; quantityInput: string; unit: InventoryInputUnit }>
  >([]);

  useEffect(() => {
    const first = ingredients[0]?.id;
    if (!first) return;
    setRecLineSelection((prev) => prev || `ing:${first}`);
    setSubLineIngId((prev) => prev || first);
  }, [ingredients]);

  // Agrupar ingredientes por categoría para los menús desplegables
  const ingredientsByCategory = (() => {
    const map = new Map<string, InventoryIngredient[]>();
    for (const ing of ingredients) {
      const cat = ing.category?.trim() || 'General';
      const arr = map.get(cat) ?? [];
      arr.push(ing);
      map.set(cat, arr);
    }
    return Array.from(map.entries());
  })();

  const computeSubRecipeTotalCostCents = (sub: SubRecipe): number => {
    let raw = 0;
    for (const l of sub.lines) {
      if (l.kind === 'ingredient') {
        const ing = ingredients.find((i) => i.id === l.refId);
        if (!ing) continue;
        raw += computeIngredientLineCostCents(ing, l.quantityBase);
      }
    }
    const yPct = Math.min(100, Math.max(1, sub.yieldPercent || 100));
    return Math.round((raw * 100) / yPct);
  };

  const handleAddRecipeLine = () => {
    if (!recLineSelection) return;
    const qty = Number.parseFloat(recLineQty) || 0;
    if (qty <= 0) {
      setError('La cantidad del insumo en la receta debe ser mayor a 0.');
      return;
    }
    const isSub = recLineSelection.startsWith('sub:');
    const refId = recLineSelection.replace(/^(ing:|sub:)/, '');
    setError(null);
    setRecLines((prev) => [
      ...prev,
      {
        kind: isSub ? 'subrecipe' : 'ingredient',
        refId,
        quantityInput: recLineQty,
        unit: recLineUnit,
      },
    ]);
  };

  const computeRecipeDraftLineCostCents = (line: {
    kind: 'ingredient' | 'subrecipe';
    refId: string;
    quantityInput: string;
    unit: InventoryInputUnit;
  }): number => {
    const { baseQty } = convertToBaseUnit(
      Number.parseFloat(line.quantityInput) || 0,
      line.unit,
    );
    if (line.kind === 'subrecipe') {
      const sub = subRecipes.find((s) => s.id === line.refId);
      if (!sub || sub.yieldBaseQty <= 0) return 0;
      const subTotalCents = computeSubRecipeTotalCostCents(sub);
      return Math.round((subTotalCents * baseQty) / sub.yieldBaseQty);
    }
    const ing = ingredients.find((i) => i.id === line.refId);
    if (!ing) return 0;
    return computeIngredientLineCostCents(ing, baseQty);
  };

  const recipeDraftTotalCostCents = (() => {
    const rawSum = recLines.reduce(
      (sum, l) => sum + computeRecipeDraftLineCostCents(l),
      0,
    );
    const yieldPct = Math.min(100, Math.max(1, Number.parseFloat(recYieldPct) || 100));
    return Math.round((rawSum * 100) / yieldPct);
  })();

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

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    if (recLines.length === 0) {
      setError('Agrega al menos un ingrediente o subreceta.');
      return;
    }
    const targetName =
      recTargetProductId === 'new'
        ? recCustomName.trim()
        : products.find((p) => p.id === recTargetProductId)?.name ?? '';
    if (targetName.length < 2) {
      setError('Escribe el nombre del producto para guardar la receta.');
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const lines = recLines.map((l) => {
        const { baseQty } = convertToBaseUnit(
          Number.parseFloat(l.quantityInput) || 0,
          l.unit,
        );
        return { kind: l.kind, refId: l.refId, quantityBase: baseQty };
      });
      const targetIdForApi = editingRecipeId ?? recTargetProductId;
      const res = await apiClient.saveProductRecipe(branchId, targetIdForApi, {
        recipeName: targetName,
        requiresPreparation: recRequiresPrep,
        yieldPercent: Number.parseFloat(recYieldPct) || 100,
        lines,
      });
      setEditingRecipeId(null);
      setRecTargetProductId('new');
      setRecCustomName('');
      setRecLines([]);
      await onReload();
      setNotice(
        `Receta "${res.recipe.recipeName ?? targetName}" ${editingRecipeId ? 'actualizada' : 'guardada'} (costo total: ${formatMxn(res.recipe.computedCostCents)}). Ya aparece en automático al crear un Nuevo producto.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la receta.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartEditRecipe = (rec: ProductRecipe) => {
    const linkedProd = products.find((p) => p.id === rec.productId);
    setEditingRecipeId(rec.productId);
    setRecTargetProductId(linkedProd ? linkedProd.id : 'new');
    setRecCustomName(linkedProd?.name ?? rec.recipeName ?? '');
    setRecRequiresPrep(rec.requiresPreparation);
    setRecYieldPct(String(rec.yieldPercent || 100));
    setRecLines(
      rec.lines.map((l) => {
        if (l.kind === 'subrecipe') {
          const sr = subRecipes.find((s) => s.id === l.refId);
          return {
            kind: 'subrecipe' as const,
            refId: l.refId,
            quantityInput: String(l.quantityBase),
            unit: (sr?.yieldUnit ?? 'g') as InventoryInputUnit,
          };
        }
        const ing = ingredients.find((i) => i.id === l.refId);
        return {
          kind: 'ingredient' as const,
          refId: l.refId,
          quantityInput: String(l.quantityBase),
          unit: (ing?.baseUnit ?? 'g') as InventoryInputUnit,
        };
      }),
    );
    setError(null);
    setNotice(
      `Editando receta "${linkedProd?.name ?? rec.recipeName ?? rec.productId}". Modifica insumos o cantidades y haz clic en Guardar cambios.`,
    );
  };

  const handleCancelEditRecipe = () => {
    setEditingRecipeId(null);
    setRecTargetProductId('new');
    setRecCustomName('');
    setRecLines([]);
    setRecRequiresPrep(true);
    setRecYieldPct('100');
  };

  const handleDeleteRecipe = async (rec: ProductRecipe) => {
    if (!branchId) return;
    const label =
      products.find((p) => p.id === rec.productId)?.name ??
      rec.recipeName ??
      rec.productId;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`¿Eliminar la receta "${label}"? Esta acción no borra tus ingredientes.`)
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.deleteProductRecipe(branchId, rec.productId);
      if (editingRecipeId === rec.productId) {
        handleCancelEditRecipe();
      }
      await onReload();
      setNotice(`Receta "${label}" eliminada correctamente.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la receta.');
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
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Fichas técnicas y subrecetas */}
        <section className="space-y-4 lg:col-span-6">
          <form
            onSubmit={(e) => void handleSaveRecipe(e)}
            className="space-y-3 rounded-xl border border-[#103D40]/30 bg-white p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#103D40]">
                {editingRecipeId
                  ? 'Editando receta de producto'
                  : 'Crear receta de producto (con costo automático total)'}
              </h2>
              {editingRecipeId && (
                <button
                  type="button"
                  onClick={handleCancelEditRecipe}
                  className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 py-1 text-[11px] font-bold text-[#48606A] hover:bg-white"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#48606A]">
                  Vincular a producto o crear nueva
                </label>
                <select
                  value={recTargetProductId}
                  onChange={(e) => setRecTargetProductId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  <option value="new">+ Nueva receta (escribir nombre abajo)</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      Catálogo: {p.name}
                    </option>
                  ))}
                </select>
              </div>
              {recTargetProductId === 'new' && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#48606A]">
                    Nombre del producto *
                  </label>
                  <input
                    type="text"
                    required
                    value={recCustomName}
                    onChange={(e) => setRecCustomName(e.target.value)}
                    placeholder="Ej. Rollo Especial de Camarón"
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                  />
                </div>
              )}
            </div>

            <div className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-3">
              <div className="mb-1.5 text-[11px] font-bold text-[#162A32]">
                Agregar insumos o subrecetas requeridos para 1 porción:
              </div>
              <div className="grid grid-cols-12 gap-1.5">
                <select
                  value={recLineSelection}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRecLineSelection(val);
                    if (val.startsWith('sub:')) {
                      const s = subRecipes.find((sr) => sr.id === val.slice(4));
                      if (s) setRecLineUnit(s.yieldUnit);
                    } else if (val.startsWith('ing:')) {
                      const found = ingredients.find((i) => i.id === val.slice(4));
                      if (found) setRecLineUnit(found.baseUnit);
                    }
                  }}
                  className="col-span-5 h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                >
                  {ingredients.length === 0 && subRecipes.length === 0 ? (
                    <option value="">Crea insumos o subrecetas primero</option>
                  ) : (
                    <>
                      {ingredientsByCategory.map(([cat, list]) => (
                        <optgroup key={cat} label={cat}>
                          {list.map((i) => (
                            <option key={i.id} value={`ing:${i.id}`}>
                              {i.name} ({i.baseUnit})
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      {subRecipes.length > 0 && (
                        <optgroup label="Subrecetas">
                          {subRecipes.map((s) => (
                            <option key={s.id} value={`sub:${s.id}`}>
                              [Subreceta] {s.name} ({s.yieldUnit})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </>
                  )}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={recLineQty}
                  onChange={(e) => setRecLineQty(e.target.value)}
                  placeholder="Cant. (ej. 0.5)"
                  className="col-span-3 h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 font-mono text-xs font-bold"
                />
                <select
                  value={recLineUnit}
                  onChange={(e) => setRecLineUnit(e.target.value as InventoryInputUnit)}
                  className="col-span-2 h-9 rounded-lg border border-[#DFE5E8] bg-white px-1 text-xs"
                >
                  <option value="g">g</option>
                  <option value="kg">kg</option>
                  <option value="ml">ml</option>
                  <option value="L">L</option>
                  <option value="pza">pza</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddRecipeLine}
                  disabled={!recLineSelection}
                  className="col-span-2 h-9 rounded-lg bg-[#103D40] text-xs font-bold text-white disabled:opacity-50"
                >
                  + Insumo
                </button>
              </div>

              {recLines.length > 0 && (
                <ul className="mt-2.5 space-y-1 text-xs">
                  {recLines.map((l, idx) => {
                    const label =
                      l.kind === 'subrecipe'
                        ? `[Subreceta] ${subRecipes.find((s) => s.id === l.refId)?.name ?? l.refId}`
                        : (ingredients.find((i) => i.id === l.refId)?.name ?? l.refId);
                    const lineCost = computeRecipeDraftLineCostCents(l);
                    return (
                      <li
                        key={`${l.kind}-${l.refId}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5"
                      >
                        <span>
                          <strong>{label}</strong> · {l.quantityInput} {l.unit}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#103D40]">
                            {formatMxn(lineCost)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRecLines((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-[11px] font-bold text-red-700 hover:underline"
                          >
                            Quitar
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-semibold text-emerald-950">
                  <input
                    type="checkbox"
                    checked={recRequiresPrep}
                    onChange={(e) => setRecRequiresPrep(e.target.checked)}
                  />
                  <span>Requiere preparación</span>
                </label>
                <label className="inline-flex items-center gap-1 font-semibold text-emerald-950">
                  <span>Rendimiento %:</span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={recYieldPct}
                    onChange={(e) => setRecYieldPct(e.target.value)}
                    className="h-7 w-14 rounded border border-emerald-300 bg-white px-1.5 font-mono text-xs"
                  />
                </label>
              </div>
              <div className="text-right">
                <span className="text-[11px] text-emerald-900">Costo total receta: </span>
                <strong className="font-mono text-sm text-[#103D40]">
                  {formatMxn(recipeDraftTotalCostCents)}
                </strong>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || recLines.length === 0}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#BD400D] px-4 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>
                {editingRecipeId
                  ? 'Guardar cambios de la receta'
                  : 'Guardar receta de producto'}
              </span>
            </button>
          </form>

          <div className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#162A32]">
                Fichas técnicas activas ({recipes.length})
              </h2>
              {recipes.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedRecipeIds((prev) =>
                      prev.length > 0 ? [] : recipes.map((r) => r.productId),
                    )
                  }
                  className="text-[11px] font-bold text-[#103D40] hover:underline"
                >
                  {expandedRecipeIds.length > 0 ? 'Contraer todas' : 'Expandir todas'}
                </button>
              )}
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#48606A]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={recipeSearch}
                onChange={(e) => setRecipeSearch(e.target.value)}
                placeholder="Buscar receta por nombre de platillo o insumo..."
                aria-label="Buscar receta"
                className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] pl-8 pr-3 text-xs"
              />
            </div>

            <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
              {(() => {
                const q = recipeSearch.trim().toLowerCase();
                const filteredRecipes = recipes.filter((rec) => {
                  if (!q) return true;
                  const prod = products.find((p) => p.id === rec.productId);
                  const title = (prod?.name ?? rec.recipeName ?? rec.productId).toLowerCase();
                  if (title.includes(q)) return true;
                  return rec.lines.some((l) => {
                    const refName =
                      l.kind === 'subrecipe'
                        ? (subRecipes.find((s) => s.id === l.refId)?.name ?? '')
                        : (ingredients.find((i) => i.id === l.refId)?.name ?? '');
                    return refName.toLowerCase().includes(q);
                  });
                });

                if (filteredRecipes.length === 0) {
                  return (
                    <div className="rounded-lg border border-dashed border-[#DFE5E8] p-4 text-center text-xs text-[#48606A]">
                      {q ? (
                        <>No se encontraron recetas que coincidan con &ldquo;{recipeSearch}&rdquo;.</>
                      ) : (
                        <>
                          Aún no hay recetas de producto guardadas en esta empresa.
                          {subRecipes.length > 0 && (
                            <>
                              {' '}
                              Tienes <strong>{subRecipes.length} subreceta(s)</strong> en el bloque de abajo.
                            </>
                          )}{' '}
                          Para crear una receta, agrega al menos un ingrediente con <strong>+ Insumo</strong> y presiona <strong>Guardar receta de producto</strong>.
                        </>
                      )}
                    </div>
                  );
                }

                return filteredRecipes.map((rec) => {
                  const prod = products.find((p) => p.id === rec.productId);
                  const title = prod?.name ?? rec.recipeName ?? rec.productId;
                  const isOpen = expandedRecipeIds.includes(rec.productId);
                  return (
                    <div
                      key={rec.productId}
                      className="overflow-hidden rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] text-xs"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setExpandedRecipeIds((prev) =>
                            prev.includes(rec.productId)
                              ? prev.filter((id) => id !== rec.productId)
                              : [...prev, rec.productId],
                          )
                        }
                        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-[#EDF2F4]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-extrabold text-[#162A32]">
                            {title}
                          </div>
                          <div className="text-[11px] text-[#48606A]">
                            {rec.lines.length} insumo(s) · Rend. {rec.yieldPercent}%
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-extrabold text-[#103D40] shadow-2xs">
                            {formatMxn(rec.computedCostCents)}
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
                        <div className="space-y-2 border-t border-[#DFE5E8] bg-white p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="rounded-full bg-[#EAF2FF] px-2.5 py-0.5 text-[10px] font-bold text-[#134B9A]">
                              {rec.requiresPreparation
                                ? 'Reserva al confirmar → Consume al preparar'
                                : 'Sin preparación → Consume al entregar'}
                            </span>
                            <span className="text-[11px] text-[#48606A]">
                              Rendimiento: {rec.yieldPercent}%
                            </span>
                          </div>
                          <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[#162A32]">
                            {rec.lines.map((l, idx) => {
                              if (l.kind === 'subrecipe') {
                                const sr = subRecipes.find((s) => s.id === l.refId);
                                return (
                                  <li key={idx}>
                                    [Subreceta] {sr?.name ?? l.refId}: {l.quantityBase}{' '}
                                    {sr?.yieldUnit ?? ''}
                                  </li>
                                );
                              }
                              const ing = ingredients.find((i) => i.id === l.refId);
                              return (
                                <li key={idx}>
                                  {ing?.name ?? l.refId}: {l.quantityBase} {ing?.baseUnit ?? ''}
                                </li>
                              );
                            })}
                          </ul>
                          <div className="flex flex-wrap gap-2 border-t border-[#DFE5E8] pt-2">
                            <button
                              type="button"
                              onClick={() => handleStartEditRecipe(rec)}
                              disabled={busy}
                              className="h-8 rounded-lg border border-[#103D40] bg-white px-3 text-[11px] font-bold text-[#103D40] hover:bg-[#F0F7F7]"
                            >
                              Editar receta
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteRecipe(rec)}
                              disabled={busy}
                              className="h-8 rounded-lg border border-red-300 bg-white px-3 text-[11px] font-bold text-red-700 hover:bg-red-50"
                            >
                              Eliminar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
            <h2 className="text-sm font-extrabold text-[#162A32]">
              Subrecetas sin ciclos ({subRecipes.length})
            </h2>

            <form
              onSubmit={(e) => void handleSaveSubRecipe(e)}
              className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#103D40]">
                  {editingSubRecipeId
                    ? 'Editando subreceta'
                    : 'Nueva subreceta (ej. Salsa Tampico, Arroz Avinagrado)'}
                </div>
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

              <div className="grid grid-cols-12 gap-1.5">
                <select
                  value={subLineIngId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSubLineIngId(nextId);
                    const found = ingredients.find((i) => i.id === nextId);
                    if (found) setSubLineUnit(found.baseUnit);
                  }}
                  className="col-span-5 h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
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
                  className="col-span-3 h-9 rounded-lg border border-[#DFE5E8] bg-white px-2 font-mono text-xs font-bold"
                />
                <select
                  value={subLineUnit}
                  onChange={(e) => setSubLineUnit(e.target.value as InventoryInputUnit)}
                  className="col-span-2 h-9 rounded-lg border border-[#DFE5E8] bg-white px-1 text-xs"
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
                  className="col-span-2 h-9 rounded-lg bg-[#103D40] text-xs font-bold text-white disabled:opacity-50"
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
                        className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1"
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

            <div className="max-h-[320px] space-y-1.5 overflow-y-auto pr-1">
              {subRecipes
                .filter((s) =>
                  subRecipeSearch.trim()
                    ? s.name.toLowerCase().includes(subRecipeSearch.trim().toLowerCase())
                    : true,
                )
                .map((s) => {
                  const isOpen = expandedSubRecipeIds.includes(s.id);
                  const subTotalCents = computeSubRecipeTotalCostCents(s);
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
        </section>

      </div>
    </div>
  );
}
