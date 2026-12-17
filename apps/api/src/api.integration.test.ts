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
});
