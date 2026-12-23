'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, KeyRound, Users, X } from 'lucide-react';
import { useClerkSignOut } from '@/components/auth/ClerkWrapper';
import { apiClient, setStoredBranchId, setStoredToken } from '@/lib/api-client';

interface Props {
  currentUserName: string;
  onClose: () => void;
}

export function SwitchEmployeeModal({ currentUserName, onClose }: Props) {
  const router = useRouter();
  const clerkSignOut = useClerkSignOut();
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.switchEmployeeByPin({
        identifier: identifier.trim(),
        pin: pin.trim(),
        deviceLabel: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 48) : 'Tablet',
      });
      setStoredToken(res.token);
      // La cuenta con la que se abrió la tableta no debe quedar disponible para el siguiente empleado
      await clerkSignOut({ stay: true });
      const firstBranch = res.session.allowedBranches[0];
      if (firstBranch) setStoredBranchId(firstBranch.id);
      const targetRoute = res.session.operationalProfile?.homeRoute || '/operacion/mesas';
      onClose();
      router.replace(targetRoute);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar de empleado.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162A32]/60 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#DFE5E8] bg-[#103D40] px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4" />
            <div>
              <h2 className="text-sm font-extrabold">Cambiar empleado</h2>
              <p className="text-[11px] text-white/75">Sesión actual: {currentUserName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSwitch(e)} className="space-y-3 p-4">
          <p className="text-xs text-[#48606A]">
            Ingresa tu código de empleado (ej. <code className="font-mono font-bold">MES-01</code>) o
            correo y tu <strong>PIN operativo personal</strong>.
          </p>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-[#9B1C1C]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-[#48606A]">
              Código de empleado o correo
            </label>
            <input
              type="text"
              required
              autoFocus
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Ej. MES-01 o mesero@restaurante.mx"
              className="mt-1 h-10 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-xs font-semibold"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-[#48606A]">
              PIN personal (4 a 6 dígitos)
            </label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="mt-1 h-11 w-full rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] px-3 font-mono text-base font-extrabold tracking-widest"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-10 flex-1 rounded-xl border border-[#DFE5E8] bg-white text-xs font-bold text-[#48606A]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#BD400D] text-xs font-extrabold text-white disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {busy ? 'Validando…' : 'Entrar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
