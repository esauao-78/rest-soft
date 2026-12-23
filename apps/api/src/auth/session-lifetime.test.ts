import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createConfiguredApp } from '../main';
import { TenantStoreService } from '../store/tenant-store.service';
import { AuthService, SESSION_IDLE_MS, SESSION_MAX_MS } from './auth.service';

const clerk = vi.hoisted(() => ({ sessionCreatedAt: 0 }));
vi.mock('@clerk/backend', () => ({
  verifyToken: async () => ({ sub: 'user_clerk', sid: 'sess_clerk' }),
  createClerkClient: () => ({
    users: {
      getUser: async () => ({
        primaryEmailAddressId: 'e1',
        emailAddresses: [{ id: 'e1', emailAddress: 'carlos@brisadelpuerto.mx' }],
      }),
    },
    sessions: { getSession: async () => ({ createdAt: clerk.sessionCreatedAt }) },
  }),
}));

const HOUR = 60 * 60 * 1000;

describe('Duración y cierre de sesiones', () => {
  let app: INestApplication;
  let now: number;

  const login = async (email: string) =>
    (await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email }).expect(201)).body
      .token as string;
  const me = (token: string) =>
    request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
  const post = (token: string, path: string) =>
    request(app.getHttpServer()).post(`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  const wait = (ms: number) => {
    now += ms;
  };

  beforeEach(async () => {
    now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    app = await createConfiguredApp();
    await app.init();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await app.close();
  });

  it('una sesión sin uso caduca y el 401 se distingue de otros', async () => {
    const token = await login('carlos@brisadelpuerto.mx');
    wait(SESSION_IDLE_MS - 1000);
    await me(token).expect(200);
    wait(2000);
    const res = await me(token).expect(401);
    expect(res.body.code).toBe('SESSION_EXPIRED');
    expect(res.headers['x-session-token']).toBeUndefined();
  });

  it('usar la app renueva la sesión, pero no más allá del máximo', async () => {
    let token = await login('carlos@brisadelpuerto.mx');
    expect((await me(token).expect(200)).headers['x-session-token']).toBeUndefined();
    const step = 48 * HOUR;
    for (let elapsed = step; elapsed <= SESSION_MAX_MS; elapsed += step) {
      wait(step);
      const res = await me(token).expect(200);
      token = res.headers['x-session-token'] as string;
      expect(token).toBeTruthy();
    }
    wait(HOUR);
    await me(token).expect(401);
  });

  it('acepta un token anterior a este cambio mientras sea reciente', async () => {
    const auth = app.get(AuthService) as unknown as {
      signPayload(p: object): string;
    };
    const old = (iat: number) =>
      auth.signPayload({
        membershipId: 'mem-carlos',
        userId: 'user-carlos',
        organizationId: 'org-brisa',
        iat,
      });
    await me(old(now - HOUR)).expect(200);
    await me(old(now - SESSION_IDLE_MS - 1)).expect(401);
  });

  it('el gerente cierra las sesiones de un empleado y este puede volver a entrar', async () => {
    const owner = await login('ana@brisadelpuerto.mx');
    const token = await login('carlos@brisadelpuerto.mx');
    await post(token, '/team/members/mem-ana/close-sessions').expect(403);
    await post(owner, '/team/members/no-existe/close-sessions').expect(404);
    const closedAt = Date.now() + 5000;
    vi.useFakeTimers({ now: closedAt, toFake: ['Date'] });
    now = closedAt;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await post(owner, '/team/members/mem-carlos/close-sessions').expect(201);
    vi.useRealTimers();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    wait(2 * HOUR);
    const res = await me(token).expect(401);
    expect(res.headers['x-session-token']).toBeUndefined();
    await me(owner).expect(200);
    await me(await login('carlos@brisadelpuerto.mx')).expect(200);
  });

  it('cerrar todas las sesiones no toca a otras empresas', async () => {
    const owner = await login('ana@brisadelpuerto.mx');
    const store = app.get(TenantStoreService);
    const other = store
      .getRawDatabase()
      .memberships.find((m) => m.organizationId !== 'org-brisa' && m.status === 'active')!;
    const outsider = await login(other.email);
    await post(owner, '/team/close-sessions').expect(201);
    const validAfter = store.findMembershipById('mem-ana')!.sessionsValidAfter!;
    expect(validAfter).toBeTruthy();
    now = Date.parse(validAfter) - 1;
    const stale = await login('ana@brisadelpuerto.mx');
    now += 2;
    await me(stale).expect(401);
    await me(outsider).expect(200);
  });

  it('una sesión de Clerk anterior al cierre no vuelve a entrar sola', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_x');
    clerk.sessionCreatedAt = now;
    await post('jwt', '/auth/clerk-exchange').expect(201);
    const member = app.get(TenantStoreService).findMembershipById('mem-carlos')!;
    member.sessionsValidAfter = new Date(now + 1000).toISOString();
    wait(2000);
    const res = await post('jwt', '/auth/clerk-exchange').expect(401);
    expect(res.body.code).toBe('SESSION_CLOSED');
    clerk.sessionCreatedAt = now;
    await post('jwt', '/auth/clerk-exchange').expect(201);
  });
});
