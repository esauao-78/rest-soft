'use client';

import { useEffect } from 'react';
import { CheckCircle2, HelpCircle, RotateCcw, X } from 'lucide-react';

interface ResetConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ResetConfirmModal({
  open,
  onCancel,
  onConfirm,
}: ResetConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162A32]/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#DFE5E8] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[#BD400D]">
            <RotateCcw className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 id="reset-modal-title" className="text-lg font-bold text-[#162A32]">
              ¿Restablecer demostración?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar diálogo"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-3 text-sm text-[#48606A]">
          Se restaurarán las 12 mesas iniciales de <strong>Brisa del Puerto · Sucursal Centro</strong> (incluyendo Mesa 3 en $335.00, 6 mesas libres y 1 cuenta solicitada). Los cambios guardados en este navegador se borrarán.
        </p>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-[#DFE5E8] bg-white px-4 py-2.5 text-sm font-semibold text-[#162A32] hover:bg-[#F6F7F9]"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] rounded-xl bg-[#BD400D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#9F350A]"
          >
            Sí, restablecer demo
          </button>
        </div>
      </div>
    </div>
  );
}

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
}

export function GuideModal({ open, onClose }: GuideModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const steps = [
    'Alterna entre Salón (mesas 1–8), Terraza (mesas 9–12) o Todo el local y cambia entre vista Plano y Lista.',
    'Busca la mesa 10 desde Salón para ver el acceso directo hacia Terraza.',
    'Toca la Mesa 3 para revisar su pedido de $335.00 (2 California, uno sin aguacate, y 1 Refresco).',
    'Agrega un Refresco (+$35.00) para ver el total actualizado en $370.00 y edita notas por platillo.',
    'Abre una mesa libre indicando el número de personas (el sistema impide abrir con 0 personas).',
    'Recarga la página para comprobar la persistencia local o usa «Restablecer demo» para volver al estado inicial.',
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162A32]/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#DFE5E8] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[#103D40]">
            <HelpCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 id="guide-modal-title" className="text-lg font-bold text-[#162A32]">
              Guía rápida · Fase 01 (Demostración)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar guía"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-[#48606A] hover:bg-[#F6F7F9]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-sm text-[#48606A]">
          Estás probando el prototipo navegable del salón de <strong>Mesa Norte</strong> con datos ficticios de <strong>Brisa del Puerto (Mazatlán)</strong>. No requiere conexión a internet ni procesa cobros reales.
        </p>

        <ol className="mt-4 space-y-2.5">
          {steps.map((step, index) => (
            <li
              key={index}
              className="flex items-start gap-2.5 rounded-xl border border-[#DFE5E8] bg-[#F6F7F9] p-3 text-sm text-[#162A32]"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#0F7A4D]"
                aria-hidden="true"
              />
              <span>{step}</span>
            </li>
          ))}
        </ol>

        <div className="mt-4 rounded-xl border border-[#DFE5E8] bg-[#FFFBF2] p-3 text-xs text-[#8C4300]">
          <strong>Alcance de Fase 01:</strong> Solo se muestran funciones activas del módulo de Mesas. Cobros, caja, cocina KDS y usuarios se habilitarán en las siguientes fases aprobadas.
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl bg-[#103D40] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0B2D30]"
          >
            Continuar operando
          </button>
        </div>
      </div>
    </div>
  );
}
