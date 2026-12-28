'use client';

import { useState } from 'react';
import { ArrowLeft, Plus, Printer } from 'lucide-react';
import {
  convertToBaseUnit,
  formatMxn,
  tracksStock,
  type InventoryIngredient,
  type InventoryInputUnit,
  type SaveStockCountLine,
  type StockCountLine,
  type StockCountRecord,
} from '@mesa-norte/contracts';
import {
  UNITS_OF,
  inUnit,
  momentLabel,
  parseQuantity,
  stockValueCents,
} from '@/lib/inventory-units';
import { esc, printHtml } from '@/lib/print-order';
import { matchesText, sumBy, todayIso } from '@/lib/suite';
import { suiteApi } from '@/lib/suite-api';
import { shortQuantity } from '@/lib/technical-sheet';
import { useResource } from '@/components/suite/hooks';
import {
  BUTTON,
  Badge,
  DataTable,
  FilterDate,
  FilterSelect,
  FormDialog,
  INPUT,
  Notice,
  Toolbar,
  type Column,
} from '@/components/suite/kit';
import { categoriesOf, categoryOf } from './IngredientsTab';
import { KIND_OPTIONS, isKind } from './StockTab';

const difference = (line: StockCountLine) =>
  line.countedBase === null ? null : line.countedBase - line.stockBase;
const countedOf = (count: StockCountRecord) =>
  count.lines.filter((l) => l.countedBase !== null).length;

const PRINT_STYLE = `
  @page { size: letter; margin: 14mm } * { box-sizing: border-box; margin: 0 }
  body { font: 13px/1.4 Arial, sans-serif } h1 { font-size: 20px } p { margin-bottom: 12px }
  table { width: 100%; border-collapse: collapse } tr { break-inside: avoid }
  th, td { padding: 7px 8px; border: 1px solid #999; text-align: left } .n { text-align: right }
`;

