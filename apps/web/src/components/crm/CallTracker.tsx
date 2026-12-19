'use client';

/**
 * Registrazione delle chiamate dal CRM (anche da smartphone).
 *
 * Il browser non può leggere il registro chiamate del telefono, quindi:
 * 1. il pulsante "Chiama" (CallLink) annota prospect, numero e ora di inizio, poi apre il telefono;
 * 2. quando si torna al CRM, CallLogHost apre il riepilogo già compilato (durata stimata
 *    dal tempo passato fuori) per scegliere l'esito con un tocco e fissare il prossimo passo.
 * Se il telefono non si apre (es. computer senza telefonia), il riepilogo compare subito
 * con un cronometro: si salva a fine chiamata.
 * Le chiamate ricevute si registrano a mano con logIncomingCall (pulsante "Chiamata ricevuta").
 * Con il telefono Android collegato (lib/phone-sync.ts) le chiamate arrivano da sole:
 * completePhoneCall apre lo stesso riepilogo per indicarne l'esito.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Phone, PhoneIncoming, PhoneOff, Timer } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { ProjectRelates } from '@/components/crm/ProjectRelates';
import { romeToday, addDays, nextMonday } from '@/components/crm/LeadPipeline';

const STORAGE_KEY = 'crm.pendingCall';
const MAX_AGE_MS = 4 * 60 * 60 * 1000; // dopo 4 ore il promemoria non ha più senso
const LEFT_PAGE_GRACE_MS = 2500; // tempo per capire se il telefono si è aperto

export const CALL_LOGGED_EVENT = 'crm:call-logged';
const INCOMING_CALL_EVENT = 'crm:incoming-call';
const COMPLETE_CALL_EVENT = 'crm:complete-phone-call';

export type PendingCall = {
  leadId?: string | null;
  companyId?: string | null;
  name: string;
  phone: string;
  startedAt: number;
  leftAt?: number | null;
  direction?: 'outbound' | 'inbound';
  /** false: il telefono non ha detto chi ha chiamato, lo si chiede */
  directionKnown?: boolean;
  /** Chiamata già arrivata dal telefono: si indica solo l'esito */
  fromPhone?: boolean;
};

/** Esiti che hanno senso per una chiamata ricevuta (si è sempre risposto). */
const INBOUND_OUTCOMES = ['talked', 'answered_interested', 'callback_requested', 'answered_not_interested', 'wrong_number'];

export const CALL_OUTCOMES: Array<{ value: string; label: string; tone: string }> = [
  { value: 'talked', label: 'Ci siamo sentiti', tone: 'blue' },
  { value: 'answered_interested', label: 'Interessato', tone: 'emerald' },
  { value: 'callback_requested', label: 'Da richiamare', tone: 'blue' },
  { value: 'answered_not_interested', label: 'Non interessato', tone: 'rose' },
  { value: 'no_answer', label: 'Non risponde', tone: 'slate' },
  { value: 'busy', label: 'Occupato', tone: 'slate' },
  { value: 'voicemail', label: 'Segreteria', tone: 'slate' },
  { value: 'wrong_number', label: 'Numero errato', tone: 'rose' },
];

export const callOutcomeLabel = (v: string, direction?: string) => {
  if (v === 'pending') return 'Esito da indicare';
  if (v === 'no_answer' && direction === 'inbound') return 'Persa';
  return CALL_OUTCOMES.find((o) => o.value === v)?.label || v;
};

const SUGGESTED_STEP: Record<string, { action: string; days: number | null }> = {
  answered_interested: { action: 'Inviare preventivo', days: 3 },
  callback_requested: { action: 'Richiamare', days: 1 },
  no_answer: { action: 'Richiamare', days: 1 },
  busy: { action: 'Richiamare', days: 1 },
  voicemail: { action: 'Richiamare', days: 2 },
  answered_not_interested: { action: '', days: null },
  wrong_number: { action: '', days: null },
  talked: { action: '', days: null },
};

function readPending(): PendingCall | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingCall;
    if (!p?.startedAt || Date.now() - p.startedAt > MAX_AGE_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return p;
  } catch {
    return null;
  }
}

