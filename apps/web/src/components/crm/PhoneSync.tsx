'use client';

/**
 * Collegamento col telefono Android (app MacroDroid) e chiamate a cui manca l'esito.
 * Vedi lib/phone-sync.ts per come il CRM riceve le chiamate.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, PhoneIncoming, PhoneOutgoing, RefreshCw, Smartphone } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { CALL_LOGGED_EVENT, completePhoneCall } from '@/components/crm/CallTracker';

type LastSignal = { at: string; info: string | null } | null;

type ToComplete = {
  id: string;
  leadId: string | null;
  companyId: string | null;
  name: string;
  phone: string | null;
  direction: 'inbound' | 'outbound';
  durationSeconds: number;
  calledAt: string;
};

const TRIGGERS = [
  'Chiamata in arrivo (Call Incoming)',
  'Chiamata in uscita (Call Outgoing)',
  'Chiamata terminata (Call Ended)',
  'Chiamata persa (Call Missed)',
];

function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const t = document.createElement('textarea');
      t.value = value;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex items-stretch gap-1.5">
      <input
        readOnly
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        className="min-w-0 flex-1 truncate rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-[11px] text-slate-300"
        aria-label="Indirizzo da copiare"
      />
      <button
        type="button"
        onClick={copy}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-500"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? 'Copiato' : 'Copia'}
      </button>
    </div>
  );
}

/** Pulsante "Collega il telefono" con le istruzioni passo passo. */
export function PhoneSyncButton() {
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [lastSignal, setLastSignal] = useState<LastSignal>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/integrations/phone-sync', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Impossibile leggere lo stato');
      setEnabled(!!data.enabled);
      setLastSignal(data.lastSignal || null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setChecking(false);
    }
  };

  const openDialog = async () => {
    setOpen(true);
    setError(null);
    await loadStatus();
  };

  const create = async () => {
    if (enabled && !window.confirm('Il collegamento attuale smetterà di funzionare e andrà rifatto sul telefono. Continuare?')) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/integrations/phone-sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Collegamento non riuscito');
      setUrl(data.url);
      setLastSignal(null);
      setEnabled(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!window.confirm('Scollegare il telefono? Le chiamate smetteranno di arrivare nel CRM.')) return;
    setBusy(true);
    try {
      const res = await fetch('/api/integrations/phone-sync', { method: 'DELETE' });
      if (!res.ok) throw new Error('Operazione non riuscita');
      setEnabled(false);
      setUrl(null);
      setLastSignal(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setOpen(false);
    setUrl(null); // l'indirizzo contiene il codice: non resta a schermo
  };

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800"
      >
        <Smartphone className="h-4 w-4" /> Collega il telefono
      </button>

      <Dialog isOpen={open} onClose={close} title="Registra le chiamate in automatico">
        <div className="space-y-4 pt-1 text-sm text-slate-300">
          <p>
            Con il telefono Android collegato, ogni chiamata con un contatto del CRM finisce da sola nella sua scheda,
            con la durata. Le chiamate perse diventano un promemoria &ldquo;Richiamare&rdquo;. Le chiamate con numeri
            che non sono nel CRM vengono ignorate.
          </p>

          {error && (
            <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-rose-100">
              {error}
            </div>
          )}

          {enabled === null && !error ? (
            <div className="flex items-center gap-2 text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Controllo…
            </div>
          ) : url ? (
            <div className="space-y-3">
              <ol className="list-decimal space-y-2 pl-5">
                <li>
                  Sul telefono installa <strong>MacroDroid</strong> dal Play Store e aprilo.
                </li>
                <li>
                  Tocca <em>Aggiungi macro</em>. Negli <strong>attivatori</strong> (Triggers), sezione <em>Chiamate</em>,
                  aggiungi questi quattro, ognuno con <em>Qualsiasi numero</em>:
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-200">
                    {TRIGGERS.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                  <span className="text-xs text-slate-400">Concedi i permessi che il telefono ti chiede.</span>
                </li>
                <li>
                  Nelle <strong>azioni</strong> (Actions) aggiungi <em>Richiesta HTTP</em> (HTTP Request), metodo{' '}
                  <strong>GET</strong>, e nel campo URL incolla questo indirizzo:
                  <div className="mt-1.5">
                    <CopyField value={url} />
                  </div>
                </li>
                <li>
                  Salva la macro con un nome a piacere, per esempio <em>CRM chiamate</em>.
                </li>
                <li>
                  Nelle impostazioni del telefono togli MacroDroid dal <strong>risparmio batteria</strong>, così non viene
                  fermato.
                </li>
              </ol>
              <p className="rounded-lg border border-amber-600/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-100">
                L&apos;indirizzo contiene il tuo codice personale: non condividerlo. Quando chiudi questa finestra non si
                vede più. Se lo perdi, rifai il collegamento.
              </p>
              <p className="text-xs text-slate-400">
                Per provare: fai o ricevi una chiamata, poi riapri questa finestra. Sotto &ldquo;Ultimo segnale&rdquo;
                vedrai se il telefono ha parlato con il CRM.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {enabled ? (
                <div className="space-y-1 rounded-lg border border-emerald-600/40 bg-emerald-950/40 px-3 py-2 text-emerald-100">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Collegamento attivo</span>
                    <button
                      type="button"
                      onClick={loadStatus}
                      disabled={checking}
                      className="inline-flex items-center gap-1 text-xs text-emerald-200 hover:text-white disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} /> Aggiorna
                    </button>
                  </div>
                  <div className="text-xs text-emerald-200/90">
                    {lastSignal ? (
                      <>
                        Ultimo segnale dal telefono: {when(lastSignal.at)}
                        {lastSignal.info ? ` · ${lastSignal.info}` : ''}
                      </>
                    ) : (
                      'Nessun segnale dal telefono finora. Fai una chiamata di prova e tocca Aggiorna.'
                    )}
                  </div>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={create}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {enabled ? 'Rifai il collegamento' : 'Crea il collegamento'}
                </button>
                {enabled && (
                  <button
                    type="button"
                    onClick={disable}
                    disabled={busy}
                    className="rounded-xl border border-slate-700 px-3.5 py-2 font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
                  >
                    Scollega
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? `oggi ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function minutes(sec: number) {
  if (!sec) return '';
  return sec < 60 ? `${sec} s` : `${Math.round(sec / 60)} min`;
}

/** Elenco delle chiamate arrivate dal telefono a cui manca l'esito. */
export function CallsToComplete() {
  const [items, setItems] = useState<ToComplete[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/integrations/phone-sync', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setItems(Array.isArray(data.toComplete) ? data.toComplete : []);
    } catch {
      // elenco facoltativo: se non arriva non si mostra
    }
  }, []);

  useEffect(() => {
    load();
    const onLogged = () => load();
    const onVisible = () => document.visibilityState === 'visible' && load();
    window.addEventListener(CALL_LOGGED_EVENT, onLogged);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(CALL_LOGGED_EVENT, onLogged);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  if (items.length === 0) return null;
  return (
    <section className="rounded-xl border border-amber-600/40 bg-amber-950/30 p-3">
      <h2 className="mb-2 text-sm font-semibold text-amber-100">
        {items.length === 1 ? '1 chiamata dal telefono' : `${items.length} chiamate dal telefono`}: com&apos;è andata?
      </h2>
      <ul className="space-y-1.5">
        {items.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => completePhoneCall({ ...c })}
              className="flex w-full items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2 text-left hover:border-amber-500/50"
            >
              {c.direction === 'inbound' ? (
                <PhoneIncoming className="h-4 w-4 shrink-0 text-emerald-400" aria-label="Ricevuta" />
              ) : (
                <PhoneOutgoing className="h-4 w-4 shrink-0 text-blue-400" aria-label="Fatta" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-100">{c.name}</span>
                <span className="block text-xs text-slate-400">
                  {c.direction === 'inbound' ? 'Ricevuta' : 'Fatta'} {when(c.calledAt)}
                  {minutes(c.durationSeconds) && ` · ${minutes(c.durationSeconds)}`}
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-200">Esito</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

