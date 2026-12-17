import { describe, expect, it } from 'vitest';
import { calculateOrderTotalCents, formatMxn } from '@mesa-norte/contracts';
import { createInitialDemoState } from './demo-seed';
import {
  addProductToTable,
  applyBenefitToTable,
  countTablesByStatus,
  createArea,
  createTableAtCell,
  openTable,
  removeBenefitFromTable,
  requestCheck,
  updateOrderItemNote,
  updateTableConfig,
} from './floor-actions';
import { LocalDemoDataSource } from './floor-data-source';

describe('Fase 01 · Datos iniciales y acciones del salón', () => {
  it('cumple con la distribución exacta de 12 mesas en Brisa del Puerto', () => {
    const state = createInitialDemoState();
    const totalCounts = countTablesByStatus(state.tables, 'todas');
    const salonCounts = countTablesByStatus(state.tables, 'salon');
    const terrazaCounts = countTablesByStatus(state.tables, 'terraza');

    expect(totalCounts.total).toBe(12);
    expect(totalCounts.libre).toBe(6);
    expect(totalCounts.ocupada).toBe(3);
    expect(totalCounts.reservada).toBe(2);
    expect(totalCounts.cuenta_solicitada).toBe(1);

    expect(salonCounts.total).toBe(8);
    expect(salonCounts.libre).toBe(4);
    expect(terrazaCounts.total).toBe(4);
    expect(terrazaCounts.libre).toBe(2);
  });

  it('carga Mesa 3 con $335.00 y al agregar un refresco sube a $370.00', () => {
    const state = createInitialDemoState();
    const mesa3 = state.tables.find((t) => t.number === 3)!;

    expect(calculateOrderTotalCents(mesa3)).toBe(33500);
    expect(formatMxn(calculateOrderTotalCents(mesa3))).toBe('$335.00');
    expect(mesa3.orderItems.some((i) => i.note === 'Sin aguacate')).toBe(true);

    const refresco = state.catalog.find((p) => p.id === 'prod-refresco')!;
    const updated = addProductToTable(state, mesa3.id, refresco);
    const updatedMesa3 = updated.tables.find((t) => t.number === 3)!;

    expect(calculateOrderTotalCents(updatedMesa3)).toBe(37000);
    expect(formatMxn(calculateOrderTotalCents(updatedMesa3))).toBe('$370.00');
  });

  it('impide abrir una mesa con cero personas y permite con 1 o más', () => {
    const state = createInitialDemoState();
    const mesa1 = state.tables.find((t) => t.number === 1)!;

    const failed = openTable(state, mesa1.id, 0, 'Carlos Vega');
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/al menos 1 persona/i);

    const ok = openTable(state, mesa1.id, 3, 'Carlos Vega');
    expect(ok.ok).toBe(true);
    const openedMesa1 = ok.data!.tables.find((t) => t.number === 1)!;
    expect(openedMesa1.status).toBe('ocupada');
    expect(openedMesa1.guests).toBe(3);
  });

  it('permite editar notas, solicitar cuenta y restablecer desde localStorage', () => {
    const ds = new LocalDemoDataSource('mesa-norte:test:v1');
    const initial = ds.reset();
    const mesa3 = initial.tables.find((t) => t.number === 3)!;
    const refresco = initial.catalog.find((p) => p.id === 'prod-refresco')!;

    let next = addProductToTable(initial, mesa3.id, refresco);
    next = updateOrderItemNote(next, mesa3.id, mesa3.orderItems[0]!.id, 'Sin pepino');
    const checkRes = requestCheck(next, mesa3.id);
    expect(checkRes.ok).toBe(true);

    ds.save(checkRes.data!);
    const reloaded = ds.load();
    const reloadedMesa3 = reloaded.tables.find((t) => t.number === 3)!;
    expect(reloadedMesa3.status).toBe('cuenta_solicitada');
    expect(calculateOrderTotalCents(reloadedMesa3)).toBe(37000);
    expect(reloadedMesa3.orderItems[0]!.note).toBe('Sin pepino');

    const resetState = ds.reset();
    const resetMesa3 = resetState.tables.find((t) => t.number === 3)!;
    expect(resetMesa3.status).toBe('ocupada');
    expect(calculateOrderTotalCents(resetMesa3)).toBe(33500);
  });

  it('crea mesas cuadradas o redondas en casillas vacías y evita duplicados en la misma sala', () => {
    const state = createInitialDemoState();
    const createdRes = createTableAtCell(state, {
      number: 21,
      areaId: 'salon',
      shape: 'round',
      size: 'grande',
      gridCol: 5,
      gridRow: 1,
    });

    expect(createdRes.ok).toBe(true);
    const created = createdRes.data!.created;
    expect(created.number).toBe(21);
    expect(created.shape).toBe('round');
    expect(created.capacity).toBe(6);

    const dupRes = createTableAtCell(createdRes.data!.state, {
      number: 21,
      areaId: 'salon',
      shape: 'square',
      size: 'chica',
      gridCol: 6,
      gridRow: 1,
    });
    expect(dupRes.ok).toBe(false);
    expect(dupRes.error).toMatch(/Ya existe la mesa 21/i);

    const editedRes = updateTableConfig(createdRes.data!.state, created.id, {
      number: 22,
      areaId: 'salon',
      shape: 'square',
      size: 'chica',
    });
    expect(editedRes.ok).toBe(true);
    const updated = editedRes.data!.tables.find((t) => t.id === created.id)!;
    expect(updated.number).toBe(22);
    expect(updated.shape).toBe('square');
    expect(updated.capacity).toBe(2);
  });

  it('crea nuevas salas y aplica descuentos, cupones y promociones en Mesa 3', () => {
    const state = createInitialDemoState();

    // 1. Crear nueva sala y mesa dentro de ella
    const areaRes = createArea(state, 'Salón VIP');
    expect(areaRes.ok).toBe(true);
    const vipArea = areaRes.data!.area;

    const dupArea = createArea(areaRes.data!.state, 'salón vip');
    expect(dupArea.ok).toBe(false);

    const newTableRes = createTableAtCell(areaRes.data!.state, {
      number: 30,
      areaId: vipArea.id,
      shape: 'round',
      size: 'grande',
      gridCol: 2,
      gridRow: 2,
    });
    expect(newTableRes.ok).toBe(true);

    // 2. Aplicar cupón fijo -$50 a Mesa 3 ($335 -> $285)
    const mesa3Id = 'mesa-3';
    const couponRes = applyBenefitToTable(newTableRes.data!.state, mesa3Id, {
      type: 'cupon',
      label: 'Cupón MAZATLAN50 (-$50)',
      code: 'MAZATLAN50',
      fixedCents: 5000,
    });
    expect(couponRes.ok).toBe(true);
    const mesa3AfterCoupon = couponRes.data!.tables.find((t) => t.id === mesa3Id)!;
    expect(calculateOrderTotalCents(mesa3AfterCoupon)).toBe(28500);

    // 3. Quitar beneficio regresa a $335.00
    const cleared = removeBenefitFromTable(couponRes.data!, mesa3Id);
    const mesa3Cleared = cleared.tables.find((t) => t.id === mesa3Id)!;
    expect(calculateOrderTotalCents(mesa3Cleared)).toBe(33500);
  });
});
