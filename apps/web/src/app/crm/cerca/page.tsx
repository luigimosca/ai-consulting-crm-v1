'use client';

/**
 * Cerca: una sola ricerca per persone, aziende e progetti del CRM,
 * più i Contatti Google (chi è solo lì si importa con un tocco).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, ChevronRight, FolderKanban, Loader2, Phone, Search, User, X } from 'lucide-react';

interface Contact {
  id: string;
  name: string;
  company: string | null;
  role: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  kind: 'prospect' | 'partner' | 'cliente';
  href: string;
}

interface Project {
  id: string;
  title: string;
  status: string;
  leadCompanyName?: string | null;
  companyName?: string | null;
}

interface GoogleHit {
  resourceName: string;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  inCrm: { id: string; companyName: string } | null;
}

const KIND_LABEL: Record<Contact['kind'], string> = { prospect: 'Prospect', partner: 'Partner', cliente: 'Cliente' };

const norm = (v: string | null | undefined) =>
  (v || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const digits = (v: string | null | undefined) => (v || '').replace(/\D/g, '');

export default function CercaPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [q, setQ] = useState('');
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [google, setGoogle] = useState<GoogleHit[]>([]);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    fetch(`/api/contacts?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setContacts(d.contacts || []))
      .catch(() => setContacts([]));
    fetch('/api/projects')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setProjects(d?.projects || []))
      .catch(() => {});
  }, []);

  const term = norm(q.trim());
  const termDigits = digits(q);

  const found = useMemo(() => {
    if (term.length < 2 || !contacts) return { people: [] as Contact[], projects: [] as Project[] };
    const people = contacts
      .filter((c) => {
        const hay = norm([c.name, c.company, c.role, c.email, c.city].filter(Boolean).join(' '));
        if (hay.includes(term)) return true;
        return termDigits.length >= 4 && digits(c.phone).includes(termDigits);
      })
      .slice(0, 40);
    const projs = projects
      .filter((p) => norm([p.title, p.leadCompanyName, p.companyName].filter(Boolean).join(' ')).includes(term))
      .slice(0, 10);
    return { people, projects: projs };
  }, [term, termDigits, contacts, projects]);

  // Contatti Google: solo dopo una breve pausa nella scrittura
  useEffect(() => {
    if (term.length < 2) {
      setGoogle([]);
      return;
    }
    setGoogleLoading(true);
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      fetch(`/api/integrations/google-contacts/import?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { contacts: [] }))
        .then((d) => setGoogle(d.contacts || []))
        .catch(() => {})
        .finally(() => setGoogleLoading(false));
    }, 350);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [q, term]);

  const shownNames = new Set(found.people.map((c) => norm(c.name)));
  const googleOnly = google.filter((g) => !g.inCrm && !shownNames.has(norm(g.name)));

  const importAndOpen = async (g: GoogleHit) => {
    setImporting(g.resourceName);
    setError(null);
    try {
      const res = await fetch('/api/integrations/google-contacts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ resourceName: g.resourceName, leadType: 'prospect' }] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Importazione non riuscita');
      const id = data.created?.[0]?.id || data.merged?.[0]?.id;
      if (id) router.push(`/crm/leads/${id}`);
      else throw new Error('Contatto già presente: cercalo di nuovo');
    } catch (e: any) {
      setError(e.message);
      setImporting(null);
    }
  };

  const nothing = term.length >= 2 && contacts && !found.people.length && !found.projects.length && !googleOnly.length && !googleLoading;

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-20">
      <h1 className="text-2xl font-bold text-white">Cerca</h1>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Nome, azienda, telefono, email, progetto…"
          aria-label="Cerca nel CRM"
          className="w-full rounded-xl border border-slate-700 bg-slate-900 py-3 pl-10 pr-10 text-base text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />
        {q && (
          <button type="button" onClick={() => setQ('')} aria-label="Cancella" className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {term.length < 2 && <p className="text-sm text-slate-400">Scrivi almeno due lettere. Cerco nella rubrica, nei prospect, nei progetti e nei tuoi Contatti Google.</p>}
      {contacts === null && term.length >= 2 && (
        <p className="flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Carico…
        </p>
      )}
      {error && <p className="rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-2.5 text-sm text-rose-100">{error}</p>}

      {found.people.length > 0 && (
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Persone e aziende</h2>
          <ul className="divide-y divide-slate-800 overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
            {found.people.map((c) => (
              <li key={c.id}>
                <Link href={c.href} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-800">
                  {c.kind === 'cliente' && !c.company ? (
                    <Building2 className="h-5 w-5 shrink-0 text-slate-400" />
                  ) : (
                    <User className="h-5 w-5 shrink-0 text-slate-400" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-white">{c.name}</span>
                    <span className="block truncate text-xs text-slate-400">
                      {[KIND_LABEL[c.kind], c.company && c.company !== c.name ? c.company : null, c.phone].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {found.projects.length > 0 && (
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Progetti</h2>
          <ul className="divide-y divide-slate-800 overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
            {found.projects.map((p) => (
              <li key={p.id}>
                <Link href={`/crm/projects/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-800">
                  <FolderKanban className="h-5 w-5 shrink-0 text-violet-300" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-white">{p.title}</span>
                    {(p.leadCompanyName || p.companyName) && <span className="block truncate text-xs text-slate-400">{p.leadCompanyName || p.companyName}</span>}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {term.length >= 2 && (googleLoading || googleOnly.length > 0) && (
        <section>
          <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Solo in Google Contatti {googleLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          </h2>
          {googleOnly.length > 0 && (
            <ul className="divide-y divide-slate-800 overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
              {googleOnly.map((g) => (
                <li key={g.resourceName} className="flex items-center gap-3 px-4 py-3">
                  <User className="h-5 w-5 shrink-0 text-slate-500" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-white">{g.name}</span>
                    <span className="block truncate text-xs text-slate-400">{[g.company, g.phone, g.email].filter(Boolean).join(' · ')}</span>
                  </span>
                  {g.phone && (
                    <a href={`tel:${g.phone}`} aria-label={`Chiama ${g.name}`} className="shrink-0 rounded-lg p-2 text-emerald-300 hover:bg-slate-800">
                      <Phone className="h-4 w-4" />
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={importing !== null}
                    onClick={() => importAndOpen(g)}
                    className="shrink-0 rounded-lg border border-blue-700/60 px-2.5 py-1.5 text-xs font-medium text-blue-200 hover:border-blue-500 disabled:opacity-50"
                  >
                    {importing === g.resourceName ? 'Importo…' : 'Aggiungi al CRM'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {nothing && <p className="text-sm text-slate-300">Nessun risultato per &ldquo;{q.trim()}&rdquo;.</p>}
    </div>
  );
}
