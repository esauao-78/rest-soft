import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { CustomerRecord } from '@mesa-norte/contracts';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';

const CRM = '/api/v1/branches/branch-brisa-centro/crm';

describe('Directorio de clientes', () => {
  let app: NestExpressApplication;
  let api: ReturnType<typeof request>;
  let owner: string;
  const login = async (email: string): Promise<string> =>
    (await api.post('/api/v1/auth/login').send({ email })).body.token;
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const list = async (): Promise<CustomerRecord[]> =>
    (await api.get(CRM).set(as(owner)).expect(200)).body.customers;
  const create = async (name: string): Promise<CustomerRecord> =>
    (await api.post(`${CRM}/customers`).set(as(owner)).send({ name, phone: '6695550177' })).body
      .customer;

  beforeEach(async () => {
    app = await createConfiguredApp();
    await app.init();
    api = request(app.getHttpServer());
    owner = await login('ana@brisadelpuerto.mx');
  });
  afterEach(() => app.close());

  it('el dueño elimina a un cliente y los demás se quedan', async () => {
    const before = await list();
    const { id } = await create('Jovita');
    await api.delete(`${CRM}/customers/${id}`).set(as(owner)).expect(200);
    expect(await list()).toEqual(before);
    await api.delete(`${CRM}/customers/${id}`).set(as(owner)).expect(404);
  });

  it('un mesero no puede eliminar clientes', async () => {
    const { id } = await create('Jovita');
    const waiter = await login('carlos@brisadelpuerto.mx');
    await api.delete(`${CRM}/customers/${id}`).set(as(waiter)).expect(403);
    expect((await list()).some((c) => c.id === id)).toBe(true);
  });

  it('no elimina clientes de otro restaurante', async () => {
    const db = app.get(TenantStoreService).getRawDatabase();
    const other = { ...(await create('Ajeno')), id: 'cust-ajeno', organizationId: 'org-otra' };
    db.customersByOrg['org-otra'] = [other];
    await api.delete(`${CRM}/customers/cust-ajeno`).set(as(owner)).expect(404);
    expect(db.customersByOrg['org-otra']).toHaveLength(1);
  });

  it('cada cliente importado tiene su propia clave', async () => {
    const csvText = ['Ana Uno,6691000001', 'Ana Dos,6691000002', 'Ana Tres,6691000003'].join('\n');
    await api.post(`${CRM}/customers/import`).set(as(owner)).send({ csvText }).expect(201);
    const ids = (await list()).map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('separa a los clientes que ya compartían clave', async () => {
    const store = app.get(TenantStoreService);
    const db = store.getRawDatabase();
    const { id, organizationId } = await create('Uno');
    db.customersByOrg[organizationId]!.push({ ...(await create('Dos')), id });
    (store as unknown as { separateRepeatedCustomers(d: unknown): void }).separateRepeatedCustomers(db);
    expect(db.customersByOrg[organizationId]!.filter((c) => c.id === id)).toHaveLength(1);
  });

  it('entrega el último pedido completo del cliente', async () => {
    const customer = await create('Jovita');
    const url = `${CRM}/customers/${customer.id}/last-order`;
    expect((await api.get(url).set(as(owner)).expect(200)).body.order).toBeNull();
    const { body } = await api
      .post('/api/v1/branches/branch-brisa-centro/orders')
      .set(as(owner))
      .send({
        channel: 'mostrador',
        customer: { name: 'Jovita' },
        items: [{ productId: 'prod-california', quantity: 2 }],
      });
    expect((await api.get(url).set(as(owner)).expect(200)).body.order).toMatchObject({
      id: body.order.id,
      channel: 'mostrador',
      items: [{ productId: 'prod-california', quantity: 2 }],
    });
  });
});
