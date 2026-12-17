'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, Phone, Mail, FileText, AlertTriangle, ChevronDown } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { formatCentsToCurrency } from '@/lib/money';
import { CallLink } from '@/components/crm/CallTracker';

/* ------------------------------------------------------------------ */
/* Fasi della pipeline                                                 */
/* ------------------------------------------------------------------ */

export type PipelineStageKey = 'nuovo' | 'in_contatto' | 'qualificato' | 'proposta' | 'convertito' | 'perso';

export const PIPELINE_STAGES: Array<{ key: PipelineStageKey; label: string; hint: string; head: string; open: boolean }> = [
  { key: 'nuovo', label: 'Nuovo', hint: 'Da contattare', head: 'border-slate-500 text-slate-100', open: true },
  { key: 'in_contatto', label: 'Contattato', hint: 'Primo contatto fatto', head: 'border-sky-500 text-sky-100', open: true },
  { key: 'qualificato', label: 'Qualificato', hint: 'Interessato, esigenza chiara', head: 'border-indigo-500 text-indigo-100', open: true },
  { key: 'proposta', label: 'Preventivo inviato', hint: 'In attesa di risposta', head: 'border-amber-500 text-amber-100', open: true },
  { key: 'convertito', label: 'Vinto', hint: 'Diventato cliente', head: 'border-emerald-500 text-emerald-100', open: false },
  { key: 'perso', label: 'Perso', hint: 'Trattativa chiusa', head: 'border-rose-500 text-rose-100', open: false },
];

/** "arricchito" è un dato tecnico (dati raccolti), non una fase: sta in "Nuovo". */
export function stageOf(status: string): PipelineStageKey {
  if (status === 'arricchito') return 'nuovo';
  return (PIPELINE_STAGES.some((s) => s.key === status) ? status : 'nuovo') as PipelineStageKey;
}

export const isOpenStage = (status: string) => !['convertito', 'perso'].includes(status);

export const LOST_REASONS = ['Prezzo troppo alto', 'Ha scelto un concorrente', 'Nessuna risposta', 'Non è il momento', 'Non interessato', 'Non in target'];

/* ------------------------------------------------------------------ */
/* Date                                                               */
/* ------------------------------------------------------------------ */

export function romeToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function nextMonday(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const add = ((8 - d.getUTCDay()) % 7) || 7;
  return addDays(day, add);
}

export type NextStepState = 'none' | 'overdue' | 'today' | 'soon' | 'later';

export function nextStepState(date: string | null | undefined, today: string): NextStepState {
  if (!date) return 'none';
  if (date < today) return 'overdue';
  if (date === today) return 'today';
  if (date <= addDays(today, 3)) return 'soon';
  return 'later';
}

