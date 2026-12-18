'use client';

/**
 * Ricerca di un contatto: prima nella rubrica del CRM, poi in Google Contatti.
 * Se si sceglie una persona che è solo in Google, viene importata come prospect
 * e restituita già con la sua scheda nel CRM.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

export interface PickedContact {
  id: string;
  name: string;
  company: string | null;
  leadId: string | null;
  companyId: string | null;
}

interface GoogleHit {
  resourceName: string;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  inCrm: { id: string; companyName: string } | null;
}

let crmCache: PickedContact[] | null = null;

const norm = (v: string | null | undefined) =>
  (v || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function ContactPicker({
  onPick,
  autoFocus,
  placeholder = 'Per chi? (facoltativo) Cerca un contatto…',
}: {
  onPick: (c: PickedContact) => void;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const [crm, setCrm] = useState<PickedContact[] | null>(crmCache);
  const [google, setGoogle] = useState<GoogleHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const loadCrm = (force = false) => {
    if (crmCache && !force) return;
    fetch('/api/contacts', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { contacts: [] }))
      .then((d) => {
        crmCache = d.contacts || [];
        setCrm(crmCache);
      })
      .catch(() => setCrm([]));
  };

  useEffect(() => {
    if (autoFocus) loadCrm();
  }, [autoFocus]);

  // Google: si cerca dopo una breve pausa nella scrittura
  useEffect(() => {
    const term = q.trim();
    setError(null);
    if (term.length < 2) {
      setGoogle([]);
      setSearching(false);
      return;
    }
    const my = ++seq.current;
    setSearching(true);
    const t = window.setTimeout(() => {
      fetch(`/api/integrations/google-contacts/import?q=${encodeURIComponent(term)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : { contacts: [] }))
        .then((d) => my === seq.current && setGoogle((d.contacts || []).slice(0, 6)))
        .catch(() => my === seq.current && setGoogle([]))
        .finally(() => my === seq.current && setSearching(false));
    }, 350);
    return () => window.clearTimeout(t);
  }, [q]);

  const crmMatches = useMemo(() => {
    const term = norm(q.trim());
    if (!term || !crm) return [];
    return crm.filter((c) => norm(c.name).includes(term) || norm(c.company).includes(term)).slice(0, 6);
  }, [q, crm]);

  // Da Google mostro solo chi non è già tra i risultati del CRM
  const googleOnly = useMemo(() => {
    const shownLeads = new Set(crmMatches.map((c) => c.leadId).filter(Boolean));
    return google.filter((g) => !(g.inCrm && shownLeads.has(g.inCrm.id)));
  }, [google, crmMatches]);

  const pick = (c: PickedContact) => {
    setQ('');
    setGoogle([]);
    onPick(c);
  };

  const pickGoogle = async (g: GoogleHit) => {
    if (g.inCrm) {
      pick({ id: `lead:${g.inCrm.id}`, name: g.name || g.inCrm.companyName, company: g.company, leadId: g.inCrm.id, companyId: null });
      return;
    }
    setImporting(g.resourceName);
    setError(null);
    try {
      const res = await fetch('/api/integrations/google-contacts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ resourceName: g.resourceName, leadType: 'prospect' }] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Importazione da Google non riuscita');
      let leadId: string | null = data.created?.[0]?.id || data.merged?.[0]?.id || null;
      if (!leadId) {
        // Già importato nel frattempo: lo ritrovo
        const again = await fetch(`/api/integrations/google-contacts/import?q=${encodeURIComponent(g.name)}`, { cache: 'no-store' }).then((r) => r.json());
        leadId = (again.contacts || []).find((x: GoogleHit) => x.resourceName === g.resourceName)?.inCrm?.id || null;
      }
      if (!leadId) throw new Error('Importazione da Google non riuscita');
      loadCrm(true);
      pick({ id: `lead:${leadId}`, name: g.name, company: g.company, leadId, companyId: null });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setImporting(null);
    }
  };

  const open = q.trim().length > 0 && (crmMatches.length > 0 || googleOnly.length > 0 || searching);

  return (
    <div className="relative">
      <input
        value={q}
        autoFocus={autoFocus}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => loadCrm()}
        placeholder={placeholder}
        aria-label="Cerca un contatto"
        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none sm:text-sm"
      />
      {open && (
        <ul className="absolute z-40 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-xl">
          {crmMatches.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => pick(c)} className="w-full px-3 py-2 text-left text-sm text-slate-100 hover:bg-slate-800">
                {c.name}
                {c.company && c.company !== c.name && <span className="text-slate-400"> · {c.company}</span>}
              </button>
            </li>
          ))}
          {googleOnly.length > 0 && (
            <li className="border-t border-slate-800 px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Da Google Contatti</li>
          )}
          {googleOnly.map((g) => (
            <li key={g.resourceName}>
              <button
                type="button"
                disabled={!!importing}
                onClick={() => pickGoogle(g)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-100 hover:bg-slate-800 disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  {g.name}
                  {g.company && g.company !== g.name && <span className="text-slate-400"> · {g.company}</span>}
                  {(g.phone || g.email) && <span className="block truncate text-xs text-slate-400">{g.phone || g.email}</span>}
                </span>
                {importing === g.resourceName ? (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-300" />
                ) : (
                  <span className="shrink-0 rounded-full border border-blue-500/50 px-2 py-0.5 text-[11px] text-blue-200">
                    {g.inCrm ? 'nel CRM' : 'importa'}
                  </span>
                )}
              </button>
            </li>
          ))}
          {searching && (
            <li className="flex items-center gap-2 px-3 py-2 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cerco anche in Google…
            </li>
          )}
        </ul>
      )}
      {error && <p className="mt-1 text-xs text-rose-300">{error}</p>}
    </div>
  );
}