function writePending(p: PendingCall | null) {
  try {
    if (p) localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

/** Da chiamare al tocco su "Chiama": non blocca l'apertura del telefono. */
export function startCall(call: Omit<PendingCall, 'startedAt' | 'leftAt'>) {
  writePending({ ...call, phone: call.phone.replace(/\s+/g, ''), startedAt: Date.now(), leftAt: null });
  window.dispatchEvent(new Event('crm:call-started'));
}

/** Apre il riepilogo per registrare una chiamata ricevuta. */
export function logIncomingCall(call: { leadId?: string | null; companyId?: string | null; name: string; phone: string }) {
  window.dispatchEvent(new CustomEvent(INCOMING_CALL_EVENT, { detail: call }));
}

/** Apre il riepilogo per dare l'esito a una chiamata arrivata in automatico dal telefono. */
export function completePhoneCall(call: {
  leadId?: string | null;
  companyId?: string | null;
  name: string;
  phone: string | null;
  direction: 'outbound' | 'inbound';
  directionKnown?: boolean;
  calledAt: string;
  durationSeconds: number;
}) {
  window.dispatchEvent(new CustomEvent(COMPLETE_CALL_EVENT, { detail: call }));
}

/** Link "Chiama" che apre il telefono e poi chiede com'è andata. */
export function CallLink({
  phone,
  leadId,
  companyId,
  name,
  className,
  children,
  stopPropagation,
}: {
  phone: string;
  leadId?: string | null;
  companyId?: string | null;
  name: string;
  className?: string;
  children: React.ReactNode;
  stopPropagation?: boolean;
}) {
  const clean = phone.replace(/\s+/g, '');
  return (
    <a
      href={`tel:${clean}`}
      className={className}
      onClick={(e) => {
        if (stopPropagation) e.stopPropagation();
        startCall({ leadId, companyId, name, phone: clean });
      }}
    >
      {children}
    </a>
  );
}

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Montato una volta nel layout del CRM: apre il riepilogo al ritorno dalla chiamata. */
export function CallLogHost() {
  const [call, setCall] = useState<PendingCall | null>(null);
  const [live, setLive] = useState(false); // true = cronometro in corso (telefono non aperto)
  const [now, setNow] = useState(Date.now());
  const [frozenSeconds, setFrozenSeconds] = useState<number | null>(null);
  const graceTimer = useRef<number | null>(null);

  const open = useCallback((p: PendingCall, asLive: boolean) => {
    setCall(p);
    setLive(asLive);
    setFrozenSeconds(asLive ? null : Math.max(0, Math.round((Date.now() - (p.leftAt || p.startedAt)) / 1000)));
  }, []);

  // Ritorno al CRM dopo la chiamata (o riapertura della pagina, se il telefono l'aveva chiusa)
  const checkReturn = useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    const p = readPending();
    if (!p || !p.leftAt) return;
    if (graceTimer.current) window.clearTimeout(graceTimer.current);
    open(p, false);
  }, [open]);

  useEffect(() => {
    // Pagina ricaricata dopo la chiamata
    const p = readPending();
    if (p) open(p, !p.leftAt);

    const onHide = () => {
      if (document.visibilityState === 'hidden' || !document.hasFocus()) {
        const cur = readPending();
        if (cur && !cur.leftAt) writePending({ ...cur, leftAt: Date.now() });
      }
    };
    const onStarted = () => {
      if (graceTimer.current) window.clearTimeout(graceTimer.current);
      // Se entro pochi secondi la pagina non è stata lasciata, il telefono non si è aperto:
      // apriamo subito il riepilogo con il cronometro.
      graceTimer.current = window.setTimeout(() => {
        const cur = readPending();
        if (cur && !cur.leftAt && document.visibilityState === 'visible') open(cur, true);
      }, LEFT_PAGE_GRACE_MS);
    };

    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('blur', onHide);
    document.addEventListener('visibilitychange', checkReturn);
    window.addEventListener('focus', checkReturn);
    window.addEventListener('pageshow', checkReturn);
    window.addEventListener('crm:call-started', onStarted);
    const onIncoming = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      setCall({ ...d, phone: String(d.phone || '').replace(/\s+/g, ''), startedAt: Date.now(), leftAt: null, direction: 'inbound' });
      setLive(false);
      setFrozenSeconds(0);
    };
    window.addEventListener(INCOMING_CALL_EVENT, onIncoming);
    const onComplete = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      setCall({
        leadId: d.leadId,
        companyId: d.companyId,
        name: d.name,
        phone: String(d.phone || '').replace(/\s+/g, ''),
        startedAt: new Date(d.calledAt).getTime(),
        leftAt: null,
        direction: d.direction,
        directionKnown: d.directionKnown,
        fromPhone: true,
      });
      setLive(false);
      setFrozenSeconds(Number(d.durationSeconds) || 0);
    };
    window.addEventListener(COMPLETE_CALL_EVENT, onComplete);
    return () => {
      window.removeEventListener(INCOMING_CALL_EVENT, onIncoming);
      window.removeEventListener(COMPLETE_CALL_EVENT, onComplete);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('blur', onHide);
      document.removeEventListener('visibilitychange', checkReturn);
      window.removeEventListener('focus', checkReturn);
      window.removeEventListener('pageshow', checkReturn);
      window.removeEventListener('crm:call-started', onStarted);
      if (graceTimer.current) window.clearTimeout(graceTimer.current);
    };
  }, [checkReturn, open]);

  // Cronometro
  useEffect(() => {
    if (!call || !live) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [call, live]);

  const close = () => {
    // Una chiamata ricevuta non tocca l'eventuale chiamata in uscita in sospeso
    if (call?.direction !== 'inbound' && !call?.fromPhone) writePending(null);
    setCall(null);
    setLive(false);
  };

  if (!call) return null;
  const seconds = live ? Math.max(0, Math.round((now - call.startedAt) / 1000)) : frozenSeconds ?? 0;
  return <CallSummaryDialog call={call} live={live} seconds={seconds} onClose={close} />;
}