export function formatDayShort(day: string, today: string): string {
  if (day === today) return 'Oggi';
  if (day === addDays(today, 1)) return 'Domani';
  if (day === addDays(today, -1)) return 'Ieri';
  return new Date(`${day}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

export function daysSince(iso: string | null | undefined, today: string): number | null {
  if (!iso) return null;
  const a = new Date(`${iso.slice(0, 10)}T12:00:00Z`).getTime();
  const b = new Date(`${today}T12:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

export const STALE_DAYS = 14;

export interface PipelineLead {
  id: string;
  companyName: string;
  status: string;
  sector: string;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  contactName?: string | null;
  contactRole?: string | null;
  nextAction?: string | null;
  nextActionDate?: string | null;
  estimatedValue?: number | null;
  ownerId?: string | null;
  ownerName?: string | null;
  lostReason?: string | null;
  lastContactAt?: string | null;
  updatedAt: string;
  createdAt: string;
  quotesCount?: number;
  openQuotesValue?: number;
  leadType?: 'prospect' | 'partner' | 'professionista';
  referredByLeadId?: string | null;
  referredByName?: string | null;
  referredByContact?: string | null;
  referralsCount?: number;
  referralsWon?: number;
  referralsValue?: number;
}

/** Ultima volta che il lead si è mosso: contatto registrato o modifica. */
export const lastTouch = (l: PipelineLead) => (l.lastContactAt && l.lastContactAt > l.updatedAt ? l.lastContactAt : l.updatedAt);

export const isStale = (l: PipelineLead, today: string) =>
  isOpenStage(l.status) && !l.nextActionDate && (daysSince(lastTouch(l), today) ?? 0) >= STALE_DAYS;

/** Valore della trattativa: il valore stimato, altrimenti i preventivi aperti. */
export const dealValue = (l: PipelineLead) => l.estimatedValue ?? (l.openQuotesValue || 0);

const initials = (name?: string | null) =>
  (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

/* ------------------------------------------------------------------ */
/* Dialogo: prossimo passo                                              */
/* ------------------------------------------------------------------ */

export function LeadNextStepDialog({
  lead,
  onClose,
  onSave,
}: {
  lead: PipelineLead | null;
  onClose: () => void;
  onSave: (patch: { nextAction: string | null; nextActionDate: string | null; markContacted?: boolean }) => Promise<void>;
}) {
  const today = romeToday();
  const [action, setAction] = useState('');
  const [date, setDate] = useState('');
  const [contacted, setContacted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!lead) return;
    setAction(lead.nextAction || '');
    setDate(lead.nextActionDate || '');
    setContacted(false);
    setError(null);
  }, [lead]);

  if (!lead) return null;

  const quick = [
    { label: 'Domani', value: addDays(today, 1) },
    { label: 'Tra 3 giorni', value: addDays(today, 3) },
    { label: 'Lunedì prossimo', value: nextMonday(today) },
    { label: 'Tra 2 settimane', value: addDays(today, 14) },
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (action.trim() && !date) {
      setError('Indica quando: scegli una data.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ nextAction: action.trim() || null, nextActionDate: date || null, markContacted: contacted });
      onClose();
    } catch (err: any) {
      setError(err.message || 'Salvataggio non riuscito');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog isOpen={!!lead} onClose={onClose} title={`Prossimo passo · ${lead.companyName}`}>
      <form onSubmit={submit} className="space-y-4 pt-1">
        {error && (
          <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
            {error}
          </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor="ns-action" className="block text-sm font-medium text-slate-200">
            Cosa fare
          </label>
          <input
            id="ns-action"
            autoFocus
            value={action}
            onChange={(e) => setAction(e.target.value)}
            placeholder="Es. Richiamare per fissare la demo"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          <div className="flex flex-wrap gap-1.5 pt-1">
            {['Chiamare', 'Mandare email', 'Inviare preventivo', 'Fissare appuntamento', 'Sollecitare risposta'].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setAction(s)}
                className="rounded-full border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="ns-date" className="block text-sm font-medium text-slate-200">
            Quando
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            {quick.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setDate(q.value)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs',
                  date === q.value ? 'border-blue-500 bg-blue-500/15 text-blue-100' : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                )}
              >
                {q.label}
              </button>
            ))}
            <input
              id="ns-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-sm text-slate-100 [color-scheme:dark]"
            />
          </div>
          <p className="text-xs text-slate-400">Il passo compare nel calendario come richiamo e nella pagina Attività.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer">
          <input type="checkbox" checked={contacted} onChange={(e) => setContacted(e.target.checked)} />
          Ho appena sentito il cliente (registra il contatto di oggi)
        </label>
        <div className="flex items-center justify-between gap-2 pt-2">
          {lead.nextActionDate ? (
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave({ nextAction: null, nextActionDate: null, markContacted: true });
                  onClose();
                } catch (err: any) {
                  setError(err.message || 'Salvataggio non riuscito');
                } finally {
                  setSaving(false);
                }
              }}
              className="rounded-lg border border-emerald-600/60 px-3 py-2 text-sm text-emerald-200 hover:bg-emerald-500/10"
            >
              Fatto, nessun altro passo
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">
              Annulla
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60"
            >
              {saving ? 'Salvo…' : 'Salva'}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Dialogo: motivo di perdita                                           */
/* ------------------------------------------------------------------ */

export function LostReasonDialog({
  lead,
  onClose,
  onConfirm,
}: {
  lead: PipelineLead | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReason(lead?.lostReason || '');
    setError(null);
  }, [lead]);

  if (!lead) return null;

  return (
    <Dialog isOpen={!!lead} onClose={onClose} title={`Segna come perso · ${lead.companyName}`}>
      <form
        className="space-y-4 pt-1"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!reason.trim()) {
            setError('Scegli o scrivi un motivo: serve a capire dove si perdono le trattative.');
            return;
          }
          setSaving(true);
          try {
            await onConfirm(reason.trim());
            onClose();
          } catch (err: any) {
            setError(err.message || 'Salvataggio non riuscito');
          } finally {
            setSaving(false);
          }
        }}
      >
        {error && (
          <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
            {error}
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          {LOST_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs',
                reason === r ? 'border-rose-500 bg-rose-500/15 text-rose-100' : 'border-slate-700 text-slate-200 hover:bg-slate-800'
              )}
            >
              {r}
            </button>
          ))}
        </div>
        <input
          aria-label="Motivo"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Oppure scrivi il motivo"
          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">
            Annulla
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500 disabled:opacity-60"
          >
            {saving ? 'Salvo…' : 'Segna come perso'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Scheda e bacheca                                                     */
/* ------------------------------------------------------------------ */

export function NextStepChip({ lead, today, onClick }: { lead: PipelineLead; today: string; onClick?: () => void }) {
  const st = nextStepState(lead.nextActionDate, today);
  const stale = isStale(lead, today);
  const cls =
    st === 'overdue'
      ? 'border-rose-500/60 bg-rose-500/15 text-rose-100'
      : st === 'today'
        ? 'border-amber-500/60 bg-amber-500/15 text-amber-100'
        : st === 'none'
          ? stale
            ? 'border-amber-600/50 bg-amber-950/40 text-amber-200'
            : 'border-dashed border-slate-600 text-slate-300'
          : 'border-slate-600 bg-slate-800/60 text-slate-100';
  const text =
    st === 'none'
      ? stale
        ? `Fermo da ${daysSince(lastTouch(lead), today)} gg · fissa un passo`
        : 'Fissa il prossimo passo'
      : `${formatDayShort(lead.nextActionDate!, today)} · ${lead.nextAction || 'ricontattare'}`;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick?.();
      }}
      title="Modifica il prossimo passo"
      className={cn('flex w-full items-center gap-1.5 rounded-md border px-2 py-1 text-left text-xs', cls)}
    >
      {st === 'none' && stale ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> : <CalendarClock className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{text}</span>
    </button>
  );
}

