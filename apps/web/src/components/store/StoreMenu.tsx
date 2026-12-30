'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import type { CatalogCategory, CatalogProduct } from '@mesa-norte/contracts';
import { storeMenu } from '@/lib/store-menu';

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Menú con todas las categorías a la vista y una barra para brincar entre ellas */
export function StoreMenu({
  categories,
  products,
  popularIds,
  renderProduct,
}: {
  categories: CatalogCategory[];
  products: CatalogProduct[];
  /** Lo más vendido va primero; al buscar no se repite */
  popularIds?: readonly string[];
  renderProduct: (product: CatalogProduct, withPhoto: boolean) => ReactNode;
}) {
  const [search, setSearch] = useState('');
  const [current, setCurrent] = useState('');
  const nav = useRef<HTMLElement>(null);

  const sections = useMemo(() => {
    const wanted = plain(search.trim());
    return storeMenu(
      categories,
      wanted
        ? products.filter((p) => plain(`${p.name} ${p.description}`).includes(wanted))
        : products,
      wanted ? [] : popularIds,
    );
  }, [categories, products, popularIds, search]);
  const active = sections.some((s) => s.id === current) ? current : sections[0]?.id;

  // Marca en la barra la categoría que se está viendo
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const seen = entries.find((e) => e.isIntersecting);
        if (seen) setCurrent(seen.target.id.replace('menu-', ''));
      },
      { rootMargin: '-25% 0px -70% 0px' },
    );
    for (const { id } of sections) {
      const element = document.getElementById(`menu-${id}`);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [sections]);

  useEffect(() => {
    const bar = nav.current;
    const chip = bar?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!bar || !chip) return;
    bar.scrollLeft = chip.offsetLeft - (bar.clientWidth - chip.clientWidth) / 2;
  }, [active]);

  return (
    <div className="space-y-6">
      <div className="sticky top-0 z-20 -mx-4 space-y-2 border-b border-[#DFE5E8] bg-white/95 px-4 py-3 backdrop-blur-sm lg:mx-0 lg:rounded-b-2xl lg:border-x">
        {sections.length > 1 && (
          <nav
            ref={nav}
            aria-label="Categorías del menú"
            className="relative flex gap-2 overflow-x-auto [scrollbar-width:none]"
          >
            {sections.map((section) => (
              <a
                key={section.id}
                href={`#menu-${section.id}`}
                aria-current={section.id === active}
                className={`flex min-h-[44px] shrink-0 items-center rounded-full px-4 text-sm font-bold ${
                  section.id === active
                    ? 'bg-[var(--sf-primary)] text-[var(--sf-on-primary)]'
                    : 'border border-[#DFE5E8] bg-white text-[#162A32] hover:bg-[var(--sf-soft)]'
                }`}
              >
                {section.name}
              </a>
            ))}
          </nav>
        )}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[#48606A]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar en el menú"
            placeholder="Buscar platillo o bebida"
            className="h-11 w-full rounded-xl border border-[#C3CDD2] bg-white pl-9 pr-3 text-base"
          />
        </div>
      </div>

      {sections.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[#C3CDD2] bg-white p-8 text-center text-sm text-[#48606A]">
          {products.length > 0
            ? 'No encontramos platillos con esa búsqueda.'
            : 'Este restaurante no tiene productos disponibles por ahora. Vuelve más tarde.'}
        </p>
      )}

      {sections.map((section) => (
        <section
          key={section.id}
          id={`menu-${section.id}`}
          aria-labelledby={`titulo-${section.id}`}
          className="scroll-mt-36 space-y-4"
        >
          <h2
            id={`titulo-${section.id}`}
            className="border-b-4 border-[var(--sf-accent)] pb-2 text-2xl font-extrabold text-[var(--sf-ink)]"
          >
            {section.name}
          </h2>
          {section.groups.map((group) => (
            <div key={group.name} className="space-y-3">
              {group.name && <h3 className="text-lg font-bold text-[#162A32]">{group.name}</h3>}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {group.products.map((p) => renderProduct(p, section.hasPhotos))}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
