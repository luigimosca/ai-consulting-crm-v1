'use client';

import { useLimitedAccess } from '@/components/crm/AccessContext';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Phone, Mail, MessageCircle, FileText, FolderKanban, Check, PhoneIncoming } from 'lucide-react';
import {
  PIPELINE_STAGES,
  stageOf,
  isOpenStage,
  romeToday,
  daysSince,
  lastTouch,
  NextStepChip,
  LeadNextStepDialog,
  LostReasonDialog,
  type PipelineLead,
  type PipelineStageKey,
} from '@/components/crm/LeadPipeline';
import { formatCentsToCurrency, parseInputToCents } from '@/lib/money';
import { CallLink, logIncomingCall } from '@/components/crm/CallTracker';
import { cn } from '@/lib/utils';

interface Props {
  lead: PipelineLead & Record<string, any>;
  onLeadChange: (lead: any) => void;
  /** Colonna stretta della scheda: tutto in verticale, senza i pulsanti di contatto (stanno a sinistra). */
  stacked?: boolean;
}

const fieldCls =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none';

export function LeadDealPanel({ lead, onLeadChange, stacked = false }: Props) {
  const limited = useLimitedAccess();
  const today = romeToday();
  const [users, setUsers] = useState<Array<{ id: string; name: string }>>([]);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [nextOpen, setNextOpen] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedField, setSavedField] = useState<string | null>(null);
  const [draft, setDraft] = useState({ contactName: '', contactRole: '', estimatedValue: '' });

  useEffect(() => {
    setDraft({
      contactName: lead.contactName || '',
      contactRole: lead.contactRole || '',
      estimatedValue: lead.estimatedValue != null ? String(lead.estimatedValue / 100).replace('.', ',') : '',
    });
  }, [lead.id, lead.contactName, lead.contactRole, lead.estimatedValue]);

  useEffect(() => {
    fetch('/api/users?status=active')
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d) => setUsers((d.users || []).map((u: any) => ({ id: u.id, name: u.name }))))
      .catch(() => {});
    fetch(`/api/quotes?leadId=${encodeURIComponent(lead.id)}`)
      .then((r) => (r.ok ? r.json() : { quotes: [] }))
      .then((d) => setQuotes(d.quotes || []))
      .catch(() => {});
    fetch('/api/projects')
      .then((r) => (r.ok ? r.json() : { projects: [] }))
      .then((d) => setProjects((d.projects || []).filter((p: any) => p.leadId === lead.id)))
      .catch(() => {});
  }, [lead.id]);

  const patch = async (body: Record<string, unknown>, field?: string) => {
    setError(null);
    const res = await fetch(`/api/leads/${lead.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || 'Salvataggio non riuscito';
      setError(msg);
      throw new Error(msg);
    }
    onLeadChange(data.lead);
    if (field) {
      setSavedField(field);
      setTimeout(() => setSavedField((f) => (f === field ? null : f)), 1500);
    }
  };

  const saveField = (field: 'contactName' | 'contactRole' | 'estimatedValue') => {
    const value = draft[field].trim();
    if (field === 'estimatedValue') {
      const cents = value ? parseInputToCents(value) : null;
      if (cents === (lead.estimatedValue ?? null)) return;
      patch({ estimatedValue: cents }, field).catch(() => {});
      return;
    }
    if (value === (lead[field] || '')) return;
    patch({ [field]: value || null }, field).catch(() => {});
  };

  const moveTo = (key: PipelineStageKey) => {
    if (key === stageOf(lead.status)) return;
    if (key === 'perso') {
      setLostOpen(true);
      return;
    }
    const body: Record<string, unknown> = { status: key };
    if (key === 'convertito') {
      body.nextAction = null;
      body.nextActionDate = null;
    }
    patch(body).catch(() => {});
  };

  const current = stageOf(lead.status);
  const phone = lead.phone?.replace(/[^\d+]/g, '') || '';
  const waPhone = phone.startsWith('+') ? phone.slice(1) : phone.startsWith('39') ? phone : phone ? `39${phone}` : '';
  const since = daysSince(lastTouch(lead), today);
  const openQuotes = quotes.filter((q) => ['bozza', 'in_approvazione_interna', 'approvato_internamente', 'inviato'].includes(q.status));

  const SavedTick = ({ field }: { field: string }) =>
    savedField === field ? <Check className="h-3.5 w-3.5 text-emerald-400" aria-label="Salvato" /> : null;

  return (
    <section aria-label="Trattativa" className="rounded-xl border border-slate-700 bg-slate-900/90 p-4 space-y-4">
      {error && (
        <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
          {error}
        </div>
      )}

      {/* Fasi */}
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-400">
          <span>Fase della trattativa</span>
          {since !== null && <span>Ultimo movimento: {since === 0 ? 'oggi' : `${since} giorni fa`}</span>}
        </div>
        <ol className={cn('grid grid-cols-3 gap-1', !stacked && 'sm:grid-cols-6')}>
          {PIPELINE_STAGES.map((s, i) => {
            const idx = PIPELINE_STAGES.findIndex((x) => x.key === current);
            const done = isOpenStage(lead.status) && i < idx;
            const active = s.key === current;
            return (
              <li key={s.key}>
                <button
                  type="button"
                  onClick={() => moveTo(s.key)}
                  aria-current={active ? 'step' : undefined}
                  className={cn(
                    'w-full rounded-md border px-2 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? s.key === 'perso'
                        ? 'border-rose-500 bg-rose-500/20 text-rose-50'
                        : s.key === 'convertito'
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-50'
                          : 'border-blue-500 bg-blue-500/20 text-white'
                      : done
                        ? 'border-slate-600 bg-slate-800 text-slate-200'
                        : 'border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  )}
                >
                  {s.label}
                </button>
              </li>
            );
          })}
        </ol>
        {lead.status === 'perso' && lead.lostReason && (
          <p className="mt-1.5 text-sm text-rose-200">Motivo: {lead.lostReason}</p>
        )}
      </div>

      <div className={cn('grid grid-cols-1 gap-4', !stacked && 'lg:grid-cols-[1.3fr_1fr]')}>
        {/* Prossimo passo + azioni */}
        <div className="space-y-3">
          {isOpenStage(lead.status) && (
            <div>
              <div className="mb-1 text-xs text-slate-400">Prossimo passo</div>
              <NextStepChip lead={lead} today={today} onClick={() => setNextOpen(true)} />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {phone && !stacked && (
              <CallLink phone={phone} leadId={lead.id} name={lead.companyName} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-100 hover:bg-slate-800">
                <Phone className="h-4 w-4 text-emerald-400" /> Chiama
              </CallLink>
            )}
            {!stacked && (
            <button
              type="button"
              onClick={() => logIncomingCall({ leadId: lead.id, name: lead.companyName, phone: phone || '' })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-100 hover:bg-slate-800"
            >
              <PhoneIncoming className="h-4 w-4 text-emerald-400" /> Chiamata ricevuta
            </button>
            )}
            {waPhone && !stacked && (
              <a
                href={`https://wa.me/${waPhone}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-100 hover:bg-slate-800"
              >
                <MessageCircle className="h-4 w-4 text-green-400" /> WhatsApp
              </a>
            )}
            {lead.email && !stacked && (
              <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-100 hover:bg-slate-800">
                <Mail className="h-4 w-4 text-blue-400" /> Email
              </a>
            )}
            {!limited && (
              <Link
                href={`/crm/quotes?new=1&leadId=${encodeURIComponent(lead.id)}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500"
              >
                <FileText className="h-4 w-4" /> Nuovo preventivo
              </Link>
            )}
          </div>
          {(quotes.length > 0 || projects.length > 0) && (
            <ul className="space-y-1 text-sm">
              {quotes.slice(0, 4).map((q) => (
                <li key={q.id}>
                  <Link href={`/crm/quotes/${q.id}`} className="flex items-center gap-2 text-slate-200 hover:text-blue-300">
                    <FileText className="h-3.5 w-3.5 text-slate-400" />
                    <span className="truncate">{q.title}</span>
                    <span className="ml-auto tabular-nums text-slate-300">{formatCentsToCurrency(q.totalAmount || 0)}</span>
                  </Link>
                </li>
              ))}
              {projects.map((p) => (
                <li key={p.id}>
                  <Link href={`/crm/projects/${p.id}`} className="flex items-center gap-2 text-slate-200 hover:text-blue-300">
                    <FolderKanban className="h-3.5 w-3.5 text-slate-400" />
                    <span className="truncate">Progetto: {p.title}</span>
                  </Link>
                </li>
              ))}
              {openQuotes.length > 0 && (
                <li className="text-xs text-slate-400">
                  Preventivi aperti: {formatCentsToCurrency(openQuotes.reduce((s, q) => s + (q.totalAmount || 0), 0))}
                </li>
              )}
            </ul>
          )}
        </div>

        {/* Dati commerciali */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="deal-contact" className="mb-1 flex items-center gap-1 text-xs text-slate-400">
              Referente <SavedTick field="contactName" />
            </label>
            <input
              id="deal-contact"
              value={draft.contactName}
              onChange={(e) => setDraft({ ...draft, contactName: e.target.value })}
              onBlur={() => saveField('contactName')}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
              placeholder="Nome e cognome"
              className={fieldCls}
            />
          </div>
          <div>
            <label htmlFor="deal-role" className="mb-1 flex items-center gap-1 text-xs text-slate-400">
              Ruolo <SavedTick field="contactRole" />
            </label>
            <input
              id="deal-role"
              value={draft.contactRole}
              onChange={(e) => setDraft({ ...draft, contactRole: e.target.value })}
              onBlur={() => saveField('contactRole')}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
              placeholder="Es. Titolare"
              className={fieldCls}
            />
          </div>
          <div className={limited ? 'hidden' : undefined}>
            <label htmlFor="deal-value" className="mb-1 flex items-center gap-1 text-xs text-slate-400">
              Valore stimato (€) <SavedTick field="estimatedValue" />
            </label>
            <input
              id="deal-value"
              inputMode="decimal"
              value={draft.estimatedValue}
              onChange={(e) => setDraft({ ...draft, estimatedValue: e.target.value })}
              onBlur={() => saveField('estimatedValue')}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
              placeholder="Es. 3000"
              className={fieldCls}
            />
          </div>
          <div className={limited ? 'hidden' : undefined}>
            <label htmlFor="deal-owner" className="mb-1 flex items-center gap-1 text-xs text-slate-400">
              Lo segue <SavedTick field="ownerId" />
            </label>
            <select
              id="deal-owner"
              value={lead.ownerId || ''}
              onChange={(e) => patch({ ownerId: e.target.value || null }, 'ownerId').catch(() => {})}
              className={fieldCls}
            >
              <option value="">Nessuno</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <LeadNextStepDialog
        lead={nextOpen ? lead : null}
        onClose={() => setNextOpen(false)}
        onSave={async ({ nextAction, nextActionDate, markContacted }) => {
          const body: Record<string, unknown> = { nextAction, nextActionDate };
          if (markContacted) {
            body.lastContactAt = new Date().toISOString();
            if (lead.status === 'nuovo' || lead.status === 'arricchito') body.status = 'in_contatto';
          }
          await patch(body);
        }}
      />
      <LostReasonDialog
        lead={lostOpen ? lead : null}
        onClose={() => setLostOpen(false)}
        onConfirm={async (reason) => {
          await patch({ status: 'perso', lostReason: reason, nextAction: null, nextActionDate: null });
        }}
      />
    </section>
  );
}
