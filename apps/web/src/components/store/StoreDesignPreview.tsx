import type { CatalogProduct, StoreDesign } from '@mesa-norte/contracts';
import { STORE_TITLES, storeThemeStyle } from '@/lib/store-theme';
import { StoreHero } from './StoreHero';
import { StoreProductCard } from './StoreProductCard';

/** Vista de celular con el menú real; usa las mismas piezas que la tienda */
export function StoreDesignPreview({
  design,
  title,
  schedule,
  products,
  short = false,
}: {
  design: StoreDesign;
  title: string;
  schedule: string;
  products: CatalogProduct[];
  short?: boolean;
}) {
  return (
    <div
      role="img"
      aria-label={`Vista previa: ${design.name}`}
      className="mx-auto w-full max-w-[390px] overflow-hidden rounded-[28px] border-[6px] border-[#162A32]"
    >
      {/* Es una muestra: nada dentro recibe clics ni foco */}
      <div
        inert
        className={`text-[#162A32] ${STORE_TITLES} ${short ? 'h-[420px]' : 'h-[640px]'} overflow-hidden`}
        style={storeThemeStyle(design)}
      >
        <StoreHero title={title} schedule={schedule} design={design} />
        <div className="space-y-3 p-3">
          <div className="flex min-h-[44px] items-center justify-center rounded-xl bg-[var(--sf-accent)] text-sm font-extrabold text-[var(--sf-on-accent)]">
            Confirmar pedido
          </div>
          {products.map((product) => (
            <StoreProductCard key={product.id} product={product} />
          ))}
        </div>
      </div>
    </div>
  );
}
