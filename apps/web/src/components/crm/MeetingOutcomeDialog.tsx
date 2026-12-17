'use client';

/**
 * "Com'è andata la riunione?": a fine appuntamento si scrive l'esito (resta nello storico
 * della scheda) e si creano al volo i task dei prossimi passi, già collegati alla scheda.
 */

import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { romeToday, addDays, nextMonday } from '@/components/crm/LeadPipeline';
import { ProjectRelates } from '@/components/crm/ProjectRelates';

export type MeetingForOutcome = {
  id: string;
  title: string;
  leadId?: string | null;
  companyId?: string | null;
  outcomeNotes?: string | null;
  projectId?: string | null;
};

type Step = { title: string; date: string };

export function MeetingOutcomeDialog({
  meeting,
  onClose,
  onSaved,
}: {
  meeting: MeetingForOutcome;
  onClose: () => void;
  onSaved: (outcomeNotes: string) => void;
}) {
  const today = romeToday();
  const [notes, setNotes] = useState(meeting.outcomeNotes || '');
  const [steps, setSteps] = useState<Step[]>([{ title: '', date: addDays(today, 1) }]);
  const [projectId, setProjectId] = useState<string | null>(meeting.projectId ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linked = !!(meeting.leadId || meeting.companyId);

  const quick = [
    { label: 'Domani', value: addDays(today, 1) },
    { label: 'Tra 3 giorni', value: addDays(today, 3) },
    { label: 'Lunedì', value: nextMonday(today) },
    { label: 'Tra 1 settimana', value: addDays(today, 7) },
  ];

  const setStep = (i: number, patch: Partial<Step>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const outcome = notes.trim();
      const res = await fetch(`/api/activities/appointments/${meeting.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'completed', outcomeNotes: outcome || null, ...(projectId ? { projectId } : {}) }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Non sono riuscito a salvare la riunione');

      const todo = steps.filter((s) => s.title.trim());
      for (const s of todo) {
        const r = await fetch('/api/activities/reminders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: s.title.trim(),
            dueDateTime: s.date ? new Date(`${s.date}T09:00:00`).toISOString() : null,
            category: linked ? 'followup' : 'general',
            leadId: meeting.leadId || undefined,
            companyId: !meeting.leadId ? meeting.companyId || undefined : undefined,
            projectId: projectId || undefined,
          }),
        });
        if (!r.ok) throw new Error(`Riunione salvata, ma il task "${s.title.trim()}" non è stato creato`);
      }
      onSaved(outcome);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Salvataggio non riuscito');
      setSaving(false);
    }
  };

  return (
    <Dialog isOpen onClose={onClose} title="Com'è andata la riunione?">
      <form onSubmit={save} className="space-y-4 pt-1">
        <p className="text-sm text-slate-400">{meeting.title}</p>

        {error && (
          <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
            {error}
          </div>
        )}

        <ProjectRelates leadId={meeting.leadId} companyId={meeting.companyId} value={projectId} onChange={setProjectId} />

        <div>
          <label htmlFor="meeting-outcome" className="mb-1.5 block text-sm font-medium text-slate-200">
            Esito
          </label>
          <textarea
            id="meeting-outcome"
            rows={4}
            autoFocus
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Cosa vi siete detti, cosa hanno chiesto, cosa avete deciso"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
          />
        </div>

        <fieldset className="space-y-3">
          <legend className="mb-1.5 text-sm font-medium text-slate-200">
            Prossimi passi <span className="font-normal text-slate-500">(diventano task)</span>
          </legend>
          {steps.map((s, i) => (
            <div key={i} className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={s.title}
                  onChange={(e) => setStep(i, { title: e.target.value })}
                  placeholder={i === 0 ? 'Es. Inviare la presentazione' : 'Es. Inviare il portfolio'}
                  aria-label={`Passo ${i + 1}`}
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-500"
                />
                {steps.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSteps((x) => x.filter((_, j) => j !== i))}
                    aria-label="Togli questo passo"
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {quick.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => setStep(i, { date: q.value })}
                    className={cn(
                      'rounded-full border px-2.5 py-0.5 text-xs',
                      s.date === q.value ? 'border-blue-400 bg-blue-500/25 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    )}
                  >
                    {q.label}
                  </button>
                ))}
                <input
                  type="date"
                  value={s.date}
                  onChange={(e) => setStep(i, { date: e.target.value })}
                  aria-label="Data"
                  className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-slate-200"
                />
              </div>
            </div>
          ))}
          {steps.length < 6 && (
            <button
              type="button"
              onClick={() => setSteps((x) => [...x, { title: '', date: addDays(today, 1) }])}
              className="inline-flex items-center gap-1 text-sm font-medium text-blue-300 hover:text-blue-200"
            >
              <Plus className="h-4 w-4" /> Aggiungi un passo
            </button>
          )}
          {!linked && (
            <p className="text-xs text-amber-300/80">
              La riunione non è collegata a nessuna scheda: i task finiranno solo nella lista Task.
            </p>
          )}
        </fieldset>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">
            Annulla
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {saving ? 'Salvataggio…' : 'Salva e completa'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
