'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Building2, FlaskConical, ShieldAlert } from 'lucide-react';
import {
  resolveMemberAllowedViews,
  type FloorState,
  type SessionContext,
  type UserViewKey,
} from '@mesa-norte/contracts';

const VIEW_TO_ROUTE: Record<UserViewKey, string> = {
  mesas: '/operacion/mesas',
  pedidos: '/operacion/pedidos',
  cocina: '/operacion/cocina',
  caja: '/operacion/caja',
  impresion: '/operacion/impresion',
  clientes: '/operacion/clientes',
  tienda: '/operacion/reparto',
  whatsapp: '/operacion/whatsapp-ia',
  productos: '/administracion/productos',
  inventario: '/administracion/inventario',
  finanzas: '/administracion/finanzas',
  pagos_cfdi: '/administracion/pagos-cfdi',
  rh: '/rh',
  configuracion: '/configuracion/equipo',
};
import {
  apiClient,
  ApiClientError,
  getStoredBranchId,
  getStoredToken,
  setStoredBranchId,
  setStoredToken,
} from '@/lib/api-client';
import { FloorWorkspace } from './FloorWorkspace';
import { useClerkEnabled, useClerkSignOut } from '@/components/auth/ClerkWrapper';

export function AuthenticatedFloorShell() {
  const router = useRouter();
  const clerkEnabled = useClerkEnabled();
  const clerkSignOut = useClerkSignOut();
  const [session, setSession] = useState<SessionContext | null>(null);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [floorState, setFloorState] = useState<FloorState | null>(null);
  const [loading, setLoading] = useState(true);
  const [switchingBranch, setSwitchingBranch] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(
    null,
  );
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const loadBranchFloor = useCallback(async (branchId: string) => {
    setSwitchingBranch(true);
    // Limpiar datos previos inmediatamente al cambiar de sucursal
    setFloorState(null);
    try {
      const res = await apiClient.getBranchFloor(branchId);
      setActiveBranchId(branchId);
      setStoredBranchId(branchId);
      setFloorState(res.floor);
      setError(null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401 || err.status === 403) {
          setError({ code: err.code, message: err.message });
        } else {
          setError({ code: err.code, message: err.message });
        }
      } else {
        setError({
          code: 'UNKNOWN',
          message: 'No se pudo cargar el salón de esta sucursal.',
        });
      }
    } finally {
      setSwitchingBranch(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    apiClient
      .getMe()
      .then(async (res) => {
        if (!active) return;
        setSession(res.session);
        const views = resolveMemberAllowedViews(res.session.role, res.session.allowedViews);
        if (!views.includes('mesas') && views[0]) {
          router.replace(VIEW_TO_ROUTE[views[0]] ?? '/operacion/cocina');
          return;
        }
        if (views.length === 0) {
          setError({
            code: 'NO_VIEWS',
            message: 'Tu cuenta no tiene pantallas asignadas. Pide a tu encargado que te asigne una.',
          });
          setLoading(false);
          return;
        }
        const storedBranch = getStoredBranchId();
        const validStored = res.session.allowedBranches.find(
          (b) => b.id === storedBranch,
        );
        const targetBranchId =
          validStored?.id ?? res.session.allowedBranches[0]?.id ?? null;

        if (!targetBranchId) {
          setError({
            code: 'NO_BRANCHES',
            message: 'Tu cuenta no tiene sucursales asignadas en esta empresa.',
          });
          setLoading(false);
          return;
        }

        await loadBranchFloor(targetBranchId);
        if (active) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiClientError) {
          setError({ code: err.code, message: err.message });
          if (err.status === 401 || err.status === 403) {
            setStoredToken(null);
          }
        } else {
          setError({
            code: 'NETWORK_ERROR',
            message: 'No se pudo validar tu sesión con el servidor.',
          });
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadBranchFloor, router]);

  const handlePersistFloor = useCallback(
    async (next: FloorState) => {
      if (!activeBranchId) return;
      try {
        const saved = await apiClient.saveBranchFloor(activeBranchId, next);
        const savedLineIds = new Set(
          saved.floor.tables.flatMap((t) => t.orderItems.map((i) => i.id)),
        );
        const rejected = next.tables.flatMap((t) =>
          t.orderItems
            .filter((i) => !savedLineIds.has(i.id))
            .map((i) => `${i.name} (Mesa ${t.number})`),
        );
        if (rejected.length > 0) {
          await loadBranchFloor(activeBranchId);
          setSaveNotice(
            `No se guardó: ${rejected.join(', ')}. La cuenta ya se cobró o el producto ya no está en el menú. Las mesas se actualizaron.`,
          );
        } else {
          setSaveNotice(null);
        }
      } catch (err) {
        if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
          setFloorState(null);
          setSession(null);
          setStoredToken(null);
          setError({ code: err.code, message: err.message });
          return;
        }
        setSaveNotice(
          `No se guardó el último cambio en mesas. ${err instanceof ApiClientError ? err.message : 'Revisa tu conexión.'}`,
        );
      }
    },
    [activeBranchId, loadBranchFloor],
  );

  const handleSwitchBranch = useCallback(
    (nextBranchId: string) => {
      if (nextBranchId === activeBranchId) return;
      void loadBranchFloor(nextBranchId);
    },
    [activeBranchId, loadBranchFloor],
  );

  const handleLogout = useCallback(() => {
    setStoredToken(null);
    setStoredBranchId(null);
    setSession(null);
    setFloorState(null);
    if (clerkEnabled) {
      void clerkSignOut().finally(() => {
        router.push('/acceso');
      });
      return;
    }
    router.push('/acceso');
  }, [clerkEnabled, clerkSignOut, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] p-6">
        <div className="w-full max-w-md rounded-xl border border-[#DFE5E8] bg-white p-6 text-center shadow-xs">
          <div className="mx-auto h-10 w-10 animate-pulse rounded-xl bg-[#103D40]/20" />
          <p className="mt-3 text-sm font-semibold text-[#162A32]">
            Validando sesión y cargando sucursal...
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] p-4">
        <div
          role="alert"
          className="w-full max-w-lg rounded-xl border border-[#F5B5B5] bg-white p-6 shadow-sm"
        >
          <div className="flex items-center gap-2.5 text-[#9B1C1C]">
            <ShieldAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
            <h1 className="text-lg font-bold">Acceso restringido o sesión finalizada</h1>
          </div>
          <p className="mt-3 text-sm text-[#162A32]">{error.message}</p>
          <p className="mt-1 text-xs text-[#48606A]">Código: {error.code}</p>

          <div className="mt-5 flex flex-wrap gap-2.5">
            <Link
              href="/acceso"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#9F350A]"
            >
              <Building2 className="h-4 w-4" aria-hidden="true" />
              <span>Ir a inicio de sesión</span>
            </Link>
            {!clerkEnabled && (
              <Link
                href="/demo"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DFE5E8] bg-white px-4 py-2.5 text-sm font-semibold text-[#162A32] hover:bg-[#F6F7F9]"
              >
                <FlaskConical className="h-4 w-4" aria-hidden="true" />
                <span>Abrir demostración aislada</span>
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] p-4">
        <div className="w-full max-w-lg rounded-xl border border-[#DFE5E8] bg-white p-6 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#103D40] text-white">
            <Building2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-[#162A32]">
            Inicia sesión en tu restaurante
          </h1>
          <p className="mt-2 text-sm text-[#48606A]">
            {clerkEnabled
              ? 'Accede con tu cuenta para administrar mesas, pedidos, caja, inventario y finanzas de tu restaurante.'
              : 'La ruta /operacion/mesas usa datos persistentes aislados por empresa y sucursal. Puedes entrar con una cuenta de prueba o explorar la demostración aislada.'}
          </p>

          <div className="mt-6 flex flex-col justify-center gap-2.5 sm:flex-row">
            <Link
              href="/acceso"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#BD400D] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9F350A]"
            >
              <Building2 className="h-4 w-4" aria-hidden="true" />
              <span>{clerkEnabled ? 'Iniciar sesión' : 'Seleccionar cuenta de empresa'}</span>
            </Link>
            {!clerkEnabled && (
              <Link
                href="/demo"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#DFE5E8] bg-white px-5 py-2.5 text-sm font-semibold text-[#162A32] hover:bg-[#F6F7F9]"
              >
                <FlaskConical className="h-4 w-4" aria-hidden="true" />
                <span>Ver demo aislada</span>
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (switchingBranch || !floorState || !activeBranchId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] p-6">
        <div className="w-full max-w-md rounded-xl border border-[#DFE5E8] bg-white p-6 text-center shadow-xs">
          <AlertCircle
            className="mx-auto h-8 w-8 animate-pulse text-[#103D40]"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-semibold text-[#162A32]">
            Cambiando sucursal y limpiando datos previos...
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      {saveNotice && (
        <div
          role="alert"
          className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-xl items-start justify-between gap-3 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-sm font-semibold text-[#9B1C1C] shadow-lg"
        >
          <span>{saveNotice}</span>
          <button
            type="button"
            onClick={() => setSaveNotice(null)}
            className="min-h-[32px] shrink-0 rounded-lg px-2 text-xs font-bold underline"
          >
            Cerrar
          </button>
        </div>
      )}
      <FloorWorkspace
        key={activeBranchId}
        authSession={session}
        activeBranchId={activeBranchId}
        initialFloorState={floorState}
        onPersistFloor={handlePersistFloor}
        onSwitchBranch={handleSwitchBranch}
        onLogout={handleLogout}
      />
    </>
  );
}
