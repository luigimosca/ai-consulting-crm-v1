'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Bookmark, BookUser, CheckCircle2, ChevronDown, ChevronRight, Loader2, Mail, Megaphone, MessageCircle, Phone, PhoneIncoming, PhoneMissed, Search, Settings2, Sparkles, Tag, UserPlus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CallLink, CALL_LOGGED_EVENT, completePhoneCall, logIncomingCall } from '@/components/crm/CallTracker';
import { CallsToComplete, PhoneSyncButton, type CallToOpen } from '@/components/crm/PhoneSync';
import { QuickAddContact, type CreatedContact } from '@/components/crm/QuickAddContact';
import { GoogleContactsPanel } from '@/components/crm/GoogleContactsPanel';
import { useLimitedAccess } from '@/components/crm/AccessContext';
import { tagClass, TagManagerDialog, type TagInfo } from '@/components/crm/ContactTags';
import { CampaignFromContactsDialog } from '@/components/crm/CampaignFromContactsDialog';

type Kind = 'prospect' | 'partner' | 'cliente' | 'professionista';
type Filter = 'tutti' | Kind | 'senza_telefono' | 'doppioni';

interface Contact {
  id: string;
  name: string;
  company: string | null;
  role: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  kind: Kind;
  status: string | null;
  href: string;
  leadId: string | null;
  companyId: string | null;
  fromEnrichment: boolean;
  inGoogle: boolean;
  tagIds?: string[];
}

interface SavedView {
  id: string;
  name: string;
  state: { query?: string; filter?: Filter; tagId?: string | null };
}

const KIND_LABEL: Record<Kind, string> = { prospect: 'Prospect', partner: 'Partner', cliente: 'Cliente', professionista: 'Professionista' };
const KIND_CLASS: Record<Kind, string> = {
  prospect: 'bg-blue-500/15 text-blue-200 border-blue-500/30',
  partner: 'bg-violet-500/15 text-violet-200 border-violet-500/30',
  cliente: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30',
  professionista: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
};
const CHIP_LABEL: Record<string, string> = {
  prospect: 'Prospect',
  partner: 'Partner',
  cliente: 'Clienti',
  professionista: 'Professionisti',
  senza_telefono: 'Senza telefono',
};
const STATUS_LABEL: Record<string, string> = {
  nuovo: 'nuovo',
  arricchito: 'nuovo',
  in_contatto: 'contattato',
  qualificato: 'qualificato',
  proposta: 'preventivo inviato',
  perso: 'perso',
};

/** Contatto della rubrica Google con il numero di chi ha appena chiamato. */
interface GoogleMatch {
  resourceName: string;
  name: string;
  company: string | null;
  phone: string | null;
  inCrm: { id: string; companyName: string } | null;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('');

function letterOf(name: string): string {
  const c = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .charAt(0)
    .toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}

function waNumber(phone: string): string {
  const d = phone.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d.slice(1);
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('39') && d.length >= 11) return d;
  return `39${d}`;
}

/** Solo cifre, senza prefisso italiano: "+39 333 1234567" e "3331234567" coincidono. */
function phoneDigits(v: string): string {
  let d = v.replace(/\D/g, '');
  if (d.startsWith('0039')) d = d.slice(4);
  else if (d.startsWith('39') && d.length >= 11) d = d.slice(2);
  return d;
}

/** Numero leggibile da mettere nel modulo: "393331234567" (il "+" perso nell'indirizzo) torna "+39 …". */
function displayPhone(raw: string): string {
  const d = raw.replace(/[^\d+]/g, '');
  if (!d.startsWith('+') && d.startsWith('39') && d.length >= 11) return `+${d}`;
  return d;
}

