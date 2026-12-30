import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  calculatePersistedOrderTotalCents,
  type CatalogProduct,
  type DemoPromotion,
} from '@mesa-norte/contracts';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const BRANCH = `/api/v1/branches/${BRANCH_ID}`;

describe('Promociones por categoría y con producto de regalo', () => {
  let app: INestApplication;
  let token: string;
  let cashier: string;
  let cash: string;
  let ramen: CatalogProduct;
  let sushi: CatalogProduct;
  let agua: CatalogProduct;

  const db = () => app.get(TenantStoreService).getRawDatabase();
  const send = (method: 'post' | 'put' | 'patch' | 'delete' | 'get', path: string, body: object = {}) =>
    request(app.getHttpServer())
      [method](`${BRANCH}${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const product = async (extra: Partial<CatalogProduct>) =>
    (
      await send('post', '/catalog/products', {
        costMode: 'manual',
        onlineVisibility: 'visible',
        ...extra,
      }).expect(201)
    ).body.product as CatalogProduct;
  const promo = (extra: Partial<DemoPromotion>): DemoPromotion => ({
    id: 'p1',
    label: 'Martes de ramen',
    description: '',
    autoApply: true,
    onlineStore: true,
    ...extra,
  });
  const save = (...promotions: DemoPromotion[]) => send('put', '/benefits', { promotions });
  const order = async (...items: Array<[CatalogProduct, number]>) =>
    (
      await send('post', '/orders', {
        channel: 'mostrador',
        items: items.map(([p, quantity]) => ({ productId: p.id, quantity })),
        sendRound: true,
      }).expect(201)
    ).body.order;
  const pay = (id: string, amountAppliedCents: number, discountCents: number) =>
    request(app.getHttpServer())
      .post(`${BRANCH}/orders/${id}/payments`)
      .set('Authorization', `Bearer ${cashier}`)
      .send({
        cashSessionId: cash,
        payments: [{ method: 'efectivo', amountAppliedCents, tipCents: 0 }],
        discountCents,
      });
  const quote = async (...items: Array<[CatalogProduct, number]>) =>
    (
      await request(app.getHttpServer())
        .post(`/api/v1/public/storefront/${db().storefrontByBranch[BRANCH_ID]!.slug}/quote`)
        .send({
          fulfillment: 'recoleccion',
          items: items.map(([p, quantity]) => ({ productId: p.id, quantity, selectedOptionIds: [] })),
        })
        .expect(201)
    ).body.quote;

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    const login = async (email: string) =>
      (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email })).body.token;
    token = await login('ana@brisadelpuerto.mx');
    cashier = await login('carlos@brisadelpuerto.mx');
    db().memberships.find((m) => m.userId === 'user-carlos')!.role = 'cashier';
    const category = (
      await send('post', '/catalog/categories', {
        name: 'Fideos',
        subcategories: [{ name: 'Picantes' }],
      }).expect(201)
    ).body.category;
    ramen = await product({
      name: 'Ramen negro',
      basePriceCents: 18_000,
      costCents: 6_000,
      categoryId: category.id,
      subcategory: 'Picantes',
    });
    sushi = await product({
      name: 'Medio rollo mixto',
      basePriceCents: 9_000,
      costCents: 3_000,
      trackStock: true,
      sellWithoutStock: false,
    });
    agua = await product({ name: 'Agua de pepino', basePriceCents: 4_000 });
    await send('put', `/inventory/product-stock/${sushi.id}`, { onHand: 5 }).expect(200);
    cash = (
      await send('post', '/cash/sessions', {
        registerId: 'reg-brisa-centro-1',
        openingFloatCents: 0,
      }).expect(201)
    ).body.session.id;
  });
  afterEach(async () => {
    await app.close();
  });

  it('un porcentaje por categoría o subcategoría solo descuenta de sus productos', async () => {
    await save(promo({ percent: 50, applicableCategories: [ramen.categoryId] })).expect(200);
    expect(await quote([ramen, 1], [agua, 1])).toMatchObject({ discountCents: 9_000 });
    await save(promo({ percent: 50, applicableSubcategories: ['Picantes'] })).expect(200);
    expect(await quote([ramen, 1], [agua, 1])).toMatchObject({ discountCents: 9_000 });
    await save(promo({ percent: 50, applicableProductIds: [agua.id] })).expect(200);
    expect(await quote([ramen, 1], [agua, 1])).toMatchObject({ discountCents: 2_000 });
  });

  it('el regalo sale gratis en caja, descuenta su existencia y no pide gerente', async () => {
    await save(
      promo({ gift: { productId: sushi.id, buyQty: 1 }, applicableCategories: [ramen.categoryId] }),
    ).expect(200);
    const sale = await order([ramen, 1], [sushi, 1]);
    const stock = db().ingredientsByBranch[BRANCH_ID]!.find((i) => i.productId === sushi.id)!;
    expect(stock.onHandBaseQty).toBe(4);
    await pay(sale.id, 17_900, 9_100).expect(403);
    await pay(sale.id, 18_000, 9_000).expect(201);
    const saved = db().ordersByBranch[BRANCH_ID]!.find((o) => o.id === sale.id)!;
    expect(calculatePersistedOrderTotalCents(saved)).toBe(18_000);
  });

  it('en la tienda avisa del regalo pendiente, lo descuenta y cobra las piezas de más', async () => {
    await save(
      promo({ gift: { productId: sushi.id, buyQty: 1 }, applicableProductIds: [ramen.id] }),
    ).expect(200);
    expect(await quote([ramen, 1])).toMatchObject({
      discountCents: 0,
      pendingGift: { productId: sushi.id, name: 'Medio rollo mixto', quantity: 1 },
    });
    expect(await quote([ramen, 1], [sushi, 2])).toMatchObject({
      discountCents: 9_000,
      pendingGift: null,
    });
    expect(await quote([agua, 1], [sushi, 1])).toMatchObject({ discountCents: 0, pendingGift: null });
  });

  it('el regalo puede ser cualquiera de una categoría o subcategoría', async () => {
    const drinks = (
      await send('post', '/catalog/categories', {
        name: 'Refrescantes',
        subcategories: [{ name: 'Aguas' }],
      }).expect(201)
    ).body.category;
    const drink = (name: string, basePriceCents: number, subcategory?: string) =>
      product({ name, basePriceCents, categoryId: drinks.id, subcategory });
    const soda = await drink('Refresco', 5_000);
    const jamaica = await drink('Jamaica', 3_000, 'Aguas');
    const gift = (extra: object) =>
      promo({ gift: { productId: '', buyQty: 1, ...extra }, applicableCategories: [ramen.categoryId] });

    await save(gift({ categories: [drinks.id] })).expect(200);
    const pending = (await quote([ramen, 1])).pendingGift;
    expect(pending).toMatchObject({ name: 'un producto de Refrescantes', quantity: 1 });
    expect(pending.categories).toEqual([drinks.id]);
    // Con dos bebidas y un ramen sale gratis la más barata
    expect(await quote([ramen, 1], [soda, 1], [jamaica, 1])).toMatchObject({
      discountCents: 3_000,
      pendingGift: null,
    });
    expect(await quote([ramen, 2], [soda, 1], [jamaica, 1])).toMatchObject({ discountCents: 8_000 });
    expect(await quote([ramen, 1], [sushi, 1])).toMatchObject({ discountCents: 0 });
    const sale = await order([ramen, 1], [soda, 1]);
    await pay(sale.id, 18_000, 5_000).expect(201);
    const refused = await send('delete', `/catalog/categories/${drinks.id}`);
    expect(refused.status).toBeGreaterThanOrEqual(400);

    await save(gift({ subcategories: ['Aguas'] })).expect(200);
    expect(await quote([ramen, 1], [soda, 1])).toMatchObject({
      discountCents: 0,
      pendingGift: { name: 'un producto de Aguas' },
    });
    // Compra uno y llévate otro de la misma categoría
    await save(gift({ categories: [ramen.categoryId] })).expect(200);
    expect(await quote([ramen, 1])).toMatchObject({ discountCents: 0, pendingGift: { quantity: 1 } });
    expect(await quote([ramen, 2])).toMatchObject({ discountCents: 18_000, pendingGift: null });
    await save(gift({ categories: ['no-existe'] })).expect(400);
  });

  it('en la mesa la promoción conserva a qué productos aplica', async () => {
    const benefit = promo({
      gift: { productId: sushi.id, buyQty: 1 },
      applicableCategories: [ramen.categoryId],
    });
    await save(benefit).expect(200);
    const { floor } = (await send('get', '/floor').expect(200)).body;
    const free = floor.tables.find((t: { status: string }) => t.status === 'libre');
    const line = (p: CatalogProduct) => ({
      id: `item-${p.id}`,
      productId: p.id,
      name: p.name,
      unitPriceCents: p.basePriceCents,
      quantity: 1,
      note: '',
      isDraft: true,
    });
    Object.assign(free, {
      status: 'ocupada',
      guests: 2,
      orderItems: [line(ramen), line(sushi), line(agua)],
      appliedBenefit: { type: 'promocion', ...benefit },
    });
    await send('put', '/floor', { floor }).expect(200);
    const saved = db().ordersByBranch[BRANCH_ID]!.find(
      (o) => o.tableId === free.id && o.paymentStatus === 'pendiente',
    )!;
    expect(calculatePersistedOrderTotalCents(saved)).toBe(22_000);
  });

  it('no deja borrar lo que usa una promoción ni guardar una sin productos', async () => {
    await save(
      promo({ gift: { productId: sushi.id, buyQty: 1 }, applicableCategories: [ramen.categoryId] }),
    ).expect(200);
    const refused = await send('delete', `/catalog/products/${sushi.id}`);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.body.message).toContain('Martes de ramen');
    await save(promo({ percent: 10, applicableProductIds: ['no-existe'] })).expect(400);
    await save(promo({ gift: { productId: 'no-existe', buyQty: 1 } })).expect(400);
    await save(promo({ gift: { productId: sushi.id, buyQty: 0 } })).expect(400);
  });
});
