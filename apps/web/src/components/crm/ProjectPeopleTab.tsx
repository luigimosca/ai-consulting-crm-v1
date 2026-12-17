'use client';

/**
 * Persone coinvolte nel progetto (ognuna col suo ruolo) e storico di chiamate, riunioni,
 * richiamate e task. Le attività restano sulla scheda della persona; quelle segnate
 * "Riguarda: questo progetto" compaiono anche qui.
 */

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, CheckSquare, ExternalLink, Loader2, Phone, PhoneIncoming, Plus, RotateCcw, Trash2, Users, Video, X } from 'lucide-react';
import { ContactPicker, type PickedContact } from '@/components/crm/ContactPicker';
import { QuickAddContact } from '@/components/crm/QuickAddContact';
import { CallLink, CALL_LOGGED_EVENT, callOutcomeLabel } from '@/components/crm/CallTracker';
import { cn } from '@/lib/utils';

type Person = {
  id: string;
  main: boolean;
  leadId: string | null;
  companyId: string | null;
  role: string | null;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  href: string;
};

type Item = {
  kind: 'call' | 'meeting' | 'callback' | 'task';
  id: string;
  at: string;
  title: string;
  detail: string | null;
  status: string | null;
  who: string | null;
  whoHref: string | null;
  byName: string | null;
  inProject: boolean;
  direction?: string | null;
  outcome?: string | null;
};

const ROLES = ['Imprenditore', 'Avvocato', 'Commercialista', 'Consulente del lavoro', 'Consulente', 'Associazione', 'Affittuario', 'Notaio', 'Banca'];

const STATUS_IT: Record<string, string> = {
  scheduled: 'Programmato',
  confirmed: 'Confermato',
  completed: 'Fatto',
  cancelled: 'Annullato',
  no_show: 'Non presentato',
  rescheduled: 'Spostato',
  pending: 'Da fare',
  overdue: 'In ritardo',
};

function RolePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const custom = value && !ROLES.includes(value);
  return (
    <div className="flex flex-wrap gap-1.5">
      {ROLES.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(value === r ? '' : r)}
          className={cn(
            'rounded-full border px-2.5 py-1 text-xs',
            value === r ? 'border-blue-400 bg-blue-500/25 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
          )}
        >
          {r}
        </button>
      ))}
      <input
        value={custom ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Altro ruolo…"
        aria-label="Altro ruolo"
        className="w-32 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500"
      />
    </div>
  );
}

