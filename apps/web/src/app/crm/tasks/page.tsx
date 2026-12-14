'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  Columns,
  FolderKanban,
  ListTodo,
  Lock,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  PRIORITY_STYLES,
  STATUS_STYLES,
  TASK_STATUS_OPTIONS,
  dueState,
  formatDueLabel,
  initials,
  todayKey,
} from '@/components/crm/ProjectTasksPanel';
import { TaskEditorDialog, EditableTask } from '@/components/crm/TaskEditorDialog';
import { LeadFollowUps } from '@/components/crm/LeadFollowUps';

type Task = EditableTask & {
  projectCode?: string | null;
  projectStatus?: string | null;
  actualEndDate?: string | null;
  isBlocked?: boolean;
  isDependencyBlocked?: boolean;
  blockedByClient?: boolean;
  checklistCount?: number;
  checklistDoneCount?: number;
  createdAt?: string;
};

type View = 'agenda' | 'project' | 'board';
type Filter = 'open' | 'mine' | 'late' | 'blocked' | 'done';

const CLOSED_PROJECT = new Set(['completato', 'annullato']);
const PRIORITY_RANK: Record<string, number> = { urgente: 0, alta: 1, media: 2, bassa: 3 };
const GROUP_PREVIEW = 12;

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Deadline bucket used by the "Per scadenza" view. */
function agendaBucket(t: Task, today: string): string {
  if (t.status === 'completato') return 'Completate';
  if (!t.plannedEndDate) return 'Senza scadenza';
  const due = t.plannedEndDate.slice(0, 10);
  if (due < today) return 'In ritardo';
  if (due === today) return 'Oggi';
  if (due === addDays(today, 1)) return 'Domani';
  // Up to Sunday of this week.
  const weekday = new Date(`${today}T12:00:00`).getDay(); // 0 = Sunday
  const sunday = addDays(today, weekday === 0 ? 0 : 7 - weekday);
  if (due <= sunday) return 'Questa settimana';
  return 'Più avanti';
}

const AGENDA_ORDER = ['In ritardo', 'Oggi', 'Domani', 'Questa settimana', 'Più avanti', 'Senza scadenza', 'Completate'];
const AGENDA_TONE: Record<string, string> = {
  'In ritardo': 'text-rose-300',
  Oggi: 'text-amber-300',
};

