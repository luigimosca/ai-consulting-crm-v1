'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Trash2, Lock, CalendarClock, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface PanelTask {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  priority?: string | null;
  plannedEndDate?: string | null;
  milestoneId?: string | null;
  isBlocked?: boolean;
  checklist?: Array<{ completed?: boolean }>;
  assignments?: Array<{ userId: string; userName?: string | null }>;
  sortOrder?: number | null;
  createdAt?: string;
  /** Persona esterna che deve farlo (avvocato, affittuario…) */
  leadId?: string | null;
  companyId?: string | null;
}

export type ProjectPersonOption = { key: string; name: string; role: string | null };
export const personKeyOf = (t: { leadId?: string | null; companyId?: string | null }) =>
  t.leadId ? `l:${t.leadId}` : t.companyId ? `c:${t.companyId}` : '';

export const TASK_STATUS_OPTIONS = [
  { value: 'da_fare', label: 'Da fare' },
  { value: 'in_corso', label: 'In corso' },
  { value: 'in_revisione', label: 'In revisione' },
  { value: 'bloccato', label: 'Bloccato' },
  { value: 'completato', label: 'Completato' },
];

export const STATUS_STYLES: Record<string, string> = {
  da_fare: 'bg-slate-800 text-slate-100 border-slate-600',
  in_corso: 'bg-blue-600/25 text-blue-100 border-blue-500/60',
  in_revisione: 'bg-purple-600/25 text-purple-100 border-purple-500/60',
  bloccato: 'bg-rose-600/25 text-rose-100 border-rose-500/60',
  completato: 'bg-emerald-600/25 text-emerald-100 border-emerald-500/60',
};

export const PRIORITY_STYLES: Record<string, { label: string; className: string }> = {
  urgente: { label: 'Urgente', className: 'bg-rose-600 text-white' },
  alta: { label: 'Alta', className: 'bg-amber-500 text-amber-950' },
  media: { label: 'Media', className: 'bg-slate-700 text-slate-100' },
  bassa: { label: 'Bassa', className: 'bg-slate-800 text-slate-300' },
};

type Filter = 'open' | 'late' | 'mine' | 'all' | 'done';

/** Calendar day in the browser's time zone (YYYY-MM-DD). */
export function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dueState(task: { status: string; plannedEndDate?: string | null }, today: string) {
  if (!task.plannedEndDate || task.status === 'completato') return 'none' as const;
  const due = task.plannedEndDate.slice(0, 10);
  if (due < today) return 'late' as const;
  if (due === today) return 'today' as const;
  return 'future' as const;
}

