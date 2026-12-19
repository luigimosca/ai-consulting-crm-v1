'use client';

/**
 * "Riguarda:" — si sceglie a quale progetto si riferisce l'attività.
 * Prima i progetti aperti in cui la persona compare già (con uno solo è già proposto);
 * con "Altro progetto…" si sceglie qualsiasi progetto aperto e, volendo, si aggiunge
 * la persona alle persone di quel progetto.
 */

import React, { useEffect, useState } from 'react';
import { FolderKanban, Loader2, Plus, UserPlus, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

type Proj = { id: string; title: string; role: string | null };
type AnyProj = { id: string; title: string; code?: string | null; status: string };

export function ProjectRelates({
  leadId,
  companyId,
  value,
  onChange,
  name,
}: {
  leadId?: string | null;
  companyId?: string | null;
  value: string | null;
  onChange: (projectId: string | null) => void;
  /** Nome della persona, per il pulsante "Aggiungi … alle persone del progetto". */
  name?: string;
}) {
  const [list, setList] = useState<Proj[]>([]);
  const [picking, setPicking] = useState(false);
  const [all, setAll] = useState<AnyProj[] | null>(null);
  const [extra, setExtra] = useState<AnyProj | null>(null);
  const [adding, setAdding] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');

  useEffect(() => {
    if (!leadId && !companyId) return;
    let alive = true;
    const q = leadId ? `leadId=${encodeURIComponent(leadId)}` : `companyId=${encodeURIComponent(companyId!)}`;
    fetch(`/api/projects/for-contact?${q}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { projects: [] }))
      .then((d) => {
        if (!alive) return;
        const ps: Proj[] = d.projects || [];
        setList(ps);
        if (ps.length === 1 && value === null) onChange(ps[0].id);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId, companyId]);

  const openPicker = () => {
    setPicking(true);
    if (all) return;
    fetch('/api/projects', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { projects: [] }))
      .then((d) => {
        const ps: AnyProj[] = (d.projects || []).filter((p: AnyProj) => p.status !== 'completato' && p.status !== 'annullato');
        ps.sort((a, b) => a.title.localeCompare(b.title, 'it'));
        setAll(ps);
      })
      .catch(() => setAll([]));
  };

  const pickOther = (id: string) => {
    const p = all?.find((x) => x.id === id);
    if (!p) return;
    setExtra(p);
    setAdding('idle');
    setPicking(false);
    onChange(p.id);
  };

  const addPerson = async () => {
    if (!extra) return;
    setAdding('busy');
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(extra.id)}/people`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(leadId ? { leadId } : { companyId }),
      });
      setAdding(res.ok ? 'done' : 'error');
    } catch {
      setAdding('error');
    }
  };

  if (!leadId && !companyId) return null;
  const chip = (active: boolean) =>
    cn(
      'rounded-full border px-3 py-1.5 text-xs font-medium',
      active ? 'border-violet-400 bg-violet-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
    );
  const known = new Set(list.map((p) => p.id));
  const others = (all || []).filter((p) => !known.has(p.id));
  const showExtra = !!extra && !known.has(extra.id);
  return (
    <fieldset>
      <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-200">
        <FolderKanban className="h-4 w-4 text-violet-300" /> Riguarda
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {list.map((p) => (
          <button key={p.id} type="button" aria-pressed={value === p.id} onClick={() => onChange(p.id)} className={chip(value === p.id)}>
            {p.title}
            {p.role && <span className="text-slate-400"> · {p.role}</span>}
          </button>
        ))}
        {showExtra && (
          <button type="button" aria-pressed={value === extra!.id} onClick={() => onChange(extra!.id)} className={chip(value === extra!.id)}>
            {extra!.title}
          </button>
        )}
        <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>
          Nessun progetto
        </button>
        {!picking && (
          <button type="button" onClick={openPicker} className={cn(chip(false), 'inline-flex items-center gap-1')}>
            <Plus className="h-3.5 w-3.5" /> Altro progetto…
          </button>
        )}
      </div>

      {picking && (
        <div className="mt-2">
          {all === null ? (
            <p className="flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carico i progetti…
            </p>
          ) : others.length === 0 ? (
            <p className="text-xs text-slate-400">Nessun altro progetto aperto.</p>
          ) : (
            <select
              aria-label="Scegli il progetto"
              defaultValue=""
              onChange={(e) => pickOther(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            >
              <option value="" disabled>
                Scegli il progetto…
              </option>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                  {p.code ? ` (${p.code})` : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {showExtra && value === extra!.id && (
        <div className="mt-2 text-xs">
          {adding === 'done' ? (
            <p className="flex items-center gap-1.5 text-emerald-300">
              <Check className="h-3.5 w-3.5" /> Aggiunto alle persone del progetto
            </p>
          ) : (
            <button
              type="button"
              onClick={addPerson}
              disabled={adding === 'busy'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/50 px-2.5 py-1.5 text-left font-medium text-violet-200 hover:bg-violet-500/10 disabled:opacity-60"
            >
              {adding === 'busy' ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <UserPlus className="h-3.5 w-3.5 shrink-0" />}
              Aggiungi {name || 'questa persona'} alle persone del progetto
            </button>
          )}
          {adding === 'error' && <p className="mt-1 text-rose-300">Non sono riuscito ad aggiungerlo: riprova o fallo dalla pagina del progetto.</p>}
        </div>
      )}
    </fieldset>
  );
}
