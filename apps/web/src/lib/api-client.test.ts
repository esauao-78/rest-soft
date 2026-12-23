import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient, getStoredToken, setStoredToken } from './api-client';

const reply = (status: number, body: object, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

describe('Sesión en el navegador', () => {
  beforeEach(() => setStoredToken('actual'));
  afterEach(() => {
    vi.unstubAllGlobals();
    setStoredToken(null);
  });

  it('guarda el token renovado', async () => {
    vi.stubGlobal('fetch', async () => reply(200, {}, { 'x-session-token': 'renovado' }));
    await apiClient.getMe();
    expect(getStoredToken()).toBe('renovado');
  });

  it('una respuesta tardía no pisa la sesión del empleado que acaba de entrar', async () => {
    vi.stubGlobal('fetch', async () => {
      setStoredToken('otro-empleado');
      return reply(200, {}, { 'x-session-token': 'renovado' });
    });
    await apiClient.getMe();
    expect(getStoredToken()).toBe('otro-empleado');
  });

  it('borra la sesión caducada, pero no por un PIN incorrecto', async () => {
    vi.stubGlobal('fetch', async () => reply(401, { code: 'UNAUTHORIZED', message: 'PIN' }));
    await expect(apiClient.getMe()).rejects.toThrow('PIN');
    expect(getStoredToken()).toBe('actual');
    vi.stubGlobal('fetch', async () => reply(401, { code: 'SESSION_EXPIRED', message: 'x' }));
    await expect(apiClient.getMe()).rejects.toThrow();
    expect(getStoredToken()).toBeNull();
  });
});
