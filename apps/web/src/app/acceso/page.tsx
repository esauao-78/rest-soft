'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  FlaskConical,
  ShieldCheck,
  UtensilsCrossed,
} from 'lucide-react';
import { ROLE_LABELS, type TestAccountSummary } from '@mesa-norte/contracts';
import {
  apiClient,
  ApiClientError,
  setStoredBranchId,
  setStoredToken,
} from '@/lib/api-client';
import { ClerkLoginPanel } from '@/components/auth/ClerkLoginPanel';
import { takeLanding } from '@/lib/app-entry';
import { useClerkEnabled } from '@/components/auth/ClerkWrapper';

export default function AccesoPage() {
  const router = useRouter();
  const clerkEnabled = useClerkEnabled();
  const [accounts, setAccounts] = useState<TestAccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [submittingEmail, setSubmittingEmail] = useState<string | null>(null);
  const [manualEmail, setManualEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sessionEnded, setSessionEnded] = useState(false);

  useEffect(() => {
    setSessionEnded(new URLSearchParams(window.location.search).get('motivo') === 'sesion');
  }, []);

  useEffect(() => {
    if (clerkEnabled) {
      setLoading(false);
      return;
    }
    let active = true;
    apiClient
      .listTestAccounts()
      .then((res) => {
        if (!active) return;
        setAccounts(res.accounts);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo consultar la lista de cuentas de prueba.',
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [clerkEnabled]);

  const handleLogin = async (email: string) => {
    setError(null);
    setSubmittingEmail(email);
    try {
      const res = await apiClient.login(email);
      setStoredToken(res.token);
      setStoredBranchId(res.session.allowedBranches[0]?.id ?? null);
      router.push(takeLanding());
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(`${err.message} (Código: ${err.code})`);
      } else {
        setError('No se pudo iniciar sesión.');
      }
      setSubmittingEmail(null);
    }
  };

  const groupedByOrg = accounts.reduce<Record<string, TestAccountSummary[]>>(
    (acc, account) => {
      const list = acc[account.organizationName] ?? [];
      list.push(account);
      acc[account.organizationName] = list;
      return acc;
    },
    {},
  );

  return (
    <div className="min-h-screen bg-[#F6F7F9] px-4 py-8 text-[#162A32]">
      <div className="mx-auto max-w-4xl space-y-6">
        {sessionEnded && (
          <p role="status" className="rounded-xl bg-[#FFF5E0] px-4 py-3 text-sm text-[#8C4300]">
            Tu sesión caducó o la cerró un encargado. Inicia sesión de nuevo.
          </p>
        )}
        {/* Encabezado de marca */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#103D40] p-6 text-white shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#BD400D] text-white">
              <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold">Restia · Acceso</h1>
                {!clerkEnabled && (
                  <span className="rounded-md bg-[#FFF5E0] px-2 py-0.5 text-xs font-bold text-[#8C4300]">
                    Adaptador local de pruebas
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-sm text-white/80">
                Plataforma SaaS multiempresa para administración de restaurantes en México.
              </p>
            </div>
          </div>

          {!clerkEnabled ? (
            <Link
              href="/demo"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/25"
            >
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
              <span>Ir a demostración aislada</span>
            </Link>
          ) : (
            <Link
              href="/planes"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/25"
            >
              <span>Ver planes</span>
            </Link>
          )}
        </div>

        {/* Acceso real con Clerk (visible cuando NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY está configurada) */}
        <ClerkLoginPanel />

        {!clerkEnabled && (
          <>
            {/* Nota de adaptador local Clerk */}
            <div className="flex items-start gap-2.5 rounded-xl border border-[#B5D1FB] bg-[#F5F9FF] p-4 text-sm text-[#134B9A]">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <strong>Aislamiento comprobado en API real (/api/v1):</strong> Cada empresa corresponde a una organización independiente. La demostración en{' '}
                <Link href="/demo" className="font-bold underline">
                  /demo
                </Link>{' '}
                permanece aislada y nunca importa sus pedidos a las empresas reales.
              </div>
            </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F5B5B5] bg-[#FFF2F2] p-4 text-sm font-semibold text-[#9B1C1C]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Cuentas de prueba agrupadas por empresa */}
        {loading ? (
          <div className="rounded-xl border border-[#DFE5E8] bg-white p-8 text-center text-sm text-[#48606A]">
            Cargando empresas de prueba desde la API...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {Object.entries(groupedByOrg).map(([orgName, orgAccounts]) => (
              <section
                key={orgName}
                className="rounded-xl border border-[#DFE5E8] bg-white p-5 shadow-2xs"
              >
                <div className="flex items-center gap-2 border-b border-[#DFE5E8] pb-3">
                  <Building2 className="h-5 w-5 text-[#103D40]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#162A32]">{orgName}</h2>
                </div>

                <ul className="mt-3 space-y-2.5">
                  {orgAccounts.map((acc) => {
                    const isRevoked = acc.status === 'revoked';
                    return (
                      <li
                        key={acc.email}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-[#162A32]">
                              {acc.fullName}
                            </span>
                            <span className="rounded-md bg-[#103D40]/10 px-2 py-0.5 text-[11px] font-bold text-[#103D40]">
                              {ROLE_LABELS[acc.role]}
                            </span>
                            {isRevoked && (
                              <span className="rounded-md bg-[#FFF2F2] px-2 py-0.5 text-[11px] font-bold text-[#9B1C1C]">
                                Revocado
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-[#48606A]">
                            {acc.email}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#48606A]">
                            Sucursales: {acc.branchNames.join(', ') || 'Ninguna'}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={submittingEmail === acc.email}
                          onClick={() => void handleLogin(acc.email)}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-[#BD400D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#9F350A] disabled:opacity-50"
                        >
                          <span>
                            {submittingEmail === acc.email ? 'Entrando...' : 'Entrar'}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}

        {/* Ingreso manual por correo */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualEmail.trim()) void handleLogin(manualEmail.trim());
          }}
          className="rounded-xl border border-[#DFE5E8] bg-white p-5"
        >
          <label
            htmlFor="manual-email-input"
            className="block text-sm font-bold text-[#162A32]"
          >
            O inicia sesión ingresando tu correo directamente
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="manual-email-input"
              type="email"
              value={manualEmail}
              onChange={(e) => setManualEmail(e.target.value)}
              placeholder="Ej. carlos@brisadelpuerto.mx"
              className="h-11 flex-1 rounded-xl border border-[#DFE5E8] px-3 text-sm text-[#162A32]"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-[#103D40] px-5 py-2 text-sm font-bold text-white hover:bg-[#0B2D30]"
            >
              Iniciar sesión
            </button>
          </div>
        </form>
          </>
        )}
      </div>
    </div>
  );
}
