'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Users, Check, Loader2 } from 'lucide-react';
import { addDays, formatDayShort, isOpenStage, nextStepState, romeToday, type PipelineLead } from '@/components/crm/LeadPipeline';
import { cn } from '@/lib/utils';
import { CallLink } from '@/components/crm/CallTracker';

/**
 * Prospect da ricontattare (scaduti, oggi e nei prossimi 7 giorni), mostrati nella pagina Attività.
 * "Fatto" registra il contatto e svuota il prossimo passo.
 */
export function LeadFollowUps({ onError }: { onError?: (msg: string) => void }) {
  const today = romeToday();
  const [leads, setLeads] = useState<PipelineLead[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showLater, setShowLater] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/leads?t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Errore caricamento prospect');
      const horizon = addDays(today, 7);
      setLeads(
        (data.leads || [])
          .filter((l: PipelineLead) => isOpenStage(l.status) && l.nextActionDate && l.nextActionDate <= horizon)
          .sort((a: PipelineLead, b: PipelineLead) => a.nextActionDate!.localeCompare(b.nextActionDate!))
      );
    } catch {
      setLeads([]);
    }
  }, [today]);

  useEffect(() => {
    load();
  }, [load]);

  if (!leads || leads.length === 0) return null;

  const due = leads.filter((l) => ['overdue', 'today'].includes(nextStepState(l.nextActionDate, today)));
  const later = leads.filter((l) => !due.includes(l));
  const shown = showLater ? leads : due;

  const done = async (lead: PipelineLead) => {
    setBusy(lead.id);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nextAction: null,
          nextActionDate: null,
          lastContactAt: new Date().toISOString(),
          ...(lead.status === 'nuovo' || lead.status === 'arricchito' ? { status: 'in_contatto' } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Salvataggio non riuscito');
      setLeads((ls) => (ls || []).filter((l) => l.id !== lead.id));
    } catch (e: any) {
      onError?.(`${lead.companyName}: ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Prospect da ricontattare" className="rounded-xl border border-indigo-800/70 bg-indigo-950/30">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-900/70 px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-indigo-100">
          <Users className="h-4 w-4" /> Prospect da ricontattare
          <span className="rounded-full bg-indigo-900 px-2 py-0.5 text-xs">{due.length}</span>
        </h2>
        <div className="flex items-center gap-3 text-xs">
          {later.length > 0 && (
            <button type="button" onClick={() => setShowLater((v) => !v)} className="text-indigo-200 hover:underline">
              {showLater ? 'Solo scaduti e di oggi' : `+ ${later.length} nei prossimi 7 giorni`}
            </button>
          )}
          <Link href="/crm/leads" className="text-indigo-200 hover:underline">
            Apri pipeline
          </Link>
        </div>
      </header>
      {shown.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-300">Nessun richiamo per oggi.</p>
      ) : (
        <ul className="divide-y divide-indigo-900/50">
          {shown.map((l) => {
            const st = nextStepState(l.nextActionDate, today);
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                <button
                  type="button"
                  onClick={() => done(l)}
                  disabled={busy === l.id}
                  title="Fatto: registra il contatto"
                  aria-label={`Segna fatto: ${l.companyName}`}
                  className="group flex h-5 w-5 items-center justify-center rounded border border-slate-500 text-emerald-300 hover:border-emerald-400 hover:bg-emerald-500/10"
                >
                  {busy === l.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100" />}
                </button>
                <Link href={`/crm/leads/${l.id}`} className="min-w-0 flex-1 hover:text-blue-300">
                  <span className="text-sm font-medium text-slate-100">{l.nextAction || 'Ricontattare'}</span>
                  <span className="text-sm text-slate-300"> · {l.companyName}</span>
                  {l.contactName && <span className="text-xs text-slate-400"> ({l.contactName})</span>}
                </Link>
                {l.phone && (
                  <CallLink phone={l.phone} leadId={l.id} name={l.companyName} className="text-xs text-slate-300 hover:text-white">
                    {l.phone}
                  </CallLink>
                )}
                <span
                  className={cn(
                    'rounded-md border px-2 py-0.5 text-xs',
                    st === 'overdue'
                      ? 'border-rose-500/60 bg-rose-500/15 text-rose-100'
                      : st === 'today'
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-100'
                        : 'border-slate-600 text-slate-200'
                  )}
                >
                  {formatDayShort(l.nextActionDate!, today)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
