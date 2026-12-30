import type {
  AppliedBenefit,
  AreaDefinition,
  AreaId,
  DiningTable,
  FloorState,
  OrderItem,
  ProductCatalogItem,
  TableShape,
  TableSize,
  TableStatus,
} from '@mesa-norte/contracts';

export interface ActionResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface StatusCounts {
  total: number;
  libre: number;
  ocupada: number;
  reservada: number;
  cuenta_solicitada: number;
}

export function countTablesByStatus(
  tables: readonly DiningTable[],
  areaId?: AreaId | 'todas',
): StatusCounts {
  const scoped =
    !areaId || areaId === 'todas'
      ? tables
      : tables.filter((table) => table.areaId === areaId);

  const counts: StatusCounts = {
    total: scoped.length,
    libre: 0,
    ocupada: 0,
    reservada: 0,
    cuenta_solicitada: 0,
  };

  for (const table of scoped) {
    counts[table.status] += 1;
  }
  return counts;
}

export function getAttentionTables(tables: readonly DiningTable[]): DiningTable[] {
  const priority: Record<TableStatus, number> = {
    cuenta_solicitada: 0,
    ocupada: 1,
    reservada: 2,
    libre: 3,
  };

  return tables
    .filter((table) => table.status !== 'libre')
    .sort((a, b) => {
      const diff = priority[a.status] - priority[b.status];
      if (diff !== 0) return diff;
      return (b.elapsedMinutes ?? 0) - (a.elapsedMinutes ?? 0);
    });
}

function updateTable(
  state: FloorState,
  tableId: string,
  updater: (table: DiningTable) => DiningTable,
): FloorState {
  const now = new Date().toISOString();
  return {
    ...state,
    tables: state.tables.map((table) =>
      table.id === tableId ? { ...updater(table), updatedAt: now } : table,
    ),
  };
}

export function openTable(
  state: FloorState,
  tableId: string,
  guests: number,
  waiterName: string,
): ActionResult<FloorState> {
  if (!Number.isInteger(guests) || guests <= 0) {
    return {
      ok: false,
      error: 'Ingresa al menos 1 persona para abrir la mesa.',
    };
  }

  const target = state.tables.find((t) => t.id === tableId);
  if (!target) {
    return { ok: false, error: 'No se encontró la mesa seleccionada.' };
  }

  if (target.status !== 'libre' && target.status !== 'reservada') {
    return { ok: false, error: 'La mesa ya se encuentra abierta.' };
  }

  const cleanWaiter = waiterName.trim() || state.waiters[0] || 'Carlos Vega';

  const nextState = updateTable(state, tableId, (table) => ({
    ...table,
    status: 'ocupada',
    guests,
    waiterName: cleanWaiter,
    elapsedMinutes: 1,
    reservation: null,
  }));

  return { ok: true, data: nextState };
}

export function updateTableGuests(
  state: FloorState,
  tableId: string,
  guests: number,
): ActionResult<FloorState> {
  if (!Number.isInteger(guests) || guests <= 0) {
    return {
      ok: false,
      error: 'La mesa abierta debe tener al menos 1 persona.',
    };
  }

  const nextState = updateTable(state, tableId, (table) => ({
    ...table,
    guests,
  }));

  return { ok: true, data: nextState };
}

