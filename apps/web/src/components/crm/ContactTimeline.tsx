'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Phone,
  PhoneIncoming,
  CalendarDays,
  RotateCcw,
  ListTodo,
  FolderKanban,
  FileText,
  Paperclip,
  StickyNote,
  Flag,
  Sparkles,
  Loader2,
  Trash2,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { CALL_LOGGED_EVENT } from '@/components/crm/CallTracker';
import { CONTACT_COMPOSE_EVENT, type ComposeMode } from '@/components/crm/ContactQuickActions';
import { cn } from '@/lib/utils';

type Item = {
  key: string;
  kind: 'call' | 'appointment' | 'callback' | 'todo' | 'task' | 'quote' | 'document' | 'note' | 'status' | 'demo';
  sourceId: string;
  at: string;
  title: string;
  detail: string | null;
  badge: string | null;
  tone: 'good' | 'bad' | 'warn' | 'neutral';
  href: string | null;
  by: string | null;
  amount: number | null;
  upcoming: boolean;
  overdue: boolean;
};

const FILTERS: Array<{ key: string; label: string; kinds: Item['kind'][] | null }> = [
  { key: 'all', label: 'Tutto', kinds: null },
  { key: 'calls', label: 'Chiamate', kinds: ['call', 'callback'] },
  { key: 'notes', label: 'Note', kinds: ['note'] },
  { key: 'meetings', label: 'Appuntamenti', kinds: ['appointment'] },
  { key: 'todo', label: 'Da fare', kinds: ['todo', 'task'] },
  { key: 'quotes', label: 'Preventivi', kinds: ['quote'] },
  { key: 'docs', label: 'Documenti', kinds: ['document'] },
];

const TONE: Record<Item['tone'], string> = {
  good: 'border-emerald-700/60 bg-emerald-950/50 text-emerald-200',
  bad: 'border-rose-700/60 bg-rose-950/50 text-rose-200',
  warn: 'border-amber-700/60 bg-amber-950/50 text-amber-200',
  neutral: 'border-slate-700 bg-slate-800/70 text-slate-200',
};

function Icon({ item }: { item: Item }) {
  const cls = 'h-4 w-4';
  switch (item.kind) {
    case 'call':
      return item.title.includes('ricevuta') ? <PhoneIncoming className={cn(cls, 'text-emerald-400')} /> : <Phone className={cn(cls, 'text-emerald-400')} />;
    case 'appointment':
      return <CalendarDays className={cn(cls, 'text-violet-300')} />;
    case 'callback':
      return <RotateCcw className={cn(cls, 'text-amber-300')} />;
    case 'todo':
      return <ListTodo className={cn(cls, 'text-sky-300')} />;
    case 'task':
      return <FolderKanban className={cn(cls, 'text-sky-300')} />;
    case 'quote':
      return <FileText className={cn(cls, 'text-indigo-300')} />;
    case 'document':
      return <Paperclip className={cn(cls, 'text-slate-300')} />;
    case 'note':
      return <StickyNote className={cn(cls, 'text-amber-300')} />;
    case 'demo':
      return <Sparkles className={cn(cls, 'text-purple-300')} />;
    default:
      return <Flag className={cn(cls, 'text-blue-300')} />;
  }
}

const romeDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const todayRome = () => romeDay(new Date().toISOString());
function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function dayLabel(day: string, today: string) {
  if (day === today) return 'Oggi';
  if (day === addDays(today, -1)) return 'Ieri';
  if (day === addDays(today, 1)) return 'Domani';
  const d = new Date(`${day}T12:00:00Z`);
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric', timeZone: 'UTC' });
}

/** Ora solo se significativa (le scadenze "solo giorno" sono salvate a mezzanotte o a fine giornata). */
function timeLabel(iso: string) {
  const t = new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
  return t === '00:00' || iso.endsWith('T23:59:59.999Z') ? '' : t;
}

const eur = (n: number) => n.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });

