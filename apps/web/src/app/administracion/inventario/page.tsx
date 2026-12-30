'use client';

import { useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api-client';
import { CountsTab } from '@/components/inventory/CountsTab';
import { IngredientsTab } from '@/components/inventory/IngredientsTab';
import { MovementsTab, TransfersTab, WasteTab } from '@/components/inventory/MovementsTabs';
import { RecipesTab } from '@/components/inventory/RecipesTab';
import { StockTab } from '@/components/inventory/StockTab';
import { SubRecipesTab } from '@/components/inventory/SubRecipesTab';
import { useBranchSession, useResource, useUrlTab } from '@/components/suite/hooks';
import { HEADER_LINK, Notice, SuiteShell, Tabs } from '@/components/suite/kit';

const TABS = [
  ['ingredientes', 'Ingredientes'],
  ['recetas', 'Recetas'],
  ['subrecetas', 'Subrecetas'],
  ['stock', 'Control de stock'],
  ['conteos', 'Conteo físico'],
  ['mermas', 'Mermas'],
  ['traspasos', 'Traspasos'],
  ['movimientos', 'Control de inventario'],
] as const;

export default function InventarioPage() {
  const { branchId, label, error: sessionError } = useBranchSession();
  const [tab, setTab] = useUrlTab(
    TABS.map(([key]) => key),
    'ingredientes',
  );
  const [notice, setNotice] = useState<string | null>(null);
  const { data, loading, error, reload } = useResource(branchId, () =>
    apiClient.getBranchInventory(branchId!),
  );
  const items = data?.ingredients ?? [];
  const onDone = async (message: string) => {
    setNotice(message);
    await reload();
  };
  const shared = { items, loading, onDone };
  return (
    <SuiteShell
      title="Ingredientes, recetas e inventario"
      label={label}
      actions={
        <>
          <Link href="/proveedores?ver=compras" className={HEADER_LINK}>
            Compras
          </Link>
          <Link href="/administracion/costeo" className={HEADER_LINK}>
            Costeo
          </Link>
        </>
      }
    >
      <Tabs
        label="Secciones de ingredientes, recetas e inventario"
        tabs={TABS}
        value={tab}
        onChange={(next) => {
          setNotice(null);
          setTab(next);
        }}
      />
      {(sessionError ?? error) && <Notice kind="error">{sessionError ?? error}</Notice>}
      {notice && (
        <Notice kind="ok" onClose={() => setNotice(null)}>
          {notice}
        </Notice>
      )}
      {branchId && tab === 'ingredientes' && (
        <IngredientsTab
          branchId={branchId}
          ingredients={items.filter((i) => !i.productId)}
          categories={data?.ingredientCategories ?? []}
          loading={loading}
          onDone={onDone}
        />
      )}
      {/* Las dos siguen abiertas: al ir a crear una subreceta no se pierde la receta a medias */}
      {branchId && data && (tab === 'recetas' || tab === 'subrecetas') && (
        <>
          <div hidden={tab !== 'recetas'}>
            <RecipesTab
              branchId={branchId}
              ingredients={items}
              subRecipes={data.subRecipes}
              recipes={data.productRecipes}
              products={data.products}
              onReload={reload}
            />
          </div>
          <div hidden={tab !== 'subrecetas'}>
            <SubRecipesTab
              branchId={branchId}
              ingredients={items}
              subRecipes={data.subRecipes}
              onReload={reload}
            />
          </div>
        </>
      )}
      {branchId && tab === 'stock' && (
        <StockTab branchId={branchId} {...shared} products={data?.products ?? []} />
      )}
      {branchId && tab === 'conteos' && (
        <CountsTab branchId={branchId} businessLabel={label} items={items} onDone={onDone} />
      )}
      {branchId && tab === 'mermas' && (
        <WasteTab branchId={branchId} {...shared} movements={data?.movements ?? []} />
      )}
      {branchId && tab === 'traspasos' && (
        <TransfersTab
          branchId={branchId}
          {...shared}
          transfers={data?.transfers ?? []}
          branches={data?.orgBranches ?? []}
        />
      )}
      {branchId && tab === 'movimientos' && (
        <MovementsTab items={items} loading={loading} movements={data?.movements ?? []} />
      )}
    </SuiteShell>
  );
}
