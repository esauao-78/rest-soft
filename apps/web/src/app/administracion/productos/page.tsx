'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  LayoutGrid,
  Layers,
  List,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  CHANNEL_LABELS,
  computeIngredientLineCostCents,
  convertToBaseUnit,
  formatBaseQuantity,
  formatMxn,
  resolveProductBasePriceCents,
  unitCostCents,
  type CatalogCategory,
  type CatalogProduct,
  type ComboLine,
  type CsvImportPreviewResponse,
  type InventoryIngredient,
  type InventoryInputUnit,
  type ModifierGroup,
  type ModifierRecipeLine,
  type PrepAreaConfig,
  type ProductRecipe,
  type SalesChannel,
  type SubRecipe,
  type SupplierRecord,
} from '@mesa-norte/contracts';
import { apiClient, ApiClientError, getStoredBranchId } from '@/lib/api-client';
import { CategoriesManager } from '@/components/catalog/CategoriesManager';
import { ComboFields } from '@/components/catalog/ComboFields';
import { SubcategoryField } from '@/components/catalog/SubcategoryField';
import { ProductEditorView } from '@/components/catalog/ProductEditorView';
import { ProductPhotos } from '@/components/catalog/ProductPhotos';
import { ProductList, ProductThumb } from '@/components/catalog/ProductList';
import {
  SaleFields,
  StockFields,
  salePayload,
  saleValuesOf,
  stockInput,
  type SaleValues,
  type StockInput,
} from '@/components/catalog/ProductSaleFields';
import { TechnicalSheets } from '@/components/catalog/TechnicalSheets';
import { productMargin } from '@/lib/product-margin';
import { useUrlTab } from '@/components/suite/hooks';
import { Notice, Tabs } from '@/components/suite/kit';
import { ModuleNav } from '@/components/suite/ModuleNav';

const SAMPLE_CSV = [
  'sku,nombre,categoria,precio,combo',
  'CSV-001,Rollo Camarón Especial,Sushi y Rollos,180,no',
  'CSV-002,Tostada de Pulpo,Mariscos,abc,no',
  'CSV-003,Agua de Jamaica,Bebidas,40,no',
].join('\n');

const TABS = [
  ['productos', 'Productos'],
  ['categorias', 'Categorías'],
  ['fichas', 'Fichas técnicas'],
  ['fotos', 'Fotos'],
] as const;

const VIEW_KEY = 'mesa-norte:products:view:v1';

