import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { AccountingSyncResult, DataResetState, StockCountRecord } from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { BackupsService } from './backups.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;
const RESET = '/api/v1/organization/data-reset';

describe('Conteos, control de inventario y borrado de datos', () => {
  let app: INestApplication;
  let owner: string;
  let waiter: string;

  type Method = 'get' | 'post' | 'patch' | 'delete';
  const call = (method: Method, path: string, body?: object, token = owner) => {
    const req = request(app.getHttpServer())[method](path).set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const send = (method: Method, path: string, body?: object, token = owner) =>
    call(method, `${BRANCH}${path}`, body, token);
  const login = async (email: string) =>
    (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email })).body
      .token as string;
  const db = () => app.get(TenantStoreService).getRawDatabase();
  const org = () => db().branches.find((b) => b.id === BRANCH_ID)!.organizationId;
  const items = () => db().ingredientsByBranch[BRANCH_ID]!;
  const reset = (kind: string, confirm = 'BORRAR', token = owner) =>
    call('post', `${RESET}/${kind}`, { confirm }, token);
  const start = async (ids: string[]) =>
    (await send('post', '/inventory/stock-counts', { ingredientIds: ids }).expect(201)).body
      .count as StockCountRecord;
  const sell = async () => {
    const registerId = (await send('get', '/cash').expect(200)).body.registers[0].id;
    const cashSessionId = (
      await send('post', '/cash/sessions', { registerId, openingFloatCents: 0 }).expect(201)
    ).body.session.id;
    const order = (
      await send('post', '/orders', {
        channel: 'mostrador',
        items: [{ productId: 'prod-refresco', quantity: 1 }],
        sendRound: true,
      }).expect(201)
    ).body.order;
    await send('post', `/orders/${order.id}/payments`, {
      cashSessionId,
      payments: [{ method: 'efectivo', amountAppliedCents: order.totalCents ?? 3500 }],
    }).expect(201);
    return order;
  };

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    owner = await login('ana@brisadelpuerto.mx');
    waiter = await login('carlos@brisadelpuerto.mx');
  });
  afterEach(async () => {
    await app.close();
  });

  it('el conteo corrige existencias al terminar y al borrarlo las regresa', async () => {
    const [a, b, c] = items();
    const before = [a!.onHandBaseQty, b!.onHandBaseQty, c!.onHandBaseQty];
    const count = await start([a!.id, b!.id, c!.id]);
    await send('post', '/inventory/stock-counts', { ingredientIds: [a!.id] }).expect(409);
    await send('patch', `/inventory/stock-counts/${count.id}`, {
      lines: [{ ingredientId: a!.id, counted: -1 }],
    }).expect(400);
    const major = a!.baseUnit === 'pza' ? 1 : 1000;
    await send('patch', `/inventory/stock-counts/${count.id}`, {
      lines: [
        { ingredientId: a!.id, counted: 2 },
        { ingredientId: b!.id, counted: 1, update: false },
      ],
    }).expect(200);
    expect(a!.onHandBaseQty).toBe(before[0]);

    // Lo que sale mientras se cuenta también se respeta
    a!.onHandBaseQty -= 1;
    await send('post', `/inventory/stock-counts/${count.id}/finish`).expect(200);
    expect(a!.onHandBaseQty).toBeCloseTo(2 * major - 1);
    expect(b!.onHandBaseQty).toBe(before[1]);
    expect(c!.onHandBaseQty).toBe(before[2]);
    await send('patch', `/inventory/stock-counts/${count.id}`, { lines: [] }).expect(409);

    await send('delete', `/inventory/stock-counts/${count.id}`).expect(200);
    expect(a!.onHandBaseQty).toBeCloseTo(before[0]! - 1);
    expect((await send('get', '/inventory/stock-counts')).body.counts).toEqual([]);
  });

  it('solo dueño o gerente cuentan, y cada sucursal ve lo suyo', async () => {
    await send('get', '/inventory/stock-counts', undefined, waiter).expect(403);
    await send('post', '/inventory/stock-counts', { ingredientIds: ['no-existe'] }).expect(400);
    const other = db().branches.find((b) => b.organizationId !== org())!;
    await call('get', `/api/v1/branches/${other.id}/inventory/stock-counts`).expect(403);
  });

  it('un ingrediente sin control no se descuenta ni avisa, y conserva su clave al editarlo', async () => {
    const recipe = db().productRecipesByOrg[org()]!.find((r) => r.productId === 'prod-california')!;
    const item = items().find((i) => i.id === recipe.lines[0]!.refId)!;
    const input = {
      name: item.name,
      category: item.category,
      unit: item.baseUnit,
      quantityInput: 0,
      minStockInput: 0,
      wastePercent: 0,
      avgCostPerMajorUnitCents: 500,
      trackStock: false,
    };
    const { sku, onHandBaseQty } = item;
    await send('post', '/inventory/ingredients', { id: item.id, ...input }).expect((r) =>
      expect(r.status).toBeLessThan(300),
    );
    const saved = () => items().find((i) => i.id === item.id)!;
    expect(saved()).toMatchObject({ sku, trackStock: false });
    await send('post', '/orders', {
      channel: 'mostrador',
      items: [{ productId: 'prod-california', quantity: 1 }],
      sendRound: true,
    }).expect(201);
    expect(saved().onHandBaseQty).toBe(onHandBaseQty);
    await send('post', '/inventory/stock-counts', { ingredientIds: [item.id] }).expect(400);

    await send('post', '/inventory/ingredients', { ...input }).expect(409);
    await send('post', '/inventory/ingredients', {
      id: item.id,
      ...input,
      unit: item.baseUnit === 'pza' ? 'g' : 'pza',
    }).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
    await send('delete', `/inventory/ingredients/${item.id}`).expect((r) =>
      expect(r.status).toBeGreaterThanOrEqual(400),
    );
    expect(saved()).toBeDefined();
  });

  it('solo el dueño borra y tiene que escribir la palabra', async () => {
    await call('get', RESET, undefined, waiter).expect(403);
    await reset('ventas', 'BORRAR', waiter).expect(403);
    await reset('ventas', 'si').expect(400);
    await reset('todo').expect(400);
    expect(db().ordersByBranch[BRANCH_ID]!.length).toBeGreaterThan(0);
  });

  it('borrar ventas deja caja, bancos y contabilidad en cero sin tocar a otra empresa', async () => {
    for (const plan of db().saasPlans) {
      plan.modules = [
        ...new Set([...plan.modules, 'contabilidad.asistida', 'contabilidad.integral']),
      ] as typeof plan.modules;
    }
    await sell();
    await send('post', '/finance/accounting-sync').expect(200);
    const stock = items().map((i) => i.onHandBaseQty);
    const others = db()
      .branches.filter((b) => b.organizationId !== org())
      .map((b) => b.id);
    const foreign = () =>
      JSON.stringify([
        others.map((id) => [db().ordersByBranch[id], db().paymentsByBranch[id], db().floorsByBranch[id]]),
        Object.entries(db().customersByOrg).filter(([id]) => id !== org()),
        Object.entries(db().bankAccountsByOrg).filter(([id]) => id !== org()),
      ]);
    const foreignBefore = foreign();

    const { body } = await reset('ventas').expect(200);
    const state = body as DataResetState;
    expect(state.options.ventas.counts.every((c) => c.count === 0)).toBe(true);
    expect(state.options.productos.blocked).toBeNull();
    expect(items().map((i) => i.onHandBaseQty)).toEqual(stock);
    expect(foreign()).toBe(foreignBefore);
    expect(db().floorsByBranch[BRANCH_ID]!.tables.some((t) => t.status === 'ocupada')).toBe(false);

    const sync = (await send('post', '/finance/accounting-sync').expect(200))
      .body as AccountingSyncResult;
    expect(
      sync.rows.filter((r) => r.differenceCents !== 0 && r.differenceCents + r.manualCents !== 0),
    ).toEqual([]);
    expect(sync.reversed).toBe(0);

    // Se puede volver a vender desde el primer folio
    await sell();
    const audit = db().auditLogs;
    expect(JSON.stringify(audit)).toContain('data_reset.ventas');
  });

  it('productos y clientes se borran solo cuando ya no hay algo que dependa de ellos', async () => {
    expect((await reset('productos').expect(409)).body.message).toContain('Ventas');
    await reset('ventas').expect(200);
    await reset('productos').expect(200);
    expect(db().productsByOrg[org()]).toEqual([]);
    expect(items()).toEqual([]);
    expect((await send('get', '/catalog').expect(200)).body.products).toEqual([]);

    const customer = db().customersByOrg[org()]![0]!;
    customer.creditBalanceCents = 100;
    await reset('clientes').expect(409);
    customer.creditBalanceCents = 0;
    await reset('clientes').expect(200);
    expect(db().customersByOrg[org()]).toEqual([]);
    expect((await send('get', '/crm').expect(200)).body.customers).toEqual([]);
  });

  it('un mes contable cerrado protege las ventas', async () => {
    (db().accountingPeriodsByOrg ??= {})[org()] = [
      { id: 'p1', label: 'Enero 2026', status: 'cerrado' } as never,
    ];
    expect((await reset('ventas').expect(409)).body.message).toContain('Enero 2026');
  });

  it('guarda una copia antes de borrar y, si no puede, no borra nada', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'borrado-'));
    const orders = db().ordersByBranch[BRANCH_ID]!.length;
    try {
      Object.assign(app.get(BackupsService), { dir: path.join(root, 'archivo') });
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('VITEST', '');
      fs.writeFileSync(path.join(root, 'archivo'), 'no es una carpeta');
      await reset('ventas').expect(503);
      expect(db().ordersByBranch[BRANCH_ID]).toHaveLength(orders);

      fs.rmSync(path.join(root, 'archivo'));
      await reset('ventas').expect(200);
      const dir = path.join(root, 'archivo', 'antes-de-borrar');
      const [file] = fs.readdirSync(dir);
      const copy = JSON.parse(gunzipSync(fs.readFileSync(path.join(dir, file!))).toString('utf8'));
      expect(copy.ordersByBranch[BRANCH_ID]).toHaveLength(orders);
      expect(db().ordersByBranch[BRANCH_ID]).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
