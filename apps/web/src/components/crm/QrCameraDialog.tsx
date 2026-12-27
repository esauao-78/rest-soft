'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/** Lee un QR con la cámara y se cierra al encontrarlo */
export function QrCameraDialog({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useRef(onCode);
  read.current = onCode;

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    let active = true;
    let timer: number | undefined;
    let stream: MediaStream | null = null;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Este navegador no permite usar la cámara.');
      }
      const { default: jsQR } = await import('jsqr');
      const opened = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      stream = opened;
      if (!active || !video.current) return opened.getTracks().forEach((t) => t.stop());
      video.current.srcObject = opened;
      await video.current.play();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const look = () => {
        const v = video.current;
        if (!active || !v || !context) return;
        if (v.readyState === v.HAVE_ENOUGH_DATA) {
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          context.drawImage(v, 0, 0);
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(data, canvas.width, canvas.height)?.data.trim();
          if (code) return read.current(code);
        }
        timer = window.setTimeout(look, 150);
      };
      look();
    };
    start().catch((err: unknown) => {
      if (!active) return;
      const name = err instanceof DOMException ? err.name : '';
      setError(
        name === 'NotAllowedError'
          ? 'Permite el uso de la cámara en tu navegador, o escribe el teléfono.'
          : name === 'NotFoundError'
            ? 'Este equipo no tiene cámara. Usa un lector o escribe el teléfono.'
            : 'No se pudo abrir la cámara. Usa un lector o escribe el teléfono.',
      );
    });
    return () => {
      active = false;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label="Escanear tarjeta"
      onClose={(e) => {
        // El aviso de cierre no debe llegar al diálogo de cobro que lo contiene
        e.stopPropagation();
        onClose();
      }}
      onCancel={(e) => e.stopPropagation()}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl bg-white p-4 text-[#162A32] backdrop:bg-black/50"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold">Escanear tarjeta</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar cámara"
          className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#F6F7F9]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-semibold text-[#9B1C1C]">
          {error}
        </p>
      ) : (
        <>
          <video
            ref={video}
            muted
            playsInline
            className="aspect-square w-full rounded-lg bg-[#162A32] object-cover"
          />
          <p className="mt-2 text-sm text-[#48606A]">Apunta al QR de la tarjeta del cliente.</p>
        </>
      )}
    </dialog>
  );
}
