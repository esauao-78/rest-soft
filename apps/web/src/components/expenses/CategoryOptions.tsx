import type { ExpenseCategoryRecord } from '@mesa-norte/contracts';

/** Opciones de un select: cada categoría seguida de sus subcategorías */
export function CategoryOptions({
  categories,
  keepId,
}: {
  categories: readonly ExpenseCategoryRecord[];
  /** Categoría que se muestra aunque esté inactiva, porque el registro ya la usa */
  keepId?: string;
}) {
  const visible = categories.filter((c) => c.active || c.id === keepId);
  const byName = (a: ExpenseCategoryRecord, b: ExpenseCategoryRecord) =>
    a.name.localeCompare(b.name, 'es');
  const parentIds = new Set(visible.map((c) => c.id));
  const roots = visible.filter((c) => !c.parentId || !parentIds.has(c.parentId)).sort(byName);
  return roots.flatMap((root) => [
    <option key={root.id} value={root.id}>
      {root.name}
    </option>,
    ...visible
      .filter((c) => c.parentId === root.id)
      .sort(byName)
      .map((child) => (
        <option key={child.id} value={child.id}>
          {`${root.name} › ${child.name}`}
        </option>
      )),
  ]);
}
