'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Lock, UserPlus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLimitedAccess } from '@/components/crm/AccessContext';

interface Collaborator {
  id: string;
  userId: string;
  name: string;
  email: string;
  limitedAccess: boolean;
}

/**
 * "Persone con accesso": chi, oltre al team interno, può vedere questa scheda.
 * Serve per i collaboratori con accesso limitato (es. un consulente esterno).
 * Nascosto a chi ha accesso limitato.
 */
export function EntityAccessSection({
  entityType,
  entityId,
  className,
}: {
  entityType: 'lead' | 'company';
  entityId: string;
  className?: string;
}) {
  const limited = useLimitedAccess();
  const [list, setList] = useState<Collaborator[]>([]);
  const [owner, setOwner] = useState<{ id: string; name: string } | null>(null);
  const [team, setTeam] = useState<Array<{ id: string; name: string; email?: string; role?: string; limitedAccess?: boolean }>>([]);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/collaborators?entityType=${entityType}&entityId=${encodeURIComponent(entityId)}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossibile caricare le persone con accesso');
      setList(data.collaborators || []);
      setOwner(data.owner || null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId]);

  useEffect(() => {
    if (!limited) load();
  }, [limited, load]);

  useEffect(() => {
    if (!adding || team.length) return;
    fetch('/api/users?status=active', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setTeam((d.users || []).filter((u: any) => u.role !== 'admin')))
      .catch(() => {});
  }, [adding, team.length]);

  if (limited) return null;

  const add = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/collaborators', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType, entityId, userId: selected }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossibile aggiungere la persona');
      setList(data.collaborators || []);
      setSelected('');
      setAdding(false);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: Collaborator) => {
    if (!window.confirm(`Togliere l'accesso a ${c.name} per questa scheda?`)) return;
    const res = await fetch(`/api/collaborators?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Impossibile togliere l'accesso");
      return;
    }
    setList(data.collaborators || []);
  };

  const available = team.filter((u) => !list.some((c) => c.userId === u.id));

  return (
    <section aria-label="Persone con accesso" className={cn('space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Lock className="h-4 w-4 text-amber-300" /> Persone con accesso
        </h3>
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
          >
            <UserPlus className="h-4 w-4" /> Aggiungi
          </button>
        )}
      </div>
      <p className="text-xs text-slate-400">
        Chi ha <strong className="text-slate-300">accesso limitato</strong> (es. un collaboratore esterno) vede solo le schede in cui
        compare qui, quelle che segue e i progetti di cui fa parte. Niente preventivi né importi.
      </p>

      {loading ? (
        <p className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Caricamento…
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {owner && (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200">
              {owner.name} <span className="text-slate-500">· lo segue</span>
            </span>
          )}
          {list.map((c) => (
            <span
              key={c.id}
              className="inline-flex items-center gap-1 rounded-full border border-amber-600/40 bg-amber-500/10 py-1 pl-2.5 pr-1 text-xs text-amber-100"
            >
              {c.name}
              {c.limitedAccess && <span className="text-amber-300/70">· limitato</span>}
              <button
                type="button"
                onClick={() => remove(c)}
                aria-label={`Togli l'accesso a ${c.name}`}
                className="rounded-full p-0.5 text-amber-200 hover:bg-amber-500/20 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {!owner && list.length === 0 && <span className="text-xs text-slate-500">Solo il team interno.</span>}
        </div>
      )}

      {adding && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            aria-label="Persona a cui dare accesso"
            className="w-full sm:w-auto sm:min-w-0 sm:flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100"
          >
            <option value="">Scegli una persona…</option>
            {available.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.limitedAccess ? ' (accesso limitato)' : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={add}
            disabled={!selected || busy}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Dai accesso'}
          </button>
          <button type="button" onClick={() => setAdding(false)} className="px-2 py-1.5 text-sm text-slate-400 hover:text-white">
            Annulla
          </button>
          {available.length === 0 && team.length > 0 && (
            <p className="w-full text-xs text-slate-400">Tutti gli operatori hanno già accesso.</p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}
    </section>
  );
}
