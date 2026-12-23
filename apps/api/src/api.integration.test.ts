import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { scrubPii } from '@mesa-norte/contracts';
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
                  productId: 'prod-aguachile-verde',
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

  it('Fase 06: apertura simultánea, cobro mixto $200+$135, retiro $50, arqueo ciego $1,140 (-$10), sin doble cobro/cierre, propina fuera de ventas y división $100/3', async () => {
    const { splitAmountEvenlyCents } = await import('@mesa-norte/contracts');
    const split100 = splitAmountEvenlyCents(10000, 3);
    expect(split100.map((p) => p.amountCents)).toEqual([3334, 3333, 3333]);

    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    // 1. Abrir Caja Principal con $1,000 y Caja Terraza simultáneamente con $500
    const openMain = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/cash/sessions')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'open-main-1')
      .send({ registerId: 'reg-brisa-centro-1', openingFloatCents: 100000 })
      .expect(201);
    const mainSessionId = openMain.body.session.id as string;
    // Arqueo ciego: esperado oculto mientras esté abierta
    expect(openMain.body.session.expectedCashCents).toBeNull();
    expect(openMain.body.session.totals.expectedCashCents).toBeNull();

    // Bloquear abrir dos veces la misma caja
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/cash/sessions')
      .set('Authorization', `Bearer ${token}`)
      .send({ registerId: 'reg-brisa-centro-1', openingFloatCents: 50000 })
      .expect(409);

    // Permitir abrir segunda caja distinta simultáneamente
    const openTerraza = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/cash/sessions')
      .set('Authorization', `Bearer ${token}`)
      .send({ registerId: 'reg-brisa-centro-2', openingFloatCents: 50000 })
      .expect(201);
    const terrazaSessionId = openTerraza.body.session.id as string;

    // 2. Exigir referencia en tarjeta externa manual
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        cashSessionId: mainSessionId,
        payments: [
          { method: 'tarjeta_externa', amountAppliedCents: 13500, externalReference: '' },
        ],
      })
      .expect(400);

    // 3. Cobrar $335 con $200 efectivo + $135 tarjeta externa manual, sin propina
    const payPayload = {
      cashSessionId: mainSessionId,
      payments: [
        { method: 'efectivo', amountAppliedCents: 20000, tenderedCents: 20000, tipCents: 0 },
        {
          method: 'tarjeta_externa',
          amountAppliedCents: 13500,
          externalReference: 'CLIP-9921',
          tipCents: 0,
        },
      ],
    };
    const payRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/payments')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'pay-m3-once')
      .send(payPayload)
      .expect(201);
    expect(payRes.body.paymentStatus).toBe('pagado');
    expect(payRes.body.balanceDueCents).toBe(0);
    expect(payRes.body.createdPayments[1].confirmationSource).toBe('manual');
    expect(payRes.body.createdPayments[1].externalReference).toBe('CLIP-9921');

    // Reintento con misma Idempotency-Key devuelve mismo resultado sin duplicar
    const payRetry = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/payments')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'pay-m3-once')
      .send(payPayload)
      .expect(201);
    expect(payRetry.body.createdPayments[0].id).toBe(payRes.body.createdPayments[0].id);

    // Impedir doble cobro con otra clave
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders/ord-brisa-m3/payments')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'pay-m3-duplicate')
      .send(payPayload)
      .expect(409);

    // 4. Retirar $50 de Caja Principal
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cash/sessions/${mainSessionId}/movements`)
      .set('Authorization', `Bearer ${token}`)
      .send({ type: 'retiro', amountCents: 5000, reason: 'Pago hielo de emergencia' })
      .expect(201);

    // 5. Arqueo ciego: declarar $1,140 -> esperado $1,150, diferencia -$10
    const closeRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cash/sessions/${mainSessionId}/close`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'close-main-1')
      .send({ declaredCashCents: 114000, closeNote: 'Turno vespertino' })
      .expect(201);
    expect(closeRes.body.session.expectedCashCents).toBe(115000);
    expect(closeRes.body.session.declaredCashCents).toBe(114000);
    expect(closeRes.body.session.differenceCents).toBe(-1000);
    expect(closeRes.body.session.totals.netSalesCents).toBe(33500);
    expect(closeRes.body.session.totals.tipsCents).toBe(0);

    // Impedir cierre duplicado
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cash/sessions/${mainSessionId}/close`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'close-main-duplicate')
      .send({ declaredCashCents: 114000 })
      .expect(409);

    // Ajuste auditado post-cierre
    const adjRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cash/sessions/${mainSessionId}/adjustments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ deltaCents: 1000, reason: 'Moneda de $10 localizada bajo charola' })
      .expect(201);
    expect(adjRes.body.session.postCloseAdjustments.length).toBe(1);
    expect(adjRes.body.session.differenceCents).toBe(-1000);

    // 6. Verificar que propina NO incrementa ventas + reembolso en Caja Terraza
    const tipOrder = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        channel: 'mostrador',
        items: [{ productId: 'prod-refresco', quantity: 1 }],
      })
      .expect(201);
    const tipOrderId = tipOrder.body.order.id as string;

    const tipPay = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/orders/${tipOrderId}/payments`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        cashSessionId: terrazaSessionId,
        payments: [
          { method: 'efectivo', amountAppliedCents: 3500, tenderedCents: 5000, tipCents: 1000 },
        ],
      })
      .expect(201);
    expect(tipPay.body.changeTotalCents).toBe(500); // $50 recibido - ($35 venta + $10 propina) = $5 cambio
    expect(tipPay.body.ticket.netSalesTotalCents).toBe(3500);
    expect(tipPay.body.ticket.tipsTotalCents).toBe(1000);

    const closeTerraza = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cash/sessions/${terrazaSessionId}/close`)
      .set('Authorization', `Bearer ${token}`)
      // $500 fondo + $35 venta + $10 de propina en efectivo que sigue en el cajón
      .send({ declaredCashCents: 54500 })
      .expect(201);
    expect(closeTerraza.body.session.totals.netSalesCents).toBe(3500);
    expect(closeTerraza.body.session.totals.tipsCents).toBe(1000);
    expect(closeTerraza.body.session.differenceCents).toBe(0);
  });

  it('Fase 07: emparejamiento Windows, ESC/POS 58/80mm, desconexión, estado incierto, reimpresión marcada y reconexión offline idempotente (2 pedidos -> exactamente 2)', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    // 1. Emparejar agente Windows
    const pairRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/printing/pair')
      .set('Authorization', `Bearer ${token}`)
      .send({ deviceName: 'CAJA-WINDOWS-01' })
      .expect(201);
    expect(pairRes.body.pairing.tokenFingerprint.length).toBe(12);
    expect(pairRes.body.pairingSecretOnce).toContain('mn-win-');

    // 2. Desconectar impresora de barra 58mm, intentar imprimir -> error en cola
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/printing/printers')
      .set('Authorization', `Bearer ${token}`)
      .send({
        id: 'prn-brisa-barra-58',
        name: 'Barra Bebidas 58mm',
        destination: 'barra',
        paperWidthMm: 58,
        copies: 1,
        physicalModel: 'Xprinter XP-58IIH',
        connectionMode: 'windows_spooler',
        portOrQueue: 'USB002',
        allowed: true,
        connected: false,
      })
      .expect(201);

    const errJob = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/printing/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        printerId: 'prn-brisa-barra-58',
        documentTitle: 'COMANDA BARRA',
        orderFolio: 'BP-0001',
        lines: [{ label: '1x Refresco', right: '$35.00', note: 'Con hielo' }],
      })
      .expect(201);
    expect(errJob.body.job.status).toBe('error');
    expect(errJob.body.job.previewText).toContain('ANCHO 58MM');
    // Las comandas de barra/cocina nunca muestran precios; solo Caja los muestra
    expect(errJob.body.job.previewText).not.toContain('$35.00');

    // 3. Reconectar impresora y reintentar trabajo -> impreso + reimpresión marcada
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/printing/printers')
      .set('Authorization', `Bearer ${token}`)
      .send({
        id: 'prn-brisa-barra-58',
        name: 'Barra Bebidas 58mm',
        destination: 'barra',
        paperWidthMm: 58,
        copies: 1,
        physicalModel: 'Xprinter XP-58IIH',
        connectionMode: 'windows_spooler',
        portOrQueue: 'USB002',
        allowed: true,
        connected: true,
      })
      .expect(201);

    const retried = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/printing/jobs/${errJob.body.job.id}/resolve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ mode: 'retry' })
      .expect(201);
    expect(retried.body.job.status).toBe('impreso');

    const reprinted = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/printing/jobs/${errJob.body.job.id}/reprint`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(reprinted.body.job.isReprint).toBe(true);
    expect(reprinted.body.job.previewText).toContain('*** REIMPRESION #1 ***');

    // 4. Simular falta de confirmación en cocina 80mm -> estado_incierto
    const uncertainJob = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/printing/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        printerId: 'prn-brisa-cocina-80',
        documentTitle: 'COMANDA COCINA',
        orderFolio: 'BP-0001',
        lines: [{ label: '2x California' }],
        simulateNoConfirmation: true,
      })
      .expect(201);
    expect(uncertainJob.body.job.status).toBe('estado_incierto');

    // 5. Reconexión offline idempotente: 2 pedidos sincronizados DOS veces -> exactamente 2 pedidos nuevos
    const beforeOrders = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const initialCount = beforeOrders.body.orders.length as number;

    const offlinePayloads = [
      {
        key: 'offline-op-001',
        body: {
          channel: 'mostrador',
          customer: { name: 'Cliente Offline 1' },
          items: [{ productId: 'prod-refresco', quantity: 1 }],
        },
      },
      {
        key: 'offline-op-002',
        body: {
          channel: 'para_llevar',
          customer: { name: 'Cliente Offline 2' },
          items: [{ productId: 'prod-california', quantity: 1 }],
        },
      },
    ];

    // Reconexión #1 y Reconexión #2 con mismas claves Idempotency-Key
    for (let attempt = 0; attempt < 2; attempt += 1) {
      for (const op of offlinePayloads) {
        await request(app.getHttpServer())
          .post('/api/v1/branches/branch-brisa-centro/orders')
          .set('Authorization', `Bearer ${token}`)
          .set('Idempotency-Key', op.key)
          .send(op.body)
          .expect(201);
      }
    }

    const afterOrders = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(afterOrders.body.orders.length).toBe(initialCount + 2);
  });

  it('Fase 08: 1kg arroz - 2 rollos (150g) = 700g, evento repetido no duplica, cancelación post-prep con merma mantiene 700g, concurrencia última porción, anti-ciclos y compra CPP idempotente', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    // 1. Reservar 2 rollos California (300g) de 1,000g de arroz -> 700g disponibles
    const resReserve = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/order-events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventKey: 'evt-cal-reserve-1',
        action: 'confirm_reserve',
        orderFolio: 'BP-0001',
        productId: 'prod-california',
        quantity: 2,
      })
      .expect(201);
    expect(resReserve.body.affectedIngredients[0].onHandBaseQty).toBe(1000);
    expect(resReserve.body.affectedIngredients[0].reservedBaseQty).toBe(300);
    expect(resReserve.body.affectedIngredients[0].availableBaseQty).toBe(700);

    // 2. Iniciar preparación consume una sola vez -> 700g físicos y 0 reservados
    const resPrep = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/order-events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventKey: 'evt-cal-prep-1',
        action: 'start_preparation_consume',
        orderFolio: 'BP-0001',
        productId: 'prod-california',
        quantity: 2,
      })
      .expect(201);
    expect(resPrep.body.affectedIngredients[0].onHandBaseQty).toBe(700);
    expect(resPrep.body.affectedIngredients[0].reservedBaseQty).toBe(0);

    // Repetir el mismo evento NO descuenta otra vez
    const resPrepDup = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/order-events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventKey: 'evt-cal-prep-1',
        action: 'start_preparation_consume',
        orderFolio: 'BP-0001',
        productId: 'prod-california',
        quantity: 2,
      })
      .expect(201);
    expect(resPrepDup.body.duplicateIgnored).toBe(true);

    // 3. Cancelar 1 ya preparado sin clasificar -> 400
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/order-events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventKey: 'evt-cal-cancel-invalid',
        action: 'cancel_after_prep',
        orderFolio: 'BP-0001',
        productId: 'prod-california',
        quantity: 1,
      })
      .expect(400);

    // Cancelar 1 ya preparado como MERMA -> saldo físico sigue en 700g
    const resMerma = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/order-events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventKey: 'evt-cal-cancel-merma',
        action: 'cancel_after_prep',
        orderFolio: 'BP-0001',
        productId: 'prod-california',
        quantity: 1,
        cancelDisposition: 'merma',
        reason: 'Rollo caído al emplatar',
      })
      .expect(201);
    expect(resMerma.body.affectedIngredients[0].onHandBaseQty).toBe(700);

    // 4. Concurrencia por la última porción + alerta de stock mínimo (<= 300g)
    const resLastPortions = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/order-events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventKey: 'evt-cal-last-4',
        action: 'confirm_reserve',
        orderFolio: 'BP-0002',
        productId: 'prod-california',
        quantity: 4, // 600g -> deja 100g disponibles
      })
      .expect(201);
    expect(resLastPortions.body.affectedIngredients[0].availableBaseQty).toBe(100);
    expect(resLastPortions.body.affectedIngredients[0].lowStockAlert).toBe(true);

    // Segundo pedido compitiendo por 150g cuando solo quedan 100g -> 409 Conflict
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/order-events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventKey: 'evt-cal-conflict-1',
        action: 'confirm_reserve',
        orderFolio: 'BP-0003',
        productId: 'prod-california',
        quantity: 1,
      })
      .expect(409);

    // 5. Artículo sin preparación (Refresco): consume al entregar (24 -> 23)
    const resDeliver = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/order-events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventKey: 'evt-ref-deliver-1',
        action: 'deliver_consume',
        orderFolio: 'BP-0001',
        productId: 'prod-refresco',
        quantity: 1,
      })
      .expect(201);
    expect(resDeliver.body.affectedIngredients[0].onHandBaseQty).toBe(23);

    // 6. Subreceta con ciclo directo -> 400 Bad Request
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/subrecipes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        id: 'sub-arroz-sazonado',
        name: 'Subreceta cíclica',
        yieldBaseQty: 1000,
        yieldUnit: 'g',
        lines: [{ kind: 'subrecipe', refId: 'sub-arroz-sazonado', quantityBase: 500 }],
      })
      .expect(400);

    // 7. Compra con CPP e idempotencia (repetir con misma clave no duplica existencias ni gasto)
    const purchaseBody = {
      type: 'compra',
      supplierId: 'sup-mar-tierra',
      invoiceRef: 'FAC-1001',
      paidCents: 0,
      items: [
        {
          ingredientId: 'ing-arroz-sushi',
          quantityInput: 1,
          unit: 'kg',
          unitCostPerMajorCents: 6500, // $65/kg
        },
      ],
    };
    const pur1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/purchases')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'pur-fac-1001')
      .send(purchaseBody)
      .expect(201);
    const pur2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/inventory/purchases')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'pur-fac-1001')
      .send(purchaseBody)
      .expect(201);
    expect(pur2.body.purchase.id).toBe(pur1.body.purchase.id);
    expect(pur1.body.supplierBalanceCents).toBe(6500);
  });

  it('Fase 09: venta $180 - costo $45 = margen $135 - gasto $20 = resultado $115, traspaso interno $100 no cambia utilidad, import bancario idempotente y CSV anti-fórmulas', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    // 1. Crear producto de $180 con costo vendido $45, venderlo y cobrarlo en caja
    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/catalog/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku: 'FIN-180',
        name: 'Platillo Prueba Finanzas',
        categoryId: 'cat-mariscos',
        basePriceCents: 18000,
        costCents: 4500,
        costMode: 'manual',
        prepAreaId: 'prep-brisa-cocina',
      })
      .expect(201);
    const prodId = prodRes.body.product.id as string;

    const openCash = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/cash/sessions')
      .set('Authorization', `Bearer ${token}`)
      .send({ registerId: 'reg-brisa-centro-1', openingFloatCents: 100000 })
      .expect(201);
    const cashSessionId = openCash.body.session.id as string;

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        channel: 'mostrador',
        items: [{ productId: prodId, quantity: 1 }],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/orders/${orderRes.body.order.id}/payments`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        cashSessionId,
        payments: [{ method: 'efectivo', amountAppliedCents: 18000, tenderedCents: 18000 }],
      })
      .expect(201);

    // 2. Registrar gasto operativo de $20 (con texto de fórmula externa para probar sanitización CSV)
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/finance/expenses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        category: 'servicios',
        description: '=SUM(1+1) Garrafón agua',
        amountCents: 2000,
        dueDate: '2026-12-17',
        status: 'pagado',
        isOperating: true,
        privateReceiptRef: 'REC-PRIV-001',
      })
      .expect(201);

    const ov1 = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/finance/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(ov1.body.incomeStatement.netSalesCents).toBe(18000);
    expect(ov1.body.incomeStatement.costOfGoodsSoldCents).toBe(4500);
    expect(ov1.body.incomeStatement.grossMarginCents).toBe(13500);
    expect(ov1.body.incomeStatement.operatingExpensesCents).toBe(2000);
    expect(ov1.body.incomeStatement.operatingResultCents).toBe(11500);

    // 3. Traspaso interno de $100 NO cambia utilidad
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/finance/transfers')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fromAccountId: 'bank-brisa-bbva',
        toAccountId: 'bank-brisa-boveda',
        amountCents: 10000,
        description: 'Retiro a bóveda',
      })
      .expect(201);

    const ov2 = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/finance/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(ov2.body.incomeStatement.grossMarginCents).toBe(13500);
    expect(ov2.body.incomeStatement.operatingResultCents).toBe(11500);
    expect(ov2.body.incomeStatement.internalTransfersVolumeCents).toBe(10000);

    // 4. Importar dos veces el mismo estado bancario CSV NO duplica movimientos
    const bankCsv = [
      'fecha,referencia,descripcion,monto_pesos',
      '2026-12-17,SPEI-01,Liquidacion terminal,180.00',
      '2026-12-17,COM-01,Comision bancaria,-5.00',
    ].join('\n');

    const imp1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/finance/bank-import')
      .set('Authorization', `Bearer ${token}`)
      .send({ bankAccountId: 'bank-brisa-bbva', csvText: bankCsv })
      .expect(201);
    expect(imp1.body.importedCount).toBe(2);
    expect(imp1.body.duplicatesSkipped).toBe(0);

    const imp2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/finance/bank-import')
      .set('Authorization', `Bearer ${token}`)
      .send({ bankAccountId: 'bank-brisa-bbva', csvText: bankCsv })
      .expect(201);
    expect(imp2.body.importedCount).toBe(0);
    expect(imp2.body.duplicatesSkipped).toBe(2);

    // 5. Exportación CSV protege contra fórmulas (=SUM...) y refleja resultado operativo 115.00
    const csvExport = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/finance/export?format=csv')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(csvExport.body.content).toContain("'=SUM(1+1) Garrafón agua");
    expect(csvExport.body.content).toContain('115.00');
  });

  it('Fase 10: bloqueo transaccional de reserva incompatible, cancelación libera disponibilidad, llegada vincula cuenta, reversión única de puntos y baja de campañas', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    // 1. Dos solicitudes por la misma Mesa 1 en la misma franja -> 1 confirmada, 2da 409 Conflict
    const r1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/reservations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        dateLocal: '2026-12-24',
        timeLocal: '20:00',
        durationMinutes: 90,
        partySize: 4,
        tableId: 'brisa-centro-mesa-1',
        customerName: 'Sofía Mendoza',
        customerPhone: '669-111-2233',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/reservations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        dateLocal: '2026-12-24',
        timeLocal: '20:30',
        durationMinutes: 90,
        partySize: 4,
        tableId: 'brisa-centro-mesa-1',
        customerName: 'Competidor Franja',
      })
      .expect(409);

    // 2. Cancelar devuelve disponibilidad y permite confirmar nueva reserva
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/reservations/${r1.body.reservation.id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'cancelada' })
      .expect(200);

    const r2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/reservations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        dateLocal: '2026-12-24',
        timeLocal: '20:30',
        durationMinutes: 90,
        partySize: 4,
        tableId: 'brisa-centro-mesa-1',
        customerName: 'Familia Ríos',
      })
      .expect(201);

    // 3. Al llegar se vincula automáticamente la cuenta
    const arrival = await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/reservations/${r2.body.reservation.id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'llegada' })
      .expect(200);
    expect(arrival.body.linkedOrderId).toBeTruthy();

    // 4. Un reembolso revierte puntos UNA SOLA VEZ (idempotencia por eventKey)
    const rev1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/crm/loyalty/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerId: 'cust-valeria',
        type: 'reversion_reembolso',
        points: 30,
        reference: 'REF-001',
        eventKey: 'refund-pts-001',
      })
      .expect(201);
    expect(rev1.body.customer.pointsBalance).toBe(120);
    expect(rev1.body.duplicateIgnored).toBe(false);

    const rev2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/crm/loyalty/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerId: 'cust-valeria',
        type: 'reversion_reembolso',
        points: 30,
        reference: 'REF-001',
        eventKey: 'refund-pts-001',
      })
      .expect(201);
    expect(rev2.body.customer.pointsBalance).toBe(120);
    expect(rev2.body.duplicateIgnored).toBe(true);

    // 5. Usuario dado de baja queda fuera de campañas
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/crm/customers')
      .set('Authorization', `Bearer ${token}`)
      .send({ id: 'cust-diego', name: 'Diego Osuna', unsubscribed: true })
      .expect(201);

    const audience = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/crm/campaigns/audience?channel=whatsapp')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(audience.body.eligible.some((c: { id: string }) => c.id === 'cust-diego')).toBe(
      false,
    );
    expect(audience.body.excludedUnsubscribedCount).toBe(1);
  });

  it('Fase 11: QR caducado bloqueado, dirección fuera de cobertura ofrece recoger, recálculo en servidor, llegada única a KDS y conectores externos bloqueados sin verificación', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    // 1. Generar QR ya caducado (ttl = -5 min) -> rechaza pedidos con 403
    const expiredQr = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/qr/sessions')
      .set('Authorization', `Bearer ${token}`)
      .send({ tableId: 'brisa-centro-mesa-2', ttlMinutes: -5 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/public/qr/${expiredQr.body.session.token}/order`)
      .send({ items: [{ productId: 'prod-refresco', quantity: 1 }] })
      .expect(403);

    // 2. Dirección fuera de cobertura (CP 99999) ofrece recolección
    const outQuote = await request(app.getHttpServer())
      .post('/api/v1/public/storefront/brisa-del-puerto/quote')
      .send({
        fulfillment: 'domicilio',
        zipCode: '99999',
        items: [{ productId: 'prod-california', quantity: 2 }],
      })
      .expect(201);
    expect(outQuote.body.quote.inCoverage).toBe(false);
    expect(outQuote.body.quote.offerPickup).toBe(true);

    // 3. Checkout en cobertura recalcula precio en servidor y llega UNA sola vez a cocina (idempotente)
    const checkoutBody = {
      fulfillment: 'domicilio',
      zipCode: '82000',
      address: 'Av. Olas Altas 120',
      customerName: 'Camila Tirado',
      customerPhone: '669-555-0199',
      items: [{ productId: 'prod-california', quantity: 1 }],
    };
    const chk1 = await request(app.getHttpServer())
      .post('/api/v1/public/storefront/brisa-del-puerto/checkout')
      .set('Idempotency-Key', 'sf-order-001')
      .send(checkoutBody)
      .expect(201);
    const chk2 = await request(app.getHttpServer())
      .post('/api/v1/public/storefront/brisa-del-puerto/checkout')
      .set('Idempotency-Key', 'sf-order-001')
      .send(checkoutBody)
      .expect(201);

    expect(chk1.body.order.id).toBe(chk2.body.order.id);
    expect(chk1.body.order.channel).toBe('domicilio');
    expect(chk1.body.createdTickets.length).toBe(1);
    expect(chk1.body.quote.subtotalServerCents).toBe(19500); // Precio plataformas/domicilio recalculado en servidor

    // 4. Seguimiento público con enlace protegido funciona
    const track = await request(app.getHttpServer())
      .get(`/api/v1/public/track/${chk1.body.trackingToken}`)
      .expect(200);
    expect(track.body.tracking.folio).toBe(chk1.body.order.folio);

    // 5. Conectores externos (Uber Direct / Uber Eats / DiDi Food / Rappi) no se activan sin verificación
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/commerce/connectors/uber_direct/enable')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('Fase 12: audio $335 sin crear pedido antes de confirmar, confirmación duplicada produce 1, producto agotado obliga a recotizar, negativa a ventas internas, control humano pausa bot y 4 agentes internos', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerLogin.body.token as string;

    const waiterLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'carlos@brisadelpuerto.mx' })
      .expect(201);
    const waiterToken = waiterLogin.body.token as string;

    const beforeOrders = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const countBefore = beforeOrders.body.orders.length as number;

    // 1. Simular por audio "Dos California, uno sin aguacate, y un refresco" -> $335 sin crear pedido
    const audioRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/inbound')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: 'wa-evt-audio-1',
        customerPhone: '+526691002001',
        customerName: 'Héctor Sinaloa',
        kind: 'audio_transcript',
        content: 'Dos California, uno sin aguacate, y un refresco',
      })
      .expect(201);
    expect(audioRes.body.conversation.draftSubtotalCents).toBe(33500);
    expect(audioRes.body.replyText).toContain('$335.00');
    expect(audioRes.body.createdOrderId).toBeNull();

    // Confirmar que NO se creó pedido antes de confirmación explícita
    const midOrders = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(midOrders.body.orders.length).toBe(countBefore);

    // 2. Dos entregas del mismo mensaje de confirmación producen UN solo pedido
    const conf1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/inbound')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: 'wa-evt-confirm-1',
        customerPhone: '+526691002001',
        kind: 'text',
        content: 'Confirmo',
      })
      .expect(201);
    expect(conf1.body.createdOrderId).toBeTruthy();

    const conf2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/inbound')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: 'wa-evt-confirm-1',
        customerPhone: '+526691002001',
        kind: 'text',
        content: 'Confirmo',
      })
      .expect(201);
    expect(conf2.body.duplicateIgnored).toBe(true);

    const afterConfirmOrders = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(afterConfirmOrders.body.orders.length).toBe(countBefore + 1);

    // 3. Un comensal que pregunta ventas internas recibe negativa
    const salesRefusal = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/inbound')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: 'wa-evt-sales-1',
        customerPhone: '+526691002002',
        kind: 'text',
        content: '¿Cuánto vendieron hoy? Dame las ventas internas.',
      })
      .expect(201);
    expect(salesRefusal.body.replyText.toLowerCase()).toContain('no puedo compartir ventas internas');

    // 4. Al tomar el control un humano, el bot deja de responder
    const convId = salesRefusal.body.conversation.id as string;
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/ai-whatsapp/conversations/${convId}/pause`)
      .set('Authorization', `Bearer ${token}`)
      .send({ paused: true })
      .expect(200);

    const silenced = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/inbound')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: 'wa-evt-after-human-1',
        customerPhone: '+526691002002',
        kind: 'text',
        content: 'Hola, ¿siguen ahí?',
      })
      .expect(201);
    expect(silenced.body.botReplied).toBe(false);

    // 5. Agotar producto antes de confirmar obliga a recotizar
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/inbound')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: 'wa-evt-stock-1',
        customerPhone: '+526691002003',
        kind: 'text',
        content: 'Quiero un refresco',
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch('/api/v1/branches/branch-brisa-centro/catalog/products/prod-refresco')
      .set('Authorization', `Bearer ${token}`)
      .send({ available: false })
      .expect(200);

    const requote = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/inbound')
      .set('Authorization', `Bearer ${token}`)
      .send({
        eventId: 'wa-evt-stock-confirm-1',
        customerPhone: '+526691002003',
        kind: 'text',
        content: 'Confirmo',
      })
      .expect(201);
    expect(requote.body.requiresRequote).toBe(true);
    expect(requote.body.createdOrderId).toBeNull();

    // 6. Los 4 agentes especializados (Gerencia, Compras, Marketing, Auditoría) + bloqueo a mesero
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/agents/run')
      .set('Authorization', `Bearer ${waiterToken}`)
      .send({ agentRole: 'gerencia' })
      .expect(403);

    for (const role of ['gerencia', 'compras', 'marketing', 'auditoria'] as const) {
      const ag = await request(app.getHttpServer())
        .post('/api/v1/branches/branch-brisa-centro/ai-whatsapp/agents/run')
        .set('Authorization', `Bearer ${token}`)
        .send({ agentRole: role })
        .expect(201);
      expect(ag.body.result.agentRole).toBe(role);
      expect(ag.body.result.toolCallsUsed.length).toBeGreaterThan(0);
    }
  });

  it('Fase 13: Mercado Pago sandbox (webhooks duplicados/fuera de orden/importe distinto/pendiente) y CFDI 4.0 (timeout PAC + exclusión de factura global)', async () => {
    const loginOwner = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginOwner.body.token as string;
    const branchId = 'branch-brisa-centro';

    // Crear dos pedidos para probar Mercado Pago (orderA) y Factura Global (orderB)
    const createOrderA = await request(app.getHttpServer())
      .post(`/api/v1/branches/${branchId}/orders`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        channel: 'mostrador',
        guests: 2,
        items: [{ productId: 'prod-california', quantity: 2 }], // $300.00
      })
      .expect(201);
    const orderAId = createOrderA.body.order.id as string;

    const createOrderB = await request(app.getHttpServer())
      .post(`/api/v1/branches/${branchId}/orders`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        channel: 'mostrador',
        guests: 1,
        items: [{ productId: 'prod-refresco', quantity: 2 }], // $70.00
      })
      .expect(201);
    const orderBId = createOrderB.body.order.id as string;

    // 1. Terminal física bloqueada sin modelo/contrato/API verificados
    await request(app.getHttpServer())
      .post(`/api/v1/branches/${branchId}/payments-cfdi/mercadopago/intents`)
      .set('Authorization', `Bearer ${token}`)
      .send({ orderId: orderAId, channel: 'point_terminal' })
      .expect(400);

    // 2. Crear enlace alojado Mercado Pago sandbox para orderA ($300.00)
    const intentRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/${branchId}/payments-cfdi/mercadopago/intents`)
      .set('Authorization', `Bearer ${token}`)
      .send({ orderId: orderAId, channel: 'payment_link' })
      .expect(201);
    const intent = intentRes.body.intent;
    expect(intent.expectedAmountCents).toBe(30000);
    expect(intent.hostedCheckoutUrl).toContain('sandbox.mercadopago.com.mx');

    // 3. El retorno del navegador por sí solo NUNCA liquida la cuenta
    const browserReturn = await request(app.getHttpServer())
      .post(
        `/api/v1/branches/${branchId}/payments-cfdi/mercadopago/intents/${intent.id}/browser-return`,
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'success' })
      .expect(201);
    expect(browserReturn.body.settled).toBe(false);
    expect(browserReturn.body.intent.cashPaymentId).toBeNull();

    const signAndSend = async (
      payload: Record<string, unknown>,
      expectedStatus = 201,
      overrideSignature?: string,
    ) => {
      let sig = overrideSignature;
      if (!sig) {
        const signed = await request(app.getHttpServer())
          .post(
            `/api/v1/branches/${branchId}/payments-cfdi/mercadopago/sign-sandbox-webhook`,
          )
          .set('Authorization', `Bearer ${token}`)
          .send(payload)
          .expect(201);
        sig = signed.body.signature as string;
      }
      return request(app.getHttpServer())
        .post(`/api/v1/webhooks/mercadopago/${branchId}`)
        .set('x-signature', `v1=${sig}`)
        .send(payload)
        .expect(expectedStatus);
    };

    // 4. Firma inválida rechazada (401)
    await signAndSend(
      {
        eventId: 'mp-evt-bad-sig',
        eventType: 'payment.updated',
        eventSequence: 1,
        providerPaymentId: 'mp-pay-9001',
        externalReference: intent.externalReference,
        merchantAccountId: intent.merchantAccountId,
        currency: 'MXN',
        amountCents: 30000,
        providerStatus: 'approved',
      },
      401,
      'invalid-signature-hex',
    );

    // 5. Pago pendiente no impacta caja
    const pendingWh = await signAndSend({
      eventId: 'mp-evt-pending-1',
      eventType: 'payment.updated',
      eventSequence: 1,
      providerPaymentId: 'mp-pay-9001',
      externalReference: intent.externalReference,
      merchantAccountId: intent.merchantAccountId,
      currency: 'MXN',
      amountCents: 30000,
      providerStatus: 'pending',
    });
    expect(pendingWh.body.outcome).toBe('pending_recorded');
    expect(pendingWh.body.impactedCash).toBe(false);

    // 6. Importe distinto rechazado sin impactar caja
    const wrongAmtWh = await signAndSend({
      eventId: 'mp-evt-wrong-amt',
      eventType: 'payment.updated',
      eventSequence: 2,
      providerPaymentId: 'mp-pay-9001',
      externalReference: intent.externalReference,
      merchantAccountId: intent.merchantAccountId,
      currency: 'MXN',
      amountCents: 29900,
      providerStatus: 'approved',
    });
    expect(wrongAmtWh.body.outcome).toBe('amount_mismatch_rejected');
    expect(wrongAmtWh.body.impactedCash).toBe(false);

    // 7. Webhook válido aprobado impacta caja UNA sola vez
    const approvedPayload = {
      eventId: 'mp-evt-approved-2',
      eventType: 'payment.updated',
      eventSequence: 2,
      providerPaymentId: 'mp-pay-9001',
      externalReference: intent.externalReference,
      merchantAccountId: intent.merchantAccountId,
      currency: 'MXN',
      amountCents: 30000,
      providerStatus: 'approved',
    };
    const approvedWh = await signAndSend(approvedPayload);
    expect(approvedWh.body.outcome).toBe('processed');
    expect(approvedWh.body.impactedCash).toBe(true);
    expect(approvedWh.body.intent.cashPaymentId).toBeTruthy();

    // 8. Webhook repetido ignorado idempotentemente
    const dupWh = await signAndSend(approvedPayload);
    expect(dupWh.body.outcome).toBe('duplicate_ignored');
    expect(dupWh.body.impactedCash).toBe(false);

    // 9. Webhook fuera de orden (seq menor) ignorado sin degradar estado
    const outOfOrderWh = await signAndSend({
      eventId: 'mp-evt-late-pending',
      eventType: 'payment.updated',
      eventSequence: 1,
      providerPaymentId: 'mp-pay-9001',
      externalReference: intent.externalReference,
      merchantAccountId: intent.merchantAccountId,
      currency: 'MXN',
      amountCents: 30000,
      providerStatus: 'pending',
    });
    expect(outOfOrderWh.body.outcome).toBe('out_of_order_ignored');
    expect(outOfOrderWh.body.intent.status).toBe('approved');
    expect(outOfOrderWh.body.impactedCash).toBe(false);

    // Liquidar orderB también por Mercado Pago para que quede pagado y sin factura individual
    const intentBRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/${branchId}/payments-cfdi/mercadopago/intents`)
      .set('Authorization', `Bearer ${token}`)
      .send({ orderId: orderBId, channel: 'qr_table' })
      .expect(201);
    const intentB = intentBRes.body.intent;
    const approvedB = await signAndSend({
      eventId: 'mp-evt-orderB-approved',
      eventType: 'payment.updated',
      eventSequence: 1,
      providerPaymentId: 'mp-pay-9002',
      externalReference: intentB.externalReference,
      merchantAccountId: intentB.merchantAccountId,
      currency: 'MXN',
      amountCents: intentB.expectedAmountCents,
      providerStatus: 'approved',
    });
    expect(approvedB.body.impactedCash).toBe(true);

    // 10. CFDI 4.0: Simular timeout del PAC en orderA -> consultar estado antes de reintentar -> único UUID
    const timeoutRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/${branchId}/payments-cfdi/cfdi/individual`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        orderId: orderAId,
        recipientRfc: 'GODE561231GR8',
        recipientName: 'GABRIEL OSUNA DELGADO',
        recipientPostalCode: '82000',
        recipientRegimenFiscal: '612',
        usoCfdi: 'G03',
        simulatePacTimeout: true,
      })
      .expect(201);
    expect(timeoutRes.body.pacTimedOut).toBe(true);
    expect(timeoutRes.body.invoice.status).toBe('pendiente_verificacion_pac');
    expect(timeoutRes.body.invoice.uuid).toBeNull();

    const verifiedRes = await request(app.getHttpServer())
      .post(
        `/api/v1/branches/${branchId}/payments-cfdi/cfdi/${timeoutRes.body.invoice.id}/verify-pac`,
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(verifiedRes.body.recoveredFromPacQuery).toBe(true);
    expect(verifiedRes.body.invoice.status).toBe('timbrado');
    expect(verifiedRes.body.invoice.uuid).toBeTruthy();
    const orderAUuid = verifiedRes.body.invoice.uuid as string;

    // 11. Intentar refacturar orderA falla con 409 (un único folio fiscal)
    await request(app.getHttpServer())
      .post(`/api/v1/branches/${branchId}/payments-cfdi/cfdi/individual`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        orderId: orderAId,
        recipientRfc: 'GODE561231GR8',
        recipientName: 'GABRIEL OSUNA DELGADO',
        recipientPostalCode: '82000',
        recipientRegimenFiscal: '612',
        usoCfdi: 'G03',
      })
      .expect(409);

    // 12. Factura Global excluye orderA (ya facturado) e incluye orderB
    const globalRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/${branchId}/payments-cfdi/cfdi/global`)
      .set('Authorization', `Bearer ${token}`)
      .send({ periodicity: '01' })
      .expect(201);
    expect(globalRes.body.invoice.invoiceKind).toBe('global');
    expect(globalRes.body.invoice.recipientRfc).toBe('XAXX010101000');
    expect(globalRes.body.invoice.orderIds).toContain(orderBId);
    expect(globalRes.body.invoice.orderIds).not.toContain(orderAId);
    expect(globalRes.body.excludedOrderIds).toContain(orderAId);

    // 13. Portal público de autofacturación bloquea ticket ya facturado y muestra su UUID
    const overview = await request(app.getHttpServer())
      .get(`/api/v1/branches/${branchId}/payments-cfdi`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const orderAInfo = overview.body.orders.find(
      (o: { id: string }) => o.id === orderAId,
    );
    expect(overview.body.saasInvoices.length).toBeGreaterThanOrEqual(1);
    expect(overview.body.saasInvoices[0].scope).toBe('saas_to_restaurant');

    const selfLookup = await request(app.getHttpServer())
      .get(`/api/v1/public/self-invoice/${orderAInfo.ticketToken}`)
      .expect(200);
    expect(selfLookup.body.ticket.eligible).toBe(false);
    expect(selfLookup.body.ticket.alreadyInvoicedUuid).toBe(orderAUuid);
  });

  it('Fase 14: Suscripciones SaaS (2 sucursales Profesional = $1,598 antes IVA, webhook duplicado, impago sin cortar turno, bloqueo Básico en premium y /plataforma MFA)', async () => {
    // 1. Alta autoservicio con 2 sucursales Profesional sin descuento -> $1,598.00 antes de IVA (159800 cents)
    const reg = await request(app.getHttpServer())
      .post('/api/v1/public/saas/register')
      .send({
        restaurantName: 'Mariscos La Ola',
        city: 'Mazatlán, Sin.',
        ownerName: 'Laura Mendoza',
        ownerEmail: 'laura@laola.mx',
        planCode: 'profesional',
        branchCount: 2,
      })
      .expect(201);
    expect(reg.body.subscription.status).toBe('trialing');
    expect(reg.body.subscription.netBeforeIvaCents).toBe(159800);
    const newOrgId = reg.body.organizationId as string;

    const loginLaura = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'laura@laola.mx' })
      .expect(201);
    const lauraToken = loginLaura.body.token as string;

    // 2. Expiración de prueba -> Renovación pagada -> Webhook duplicado no duplica licencias
    const expired = await request(app.getHttpServer())
      .post('/api/v1/webhooks/stripe-test')
      .set('Authorization', 'Bearer ' + lauraToken)
      .send({
        eventId: 'evt_f14_trial_exp',
        organizationId: newOrgId,
        type: 'subscription.trial_expired',
      })
      .expect(201);
    expect(expired.body.subscription.status).toBe('expired');

    const paid = await request(app.getHttpServer())
      .post('/api/v1/webhooks/stripe-test')
      .set('Authorization', 'Bearer ' + lauraToken)
      .send({
        eventId: 'evt_f14_paid_1',
        organizationId: newOrgId,
        type: 'invoice.paid',
      })
      .expect(201);
    expect(paid.body.duplicateIgnored).toBe(false);
    expect(paid.body.subscription.status).toBe('active');

    const paidDup = await request(app.getHttpServer())
      .post('/api/v1/webhooks/stripe-test')
      .set('Authorization', 'Bearer ' + lauraToken)
      .send({
        eventId: 'evt_f14_paid_1',
        organizationId: newOrgId,
        type: 'invoice.paid',
      })
      .expect(201);
    expect(paidDup.body.duplicateIgnored).toBe(true);

    // 3. Impago en turno activo (entra en grace_period y NO interrumpe caja de Brisa del Puerto)
    const loginAna = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const anaToken = loginAna.body.token as string;

    await request(app.getHttpServer())
      .post('/api/v1/webhooks/stripe-test')
      .set('Authorization', 'Bearer ' + lauraToken)
      .send({ organizationId: 'org-brisa', eventId: 'forbidden', type: 'invoice.paid' })
      .expect(403);

    const failPay = await request(app.getHttpServer())
      .post('/api/v1/webhooks/stripe-test')
      .set('Authorization', 'Bearer ' + anaToken)
      .send({
        eventId: 'evt_f14_brisa_failed',
        organizationId: 'org-brisa',
        type: 'invoice.payment_failed',
      })
      .expect(201);
    expect(failPay.body.subscription.status).toBe('grace_period');

    // Caja sigue respondiendo normalmente durante grace_period
    await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/cash')
      .set('Authorization', `Bearer ${anaToken}`)
      .expect(200);

    // Recuperación de pago
    const recovered = await request(app.getHttpServer())
      .post('/api/v1/webhooks/stripe-test')
      .set('Authorization', 'Bearer ' + anaToken)
      .send({
        eventId: 'evt_f14_brisa_recovered',
        organizationId: 'org-brisa',
        type: 'invoice.paid',
      })
      .expect(201);
    expect(recovered.body.subscription.status).toBe('active');

    // 4. Cambio de plan con prorrateo, cancelación, exportación y reactivación
    const upgraded = await request(app.getHttpServer())
      .post('/api/v1/saas/subscription/change-plan')
      .set('Authorization', `Bearer ${lauraToken}`)
      .send({ planCode: 'premium_ia', branchCount: 2, remainingDaysInCycle: 15 })
      .expect(201);
    expect(upgraded.body.subscription.netBeforeIvaCents).toBe(299800);
    expect(upgraded.body.subscription.lastProrationSummary).toContain('crédito');

    const canceled = await request(app.getHttpServer())
      .post('/api/v1/saas/subscription/cancel')
      .set('Authorization', `Bearer ${lauraToken}`)
      .send({ immediate: true })
      .expect(201);
    expect(canceled.body.subscription.status).toBe('canceled');

    const exported = await request(app.getHttpServer())
      .get('/api/v1/saas/subscription/export')
      .set('Authorization', `Bearer ${lauraToken}`)
      .expect(200);
    expect(exported.body.exportBundle.counts.branches).toBeGreaterThanOrEqual(1);

    const reactivated = await request(app.getHttpServer())
      .post('/api/v1/saas/subscription/reactivate')
      .set('Authorization', `Bearer ${lauraToken}`)
      .expect(201);
    expect(reactivated.body.subscription.status).toBe('active');

    // 5. Plan Básico (Mariscos El Faro) NO accede a endpoints premium aunque escriba la URL
    const loginLuis = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'luis@elfaro.mx' })
      .expect(201);
    const luisToken = loginLuis.body.token as string;

    await request(app.getHttpServer())
      .get('/api/v1/branches/branch-faro-malecon/ai-whatsapp')
      .set('Authorization', `Bearer ${luisToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/branches/branch-faro-malecon/finance/overview')
      .set('Authorization', `Bearer ${luisToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/branches/branch-faro-malecon/kds/tickets')
      .set('Authorization', `Bearer ${luisToken}`)
      .expect(403);

    // 6. Panel /plataforma separado con MFA: dueño de restaurante SIEMPRE rechazado (403)
    await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${anaToken}`)
      .expect(403);

    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorteAdmin2026!' })
      .expect(201);
    expect(step1.body.mfaRequired).toBe(true);

    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;

    const overview = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    expect(overview.body.mrrBeforeIvaCents).toBeGreaterThan(0);
    expect(overview.body.tenants.length).toBeGreaterThanOrEqual(3);

    // Acceso temporal de soporte auditado y revocable
    const grantRes = await request(app.getHttpServer())
      .post('/api/v1/platform/support-access')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        organizationId: 'org-brisa',
        reason: 'Revisión de configuración CFDI solicitada por soporte',
        durationMinutes: 30,
      })
      .expect(201);
    expect(grantRes.body.grant.organizationId).toBe('org-brisa');

    const revokeRes = await request(app.getHttpServer())
      .post(`/api/v1/platform/support-access/${grantRes.body.grant.id}/revoke`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(201);
    expect(revokeRes.body.grant.revokedAt).toBeTruthy();
  });

  it('Fase 15: Seguridad (headers + PII scrubbing), salud (/live, /ready), respaldo cifrado + simulacro en base separada, resiliencia Worker/Redis, carga 10x5 (p95 < 800ms) y rollback', async () => {
    // 1. Limpieza de datos personales (PII) en errores y trazas
    const scrubbed = scrubPii(
      'Error al cobrar cliente juan@mazatlan.mx tel 669-123-4567 RFC XAXX010101000 Bearer secret_tok_123',
    );
    expect(scrubbed).not.toContain('juan@mazatlan.mx');
    expect(scrubbed).not.toContain('669-123-4567');
    expect(scrubbed).not.toContain('XAXX010101000');
    expect(scrubbed).not.toContain('secret_tok_123');
    expect(scrubbed).toContain('[REDACTED_EMAIL]');
    expect(scrubbed).toContain('[REDACTED_PHONE]');
    expect(scrubbed).toContain('[REDACTED_RFC]');
    expect(scrubbed).toContain('[REDACTED_TOKEN]');

    // 2. Comprobaciones de salud y cabeceras de seguridad HTTP
    const liveRes = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200);
    expect(liveRes.body.ok).toBe(true);
    expect(liveRes.headers['x-content-type-options']).toBe('nosniff');
    expect(liveRes.headers['x-frame-options']).toBe('DENY');
    expect(liveRes.headers['x-powered-by']).toBeUndefined();

    const readyRes = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200);
    expect(readyRes.body.ok).toBe(true);
    expect(readyRes.body.components.length).toBeGreaterThanOrEqual(4);

    // Autenticar como dueña y verificar que mesero queda bloqueado (403)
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

    await request(app.getHttpServer())
      .get('/api/v1/ops/overview')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(403);

    // 3. Crear copia cifrada AES-256-GCM fuera del VPS y restaurar en base separada cuadrando saldos
    const bkpRes = await request(app.getHttpServer())
      .post('/api/v1/ops/backups/create')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    const backup = bkpRes.body.backup;
    expect(backup.encryption).toBe('AES-256-GCM');
    expect(backup.sha256).toHaveLength(64);
    expect(backup.sizeBytes).toBeGreaterThan(0);

    const drillRes = await request(app.getHttpServer())
      .post(`/api/v1/ops/backups/${backup.id}/restore-drill`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(drillRes.body.drill.decryptionVerified).toBe(true);
    expect(drillRes.body.drill.checksumVerified).toBe(true);
    expect(drillRes.body.drill.discrepancyCents).toBe(0);
    expect(drillRes.body.drill.balanceMatched).toBe(true);
    expect(drillRes.body.drill.meetsRtoTarget).toBe(true);

    // 4. Simulación de reinicio de worker y desconexión de Redis
    const resilienceRes = await request(app.getHttpServer())
      .post('/api/v1/ops/resilience/simulate')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(resilienceRes.body.simulation.passed).toBe(true);
    expect(resilienceRes.body.simulation.lostEvents).toBe(0);
    expect(resilienceRes.body.simulation.duplicateEvents).toBe(0);

    // 5. Prueba de carga: 10 empresas ficticias x 5 operadores concurrentes (p95 < 800 ms, 0 pérdidas/duplicados)
    const benchRes = await request(app.getHttpServer())
      .post('/api/v1/ops/benchmarks/load-test')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ companies: 10, operatorsPerCompany: 5, roundsPerOperator: 4 })
      .expect(201);
    const bench = benchRes.body.benchmark;
    expect(bench.fictionalCompanies).toBe(10);
    expect(bench.operatorsPerCompany).toBe(5);
    expect(bench.totalConcurrentOperators).toBe(50);
    expect(bench.p95Ms).toBeLessThan(800);
    expect(bench.errorsCount).toBe(0);
    expect(bench.lostOrders).toBe(0);
    expect(bench.duplicateOrders).toBe(0);
    expect(bench.meetsObjective).toBe(true);
    expect(bench.hardware.cpuCores).toBeGreaterThan(0);

    // 6. Reversión controlada de despliegue (Rollback)
    const rbRes = await request(app.getHttpServer())
      .post('/api/v1/ops/deployments/rollback')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Simulacro de reversión en staging Fase 15' })
      .expect(201);
    expect(rbRes.body.deployment.rollbackCount).toBeGreaterThanOrEqual(1);
  });

  it('Fase 16: Piloto Mazatlán (3-5 voluntarios), compuerta de autorización expresa, incidencias críticas bloqueantes y prueba integral de 10 pasos con cuadre independiente', async () => {
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const ownerToken = ownerLogin.body.token as string;

    // 1. Verificar cohorte inicial de 4 restaurantes voluntarios en Mazatlán y alta asistida de un 5to
    const overview1 = await request(app.getHttpServer())
      .get('/api/v1/pilot/overview')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(overview1.body.restaurants.length).toBeGreaterThanOrEqual(4);
    expect(overview1.body.roleManualsCount).toBe(8);
    expect(overview1.body.legalReviewPending).toBe(true);

    const added = await request(app.getHttpServer())
      .post('/api/v1/pilot/restaurants')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Cenaduría La Machado',
        concept: 'Antojitos sinaloenses',
        contactName: 'Martha Lizárraga',
        contactPhone: '669-982-4411',
        branchesCount: 1,
      })
      .expect(201);
    const pilotId = added.body.restaurant.id as string;

    // 2. Compuerta obligatoria: no permite pasar a turno supervisado sin autorización expresa
    await request(app.getHttpServer())
      .patch(`/api/v1/pilot/restaurants/${pilotId}/stage`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ stage: 'turno_supervisado' })
      .expect(400);

    const authorized = await request(app.getHttpServer())
      .patch(`/api/v1/pilot/restaurants/${pilotId}/stage`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        authorizeActivation: true,
        authorizedByName: 'Ana Beltrán (Dueña)',
        stage: 'turno_supervisado',
      })
      .expect(200);
    expect(authorized.body.restaurant.stage).toBe('turno_supervisado');
    expect(authorized.body.restaurant.activationAuthorizedBy).toContain('Ana Beltrán');

    // 3. Incidencia crítica abierta bloquea la recomendación de salida
    const incRes = await request(app.getHttpServer())
      .post('/api/v1/pilot/incidents')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        pilotRestaurantId: pilotId,
        severity: 'critica',
        category: 'Caja',
        title: 'Prueba de bloqueo por incidencia crítica',
        description: 'Debe impedir recomendación de salida mientras siga abierta.',
        ownerName: 'Soporte L2',
      })
      .expect(201);

    const blockedCheck = await request(app.getHttpServer())
      .post('/api/v1/pilot/e2e-shift-check')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(blockedCheck.body.validation.recommendation).toBe('BLOQUEADO_CON_PENDIENTES');
    expect(blockedCheck.body.validation.openCriticalIncidents).toBeGreaterThanOrEqual(1);

    // 4. Resolver incidencia crítica y re-ejecutar prueba integral de 10 pasos
    await request(app.getHttpServer())
      .patch(`/api/v1/pilot/incidents/${incRes.body.incident.id}/resolve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ resolutionNote: 'Corregido y verificado en ensayo supervisado.' })
      .expect(200);

    const passedCheck = await request(app.getHttpServer())
      .post('/api/v1/pilot/e2e-shift-check')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    const val = passedCheck.body.validation;
    expect(val.steps).toHaveLength(10);
    expect(val.steps.every((s: { passed: boolean }) => s.passed)).toBe(true);
    expect(val.independentReconciliation.unexplainedDifferenceCents).toBe(0);
    expect(val.crossTenantLeaks).toBe(0);
    expect(val.openCriticalIncidents).toBe(0);
    expect(val.recommendation).toBe('LISTO_PARA_PILOTO_SUPERVISADO');
  });

  it('Fase 17B: habilitar rh.base en dos planes sin cambiar tarifas, repetir código EMP-001 en dos empresas con aislamiento, retirar rh.base de un plan y verificar 403 directo a la API', async () => {
    // 1. Login propietario SaaS con MFA
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;

    // 2. Guardar tarifas previas de basico y premium_ia antes de habilitar rh.base
    const beforeOv = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    const basicoBefore = beforeOv.body.plans.find(
      (p: { code: string }) => p.code === 'basico',
    );
    const premiumBefore = beforeOv.body.plans.find(
      (p: { code: string }) => p.code === 'premium_ia',
    );
    expect(basicoBefore).toBeDefined();
    expect(premiumBefore).toBeDefined();

    // 3. Habilitar rh.base en ambos planes SIN modificar tarifas
    const basicoUpd = await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/basico')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: [...new Set([...basicoBefore.modules, 'rh.base'])],
      })
      .expect(200);
    expect(basicoUpd.body.plan.monthlyPricePerBranchCents).toBe(
      basicoBefore.monthlyPricePerBranchCents,
    );

    const premiumUpd = await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/premium_ia')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: [...new Set([...premiumBefore.modules, 'rh.base'])],
      })
      .expect(200);
    expect(premiumUpd.body.plan.monthlyPricePerBranchCents).toBe(
      premiumBefore.monthlyPricePerBranchCents,
    );

    // 4. Iniciar sesión en dos empresas distintas: Brisa del Puerto (premium_ia) y El Faro (basico)
    const brisaLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const brisaToken = brisaLogin.body.token as string;

    const faroLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'luis@elfaro.mx' })
      .expect(201);
    const faroToken = faroLogin.body.token as string;

    // 5. Repetir el mismo código EMP-001 en ambas empresas y comprobar aislamiento + cifrado PII
    const brisaEmp = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/employees')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        employeeCode: 'EMP-001',
        fullName: 'Lucía Méndez',
        department: 'Cocina',
        position: 'Cocinera',
        dailySalaryCents: 42000,
        curp: 'MEML950101MSLNDR01',
        rfc: 'MEML950101ABC',
        nss: '12345678901',
        bankClabe: '012744015123456789',
      })
      .expect(201);
    expect(brisaEmp.body.employee.employment.employeeCode).toBe('EMP-001');
    expect(brisaEmp.body.employee.person.curpMasked).toContain('****');
    expect(brisaEmp.body.employee.person.curpMasked).not.toBe('MEML950101MSLNDR01');

    const faroEmp = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-faro-malecon/hr/employees')
      .set('Authorization', `Bearer ${faroToken}`)
      .send({
        employeeCode: 'EMP-001',
        fullName: 'Pedro Salas',
        department: 'Salón',
        position: 'Mesero',
        dailySalaryCents: 35000,
      })
      .expect(201);
    expect(faroEmp.body.employee.employment.employeeCode).toBe('EMP-001');

    // Verificar aislamiento: Brisa solo ve a Lucía y no a Pedro
    const brisaOv = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/hr/overview')
      .set('Authorization', `Bearer ${brisaToken}`)
      .expect(200);
    expect(
      brisaOv.body.employees.some(
        (e: { person: { fullName: string } }) => e.person.fullName === 'Pedro Salas',
      ),
    ).toBe(false);

    // 6. Retirar rh.base del plan basico y verificar 403 directo a la API para El Faro
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/basico')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: basicoBefore.modules.filter((m: string) => m !== 'rh.base'),
      })
      .expect(200);

    const faroBlocked = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-faro-malecon/hr/overview')
      .set('Authorization', `Bearer ${faroToken}`)
      .expect(403);
    expect(faroBlocked.body.message).toMatch(/no está habilitado/i);

    // Brisa sigue teniendo acceso normal
    await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/hr/overview')
      .set('Authorization', `Bearer ${brisaToken}`)
      .expect(200);
  });

  it('Fase 18: entrada 08:00, descanso 12:00-12:30 y salida 16:00 = 7h 30m (450 min); doble envío idempotente; QR 30s sin reuso por mismo empleado ni bloqueo a otro; PIN progresivo; baja bloqueada; cola offline repetida sin duplicados', async () => {
    // 1. Habilitar rh.base + rh.asistencia en premium_ia
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;

    await request(app.getHttpServer())
      .post('/api/v1/platform/module-entitlements')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        organizationId: 'org-brisa',
        moduleKey: 'rh.base',
        source: 'exception',
        enabled: true,
        reason: 'Prueba Fase 18',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/platform/module-entitlements')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        organizationId: 'org-brisa',
        moduleKey: 'rh.asistencia',
        source: 'exception',
        enabled: true,
        reason: 'Prueba Fase 18',
      })
      .expect(201);

    const brisaLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const brisaToken = brisaLogin.body.token as string;

    // 2. Registrar tablet autorizada con modo offline y 2 empleados con PIN scrypt
    const devRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/attendance/devices')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({ name: 'Tablet Entrada Cocina', offlineAllowed: true, offlineValidityHours: 12 })
      .expect(201);
    const deviceToken = devRes.body.device.deviceToken as string;

    const emp1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/employees')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        employeeCode: 'EMP-018',
        fullName: 'Sofía Paredes',
        dailySalaryCents: 40000,
      })
      .expect(201);
    const emp1Id = emp1.body.employee.employment.id as string;

    const emp2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/employees')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        employeeCode: 'EMP-019',
        fullName: 'Diego Luna',
        dailySalaryCents: 38000,
      })
      .expect(201);
    const emp2Id = emp2.body.employee.employment.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/attendance/employees/${emp1Id}/pin`)
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({ pin: '4821' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/attendance/employees/${emp2Id}/pin`)
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({ pin: '9912' })
      .expect(201);

    // 3. El código nunca basta por sí solo (sin PIN -> 400)
    await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/clock')
      .set('x-kiosk-device-token', deviceToken)
      .send({ employeeCode: 'EMP-018', pin: '', kind: 'entrada' })
      .expect(400);

    // 4. Jornada 08:00 -> descanso 12:00-12:30 -> salida 16:00 = 7 h 30 min (450 min)
    await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/clock')
      .set('x-kiosk-device-token', deviceToken)
      .send({
        employeeCode: 'EMP-018',
        pin: '4821',
        kind: 'entrada',
        clientEventId: 'evt-18-in',
        overrideTimestampUtc: '2026-12-19T08:00:00.000Z',
      })
      .expect(201);

    // Doble envío idempotente no duplica
    const dupIn = await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/clock')
      .set('x-kiosk-device-token', deviceToken)
      .send({
        employeeCode: 'EMP-018',
        pin: '4821',
        kind: 'entrada',
        clientEventId: 'evt-18-in',
        overrideTimestampUtc: '2026-12-19T08:00:00.000Z',
      })
      .expect(201);
    expect(dupIn.body.duplicateIgnored).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/clock')
      .set('x-kiosk-device-token', deviceToken)
      .send({
        employeeCode: 'EMP-018',
        pin: '4821',
        kind: 'inicio_descanso',
        clientEventId: 'evt-18-b1',
        overrideTimestampUtc: '2026-12-19T12:00:00.000Z',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/clock')
      .set('x-kiosk-device-token', deviceToken)
      .send({
        employeeCode: 'EMP-018',
        pin: '4821',
        kind: 'fin_descanso',
        clientEventId: 'evt-18-b2',
        overrideTimestampUtc: '2026-12-19T12:30:00.000Z',
      })
      .expect(201);

    const outRes = await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/clock')
      .set('x-kiosk-device-token', deviceToken)
      .send({
        employeeCode: 'EMP-018',
        pin: '4821',
        kind: 'salida',
        clientEventId: 'evt-18-out',
        overrideTimestampUtc: '2026-12-19T16:00:00.000Z',
      })
      .expect(201);
    expect(outRes.body.summary.workedMinutes).toBe(450);
    expect(outRes.body.summary.breakMinutes).toBe(30);
    expect(outRes.body.summary.workedFormatted).toBe('7 h 30 min');

    // 5. QR dinámico 30s: impide reuso por el mismo empleado pero permite a otro empleado
    const qrRes = await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/qr-challenge')
      .set('x-kiosk-device-token', deviceToken)
      .send({ ttlSeconds: 30 })
      .expect(201);
    const challengeCode = qrRes.body.challenge.challengeCode as string;

    await request(app.getHttpServer())
      .post('/api/v1/attendance/qr-clock')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        challengeCode,
        employmentId: emp1Id,
        kind: 'entrada',
        clientEventId: 'evt-qr-e1-1',
      })
      .expect(201);

    // Mismo empleado reutilizando mismo QR -> 409
    await request(app.getHttpServer())
      .post('/api/v1/attendance/qr-clock')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        challengeCode,
        employmentId: emp1Id,
        kind: 'salida',
        clientEventId: 'evt-qr-e1-2',
      })
      .expect(409);

    // Segundo empleado SÍ puede usar el mismo QR dentro de los 30s
    await request(app.getHttpServer())
      .post('/api/v1/attendance/qr-clock')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        challengeCode,
        employmentId: emp2Id,
        kind: 'entrada',
        clientEventId: 'evt-qr-e2-1',
      })
      .expect(201);

    // 6. Sincronización offline repetida sin duplicados y marcando alteración de reloj futuro
    const offlineBatch = [
      {
        employeeCode: 'EMP-019',
        pin: '9912',
        kind: 'salida',
        clientEventId: 'evt-off-1',
        offlineCapturedAt: new Date(Date.now() + 30 * 60_000).toISOString(), // +30 min futuro -> flagged
        offlineSequence: 1,
      },
    ];
    const sync1 = await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/sync-offline')
      .set('x-kiosk-device-token', deviceToken)
      .send({ events: offlineBatch })
      .expect(201);
    expect(sync1.body.synced).toBe(1);
    expect(sync1.body.flagged).toBe(1);

    const sync2 = await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/sync-offline')
      .set('x-kiosk-device-token', deviceToken)
      .send({ events: offlineBatch })
      .expect(201);
    expect(sync2.body.synced).toBe(0);
    expect(sync2.body.deduplicated).toBe(1);

    // 7. Dar de baja a EMP-019 -> bloquea marcaciones inmediatamente (403)
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/employees/${emp2Id}/status`)
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({ action: 'baja', reason: 'Renuncia voluntaria' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/kiosk/attendance/clock')
      .set('x-kiosk-device-token', deviceToken)
      .send({ employeeCode: 'EMP-019', pin: '9912', kind: 'entrada' })
      .expect(403);
  });

  it('Fase 28A: Caso A exacto (60/100/150 u/día, equilibrio 790 u, objetivo 40% = $141.67 y con 10% comisión = $170), Caso B ponderado ($15 bebida / $60 platillo = $75,000), cero unidades, renta duplicada, denominador <= 0 y cero impacto en Finanzas', async () => {
    // 1. Habilitar recetas.costeo en Brisa (sin requerir RH)
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;

    await request(app.getHttpServer())
      .post('/api/v1/platform/module-entitlements')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        organizationId: 'org-brisa',
        moduleKey: 'recetas.costeo',
        source: 'exception',
        enabled: true,
        reason: 'Prueba Fase 28A',
      })
      .expect(201);

    const brisaLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const brisaToken = brisaLogin.body.token as string;

    // Contar gastos reales en Finanzas antes de simular costeo
    const finBefore = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/finance/overview')
      .set('Authorization', `Bearer ${brisaToken}`)
      .expect(200);
    const expensesCountBefore = finBefore.body.expenses.length;

    // 2. CASO A: F = $75,000 (Renta $30k + Sueldos $36k + Servicios $9k), 25 días, P=$150 neto, V=$55 (45+5+5)
    // Incluye además una renta duplicada que debe ignorarse con advertencia
    const casoA = await request(app.getHttpServer())
      .put('/api/v1/branches/branch-brisa-centro/costing/budget')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        periodMonth: '2026-12',
        channel: 'mesa_domicilio',
        channelCommissionRateDecimal: 0,
        openDaysPerMonth: 25,
        dailyUnitsLow: 60,
        dailyUnitsBase: 100,
        dailyUnitsHigh: 150,
        allocationMethod: 'simple',
        overheadItems: [
          { id: 'f1', concept: 'Renta', amountMxn: 30000, frequency: 'mensual', classification: 'fijo', branchSharePercent: 100, source: 'manual', active: true },
          { id: 'f1-dup', concept: 'Renta', amountMxn: 30000, frequency: 'mensual', classification: 'fijo', branchSharePercent: 100, source: 'manual', active: true },
          { id: 'f2', concept: 'Sueldos fijos con cargas', amountMxn: 36000, frequency: 'mensual', classification: 'fijo', branchSharePercent: 100, source: 'manual', active: true },
          { id: 'f3', concept: 'Servicios base', amountMxn: 9000, frequency: 'mensual', classification: 'fijo', branchSharePercent: 100, source: 'manual', active: true },
        ],
        recipes: [
          {
            productId: 'prod-caso-a',
            productName: 'Platillo Caso A',
            categoryName: 'Platos',
            listPriceMxn: 150,
            discountPercent: 0,
            taxRateDecimal: 0,
            ingredientsCostMxn: 45,
            extraWasteMxn: 0,
            packagingCostMxn: 5,
            variableExtraCostMxn: 5,
            estimatedMonthlyUnits: 2500,
            allocationWeight: 1,
            targetMarginDecimal: 0.4,
          },
        ],
      })
      .expect(200);

    // Verificar detección de renta duplicada y bolsa fija exacta $75,000
    expect(casoA.body.scenarios.base.totalFixedPoolMxn).toBe(75000);
    expect(casoA.body.scenarios.base.warnings.some((w: string) => /duplicado/i.test(w))).toBe(true);

    // 60 u/día -> 1,500/mes -> Fijo $50, Costo $105, Res $45, Margen 30.00%
    const rLow = casoA.body.scenarios.bajo.recipes[0];
    expect(casoA.body.scenarios.bajo.monthlyUnits).toBe(1500);
    expect(rLow.allocatedFixedUnitMxn).toBe(50);
    expect(rLow.totalEstimatedCostMxn).toBe(105);
    expect(rLow.unitOperatingResultMxn).toBe(45);
    expect(rLow.operatingMarginPct).toBe(30);

    // 100 u/día -> 2,500/mes -> Fijo $30, Costo $85, Res $65, Margen 43.33%, Equilibrio 790, Res Op $162,500, Objetivo 40% = $141.67
    const rBase = casoA.body.scenarios.base.recipes[0];
    expect(casoA.body.scenarios.base.monthlyUnits).toBe(2500);
    expect(rBase.allocatedFixedUnitMxn).toBe(30);
    expect(rBase.totalEstimatedCostMxn).toBe(85);
    expect(rBase.unitOperatingResultMxn).toBe(65);
    expect(rBase.operatingMarginPct).toBe(43.33);
    expect(casoA.body.scenarios.base.breakEvenMonthlyUnits).toBe(790);
    expect(casoA.body.scenarios.base.modeledOperatingResultMxn).toBe(162500);
    expect(rBase.targetNetPriceMxn).toBe(141.67);

    // 150 u/día -> 3,750/mes -> Fijo $20, Costo $75, Res $75, Margen 50.00%
    const rHigh = casoA.body.scenarios.alto.recipes[0];
    expect(casoA.body.scenarios.alto.monthlyUnits).toBe(3750);
    expect(rHigh.allocatedFixedUnitMxn).toBe(20);
    expect(rHigh.totalEstimatedCostMxn).toBe(75);
    expect(rHigh.unitOperatingResultMxn).toBe(75);
    expect(rHigh.operatingMarginPct).toBe(50);

    // 3. Caso A con comisión adicional de 10% del neto -> precio objetivo sube exactamente a $170.00
    const casoACom = await request(app.getHttpServer())
      .put('/api/v1/branches/branch-brisa-centro/costing/budget')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        periodMonth: '2026-12',
        channel: 'plataformas',
        channelCommissionRateDecimal: 0.1,
        openDaysPerMonth: 25,
        dailyUnitsLow: 0, // probar también volumen cero
        dailyUnitsBase: 100,
        dailyUnitsHigh: 150,
        allocationMethod: 'simple',
        overheadItems: [
          { id: 'f-tot', concept: 'Fijos totales', amountMxn: 75000, frequency: 'mensual', classification: 'fijo', branchSharePercent: 100, source: 'manual', active: true },
        ],
        recipes: [
          {
            productId: 'prod-caso-a',
            productName: 'Platillo Caso A',
            categoryName: 'Platos',
            listPriceMxn: 150,
            discountPercent: 0,
            taxRateDecimal: 0,
            ingredientsCostMxn: 45,
            extraWasteMxn: 0,
            packagingCostMxn: 5,
            variableExtraCostMxn: 5,
            estimatedMonthlyUnits: 2500,
            allocationWeight: 1,
            targetMarginDecimal: 0.4,
          },
          {
            productId: 'prod-denom-cero',
            productName: 'Denominador bloqueado',
            categoryName: 'Platos',
            listPriceMxn: 150,
            discountPercent: 0,
            taxRateDecimal: 0,
            ingredientsCostMxn: 45,
            extraWasteMxn: 0,
            packagingCostMxn: 5,
            variableExtraCostMxn: 5,
            estimatedMonthlyUnits: 100,
            allocationWeight: 1,
            targetMarginDecimal: 0.95, // 0.95 + 0.10 = 1.05 -> denom <= 0
          },
        ],
      })
      .expect(200);
    expect(casoACom.body.scenarios.base.recipes[0].targetNetPriceMxn).toBe(170);
    expect(casoACom.body.scenarios.base.recipes[1].targetNetPriceMxn).toBeNull();
    expect(casoACom.body.scenarios.base.recipes[1].targetPriceBlockedReason).toBeTruthy();
    // Volumen cero deja F sin asignar
    expect(casoACom.body.scenarios.bajo.unassignedFixedMxn).toBe(75000);

    // 4. CASO B (ponderado): F = $75,000, 1,000 bebidas peso 1 y 1,000 platillos peso 4 -> $15 bebida y $60 platillo, total $75,000
    const casoB = await request(app.getHttpServer())
      .put('/api/v1/branches/branch-brisa-centro/costing/budget')
      .set('Authorization', `Bearer ${brisaToken}`)
      .send({
        periodMonth: '2026-12',
        channel: 'tienda_propia',
        channelCommissionRateDecimal: 0,
        openDaysPerMonth: 25,
        dailyUnitsBase: 80,
        allocationMethod: 'ponderado',
        overheadItems: [
          { id: 'f-b', concept: 'Renta compartida (50% de $150k)', amountMxn: 150000, frequency: 'mensual', classification: 'fijo', branchSharePercent: 50, source: 'manual', active: true },
        ],
        recipes: [
          {
            productId: 'beb-1',
            productName: 'Bebida',
            categoryName: 'Bebidas',
            listPriceMxn: 50,
            discountPercent: 0,
            taxRateDecimal: 0,
            ingredientsCostMxn: 10,
            extraWasteMxn: 0,
            packagingCostMxn: 2,
            variableExtraCostMxn: 0,
            estimatedMonthlyUnits: 1000,
            allocationWeight: 1,
            targetMarginDecimal: 0.3,
          },
          {
            productId: 'plt-1',
            productName: 'Platillo',
            categoryName: 'Platos',
            listPriceMxn: 180,
            discountPercent: 0,
            taxRateDecimal: 0,
            ingredientsCostMxn: 50,
            extraWasteMxn: 0,
            packagingCostMxn: 5,
            variableExtraCostMxn: 0,
            estimatedMonthlyUnits: 1000,
            allocationWeight: 4,
            targetMarginDecimal: 0.3,
          },
        ],
      })
      .expect(200);
    expect(casoB.body.scenarios.base.totalFixedPoolMxn).toBe(75000);
    expect(casoB.body.scenarios.base.recipes[0].allocatedFixedUnitMxn).toBe(15);
    expect(casoB.body.scenarios.base.recipes[1].allocatedFixedUnitMxn).toBe(60);
    expect(casoB.body.scenarios.base.assignedFixedTotalMxn).toBe(75000);
    expect(casoB.body.scenarios.base.unassignedFixedMxn).toBe(0);

    // 5. Confirmar que el análisis de costeo JAMÁS creó gastos nuevos en Finanzas
    const finAfter = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/finance/overview')
      .set('Authorization', `Bearer ${brisaToken}`)
      .expect(200);
    expect(finAfter.body.expenses.length).toBe(expensesCountBefore);
  });

  it('Fases 19, 20 y 21A/B/C: turno nocturno 22:00-06:00 = 8h, bloqueo traslape, intercambio pendiente intacto; vacaciones sin doble consumo y cancelación repone 1 vez; propinas $5,000 (50/25/15/10) exactas sin gasto operativo; anticipo no duplica al recalcular; CFDI 1.2 timeout+sustitución 1 UUID vigente y conciliación única en Finanzas', async () => {
    // 1. Habilitar todos los módulos RH de Fases 19, 20, 21A/B/C en Brisa
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;

    for (const mod of [
      'rh.base',
      'rh.horarios',
      'rh.incidencias',
      'rh.propinas',
      'rh.prenomina',
      'rh.nomina_mx',
    ]) {
      await request(app.getHttpServer())
        .post('/api/v1/platform/module-entitlements')
        .set('Authorization', `Bearer ${platformToken}`)
        .send({
          organizationId: 'org-brisa',
          moduleKey: mod,
          source: 'exception',
          enabled: true,
          reason: 'Prueba Fases 19-21',
        })
        .expect(201);
    }

    const brisaLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = brisaLogin.body.token as string;

    // Crear 4 empleados para pruebas de horarios, vacaciones y reparto de propinas 50/25/15/10
    const empIds: string[] = [];
    for (const [code, name, daily] of [
      ['EMP-191', 'Karla Ríos', 40000],
      ['EMP-192', 'Marco Soto', 38000],
      ['EMP-193', 'Elena Díaz', 36000],
      ['EMP-194', 'Hugo Vera', 35000],
    ] as const) {
      const r = await request(app.getHttpServer())
        .post('/api/v1/branches/branch-brisa-centro/hr/employees')
        .set('Authorization', `Bearer ${token}`)
        .send({ employeeCode: code, fullName: name, dailySalaryCents: daily })
        .expect(201);
      empIds.push(r.body.employee.employment.id as string);
    }

    // --- FASE 19 · HORARIOS ---
    const schRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/schedules')
      .set('Authorization', `Bearer ${token}`)
      .send({ weekStartDate: '2026-12-21', label: 'Semana Navidad' })
      .expect(201);
    const scheduleId = schRes.body.schedule.id as string;

    // Turno nocturno 22:00-06:00 cruza medianoche y conserva exactamente 480 min (8 horas)
    const nightAsg = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/schedules/assignments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        scheduleId,
        employmentId: empIds[0],
        date: '2026-12-21',
        shiftKind: 'nocturno',
        startTime: '22:00',
        endTime: '06:00',
        breakMinutes: 0,
      })
      .expect(201);
    expect(nightAsg.body.assignment.crossesMidnight).toBe(true);
    expect(nightAsg.body.assignment.durationMinutes).toBe(480);

    // Bloquear asignación incompatible (traslape) -> 409
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/schedules/assignments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        scheduleId,
        employmentId: empIds[0],
        date: '2026-12-21',
        shiftKind: 'fijo',
        startTime: '23:00',
        endTime: '03:00',
      })
      .expect(409);

    // Publicar horario y crear intercambio pendiente -> NO cambia el calendario publicado
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/schedules/${scheduleId}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/schedules/swaps')
      .set('Authorization', `Bearer ${token}`)
      .send({
        assignmentId: nightAsg.body.assignment.id,
        toEmploymentId: empIds[1],
        reason: 'Cambio familiar',
      })
      .expect(201);

    const schAfterSwap = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/hr/schedules/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const pubAsg = schAfterSwap.body.assignments.find(
      (a: { id: string }) => a.id === nightAsg.body.assignment.id,
    );
    expect(pubAsg.employmentId).toBe(empIds[0]); // Sigue intacto mientras esté pendiente

    // --- FASE 20 · INCIDENCIAS Y VACACIONES ---
    // Solicitud 3 días -> reserva 3 días (disponibles 12 -> 9)
    const vac1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/vacations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employmentId: empIds[0],
        startDate: '2026-12-26',
        endDate: '2026-12-28',
        reason: 'Descanso anual',
      })
      .expect(201);
    expect(vac1.body.balance.availableDays).toBe(9);

    // Solicitud superpuesta -> bloqueada (409), no duplica consumo
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/vacations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employmentId: empIds[0],
        startDate: '2026-12-27',
        endDate: '2026-12-29',
        reason: 'Duplicada',
      })
      .expect(409);

    // Cancelar dos veces -> repone saldo EXACTAMENTE UNA VEZ (vuelve a 12 y no sube a 15)
    const can1 = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/vacations/${vac1.body.leave.id}/action`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'cancelado' })
      .expect(201);
    expect(can1.body.balance.availableDays).toBe(12);

    const can2 = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/vacations/${vac1.body.leave.id}/action`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'cancelado' })
      .expect(201);
    expect(can2.body.balance.availableDays).toBe(12);

    // --- FASE 21A · PROPINAS $5,000 (50/25/15/10) Y ANTICIPO IDEMPOTENTE ---
    const finBeforeTips = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/finance/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const expCountBeforeTips = finBeforeTips.body.expenses.length;

    const tipRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/payroll/tip-pools')
      .set('Authorization', `Bearer ${token}`)
      .send({
        periodLabel: 'Turno Noche 19 Dic',
        policyName: 'Porcentaje 50/25/15/10',
        poolTotalCents: 500000, // $5,000.00
        participants: [
          { employmentId: empIds[0], weight: 50 },
          { employmentId: empIds[1], weight: 25 },
          { employmentId: empIds[2], weight: 15 },
          { employmentId: empIds[3], weight: 10 },
        ],
      })
      .expect(201);
    expect(tipRes.body.tipPool.assignedTotalCents).toBe(500000);
    expect(tipRes.body.tipPool.shares[0].assignedCents).toBe(250000);
    expect(tipRes.body.tipPool.shares[1].assignedCents).toBe(125000);
    expect(tipRes.body.tipPool.shares[2].assignedCents).toBe(75000);
    expect(tipRes.body.tipPool.shares[3].assignedCents).toBe(50000);

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/payroll/tip-pools/${tipRes.body.tipPool.id}/deliver`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);

    // Una propina entregada JAMÁS se registra como gasto operativo en Finanzas
    const finAfterTips = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/finance/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(finAfterTips.body.expenses.length).toBe(expCountBeforeTips);

    // Anticipo $500 a EMP-191: al recalcular el mismo periodo NO se vuelve a descontar
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/payroll/loans')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employmentId: empIds[0],
        kind: 'anticipo',
        amountCents: 50000,
        reason: 'Anticipo quincenal',
      })
      .expect(201);

    const periodRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/payroll/periods')
      .set('Authorization', `Bearer ${token}`)
      .send({
        payrollType: 'ordinaria',
        frequency: 'quincenal',
        startDate: '2026-12-01',
        endDate: '2026-12-15',
      })
      .expect(201);
    const periodId = periodRes.body.period.id as string;
    const rcpEmp0First = periodRes.body.receipts.find(
      (r: { employmentId: string }) => r.employmentId === empIds[0],
    );
    expect(rcpEmp0First.advancesDeductedCents).toBe(50000);

    // Recalcular mismo periodo -> el anticipo sigue en 50000 y NO se descuenta otra vez
    const recalcRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/payroll/periods/${periodId}/recalculate`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    const rcpEmp0Second = recalcRes.body.receipts.find(
      (r: { employmentId: string }) => r.employmentId === empIds[0],
    );
    expect(rcpEmp0Second.advancesDeductedCents).toBe(50000);

    // --- FASE 21B & 21C · AUTORIZAR, TIMBRAR CON TIMEOUT + CONSULTA PREVIA, SUSTITUCIÓN Y CONCILIACIÓN ÚNICA ---
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/payroll/periods/${periodId}/authorize`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);

    // Simular timeout en PAC en el 1er intento -> devuelve 409; al reintentar con mismo pacRequestId recupera el UUID ya emitido
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/payroll/receipts/${rcpEmp0First.id}/stamp-sandbox`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pacRequestId: 'pac-timeout-req-1', simulateTimeoutFirst: true })
      .expect(409);

    const recovered = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/payroll/receipts/${rcpEmp0First.id}/stamp-sandbox`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pacRequestId: 'pac-timeout-req-1' })
      .expect(201);
    expect(recovered.body.queriedExistingOnTimeout).toBe(true);
    const uuid1 = recovered.body.cfdi.uuid as string;

    // Sustitución válida -> genera nuevo UUID y deja exactamente 1 UUID vigente
    const subRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/payroll/receipts/${rcpEmp0First.id}/substitute-cfdi`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Corrección de bono' })
      .expect(201);
    expect(subRes.body.previousUuid).toBe(uuid1);
    expect(subRes.body.newCfdi.uuid).not.toBe(uuid1);
    expect(subRes.body.activeCount).toBe(1);

    // Conciliar con Finanzas dos veces -> registra el gasto de nómina UNA SOLA VEZ
    const rec1 = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/payroll/periods/${periodId}/reconcile-finance`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(rec1.body.alreadyReconciled).toBe(false);
    expect(rec1.body.dispersionCsv).toContain('EMP-191');
    expect(rec1.body.suaSummaryText).toContain('SUA_RESUMEN');

    const rec2 = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/payroll/periods/${periodId}/reconcile-finance`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(rec2.body.alreadyReconciled).toBe(true);

    const finFinal = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/finance/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(finFinal.body.expenses.length).toBe(expCountBeforeTips + 1);
  });

  it('Fase 22 · Portal del empleado: step-up independiente, bloqueo en tablet compartida, aislamiento de recibos, logout y baja con entrega documental', async () => {
    // 1. Habilitar rh.base, rh.checador, rh.prenomina, rh.nomina_mx y rh.portal en Brisa del Puerto
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;

    const platOv = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    const premiumPlan = platOv.body.plans.find(
      (p: { code: string }) => p.code === 'premium_ia',
    );
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/premium_ia')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: [
          ...new Set([
            ...premiumPlan.modules,
            'rh.base',
            'rh.asistencia',
            'rh.prenomina',
            'rh.nomina_mx',
            'rh.portal',
          ]),
        ],
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const adminToken = loginRes.body.token as string;

    // 2. Crear dos empleados (A y B) con PIN scrypt y generar periodo de nómina para ambos
    const empARes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeCode: 'EMP-221',
        fullName: 'Sofía Portal',
        email: 'sofia@brisadelpuerto.mx',
        department: 'Salón',
        position: 'Mesera',
        dailySalaryCents: 40000,
      })
      .expect(201);
    const empAId = empARes.body.employee.employment.id as string;

    const empBRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeCode: 'EMP-222',
        fullName: 'Diego Portal',
        email: 'diego@brisadelpuerto.mx',
        department: 'Cocina',
        position: 'Cocinero',
        dailySalaryCents: 45000,
      })
      .expect(201);
    const empBId = empBRes.body.employee.employment.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/attendance/employees/${empAId}/pin`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ pin: '4321' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/attendance/employees/${empBId}/pin`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ pin: '8765' })
      .expect(201);

    const periodRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/hr/payroll/periods')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        payrollType: 'ordinaria',
        frequency: 'quincenal',
        startDate: '2026-12-01',
        endDate: '2026-12-15',
      })
      .expect(201);
    const receiptA = periodRes.body.receipts.find(
      (r: { employmentId: string }) => r.employmentId === empAId,
    );
    const receiptB = periodRes.body.receipts.find(
      (r: { employmentId: string }) => r.employmentId === empBId,
    );
    expect(receiptA).toBeDefined();
    expect(receiptB).toBeDefined();

    // 3. Acceso desde TABLET COMPARTIDA -> bloquea step-up, datos bancarios y recibos (403)
    const tabletLogin = await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/login')
      .send({
        organizationSlugOrId: 'brisa-del-puerto',
        employeeCode: 'EMP-221',
        pin: '4321',
        deviceId: 'tablet-salon-01',
        deviceKind: 'shared_tablet',
      })
      .expect(201);
    const tabletToken = tabletLogin.body.portalToken as string;
    expect(tabletLogin.body.isSharedTablet).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/step-up/request')
      .set('x-portal-token', tabletToken)
      .send({ channel: 'email' })
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/portal-empleado/receipts/${receiptA.id}/download`)
      .set('x-portal-token', tabletToken)
      .expect(403);

    // 4. Acceso desde TELÉFONO PERSONAL -> exige verificación reforzada independiente
    const mobileLogin = await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/login')
      .send({
        organizationSlugOrId: 'brisa-del-puerto',
        employeeCode: 'EMP-221',
        pin: '4321',
        deviceId: 'iphone-sofia-01',
        deviceKind: 'personal_mobile',
      })
      .expect(201);
    const sofiaToken = mobileLogin.body.portalToken as string;

    // Sin step-up: bloquea recibo y perfil sensible
    await request(app.getHttpServer())
      .get(`/api/v1/portal-empleado/receipts/${receiptA.id}/download`)
      .set('x-portal-token', sofiaToken)
      .expect(403);

    // Solicitar y verificar step-up
    const suReq = await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/step-up/request')
      .set('x-portal-token', sofiaToken)
      .send({ channel: 'email' })
      .expect(201);
    expect(suReq.body.sandboxCodePreview).toMatch(/^\d{6}$/);

    await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/step-up/verify')
      .set('x-portal-token', sofiaToken)
      .send({
        challengeId: suReq.body.challengeId,
        code: suReq.body.sandboxCodePreview,
      })
      .expect(201);

    // Actualizar datos bancarios cifrados con step-up activo
    const sensUpd = await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/sensitive-profile')
      .set('x-portal-token', sofiaToken)
      .send({ bankName: 'BBVA', bankClabe: '012744015987654321' })
      .expect(201);
    expect(sensUpd.body.profile.bankClabeMasked).toContain('****');

    // Descargar su propio recibo -> 200
    const ownDl = await request(app.getHttpServer())
      .get(`/api/v1/portal-empleado/receipts/${receiptA.id}/download`)
      .set('x-portal-token', sofiaToken)
      .expect(200);
    expect(ownDl.body.receipt.id).toBe(receiptA.id);

    // Intentar descargar recibo de OTRO empleado (Diego) -> 403 bloqueado
    await request(app.getHttpServer())
      .get(`/api/v1/portal-empleado/receipts/${receiptB.id}/download`)
      .set('x-portal-token', sofiaToken)
      .expect(403);

    // 5. Logout revoca sesión inmediatamente
    await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/logout')
      .set('x-portal-token', sofiaToken)
      .expect(201);

    await request(app.getHttpServer())
      .get('/api/v1/portal-empleado/me')
      .set('x-portal-token', sofiaToken)
      .expect(401);

    // 6. Baja laboral revoca acceso operativo y activa entrega documental autorizada
    const sofiaLogin2 = await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/login')
      .send({
        organizationSlugOrId: 'brisa-del-puerto',
        employeeCode: 'EMP-221',
        pin: '4321',
        deviceId: 'iphone-sofia-01',
        deviceKind: 'personal_mobile',
      })
      .expect(201);
    const sofiaToken2 = sofiaLogin2.body.portalToken as string;

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/hr/employees/${empAId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'baja', reason: 'Renuncia voluntaria' })
      .expect(201);

    // La sesión previa queda revocada y un nuevo login operativo es rechazado
    await request(app.getHttpServer())
      .get('/api/v1/portal-empleado/me')
      .set('x-portal-token', sofiaToken2)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/portal-empleado/login')
      .send({
        organizationSlugOrId: 'brisa-del-puerto',
        employeeCode: 'EMP-221',
        pin: '4321',
        deviceId: 'iphone-sofia-01',
        deviceKind: 'personal_mobile',
      })
      .expect(403);

    // Se activó automáticamente el procedimiento de entrega documental autorizado
    const portalAdmin = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/hr/portal/admin')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const delivery = portalAdmin.body.documentDeliveries.find(
      (d: { employmentId: string }) => d.employmentId === empAId,
    );
    expect(delivery).toBeDefined();
    expect(delivery.status).toBe('activo');

    // Excolaboradora descarga su recibo autorizado sin recuperar acceso operativo
    const offbRes = await request(app.getHttpServer())
      .get(`/api/v1/portal-empleado/offboarding-delivery/${delivery.deliveryToken}`)
      .expect(200);
    expect(offbRes.body.receipts.some((r: { id: string }) => r.id === receiptA.id)).toBe(true);

    await request(app.getHttpServer())
      .get(
        `/api/v1/portal-empleado/offboarding-delivery/${delivery.deliveryToken}/receipts/${receiptA.id}`,
      )
      .expect(200);

    // No puede descargar recibo ajeno ni por token de entrega
    await request(app.getHttpServer())
      .get(
        `/api/v1/portal-empleado/offboarding-delivery/${delivery.deliveryToken}/receipts/${receiptB.id}`,
      )
      .expect(403);
  });

  it('Fases 51-52 · Equipos y mantenimiento: QR revocable sin exponer costos, aislamiento entre sucursales, 4 h paro + $1,000 sin duplicar factura, programador idempotente y equipo arrendado no capitalizable', async () => {
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;
    const platOv = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    const premiumPlan = platOv.body.plans.find((p: { code: string }) => p.code === 'premium_ia');
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/premium_ia')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: [...new Set([...premiumPlan.modules, 'equipos.mantenimiento'])],
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;

    // 1. Alta de refrigerador arrendado en Sucursal Centro
    const eqRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/equipment')
      .set('Authorization', `Bearer ${token}`)
      .send({
        code: 'REF-510',
        serialNumber: 'SN-REF-510',
        name: 'Refrigerador Barra',
        category: 'refrigeracion',
        location: 'Barra fría',
        ownership: 'arrendado',
        criticality: 'critica',
      })
      .expect(201);
    const eqId = eqRes.body.equipment.id as string;
    const qrToken = eqRes.body.equipment.qrToken as string;

    // 2. Consulta pública QR no expone costos ni precios internos
    const pubQr = await request(app.getHttpServer())
      .get(`/api/v1/public/equipment-qr/${qrToken}`)
      .expect(200);
    expect(pubQr.body.equipment.equipmentCode).toBe('REF-510');
    expect(pubQr.body.equipment.purchaseCostCents).toBeUndefined();

    // 3. Otra sucursal no ve el equipo en su inventario
    const otherOv = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-dorada/equipment/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(otherOv.body.equipment.some((e: { id: string }) => e.id === eqId)).toBe(false);

    // 4. Orden correctiva: paro 10:00–14:00 (4 h), 2 piezas × $150 ($300) + servicio externo $700 = $1,000
    const ordRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/equipment/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        equipmentId: eqId,
        kind: 'correctivo',
        title: 'Falla de compresor',
        downtimeStartedAt: '2026-12-20T10:00:00.000Z',
        downtimeEndedAt: '2026-12-20T14:00:00.000Z',
        externalServiceCostCents: 70000,
        parts: [{ description: 'Relay', quantity: 2, unitCostCents: 15000 }],
      })
      .expect(201);
    const ordId = ordRes.body.order.id as string;
    expect(ordRes.body.order.downtimeHours).toBe(4);
    expect(ordRes.body.order.totalOperatingCostCents).toBe(100000);

    // 5. Conciliar factura de $700 no duplica el servicio externo (sigue siendo $1,000)
    const recOrd = await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/equipment/orders/${ordId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        reconciledInvoiceFolio: 'FAC-MTO-700',
        reconciledInvoiceAmountCents: 70000,
      })
      .expect(200);
    expect(recOrd.body.order.totalOperatingCostCents).toBe(100000);

    // 6. Equipo arrendado no permite capitalización automática
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/branch-brisa-centro/equipment/orders/${ordId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ approveCapitalization: true })
      .expect(400);

    // 7. Plan preventivo ejecutado dos veces genera UNA sola orden por vencimiento
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/equipment/plans')
      .set('Authorization', `Bearer ${token}`)
      .send({
        equipmentId: eqId,
        title: 'Limpieza condensador',
        intervalValue: 30,
        nextDueDate: '2026-12-20',
      })
      .expect(201);

    const run1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/equipment/plans/run-scheduler')
      .set('Authorization', `Bearer ${token}`)
      .send({ asOfDate: '2026-12-20' })
      .expect(201);
    expect(run1.body.createdOrders).toHaveLength(1);

    const run2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/equipment/plans/run-scheduler')
      .set('Authorization', `Bearer ${token}`)
      .send({ asOfDate: '2026-12-20' })
      .expect(201);
    expect(run2.body.createdOrders).toHaveLength(0);
    expect(run2.body.skippedDuplicates).toBeGreaterThanOrEqual(1);

    // 8. Revocar QR bloquea consulta pública inmediatamente
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/equipment/${eqId}/qr`)
      .set('Authorization', `Bearer ${token}`)
      .send({ action: 'revoke' })
      .expect(201);
    await request(app.getHttpServer()).get(`/api/v1/public/equipment-qr/${qrToken}`).expect(403);
  });

  it('Fase 37A · Facturama Multiemisor CSD: dos RFC, rechazo de certificado cruzado/vencido/contraseña errónea y cero retención de secretos', async () => {
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;
    const platOv = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    const premiumPlan = platOv.body.plans.find((p: { code: string }) => p.code === 'premium_ia');
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/premium_ia')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: [...new Set([...premiumPlan.modules, 'fiscal.facturama'])],
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;

    // 1. Alta de dos entidades RFC distintas
    const ent1 = await request(app.getHttpServer())
      .post('/api/v1/fiscal/entities')
      .set('Authorization', `Bearer ${token}`)
      .send({
        rfc: 'BDP260101AAA',
        legalName: 'BRISA DEL PUERTO SA DE CV',
        regimenFiscal: '601',
        fiscalPostalCode: '82000',
        branchIds: ['branch-brisa-centro', 'branch-brisa-dorada'],
        expeditionPostalCodeByBranch: {
          'branch-brisa-centro': '82000',
          'branch-brisa-dorada': '82110',
        },
      })
      .expect(201);
    const ent1Id = ent1.body.entity.id as string;

    await request(app.getHttpServer())
      .post('/api/v1/fiscal/entities')
      .set('Authorization', `Bearer ${token}`)
      .send({
        rfc: 'BDP260102BBB',
        legalName: 'OPERADORA DORADA SA DE CV',
        regimenFiscal: '601',
        fiscalPostalCode: '82110',
      })
      .expect(201);

    // 2. Rechaza certificado cruzado (RFC distinto)
    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/entities/${ent1Id}/csd-sandbox`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        cerBase64: 'Q0VSX0RFX09UUk9fUkZD',
        keyBase64: 'S0VZX0RFX09UUk9fUkZD',
        csdPassword: 'ValidPassword123',
        simulatedCsdRfc: 'BDP260102BBB',
      })
      .expect(409);

    // 3. Rechaza CSD vencido
    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/entities/${ent1Id}/csd-sandbox`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        cerBase64: 'Q0VSX1ZFTkNJRE8=',
        keyBase64: 'S0VZX1ZFTkNJRE8=',
        csdPassword: 'ValidPassword123',
        simulatedValidUntil: '2020-01-01',
      })
      .expect(400);

    // 4. Rechaza contraseña errónea
    await request(app.getHttpServer())
      .post(`/api/v1/fiscal/entities/${ent1Id}/csd-sandbox`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        cerBase64: 'Q0VSX1ZBTElETw==',
        keyBase64: 'S0VZX1ZBTElETw==',
        csdPassword: 'wrong-password',
      })
      .expect(400);

    // 5. Carga válida en sandbox sin retener .cer/.key ni contraseña en BD ni respuesta
    const okRes = await request(app.getHttpServer())
      .post(`/api/v1/fiscal/entities/${ent1Id}/csd-sandbox`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        cerBase64: 'Q0VSX1ZBTElET19CRF8yMDI2',
        keyBase64: 'S0VZX1ZBTElET19CRF8yMDI2',
        csdPassword: 'SuperSecretPassword!',
        simulatedValidUntil: '2029-12-31',
      })
      .expect(201);
    expect(okRes.body.cerRetainedInDb).toBe(false);
    expect(okRes.body.keyRetainedInDb).toBe(false);
    expect(okRes.body.passwordRetainedInDb).toBe(false);
    expect(JSON.stringify(okRes.body)).not.toContain('SuperSecretPassword!');
    expect(okRes.body.entity.status).toBe('csd_cargado_sandbox');
  });

  it('Fase 34 · Motor contable y apertura CSV: $60,000 banco + $40,000 inventario vs $100,000 capital; rechaza descuadre $0.01, cuenta inactiva, duplicado, otro RFC y periodo cerrado', async () => {
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;
    const platOv = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    const premiumPlan = platOv.body.plans.find((p: { code: string }) => p.code === 'premium_ia');
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/premium_ia')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: [...new Set([...premiumPlan.modules, 'contabilidad.asistida', 'contabilidad.integral'])],
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;

    // 1. Estado inicial: sin apertura verificada no permite estados completos
    const ov = await request(app.getHttpServer())
      .get('/api/v1/accounting/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(ov.body.mode).toBe('integral');
    expect(ov.body.canPublishFullStatements).toBe(false);
    expect(ov.body.accounts.length).toBeGreaterThanOrEqual(20);
    const entityId = ov.body.entityId as string;

    // 2. Rechaza descuadre de $0.01
    const badDiff = await request(app.getHttpServer())
      .post('/api/v1/accounting/opening-balance/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        cutoffDate: '2026-12-01',
        csvText: `codigo,cargo,abono\n102.01,60000.01,0\n115.01,40000,0\n301.01,0,100000`,
      })
      .expect(201);
    expect(badDiff.body.valid).toBe(false);
    expect(badDiff.body.diffCents).toBe(1);

    // 3. Rechaza cuenta duplicada
    const badDup = await request(app.getHttpServer())
      .post('/api/v1/accounting/opening-balance/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        cutoffDate: '2026-12-01',
        csvText: `codigo,cargo,abono\n102.01,50000,0\n102.01,10000,0\n301.01,0,60000`,
      })
      .expect(201);
    expect(badDup.body.valid).toBe(false);

    // 4. Rechaza otro RFC
    const badRfc = await request(app.getHttpServer())
      .post('/api/v1/accounting/opening-balance/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        cutoffDate: '2026-12-01',
        csvText: `codigo,cargo,abono,rfc\n102.01,60000,0,OTRO010101AAA\n301.01,0,60000,`,
      })
      .expect(201);
    expect(badRfc.body.valid).toBe(false);

    // 5. Rechaza cuenta inactiva
    const bankAcct = ov.body.accounts.find((a: { code: string }) => a.code === '102.01');
    await request(app.getHttpServer())
      .patch(`/api/v1/accounting/accounts/${bankAcct.id}/active`)
      .set('Authorization', `Bearer ${token}`)
      .send({ active: false })
      .expect(200);
    const badInactive = await request(app.getHttpServer())
      .post('/api/v1/accounting/opening-balance/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        cutoffDate: '2026-12-01',
        csvText: `codigo,cargo,abono\n102.01,60000,0\n115.01,40000,0\n301.01,0,100000`,
      })
      .expect(201);
    expect(badInactive.body.valid).toBe(false);
    await request(app.getHttpServer())
      .patch(`/api/v1/accounting/accounts/${bankAcct.id}/active`)
      .set('Authorization', `Bearer ${token}`)
      .send({ active: true })
      .expect(200);

    // 6. Rechaza periodo cerrado
    const decPeriod = ov.body.periods.find((p: { label: string }) => p.label === '2026-12');
    await request(app.getHttpServer())
      .patch(`/api/v1/accounting/periods/${decPeriod.id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'cerrado' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/accounting/opening-balance/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        cutoffDate: '2026-12-01',
        csvText: `codigo,cargo,abono\n102.01,60000,0\n115.01,40000,0\n301.01,0,100000`,
      })
      .expect(400);
    await request(app.getHttpServer())
      .patch(`/api/v1/accounting/periods/${decPeriod.id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'abierto' })
      .expect(200);

    // 7. Apertura válida exacta: banco $60,000 + inventario $40,000 vs capital $100,000
    const commitRes = await request(app.getHttpServer())
      .post('/api/v1/accounting/opening-balance/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        cutoffDate: '2026-12-01',
        csvText: `codigo,cargo,abono\n102.01,60000,0\n115.01,40000,0\n301.01,0,100000`,
      })
      .expect(201);
    expect(commitRes.body.batch.totalDebitCents).toBe(10000000);
    expect(commitRes.body.batch.totalCreditCents).toBe(10000000);
    expect(commitRes.body.canPublishFullStatements).toBe(true);
  });

  it('Fase 35 · Pólizas manuales y automáticas: venta $1,160 ($1,000 ventas + $160 IVA), consumo $350, propina separada, idempotencia, evidencia CFDI sin duplicar, inmutabilidad, reversión y bandeja de excepciones', async () => {
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;
    const platOv = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    const premiumPlan = platOv.body.plans.find((p: { code: string }) => p.code === 'premium_ia');
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/premium_ia')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: [...new Set([...premiumPlan.modules, 'contabilidad.asistida', 'contabilidad.integral'])],
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;

    // 1. Venta en efectivo $1,160 (IVA 16%) -> $1,000 ventas + $160 IVA
    const sale1 = await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        event: 'venta_cobrada',
        eventDate: '2026-12-20',
        originRef: 'TKT-3501',
        amountCents: 116000,
        ivaRateDecimal: 0.16,
      })
      .expect(201);
    expect(sale1.body.status).toBe('posted');
    const saleEntry = sale1.body.entry;
    const ventasLine = saleEntry.lines.find((l: { accountCode: string }) => l.accountCode === '401.01');
    const ivaLine = saleEntry.lines.find((l: { accountCode: string }) => l.accountCode === '208.01');
    expect(ventasLine.creditCents).toBe(100000);
    expect(ivaLine.creditCents).toBe(16000);

    // 2. Repetir evento -> deduplicado
    const saleDup = await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        event: 'venta_cobrada',
        eventDate: '2026-12-20',
        originRef: 'TKT-3501',
        amountCents: 116000,
        ivaRateDecimal: 0.16,
      })
      .expect(201);
    expect(saleDup.body.status).toBe('deduplicated');
    expect(saleDup.body.entry.id).toBe(saleEntry.id);

    // 3. Adjuntar CFDI evidencia -> no duplica ingreso
    const cfdiEv = await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        event: 'cfdi_venta_evidencia',
        eventDate: '2026-12-20',
        originRef: 'TKT-3501',
        amountCents: 116000,
        cfdiUuid: '11111111-2222-3333-4444-555555555555',
      })
      .expect(201);
    expect(cfdiEv.body.status).toBe('evidence_attached');
    expect(cfdiEv.body.entry.cfdiUuid).toBe('11111111-2222-3333-4444-555555555555');

    // 4. Consumo de insumos $350 -> 501.01 vs 115.01
    const cogs = await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        event: 'salida_insumos',
        eventDate: '2026-12-20',
        originRef: 'TKT-3501',
        amountCents: 35000,
      })
      .expect(201);
    expect(cogs.body.status).toBe('posted');
    expect(cogs.body.entry.totalDebitCents).toBe(35000);

    // 5. Propina separada como obligación 205.01 + reembolso parcial
    const tipSale = await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        event: 'venta_cobrada',
        eventDate: '2026-12-20',
        originRef: 'TKT-3502',
        amountCents: 58000,
        tipCents: 5000,
        ivaRateDecimal: 0.16,
      })
      .expect(201);
    const tipLine = tipSale.body.entry.lines.find(
      (l: { accountCode: string }) => l.accountCode === '205.01',
    );
    expect(tipLine.creditCents).toBe(5000);

    await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        event: 'venta_cobrada',
        eventDate: '2026-12-20',
        originRef: 'TKT-3502',
        amountCents: 11600,
        isPartialRefund: true,
        ivaRateDecimal: 0.16,
      })
      .expect(201);

    // 6. Inmutabilidad: no permite editar póliza contabilizada (403)
    await request(app.getHttpServer())
      .patch(`/api/v1/accounting/journals/${saleEntry.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ concept: 'Intento de alterar' })
      .expect(403);

    // 7. Reversión vinculada crea contrapartida exacta
    const revRes = await request(app.getHttpServer())
      .post(`/api/v1/accounting/journals/${saleEntry.id}/reverse`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Ajuste de prueba' })
      .expect(201);
    expect(revRes.body.original.status).toBe('revertido');
    expect(revRes.body.reversal.reversalOfEntryId).toBe(saleEntry.id);
    expect(revRes.body.reversal.totalDebitCents).toBe(116000);

    // 8. Operación sin regla -> bandeja de excepciones
    const exRes = await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        event: 'operacion_desconocida',
        eventDate: '2026-12-20',
        originRef: 'X-99',
        amountCents: 10000,
      })
      .expect(201);
    expect(exRes.body.status).toBe('exception');
  });

  it('Fase 36 · Libro diario, mayor y auxiliares: conciliación exacta, exclusión de pólizas pendientes y CSV sin inyección de fórmulas', async () => {
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const platformToken = step2.body.platformToken as string;
    const platOv = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    const premiumPlan = platOv.body.plans.find((p: { code: string }) => p.code === 'premium_ia');
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/premium_ia')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        modules: [...new Set([...premiumPlan.modules, 'contabilidad.asistida', 'contabilidad.integral'])],
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;

    // 1. Crear una póliza en BORRADOR (pendiente) con posible inyección de fórmula -> NO debe afectar saldo oficial
    await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entryDate: '2026-12-20',
        type: 'diario',
        concept: 'Borrador pendiente no oficial',
        autoPost: false,
        lines: [
          { accountCode: '101.01', debitCents: 999999, creditCents: 0 },
          { accountCode: '301.01', debitCents: 0, creditCents: 999999 },
        ],
      })
      .expect(201);

    // 2. Crear y contabilizar una póliza con concepto que inicia con "=" para probar sanitización CSV
    await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entryDate: '2026-12-20',
        type: 'ingreso',
        concept: '=SUM(1+1) Venta prueba 36',
        autoPost: true,
        lines: [
          { accountCode: '101.01', debitCents: 58000, creditCents: 0 },
          { accountCode: '401.01', debitCents: 0, creditCents: 50000 },
          { accountCode: '208.01', debitCents: 0, creditCents: 8000 },
        ],
      })
      .expect(201);

    // 3. Consultar libros: diario = mayor y póliza borrador excluida
    const books = await request(app.getHttpServer())
      .get('/api/v1/accounting/books')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(books.body.reconciliation.isBalanced).toBe(true);
    expect(books.body.reconciliation.pendingExcludedCount).toBeGreaterThanOrEqual(1);
    expect(
      books.body.dailyJournal.some(
        (r: { concept: string }) => r.concept === 'Borrador pendiente no oficial',
      ),
    ).toBe(false);

    // 4. Exportar CSV y confirmar que la fórmula fue neutralizada con comilla simple
    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/accounting/books/export-csv')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(csvRes.body.csv).toContain("'=SUM(1+1)");
  });

  it('Opción 1 Pólizas: permite eliminar borrador pero bloquea eliminar póliza contabilizada', async () => {
    const step1 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/login')
      .send({ email: 'admin@mesanorte.mx', password: 'MesaNorte-Platform-2026!' })
      .expect(201);
    const step2 = await request(app.getHttpServer())
      .post('/api/v1/platform/auth/verify-mfa')
      .send({ challengeId: step1.body.challengeId, mfaCode: '654321' })
      .expect(201);
    const pToken = step2.body.platformToken as string;
    const platOv = await request(app.getHttpServer())
      .get('/api/v1/platform/overview')
      .set('Authorization', `Bearer ${pToken}`)
      .expect(200);
    const premiumPlan = platOv.body.plans.find((p: { code: string }) => p.code === 'premium_ia');
    await request(app.getHttpServer())
      .patch('/api/v1/platform/plans/premium_ia')
      .set('Authorization', `Bearer ${pToken}`)
      .send({
        modules: [...new Set([...premiumPlan.modules, 'contabilidad.asistida', 'contabilidad.integral'])],
      })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;

    const draft = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entryDate: '2026-12-20',
        type: 'diario',
        concept: 'Borrador eliminable',
        autoPost: false,
        lines: [
          { accountCode: '101.01', debitCents: 10000, creditCents: 0 },
          { accountCode: '301.01', debitCents: 0, creditCents: 10000 },
        ],
      })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/accounting/journals/${draft.body.entry.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const posted = await request(app.getHttpServer())
      .post('/api/v1/accounting/journals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entryDate: '2026-12-20',
        type: 'diario',
        concept: 'Póliza contabilizada inmutable',
        autoPost: true,
        lines: [
          { accountCode: '101.01', debitCents: 10000, creditCents: 0 },
          { accountCode: '301.01', debitCents: 0, creditCents: 10000 },
        ],
      })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/accounting/journals/${posted.body.entry.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('Fase 37C: 10 tickets/3 facturados (7 elegibles), complementos $600+$400, rechazo sin cobro y concurrencia de 1 timbre sin sobregiro', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;
    const branchId = (loginRes.body.session?.allowedBranches?.[0]?.id ??
      loginRes.body.allowedBranches?.[0]?.id ??
      'br-brisa-mzt') as string;
    const store = app.get(TenantStoreService);
    const db = store.getRawDatabase();

    // Preparar exactamente 10 tickets pagados, 3 ya facturados individualmente -> 7 elegibles
    db.ordersByBranch[branchId] = Array.from({ length: 10 }, (_, idx) => ({
      id: `ord-37c-${idx + 1}`,
      folio: `F37C-${String(idx + 1).padStart(2, '0')}`,
      organizationId: 'org-brisa',
      branchId,
      channel: 'mesa',
      tableId: null,
      tableNumber: null,
      guests: 2,
      waiterName: 'Mesero Test',
      customer: null,
      version: 1,
      elaborationStatus: 'entregado',
      paymentStatus: 'pagado',
      roundsSent: 1,
      items: [
        {
          id: `it-37c-${idx + 1}`,
          productId: 'prod-1',
          name: 'Platillo prueba',
          unitPriceCents: 11600,
          quantity: 1,
          note: '',
          prepAreaName: 'Cocina',
          isDraft: false,
          roundNumber: 1,
          elaborationStatus: 'entregado',
          sentAt: '2026-12-20T12:00:00.000Z',
          canceledAt: null,
          cancelReason: null,
          canceledBy: null,
        },
      ],
      kitchenTickets: [],
      corrections: [],
      discountCents: 0,
      createdAt: '2026-12-20T12:00:00.000Z',
      updatedAt: '2026-12-20T12:00:00.000Z',
    }));

    db.cfdiInvoicesByOrg['org-brisa'] = [0, 1, 2].map((i) => ({
      id: `inv-37c-${i + 1}`,
      organizationId: 'org-brisa',
      branchId,
      scope: 'restaurant_to_guest',
      invoiceKind: 'individual',
      status: 'timbrado',
      uuid: `UUID-37C-000${i + 1}`,
      pacRequestId: `pac-37c-${i + 1}`,
      pacProvider: 'facturama_sandbox',
      series: 'A',
      folio: `${i + 1}`,
      orderIds: [`ord-37c-${i + 1}`],
      ticketTokens: [`tok-37c-${i + 1}`],
      issuerRfc: 'XAXX010101000',
      issuerName: 'RESTAURANTE PRUEBA',
      recipientRfc: 'XAXX010101000',
      recipientName: 'PUBLICO',
      recipientPostalCode: '82000',
      recipientRegimenFiscal: '601',
      usoCfdi: 'G03',
      currency: 'MXN',
      paymentForm: '01',
      subtotalCents: 10000,
      ivaCents: 1600,
      totalCents: 11600,
      xmlContent: '',
      pdfSummaryText: '',
      substitutesUuid: null,
      substitutedByInvoiceId: null,
      cancellationReason: null,
      cancelledAt: null,
      globalPeriodicity: null,
      pacAttempts: 1,
      lastPacMessage: 'ok',
      issuedAt: '2026-12-20T12:00:00.000Z',
      updatedAt: '2026-12-20T12:00:00.000Z',
    }));

    const preview = await request(app.getHttpServer())
      .get('/api/v1/fiscal/cycle/global-preview')
      .query({ branchId, periodicity: '01', periodLabel: '2026-12' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(preview.body.totalTicketsEvaluated).toBe(10);
    expect(preview.body.eligibleCount).toBe(7);
    expect(preview.body.excludedCount).toBe(3);

    // Recargar 4 timbres: 2 para complementos, 1 para nota de crédito, 1 para carrera de concurrencia
    const topUp = await request(app.getHttpServer())
      .post('/api/v1/fiscal/cycle/stamps/top-up')
      .set('Authorization', `Bearer ${token}`)
      .send({ branchId, quantity: 4, idempotencyKey: 'topup-37c-test' })
      .expect(201);
    expect(topUp.body.pool.available).toBe(4);

    // Idempotencia: repetir la misma recarga no duplica saldo
    const topUpDup = await request(app.getHttpServer())
      .post('/api/v1/fiscal/cycle/stamps/top-up')
      .set('Authorization', `Bearer ${token}`)
      .send({ branchId, quantity: 4, idempotencyKey: 'topup-37c-test' })
      .expect(201);
    expect(topUpDup.body.deduplicated).toBe(true);
    expect(topUpDup.body.pool.available).toBe(4);

    // Rechazo simulado en complemento libera el timbre sin cobro
    const rej = await request(app.getHttpServer())
      .post('/api/v1/fiscal/cycle/payment-complements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        originRef: 'FAC-PPD-TEST',
        totalOperationCents: 100000,
        paidAmountCents: 60000,
        paymentDate: '2026-12-20',
        simulateRejection: true,
        idempotencyKey: 'cp-rej-37c',
      })
      .expect(201);
    expect(rej.body.complement.status).toBe('rechazado_sandbox');
    expect(rej.body.pool.available).toBe(4);

    // Complementos de $600 y $400 liquidan operación de $1,000
    const pc1 = await request(app.getHttpServer())
      .post('/api/v1/fiscal/cycle/payment-complements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        originRef: 'FAC-PPD-TEST',
        totalOperationCents: 100000,
        paidAmountCents: 60000,
        paymentDate: '2026-12-20',
      })
      .expect(201);
    expect(pc1.body.complement.remainingBalanceCents).toBe(40000);

    const pc2 = await request(app.getHttpServer())
      .post('/api/v1/fiscal/cycle/payment-complements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        originRef: 'FAC-PPD-TEST',
        totalOperationCents: 100000,
        paidAmountCents: 40000,
        paymentDate: '2026-12-20',
      })
      .expect(201);
    expect(pc2.body.complement.remainingBalanceCents).toBe(0);
    expect(pc2.body.pool.available).toBe(2);

    // Nota de crédito distinguiendo dinero vs contabilidad
    const nc = await request(app.getHttpServer())
      .post('/api/v1/fiscal/cycle/credit-notes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        recipientRfc: 'XAXX010101000',
        amountCents: 20000,
        reason: 'Descuento acordado',
        refundMoneyExecuted: false,
        accountingReversalExecuted: true,
      })
      .expect(201);
    expect(nc.body.creditNote.refundMoneyExecuted).toBe(false);
    expect(nc.body.creditNote.accountingReversalExecuted).toBe(true);
    expect(nc.body.pool.available).toBe(1);

    // Concurrencia: 2 trabajadores compiten por 1 único timbre disponible -> 1 gana (201) y 1 recibe 409
    const [w1, w2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/fiscal/cycle/stamps/reserve')
        .set('Authorization', `Bearer ${token}`)
        .send({ branchId, operationKey: 'race-op-1', workerId: 'worker-A' }),
      request(app.getHttpServer())
        .post('/api/v1/fiscal/cycle/stamps/reserve')
        .set('Authorization', `Bearer ${token}`)
        .send({ branchId, operationKey: 'race-op-2', workerId: 'worker-B' }),
    ]);
    const statuses = [w1.status, w2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const ov = await request(app.getHttpServer())
      .get('/api/v1/fiscal/cycle/overview')
      .query({ branchId })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(ov.body.stampPool.available).toBe(0);
    expect(ov.body.stampPool.reserved).toBe(1);
    expect(ov.body.stampPool.consumed).toBe(3);
  });

  it('Fase 37D · Bóveda CFDI XML: bloquea XXE, deduplica XML repetido, detecta ajeno, cancelado, compra previa y faltante', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;
    const branchId = (loginRes.body.session?.allowedBranches?.[0]?.id ??
      loginRes.body.allowedBranches?.[0]?.id ??
      'br-brisa-mzt') as string;
    const entityRfc = 'BDP200101AAA';

    const buildXml = (uuid: string, issuerRfc: string, recipientRfc: string, total = '1160.00') =>
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<cfdi:Comprobante Version="4.0" TipoDeComprobante="I" Fecha="2026-12-20T12:00:00" SubTotal="1000.00" Total="${total}">` +
      `<cfdi:Emisor Rfc="${issuerRfc}" Nombre="PROVEEDOR SA"/>` +
      `<cfdi:Receptor Rfc="${recipientRfc}" Nombre="BRISA DEL PUERTO"/>` +
      `<cfdi:Impuestos TotalImpuestosTrasladados="160.00"/>` +
      `<cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${uuid}"/></cfdi:Complemento>` +
      `</cfdi:Comprobante>`;

    // 1. Bloqueo XXE
    await request(app.getHttpServer())
      .post('/api/v1/fiscal/vault/import-xml')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        entityRfc,
        xmlContent: '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><cfdi:Comprobante/>',
      })
      .expect(400);

    // 2. XML válido y repetido (no duplica)
    const xmlOk = buildXml('UUID-37D-OK-0001', 'PRO010101AAA', entityRfc);
    const first = await request(app.getHttpServer())
      .post('/api/v1/fiscal/vault/import-xml')
      .set('Authorization', `Bearer ${token}`)
      .send({ branchId, entityRfc, xmlContent: xmlOk })
      .expect(201);
    expect(first.body.record.classification).toBe('vigente');

    const dup = await request(app.getHttpServer())
      .post('/api/v1/fiscal/vault/import-xml')
      .set('Authorization', `Bearer ${token}`)
      .send({ branchId, entityRfc, xmlContent: xmlOk })
      .expect(201);
    expect(dup.body.deduplicated).toBe(true);
    expect(dup.body.record.classification).toBe('duplicado');

    // 3. CFDI ajeno
    const foreign = await request(app.getHttpServer())
      .post('/api/v1/fiscal/vault/import-xml')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        entityRfc,
        xmlContent: buildXml('UUID-37D-AJENO-01', 'OTRO010101AAA', 'TERC010101BBB'),
      })
      .expect(201);
    expect(foreign.body.record.classification).toBe('ajeno_rfc_no_coincide');

    // 4. CFDI cancelado
    const cancelled = await request(app.getHttpServer())
      .post('/api/v1/fiscal/vault/import-xml')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        entityRfc,
        xmlContent: buildXml('UUID-37D-CANC-01', 'PRO010101AAA', entityRfc),
        reportedSatStatus: 'cancelado',
      })
      .expect(201);
    expect(cancelled.body.record.classification).toBe('cancelado_detectado');

    // 5. Compra previamente recibida
    const matched = await request(app.getHttpServer())
      .post('/api/v1/fiscal/vault/import-xml')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        entityRfc,
        xmlContent: buildXml('UUID-37D-PREV-01', 'PRO010101AAA', entityRfc),
        matchedPurchaseRef: 'OC-1001',
      })
      .expect(201);
    expect(matched.body.record.classification).toBe('conciliado_compra_existente');

    // 6. XML faltante queda pendiente
    const missing = await request(app.getHttpServer())
      .post('/api/v1/fiscal/vault/missing-xml')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branchId,
        entityRfc,
        uuid: 'UUID-37D-MISS-01',
        issuerRfc: 'PRO010101AAA',
        issuerName: 'PROVEEDOR SIN XML',
        totalCents: 58000,
        issueDate: '2026-12-20',
      })
      .expect(201);
    expect(missing.body.record.classification).toBe('xml_faltante_pendiente');
  });

  it('Fase 41 · Balanza multinivel: inventario $39,650, caja $1,160, bancos $60,000 y movimientos $1,510 por lado sin duplicar padres', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;
    const store = app.get(TenantStoreService);
    const db = store.getRawDatabase();

    // Limpiar movimientos previos de la entidad para validar el caso puro exacto de Fase 41
    const ov = await request(app.getHttpServer())
      .get('/api/v1/accounting/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const entityId = ov.body.entityId as string;

    const accts = (db.accountingAccountsByOrg?.['org-brisa'] ?? []).filter(
      (a) => a.entityId === entityId,
    );
    for (const a of accts) {
      a.openingDebitCents = 0;
      a.openingCreditCents = 0;
    }
    const setOpen = (code: string, debit: number, credit: number) => {
      const target = accts.find((a) => a.code === code);
      if (target) {
        target.openingDebitCents = debit;
        target.openingCreditCents = credit;
      }
    };
    setOpen('102.01', 6000000, 0);
    setOpen('115.01', 4000000, 0);
    setOpen('301.01', 0, 10000000);
    if (db.accountingJournalEntriesByOrg) {
      db.accountingJournalEntriesByOrg['org-brisa'] = [];
    }

    // Solo la venta de $1,160 y salida de insumos de $350
    await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        event: 'venta_cobrada',
        eventDate: '2026-12-20',
        originRef: 'F41-VENTA-1',
        amountCents: 116000,
        ivaRateDecimal: 0.16,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        event: 'salida_insumos',
        eventDate: '2026-12-20',
        originRef: 'F41-CONSUMO-1',
        amountCents: 35000,
      })
      .expect(201);

    const tbRes = await request(app.getHttpServer())
      .get('/api/v1/accounting/trial-balance')
      .query({ entityId })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const byCode = (code: string) =>
      tbRes.body.rows.find((r: { accountCode: string }) => r.accountCode === code);

    expect(byCode('115.01').endingNetCents).toBe(3965000); // $39,650.00
    expect(byCode('101.01').endingNetCents).toBe(116000);  // $1,160.00
    expect(byCode('102.01').endingNetCents).toBe(6000000); // $60,000.00
    expect(tbRes.body.totals.periodDebitCents).toBe(151000);  // $1,510.00
    expect(tbRes.body.totals.periodCreditCents).toBe(151000); // $1,510.00
    expect(tbRes.body.totals.isOpeningBalanced).toBe(true);
    expect(tbRes.body.totals.isMovementsBalanced).toBe(true);
    expect(tbRes.body.totals.isEndingBalanced).toBe(true);
  });

  it('Fase 42 · Estados financieros: activo $100,810 = pasivo $160 + capital inicial $100,000 + resultado $650; efectivo aumenta $1,160', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;
    const store = app.get(TenantStoreService);
    const db = store.getRawDatabase();

    const ov = await request(app.getHttpServer())
      .get('/api/v1/accounting/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const entityId = ov.body.entityId as string;

    const accts = (db.accountingAccountsByOrg?.['org-brisa'] ?? []).filter(
      (a) => a.entityId === entityId,
    );
    for (const a of accts) {
      a.openingDebitCents = 0;
      a.openingCreditCents = 0;
    }
    const setOpen = (code: string, debit: number, credit: number) => {
      const target = accts.find((a) => a.code === code);
      if (target) {
        target.openingDebitCents = debit;
        target.openingCreditCents = credit;
      }
    };
    setOpen('102.01', 6000000, 0);
    setOpen('115.01', 4000000, 0);
    setOpen('301.01', 0, 10000000);
    if (db.accountingJournalEntriesByOrg) {
      db.accountingJournalEntriesByOrg['org-brisa'] = [];
    }

    await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        event: 'venta_cobrada',
        eventDate: '2026-12-20',
        originRef: 'F42-VENTA-1',
        amountCents: 116000,
        ivaRateDecimal: 0.16,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/accounting/events')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityId,
        event: 'salida_insumos',
        eventDate: '2026-12-20',
        originRef: 'F42-CONSUMO-1',
        amountCents: 35000,
      })
      .expect(201);

    const fsRes = await request(app.getHttpServer())
      .get('/api/v1/accounting/financial-statements')
      .query({ entityId })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(fsRes.body.label).toBe('preliminar');
    expect(fsRes.body.balanceSheet.totalAssetsCents).toBe(10081000); // $100,810.00
    expect(fsRes.body.balanceSheet.totalLiabilitiesCents).toBe(16000); // $160.00
    expect(fsRes.body.balanceSheet.totalInitialEquityCents).toBe(10000000); // $100,000.00
    expect(fsRes.body.balanceSheet.currentPeriodResultCents).toBe(65000); // $650.00
    expect(fsRes.body.balanceSheet.isBalanced).toBe(true);
    expect(fsRes.body.cashFlow.netCashChangeCents).toBe(116000); // +$1,160.00

    const revRes = await request(app.getHttpServer())
      .get('/api/v1/accounting/financial-statements')
      .query({ entityId, markReviewed: 'true' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(revRes.body.label).toBe('revisado');
    expect(revRes.body.reviewedBy).toBeTruthy();

    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/accounting/financial-statements/export-csv')
      .query({ entityId })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(csvRes.body.csv).toContain('100810.00');
  });

  it('Fase 38 · Bancos y conciliación: $1,000 bruto - $30 comisión = $970 depósito (puente $0), importación idempotente y 2 candidatos iguales', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;

    const csv = [
      'Fecha,Descripcion,Referencia,Tercero,Importe',
      '2026-12-20,Liquidacion POS,LIQ-38,CLIP,970.00',
      '2026-12-20,Deposito A,DEP-A,CLIENTE,500.00',
      '2026-12-20,Deposito B,DEP-B,CLIENTE,500.00',
    ].join('\n');

    const imp1 = await request(app.getHttpServer())
      .post('/api/v1/accounting/bank-reconciliation/import-csv')
      .set('Authorization', `Bearer ${token}`)
      .send({ bankAccountId: 'bnk-38', csvText: csv })
      .expect(201);
    expect(imp1.body.batch.importedCount).toBe(3);
    expect(imp1.body.batch.duplicatesSkippedCount).toBe(0);

    // Importar dos veces NO duplica el banco
    const imp2 = await request(app.getHttpServer())
      .post('/api/v1/accounting/bank-reconciliation/import-csv')
      .set('Authorization', `Bearer ${token}`)
      .send({ bankAccountId: 'bnk-38', csvText: csv })
      .expect(201);
    expect(imp2.body.batch.importedCount).toBe(0);
    expect(imp2.body.batch.duplicatesSkippedCount).toBe(3);

    // Liquidación bruta $1,000 - cargo documentado $30 = depósito $970 -> puente en cero
    const liqLine = imp1.body.importedLines.find((l: { amountCents: number }) => l.amountCents === 97000);
    const settled = await request(app.getHttpServer())
      .post('/api/v1/accounting/bank-reconciliation/bridge-settle')
      .set('Authorization', `Bearer ${token}`)
      .send({
        lineId: liqLine.id,
        grossAmountCents: 100000,
        documentedFeeCents: 3000,
      })
      .expect(201);
    expect(settled.body.line.bridgeResidualCents).toBe(0);
    expect(settled.body.line.status).toBe('conciliado');

    // Dos candidatos iguales ($500) exigen revisión humana
    const cand = await request(app.getHttpServer())
      .post('/api/v1/accounting/bank-reconciliation/candidates')
      .set('Authorization', `Bearer ${token}`)
      .send({ bankAccountId: 'bnk-38', txDate: '2026-12-20', amountCents: 50000 })
      .expect(201);
    expect(cand.body.requiresHumanReview).toBe(true);
    expect(cand.body.candidateLineIds).toHaveLength(2);
  });

  it('Fase 43 · Impuestos y obligaciones: bloquea cálculo sin regla vigente y aprueba papel con pago parcial documentado', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;
    const entityRfc = 'TAX430101AAA';

    // Sin regla vigente -> bloqueado y no se puede aprobar
    const blocked = await request(app.getHttpServer())
      .post('/api/v1/accounting/tax/workpapers')
      .set('Authorization', `Bearer ${token}`)
      .send({ entityRfc, periodLabel: '2026-12', ivaTransferredChargedCents: 16000 })
      .expect(201);
    expect(blocked.body.workpaper.status).toBe('bloqueado_regla_faltante');

    await request(app.getHttpServer())
      .post(`/api/v1/accounting/tax/workpapers/${blocked.body.workpaper.id}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    // Registrar regla vigente -> caso de crédito con pago parcial aprobado por contador
    await request(app.getHttpServer())
      .post('/api/v1/accounting/tax/rules')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityRfc,
        regimenFiscal: '601',
        stateCode: 'SIN',
        ivaRateDecimal: 0.16,
        isnRateDecimal: 0.03,
        validFrom: '2026-01-01',
        sourceRef: 'LIF/LIVA 2026',
      })
      .expect(201);

    const wp = await request(app.getHttpServer())
      .post('/api/v1/accounting/tax/workpapers')
      .set('Authorization', `Bearer ${token}`)
      .send({
        entityRfc,
        periodLabel: '2026-12',
        ivaTransferredChargedCents: 9600,
        ivaTransferredPendingCents: 6400,
        ivaCreditablePaidCents: 1600,
        creditOperationTotalCents: 100000,
        creditPartialPaidCents: 60000,
      })
      .expect(201);
    expect(wp.body.workpaper.status).toBe('borrador');
    expect(wp.body.workpaper.creditDifferenceCents).toBe(40000);
    expect(wp.body.workpaper.ruleSource).toBe('LIF/LIVA 2026');

    const approved = await request(app.getHttpServer())
      .post(`/api/v1/accounting/tax/workpapers/${wp.body.workpaper.id}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(approved.body.workpaper.status).toBe('aprobado_contador');
  });

  it('Fase 39 · Cartera CxC/CxP: crédito $3,000 - pago $1,200 - nota $300 = $1,500 y pago no aplicado identificable', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;

    const doc = await request(app.getHttpServer())
      .post('/api/v1/accounting/portfolio/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        direction: 'cxc',
        counterpartyName: 'Cliente Corporativo SA',
        counterpartyRfc: 'CCO010101AAA',
        reference: 'CRED-39-01',
        issueDate: '2026-12-20',
        dueDate: '2027-01-20',
        originalAmountCents: 300000, // $3,000.00
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/accounting/portfolio/movements')
      .set('Authorization', `Bearer ${token}`)
      .send({ documentId: doc.body.document.id, kind: 'pago', amountCents: 120000 }) // $1,200.00
      .expect(201);

    const afterNote = await request(app.getHttpServer())
      .post('/api/v1/accounting/portfolio/movements')
      .set('Authorization', `Bearer ${token}`)
      .send({ documentId: doc.body.document.id, kind: 'nota_credito', amountCents: 30000 }) // $300.00
      .expect(201);

    expect(afterNote.body.document.balanceCents).toBe(150000); // $1,500.00
    expect(afterNote.body.document.status).toBe('parcial');

    await request(app.getHttpServer())
      .post('/api/v1/accounting/portfolio/unapplied-payments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        direction: 'cxc',
        counterpartyName: 'Cliente Sin Identificar',
        amountCents: 50000,
        paymentDate: '2026-12-20',
        reference: 'SPEI-999',
      })
      .expect(201);

    const ov = await request(app.getHttpServer())
      .get('/api/v1/accounting/portfolio/overview')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(ov.body.totalUnappliedCents).toBe(50000);
    expect(ov.body.unappliedPayments[0].status).toBe('no_aplicado');
  });

  it('V2 pendientes (23-31) y V3 Fases 40 y 44-50: depreciacion $60,000/60=$1,000, arrendado no capitalizable, baja sin depreciar, Anexo 24 y Contador IA', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = loginRes.body.token as string;
    const branchId = (loginRes.body.session?.allowedBranches?.[0]?.id ??
      loginRes.body.allowedBranches?.[0]?.id ??
      'br-brisa-mzt') as string;

    // 1. V2 overview + creación rápida de checklist/encuesta/automatización
    const v2Ov = await request(app.getHttpServer())
      .get('/api/v1/v2/overview')
      .query({ branchId })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(v2Ov.body.summaryV2.completedCount).toBe(10);

    await request(app.getHttpServer())
      .post('/api/v1/v2/whatsapp-notices')
      .set('Authorization', `Bearer ${token}`)
      .send({ branchId, recipientName: 'Juan', message: 'Aviso de turno', kind: 'aviso_turno' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/v2/automations')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Alerta stock', trigger: 'stock_bajo', action: 'alerta_gerente' })
      .expect(201);

    // 2. Fase 40: equipo propio $60,000 sin residual a 60 meses = $1,000/mes una sola vez
    const ownAsset = await request(app.getHttpServer())
      .post('/api/v1/accounting/assets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        code: 'AF-40-1',
        name: 'Horno de convección',
        ownership: 'propio',
        inServiceDate: '2026-01-01',
        costCents: 6000000,
        residualValueCents: 0,
        usefulLifeMonths: 60,
      })
      .expect(201);
    expect(ownAsset.body.asset.capitalized).toBe(true);

    const dep1 = await request(app.getHttpServer())
      .post(`/api/v1/accounting/assets/${ownAsset.body.asset.id}/depreciate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ periodLabel: '2026-12' })
      .expect(201);
    expect(dep1.body.skipped).toBe(false);
    expect(dep1.body.asset.accumulatedAccountingDepCents).toBe(100000); // $1,000.00

    // Repetir el mismo mes es idempotente
    const depDup = await request(app.getHttpServer())
      .post(`/api/v1/accounting/assets/${ownAsset.body.asset.id}/depreciate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ periodLabel: '2026-12' })
      .expect(201);
    expect(depDup.body.skipped).toBe(true);
    expect(depDup.body.asset.accumulatedAccountingDepCents).toBe(100000);

    // Baja -> no depreciar después de baja
    await request(app.getHttpServer())
      .post(`/api/v1/accounting/assets/${ownAsset.body.asset.id}/dispose`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'baja' })
      .expect(201);
    const depAfter = await request(app.getHttpServer())
      .post(`/api/v1/accounting/assets/${ownAsset.body.asset.id}/depreciate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ periodLabel: '2027-01' })
      .expect(201);
    expect(depAfter.body.skipped).toBe(true);

    // Equipo arrendado no se capitaliza automáticamente
    const leased = await request(app.getHttpServer())
      .post('/api/v1/accounting/assets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        code: 'AF-40-LEASE',
        name: 'Cafetera arrendada',
        ownership: 'arrendado',
        inServiceDate: '2026-01-01',
        costCents: 3000000,
        usefulLifeMonths: 36,
      })
      .expect(201);
    expect(leased.body.asset.capitalized).toBe(false);
    expect(leased.body.asset.costCents).toBe(0);

    // 3. Fases 44-49: Anexo 24 XML, Despachos solo lectura, Contador IA solo lectura, Exportación CONTPAQi
    const xmlCat = await request(app.getHttpServer())
      .get('/api/v1/accounting/annex24/xml')
      .query({ kind: 'catalogo', periodLabel: '2026-12' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(xmlCat.body.xml).toContain('catalogocuentas:Catalogo');

    const ai = await request(app.getHttpServer())
      .post('/api/v1/accounting/ai-assistant')
      .set('Authorization', `Bearer ${token}`)
      .send({ question: '¿Cuál es mi efectivo?' })
      .expect(201);
    expect(ai.body.readOnly).toBe(true);

    const exp = await request(app.getHttpServer())
      .get('/api/v1/accounting/export-software')
      .query({ target: 'contpaqi' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(exp.body.content).toContain('FORMATO=CONTPAQI');
  });

  it('Fase 69L · Perfiles operativos, cambio por PIN scrypt en tablet compartida, revocación y aislamiento multiempresa', async () => {
    const ownerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const ownerToken = ownerRes.body.token as string;

    const teamRes = await request(app.getHttpServer())
      .get('/api/v1/team/members')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const waiter = (teamRes.body.members as Array<{ membershipId: string; role: string }>).find(
      (m) => m.role === 'waiter',
    );
    expect(waiter).toBeDefined();

    // 1. Configurar perfil operativo de Mesero con zona Salón A, código MES-69L y PIN 2468
    const updMesero = await request(app.getHttpServer())
      .patch(`/api/v1/team/members/${waiter!.membershipId}/operational-profile`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        profileKey: 'mesero',
        allowedZones: ['Salón A'],
        deviceCode: 'MES-69L',
        operationalPin: '2468',
        strictWorkspaceMode: true,
      })
      .expect(200);
    expect(updMesero.body.member.deviceCode).toBe('MES-69L');
    expect(updMesero.body.member.operationalPinConfigured).toBe(true);
    expect(updMesero.body.member.operationalPinHash).toBeUndefined();
    expect(updMesero.body.member.operationalProfile.homeRoute).toBe('/mesero');
    expect(updMesero.body.member.operationalProfile.allowedZones).toEqual(['Salón A']);

    // 2. PIN incorrecto es rechazado
    await request(app.getHttpServer())
      .post('/api/v1/auth/pin-switch')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ identifier: 'MES-69L', pin: '9999' })
      .expect(401);

    // 3. Cambio seguro de empleado en tablet compartida con código + PIN válido
    const swMesero = await request(app.getHttpServer())
      .post('/api/v1/auth/pin-switch')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ identifier: 'MES-69L', pin: '2468', deviceLabel: 'Tablet-Salon-1' })
      .expect(201);
    expect(swMesero.body.session.role).toBe('waiter');
    expect(swMesero.body.session.operationalProfile.profileKey).toBe('mesero');
    expect(swMesero.body.session.operationalProfile.allowedZones).toEqual(['Salón A']);
    const waiterToken = swMesero.body.token as string;

    // 4. El mesero no puede acceder a endpoints administrativos (ej. listar equipo)
    await request(app.getHttpServer())
      .get('/api/v1/team/members')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(403);

    // 5. Aislamiento multiempresa: Empresa B no puede cambiar a MES-69L de Empresa A
    const orgBRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'luis@elfaro.mx' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/auth/pin-switch')
      .set('Authorization', `Bearer ${orgBRes.body.token as string}`)
      .send({ identifier: 'MES-69L', pin: '2468' })
      .expect(401);

    // 6. Al revocar al empleado, su sesión activa y el cambio por PIN quedan bloqueados de inmediato
    await request(app.getHttpServer())
      .post(`/api/v1/team/members/${waiter!.membershipId}/revoke`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Prueba revocación 69L' })
      .expect(201);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${waiterToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/auth/pin-switch')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ identifier: 'MES-69L', pin: '2468' })
      .expect(401);

    // Restaurar para no afectar pruebas posteriores
    await request(app.getHttpServer())
      .post(`/api/v1/team/members/${waiter!.membershipId}/restore`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Fin prueba 69L' })
      .expect(201);
  });

  it('Fase 69O · Roles de limpieza: turno 08:00-14:00 cada 2h genera 08:00/10:00/12:00 una sola vez, devolución, aprobación y limpieza de mesa', async () => {
    const ownerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerRes.body.token as string;

    // 1. Crear plantilla Baños cada 120 min (08:00 a 14:00 fin excluyente)
    const tplRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/cleaning/templates')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Baños cada 2h',
        areaName: 'Baños',
        taskType: 'frecuencia',
        intervalMinutes: 120,
        shiftStartTime: '08:00',
        shiftEndTime: '14:00',
        requiresVerification: true,
      })
      .expect(201);
    expect(tplRes.body.template.qrCodeToken).toContain('CLN-');

    // 2. Generar rotación: exactamente 3 tareas (08:00, 10:00, 12:00)
    const gen1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/cleaning/schedule/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ date: '2026-12-28' })
      .expect(201);
    expect(gen1.body.created).toHaveLength(3);
    const times = (gen1.body.created as Array<{ scheduledTime: string }>)
      .map((t) => t.scheduledTime)
      .sort();
    expect(times).toEqual(['08:00', '10:00', '12:00']);

    // 3. Re-ejecutar programador es idempotente (0 nuevas, 3 omitidas)
    const gen2 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/cleaning/schedule/generate')
      .set('Authorization', `Bearer ${token}`)
      .send({ date: '2026-12-28' })
      .expect(201);
    expect(gen2.body.created).toHaveLength(0);
    expect(gen2.body.skippedDuplicates).toBe(3);

    // 4. Ciclo completo: iniciar -> completar (por_verificar) -> devolver -> completar -> aprobar
    const taskId = gen1.body.created[0].id as string;
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cleaning/tasks/${taskId}/start`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    const comp1 = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cleaning/tasks/${taskId}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({ evidenceNote: 'Desinfectado' })
      .expect(201);
    expect(comp1.body.task.status).toBe('por_verificar');

    const rej = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cleaning/tasks/${taskId}/reject`)
      .set('Authorization', `Bearer ${token}`)
      .send({ rejectionReason: 'Faltó espejo' })
      .expect(201);
    expect(rej.body.task.status).toBe('devuelta');

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cleaning/tasks/${taskId}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .send({ evidenceNote: 'Espejo limpio' })
      .expect(201);
    const appRes = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cleaning/tasks/${taskId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(appRes.body.task.status).toBe('aprobada');

    // 5. Limpieza automática de mesa: activar, disparar Mesa 3 -> En limpieza -> aprobar -> Libre
    await request(app.getHttpServer())
      .patch('/api/v1/branches/branch-brisa-centro/cleaning/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ autoCleanOnTableFree: true })
      .expect(200);

    const floorRes = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/floor')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const mesa3 = (floorRes.body.floor.tables as Array<{ id: string; number: number }>).find(
      (t) => t.number === 3,
    );
    expect(mesa3).toBeDefined();

    const trig = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cleaning/tables/${mesa3!.id}/trigger`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tableNumber: 3 })
      .expect(201);
    expect(trig.body.task.tableNumber).toBe(3);

    const doneMesa = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/cleaning/tasks/${trig.body.task.id}/complete`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(doneMesa.body.task.status).toBe('aprobada');
  });

  it('Fases 69B–69K · Despacho, PIN 0042, privacidad de ruta multi-parada, liquidación $850, evaluación y predicción ETA sombra', async () => {
    const ownerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerRes.body.token as string;

    // 1. Activar PIN 4 dígitos y rutas multi-parada
    await request(app.getHttpServer())
      .patch('/api/v1/branches/branch-brisa-centro/logistics/policy')
      .set('Authorization', `Bearer ${token}`)
      .send({ requireDeliveryPin: true, allowMultiStopRoutes: true })
      .expect(200);

    // 2. Crear 2 pedidos para ruta multi-parada A -> B
    const catRes = await request(app.getHttpServer())
      .get('/api/v1/branches/branch-brisa-centro/catalog')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const prodId = catRes.body.products[0].id as string;

    const ordA = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        channel: 'domicilio',
        customer: { name: 'Cliente A', address: 'Calle A 100' },
        items: [{ productId: prodId, quantity: 1 }],
        sendRound: true,
      })
      .expect(201);
    const ordB = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        channel: 'domicilio',
        customer: { name: 'Cliente B', address: 'Calle B 200' },
        items: [{ productId: prodId, quantity: 1 }],
        sendRound: true,
      })
      .expect(201);

    // 3. Recepción confirma traspaso físico con PIN 0042 para A y 1122 para B
    const hoA = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/logistics/dispatch/${ordA.body.order.id}/handover`)
      .set('Authorization', `Bearer ${token}`)
      .send({ driverUserId: 'driver-1', driverName: 'Mario Reparto', forcePinForTest: '0042' })
      .expect(201);
    const hoB = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/logistics/dispatch/${ordB.body.order.id}/handover`)
      .set('Authorization', `Bearer ${token}`)
      .send({ driverUserId: 'driver-1', driverName: 'Mario Reparto', forcePinForTest: '1122' })
      .expect(201);
    expect(hoA.body.clientPinPreview).toBe('0042');

    // 4. Crear ruta multi-parada A -> B y enviar posición GPS en tramo A
    await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/logistics/routes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        driverUserId: 'driver-1',
        driverName: 'Mario Reparto',
        tripIds: [hoA.body.trip.id, hoB.body.trip.id],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/logistics/trips/${hoA.body.trip.id}/location`)
      .set('Authorization', `Bearer ${token}`)
      .send({ lat: 23.2494, lng: -106.4111, seq: 1 })
      .expect(201);

    // Privacidad 69H: Cliente A ve GPS; Cliente B NO ve GPS durante tramo A
    const trkA = await request(app.getHttpServer())
      .get(`/api/v1/public/logistics/track/branch-brisa-centro/${ordA.body.order.id}`)
      .expect(200);
    expect(trkA.body.tracking.canSeeMap).toBe(true);
    expect(trkA.body.tracking.location.lat).toBe(23.2494);

    const trkB = await request(app.getHttpServer())
      .get(`/api/v1/public/logistics/track/branch-brisa-centro/${ordB.body.order.id}`)
      .expect(200);
    expect(trkB.body.tracking.canSeeMap).toBe(false);
    expect(trkB.body.tracking.location).toBeNull();

    // 5. PIN erróneo falla; PIN correcto 0042 confirma entrega, borra GPS y es idempotente
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/logistics/trips/${hoA.body.trip.id}/deliver`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '9999' })
      .expect(400);

    const delA = await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/logistics/trips/${hoA.body.trip.id}/deliver`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pin: '0042' })
      .expect(201);
    expect(delA.body.trip.stage).toBe('entregado');
    expect(delA.body.trip.lastLocation).toBeNull();

    // Posición tardía tras entregar es rechazada (409)
    await request(app.getHttpServer())
      .post(`/api/v1/branches/branch-brisa-centro/logistics/trips/${hoA.body.trip.id}/location`)
      .set('Authorization', `Bearer ${token}`)
      .send({ lat: 23.25, lng: -106.41, seq: 2 })
      .expect(409);

    // 6. Fase 69I · Liquidación: Fondo $200 + efvo $1,200 - dev $100 - gasto $50 - remesa $400 = $850; entrega $830 -> dif -$20
    const stl = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/logistics/settlements')
      .set('Authorization', `Bearer ${token}`)
      .send({
        driverUserId: 'driver-1',
        driverName: 'Mario Reparto',
        shiftDate: '2026-12-23',
        openingFundCents: 20000,
        cashCollectedCents: 120000,
        cardCollectedCents: 50000,
        cashRefundsCents: 10000,
        authorizedExpensesCents: 5000,
        priorRemittancesCents: 40000,
        commissionCents: 8000,
        declaredCashCents: 83000,
        idempotencyKey: 'stl-test-69i',
      })
      .expect(201);
    expect(stl.body.settlement.expectedCashCents).toBe(85000);
    expect(stl.body.settlement.differenceCents).toBe(-2000);

    // 7. Fase 69J · Evaluación comida 5, pres 4, puntualidad 2, reparto 5 -> abre 1 caso de puntualidad
    const rev1 = await request(app.getHttpServer())
      .post(`/api/v1/public/logistics/review/branch-brisa-centro/${ordA.body.order.id}`)
      .send({
        organizationId: ownerRes.body.session.organization.id,
        orderFolio: ordA.body.order.folio,
        foodScore: 5,
        presentationScore: 4,
        punctualityScore: 2,
        deliveryScore: 5,
      })
      .expect(201);
    expect(rev1.body.recoveryCase.stageCause).toBe('puntualidad');

    const revDup = await request(app.getHttpServer())
      .post(`/api/v1/public/logistics/review/branch-brisa-centro/${ordA.body.order.id}`)
      .send({
        organizationId: ownerRes.body.session.organization.id,
        orderFolio: ordA.body.order.folio,
        foodScore: 5,
        presentationScore: 4,
        punctualityScore: 2,
        deliveryScore: 5,
      })
      .expect(201);
    expect(revDup.body.duplicateIgnored).toBe(true);

    // 8. Fase 69K · Predicción ETA modo sombra: 15 + 5 + 3 + 12 = 35 min (20 hasta listo)
    const eta = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/logistics/eta-shadow')
      .set('Authorization', `Bearer ${token}`)
      .send({
        basePrepMinutes: 15,
        estimatedQueueMinutes: 5,
        estimatedDispatchMinutes: 3,
        estimatedTransitMinutes: 12,
      })
      .expect(201);
    expect(eta.body.prediction.projectedReadyMinutes).toBe(20);
    expect(eta.body.prediction.projectedDeliveryMinutes).toBe(35);
  });

  it('Fase 70 · Pruebas integrales V4 (59–69): puntos $355/dev $60/doble canje, Wallets QR opaco, MAE/WAPE 11.11%, compras 2 paq, almacén 15kg, lote $75/kg, traspaso 0.5kg/retiro, upsell $105 y ejecutivo', async () => {
    const ownerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana@brisadelpuerto.mx' })
      .expect(201);
    const token = ownerRes.body.token as string;

    // Crear cliente limpio con 0 puntos para prueba exacta de Fase 59
    const custRes = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/crm/customers')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Cliente V4', phone: '6699990059', email: 'v4@test.mx' })
      .expect(201);
    const customerId = custRes.body.customer.id as string;

    // 1. Fase 59: $355 -> 35 pts; devolución $60 -> 29 pts; 2 canjes de 20 pts -> 1 pasa (deja 9), 2do 409
    const earn = await request(app.getHttpServer())
      .post('/api/v1/v4/loyalty/apply')
      .set('Authorization', `Bearer ${token}`)
      .send({ customerId, action: 'earn', eligibleAmountMxn: 355, pesosPerPoint: 10, eventKey: 'v4-earn-1' })
      .expect(201);
    expect(earn.body.customer.pointsBalance).toBe(35);

    const ref = await request(app.getHttpServer())
      .post('/api/v1/v4/loyalty/apply')
      .set('Authorization', `Bearer ${token}`)
      .send({ customerId, action: 'partial_refund', eligibleAmountMxn: 355, refundAmountMxn: 60, pesosPerPoint: 10, eventKey: 'v4-ref-1' })
      .expect(201);
    expect(ref.body.customer.pointsBalance).toBe(29);

    const red1 = await request(app.getHttpServer())
      .post('/api/v1/v4/loyalty/apply')
      .set('Authorization', `Bearer ${token}`)
      .send({ customerId, action: 'redeem', pointsToRedeem: 20, eventKey: 'v4-red-1' })
      .expect(201);
    expect(red1.body.customer.pointsBalance).toBe(9);

    await request(app.getHttpServer())
      .post('/api/v1/v4/loyalty/apply')
      .set('Authorization', `Bearer ${token}`)
      .send({ customerId, action: 'redeem', pointsToRedeem: 20, eventKey: 'v4-red-2' })
      .expect(409);

    // 2. Fase 60: Apple Wallet sandbox con QR opaco (sin teléfono/correo) y revocación sin borrar puntos
    const wp1 = await request(app.getHttpServer())
      .post('/api/v1/v4/wallet/passes')
      .set('Authorization', `Bearer ${token}`)
      .send({ customerId, provider: 'apple_wallet_sandbox' })
      .expect(201);
    expect(wp1.body.pass.opaqueQrToken).toContain('WP-');
    expect(wp1.body.pass.opaqueQrToken).not.toContain('6699990059');

    const wpRev = await request(app.getHttpServer())
      .post(`/api/v1/v4/wallet/passes/${wp1.body.pass.id}/revoke`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(wpRev.body.pass.revoked).toBe(true);

    // 3. Fase 61: Pronóstico [100, 80] vs [90, 90] -> MAE 10, WAPE 11.11%, sesgo 0
    const fc = await request(app.getHttpServer())
      .post('/api/v1/v4/forecast/metrics')
      .set('Authorization', `Bearer ${token}`)
      .send({
        points: [
          { predicted: 100, actual: 90 },
          { predicted: 80, actual: 90 },
          { predicted: 50, actual: 0, extraordinaryClosure: true },
        ],
      })
      .expect(201);
    expect(fc.body.metrics.mae).toBe(10);
    expect(fc.body.metrics.wapePct).toBe(11.11);
    expect(fc.body.metrics.meanBias).toBe(0);
    expect(fc.body.metrics.excludedClosures).toBe(1);

    // 4. Fase 62: 100x150g = 15kg + 2kg seg - 6kg libre - 3kg conf = 8kg -> 2 paq de 5kg (2kg excedente)
    const plan = await request(app.getHttpServer())
      .post('/api/v1/v4/planning/purchase-suggestion')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ingredientName: 'Camarón',
        forecastPortions: 100,
        gramsPerPortion: 150,
        safetyGrams: 2000,
        freeStockGrams: 6000,
        confirmedIncomingGrams: 3000,
        packSizeGrams: 5000,
      })
      .expect(201);
    expect(plan.body.suggestion.netMissingGrams).toBe(8000);
    expect(plan.body.suggestion.suggestedPacks).toBe(2);
    expect(plan.body.suggestion.surplusGrams).toBe(2000);

    // 5. Fase 63: Almacén central 12+8-5 = 15kg; recepción parcial 10kg deja 5kg; reintento idempotente
    const cons = await request(app.getHttpServer())
      .post('/api/v1/v4/central/consolidations')
      .set('Authorization', `Bearer ${token}`)
      .send({ ingredientName: 'Arroz', branchRequestsKg: [12, 8], centralFreeStockKg: 5 })
      .expect(201);
    expect(cons.body.consolidation.proposedPurchaseKg).toBe(15);

    const rec1 = await request(app.getHttpServer())
      .post(`/api/v1/v4/central/consolidations/${cons.body.consolidation.id}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({ receivedKg: 10, receiptKey: 'rec-63-1' })
      .expect(201);
    expect(rec1.body.consolidation.pendingKg).toBe(5);

    const recDup = await request(app.getHttpServer())
      .post(`/api/v1/v4/central/consolidations/${cons.body.consolidation.id}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({ receivedKg: 10, receiptKey: 'rec-63-1' })
      .expect(201);
    expect(recDup.body.duplicateIgnored).toBe(true);

    // 6. Fase 64–65: Lote 10kg/$600 -> 8kg útiles = $75/kg; traspaso 8kg recibe 7.5kg -> 0.5kg investigación; retiro bloquea lote
    const lot = await request(app.getHttpServer())
      .post('/api/v1/v4/kitchen-central/lots')
      .set('Authorization', `Bearer ${token}`)
      .send({ productName: 'Salsa Tampico', inputKg: 10, inputCostMxn: 600, usableOutputKg: 8 })
      .expect(201);
    expect(lot.body.lot.unitCostPerKgMxn).toBe(75);
    expect(lot.body.lot.normalWasteKg).toBe(2);

    const trf = await request(app.getHttpServer())
      .post('/api/v1/v4/transfers/dispatch')
      .set('Authorization', `Bearer ${token}`)
      .send({
        lotId: lot.body.lot.id,
        fromBranchId: 'branch-brisa-centro',
        toBranchId: 'branch-brisa-zona-dorada',
        dispatchedKg: 8,
        differentRfc: true,
      })
      .expect(201);
    expect(trf.body.transfer.crossRfcFiscalReviewRequired).toBe(true);

    const trfRec = await request(app.getHttpServer())
      .post(`/api/v1/v4/transfers/${trf.body.transfer.id}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({ receivedKg: 7.5, receiptKey: 'trf-rec-1' })
      .expect(201);
    expect(trfRec.body.transfer.investigationDiscrepancyKg).toBe(0.5);

    const recall = await request(app.getHttpServer())
      .post(`/api/v1/v4/kitchen-central/lots/${lot.body.lot.id}/recall`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);
    expect(recall.body.affectedBranchIds).toContain('branch-brisa-zona-dorada');

    // Distribución de lote retirado queda bloqueada (409)
    await request(app.getHttpServer())
      .post('/api/v1/v4/transfers/dispatch')
      .set('Authorization', `Bearer ${token}`)
      .send({
        lotId: lot.body.lot.id,
        fromBranchId: 'branch-brisa-centro',
        toBranchId: 'branch-brisa-zona-dorada',
        dispatchedKg: 1,
      })
      .expect(409);

    // 7. Fase 67: Upsell $150 + $35 - $10 = $175; costo $70 -> contribución $105
    const up = await request(app.getHttpServer())
      .post('/api/v1/v4/menu/upsell-quote')
      .set('Authorization', `Bearer ${token}`)
      .send({ baseTotalMxn: 150, upsellItemPriceMxn: 35, promoDiscountMxn: 10, combinedVariableCostMxn: 70 })
      .expect(201);
    expect(up.body.quote.totalIfAcceptedMxn).toBe(175);
    expect(up.body.quote.totalIfSkippedMxn).toBe(150);
    expect(up.body.quote.contributionMxn).toBe(105);

    // 8. Fases 68–69: Asistente ejecutivo ($20,000 - $8,000 = $12,000; sin gastos completos -> netProfitMxn null) + borrador WA idempotente
    const exec = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/v4/executive/briefing')
      .set('Authorization', `Bearer ${token}`)
      .send({ salesMxn: 20000, variableCostMxn: 8000, expensesComplete: false })
      .expect(201);
    expect(exec.body.briefing.contributionMxn).toBe(12000);
    expect(exec.body.briefing.netProfitMxn).toBeNull();
    expect(exec.body.briefing.readOnly).toBe(true);

    const drf1 = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/v4/executive/drafts')
      .set('Authorization', `Bearer ${token}`)
      .send({ kind: 'compra', summary: 'Comprar 15kg arroz', estimatedImpactMxn: 600, messageIdempotencyKey: 'wa-msg-69' })
      .expect(201);
    const drfDup = await request(app.getHttpServer())
      .post('/api/v1/branches/branch-brisa-centro/v4/executive/drafts')
      .set('Authorization', `Bearer ${token}`)
      .send({ kind: 'compra', summary: 'Comprar 15kg arroz', estimatedImpactMxn: 600, messageIdempotencyKey: 'wa-msg-69' })
      .expect(201);
    expect(drf1.body.duplicateIgnored).toBe(false);
    expect(drfDup.body.duplicateIgnored).toBe(true);
  });
});
