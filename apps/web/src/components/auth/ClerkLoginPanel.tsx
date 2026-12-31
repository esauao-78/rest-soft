'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Show,
  SignInButton,
  SignUpButton,
  UserButton,
  useAuth,
  useUser,
} from '@clerk/nextjs';
import { AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react';
import {
  apiClient,
  ApiClientError,
  setStoredBranchId,
  setStoredToken,
} from '@/lib/api-client';
import { useClerkEnabled, useClerkSignOut } from '@/components/auth/ClerkWrapper';
import { takeLanding } from '@/lib/app-entry';

function ClerkInnerPanel() {
  const router = useRouter();
  const { isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const clerkSignOut = useClerkSignOut();
  const signOutRef = useRef(clerkSignOut);
  signOutRef.current = clerkSignOut;
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleEnterApp = useCallback(async () => {
    setSyncing(true);
    setError(null);
    try {
      const clerkJwt = await getToken();
      if (!clerkJwt) {
        setError('No se pudo obtener el token de sesión de Clerk. Intenta de nuevo.');
        setSyncing(false);
        return;
      }
      const res = await apiClient.exchangeClerkToken(clerkJwt);
      setStoredToken(res.token);
      setStoredBranchId(res.session.allowedBranches[0]?.id ?? null);
      router.push(takeLanding());
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.code === 'SESSION_CLOSED' ? err.message : `${err.message} (${err.code})`);
        if (err.code === 'SESSION_CLOSED') await signOutRef.current({ stay: true });
      } else {
        setError('No se pudo vincular tu sesión de Clerk con el servidor API.');
      }
      setSyncing(false);
    }
  }, [getToken, router]);

  useEffect(() => {
    if (isSignedIn) {
      void handleEnterApp();
    }
  }, [isSignedIn, handleEnterApp]);

  return (
    <section className="space-y-4 rounded-xl border-2 border-[#103D40] bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-extrabold text-[#162A32]">
              Acceso Seguro con Clerk (Google / Correo y Contraseña)
            </h2>
            <p className="text-xs text-[#48606A]">
              Inicia sesión o crea tu cuenta real vinculada a Restia.
            </p>
          </div>
        </div>
        <Show when="signed-in">
          <UserButton />
        </Show>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-3 text-xs font-semibold text-[#9B1C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <Show when="signed-out">
        <div className="flex flex-wrap gap-3">
          <SignInButton mode="modal">
            <button
              type="button"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#103D40] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0B2C2E]"
            >
              <span>Iniciar sesión con Clerk</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </SignInButton>
          <SignUpButton mode="modal">
            <button
              type="button"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#BD400D] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9F350A]"
            >
              <span>Crear cuenta nueva</span>
            </button>
          </SignUpButton>
        </div>
      </Show>

      <Show when="signed-in">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#E8F7F0] p-3.5 text-xs text-[#0B6640]">
          <div>
            <strong>
              Sesión activa:{' '}
              {user?.fullName || user?.primaryEmailAddress?.emailAddress || 'Usuario'}
            </strong>
            <div className="text-[11px]">
              {syncing
                ? 'Conectando con tu restaurante...'
                : 'Listo para ingresar al panel operativo.'}
            </div>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleEnterApp()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#103D40] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            <span>{syncing ? 'Entrando...' : 'Entrar a Mesas'}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </Show>
    </section>
  );
}

export function ClerkLoginPanel() {
  const clerkEnabled = useClerkEnabled();
  if (!clerkEnabled) {
    return null;
  }
  return <ClerkInnerPanel />;
}
