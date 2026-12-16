'use client';

/**
 * Pagina "Oggi": tutte le cose da fare in un solo elenco, divise per scadenza,
 * più gli appuntamenti del giorno e le chiamate a cui manca l'esito.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  BookUser,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  FileText,
  FolderKanban,
  Link2,
  ListChecks,
  MapPin,
  Loader2,
  Phone,
  Plus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { addDays, nextMonday, romeToday } from '@/components/crm/LeadPipeline';
import { CallLink, CALL_LOGGED_EVENT } from '@/components/crm/CallTracker';
import { CallsToComplete } from '@/components/crm/PhoneSync';
import { ContactPicker, type PickedContact } from '@/components/crm/ContactPicker';
import { GoogleLinkBox } from '@/components/crm/GoogleLinkBox';

/** Collega un contatto a una cosa da fare già salvata (passato alle righe senza ripeterlo ovunque). */
const LinkContext = React.createContext<(t: Todo, c: PickedContact) => Promise<void>>(async () => {});

type Kind = 'next_step' | 'callback' | 'reminder' | 'task';

interface Todo {
  key: string;
  kind: Kind;
  id: string;
  title: string;
  who: string | null;
  project?: string | null;
  href: string | null;
  phone: string | null;
  leadId: string | null;
  companyId: string | null;
  dueDate: string | null;
  dueTime: string | null;
  dueRaw: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  ownerName: string | null;
}


type ContactOption = PickedContact;
const KIND: Record<Kind, { label: string; cls: string }> = {
  next_step: { label: 'Prossimo passo', cls: 'border-blue-500/40 bg-blue-500/10 text-blue-200' },
  callback: { label: 'Richiamo', cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' },
  reminder: { label: 'Promemoria', cls: 'border-slate-500/50 bg-slate-500/10 text-slate-200' },
  task: { label: 'Compito progetto', cls: 'border-violet-500/40 bg-violet-500/10 text-violet-200' },
};

const QUICK_LINKS = [
  { href: '/crm/contacts', label: 'Rubrica', icon: BookUser },
  { href: '/crm/leads', label: 'Prospect', icon: Users },
  { href: '/crm/calendar', label: 'Calendario', icon: CalendarDays },
  { href: '/crm/quotes', label: 'Preventivi', icon: FileText },
  { href: '/crm/projects', label: 'Progetti', icon: FolderKanban },
  { href: '/crm/tasks', label: 'Compiti', icon: ListChecks },
  { href: '/crm/numeri', label: 'Numeri', icon: BarChart3 },
];

const dayFmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('it-IT', { timeZone: 'UTC', ...opts });

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function dayLabel(d: string, today: string): string {
  if (d === today) return 'Oggi';
  if (d === addDays(today, 1)) return 'Domani';
  if (d === addDays(today, -1)) return 'Ieri';
  const sameYear = d.slice(0, 4) === today.slice(0, 4);
  return upperFirst(dayFmt(d, { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }));
}

function daysLate(d: string, today: string): number {
  return Math.round((new Date(`${today}T12:00:00Z`).getTime() - new Date(`${d}T12:00:00Z`).getTime()) / 86400000);
}

/** Nuova scadenza nello stesso formato di quella vecchia (mantiene l'ora, se c'era). */
function movedRaw(t: Todo, date: string): string {
  const raw = t.dueRaw;
  const time = (raw && raw.match(/T(\d{2}:\d{2})/)?.[1]) || '09:00';
  if (t.kind === 'task' || (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw))) return date;
  // Con fuso (promemoria): l'ora va letta e riscritta in ora italiana
  if (!raw || /(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    // Ora italiana della vecchia scadenza (00:00 = "in giornata", senza ora)
    const hhmm = raw
      ? new Date(raw).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Rome' })
      : '00:00';
    return new Date(`${date}T${hhmm}:00`).toISOString();
  }
  return `${date}T${time}`;
}

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Operazione non riuscita');
  }
}

function completeTodo(t: Todo) {
  if (t.kind === 'reminder') return send(`/api/activities/reminders/${t.id}`, 'PATCH', { isCompleted: true });
  if (t.kind === 'task') return send(`/api/tasks/${t.id}`, 'PATCH', { status: 'completato' });
  return send(`/api/activities/callbacks/${t.id}`, 'PATCH', { status: 'completed' });
}

