'use client';

import React, { createContext, useContext, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

const LimitedAccessContext = createContext(false);

/** true se l'utente vede solo le schede assegnate e nessun importo. */
export function useLimitedAccess(): boolean {
  return useContext(LimitedAccessContext);
}

const LIMITED_PAGES = [
  /^\/crm\/contacts$/,
  /^\/crm\/leads\/[^/]+$/,
  /^\/crm\/companies\/[^/]+$/,
  /^\/crm\/calendar$/,
  /^\/crm\/projects(\/.*)?$/,
  /^\/crm\/tasks(\/.*)?$/,
];

/**
 * Fornisce il flag "accesso limitato" alle pagine e porta alla Rubrica chi apre
 * una sezione che non gli spetta (i dati sono comunque bloccati dal server).
 */
export function AccessProvider({ limited, children }: { limited: boolean; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const allowed = !limited || LIMITED_PAGES.some((re) => re.test(pathname));

  useEffect(() => {
    if (!allowed) router.replace('/crm/contacts');
  }, [allowed, router]);

  return <LimitedAccessContext.Provider value={limited}>{allowed ? children : null}</LimitedAccessContext.Provider>;
}
