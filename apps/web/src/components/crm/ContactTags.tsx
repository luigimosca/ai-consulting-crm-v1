'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, Tag, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TagInfo {
  id: string;
  name: string;
  color: string;
  count?: number;
}

/** Colori delle etichette (stessi nomi salvati nel database). */
export const TAG_CLASS: Record<string, string> = {
  blue: 'border-blue-500/40 bg-blue-500/15 text-blue-100',
  green: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-100',
  amber: 'border-amber-500/40 bg-amber-500/15 text-amber-100',
  rose: 'border-rose-500/40 bg-rose-500/15 text-rose-100',
  violet: 'border-violet-500/40 bg-violet-500/15 text-violet-100',
  cyan: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-100',
  slate: 'border-slate-500/40 bg-slate-500/15 text-slate-100',
};
export const TAG_COLOR_NAMES: Record<string, string> = {
  blue: 'Blu',
  green: 'Verde',
  amber: 'Giallo',
  rose: 'Rosso',
  violet: 'Viola',
  cyan: 'Azzurro',
  slate: 'Grigio',
};
export const tagClass = (color: string) => TAG_CLASS[color] || TAG_CLASS.blue;

const CONSENT_OPTIONS: Array<{ value: string; label: string; hint: string }> = [
  { value: 'pending', label: 'Da chiedere', hint: 'Non riceve messaggi WhatsApp o email delle campagne finché non lo cambi.' },
  { value: 'granted', label: 'Ha detto di sì', hint: 'Può ricevere i messaggi delle campagne.' },
  { value: 'not_applicable', label: 'Non serve (rapporto diretto)', hint: 'Può ricevere i messaggi delle campagne.' },
  { value: 'revoked', label: 'Non vuole messaggi', hint: 'Escluso da tutte le campagne.' },
];

/** Etichette della scheda e consenso ai messaggi di gruppo, nella colonna "Dati del contatto". */
export function ContactTags({ type, id, limited = false }: { type: 'lead' | 'company'; id: string; limited?: boolean }) {
  const base = `/api/${type === 'lead' ? 'leads' : 'companies'}/${id}/tags`;
  const [tags, setTags] = useState<TagInfo[] | null>(null);
  const [all, setAll] = useState<TagInfo[]>([]);
  const [consent, setConsent] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const [mine, list] = await Promise.all([
        fetch(base, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error()))),
        fetch('/api/tags', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { tags: [] })),
      ]);
      setTags(mine.tags || []);
      setConsent(mine.consent ?? null);
      setAll(list.tags || []);
    } catch {
      setTags([]);
    }
  }, [base]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (ids: string[]) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tagIds: ids }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Non sono riuscito a salvare');
      setTags(data.tags || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const current = tags || [];
  const add = (t: TagInfo) => {
    setText('');
    setOpen(false);
    if (!current.some((c) => c.id === t.id)) save([...current.map((c) => c.id), t.id]);
  };
  const remove = (t: TagInfo) => save(current.filter((c) => c.id !== t.id).map((c) => c.id));

  const createAndAdd = async () => {
    const name = text.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Non sono riuscito a creare l'etichetta");
      setAll((prev) => (prev.some((p) => p.id === data.tag.id) ? prev : [...prev, data.tag]));
      setBusy(false);
      add(data.tag);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  const q = text.trim().toLowerCase();
  const choices = useMemo(
    () => all.filter((t) => !current.some((c) => c.id === t.id) && (!q || t.name.toLowerCase().includes(q))).slice(0, 12),
    [all, current, q]
  );
  const exact = all.some((t) => t.name.toLowerCase() === q);

  const changeConsent = async (value: string) => {
    const prev = consent;
    setConsent(value);
    setError(null);
    const res = await fetch(base, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: value }) });
    if (!res.ok) {
      setConsent(prev);
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Non sono riuscito a salvare il consenso');
    }
  };

  return (
    <section aria-label="Etichette" className="space-y-2.5 border-t border-slate-800 pt-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
        <Tag className="h-3.5 w-3.5 text-slate-400" /> Etichette
        {busy && <Loader2 className="h-3 w-3 animate-spin text-slate-400" />}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {tags === null ? (
          <span className="text-xs text-slate-500">Carico…</span>
        ) : (
          current.map((t) => (
            <span key={t.id} className={cn('inline-flex items-center gap-1 rounded-full border py-0.5 pl-2.5 pr-1 text-xs', tagClass(t.color))}>
              {t.name}
              <button
                type="button"
                onClick={() => remove(t)}
                disabled={busy}
                aria-label={`Togli l'etichetta ${t.name}`}
                className="rounded-full p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))
        )}
        {tags !== null && !open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-600 px-2.5 py-0.5 text-xs text-slate-300 hover:border-slate-400 hover:text-white"
          >
            <Plus className="h-3 w-3" /> Etichetta
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-950 p-2.5">
          <div className="flex gap-1.5">
            <input
              ref={inputRef}
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (choices.length === 1 || (choices[0] && choices[0].name.toLowerCase() === q)) add(choices[0]);
                  else if (q && !exact) createAndAdd();
                }
              }}
              maxLength={40}
              placeholder="Cerca o scrivi una nuova etichetta"
              aria-label="Nome dell'etichetta"
              className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setText('');
              }}
              className="rounded-md px-2 text-xs text-slate-400 hover:text-white"
            >
              Chiudi
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {choices.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => add(t)}
                className={cn('rounded-full border px-2.5 py-0.5 text-xs hover:brightness-125', tagClass(t.color))}
              >
                {t.name}
              </button>
            ))}
            {q && !exact && (
              <button
                type="button"
                onClick={createAndAdd}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-full border border-blue-500/60 px-2.5 py-0.5 text-xs text-blue-200 hover:bg-blue-500/15"
              >
                <Plus className="h-3 w-3" /> Crea “{text.trim()}”
              </button>
            )}
            {!q && choices.length === 0 && <span className="text-xs text-slate-500">Scrivi il nome della prima etichetta, es. “Gommisti”.</span>}
          </div>
        </div>
      )}

      {!limited && consent && (
        <label className="block text-xs text-slate-300">
          <span className="mb-1 block font-semibold">Messaggi delle campagne</span>
          <select
            value={consent}
            onChange={(e) => changeConsent(e.target.value)}
            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
          >
            {CONSENT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-slate-500">{CONSENT_OPTIONS.find((o) => o.value === consent)?.hint}</span>
        </label>
      )}

      {error && <p className="text-xs text-rose-300">{error}</p>}
    </section>
  );
}