export function formatDueLabel(value: string, today: string): string {
  const due = value.slice(0, 10);
  if (due === today) return 'Oggi';
  const tomorrow = new Date(`${today}T12:00:00`);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (due === todayKeyOf(tomorrow)) return 'Domani';
  return new Date(`${due}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

function todayKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function initials(name?: string | null): string {
  if (!name) return '?';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/** "Fase 1 · Chiamare…" groups under "Fase 1" when the task has no milestone. */
function phaseOf(task: PanelTask, milestoneTitles: Map<string, string>): string {
  if (task.milestoneId && milestoneTitles.has(task.milestoneId)) return milestoneTitles.get(task.milestoneId)!;
  const match = task.title.match(/^(Fase\s+\d+)\s*[·:\-–]/i);
  return match ? match[1].replace(/^fase/i, 'Fase') : 'Altre attività';
}

function displayTitle(task: PanelTask): string {
  return task.title.replace(/^Fase\s+\d+\s*[·:\-–]\s*/i, '');
}

export function ProjectTasksPanel({
  projectId,
  tasks,
  milestones,
  currentUserId,
  canAssignSelf = false,
  onChanged,
  onEditTask,
  onDeleteTask,
  onError,
  people = [],
}: {
  people?: ProjectPersonOption[];
  projectId: string;
  tasks: PanelTask[];
  milestones: Array<{ id: string; title: string; dueDate?: string | null }>;
  currentUserId?: string | null;
  /** Quick-added tasks go to the current user only if they are in the project team. */
  canAssignSelf?: boolean;
  onChanged: () => Promise<void> | void;
  onEditTask: (task: PanelTask) => void;
  onDeleteTask: (taskId: string) => void;
  onError: (message: string) => void;
}) {
  const [items, setItems] = useState<PanelTask[]>(tasks);
  const [filter, setFilter] = useState<Filter>('open');
  const [search, setSearch] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState('');
  const [adding, setAdding] = useState(false);
  const today = todayKey();

  useEffect(() => setItems(tasks), [tasks]);

  const milestoneTitles = useMemo(() => new Map(milestones.map((m) => [m.id, m.title])), [milestones]);

  const counts = useMemo(() => {
    let open = 0;
    let late = 0;
    let mine = 0;
    let done = 0;
    for (const t of items) {
      if (t.status === 'completato') {
        done++;
        continue;
      }
      open++;
      if (dueState(t, today) === 'late') late++;
      if (currentUserId && t.assignments?.some((a) => a.userId === currentUserId)) mine++;
    }
    return { open, late, mine, done, all: items.length };
  }, [items, today, currentUserId]);

  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const visible = items.filter((t) => {
      if (term && !`${t.title} ${t.description || ''}`.toLowerCase().includes(term)) return false;
      switch (filter) {
        case 'open':
          return t.status !== 'completato';
        case 'late':
          return dueState(t, today) === 'late';
        case 'mine':
          return t.status !== 'completato' && !!currentUserId && !!t.assignments?.some((a) => a.userId === currentUserId);
        case 'done':
          return t.status === 'completato';
        default:
          return true;
      }
    });
    const map = new Map<string, PanelTask[]>();
    for (const t of visible) {
      const key = phaseOf(t, milestoneTitles);
      const list = map.get(key);
      if (list) list.push(t);
      else map.set(key, [t]);
    }
    // Inside a phase: unfinished first, then by deadline (no date last), then original order.
    for (const list of map.values()) {
      list.sort((a, b) => {
        const ca = a.status === 'completato' ? 1 : 0;
        const cb = b.status === 'completato' ? 1 : 0;
        if (ca !== cb) return ca - cb;
        const da = a.plannedEndDate || '9999';
        const db = b.plannedEndDate || '9999';
        if (da !== db) return da < db ? -1 : 1;
        return 0;
      });
    }
    return [...map.entries()];
  }, [items, filter, search, today, currentUserId, milestoneTitles]);

  const patchTask = async (task: PanelTask, changes: Partial<PanelTask>) => {
    const previous = items;
    setItems((list) => list.map((t) => (t.id === task.id ? { ...t, ...changes } : t)));
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Salvataggio non riuscito');
      }
      await onChanged();
    } catch (err: any) {
      setItems(previous);
      onError(err?.message || 'Salvataggio non riuscito');
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setAdding(true);
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          title,
          status: 'da_fare',
          priority: 'media',
          plannedEndDate: newDue || null,
          assignedUserIds: canAssignSelf && currentUserId ? [currentUserId] : [],
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Attività non creata');
      }
      setNewTitle('');
      setNewDue('');
      if (filter === 'done' || filter === 'late') setFilter('open');
      await onChanged();
    } catch (err: any) {
      onError(err?.message || 'Attività non creata');
    } finally {
      setAdding(false);
    }
  };

  const filterButtons: Array<{ key: Filter; label: string; count: number; tone?: string }> = [
    { key: 'open', label: 'Aperte', count: counts.open },
    { key: 'late', label: 'In ritardo', count: counts.late, tone: counts.late > 0 ? 'text-rose-200' : undefined },
    { key: 'mine', label: 'Mie', count: counts.mine },
    { key: 'done', label: 'Completate', count: counts.done },
    { key: 'all', label: 'Tutte', count: counts.all },
  ];

  return (
    <div className="space-y-3">
      {/* Quick add: title + optional deadline, Enter to save */}
      <form onSubmit={handleQuickAdd} className="flex flex-col sm:flex-row gap-2 bg-slate-900/80 border border-slate-800 rounded-xl p-2">
        <div className="relative flex-1">
          <Plus className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-blue-400" />
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Aggiungi un'attività e premi Invio…"
            className="w-full h-10 rounded-lg bg-slate-950 border border-slate-700 pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <span className="sr-only sm:not-sr-only">Scadenza</span>
          <input
            type="date"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            className="h-10 rounded-lg bg-slate-950 border border-slate-700 px-2 text-sm text-white focus:outline-none focus:border-blue-500 [color-scheme:dark]"
          />
        </label>
        <button
          type="submit"
          disabled={adding || !newTitle.trim()}
          className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold"
        >
          {adding ? 'Salvo…' : 'Aggiungi'}
        </button>
      </form>

      {/* Filters + search */}
      <div className="flex flex-col md:flex-row md:items-center gap-2">
        <div className="flex items-center gap-1 overflow-x-auto bg-slate-900/80 border border-slate-800 rounded-xl p-1 text-sm">
          {filterButtons.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                'px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors',
                filter === f.key ? 'bg-slate-700 text-white' : cn('text-slate-300 hover:text-white hover:bg-slate-800', f.tone)
              )}
            >
              {f.label} <span className="tabular-nums opacity-80">({f.count})</span>
            </button>
          ))}
        </div>
        <div className="relative md:ml-auto md:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cerca nelle attività…"
            className="w-full h-9 rounded-lg bg-slate-950 border border-slate-700 pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 py-10 text-center text-sm text-slate-300">
          {items.length === 0
            ? 'Nessuna attività: scrivine una qui sopra e premi Invio.'
            : filter === 'late'
            ? 'Nessuna attività in ritardo.'
            : 'Nessuna attività con questo filtro.'}
        </div>
      ) : (
        groups.map(([phase, list]) => {
          const doneInPhase = items.filter((t) => phaseOf(t, milestoneTitles) === phase && t.status === 'completato').length;
          const totalInPhase = items.filter((t) => phaseOf(t, milestoneTitles) === phase).length;
          return (
            <section key={phase} className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
              <header className="flex items-center justify-between px-4 py-2 bg-slate-900/80 border-b border-slate-800">
                <h3 className="text-sm font-semibold text-white">{phase}</h3>
                <span className="text-xs text-slate-300 tabular-nums">
                  {doneInPhase}/{totalInPhase} completate
                </span>
              </header>
              <ul className="divide-y divide-slate-800">
                {list.map((t) => {
                  const done = t.status === 'completato';
                  const state = dueState(t, today);
                  const checklistTotal = t.checklist?.length || 0;
                  const checklistDone = t.checklist?.filter((c) => c.completed).length || 0;
                  const priority = PRIORITY_STYLES[t.priority || 'media'];
                  return (
                    <li key={t.id} className="group flex flex-wrap sm:flex-nowrap items-start gap-x-3 gap-y-2 px-4 py-2.5 hover:bg-slate-900/60">
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => patchTask(t, { status: done ? 'da_fare' : 'completato' })}
                        aria-label={done ? 'Segna come da fare' : 'Segna come completata'}
                        className="mt-1 h-4 w-4 shrink-0 accent-emerald-500 cursor-pointer"
                      />

                      <button type="button" onClick={() => onEditTask(t)} className="flex-1 min-w-0 break-words text-left">
                        <div className={cn('text-sm font-medium leading-snug', done ? 'line-through text-slate-400' : 'text-white')}>
                          {t.isBlocked && !done && <Lock className="inline h-3.5 w-3.5 mr-1 text-rose-300" aria-label="bloccata" />}
                          {displayTitle(t)}
                        </div>
                        {(() => {
                          const who = people.find((p) => p.key === personKeyOf(t));
                          return who ? (
                            <div className="mt-0.5 text-xs text-amber-200">
                              Lo fa: {who.name}
                              {who.role && <span className="text-amber-200/70"> · {who.role}</span>}
                            </div>
                          ) : null;
                        })()}
                        {(t.description || checklistTotal > 0) && (
                          <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-300">
                            {checklistTotal > 0 && (
                              <span className="shrink-0 tabular-nums text-slate-200">
                                ☑ {checklistDone}/{checklistTotal}
                              </span>
                            )}
                            {t.description && <span className="truncate">{t.description}</span>}
                          </div>
                        )}
                      </button>

                      <div className="flex w-full flex-wrap items-center gap-2 pl-7 sm:w-auto sm:shrink-0 sm:flex-nowrap sm:pl-0">
                        {priority && t.priority && t.priority !== 'media' && !done && (
                          <span className={cn('px-1.5 py-0.5 rounded text-xs font-semibold', priority.className)}>{priority.label}</span>
                        )}

                        {t.assignments && t.assignments.length > 0 && (
                          <div className="hidden sm:flex -space-x-1.5">
                            {t.assignments.slice(0, 3).map((a) => (
                              <span
                                key={a.userId}
                                title={a.userName || ''}
                                className="h-6 w-6 rounded-full bg-indigo-600 text-white text-[11px] font-semibold flex items-center justify-center ring-2 ring-slate-950"
                              >
                                {initials(a.userName)}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Deadline: click to change */}
                        <label
                          className={cn(
                            'relative flex items-center gap-1 h-7 px-2 rounded-md border text-xs font-medium cursor-pointer',
                            state === 'late'
                              ? 'bg-rose-600 border-rose-500 text-white'
                              : state === 'today'
                              ? 'bg-amber-400 border-amber-300 text-amber-950'
                              : t.plannedEndDate
                              ? 'bg-slate-900 border-slate-700 text-slate-100'
                              : 'bg-transparent border-dashed border-slate-700 text-slate-400 hover:text-slate-200'
                          )}
                          title="Cambia scadenza"
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          <span>{t.plannedEndDate ? formatDueLabel(t.plannedEndDate, today) : 'Scadenza'}</span>
                          <input
                            type="date"
                            value={t.plannedEndDate?.slice(0, 10) || ''}
                            onChange={(e) => patchTask(t, { plannedEndDate: e.target.value || null })}
                            className="absolute inset-0 opacity-0 cursor-pointer [color-scheme:dark]"
                            aria-label="Scadenza"
                          />
                        </label>

                        {/* Status: one click */}
                        <div className="relative">
                          <select
                            value={t.status}
                            onChange={(e) => patchTask(t, { status: e.target.value })}
                            aria-label="Stato"
                            className={cn(
                              'appearance-none h-7 pl-2 pr-6 rounded-md border text-xs font-medium cursor-pointer focus:outline-none',
                              STATUS_STYLES[t.status] || STATUS_STYLES.da_fare
                            )}
                          >
                            {TASK_STATUS_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value} className="bg-slate-900 text-white">
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 opacity-80" />
                        </div>

                        <button
                          type="button"
                          onClick={() => onDeleteTask(t.id)}
                          className="ml-auto sm:ml-0 p-1 rounded text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
                          aria-label="Elimina attività"
                          title="Elimina attività"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
