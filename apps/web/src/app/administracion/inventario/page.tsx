'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Boxes,
  Calculator,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ClipboardList,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import {
  INVENTORY_MOVEMENT_LABELS,
  INVENTORY_UNIT_LABELS,
  computeIngredientLineCostCents,
  convertToBaseUnit,
  formatBaseQuantity,
  formatMxn,
  getIngredientAvailableBaseQty,
  type BranchSummary,
  type CatalogProduct,
  type InventoryBaseUnit,
  type InventoryIngredient,
  type InventoryInputUnit,
  type InventoryMovement,
  type InventoryTransferRecord,
  type OrderInventoryEventAction,
  type ProductRecipe,
  type PurchaseRecord,
  type SubRecipe,
  type SupplierRecord,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';

type InvTab = 'existencias' | 'recetas' | 'proveedores' | 'kardex';

export default function InventarioRecetasPage() {
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchLabel, setBranchLabel] = useState('');
  const [activeTab, setActiveTab] = useState<InvTab>('existencias');

  const [ingredients, setIngredients] = useState<InventoryIngredient[]>([]);
  const [alerts, setAlerts] = useState<
    Array<{
      ingredientId: string;
      name: string;
      availableBaseQty: number;
      minStockBaseQty: number;
      baseUnit: InventoryBaseUnit;
    }>
  >([]);
  const [subRecipes, setSubRecipes] = useState<SubRecipe[]>([]);
  const [recipes, setRecipes] = useState<ProductRecipe[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [transfers, setTransfers] = useState<InventoryTransferRecord[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [orgBranches, setOrgBranches] = useState<BranchSummary[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Nuevo ingrediente y categorías de insumos
  const [ingCategories, setIngCategories] = useState<string[]>([
    'Proteína',
    'Vegetales',
    'Abarrotes',
    'Salsas y Aderezos',
    'Bebidas',
    'Empaques',
  ]);
  const [selectedIngCategoryFilter, setSelectedIngCategoryFilter] = useState<string>('Todas');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingIngredientId, setEditingIngredientId] = useState<string | null>(null);
  const [ingCategory, setIngCategory] = useState('Proteína');
  const [ingName, setIngName] = useState('');
  const [ingQty, setIngQty] = useState('1');
  const [ingUnit, setIngUnit] = useState<InventoryInputUnit>('kg');
  const [ingMin, setIngMin] = useState('300');
  const [ingMinUnit, setIngMinUnit] = useState<InventoryInputUnit>('g');
  const [ingPriceTotalMxn, setIngPriceTotalMxn] = useState('50.00');
  const [ingWastePercent, setIngWastePercent] = useState('0');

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
  const [recLineQty, setRecLineQty] = useState('150');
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
  const [subLineQty, setSubLineQty] = useState('200');
  const [subLineUnit, setSubLineUnit] = useState<InventoryInputUnit>('g');
  const [subLines, setSubLines] = useState<
    Array<{ ingredientId: string; quantityInput: string; unit: InventoryInputUnit }>
  >([]);

  // Conteo físico / Merma / Traspaso
  const [opIngId, setOpIngId] = useState('');
  const [opQty, setOpQty] = useState('');
  const [opUnit, setOpUnit] = useState<InventoryInputUnit>('g');
  const [opReason, setOpReason] = useState('');
  const [transferToBranchId, setTransferToBranchId] = useState('');

  // Panel operativo de consumo (reserva -> preparación -> cancelar recuperación/merma)
  const [evtProductId, setEvtProductId] = useState('prod-california');
  const [evtQty, setEvtQty] = useState('2');
  const [evtFolio, setEvtFolio] = useState('BP-0001');
  const [evtKey, setEvtKey] = useState('evt-demo-1');

  // Proveedor y Compra
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [supName, setSupName] = useState('');
  const [supCategory, setSupCategory] = useState('Proteína');
  const [extraSupplierCategories, setExtraSupplierCategories] = useState<string[]>([
    'Servicios',
    'Papelería y Tinta',
  ]);
  const [newSupCategoryName, setNewSupCategoryName] = useState('');
  const [supCategoryFilter, setSupCategoryFilter] = useState('Todas');
  const [supRfc, setSupRfc] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [purType, setPurType] = useState<'compra' | 'devolucion'>('compra');
  const [purPaymentMode, setPurPaymentMode] = useState<'contado' | 'credito'>('contado');
  const [purDueDate, setPurDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purInvoice, setPurInvoice] = useState('FAC-2026-01');
  const [purIngId, setPurIngId] = useState('');
  const [purQty, setPurQty] = useState('1');
  const [purUnit, setPurUnit] = useState<InventoryInputUnit>('kg');
  const [purUnitCostMxn, setPurUnitCostMxn] = useState('55.00');

  const loadAll = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getBranchInventory(targetBranchId);
    setIngredients(res.ingredients);
    setAlerts(res.lowStockAlerts);
    setSubRecipes(res.subRecipes);
    setRecipes(res.productRecipes);
    setSuppliers(res.suppliers);
    setPurchases(res.purchases);
    setTransfers(res.transfers);
    setMovements(res.movements);
    setProducts(res.products);
    setOrgBranches(res.orgBranches);

    setOpIngId((prev) => prev || res.ingredients[0]?.id || '');
    setPurIngId((prev) => prev || res.ingredients[0]?.id || '');
    setRecLineSelection((prev) =>
      prev || (res.ingredients[0]?.id ? `ing:${res.ingredients[0].id}` : ''),
    );
    setSubLineIngId((prev) => prev || res.ingredients[0]?.id || '');
    setPurSupplierId((prev) => prev || res.suppliers[0]?.id || '');
    const customCats = res.ingredients
      .map((i) => i.category?.trim())
      .filter((c): c is string => Boolean(c));
    if (customCats.length > 0) {
      setIngCategories((prev) => [...new Set([...prev, ...customCats])]);
    }
    const otherBranch = res.orgBranches.find((b) => b.id !== targetBranchId);
    setTransferToBranchId((prev) => prev || otherBranch?.id || '');
  }, []);

  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(async (me) => {
        if (!active) return;
        const stored = getStoredBranchId();
        const branch =
          me.session.allowedBranches.find((b) => b.id === stored) ??
          me.session.allowedBranches[0];
        if (!branch) {
          setError('No tienes sucursales asignadas.');
          setLoading(false);
          return;
        }
        setBranchId(branch.id);
        setBranchLabel(`${me.session.organization.name} · ${branch.name}`);
        await loadAll(branch.id);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Inicia sesión como Dueño o Gerente para gestionar inventario y recetas.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const ingConverted = convertToBaseUnit(Number.parseFloat(ingQty) || 0, ingUnit);
  const ingPriceMxnNum = Math.max(0, Number.parseFloat(ingPriceTotalMxn) || 0);
  const ingWastePctNum = Math.min(95, Math.max(0, Number.parseFloat(ingWastePercent) || 0));
  const ingUsableBaseQty =
    Math.round(ingConverted.baseQty * (1 - ingWastePctNum / 100) * 10000) / 10000;
  const ingAutoCostPerBaseMxn =
    ingUsableBaseQty > 0 ? ingPriceMxnNum / ingUsableBaseQty : 0;
  const ingAutoMajorCostCents =
    ingConverted.baseUnit === 'pza'
      ? Math.round(ingAutoCostPerBaseMxn * 100)
      : Math.round(ingAutoCostPerBaseMxn * 1000 * 100);

  const handleCreateIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.upsertIngredient(branchId, {
        id: editingIngredientId ?? undefined,
        name: ingName.trim(),
        category: ingCategory.trim() || 'General',
        quantityInput: Number.parseFloat(ingQty) || 0,
        unit: ingUnit,
        minStockInput: Number.parseFloat(ingMin) || 0,
        minStockUnit: ingMinUnit,
        wastePercent: ingWastePctNum,
        avgCostPerMajorUnitCents: ingAutoMajorCostCents,
      });
      const wasEdit = Boolean(editingIngredientId);
      setEditingIngredientId(null);
      setIngName('');
      setIngWastePercent('0');
      await loadAll(branchId);
      setNotice(
        `Ingrediente ${wasEdit ? 'actualizado' : 'guardado'}. Costo real${ingWastePctNum > 0 ? ` (con ${ingWastePctNum}% merma)` : ''}: $${ingAutoCostPerBaseMxn.toFixed(4)} / ${ingConverted.baseUnit}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el ingrediente.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartEditIngredient = (ing: InventoryIngredient) => {
    setEditingIngredientId(ing.id);
    setIngName(ing.name);
    setIngCategory(ing.category || 'General');
    const unitToUse: InventoryInputUnit =
      ing.baseUnit === 'g' ? 'kg' : ing.baseUnit === 'ml' ? 'L' : 'pza';
    setIngUnit(unitToUse);
    setIngQty('1');
    setIngMinUnit(ing.baseUnit);
    setIngMin(String(ing.minStockBaseQty));
    const waste = ing.wastePercent ?? 0;
    setIngWastePercent(String(waste));
    const rawMajorPesos =
      (ing.avgCostPerMajorUnitCents / 100) * (1 - waste / 100);
    setIngPriceTotalMxn(rawMajorPesos.toFixed(2));
    setError(null);
    setNotice(`Editando ingrediente "${ing.name}".`);
  };

  const handleCancelEditIngredient = () => {
    setEditingIngredientId(null);
    setIngName('');
    setIngWastePercent('0');
  };

  const handleDeleteIngredient = async (ing: InventoryIngredient) => {
    if (!branchId) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`¿Eliminar el ingrediente "${ing.name}" de esta sucursal?`)
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.deleteIngredient(branchId, ing.id);
      if (editingIngredientId === ing.id) handleCancelEditIngredient();
      await loadAll(branchId);
      setNotice(`Ingrediente "${ing.name}" eliminado.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el ingrediente.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddCategory = () => {
    const clean = newCategoryName.trim();
    if (!clean) return;
    setIngCategories((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setIngCategory(clean);
    setNewCategoryName('');
    setNotice(`Categoría de insumos "${clean}" agregada (disponible también en Proveedores).`);
  };

  const handleAddSupplierCategory = () => {
    const clean = newSupCategoryName.trim();
    if (!clean) return;
    if (!ingCategories.includes(clean)) {
      setExtraSupplierCategories((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    }
    setSupCategory(clean);
    setNewSupCategoryName('');
    setNotice(
      `Categoría exclusiva de proveedores "${clean}" agregada (no aparece en Insumos).`,
    );
  };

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
      await loadAll(branchId);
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
      await loadAll(branchId);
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
      await loadAll(branchId);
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
      await loadAll(branchId);
      setNotice(`Receta "${label}" eliminada correctamente.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la receta.');
    } finally {
      setBusy(false);
    }
  };

  const handleStockOp = async (kind: 'count' | 'waste' | 'transfer') => {
    if (!branchId || !opIngId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const qty = Number.parseFloat(opQty) || 0;
      if (kind === 'count') {
        await apiClient.recordStockCount(branchId, {
          ingredientId: opIngId,
          countedInput: qty,
          unit: opUnit,
          reason: opReason.trim() || 'Conteo físico',
        });
        setNotice('Conteo físico aplicado en el kardex.');
      } else if (kind === 'waste') {
        await apiClient.recordManualWaste(branchId, {
          ingredientId: opIngId,
          quantityInput: qty,
          unit: opUnit,
          reason: opReason.trim() || 'Merma operativa',
        });
        setNotice('Merma registrada y descontada de existencias.');
      } else {
        await apiClient.transferInventory(branchId, {
          toBranchId: transferToBranchId,
          ingredientId: opIngId,
          quantityInput: qty,
          unit: opUnit,
          reason: opReason.trim() || 'Traspaso entre sucursales',
        });
        setNotice('Traspaso entre sucursales completado.');
      }
      setOpQty('');
      setOpReason('');
      await loadAll(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aplicar el movimiento.');
    } finally {
      setBusy(false);
    }
  };

  const handleOrderEvent = async (
    action: OrderInventoryEventAction,
    cancelDisposition?: 'recuperacion' | 'merma',
  ) => {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await apiClient.applyOrderInventoryEvent(branchId, {
        eventKey: `${evtKey}-${action}${cancelDisposition ? `-${cancelDisposition}` : ''}`,
        action,
        orderFolio: evtFolio.trim() || 'BP-0001',
        productId: evtProductId,
        quantity: Math.max(1, Number.parseInt(evtQty, 10) || 1),
        cancelDisposition,
      });
      await loadAll(branchId);
      setNotice(
        res.duplicateIgnored
          ? 'Evento duplicado ignorado por idempotencia (no volvió a descontar).'
          : `Evento «${action}» aplicado. ${res.affectedIngredients
              .map(
                (i) =>
                  `${i.name}: físico ${i.onHandBaseQty}, disponible ${i.availableBaseQty}${i.lowStockAlert ? ' [ALERTA MÍNIMO]' : ''}`,
              )
              .join(' · ')}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aplicar el evento.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (editingSupplierId) {
        await apiClient.updateSupplier(branchId, editingSupplierId, {
          name: supName.trim(),
          category: supCategory.trim() || 'General',
          rfc: supRfc.trim(),
          phone: supPhone.trim(),
        });
        setEditingSupplierId(null);
        setNotice('Proveedor actualizado.');
      } else {
        await apiClient.createSupplier(branchId, {
          name: supName.trim(),
          category: supCategory.trim() || 'General',
          rfc: supRfc.trim(),
          phone: supPhone.trim(),
        });
        setNotice('Proveedor registrado.');
      }
      setSupName('');
      setSupCategory(ingCategories[0] ?? 'Proteína');
      setSupRfc('');
      setSupPhone('');
      await loadAll(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el proveedor.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartEditSupplier = (s: SupplierRecord) => {
    const cat = s.category?.trim() || ingCategories[0] || 'Proteína';
    if (!ingCategories.includes(cat)) {
      setExtraSupplierCategories((prev) => (prev.includes(cat) ? prev : [...prev, cat]));
    }
    setEditingSupplierId(s.id);
    setSupName(s.name);
    setSupCategory(cat);
    setSupRfc(s.rfc || '');
    setSupPhone(s.phone || '');
    setError(null);
    setNotice(`Editando proveedor "${s.name}".`);
  };

  const handleCancelEditSupplier = () => {
    setEditingSupplierId(null);
    setSupName('');
    setSupCategory(ingCategories[0] ?? 'Proteína');
    setSupRfc('');
    setSupPhone('');
  };

  const handleDeleteSupplier = async (s: SupplierRecord) => {
    if (!branchId) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`¿Eliminar al proveedor "${s.name}"?`)
    ) {
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiClient.deleteSupplier(branchId, s.id);
      if (editingSupplierId === s.id) handleCancelEditSupplier();
      await loadAll(branchId);
      setNotice(`Proveedor "${s.name}" eliminado.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar al proveedor.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    if (!purSupplierId) {
      setError('Primero selecciona o registra un proveedor.');
      return;
    }
    if (!purIngId) {
      setError(
        'Primero registra al menos un ingrediente en la pestaña "Existencias, Conteos y Traspasos" para poder comprarle.',
      );
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const unitCostCents = Math.round((Number.parseFloat(purUnitCostMxn) || 0) * 100);
      const res = await apiClient.recordPurchase(
        branchId,
        {
          type: purType,
          supplierId: purSupplierId,
          invoiceRef: purInvoice.trim() || 'S/F',
          paymentMode: purType === 'compra' ? purPaymentMode : undefined,
          dueDate:
            purType === 'compra' && purPaymentMode === 'credito'
              ? purDueDate
              : undefined,
          items: [
            {
              ingredientId: purIngId,
              quantityInput: Number.parseFloat(purQty) || 1,
              unit: purUnit,
              unitCostPerMajorCents: unitCostCents,
            },
          ],
        },
        `pur-${purInvoice.trim()}-${purIngId}-${Date.now()}`,
      );
      await loadAll(branchId);
      setNotice(
        purType === 'compra'
          ? `Compra ${res.purchase.invoiceRef} registrada (${formatMxn(res.purchase.totalCents)}). ${
              purPaymentMode === 'contado'
                ? 'Pagada de contado: reflejada en Flujo de Efectivo / Bancos (sin duplicar COGS).'
                : 'A crédito: agregada automáticamente a Cuentas por Pagar en Finanzas y saldo del proveedor.'
            }`
          : `Devolución ${res.purchase.invoiceRef} registrada (${formatMxn(res.purchase.totalCents)}). Existencias y saldo del proveedor actualizados.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la operación.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/operacion/mesas"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Mesas</span>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold">
              Recetas, Proveedores e Inventario · Fase 08
            </h1>
            {branchLabel && (
              <p className="truncate text-xs text-white/80">{branchLabel}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/administracion/costeo"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#9F350A]"
          >
            <span>Costeo y rentabilidad</span>
          </Link>
          {alerts.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#BD400D] px-3 py-1 text-xs font-bold text-white">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{alerts.length} alerta(s) mínimo</span>
            </span>
          )}
          {branchId && (
            <button
              type="button"
              onClick={() => void loadAll(branchId)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3.5 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3.5 text-sm font-semibold text-[#0B6640]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        <div
          role="tablist"
          aria-label="Secciones de Inventario y Recetas"
          className="flex flex-wrap gap-2 rounded-xl border border-[#DFE5E8] bg-white p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'existencias'}
            onClick={() => setActiveTab('existencias')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'existencias'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Boxes className="h-4 w-4" aria-hidden="true" />
            <span>Existencias, Conteos y Traspasos ({ingredients.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'recetas'}
            onClick={() => setActiveTab('recetas')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'recetas'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <ChefHat className="h-4 w-4" aria-hidden="true" />
            <span>
              Recetas ({recipes.length}) y Subrecetas ({subRecipes.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'proveedores'}
            onClick={() => setActiveTab('proveedores')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'proveedores'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <Truck className="h-4 w-4" aria-hidden="true" />
            <span>Proveedores y Compras ({suppliers.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'kardex'}
            onClick={() => setActiveTab('kardex')}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              activeTab === 'kardex'
                ? 'bg-[#103D40] text-white'
                : 'text-[#162A32] hover:bg-[#F6F7F9]'
            }`}
          >
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            <span>Kardex ({movements.length})</span>
          </button>
          <Link
            href="/administracion/costeo"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
          >
            <Calculator className="h-4 w-4" aria-hidden="true" />
            <span>Costeo avanzado (Gastos fijos y variables)</span>
          </Link>
        </div>

        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando ingredientes, fichas técnicas y proveedores...
          </div>
        ) : activeTab === 'existencias' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Existencias y Alertas */}
            <section className="space-y-3 lg:col-span-7">
              <div className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Ingredientes en sucursal (conversiones kg/g, L/ml, pza)
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {['Todas', ...ingCategories].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedIngCategoryFilter(cat)}
                      className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                        selectedIngCategoryFilter === cat
                          ? 'bg-[#103D40] text-white'
                          : 'bg-[#F6F7F9] text-[#48606A] hover:bg-[#E7ECEF]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                {ingredients
                  .filter(
                    (ing) =>
                      selectedIngCategoryFilter === 'Todas' ||
                      (ing.category || 'General') === selectedIngCategoryFilter,
                  )
                  .map((ing) => {
                  const avail = getIngredientAvailableBaseQty(ing);
                  const isLow = avail <= ing.minStockBaseQty;
                  return (
                    <div
                      key={ing.id}
                      className={`rounded-xl border p-3.5 text-xs ${
                        isLow
                          ? 'border-[#F5B5B5] bg-[#FFF2F2]/60'
                          : 'border-[#DFE5E8] bg-[#F6F7F9]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <span className="font-mono text-[11px] text-[#48606A]">
                            {ing.sku}
                          </span>{' '}
                          <span className="rounded bg-[#E7ECEF] px-1.5 py-0.5 text-[10px] font-bold text-[#103D40]">
                            {ing.category || 'General'}
                          </span>{' '}
                          {Boolean(ing.wastePercent && ing.wastePercent > 0) && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              Merma {ing.wastePercent}%
                            </span>
                          )}{' '}
                          <strong className="text-sm text-[#162A32]">{ing.name}</strong>
                          <div className="mt-1 text-[11px] text-[#48606A]">
                            Costo promedio:{' '}
                            <strong className="text-[#103D40]">
                              $
                              {(
                                ing.avgCostPerMajorUnitCents /
                                (ing.baseUnit === 'pza' ? 100 : 100000)
                              ).toFixed(4)}{' '}
                              / {ing.baseUnit}
                            </strong>{' '}
                            (
                            {formatMxn(ing.avgCostPerMajorUnitCents)} /{' '}
                            {ing.baseUnit === 'g'
                              ? 'kg'
                              : ing.baseUnit === 'ml'
                                ? 'L'
                                : 'pza'}
                            ) · Mínimo:{' '}
                            {formatBaseQuantity(ing.minStockBaseQty, ing.baseUnit)}
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div className="text-xs font-extrabold text-[#162A32]">
                            Físico: {formatBaseQuantity(ing.onHandBaseQty, ing.baseUnit)}
                          </div>
                          <div className="text-[11px] font-bold text-[#103D40]">
                            Disponible: {formatBaseQuantity(avail, ing.baseUnit)}
                          </div>
                          {ing.reservedBaseQty > 0 && (
                            <div className="text-[11px] font-semibold text-[#8C4300]">
                              Reservado: {formatBaseQuantity(ing.reservedBaseQty, ing.baseUnit)}
                            </div>
                          )}
                          {isLow && (
                            <span className="mt-1 inline-block rounded bg-[#9B1C1C] px-2 py-0.5 text-[10px] font-bold text-white">
                              Bajo mínimo
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="mt-2.5 flex flex-wrap gap-2 border-t border-[#DFE5E8] pt-2">
                        <button
                          type="button"
                          onClick={() => handleStartEditIngredient(ing)}
                          disabled={busy}
                          className="h-7 rounded-lg border border-[#103D40] bg-white px-2.5 text-[11px] font-bold text-[#103D40] hover:bg-[#F0F7F7]"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteIngredient(ing)}
                          disabled={busy}
                          className="h-7 rounded-lg border border-red-300 bg-white px-2.5 text-[11px] font-bold text-red-700 hover:bg-red-50"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {transfers.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
                  <h3 className="font-extrabold text-[#162A32]">
                    Traspasos recientes ({transfers.length})
                  </h3>
                  {transfers.slice(0, 5).map((t) => (
                    <div key={t.id} className="flex justify-between gap-2 text-[#48606A]">
                      <span>
                        {t.ingredientName}: {t.fromBranchName} → {t.toBranchName}
                      </span>
                      <strong className="font-mono text-[#162A32]">
                        {formatBaseQuantity(t.quantityBase, t.baseUnit)}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Formularios: Nuevo ingrediente + Conteo / Merma / Traspaso */}
            <section className="space-y-4 lg:col-span-5">
              <form
                onSubmit={(e) => void handleCreateIngredient(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-[#162A32]">
                    {editingIngredientId ? 'Editando ingrediente' : 'Nuevo ingrediente'}
                  </h2>
                  {editingIngredientId && (
                    <button
                      type="button"
                      onClick={handleCancelEditIngredient}
                      className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 py-1 text-[11px] font-bold text-[#48606A]"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                  placeholder="Ej. Aceite de ajonjolí o Camarón cristal"
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                />
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-[#48606A]">
                    Categoría de insumo
                  </label>
                  <select
                    value={ingCategory}
                    onChange={(e) => setIngCategory(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold"
                  >
                    {ingCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="Crear nueva categoría (ej. Proteína, Lácteos...)"
                      className="h-9 flex-1 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddCategory}
                      className="h-9 rounded-lg border border-[#103D40] bg-white px-2.5 text-[11px] font-bold text-[#103D40] hover:bg-[#F0F7F7]"
                    >
                      + Categoría
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#48606A]">
                      Cantidad comprada
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={ingQty}
                      onChange={(e) => setIngQty(e.target.value)}
                      placeholder="Ej. 1 o 750"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#48606A]">
                      Unidad
                    </label>
                    <select
                      value={ingUnit}
                      onChange={(e) => {
                        const next = e.target.value as InventoryInputUnit;
                        setIngUnit(next);
                        setIngMinUnit(next === 'kg' ? 'g' : next === 'L' ? 'ml' : next);
                      }}
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                    >
                      {(Object.keys(INVENTORY_UNIT_LABELS) as InventoryInputUnit[]).map((u) => (
                        <option key={u} value={u}>
                          {INVENTORY_UNIT_LABELS[u]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#48606A]">
                      Precio total ($)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={ingPriceTotalMxn}
                      onChange={(e) => setIngPriceTotalMxn(e.target.value)}
                      placeholder="Ej. 50.00"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#48606A]">
                      % Merma (cáscara)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="95"
                      value={ingWastePercent}
                      onChange={(e) => setIngWastePercent(e.target.value)}
                      placeholder="Ej. 30"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#48606A]">
                      Stock mín. ({ingMinUnit})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={ingMin}
                      onChange={(e) => setIngMin(e.target.value)}
                      placeholder="300"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span>
                      Costo real por {ingConverted.baseUnit}
                      {ingWastePctNum > 0 ? ` (${ingWastePctNum}% merma)` : ''}:
                    </span>
                    <span className="font-mono text-sm text-[#103D40]">
                      ${ingAutoCostPerBaseMxn.toFixed(4)} / {ingConverted.baseUnit}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-emerald-900/80">
                    Útil: {ingUsableBaseQty.toLocaleString('es-MX')} {ingConverted.baseUnit} de{' '}
                    {ingConverted.baseQty.toLocaleString('es-MX')} {ingConverted.baseUnit} · Equivale a{' '}
                    <strong>
                      {formatMxn(ingAutoMajorCostCents)} /{' '}
                      {ingConverted.baseUnit === 'g'
                        ? 'kg'
                        : ingConverted.baseUnit === 'ml'
                          ? 'L'
                          : 'pza'}
                    </strong>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Guardar ingrediente</span>
                </button>
              </form>

              <div className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <h2 className="text-sm font-extrabold text-[#162A32]">
                  Conteo físico, Merma o Traspaso
                </h2>
                <select
                  value={opIngId}
                  onChange={(e) => setOpIngId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  {ingredients.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.baseUnit})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={opQty}
                    onChange={(e) => setOpQty(e.target.value)}
                    placeholder="Cantidad"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                  />
                  <select
                    value={opUnit}
                    onChange={(e) => setOpUnit(e.target.value as InventoryInputUnit)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                  >
                    {(Object.keys(INVENTORY_UNIT_LABELS) as InventoryInputUnit[]).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  value={opReason}
                  onChange={(e) => setOpReason(e.target.value)}
                  placeholder="Motivo (obligatorio en merma)..."
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs"
                />
                {orgBranches.length > 1 && (
                  <select
                    value={transferToBranchId}
                    onChange={(e) => setTransferToBranchId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-semibold"
                  >
                    {orgBranches
                      .filter((b) => b.id !== branchId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          Traspasar a: {b.name}
                        </option>
                      ))}
                  </select>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStockOp('count')}
                    className="h-9 flex-1 rounded-lg bg-[#103D40] px-2.5 text-xs font-bold text-white"
                  >
                    Conteo físico
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStockOp('waste')}
                    className="h-9 flex-1 rounded-lg bg-[#9B1C1C] px-2.5 text-xs font-bold text-white"
                  >
                    Registrar merma
                  </button>
                  {orgBranches.length > 1 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleStockOp('transfer')}
                      className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs font-bold text-[#162A32]"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Traspasar a otra sucursal</span>
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>
        ) : activeTab === 'recetas' ? (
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

            {/* Panel operativo de consumo idempotente */}
            <section className="space-y-3 rounded-xl border-2 border-[#103D40] bg-white p-5 lg:col-span-6">
              <h2 className="text-sm font-extrabold text-[#103D40]">
                Control de consumo por pedido (idempotente + última porción)
              </h2>
              <p className="text-xs text-[#48606A]">
                Ejecuta el ciclo real: <strong>1) Reservar al confirmar</strong> →{' '}
                <strong>2) Consumir al iniciar preparación</strong> →{' '}
                <strong>3) Cancelar post-preparación</strong> clasificando{' '}
                <em>Recuperación</em> o <em>Merma</em>. Repetir con la misma clave no descuenta
                dos veces.
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={evtProductId}
                  onChange={(e) => setEvtProductId(e.target.value)}
                  aria-label="Producto de receta"
                  className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  {recipes.map((r) => {
                    const p = products.find((item) => item.id === r.productId);
                    return (
                      <option key={r.productId} value={r.productId}>
                        {p?.name ?? r.productId}
                      </option>
                    );
                  })}
                </select>
                <input
                  type="number"
                  min={1}
                  aria-label="Cantidad de porciones"
                  value={evtQty}
                  onChange={(e) => setEvtQty(e.target.value)}
                  className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                />
                <input
                  type="text"
                  aria-label="Clave idempotente de evento"
                  value={evtKey}
                  onChange={(e) => setEvtKey(e.target.value)}
                  placeholder="Clave evento"
                  className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOrderEvent('confirm_reserve')}
                  className="min-h-[40px] rounded-xl bg-[#103D40] px-3.5 text-xs font-bold text-white"
                >
                  1. Reservar al confirmar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOrderEvent('start_preparation_consume')}
                  className="min-h-[40px] rounded-xl bg-[#BD400D] px-3.5 text-xs font-bold text-white"
                >
                  2. Consumir al iniciar prep.
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOrderEvent('deliver_consume')}
                  className="min-h-[40px] rounded-xl border border-[#103D40] bg-white px-3.5 text-xs font-bold text-[#103D40]"
                >
                  Entregar (sin prep.)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOrderEvent('cancel_before_prep')}
                  className="min-h-[40px] rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs font-bold text-[#162A32]"
                >
                  Cancelar antes (liberar)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOrderEvent('cancel_after_prep', 'merma')}
                  className="min-h-[40px] rounded-xl bg-[#9B1C1C] px-3 text-xs font-bold text-white"
                >
                  Cancelar después → Merma
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOrderEvent('cancel_after_prep', 'recuperacion')}
                  className="min-h-[40px] rounded-xl bg-[#0B6640] px-3 text-xs font-bold text-white"
                >
                  Cancelar después → Recuperación
                </button>
              </div>
              <input
                type="hidden"
                value={evtFolio}
                onChange={(e) => setEvtFolio(e.target.value)}
              />
            </section>
          </div>
        ) : activeTab === 'proveedores' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Directorio y saldos */}
            <section className="space-y-4 lg:col-span-6">
              <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-[#162A32]">
                    Proveedores y saldos ({suppliers.length})
                  </h2>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(
                    new Set([
                      'Todas',
                      ...suppliers.map((s) => s.category?.trim() || 'General'),
                    ]),
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSupCategoryFilter(cat)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        supCategoryFilter === cat
                          ? 'bg-[#103D40] text-white'
                          : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#48606A] hover:bg-white'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                {suppliers
                  .filter(
                    (s) =>
                      supCategoryFilter === 'Todas' ||
                      (s.category?.trim() || 'General') === supCategoryFilter,
                  )
                  .map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-sm text-[#162A32]">{s.name}</strong>
                          <span className="rounded bg-[#EBF4F4] px-2 py-0.5 text-[10px] font-bold text-[#103D40]">
                            {s.category || 'General'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#48606A]">
                          RFC: {s.rfc || '—'} · {s.phone || 'Sin teléfono'}
                        </div>
                      </div>
                    <div className="text-right font-mono">
                      <div className="text-[11px] text-[#48606A]">Saldo por pagar</div>
                      <div className="text-sm font-extrabold text-[#BD400D]">
                        {formatMxn(s.balanceCents)}
                      </div>
                    </div>
                    <div className="flex w-full flex-wrap gap-2 border-t border-[#DFE5E8] pt-2">
                      <button
                        type="button"
                        onClick={() => handleStartEditSupplier(s)}
                        disabled={busy}
                        className="h-7 rounded-lg border border-[#103D40] bg-white px-2.5 text-[11px] font-bold text-[#103D40] hover:bg-[#F0F7F7]"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSupplier(s)}
                        disabled={busy}
                        className="h-7 rounded-lg border border-red-300 bg-white px-2.5 text-[11px] font-bold text-red-700 hover:bg-red-50"
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => void handleCreateSupplier(e)}
                className="space-y-2.5 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[#162A32]">
                    {editingSupplierId ? 'Editando proveedor' : 'Nuevo proveedor'}
                  </h3>
                  {editingSupplierId && (
                    <button
                      type="button"
                      onClick={handleCancelEditSupplier}
                      className="rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 py-1 text-[11px] font-bold text-[#48606A]"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder="Razón social / Nombre"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs sm:col-span-2"
                  />
                  <select
                    value={supCategory}
                    onChange={(e) => setSupCategory(e.target.value)}
                    aria-label="Categoría del proveedor"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold text-[#162A32]"
                  >
                    <optgroup label="Categorías de Insumos">
                      {ingCategories.map((cat) => (
                        <option key={`ing-${cat}`} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Solo Proveedores">
                      {Array.from(
                        new Set([
                          ...extraSupplierCategories,
                          ...suppliers
                            .map((s) => s.category?.trim() || '')
                            .filter((c) => c && !ingCategories.includes(c)),
                        ]),
                      )
                        .filter((cat) => !ingCategories.includes(cat))
                        .map((cat) => (
                          <option key={`sup-${cat}`} value={cat}>
                            {cat}
                          </option>
                        ))}
                    </optgroup>
                  </select>
                  <div className="flex gap-1.5 sm:col-span-3">
                    <input
                      type="text"
                      value={newSupCategoryName}
                      onChange={(e) => setNewSupCategoryName(e.target.value)}
                      placeholder="Nueva categoría exclusiva de proveedor (ej. Tinta y Tóner, Mantenimiento)..."
                      aria-label="Nueva categoría exclusiva de proveedor"
                      className="h-9 flex-1 rounded-lg border border-dashed border-[#103D40]/40 bg-white px-3 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddSupplierCategory}
                      disabled={!newSupCategoryName.trim()}
                      className="h-9 rounded-lg border border-[#103D40] bg-[#EBF4F4] px-3 text-[11px] font-bold text-[#103D40] hover:bg-[#DCEBEB] disabled:opacity-50"
                    >
                      + Categoría proveedor
                    </button>
                  </div>
                  <input
                    type="tel"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="Teléfono (ej. 669-912-3456)"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={supRfc}
                    onChange={(e) => setSupRfc(e.target.value)}
                    placeholder="RFC"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 rounded-lg bg-[#103D40] px-4 text-xs font-bold text-white"
                >
                  Guardar proveedor
                </button>
              </form>
            </section>

            {/* Registrar Compra o Devolución */}
            <section className="space-y-4 lg:col-span-6">
              <form
                onSubmit={(e) => void handleRecordPurchase(e)}
                className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-4"
              >
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-sm font-extrabold text-[#162A32]">
                    Registrar Compra o Devolución (actualiza existencias y CPP)
                  </h2>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={purType}
                    onChange={(e) => setPurType(e.target.value as 'compra' | 'devolucion')}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-bold"
                  >
                    <option value="compra">Compra (entrada)</option>
                    <option value="devolucion">Devolución a proveedor</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={purInvoice}
                    onChange={(e) => setPurInvoice(e.target.value)}
                    placeholder="Folio factura"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                  />
                </div>
                <select
                  value={purSupplierId}
                  onChange={(e) => setPurSupplierId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={purIngId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setPurIngId(nextId);
                    const found = ingredients.find((i) => i.id === nextId);
                    if (found) {
                      setPurUnit(
                        found.baseUnit === 'g'
                          ? 'kg'
                          : found.baseUnit === 'ml'
                            ? 'L'
                            : 'pza',
                      );
                    }
                  }}
                  className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-bold"
                >
                  {ingredients.length === 0 ? (
                    <option value="">Sin ingredientes (crea uno primero en Existencias)</option>
                  ) : (
                    ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} · Actual: {formatBaseQuantity(i.onHandBaseQty, i.baseUnit)}
                      </option>
                    ))
                  )}
                </select>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={purQty}
                    onChange={(e) => setPurQty(e.target.value)}
                    placeholder="Cant."
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                  />
                  <select
                    value={purUnit}
                    onChange={(e) => setPurUnit(e.target.value as InventoryInputUnit)}
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                  >
                    {(Object.keys(INVENTORY_UNIT_LABELS) as InventoryInputUnit[]).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={purUnitCostMxn}
                    onChange={(e) => setPurUnitCostMxn(e.target.value)}
                    placeholder="$/kg, $/L, $/pza"
                    className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 font-mono text-xs font-bold"
                  />
                </div>
                {purType === 'compra' && (
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#48606A]">
                        Forma de pago
                      </label>
                      <select
                        value={purPaymentMode}
                        onChange={(e) =>
                          setPurPaymentMode(e.target.value as 'contado' | 'credito')
                        }
                        className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-bold"
                      >
                        <option value="contado">De contado (pagada hoy)</option>
                        <option value="credito">A crédito (Cuenta por Pagar)</option>
                      </select>
                    </div>
                    {purPaymentMode === 'credito' ? (
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#48606A]">
                          Fecha de vencimiento
                        </label>
                        <input
                          type="date"
                          value={purDueDate}
                          onChange={(e) => setPurDueDate(e.target.value)}
                          className="h-9 w-full rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs font-semibold"
                        />
                      </div>
                    ) : (
                      <div className="flex items-end text-[11px] text-[#0B6640]">
                        Se refleja directo en Flujo realizado y Bancos sin duplicar el Costo de Ventas (COGS).
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#BD400D] px-4 text-xs font-bold text-white"
                >
                  Confirmar {purType === 'compra' ? 'compra' : 'devolución'}
                </button>
              </form>

              {purchases.length > 0 && (
                <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4 text-xs">
                  <h3 className="font-extrabold text-[#162A32]">
                    Compras y devoluciones recientes ({purchases.length})
                  </h3>
                  {purchases.slice(0, 10).map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F6F7F9] px-2.5 py-2 text-[#48606A]"
                    >
                      <div>
                        <span className="font-bold text-[#162A32]">
                          [{p.type.toUpperCase()}] {p.invoiceRef}
                        </span>{' '}
                        · {p.supplierName}
                        <span className="ml-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#103D40]">
                          {p.paidCents >= p.totalCents ? 'Contado' : 'Crédito'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <strong className="font-mono text-[#162A32]">
                          {formatMxn(p.totalCents)}
                        </strong>
                        <button
                          type="button"
                          disabled={busy || !branchId}
                          onClick={async () => {
                            if (!branchId) return;
                            const ok = window.confirm(
                              `¿Eliminar ${p.type} ${p.invoiceRef} (${formatMxn(p.totalCents)}) de ${p.supplierName}? Se revertirán automáticamente las existencias, el saldo del proveedor, CxP y banco.`,
                            );
                            if (!ok) return;
                            setBusy(true);
                            setError(null);
                            setNotice(null);
                            try {
                              await apiClient.deletePurchase(branchId, p.id);
                              await loadAll(branchId);
                              setNotice(
                                `${p.type === 'compra' ? 'Compra' : 'Devolución'} ${p.invoiceRef} eliminada y revertida correctamente.`,
                              );
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo eliminar el movimiento.',
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="rounded-md border border-[#F5B5B5] bg-white px-2 py-1 text-[11px] font-bold text-[#9B1C1C] hover:bg-[#FFF2F2] disabled:opacity-50"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* KARDEX */
          <div className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-4">
            <h2 className="text-sm font-extrabold text-[#162A32]">
              Kardex de movimientos ({movements.length})
            </h2>
            {movements.length === 0 ? (
              <p className="text-xs text-[#48606A]">
                Aún no hay movimientos registrados en esta sucursal.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#DFE5E8] text-[11px] uppercase text-[#48606A]">
                    <tr>
                      <th className="py-2 pr-3">Tipo</th>
                      <th className="py-2 pr-3">Ingrediente</th>
                      <th className="py-2 pr-3">Físico</th>
                      <th className="py-2 pr-3">Reservado</th>
                      <th className="py-2">Referencia / Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DFE5E8]">
                    {movements.slice(0, 25).map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 pr-3 font-bold text-[#103D40]">
                          {INVENTORY_MOVEMENT_LABELS[m.type]}
                        </td>
                        <td className="py-2 pr-3 font-semibold">{m.ingredientName}</td>
                        <td className="py-2 pr-3 font-mono font-bold">
                          {m.deltaOnHandBase >= 0 ? '+' : ''}
                          {m.deltaOnHandBase}
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {m.deltaReservedBase >= 0 ? '+' : ''}
                          {m.deltaReservedBase}
                        </td>
                        <td className="py-2 text-[#48606A]">
                          {m.reference} — {m.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
