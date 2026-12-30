'use client';

import { useState } from 'react';
import { Camera } from 'lucide-react';
import { isSoldOnline, type CatalogCategory, type CatalogProduct } from '@mesa-norte/contracts';
import { BUTTON, Notice } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { prepareImage } from '@/lib/prepare-image';
import { ProductThumb } from './ProductList';

/** WhatsApp no muestra WebP: esas fotos conviene subirlas otra vez */
const isWebp = (p: CatalogProduct) => p.imageUrl?.startsWith('data:image/webp') ?? false;

/** Lo que se vende en línea y le falta foto, para subirlas una tras otra desde el celular */
export function ProductPhotos({
  branchId,
  categories,
  products,
  onSaved,
}: {
  branchId: string;
  categories: CatalogCategory[];
  products: CatalogProduct[];
  onSaved: () => Promise<unknown>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const online = products.filter((p) => isSoldOnline(p, categories));
  const pending = [
    ...online.filter((p) => !p.imageUrl),
    ...online.filter((p) => p.imageUrl && isWebp(p)),
  ];
  const ready = online.filter((p) => p.imageUrl).length;
  const names = new Map(categories.map((c) => [c.id, c.name]));

  const upload = async (product: CatalogProduct, file: File) => {
    setBusyId(product.id);
    setError(null);
    setDone(null);
    try {
      const imageUrl = `data:image/jpeg;base64,${await prepareImage(file, 'foto')}`;
      await apiClient.updateProduct(branchId, product.id, { imageUrl });
      await onSaved();
      setDone(`La foto de ${product.name} ya está en tu tienda.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la foto. Intenta de nuevo.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-[#DFE5E8] bg-white p-5">
        <h2 className="text-lg font-extrabold">
          {online.length === 0
            ? 'Todavía no vendes productos en línea'
            : `${ready} de ${online.length} productos en línea tienen foto`}
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-[#48606A]">
          <li>Usa fotos de tus propios platillos: el cliente espera recibir lo que ve.</li>
          <li>Toma la foto horizontal, junto a una ventana y sin flash.</li>
          <li>Un solo platillo por foto, que llene la imagen, sobre una mesa limpia.</li>
        </ul>
      </section>
      {error && <Notice kind="error">{error}</Notice>}
      {done && <Notice kind="ok">{done}</Notice>}
      {online.length > 0 && pending.length === 0 && (
        <Notice kind="ok">Todos tus productos en línea tienen foto.</Notice>
      )}
      {pending.length > 0 && (
        <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
          {pending.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 p-3">
              <ProductThumb product={p} size="sm" />
              <div className="min-w-[140px] flex-1">
                <p className="break-words font-bold">{p.name}</p>
                <p className="text-sm text-[#48606A]">
                  {isWebp(p)
                    ? 'WhatsApp no puede mostrar esta foto. Súbela otra vez.'
                    : names.get(p.categoryId)}
                </p>
              </div>
              <label
                className={`${BUTTON.dark} cursor-pointer focus-within:ring-2 focus-within:ring-[#BD400D] focus-within:ring-offset-2 ${busyId ? 'opacity-50' : ''}`}
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                {busyId === p.id ? 'Subiendo…' : 'Subir foto'}
                <span className="sr-only"> de {p.name}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busyId !== null}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void upload(p, file);
                  }}
                  className="sr-only"
                />
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
