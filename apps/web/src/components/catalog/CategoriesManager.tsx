'use client';

import { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { subcategoriesOf, type CatalogCategory, type CatalogProduct } from '@mesa-norte/contracts';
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
            const subcategories = subcategoriesOf(c, products);
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs text-[#48606A]">
                    {count === 1 ? '1 producto' : `${count} productos`}
                  </p>
                  {subcategories.length > 0 && (
                    <ul aria-label={`Subcategorías de ${c.name}`} className="mt-1 flex flex-wrap gap-1">
                      {subcategories.map((s) => (
                        <li key={s} className="rounded-full bg-[#F0F3F5] px-2 py-0.5 text-xs">
                          {s}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <Toggle
                  label="Visible en integraciones externas"
                  checked={c.onlineVisible !== false}
                  onChange={(visible) => void toggleOnline(c, visible)}
                />
                <div className="flex">
                  <button
                    type="button"
                    aria-label={`Editar ${c.name}`}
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
          products={products}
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
  products,
  onClose,
  onDone,
}: {
  branchId: string;
  category: CatalogCategory | null;
  products: readonly CatalogProduct[];
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [name, setName] = useState(category?.name ?? '');
  const [rows, setRows] = useState<Array<{ key: number; name: string; was?: string }>>(() =>
    (category ? subcategoriesOf(category, products) : []).map((s, key) => ({ key, name: s, was: s })),
  );
  const addRow = () =>
    setRows((prev) => [...prev, { key: Math.max(-1, ...prev.map((r) => r.key)) + 1, name: '' }]);
  return (
    <FormDialog
      title={category ? 'Editar categoría' : 'Nueva categoría'}
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={async () => {
        const subcategories = rows
          .filter((r) => r.name.trim())
          .map((r) => ({ name: r.name.trim(), was: r.was }));
        if (category) {
          await apiClient.updateCategory(branchId, category.id, { name: name.trim(), subcategories });
        } else await apiClient.createCategory(branchId, name.trim(), subcategories);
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
      <fieldset>
        <legend className="text-sm font-semibold">Subcategorías</legend>
        <p className="text-xs text-[#48606A]">
          Por ejemplo, para Sushis: Horneados, Empanizados, Naturales. Sirven para ordenar tu menú y
          para que una promoción aplique solo a esas.
        </p>
        <ul className="mt-2 space-y-2">
          {rows.map((row, i) => (
            <li key={row.key} className="flex gap-1">
              <input
                aria-label={`Subcategoría ${i + 1}`}
                autoFocus={!row.was}
                maxLength={40}
                value={row.name}
                onChange={(e) =>
                  setRows((prev) =>
                    prev.map((r) => (r.key === row.key ? { ...r, name: e.target.value } : r)),
                  )
                }
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  if (row.name.trim()) addRow();
                }}
                className={INPUT}
              />
              <button
                type="button"
                aria-label={`Quitar subcategoría ${row.name || i + 1}`}
                onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#9B1C1C] hover:bg-[#FFF2F2]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={addRow} className={`${BUTTON.plain} mt-2`}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Agregar subcategoría
        </button>
      </fieldset>
    </FormDialog>
  );
}
