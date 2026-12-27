import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  storeOpenState,
  type RestaurantCard,
  type StoreListingSettings,
  type StoreWeekHours,
} from '@mesa-norte/contracts';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH = 'branch-brisa-centro';
const ALWAYS: StoreWeekHours = Array.from({ length: 7 }, () => ({ open: '00:00', close: '00:00' }));
const zone = {
  id: '',
  name: 'Centro',
  zipCodes: ['82000'],
  minOrderCents: 10000,
  deliveryFeeCents: 3000,
  etaMinutes: 30,
};
const settings = (extra: Partial<StoreListingSettings> = {}): StoreListingSettings => ({
  listed: true,
  cuisine: 'Mariscos',
  paused: false,
  hours: ALWAYS,
  pickupEnabled: true,
  deliveryZones: [zone],
  ...extra,
});

describe('App de restaurantes de Restia', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  const db = () => app.get(TenantStoreService).getRawDatabase();
  const save = (body: unknown, branch = BRANCH, token = owner) =>
    api
      .put(`/api/v1/branches/${branch}/store-listing`)
      .set('Authorization', `Bearer ${token}`)
      .send(body as object);
  const search = async (query = ''): Promise<RestaurantCard[]> =>
    (await api.get(`/api/v1/public/restaurants${query}`).expect(200)).body.restaurants;
  const checkout = (extra: object = {}) =>
    api.post('/api/v1/public/storefront/brisa-del-puerto/checkout').send({
      fulfillment: 'recoleccion',
      customerName: 'Camila',
      customerPhone: '6695550199',
      items: [{ productId: 'prod-california', quantity: 1 }],
      ...extra,
    });

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = (await api.post('/api/v1/auth/login').send({ email: 'ana@brisadelpuerto.mx' })).body.token;
  });
  afterEach(() => app.close());

  it('cada restaurante decide si aparece y solo publica datos de su tienda', async () => {
    expect(await search()).toEqual([]);
    await save(settings()).expect(200);
    const [card, ...rest] = await search();
    expect(rest).toEqual([]);
    expect(card).toMatchObject({ slug: 'brisa-del-puerto', cuisine: 'Mariscos', delivers: true });
    expect(card).not.toHaveProperty('organizationId');
    await save(settings({ listed: false })).expect(200);
    expect(await search()).toEqual([]);
  });

  it('busca por platillo sin acentos y muestra el envío del código postal', async () => {
    await save(settings()).expect(200);
    expect((await search('?q=CALIFÓRNIA&cp=82000'))[0]).toMatchObject({
      matches: ['California'],
      delivery: { feeCents: 3000, minOrderCents: 10000, etaMinutes: 30 },
    });
    expect((await search('?q=mariscos&cp=99999'))[0]).toMatchObject({ delivery: null, delivers: true });
    expect(await search('?q=inexistente')).toEqual([]);
  });

  it('sigue apareciendo sin productos disponibles y le dice el motivo al restaurante', async () => {
    const org = db().storefrontByBranch[BRANCH]!.organizationId;
    const products = db().productsByOrg[org]!;
    products.forEach((p) => (p.available = false));
    Object.assign(products[0]!, { available: true, allowSellAlone: true, onlineVisibility: 'hidden' });
    const { body } = await save(settings()).expect(200);
    expect(body.listing.catalog).toEqual({
      online: 0,
      soldOut: 0,
      inactive: products.length - 1,
      hidden: 1,
    });
    expect((await search())[0]).toMatchObject({
      slug: 'brisa-del-puerto',
      state: { open: false, message: 'Sin productos disponibles por ahora' },
    });
  });

  it('no aparece con la suscripción cancelada', async () => {
    await save(settings()).expect(200);
    const org = db().storefrontByBranch[BRANCH]!.organizationId;
    db().saasSubscriptionsByOrg[org]!.status = 'canceled';
    expect(await search()).toEqual([]);
  });

  it('revisa lo que hace falta para aparecer', async () => {
    await save(settings({ hours: null })).expect(400);
    await save(settings({ pickupEnabled: false, deliveryZones: [] })).expect(400);
    await save(settings({ deliveryZones: [{ ...zone, zipCodes: ['82A'] }] })).expect(400);
    await save(settings({ deliveryZones: [zone, { ...zone, name: 'Otra' }] })).expect(400);
    await save(settings({ deliveryZones: [{ ...zone, deliveryFeeCents: -1 }] })).expect(400);
    await save({ ...settings(), hours: [{ open: '9', close: '22:00' }] }).expect(400);
    await save(settings(), BRANCH, 'invalido').expect(401);
  });

  it('cerrado o en pausa no recibe pedidos y para llevar respeta la configuración', async () => {
    await checkout().expect(201);
    await save(settings({ paused: true })).expect(200);
    const closed = await checkout().expect(409);
    expect(JSON.stringify(closed.body)).toContain('está cerrado');
    await save(settings({ pickupEnabled: false })).expect(200);
    await checkout().expect(400);
    const delivery = await checkout({
      fulfillment: 'domicilio',
      zipCode: '82000',
      address: 'Olas Altas 1',
    }).expect(201);
    // El mismo precio que ve el cliente en el menú, más su envío
    expect(delivery.body.quote.totalServerCents).toBe(18000);
  });

  it('ningún pedido de Restia usa el precio de las plataformas externas', async () => {
    for (const channel of ['mostrador', 'express', 'para_llevar', 'domicilio']) {
      const { body } = await api
        .post(`/api/v1/branches/${BRANCH}/orders`)
        .set('Authorization', `Bearer ${owner}`)
        .send({
          channel,
          customer: { name: 'Camila', address: 'Olas Altas 1' },
          items: [{ productId: 'prod-california', quantity: 1 }],
        })
        .expect(201);
      expect([channel, body.order.items[0].unitPriceCents]).toEqual([channel, 15000]);
      const added = await api
        .post(`/api/v1/branches/${BRANCH}/orders/${body.order.id}/rounds`)
        .set('Authorization', `Bearer ${owner}`)
        .send({
          expectedVersion: body.order.version,
          items: [{ productId: 'prod-california', quantity: 1 }],
        });
      expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);
      expect(added.body.order.items[1].unitPriceCents).toBe(15000);
    }
  });

  it('oculta los productos marcados como ocultos en línea', async () => {
    const org = db().storefrontByBranch[BRANCH]!.organizationId;
    db().productsByOrg[org]!.find((p) => p.id === 'prod-california')!.onlineVisibility = 'hidden';
    await save(settings()).expect(200);
    expect(await search('?q=california')).toEqual([]);
    const { body } = await api.get('/api/v1/public/storefront/brisa-del-puerto').expect(200);
    expect(body.products.some((p: { id: string }) => p.id === 'prod-california')).toBe(false);
  });
});

describe('Horario de la tienda', () => {
  const tz = 'America/Mazatlan'; // UTC-7
  // Sábado 26 de diciembre de 2026
  const at = (time: string) => new Date(`2026-12-26T${time}:00-07:00`);
  const hours: StoreWeekHours = [
    null,
    { open: '12:00', close: '22:00' },
    null,
    null,
    null,
    { open: '18:00', close: '02:00' },
    { open: '12:00', close: '22:00' },
  ];
  const state = (time: string, value: StoreWeekHours | null = hours) =>
    storeOpenState({ paused: false, hours: value }, tz, at(time));

  it('abre, cierra y sigue abierto después de medianoche', () => {
    expect(state('01:30')).toEqual({ open: true, message: 'Cierra a las 02:00' });
    expect(state('02:00')).toEqual({ open: false, message: 'Abre hoy a las 12:00' });
    expect(state('12:00').open).toBe(true);
    expect(state('22:00')).toEqual({ open: false, message: 'Abre el lunes a las 12:00' });
  });

  it('sin horario siempre abre; abrir y cerrar a la misma hora son 24 horas', () => {
    expect(state('03:00', null)).toEqual({ open: true, message: '' });
    expect(state('03:00', ALWAYS).open).toBe(true);
  });
});
