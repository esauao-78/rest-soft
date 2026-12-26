'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import {
  EXPENSE_GROUP_LABELS,
  type ExpenseCategoryRecord,
  type ExpenseFinancialGroup,
} from '@mesa-norte/contracts';
import { suiteApi } from '@/lib/suite-api';
import { matchesText } from '@/lib/suite';
import {
  BUTTON,
  Badge,
  Field,
  FilterSelect,
  FormDialog,
  INPUT,
  Toolbar,
} from '@/components/suite/kit';

const byName = (a: ExpenseCategoryRecord, b: ExpenseCategoryRecord) =>
  a.name.localeCompare(b.name, 'es');

export function CategoriesTab({
  branchId,
  categories,
  onDone,
}: {
  branchId: string;
  categories: ExpenseCategoryRecord[];
  onDone: (message: string) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('activas');
  const [open, setOpen] = useState<string[]>([]);
  const [form, setForm] = useState<{
    record: ExpenseCategoryRecord | null;
    parentId: string | null;
  } | null>(null);

  const visible = categories.filter((c) => !status || c.active === (status === 'activas'));
  const childrenOf = (id: string) => visible.filter((c) => c.parentId === id).sort(byName);
  const roots = categories
    .filter((c) => !c.parentId)
    .filter((c) => {
      const children = childrenOf(c.id);
      const shown = visible.includes(c) || children.length > 0;
      return shown && matchesText(search, c.name, ...children.map((child) => child.name));
    })
    .sort(byName);

  const row = (c: ExpenseCategoryRecord, children: ExpenseCategoryRecord[] | null) => {
    const expanded = open.includes(c.id) || Boolean(search);
    return (
      <tr key={c.id} className="border-b border-[#EDF1F3] last:border-0">
        <td className="px-3 py-1.5">
          <div className={`flex items-center gap-1 ${children ? '' : 'pl-11'}`}>
            {children &&
              (children.length > 0 ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-label={`Subcategorías de ${c.name}`}
                  onClick={() =>
                    setOpen((prev) =>
                      prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                    )
                  }
                  className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
                >
                  {expanded ? (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span className="w-10" />
              ))}
            <button
              type="button"
              onClick={() => setForm({ record: c, parentId: c.parentId })}
              className={`min-h-[40px] text-left hover:underline ${children ? 'font-semibold' : ''}`}
            >
              {c.name}
            </button>
            {!c.active && <Badge tone="muted">Inactiva</Badge>}
          </div>
        </td>
        <td className="hidden px-3 py-1.5 text-[#48606A] sm:table-cell">
          {EXPENSE_GROUP_LABELS[c.group]}
        </td>
        <td className="px-3 py-1.5 text-right">
          {children && (
            <button
              type="button"
              onClick={() => {
                setOpen((prev) => [...prev, c.id]);
                setForm({ record: null, parentId: c.id });
              }}
              className="min-h-[40px] text-sm font-semibold text-[#134B9A] hover:underline"
            >
              Agregar subcategoría
            </button>
          )}
        </td>
      </tr>
    );
  };

  return (
    <>
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar categoría' }}
        onClear={() => {
          setSearch('');
          setStatus('activas');
        }}
        actions={
          <button
            type="button"
            onClick={() => setForm({ record: null, parentId: null })}
            className={BUTTON.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nueva categoría
          </button>
        }
      >
        <FilterSelect
          label="Estado"
          all="Todas"
          value={status}
          onChange={setStatus}
          options={[
            ['activas', 'Activas'],
            ['inactivas', 'Inactivas'],
          ]}
        />
      </Toolbar>
      <div className="overflow-x-auto rounded-xl border border-[#DFE5E8] bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#DFE5E8] text-left text-xs text-[#48606A]">
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Nombre
              </th>
              <th scope="col" className="hidden px-3 py-2.5 font-semibold sm:table-cell">
                Categoría financiera
              </th>
              <th scope="col">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {roots.flatMap((root) => {
              const children = childrenOf(root.id);
              const expanded = open.includes(root.id) || Boolean(search);
              return [row(root, children), ...(expanded ? children.map((c) => row(c, null)) : [])];
            })}
          </tbody>
        </table>
        {roots.length === 0 && (
          <p className="p-8 text-center text-sm text-[#48606A]">
            No hay categorías con estos filtros.
          </p>
        )}
      </div>
      {form && (
        <CategoryDialog
          record={form.record}
          parentId={form.parentId}
          categories={categories}
          onClose={() => setForm(null)}
          onSave={async (body) => {
            await suiteApi.saveCategory(branchId, form.record?.id ?? null, body);
            await onDone('Categoría guardada.');
          }}
        />
      )}
    </>
  );
}

function CategoryDialog({
  record,
  parentId: initialParent,
  categories,
  onClose,
  onSave,
}: {
  record: ExpenseCategoryRecord | null;
  parentId: string | null;
  categories: ExpenseCategoryRecord[];
  onClose: () => void;
  onSave: (body: Parameters<typeof suiteApi.saveCategory>[2]) => Promise<void>;
}) {
  const [name, setName] = useState(record?.name ?? '');
  const [parentId, setParentId] = useState(initialParent ?? '');
  const [group, setGroup] = useState<ExpenseFinancialGroup>(record?.group ?? 'operacionales');
  const [active, setActive] = useState(record?.active ?? true);
  const parent = categories.find((c) => c.id === parentId);
  const hasChildren = Boolean(record && categories.some((c) => c.parentId === record.id));
  return (
    <FormDialog
      title={record ? 'Editar categoría' : parent ? 'Nueva subcategoría' : 'Nueva categoría'}
      submitLabel="Guardar"
      onClose={onClose}
      onSubmit={() =>
        onSave({
          name: name.trim(),
          parentId: parentId || null,
          ...(parent ? {} : { group }),
          // Cambiar el estado de una categoría arrastra a sus subcategorías
          ...(active !== (record?.active ?? true) ? { active } : {}),
        })
      }
    >
      <Field label="Nombre">
        <input
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT}
        />
      </Field>
      {!hasChildren && (
        <Field label="Dentro de">
          <select value={parentId} onChange={(e) => setParentId(e.target.value)} className={INPUT}>
            <option value="">Es una categoría principal</option>
            {categories
              .filter((c) => !c.parentId && c.id !== record?.id && (c.active || c.id === parentId))
              .sort(byName)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </Field>
      )}
      {parent ? (
        <p className="text-sm text-[#48606A]">
          Cuenta como {EXPENSE_GROUP_LABELS[parent.group].toLowerCase()}, igual que {parent.name}.
        </p>
      ) : (
        <Field
          label="Categoría financiera"
          hint="Define en qué renglón del estado de resultados y de Contabilidad cae el gasto."
        >
          <select
            value={group}
            onChange={(e) => setGroup(e.target.value as ExpenseFinancialGroup)}
            className={INPUT}
          >
            {Object.entries(EXPENSE_GROUP_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      )}
      {record && (
        <Field label="Estado" hint="Una categoría inactiva ya no aparece al capturar gastos.">
          <select
            value={active ? 'si' : 'no'}
            onChange={(e) => setActive(e.target.value === 'si')}
            className={INPUT}
          >
            <option value="si">Activa</option>
            <option value="no">Inactiva</option>
          </select>
        </Field>
      )}
    </FormDialog>
  );
}
