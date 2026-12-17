import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { createConfiguredApp } from './main';
import { TenantStoreService } from './store/tenant-store.service';

describe('Fase 02 · API /api/v1 Aislamiento multiempresa, roles y revocación', () => {
  let app: INestApplication;
  let store: TenantStoreService;

  beforeAll(async () => {
    app = await createConfiguredApp();
    await app.init();
    store = app.get(TenantStoreService);
  });

  beforeEach(() => {
    store.resetForTesting();
  });

  afterAll(async () => {
    await app.close();
  });

  it('impide que un mesero de la empresa A liste, lea o modifique datos de la empresa B aunque use su identificador', async () => {
    // 1. Login mesero de Empresa A (Brisa del Puerto)
    const loginA = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'carlos@brisadelpuerto.mx' })
      .expect(201);

    const tokenA = loginA.body.token as string;
    expect(loginA.body.session.organization.id).toBe('org-brisa');
    expect(loginA.body.session.allowedBranches.map((b: { id: string }) => b.id)).not.toContain(
      'branch-faro-malecon',
    );

    // 2. Puede leer su propia sucursal (Empresa A)
    const ownFloor = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(ownFloor.body.floor.branch.organizationName).toBe('Brisa del Puerto');

    // 3. NO puede leer la sucursal de Empresa B aunque conozca el ID exacto
    const crossRead = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-faro-malecon/floor')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(403);
    expect(crossRead.body.code).toBe('FORBIDDEN');
    expect(crossRead.body.requestId).toBeTruthy();

    // 4. NO puede modificar el salón de Empresa B
    await request(app.getHttpServer())
      .put('/api/v1/branches/branch-faro-malecon/floor')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ floor: ownFloor.body.floor })
      .expect(403);

    // 5. Empresa B conserva intacta su propia Mesa 3 ($240 Aguachile Negro)
    const loginB = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'elena@elfaro.mx' })
      .expect(201);
    const faroFloor = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-faro-malecon/floor')
      .set('Authorization', `Bearer ${loginB.body.token}`)
      .expect(200);
    const faroMesa3 = faroFloor.body.floor.tables.find((t: { number: number }) => t.number === 3);
    expect(faroMesa3.orderItems[0].name).toBe('Aguachile Negro del Faro');
  });

  it('cuando el gerente revoca el acceso del mesero, la siguiente operación queda denegada inmediatamente y se audita', async () => {
    const waiterLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'carlos@brisadelpuerto.mx' })
      .expect(201);
    const waiterToken = waiterLogin.body.token as string;

    const managerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'roberto@brisadelpuerto.mx' })
      .expect(201);
    const managerToken = managerLogin.body.token as string;

    // Antes de revocar: el mesero opera normalmente
    await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(200);

    // El mesero NO puede entrar a administración de equipo
    await request(app.getHttpServer())
      .get('/api/v1/team/members')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(403);

    // El gerente revoca el acceso de Carlos
    await request(app.getHttpServer())
      .post('/api/v1/team/members/mem-carlos/revoke')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ reason: 'Fin de turno de prueba' })
      .expect(201);

    // La siguiente operación del mesero queda denegada inmediatamente
    const denied = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(403);
    expect(denied.body.message).toMatch(/revocado/i);

    // El gerente ve la acción registrada en auditoría
    const audit = await request(app.getHttpServer())
      .get('/api/v1/audit')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(
      audit.body.logs.some(
        (log: { action: string; targetId: string }) =>
          log.action === 'membership.revoked' && log.targetId === 'mem-carlos',
      ),
    ).toBe(true);
  });

  it('guarda y recupera el progreso de alta guiada aislado por empresa', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const ownerToken = ownerLogin.body.token as string;

    await request(app.getHttpServer())
      .patch('/api/v1/onboarding')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        currentStep: 3,
        completedSteps: [1, 2],
        openTime: '11:30',
        closeTime: '22:30',
      })
      .expect(200);

    const fetched = await request(app.getHttpServer())
      .get('/api/v1/onboarding')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(fetched.body.onboarding.currentStep).toBe(3);
    expect(fetched.body.onboarding.openTime).toBe('11:30');
    expect(fetched.body.onboarding.completedSteps).toEqual([1, 2]);
  });

  it('Fase 03: importa 3 productos CSV con 1 fila inválida, corrige y repite sin duplicar', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    const csvWithError = [
      'sku,nombre,categoria,precio,combo',
      'CSV-001,Rollo Camarón Especial,Sushi y Rollos,180,no',
      'CSV-002,Tostada de Pulpo,Mariscos,abc,no',
      'CSV-003,Agua de Jamaica,Bebidas,40,no',
    ].join('\n');

    // Vista previa detecta 2 válidas y 1 inválida
    const preview = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/catalog/import-csv/preview')
      .set('Authorization', `Bearer ${token}`)
      .send({ csvText: csvWithError })
      .expect(201);
    expect(preview.body.validRows).toBe(2);
    expect(preview.body.invalidRows).toBe(1);

    // Primera importación crea 2 y omite 1
    const firstCommit = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/catalog/import-csv/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({ csvText: csvWithError })
      .expect(201);
    expect(firstCommit.body.createdCount).toBe(2);
    expect(firstCommit.body.skippedCount).toBe(1);

    // Corregir fila inválida y repetir importación -> NO duplica los 2 previos
    const csvFixed = csvWithError.replace(',abc,', ',135,');
    const secondCommit = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/catalog/import-csv/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({ csvText: csvFixed })
      .expect(201);
    expect(secondCommit.body.createdCount).toBe(1);
    expect(secondCommit.body.updatedCount).toBe(2);
    expect(secondCommit.body.skippedCount).toBe(0);

    const catalog = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/catalog')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const matchingCsv001 = catalog.body.products.filter(
      (p: { sku: string }) => p.sku === 'CSV-001',
    );
    expect(matchingCsv001.length).toBe(1);
  });

  it('Fase 03: extra de $15 convierte California de $150 en $165, rechaza exceso de extras y mesa repetida, y persiste plano entre dispositivos', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const ownerToken = ownerLogin.body.token as string;

    // 1. Extra de $15 convierte California ($150) en $165
    const validExtra = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/catalog/validate-selection')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        productId: 'prod-california',
        channel: 'mesa',
        selectedOptionIds: ['opt-queso-extra'],
      })
      .expect(201);
    expect(validExtra.body.unitPriceCents).toBe(16500);

    // 2. Exceso de extras (3 opciones cuando maxSelect = 2) es rechazado
    const excessExtra = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/catalog/validate-selection')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        productId: 'prod-california',
        channel: 'mesa',
        selectedOptionIds: ['opt-queso-extra', 'opt-aguacate-extra', 'opt-tampico'],
      })
      .expect(400);
    expect(excessExtra.body.message).toMatch(/máximo 2/i);

    // 3. Rechazar mesa repetida en la misma zona
    const floorRes = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const floorWithDuplicate = {
      ...floorRes.body.floor,
      tables: [
        ...floorRes.body.floor.tables,
        {
          ...floorRes.body.floor.tables[0],
          id: 'dup-mesa-1',
          gridCol: 5,
          gridRow: 1,
        },
      ],
    };

    const dupRes = await request(app.getHttpServer())
      .put('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ floor: floorWithDuplicate })
      .expect(400);
    expect(dupRes.body.message).toMatch(/Mesa repetida/i);

    // 4. Guardar plano válido (agregando Mesa 25) y comprobar desde otro dispositivo/sesión (Carlos)
    const floorWithMesa25 = {
      ...floorRes.body.floor,
      tables: [
        ...floorRes.body.floor.tables,
        {
          ...floorRes.body.floor.tables[0],
          id: 'mesa-25-test',
          number: 25,
          shape: 'round',
          gridCol: 5,
          gridRow: 1,
        },
      ],
    };

    await request(app.getHttpServer())
      .put('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ floor: floorWithMesa25 })
      .expect(200);

    const secondDeviceLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'carlos@brisadelpuerto.mx' })
      .expect(201);

    const secondDeviceFloor = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${secondDeviceLogin.body.token}`)
      .expect(200);

    expect(
      secondDeviceFloor.body.floor.tables.some(
        (t: { number: number; shape: string }) => t.number === 25 && t.shape === 'round',
      ),
    ).toBe(true);
  });

  it('Fase 04: congela precio al ordenar ($335), traslada Mesa 3 -> Mesa 5, garantiza idempotencia de ronda y conflicto de versión entre 2 dispositivos', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const ownerToken = ownerLogin.body.token as string;

    const waiterLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'carlos@brisadelpuerto.mx' })
      .expect(201);
    const waiterToken = waiterLogin.body.token as string;

    // 1. Verificar pedido inicial de Mesa 3 ($335.00) y enviar Ronda #1 con Idempotency-Key
    const roundKey = 'idem-ronda-1-mesa3';
    const roundPayload = { expectedVersion: 1, sendRound: true };

    const sendFirst = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/rounds')
      .set('Authorization', `Bearer ${waiterToken}`)
      .set('Idempotency-Key', roundKey)
      .send(roundPayload)
      .expect(201);

    expect(sendFirst.body.order.roundsSent).toBe(1);
    expect(sendFirst.body.order.version).toBe(2);
    const initialTicketsCount = sendFirst.body.order.kitchenTickets.length;
    expect(initialTicketsCount).toBeGreaterThan(0);

    // 2. Reenviar la MISMA ronda con la MISMA Idempotency-Key -> devuelve el mismo resultado sin duplicar comandas
    const sendRetry = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/rounds')
      .set('Authorization', `Bearer ${waiterToken}`)
      .set('Idempotency-Key', roundKey)
      .send(roundPayload)
      .expect(201);

    expect(sendRetry.body.order.roundsSent).toBe(1);
    expect(sendRetry.body.order.kitchenTickets.length).toBe(initialTicketsCount);

    // 3. Misma Idempotency-Key con contenido diferente -> 409 CONFLICT
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/rounds')
      .set('Authorization', `Bearer ${waiterToken}`)
      .set('Idempotency-Key', roundKey)
      .send({ expectedVersion: 1, sendRound: false })
      .expect(409);

    // 4. Cambiar precio de California en el catálogo ($150 -> $200) NO afecta el pedido congelado ($335)
    await request(app.getHttpServer())
      .patch('/api/v1/branches/branch-brisa-centro/catalog/products/prod-california')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ basePriceCents: 20000 })
      .expect(200);

    const orderAfterPriceChange = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(200);
    const frozenSum = orderAfterPriceChange.body.order.items.reduce(
      (acc: number, i: { unitPriceCents: number; quantity: number }) =>
        acc + i.unitPriceCents * i.quantity,
      0,
    );
    expect(frozenSum).toBe(33500);

    // 5. Dos dispositivos editando la misma versión (v2): dispositivo 1 gana (v3), dispositivo 2 recibe 409 CONFLICT
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/rounds')
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({
        expectedVersion: 2,
        items: [{ productId: 'prod-refresco', quantity: 1 }],
        sendRound: false,
      })
      .expect(201);

    const staleDevice = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/rounds')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        expectedVersion: 2,
        items: [{ productId: 'prod-refresco', quantity: 1 }],
        sendRound: false,
      })
      .expect(409);
    expect(staleDevice.body.message).toMatch(/Conflicto de versión/i);

    // 6. Trasladar pedido de Mesa 3 a Mesa 5 y comprobar que Mesa 3 queda libre
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/transfer')
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({
        expectedVersion: 3,
        targetTableId: 'brisa-centro-mesa-5',
        mode: 'transfer',
      })
      .expect(201);

    const floorAfterTransfer = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(200);
    const mesa3 = floorAfterTransfer.body.floor.tables.find(
      (t: { number: number }) => t.number === 3,
    );
    const mesa5 = floorAfterTransfer.body.floor.tables.find(
      (t: { number: number }) => t.number === 5,
    );
    expect(mesa3.status).toBe('libre');
    expect(mesa5.status).toBe('ocupada');

    // 7. Cancelación de línea congelada: mesero sin PIN es rechazado (403); gerente cancela con motivo y registra movimiento
    const frozenLineId = sendFirst.body.order.items[0].id as string;
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/cancel-line')
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({
        expectedVersion: 4,
        lineItemId: frozenLineId,
        reason: 'Cliente cambió de opinión',
      })
      .expect(403);

    const canceledRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/cancel-line')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        expectedVersion: 4,
        lineItemId: frozenLineId,
        reason: 'Cliente cambió de opinión',
      })
      .expect(201);
    expect(canceledRes.body.order.corrections.length).toBe(1);
    expect(canceledRes.body.order.corrections[0].reason).toBe(
      'Cliente cambió de opinión',
    );
  });

  it('Fase 05: separa cocina y barra, marca pedido listo al finalizar ambas estaciones, y sincroniza cancelación sin duplicar rondas previas', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    // 1. Enviar Ronda #1 de Mesa 3 (2 California -> Cocina, 1 Refresco -> Barra)
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/rounds')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'kds-test-r1')
      .send({ expectedVersion: 1, sendRound: true })
      .expect(201);

    // 2. Cocina ve solo los 2 rollos California; Barra ve solo el Refresco
    const cocinaRes = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/kds/tickets?stationKind=cocina')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(cocinaRes.body.tickets.length).toBe(1);
    expect(cocinaRes.body.tickets[0].items.length).toBe(2);

    const barraRes = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/kds/tickets?stationKind=barra')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(barraRes.body.tickets.length).toBe(1);
    expect(barraRes.body.tickets[0].items[0].name).toBe('Refresco');

    const cocinaTicketId = cocinaRes.body.tickets[0].id as string;
    const barraTicketId = barraRes.body.tickets[0].id as string;

    // 3. Validar estación incorrecta (barra intentando cambiar ticket de cocina) -> 403
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/kitchen-tickets/${cocinaTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'en_preparacion', expectedVersion: 1, expectedStationKind: 'barra' })
      .expect(403);

    // 4. Barra completa su parte (pendiente -> en_preparacion -> listo) => pedido sigue en_preparacion
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/kitchen-tickets/${barraTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'en_preparacion', expectedVersion: 1, expectedStationKind: 'barra' })
      .expect(200);
    const barraReady = await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/kitchen-tickets/${barraTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'listo', expectedVersion: 2, expectedStationKind: 'barra' })
      .expect(200);
    expect(barraReady.body.orderElaborationStatus).toBe('en_preparacion');

    // 5. Cocina completa su parte => el pedido completo se marca LISTO y genera notificación al mesero
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/kitchen-tickets/${cocinaTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'en_preparacion', expectedVersion: 1, expectedStationKind: 'cocina' })
      .expect(200);
    const cocinaReady = await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/kitchen-tickets/${cocinaTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'listo', expectedVersion: 2, expectedStationKind: 'cocina' })
      .expect(200);
    expect(cocinaReady.body.orderElaborationStatus).toBe('listo');

    // 6. Nueva Ronda #2 (1 Taco Gobernador) NO reimprime ni vuelve a preparar líneas anteriores
    const r2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/rounds')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'kds-test-r2')
      .send({
        expectedVersion: 2,
        items: [{ productId: 'prod-tacos-gobernador', quantity: 1 }],
        sendRound: true,
      })
      .expect(201);
    expect(r2.body.createdTickets.length).toBe(1);
    expect(r2.body.createdTickets[0].roundNumber).toBe(2);
    expect(r2.body.createdTickets[0].items.length).toBe(1);

    // 7. Cancelar línea con permiso (simulando desconexión y reconexión posterior) -> KDS refleja cancelado sin duplicados
    const tacoLineId = r2.body.createdTickets[0].items[0].lineItemId as string;
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/cancel-line')
      .set('Authorization', `Bearer ${token}`)
      .send({
        expectedVersion: 3,
        lineItemId: tacoLineId,
        reason: 'Sin apetito extra',
      })
      .expect(201);

    const afterReconnect = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/kds/tickets?includeHistory=true')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const r2Ticket = afterReconnect.body.tickets.find(
      (t: { roundNumber: number }) => t.roundNumber === 2,
    );
    expect(r2Ticket.status).toBe('cancelado');
    expect(r2Ticket.items[0].canceled).toBe(true);
  });

  it('sincroniza pedidos creados desde el salón de mesas hacia Pedidos y Comandas (/orders)', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    const floorRes = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const updatedFloor = {
      ...floorRes.body.floor,
      tables: floorRes.body.floor.tables.map((t: { id: string; number: number }) =>
        t.number === 1
          ? {
              ...t,
              status: 'ocupada',
              guests: 3,
              waiterName: 'Ana Beltrán',
              orderItems: [
                {
                  id: 'floor-item-m1-1',
                  productId: 'prod-aguachile',
                  name: 'Aguachile Verde',
                  unitPriceCents: 21500,
                  quantity: 2,
                  note: 'Bien picoso',
                  isDraft: true,
                },
                {
                  id: 'floor-item-m1-2',
                  productId: 'prod-refresco',
                  name: 'Refresco',
                  unitPriceCents: 4500,
                  quantity: 1,
                  note: '',
                  isDraft: true,
                },
              ],
            }
          : t,
      ),
    };

    await request(app.getHttpServer())
      .put('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${token}`)
      .send({ floor: updatedFloor })
      .expect(200);

    const ordersRes = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const mesa1Order = ordersRes.body.orders.find(
      (o: { channel: string; tableNumber: number }) =>
        o.channel === 'mesa' && o.tableNumber === 1,
    );
    expect(mesa1Order).toBeDefined();
    expect(mesa1Order.items.length).toBe(2);
    expect(mesa1Order.items[0].name).toBe('Aguachile Verde');
    expect(mesa1Order.items[1].prepAreaName).toBe('Barra de Bebidas');
  });
});
