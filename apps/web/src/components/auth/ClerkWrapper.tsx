'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { ClerkProvider, useClerk } from '@clerk/nextjs';

const ClerkEnabledContext = createContext(false);
const ClerkSignOutContext = createContext<() => Promise<void>>(async () => {});

export function useClerkEnabled(): boolean {
  return useContext(ClerkEnabledContext);
}

export function useClerkSignOut(): () => Promise<void> {
  return useContext(ClerkSignOutContext);
}

function ClerkSignOutBridge({ children }: { children: ReactNode }) {
  const { signOut } = useClerk();
  const handleSignOut = async () => {
    try {
      await signOut({ redirectUrl: '/acceso' });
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
