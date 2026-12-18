'use client';

/**
 * Scheda "Creditori" del progetto: quanto si deve, a chi, a che punto è ogni posizione.
 * Importi alla data di partenza (es. inizio liquidazione) e ad oggi, stato, privilegio,
 * procedure in corso e cose da verificare. Si può incollare una tabella da Google Fogli.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ClipboardPaste, Download, ExternalLink, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import { ContactPicker, type PickedContact } from '@/components/crm/ContactPicker';
import { cn } from '@/lib/utils';
import { rowsFromPaste } from '@/lib/creditors-paste';

type State = 'aperto' | 'in_trattativa' | 'accordo' | 'in_causa' | 'pagato' | 'chiuso';

type Creditor = {
  id: string;
  name: string;
  category: string | null;
  leadId: string | null;
  companyId: string | null;
  contactName: string | null;
  contactHref: string | null;
  amountStart: number | null;
  amountCurrent: number | null;
  amountDate: string | null;
  state: State;
  privilege: string | null;
  procedureNotes: string | null;
  changeReason: string | null;
  source: string | null;
  reliability: string | null;
  toVerify: string | null;
  sortOrder: number;
  updatedAt: string;
};

type Summary = {
  count: number;
  openCount: number;
  totalStart: number;
  totalCurrent: number;
  missingAmount: number;
  change: number;
  toVerify: number;
  byCategory: Array<{ category: string; count: number; current: number }>;
};

const STATES: Array<{ key: State; label: string; cls: string }> = [
  { key: 'aperto', label: 'Aperto', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/40' },
  { key: 'in_trattativa', label: 'In trattativa', cls: 'bg-sky-500/15 text-sky-200 border-sky-500/40' },
  { key: 'accordo', label: 'Accordo raggiunto', cls: 'bg-violet-500/15 text-violet-200 border-violet-500/40' },
  { key: 'in_causa', label: 'In causa', cls: 'bg-rose-500/15 text-rose-200 border-rose-500/40' },
  { key: 'pagato', label: 'Pagato', cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40' },
  { key: 'chiuso', label: 'Chiuso', cls: 'bg-slate-500/20 text-slate-300 border-slate-500/40' },
];
const stateOf = (s: State) => STATES.find((x) => x.key === s) || STATES[0];

const PRIVILEGES = ['Prededucibile', 'Privilegiato', 'Ipotecario / pignoratizio', 'Chirografario'];

/** 1234.5 → "1.234,50" (con il punto delle migliaia anche sotto i 10.000) */
const num = (n: number | null) => {
  if (n === null) return '';
  const [int, dec] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
};
const eur = (n: number | null) => (n === null ? '—' : `${num(n)} €`);
const day = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('it-IT') : '');

type Form = {
  name: string;
  category: string;
  amountStart: string;
  amountCurrent: string;
  amountDate: string;
  state: State;
  privilege: string;
  procedureNotes: string;
  changeReason: string;
  source: string;
  reliability: string;
  toVerify: string;
  contact: PickedContact | null;
};


function toForm(c?: Creditor): Form {
  return {
    name: c?.name || '',
    category: c?.category || '',
    amountStart: num(c?.amountStart ?? null),
    amountCurrent: num(c?.amountCurrent ?? null),
    amountDate: c?.amountDate || '',
    state: c?.state || 'aperto',
    privilege: c?.privilege || '',
    procedureNotes: c?.procedureNotes || '',
    changeReason: c?.changeReason || '',
    source: c?.source || '',
    reliability: c?.reliability || '',
    toVerify: c?.toVerify || '',
    contact:
      c && (c.leadId || c.companyId)
        ? { id: c.leadId || c.companyId || '', name: c.contactName || '', company: null, leadId: c.leadId, companyId: c.companyId }
        : null,
  };
}

// ---------- Componente ----------

