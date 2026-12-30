import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  calculateDiscountCents,
  unitCostCents,
  type CatalogCategory,
  type CatalogProduct,
} from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from './tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;

describe('Combos y subcategorías', () => {
  let app: INestApplication;
  let token: string;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const org = () => db().branches.find((b) => b.id === BRANCH_ID)!.organizationId;
  const send = (method: 'post' | 'put' | 'patch' | 'delete', path: string, body: object = {}) =>
    request(app.getHttpServer())
      [method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const product = async (extra: Partial<CatalogProduct>) =>
    (
      await send('post', '/catalog/products', {
        name: 'Agua',
        basePriceCents: 3_000,
        costCents: 1_000,
        costMode: 'manual',
        ...extra,
      }).expect(201)
    ).body.product as CatalogProduct;
  const category = async (name: string, ...subs: string[]) =>
    (
      await send('post', '/catalog/categories', {
        name,
        subcategories: subs.map((s) => ({ name: s })),
      }).expect(201)
    ).body.category as CatalogCategory;
  const saved = (id: string) => db().productsByOrg[org()]!.find((p) => p.id === id)!;

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    token = (
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'ana@brisadelpuerto.mx' })
    ).body.token;
  });
  afterEach(async () => {
    await app.close();
  });

  it('el combo cuesta lo que cuestan sus productos y descuenta sus existencias', async () => {
    const stocked = { trackStock: true, sellWithoutStock: false };
    const agua = await product({ name: 'Agua fría', ...stocked });
    const rollo = await product({ name: 'Rollo especial', costCents: 4_500 });
    const combo = await product({
      name: 'Combo playa',
      basePriceCents: 12_000,
      costCents: null,
      isCombo: true,
      comboLines: [
        { productId: agua.id, quantity: 2 },
        { productId: rollo.id, quantity: 1 },
      ],
    });
    expect(combo.comboItems).toEqual(['2× Agua fría', '1× Rollo especial']);
    expect(unitCostCents(combo, db().productsByOrg[org()]!, [])).toBe(6_500);

    const stock = () => db().ingredientsByBranch[BRANCH_ID]!.find((i) => i.productId === agua.id)!;
    const order = () =>
      send('post', '/orders', {
        channel: 'mostrador',
        items: [{ productId: combo.id, quantity: 1 }],
        sendRound: true,
      });
    await send('put', `/inventory/product-stock/${agua.id}`, { onHand: 1 }).expect(200);
    await order().expect(400);
    await send('put', `/inventory/product-stock/${agua.id}`, { onHand: 3 }).expect(200);
    await order().expect(201);
    expect(stock().onHandBaseQty).toBe(1);
    expect(db().kdsTicketsByBranch[BRANCH_ID]!.flatMap((t) => t.items)).toContainEqual(
      expect.objectContaining({ name: 'Agua fría', quantity: 2, combo: 'Combo playa' }),
    );

    await send('delete', `/catalog/products/${agua.id}`).expect(404);
    await send('patch', `/catalog/products/${agua.id}`, { name: 'Agua mineral' }).expect(200);
    expect(saved(combo.id).comboItems[0]).toBe('2× Agua mineral');
    await send('post', '/catalog/products', {
      name: 'Combo de combos',
      basePriceCents: 1_000,
      isCombo: true,
      comboLines: [{ productId: combo.id, quantity: 1 }],
    }).expect(400);
  });

  it('cada producto del combo sale en su barra con el nombre del combo', async () => {
    const area = async (name: string, kind: string) =>
      (await send('post', '/catalog/prep-areas', { name, kind }).expect(201)).body.prepArea.id as string;
    const te = await product({ name: 'Té verde', prepAreaId: await area('Barra de tés', 'barra') });
    const ramen = await product({ name: 'Ramen black', prepAreaId: await area('Barra de ramen', 'cocina') });
    const combo = await product({
      name: 'Combo 1',
      basePriceCents: 20_000,
      isCombo: true,
      comboLines: [
        { productId: ramen.id, quantity: 1 },
        { productId: te.id, quantity: 2 },
      ],
    });
    const line = { productId: combo.id, quantity: 1 };
    const { order } = (
      await send('post', '/orders', {
        channel: 'mostrador',
        items: [{ ...line, note: 'Sin cebolla' }, line],
        sendRound: true,
      }).expect(201)
    ).body;
    const tickets = () => db().kdsTicketsByBranch[BRANCH_ID]!.filter((t) => t.orderId === order.id);
    const at = (station: string) => tickets().find((t) => t.stationName === station)!;
    expect(tickets()).toHaveLength(2);
    expect(at('Barra de tés').items).toMatchObject([
      { name: 'Té verde', quantity: 2, combo: 'Combo 1 #1', note: 'Sin cebolla' },
      { name: 'Té verde', quantity: 2, combo: 'Combo 1 #2', note: '' },
    ]);
    expect(order.items[0].prepAreaName).toBe('Barra de ramen + Barra de tés');

    const advance = async (station: string) => {
      for (const status of ['en_preparacion', 'listo']) {
        await send('patch', `/kitchen-tickets/${at(station).id}`, {
          status,
          expectedVersion: at(station).version,
        }).expect(200);
      }
      return db().notificationsByBranch[BRANCH_ID]![0]!.message;
    };
    expect(await advance('Barra de tés')).toContain('Combo 1 #1: falta Barra de ramen.');
    expect(await advance('Barra de ramen')).toContain('Combo 1 #2 completo: recoge en');

    await send('post', `/orders/${order.id}/cancel-line`, {
      lineItemId: order.items[0].id,
      reason: 'El cliente cambió de idea',
      expectedVersion: db().ordersByBranch[BRANCH_ID]!.find((o) => o.id === order.id)!.version,
    }).expect(201);
    expect(tickets().flatMap((t) => t.items.map((i) => i.canceled))).toEqual([true, false, true, false]);
  });

  it('las subcategorías se renombran en sus productos y promociones', async () => {
    const sushis = await category('Sushis', 'Horneados', 'Empanizados');
    const rollo = await product({
      name: 'Rollo horneado',
      categoryId: sushis.id,
      subcategory: 'Horneados',
    });
    const promotions = (db().floorsByBranch[BRANCH_ID]!.promotions ??= []);
    promotions.push({
      ...promotions[0]!,
      id: 'promo-horno',
      label: 'Martes de horno',
      applicableSubcategories: ['Horneados'],
    });
    const edit = (subcategories: object[]) =>
      send('patch', `/catalog/categories/${sushis.id}`, { subcategories });

    const refused = await edit([{ name: 'Empanizados', was: 'Empanizados' }]).expect(400);
    expect(refused.body.message).toContain('Martes de horno');
    await edit([
      { name: 'Al horno', was: 'Horneados' },
      { name: 'Empanizados', was: 'Empanizados' },
      { name: 'Naturales' },
    ]).expect(200);
    expect(saved(rollo.id).subcategory).toBe('Al horno');
    expect(promotions.at(-1)!.applicableSubcategories).toEqual(['Al horno']);

    await edit([{ name: 'Naturales' }, { name: 'naturales' }]).expect(400);
    await send('post', '/catalog/categories', {
      name: 'Postres',
      subcategories: [{ name: 'Naturales' }],
    }).expect(400);
  });

  it('un descuento fijo por subcategoría no rebasa lo que cuestan esos productos', () => {
    const item = (subcategory: string, unitPriceCents: number) =>
      ({ quantity: 1, unitPriceCents, subcategory }) as never;
    expect(
      calculateDiscountCents({
        orderItems: [item('Horneados', 5_000), item('Naturales', 20_000)],
        discountCents: 0,
        appliedBenefit: {
          type: 'promocion',
          label: 'x',
          fixedCents: 8_000,
          applicableSubcategories: ['horneados'],
        } as never,
      }),
    ).toBe(5_000);
  });
});
