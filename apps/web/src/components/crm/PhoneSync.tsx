'use client';

/**
 * Collegamento col telefono Android (app MacroDroid) e chiamate a cui manca l'esito.
 * Vedi lib/phone-sync.ts per come il CRM riceve le chiamate.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Loader2, PhoneIncoming, PhoneOutgoing, RefreshCw, Smartphone } from 'lucide-react';
import { useRouter } from 'next/navigation';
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
  directionKnown?: boolean;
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

/** Facoltativo: una seconda macro apre il CRM sull'esito appena finisce una chiamata. */
function OpenAfterCallHelp({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  if (!origin) return null;
  return (
    <details open={defaultOpen} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
      <summary className="cursor-pointer font-semibold text-slate-100">Facoltativo: apri il CRM a fine chiamata</summary>
      <div className="mt-2 space-y-2">
        <p>
          Appena finisce una chiamata con un contatto del CRM, si apre da solo il CRM con la domanda &ldquo;com&apos;è
          andata?&rdquo;. Se il numero non è nel CRM, ti propone di aggiungerlo con il numero già scritto.
        </p>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            In MacroDroid crea una <strong>seconda macro</strong>, per esempio <em>CRM esito</em>.
          </li>
          <li>
            In <strong>Eventi</strong> aggiungi solo <em>Chiamata terminata</em>, con <em>Qualsiasi numero</em>.
          </li>
          <li>
            In <strong>Azioni</strong> aggiungi <em>Apri sito web</em> e incolla questo indirizzo (lascia spenta
            l&apos;opzione &ldquo;HTTP GET&rdquo;, così si apre la pagina):
            <div className="mt-1.5">
              <CopyField value={`${origin}/crm/contacts?${LAST_CALL_PARAM}=ultima&${LAST_NUMBER_PARAM}={call_number}`} />
            </div>
          </li>
          <li>Salva. Questo indirizzo non contiene codici: se lo apri senza essere entrato nel CRM, ti chiede di accedere.</li>
        </ol>
      </div>
    </details>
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
                  Tocca <em>Aggiungi macro</em>. Nella sezione <strong>Eventi</strong>, tra quelli delle chiamate,
                  aggiungi questi quattro, ognuno con <em>Qualsiasi numero</em>:
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-200">
                    {TRIGGERS.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                  <span className="text-xs text-slate-400">Concedi i permessi che il telefono ti chiede.</span>
                </li>
                <li>
                  Nella sezione <strong>Azioni</strong> aggiungi <em>Richiesta HTTP</em> (HTTP Request), metodo{' '}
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
              <OpenAfterCallHelp />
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
              {enabled && <OpenAfterCallHelp />}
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

/** Parametro con cui MacroDroid apre il CRM a fine chiamata: /crm/contacts?esito=ultima */
export const LAST_CALL_PARAM = 'esito';
/** Numero della chiamata appena finita, messo da MacroDroid: serve a proporre di aggiungerlo se non è nel CRM. */
export const LAST_NUMBER_PARAM = 'numero';
/** Solo le chiamate finite da poco: l'apertura automatica non deve riproporre quelle vecchie. */
const RECENT_END_MS = 15 * 60 * 1000;

/** Solo cifre, senza prefisso italiano. */
function digitsOnly(v: string): string {
  let d = v.replace(/\D/g, '');
  if (d.startsWith('0039')) d = d.slice(4);
  else if (d.startsWith('39') && d.length >= 11) d = d.slice(2);
  return d;
}

/** Chiamata da completare (dal telefono o ricostruita dal numero). */
export type CallToOpen = Omit<ToComplete, 'id'>;

/** Pagina della scheda a cui appartiene la chiamata. */
function cardHref(call: { leadId: string | null; companyId: string | null }): string | null {
  if (call.leadId) return `/crm/leads/${call.leadId}`;
  if (call.companyId) return `/crm/companies/${call.companyId}`;
  return null;
}

function latestJustEnded(items: ToComplete[], number = ''): ToComplete | null {
  const now = Date.now();
  // Se il telefono ha detto il numero, conta solo la chiamata con quel numero
  const wanted = number ? digitsOnly(number) : '';
  const recent = items
    .filter((c) => !wanted || (c.phone && digitsOnly(c.phone) === wanted))
    .map((c) => {
      const start = new Date(c.calledAt).getTime();
      const end = start + (c.durationSeconds || 0) * 1000;
      // una fine nel futuro vuol dire durata non misurata (scritta a parte): conta l'inizio
      return { c, start, end: end > now ? start : end };
    })
    .filter((x) => now - x.end <= RECENT_END_MS)
    .sort((a, b) => b.end - a.end || b.start - a.start);
  return recent[0]?.c || null;
}

/** Elenco delle chiamate arrivate dal telefono a cui manca l'esito. */
export function CallsToComplete({
  isKnownNumber,
  onUnknownNumber,
  onKnownNumberNoCall,
}: {
  /** true/false se il numero è (o no) nel CRM; null se la rubrica non è ancora caricata. */
  isKnownNumber?: (phone: string) => boolean | null;
  /** La chiamata appena finita era con un numero che non è nel CRM. */
  onUnknownNumber?: (phone: string, endedAt: string) => void;
  /** Il numero è nel CRM ma la chiamata non è arrivata dal telefono: dati per chiedere lo stesso l'esito. */
  onKnownNumberNoCall?: (phone: string, endedAt: string) => CallToOpen | null;
} = {}) {
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  /** A fine chiamata apre la scheda del contatto e sopra la finestra dell'esito. */
  const openOnCard = useCallback((call: CallToOpen) => {
    // Ricostruita dal numero: se il telefono ha mandato inizio e fine, si sa chi ha chiamato e quanto è durata
    const u = unmatchedRef.current;
    if (call.directionKnown === false && u) {
      const sameNumber = !u.numberDigits || !call.phone || digitsOnly(call.phone).endsWith(digitsOnly(u.numberDigits)) || digitsOnly(u.numberDigits).endsWith(digitsOnly(call.phone));
      if (sameNumber) {
        call = { ...call, direction: u.direction, directionKnown: true, durationSeconds: u.durationSeconds, calledAt: u.startedAt };
        unmatchedRef.current = null;
        fetch('/api/integrations/phone-sync?unmatched=1', { method: 'DELETE' }).catch(() => {});
      }
    }
    const href = cardHref(call);
    if (href) routerRef.current.push(href);
    completePhoneCall({ ...call });
  }, []);
  const [items, setItems] = useState<ToComplete[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  // Letto una volta sola: in sviluppo React esegue l'effetto due volte
  const autoOpenRef = useRef<boolean | null>(null);
  const numberRef = useRef<string>('');
  const cbRef = useRef({ isKnownNumber, onUnknownNumber, onKnownNumberNoCall });
  cbRef.current = { isKnownNumber, onUnknownNumber, onKnownNumberNoCall };

  // Chiamata finita che il server non ha collegato (numero arrivato male): verso e durata
  const unmatchedRef = useRef<{ direction: 'inbound' | 'outbound'; startedAt: string; durationSeconds: number; numberDigits: string } | null>(null);
  const fetchItems = useCallback(async (): Promise<ToComplete[] | null> => {
    try {
      const res = await fetch('/api/integrations/phone-sync', { cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      unmatchedRef.current = data.lastUnmatched || null;
      return Array.isArray(data.toComplete) ? data.toComplete : [];
    } catch {
      return null; // elenco facoltativo: se non arriva non si mostra
    }
  }, []);

  const load = useCallback(async () => {
    const list = await fetchItems();
    if (list) setItems(list);
  }, [fetchItems]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (autoOpenRef.current === null) {
      autoOpenRef.current = params.get(LAST_CALL_PARAM) === 'ultima';
      // Numero nascosto o testo di MacroDroid non sostituito: nessun numero
      const raw = (params.get(LAST_NUMBER_PARAM) || '').replace(/[^\d+]/g, '');
      numberRef.current = autoOpenRef.current && raw.replace(/\D/g, '').length >= 6 ? raw : '';
    }
    const autoOpen = autoOpenRef.current;
    let cancelled = false;

    if (autoOpen) {
      const endedAt = new Date().toISOString();
      // Toglie i parametri: ricaricando la pagina non si riapre
      params.delete(LAST_CALL_PARAM);
      params.delete(LAST_NUMBER_PARAM);
      const qs = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
      (async () => {
        // Il telefono avvisa il CRM e apre la pagina quasi insieme: aspetta qualche secondo che la chiamata arrivi
        // Fino a ~25 secondi: se il server si stava riaccendendo, la chiamata arriva in ritardo
        for (let i = 0; i < 14 && !cancelled; i++) {
          const list = await fetchItems();
          if (cancelled) return;
          if (list) setItems(list);
          const num = numberRef.current;
          const { isKnownNumber: known, onUnknownNumber: onUnknown, onKnownNumberNoCall: onKnown } = cbRef.current;
          // Un numero che non è nel CRM non arriverà mai: inutile aspettare
          if (num && onUnknown && known?.(num) === false) {
            autoOpenRef.current = false;
            onUnknown(num, endedAt);
            return;
          }
          const last = list ? latestJustEnded(list, num) : null;
          if (last) {
            autoOpenRef.current = false;
            openOnCard(last);
            return;
          }
          // Numero in rubrica: dopo qualche secondo si apre lo stesso la scheda (il server può
          // aver perso la chiamata mentre si riaccendeva), senza far aspettare 20 secondi
          if (num && onKnown && known?.(num) === true && i >= 4) {
            const call = onKnown(num, endedAt);
            if (call) {
              autoOpenRef.current = false;
              openOnCard(call);
              return;
            }
          }
          await new Promise((r) => setTimeout(r, 1500));
        }
        if (cancelled) return;
        autoOpenRef.current = false;
        const num = numberRef.current;
        const { isKnownNumber: known, onUnknownNumber: onUnknown, onKnownNumberNoCall: onKnown } = cbRef.current;
        if (num && onUnknown && known?.(num) === false) onUnknown(num, endedAt);
        const call = num && onKnown ? onKnown(num, endedAt) : null;
        if (call) openOnCard(call);
        else setNotice(num ? "Nessuna chiamata da completare: ha già l'esito." : "Nessuna chiamata da completare: il numero non è nel CRM oppure la chiamata ha già l'esito.");
      })();
    } else {
      load();
    }

    const onLogged = () => load();
    const onVisible = () => document.visibilityState === 'visible' && load();
    window.addEventListener(CALL_LOGGED_EVENT, onLogged);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener(CALL_LOGGED_EVENT, onLogged);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, fetchItems, openOnCard]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 8000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const noticeBox = notice ? (
    <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-300">
      <span>{notice}</span>
      <button type="button" onClick={() => setNotice(null)} className="shrink-0 text-xs font-semibold text-slate-400 hover:text-white">
        Chiudi
      </button>
    </div>
  ) : null;

  if (items.length === 0) return noticeBox;
  return (
    <>
      {noticeBox}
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
    </>
  );
}