export function addProductToTable(
  state: FloorState,
  tableId: string,
  product: ProductCatalogItem,
  note = '',
): FloorState {
  const cleanNote = note.trim();

  return updateTable(state, tableId, (table) => {
    const existingIndex = table.orderItems.findIndex(
      (item) =>
        item.productId === product.id &&
        item.note.trim().toLowerCase() === cleanNote.toLowerCase() &&
        item.isDraft,
    );

    if (existingIndex >= 0) {
      const updatedItems = table.orderItems.map((item, idx) =>
        idx === existingIndex ? { ...item, quantity: item.quantity + 1 } : item,
      );
      return { ...table, orderItems: updatedItems };
    }

    const newItem: OrderItem = {
      id: `item-${table.number}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      productId: product.id,
      name: product.name,
      unitPriceCents: product.priceCents,
      quantity: 1,
      note: cleanNote,
      isDraft: true,
      subcategory: product.subcategory ?? null,
      categoryId: product.categoryId ?? null,
      eligibleForPromos: product.eligibleForPromos !== false,
      minPriceCents: product.minPriceCents ?? product.priceCents,
    };

    return {
      ...table,
      orderItems: [...table.orderItems, newItem],
    };
  });
}

export function changeOrderItemQuantity(
  state: FloorState,
  tableId: string,
  itemId: string,
  delta: number,
): FloorState {
  return updateTable(state, tableId, (table) => {
    const nextItems = table.orderItems
      .map((item) =>
        item.id === itemId
          ? { ...item, quantity: item.quantity + delta }
          : item,
      )
      .filter((item) => item.quantity > 0);

    return { ...table, orderItems: nextItems };
  });
}

export function removeOrderItem(
  state: FloorState,
  tableId: string,
  itemId: string,
): FloorState {
  return updateTable(state, tableId, (table) => ({
    ...table,
    orderItems: table.orderItems.filter((item) => item.id !== itemId),
  }));
}

export function updateOrderItemNote(
  state: FloorState,
  tableId: string,
  itemId: string,
  note: string,
): FloorState {
  return updateTable(state, tableId, (table) => ({
    ...table,
    orderItems: table.orderItems.map((item) =>
      item.id === itemId ? { ...item, note } : item,
    ),
  }));
}

export function requestCheck(state: FloorState, tableId: string): ActionResult<FloorState> {
  const target = state.tables.find((t) => t.id === tableId);
  if (!target) {
    return { ok: false, error: 'Mesa no encontrada.' };
  }
  if (target.orderItems.length === 0) {
    return {
      ok: false,
      error: 'Agrega al menos un producto antes de solicitar la cuenta.',
    };
  }

  return {
    ok: true,
    data: updateTable(state, tableId, (table) => ({
      ...table,
      status: 'cuenta_solicitada',
    })),
  };
}

export function reopenTableToOccupied(state: FloorState, tableId: string): FloorState {
  return updateTable(state, tableId, (table) => ({
    ...table,
    status: 'ocupada',
  }));
}

export function releaseTableToFree(state: FloorState, tableId: string): FloorState {
  return updateTable(state, tableId, (table) => ({
    ...table,
    status: 'libre',
    guests: 0,
    waiterName: null,
    elapsedMinutes: null,
    orderItems: [],
    discountCents: 0,
    appliedBenefit: null,
    tipCents: 0,
    reservation: null,
  }));
}

export function sizeToDefaultCapacity(size: TableSize): number {
  if (size === 'chica') return 2;
  if (size === 'grande') return 6;
  return 4;
}

export function getNextAvailableTableNumber(tables: readonly DiningTable[]): number {
  if (tables.length === 0) return 1;
  const maxNum = tables.reduce((max, t) => Math.max(max, t.number), 0);
  return maxNum + 1;
}

export interface CreateTableInput {
  number: number;
  areaId: AreaId;
  shape: TableShape;
  size: TableSize;
  gridCol: number;
  gridRow: number;
}

export function createTableAtCell(
  state: FloorState,
  input: CreateTableInput,
): ActionResult<{ state: FloorState; created: DiningTable }> {
  if (!Number.isInteger(input.number) || input.number <= 0) {
    return { ok: false, error: 'Ingresa un número de mesa válido mayor a cero.' };
  }

  const duplicateInArea = state.tables.some(
    (t) => t.areaId === input.areaId && t.number === input.number,
  );
  if (duplicateInArea) {
    return {
      ok: false,
      error: `Ya existe la mesa ${input.number} en esta sala. Elige otro número.`,
    };
  }

  const cellOccupied = state.tables.some(
    (t) =>
      t.areaId === input.areaId &&
      t.gridCol === input.gridCol &&
      t.gridRow === input.gridRow,
  );
  if (cellOccupied) {
    return {
      ok: false,
      error: 'Esa casilla ya tiene una mesa asignada.',
    };
  }

  const now = new Date().toISOString();
  const created: DiningTable = {
    id: `mesa-${input.number}-${Date.now()}`,
    number: input.number,
    areaId: input.areaId,
    capacity: sizeToDefaultCapacity(input.size),
    shape: input.shape,
    size: input.size,
    gridCol: input.gridCol,
    gridRow: input.gridRow,
    status: 'libre',
    guests: 0,
    waiterName: null,
    elapsedMinutes: null,
    orderItems: [],
    discountCents: 0,
    tipCents: 0,
    reservation: null,
    updatedAt: now,
  };

  return {
    ok: true,
    data: {
      created,
      state: {
        ...state,
        tables: [...state.tables, created].sort((a, b) => a.number - b.number),
      },
    },
  };
}

export interface UpdateTableConfigInput {
  number: number;
  areaId: AreaId;
  shape: TableShape;
  size: TableSize;
}

export function updateTableConfig(
  state: FloorState,
  tableId: string,
  input: UpdateTableConfigInput,
): ActionResult<FloorState> {
  if (!Number.isInteger(input.number) || input.number <= 0) {
    return { ok: false, error: 'Ingresa un número de mesa válido mayor a cero.' };
  }

  const target = state.tables.find((t) => t.id === tableId);
  if (!target) {
    return { ok: false, error: 'No se encontró la mesa.' };
  }

  const duplicateInArea = state.tables.some(
    (t) => t.id !== tableId && t.areaId === input.areaId && t.number === input.number,
  );
  if (duplicateInArea) {
    return {
      ok: false,
      error: `Ya existe la mesa ${input.number} en esa sala.`,
    };
  }

  const nextState = updateTable(state, tableId, (table) => ({
    ...table,
    number: input.number,
    areaId: input.areaId,
    shape: input.shape,
    size: input.size,
    capacity: sizeToDefaultCapacity(input.size),
  }));

  return {
    ok: true,
    data: {
      ...nextState,
      tables: [...nextState.tables].sort((a, b) => a.number - b.number),
    },
  };
}

export function deleteFreeTable(
  state: FloorState,
  tableId: string,
): ActionResult<FloorState> {
  const target = state.tables.find((t) => t.id === tableId);
  if (!target) {
    return { ok: false, error: 'No se encontró la mesa.' };
  }
  if (target.status !== 'libre') {
    return {
      ok: false,
      error: 'Solo puedes eliminar mesas que estén libres.',
    };
  }

  return {
    ok: true,
    data: {
      ...state,
      tables: state.tables.filter((t) => t.id !== tableId),
    },
  };
}

export function createArea(
  state: FloorState,
  rawName: string,
): ActionResult<{ state: FloorState; area: AreaDefinition }> {
  const name = rawName.trim();
  if (name.length < 2) {
    return { ok: false, error: 'Escribe un nombre de sala de al menos 2 caracteres.' };
  }

  const duplicate = state.areas.some(
    (a) => a.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) {
    return { ok: false, error: `Ya existe una sala llamada «${name}».` };
  }

  const slugBase = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const id = `${slugBase || 'sala'}-${Date.now().toString(36)}`;
  const area: AreaDefinition = {
    id,
    name,
    sortOrder: state.areas.length + 1,
  };

  return {
    ok: true,
    data: {
      area,
      state: {
        ...state,
        areas: [...state.areas, area],
      },
    },
  };
}

export function deleteArea(
  state: FloorState,
  areaId: AreaId,
): ActionResult<FloorState> {
  if (state.areas.length <= 1) {
    return { ok: false, error: 'Debe existir al menos una sala activa.' };
  }

  const areaTables = state.tables.filter((t) => t.areaId === areaId);
  const hasBusyTable = areaTables.some((t) => t.status !== 'libre');
  if (hasBusyTable) {
    return {
      ok: false,
      error: 'No puedes eliminar una sala con mesas ocupadas o reservadas.',
    };
  }

  return {
    ok: true,
    data: {
      ...state,
      areas: state.areas.filter((a) => a.id !== areaId),
      tables: state.tables.filter((t) => t.areaId !== areaId),
    },
  };
}

export function applyBenefitToTable(
  state: FloorState,
  tableId: string,
  benefit: AppliedBenefit,
): ActionResult<FloorState> {
  const target = state.tables.find((t) => t.id === tableId);
  if (!target) {
    return { ok: false, error: 'Mesa no encontrada.' };
  }

  if (
    benefit.percent !== undefined &&
    (Number.isNaN(benefit.percent) || benefit.percent <= 0 || benefit.percent > 100)
  ) {
    return { ok: false, error: 'Ingresa un porcentaje válido entre 1% y 100%.' };
  }

  if (
    benefit.fixedCents !== undefined &&
    (Number.isNaN(benefit.fixedCents) || benefit.fixedCents <= 0)
  ) {
    return { ok: false, error: 'Ingresa un monto de descuento mayor a $0.' };
  }

  return {
    ok: true,
    data: updateTable(state, tableId, (table) => ({
      ...table,
      appliedBenefit: benefit,
      discountCents: benefit.fixedCents ?? 0,
    })),
  };
}

export function removeBenefitFromTable(
  state: FloorState,
  tableId: string,
): FloorState {
  return updateTable(state, tableId, (table) => ({
    ...table,
    appliedBenefit: null,
    discountCents: 0,
  }));
}

export function moveTableToCell(
  state: FloorState,
  tableId: string,
  gridCol: number,
  gridRow: number,
): ActionResult<FloorState> {
  if (gridCol < 1 || gridCol > 6 || gridRow < 1 || gridRow > 6) {
    return { ok: false, error: 'Posición fuera de los límites del plano.' };
  }
  const target = state.tables.find((t) => t.id === tableId);
  if (!target) {
    return { ok: false, error: 'Mesa no encontrada.' };
  }
  const occupied = state.tables.some(
    (t) =>
      t.id !== tableId &&
      t.areaId === target.areaId &&
      t.gridCol === gridCol &&
      t.gridRow === gridRow,
  );
  if (occupied) {
    return { ok: false, error: 'Esa casilla ya está ocupada por otra mesa.' };
  }

  return {
    ok: true,
    data: updateTable(state, tableId, (table) => ({
      ...table,
      gridCol,
      gridRow,
    })),
  };
}
