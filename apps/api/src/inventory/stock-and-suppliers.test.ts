import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type {
  AccountingSyncResult,
  CatalogProduct,
  PersistedOrder,
  SuppliersResponse,
} from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;

describe('Existencias por producto, fichas técnicas y proveedores', () => {
  let app: INestApplication;
  let store: TenantStoreService;
  let token: string;

  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  const send = (method: Method, path: string, body?: object) => {
    const req = request(app.getHttpServer())
      [method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`);
    return body ? req.send(body) : req;
  };
  const org = () => store.getRawDatabase().branches.find((b) => b.id === BRANCH_ID)!.organizationId;
  const createProduct = async (extra: Partial<CatalogProduct> = {}) =>
    (
      await send('post', '/catalog/products', {
        name: 'Agua mineral',
        basePriceCents: 3_500,
        costCents: 1_000,
        trackStock: true,
        sellWithoutStock: false,
        ...extra,
      }).expect(201)
    ).body.product as CatalogProduct;
  const order = (productId: string, quantity: number, sendRound = true) =>
    send('post', '/orders', {
      channel: 'mostrador',
      items: [{ productId, quantity }],
      sendRound,
    });
  const stockOf = (productId: string) =>
    store.getRawDatabase().ingredientsByBranch[BRANCH_ID]!.find((i) => i.productId === productId)!
      .onHandBaseQty;

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    store = app.get(TenantStoreService);
    token = (
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'ana@brisadelpuerto.mx' })
    ).body.token;
  });
  afterEach(async () => {
    await app.close();
  });

  it('descuenta al mandar a cocina, avisa cuando no alcanza y regresa al cancelar', async () => {
    const product = await createProduct();
    await send('put', `/inventory/product-stock/${product.id}`, { onHand: 5, min: 2 }).expect(200);
    expect(stockOf(product.id)).toBe(5);

    const first = (await order(product.id, 3).expect(201)).body.order as PersistedOrder;
    expect(stockOf(product.id)).toBe(2);
    const refused = await order(product.id, 3).expect(400);
    expect(refused.body.message).toContain('Solo alcanza para 2');

    // Un borrador no descuenta hasta enviarse
    const draft = (await order(product.id, 2, false).expect(201)).body.order as PersistedOrder;
    expect(stockOf(product.id)).toBe(2);
    const sent = (
      await send('post', `/orders/${draft.id}/rounds`, {
        expectedVersion: draft.version,
        sendRound: true,
      }).expect(201)
    ).body.order as PersistedOrder;
    expect(stockOf(product.id)).toBe(0);
    await send('post', `/orders/${draft.id}/rounds`, {
      expectedVersion: sent.version,
      items: [{ productId: product.id, quantity: 1 }],
      sendRound: true,
    }).expect(400);

    await send('post', `/orders/${first.id}/cancel`, {
      expectedVersion: first.version,
      reason: 'El cliente se fue',
    }).expect((res) => expect(res.status).toBeLessThan(300));
    expect(stockOf(product.id)).toBe(3);

    await send('patch', `/catalog/products/${product.id}`, { sellWithoutStock: true }).expect(200);
    await order(product.id, 4).expect(201);
    expect(stockOf(product.id)).toBe(-1);
  });

  it('cobrar un borrador también descuenta, una sola vez', async () => {
    const product = await createProduct();
    await send('put', `/inventory/product-stock/${product.id}`, { onHand: 5 }).expect(200);
    const registerId = (await send('get', '/cash')).body.registers[0].id;
    const cashSessionId = (
      await send('post', '/cash/sessions', { registerId, openingFloatCents: 0 }).expect(201)
    ).body.session.id;
    const draft = (await order(product.id, 2, false).expect(201)).body.order as PersistedOrder;
    const pay = (amountAppliedCents: number) =>
      send('post', `/orders/${draft.id}/payments`, {
        cashSessionId,
        payments: [
          { method: 'efectivo', amountAppliedCents, amountReceivedCents: amountAppliedCents },
        ],
      }).expect(201);
    await pay(3_500);
    expect(stockOf(product.id)).toBe(5);
    await pay(3_500);
    expect(stockOf(product.id)).toBe(3);
  });

  it('las piezas compradas desde el producto entran como compra y aparecen en Gastos', async () => {
    const product = await createProduct();
    const supplier = (
      await send('post', '/inventory/suppliers', { name: 'Refrescos del Puerto' }).expect(201)
    ).body.supplier;
    const purchase = {
      quantity: 10,
      unitCostCents: 2_000,
      supplierId: supplier.id,
      paymentMode: 'contado',
      idempotencyKey: 'pur-desde-producto',
    };
    const buy = (change: object = {}) =>
      send('put', `/inventory/product-stock/${product.id}`, {
        min: 3,
        purchase: { ...purchase, ...change },
      });
    await buy({ supplierId: '' }).expect(400);
    await buy({ unitCostCents: 0 }).expect(400);
    await buy({ quantity: 0 }).expect(400);
    const db = store.getRawDatabase();
    expect(db.ingredientsByBranch[BRANCH_ID]!.some((i) => i.productId === product.id)).toBe(false);

    await buy().expect(200);
    // Repetir el envío no compra dos veces
    await buy().expect(200);
    expect(stockOf(product.id)).toBe(10);
    const { rows } = (await send('get', '/expenses').expect(200)).body;
    const bought = rows.filter((r: { supplierId: string | null }) => r.supplierId === supplier.id);
    expect(bought).toHaveLength(1);
    expect(bought[0]).toMatchObject({ source: 'compra', amountCents: 20_000, status: 'pagado' });
    const saved = () => db.productsByOrg[org()]!.find((p) => p.id === product.id)!;
    expect(saved().costCents).toBe(2_000);
  });

  it('nombre y costo del producto y de su existencia van juntos', async () => {
    const product = await createProduct();
    await send('put', `/inventory/product-stock/${product.id}`, { onHand: 4 }).expect(200);
    const db = store.getRawDatabase();
    const piece = () =>
      db.ingredientsByBranch[BRANCH_ID]!.find((i) => i.productId === product.id)!;
    await send('patch', `/catalog/products/${product.id}`, {
      name: 'Agua mineral 600 ml',
      costCents: 1_200,
    }).expect(200);
    expect(piece()).toMatchObject({
      name: 'Agua mineral 600 ml',
      avgCostPerMajorUnitCents: 1_200,
    });

    const moves = () =>
      db.inventoryMovementsByBranch[BRANCH_ID]!.filter((m) => m.ingredientId === piece().id).length;
    const before = moves();
    const count = { ingredientId: piece().id, countedInput: 4, unit: 'pza' };
    await send('post', '/inventory/counts', { ...count, unitCostPerMajorCents: -1 }).expect(400);
    await send('post', '/inventory/counts', { ...count, unitCostPerMajorCents: 1_500 }).expect(201);
    expect(moves()).toBe(before);
    expect(db.productsByOrg[org()]!.find((p) => p.id === product.id)!.costCents).toBe(1_500);
  });

  it('se elimina del stock solo, o junto con el producto', async () => {
    const db = store.getRawDatabase();
    const pieces = (id: string) =>
      db.ingredientsByBranch[BRANCH_ID]!.filter((i) => i.productId === id);
    const recipes = (id: string) =>
      db.productRecipesByOrg[org()]!.filter((r) => r.productId === id);
    const product = await createProduct();
    const setStock = () =>
      send('put', `/inventory/product-stock/${product.id}`, { onHand: 1 }).expect(200);
    await setStock();
    await send('delete', `/inventory/ingredients/${pieces(product.id)[0]!.id}`).expect(200);
    expect(pieces(product.id)).toEqual([]);
    expect(recipes(product.id)).toEqual([]);
    expect(db.productsByOrg[org()]!.find((p) => p.id === product.id)!.trackStock).toBe(false);
    await order(product.id, 3).expect(201);

    await setStock();
    await send('delete', `/catalog/products/${product.id}`).expect(200);
    expect(pieces(product.id)).toEqual([]);
    expect(recipes(product.id)).toEqual([]);
  });

  it('un producto con receta descuenta sus insumos y no acepta piezas propias', async () => {
    await send('patch', '/catalog/products/prod-california', { trackStock: true }).expect(200);
    const db = store.getRawDatabase();
    const line = db.productRecipesByOrg[org()]!.find((r) => r.productId === 'prod-california')!
      .lines[0]!;
    const ingredient = db.ingredientsByBranch[BRANCH_ID]!.find((i) => i.id === line.refId)!;
    const before = ingredient.onHandBaseQty;
    await order('prod-california', 1).expect(201);
    expect(ingredient.onHandBaseQty).toBeLessThan(before);
    await send('put', '/inventory/product-stock/prod-california', { onHand: 5 }).expect(409);
  });

  it('respeta venta por separado y visibilidad en línea', async () => {
    const slug = store.getRawDatabase().storefrontByBranch[BRANCH_ID]!.slug;
    const onlineProduct = async (id: string) =>
      (
        await request(app.getHttpServer()).get(`/api/v1/public/storefront/${slug}`).expect(200)
      ).body.products.find((p: CatalogProduct) => p.id === id) as CatalogProduct | undefined;

    const category = (
      await send('post', '/catalog/categories', { name: 'Solo salón' }).expect(201)
    ).body.category;
    const product = await createProduct({ categoryId: category.id, trackStock: false });
    expect(await onlineProduct(product.id)).toMatchObject({ costCents: null });

    await send('patch', `/catalog/categories/${category.id}`, { onlineVisible: false }).expect(200);
    expect(await onlineProduct(product.id)).toBeUndefined();
    await send('patch', `/catalog/products/${product.id}`, { onlineVisibility: 'visible' });
    expect(await onlineProduct(product.id)).toBeDefined();
    await send('patch', `/catalog/products/${product.id}`, { allowSellAlone: false }).expect(200);
    expect(await onlineProduct(product.id)).toBeUndefined();
    await order(product.id, 1).expect(400);

    await send('delete', `/catalog/categories/${category.id}`).expect(409);
    await send('delete', `/catalog/products/${product.id}`).expect(200);
    await send('delete', `/catalog/categories/${category.id}`).expect(200);
  });

  it('da de alta un área de impresión y manda ahí la comanda', async () => {
    const { prepArea } = (
      await send('post', '/catalog/prep-areas', { name: 'Bebidas', kind: 'barra' }).expect(201)
    ).body;
    await send('post', '/catalog/prep-areas', { name: 'bebidas' }).expect(400);
    const product = await createProduct({ prepAreaId: prepArea.id, trackStock: false });
    const created = (await order(product.id, 1).expect(201)).body;
    expect(created.createdTickets[0].stationName).toBe('Bebidas');
  });

  it('la ficha técnica se conserva al cambiar la receta', async () => {
    const product = await createProduct({ trackStock: false });
    const ingredient = store.getRawDatabase().ingredientsByBranch[BRANCH_ID]![0]!;
    const lines = [{ kind: 'ingredient', refId: ingredient.id, quantityBase: 100 }];
    await send('put', `/inventory/recipes/${product.id}`, {
      requiresPreparation: true,
      lines: [],
      sheet: { prepMinutes: 10, cookMinutes: 5, steps: ['Picar', ' ', 'Servir'], columns: [5, 1] },
    }).expect(200);
    const saved = store.getRawDatabase().productsByOrg[org()]!.find((p) => p.id === product.id)!;
    expect(saved.costCents).toBe(1_000);
    expect(saved.prepTimeMinutes).toBe(15);

    const { recipe } = (
      await send('put', `/inventory/recipes/${product.id}`, {
        requiresPreparation: true,
        lines,
      }).expect(200)
    ).body;
    expect(recipe.sheet).toMatchObject({ steps: ['Picar', 'Servir'], columns: [1, 5] });
    expect(recipe.lines).toEqual(lines);
  });

  it('la cuenta del proveedor suma compras, pagos parciales y cuadra con contabilidad', async () => {
    for (const plan of store.getRawDatabase().saasPlans) {
      plan.modules = [
        ...new Set([...plan.modules, 'contabilidad.asistida', 'contabilidad.integral']),
      ] as typeof plan.modules;
    }
    const supplier = (
      await send('post', '/inventory/suppliers', {
        name: 'Bebidas del Pacífico',
        address: 'Av. del Mar 100',
      }).expect(201)
    ).body.supplier;
    const account = (
      await send('post', '/finance/accounts', {
        name: 'Banco proveedores',
        bankName: 'BBVA',
        openingBalanceCents: 500_000,
      }).expect(201)
    ).body.account;
    const ingredient = store.getRawDatabase().ingredientsByBranch[BRANCH_ID]!.find(
      (i) => i.baseUnit === 'pza',
    )!;
    const buy = async (type: string, quantityInput: number) =>
      (
        await send('post', '/inventory/purchases', {
          type,
          supplierId: supplier.id,
          invoiceRef: 'F-1',
          paymentMode: 'credito',
          items: [
            { ingredientId: ingredient.id, quantityInput, unit: 'pza', unitCostPerMajorCents: 1_000 },
          ],
        }).expect(201)
      ).body.purchase;
    const state = async () => {
      const body = (await send('get', '/suppliers').expect(200)).body as SuppliersResponse;
      return {
        account: body.suppliers.find((s) => s.id === supplier.id)!,
        entries: body.entries.filter((e) => e.supplierId === supplier.id),
      };
    };
    const matches = async () => {
      const result = (await send('post', '/finance/accounting-sync').expect(200))
        .body as AccountingSyncResult;
      expect(result.rows.filter((r) => r.differenceCents + r.manualCents !== 0)).toEqual([]);
    };

    const purchase = await buy('compra', 10);
    await send('post', `/suppliers/${supplier.id}/charges`, {
      description: 'Saldo anterior',
      amountCents: 5_000,
    }).expect(201);
    expect((await state()).account).toMatchObject({
      address: 'Av. del Mar 100',
      balanceCents: 15_000,
      payableCents: 15_000,
    });

    const pay = (amountCents: number) =>
      send('post', `/suppliers/${supplier.id}/payments`, {
        amountCents,
        bankAccountId: account.id,
      });
    await pay(15_001).expect(400);
    await pay(12_000).expect(201);
    let current = await state();
    expect(current.account.balanceCents).toBe(3_000);
    expect(current.entries[0]!.balanceCents).toBe(3_000);
    await matches();

    await buy('devolucion', 2);
    current = await state();
    expect(current.account).toMatchObject({ balanceCents: 1_000, payableCents: 1_000 });
    await matches();

    // Deshacer el pago regresa el dinero y la deuda
    for (const entry of current.entries.filter((e) => e.kind === 'pago' && e.removable)) {
      await send('delete', `/suppliers/entries/${entry.id}`).expect(200);
    }
    expect((await state()).account.balanceCents).toBe(13_000);
    const balance = () =>
      store.getRawDatabase().bankAccountsByOrg[org()]!.find((a) => a.id === account.id)!
        .balanceCents;
    expect(balance()).toBe(500_000);

    // Eliminar una compra ya pagada también quita su pago del banco
    await pay(13_000).expect(201);
    await send('delete', `/inventory/purchases/${purchase.id}`).expect(200);
    await matches();
    expect(balance()).toBeGreaterThan(490_000);

    await send('delete', `/inventory/suppliers/${supplier.id}`).expect(409);
    await send('patch', `/inventory/suppliers/${supplier.id}`, { active: false }).expect(200);
    expect((await state()).account.active).toBe(false);
  });
});