export default function ProductosCatalogoPage() {
  const [tab, setTab] = useUrlTab(
    TABS.map(([key]) => key),
    'productos',
  );
  const [sheetProductId, setSheetProductId] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [branchName, setBranchName] = useState('');
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [modifierTemplates, setModifierTemplates] = useState<ModifierGroup[]>([]);
  const [prepAreas, setPrepAreas] = useState<PrepAreaConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filtros
  const [selectedCategory, setSelectedCategory] = useState<string>('todas');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [channelPreview, setChannelPreview] = useState<SalesChannel>('mesa');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'lista' | 'imagen'>('imagen');
  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === 'lista') setView('lista');
  }, []);
  const changeView = (next: 'lista' | 'imagen') => {
    setView(next);
    localStorage.setItem(VIEW_KEY, next);
  };

  // Modal Nuevo Producto
  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSku, setNewSku] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('');
  const [quickCatName, setQuickCatName] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);
  const [newPricePesos, setNewPricePesos] = useState('');
  const [newPlatformPercent, setNewPlatformPercent] = useState('30');
  const [newPlataformasPesos, setNewPlataformasPesos] = useState('');
  const [newCostMode, setNewCostMode] = useState<'manual' | 'auto_recipe'>('manual');
  const [newCostPesos, setNewCostPesos] = useState('');
  const [availableRecipes, setAvailableRecipes] = useState<ProductRecipe[]>([]);
  const [invIngredients, setInvIngredients] = useState<InventoryIngredient[]>([]);
  const [invSubRecipes, setInvSubRecipes] = useState<SubRecipe[]>([]);
  const [selectedRecipeId, setSelectedRecipeId] = useState('');
  const [newIsCombo, setNewIsCombo] = useState(false);
  const [newComboLines, setNewComboLines] = useState<ComboLine[]>([]);
  const [newSubcategory, setNewSubcategory] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newSale, setNewSale] = useState<SaleValues>(() => saleValuesOf(null));
  const changeNewSale = (change: Partial<SaleValues>) =>
    setNewSale((prev) => ({ ...prev, ...change }));
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [newSelectedTemplateIds, setNewSelectedTemplateIds] = useState<string[]>([]);

  // Modal Biblioteca de Grupos de Extras reutilizables
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplRequired, setTplRequired] = useState(false);
  const [tplMax, setTplMax] = useState('3');
  const [tplOptions, setTplOptions] = useState<
    Array<{
      name: string;
      price: string;
      recipeLines: ModifierRecipeLine[];
    }>
  >([{ name: '', price: '', recipeLines: [] }]);
  const [tplLineDrafts, setTplLineDrafts] = useState<
    Record<number, { refValue: string; qty: string; unit: InventoryInputUnit }>
  >({});

  const computeModifierLinesCostCents = useCallback(
    (lines: ModifierRecipeLine[] | undefined): number => {
      if (!lines || lines.length === 0) return 0;
      let total = 0;
      for (const l of lines) {
        if (l.kind === 'ingredient') {
          const ing = invIngredients.find((i) => i.id === l.refId);
          if (ing) total += computeIngredientLineCostCents(ing, l.quantityBase);
        } else {
          const sr = invSubRecipes.find((s) => s.id === l.refId);
          if (sr && sr.yieldBaseQty > 0) {
            const srTotalCents = sr.lines.reduce((acc, sl) => {
              if (sl.kind !== 'ingredient') return acc;
              const si = invIngredients.find((i) => i.id === sl.refId);
              return acc + (si ? computeIngredientLineCostCents(si, sl.quantityBase) : 0);
            }, 0);
            total += Math.round((srTotalCents * l.quantityBase) / sr.yieldBaseQty);
          }
        }
      }
      return total;
    },
    [invIngredients, invSubRecipes],
  );

  // Modal Importar CSV
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [csvPreview, setCsvPreview] = useState<CsvImportPreviewResponse | null>(null);
  const [csvResultMsg, setCsvResultMsg] = useState<string | null>(null);

  // Editor completo de producto (estilo 2 columnas tras capturar/seleccionar producto)
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);

  // Panel Probador de Variantes y Extras
  const [testingProduct, setTestingProduct] = useState<CatalogProduct | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const [selectionValidation, setSelectionValidation] = useState<{
    ok: boolean;
    message: string;
    totalCents?: number;
  } | null>(null);

  const loadCatalog = useCallback(async (targetBranchId: string) => {
    const res = await apiClient.getBranchCatalog(targetBranchId);
    setCategories(res.categories);
    setProducts(res.products);
    setModifierTemplates(res.modifierTemplates ?? []);
    setPrepAreas(res.prepAreas);
    setNewCategoryId((prev) => prev || res.categories[0]?.id || '');
    setNewSale((prev) => ({ ...prev, prepAreaId: prev.prepAreaId || res.prepAreas[0]?.id || '' }));
    try {
      const invRes = await apiClient.getBranchInventory(targetBranchId);
      setAvailableRecipes(invRes.productRecipes ?? []);
      setInvIngredients(invRes.ingredients ?? []);
      setInvSubRecipes(invRes.subRecipes ?? []);
      setSuppliers(invRes.suppliers ?? []);
    } catch {
      // Plan básico o sin módulo recetas: continuar sin bloquear catálogo
    }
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
        setBranchName(`${me.session.organization.name} · ${branch.name}`);
        await loadCatalog(branch.id);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Inicia sesión para administrar el catálogo.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadCatalog]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = selectedCategory === 'todas' || p.categoryId === selectedCategory;
      const favOk = !onlyFavorites || p.isFavorite;
      const qOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q);
      return catOk && favOk && qOk;
    });
  }, [products, selectedCategory, onlyFavorites, search]);

  const handleToggleFavorite = async (product: CatalogProduct) => {
    if (!branchId) return;
    try {
      await apiClient.updateProduct(branchId, product.id, {
        isFavorite: !product.isFavorite,
      });
      await loadCatalog(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar favorito.');
    }
  };

  const handleToggleAvailable = async (product: CatalogProduct) => {
    if (!branchId) return;
    try {
      await apiClient.updateProduct(branchId, product.id, {
        available: !product.available,
      });
      await loadCatalog(branchId);
      setNotice(
        `${product.name}: ${!product.available ? 'activo en el menú' : 'fuera del menú'}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cambiar disponibilidad.',
      );
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    setError(null);
    if (newIsCombo && newComboLines.length === 0) {
      setError('Elige al menos un producto para el combo.');
      return;
    }
    const baseCents = Math.round(Number.parseFloat(newPricePesos) * 100);
    const platPesos = Number.parseFloat(newPlataformasPesos);
    const parsedCostPesos = Number.parseFloat(newCostPesos);
    const chosenRecipe = availableRecipes.find((r) => r.productId === selectedRecipeId);
    const copiesRecipe = !newIsCombo && newCostMode === 'auto_recipe' && Boolean(chosenRecipe?.lines.length);
    const costCents =
      newCostMode === 'auto_recipe'
        ? (chosenRecipe?.computedCostCents ?? null)
        : Number.isNaN(parsedCostPesos) || parsedCostPesos < 0
          ? null
          : Math.round(parsedCostPesos * 100);

    const branchChannelPrices =
      !Number.isNaN(platPesos) && platPesos > 0
        ? [
            {
              branchId,
              channel: 'domicilio' as const,
              priceCents: Math.round(platPesos * 100),
            },
          ]
        : [];

    const chosenTemplates: ModifierGroup[] = modifierTemplates
      .filter((t) => newSelectedTemplateIds.includes(t.id))
      .map((tpl, tIdx) => ({
        ...tpl,
        id: `grp-${Date.now().toString(36)}-${tIdx + 1}`,
        options: tpl.options.map((opt, oIdx) => ({
          ...opt,
          id: `opt-${Date.now().toString(36)}-${tIdx + 1}-${oIdx + 1}`,
        })),
      }));

    try {
      const createdRes = await apiClient.createProduct(branchId, {
        name: newName,
        sku: newSku || undefined,
        categoryId: newCategoryId,
        basePriceCents: baseCents,
        platformMarkupPercent: Number.parseFloat(newPlatformPercent) || 30,
        subcategory: newSubcategory.trim() || null,
        costMode: newIsCombo ? 'manual' : newCostMode,
        costCents: newIsCombo ? null : costCents,
        branchChannelPrices,
        isCombo: newIsCombo,
        comboLines: newIsCombo ? newComboLines : [],
        description: newDescription.trim(),
        ...salePayload(newSale),
        modifierGroups: chosenTemplates,
      });
      const productId = createdRes.product.id;
      // El producto ya existe: si falla la receta o la existencia se avisa y se corrige en su ficha
      let warning: string | null = null;
      try {
        if (copiesRecipe) {
          await apiClient.saveProductRecipe(branchId, productId, {
            requiresPreparation: chosenRecipe!.requiresPreparation,
            yieldPercent: chosenRecipe!.yieldPercent,
            lines: chosenRecipe!.lines,
            ...(chosenRecipe!.sheet ? { sheet: chosenRecipe!.sheet } : {}),
          });
        } else {
          const stock = newIsCombo ? null : stockInput(newSale, null);
          if (stock) await apiClient.setProductStock(branchId, productId, stock);
        }
      } catch (err) {
        warning = err instanceof Error ? err.message : 'No se guardó la existencia del producto.';
      }
      setShowNewModal(false);
      setNewName('');
      setNewSku('');
      setNewPricePesos('150');
      setNewPlatformPercent('30');
      setNewPlataformasPesos('195');
      setNewCostMode('manual');
      setNewCostPesos('');
      setNewIsCombo(false);
      setNewComboLines([]);
      setNewSubcategory('');
      setNewDescription('');
      setSelectedRecipeId('');
      setNewSale({ ...saleValuesOf(null), prepAreaId: prepAreas[0]?.id ?? '' });
      setNewSelectedTemplateIds([]);
      await loadCatalog(branchId);
      // Abrir automáticamente la ficha completa del producto recién capturado (foto, tiempo prep, stock, modificadores)
      setEditingProductId(productId);
      setNotice('Producto creado. Ahora puedes subir su foto, tiempo de preparación y ajustar extras.');
      if (warning) setError(`El producto se creó, pero: ${warning}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el producto.');
    }
  };

  const handleSaveModifierTemplate = async (group: ModifierGroup) => {
    if (!branchId) return;
    try {
      await apiClient.saveModifierTemplate(branchId, group);
      await loadCatalog(branchId);
      setNotice(`Grupo «${group.name}» guardado en la biblioteca reutilizable.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar en biblioteca.');
    }
  };

  const handleCreateTemplateFromModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchId) return;
    const validOpts = tplOptions
      .filter((o) => o.name.trim().length > 0)
      .map((o, idx) => {
        const pesos = Number.parseFloat(o.price || '0');
        return {
          id: `tpl-opt-${Date.now().toString(36)}-${idx + 1}`,
          name: o.name.trim(),
          priceCents: !Number.isNaN(pesos) && pesos > 0 ? Math.round(pesos * 100) : 0,
          available: true,
          ...(o.recipeLines.length > 0 ? { recipeLines: o.recipeLines } : {}),
        };
      });
    if (validOpts.length === 0) {
      setError('Agrega al menos una opción dentro del grupo de extras.');
      return;
    }

    await handleSaveModifierTemplate({
      id: editingTplId ?? '',
      name: tplName.trim(),
      required: tplRequired,
      minSelect: tplRequired ? 1 : 0,
      maxSelect: Math.max(1, Number.parseInt(tplMax, 10) || 1),
      options: validOpts,
    });
    setEditingTplId(null);
    setTplName('');
    setTplRequired(false);
    setTplMax('3');
    setTplOptions([{ name: '', price: '', recipeLines: [] }]);
    setTplLineDrafts({});
  };

  const handleDeleteTemplate = async (templateId: string) => {
    if (!branchId) return;
    try {
      await apiClient.deleteModifierTemplate(branchId, templateId);
      await loadCatalog(branchId);
      setNotice('Plantilla eliminada de la biblioteca.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la plantilla.');
    }
  };

  const handleSaveEditedProduct = async (
    payload: Partial<CatalogProduct>,
    stock: StockInput | null,
  ) => {
    if (!branchId || !editingProductId) return;
    setSavingProduct(true);
    setError(null);
    try {
      await apiClient.updateProduct(branchId, editingProductId, payload);
      if (stock) await apiClient.setProductStock(branchId, editingProductId, stock);
      await loadCatalog(branchId);
      setEditingProductId(null);
      setNotice('Cambios del producto guardados correctamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    if (!branchId) return;
    setSavingProduct(true);
    try {
      await apiClient.deleteProduct(branchId, productId);
      await loadCatalog(branchId);
      setEditingProductId(null);
      setNotice('Producto eliminado del catálogo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el producto.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handlePreviewCsv = async () => {
    if (!branchId) return;
    setCsvResultMsg(null);
    try {
      const res = await apiClient.previewCsvImport(branchId, csvText);
      setCsvPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al analizar CSV.');
    }
  };

  const handleCommitCsv = async () => {
    if (!branchId) return;
    try {
      const res = await apiClient.commitCsvImport(branchId, csvText);
      setCsvResultMsg(
        `Importación aplicada: ${res.createdCount} creado(s), ${res.updatedCount} actualizado(s) sin duplicar, ${res.skippedCount} fila(s) omitida(s) con error.`,
      );
      await loadCatalog(branchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al importar CSV.');
    }
  };

  const handleValidateSelection = async () => {
    if (!branchId || !testingProduct) return;
    try {
      const res = await apiClient.validateProductSelection(branchId, {
        productId: testingProduct.id,
        channel: channelPreview,
        variantId: selectedVariantId,
        selectedOptionIds: selectedExtras,
      });
      setSelectionValidation({
        ok: true,
        totalCents: res.unitPriceCents,
        message: `Precio validado en servidor: ${formatMxn(res.unitPriceCents)}${res.summaryNote ? ` (${res.summaryNote})` : ''}`,
      });
    } catch (err) {
      setSelectionValidation({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Selección de extras rechazada.',
      });
    }
  };

  const openSheet = (productId: string) => {
    setEditingProductId(null);
    setNotice(null);
    setSheetProductId(productId);
    setTab('fichas');
    window.scrollTo(0, 0);
  };
  const doneInTab = async (message: string) => {
    setError(null);
    await loadCatalog(branchId!);
    setNotice(message);
  };

  const editingProduct = editingProductId
    ? products.find((p) => p.id === editingProductId) ?? null
    : null;

  if (editingProduct && branchId) {
    return (
      <ProductEditorView
        product={editingProduct}
        branchId={branchId}
        categories={categories}
        prepAreas={prepAreas}
        allProducts={products}
        modifierTemplates={modifierTemplates}
        saving={savingProduct}
        onBack={() => setEditingProductId(null)}
        onSave={handleSaveEditedProduct}
        onAreaCreated={() => loadCatalog(branchId)}
        onOpenSheet={() => openSheet(editingProduct.id)}
        onSaveAsTemplate={handleSaveModifierTemplate}
        onDelete={handleDeleteProduct}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#162A32]">
      <header className="flex min-h-16 flex-wrap items-center justify-between gap-2 bg-[#103D40] px-4 py-2 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <ModuleNav />
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold">
              Productos
            </h1>
            {branchName && (
              <p className="truncate text-xs text-white/80">{branchName}</p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLibraryModal(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25"
          >
            <BookMarked className="h-4 w-4" aria-hidden="true" />
            <span className="hidden md:inline">
              Biblioteca de extras ({modifierTemplates.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCsvModal(true);
              setCsvPreview(null);
              setCsvResultMsg(null);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Importar CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setShowNewModal(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#BD400D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Nuevo producto</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <Tabs label="Secciones de productos" tabs={TABS} value={tab} onChange={setTab} />
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-4 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3.5 text-sm font-semibold text-[#0B6640]"
          >
            {notice}
          </div>
        )}

        {branchId && tab === 'categorias' && (
          <CategoriesManager
            branchId={branchId}
            categories={categories}
            products={products}
            onDone={doneInTab}
          />
        )}
        {branchId && tab === 'fichas' && (
          <TechnicalSheets
            branchId={branchId}
            businessName={branchName}
            categories={categories}
            products={products}
            recipes={availableRecipes}
            ingredients={invIngredients}
            subRecipes={invSubRecipes}
            loading={loading}
            productId={sheetProductId}
            onOpen={(id) => {
              setSheetProductId(id);
              if (id) setNotice(null);
            }}
            onSaved={doneInTab}
          />
        )}

        {branchId && tab === 'fotos' && !loading && (
          <ProductPhotos
            branchId={branchId}
            categories={categories}
            products={products}
            onSaved={() => loadCatalog(branchId)}
          />
        )}

        {tab === 'productos' && (
          <>
        {/* Controles y filtros */}
        <div className="flex flex-col gap-3 rounded-xl border border-[#DFE5E8] bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory('todas')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold ${
                selectedCategory === 'todas'
                  ? 'bg-[#103D40] text-white'
                  : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32]'
              }`}
            >
              Todas ({products.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold ${
                  selectedCategory === cat.id
                    ? 'bg-[#103D40] text-white'
                    : 'border border-[#DFE5E8] bg-[#F6F7F9] text-[#162A32]'
                }`}
              >
                {cat.name}
              </button>
            ))}
            <button
              type="button"
              disabled={creatingCat || !branchId}
              onClick={async () => {
                if (!branchId) return;
                const name = window.prompt(
                  'Nombre de la nueva categoría de productos (ej. Sushi, Bebidas, Mariscos, Postres):',
                );
                if (!name || !name.trim()) return;
                setCreatingCat(true);
                setError(null);
                setNotice(null);
                try {
                  const res = await apiClient.createCategory(branchId, name.trim());
                  await loadCatalog(branchId);
                  setNewCategoryId(res.category.id);
                  setNotice(`Categoría «${res.category.name}» creada correctamente.`);
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : 'No se pudo crear la categoría.',
                  );
                } finally {
                  setCreatingCat(false);
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-dashed border-[#103D40] bg-white px-3 py-1.5 text-xs font-bold text-[#103D40] hover:bg-[#EBF4F4] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nueva categoría</span>
            </button>
            <button
              type="button"
              aria-pressed={onlyFavorites}
              onClick={() => setOnlyFavorites((prev) => !prev)}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${
                onlyFavorites
                  ? 'bg-[#FFF5E0] text-[#8C4300] ring-1 ring-[#F5C065]'
                  : 'border border-[#DFE5E8] bg-white text-[#48606A]'
              }`}
            >
              <Star className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Favoritos</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Cómo ver los productos"
              className="flex overflow-hidden rounded-lg border border-[#DFE5E8] bg-white"
            >
              {(
                [
                  ['lista', 'Lista', List],
                  ['imagen', 'Con imagen', LayoutGrid],
                ] as const
              ).map(([key, text, Icon]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={view === key}
                  onClick={() => changeView(key)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs font-bold ${
                    view === key ? 'bg-[#103D40] text-white' : 'text-[#48606A] hover:bg-[#F6F7F9]'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {text}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#48606A]">
              <span>Canal:</span>
              <select
                value={channelPreview}
                onChange={(e) => setChannelPreview(e.target.value as SalesChannel)}
                className="h-10 rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-bold text-[#162A32]"
              >
                {(Object.keys(CHANNEL_LABELS) as SalesChannel[]).map((ch) => (
                  <option key={ch} value={ch}>
                    {CHANNEL_LABELS[ch]}
                  </option>
                ))}
              </select>
            </label>

            <div className="relative flex-1 sm:w-52 sm:flex-none">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#48606A]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar SKU o nombre..."
                aria-label="Buscar producto"
                className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white pl-9 pr-3 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Lista de productos */}
        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando catálogo...
          </div>
        ) : view === 'lista' ? (
          <ProductList
            products={filteredProducts}
            categoryName={(id) => categoryMap.get(id) ?? 'General'}
            priceOf={(p) => resolveProductBasePriceCents(p, branchId ?? undefined, channelPreview)}
            costOf={(p) => unitCostCents(p, products, availableRecipes)}
            onEdit={(p) => setEditingProductId(p.id)}
            onSheet={(p) => openSheet(p.id)}
            onFavorite={(p) => void handleToggleFavorite(p)}
            onAvailable={(p) => void handleToggleAvailable(p)}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const displayPrice = resolveProductBasePriceCents(
                product,
                branchId ?? undefined,
                channelPreview,
              );
              const cost = unitCostCents(product, products, availableRecipes);

              return (
                <article
                  key={product.id}
                  className="flex flex-col justify-between rounded-xl border border-[#DFE5E8] bg-white p-4 shadow-2xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-[#F0F3F5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#48606A]">
                            {product.sku}
                          </span>
                          <span className="text-[11px] font-semibold text-[#48606A]">
                            {categoryMap.get(product.categoryId) ?? 'General'}
                            {product.subcategory ? ` · ${product.subcategory}` : ''}
                          </span>
                          {product.isCombo && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[#F3EEFF] px-1.5 py-0.5 text-[10px] font-bold text-[#5B21B6]">
                              <Layers className="h-3 w-3" aria-hidden="true" />
                              Combo
                            </span>
                          )}
                        </div>
                        <h2 className="mt-1 text-base font-bold text-[#162A32]">{product.name}</h2>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleToggleFavorite(product)}
                        aria-label={
                          product.isFavorite
                            ? `Quitar ${product.name} de favoritos`
                            : `Marcar ${product.name} como favorito`
                        }
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                          product.isFavorite
                            ? 'border-[#F5C065] bg-[#FFF5E0] text-[#8C4300]'
                            : 'border-[#DFE5E8] text-[#48606A] hover:bg-[#F6F7F9]'
                        }`}
                      >
                        <Star
                          className="h-4 w-4"
                          fill={product.isFavorite ? 'currentColor' : 'none'}
                        />
                      </button>
                    </div>

                    {product.description && (
                      <p className="mt-1.5 text-xs text-[#48606A]">
                        {product.description}
                      </p>
                    )}

                    <div className="mt-3 flex items-center gap-3">
                      <ProductThumb product={product} size="lg" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2 text-xs">
                          <span className="text-lg font-extrabold text-[#162A32] tabular-nums">
                            {formatMxn(displayPrice)}
                          </span>
                          <span className="text-[11px] font-medium text-[#48606A]">
                            ({CHANNEL_LABELS[channelPreview]})
                          </span>
                        </div>

                        {/* Costo y margen / Precio Plataformas */}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                          {cost === null ? (
                            <span className="rounded-md bg-[#F6F7F9] px-2 py-0.5 text-[#48606A]">
                              Sin costo asignado
                            </span>
                          ) : (
                            <span className="rounded-md bg-[#F6F7F9] px-2 py-0.5 font-semibold text-[#162A32] tabular-nums">
                              Costo: {formatMxn(cost)} · Margen{' '}
                              {Math.round(productMargin(displayPrice, cost)?.marginPercent ?? 0)}%
                            </span>
                          )}

                          {channelPreview === 'mesa' &&
                            product.branchChannelPrices.some(
                              (p) => p.branchId === branchId && p.channel === 'domicilio',
                            ) && (
                              <span className="rounded-md bg-[#FFF5E0] px-2 py-0.5 font-semibold text-[#8C4300] tabular-nums">
                                Plataformas:{' '}
                                {formatMxn(
                                  resolveProductBasePriceCents(
                                    product,
                                    branchId ?? undefined,
                                    'domicilio',
                                  ),
                                )}
                              </span>
                            )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[#48606A]">
                      {product.prepTimeMinutes !== null &&
                        product.prepTimeMinutes !== undefined && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#F0F7F7] px-2 py-0.5 font-semibold text-[#103D40] tabular-nums">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {product.prepTimeMinutes} min prep.
                          </span>
                        )}
                      {product.variants.length > 0 && (
                        <span className="rounded-md bg-[#F6F7F9] px-2 py-0.5 font-medium">
                          {product.variants.length} variantes
                        </span>
                      )}
                      {product.modifierGroups.length > 0 && (
                        <span className="rounded-md bg-[#EAF2FF] px-2 py-0.5 font-semibold text-[#134B9A]">
                          {product.modifierGroups.length} grupo(s) de extras
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#F0F3F5] pt-3">
                    <button
                      type="button"
                      onClick={() => void handleToggleAvailable(product)}
                      className={`min-h-[38px] whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-bold ${
                        product.available
                          ? 'bg-[#E8F7F0] text-[#0B6640]'
                          : 'bg-[#FFF2F2] text-[#9B1C1C]'
                      }`}
                    >
                      {product.available ? 'En el menú' : 'Fuera del menú'}
                    </button>

                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openSheet(product.id)}
                        className="inline-flex min-h-[38px] items-center rounded-lg border border-[#103D40]/30 bg-white px-2.5 py-1.5 text-xs font-bold text-[#103D40] hover:bg-[#F0F7F7]"
                      >
                        Ficha técnica
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingProductId(product.id)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#103D40]/30 bg-[#F0F7F7] px-2.5 py-1.5 text-xs font-bold text-[#103D40] hover:bg-[#E1EFEF]"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Configurar</span>
                      </button>

                      {(product.modifierGroups.length > 0 ||
                        product.variants.length > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setTestingProduct(product);
                            setSelectedVariantId(product.variants[0]?.id ?? null);
                            setSelectedExtras([]);
                            setSelectionValidation(null);
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#103D40] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B2D30]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Extras</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
          </>
        )}
      </main>

      {/* MODAL: PROBAR VARIANTES Y EXTRAS (validación en servidor) */}
      {testingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#162A32]/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="extras-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#DFE5E8] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="extras-modal-title" className="text-lg font-bold">
                  {testingProduct.name} · Extras y variantes
                </h2>
                <p className="text-xs text-[#48606A]">
                  Base ({CHANNEL_LABELS[channelPreview]}):{' '}
                  {formatMxn(
                    resolveProductBasePriceCents(
                      testingProduct,
                      branchId ?? undefined,
                      channelPreview,
                    ),
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTestingProduct(null)}
                aria-label="Cerrar probador"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {testingProduct.variants.length > 0 && (
              <div className="mt-4">
                <span className="block text-xs font-bold uppercase text-[#48606A]">
                  Variante
                </span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {testingProduct.variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setSelectedVariantId(v.id);
                        setSelectionValidation(null);
                      }}
                      className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                        selectedVariantId === v.id
                          ? 'border-[#103D40] bg-[#103D40] text-white'
                          : 'border-[#DFE5E8] bg-white text-[#162A32]'
                      }`}
                    >
                      {v.name}{' '}
                      {v.priceDeltaCents !== 0
                        ? `(${v.priceDeltaCents > 0 ? '+' : ''}${formatMxn(v.priceDeltaCents)})`
                        : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {testingProduct.modifierGroups.map((group) => (
              <div key={group.id} className="mt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-[#48606A]">
                    {group.name}
                  </span>
                  <span className="text-[11px] font-semibold text-[#103D40]">
                    {group.required ? 'Obligatorio' : 'Opcional'} · Máx. {group.maxSelect}
                  </span>
                </div>
                <div className="mt-2 space-y-1.5">
                  {group.options.map((opt) => {
                    const checked = selectedExtras.includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 py-2 text-sm"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedExtras((prev) =>
                                checked
                                  ? prev.filter((id) => id !== opt.id)
                                  : [...prev, opt.id],
                              );
                              setSelectionValidation(null);
                            }}
                            className="h-4 w-4 accent-[#103D40]"
                          />
                          <span className="font-medium">{opt.name}</span>
                        </span>
                        <span className="text-xs font-bold tabular-nums text-[#162A32]">
                          {opt.priceCents > 0 ? `+${formatMxn(opt.priceCents)}` : 'Incluido'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}

            {selectionValidation && (
              <div
                role={selectionValidation.ok ? 'status' : 'alert'}
                className={`mt-4 rounded-xl border p-3 text-sm font-semibold ${
                  selectionValidation.ok
                    ? 'border-[#9AD8BC] bg-[#E8F7F0] text-[#0B6640]'
                    : 'border-[#F5B5B5] bg-[#FFF2F2] text-[#9B1C1C]'
                }`}
              >
                {selectionValidation.message}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTestingProduct(null)}
                className="min-h-[44px] rounded-xl border border-[#DFE5E8] px-4 py-2 text-sm font-semibold"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => void handleValidateSelection()}
                className="min-h-[44px] rounded-xl bg-[#BD400D] px-5 py-2 text-sm font-bold text-white hover:bg-[#9F350A]"
              >
                Validar y calcular precio
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: IMPORTAR CSV CON VISTA PREVIA Y ERRORES POR FILA */}
      {showCsvModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#162A32]/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="csv-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#DFE5E8] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="csv-modal-title" className="text-lg font-bold">
                  Importación CSV con vista previa
                </h2>
                <p className="text-xs text-[#48606A]">
                  Formato: <code>sku,nombre,categoria,precio,combo</code>. Reimportar un SKU corregido actualiza sin duplicar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCsvModal(false)}
                aria-label="Cerrar importación CSV"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              aria-label="Contenido CSV de productos"
              className="mt-3 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 font-mono text-xs text-[#162A32]"
            />

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handlePreviewCsv()}
                className="min-h-[44px] rounded-xl bg-[#103D40] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B2D30]"
              >
                Ver vista previa y errores
              </button>
              <button
                type="button"
                onClick={() => void handleCommitCsv()}
                className="min-h-[44px] rounded-xl bg-[#BD400D] px-4 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
              >
                Importar filas válidas
              </button>
            </div>

            {csvResultMsg && (
              <div
                role="status"
                className="mt-3 flex items-center gap-2 rounded-xl border border-[#9AD8BC] bg-[#E8F7F0] p-3 text-xs font-semibold text-[#0B6640]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{csvResultMsg}</span>
              </div>
            )}

            {csvPreview && (
              <div className="mt-4 overflow-x-auto rounded-xl border border-[#DFE5E8]">
                <div className="bg-[#F6F7F9] px-3 py-2 text-xs font-bold text-[#162A32]">
                  Total: {csvPreview.totalRows} · Válidas: {csvPreview.validRows} · Con error:{' '}
                  {csvPreview.invalidRows}
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#DFE5E8] bg-white text-[#48606A]">
                    <tr>
                      <th className="px-3 py-2">Fila</th>
                      <th className="px-3 py-2">SKU</th>
                      <th className="px-3 py-2">Producto</th>
                      <th className="px-3 py-2">Precio</th>
                      <th className="px-3 py-2">Estado / Errores</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F3F5]">
                    {csvPreview.rows.map((r) => (
                      <tr key={r.rowNumber} className={r.valid ? 'bg-white' : 'bg-[#FFF2F2]'}>
                        <td className="px-3 py-2 font-mono">{r.rowNumber}</td>
                        <td className="px-3 py-2 font-mono font-bold">{r.sku}</td>
                        <td className="px-3 py-2 font-semibold">{r.name}</td>
                        <td className="px-3 py-2 tabular-nums">
                          {r.parsedPriceCents !== null
                            ? formatMxn(r.parsedPriceCents)
                            : r.pricePesosRaw}
                        </td>
                        <td className="px-3 py-2">
                          {r.valid ? (
                            <span className="font-bold text-[#0B6640]">Válida</span>
                          ) : (
                            <span className="font-semibold text-[#9B1C1C]">
                              {r.errors.join(' ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: NUEVO PRODUCTO */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#162A32]/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-prod-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowNewModal(false);
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#DFE5E8] bg-white shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-[#DFE5E8] px-6 py-4">
              <h2 id="new-prod-title" className="text-lg font-bold">
                Nuevo producto
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label="Cerrar"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateProduct(e)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
              <div>
                <label className="block text-xs font-bold">Nombre *</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold">SKU</label>
                  <input
                    type="text"
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value)}
                    placeholder="Ej. SUS-010"
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold">Categoría</label>
                  <select
                    value={newCategoryId}
                    onChange={(e) => {
                      setNewCategoryId(e.target.value);
                      setNewSubcategory('');
                    }}
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm"
                  >
                    {categories.length === 0 ? (
                      <option value="">Sin categorías (créala abajo)</option>
                    ) : (
                      categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))
                    )}
                  </select>
                  <div className="mt-1.5 flex gap-1.5">
                    <input
                      type="text"
                      value={quickCatName}
                      onChange={(e) => setQuickCatName(e.target.value)}
                      placeholder="Nueva categoría (ej. Sushi, Bebidas)"
                      className="h-8 flex-1 rounded-lg border border-[#DFE5E8] px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={creatingCat || !quickCatName.trim() || !branchId}
                      onClick={async () => {
                        if (!branchId || !quickCatName.trim()) return;
                        setCreatingCat(true);
                        setError(null);
                        try {
                          const res = await apiClient.createCategory(
                            branchId,
                            quickCatName.trim(),
                          );
                          await loadCatalog(branchId);
                          setNewCategoryId(res.category.id);
                          setQuickCatName('');
                          setNotice(`Categoría «${res.category.name}» creada y seleccionada.`);
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : 'No se pudo crear la categoría.',
                          );
                        } finally {
                          setCreatingCat(false);
                        }
                      }}
                      className="h-8 rounded-lg bg-[#103D40] px-2.5 text-[11px] font-bold text-white hover:bg-[#0B2D30] disabled:opacity-50"
                    >
                      + Crear
                    </button>
                  </div>
                </div>
              </div>
              <SubcategoryField
                key={newCategoryId}
                category={categories.find((c) => c.id === newCategoryId)}
                products={products}
                value={newSubcategory}
                onChange={setNewSubcategory}
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold">
                    Precio Mesa / Domicilio ($ MXN) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={newPricePesos}
                    onChange={(e) => {
                      const nextPrice = e.target.value;
                      setNewPricePesos(nextPrice);
                      const base = Number.parseFloat(nextPrice);
                      const pct = Number.parseFloat(newPlatformPercent);
                      if (!Number.isNaN(base) && base > 0 && !Number.isNaN(pct) && pct >= 0) {
                        setNewPlataformasPesos(String(Math.round(base * (1 + pct / 100))));
                      }
                    }}
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <label className="block text-xs font-bold">
                      Precio Plataformas ($ MXN)
                    </label>
                    <label className="flex items-center gap-1 rounded-md bg-[#FFF5E0] px-1.5 py-0.5 text-[10px] font-bold text-[#8C4300]">
                      <span>+</span>
                      <input
                        type="number"
                        min={0}
                        max={200}
                        aria-label="Porcentaje de incremento para plataformas"
                        value={newPlatformPercent}
                        onChange={(e) => {
                          const nextPct = e.target.value;
                          setNewPlatformPercent(nextPct);
                          const base = Number.parseFloat(newPricePesos);
                          const pct = Number.parseFloat(nextPct);
                          if (!Number.isNaN(base) && base > 0 && !Number.isNaN(pct) && pct >= 0) {
                            setNewPlataformasPesos(String(Math.round(base * (1 + pct / 100))));
                          }
                        }}
                        className="w-10 rounded bg-white px-1 py-0.5 text-center text-[11px] font-bold text-[#162A32] ring-1 ring-[#F5C065] tabular-nums"
                      />
                      <span>%</span>
                    </label>
                  </div>
                  <input
                    type="number"
                    min={1}
                    value={newPlataformasPesos}
                    onChange={(e) => setNewPlataformasPesos(e.target.value)}
                    placeholder="Se calcula automático"
                    className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] px-3 text-sm tabular-nums"
                  />
                </div>
              </div>

              <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={newIsCombo}
                  onChange={(e) => setNewIsCombo(e.target.checked)}
                  className="h-4 w-4 accent-[#103D40]"
                />
                <span>Es un combo de varios productos</span>
              </label>
              {newIsCombo ? (
                <ComboFields
                  products={products}
                  categories={categories}
                  lines={newComboLines}
                  onChange={setNewComboLines}
                  costOf={(p) => unitCostCents(p, products, availableRecipes)}
                  priceCents={Math.round((Number.parseFloat(newPricePesos) || 0) * 100)}
                  platformCents={Math.round((Number.parseFloat(newPlataformasPesos) || 0) * 100)}
                />
              ) : (
              <>
              {/* Costo del producto: Manual o Automático por ingredientes */}
              <div className="rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3">
                <span className="block text-xs font-bold text-[#162A32]">
                  Costo del producto
                </span>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNewCostMode('manual')}
                    className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                      newCostMode === 'manual'
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-white text-[#162A32]'
                    }`}
                  >
                    Costo manual ($)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewCostMode('auto_recipe')}
                    className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                      newCostMode === 'auto_recipe'
                        ? 'bg-[#103D40] text-white'
                        : 'border border-[#DFE5E8] bg-white text-[#162A32]'
                    }`}
                  >
                    Automático por receta
                  </button>
                </div>

                {newCostMode === 'manual' ? (
                  <div className="mt-2.5">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={newCostPesos}
                      onChange={(e) => setNewCostPesos(e.target.value)}
                      placeholder="Ej. 48.00 ($ MXN)"
                      aria-label="Costo manual del producto en pesos"
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-sm tabular-nums"
                    />
                  </div>
                ) : (
                  <div className="mt-2.5 space-y-1.5">
                    <select
                      value={selectedRecipeId}
                      onChange={(e) => {
                        const rid = e.target.value;
                        setSelectedRecipeId(rid);
                        const found = availableRecipes.find((r) => r.productId === rid);
                        if (found) {
                          const label =
                            found.recipeName ||
                            products.find((p) => p.id === found.productId)?.name ||
                            '';
                          if (!newName.trim() && label) {
                            setNewName(label);
                          }
                        }
                      }}
                      className="h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-2.5 text-xs font-semibold"
                    >
                      <option value="">
                        {availableRecipes.length === 0
                          ? 'Sin recetas aún (créalas en Inventario → Recetas)'
                          : 'Selecciona una receta guardada...'}
                      </option>
                      {availableRecipes.map((r) => {
                        const recLabel =
                          r.recipeName ||
                          products.find((p) => p.id === r.productId)?.name ||
                          r.productId;
                        return (
                          <option key={r.productId} value={r.productId}>
                            {recLabel} · Costo: {formatMxn(r.computedCostCents)}
                          </option>
                        );
                      })}
                    </select>
                    <p className="text-[11px] text-[#48606A]">
                      Las recetas que guardes en Inventario → Recetas aparecen aquí en automático con su costo exacto.
                    </p>
                  </div>
                )}

                {/* Margen de ganancia en vivo (Costo vs Precio de Venta) */}
                {(() => {
                  const chosenRec = availableRecipes.find(
                    (r) => r.productId === selectedRecipeId,
                  );
                  const liveCostCents =
                    newCostMode === 'auto_recipe'
                      ? (chosenRec?.computedCostCents ?? 0)
                      : Math.max(0, Math.round((Number.parseFloat(newCostPesos) || 0) * 100));
                  const liveMesaCents = Math.max(
                    0,
                    Math.round((Number.parseFloat(newPricePesos) || 0) * 100),
                  );
                  const livePlatCents = Math.max(
                    0,
                    Math.round((Number.parseFloat(newPlataformasPesos) || 0) * 100),
                  );
                  const mesaProfit = liveMesaCents - liveCostCents;
                  const mesaMarginPct =
                    liveMesaCents > 0 ? Math.round((mesaProfit / liveMesaCents) * 100) : 0;
                  const platProfit = livePlatCents - liveCostCents;
                  const platMarginPct =
                    livePlatCents > 0 ? Math.round((platProfit / livePlatCents) * 100) : 0;

                  return (
                    <div className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                      <div className="flex items-center justify-between font-bold">
                        <span>Margen Mesa / Domicilio:</span>
                        <span
                          className={`font-mono ${
                            mesaProfit < 0 ? 'text-red-700' : 'text-[#103D40]'
                          }`}
                        >
                          {formatMxn(mesaProfit)} ({mesaMarginPct}%)
                        </span>
                      </div>
                      {livePlatCents > 0 && (
                        <div className="mt-0.5 flex items-center justify-between text-[11px] text-emerald-900/90">
                          <span>Margen Plataformas:</span>
                          <span className="font-mono font-bold">
                            {formatMxn(platProfit)} ({platMarginPct}%)
                          </span>
                        </div>
                      )}
                      <div className="mt-0.5 text-[10px] text-emerald-900/75">
                        Costo considerado: {formatMxn(liveCostCents)} vs Precio venta:{' '}
                        {formatMxn(liveMesaCents)}
                      </div>
                    </div>
                  );
                })()}
              </div>
              </>
              )}
              {branchId && (
                <fieldset className="rounded-xl border border-[#DFE5E8] p-3">
                  <legend className="px-1 text-sm font-bold">Venta</legend>
                  <SaleFields
                    values={newSale}
                    onChange={changeNewSale}
                    branchId={branchId}
                    prepAreas={prepAreas}
                    onAreaCreated={() => loadCatalog(branchId)}
                  />
                </fieldset>
              )}
              <div>
                <label htmlFor="new-prod-description" className="block text-xs font-bold">
                  Descripción
                </label>
                <textarea
                  id="new-prod-description"
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Lo que verán tus clientes en el menú"
                  className="mt-1 w-full rounded-xl border border-[#DFE5E8] p-3 text-sm"
                />
              </div>
              {!newIsCombo && (
              <fieldset className="rounded-xl border border-[#DFE5E8] p-3">
                <legend className="px-1 text-sm font-bold">Control de stock</legend>
                <StockFields
                  values={newSale}
                  onChange={changeNewSale}
                  suppliers={suppliers}
                  recipe={newCostMode === 'auto_recipe' && Boolean(selectedRecipeId)}
                />
              </fieldset>
              )}
              {/* Seleccionar grupos de extras reutilizables ya capturados */}
              {modifierTemplates.length > 0 && (
                <div className="rounded-xl border border-[#B5D1FB] bg-[#F5F9FF] p-3">
                  <span className="block text-xs font-bold text-[#134B9A]">
                    Asociar grupos de extras ya guardados (opcional)
                  </span>
                  <div className="mt-2 space-y-1.5">
                    {modifierTemplates.map((tpl) => {
                      const checked = newSelectedTemplateIds.includes(tpl.id);
                      return (
                        <label
                          key={tpl.id}
                          className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#DFE5E8] bg-white px-2.5 py-2 text-xs"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewSelectedTemplateIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== tpl.id)
                                  : [...prev, tpl.id],
                              )
                            }
                            className="mt-0.5 h-4 w-4 accent-[#103D40]"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-[#162A32]">{tpl.name}</div>
                            <div className="text-[11px] text-[#48606A]">
                              {tpl.options
                                .map(
                                  (o) =>
                                    `${o.name}${o.priceCents > 0 ? ` +${formatMxn(o.priceCents, { showDecimalsWhenWhole: false })}` : ''}`,
                                )
                                .join(' · ')}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              </div>

              <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[#DFE5E8] bg-[#F6F7F9] px-6 py-3">
                {error && (
                  <div className="w-full">
                    <Notice kind="error">{error}</Notice>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-4 py-2 text-sm font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl bg-[#BD400D] px-5 py-2 text-sm font-bold text-white hover:bg-[#9F350A]"
                >
                  Guardar producto
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: BIBLIOTECA DE GRUPOS DE EXTRAS REUTILIZABLES */}
      {showLibraryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#162A32]/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="library-modal-title"
        >
          <div
            style={{ maxHeight: '88vh' }}
            className="flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#DFE5E8] bg-white shadow-xl"
          >
            <div className="flex shrink-0 items-start justify-between gap-2 border-b border-[#DFE5E8] px-5 py-4">
              <div>
                <h2 id="library-modal-title" className="text-lg font-bold">
                  Biblioteca de grupos de extras reutilizables
                </h2>
                <p className="text-xs text-[#48606A]">
                  Captúralos una sola vez (ej. Proteína: Camarón $34, Pulpo $30, Res $25) y aplícalos a cualquier producto nuevo o existente en 1 clic.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLibraryModal(false)}
                aria-label="Cerrar biblioteca"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div
              id="library-modal-scroll-body"
              style={{ scrollbarGutter: 'stable' }}
              className="min-h-0 flex-1 space-y-5 overflow-y-scroll px-5 py-4"
            >
              {/* Plantillas guardadas */}
              <div className="space-y-2.5">
                {modifierTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#162A32]">
                          {tpl.name}
                        </span>
                        <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-[#103D40]">
                          {tpl.required ? 'Obligatorio' : 'Opcional'} · Máx. {tpl.maxSelect}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {tpl.options.map((o) => {
                          const optCostCents = computeModifierLinesCostCents(o.recipeLines);
                          const optNetMxn = o.priceCents / 100 / 1.16;
                          const optMarginPct =
                            optCostCents > 0 && optNetMxn > 0
                              ? ((optNetMxn - optCostCents / 100) / optNetMxn) * 100
                              : null;
                          return (
                            <span
                              key={o.id}
                              className="inline-flex flex-wrap items-center gap-1 rounded-md bg-white px-2 py-0.5 text-xs font-medium text-[#162A32] ring-1 ring-[#DFE5E8] tabular-nums"
                            >
                              <span>{o.name}</span>
                              <span className="font-bold text-[#103D40]">
                                {o.priceCents > 0 ? `+${formatMxn(o.priceCents)}` : '(Incluido)'}
                              </span>
                              {optCostCents > 0 && (
                                <span
                                  className={`rounded px-1 text-[10px] font-bold ${
                                    optMarginPct !== null && optMarginPct < 0
                                      ? 'bg-red-50 text-[#9B1C1C]'
                                      : 'bg-emerald-50 text-[#0B6640]'
                                  }`}
                                >
                                  Costo {formatMxn(optCostCents)}
                                  {optMarginPct !== null ? ` · ${optMarginPct.toFixed(0)}%` : ''}
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTplId(tpl.id);
                          setTplName(tpl.name);
                          setTplRequired(Boolean(tpl.required));
                          setTplMax(String(tpl.maxSelect || 1));
                          setTplOptions(
                            tpl.options.length > 0
                              ? tpl.options.map((o) => ({
                                  name: o.name,
                                  price: o.priceCents > 0 ? String(o.priceCents / 100) : '0',
                                  recipeLines: o.recipeLines ? [...o.recipeLines] : [],
                                }))
                              : [{ name: '', price: '', recipeLines: [] }],
                          );
                          setTplLineDrafts({});
                        }}
                        className="rounded-lg border border-[#103D40] bg-white px-2.5 py-1.5 text-xs font-bold text-[#103D40] hover:bg-[#EBF4F4]"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTemplate(tpl.id)}
                        aria-label={`Eliminar plantilla ${tpl.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Crear o editar plantilla reutilizable */}
              <form
                id="library-template-form"
                onSubmit={(e) => void handleCreateTemplateFromModal(e)}
                className="space-y-3 rounded-xl border border-dashed border-[#103D40]/40 bg-[#F6F7F9] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#162A32]">
                    {editingTplId
                      ? `Editando grupo «${tplName || 'Extras'}»`
                      : 'Crear nuevo grupo reutilizable'}
                  </h3>
                  {editingTplId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTplId(null);
                        setTplName('');
                        setTplRequired(false);
                        setTplMax('3');
                        setTplOptions([{ name: '', price: '', recipeLines: [] }]);
                        setTplLineDrafts({});
                      }}
                      className="rounded-lg border border-[#DFE5E8] bg-white px-2.5 py-1 text-xs font-bold text-[#48606A]"
                    >
                      Cancelar edición
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-[#48606A]">
                      Nombre del grupo *
                    </label>
                    <input
                      type="text"
                      required
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="Ej. Proteína, Salsas, Toppings..."
                      className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tpl-max-input"
                      className="block text-[11px] font-bold text-[#48606A]"
                    >
                      Cant. Máx.
                    </label>
                    <input
                      id="tpl-max-input"
                      type="number"
                      min={1}
                      max={20}
                      value={tplMax}
                      onChange={(e) => setTplMax(e.target.value)}
                      placeholder="Ej. 3"
                      aria-label="Cant. Máx. de extras permitidos"
                      className="mt-1 h-10 w-full rounded-lg border border-[#DFE5E8] bg-white px-3 text-xs font-bold tabular-nums"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={tplRequired}
                    onChange={(e) => setTplRequired(e.target.checked)}
                    className="h-4 w-4 accent-[#103D40]"
                  />
                  <span>Selección obligatoria</span>
                </label>

                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[#48606A]">
                    Opciones y precios adicionales:
                  </span>
                  {tplOptions.map((opt, idx) => {
                    const optCostCents = computeModifierLinesCostCents(opt.recipeLines);
                    const optCostMxn = optCostCents / 100;
                    const optPriceMxn = Math.max(0, Number.parseFloat(opt.price || '0') || 0);
                    const optNetMxn = optPriceMxn / 1.16;
                    const optProfitMxn = optNetMxn - optCostMxn;
                    const optMarginPct =
                      optNetMxn > 0 ? (optProfitMxn / optNetMxn) * 100 : null;
                    const draft = tplLineDrafts[idx] ?? {
                      refValue: '',
                      qty: '',
                      unit: 'g' as InventoryInputUnit,
                    };

                    const handleAddOptionLine = () => {
                      const qtyNum = Number.parseFloat(draft.qty || '0');
                      if (!draft.refValue || !(qtyNum > 0)) return;
                      const [kindRaw, refId] = draft.refValue.split('::');
                      if (!refId) return;
                      const kind: 'ingredient' | 'subrecipe' =
                        kindRaw === 'subrecipe' ? 'subrecipe' : 'ingredient';
                      const { baseQty } = convertToBaseUnit(qtyNum, draft.unit);
                      if (baseQty <= 0) return;
                      setTplOptions((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                recipeLines: [
                                  ...item.recipeLines,
                                  { kind, refId, quantityBase: baseQty },
                                ],
                              }
                            : item,
                        ),
                      );
                      setTplLineDrafts((prev) => ({
                        ...prev,
                        [idx]: { ...draft, refValue: '', qty: '' },
                      }));
                    };

                    return (
                      <div
                        key={idx}
                        className="space-y-2 rounded-xl border border-[#DFE5E8] bg-white p-2.5"
                      >
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={opt.name}
                            onChange={(e) =>
                              setTplOptions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, name: e.target.value } : item,
                                ),
                              )
                            }
                            placeholder="Ej. Camarón, Pulpo, Res..."
                            className="h-9 flex-1 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2.5 text-xs font-semibold"
                          />
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={opt.price}
                            onChange={(e) =>
                              setTplOptions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, price: e.target.value } : item,
                                ),
                              )
                            }
                            placeholder="+$ MXN"
                            className="h-9 w-24 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-2 text-xs font-bold tabular-nums"
                          />
                          {tplOptions.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setTplOptions((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Quitar fila"
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          )}
                        </div>

                        {/* Insumos / subrecetas enlazados a este extra */}
                        {(invIngredients.length > 0 || invSubRecipes.length > 0) && (
                          <div className="space-y-1.5 rounded-lg bg-[#F6F7F9] p-2">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-[#48606A]">
                              Insumos / subrecetas (se descuentan al vender)
                            </div>

                            {opt.recipeLines.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {opt.recipeLines.map((rl, rIdx) => {
                                  const ing =
                                    rl.kind === 'ingredient'
                                      ? invIngredients.find((i) => i.id === rl.refId)
                                      : undefined;
                                  const sr =
                                    rl.kind === 'subrecipe'
                                      ? invSubRecipes.find((s) => s.id === rl.refId)
                                      : undefined;
                                  const lineCost = computeModifierLinesCostCents([rl]);
                                  const unit = ing?.baseUnit ?? sr?.yieldUnit ?? 'g';
                                  return (
                                    <span
                                      key={rIdx}
                                      className="inline-flex items-center gap-1 rounded-md border border-[#DFE5E8] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#162A32]"
                                    >
                                      <span>
                                        {rl.kind === 'subrecipe' ? '[Sub] ' : ''}
                                        {ing?.name ?? sr?.name ?? rl.refId} ·{' '}
                                        {formatBaseQuantity(rl.quantityBase, unit)} ·{' '}
                                        <strong className="font-mono text-[#103D40]">
                                          {formatMxn(lineCost)}
                                        </strong>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setTplOptions((prev) =>
                                            prev.map((item, i) =>
                                              i === idx
                                                ? {
                                                    ...item,
                                                    recipeLines: item.recipeLines.filter(
                                                      (_, j) => j !== rIdx,
                                                    ),
                                                  }
                                                : item,
                                            ),
                                          )
                                        }
                                        aria-label="Quitar insumo"
                                        className="text-[#9B1C1C] hover:opacity-70"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </span>
                                  );
                                })}
                              </div>
                            )}

                            <div className="grid grid-cols-12 gap-1">
                              <select
                                value={draft.refValue}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const [kindRaw, refId] = val.split('::');
                                  let nextUnit: InventoryInputUnit = draft.unit;
                                  if (kindRaw === 'ingredient') {
                                    const found = invIngredients.find((i) => i.id === refId);
                                    if (found) nextUnit = found.baseUnit;
                                  } else if (kindRaw === 'subrecipe') {
                                    const found = invSubRecipes.find((s) => s.id === refId);
                                    if (found) nextUnit = found.yieldUnit;
                                  }
                                  setTplLineDrafts((prev) => ({
                                    ...prev,
                                    [idx]: { ...draft, refValue: val, unit: nextUnit },
                                  }));
                                }}
                                className="col-span-5 h-8 rounded-md border border-[#DFE5E8] bg-white px-1.5 text-[11px]"
                              >
                                <option value="">Seleccionar insumo / subreceta…</option>
                                {invIngredients.length > 0 && (
                                  <optgroup label="Insumos">
                                    {invIngredients.map((i) => (
                                      <option key={i.id} value={`ingredient::${i.id}`}>
                                        {i.name} ({i.baseUnit})
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {invSubRecipes.length > 0 && (
                                  <optgroup label="Subrecetas">
                                    {invSubRecipes.map((s) => (
                                      <option key={s.id} value={`subrecipe::${s.id}`}>
                                        [Sub] {s.name} ({s.yieldUnit})
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </select>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={draft.qty}
                                onChange={(e) =>
                                  setTplLineDrafts((prev) => ({
                                    ...prev,
                                    [idx]: { ...draft, qty: e.target.value },
                                  }))
                                }
                                placeholder="Cant."
                                className="col-span-3 h-8 rounded-md border border-[#DFE5E8] bg-white px-2 font-mono text-[11px]"
                              />
                              <select
                                value={draft.unit}
                                onChange={(e) =>
                                  setTplLineDrafts((prev) => ({
                                    ...prev,
                                    [idx]: {
                                      ...draft,
                                      unit: e.target.value as InventoryInputUnit,
                                    },
                                  }))
                                }
                                className="col-span-2 h-8 rounded-md border border-[#DFE5E8] bg-white px-1 text-[11px]"
                              >
                                <option value="g">g</option>
                                <option value="kg">kg</option>
                                <option value="ml">ml</option>
                                <option value="L">L</option>
                                <option value="pza">pza</option>
                              </select>
                              <button
                                type="button"
                                onClick={handleAddOptionLine}
                                disabled={!draft.refValue || !(Number.parseFloat(draft.qty) > 0)}
                                className="col-span-2 h-8 rounded-md bg-[#103D40] text-[10px] font-bold text-white disabled:opacity-40"
                              >
                                + Insumo
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Resumen de costo, precio sin IVA, utilidad y margen */}
                        {(optCostCents > 0 || optPriceMxn > 0) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F0F3F5] pt-1.5 text-[11px]">
                            <span className="text-[#48606A]">
                              Costo:{' '}
                              <strong className="font-mono text-[#162A32]">
                                {formatMxn(optCostCents)}
                              </strong>
                              {' · '}Precio sin IVA:{' '}
                              <strong className="font-mono text-[#162A32]">
                                {formatMxn(Math.round(optNetMxn * 100))}
                              </strong>
                            </span>
                            {optPriceMxn > 0 && (
                              <span
                                className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                                  optProfitMxn < 0
                                    ? 'bg-red-50 text-[#9B1C1C]'
                                    : 'bg-emerald-50 text-[#0B6640]'
                                }`}
                              >
                                Utilidad: {formatMxn(Math.round(optProfitMxn * 100))}
                                {optMarginPct !== null
                                  ? ` · Margen ${optMarginPct.toFixed(1)}%`
                                  : ''}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setTplOptions((prev) => [
                        ...prev,
                        { name: '', price: '', recipeLines: [] },
                      ]);
                      window.setTimeout(() => {
                        const el = document.getElementById('library-modal-scroll-body');
                        if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                      }, 40);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#103D40] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Agregar otra opción</span>
                  </button>
                </div>
              </form>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#DFE5E8] bg-[#F6F7F9] px-5 py-3">
              <button
                type="button"
                onClick={() => setShowLibraryModal(false)}
                className="min-h-[40px] rounded-xl border border-[#DFE5E8] bg-white px-4 py-2 text-xs font-bold text-[#48606A] hover:bg-[#EEF2F4]"
              >
                Cerrar
              </button>
              <div className="flex items-center gap-2">
                {editingTplId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTplId(null);
                      setTplName('');
                      setTplRequired(false);
                      setTplMax('3');
                      setTplOptions([{ name: '', price: '', recipeLines: [] }]);
                      setTplLineDrafts({});
                    }}
                    className="min-h-[40px] rounded-xl border border-[#DFE5E8] bg-white px-4 py-2 text-xs font-bold text-[#48606A]"
                  >
                    Cancelar edición
                  </button>
                )}
                <button
                  type="submit"
                  form="library-template-form"
                  className="min-h-[40px] rounded-xl bg-[#BD400D] px-5 py-2 text-xs font-bold text-white hover:bg-[#9F350A]"
                >
                  {editingTplId ? 'Guardar cambios del grupo' : 'Guardar en biblioteca'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
