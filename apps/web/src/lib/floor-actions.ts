import type {
  AreaId,
  DiningTable,
  FloorState,
  OrderItem,
  ProductCatalogItem,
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
    tipCents: 0,
    reservation: null,
  }));
}