function CallSummaryDialog({
  call,
  live,
  seconds,
  onClose,
}: {
  call: PendingCall;
  live: boolean;
  seconds: number;
  onClose: () => void;
}) {
  const today = romeToday();
  // Chi ha chiamato si può correggere qui: il telefono non sempre lo dice
  const [direction, setDirection] = useState<'inbound' | 'outbound' | null>(
    call.directionKnown === false && !live ? null : call.direction === 'inbound' ? 'inbound' : 'outbound'
  );
  const inbound = direction === 'inbound';
  const outcomes = inbound ? CALL_OUTCOMES.filter((o) => INBOUND_OUTCOMES.includes(o.value)) : CALL_OUTCOMES;
  const [outcome, setOutcome] = useState('');
  const [minutes, setMinutes] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [action, setAction] = useState('');
  const [date, setDate] = useState<string>('');
  const [time, setTime] = useState<string>('');
  const [markLost, setMarkLost] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chooseOutcome = (v: string) => {
    setOutcome(v);
    const s = SUGGESTED_STEP[v];
    if (s) {
      setAction(s.action);
      setDate(s.days === null ? '' : addDays(today, s.days));
    }
    setMarkLost(v === 'answered_not_interested' || v === 'wrong_number');
  };

  const quick = [
    { label: 'Nessuno', value: '' },
    { label: 'Oggi', value: today },
    { label: 'Domani', value: addDays(today, 1) },
    { label: 'Tra 3 giorni', value: addDays(today, 3) },
    { label: 'Lunedì', value: nextMonday(today) },
    { label: 'Tra 2 settimane', value: addDays(today, 14) },
  ];

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!direction) {
      setError('Indica chi ha chiamato: "Ho chiamato io" o "Mi ha chiamato".');
      return;
    }
    if (!outcome) {
      setError("Scegli com'è andata.");
      return;
    }
    if (date && !action.trim()) {
      setError('Scrivi cosa fare nel prossimo passo.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const typed = Number(minutes.replace(',', '.'));
      if (minutes.trim() !== '' && !Number.isFinite(typed)) {
        setSaving(false);
        setError('Scrivi la durata in minuti, ad esempio 5.');
        return;
      }
      const durationSeconds = minutes.trim() !== '' ? Math.max(0, Math.round(typed * 60)) : seconds;
      const res = await fetch('/api/activities/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: call.leadId || undefined,
          companyId: call.companyId || undefined,
          direction: inbound ? 'inbound' : 'outbound',
          phoneNumber: call.phone,
          callOutcome: outcome,
          durationSeconds,
          notes: notes.trim() || undefined,
          calledAt: new Date(call.startedAt).toISOString(),
          projectId: projectId || undefined,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Registrazione non riuscita');

      if (call.leadId) {
        const patch: Record<string, unknown> = markLost
          ? { status: 'perso', lostReason: outcome === 'wrong_number' ? 'Numero errato' : 'Non interessato' }
          : { nextAction: date ? action.trim() : null, nextActionDate: date || null };
        const r2 = await fetch(`/api/leads/${call.leadId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        if (!r2.ok) throw new Error('Chiamata salvata, ma il prossimo passo non è stato aggiornato');
      }

      // Con l'ora il prossimo passo diventa anche una richiamata in Calendario
      if (date && time && !markLost && (call.leadId || call.companyId)) {
        const r3 = await fetch('/api/activities/callbacks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reason: action.trim() || 'Richiamare',
            priority: 'medium',
            scheduledAt: new Date(`${date}T${time}:00`).toISOString(),
            leadId: call.leadId || undefined,
            companyId: !call.leadId ? call.companyId || undefined : undefined,
            projectId: projectId || undefined,
          }),
        });
        if (!r3.ok) throw new Error("Chiamata salvata, ma la richiamata all'ora scelta non è stata creata");
      }

      window.dispatchEvent(
        new CustomEvent(CALL_LOGGED_EVENT, {
          detail: { leadId: call.leadId, companyId: call.companyId, name: call.name, direction: inbound ? 'inbound' : 'outbound' },
        })
      );
      onClose();
    } catch (err: any) {
      setError(err.message || 'Registrazione non riuscita');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog isOpen onClose={onClose} title={`Com'è andata con ${call.name}?`}>
      <form onSubmit={save} className="space-y-4 pt-1">
        {!live && (
          <div>
          {!direction && <p className="mb-1.5 text-sm font-medium text-amber-200">Chi ha chiamato? Il telefono non l&apos;ha detto.</p>}
          <div role="radiogroup" aria-label="Chi ha chiamato" className={cn('grid grid-cols-2 gap-1 rounded-xl bg-slate-950 p-1 text-sm', !direction && 'ring-1 ring-amber-400/60')}>
            {(
              [
                { key: 'outbound', label: 'Ho chiamato io' },
                { key: 'inbound', label: 'Mi ha chiamato' },
              ] as const
            ).map((d) => (
              <button
                key={d.key}
                type="button"
                role="radio"
                aria-checked={direction === d.key}
                onClick={() => {
                  setDirection(d.key);
                  if (d.key === 'inbound' && outcome && !INBOUND_OUTCOMES.includes(outcome)) setOutcome('');
                }}
                className={
                  direction === d.key
                    ? 'rounded-lg bg-slate-700 py-1.5 font-semibold text-white'
                    : 'rounded-lg py-1.5 text-slate-400 hover:text-white'
                }
              >
                {d.label}
              </button>
            ))}
          </div>
          </div>
        )}
        {!live ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
              {inbound ? <PhoneIncoming className="h-4 w-4 text-emerald-400" /> : <Phone className="h-4 w-4 text-emerald-400" />}
              {call.phone && <span className="font-mono">{call.phone}</span>}
              {call.phone && <span className="text-slate-500">·</span>}
              <span>
                {call.fromPhone
                  ? new Date(call.startedAt).toLocaleString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                  : 'adesso'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <label htmlFor="call-minutes" className="text-slate-200">
                Durata
              </label>
              <input
                id="call-minutes"
                type="text"
                inputMode="decimal"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                placeholder={call.fromPhone && seconds ? String(Math.max(1, Math.round(seconds / 60))) : 'es. 5'}
                className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-100 placeholder:text-slate-500"
              />
              <span className="text-slate-400">minuti (facoltativo)</span>
            </div>
          </div>
        ) : (
        <div className="flex items-center gap-2 text-sm text-slate-300">
          <Phone className="h-4 w-4 text-emerald-400" />
          <span className="font-mono">{call.phone}</span>
          <span className="text-slate-500">·</span>
          <Timer className="h-4 w-4 text-slate-400" />
          {live ? (
            <span>
              In corso <span className="font-mono text-slate-100">{formatDuration(seconds)}</span>
            </span>
          ) : (
            <span>
              Durata circa <span className="font-mono text-slate-100">{formatDuration(seconds)}</span>
            </span>
          )}
        </div>
        )}

        {error && (
          <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
            {error}
          </div>
        )}

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-200">Esito</legend>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {outcomes.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={outcome === o.value}
                onClick={() => chooseOutcome(o.value)}
                className={cn(
                  'rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors',
                  outcome === o.value
                    ? o.tone === 'emerald'
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                      : o.tone === 'rose'
                        ? 'border-rose-500 bg-rose-500/15 text-rose-200'
                        : o.tone === 'blue'
                          ? 'border-blue-500 bg-blue-500/15 text-blue-200'
                          : 'border-slate-400 bg-slate-700/40 text-slate-100'
                    : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </fieldset>

        <ProjectRelates leadId={call.leadId} companyId={call.companyId} name={call.name} value={projectId} onChange={setProjectId} />

        <div className="space-y-1.5">
          <label htmlFor="call-notes" className="block text-sm font-medium text-slate-200">
            Note <span className="font-normal text-slate-500">(facoltative)</span>
          </label>
          <textarea
            id="call-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Cosa vi siete detti"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {call.leadId && (markLost ? (
          <label className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200">
            <input type="checkbox" checked={markLost} onChange={(e) => setMarkLost(e.target.checked)} className="h-4 w-4" />
            Sposta il prospect in &quot;Perso&quot;
          </label>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between">
              <label htmlFor="call-next" className="block text-sm font-medium text-slate-200">
                Prossimo passo
              </label>
              {(outcome === 'answered_not_interested' || outcome === 'wrong_number') && (
                <button type="button" onClick={() => setMarkLost(true)} className="text-xs text-rose-300 hover:underline">
                  Segna come perso
                </button>
              )}
            </div>
            <input
              id="call-next"
              value={action}
              onChange={(e) => setAction(e.target.value)}
              placeholder="Es. Richiamare"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {quick.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  aria-pressed={date === q.value}
                  onClick={() => setDate(q.value)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs',
                    date === q.value ? 'border-blue-500 bg-blue-500/15 text-blue-200' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  )}
                >
                  {q.label}
                </button>
              ))}
              <input
                type="date"
                aria-label="Data del prossimo passo"
                value={date}
                min={today}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-xs text-slate-200"
              />
            </div>
            {date && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-300">
                <span>Ora</span>
                {['09:00', '12:00', '15:00', '17:00'].map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={time === h}
                    onClick={() => setTime(time === h ? '' : h)}
                    className={cn(
                      'rounded-full border px-2.5 py-1',
                      time === h ? 'border-blue-500 bg-blue-500/15 text-blue-200' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    )}
                  >
                    {h}
                  </button>
                ))}
                <input
                  type="time"
                  aria-label="Ora del prossimo passo"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-xs text-slate-200"
                />
                {time && <span className="w-full text-slate-400">Comparirà nel Calendario come richiamata alle {time}.</span>}
              </div>
            )}
          </div>
        ))}

        {live && (
        <details className="text-sm text-slate-400">
          <summary className="cursor-pointer select-none">Correggi la durata</summary>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="text"
              inputMode="decimal"
              aria-label="Durata in minuti"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              placeholder={String(Math.round(seconds / 6) / 10)}
              className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-100"
            />
            <span>minuti</span>
          </div>
        </details>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
          >
            {call.fromPhone ? (
              'Più tardi'
            ) : (
              <>
                <PhoneOff className="h-4 w-4" /> {inbound ? 'Annulla' : 'Non registrare'}
              </>
            )}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
          >
            {saving ? 'Salvataggio…' : live ? 'Chiamata finita, salva' : inbound ? 'Registra chiamata' : 'Salva chiamata'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