function moveTodo(t: Todo, date: string) {
  if (t.kind === 'reminder') return send(`/api/activities/reminders/${t.id}`, 'PATCH', { dueDateTime: movedRaw(t, date) });
  if (t.kind === 'task') return send(`/api/tasks/${t.id}`, 'PATCH', { plannedEndDate: date });
  // Il prossimo passo vive sul prospect: si sposta lì e il richiamo segue da solo
  if (t.kind === 'next_step' && t.leadId) return send(`/api/leads/${t.leadId}`, 'PATCH', { nextActionDate: date });
  return send(`/api/activities/callbacks/${t.id}`, 'PATCH', { scheduledAt: movedRaw(t, date) });
}

type TaskFilter = 'tutti' | 'ritardo' | 'oggi' | 'settimana' | 'avanti' | 'senza';

export function TodayView({ mode = 'oggi' }: { mode?: 'oggi' | 'task' }) {
  const isTask = mode === 'task';
  const [filter, setFilter] = useState<TaskFilter>('tutti');
  const [today, setToday] = useState(romeToday());
  const [items, setItems] = useState<Todo[]>([]);
  const [tasksWithoutDate, setTasksWithoutDate] = useState(0);
  const [meetingsToday, setMeetingsToday] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; href?: string } | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [team, setTeam] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const r1 = await fetch(`/api/todos?${team ? 'team=1&' : ''}t=${Date.now()}`, { cache: 'no-store' });
        const d1 = await r1.json().catch(() => ({}));
        if (!r1.ok) throw new Error(d1.error || 'Impossibile caricare le cose da fare');
        setItems(d1.items || []);
        setTasksWithoutDate(d1.tasksWithoutDate || 0);
        setToday(romeToday());
        setError(null);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    },
    [team]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Dal "+" in alto: porta subito su "Cosa devi fare?"
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('nuovo') !== 'cosa') return;
    window.history.replaceState(null, '', window.location.pathname);
    window.setTimeout(() => {
      const el = document.getElementById('cosa-fare') as HTMLInputElement | null;
      el?.scrollIntoView({ block: 'center' });
      el?.focus();
    }, 50);
  }, []);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setIsAdmin(d?.user?.role === 'admin'))
      .catch(() => {});
    const refresh = () => load(true);
    const onVisible = () => document.visibilityState === 'visible' && load(true);
    window.addEventListener(CALL_LOGGED_EVENT, refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(CALL_LOGGED_EVENT, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const act = async (t: Todo, fn: () => Promise<void>, text: string, href?: string) => {
    const before = items;
    setItems((list) => list.filter((x) => x.key !== t.key));
    try {
      await fn();
      setToast({ text, href });
      load(true);
    } catch (e: any) {
      setItems(before);
      setError(`${t.title}: ${e.message}`);
    }
  };

  const done = (t: Todo) =>
    act(
      t,
      () => completeTodo(t),
      t.kind === 'next_step' ? `Fatto. Ricordati di fissare il prossimo passo per ${t.who || 'questo prospect'}.` : `Fatto: ${t.title}`,
      t.kind === 'next_step' && t.href ? t.href : undefined
    );
  const move = (t: Todo, date: string) => act(t, () => moveTodo(t, date), `Spostato a ${dayLabel(date, today).toLowerCase()}: ${t.title}`);
  const linkContact = async (t: Todo, c: PickedContact) => {
    try {
      const target = { leadId: c.leadId, companyId: c.leadId ? null : c.companyId };
      if (t.kind === 'task') await send(`/api/tasks/${t.id}`, 'PATCH', target);
      else await send(`/api/activities/reminders/${t.id}`, 'PATCH', { ...target, category: 'followup' });
      setToast({ text: `Collegato a ${c.name}: ${t.title}` });
      load(true);
    } catch (e: any) {
      setError(`${t.title}: ${e.message}`);
    }
  };

  const groups = useMemo(() => {
    const in7 = addDays(today, 7);
    const late: Todo[] = [];
    const now: Todo[] = [];
    const week = new Map<string, Todo[]>();
    const later: Todo[] = [];
    const noDate: Todo[] = [];
    for (const t of items) {
      if (!t.dueDate) noDate.push(t);
      else if (t.dueDate < today) late.push(t);
      else if (t.dueDate === today) now.push(t);
      else if (t.dueDate <= in7) week.set(t.dueDate, [...(week.get(t.dueDate) || []), t]);
      else later.push(t);
    }
    return { late, now, week: [...week.entries()], later, noDate };
  }, [items, today]);

  const weekCount = groups.week.reduce((n, [, l]) => n + l.length, 0);
  // Oggi: solo in ritardo e di oggi. Task: tutto, oppure il gruppo scelto.
  const show = !isTask
    ? { late: true, now: true, week: false, later: false, noDate: false }
    : {
        late: filter === 'tutti' || filter === 'ritardo',
        now: filter === 'tutti' || filter === 'oggi',
        week: filter === 'tutti' || filter === 'settimana',
        later: filter === 'tutti' || filter === 'avanti',
        noDate: filter === 'tutti' || filter === 'senza',
      };
  const longDate = upperFirst(dayFmt(today, { weekday: 'long', day: 'numeric', month: 'long' }));

  return (
    <LinkContext.Provider value={linkContact}>
    <div className="space-y-5 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">{isTask ? 'Task' : 'Oggi'}</h1>
          <p className="text-sm text-slate-400">{isTask ? 'Tutte le cose da fare: promemoria, richiami, prossimi passi e compiti dei progetti' : longDate}</p>
        </div>
        {isAdmin && (
          <div role="radiogroup" aria-label="Di chi" className="flex rounded-lg border border-slate-700 p-0.5 text-sm">
            {[
              { v: false, label: 'Le mie' },
              { v: true, label: 'Tutto il team' },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={team === o.v}
                onClick={() => setTeam(o.v)}
                className={cn('rounded-md px-3 py-1', team === o.v ? 'bg-slate-700 text-white' : 'text-slate-300 hover:text-white')}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {isTask && (
        <>
          <Link
            href="/crm/da-fare/nuova"
            className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-500"
          >
            <Plus className="h-4 w-4" /> Nuova attività
          </Link>
          {!loading && (
            <div role="radiogroup" aria-label="Quali" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {(
                [
                  ['tutti', 'Tutti', items.length],
                  ['ritardo', 'In ritardo', groups.late.length],
                  ['oggi', 'Oggi', groups.now.length],
                  ['settimana', 'Prossimi 7 giorni', weekCount],
                  ['avanti', 'Più avanti', groups.later.length],
                  ['senza', 'Senza scadenza', groups.noDate.length],
                ] as [TaskFilter, string, number][]
              ).map(([v, label, n]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={filter === v}
                  onClick={() => setFilter(v)}
                  className={cn(
                    'shrink-0 rounded-full border px-3 py-1.5 text-sm',
                    filter === v ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-700 text-slate-300 hover:text-white',
                    v === 'ritardo' && n > 0 && filter !== v && 'border-rose-700 text-rose-200'
                  )}
                >
                  {label} <span className="tabular-nums opacity-80">{n}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {!isTask && (
      <>
      {/* Collegamenti rapidi alle aree */}
      <nav aria-label="Vai a" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {QUICK_LINKS.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:border-slate-600 hover:text-white"
          >
            <Icon className="h-4 w-4 text-blue-300" /> {label}
          </Link>
        ))}
      </nav>

      {/* Riepilogo */}
      {!loading && (
        <div className="grid grid-cols-3 gap-2">
          <SummaryTile label="In ritardo" value={groups.late.length} tone={groups.late.length ? 'rose' : 'slate'} />
          <SummaryTile label="Oggi" value={groups.now.length + meetingsToday} tone={groups.now.length ? 'amber' : 'slate'} />
          <SummaryTile label="Prossimi 7 giorni" value={weekCount} tone="slate" />
        </div>
      )}

      <QuickAdd today={today} onAdded={(text) => { setToast({ text }); load(true); }} />
      </>
      )}

      {toast && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-600/50 bg-emerald-950/50 px-4 py-2.5 text-sm text-emerald-100">
          <span>
            {toast.text}{' '}
            {toast.href && (
              <Link href={toast.href} className="font-semibold underline">
                Apri la scheda
              </Link>
            )}
          </span>
          <button type="button" onClick={() => setToast(null)} aria-label="Chiudi" className="shrink-0 text-emerald-300 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-2.5 text-sm text-rose-100">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Chiudi" className="shrink-0">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!isTask && (
        <>
          <CallsToComplete />
          <UpcomingMeetings team={team} today={today} onTodayCount={setMeetingsToday} />
        </>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin" /> Carico le cose da fare…
        </div>
      ) : (
        <div className="space-y-5">
          {!isTask && <h2 className="-mb-2 text-base font-semibold text-white">Da fare</h2>}
          {show.late && groups.late.length > 0 && (
            <TodoGroup title="In ritardo" tone="rose" items={groups.late} today={today} onDone={done} onMove={move} showOwner={team} showDay />
          )}
          {show.now && (
          <TodoGroup
            title="Oggi"
            tone="amber"
            items={groups.now}
            today={today}
            onDone={done}
            onMove={move}
            showOwner={team}
            empty={groups.late.length ? 'Per oggi niente altro: smaltisci quelle in ritardo.' : 'Niente in programma per oggi.'}
          />
          )}
          {!isTask && (
            <Link
              href="/crm/da-fare"
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900 px-4 py-3 text-sm text-slate-200 hover:border-slate-600"
            >
              <span>
                Tutti i task <span className="text-slate-400">· {weekCount + groups.later.length + groups.noDate.length} nei prossimi giorni o senza data</span>
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </Link>
          )}
          {show.week && groups.week.map(([d, list]) => (
            <TodoGroup key={d} title={dayLabel(d, today)} tone="slate" items={list} today={today} onDone={done} onMove={move} showOwner={team} />
          ))}
          {show.later && groups.later.length > 0 && (
            <details className="group rounded-xl" open={isTask && filter !== 'tutti' ? true : undefined}>
              <summary className="cursor-pointer list-none text-sm font-semibold text-slate-300 hover:text-white">
                <ChevronRight className="mr-1 inline h-4 w-4 transition-transform group-open:rotate-90" />
                Più avanti ({groups.later.length})
              </summary>
              <div className="mt-2">
                <TodoGroup title="" tone="slate" items={groups.later} today={today} onDone={done} onMove={move} showOwner={team} showDay />
              </div>
            </details>
          )}
          {show.noDate && groups.noDate.length > 0 && (
            <details className="group rounded-xl" open={isTask && filter !== 'tutti' ? true : undefined}>
              <summary className="cursor-pointer list-none text-sm font-semibold text-slate-300 hover:text-white">
                <ChevronRight className="mr-1 inline h-4 w-4 transition-transform group-open:rotate-90" />
                Senza scadenza ({groups.noDate.length})
              </summary>
              <p className="mb-2 mt-1 text-xs text-slate-400">Dagli una data con &ldquo;Sposta&rdquo;, così non le perdi di vista.</p>
              <TodoGroup title="" tone="slate" items={groups.noDate} today={today} onDone={done} onMove={move} showOwner={team} />
            </details>
          )}
          {isTask && filter === 'tutti' && tasksWithoutDate > 0 && (
            <p className="rounded-xl border border-dashed border-slate-700 px-4 py-3 text-sm text-slate-300">
              {tasksWithoutDate === 1 ? '1 compito dei progetti non ha' : `${tasksWithoutDate} compiti dei progetti non hanno`} una scadenza, quindi
              non {tasksWithoutDate === 1 ? 'compare' : 'compaiono'} qui.{' '}
              <Link href="/crm/tasks" className="font-semibold text-blue-300 underline hover:text-white">
                Apri Compiti
              </Link>
            </p>
          )}
        </div>
      )}
    </div>
    </LinkContext.Provider>
  );
}

function SummaryTile({ label, value, tone }: { label: string; value: number; tone: 'rose' | 'amber' | 'slate' }) {
  return (
    <div
      className={cn(
        'rounded-xl border px-3 py-2',
        tone === 'rose' ? 'border-rose-700/60 bg-rose-950/40' : tone === 'amber' ? 'border-amber-600/50 bg-amber-950/30' : 'border-slate-800 bg-slate-900'
      )}
    >
      <p className={cn('text-2xl font-bold tabular-nums', tone === 'rose' ? 'text-rose-200' : tone === 'amber' ? 'text-amber-100' : 'text-white')}>{value}</p>
      <p className="text-xs text-slate-400">{label}</p>
    </div>
  );
}

function TodoGroup({
  title,
  tone,
  items,
  today,
  onDone,
  onMove,
  showDay,
  empty,
  showOwner,
}: {
  showOwner?: boolean;
  title: string;
  tone: 'rose' | 'amber' | 'slate';
  items: Todo[];
  today: string;
  onDone: (t: Todo) => void;
  onMove: (t: Todo, date: string) => void;
  showDay?: boolean;
  empty?: string;
}) {
  return (
    <section aria-label={title || undefined}>
      {title && (
        <h2
          className={cn(
            'mb-1.5 px-1 text-sm font-semibold',
            tone === 'rose' ? 'text-rose-300' : tone === 'amber' ? 'text-amber-200' : 'text-slate-300'
          )}
        >
          {title} {items.length > 0 && <span className="font-normal text-slate-500">({items.length})</span>}
        </h2>
      )}
      {items.length === 0 ? (
        empty ? <p className="rounded-xl border border-dashed border-slate-800 px-4 py-3 text-sm text-slate-400">{empty}</p> : null
      ) : (
        <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900">
          {items.map((t) => (
            <TodoRow key={t.key} t={t} today={today} onDone={onDone} onMove={onMove} showDay={showDay} showOwner={showOwner} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TodoRow({
  t,
  today,
  onDone,
  onMove,
  showDay,
  showOwner,
}: {
  t: Todo;
  today: string;
  onDone: (t: Todo) => void;
  onMove: (t: Todo, date: string) => void;
  showDay?: boolean;
  showOwner?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [linking, setLinking] = useState(false);
  const link = React.useContext(LinkContext);
  const canLink = (t.kind === 'reminder' || t.kind === 'task') && !t.leadId && !t.companyId;
  const late = t.dueDate && t.dueDate < today ? daysLate(t.dueDate, today) : 0;
  const options = [
    { label: 'Domani', date: addDays(today, 1) },
    { label: 'Tra 3 giorni', date: addDays(today, 3) },
    { label: 'Lunedì', date: nextMonday(today) },
    { label: 'Tra una settimana', date: addDays(today, 7) },
  ];
  return (
    <li className="flex flex-wrap items-start gap-3 px-3 py-2.5">
      <button
        type="button"
        onClick={() => onDone(t)}
        aria-label={`Segna come fatto: ${t.title}`}
        title="Fatto"
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-slate-500 text-transparent hover:border-emerald-400 hover:text-emerald-300"
      >
        <Check className="h-3.5 w-3.5" />
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium text-slate-50', (t.priority === 'high' || t.priority === 'urgent') && 'text-amber-100')}>
          {(t.priority === 'high' || t.priority === 'urgent') && <span className="mr-1 text-amber-300">!</span>}
          {t.title}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className={cn('rounded-full border px-1.5', KIND[t.kind].cls)}>{KIND[t.kind].label}</span>
          {t.who &&
            (t.href ? (
              <Link href={t.href} className="truncate text-slate-300 underline-offset-2 hover:text-white hover:underline">
                {t.who}
              </Link>
            ) : (
              <span className="truncate text-slate-300">{t.who}</span>
            ))}
          {t.project && <span className="truncate text-slate-500">· {t.project}</span>}
          {t.dueTime && <span className="tabular-nums text-slate-400">ore {t.dueTime}</span>}
          {late > 0 ? (
            <span className="font-semibold text-rose-300">{late === 1 ? 'da ieri' : `da ${late} giorni`}</span>
          ) : (
            showDay && t.dueDate && <span className="text-slate-400">{dayLabel(t.dueDate, today)}</span>
          )}
          {showOwner && t.ownerName && <span className="text-slate-500">· {t.ownerName}</span>}
          {canLink && !linking && (
            <button type="button" onClick={() => setLinking(true)} className="font-medium text-blue-300 underline-offset-2 hover:text-white hover:underline">
              + Collega contatto
            </button>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {t.phone && (
          <CallLink
            phone={t.phone}
            leadId={t.leadId}
            companyId={t.companyId}
            name={t.who || t.title}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-blue-600/60 text-blue-200 hover:bg-slate-800"
          >
            <Phone className="h-4 w-4" />
            <span className="sr-only">Chiama {t.who}</span>
          </CallLink>
        )}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenu((v) => !v)}
            aria-expanded={menu}
            className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
          >
            Sposta
          </button>
          {menu && (
            <>
              <button type="button" aria-label="Chiudi" className="fixed inset-0 z-30 cursor-default" onClick={() => setMenu(false)} />
              <div role="menu" className="absolute right-0 z-40 mt-1 w-60 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-xl">
                {options.map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(false);
                      onMove(t, o.date);
                    }}
                    className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm text-slate-100 hover:bg-slate-800"
                  >
                    {o.label} <span className="text-xs text-slate-500">{dayLabel(o.date, today)}</span>
                  </button>
                ))}
                <label className="flex w-full items-center gap-2 border-t border-slate-800 px-3 py-2 text-sm text-slate-300">
                  Data
                  <input
                    type="date"
                    min={today}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setMenu(false);
                      onMove(t, e.target.value);
                    }}
                    className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                  />
                </label>
              </div>
            </>
          )}
        </div>
      </div>
      {linking && (
        <div className="basis-full pl-9">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <ContactPicker
                autoFocus
                placeholder="Chi è? Cerca nel CRM o in Google…"
                onPick={async (c) => {
                  setLinking(false);
                  await link(t, c);
                }}
              />
            </div>
            <button type="button" onClick={() => setLinking(false)} aria-label="Annulla" className="mt-2 text-slate-400 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** "Cosa devi fare?": nuovo promemoria con scadenza, collegabile a un contatto. */
function QuickAdd({ today, onAdded }: { today: string; onAdded: (text: string) => void }) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const [who, setWho] = useState<ContactOption | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => setDate((d) => (d < today ? today : d)), [today]);

  const chips = [
    { label: 'Oggi', d: today },
    { label: 'Domani', d: addDays(today, 1) },
    { label: 'Lunedì', d: nextMonday(today) },
    { label: 'Tra una settimana', d: addDays(today, 7) },
  ];

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      inputRef.current?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const due = new Date(`${date}T${time || '00:00'}:00`).toISOString();
      const res = await fetch('/api/activities/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          dueDateTime: due,
          category: who ? 'followup' : 'general',
          leadId: who?.leadId || undefined,
          companyId: !who?.leadId ? who?.companyId || undefined : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Non sono riuscito a salvarlo');
      onAdded(`Aggiunto per ${date === today ? 'oggi' : dayFmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}: ${title.trim()}`);
      setTitle('');
      setTime('');
      setWho(null);
      setOpen(false);
      setDate(today);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="rounded-xl border border-slate-800 bg-slate-900 p-3">
      <div className="flex gap-2">
        <input
          id="cosa-fare"
          ref={inputRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={() => setOpen(true)}
          placeholder="Cosa devi fare? Es. Mandare il preventivo a…"
          aria-label="Cosa devi fare"
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none sm:text-sm"
        />
        <button
          type="submit"
          disabled={saving}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          <span className="hidden sm:inline">Aggiungi</span>
        </button>
      </div>
      {open && (
        <div className="mt-2.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400">Entro:</span>
            {chips.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => setDate(c.d)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs',
                  date === c.d ? 'border-blue-500 bg-blue-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                )}
              >
                {c.label}
              </button>
            ))}
            <input
              type="date"
              value={date}
              min={today}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              aria-label="Data"
              className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
            />
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              aria-label="Ora (facoltativa)"
              className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
            />
          </div>
          <div className="relative">
            {who ? (
              <div className="flex items-center gap-2 text-sm text-slate-200">
                <span className="text-xs text-slate-400">Per:</span>
                <span className="rounded-full border border-blue-500/50 bg-blue-500/10 px-2.5 py-1 text-xs">
                  {who.company && who.company !== who.name ? `${who.name} · ${who.company}` : who.name}
                </span>
                <button type="button" onClick={() => setWho(null)} aria-label="Togli il contatto" className="text-slate-400 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <ContactPicker onPick={setWho} />
            )}
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
        </div>
      )}
    </form>
  );
}

interface Meeting {
  id: string;
  eventType: 'appointment' | 'google' | 'callback' | 'call';
  title: string;
  startTime: string;
  endTime: string;
  status: string;
  allDay?: boolean;
  meetingUrl?: string | null;
  location?: string | null;
  targetName?: string;
  leadId?: string | null;
  companyId?: string | null;
}

const timeFmt = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
const romeDay = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(iso));

/** "Preparati per le prossime riunioni": oggi e domani, appuntamenti del CRM ed eventi di Google Calendar. */
function UpcomingMeetings({ team, today, onTodayCount }: { team: boolean; today: string; onTodayCount: (n: number) => void }) {
  const [me, setMe] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setMe(d?.user?.userId || ''))
      .catch(() => setMe(''));
  }, []);

  const load = useCallback(async () => {
    if (me === null) return;
    const start = new Date(`${today}T00:00:00`);
    const end = new Date(`${addDays(today, 2)}T00:00:00`);
    const q = new URLSearchParams({ startDate: start.toISOString(), endDate: end.toISOString() });
    if (!team && me) q.set('userId', me);
    try {
      const res = await fetch(`/api/activities/calendar?${q.toString()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      const list: Meeting[] = (data.events || []).filter(
        (e: Meeting) => (e.eventType === 'appointment' || e.eventType === 'google') && e.status !== 'cancelled'
      );
      setMeetings(list);
      setGoogleError(data.google?.error || null);
      onTodayCount(list.filter((m) => romeDay(m.startTime) === today).length);
    } catch {
      setMeetings([]);
    }
  }, [me, team, today, onTodayCount]);

  useEffect(() => {
    load();
  }, [load]);

  const days = useMemo(() => {
    const tomorrow = addDays(today, 1);
    const list = meetings || [];
    return [
      { label: 'Oggi', items: list.filter((m) => romeDay(m.startTime) === today) },
      { label: 'Domani', items: list.filter((m) => romeDay(m.startTime) === tomorrow) },
    ];
  }, [meetings, today]);

  const total = (meetings || []).length;

  return (
    <section aria-label="Prossime riunioni" className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <CalendarClock className="h-5 w-5 text-amber-300" /> Prossime riunioni
        </h2>
        <Link href="/crm/calendar" className="text-xs font-medium text-blue-300 hover:text-white">
          Calendario
        </Link>
      </div>
      {meetings === null ? (
        <p className="flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Carico le riunioni…
        </p>
      ) : total === 0 ? (
        <div className="py-3 text-center">
          <p className="text-sm font-medium text-slate-200">Nessuna riunione oggi e domani</p>
          <Link
            href="/crm/calendar?nuovo=appuntamento"
            className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-slate-600 px-3.5 py-2 text-sm text-slate-100 hover:border-slate-400"
          >
            <Plus className="h-4 w-4" /> Fissa un appuntamento
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {days
            .filter((d) => d.items.length > 0)
            .map((d) => (
              <div key={d.label}>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">{d.label}</p>
                <ul className="space-y-2">
                  {d.items.map((m) => {
                    const href = m.leadId ? `/crm/leads/${m.leadId}` : m.companyId ? `/crm/companies/${m.companyId}` : null;
                    const past = new Date(m.endTime).getTime() < Date.now();
                    return (
                      <li key={m.id} className={cn('rounded-xl border border-slate-800 bg-slate-950/50 p-3', past && 'opacity-60')}>
                        <div className="flex items-start gap-3">
                          <span className="w-12 shrink-0 pt-0.5 text-sm font-semibold tabular-nums text-amber-200">
                            {m.allDay ? 'Tutto il giorno' : timeFmt(m.startTime)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-white">{m.title}</p>
                            <p className="truncate text-xs text-slate-400">
                              {m.targetName ? m.targetName : m.eventType === 'google' ? 'Da Google Calendar · non collegata a una scheda' : 'Senza scheda'}
                            </p>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2 pl-[3.75rem]">
                          {m.meetingUrl && !past && (
                            <a
                              href={m.meetingUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                            >
                              <Video className="h-3.5 w-3.5" /> Partecipa
                            </a>
                          )}
                          {href && (
                            <Link
                              href={href}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:border-slate-500"
                            >
                              Apri la scheda <ChevronRight className="h-3.5 w-3.5" />
                            </Link>
                          )}
                          {m.location && (
                            <a
                              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(m.location)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:border-slate-500"
                            >
                              <MapPin className="h-3.5 w-3.5" /> Mappa
                            </a>
                          )}
                          {m.eventType === 'google' && linking !== m.id && (
                            <button
                              type="button"
                              onClick={() => setLinking(m.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-700/60 px-2.5 py-1.5 text-xs font-medium text-blue-200 hover:border-blue-500"
                            >
                              <Link2 className="h-3.5 w-3.5" /> Collega a una scheda
                            </button>
                          )}
                        </div>
                        {m.eventType === 'google' && linking === m.id && (
                          <div className="mt-2">
                            <GoogleLinkBox
                              googleEventId={m.id}
                              startOpen
                              onCancel={() => setLinking(null)}
                              onLinked={() => {
                                setLinking(null);
                                load();
                              }}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
        </div>
      )}
      {googleError && <p className="mt-2 text-xs text-rose-300">Google Calendar non raggiungibile: {googleError}</p>}
    </section>
  );
}
