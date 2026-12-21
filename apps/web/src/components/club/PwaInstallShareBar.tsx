'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Download, Mail, Share2 } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface Props {
  slug: string;
  brandTitle: string;
}

export function PwaInstallShareBar({ slug, brandTitle }: Props) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Registrar Service Worker para habilitar instalación PWA
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }

    if (window.matchMedia('(display-mode: standalone)').matches) {
      setInstalled(true);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const getShareUrl = () => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/mi-club?slug=${encodeURIComponent(slug)}`;
  };

  const handleInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
      setDeferredPrompt(null);
      return;
    }
    setShowIosHelp((prev) => !prev);
  };

  const handleCopyLink = async () => {
    const url = getShareUrl();
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const shareUrl = getShareUrl();
  const mailSubject = encodeURIComponent(`Únete al Club de Lealtad de ${brandTitle}`);
  const mailBody = encodeURIComponent(
    `¡Hola!\n\nInstala la app de ${brandTitle} en tu celular, regístrate y empieza a acumular puntos y cupones exclusivos en cada visita:\n\n${shareUrl}\n\nEn Android toca "Instalar app" y en iPhone toca Compartir → Agregar a pantalla de inicio.`,
  );

  return (
    <div className="mx-4 mt-3 rounded-xl border border-[#DFE5E8] bg-white p-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-extrabold text-[#103D40]">
            Instala y comparte la app
          </p>
          <p className="text-[11px] text-[#48606A]">
            {installed
              ? 'App instalada en tu celular · lista para acumular puntos.'
              : 'Gratis para Android y iPhone · compártela por link o correo.'}
          </p>
        </div>
        {installed && (
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-2">
        {!installed && (
          <button
            type="button"
            onClick={() => void handleInstall()}
            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#BD400D] px-3 text-[11px] font-bold text-white"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Instalar app</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleCopyLink()}
          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#103D40] px-3 text-[11px] font-bold text-[#103D40]"
        >
          {copied ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>¡Link copiado!</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copiar link</span>
            </>
          )}
        </button>

        <a
          href={`mailto:?subject=${mailSubject}&body=${mailBody}`}
          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#DFE5E8] bg-[#F6F7F9] px-3 text-[11px] font-bold text-[#103D40]"
        >
          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Enviar correo</span>
        </a>
      </div>

      {showIosHelp && !installed && (
        <div className="mt-2.5 flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-[11px] text-amber-950">
          <Share2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            En <strong>iPhone (Safari)</strong>: toca el botón <strong>Compartir</strong> y elige{' '}
            <strong>«Agregar a pantalla de inicio»</strong>. En <strong>Android (Chrome)</strong>: menú ⋮ →{' '}
            <strong>«Instalar aplicación»</strong>.
          </span>
        </div>
      )}
    </div>
  );
}
