'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { BookUser, Check, Loader2, RefreshCw, Search, Unlink } from 'lucide-react';

interface SyncSummary {
  created: number;
  linked: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  errors: string[];
}

interface Status {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
  lastError: string | null;
  lastSyncAt: string | null;
  lastSyncSummary: SyncSummary | null;
  linkedCount: number;
}

interface ImportableContact {
  resourceName: string;
  name: string;
  company: string | null;
  title: string | null;
  phone: string | null;
  email: string | null;
  inCrm: { id: string; companyName: string } | null;
}

export interface PartnerOption {
  id: string;
  companyName: string;
  contactName?: string | null;
}

const RESULT_MESSAGES: Record<string, string> = {
  connected: 'Rubrica Google collegata. Sto copiando i prospect nell’etichetta "CRM"…',
  cancelled: 'Collegamento annullato.',
  scope: 'Per sincronizzare serve spuntare il permesso sui contatti nella schermata di Google. Riprova.',
  not_configured: 'L’accesso con Google non è configurato sul server.',
  session: 'Sessione scaduta: accedi di nuovo e riprova.',
  state: 'Il collegamento è scaduto: riprova.',
  failed: 'Google non ha completato il collegamento. Riprova tra poco.',
};

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' })
    : '';

function summaryText(s: SyncSummary | null): string {
  if (!s) return '';
  const parts = [];
  if (s.created) parts.push(`${s.created} creati`);
  if (s.linked) parts.push(`${s.linked} già in rubrica, collegati`);
  if (s.updated) parts.push(`${s.updated} aggiornati`);
  if (s.unchanged) parts.push(`${s.unchanged} già allineati`);
  if (s.failed) parts.push(`${s.failed} non riusciti`);
  return parts.join(' · ') || 'Nessun contatto con telefono o email da copiare';
}

