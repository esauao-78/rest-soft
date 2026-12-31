'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { getStoredToken } from '@/lib/api-client';
import { rememberStaffApp } from '@/lib/app-entry';

/** Una app recién instalada no tiene sesión: la pide y regresa a la misma app */
export function StaffAppGate({ path, children }: { path: string; children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (getStoredToken()) {
      setReady(true);
      return;
    }
    rememberStaffApp(path);
    window.location.replace('/acceso');
  }, [path]);
  return ready ? (
    children
  ) : (
    <p role="status" className="p-8 text-center text-sm text-[#48606A]">
      Abriendo…
    </p>
  );
}
