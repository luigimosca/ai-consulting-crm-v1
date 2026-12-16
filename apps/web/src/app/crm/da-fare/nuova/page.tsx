'use client';

/**
 * Nuova attività: pagina intera come in HubSpot.
 * Titolo, quando, a chi assegnarla e a quale scheda associarla.
 */

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { addDays, nextMonday, romeToday } from '@/components/crm/LeadPipeline';
import { ContactPicker, type PickedContact } from '@/components/crm/ContactPicker';

interface TeamUser {
  id: string;
  name: string;
  role?: string;
  status?: string;
  limitedAccess?: boolean;
}

export default function NuovaAttivitaPage() {
  const router = useRouter();
  const today = romeToday();
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(addDays(today, 1));
  const [time, setTime] = useState('10:00');
  const [me, setMe] = useState<string>('');
  const [team, setTeam] = useState<TeamUser[]>([]);
  const [assignee, setAssignee] = useState('');
  const [who, setWho] = useState<PickedContact | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    titleRef.current?.focus();
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const id = d?.user?.userId || '';
        setMe(id);
        setAssignee((a) => a || id);
      })
      .catch(() => {});
    fetch('/api/users?status=active')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) =>
        setTeam(
          (d?.users || []).filter(
            (u: TeamUser) => (u.status ?? 'active') === 'active' && !u.limitedAccess && (!u.role || u.role === 'admin' || u.role === 'operator')
          )
        )
      )
      .catch(() => {});
  }, []);

  const chips = [
    { label: 'Oggi', d: today },
    { label: 'Domani', d: addDays(today, 1) },
    { label: 'Lunedì', d: nextMonday(today) },
    { label: 'Tra una settimana', d: addDays(today, 7) },
  ];

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      titleRef.current?.focus();
      setError('Scrivi cosa devi fare');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const due = date ? new Date(`${date}T${time || '00:00'}:00`).toISOString() : null;
      const res = await fetch('/api/activities/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          dueDateTime: due,
          category: who ? 'followup' : 'general',
          leadId: who?.leadId || undefined,
          companyId: !who?.leadId ? who?.companyId || undefined : undefined,
          assignedTo: assignee && assignee !== me ? assignee : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Non sono riuscito a salvarla');
      router.push('/crm/da-fare');
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };

  const others = team.filter((u) => u.id !== me);

  return (
    <form onSubmit={save} className="mx-auto max-w-2xl pb-28">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/crm/da-fare" aria-label="Indietro" className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-xl font-bold text-white">Nuova attività</h1>
      </div>

      <textarea
        ref={titleRef}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        rows={3}
        placeholder="Cosa devi fare? Es. Chiamare Vincenzo per il preventivo"
        aria-label="Cosa devi fare"
        className="w-full resize-none border-0 bg-transparent px-0 text-2xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-0"
      />

      <div className="divide-y divide-slate-800 border-y border-slate-800">
        {/* Quando */}
        <div className="space-y-2 py-4">
          <p className="text-sm text-slate-400">Quando</p>
          <div className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => setDate(c.d)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-sm',
                  date === c.d ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-700 text-slate-200 hover:border-slate-500'
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="date"
              value={date}
              min={today}
              onChange={(e) => setDate(e.target.value)}
              aria-label="Giorno"
              className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white"
            />
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              aria-label="Ora"
              className="w-32 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white"
            />
          </div>
          {time && (
            <button type="button" onClick={() => setTime('')} className="text-xs text-slate-400 underline hover:text-white">
              Senza orario
            </button>
          )}
        </div>

        {/* Assegna a */}
        <label className="block py-4">
          <span className="text-sm text-slate-400">Assegna a</span>
          <select
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-base text-white"
          >
            <option value={me}>Io</option>
            {others.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>

        {/* Associa a */}
        <div className="space-y-2 py-4">
          <span className="text-sm text-slate-400">Associa a</span>
          {who ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5">
              <span className="min-w-0 truncate text-white">
                {who.name}
                {who.company && who.company !== who.name && <span className="text-slate-400"> · {who.company}</span>}
              </span>
              <button type="button" onClick={() => setWho(null)} aria-label="Togli" className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : picking ? (
            <ContactPicker
              autoFocus
              placeholder="Persona o azienda (CRM e Google)…"
              onPick={(c) => {
                setWho(c);
                setPicking(false);
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="w-full rounded-xl border border-dashed border-slate-600 px-3 py-2.5 text-left text-slate-300 hover:border-slate-400 hover:text-white"
            >
              + Scegli la persona o l&apos;azienda
            </button>
          )}
        </div>
      </div>

      {error && <p className="mt-3 rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-2.5 text-sm text-rose-100">{error}</p>}

      <div className="fixed inset-x-0 bottom-14 z-30 border-t border-slate-800 bg-slate-950/95 p-3 backdrop-blur md:static md:mt-5 md:border-0 md:bg-transparent md:p-0">
        <button
          type="submit"
          disabled={saving}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-base font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Salva attività
        </button>
      </div>
    </form>
  );
}
