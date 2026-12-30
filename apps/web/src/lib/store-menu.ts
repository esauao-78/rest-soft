import {
  subcategoriesOf,
  type CatalogCategory,
  type CatalogProduct,
} from '@mesa-norte/contracts';

export interface StoreMenuGroup {
  /** Vacío para los platillos sin subcategoría */
  name: string;
  products: CatalogProduct[];
}

export interface StoreMenuSection {
  id: string;
  name: string;
  groups: StoreMenuGroup[];
  hasPhotos: boolean;
}

/** Menú por categorías y subcategorías, en el orden del restaurante y sin secciones vacías */
export function storeMenu(
  categories: readonly CatalogCategory[],
  products: readonly CatalogProduct[],
  popularIds: readonly string[] = [],
): StoreMenuSection[] {
  const section = (id: string, name: string, groups: StoreMenuGroup[]): StoreMenuSection => ({
    id,
    name,
    groups: groups.filter((g) => g.products.length > 0),
    hasPhotos: groups.some((g) => g.products.some((p) => p.imageUrl)),
  });
  const known = new Set(categories.map((c) => c.id));
  const loose = products.filter((p) => !known.has(p.categoryId));
  const popular = popularIds.flatMap((id) => products.find((p) => p.id === id) ?? []);
  return [
    section('mas-pedidos', 'Los más pedidos', [{ name: '', products: popular }]),
    ...categories.map((category) => {
      const own = products.filter((p) => p.categoryId === category.id);
      const same = (p: CatalogProduct, name: string) =>
        (p.subcategory ?? '').trim().toLowerCase() === name.toLowerCase();
      return section(category.id, category.name, [
        { name: '', products: own.filter((p) => same(p, '')) },
        ...subcategoriesOf(category, own).map((name) => ({
          name,
          products: own.filter((p) => same(p, name)),
        })),
      ]);
    }),
    section('otros', loose.length === products.length ? 'Menú' : 'Otros', [
      { name: '', products: loose },
    ]),
  ].filter((s) => s.groups.length > 0);
}
