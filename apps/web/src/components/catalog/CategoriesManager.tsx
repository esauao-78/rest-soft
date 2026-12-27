'use client';

import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { CatalogCategory, CatalogProduct } from '@mesa-norte/contracts';
import { apiClient } from '@/lib/api-client';
import { BUTTON, Field, FormDialog, INPUT, Notice, Toggle } from '@/components/suite/kit';

type Dialog = { kind: 'save' | 'delete'; category: CatalogCategory | null };

export function CategoriesManager({
  branchId,
  categories,
  products,
  onDone,
}: {
  branchId: string;
  categories: readonly CatalogCategory[];
  products: readonly CatalogProduct[];
  onDone: (message: string) => Promise<void>;
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleOnline = async (category: CatalogCategory, onlineVisible: boolean) => {
    setError(null);
    try {
      await apiClient.updateCategory(branchId, category.id, { onlineVisible });
      await onDone(
        `${category.name} ${onlineVisible ? 'ya se ve' : 'ya no se ve'} en integraciones externas.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la categoría.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-[#48606A]">
          Los productos marcados «Según categoría» se ven en la tienda en línea, la app Restia y
          WhatsApp solo si su categoría está visible.
        </p>
        <button
          type="button"
          onClick={() => setDialog({ kind: 'save', category: null })}
          className={BUTTON.primary}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nueva categoría
        </button>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {categories.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
          Aún no hay categorías.
        </p>
      ) : (
        <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
          {categories.map((c) => {
            const count = products.filter((p) => p.categoryId === c.id).length;
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs text-[#48606A]">
                    {count === 1 ? '1 producto' : `${count} productos`}
                  </p>
                </div>
                <Toggle
                  label="Visible en integraciones externas"
                  checked={c.onlineVisible !== false}
                  onChange={(visible) => void toggleOnline(c, visible)}
                />
                <div className="flex">
                  <button
                    type="button"
                    aria-label={`Cambiar nombre de ${c.name}`}
                    onClick={() => setDialog({ kind: 'save', category: c })}
                    className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Eliminar ${c.name}`}
                    onClick={() => setDialog({ kind: 'delete', category: c })}
                    className="flex h-11 w-11 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {dialog?.kind === 'save' && (
        <CategoryDialog
          branchId={branchId}
          category={dialog.category}
          onClose={() => setDialog(null)}
          onDone={onDone}
        />
      )}
      {dialog?.kind === 'delete' && dialog.category && (
        <FormDialog
          title="Eliminar categoría"
          submitLabel="Eliminar"
          danger
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await apiClient.deleteCategory(branchId, dialog.category!.id);
            await onDone('Categoría eliminada.');
          }}
        >
          <p className="text-sm">
            ¿Eliminar <strong>{dialog.category.name}</strong>? Solo se puede si no tiene productos.
          </p>
        </FormDialog>
      )}
    </div>
  );
}

function CategoryDialog({
  branchId,
  category,
  onClose,
  onDone,
}: {
  branchId: string;
  category: CatalogCategory | null;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState(category?.name ?? '');
  return (
    <FormDialog
      title={category ? 'Cambiar nombre' : 'Nueva categoría'}
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={async () => {
        if (category) await apiClient.updateCategory(branchId, category.id, { name: name.trim() });
        else await apiClient.createCategory(branchId, name.trim());
        await onDone('Categoría guardada.');
      }}
    >
      <Field label="Nombre">
        <input
          required
          autoFocus
          minLength={2}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT}
        />
      </Field>
    </FormDialog>
  );
}
