'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { LeadTable, type LeadItem } from '@/components/crm/LeadTable';
import { Dialog } from '@/components/ui/Dialog';
import {
  LeadPipelineBoard,
  LeadNextStepDialog,
  LostReasonDialog,
  isOpenStage,
  isStale,
  nextStepState,
  romeToday,
  dealValue,
  type PipelineLead,
  type PipelineStageKey,
} from '@/components/crm/LeadPipeline';
import { formatCentsToCurrency, parseInputToCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { Plus, Search, KanbanSquare, List, MapPin, X, Loader2 } from 'lucide-react';
import { CALL_LOGGED_EVENT } from '@/components/crm/CallTracker';

type Filter = 'aperti' | 'da_ricontattare' | 'senza_passo' | 'fermi' | 'miei';
type View = 'pipeline' | 'elenco';

const SECTORS = [
  { label: 'Attività locali', value: 'local_services' },
  { label: 'Ristoranti & HORECA', value: 'horeca_ristoranti' },
  { label: 'Hotel & Turismo', value: 'horeca_hotel' },
  { label: 'E-commerce', value: 'ecommerce' },
  { label: 'Studi legali', value: 'studi_legali' },
  { label: 'Commercialisti', value: 'commercialisti' },
];

const SOURCES = [
  { label: 'Passaparola / Referral', value: 'referral' },
  { label: 'Sito web', value: 'sito' },
  { label: 'Google Maps', value: 'maps' },
  { label: 'Directory', value: 'directory' },
];

const emptyForm = {
  companyName: '',
  contactName: '',
  contactRole: '',
  phone: '',
  email: '',
  city: '',
  website: '',
  sector: 'local_services',
  source: 'referral',
  estimatedValue: '',
  nextAction: 'Chiamare',
  nextActionDate: '',
  notes: '',
};

const fieldCls =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none';
const labelCls = 'block text-sm font-medium text-slate-200 mb-1';

export default function LeadsPage() {
  const [leads, setLeads] = useState<Array<PipelineLead & LeadItem>>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [view, setView] = useState<View>('pipeline');
  const [filter, setFilter] = useState<Filter>('aperti');
  const [search, setSearch] = useState('');
  const [sector, setSector] = useState('all');
  const [nextStepLead, setNextStepLead] = useState<PipelineLead | null>(null);
  const [lostLead, setLostLead] = useState<PipelineLead | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const today = romeToday();

  const fetchLeads = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const res = await fetch(`/api/leads?t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Errore caricamento prospect');
      setLeads(data.leads || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Dopo una chiamata registrata la bacheca si aggiorna da sola
  useEffect(() => {
    const onLogged = () => fetchLeads(true);
    window.addEventListener(CALL_LOGGED_EVENT, onLogged);
    return () => window.removeEventListener(CALL_LOGGED_EVENT, onLogged);
  }, [fetchLeads]);

  useEffect(() => {
    fetchLeads();
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setMeId(d?.user?.userId || d?.user?.id || null))
      .catch(() => {});
    const saved = localStorage.getItem('leads.view');
    if (saved === 'pipeline' || saved === 'elenco') setView(saved);
  }, [fetchLeads]);

  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem('leads.view', v);
  };

  /* ---------------- salvataggi ---------------- */

  const patchLead = async (lead: PipelineLead, patch: Record<string, unknown>) => {
    const before = leads;
    setLeads((ls) => ls.map((l) => (l.id === lead.id ? ({ ...l, ...patch, updatedAt: new Date().toISOString() } as any) : l)));
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Salvataggio non riuscito');
      fetchLeads(true);
    } catch (e: any) {
      setLeads(before);
      setError(`${lead.companyName}: ${e.message}`);
      throw e;
    }
  };

  const handleMove = (lead: PipelineLead, to: PipelineStageKey) => {
    if (to === 'perso') {
      setLostLead(lead);
      return;
    }
    const patch: Record<string, unknown> = { status: to };
    if (to === 'convertito') {
      patch.nextAction = null;
      patch.nextActionDate = null;
    }
    patchLead(lead, patch).catch(() => {});
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.companyName.trim()) return;
    setIsSubmitting(true);
    setCreateError(null);
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          companyName: form.companyName.trim(),
          estimatedValue: form.estimatedValue ? parseInputToCents(form.estimatedValue) : null,
          nextAction: form.nextActionDate ? form.nextAction || 'Ricontattare' : null,
          nextActionDate: form.nextActionDate || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossibile salvare il prospect');
      if (data.alreadyExists) {
        setCreateError(`"${data.lead?.companyName}" è già presente nel CRM.`);
        return;
      }
      setIsCreateOpen(false);
      setForm(emptyForm);
      fetchLeads(true);
    } catch (err: any) {
      setCreateError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  /* ---------------- filtri ---------------- */

  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter(
      (l) =>
        (sector === 'all' || l.sector === sector) &&
        (!q ||
          l.companyName?.toLowerCase().includes(q) ||
          l.contactName?.toLowerCase().includes(q) ||
          l.city?.toLowerCase().includes(q) ||
          l.email?.toLowerCase().includes(q))
    );
  }, [leads, search, sector]);

  const openLeads = useMemo(() => searched.filter((l) => isOpenStage(l.status)), [searched]);
  const isDue = (l: PipelineLead) => ['overdue', 'today'].includes(nextStepState(l.nextActionDate, today));
  const counts: Record<Filter, number> = {
    aperti: view === 'pipeline' ? searched.length : openLeads.length,
    da_ricontattare: openLeads.filter(isDue).length,
    senza_passo: openLeads.filter((l) => !l.nextActionDate).length,
    fermi: openLeads.filter((l) => isStale(l, today)).length,
    miei: searched.filter((l) => meId && l.ownerId === meId).length,
  };

  const visible = useMemo(() => {
    switch (filter) {
      case 'da_ricontattare':
        return openLeads.filter(isDue);
      case 'senza_passo':
        return openLeads.filter((l) => !l.nextActionDate);
      case 'fermi':
        return openLeads.filter((l) => isStale(l, today));
      case 'miei':
        return searched.filter((l) => meId && l.ownerId === meId);
      default:
        // Sulla bacheca si vedono anche Vinti e Persi (colonne compatte)
        return view === 'pipeline' ? searched : openLeads;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, openLeads, searched, meId, today, view]);

  const pipelineValue = openLeads.reduce((s, l) => s + dealValue(l), 0);
  const overdueCount = openLeads.filter((l) => nextStepState(l.nextActionDate, today) === 'overdue').length;

  const chips: Array<{ key: Filter; label: string }> = [
    { key: 'aperti', label: view === 'pipeline' ? 'Tutti' : 'Aperti' },
    { key: 'da_ricontattare', label: 'Da ricontattare oggi' },
    { key: 'senza_passo', label: 'Senza prossimo passo' },
    { key: 'fermi', label: 'Fermi da 14+ giorni' },
    { key: 'miei', label: 'Seguiti da me' },
  ];

  return (
    <div className="space-y-4 pb-16">
      {/* Intestazione */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-white">Prospect</h1>
          <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-sm text-slate-200">
            In trattativa: <strong className="tabular-nums text-emerald-300">{formatCentsToCurrency(pipelineValue)}</strong>
          </span>
          {overdueCount > 0 && (
            <button
              type="button"
              onClick={() => setFilter('da_ricontattare')}
              className="rounded-full border border-rose-500/50 bg-rose-500/15 px-3 py-1 text-sm text-rose-100"
            >
              {overdueCount} {overdueCount === 1 ? 'richiamo scaduto' : 'richiami scaduti'}
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/crm/lead-gen"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
          >
            <MapPin className="h-4 w-4" /> Trova su Maps
          </Link>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setIsCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500"
          >
            <Plus className="h-4 w-4" /> Nuovo prospect
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-700 bg-rose-950/60 px-4 py-3 text-sm text-rose-100">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Chiudi">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Barra strumenti */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
          {(
            [
              { key: 'pipeline', label: 'Pipeline', icon: <KanbanSquare className="h-4 w-4" /> },
              { key: 'elenco', label: 'Elenco', icon: <List className="h-4 w-4" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={view === t.key}
              type="button"
              onClick={() => changeView(t.key)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm',
                view === t.key ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
              )}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFilter(c.key)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-sm',
                filter === c.key ? 'border-blue-500 bg-blue-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
              )}
            >
              {c.label} <span className="tabular-nums text-slate-400">({counts[c.key]})</span>
            </button>
          ))}
        </div>
        {/* Nell'elenco la tabella ha già ricerca e filtri propri */}
        {view === 'pipeline' && (
        <div className="flex w-full items-center gap-2 lg:ml-auto lg:w-auto">
          <div className="relative min-w-0 flex-1 lg:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cerca azienda, referente, città…"
              className={cn(fieldCls, 'pl-9')}
            />
          </div>
          <select
            aria-label="Settore"
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            <option value="all">Tutti i settori</option>
            {SECTORS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        )}
      </div>

      {/* Contenuto */}
      {isLoading ? (
        <div className="flex items-center gap-2 py-16 text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin" /> Caricamento prospect…
        </div>
      ) : view === 'pipeline' ? (
        <LeadPipelineBoard leads={visible} today={today} onMove={handleMove} onNextStep={setNextStepLead} />
      ) : (
        <LeadTable leads={visible as LeadItem[]} onRefresh={() => fetchLeads(true)} />
      )}

      <LeadNextStepDialog
        lead={nextStepLead}
        onClose={() => setNextStepLead(null)}
        onSave={async ({ nextAction, nextActionDate, markContacted }) => {
          if (!nextStepLead) return;
          const patch: Record<string, unknown> = { nextAction, nextActionDate };
          if (markContacted) {
            patch.lastContactAt = new Date().toISOString();
            if (nextStepLead.status === 'nuovo' || nextStepLead.status === 'arricchito') patch.status = 'in_contatto';
          }
          await patchLead(nextStepLead, patch);
        }}
      />
      <LostReasonDialog
        lead={lostLead}
        onClose={() => setLostLead(null)}
        onConfirm={async (reason) => {
          if (!lostLead) return;
          await patchLead(lostLead, { status: 'perso', lostReason: reason, nextAction: null, nextActionDate: null });
        }}
      />

      {/* Nuovo prospect */}
      <Dialog
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Nuovo prospect"
        description="Bastano il nome e un modo per ricontattarlo. Il resto si completa dopo."
        size="2xl"
      >
        <form onSubmit={handleCreate} className="space-y-4 pt-1">
          {createError && (
            <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
              {createError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="nl-company" className={labelCls}>
                Azienda o studio *
              </label>
              <input
                id="nl-company"
                required
                autoFocus
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                placeholder="Es. Pizzeria Da Michele"
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="nl-contact" className={labelCls}>
                Referente
              </label>
              <input
                id="nl-contact"
                value={form.contactName}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                placeholder="Nome e cognome"
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="nl-role" className={labelCls}>
                Ruolo
              </label>
              <input
                id="nl-role"
                value={form.contactRole}
                onChange={(e) => setForm({ ...form, contactRole: e.target.value })}
                placeholder="Es. Titolare"
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="nl-phone" className={labelCls}>
                Telefono
              </label>
              <input
                id="nl-phone"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+39 …"
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="nl-email" className={labelCls}>
                Email
              </label>
              <input
                id="nl-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="nome@azienda.it"
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="nl-city" className={labelCls}>
                Città
              </label>
              <input id="nl-city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className={fieldCls} />
            </div>
            <div>
              <label htmlFor="nl-value" className={labelCls}>
                Valore stimato (€)
              </label>
              <input
                id="nl-value"
                inputMode="decimal"
                value={form.estimatedValue}
                onChange={(e) => setForm({ ...form, estimatedValue: e.target.value })}
                placeholder="Es. 3000"
                className={fieldCls}
              />
            </div>
            <div>
              <label htmlFor="nl-sector" className={labelCls}>
                Settore
              </label>
              <select id="nl-sector" value={form.sector} onChange={(e) => setForm({ ...form, sector: e.target.value })} className={fieldCls}>
                {SECTORS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="nl-source" className={labelCls}>
                Da dove arriva
              </label>
              <select id="nl-source" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} className={fieldCls}>
                {SOURCES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <fieldset className="rounded-lg border border-slate-700 p-3">
            <legend className="px-1 text-sm font-medium text-slate-200">Prossimo passo</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
              <input
                aria-label="Cosa fare"
                value={form.nextAction}
                onChange={(e) => setForm({ ...form, nextAction: e.target.value })}
                placeholder="Cosa fare"
                className={fieldCls}
              />
              <input
                aria-label="Quando"
                type="date"
                value={form.nextActionDate}
                onChange={(e) => setForm({ ...form, nextActionDate: e.target.value })}
                className={cn(fieldCls, '[color-scheme:dark]')}
              />
            </div>
          </fieldset>

          <div>
            <label htmlFor="nl-notes" className={labelCls}>
              Note
            </label>
            <textarea
              id="nl-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Come l'hai conosciuto, cosa gli serve…"
              className={fieldCls}
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsCreateOpen(false)} className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">
              Annulla
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60"
            >
              {isSubmitting ? 'Salvo…' : 'Salva prospect'}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