function byUrgency(a: Task, b: Task): number {
  const da = a.plannedEndDate || '9999';
  const db = b.plannedEndDate || '9999';
  if (da !== db) return da < db ? -1 : 1;
  const pa = PRIORITY_RANK[a.priority || 'media'] ?? 2;
  const pb = PRIORITY_RANK[b.priority || 'media'] ?? 2;
  if (pa !== pb) return pa - pb;
  return (a.createdAt || '') < (b.createdAt || '') ? -1 : 1;
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; title: string; status: string }>>([]);
  const [today, setToday] = useState(todayKey());
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [view, setView] = useState<View>('agenda');
  const [filter, setFilter] = useState<Filter>('open');
  const [projectFilter, setProjectFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const [quickTitle, setQuickTitle] = useState('');
  const [quickProject, setQuickProject] = useState('');
  const [quickDue, setQuickDue] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const [tRes, pRes] = await Promise.all([fetch(`/api/tasks?t=${Date.now()}`), fetch('/api/projects')]);
      if (tRes.ok) {
        const data = await tRes.json();
        setTasks(data.tasks || []);
        if (data.today) setToday(data.today);
        if (data.currentUserId) setCurrentUserId(data.currentUserId);
      } else {
        setPageError('Impossibile caricare le attività');
      }
      if (pRes.ok) {
        const data = await pRes.json();
        setProjects((data.projects || []).map((p: any) => ({ id: p.id, title: p.title, status: p.status })));
      }
    } catch {
      setPageError('Impossibile caricare le attività');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const savedView = localStorage.getItem('tasks.view') as View | null;
    if (savedView === 'agenda' || savedView === 'project' || savedView === 'board') setView(savedView);
    const savedProject = localStorage.getItem('tasks.quickProject');
    if (savedProject) setQuickProject(savedProject);
  }, [load]);

  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem('tasks.view', v);
  };

  const openProjects = useMemo(
    () => projects.filter((p) => !CLOSED_PROJECT.has(p.status)).sort((a, b) => a.title.localeCompare(b.title, 'it')),
    [projects]
  );

  useEffect(() => {
    if (openProjects.length && !openProjects.some((p) => p.id === quickProject)) setQuickProject(openProjects[0].id);
  }, [openProjects, quickProject]);

  const isMine = useCallback(
    (t: Task) => !!currentUserId && !!t.assignees?.some((a) => a.userId === currentUserId),
    [currentUserId]
  );

  // Tasks of closed projects only matter in "Completate".
  const live = useMemo(() => tasks.filter((t) => !CLOSED_PROJECT.has(t.projectStatus || '')), [tasks]);

  const counts = useMemo(() => {
    const open = live.filter((t) => t.status !== 'completato');
    return {
      open: open.length,
      late: open.filter((t) => dueState(t, today) === 'late').length,
      today: open.filter((t) => dueState(t, today) === 'today').length,
      mine: open.filter(isMine).length,
      blocked: open.filter((t) => t.isBlocked || t.status === 'bloccato').length,
      done: tasks.filter((t) => t.status === 'completato').length,
    };
  }, [live, tasks, today, isMine]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const source = filter === 'done' ? tasks : live;
    return source.filter((t) => {
      if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
      if (priorityFilter !== 'all' && (t.priority || 'media') !== priorityFilter) return false;
      if (term && !`${t.title} ${t.description || ''} ${t.projectTitle || ''}`.toLowerCase().includes(term)) return false;
      if (view === 'board') return filter === 'mine' ? isMine(t) : true;
      switch (filter) {
        case 'open':
          return t.status !== 'completato';
        case 'mine':
          return t.status !== 'completato' && isMine(t);
        case 'late':
          return dueState(t, today) === 'late';
        case 'blocked':
          return t.status !== 'completato' && (!!t.isBlocked || t.status === 'bloccato');
        case 'done':
          return t.status === 'completato';
      }
    });
  }, [tasks, live, filter, projectFilter, priorityFilter, search, view, today, isMine]);

  const groups = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of visible) {
      const key = view === 'project' ? t.projectTitle || 'Senza progetto' : agendaBucket(t, today);
      const list = map.get(key);
      if (list) list.push(t);
      else map.set(key, [t]);
    }
    for (const [key, list] of map) {
      if (key === 'Completate' || filter === 'done') {
        list.sort((a, b) => ((a.actualEndDate || '') > (b.actualEndDate || '') ? -1 : 1));
      } else {
        list.sort(byUrgency);
      }
    }
    const entries = [...map.entries()];
    if (view === 'project') {
      const late = (l: Task[]) => l.filter((t) => dueState(t, today) === 'late').length;
      entries.sort((a, b) => late(b[1]) - late(a[1]) || a[0].localeCompare(b[0], 'it'));
    } else {
      entries.sort((a, b) => AGENDA_ORDER.indexOf(a[0]) - AGENDA_ORDER.indexOf(b[0]));
    }
    return entries;
  }, [visible, view, today, filter]);

  const patchTask = async (task: Task, changes: Partial<Task>) => {
    const previous = tasks;
    setTasks((list) => list.map((t) => (t.id === task.id ? { ...t, ...changes } : t)));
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
      load(true);
    } catch (err: any) {
      setTasks(previous);
      setPageError(err?.message || 'Salvataggio non riuscito');
    }
  };

  const deleteTask = async (taskId: string) => {
    if (!confirm('Eliminare questa attività?')) return;
    try {
      const res = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Attività non eliminata');
      }
      setEditorOpen(false);
      load(true);
    } catch (err: any) {
      setPageError(err?.message || 'Attività non eliminata');
    }
  };

  const quickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || !quickProject) return;
    setQuickSaving(true);
    try {
      // Assign it to me when I am in that project's team.
      let assignedUserIds: string[] = [];
      if (currentUserId) {
        const team = await fetch(`/api/users?projectId=${encodeURIComponent(quickProject)}`)
          .then((r) => (r.ok ? r.json() : { users: [] }))
          .catch(() => ({ users: [] }));
        if ((team.users || []).some((u: any) => u.id === currentUserId)) assignedUserIds = [currentUserId];
      }
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: quickProject,
          title,
          status: 'da_fare',
          priority: 'media',
          plannedEndDate: quickDue || null,
          assignedUserIds,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Attività non creata');
      }
      localStorage.setItem('tasks.quickProject', quickProject);
      setQuickTitle('');
      setQuickDue('');
      if (filter === 'done' || filter === 'late' || filter === 'blocked') setFilter('open');
      load(true);
    } catch (err: any) {
      setPageError(err?.message || 'Attività non creata');
    } finally {
      setQuickSaving(false);
    }
  };

  const openEditor = (t: Task | null) => {
    setEditingTask(t);
    setEditorOpen(true);
  };

  const filterChips: Array<{ key: Filter; label: string; count: number; alert?: boolean }> = [
    { key: 'open', label: 'Da fare', count: counts.open },
    { key: 'mine', label: 'Mie', count: counts.mine },
    { key: 'late', label: 'In ritardo', count: counts.late, alert: counts.late > 0 },
    { key: 'blocked', label: 'Bloccate', count: counts.blocked },
    { key: 'done', label: 'Completate', count: counts.done },
  ];

  const selectClass =
    'h-9 rounded-lg bg-slate-950 border border-slate-700 px-2 text-sm text-white focus:outline-none focus:border-blue-500';

  return (
    <div className="space-y-4 pb-16">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-white">
            <ListTodo className="h-5 w-5 text-blue-400" />
            Attività
          </h1>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span
              className={cn(
                'inline-flex items-center gap-1 px-2 py-1 rounded-lg border',
                counts.late > 0 ? 'bg-rose-500/15 text-rose-200 border-rose-500/40' : 'bg-slate-800 text-slate-300 border-slate-700'
              )}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <strong className="font-semibold">{counts.late}</strong> in ritardo
            </span>
            <span
              className={cn(
                'px-2 py-1 rounded-lg border',
                counts.today > 0 ? 'bg-amber-400/15 text-amber-200 border-amber-400/40' : 'bg-slate-800 text-slate-300 border-slate-700'
              )}
            >
              <strong className="font-semibold">{counts.today}</strong> per oggi
            </span>
            <span className="px-2 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700">
              <strong className="font-semibold text-white">{counts.open}</strong> da fare
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => openEditor(null)}
          className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white"
        >
          <Plus className="h-4 w-4" />
          Nuova attività
        </button>
      </div>

      {pageError && (
        <div role="alert" className="flex items-start justify-between gap-3 px-4 py-3 rounded-xl border bg-rose-950/60 border-rose-700 text-rose-100 text-sm">
          <span>{pageError}</span>
          <button type="button" onClick={() => setPageError(null)} aria-label="Chiudi" className="opacity-80 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Quick add */}
      <form onSubmit={quickAdd} className="flex flex-col lg:flex-row gap-2 bg-slate-900/80 border border-slate-800 rounded-xl p-2">
        <div className="relative flex-1">
          <Plus className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-blue-400 pointer-events-none" />
          <input
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="Scrivi un'attività e premi Invio…"
            className="w-full h-10 rounded-lg bg-slate-950 border border-slate-700 pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>
        <div className="flex gap-2">
          <select
            value={quickProject}
            onChange={(e) => setQuickProject(e.target.value)}
            aria-label="Progetto"
            className="h-10 min-w-0 flex-1 lg:w-64 rounded-lg bg-slate-950 border border-slate-700 px-2 text-sm text-white focus:outline-none focus:border-blue-500"
          >
            {openProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={quickDue}
            onChange={(e) => setQuickDue(e.target.value)}
            aria-label="Scadenza"
            className="h-10 rounded-lg bg-slate-950 border border-slate-700 px-2 text-sm text-white focus:outline-none focus:border-blue-500 [color-scheme:dark]"
          />
          <button
            type="submit"
            disabled={quickSaving || !quickTitle.trim() || !quickProject}
            className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-semibold text-white"
          >
            {quickSaving ? 'Salvo…' : 'Aggiungi'}
          </button>
        </div>
      </form>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex w-full items-center gap-1 bg-slate-900/80 border border-slate-800 rounded-xl p-1 text-sm sm:w-auto sm:shrink-0" role="tablist" aria-label="Vista">
          {(
            [
              ['agenda', 'Per scadenza', <CalendarClock key="a" className="h-4 w-4" />],
              ['project', 'Per progetto', <FolderKanban key="p" className="h-4 w-4" />],
              ['board', 'Bacheca', <Columns key="b" className="h-4 w-4" />],
            ] as Array<[View, string, React.ReactNode]>
          ).map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => changeView(key)}
              className={cn(
                'inline-flex flex-1 items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg font-medium whitespace-nowrap sm:flex-none sm:px-3',
                view === key ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white hover:bg-slate-800'
              )}
            >
              <span className="hidden min-[390px]:inline-flex">{icon}</span>
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto bg-slate-900/80 border border-slate-800 rounded-xl p-1 text-sm">
          {filterChips
            .filter((f) => view !== 'board' || f.key === 'open' || f.key === 'mine')
            .map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-medium whitespace-nowrap',
                  filter === f.key
                    ? 'bg-slate-700 text-white'
                    : cn('text-slate-300 hover:text-white hover:bg-slate-800', f.alert && 'text-rose-200')
                )}
              >
                {view === 'board' && f.key === 'open' ? 'Tutte' : f.label} <span className="tabular-nums opacity-80">({f.count})</span>
              </button>
            ))}
        </div>

        <div className="flex w-full flex-wrap sm:flex-nowrap lg:w-auto lg:flex-1 lg:min-w-[30rem] items-center gap-2">
          <div className="relative basis-full sm:basis-auto flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cerca…"
              className="w-full h-9 rounded-lg bg-slate-950 border border-slate-700 pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>
          <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Progetto" className={cn(selectClass, 'min-w-0 flex-1 sm:flex-none sm:max-w-[14rem]')}>
            <option value="all">Tutti i progetti</option>
            {openProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Priorità" className={cn(selectClass, 'min-w-0 flex-1 sm:flex-none')}>
            <option value="all">Ogni priorità</option>
            <option value="urgente">Urgente</option>
            <option value="alta">Alta</option>
            <option value="media">Media</option>
            <option value="bassa">Bassa</option>
          </select>
        </div>
      </div>

      {/* Prospect da ricontattare (prossimi passi dei lead) */}
      {view !== 'board' && filter !== 'done' && <LeadFollowUps onError={setPageError} />}

      {/* Content */}
      {isLoading && tasks.length === 0 ? (
        <div className="py-16 text-center text-slate-300">Caricamento attività…</div>
      ) : view === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-3 items-start">
          {TASK_STATUS_OPTIONS.map((col) => {
            const colTasks = visible
              .filter((t) => t.status === col.value)
              .sort(col.value === 'completato' ? (a, b) => ((a.actualEndDate || '') > (b.actualEndDate || '') ? -1 : 1) : byUrgency);
            const shown = col.value === 'completato' && !expanded['board-done'] ? colTasks.slice(0, 10) : colTasks;
            return (
              <section
                key={col.value}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const t = tasks.find((x) => x.id === dragTaskId);
                  setDragTaskId(null);
                  if (t && t.status !== col.value) patchTask(t, { status: col.value });
                }}
                className={cn(
                  'rounded-xl border bg-slate-950 min-h-[12rem] flex flex-col',
                  dragTaskId ? 'border-dashed border-slate-600' : 'border-slate-800'
                )}
              >
                <header className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
                  <span className={cn('px-2 py-0.5 rounded-md border text-sm font-semibold', STATUS_STYLES[col.value])}>{col.label}</span>
                  <span className="text-sm text-slate-300 tabular-nums">{colTasks.length}</span>
                </header>
                <div className="p-2 space-y-2 max-h-[70vh] overflow-y-auto">
                  {shown.map((t) => {
                    const st = dueState(t, today);
                    const pr = PRIORITY_STYLES[t.priority || 'media'];
                    return (
                      <article
                        key={t.id}
                        draggable
                        onDragStart={() => setDragTaskId(t.id)}
                        onDragEnd={() => setDragTaskId(null)}
                        onClick={() => openEditor(t)}
                        className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 p-3 space-y-2 hover:border-blue-500/70"
                      >
                        <div className="text-sm font-medium text-white leading-snug line-clamp-3">
                          {t.isBlocked && t.status !== 'completato' && <Lock className="inline h-3.5 w-3.5 mr-1 text-rose-300" />}
                          {t.title}
                        </div>
                        <div className="text-xs text-slate-300 truncate">{t.projectTitle}</div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {t.plannedEndDate && (
                            <span
                              className={cn(
                                'px-1.5 py-0.5 rounded text-xs font-medium',
                                st === 'late' ? 'bg-rose-600 text-white' : st === 'today' ? 'bg-amber-400 text-amber-950' : 'bg-slate-800 text-slate-100'
                              )}
                            >
                              {formatDueLabel(t.plannedEndDate, today)}
                            </span>
                          )}
                          {t.priority && t.priority !== 'media' && t.status !== 'completato' && (
                            <span className={cn('px-1.5 py-0.5 rounded text-xs font-semibold', pr?.className)}>{pr?.label}</span>
                          )}
                          {(t.checklistCount || 0) > 0 && (
                            <span className="text-xs text-slate-200 tabular-nums">
                              ☑ {t.checklistDoneCount}/{t.checklistCount}
                            </span>
                          )}
                          {t.assignees && t.assignees.length > 0 && (
                            <span className="ml-auto flex -space-x-1.5">
                              {t.assignees.slice(0, 3).map((a) => (
                                <span
                                  key={a.userId}
                                  title={a.userName || ''}
                                  className="h-6 w-6 rounded-full bg-indigo-600 text-white text-[11px] font-semibold flex items-center justify-center ring-2 ring-slate-900"
                                >
                                  {initials(a.userName)}
                                </span>
                              ))}
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                  {colTasks.length === 0 && <p className="py-6 text-center text-sm text-slate-400">Trascina qui un'attività</p>}
                  {col.value === 'completato' && colTasks.length > 10 && (
                    <button
                      type="button"
                      onClick={() => setExpanded((x) => ({ ...x, 'board-done': !x['board-done'] }))}
                      className="w-full py-2 text-sm text-blue-300 hover:underline"
                    >
                      {expanded['board-done'] ? 'Mostra meno' : `Mostra tutte (${colTasks.length})`}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 py-12 text-center text-sm text-slate-300">
          {filter === 'mine'
            ? 'Nessuna attività assegnata a te. Assegnale dal modulo di modifica.'
            : filter === 'late'
            ? 'Nessuna attività in ritardo.'
            : 'Nessuna attività con questi filtri.'}
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map(([group, list]) => {
            const isOpen = expanded[group] || list.length <= GROUP_PREVIEW;
            const shown = isOpen ? list : list.slice(0, GROUP_PREVIEW);
            const projectId = view === 'project' ? list[0]?.projectId : null;
            return (
              <section key={group} className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
                <header className="flex items-center justify-between gap-3 px-4 py-2 bg-slate-900/80 border-b border-slate-800">
                  <h2 className={cn('text-sm font-semibold text-white', AGENDA_TONE[group])}>
                    {projectId ? (
                      <Link href={`/crm/projects/${projectId}`} className="hover:underline">
                        {group}
                      </Link>
                    ) : (
                      group
                    )}
                  </h2>
                  <span className="text-xs text-slate-300 tabular-nums">{list.length}</span>
                </header>
                <ul className="divide-y divide-slate-800">
                  {shown.map((t) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      today={today}
                      showProject={view !== 'project'}
                      onOpen={() => openEditor(t)}
                      onPatch={(changes) => patchTask(t, changes)}
                    />
                  ))}
                </ul>
                {list.length > GROUP_PREVIEW && (
                  <button
                    type="button"
                    onClick={() => setExpanded((x) => ({ ...x, [group]: !x[group] }))}
                    className="w-full flex items-center justify-center gap-1 py-2 text-sm text-blue-300 hover:bg-slate-900/60 border-t border-slate-800"
                  >
                    <ChevronDown className={cn('h-4 w-4 transition-transform', isOpen && 'rotate-180')} />
                    {isOpen ? 'Mostra meno' : `Mostra tutte (${list.length})`}
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}

      <TaskEditorDialog
        isOpen={editorOpen}
        task={editingTask}
        projects={openProjects}
        defaultProjectId={projectFilter !== 'all' ? projectFilter : quickProject}
        onClose={() => setEditorOpen(false)}
        onSaved={() => load(true)}
        onDelete={deleteTask}
      />
    </div>
  );
}

function TaskRow({
  task: t,
  today,
  showProject,
  onOpen,
  onPatch,
}: {
  task: Task;
  today: string;
  showProject: boolean;
  onOpen: () => void;
  onPatch: (changes: Partial<Task>) => void;
}) {
  const done = t.status === 'completato';
  const st = dueState(t, today);
  const pr = PRIORITY_STYLES[t.priority || 'media'];
  const blockedLabel = t.blockedByClient ? 'In attesa del cliente' : t.isDependencyBlocked ? 'Aspetta un\'altra attività' : null;

  return (
    <li className="flex flex-wrap sm:flex-nowrap items-start gap-x-3 gap-y-2 px-4 py-2.5 hover:bg-slate-900/60">
      <input
        type="checkbox"
        checked={done}
        onChange={() => onPatch({ status: done ? 'da_fare' : 'completato' })}
        aria-label={done ? 'Segna come da fare' : 'Segna come completata'}
        className="mt-1 h-4 w-4 shrink-0 accent-emerald-500 cursor-pointer"
      />

      <button type="button" onClick={onOpen} className="flex-1 min-w-0 break-words text-left">
        <div className={cn('text-sm font-medium leading-snug', done ? 'line-through text-slate-400' : 'text-white')}>{t.title}</div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-xs text-slate-300">
          {showProject && t.projectTitle && (
            <span className="inline-flex items-center gap-1 truncate max-w-[22rem]">
              <FolderKanban className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{t.projectTitle}</span>
            </span>
          )}
          {blockedLabel && !done && (
            <span className="inline-flex items-center gap-1 text-rose-300">
              <Lock className="h-3.5 w-3.5" />
              {blockedLabel}
            </span>
          )}
          {(t.checklistCount || 0) > 0 && (
            <span className="inline-flex items-center gap-1 tabular-nums text-slate-200">
              <CheckSquare className="h-3.5 w-3.5" />
              {t.checklistDoneCount}/{t.checklistCount}
            </span>
          )}
        </div>
      </button>

      <div className="flex w-full flex-wrap items-center gap-2 pl-7 sm:w-auto sm:shrink-0 sm:flex-nowrap sm:pl-0">
        {t.priority && t.priority !== 'media' && !done && (
          <span className={cn('px-1.5 py-0.5 rounded text-xs font-semibold', pr?.className)}>{pr?.label}</span>
        )}

        {t.assignees && t.assignees.length > 0 && (
          <span className="hidden md:flex -space-x-1.5">
            {t.assignees.slice(0, 3).map((a) => (
              <span
                key={a.userId}
                title={a.userName || ''}
                className="h-6 w-6 rounded-full bg-indigo-600 text-white text-[11px] font-semibold flex items-center justify-center ring-2 ring-slate-950"
              >
                {initials(a.userName)}
              </span>
            ))}
          </span>
        )}

        <label
          className={cn(
            'relative flex items-center gap-1 h-7 px-2 rounded-md border text-xs font-medium cursor-pointer',
            st === 'late'
              ? 'bg-rose-600 border-rose-500 text-white'
              : st === 'today'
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
            onChange={(e) => onPatch({ plannedEndDate: e.target.value || null })}
            className="absolute inset-0 opacity-0 cursor-pointer [color-scheme:dark]"
            aria-label="Scadenza"
          />
        </label>

        <div className="relative hidden sm:block">
          <select
            value={t.status}
            onChange={(e) => onPatch({ status: e.target.value })}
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
      </div>
    </li>
  );
}