export function ProjectPeopleTab({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [mode, setMode] = useState<'progetto' | 'tutto'>('progetto');
  const [adding, setAdding] = useState<PickedContact | null | 'open'>(null);
  const [newRole, setNewRole] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editRole, setEditRole] = useState('');
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPeople = useCallback(async () => {
    const r = await fetch(`/api/projects/${projectId}/people`, { cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (r.ok) setPeople(d.people || []);
    else setError(d.error || 'Persone non disponibili');
  }, [projectId]);

  const loadHistory = useCallback(async () => {
    const r = await fetch(`/api/projects/${projectId}/history?mode=${mode}`, { cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (r.ok) setItems(d.items || []);
  }, [projectId, mode]);

  useEffect(() => {
    loadPeople();
  }, [loadPeople]);
  useEffect(() => {
    loadHistory();
  }, [loadHistory]);
  useEffect(() => {
    const onLogged = () => loadHistory();
    window.addEventListener(CALL_LOGGED_EVENT, onLogged);
    return () => window.removeEventListener(CALL_LOGGED_EVENT, onLogged);
  }, [loadHistory]);

  const send = async (method: string, body?: unknown, query = '') => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/people${query}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Operazione non riuscita');
      setPeople(d.people || []);
      loadHistory();
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addPerson = async () => {
    if (!adding || adding === 'open') return;
    const ok = await send('POST', { leadId: adding.leadId, companyId: adding.leadId ? null : adding.companyId, role: newRole });
    if (ok) {
      setAdding(null);
      setNewRole('');
    }
  };

  const icon = (it: Item) => {
    if (it.kind === 'call') return it.direction === 'inbound' ? <PhoneIncoming className="h-4 w-4" /> : <Phone className="h-4 w-4" />;
    if (it.kind === 'meeting') return <Video className="h-4 w-4" />;
    if (it.kind === 'callback') return <RotateCcw className="h-4 w-4" />;
    return <CheckSquare className="h-4 w-4" />;
  };
  const kindLabel = { call: 'Chiamata', meeting: 'Riunione', callback: 'Richiamata', task: 'Task' } as const;

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-rose-700 bg-rose-950/50 px-4 py-2.5 text-sm text-rose-100">
          {error}
        </div>
      )}

      {/* Persone coinvolte */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold text-white">
            <Users className="h-4 w-4 text-blue-400" /> Persone coinvolte {people && <span className="text-slate-500">({people.length})</span>}
          </h3>
          {canEdit && adding === null && (
            <button
              type="button"
              onClick={() => setAdding('open')}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" /> Aggiungi persona
            </button>
          )}
        </div>

        {adding !== null && (
          <div className="mb-4 space-y-3 rounded-xl border border-blue-700/50 bg-blue-950/20 p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-blue-100">Chi è coinvolto?</span>
              <button type="button" onClick={() => (setAdding(null), setNewRole(''))} aria-label="Annulla" className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            {adding === 'open' ? (
              <>
                <ContactPicker autoFocus placeholder="Cerca persona o azienda (CRM e Google)…" onPick={(c) => setAdding(c)} />
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="inline-flex items-center gap-1 text-sm font-medium text-blue-300 hover:text-blue-200"
                >
                  <Plus className="h-4 w-4" /> Non c’è? Crea una nuova persona
                </button>
              </>
            ) : (
              <div className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
                <span className="truncate text-white">
                  {adding.name}
                  {adding.company && adding.company !== adding.name && <span className="text-slate-400"> · {adding.company}</span>}
                </span>
                <button type="button" onClick={() => setAdding('open')} className="text-xs text-blue-300 hover:underline">
                  Cambia
                </button>
              </div>
            )}
            <div>
              <span className="mb-1.5 block text-xs font-semibold uppercase text-slate-400">Ruolo</span>
              <RolePicker value={newRole} onChange={setNewRole} />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy || adding === 'open'}
                onClick={addPerson}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Aggiungi al progetto
              </button>
            </div>
          </div>
        )}

        {!people ? (
          <p className="text-sm text-slate-400">Caricamento…</p>
        ) : people.length === 0 ? (
          <p className="text-sm text-slate-400">
            Nessuna persona ancora. Aggiungi chi lavora a questo progetto: imprenditore, avvocato, commercialista, consulenti, associazione…
          </p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {people.map((p) => (
              <li key={p.id} className="py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={p.href} className="truncate font-medium text-white hover:text-blue-200">
                        {p.name}
                      </Link>
                      {p.role && (
                        <span className="rounded-full border border-violet-500/40 bg-violet-500/15 px-2 py-0.5 text-[11px] text-violet-100">{p.role}</span>
                      )}
                    </div>
                    {p.company && <div className="truncate text-xs text-slate-400">{p.company}</div>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {p.phone && (
                      <CallLink
                        phone={p.phone}
                        leadId={p.leadId}
                        companyId={p.companyId}
                        name={p.name}
                        className="grid h-8 w-8 place-items-center rounded-full border border-slate-700 text-emerald-300 hover:bg-slate-800"
                      >
                        <Phone className="h-4 w-4" />
                        <span className="sr-only">Chiama {p.name}</span>
                      </CallLink>
                    )}
                    {canEdit && !p.main && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(editing === p.id ? null : p.id);
                            setEditRole(p.role || '');
                          }}
                          className="rounded-lg px-2 py-1 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          Ruolo
                        </button>
                        <button
                          type="button"
                          aria-label={`Togli ${p.name} dal progetto`}
                          onClick={() => {
                            if (confirm(`Togliere ${p.name} da questo progetto? La sua scheda e lo storico restano.`)) send('DELETE', undefined, `?personId=${encodeURIComponent(p.id)}`);
                          }}
                          className="grid h-8 w-8 place-items-center rounded-full text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {editing === p.id && (
                  <div className="mt-2 space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                    <RolePicker value={editRole} onChange={setEditRole} />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditing(null)} className="rounded-lg px-3 py-1 text-xs text-slate-300 hover:bg-slate-800">
                        Annulla
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => (await send('PATCH', { personId: p.id, role: editRole })) && setEditing(null)}
                        className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-500"
                      >
                        Salva ruolo
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <QuickAddContact
        isOpen={creating}
        initialType="professionista"
        requireContact={false}
        onClose={() => setCreating(false)}
        onCreated={(c) => {
          setCreating(false);
          setAdding({ id: `lead:${c.leadId}`, name: c.name, company: null, leadId: c.leadId, companyId: null } as PickedContact);
        }}
        onUseExisting={(c) => {
          setCreating(false);
          setAdding({ id: `lead:${c.leadId}`, name: c.name, company: null, leadId: c.leadId, companyId: null } as PickedContact);
        }}
      />

      {/* Storico */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold text-white">
            <CalendarClock className="h-4 w-4 text-blue-400" /> Storico
          </h3>
          <div role="radiogroup" aria-label="Cosa mostrare" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-950 p-1 text-xs">
            {(
              [
                { key: 'progetto', label: 'Su questo progetto' },
                { key: 'tutto', label: 'Tutto di queste persone' },
              ] as const
            ).map((m) => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={mode === m.key}
                onClick={() => setMode(m.key)}
                className={mode === m.key ? 'rounded-lg bg-slate-700 px-2.5 py-1 font-semibold text-white' : 'rounded-lg px-2.5 py-1 text-slate-400 hover:text-white'}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {!items ? (
          <p className="text-sm text-slate-400">Caricamento…</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-400">
            {mode === 'progetto'
              ? 'Ancora niente su questo progetto. Quando registri una chiamata o chiudi una riunione con una di queste persone, scegli "Riguarda: questo progetto" e la trovi qui.'
              : 'Nessuna attività con queste persone.'}
          </p>
        ) : (
          <ol className="space-y-2">
            {items.map((it) => (
              <li key={`${it.kind}_${it.id}`} className="flex gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
                <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-500/10 text-blue-300">{icon(it)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                    <span className="font-semibold uppercase tracking-wide text-slate-300">{kindLabel[it.kind]}</span>
                    <span>
                      {new Date(it.at).toLocaleString('it-IT', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {it.status && STATUS_IT[it.status] && <span className="rounded-full bg-slate-800 px-2 py-0.5">{STATUS_IT[it.status]}</span>}
                    {it.kind === 'call' && it.outcome && it.outcome !== 'pending' && (
                      <span className="rounded-full bg-slate-800 px-2 py-0.5">{callOutcomeLabel(it.outcome, it.direction || undefined)}</span>
                    )}
                    {mode === 'tutto' && !it.inProject && <span className="text-amber-300/80">non segnato sul progetto</span>}
                  </div>
                  <div className="mt-0.5 text-sm text-white">
                    {it.kind === 'call' ? (
                      <>
                        {it.title}
                        {it.who && (
                          <>
                            {it.direction === 'inbound' ? ' da ' : ' con '}
                            {it.whoHref ? (
                              <Link href={it.whoHref} className="text-blue-200 hover:underline">
                                {it.who}
                              </Link>
                            ) : (
                              it.who
                            )}
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {it.title}
                        {it.who && (
                          <span className="text-slate-400">
                            {' · '}
                            {it.whoHref ? (
                              <Link href={it.whoHref} className="text-blue-200 hover:underline">
                                {it.who}
                              </Link>
                            ) : (
                              it.who
                            )}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  {it.detail && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-300">{it.detail}</p>}
                  {it.byName && <p className="mt-1 text-[11px] text-slate-500">{it.byName}</p>}
                </div>
                {it.whoHref && (
                  <Link href={it.whoHref} aria-label="Apri la scheda" className="hidden shrink-0 self-start text-slate-500 hover:text-white sm:block">
                    <ExternalLink className="h-4 w-4" />
                  </Link>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
