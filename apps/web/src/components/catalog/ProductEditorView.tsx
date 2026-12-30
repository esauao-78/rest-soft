'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BookmarkPlus,
  Calculator,
  ChefHat,
  Clock,
  CopyPlus,
  ImagePlus,
  Layers,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  computeIngredientLineCostCents,
  formatBaseQuantity,
  formatMxn,
  normalizeExpenseToMonthlyMxn,
  resolveProductBasePriceCents,
  unitCostCents,
  type CatalogCategory,
  type CatalogProduct,
  type ComboLine,
  type CostingOverviewResponse,
  type InventoryIngredient,
  type ModifierGroup,
  type PrepAreaConfig,
  type ProductCostMode,
  type ProductRecipe,
  recipeOfProduct,
  type SubRecipe,
  type SupplierRecord,
} from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { prepareImage } from '@/lib/prepare-image';
import { ComboFields } from './ComboFields';
import { ComboRealProfit } from './ComboRealProfit';
import { SubcategoryField } from './SubcategoryField';
import {
  SaleFields,
  StockFields,
  salePayload,
  saleValuesOf,
  stockInput,
  usesInputs,
  type SaleValues,
  type StockInput,
} from './ProductSaleFields';

interface ProductEditorViewProps {
  product: CatalogProduct;
  branchId: string;
  categories: readonly CatalogCategory[];
  prepAreas: readonly PrepAreaConfig[];
  allProducts: readonly CatalogProduct[];
  modifierTemplates: readonly ModifierGroup[];
  saving: boolean;
  onBack: () => void;
  onSave: (payload: Partial<CatalogProduct>, stock: StockInput | null) => Promise<void>;
  onAreaCreated: () => Promise<void>;
  onOpenSheet: () => void;
  onSaveAsTemplate: (group: ModifierGroup) => Promise<void>;
  onDelete: (productId: string) => Promise<void>;
}


