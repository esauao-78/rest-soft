'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { menuItemOf } from '@/components/floor/SidebarMenu';
import { readTrail, saveTrail, visitModule } from '@/lib/module-trail';

/** Recuerda por qué módulos se ha pasado, con la sección que estaba abierta */
export function ModuleTrail() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    if (menuItemOf(pathname)) {
      saveTrail(visitModule(readTrail(), search ? `${pathname}?${search}` : pathname));
    }
  }, [pathname, search]);
  return null;
}