export function GoogleContactsPanel({
  isOpen,
  onClose,
  partners,
  onImported,
  initialTab = 'sync',
  returnPath = '/crm/leads',
}: {
  isOpen: boolean;
  onClose: () => void;
  partners: PartnerOption[];
  onImported: () => void;
  /** Dalla Rubrica si apre direttamente su "importa". */
  initialTab?: 'sync' | 'import';
  /** Pagina su cui tornare dopo il collegamento con Google. */
  returnPath?: string;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<'sync' | 'disconnect' | 'import' | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [tab, setTab] = useState<'sync' | 'import'>('sync');

  const [contacts, setContacts] = useState<ImportableContact[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Record<string, 'prospect' | 'partner'>>({});
  const [referredBy, setReferredBy] = useState('');

  const loadStatus = useCallback(async () => {
    const res = await fetch(`/api/integrations/google-contacts?t=${Date.now()}`, { cache: 'no-store' });
    const data = await res.json().catch(() => null);
    if (res.ok && data) setStatus(data);
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadStatus();
      setMessage(null);
      setTab(initialTab);
    }
  }, [isOpen, loadStatus, initialTab]);

  // Mentre la prima sincronizzazione gira in sottofondo, aggiorna lo stato ogni pochi secondi
  useEffect(() => {
    if (!isOpen || !status?.connected || status.lastSyncAt) return;
    const t = setInterval(loadStatus, 4000);
    return () => clearInterval(t);
  }, [isOpen, status?.connected, status?.lastSyncAt, loadStatus]);

  // Esito del ritorno da Google (?googleContacts=…)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('googleContacts');
    if (!result) return;
    setMessage({ tone: result === 'connected' ? 'ok' : 'error', text: RESULT_MESSAGES[result] || 'Collegamento non riuscito.' });
    params.delete('googleContacts');
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, []);

  const loadContacts = useCallback(async (q: string) => {
    setLoadingContacts(true);
    try {
      const res = await fetch(`/api/integrations/google-contacts/import?q=${encodeURIComponent(q)}&t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossibile leggere la rubrica');
      setContacts(data.contacts || []);
      setTotal(data.total || 0);
    } catch (e: any) {
      setMessage({ tone: 'error', text: e.message });
      setContacts([]);
    } finally {
      setLoadingContacts(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || tab !== 'import' || !status?.connected) return;
    const t = setTimeout(() => loadContacts(query), 300);
    return () => clearTimeout(t);
  }, [isOpen, tab, query, status?.connected, loadContacts]);

  const syncNow = async () => {
    setBusy('sync');
    setMessage(null);
    try {
      const res = await fetch('/api/integrations/google-contacts/sync', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Sincronizzazione non riuscita');
      setStatus(data);
      setMessage({ tone: 'ok', text: `Fatto: ${summaryText(data.summary)}.` });
    } catch (e: any) {
      setMessage({ tone: 'error', text: e.message });
      loadStatus();
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setBusy('disconnect');
    try {
      const res = await fetch('/api/integrations/google-contacts', { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (data) setStatus(data);
      setMessage({ tone: 'ok', text: 'Rubrica scollegata. I contatti già copiati restano in Google.' });
    } finally {
      setBusy(null);
    }
  };

  const importSelected = async () => {
    const items = Object.entries(selected).map(([resourceName, leadType]) => ({ resourceName, leadType }));
    if (!items.length) return;
    setBusy('import');
    setMessage(null);
    try {
      const res = await fetch('/api/integrations/google-contacts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, referredByLeadId: referredBy || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Importazione non riuscita');
      const n = data.created?.length || 0;
      const m = data.merged?.length || 0;
      const parts: string[] = [];
      if (n) parts.push(n === 1 ? `Importato: ${data.created[0].companyName}.` : `Importati ${n} contatti.`);
      if (m) parts.push(m === 1 ? `${data.merged[0].companyName} era già nel CRM: ho aggiornato la sua scheda.` : `${m} erano già nel CRM: ho aggiornato le loro schede.`);
      setMessage({ tone: 'ok', text: parts.join(' ') || 'Nessun contatto nuovo da importare.' });
      setSelected({});
      onImported();
      loadContacts(query);
    } catch (e: any) {
      setMessage({ tone: 'error', text: e.message });
    } finally {
      setBusy(null);
    }
  };

  const toggle = (c: ImportableContact) =>
    setSelected((s) => {
      const next = { ...s };
      if (next[c.resourceName]) delete next[c.resourceName];
      else next[c.resourceName] = 'prospect';
      return next;
    });

  const connectHref = `/api/auth/google/contacts?redirect=${encodeURIComponent(`${returnPath}?googleContacts=open`)}`;
  const selectedCount = Object.keys(selected).length;

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title="Google Contatti" description="La rubrica del telefono e quella del CRM, allineate." size="2xl">
      <div className="space-y-4 pt-1">
        {message && (
          <div
            role={message.tone === 'error' ? 'alert' : 'status'}
            className={cn(
              'rounded-lg border px-3 py-2 text-sm',
              message.tone === 'error' ? 'border-rose-700 bg-rose-950/60 text-rose-100' : 'border-emerald-700 bg-emerald-950/50 text-emerald-100'
            )}
          >
            {message.text}
          </div>
        )}

        {!status ? (
          <div className="flex items-center gap-2 py-6 text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin" /> Controllo il collegamento…
          </div>
        ) : !status.configured ? (
          <p className="text-sm text-slate-300">L’accesso con Google non è ancora configurato sul server.</p>
        ) : !status.connected ? (
          <div className="space-y-3">
            <ul className="space-y-1.5 text-sm text-slate-200">
              <li>• Prospect, partner e clienti con telefono o email finiscono nella tua rubrica Google, nell’etichetta “CRM”.</li>
              <li>• Così quando Anna ti chiama sul telefono vedi subito “Anna · Antville”.</li>
              <li>• Chi è già in rubrica non viene duplicato: il contatto viene solo completato.</li>
              <li>• Dalla rubrica puoi scegliere chi importare come prospect o partner.</li>
            </ul>
            {status.needsReconnect && (
              <p className="rounded-lg border border-amber-600/60 bg-amber-950/40 px-3 py-2 text-sm text-amber-100">
                Il permesso è scaduto o è stato tolto da Google: ricollega la rubrica.
              </p>
            )}
            <a
              href={connectHref}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
            >
              <BookUser className="h-4 w-4" /> {status.needsReconnect ? 'Ricollega Google Contatti' : 'Collega Google Contatti'}
            </a>
            <p className="text-xs text-slate-400">Google ti chiederà il permesso di gestire i tuoi contatti. Puoi scollegare quando vuoi.</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-2">
              <div className="min-w-0 text-sm">
                <p className="truncate text-slate-100">
                  <Check className="mr-1 inline h-4 w-4 text-emerald-400" />
                  Collegato a <strong>{status.googleEmail}</strong>
                </p>
                <p className="text-xs text-slate-400">
                  {status.lastSyncAt
                    ? `Ultima sincronizzazione ${fmtDate(status.lastSyncAt)} · ${status.linkedCount} contatti collegati`
                    : status.lastError
                      ? 'Non ancora sincronizzato: prova “Sincronizza tutto ora”'
                      : 'Prima sincronizzazione in corso…'}
                </p>
              </div>
              <button
                type="button"
                onClick={disconnect}
                disabled={busy !== null}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                <Unlink className="h-3.5 w-3.5" /> Scollega
              </button>
            </div>

            <div role="tablist" className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
              {(
                [
                  { key: 'sync', label: 'CRM → Google' },
                  { key: 'import', label: 'Importa da Google' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  role="tab"
                  type="button"
                  aria-selected={tab === t.key}
                  onClick={() => setTab(t.key)}
                  className={cn('flex-1 rounded-md px-3 py-1.5 text-sm', tab === t.key ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white')}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'sync' ? (
              <div className="space-y-3 text-sm text-slate-200">
                <p>
                  Ogni prospect, partner o cliente che crei o modifichi qui viene copiato da solo nell’etichetta “CRM” della tua rubrica.
                  Il nome appare come <em>“Referente · Azienda”</em>, con un link alla scheda del CRM.
                </p>
                {status.lastSyncSummary && <p className="text-slate-300">Ultimo giro: {summaryText(status.lastSyncSummary)}.</p>}
                {status.lastError && (
                  <p className="rounded-lg border border-amber-600/60 bg-amber-950/40 px-3 py-2 text-amber-100">Ultimo problema: {status.lastError}</p>
                )}
                <button
                  type="button"
                  onClick={syncNow}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-sm text-slate-100 hover:bg-slate-800 disabled:opacity-60"
                >
                  {busy === 'sync' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  {busy === 'sync' ? 'Sincronizzo…' : 'Sincronizza tutto ora'}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Cerca nome, azienda, telefono…"
                    aria-label="Cerca nella rubrica"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div className="max-h-[45vh] overflow-y-auto rounded-lg border border-slate-700">
                  {loadingContacts && !contacts ? (
                    <div className="flex items-center gap-2 p-4 text-sm text-slate-300">
                      <Loader2 className="h-4 w-4 animate-spin" /> Leggo la rubrica…
                    </div>
                  ) : !contacts?.length ? (
                    <p className="p-4 text-sm text-slate-400">Nessun contatto trovato.</p>
                  ) : (
                    <ul className="divide-y divide-slate-800">
                      {contacts.map((c) => {
                        const type = selected[c.resourceName];
                        return (
                          <li key={c.resourceName} className="flex items-center gap-3 px-3 py-2">
                            <input
                              type="checkbox"
                              aria-label={`Importa ${c.name || c.company}`}
                              checked={!!type}
                              disabled={!!c.inCrm}
                              onChange={() => toggle(c)}
                              className="h-4 w-4 shrink-0 accent-blue-500"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm text-slate-100">
                                {c.name || c.company}
                                {c.company && c.name && <span className="text-slate-400"> · {c.company}</span>}
                              </p>
                              <p className="truncate text-xs text-slate-400">{[c.phone, c.email].filter(Boolean).join(' · ')}</p>
                            </div>
                            {c.inCrm ? (
                              <a href={`/crm/leads/${c.inCrm.id}`} className="shrink-0 rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300 hover:text-white">
                                Già nel CRM
                              </a>
                            ) : type ? (
                              <select
                                aria-label="Importa come"
                                value={type}
                                onChange={(e) => setSelected((s) => ({ ...s, [c.resourceName]: e.target.value as 'prospect' | 'partner' }))}
                                className="shrink-0 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                              >
                                <option value="prospect">Prospect</option>
                                <option value="partner">Partner</option>
                              </select>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                {total > (contacts?.length || 0) && (
                  <p className="text-xs text-slate-400">Mostro i primi {contacts?.length} di {total}: usa la ricerca per trovare gli altri.</p>
                )}

                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <label className="min-w-0 flex-1 text-sm text-slate-200">
                    Segnalati da (facoltativo)
                    <select
                      value={referredBy}
                      onChange={(e) => setReferredBy(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                    >
                      <option value="">Nessuno</option>
                      {partners.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.companyName}
                          {p.contactName ? ` · ${p.contactName}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={importSelected}
                    disabled={!selectedCount || busy !== null}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                  >
                    {busy === 'import' && <Loader2 className="h-4 w-4 animate-spin" />}
                    {selectedCount ? `Importa ${selectedCount}` : 'Scegli chi importare'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
