'use client';

/**
 * Collegamento col telefono Android (app MacroDroid) e chiamate a cui manca l'esito.
 * Vedi lib/phone-sync.ts per come il CRM riceve le chiamate.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, PhoneIncoming, PhoneOutgoing, Smartphone } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { CALL_LOGGED_EVENT, completePhoneCall } from '@/components/crm/CallTracker';

type Urls = { incoming: string; outgoing: string; ended: string; missed: string };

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

const STEPS: Array<{ key: keyof Urls; trigger: string; name: string }> = [
  { key: 'incoming', trigger: 'Chiamata in arrivo (Call Incoming)', name: 'CRM 1 - In arrivo' },
  { key: 'outgoing', trigger: 'Chiamata in uscita (Call Outgoing)', name: 'CRM 2 - In uscita' },
  { key: 'ended', trigger: 'Chiamata terminata (Call Ended), qualsiasi', name: 'CRM 3 - Fine' },
  { key: 'missed', trigger: 'Chiamata persa (Call Missed)', name: 'CRM 4 - Persa' },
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
  const [urls, setUrls] = useState<Urls | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openDialog = async () => {
    setOpen(true);
    setError(null);
    try {
      const res = await fetch('/api/integrations/phone-sync', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Impossibile leggere lo stato');
      setEnabled(!!data.enabled);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const create = async () => {
    if (enabled && !window.confirm('Il collegamento attuale smetterà di funzionare e andrà rifatto sul telefono. Continuare?')) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/integrations/phone-sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Collegamento non riuscito');
      setUrls(data.urls);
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
      setUrls(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setOpen(false);
    setUrls(null); // gli indirizzi contengono il codice: non restano a schermo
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
          ) : urls ? (
            <div className="space-y-3">
              <ol className="list-decimal space-y-1.5 pl-5">
                <li>
                  Sul telefono installa <strong>MacroDroid</strong> dal Play Store e aprilo. Concedi il permesso sul
                  telefono quando te lo chiede.
                </li>
                <li>
                  Crea le 4 macro qui sotto. Per ognuna: <em>Aggiungi macro</em> → scegli l&apos;<strong>attivatore</strong>{' '}
                  indicato → come <strong>azione</strong> scegli <em>Richiesta HTTP</em> (metodo GET) → incolla
                  l&apos;indirizzo nel campo URL → salva con il nome indicato.
                </li>
                <li>
                  Lascia scritto <span className="font-mono">{'{call_number}'}</span> com&apos;è: al suo posto MacroDroid
                  mette il numero della chiamata.
                </li>
              </ol>
              {STEPS.map((s, i) => (
                <div key={s.key} className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <div className="text-slate-100">
                    <span className="font-semibold">Macro {i + 1}</span> · attivatore: {s.trigger}
                  </div>
                  <div className="text-xs text-slate-500">Nome: {s.name}</div>
                  <CopyField value={urls[s.key]} />
                </div>
              ))}
              <p className="rounded-lg border border-amber-600/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-100">
                Questi indirizzi contengono il tuo codice personale: non condividerli. Quando chiudi questa finestra non
                si vedono più. Se li perdi, crea un nuovo collegamento.
              </p>
              <p className="text-xs text-slate-400">
                Per provare: fatti chiamare da un numero che è nel CRM. Dopo la chiamata lo trovi nella scheda e in cima alla
                Rubrica, tra le chiamate a cui dare l&apos;esito.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {enabled ? (
                <p className="rounded-lg border border-emerald-600/40 bg-emerald-950/40 px-3 py-2 text-emerald-100">
                  Il telefono è collegato.
                </p>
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

