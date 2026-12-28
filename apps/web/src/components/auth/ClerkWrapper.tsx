'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { ClerkProvider, useClerk } from '@clerk/nextjs';
import { setStoredToken } from '@/lib/api-client';
import { clearTrail } from '@/lib/module-trail';

/** `stay` cierra la cuenta de Clerk sin salir de la pantalla actual */
type ClerkSignOut = (options?: { stay?: boolean }) => Promise<void>;

const ClerkEnabledContext = createContext(false);
const ClerkSignOutContext = createContext<ClerkSignOut>(async () => {});

export function useClerkEnabled(): boolean {
  return useContext(ClerkEnabledContext);
}

export function useClerkSignOut(): ClerkSignOut {
  return useContext(ClerkSignOutContext);
}

function ClerkSignOutBridge({ children }: { children: ReactNode }) {
  const { signOut } = useClerk();
  const handleSignOut: ClerkSignOut = async (options) => {
    try {
      if (options?.stay) await signOut(() => undefined);
      else await signOut({ redirectUrl: '/acceso' });
    } catch {
      // Fallback si la sesión ya había expirado
    }
  };
  return (
    <ClerkSignOutContext.Provider value={handleSignOut}>
      {children}
    </ClerkSignOutContext.Provider>
  );
}

/** Cierra la sesión de Restia y la de Clerk; si no, `/acceso` volvería a entrar sola. */
export function useLogout(): () => void {
  const clerkSignOut = useClerkSignOut();
  return () => {
    setStoredToken(null);
    clearTrail();
    void clerkSignOut().finally(() => window.location.assign('/acceso'));
  };
}

export function ClerkAuthWrapper({
  publishableKey,
  children,
}: {
  publishableKey: string;
  children: ReactNode;
}) {
  const key = publishableKey || process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || '';
  if (!key) {
    return (
      <ClerkEnabledContext.Provider value={false}>{children}</ClerkEnabledContext.Provider>
    );
  }
  return (
    <ClerkEnabledContext.Provider value={true}>
      <ClerkProvider publishableKey={key}>
        <ClerkSignOutBridge>{children}</ClerkSignOutBridge>
      </ClerkProvider>
    </ClerkEnabledContext.Provider>
  );
}
