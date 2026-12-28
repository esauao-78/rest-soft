import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, expect, it } from 'vitest';
import request from 'supertest';
import { createConfiguredApp } from '../main';

let app: INestApplication;
beforeEach(async () => {
  app = await createConfiguredApp();
  await app.init();
});
afterEach(() => app.close());

it('una subreceta guarda su ficha y la conserva al cambiar solo los ingredientes', async () => {
  const server = app.getHttpServer();
  const { token } = (
    await request(server).post('/api/v1/auth/login').send({ email: 'ana@brisadelpuerto.mx' })
  ).body;
  const path = '/api/v1/branches/branch-brisa-centro/inventory';
  const state = await request(server).get(path).set('Authorization', `Bearer ${token}`).expect(200);
  const line = { kind: 'ingredient', refId: state.body.ingredients[0].id, quantityBase: 100 };
  const save = (body: object) =>
    request(server)
      .post(`${path}/subrecipes`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Salsa de prueba', yieldBaseQty: 500, yieldUnit: 'ml', lines: [line], ...body });

  const first = await save({ sheet: { steps: ['Licuar', ' '], prepMinutes: 10 } }).expect(201);
  expect(first.body.subRecipe.sheet).toMatchObject({ steps: ['Licuar'], prepMinutes: 10 });
  const { id } = first.body.subRecipe;
  const second = await save({ id, lines: [{ ...line, quantityBase: 200 }] }).expect(201);
  expect(second.body.subRecipe.sheet.steps).toEqual(['Licuar']);
});
