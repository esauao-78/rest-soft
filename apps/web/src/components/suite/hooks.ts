'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SessionContext } from '@mesa-norte/contracts';
import { apiClient, getStoredBranchId } from '@/lib/api-client';

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : 'Algo salió mal. Intenta de nuevo.';

export function useBranchSession() {
  const [state, setState] = useState<{
    session: SessionContext | null;
    branchId: string | null;
    label: string;
    error: string | null;
  }>({ session: null, branchId: null, label: '', error: null });
  useEffect(() => {
    let active = true;
    apiClient
      .getMe()
      .then(({ session }) => {
        if (!active) return;
        const stored = getStoredBranchId();
        const branch =
          session.allowedBranches.find((b) => b.id === stored) ?? session.allowedBranches[0];
        setState({
          session,
          branchId: branch?.id ?? null,
          label: branch ? `${session.organization.name} · ${branch.name}` : '',
          error: branch ? null : 'No tienes sucursales asignadas.',
        });
      })
      .catch((err: unknown) => {
        if (active) setState((prev) => ({ ...prev, error: messageOf(err) }));
      });
    return () => {
      active = false;
    };
  }, []);
  return state;
}

/** Carga datos y conserva los anteriores mientras llegan los nuevos. `key` null = todavía no */
export function useResource<T>(key: string | null, load: () => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string | null }>({
    data: null,
    loading: true,
    error: null,
  });
  const loadRef = useRef(load);
  loadRef.current = load;
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    setState((prev) => ({ ...prev, loading: true }));
    try {
      const data = await loadRef.current();
      if (mine === turn.current) setState({ data, loading: false, error: null });
    } catch (err) {
      if (mine === turn.current) {
        setState((prev) => ({ ...prev, loading: false, error: messageOf(err) }));
      }
    }
  }, []);
  useEffect(() => {
    if (key !== null) void reload();
  }, [key, reload]);
  return { ...state, reload };
}

/** Pestaña guardada en la dirección, para poder enlazarla y volver a ella */
export function useUrlTab<T extends string>(allowed: readonly T[], fallback: T) {
  const [tab, setTab] = useState<T>(fallback);
  const allowedRef = useRef(allowed);
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('ver') as T | null;
    if (wanted && allowedRef.current.includes(wanted)) setTab(wanted);
  }, []);
  const change = useCallback((next: T) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set('ver', next);
    window.history.replaceState(window.history.state, '', url);
  }, []);
  return [tab, change] as const;
}
