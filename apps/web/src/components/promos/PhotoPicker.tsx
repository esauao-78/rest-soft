'use client';

import { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { STORE_DESIGN_LIMITS, type StoreImage } from '@mesa-norte/contracts';
import { BUTTON, Notice } from '@/components/suite/kit';
import { apiClient } from '@/lib/api-client';
import { prepareImage } from '@/lib/prepare-image';

/** Elige una de las fotos de la tienda, sube otra o elimina las que ya no sirven */
export function PhotoPicker({
  branchId,
  photos,
  canUpload,
  value,
  onChange,
  onReload,
}: {
  branchId: string;
  photos: readonly StoreImage[];
  canUpload: boolean;
  value: string | null;
  onChange: (imageId: string | null) => void;
  onReload: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const remove = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.removeStoreImage(branchId, id);
      if (value === id) onChange(null);
      setRemoving(null);
      await onReload();
    } catch (err) {
      setRemoving(null);
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la foto. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };
  const add = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const data = await prepareImage(file, 'foto');
      const { storeDesign } = await apiClient.addStoreImage(branchId, 'foto', data);
      const added = storeDesign.images.filter((i) => i.kind === 'foto').at(-1);
      await onReload();
      if (added) onChange(added.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la foto. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      {error && <Notice kind="error">{error}</Notice>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        <button
          type="button"
          aria-pressed={value === null}
          onClick={() => onChange(null)}
          className={`flex aspect-[4/3] items-center justify-center rounded-lg border-2 text-sm ${
            value === null ? 'border-[#103D40] font-bold' : 'border-[#DFE5E8]'
          }`}
        >
          Sin foto
        </button>
        {photos.map((photo, index) => (
          <div key={photo.id} className="relative">
            <button
              type="button"
              aria-pressed={value === photo.id}
              aria-label={`Usar foto ${index + 1}`}
              onClick={() => onChange(photo.id)}
              className={`block aspect-[4/3] w-full overflow-hidden rounded-lg border-2 ${
                value === photo.id ? 'border-[#103D40]' : 'border-transparent'
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={apiClient.storeImageUrl(photo.id)}
                alt=""
                className="h-full w-full object-cover"
              />
            </button>
            {canUpload && (
              <button
                type="button"
                aria-label={`Eliminar foto ${index + 1}`}
                title="Eliminar foto"
                disabled={busy}
                onClick={() => setRemoving(photo.id)}
                className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-lg bg-white/95 text-[#9B1C1C] shadow disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
        {canUpload && photos.length < STORE_DESIGN_LIMITS.photos && (
          <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-[#8FA0A8] text-center text-sm focus-within:border-[#103D40]">
            <ImagePlus className="h-5 w-5" aria-hidden="true" />
            {busy ? 'Subiendo…' : 'Subir foto'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void add(file);
              }}
              className="sr-only"
            />
          </label>
        )}
      </div>
      {removing && (
        <div
          role="alertdialog"
          aria-label="Eliminar foto"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm"
        >
          <p className="min-w-[180px] flex-1">
            ¿Eliminar la foto {photos.findIndex((p) => p.id === removing) + 1}? También se quita de
            Diseño de tu tienda.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove(removing)}
            className={BUTTON.danger}
          >
            {busy ? 'Eliminando…' : 'Sí, eliminar'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setRemoving(null)}
            className={BUTTON.plain}
          >
            Cancelar
          </button>
        </div>
      )}
      <p className="text-xs text-[#48606A]">
        {photos.length >= STORE_DESIGN_LIMITS.photos
          ? `Ya tienes ${STORE_DESIGN_LIMITS.photos} fotos. Para subir otra, elimina una.`
          : 'Son las mismas fotos de Diseño de tu tienda.'}
      </p>
    </div>
  );
}
