'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Trash2, X, ArrowRight } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { TASK_STATUS_OPTIONS } from '@/components/crm/ProjectTasksPanel';

type ChecklistItem = { id: string; text: string; completed: boolean };

export interface EditableTask {
  id: string;
  projectId: string;
  projectTitle?: string | null;
  title: string;
  description?: string | null;
  status: string;
  priority?: string | null;
  plannedStartDate?: string | null;
  plannedEndDate?: string | null;
  assignees?: Array<{ userId: string; userName?: string | null }>;
  checklist?: ChecklistItem[];
}

const inputClass =
  'w-full h-10 rounded-lg bg-slate-950 border border-slate-700 px-3 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500 [color-scheme:dark]';
const labelClass = 'block text-sm font-medium text-slate-200 mb-1';

/** Create or edit one task. Assignees come from the chosen project's team, so saving never fails on them. */
export function TaskEditorDialog({
  isOpen,
  task,
  projects,
  defaultProjectId,
  onClose,
  onSaved,
  onDelete,
}: {
  isOpen: boolean;
  task: EditableTask | null;
  projects: Array<{ id: string; title: string }>;
  defaultProjectId?: string;
  onClose: () => void;
  onSaved: () => void;
  onDelete?: (taskId: string) => void;
}) {
  const [form, setForm] = useState({
    projectId: '',
    title: '',
    description: '',
    status: 'da_fare',
    priority: 'media',
    plannedStartDate: '',
    plannedEndDate: '',
    assignedUserIds: [] as string[],
  });
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [newItem, setNewItem] = useState('');
  const [team, setTeam] = useState<Array<{ id: string; name: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setNewItem('');
    setForm({
      projectId: task?.projectId || defaultProjectId || projects[0]?.id || '',
      title: task?.title || '',
      description: task?.description || '',
      status: task?.status || 'da_fare',
      priority: task?.priority || 'media',
      plannedStartDate: task?.plannedStartDate?.slice(0, 10) || '',
      plannedEndDate: task?.plannedEndDate?.slice(0, 10) || '',
      assignedUserIds: task?.assignees?.map((a) => a.userId) || [],
    });
    setChecklist(task?.checklist || []);
    // The list API only sends checklist counts: load the full task to edit its checklist.
    if (task?.id && !task.checklist) {
      fetch(`/api/tasks/${task.id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const items = d?.task?.checklist;
          if (Array.isArray(items)) setChecklist(items);
        })
        .catch(() => {});
    }
  }, [isOpen, task]);

  useEffect(() => {
    if (!isOpen || !form.projectId) return;
    setTeam(null);
    fetch(`/api/users?projectId=${encodeURIComponent(form.projectId)}`)
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d) => setTeam((d.users || []).map((u: any) => ({ id: u.id || u.userId, name: u.name || u.userName || u.email }))))
      .catch(() => setTeam([]));
  }, [isOpen, form.projectId]);

  const toggleAssignee = (id: string) =>
    setForm((f) => ({
      ...f,
      assignedUserIds: f.assignedUserIds.includes(id) ? f.assignedUserIds.filter((x) => x !== id) : [...f.assignedUserIds, id],
    }));

  const addChecklistItem = () => {
    const text = newItem.trim();
    if (!text) return;
    setChecklist((c) => [...c, { id: `c_${Date.now()}`, text, completed: false }]);
    setNewItem('');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    setError(null);
    const teamIds = new Set((team || []).map((t) => t.id));
    const body = {
      title: form.title.trim(),
      description: form.description,
      status: form.status,
      priority: form.priority,
      plannedStartDate: form.plannedStartDate || null,
      plannedEndDate: form.plannedEndDate || null,
      // Keep only people in this project's team (the API rejects the others).
      assignedUserIds: form.assignedUserIds.filter((id) => teamIds.has(id)),
      checklist,
    };
    try {
      const res = task
        ? await fetch(`/api/tasks/${task.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          })
        : await fetch('/api/tasks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...body, projectId: form.projectId }),
          });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Salvataggio non riuscito');
      }
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Salvataggio non riuscito');
    } finally {
      setSaving(false);
    }
  };

  const doneCount = checklist.filter((c) => c.completed).length;

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={task ? 'Modifica attività' : 'Nuova attività'} size="lg">
      <form onSubmit={save} className="space-y-4">
        {error && (
          <div role="alert" className="px-3 py-2 rounded-lg bg-rose-950/70 border border-rose-700 text-sm text-rose-100">
            {error}
          </div>
        )}

        {task ? (
          <div className="flex items-center justify-between gap-2 text-sm text-slate-300">
            <span className="truncate">
              Progetto: <span className="text-white font-medium">{task.projectTitle || '—'}</span>
            </span>
            <Link href={`/crm/projects/${task.projectId}`} className="inline-flex items-center gap-1 text-blue-300 hover:underline shrink-0">
              Apri progetto <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <div>
            <label className={labelClass}>Progetto *</label>
            <select
              required
              value={form.projectId}
              onChange={(e) => setForm({ ...form, projectId: e.target.value, assignedUserIds: [] })}
              className={inputClass}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className={labelClass}>Titolo *</label>
          <input
            required
            autoFocus={!task}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Cosa c'è da fare?"
            className={inputClass}
          />
        </div>

        <div>
          <label className={labelClass}>Note</label>
          <textarea
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Dettagli, link, a chi chiedere…"
            className="w-full rounded-lg bg-slate-950 border border-slate-700 p-3 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Stato</label>
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputClass}>
              {TASK_STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Priorità</label>
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputClass}>
              <option value="bassa">Bassa</option>
              <option value="media">Media</option>
              <option value="alta">Alta</option>
              <option value="urgente">Urgente</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>Inizio</label>
            <input
              type="date"
              value={form.plannedStartDate}
              onChange={(e) => setForm({ ...form, plannedStartDate: e.target.value })}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Scadenza</label>
            <input
              type="date"
              value={form.plannedEndDate}
              onChange={(e) => setForm({ ...form, plannedEndDate: e.target.value })}
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label className={labelClass}>Assegnata a</label>
          {team === null ? (
            <p className="text-sm text-slate-300">Caricamento…</p>
          ) : team.length === 0 ? (
            <p className="text-sm text-slate-300">Nessuna persona nel team di questo progetto.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {team.map((u) => {
                const on = form.assignedUserIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleAssignee(u.id)}
                    aria-pressed={on}
                    className={cn(
                      'px-3 py-1.5 rounded-full border text-sm transition-colors',
                      on ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                    )}
                  >
                    {u.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <label className={labelClass}>
            Checklist {checklist.length > 0 && <span className="text-slate-300 font-normal">({doneCount}/{checklist.length})</span>}
          </label>
          <ul className="space-y-1.5 mb-2">
            {checklist.map((item) => (
              <li key={item.id} className="flex items-center gap-2">
                <label className="flex flex-1 items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={item.completed}
                  onChange={() =>
                    setChecklist((c) => c.map((x) => (x.id === item.id ? { ...x, completed: !x.completed } : x)))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
                <span className={cn('flex-1 text-sm', item.completed ? 'line-through text-slate-400' : 'text-slate-100')}>{item.text}</span>
                </label>
                <button
                  type="button"
                  onClick={() => setChecklist((c) => c.filter((x) => x.id !== item.id))}
                  className="p-1 text-slate-400 hover:text-rose-300"
                  aria-label="Rimuovi voce"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <input
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addChecklistItem();
                }
              }}
              placeholder="Aggiungi una voce e premi Invio"
              className={inputClass}
            />
            <button
              type="button"
              onClick={addChecklistItem}
              className="h-10 px-3 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800"
              aria-label="Aggiungi voce"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800">
          {task && onDelete ? (
            <button
              type="button"
              onClick={() => onDelete(task.id)}
              className="inline-flex items-center gap-1.5 px-3 h-10 rounded-lg text-sm text-rose-300 hover:bg-rose-500/10"
            >
              <Trash2 className="h-4 w-4" />
              Elimina
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 h-10 rounded-lg text-sm text-slate-200 hover:bg-slate-800">
              Annulla
            </button>
            <button
              type="submit"
              disabled={saving || !form.title.trim() || !form.projectId}
              className="px-4 h-10 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-semibold text-white"
            >
              {saving ? 'Salvo…' : task ? 'Salva' : 'Crea attività'}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