export function ProductEditorView({
  product,
  branchId,
  categories,
  prepAreas,
  allProducts,
  modifierTemplates,
  saving,
  onBack,
  onSave,
  onAreaCreated,
  onOpenSheet,
  onSaveAsTemplate,
  onDelete,
}: ProductEditorViewProps) {
  const initialPlatformCents = resolveProductBasePriceCents(
    product,
    branchId,
    'domicilio',
  );
  const hasExplicitPlatformPrice = product.branchChannelPrices.some(
    (p) => p.branchId === branchId && p.channel === 'domicilio',
  );

  // Detalles básicos
  const [name, setName] = useState(product.name);
  const [sku, setSku] = useState(product.sku);
  const [categoryId, setCategoryId] = useState(product.categoryId);
  const [subcategory, setSubcategory] = useState(product.subcategory ?? '');
  const [eligibleForPromos, setEligibleForPromos] = useState(
    product.eligibleForPromos !== false,
  );
  const [basePricePesos, setBasePricePesos] = useState(
    String((product.basePriceCents / 100).toFixed(2).replace(/\.00$/, '')),
  );
  const [platformPercent, setPlatformPercent] = useState(
    String(product.platformMarkupPercent ?? 30),
  );
  const [platformPricePesos, setPlatformPricePesos] = useState(
    hasExplicitPlatformPrice
      ? String((initialPlatformCents / 100).toFixed(2).replace(/\.00$/, ''))
      : String(
          Math.round(
            (product.basePriceCents / 100) *
              (1 + (product.platformMarkupPercent ?? 30) / 100),
          ),
        ),
  );
  const [costMode, setCostMode] = useState<ProductCostMode>(product.costMode);
  const [costPesos, setCostPesos] = useState(
    product.costCents !== null && product.costCents !== undefined
      ? String((product.costCents / 100).toFixed(2).replace(/\.00$/, ''))
      : '',
  );

  // Venta, área de impresión, visibilidad y stock
  const [sale, setSale] = useState<SaleValues>(() => saleValuesOf(product));
  const [saleBefore, setSaleBefore] = useState<SaleValues | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const changeSale = (change: Partial<SaleValues>) => setSale((prev) => ({ ...prev, ...change }));
  const [description, setDescription] = useState(product.description);
  const [imageUrl, setImageUrl] = useState<string | null>(product.imageUrl);
  const [imageError, setImageError] = useState<string | null>(null);

  // Monitor de cocina (KDS)
  const [prepTimeMinutes, setPrepTimeMinutes] = useState(
    product.prepTimeMinutes !== null && product.prepTimeMinutes !== undefined
      ? String(product.prepTimeMinutes)
      : '',
  );

  // Personalización derecha: Productos asociados (combo) y Grupos modificadores
  const [isCombo, setIsCombo] = useState(product.isCombo);
  const [comboLines, setComboLines] = useState<ComboLine[]>(product.comboLines ?? []);
  const [recipes, setRecipes] = useState<readonly ProductRecipe[]>([]);

  const [modifierGroups, setModifierGroups] = useState<ModifierGroup[]>(
    product.modifierGroups,
  );

  // Datos de Receta y Costeo Avanzado (gastos fijos, variables y mixtos)
  const [linkedRecipe, setLinkedRecipe] = useState<ProductRecipe | null>(null);
  const [invIngredients, setInvIngredients] = useState<InventoryIngredient[]>([]);
  const [invSubRecipes, setInvSubRecipes] = useState<SubRecipe[]>([]);
  const [costingOverview, setCostingOverview] = useState<CostingOverviewResponse | null>(null);
  const [costingError, setCostingError] = useState<string | null>(null);
  const [selectedScenarioKey, setSelectedScenarioKey] = useState<'bajo' | 'base' | 'alto'>('base');
  const [loadingCosting, setLoadingCosting] = useState(true);

  useEffect(() => {
    let active = true;
    setLoadingCosting(true);
    void Promise.allSettled([
      apiClient.getBranchInventory(branchId),
      apiClient.getCostingOverview(branchId),
    ]).then(([invRes, costRes]) => {
      if (!active) return;
      if (invRes.status === 'fulfilled') {
        setInvIngredients(invRes.value.ingredients ?? []);
        setInvSubRecipes(invRes.value.subRecipes ?? []);
        setSuppliers(invRes.value.suppliers ?? []);
        setRecipes(invRes.value.productRecipes ?? []);
        const rec = recipeOfProduct(invRes.value.productRecipes ?? [], product);
        const own = invRes.value.ingredients.find((i) => i.productId === product.id) ?? null;
        const { onHand, min } = saleValuesOf(product, own);
        setSaleBefore({ ...saleValuesOf(product, own) });
        setSale((prev) => ({ ...prev, onHand: prev.onHand || onHand, min: prev.min || min }));
        setLinkedRecipe(rec);
      }
      if (costRes.status === 'fulfilled') {
        setCostingOverview(costRes.value);
      } else {
        setCostingOverview(null);
        setCostingError(costRes.reason instanceof Error ? costRes.reason.message : null);
      }
      setLoadingCosting(false);
    });
    return () => {
      active = false;
    };
  }, [branchId, product]);

  const costingBreakdown = useMemo(() => {
    if (!costingOverview) return null;
    const { budget, scenarios } = costingOverview;
    const baseScenario = scenarios[selectedScenarioKey] ?? scenarios.base;
    const evalItem =
      baseScenario.recipes.find((r) => r.productId === product.id) ??
      baseScenario.recipes.find(
        (r) => r.productName.trim().toLowerCase() === product.name.trim().toLowerCase(),
      ) ??
      null;
    const recipeInput =
      budget.recipes.find((r) => r.productId === product.id) ?? null;

    let fixedMonthlyMxn = 0;
    let variableMonthlyMxn = 0;
    let mixedFixedMonthlyMxn = 0;
    let mixedVariableMonthlyMxn = 0;

    for (const item of budget.overheadItems) {
      if (!item.active) continue;
      const monthly =
        normalizeExpenseToMonthlyMxn(
          item.amountMxn,
          item.frequency,
          budget.openDaysPerMonth,
        ) *
        (Math.max(0, Math.min(100, item.branchSharePercent || 100)) / 100);
      if (item.classification === 'fijo') {
        fixedMonthlyMxn += monthly;
      } else if (item.classification === 'variable') {
        variableMonthlyMxn += monthly;
      } else {
        const fixedPortion = Math.min(
          monthly,
          Math.max(0, Number(item.fixedBaseAmountMxn ?? monthly * 0.5)),
        );
        mixedFixedMonthlyMxn += fixedPortion;
        mixedVariableMonthlyMxn += Math.max(0, monthly - fixedPortion);
      }
    }

    const monthlyUnits = Math.max(1, baseScenario.monthlyUnits || 1);
    const variablePoolPerUnitMxn =
      (variableMonthlyMxn + mixedVariableMonthlyMxn) / monthlyUnits;

    return {
      budget,
      baseScenario,
      evalItem,
      recipeInput,
      fixedMonthlyMxn,
      variableMonthlyMxn,
      mixedFixedMonthlyMxn,
      mixedVariableMonthlyMxn,
      mixedTotalMonthlyMxn: mixedFixedMonthlyMxn + mixedVariableMonthlyMxn,
      variablePoolPerUnitMxn,
    };
  }, [costingOverview, selectedScenarioKey, product.id, product.name]);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupRequired, setNewGroupRequired] = useState(false);
  const [newGroupMax, setNewGroupMax] = useState('2');
  const [newOptionDrafts, setNewOptionDrafts] = useState<
    Record<string, { name: string; price: string }>
  >({});

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savedTemplateId, setSavedTemplateId] = useState<string | null>(null);

  const handleCopyFromTemplate = (tpl: ModifierGroup) => {
    const alreadyExists = modifierGroups.some(
      (g) => g.name.trim().toLowerCase() === tpl.name.trim().toLowerCase(),
    );
    if (alreadyExists) return;
    const cloned: ModifierGroup = {
      ...tpl,
      id: `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      options: tpl.options.map((opt, idx) => ({
        ...opt,
        id: `opt-${Date.now().toString(36)}-${idx + 1}`,
      })),
    };
    setModifierGroups((prev) => [...prev, cloned]);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImageError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setImageError('Formato no soportado. Usa JPG, PNG o WebP.');
      return;
    }
    try {
      // Más ligera y siempre en JPG: WhatsApp no muestra fotos WebP
      setImageUrl(`data:image/jpeg;base64,${await prepareImage(file, 'foto')}`);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'No se pudo preparar la foto.');
    }
  };

  const handleAddModifierGroup = () => {
    const clean = newGroupName.trim();
    if (clean.length < 2) return;
    const maxSelect = Math.max(1, Number.parseInt(newGroupMax, 10) || 1);
    const created: ModifierGroup = {
      id: `grp-${Date.now().toString(36)}`,
      name: clean,
      required: newGroupRequired,
      minSelect: newGroupRequired ? 1 : 0,
      maxSelect,
      options: [],
    };
    setModifierGroups((prev) => [...prev, created]);
    setNewGroupName('');
    setNewGroupRequired(false);
    setNewGroupMax('2');
  };

  const handleAddOptionToGroup = (groupId: string) => {
    const draft = newOptionDrafts[groupId];
    const optName = draft?.name?.trim() ?? '';
    if (optName.length < 1) return;
    const pricePesos = Number.parseFloat(draft?.price || '0');
    const priceCents =
      !Number.isNaN(pricePesos) && pricePesos > 0 ? Math.round(pricePesos * 100) : 0;

    setModifierGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: [
                ...g.options,
                {
                  id: `opt-${Date.now().toString(36)}-${g.options.length + 1}`,
                  name: optName,
                  priceCents,
                  available: true,
                },
              ],
            }
          : g,
      ),
    );
    setNewOptionDrafts((prev) => ({ ...prev, [groupId]: { name: '', price: '' } }));
  };

  const pesosToCents = (value: string) =>
    Math.max(0, Math.round((Number.parseFloat(value) || 0) * 100));
  // El costo de un combo sale de sus productos: no se captura ni lleva receta propia
  const costFromCombo = isCombo && comboLines.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const baseCents = Math.max(0, Math.round(Number.parseFloat(basePricePesos || '0') * 100));
    const platPesos = Number.parseFloat(platformPricePesos);
    const pctNum = Number.parseFloat(platformPercent);
    const parsedCost = Number.parseFloat(costPesos);
    const parsedPrep = Number.parseInt(prepTimeMinutes, 10);

    const otherChannelPrices = product.branchChannelPrices.filter(
      (p) => !(p.branchId === branchId && p.channel === 'domicilio'),
    );
    const nextChannelPrices =
      !Number.isNaN(platPesos) && platPesos > 0
        ? [
            ...otherChannelPrices,
            {
              branchId,
              channel: 'domicilio' as const,
              priceCents: Math.round(platPesos * 100),
            },
          ]
        : otherChannelPrices;

    const payload: Partial<CatalogProduct> = {
      name: name.trim(),
      sku: sku.trim().toUpperCase(),
      categoryId,
      subcategory: subcategory.trim() || null,
      eligibleForPromos,
      basePriceCents: baseCents,
      platformMarkupPercent: !Number.isNaN(pctNum) && pctNum >= 0 ? pctNum : 30,
      branchChannelPrices: nextChannelPrices,
      costMode: costFromCombo ? 'manual' : costMode,
      costCents:
        costFromCombo ||
        costMode === 'auto_recipe' || Number.isNaN(parsedCost) || parsedCost < 0
          ? null
          : Math.round(parsedCost * 100),
      ...salePayload(sale),
      description: description.trim(),
      imageUrl,
      prepTimeMinutes:
        !Number.isNaN(parsedPrep) && parsedPrep >= 0 ? parsedPrep : null,
      isCombo,
      comboLines,
      modifierGroups,
    };
    await onSave(payload, saleBefore && !deductsRecipe && !costFromCombo ? stockInput(sale, saleBefore) : null);
  };

  const ownStock = invIngredients.find((i) => i.productId === product.id) ?? null;
  const deductsRecipe = usesInputs(linkedRecipe, invIngredients, product.id);


  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-screen flex-col bg-[#F6F7F9]">
      {/* Barra superior del editor */}
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-[#DFE5E8] bg-white px-4 shadow-2xs">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DFE5E8] bg-white px-3 py-2 text-xs font-semibold text-[#162A32] hover:bg-[#F6F7F9]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{product.isCombo ? 'Combos' : 'Catálogo'}</span>
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-[#162A32]">
              {isCombo ? 'Combo' : 'Producto'}: {name || product.name}
            </h1>
            <p className="text-xs text-[#48606A]">
              Configura imagen para menú en línea, tiempo de preparación, stock y extras
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {confirmDelete ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void onDelete(product.id)}
                className="min-h-[40px] rounded-xl bg-[#9B1C1C] px-3 py-1.5 text-xs font-bold text-white"
              >
                Confirmar borrar
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[40px] rounded-xl border border-[#DFE5E8] bg-white px-3 py-1.5 text-xs font-semibold"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label={isCombo ? 'Eliminar combo' : 'Eliminar producto'}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#DFE5E8] text-[#9B1C1C] hover:bg-[#FFF2F2]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Contenido en 2 columnas estilo editor profesional */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-6 p-4 pb-24 sm:p-6 lg:grid-cols-12">
        {/* COLUMNA IZQUIERDA (Detalles, Venta, Foto, Stock, KDS) */}
        <div className="space-y-5 lg:col-span-6">
          {/* Detalles */}
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
            <h2 className="text-base font-bold text-[#162A32]">Detalles</h2>
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#162A32]">
                  Nombre <span className="text-[#BD400D]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm font-medium"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#162A32]">
                    Categoría <span className="text-[#BD400D]">*</span>
                  </label>
                  <select
                    value={categoryId}
                    onChange={(e) => {
                      setCategoryId(e.target.value);
                      setSubcategory('');
                    }}
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-white px-3 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#162A32]">
                    Código / SKU
                  </label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 font-mono text-sm uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SubcategoryField
                  key={categoryId}
                  category={categories.find((c) => c.id === categoryId)}
                  products={allProducts}
                  value={subcategory}
                  onChange={setSubcategory}
                />
                <label className="mt-5 flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs font-bold text-[#103D40]">
                  <input
                    type="checkbox"
                    checked={eligibleForPromos}
                    onChange={(e) => setEligibleForPromos(e.target.checked)}
                    className="h-4 w-4 rounded border-[#DFE5E8]"
                  />
                  <span>Aplica en promociones (3x2, 2x1, %)</span>
                </label>
              </div>

              {/* Precios: Mesa/Domicilio + Plataformas con % automático */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-[#162A32]">
                    Precio Mesa / Domicilio ($ MXN) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={basePricePesos}
                    onChange={(e) => {
                      const next = e.target.value;
                      setBasePricePesos(next);
                      const base = Number.parseFloat(next);
                      const pct = Number.parseFloat(platformPercent);
                      if (!Number.isNaN(base) && base > 0 && !Number.isNaN(pct) && pct >= 0) {
                        setPlatformPricePesos(String(Math.round(base * (1 + pct / 100))));
                      }
                    }}
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <label className="block text-xs font-bold text-[#162A32]">
                      Precio Plataformas ($)
                    </label>
                    <label className="flex items-center gap-1 rounded-md bg-[#FFF5E0] px-1.5 py-0.5 text-[10px] font-bold text-[#8C4300]">
                      <span>+</span>
                      <input
                        type="number"
                        min={0}
                        max={200}
                        aria-label="Porcentaje automático plataformas"
                        value={platformPercent}
                        onChange={(e) => {
                          const nextPct = e.target.value;
                          setPlatformPercent(nextPct);
                          const base = Number.parseFloat(basePricePesos);
                          const pct = Number.parseFloat(nextPct);
                          if (!Number.isNaN(base) && base > 0 && !Number.isNaN(pct) && pct >= 0) {
                            setPlatformPricePesos(String(Math.round(base * (1 + pct / 100))));
                          }
                        }}
                        className="w-10 rounded bg-white px-1 py-0.5 text-center text-[11px] font-bold text-[#162A32] ring-1 ring-[#F5C065] tabular-nums"
                      />
                      <span>%</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={platformPricePesos}
                    onChange={(e) => setPlatformPricePesos(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm font-bold tabular-nums"
                  />
                </div>
              </div>

              {costFromCombo ? (
                <p className="rounded-xl bg-[#F6F7F9] p-3 text-sm">
                  El costo se suma solo con los productos del combo. Su utilidad y margen están en «Qué
                  incluye y cuánto deja».
                </p>
              ) : (
                <>
              {/* Costo */}
              <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
                <span className="block text-xs font-bold text-[#162A32]">Costo</span>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCostMode('manual')}
                    className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold ${
                      costMode === 'manual'
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-white text-[#162A32]'
                    }`}
                  >
                    Manual ($)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCostMode('auto_recipe')}
                    className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold ${
                      costMode === 'auto_recipe'
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-white text-[#162A32]'
                    }`}
                  >
                    Automático por receta
                  </button>
                </div>
                {costMode === 'manual' ? (
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={costPesos}
                    onChange={(e) => setCostPesos(e.target.value)}
                    placeholder="Ej. 48.00 ($ MXN)"
                    className="mt-2 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-sm tabular-nums"
                  />
                ) : (
                  <p className="mt-2 text-xs text-[#48606A]">
                    {linkedRecipe
                      ? `Costo automático calculado desde receta (${linkedRecipe.lines.length} insumos · rendimiento ${linkedRecipe.yieldPercent}%): ${formatMxn(linkedRecipe.computedCostCents)}`
                      : 'Se calculará automáticamente en cuanto vincules una receta en Inventario.'}
                  </p>
                )}
              </div>

              {/* Radiografía completa de costos: Receta + Costeo Avanzado (Fijos, Variables y Mixtos) */}
              <div className="rounded-xl border border-[#103D40]/20 bg-[#F4F9F9] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#103D40]">
                    <Calculator className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-extrabold uppercase tracking-wide">
                      Desglose de Costos (Receta + Costeo Avanzado)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={onOpenSheet}
                      className="text-[#103D40] underline hover:text-[#BD400D]"
                    >
                      Editar receta
                    </button>
                    <Link
                      href="/administracion/costeo"
                      className="text-[#BD400D] underline hover:text-[#9F350A]"
                    >
                      Costeo avanzado ↗
                    </Link>
                  </div>
                </div>

                {loadingCosting ? (
                  <p className="text-xs text-[#48606A]">
                    Cargando información de receta y gastos fijos/variables/mixtos...
                  </p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {/* 1. Receta */}
                    <div className="rounded-lg border border-[#DFE5E8] bg-white p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#162A32]">
                          1. Costo de Receta (Insumos)
                        </span>
                        <span className="font-mono font-extrabold text-[#103D40]">
                          {linkedRecipe
                            ? formatMxn(linkedRecipe.computedCostCents)
                            : costMode === 'manual' && costPesos
                              ? formatMxn(Math.round((Number.parseFloat(costPesos) || 0) * 100))
                              : '$0.00'}
                        </span>
                      </div>
                      {linkedRecipe ? (
                        <ul className="mt-2 space-y-1 border-t border-[#F0F3F5] pt-2 text-[11px] text-[#48606A]">
                          {linkedRecipe.lines.map((line, i) => {
                            if (line.kind === 'subrecipe') {
                              const sr = invSubRecipes.find((s) => s.id === line.refId);
                              const srTotalCents = sr
                                ? sr.lines.reduce((acc, sl) => {
                                    if (sl.kind !== 'ingredient') return acc;
                                    const si = invIngredients.find((x) => x.id === sl.refId);
                                    return (
                                      acc +
                                      (si ? computeIngredientLineCostCents(si, sl.quantityBase) : 0)
                                    );
                                  }, 0)
                                : 0;
                              const srLineCostCents =
                                sr && sr.yieldBaseQty > 0
                                  ? Math.round((srTotalCents * line.quantityBase) / sr.yieldBaseQty)
                                  : 0;
                              return (
                                <li key={i} className="flex justify-between gap-2">
                                  <span>
                                    [Subreceta] {sr?.name ?? line.refId} ({line.quantityBase}{' '}
                                    {sr?.yieldUnit ?? ''})
                                  </span>
                                  <span className="font-mono font-semibold text-[#162A32]">
                                    {formatMxn(srLineCostCents)}
                                  </span>
                                </li>
                              );
                            }
                            const ing = invIngredients.find((x) => x.id === line.refId);
                            const lineCostCents = ing
                              ? computeIngredientLineCostCents(ing, line.quantityBase)
                              : 0;
                            return (
                              <li key={i} className="flex justify-between gap-2">
                                <span>
                                  {ing?.name ?? line.refId} (
                                  {ing
                                    ? formatBaseQuantity(line.quantityBase, ing.baseUnit)
                                    : line.quantityBase}
                                  )
                                </span>
                                <span className="font-mono font-semibold text-[#162A32]">
                                  {formatMxn(lineCostCents)}
                                </span>
                              </li>
                            );
                          })}
                          <li className="flex justify-between pt-1 text-[10px] text-[#48606A]">
                            <span>Rendimiento de receta:</span>
                            <span className="font-bold">{linkedRecipe.yieldPercent}%</span>
                          </li>
                        </ul>
                      ) : (
                        <p className="mt-1 text-[11px] text-[#48606A]">
                          Sin receta vinculada todavía. Captúrala en Inventario → Recetas para desglosar cada insumo.
                        </p>
                      )}
                    </div>

                    {/* 2. Gastos Fijos, Variables y Mixtos tomados de Costeo Avanzado */}
                    {costingBreakdown ? (
                      <>
                        <div className="rounded-lg border border-[#DFE5E8] bg-white p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-[#162A32]">
                              2. Gastos de Operación (Costeo Avanzado · Escenario{' '}
                              {selectedScenarioKey === 'bajo'
                                ? 'Bajo'
                                : selectedScenarioKey === 'alto'
                                  ? 'Alto'
                                  : 'Medio / Base'}
                              )
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <div className="inline-flex rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] p-0.5 text-[10px] font-bold">
                                {(
                                  [
                                    { key: 'bajo', label: 'Bajo' },
                                    { key: 'base', label: 'Medio' },
                                    { key: 'alto', label: 'Alto' },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() => setSelectedScenarioKey(opt.key)}
                                    className={`rounded-md px-2 py-0.5 transition ${
                                      selectedScenarioKey === opt.key
                                        ? 'bg-[#103D40] text-white'
                                        : 'text-[#48606A] hover:text-[#162A32]'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                              <span className="rounded bg-[#F6F7F9] px-1.5 py-0.5 text-[10px] font-semibold text-[#48606A]">
                                {costingBreakdown.baseScenario.monthlyUnits} u/mes ·{' '}
                                {costingBreakdown.budget.allocationMethod}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-[11px]">
                            <div className="rounded-lg bg-[#F6F7F9] p-2">
                              <span className="block text-[10px] text-[#48606A]">Gastos Fijos/mes</span>
                              <span className="font-mono font-bold text-[#162A32]">
                                {formatMxn(Math.round(costingBreakdown.fixedMonthlyMxn * 100))}
                              </span>
                            </div>
                            <div className="rounded-lg bg-[#F6F7F9] p-2">
                              <span className="block text-[10px] text-[#48606A]">Gastos Variables/mes</span>
                              <span className="font-mono font-bold text-[#162A32]">
                                {formatMxn(Math.round(costingBreakdown.variableMonthlyMxn * 100))}
                              </span>
                            </div>
                            <div className="rounded-lg bg-[#F6F7F9] p-2">
                              <span className="block text-[10px] text-[#48606A]">Gastos Mixtos/mes</span>
                              <span className="font-mono font-bold text-[#162A32]">
                                {formatMxn(Math.round(costingBreakdown.mixedTotalMonthlyMxn * 100))}
                              </span>
                              <span className="block text-[9px] text-[#48606A]">
                                Fijo {formatMxn(Math.round(costingBreakdown.mixedFixedMonthlyMxn * 100))} / Var{' '}
                                {formatMxn(Math.round(costingBreakdown.mixedVariableMonthlyMxn * 100))}
                              </span>
                            </div>
                          </div>

                          {(() => {
                            const ev = costingBreakdown.evalItem;
                            const ri = costingBreakdown.recipeInput;
                            const monthlyUnits = Math.max(
                              1,
                              costingBreakdown.baseScenario.monthlyUnits || 1,
                            );
                            const taxRate = ri?.taxRateDecimal ?? 0.16;
                            const listPriceMxn =
                              ev?.listPriceMxn ??
                              (Number.parseFloat(basePricePesos) || product.basePriceCents / 100);
                            const netPriceMxn =
                              ev?.netPriceMxn ?? listPriceMxn / (1 + Math.max(0, taxRate));
                            const ingredientsCostMxn = ev
                              ? (ri?.ingredientsCostMxn ?? 0)
                              : linkedRecipe
                                ? linkedRecipe.computedCostCents / 100
                                : costMode === 'manual' && costPesos
                                  ? Number.parseFloat(costPesos) || 0
                                  : 0;
                            const variableUnitMxn = ev
                              ? Math.max(0, ev.totalVariableCostMxn - (ri?.ingredientsCostMxn ?? 0))
                              : costingBreakdown.variablePoolPerUnitMxn;
                            const fixedUnitMxn = ev
                              ? ev.allocatedFixedUnitMxn
                              : (costingBreakdown.fixedMonthlyMxn +
                                  costingBreakdown.mixedFixedMonthlyMxn) /
                                monthlyUnits;
                            const totalCostMxn = ev
                              ? ev.totalEstimatedCostMxn
                              : ingredientsCostMxn + variableUnitMxn + fixedUnitMxn;
                            const unitProfitMxn = ev
                              ? ev.unitOperatingResultMxn
                              : netPriceMxn - totalCostMxn;
                            const marginPct = ev
                              ? ev.operatingMarginPct
                              : netPriceMxn > 0
                                ? (unitProfitMxn / netPriceMxn) * 100
                                : null;
                            const targetMargin = ri?.targetMarginDecimal ?? 0.35;
                            const suggestedListMxn = ev
                              ? ev.suggestedListPriceMxn
                              : totalCostMxn > 0
                                ? (totalCostMxn / Math.max(0.05, 1 - targetMargin)) *
                                  (1 + Math.max(0, taxRate))
                                : null;

                            return (
                              <div className="space-y-1.5 border-t border-[#F0F3F5] pt-2.5 text-[11px]">
                                <div className="flex justify-between">
                                  <span className="font-semibold text-[#162A32]">
                                    Precio del producto (lista con IVA):
                                  </span>
                                  <span className="font-mono font-bold text-[#162A32]">
                                    {formatMxn(Math.round(listPriceMxn * 100))}{' '}
                                    <span className="text-[10px] font-normal text-[#48606A]">
                                      (sin IVA: {formatMxn(Math.round(netPriceMxn * 100))})
                                    </span>
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-[#48606A]">
                                    (-) Insumos de receta (con merma):
                                  </span>
                                  <span className="font-mono font-bold text-[#162A32]">
                                    {formatMxn(Math.round(ingredientsCostMxn * 100))}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-[#48606A]">
                                    (-) Gastos variables unitarios (pool var./mixto
                                    {ev ? ' + empaque/comisión' : ''}):
                                  </span>
                                  <span className="font-mono font-bold text-[#162A32]">
                                    {formatMxn(Math.round(variableUnitMxn * 100))}
                                  </span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-[#48606A]">
                                    (-) Gastos fijos asignados por unidad (fijos + porción fija mixtos):
                                  </span>
                                  <span className="font-mono font-bold text-[#162A32]">
                                    {formatMxn(Math.round(fixedUnitMxn * 100))}
                                  </span>
                                </div>
                                <div className="flex justify-between border-t border-[#DFE5E8] pt-1.5 text-xs font-extrabold">
                                  <span className="text-[#103D40]">
                                    Costo total del producto (Insumos + Gastos):
                                  </span>
                                  <span className="font-mono text-[#103D40]">
                                    {formatMxn(Math.round(totalCostMxn * 100))}
                                  </span>
                                </div>
                                <div className="grid grid-cols-2 gap-2 pt-1">
                                  <div
                                    className={`rounded-lg border px-2.5 py-2 ${
                                      unitProfitMxn < 0
                                        ? 'border-red-200 bg-red-50'
                                        : 'border-emerald-200 bg-emerald-50'
                                    }`}
                                  >
                                    <span className="block text-[10px] font-semibold text-[#48606A]">
                                      Utilidad por producto (después de gastos)
                                    </span>
                                    <span
                                      className={`font-mono text-sm font-extrabold ${
                                        unitProfitMxn < 0 ? 'text-[#9B1C1C]' : 'text-[#0B6640]'
                                      }`}
                                    >
                                      {formatMxn(Math.round(unitProfitMxn * 100))}
                                    </span>
                                  </div>
                                  <div
                                    className={`rounded-lg border px-2.5 py-2 ${
                                      (marginPct ?? 0) < 0
                                        ? 'border-red-200 bg-red-50'
                                        : 'border-emerald-200 bg-emerald-50'
                                    }`}
                                  >
                                    <span className="block text-[10px] font-semibold text-[#48606A]">
                                      Margen operativo por producto
                                    </span>
                                    <span
                                      className={`font-mono text-sm font-extrabold ${
                                        (marginPct ?? 0) < 0 ? 'text-[#9B1C1C]' : 'text-[#0B6640]'
                                      }`}
                                    >
                                      {marginPct !== null ? `${marginPct.toFixed(1)}%` : '—'}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                  {!ev && (
                                    <span className="text-[10px] text-[#64748B]">
                                      Cálculo en vivo con precio actual y escenario{' '}
                                      {selectedScenarioKey === 'bajo'
                                        ? 'Bajo'
                                        : selectedScenarioKey === 'alto'
                                          ? 'Alto'
                                          : 'Medio / Base'}
                                      .
                                    </span>
                                  )}
                                  {suggestedListMxn !== null && (
                                    <span className="rounded bg-[#E8F7F0] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0B6640]">
                                      Precio sugerido ({Math.round(targetMargin * 100)}% margen + IVA):{' '}
                                      {formatMxn(Math.round(suggestedListMxn * 100))}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </>
                    ) : (
                      <p className="rounded-lg border border-dashed border-[#DFE5E8] bg-white p-2.5 text-[11px] text-[#48606A]">
                        Configura tus gastos fijos, variables y mixtos en{' '}
                        <Link href="/administracion/costeo" className="font-bold text-[#BD400D] underline">
                          Costeo avanzado
                        </Link>{' '}
                        para ver aquí el costo fijo asignado y margen operativo real de este platillo.
                      </p>
                    )}
                  </div>
                )}
              </div>
                </>
              )}

            </div>
          </section>

          {/* Venta y Qué verán tus clientes (Descripción + Foto) */}
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
            <h2 className="text-base font-bold text-[#162A32]">Venta</h2>

            <div className="mt-2 space-y-3.5">
              <SaleFields
                values={sale}
                onChange={changeSale}
                branchId={branchId}
                prepAreas={prepAreas}
                onAreaCreated={onAreaCreated}
                withArea={!costFromCombo}
              />

              <div className="border-t border-[#F0F3F5] pt-3">
                <h3 className="text-sm font-bold text-[#162A32]">
                  Qué verán tus clientes sobre el producto
                </h3>

                <div className="mt-2.5">
                  <label className="block text-xs font-bold text-[#162A32]">
                    Descripción
                  </label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe ingredientes, presentación o porción para tu menú en línea..."
                    className="mt-1 w-full rounded-xl border border-[#DFE5E8] p-3 text-sm"
                  />
                </div>

                {/* Subida de Foto para el menú en línea */}
                <div className="mt-3">
                  <span className="block text-xs font-bold text-[#162A32]">
                    Foto del producto (menú en línea)
                  </span>
                  <div className="mt-2 flex flex-wrap items-center gap-4">
                    <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#DFE5E8] bg-[#F6F7F9]">
                      {imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imageUrl}
                          alt={`Foto de ${name}`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ImagePlus
                          className="h-7 w-7 text-[#48606A]/60"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap gap-2">
                        <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#103D40] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0B2D30]">
                          <ImagePlus className="h-4 w-4" aria-hidden="true" />
                          <span>{imageUrl ? 'Cambiar imagen' : 'Establecer imagen'}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => void handleImageUpload(e)}
                            className="sr-only"
                          />
                        </label>
                        {imageUrl && (
                          <button
                            type="button"
                            onClick={() => setImageUrl(null)}
                            className="min-h-[40px] rounded-xl border border-[#DFE5E8] px-3 py-2 text-xs font-semibold text-[#9B1C1C] hover:bg-[#FFF2F2]"
                          >
                            Quitar foto
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-[#48606A]">
                        Una foto JPG, PNG o WebP. Se ve en tu tienda y el asistente la manda por WhatsApp.
                      </p>
                      {imageError && (
                        <p role="alert" className="text-xs font-semibold text-[#9B1C1C]">
                          {imageError}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Control de Stock y Monitor de cocina (KDS) */}
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
            <h2 className="text-base font-bold text-[#162A32]">Control de Stock</h2>
            <div className="mt-3">
              {costFromCombo ? (
                <p className="text-sm text-[#48606A]">
                  Al venderlo se descuenta el stock de cada producto del combo.
                </p>
              ) : (
                <StockFields
                  values={sale}
                  onChange={changeSale}
                  suppliers={suppliers}
                  recipe={deductsRecipe}
                  own={ownStock}
                  branchId={branchId}
                  cost={costPesos}
                  onSupplierCreated={(supplier) => setSuppliers((prev) => [...prev, supplier])}
                />
              )}
            </div>

            <div className="mt-4 border-t border-[#F0F3F5] pt-4">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#103D40]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#162A32]">
                  Monitor de cocina (KDS)
                </h2>
              </div>
              <div className="mt-2.5">
                <label
                  htmlFor="prep-time-input"
                  className="block text-xs font-bold text-[#162A32]"
                >
                  Tiempo de preparación promedio (minutos)
                </label>
                <input
                  id="prep-time-input"
                  type="number"
                  min={0}
                  max={240}
                  value={prepTimeMinutes}
                  onChange={(e) => setPrepTimeMinutes(e.target.value)}
                  placeholder="Ej. 12"
                  className="mt-1.5 h-11 w-40 rounded-xl border border-[#DFE5E8] px-3 text-sm font-bold tabular-nums"
                />
                <p className="mt-1 text-xs text-[#48606A]">
                  Se usará como referencia de alertas y tiempos en el monitor de cocina.
                </p>
              </div>
            </div>
          </section>
        </div>

        {/* COLUMNA DERECHA (Receta, Productos asociados y Grupos modificadores) */}
        <div className="space-y-5 lg:col-span-6">
          {/* Productos del combo */}
          {isCombo && (
            <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 text-[#103D40]">
                <Layers className="h-5 w-5" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#162A32]">Qué incluye y cuánto deja</h2>
              </div>
              {comboLines.length === 0 && product.comboItems.length > 0 && (
                <p className="text-xs text-[#48606A]">
                  Antes decía: {product.comboItems.join(', ')}. Elige los productos para calcular su
                  costo, descontar su inventario y mandar cada uno a su barra.
                </p>
              )}
              <ComboFields
                products={allProducts}
                categories={categories}
                ownId={product.id}
                lines={comboLines}
                onChange={setComboLines}
                costOf={(p) => unitCostCents(p, allProducts, recipes)}
                priceCents={pesosToCents(basePricePesos)}
                platformCents={pesosToCents(platformPricePesos)}
              />
              {costFromCombo && (
                <ComboRealProfit
                  budget={costingOverview?.budget ?? null}
                  loading={loadingCosting}
                  error={costingError}
                  scenario={selectedScenarioKey}
                  onScenario={setSelectedScenarioKey}
                  productId={product.id}
                  priceCents={pesosToCents(basePricePesos)}
                  costCents={comboLines.reduce((sum, line) => {
                    const part = allProducts.find((p) => p.id === line.productId);
                    return sum + (part ? (unitCostCents(part, allProducts, recipes) ?? 0) : 0) * line.quantity;
                  }, 0)}
                />
              )}
              <ComboStations lines={comboLines} products={allProducts} prepAreas={prepAreas} />
              <button
                type="button"
                onClick={() => {
                  setIsCombo(false);
                  setComboLines([]);
                }}
                className="min-h-[44px] text-sm font-semibold text-[#134B9A] underline"
              >
                Convertir en producto normal
              </button>
            </section>
          )}

          {!costFromCombo && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Tarjeta Receta */}
            <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 text-[#103D40]">
                <ChefHat className="h-5 w-5" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#162A32]">Receta y ficha técnica</h2>
              </div>
              <p className="mt-2 text-xs text-[#48606A]">
                Ingredientes, pasos, tiempos y presentación. Con ella se calcula el costo y se descuenta inventario.
              </p>
              <button
                type="button"
                onClick={onOpenSheet}
                className="mt-3 min-h-[44px] w-full rounded-xl bg-[#103D40] px-3 py-2 text-xs font-bold text-white hover:bg-[#0B2D30]"
              >
                Abrir ficha técnica
              </button>
              <p className="mt-1 text-[11px] text-[#48606A]">
                Guarda antes los cambios que hiciste en el producto.
              </p>
              <button
                type="button"
                onClick={() => setCostMode('auto_recipe')}
                className={`mt-3 min-h-[40px] w-full rounded-xl border px-3 py-2 text-xs font-bold ${
                  costMode === 'auto_recipe'
                    ? 'border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
                    : 'border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32] hover:bg-white'
                }`}
              >
                {costMode === 'auto_recipe'
                  ? '✓ Costo automático por receta activado'
                  : 'Activar costo automático por receta'}
              </button>
            </section>

          </div>
          )}

          {/* Grupos modificadores (Extras y opciones) */}
          <section className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs">
            <div className="flex items-center gap-2 text-[#103D40]">
              <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
              <h2 className="text-base font-bold text-[#162A32]">
                Grupos modificadores ({modifierGroups.length})
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#48606A]">
              Agrega extras obligatorios u opcionales o cópialos en 1 clic desde tu biblioteca reutilizable.
            </p>

            {/* Copiar desde Biblioteca de grupos reutilizables */}
            {modifierTemplates.length > 0 && (
              <div className="mt-3 rounded-xl border border-[#B5D1FB] bg-[#F5F9FF] p-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#134B9A]">
                  <CopyPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Copiar desde biblioteca (sin volver a capturar)</span>
                </div>
                <div className="mt-2 space-y-1.5">
                  {modifierTemplates.map((tpl) => {
                    const alreadyAdded = modifierGroups.some(
                      (g) => g.name.trim().toLowerCase() === tpl.name.trim().toLowerCase(),
                    );
                    return (
                      <div
                        key={tpl.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE5E8] bg-white px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#162A32]">{tpl.name}</div>
                          <div className="truncate text-[11px] text-[#48606A]">
                            {tpl.options
                              .map(
                                (o) =>
                                  `${o.name}${o.priceCents > 0 ? ` +${formatMxn(o.priceCents, { showDecimalsWhenWhole: false })}` : ''}`,
                              )
                              .join(' · ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={alreadyAdded}
                          onClick={() => handleCopyFromTemplate(tpl)}
                          className={`min-h-[34px] shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold ${
                            alreadyAdded
                              ? 'bg-[#E8F7F0] text-[#0B6640]'
                              : 'bg-[#103D40] text-white hover:bg-[#0B2D30]'
                          }`}
                        >
                          {alreadyAdded ? '✓ Agregado' : '+ Copiar aquí'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Lista de grupos existentes */}
            <div className="mt-3 space-y-3">
              {modifierGroups.map((group) => {
                const draft = newOptionDrafts[group.id] ?? { name: '', price: '' };
                return (
                  <div
                    key={group.id}
                    className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-bold text-[#162A32]">
                          {group.name}
                        </span>
                        <span className="ml-2 rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#103D40]">
                          {group.required ? 'Obligatorio' : 'Opcional'} · Máx. {group.maxSelect}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void onSaveAsTemplate(group).then(() => {
                              setSavedTemplateId(group.id);
                              window.setTimeout(() => setSavedTemplateId(null), 2500);
                            });
                          }}
                          title="Guardar este grupo en la biblioteca reutilizable"
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-[#103D40] ring-1 ring-[#DFE5E8] hover:bg-[#F0F7F7]"
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {savedTemplateId === group.id
                              ? 'Guardado en biblioteca'
                              : 'Guardar en biblioteca'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModifierGroups((prev) =>
                              prev.filter((g) => g.id !== group.id),
                            )
                          }
                          aria-label={`Eliminar grupo ${group.name}`}
                          className="text-[#9B1C1C] hover:underline"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {group.options.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {group.options.map((opt) => (
                          <li
                            key={opt.id}
                            className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-xs"
                          >
                            <span className="font-medium">{opt.name}</span>
                            <div className="flex items-center gap-2">
                              <span className="font-bold tabular-nums text-[#162A32]">
                                {opt.priceCents > 0
                                  ? `+${formatMxn(opt.priceCents)}`
                                  : 'Incluido'}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setModifierGroups((prev) =>
                                    prev.map((g) =>
                                      g.id === group.id
                                        ? {
                                            ...g,
                                            options: g.options.filter(
                                              (o) => o.id !== opt.id,
                                            ),
                                          }
                                        : g,
                                    ),
                                  )
                                }
                                aria-label={`Quitar opción ${opt.name}`}
                                className="text-[#9B1C1C]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Agregar opción al grupo */}
                    <div className="mt-2.5 flex gap-1.5">
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) =>
                          setNewOptionDrafts((prev) => ({
                            ...prev,
                            [group.id]: { ...draft, name: e.target.value },
                          }))
                        }
                        placeholder="Opción (ej. Queso extra)"
                        className="h-9 flex-1 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs"
                      />
                      <input
                        type="number"
                        min={0}
                        value={draft.price}
                        onChange={(e) =>
                          setNewOptionDrafts((prev) => ({
                            ...prev,
                            [group.id]: { ...draft, price: e.target.value },
                          }))
                        }
                        placeholder="+$ MXN"
                        className="h-9 w-24 rounded-lg border border-[#DFE5E8] bg-white px-2 text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddOptionToGroup(group.id)}
                        className="h-9 rounded-lg bg-[#103D40] px-3 text-xs font-bold text-white"
                      >
                        + Opción
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Crear nuevo grupo modificador */}
            <div className="mt-4 rounded-xl border border-dashed border-[#C5D1D6] p-3">
              <div className="text-xs font-bold text-[#162A32]">
                Agregar nuevo grupo modificador
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-[#48606A]">
                    Nombre del grupo
                  </label>
                  <input
                    type="text"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="Ej. Tipo de leche, Extras..."
                    className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="new-group-max-input"
                    className="block text-[11px] font-bold text-[#48606A]"
                  >
                    Cant. Máx.
                  </label>
                  <input
                    id="new-group-max-input"
                    type="number"
                    min={1}
                    max={20}
                    value={newGroupMax}
                    onChange={(e) => setNewGroupMax(e.target.value)}
                    placeholder="Ej. 2"
                    aria-label="Cant. Máx. de opciones permitidas"
                    className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] px-2.5 text-xs font-bold tabular-nums"
                  />
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={newGroupRequired}
                    onChange={(e) => setNewGroupRequired(e.target.checked)}
                    className="h-4 w-4 accent-[#103D40]"
                  />
                  <span>Selección obligatoria</span>
                </label>
                <button
                  type="button"
                  onClick={handleAddModifierGroup}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#103D40] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0B2D30]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Agregar grupo</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Pie fijo Guardar / Cancelar */}
      <footer className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-end gap-3 border-t border-[#DFE5E8] bg-white px-6 py-3 shadow-md">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-5 py-2 text-sm font-semibold text-[#162A32] hover:bg-[#F6F7F9]"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-6 py-2 text-sm font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
        </button>
      </footer>
    </form>
  );
}

/** A qué barra se manda cada producto del combo */
function ComboStations({
  lines,
  products,
  prepAreas,
}: {
  lines: readonly ComboLine[];
  products: readonly CatalogProduct[];
  prepAreas: readonly PrepAreaConfig[];
}) {
  if (lines.length === 0) return null;
  return (
    <div className="rounded-xl bg-[#F6F7F9] p-3 text-sm">
      <p className="font-bold">En cocina sale en</p>
      <ul className="mt-1 space-y-0.5">
        {lines.map((l) => {
          const part = products.find((p) => p.id === l.productId);
          const area = prepAreas.find((a) => a.id === part?.prepAreaId);
          return (
            part && (
              <li key={l.productId} className={area ? '' : 'text-[#8C4300]'}>
                {part.name}: {area?.name ?? 'sin área asignada, elígela en su ficha'}
              </li>
            )
          );
        })}
      </ul>
    </div>
  );
}