/** Rinomina, colora o cancella le etichette (dalla Rubrica). */
export function TagManagerDialog({ isOpen, onClose, onChanged }: { isOpen: boolean; onClose: () => void; onChanged: () => void }) {
  const [tags, setTags] = useState<TagInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetch('/api/tags', { cache: 'no-store' }).then((r) => r.json());
      setTags(data.tags || []);
      setNames(Object.fromEntries((data.tags || []).map((t: TagInfo) => [t.id, t.name])));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setConfirmDelete(null);
      load();
    }
  }, [isOpen, load]);

  if (!isOpen) return null;

  const patch = async (id: string, data: { name?: string; color?: string }) => {
    setError(null);
    const res = await fetch(`/api/tags/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(out.error || 'Non sono riuscito a salvare');
      setNames((n) => ({ ...n, [id]: tags.find((t) => t.id === id)?.name || '' }));
      return;
    }
    await load();
    onChanged();
  };

  const del = async (id: string) => {
    setError(null);
    const res = await fetch(`/api/tags/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const out = await res.json().catch(() => ({}));
      setError(out.error || 'Non sono riuscito a cancellare');
      return;
    }
    setConfirmDelete(null);
    await load();
    onChanged();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Gestisci etichette"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl sm:max-w-md sm:rounded-2xl"
      >
        <div className="mb-3 flex items-center gap-2">
          <Tag className="h-5 w-5 text-blue-300" />
          <h2 className="flex-1 text-lg font-semibold text-white">Etichette</h2>
          <button type="button" onClick={onClose} aria-label="Chiudi" className="rounded-md p-1 text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mb-3 text-xs text-slate-400">Le etichette si aggiungono dalla scheda di ogni contatto. Qui puoi rinominarle, cambiare colore o cancellarle.</p>
        {loading && !tags.length ? (
          <p className="text-sm text-slate-400">Carico…</p>
        ) : !tags.length ? (
          <p className="text-sm text-slate-400">Non hai ancora etichette.</p>
        ) : (
          <ul className="space-y-2.5">
            {tags.map((t) => (
              <li key={t.id} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                <div className="flex items-center gap-2">
                  <input
                    value={names[t.id] ?? t.name}
                    onChange={(e) => setNames((n) => ({ ...n, [t.id]: e.target.value }))}
                    onBlur={() => {
                      const v = (names[t.id] ?? '').trim();
                      if (v && v !== t.name) patch(t.id, { name: v });
                    }}
                    maxLength={40}
                    aria-label={`Nome dell'etichetta ${t.name}`}
                    className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                  <span className="shrink-0 text-xs tabular-nums text-slate-400">{t.count ?? 0}</span>
                  {confirmDelete === t.id ? (
                    <>
                      <button type="button" onClick={() => del(t.id)} className="rounded-md bg-rose-600 px-2 py-1 text-xs font-semibold text-white hover:bg-rose-500">
                        Cancella
                      </button>
                      <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-md px-1.5 py-1 text-xs text-slate-300 hover:text-white">
                        No
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(t.id)}
                      aria-label={`Cancella l'etichetta ${t.name}`}
                      className="rounded-md p-1 text-slate-400 hover:text-rose-300"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {confirmDelete === t.id && (
                  <p className="mt-1.5 text-xs text-rose-200">
                    Tolgo “{t.name}” da {t.count ?? 0} {t.count === 1 ? 'contatto' : 'contatti'}. I contatti restano.
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Colore di ${t.name}`}>
                  {Object.keys(TAG_CLASS).map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={t.color === c}
                      aria-label={TAG_COLOR_NAMES[c]}
                      title={TAG_COLOR_NAMES[c]}
                      onClick={() => t.color !== c && patch(t.id, { color: c })}
                      className={cn('h-5 w-5 rounded-full border', TAG_CLASS[c], t.color === c && 'ring-2 ring-white/70')}
                    />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="mt-3 text-sm text-rose-300">{error}</p>}
      </div>
    </div>
  );
}
