import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const BRANCH_ID = 'branch-brisa-centro';
const PATH = `/api/v1/branches/${BRANCH_ID}/inventory`;

describe('Categorías de ingredientes', () => {
  let app: INestApplication;
  let owner: string;

  const login = async (email: string) =>
    (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email })).body
      .token as string;
  const save = (body: object, token = owner) =>
    request(app.getHttpServer())
      .post(`${PATH}/ingredient-categories`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const drop = (name: string) =>
    request(app.getHttpServer())
      .delete(`${PATH}/ingredient-categories/${encodeURIComponent(name)}`)
      .set('Authorization', `Bearer ${owner}`);
  const list = async (): Promise<string[]> =>
    (
      await request(app.getHttpServer())
        .get(PATH)
        .set('Authorization', `Bearer ${owner}`)
        .expect(200)
    ).body.ingredientCategories;
  const items = () =>
    app.get(TenantStoreService).getRawDatabase().ingredientsByBranch[BRANCH_ID]!;

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    owner = await login('ana@brisadelpuerto.mx');
    items()[0]!.category = 'Del mar';
    items()[1]!.productId = 'producto-de-reventa';
    items()[1]!.category = 'Del mar';
  });
  afterEach(() => app.close());

  it('ofrece las de ejemplo y las que ya se usan, y agrega nuevas', async () => {
    expect(await list()).toEqual(expect.arrayContaining(['General', 'Proteína', 'Del mar']));
    await save({ name: '  Frutas   secas ' }).expect(201);
    expect(await list()).toContain('Frutas secas');
    await save({ name: 'proteina' }).expect(409);
    await save({ name: 'x' }).expect(400);
    await save({}).expect(400);
  });

  it('al cambiar el nombre, sus ingredientes la siguen', async () => {
    await save({ name: 'Mariscos', previous: 'Del mar' }).expect(201);
    expect(items()[0]!.category).toBe('Mariscos');
    expect(items()[1]!.category).toBe('Del mar');
    expect(await list()).not.toContain('Del mar');
    await save({ name: 'MARISCOS', previous: 'Mariscos' }).expect(201);
    await save({ name: 'Otra', previous: 'No existe' }).expect(404);
    await save({ name: 'Otra', previous: 'General' }).expect(400);
  });

  it('al eliminarla, sus ingredientes pasan a General', async () => {
    const total = items().length;
    await drop('Del mar').expect(200);
    expect(items()).toHaveLength(total);
    expect(items()[0]!.category).toBe('General');
    expect(await list()).not.toContain('Del mar');
    await drop('Proteína').expect(200);
    await drop('General').expect(400);
    await drop('No existe').expect(404);
  });

  it('solo administradores', async () => {
    await save({ name: 'Nueva' }, await login('carlos@brisadelpuerto.mx')).expect(403);
  });
});