export function ContactTimeline({
  type,
  id,
  canWrite = true,
}: {
  type: 'lead' | 'company';
  id: string;
  canWrite?: boolean;
}) {
  const base = type === 'lead' ? `/api/leads/${id}` : `/api/companies/${id}`;
  const [data, setData] = useState<{ upcoming: Item[]; history: Item[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState('all');
  const [mode, setMode] = useState<ComposeMode>('note');
  const [text, setText] = useState('');
  const [due, setDue] = useState(todayRome());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${base}/timeline`, { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Cronologia non disponibile');
      setData(d);
      setLoadError(null);
    } catch (e: any) {
      setLoadError(e.message);
    }
  }, [base]);

  useEffect(() => {
    load();
  }, [load]);

  // Chiamata registrata dal riepilogo, o pulsanti "Nota" / "Da fare" della scheda
  useEffect(() => {
    const onCall = () => load();
    const onCompose = (e: Event) => {
      const m = (e as CustomEvent).detail as ComposeMode;
      setMode(m === 'todo' ? 'todo' : 'note');
      boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => inputRef.current?.focus(), 250);
    };
    window.addEventListener(CALL_LOGGED_EVENT, onCall);
    window.addEventListener(CONTACT_COMPOSE_EVENT, onCompose);
    return () => {
      window.removeEventListener(CALL_LOGGED_EVENT, onCall);
      window.removeEventListener(CONTACT_COMPOSE_EVENT, onCompose);
    };
  }, [load]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 2500);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) {
      inputRef.current?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res =
        mode === 'note'
          ? await fetch(`${base}/notes`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ body }),
            })
          : await fetch('/api/activities/reminders', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                title: body,
                dueDateTime: new Date(`${due}T00:00:00`).toISOString(),
                category: 'followup',
                leadId: type === 'lead' ? id : undefined,
                companyId: type === 'company' ? id : undefined,
              }),
            });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Non sono riuscito a salvare');
      setText('');
      flash(mode === 'note' ? 'Nota salvata' : 'Aggiunto alle cose da fare');
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const complete = async (it: Item) => {
    setBusyKey(it.key);
    setError(null);
    try {
      const url = it.kind === 'todo' ? `/api/activities/reminders/${it.sourceId}` : `/api/activities/callbacks/${it.sourceId}`;
      const body = it.kind === 'todo' ? { isCompleted: true } : { status: 'completed' };
      const res = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Non sono riuscito a segnarlo come fatto');
      flash('Segnato come fatto');
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyKey(null);
    }
  };

  const removeNote = async (it: Item) => {
    if (!window.confirm('Eliminare questa nota?')) return;
    setBusyKey(it.key);
    setError(null);
    try {
      const res = await fetch(`${base}/notes?noteId=${encodeURIComponent(it.sourceId)}`, { method: 'DELETE' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Non sono riuscito a eliminarla');
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyKey(null);
    }
  };

  const kinds = FILTERS.find((f) => f.key === filter)?.kinds ?? null;
  const pass = (i: Item) => !kinds || kinds.includes(i.kind);
  const upcoming = (data?.upcoming || []).filter(pass);
  const history = (data?.history || []).filter(pass);
  const LIMIT = 40;
  const shown = showAll ? history : history.slice(0, LIMIT);
  const today = todayRome();

  const groups = useMemo(() => {
    const g: Array<{ day: string; items: Item[] }> = [];
    for (const it of shown) {
      const day = romeDay(it.at);
      const last = g[g.length - 1];
      if (last && last.day === day) last.items.push(it);
      else g.push({ day, items: [it] });
    }
    return g;
  }, [shown]);

  const counts = useMemo(() => {
    const all = [...(data?.upcoming || []), ...(data?.history || [])];
    return Object.fromEntries(FILTERS.map((f) => [f.key, f.kinds ? all.filter((i) => f.kinds!.includes(i.kind)).length : all.length]));
  }, [data]);

  const renderRow = (it: Item, inUpcoming = false) => {
    const canComplete = inUpcoming && canWrite && (it.kind === 'todo' || it.kind === 'callback');
    const time = timeLabel(it.at);
    const title = it.href ? (
      it.href.startsWith('/api/') ? (
        <a href={it.href} target="_blank" rel="noreferrer" className="hover:text-blue-300 hover:underline">
          {it.title}
        </a>
      ) : (
        <Link href={it.href} className="hover:text-blue-300 hover:underline">
          {it.title}
        </Link>
      )
    ) : (
      it.title
    );
    return (
      <li key={it.key} className="flex gap-3 py-2.5">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-950">
          <Icon item={it} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-slate-100 break-words">{title}</span>
            {it.badge && <span className={cn('rounded-md border px-1.5 py-0.5 text-[11px]', TONE[it.tone])}>{it.badge}</span>}
            {it.overdue && (
              <span className="inline-flex items-center gap-1 rounded-md border border-rose-700/60 bg-rose-950/50 px-1.5 py-0.5 text-[11px] text-rose-200">
                <AlertTriangle className="h-3 w-3" /> In ritardo
              </span>
            )}
            {it.amount !== null && <span className="text-xs tabular-nums text-slate-300">{eur(it.amount)}</span>}
          </div>
          {it.detail && <p className="mt-0.5 whitespace-pre-line break-words text-sm text-slate-300">{it.detail}</p>}
          <div className="mt-0.5 text-xs text-slate-500">
            {inUpcoming ? `${dayLabel(romeDay(it.at), today)}${time ? ` alle ${time}` : ''}` : time}
            {it.by && `${inUpcoming || time ? ' · ' : ''}${it.by}`}
          </div>
        </div>
        {canComplete && (
          <button
            type="button"
            onClick={() => complete(it)}
            disabled={busyKey === it.key}
            className="inline-flex h-9 shrink-0 items-center gap-1 self-start rounded-lg border border-slate-700 px-2.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            aria-label={`Segna come fatto: ${it.title}`}
          >
            {busyKey === it.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5 text-emerald-400" />}
            Fatto
          </button>
        )}
        {it.kind === 'note' && canWrite && (
          <button
            type="button"
            onClick={() => removeNote(it)}
            disabled={busyKey === it.key}
            className="h-9 w-9 shrink-0 self-start rounded-lg text-slate-500 hover:bg-slate-800 hover:text-rose-300"
            aria-label="Elimina nota"
            title="Elimina nota"
          >
            <Trash2 className="mx-auto h-4 w-4" />
          </button>
        )}
      </li>
    );
  };

  return (
    <section aria-label="Cronologia" className="space-y-4">
      {canWrite && (
        <div ref={boxRef} className="rounded-xl border border-slate-700 bg-slate-900/90 p-3">
          <div role="tablist" aria-label="Cosa vuoi aggiungere" className="mb-2 inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-sm">
            {(
              [
                ['note', 'Nota', StickyNote],
                ['todo', 'Da fare', ListTodo],
              ] as const
            ).map(([m, label, I]) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5', mode === m ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white')}
              >
                <I className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
          <form onSubmit={save} className="space-y-2">
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(e as any);
              }}
              rows={mode === 'note' ? 3 : 2}
              aria-label={mode === 'note' ? 'Testo della nota' : 'Cosa devi fare'}
              placeholder={mode === 'note' ? 'Scrivi una nota: cosa vi siete detti, cosa serve…' : 'Cosa devi fare? Es. Mandare il preventivo'}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-base text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none sm:text-sm"
            />
            <div className="flex flex-wrap items-center gap-2">
              {mode === 'todo' && (
                <>
                  <span className="text-xs text-slate-400">Entro:</span>
                  {[
                    ['Oggi', today],
                    ['Domani', addDays(today, 1)],
                    ['Tra una settimana', addDays(today, 7)],
                  ].map(([label, d]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setDue(d)}
                      className={cn('rounded-md border px-2 py-1 text-xs', due === d ? 'border-blue-500 bg-blue-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800')}
                    >
                      {label}
                    </button>
                  ))}
                  <input
                    type="date"
                    value={due}
                    min={today}
                    onChange={(e) => e.target.value && setDue(e.target.value)}
                    aria-label="Data"
                    className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                  />
                </>
              )}
              <button
                type="submit"
                disabled={saving}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === 'note' ? 'Salva nota' : 'Aggiungi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {(error || toast) && (
        <div
          role={error ? 'alert' : 'status'}
          className={cn('rounded-lg border px-3 py-2 text-sm', error ? 'border-rose-700 bg-rose-950/60 text-rose-100' : 'border-emerald-700 bg-emerald-950/60 text-emerald-100')}
        >
          {error || toast}
        </div>
      )}

      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Mostra">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1 text-xs',
              filter === f.key ? 'border-blue-500 bg-blue-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
            )}
          >
            {f.label}
            {data && counts[f.key] > 0 && <span className="ml-1 text-slate-400">{counts[f.key]}</span>}
          </button>
        ))}
      </div>

      {loadError && (
        <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
          {loadError}{' '}
          <button type="button" onClick={load} className="underline">
            Riprova
          </button>
        </div>
      )}

      {!data && !loadError && (
        <div className="flex items-center gap-2 py-6 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Carico la cronologia…
        </div>
      )}

      {data && upcoming.length > 0 && (
        <div className="rounded-xl border border-blue-900/60 bg-blue-950/20 px-3">
          <h3 className="pt-3 text-xs font-semibold uppercase tracking-wide text-blue-300">In programma</h3>
          <ul className="divide-y divide-slate-800/80">
            {upcoming.map((it) => (
              renderRow(it, true)
            ))}
          </ul>
        </div>
      )}

      {data && history.length === 0 && upcoming.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-700 px-4 py-6 text-center text-sm text-slate-400">
          {filter === 'all' ? 'Ancora niente in cronologia. Le chiamate, le note e i preventivi compariranno qui.' : 'Niente di questo tipo.'}
        </p>
      )}

      {groups.map((g) => (
        <div key={g.day}>
          <h3 className="sticky top-0 z-10 bg-slate-950/95 py-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{dayLabel(g.day, today)}</h3>
          <ul className="divide-y divide-slate-800/80">
            {g.items.map((it) => (
              renderRow(it)
            ))}
          </ul>
        </div>
      ))}

      {!showAll && history.length > LIMIT && (
        <button type="button" onClick={() => setShowAll(true)} className="w-full rounded-lg border border-slate-700 py-2 text-sm text-slate-200 hover:bg-slate-800">
          Mostra tutto ({history.length})
        </button>
      )}
    </section>
  );
}