const normName = (v: string | null) =>
  (v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Schede prospect/partner che sembrano la stessa persona: stesso numero, stessa email o stesso nome e azienda. */
function findDuplicates(contacts: Contact[]): Array<{ reason: string; items: Contact[] }> {
  const list = contacts.filter((c) => c.id.startsWith('lead:') && c.leadId);
  const parent = list.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const reasons = new Map<number, Set<string>>();
  const byKey = new Map<string, number>();
  list.forEach((c, i) => {
    const keys: Array<[string, string]> = [];
    const d = c.phone ? phoneDigits(c.phone) : '';
    if (d.length >= 6) keys.push([`p:${d}`, 'stesso numero']);
    if (c.email) keys.push([`e:${c.email.trim().toLowerCase()}`, 'stessa email']);
    const n = normName(c.name);
    if (n) keys.push([`n:${n}|${normName(c.company)}`, 'stesso nome']);
    for (const [k, why] of keys) {
      const j = byKey.get(k);
      if (j === undefined) byKey.set(k, i);
      else {
        const a = find(i);
        const b = find(j);
        if (a !== b) parent[a] = b;
        const root = find(i);
        reasons.set(root, new Set([...(reasons.get(root) || []), ...(reasons.get(a) || []), ...(reasons.get(b) || []), why]));
      }
    }
  });
  const groups = new Map<number, Contact[]>();
  list.forEach((c, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) || []), c]);
  });
  return [...groups.entries()]
    .filter(([, items]) => items.length > 1)
    .map(([root, items]) => ({ reason: [...(reasons.get(root) || ['stesso nome'])].join(', '), items }))
    .sort((a, b) => a.items[0].name.localeCompare(b.items[0].name, 'it'));
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /[A-Za-zÀ-ÿ0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

export default function RubricaPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('tutti');
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [picking, setPicking] = useState(false); // "Chiamata ricevuta": tocca chi ti ha chiamato
  const [notice, setNotice] = useState<string | null>(null);
  const limited = useLimitedAccess();
  const [addMenu, setAddMenu] = useState(false);
  const [quickAdd, setQuickAdd] = useState<{ phone: string; endedAt?: string } | null>(null);
  const [googleOpen, setGoogleOpen] = useState(false);
  // Chiamata appena finita con un numero che non è nel CRM (aperto da MacroDroid)
  const [unknownCall, setUnknownCall] = useState<{ phone: string; endedAt: string; google: GoogleMatch | 'loading' | null } | null>(null);
  const [callDirection, setCallDirection] = useState<'inbound' | 'outbound'>('inbound');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const loadedRef = useRef(false);
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [views, setViews] = useState<SavedView[]>([]);
  const [savingView, setSavingView] = useState<string | null>(null); // nome in scrittura
  const [viewError, setViewError] = useState<string | null>(null);
  const [manageTags, setManageTags] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);

  const loadTags = useCallback(async () => {
    const data = await fetch(`/api/tags?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { tags: [] })).catch(() => ({ tags: [] }));
    setTags(data.tags || []);
  }, []);
  const loadViews = useCallback(async () => {
    const data = await fetch(`/api/saved-views?page=contacts&t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { views: [] })).catch(() => ({ views: [] }));
    setViews(data.views || []);
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/contacts?t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossibile caricare la rubrica');
      setContacts(data.contacts || []);
      loadedRef.current = true;
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadTags();
    loadViews();
    const onLogged = (e: Event) => {
      load(true);
      const d = (e as CustomEvent).detail || {};
      if (d.direction === 'inbound') {
        setNotice(d.leadId || d.companyId ? `Chiamata di ${d.name} registrata nella sua scheda.` : `Chiamata da ${d.name} registrata.`);
        window.setTimeout(() => setNotice(null), 5000);
      }
    };
    window.addEventListener(CALL_LOGGED_EVENT, onLogged);
    // Ritorno dal collegamento con Google: riapre il pannello
    if (new URLSearchParams(window.location.search).has('googleContacts')) setGoogleOpen(true);
    // Dal "+" in alto: apre subito "Nuovo contatto"
    if (new URLSearchParams(window.location.search).get('nuovo') === 'contatto') {
      setQuickAdd({ phone: '' });
      window.history.replaceState(null, '', window.location.pathname);
    }
    const onNuovo = (e: Event) => {
      if ((e as CustomEvent).detail === 'contatto') setQuickAdd({ phone: '' });
    };
    window.addEventListener('crm:nuovo', onNuovo);
    return () => {
      window.removeEventListener(CALL_LOGGED_EVENT, onLogged);
      window.removeEventListener('crm:nuovo', onNuovo);
    };
  }, [load]);

  const contactsRef = useRef<Contact[]>([]);
  contactsRef.current = contacts;
  const isKnownNumber = useCallback((phone: string): boolean | null => {
    if (!loadedRef.current) return null;
    const d = phoneDigits(phone);
    return contactsRef.current.some((c) => c.phone && phoneDigits(c.phone) === d);
  }, []);
  // Il numero è in rubrica ma il telefono non ha mandato la chiamata in tempo: chiede lo stesso com'è andata
  const onKnownNumberNoCall = useCallback((raw: string, endedAt: string): CallToOpen | null => {
    const d = phoneDigits(raw);
    const c = contactsRef.current.find((x) => x.phone && phoneDigits(x.phone) === d);
    if (!c || (!c.leadId && !c.companyId)) return null;
    return {
      leadId: c.leadId || null,
      companyId: c.leadId ? null : c.companyId || null,
      name: c.name,
      phone: displayPhone(raw),
      direction: 'inbound',
      directionKnown: false,
      calledAt: endedAt,
      durationSeconds: 0,
    };
  }, []);
  const onUnknownNumber = useCallback(
    (raw: string, endedAt: string) => {
      const phone = displayPhone(raw);
      setCallDirection('inbound');
      setImportError(null);
      setUnknownCall({ phone, endedAt, google: limited ? null : 'loading' });
      if (limited) return;
      // Non è nel CRM: magari è nella rubrica Google del telefono
      fetch(`/api/integrations/google-contacts/import?phone=${encodeURIComponent(phone)}&t=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const match: GoogleMatch | null = d?.contacts?.[0] || null;
          setUnknownCall((u) => (u && u.phone === phone ? { ...u, google: match } : u));
        })
        .catch(() => setUnknownCall((u) => (u && u.phone === phone ? { ...u, google: null } : u)));
    },
    [limited]
  );

  const googleLabel = (g: GoogleMatch) => (g.company && g.company !== g.name ? `${g.name || g.company} · ${g.company}` : g.name || g.company || '');

  /** Esito della chiamata appena finita, collegato a una scheda (esistente o appena importata). */
  const completeUnknown = (leadId: string, name: string) => {
    if (!unknownCall) return;
    completePhoneCall({ leadId, name, phone: unknownCall.phone, direction: callDirection, calledAt: unknownCall.endedAt, durationSeconds: 0 });
    setUnknownCall(null);
  };

  const importFromGoogle = async (g: GoogleMatch) => {
    setImporting(true);
    setImportError(null);
    try {
      const res = await fetch('/api/integrations/google-contacts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ resourceName: g.resourceName, leadType: 'prospect' }] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Importazione non riuscita');
      const created = data.created?.[0] || data.merged?.[0];
      if (!created) throw new Error('Questo contatto è già nel CRM: cercalo in rubrica.');
      load(true);
      completeUnknown(created.id, googleLabel(g));
    } catch (e: any) {
      setImportError(e.message);
    } finally {
      setImporting(false);
    }
  };

  const partnerOptions = useMemo(
    () =>
      contacts
        .filter((c) => c.kind === 'partner' && c.leadId)
        .map((c) => ({ id: c.leadId!, companyName: c.company || c.name, contactName: c.company && c.company !== c.name ? c.name : null })),
    [contacts]
  );

  const openQuickAdd = (phone = '', endedAt?: string) => {
    setAddMenu(false);
    setQuickAdd({ phone, endedAt });
  };

  const onCreated = (c: CreatedContact) => {
    const fromCall = quickAdd?.endedAt;
    setQuickAdd(null);
    setUnknownCall(null);
    load(true);
    if (fromCall) {
      // Subito la domanda "com'è andata?", già collegata alla scheda nuova
      completePhoneCall({ leadId: c.leadId, name: c.name, phone: c.phone, direction: c.direction, calledAt: fromCall, durationSeconds: 0 });
    } else {
      setNotice(`${c.name} aggiunto alla rubrica.`);
      window.setTimeout(() => setNotice(null), 5000);
    }
  };

  const textSearched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    const digits = phoneDigits(q);
    return contacts.filter(
      (c) =>
        [c.name, c.company, c.role, c.email, c.city].some((v) => v && v.toLowerCase().includes(q)) ||
        (digits.length >= 3 && c.phone && phoneDigits(c.phone).includes(digits))
    );
  }, [contacts, query]);

  // Etichetta scelta: vale per tutte le categorie qui sotto
  const searched = useMemo(
    () => (tagFilter ? textSearched.filter((c) => c.tagIds?.includes(tagFilter)) : textSearched),
    [textSearched, tagFilter]
  );
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of textSearched) for (const t of c.tagIds || []) m.set(t, (m.get(t) || 0) + 1);
    return m;
  }, [textSearched]);
  const tagById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  // L'etichetta scelta non esiste più (cancellata): si toglie il filtro
  useEffect(() => {
    if (tagFilter && tags.length && !tagById.has(tagFilter)) setTagFilter(null);
  }, [tagFilter, tags, tagById]);

  const duplicates = useMemo(() => findDuplicates(contacts), [contacts]);

  const counts: Record<Filter, number> = useMemo(
    () => ({
      tutti: searched.length,
      prospect: searched.filter((c) => c.kind === 'prospect').length,
      partner: searched.filter((c) => c.kind === 'partner').length,
      cliente: searched.filter((c) => c.kind === 'cliente').length,
      professionista: searched.filter((c) => c.kind === 'professionista').length,
      senza_telefono: searched.filter((c) => !c.phone).length,
      doppioni: duplicates.length,
    }),
    [searched, duplicates]
  );

  const visible = useMemo(() => {
    if (filter === 'tutti') return searched;
    if (filter === 'senza_telefono') return searched.filter((c) => !c.phone);
    if (filter === 'doppioni') return [];
    return searched.filter((c) => c.kind === filter);
  }, [searched, filter]);

  const groups = useMemo(() => {
    const map = new Map<string, Contact[]>();
    for (const c of visible) {
      const l = letterOf(c.name);
      if (!map.has(l)) map.set(l, []);
      map.get(l)!.push(c);
    }
    return LETTERS.filter((l) => map.has(l)).map((l) => ({ letter: l, items: map.get(l)! }));
  }, [visible]);

  // Per la campagna: le schede vere visibili (non i referenti trovati dall'AI), senza doppioni
  const campaignContacts = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ leadId: string | null; companyId: string | null }> = [];
    for (const c of visible) {
      if (c.fromEnrichment) continue;
      const key = c.leadId ? `l:${c.leadId}` : `c:${c.companyId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ leadId: c.leadId, companyId: c.companyId });
    }
    return out;
  }, [visible]);

  const narrowed = !!(tagFilter || filter !== 'tutti' || query.trim());
  const currentState = { query: query.trim(), filter, tagId: tagFilter };
  const activeView = views.find(
    (v) => (v.state.query || '') === currentState.query && (v.state.filter || 'tutti') === filter && (v.state.tagId || null) === tagFilter
  );
  const applyView = (v: SavedView) => {
    setQuery(v.state.query || '');
    setFilter(v.state.filter && v.state.filter !== 'doppioni' ? v.state.filter : 'tutti');
    setTagFilter(v.state.tagId || null);
  };
  const saveView = async () => {
    const name = (savingView || '').trim();
    if (!name) return;
    setViewError(null);
    const res = await fetch('/api/saved-views', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: 'contacts', name, state: currentState }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setViewError(data.error || 'Non sono riuscito a salvare la vista');
    setSavingView(null);
    loadViews();
  };
  const deleteView = async (v: SavedView) => {
    await fetch(`/api/saved-views/${v.id}`, { method: 'DELETE' });
    loadViews();
  };
  const suggestedViewName = () => {
    const parts = [
      tagFilter ? tagById.get(tagFilter)?.name : null,
      filter !== 'tutti' && filter !== 'doppioni' ? CHIP_LABEL[filter] : null,
      query.trim() ? `“${query.trim()}”` : null,
    ].filter(Boolean);
    return parts.join(' · ').slice(0, 40);
  };

  const presentLetters = new Set(groups.map((g) => g.letter));
  const jumpTo = (letter: string) => sectionRefs.current[letter]?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const startPicking = () => {
    setPicking(true);
    setQuery('');
    setFilter('tutti');
    setTagFilter(null);
    window.setTimeout(() => searchRef.current?.focus(), 50);
  };
  const stopPicking = () => {
    setPicking(false);
    setQuery('');
  };
  const pick = (c: Contact) => {
    setPicking(false);
    setQuery('');
    logIncomingCall({
      leadId: c.leadId,
      companyId: c.companyId,
      name: c.company && c.company !== c.name ? `${c.name} · ${c.company}` : c.name,
      phone: c.phone || '',
    });
  };
  const typedNumber = query.replace(/[^\d+]/g, '');
  const queryIsNumber = /^[\d\s+./-]+$/.test(query.trim()) && phoneDigits(query).length >= 6;

  const chips: Array<{ key: Filter; label: string }> = [
    { key: 'tutti', label: 'Tutti' },
    { key: 'prospect', label: 'Prospect' },
    { key: 'partner', label: 'Partner' },
    { key: 'cliente', label: 'Clienti' },
    { key: 'professionista', label: 'Professionisti' },
    { key: 'senza_telefono', label: 'Senza telefono' },
    ...(duplicates.length && !limited ? [{ key: 'doppioni' as Filter, label: 'Doppioni' }] : []),
  ];

  return (
    <div className="space-y-4 pb-16">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
          <BookUser className="h-6 w-6 text-blue-400" /> Rubrica
        </h1>
        {!loading && (
          <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-sm text-slate-300">
            {contacts.length} {contacts.length === 1 ? 'contatto' : 'contatti'}
          </span>
        )}
        {!picking && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <PhoneSyncButton />
            {!limited && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAddMenu((v) => !v)}
                  aria-expanded={addMenu}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500"
                >
                  <UserPlus className="h-4 w-4" /> Aggiungi <ChevronDown className="h-3.5 w-3.5" />
                </button>
                {addMenu && (
                  <>
                    <button type="button" aria-label="Chiudi menu" className="fixed inset-0 z-30 cursor-default" onClick={() => setAddMenu(false)} />
                    <div role="menu" className="absolute right-0 z-40 mt-1.5 w-60 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-xl">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => openQuickAdd()}
                        className="flex w-full items-start gap-2.5 px-3.5 py-3 text-left hover:bg-slate-800"
                      >
                        <UserPlus className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />
                        <span>
                          <span className="block text-sm font-medium text-slate-100">Nuovo contatto</span>
                          <span className="block text-xs text-slate-400">Scrivi nome e numero</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAddMenu(false);
                          setGoogleOpen(true);
                        }}
                        className="flex w-full items-start gap-2.5 border-t border-slate-800 px-3.5 py-3 text-left hover:bg-slate-800"
                      >
                        <BookUser className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />
                        <span>
                          <span className="block text-sm font-medium text-slate-100">Da Google Contatti</span>
                          <span className="block text-xs text-slate-400">Scegli dalla rubrica del telefono</span>
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          <button
            type="button"
            onClick={startPicking}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
          >
            <PhoneIncoming className="h-4 w-4" /> Chiamata ricevuta
          </button>
          </div>
        )}
      </div>

      {!picking && <CallsToComplete
          isKnownNumber={limited ? undefined : isKnownNumber}
          onUnknownNumber={limited ? undefined : onUnknownNumber}
          onKnownNumberNoCall={onKnownNumberNoCall}
        />}

      {unknownCall && !picking && (() => {
        const g = unknownCall.google && unknownCall.google !== 'loading' ? unknownCall.google : null;
        const btnMain = 'inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60';
        const btnSecondary = 'rounded-lg border border-slate-700 px-3.5 py-2 text-sm text-slate-200 hover:bg-slate-800';
        return (
          <div role="status" className="rounded-xl border border-blue-600/50 bg-blue-950/40 px-3 py-3 text-sm text-blue-50">
            <div className="flex items-start gap-2">
              <PhoneMissed className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />
              <span className="flex-1">
                <strong className="tabular-nums">{unknownCall.phone}</strong>{' '}
                {g?.inCrm ? (
                  <>
                    è nella tua rubrica Google come <strong>{googleLabel(g)}</strong>, che nel CRM è la scheda{' '}
                    <strong>{g.inCrm.companyName}</strong> (con un altro numero).
                  </>
                ) : g ? (
                  <>
                    non è nel CRM, ma è nella tua rubrica Google come <strong>{googleLabel(g)}</strong>.
                  </>
                ) : (
                  <>non è nel CRM.</>
                )}
                {unknownCall.google === 'loading' && <span className="block text-xs text-blue-200/70">Controllo la rubrica Google…</span>}
              </span>
            </div>
            {g && (
              <div role="radiogroup" aria-label="Chi ha chiamato" className="mt-2.5 flex flex-wrap items-center gap-2 pl-6 text-xs text-blue-100">
                <span>La chiamata:</span>
                {(
                  [
                    { key: 'inbound', label: 'l’ho ricevuta' },
                    { key: 'outbound', label: 'l’ho fatta io' },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    role="radio"
                    aria-checked={callDirection === d.key}
                    onClick={() => setCallDirection(d.key)}
                    className={cn(
                      'rounded-full border px-2.5 py-1',
                      callDirection === d.key ? 'border-blue-400 bg-blue-500/25 text-white' : 'border-slate-700 hover:bg-slate-800'
                    )}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            )}
            {importError && <p className="mt-2 pl-6 text-xs text-rose-200">{importError}</p>}
            <div className="mt-2.5 flex flex-wrap gap-2 pl-6">
              {g?.inCrm ? (
                <button type="button" onClick={() => completeUnknown(g.inCrm!.id, g.inCrm!.companyName)} className={btnMain}>
                  <CheckCircle2 className="h-4 w-4" /> Dai l’esito su questa scheda
                </button>
              ) : g ? (
                <button type="button" disabled={importing} onClick={() => importFromGoogle(g)} className={btnMain}>
                  {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookUser className="h-4 w-4" />} Importalo da Google
                </button>
              ) : (
                <button type="button" onClick={() => openQuickAdd(unknownCall.phone, unknownCall.endedAt)} className={btnMain}>
                  <UserPlus className="h-4 w-4" /> Aggiungilo
                </button>
              )}
              {g && !g.inCrm && (
                <button type="button" onClick={() => openQuickAdd(unknownCall.phone, unknownCall.endedAt)} className={btnSecondary}>
                  Scrivilo a mano
                </button>
              )}
              <button type="button" onClick={() => setUnknownCall(null)} className={btnSecondary}>
                Non serve
              </button>
            </div>
          </div>
        );
      })()}

      {notice && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-600/50 bg-emerald-950/50 px-4 py-2.5 text-sm text-emerald-100">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> {notice}
        </div>
      )}

      <div className="sticky top-0 z-20 -mx-1 space-y-2 bg-[#070a12]/95 px-1 pb-2 pt-1 backdrop-blur">
        {picking && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-600/50 bg-emerald-950/50 px-3 py-2.5 text-sm text-emerald-100">
            <PhoneIncoming className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span className="flex-1">
              <strong>Chi ti ha chiamato?</strong> Scrivi il nome o le ultime cifre del numero, poi tocca il contatto.
            </span>
            <button type="button" onClick={stopPicking} className="shrink-0 rounded-md px-2 py-0.5 text-emerald-200 hover:bg-emerald-900/60">
              Annulla
            </button>
          </div>
        )}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={picking ? 'Nome o numero di chi ha chiamato…' : 'Cerca nome, azienda, telefono, email…'}
            aria-label="Cerca nella rubrica"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Cancella ricerca"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFilter(c.key)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-sm',
                filter === c.key ? 'border-blue-500 bg-blue-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
              )}
            >
              {c.label} <span className="tabular-nums text-slate-400">({counts[c.key]})</span>
            </button>
          ))}
        </div>
        {!picking && tags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filtra per etichetta">
            <Tag aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            {tags.map((t) => {
              const on = tagFilter === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTagFilter(on ? null : t.id)}
                  className={cn(
                    'shrink-0 rounded-full border px-2.5 py-1 text-xs',
                    on ? cn(tagClass(t.color), 'ring-1 ring-white/60') : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  )}
                >
                  {t.name} <span className="tabular-nums opacity-70">({tagCounts.get(t.id) || 0})</span>
                </button>
              );
            })}
            {!limited && (
              <button
                type="button"
                onClick={() => setManageTags(true)}
                aria-label="Gestisci etichette"
                title="Gestisci etichette"
                className="shrink-0 rounded-full p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {!picking && (views.length > 0 || narrowed) && filter !== 'doppioni' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {views.map((v) => {
              const on = activeView?.id === v.id;
              return (
                <span
                  key={v.id}
                  className={cn(
                    'inline-flex items-center rounded-full border text-xs',
                    on ? 'border-blue-500 bg-blue-500/20 text-white' : 'border-slate-700 text-slate-300'
                  )}
                >
                  <button type="button" onClick={() => applyView(v)} className="inline-flex items-center gap-1 py-1 pl-2.5 pr-1.5 hover:text-white">
                    <Bookmark className="h-3 w-3" /> {v.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteView(v)}
                    aria-label={`Cancella la vista ${v.name}`}
                    className="rounded-full p-1 pr-1.5 text-slate-500 hover:text-rose-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
            {narrowed && !activeView && savingView === null && (
              <button
                type="button"
                onClick={() => {
                  setViewError(null);
                  setSavingView(suggestedViewName());
                }}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-600 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-400 hover:text-white"
              >
                <Bookmark className="h-3 w-3" /> Salva questa vista
              </button>
            )}
            {narrowed && !limited && campaignContacts.length > 0 && (
              <button
                type="button"
                onClick={() => setCampaignOpen(true)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-blue-500/60 px-3 py-1 text-xs font-medium text-blue-100 hover:bg-blue-500/15"
              >
                <Megaphone className="h-3.5 w-3.5" /> Crea campagna con questi {campaignContacts.length}
              </button>
            )}
          </div>
          {savingView !== null && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                autoFocus
                value={savingView}
                onChange={(e) => setSavingView(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveView();
                  if (e.key === 'Escape') setSavingView(null);
                }}
                maxLength={40}
                placeholder="Nome della vista, es. Gommisti da richiamare"
                aria-label="Nome della vista"
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none sm:max-w-xs"
              />
              <button
                type="button"
                onClick={saveView}
                disabled={!savingView.trim()}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                Salva
              </button>
              <button type="button" onClick={() => setSavingView(null)} className="rounded-lg px-2 py-1.5 text-sm text-slate-300 hover:text-white">
                Annulla
              </button>
              {viewError && <span className="w-full text-xs text-rose-300">{viewError}</span>}
            </div>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      {filter === 'doppioni' && !loading ? (
        <DuplicatesView
          groups={duplicates}
          onMerged={(text) => {
            setNotice(text);
            window.setTimeout(() => setNotice(null), 6000);
            load(true);
          }}
        />
      ) : loading ? (
        <div className="flex items-center gap-2 py-16 text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin" /> Caricamento rubrica…
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-300">
          {query ? `Nessun contatto trovato per “${query}”.` : 'Nessun contatto in questa vista.'}
          {!picking && !limited && query.trim() && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => (queryIsNumber ? openQuickAdd(displayPhone(typedNumber)) : openQuickAdd())}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500"
              >
                <UserPlus className="h-4 w-4" /> Aggiungi come nuovo contatto
              </button>
            </div>
          )}
          {picking && queryIsNumber && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => {
                  setPicking(false);
                  setQuery('');
                  logIncomingCall({ name: typedNumber, phone: typedNumber });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
              >
                <PhoneIncoming className="h-4 w-4" /> Registra solo il numero
              </button>
              <p className="mt-2 text-xs text-slate-400">La chiamata resta nello storico chiamate, senza scheda collegata.</p>
            </div>
          )}
        </div>
      ) : (
        <div className="flex gap-2">
          <div className="min-w-0 flex-1 space-y-4">
            {groups.map((g) => (
              <section
                key={g.letter}
                ref={(el) => {
                  sectionRefs.current[g.letter] = el;
                }}
                className="scroll-mt-28"
                aria-label={`Lettera ${g.letter}`}
              >
                <h2 className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">{g.letter}</h2>
                <ul className="divide-y divide-slate-800 overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
                  {g.items.map((c) => (
                    <ContactRow key={c.id} c={c} tagById={tagById} onPick={picking ? () => pick(c) : undefined} />
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {/* Lettere A–Z per saltare, come nella rubrica del telefono */}
          {groups.length > 1 && (
            <nav aria-label="Vai alla lettera" className="sticky top-28 flex h-fit flex-col items-center">
              {LETTERS.map((l) => (
                <button
                  key={l}
                  type="button"
                  disabled={!presentLetters.has(l)}
                  onClick={() => jumpTo(l)}
                  className={cn(
                    'w-6 py-px text-[11px] font-semibold leading-4',
                    presentLetters.has(l) ? 'text-blue-300 hover:text-white' : 'text-slate-700'
                  )}
                >
                  {l}
                </button>
              ))}
            </nav>
          )}
        </div>
      )}

      <QuickAddContact
        isOpen={!!quickAdd}
        onClose={() => setQuickAdd(null)}
        initialPhone={quickAdd?.phone || ''}
        fromCall={!!quickAdd?.endedAt}
        onCreated={onCreated}
      />
      <TagManagerDialog
        isOpen={manageTags}
        onClose={() => setManageTags(false)}
        onChanged={() => {
          loadTags();
          load(true);
        }}
      />
      <CampaignFromContactsDialog
        isOpen={campaignOpen}
        onClose={() => setCampaignOpen(false)}
        contacts={campaignContacts}
        suggestedName={suggestedViewName() || 'Nuova campagna'}
      />
      {!limited && (
        <GoogleContactsPanel
          isOpen={googleOpen}
          onClose={() => setGoogleOpen(false)}
          partners={partnerOptions}
          onImported={() => load(true)}
          initialTab="import"
          returnPath="/crm/contacts"
        />
      )}
    </div>
  );
}

function DuplicatesView({ groups, onMerged }: { groups: Array<{ reason: string; items: Contact[] }>; onMerged: (text: string) => void }) {
  if (!groups.length) {
    return <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-300">Nessun doppione: la rubrica è in ordine.</div>;
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-300">
        Queste schede sembrano la stessa persona. Scegli quella da tenere: chiamate, note, preventivi e documenti delle altre passano lì,
        i dati mancanti vengono completati e i doppioni spariscono.
      </p>
      {groups.map((g) => (
        <DuplicateGroup key={g.items.map((c) => c.id).join('|')} group={g} onMerged={onMerged} />
      ))}
    </div>
  );
}

const STATUS_ORDER = ['nuovo', 'arricchito', 'in_contatto', 'qualificato', 'proposta', 'convertito'];

function DuplicateGroup({ group, onMerged }: { group: { reason: string; items: Contact[] }; onMerged: (text: string) => void }) {
  // Proposta: la scheda più avanti nella trattativa, poi quella con più dati
  const best = [...group.items].sort(
    (a, b) =>
      STATUS_ORDER.indexOf(b.status || '') - STATUS_ORDER.indexOf(a.status || '') ||
      [b.phone, b.email, b.company, b.city].filter(Boolean).length - [a.phone, a.email, a.company, a.city].filter(Boolean).length
  )[0];
  const [keep, setKeep] = useState(best.id);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kept = group.items.find((c) => c.id === keep)!;
  const others = group.items.filter((c) => c.id !== keep);

  const merge = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/leads/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keepId: kept.leadId, removeIds: others.map((c) => c.leadId) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Unione non riuscita');
      onMerged(`Unite ${group.items.length} schede in ${kept.name}.`);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
      setConfirm(false);
    }
  };

  return (
    <section className="rounded-xl border border-amber-600/40 bg-slate-900 p-3">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-200">
        {group.items.length} schede · {group.reason}
      </p>
      <ul className="space-y-1.5" role="radiogroup" aria-label="Quale scheda tenere">
        {group.items.map((c) => {
          const details = [c.company && c.company !== c.name ? c.company : null, c.phone, c.email, c.city].filter(Boolean).join(' · ');
          return (
            <li key={c.id}>
              <label
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2',
                  keep === c.id ? 'border-blue-500 bg-blue-500/10' : 'border-slate-800 hover:border-slate-600'
                )}
              >
                <input type="radio" name={`keep-${group.items[0].id}`} checked={keep === c.id} onChange={() => { setKeep(c.id); setConfirm(false); }} className="mt-1" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-50">
                    {c.name}{' '}
                    {c.status && STATUS_LABEL[c.status] && <span className="text-xs font-normal text-slate-400">· {STATUS_LABEL[c.status]}</span>}
                  </span>
                  {details && <span className="block truncate text-xs text-slate-300">{details}</span>}
                </span>
                {keep === c.id ? (
                  <span className="shrink-0 rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">Tieni</span>
                ) : (
                  <Link href={c.href} className="shrink-0 text-xs text-slate-400 underline hover:text-white">
                    Apri
                  </Link>
                )}
              </label>
            </li>
          );
        })}
      </ul>
      {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {!confirm ? (
          <button
            type="button"
            onClick={() => setConfirm(true)}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500"
          >
            Unisci in &ldquo;{kept.name}&rdquo;
          </button>
        ) : (
          <>
            <span className="text-sm text-amber-100">
              {others.length === 1 ? 'L’altra scheda verrà cancellata' : `Le altre ${others.length} schede verranno cancellate`} dopo aver spostato tutto. Non si può
              annullare.
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={merge}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Sì, unisci
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800">
              Annulla
            </button>
          </>
        )}
      </div>
    </section>
  );
}

function ContactRow({ c, onPick, tagById }: { c: Contact; onPick?: () => void; tagById?: Map<string, TagInfo> }) {
  // Senza azienda il nome della persona fa anche da azienda: non ripeterlo sotto
  const sub = [c.role, c.company && c.company !== c.name ? c.company : null].filter(Boolean).join(' · ');
  const btn =
    'inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white';
  const body = (
    <>
        <span
          aria-hidden
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
            c.kind === 'partner' ? 'bg-violet-600/30 text-violet-100' : c.kind === 'professionista' ? 'bg-amber-600/30 text-amber-100' : c.kind === 'cliente' ? 'bg-emerald-600/30 text-emerald-100' : 'bg-blue-600/30 text-blue-100'
          )}
        >
          {initials(c.name) || '?'}
        </span>
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium text-slate-50">{c.name}</span>
            {c.inGoogle && (
              <span title="Già nella tua rubrica Google" className="shrink-0 rounded bg-slate-800 px-1 text-[10px] font-semibold text-slate-300">
                G
              </span>
            )}
            {c.fromEnrichment && <Sparkles aria-label="Trovato dall'AI" className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
          </span>
          {sub && <span className="block truncate text-xs text-slate-300">{sub}</span>}
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className={cn('rounded-full border px-1.5', KIND_CLASS[c.kind])}>{KIND_LABEL[c.kind]}</span>
            {c.kind === 'prospect' && c.status && STATUS_LABEL[c.status] && (
              <span className="text-slate-400">{STATUS_LABEL[c.status]}</span>
            )}
            {c.city && <span className="truncate text-slate-500">{c.city}</span>}
            {(c.tagIds || []).map((id) => {
              const t = tagById?.get(id);
              return t ? (
                <span key={id} className={cn('rounded-full border px-1.5', tagClass(t.color))}>
                  {t.name}
                </span>
              ) : null;
            })}
          </span>
        </span>
    </>
  );
  return (
    <li className={cn('flex items-center gap-3 px-3 py-2.5', onPick && 'hover:bg-emerald-950/30')}>
      {onPick ? (
        <button type="button" onClick={onPick} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {body}
        </button>
      ) : (
        <Link href={c.href} className="flex min-w-0 flex-1 items-center gap-3">
          {body}
        </Link>
      )}

      {onPick ? (
        <button
          type="button"
          onClick={onPick}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-600/60 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-900/40"
        >
          <PhoneIncoming className="h-3.5 w-3.5" /> Registra
        </button>
      ) : (
      <div className="flex shrink-0 items-center gap-1.5">
        {c.phone ? (
          <CallLink
            phone={c.phone}
            leadId={c.leadId}
            companyId={c.companyId}
            name={c.company && c.company !== c.name ? `${c.name} · ${c.company}` : c.name}
            className={cn(btn, 'border-blue-600/60 text-blue-200')}
          >
            <Phone className="h-4 w-4" />
            <span className="sr-only">Chiama {c.name}</span>
          </CallLink>
        ) : null}
        {c.phone && (
          <a href={`https://wa.me/${waNumber(c.phone)}`} target="_blank" rel="noreferrer" className={btn}>
            <MessageCircle className="h-4 w-4 text-green-400" />
            <span className="sr-only">WhatsApp a {c.name}</span>
          </a>
        )}
        {c.email && (
          <a href={`mailto:${c.email}`} className={cn(btn, 'hidden sm:inline-flex')}>
            <Mail className="h-4 w-4" />
            <span className="sr-only">Email a {c.name}</span>
          </a>
        )}
        <Link href={c.href} className="hidden text-slate-500 hover:text-white sm:block" aria-label={`Apri scheda di ${c.name}`}>
          <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
      )}
    </li>
  );
}
