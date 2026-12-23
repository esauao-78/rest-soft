'use client';

import Link from 'next/link';
import { ArrowLeft, Sparkles } from 'lucide-react';

export default function OperacionLimpiezaPlaceholderPage() {
  return (
    <div className="min-h-screen bg-[#F6F7F9] p-6 text-[#162A32]">
      <div className="mx-auto max-w-lg rounded-2xl border border-[#DFE5E8] bg-white p-6 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EBF4F4] text-[#103D40]">
          <Sparkles className="h-6 w-6" />
        </div>
        <h1 className="mt-3 text-lg font-extrabold">Mis tareas de limpieza</h1>
        <p className="mt-1 text-xs text-[#48606A]">
          El perfil de limpieza ya está enlazado a esta pantalla. El planificador completo y rotación
          automática se habilitarán en la Fase 69O.
        </p>
        <Link
          href="/operacion/mesas"
          className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#103D40] px-4 text-xs font-bold text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver
        </Link>
      </div>
    </div>
  );
}