export function countSheetHtml(count: StockCountRecord, business: string): string {
  const rows = count.lines
    .map((l) => {
      const diff = difference(l);
      return `<tr><td>${esc(l.name)}</td><td>${esc(l.category)}</td><td class="n">${shortQuantity(l.stockBase, l.baseUnit)}</td><td class="n">${l.countedBase === null ? '' : shortQuantity(l.countedBase, l.baseUnit)}</td><td class="n">${diff === null ? '' : shortQuantity(diff, l.baseUnit)}</td></tr>`;
    })
    .join('');
  return `<h1>Conteo de inventario</h1><p>${esc(business)} · ${momentLabel(count.createdAt)} · ${esc(count.createdBy)}</p>
    <table><thead><tr><th>Artículo</th><th>Categoría</th><th>Stock</th><th>Conteo</th><th>Diferencia</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function CountsTab({
  branchId,
  businessLabel,
  items,
  onDone,
}: {
  branchId: string;
  businessLabel: string;
  items: InventoryIngredient[];
  onDone: (message: string) => Promise<void>;
}) {
  const { data, loading, error, reload } = useResource(branchId, () =>
    suiteApi.stockCounts(branchId),
  );
  const counts = data?.counts ?? [];
  const [view, setView] = useState<{ kind: 'list' | 'new' } | { kind: 'count'; id: string }>({
    kind: 'list',
  });
  const [removing, setRemoving] = useState<StockCountRecord | null>(null);
  const [status, setStatus] = useState('');
  const [user, setUser] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const open = view.kind === 'count' ? counts.find((c) => c.id === view.id) : undefined;
  const running = counts.find((c) => c.status === 'en_curso');
  const rows = counts.filter((c) => {
    const day = todayIso(new Date(c.createdAt));
    return (
      (!status || c.status === status) &&
      (!user || c.createdBy === user) &&
      (!from || day >= from) &&
      (!to || day <= to)
    );
  });

  const columns: Array<Column<StockCountRecord>> = [
    { label: 'Fecha', value: (c) => momentLabel(c.createdAt) },
    { label: 'Contados', value: (c) => `${countedOf(c)} de ${c.lines.length}`, right: true },
    {
      label: 'Con diferencia',
      value: (c) => c.lines.filter((l) => difference(l)).length,
      right: true,
      wide: true,
    },
    { label: 'Usuario', value: (c) => c.createdBy, wide: true },
    {
      label: 'Estado',
      value: (c) => (c.status === 'en_curso' ? 'En curso' : 'Terminado'),
      render: (c) =>
        c.status === 'en_curso' ? (
          <Badge tone="warn">En curso</Badge>
        ) : (
          <Badge tone="ok">Terminado</Badge>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      {error && <Notice kind="error">{error}</Notice>}
      {open ? (
        <CountSheet
          key={open.id}
          branchId={branchId}
          count={open}
          businessLabel={businessLabel}
          items={items}
          onBack={() => {
            setView({ kind: 'list' });
            void reload();
          }}
          onRemove={() => setRemoving(open)}
          onFinished={async (message) => {
            await reload();
            await onDone(message);
          }}
        />
      ) : view.kind === 'new' ? (
        <NewCount
          items={items.filter(tracksStock)}
          onCancel={() => setView({ kind: 'list' })}
          onStart={async (ids) => {
            const { count } = await suiteApi.startStockCount(branchId, ids);
            await reload();
            setView({ kind: 'count', id: count.id });
          }}
        />
      ) : (
        <>
          <Toolbar
            onClear={
              status || user || from || to
                ? () => {
                    setStatus('');
                    setUser('');
                    setFrom('');
                    setTo('');
                  }
                : undefined
            }
            actions={
              <button
                type="button"
                onClick={() =>
                  setView(running ? { kind: 'count', id: running.id } : { kind: 'new' })
                }
                className={BUTTON.primary}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {running ? 'Seguir el conteo en curso' : 'Nuevo conteo'}
              </button>
            }
          >
            <FilterSelect
              label="Estado"
              value={status}
              onChange={setStatus}
              options={[
                ['en_curso', 'En curso'],
                ['terminado', 'Terminado'],
              ]}
            />
            <FilterSelect
              label="Usuario"
              value={user}
              onChange={setUser}
              options={[...new Set(counts.map((c) => c.createdBy))].map((u) => [u, u] as const)}
            />
            <FilterDate label="Desde" optional value={from} onChange={setFrom} />
            <FilterDate label="Hasta" optional value={to} onChange={setTo} />
          </Toolbar>
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(c) => c.id}
            rowLabel={(c) => `conteo del ${momentLabel(c.createdAt)}`}
            onSelect={(id) => setView({ kind: 'count', id })}
            loading={loading}
            empty={
              counts.length === 0
                ? 'Compara lo que hay en tu almacén con lo que dice el sistema y corrige las diferencias.'
                : 'Ningún conteo coincide con esos filtros.'
            }
          />
        </>
      )}
      {removing && (
        <FormDialog
          title="¿Eliminar este conteo?"
          submitLabel="Eliminar"
          danger
          onClose={() => setRemoving(null)}
          onSubmit={async () => {
            const { restored } = await suiteApi.removeStockCount(branchId, removing.id);
            setView({ kind: 'list' });
            await reload();
            await onDone(
              restored
                ? `Conteo eliminado. ${restored} existencia(s) regresaron a como estaban.`
                : 'Conteo eliminado.',
            );
          }}
        >
          <p className="text-sm">
            {removing.status === 'terminado'
              ? 'Las existencias que corrigió regresan a la cantidad que tenían antes del conteo.'
              : 'Se pierde lo que ya capturaste. Tus existencias no cambian.'}
          </p>
        </FormDialog>
      )}
    </div>
  );
}

function NewCount({
  items,
  onCancel,
  onStart,
}: {
  items: InventoryIngredient[];
  onCancel: () => void;
  onStart: (ids: string[]) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = items.filter(
    (i) =>
      matchesText(search, i.name, i.sku) &&
      isKind(i, kind) &&
      (!category || categoryOf(i) === category),
  );
  const allChosen = rows.length > 0 && rows.every((i) => chosen.has(i.id));
  const set = (ids: string[], on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await onStart([...chosen]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar el conteo.');
      setBusy(false);
    }
  };
  const box = 'h-5 w-5 shrink-0 accent-[#103D40]';
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">¿Qué vas a contar?</h2>
      <Toolbar
        search={{ value: search, onChange: setSearch, placeholder: 'Buscar artículo' }}
        actions={
          <>
            <button type="button" onClick={onCancel} className={BUTTON.plain}>
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || chosen.size === 0}
              onClick={() => void start()}
              className={BUTTON.primary}
            >
              {chosen.size ? `Contar ${chosen.size} artículo(s)` : 'Contar'}
            </button>
          </>
        }
      >
        <FilterSelect label="Tipo" value={kind} onChange={setKind} options={KIND_OPTIONS} />
        <FilterSelect
          label="Categoría"
          all="Todas"
          value={category}
          onChange={setCategory}
          options={categoriesOf(items).map((c) => [c, c] as const)}
        />
      </Toolbar>
      {error && <Notice kind="error">{error}</Notice>}
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#C3CDD2] bg-white p-10 text-center text-sm text-[#48606A]">
          {items.length === 0
            ? 'Primero activa «Controlar inventario» en tus ingredientes o productos.'
            : 'Nada coincide con tu búsqueda.'}
        </div>
      ) : (
        <div className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white text-sm">
          <label className="flex min-h-[48px] cursor-pointer items-center gap-3 px-4 font-semibold">
            <input
              type="checkbox"
              checked={allChosen}
              onChange={(e) =>
                set(
                  rows.map((i) => i.id),
                  e.target.checked,
                )
              }
              className={box}
            />
            Elegir los {rows.length} de la lista
          </label>
          {rows.map((i) => (
            <label key={i.id} className="flex min-h-[48px] cursor-pointer items-center gap-3 px-4 py-2">
              <input
                type="checkbox"
                checked={chosen.has(i.id)}
                onChange={(e) => set([i.id], e.target.checked)}
                className={box}
              />
              <span className="min-w-0 flex-1">
                {i.name}
                <span className="block text-xs text-[#48606A]">
                  {i.productId ? 'Producto' : 'Ingrediente'} · {categoryOf(i)}
                </span>
              </span>
              <span className="tabular-nums text-[#48606A]">
                {shortQuantity(i.onHandBaseQty, i.baseUnit)}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function CountSheet({
  branchId,
  count: initial,
  businessLabel,
  items,
  onBack,
  onRemove,
  onFinished,
}: {
  branchId: string;
  count: StockCountRecord;
  businessLabel: string;
  items: InventoryIngredient[];
  onBack: () => void;
  onRemove: () => void;
  onFinished: (message: string) => Promise<void>;
}) {
  const [count, setCount] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  // Se guarda en orden: una respuesta vieja no pisa lo último que se escribió
  const [queue] = useState(() => ({ last: Promise.resolve() as Promise<unknown> }));
  const editable = count.status === 'en_curso';
  const counted = countedOf(count);

  const save = (line: SaveStockCountLine) => {
    setError(null);
    const turn = queue.last.then(async () => {
      try {
        setCount((await suiteApi.saveStockCount(branchId, count.id, [line])).count);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se guardó. Revisa tu conexión.');
      }
    });
    queue.last = turn;
    return turn;
  };
  const differenceValue = sumBy(count.lines, (l) => {
    const item = items.find((i) => i.id === l.ingredientId);
    const diff = l.appliedBase ?? difference(l);
    return item && diff ? stockValueCents(item, diff) : 0;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} className={BUTTON.plain}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Conteos
        </button>
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="font-bold">Conteo del {momentLabel(count.createdAt)}</h2>
          <p className="text-xs text-[#48606A]">
            {count.createdBy} · {counted} de {count.lines.length} contados · Diferencia{' '}
            {formatMxn(differenceValue)}
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            printHtml(countSheetHtml(count, businessLabel), PRINT_STYLE, 'Conteo de inventario')
          }
          className={BUTTON.plain}
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          Imprimir
        </button>
        <button type="button" onClick={onRemove} className={BUTTON.danger}>
          Eliminar
        </button>
        {editable && (
          <button
            type="button"
            disabled={counted === 0}
            onClick={() => setFinishing(true)}
            className={BUTTON.primary}
          >
            Terminar conteo
          </button>
        )}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {editable && (
        <p className="text-sm text-[#48606A]">
          Se guarda solo mientras escribes: puedes salir y seguir después.
        </p>
      )}
      <ul className="divide-y divide-[#EDF1F3] rounded-xl border border-[#DFE5E8] bg-white">
        {count.lines.map((line) => (
          <CountRow key={line.ingredientId} line={line} editable={editable} onSave={save} />
        ))}
      </ul>
      {finishing && (
        <FormDialog
          title="¿Terminar el conteo?"
          submitLabel="Terminar"
          onClose={() => setFinishing(false)}
          onSubmit={async () => {
            await queue.last;
            const done = (await suiteApi.finishStockCount(branchId, count.id)).count;
            setCount(done);
            await onFinished(
              `Conteo terminado: ${done.lines.filter((l) => l.appliedBase).length} existencia(s) corregida(s).`,
            );
          }}
        >
          <p className="text-sm">
            Se corrigen las existencias marcadas con «Actualizar».{' '}
            {counted < count.lines.length &&
              `${count.lines.length - counted} artículo(s) sin contar se quedan como están.`}
          </p>
        </FormDialog>
      )}
    </div>
  );
}

function CountRow({
  line,
  editable,
  onSave,
}: {
  line: StockCountLine;
  editable: boolean;
  onSave: (line: SaveStockCountLine) => Promise<void>;
}) {
  const initial = line.countedBase === null ? '' : String(inUnit(line.countedBase, line.unit));
  const [text, setText] = useState(initial);
  const [unit, setUnit] = useState<InventoryInputUnit>(line.unit);
  const typed = parseQuantity(text);
  const invalid = text.trim() !== '' && typed === null;
  const typedBase = typed === null ? null : convertToBaseUnit(typed, unit).baseQty;
  const diff = typedBase === null ? null : typedBase - line.stockBase;
  const save = (nextUnit = unit) => {
    if (invalid || (text === initial && nextUnit === line.unit)) return;
    void onSave({ ingredientId: line.ingredientId, counted: typed, unit: nextUnit });
  };
  const caption = 'block text-xs text-[#48606A]';
  return (
    <li className="grid grid-cols-2 items-center gap-x-3 gap-y-2 px-4 py-3 text-sm md:grid-cols-[minmax(0,1fr)_110px_190px_110px_120px]">
      <div className="col-span-2 min-w-0 md:col-span-1">
        <span className="font-semibold">{line.name}</span>
        <span className={caption}>{line.category}</span>
      </div>
      <div className="col-span-2 flex items-baseline gap-1.5 tabular-nums md:col-span-1 md:block">
        <span className={caption}>Stock</span>
        {shortQuantity(line.stockBase, line.baseUnit)}
      </div>
      <div className="col-start-1 flex gap-1 md:col-start-auto">
        {editable ? (
          <>
            <input
              inputMode="decimal"
              aria-label={`Conteo de ${line.name}`}
              aria-invalid={invalid}
              placeholder="Conteo"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => save()}
              className={`${INPUT} ${invalid ? 'border-[#9B1C1C]' : ''}`}
            />
            {UNITS_OF[line.baseUnit].length > 1 ? (
              <select
                aria-label={`Unidad de ${line.name}`}
                value={unit}
                onChange={(e) => {
                  const next = e.target.value as InventoryInputUnit;
                  setUnit(next);
                  save(next);
                }}
                className={`${INPUT} !w-[68px] shrink-0 px-2`}
              >
                {UNITS_OF[line.baseUnit].map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            ) : (
              <span className="flex w-10 items-center justify-center text-[#48606A]">pza</span>
            )}
          </>
        ) : (
          <div className="tabular-nums">
            <span className={caption}>Conteo</span>
            {line.countedBase === null ? '—' : shortQuantity(line.countedBase, line.baseUnit)}
          </div>
        )}
      </div>
      <div
        className={`tabular-nums ${diff && diff < 0 ? 'text-[#9B1C1C]' : diff ? 'text-[#0B6640]' : ''}`}
      >
        <span className={caption}>Diferencia</span>
        {diff === null
          ? '—'
          : `${diff > 0 ? '+' : ''}${shortQuantity(diff, line.baseUnit)}`}
      </div>
      <label className="col-span-2 flex min-h-[44px] items-center gap-2 md:col-span-1">
        <input
          type="checkbox"
          disabled={!editable}
          checked={line.update}
          onChange={(e) => void onSave({ ingredientId: line.ingredientId, update: e.target.checked })}
          className="h-5 w-5 accent-[#103D40]"
        />
        Actualizar
      </label>
    </li>
  );
}
