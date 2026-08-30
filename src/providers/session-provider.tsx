'use client';

import { SessionProvider as NextAuthSessionProvider } from 'next-auth/react';
import { usePathname } from 'next/navigation';

export function SessionProvider({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();

    // TCM v0.1 is an intentionally isolated, local-only workspace. Avoid a
    // NextAuth session request until this route is promoted to the product's
    // authenticated navigation.
    if (pathname?.startsWith('/tcm')) {
        return <>{children}</>;
    }

    return <NextAuthSessionProvider>{children}</NextAuthSessionProvider>;
}