function LeadCard({
  lead,
  today,
  onNextStep,
  onDragStart,
}: {
  lead: PipelineLead;
  today: string;
  onNextStep: (l: PipelineLead) => void;
  onDragStart: (id: string) => void;
}) {
  const value = dealValue(lead);
  const open = isOpenStage(lead.status);
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', lead.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart(lead.id);
      }}
      className="group rounded-lg border border-slate-700/80 bg-slate-900 p-3 shadow-sm hover:border-slate-500 cursor-grab active:cursor-grabbing"
    >
      <div className="flex items-start justify-between gap-2">
        <Link href={`/crm/leads/${lead.id}`} className="min-w-0">
          <h4 className="truncate text-sm font-semibold text-slate-50 group-hover:text-blue-300">{lead.companyName}</h4>
          {(lead.contactName || lead.city) && (
            <p className="truncate text-xs text-slate-300">
              {lead.contactName ? `${lead.contactName}${lead.contactRole ? ` · ${lead.contactRole}` : ''}` : lead.city}
            </p>
          )}
          {lead.referredByName && (
            <p className="truncate text-xs text-violet-300">Tramite {lead.referredByName}</p>
          )}
        </Link>
        {lead.ownerName && (
          <span
            title={`Segue: ${lead.ownerName}`}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white"
          >
            {initials(lead.ownerName)}
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
        {value > 0 && <span className="font-semibold tabular-nums text-emerald-200">{formatCentsToCurrency(value)}</span>}
        {!!lead.quotesCount && (
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3 w-3" /> {lead.quotesCount} prev.
          </span>
        )}
        {lead.status === 'perso' && lead.lostReason && <span className="text-rose-200">{lead.lostReason}</span>}
      </div>

      {open && (
        <div className="mt-2">
          <NextStepChip lead={lead} today={today} onClick={() => onNextStep(lead)} />
        </div>
      )}

      {(lead.phone || lead.email) && open && (
        <div className="mt-2 flex gap-1.5 opacity-80 group-hover:opacity-100">
          {lead.phone && (
            <CallLink
              phone={lead.phone}
              leadId={lead.id}
              name={lead.companyName}
              stopPropagation
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-0.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              <Phone className="h-3 w-3" /> Chiama
            </CallLink>
          )}
          {lead.email && (
            <a
              href={`mailto:${lead.email}`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-0.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              <Mail className="h-3 w-3" /> Email
            </a>
          )}
        </div>
      )}
    </article>
  );
}

const CLOSED_PREVIEW = 6;

export function LeadPipelineBoard({
  leads,
  today,
  onMove,
  onNextStep,
}: {
  leads: PipelineLead[];
  today: string;
  onMove: (lead: PipelineLead, to: PipelineStageKey) => void;
  onNextStep: (lead: PipelineLead) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const byStage = (key: PipelineStageKey) => {
    const list = leads.filter((l) => stageOf(l.status) === key);
    // Aperti: prima i passi scaduti/di oggi, poi per data; senza passo in fondo. Chiusi: più recenti prima.
    return key === 'convertito' || key === 'perso'
      ? list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
      : list.sort((a, b) => (a.nextActionDate || '9999').localeCompare(b.nextActionDate || '9999'));
  };

  const renderColumn = (stage: (typeof PIPELINE_STAGES)[number]) => {
        const list = byStage(stage.key);
        const total = list.reduce((s, l) => s + dealValue(l), 0);
        const limited = !stage.open && !expanded[stage.key] ? list.slice(0, CLOSED_PREVIEW) : list;
        return (
          <section
            key={stage.key}
            aria-label={stage.label}
            onDragOver={(e) => {
              e.preventDefault();
              setOverCol(stage.key);
            }}
            onDragLeave={() => setOverCol((c) => (c === stage.key ? null : c))}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData('text/plain') || dragId;
              setOverCol(null);
              setDragId(null);
              const lead = leads.find((l) => l.id === id);
              if (lead && stageOf(lead.status) !== stage.key) onMove(lead, stage.key);
            }}
            className={cn(
              'flex flex-col rounded-xl border bg-slate-950/60 transition-colors',
              stage.open ? 'md:min-h-[14rem]' : 'md:min-h-[7rem]',
              overCol === stage.key ? 'border-blue-500 bg-blue-950/30' : 'border-slate-800'
            )}
          >
            <header className={cn('border-t-2 rounded-t-xl px-3 pt-2.5 pb-2', stage.head)}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{stage.label}</h3>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-200">{list.length}</span>
              </div>
              <p className="text-xs text-slate-400">
                {total > 0 ? <span className="tabular-nums text-slate-200">{formatCentsToCurrency(total)}</span> : stage.hint}
              </p>
            </header>
            <div className="flex flex-1 flex-col gap-2 p-2">
              {limited.length === 0 ? (
                <p className="py-2 text-center text-xs text-slate-500 md:py-6">Trascina qui un prospect</p>
              ) : (
                limited.map((l) => <LeadCard key={l.id} lead={l} today={today} onNextStep={onNextStep} onDragStart={setDragId} />)
              )}
              {!stage.open && list.length > CLOSED_PREVIEW && (
                <button
                  type="button"
                  onClick={() => setExpanded((x) => ({ ...x, [stage.key]: !x[stage.key] }))}
                  className="flex items-center justify-center gap-1 rounded-md py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', expanded[stage.key] && 'rotate-180')} />
                  {expanded[stage.key] ? 'Mostra meno' : `Mostra tutti (${list.length})`}
                </button>
              )}
            </div>
          </section>
        );
  };

  return (
    <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-3 xl:grid-cols-5">
      {PIPELINE_STAGES.filter((s) => s.open).map(renderColumn)}
      {/* Vinti e persi impilati: occupano una sola colonna */}
      <div className="flex flex-col gap-3">{PIPELINE_STAGES.filter((s) => !s.open).map(renderColumn)}</div>
    </div>
  );
}
