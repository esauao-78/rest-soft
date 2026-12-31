'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Download } from 'lucide-react';
import type { InstallableApp } from '@/lib/installable-apps';
import { usePwaInstall } from '@/lib/use-pwa-install';
import { BUTTON } from '@/components/suite/kit';

type Device = 'iphone' | 'android' | 'computadora';

const STEPS: Record<Device, string[]> = {
  iphone: [
    'Abre esta página en Safari.',
    'Toca el botón Compartir (el cuadro con una flecha hacia arriba).',
    'Elige «Agregar a pantalla de inicio» y toca «Agregar».',
  ],
  android: [
    'Abre esta página en Chrome.',
    'Toca el menú ⋮ de arriba a la derecha.',
    'Elige «Instalar aplicación» o «Agregar a pantalla principal».',
  ],
  computadora: ['Abre este mismo enlace en el celular donde vas a usar la app.'],
};

function readDevice(): { device: Device; insideOtherApp: boolean } {
  const ua = navigator.userAgent;
  // El iPad se presenta como Mac, pero tiene pantalla táctil
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
  return {
    device: apple ? 'iphone' : /Android/.test(ua) ? 'android' : 'computadora',
    insideOtherApp: /FBAN|FBAV|Instagram/.test(ua),
  };
}

/** Página pública que recibe quien va a instalar una app */
export function InstallApp({ app }: { app: InstallableApp }) {
  const { installed, install } = usePwaInstall();
  const [phone, setPhone] = useState<ReturnType<typeof readDevice> | null>(null);
  const [manual, setManual] = useState(false);
  useEffect(() => setPhone(readDevice()), []);

  const showSteps = !installed && phone && (manual || phone.device !== 'android');
  return (
    <main className="min-h-screen bg-[#F6F7F9] px-4 py-8 text-[#162A32]">
      <div className="mx-auto max-w-md space-y-5 rounded-2xl border border-[#DFE5E8] bg-white p-6">
        <div className="space-y-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/restia-app-192.png" alt="" className="mx-auto h-20 w-20 rounded-2xl" />
          <h1 className="break-words text-2xl font-bold">{app.name}</h1>
          <p className="text-sm text-[#48606A]">{app.description}</p>
        </div>

        {installed ? (
          <p role="status" className="flex gap-2 rounded-xl bg-[#E8F7F0] p-3 text-sm text-[#0B6640]">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            Lista. Búscala entre las apps de tu celular.
          </p>
        ) : (
          phone?.device !== 'iphone' && (
            <button
              type="button"
              onClick={async () => setManual(!(await install()))}
              className={`${BUTTON.primary} w-full`}
            >
              <Download className="h-5 w-5" aria-hidden="true" />
              Instalar app
            </button>
          )
        )}

        {phone?.insideOtherApp && (
          <p className="rounded-xl bg-[#FFF3D6] p-3 text-sm text-[#8C4300]">
            Estás dentro de otra app y desde aquí no se puede instalar. Copia el enlace y ábrelo en{' '}
            {phone.device === 'iphone' ? 'Safari' : 'Chrome'}.
          </p>
        )}
        {showSteps && (
          <section className="space-y-2 text-sm">
            <h2 className="font-bold">Cómo instalarla</h2>
            <ol className="list-decimal space-y-2 pl-5">
              {STEPS[phone.device].map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
        )}
        <a href={app.start} className={`${BUTTON.plain} w-full`}>
          {installed ? 'Abrir' : 'Usarla sin instalar'}
        </a>
      </div>
    </main>
  );
}
