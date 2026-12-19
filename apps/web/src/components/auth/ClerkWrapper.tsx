'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { ClerkProvider } from '@clerk/nextjs';

const ClerkEnabledContext = createContext(false);

export function useClerkEnabled(): boolean {
  return useContext(ClerkEnabledContext);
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
      <ClerkProvider publishableKey={key}>{children}</ClerkProvider>
    </ClerkEnabledContext.Provider>
  );
}
