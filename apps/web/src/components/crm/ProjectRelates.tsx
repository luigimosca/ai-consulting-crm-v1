'use client';

/**
 * "Riguarda:" — se la persona compare in progetti aperti (es. una liquidazione con
 * avvocato, commercialista…), si sceglie a quale si riferisce l'attività.
 * Con un solo progetto è già proposto; non compare se non ce ne sono.
 */

import React, { useEffect, useState } from 'react';
import { FolderKanban } from 'lucide-react';
import { cn } from '@/lib/utils';

type Proj = { id: string; title: string; role: string | null };

export function ProjectRelates({
  leadId,
  companyId,
  value,
  onChange,
}: {
  leadId?: string | null;
  companyId?: string | null;
  value: string | null;
  onChange: (projectId: string | null) => void;
}) {
  const [list, setList] = useState<Proj[]>([]);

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

  if (list.length === 0) return null;
  const chip = (active: boolean) =>
    cn(
      'rounded-full border px-3 py-1.5 text-xs font-medium',
      active ? 'border-violet-400 bg-violet-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
    );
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
        <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>
          Nessun progetto
        </button>
      </div>
    </fieldset>
  );
}
