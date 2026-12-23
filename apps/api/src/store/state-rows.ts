/**
 * Convierte el estado de la API (un objeto grande) en filas pequeñas y viceversa,
 * para que cada pedido, pago o cliente ocupe su propia fila en Postgres.
 *
 * Nivel 1: sección (`ordersByBranch`). Nivel 2: entrada (`branch-1`).
 * Nivel 3: elemento con `id` propio (`ord-123`) dentro de una lista.
 */
export type RowShape = 'value' | 'object' | 'list';

export interface StateRow {
  section: string;
  level: 1 | 2 | 3;
  scope: string;
  item: string;
  /** Orden entre hermanos; insertar al inicio no obliga a mover a los demás */
  pos: number;
  shape: RowShape;
  payload: string;
}

export type StateRows = Map<string, StateRow>;

const rowKey = (section: string, level: number, scope: string, item: string) =>
  JSON.stringify([section, level, scope, item]);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Ids de la lista, o null si no todos los elementos tienen un `id` único */
function listIds(list: readonly unknown[]): string[] | null {
  const ids: string[] = [];
  for (const entry of list) {
    if (!isPlainObject(entry) || typeof entry.id !== 'string' || !entry.id) return null;
    ids.push(entry.id);
  }
  return new Set(ids).size === ids.length ? ids : null;
}

/** Conserva las posiciones conocidas y acomoda lo nuevo entre ellas */
export function assignPositions(known: ReadonlyArray<number | undefined>): number[] {
  const renumbered = () => known.map((_, index) => index);
  const result: number[] = [];
  let low: number | undefined;
  let index = 0;
  while (index < known.length) {
    const current = known[index];
    if (current !== undefined) {
      if (low !== undefined && current <= low) return renumbered();
      result.push(current);
      low = current;
      index += 1;
      continue;
    }
    let end = index;
    while (end < known.length && known[end] === undefined) end += 1;
    const count = end - index;
    const high = known[end];
    for (let n = 0; n < count; n += 1) {
      if (low === undefined) result.push(high === undefined ? n : high - count + n);
      else if (high === undefined) result.push(low + n + 1);
      else {
        const step = (high - low) / (count + 1);
        if (step < 1e-6) return renumbered();
        result.push(low + step * (n + 1));
      }
    }
    low = result[result.length - 1];
    index = end;
  }
  return result;
}

export function flattenState(state: object, previous: StateRows = new Map()): StateRows {
  const rows: StateRows = new Map();
  const add = (row: StateRow) => rows.set(rowKey(row.section, row.level, row.scope, row.item), row);
  const positions = (keys: string[]) => assignPositions(keys.map((key) => previous.get(key)?.pos));

  const addItems = (section: string, scope: string, list: readonly unknown[], ids: string[]) => {
    const pos = positions(ids.map((id) => rowKey(section, 3, scope, id)));
    ids.forEach((id, index) =>
      add({
        section,
        level: 3,
        scope,
        item: id,
        pos: pos[index]!,
        shape: 'value',
        payload: JSON.stringify(list[index]),
      }),
    );
  };

  const sections = Object.entries(state).filter(([, value]) => value !== undefined);
  const sectionPos = positions(sections.map(([section]) => rowKey(section, 1, '', '')));
  sections.forEach(([section, value], sectionIndex) => {
    const ids = Array.isArray(value) ? listIds(value) : null;
    const shape: RowShape = isPlainObject(value) ? 'object' : ids ? 'list' : 'value';
    add({
      section,
      level: 1,
      scope: '',
      item: '',
      pos: sectionPos[sectionIndex]!,
      shape,
      payload: shape === 'value' ? JSON.stringify(value) : 'null',
    });
    if (ids) addItems(section, '', value as unknown[], ids);
    if (!isPlainObject(value)) return;

    const entries = Object.entries(value).filter(([, entry]) => entry !== undefined);
    const pos = positions(entries.map(([scope]) => rowKey(section, 2, scope, '')));
    entries.forEach(([scope, entry], index) => {
      const entryIds = Array.isArray(entry) ? listIds(entry) : null;
      add({
        section,
        level: 2,
        scope,
        item: '',
        pos: pos[index]!,
        shape: entryIds ? 'list' : 'value',
        payload: entryIds ? 'null' : JSON.stringify(entry),
      });
      if (entryIds) addItems(section, scope, entry as unknown[], entryIds);
    });
  });
  return rows;
}

export function indexRows(rows: readonly StateRow[]): StateRows {
  return new Map(rows.map((row) => [rowKey(row.section, row.level, row.scope, row.item), row]));
}

export function buildState(rows: StateRows): Record<string, unknown> {
  const state: Record<string, unknown> = {};
  const lists = new Map<string, unknown[]>();
  const listKey = (section: string, scope: string) => JSON.stringify([section, scope]);
  const sorted = [...rows.values()].sort((a, b) => a.level - b.level || a.pos - b.pos);

  for (const row of sorted) {
    if (row.level === 3) {
      const list = lists.get(listKey(row.section, row.scope));
      if (!list) throw new Error(`Fila sin lista: ${row.section}/${row.scope}/${row.item}`);
      list.push(JSON.parse(row.payload));
      continue;
    }
    let value: unknown;
    if (row.shape === 'list') {
      const list: unknown[] = [];
      lists.set(listKey(row.section, row.scope), list);
      value = list;
    } else {
      value = row.shape === 'object' ? {} : JSON.parse(row.payload);
    }
    if (row.level === 1) {
      state[row.section] = value;
    } else {
      const parent = state[row.section];
      if (!isPlainObject(parent)) throw new Error(`Entrada sin sección: ${row.section}`);
      parent[row.scope] = value;
    }
  }
  return state;
}

export function diffRows(
  previous: StateRows,
  next: StateRows,
): { upserts: StateRow[]; deletes: StateRow[] } {
  const upserts: StateRow[] = [];
  const deletes: StateRow[] = [];
  for (const [key, row] of next) {
    const before = previous.get(key);
    if (
      !before ||
      before.payload !== row.payload ||
      before.pos !== row.pos ||
      before.shape !== row.shape
    ) {
      upserts.push(row);
    }
  }
  for (const [key, row] of previous) if (!next.has(key)) deletes.push(row);
  return { upserts, deletes };
}