export function ProjectCreditorsTab({ projectId, canEdit, onCount }: { projectId: string; canEdit: boolean; onCount?: (n: number) => void }) {
  const [list, setList] = useState<Creditor[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [stateFilter, setStateFilter] = useState<'tutti' | 'aperti' | State>('aperti');
  const [onlyVerify, setOnlyVerify] = useState(false);
  const [editing, setEditing] = useState<Creditor | 'new' | null>(null);
  const [form, setForm] = useState<Form>(toForm());
  const [pickingContact, setPickingContact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const apply = useCallback(
    (d: { creditors?: Creditor[]; summary?: Summary }) => {
      setList(d.creditors || []);
      setSummary(d.summary || null);
      onCount?.((d.creditors || []).length);
    },
    [onCount]
  );

  const load = useCallback(async () => {
    const r = await fetch(`/api/projects/${projectId}/creditors`, { cache: 'no-store' });
    const d = await r.json().catch(() => ({}));
    if (r.ok) apply(d);
    else setError(d.error || 'Creditori non disponibili');
  }, [projectId, apply]);

  useEffect(() => {
    load();
  }, [load]);

  const categories = useMemo(() => [...new Set((list || []).map((c) => c.category).filter(Boolean) as string[])].sort(), [list]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (list || []).filter((c) => {
      if (cat && (c.category || '') !== cat) return false;
      if (stateFilter === 'aperti' && (c.state === 'pagato' || c.state === 'chiuso')) return false;
      if (stateFilter !== 'aperti' && stateFilter !== 'tutti' && c.state !== stateFilter) return false;
      if (onlyVerify && !c.toVerify) return false;
      if (needle) {
        const hay = [c.name, c.category, c.procedureNotes, c.changeReason, c.toVerify, c.contactName].join(' ').toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [list, q, cat, stateFilter, onlyVerify]);

  const shownTotal = useMemo(() => shown.reduce((s, c) => s + (c.amountCurrent ?? 0), 0), [shown]);

  const groups = useMemo(() => {
    const m = new Map<string, Creditor[]>();
    for (const c of shown) {
      const k = c.category || 'Senza categoria';
      m.set(k, [...(m.get(k) || []), c]);
    }
    return [...m.entries()];
  }, [shown]);

  function openEdit(c: Creditor | 'new') {
    setEditing(c);
    setForm(toForm(c === 'new' ? undefined : c));
    setPickingContact(false);
    setError(null);
  }

  async function save() {
    if (!editing) return;
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = {
      name: form.name,
      category: form.category,
      amountStart: form.amountStart,
      amountCurrent: form.amountCurrent,
      amountDate: form.amountDate,
      state: form.state,
      privilege: form.privilege,
      procedureNotes: form.procedureNotes,
      changeReason: form.changeReason,
      source: form.source,
      reliability: form.reliability,
      toVerify: form.toVerify,
      leadId: form.contact?.leadId || null,
      companyId: form.contact?.leadId ? null : form.contact?.companyId || null,
    };
    const isNew = editing === 'new';
    const r = await fetch(`/api/projects/${projectId}/creditors`, {
      method: isNew ? 'POST' : 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isNew ? body : { creditorId: (editing as Creditor).id, ...body }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setError(d.error || 'Salvataggio non riuscito');
    apply(d);
    setEditing(null);
  }

  async function remove(c: Creditor) {
    if (!window.confirm(`Eliminare "${c.name}" dall'elenco dei creditori?`)) return;
    setBusy(true);
    const r = await fetch(`/api/projects/${projectId}/creditors?creditorId=${encodeURIComponent(c.id)}`, { method: 'DELETE' });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setError(d.error || 'Eliminazione non riuscita');
    apply(d);
    setEditing(null);
  }

  const preview = useMemo(() => (pasteText.trim() ? rowsFromPaste(pasteText) : null), [pasteText]);

  async function importPaste() {
    if (!preview || preview.error || !preview.rows.length) return;
    setBusy(true);
    setError(null);
    const r = await fetch(`/api/projects/${projectId}/creditors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: preview.rows }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setError(d.error || 'Importazione non riuscita');
    apply(d);
    setPasting(false);
    setPasteText('');
  }

  function exportCsv() {
    const cols: Array<[string, (c: Creditor) => string]> = [
      ['Creditore', (c) => c.name],
      ['Categoria', (c) => c.category || ''],
      ['Stato', (c) => stateOf(c.state).label],
      ['Privilegio', (c) => c.privilege || ''],
      ['Importo iniziale', (c) => num(c.amountStart)],
      ['Importo oggi', (c) => num(c.amountCurrent)],
      ['Data ultimo dato', (c) => day(c.amountDate)],
      ['Procedure', (c) => c.procedureNotes || ''],
      ['Perché è cambiato', (c) => c.changeReason || ''],
      ['Fonte', (c) => c.source || ''],
      ['Affidabilità', (c) => c.reliability || ''],
      ['Da verificare', (c) => c.toVerify || ''],
    ];
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const csv = [cols.map(([h]) => esc(h)).join(';'), ...shown.map((c) => cols.map(([, f]) => esc(f(c))).join(';'))].join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'creditori.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (list === null) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Carico i creditori…
      </div>
    );
  }

  const field = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500';
  const label = 'mb-1 block text-xs font-medium text-slate-400';

  return (
    <div className="space-y-4">
      {error && !editing && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-3 text-sm text-rose-100">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Chiudi">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Riepilogo */}
      {summary && summary.count > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-400">Debito oggi</div>
            <div className="mt-1 text-xl font-semibold text-white">{eur(summary.totalCurrent)}</div>
            {summary.missingAmount > 0 && <div className="mt-1 text-xs text-amber-300">{summary.missingAmount} senza importo</div>}
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-400">Importo iniziale</div>
            <div className="mt-1 text-xl font-semibold text-slate-200">{eur(summary.totalStart)}</div>
            <div
              className={cn('mt-1 text-xs', summary.change > 0 ? 'text-rose-300' : 'text-emerald-300')}
              title="Solo sui creditori che hanno sia l'importo iniziale sia quello di oggi"
            >
              {summary.change > 0 ? '+' : ''}
              {eur(summary.change)} da allora
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-400">Posizioni aperte</div>
            <div className="mt-1 text-xl font-semibold text-white">
              {summary.openCount} <span className="text-sm font-normal text-slate-400">su {summary.count}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOnlyVerify((v) => !v)}
            className={cn(
              'rounded-xl border p-4 text-left',
              onlyVerify ? 'border-amber-500/60 bg-amber-500/10' : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
            )}
          >
            <div className="text-xs text-slate-400">Da verificare</div>
            <div className="mt-1 flex items-center gap-2 text-xl font-semibold text-amber-200">
              <AlertTriangle className="h-4 w-4" /> {summary.toVerify}
            </div>
            <div className="mt-1 text-xs text-slate-500">{onlyVerify ? 'Mostro solo questi' : 'Tocca per filtrare'}</div>
          </button>
        </div>
      )}

      {summary && summary.byCategory.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {summary.byCategory.map((b) => (
            <button
              key={b.category}
              type="button"
              onClick={() => setCat(cat === b.category ? '' : b.category === 'Senza categoria' ? '' : b.category)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs',
                cat === b.category ? 'border-blue-400 bg-blue-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
              )}
            >
              {b.category} · {eur(b.current)}
            </button>
          ))}
        </div>
      )}

      {/* Barra comandi */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca creditore, procedura, nota…" aria-label="Cerca" className={cn(field, 'pl-9')} />
        </div>
        <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value as typeof stateFilter)} aria-label="Stato" className={cn(field, 'w-auto')}>
          <option value="aperti">Da chiudere</option>
          <option value="tutti">Tutti</option>
          {STATES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        {categories.length > 0 && (
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoria" className={cn(field, 'w-auto')}>
            <option value="">Tutte le categorie</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        {list.length > 0 && (
          <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800">
            <Download className="h-4 w-4" /> Esporta
          </button>
        )}
        {canEdit && (
          <>
            <button type="button" onClick={() => setPasting(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800">
              <ClipboardPaste className="h-4 w-4" /> Incolla da foglio
            </button>
            <button type="button" onClick={() => openEdit('new')} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500">
              <Plus className="h-4 w-4" /> Creditore
            </button>
          </>
        )}
      </div>

      {/* Elenco */}
      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
          Nessun creditore in questo progetto.
          {canEdit && (
            <div className="mt-2">
              Aggiungine uno con <b className="text-slate-200">+ Creditore</b>, oppure copia la tabella da Google Fogli e usa{' '}
              <b className="text-slate-200">Incolla da foglio</b>.
            </div>
          )}
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">Nessun creditore con questi filtri.</div>
      ) : (
        <div className="space-y-4">
          <div className="text-xs text-slate-400">
            {shown.length} {shown.length === 1 ? 'creditore' : 'creditori'} · debito oggi {eur(Math.round(shownTotal * 100) / 100)}
          </div>
          {groups.map(([group, items]) => (
            <section key={group} className="overflow-hidden rounded-xl border border-slate-800">
              <header className="flex items-center justify-between bg-slate-900/80 px-4 py-2 text-sm">
                <span className="font-medium text-slate-200">{group}</span>
                <span className="text-slate-400">{eur(Math.round(items.reduce((s, c) => s + (c.amountCurrent ?? 0), 0) * 100) / 100)}</span>
              </header>
              <ul className="divide-y divide-slate-800">
                {items.map((c) => {
                  const st = stateOf(c.state);
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => openEdit(c)} className="flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-slate-900/60 md:flex-row md:items-center md:gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-slate-100">{c.name}</span>
                            <span className={cn('rounded-full border px-2 py-0.5 text-xs', st.cls)}>{st.label}</span>
                            {c.privilege && <span className="rounded-full border border-slate-600 px-2 py-0.5 text-xs text-slate-300">{c.privilege}</span>}
                            {c.toVerify && (
                              <span className="inline-flex items-center gap-1 text-xs text-amber-300" title={c.toVerify}>
                                <AlertTriangle className="h-3.5 w-3.5" /> da verificare
                              </span>
                            )}
                          </div>
                          {c.procedureNotes && <div className="mt-0.5 line-clamp-1 text-sm text-slate-400">{c.procedureNotes}</div>}
                        </div>
                        <div className="shrink-0 text-left md:text-right">
                          <div className="font-semibold text-white">{eur(c.amountCurrent)}</div>
                          <div className="text-xs text-slate-500">
                            {c.amountStart !== null && c.amountStart !== c.amountCurrent ? `era ${eur(c.amountStart)}` : ''}
                            {c.amountDate ? `${c.amountStart !== null && c.amountStart !== c.amountCurrent ? ' · ' : ''}al ${day(c.amountDate)}` : ''}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* Scheda creditore */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center" role="dialog" aria-modal="true" aria-label="Creditore">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900 p-5 md:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">{editing === 'new' ? 'Nuovo creditore' : form.name || 'Creditore'}</h3>
              <button type="button" onClick={() => setEditing(null)} aria-label="Chiudi" className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div role="alert" className="mb-3 rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
                {error}
              </div>
            )}

            <fieldset disabled={!canEdit} className="space-y-4">
              <div>
                <label className={label} htmlFor="cr-name">Creditore</label>
                <input id="cr-name" className={field} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Es. Banca Sella – mutuo 2021" />
              </div>

              <div>
                <span className={label}>Stato</span>
                <div className="flex flex-wrap gap-1.5">
                  {STATES.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => setForm({ ...form, state: s.key })}
                      className={cn('rounded-full border px-3 py-1 text-xs', form.state === s.key ? s.cls : 'border-slate-700 text-slate-400 hover:bg-slate-800')}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className={label} htmlFor="cr-cur">Importo oggi (€)</label>
                  <input id="cr-cur" inputMode="decimal" className={field} value={form.amountCurrent} onChange={(e) => setForm({ ...form, amountCurrent: e.target.value })} placeholder="Vuoto se non noto" />
                </div>
                <div>
                  <label className={label} htmlFor="cr-start">Importo iniziale (€)</label>
                  <input id="cr-start" inputMode="decimal" className={field} value={form.amountStart} onChange={(e) => setForm({ ...form, amountStart: e.target.value })} placeholder="Es. alla liquidazione" />
                </div>
                <div>
                  <label className={label} htmlFor="cr-date">Data ultimo dato</label>
                  <input id="cr-date" type="date" className={field} value={form.amountDate} onChange={(e) => setForm({ ...form, amountDate: e.target.value })} />
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className={label} htmlFor="cr-cat">Categoria</label>
                  <input id="cr-cat" list="cr-cats" className={field} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Banche, Fornitori, Erario…" />
                  <datalist id="cr-cats">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className={label} htmlFor="cr-priv">Privilegio</label>
                  <input id="cr-priv" list="cr-privs" className={field} value={form.privilege} onChange={(e) => setForm({ ...form, privilege: e.target.value })} placeholder="Da decidere con l'avvocato" />
                  <datalist id="cr-privs">
                    {PRIVILEGES.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <span className={label}>Contatto collegato (avvocato, ufficio recupero crediti…)</span>
                {form.contact && !pickingContact ? (
                  <div className="flex items-center justify-between rounded-lg border border-slate-700 px-3 py-2 text-sm">
                    <span className="text-slate-200">{form.contact.name || 'Contatto'}</span>
                    {canEdit && (
                      <span className="flex gap-3">
                        <button type="button" className="text-blue-300 hover:underline" onClick={() => setPickingContact(true)}>Cambia</button>
                        <button type="button" className="text-slate-400 hover:underline" onClick={() => setForm({ ...form, contact: null })}>Togli</button>
                      </span>
                    )}
                  </div>
                ) : canEdit && (pickingContact || !form.contact) ? (
                  pickingContact ? (
                    <ContactPicker
                      autoFocus
                      placeholder="Cerca persona o azienda (CRM e Google)…"
                      onPick={(c) => {
                        setForm({ ...form, contact: c });
                        setPickingContact(false);
                      }}
                    />
                  ) : (
                    <button type="button" onClick={() => setPickingContact(true)} className="text-sm text-blue-300 hover:underline">
                      + Collega un contatto
                    </button>
                  )
                ) : (
                  <div className="text-sm text-slate-500">Nessuno</div>
                )}
                {editing !== 'new' && (editing as Creditor).contactHref && !pickingContact && form.contact?.id === ((editing as Creditor).leadId || (editing as Creditor).companyId) && (
                  <Link href={(editing as Creditor).contactHref!} className="mt-1 inline-flex items-center gap-1 text-xs text-blue-300 hover:underline">
                    Apri la scheda <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
              </div>

              <div>
                <label className={label} htmlFor="cr-proc">Stato e procedure (decreti, solleciti, accordi…)</label>
                <textarea id="cr-proc" rows={3} className={field} value={form.procedureNotes} onChange={(e) => setForm({ ...form, procedureNotes: e.target.value })} />
              </div>
              <div>
                <label className={label} htmlFor="cr-why">Perché è cambiato l'importo</label>
                <textarea id="cr-why" rows={2} className={field} value={form.changeReason} onChange={(e) => setForm({ ...form, changeReason: e.target.value })} />
              </div>
              <div>
                <label className={label} htmlFor="cr-verify">Da verificare</label>
                <textarea id="cr-verify" rows={2} className={field} value={form.toVerify} onChange={(e) => setForm({ ...form, toVerify: e.target.value })} placeholder="Vuoto se è tutto a posto" />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className={label} htmlFor="cr-src">Fonte del dato</label>
                  <input id="cr-src" className={field} value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
                </div>
                <div>
                  <label className={label} htmlFor="cr-rel">Affidabilità del dato</label>
                  <input id="cr-rel" className={field} value={form.reliability} onChange={(e) => setForm({ ...form, reliability: e.target.value })} placeholder="Certificato, stima, email del creditore…" />
                </div>
              </div>
            </fieldset>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              {canEdit && editing !== 'new' ? (
                <button type="button" onClick={() => remove(editing as Creditor)} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-rose-300 hover:bg-rose-950/50">
                  <Trash2 className="h-4 w-4" /> Elimina
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">
                  {canEdit ? 'Annulla' : 'Chiudi'}
                </button>
                {canEdit && (
                  <button type="button" onClick={save} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60">
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />} Salva
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Incolla da foglio */}
      {pasting && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center" role="dialog" aria-modal="true" aria-label="Incolla creditori">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900 p-5 md:rounded-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Incolla da Google Fogli o Excel</h3>
              <button type="button" onClick={() => setPasting(false)} aria-label="Chiudi" className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-3 text-sm text-slate-400">
              Nel foglio seleziona la tabella <b className="text-slate-200">compresa la riga dei titoli</b>, copia e incolla qui. Riconosco le colonne Creditore, Categoria,
              importo iniziale ("Alla …"), importo di oggi ("Oggi …"), Data, Stato / procedure, Perché è cambiato, Fonte, Affidabilità e Da verificare.
              Le righe con debito oggi a zero diventano "Chiuso", le altre "Aperto": poi puoi cambiarle.
            </p>
            {error && (
              <div role="alert" className="mb-3 rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
                {error}
              </div>
            )}
            <textarea
              rows={8}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Incolla qui…"
              aria-label="Tabella da incollare"
              className={field}
            />
            {preview && (
              <div className="mt-3 text-sm">
                {preview.error ? (
                  <span className="text-amber-300">{preview.error}</span>
                ) : (
                  <span className="text-slate-300">
                    Trovati <b className="text-white">{preview.rows.length}</b> creditori. Colonne riconosciute: {preview.columns.length}.
                    {list.length > 0 && <span className="text-amber-300"> Si aggiungono ai {list.length} già presenti.</span>}
                  </span>
                )}
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setPasting(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">
                Annulla
              </button>
              <button
                type="button"
                onClick={importPaste}
                disabled={busy || !preview || !!preview.error || !preview.rows.length}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Importa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
