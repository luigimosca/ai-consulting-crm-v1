'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FolderOpen, HardDrive, Loader2 } from 'lucide-react';

interface Status {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
  lastError: string | null;
  rootFolderUrl: string | null;
  canManage: boolean;
  localDocs: number;
}

const RESULT: Record<string, string> = {
  connected: 'Google Drive collegato.',
  cancelled: 'Collegamento annullato.',
  scope: 'Su Google vanno lasciate tutte e due le spunte. Riprova.',
  admin_only: 'Solo un amministratore può collegare Google Drive.',
  not_configured: 'L’accesso Google non è configurato sul server.',
  failed: 'Collegamento non riuscito. Riprova.',
  state: 'Collegamento scaduto. Riprova.',
  session: 'Sessione cambiata durante il collegamento. Riprova.',
};

/** Collegamento del team a Google Drive: stato, collega/ricollega, sposta i vecchi file, scollega. */
export function GoogleDrivePanel() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch('/api/integrations/google-drive', { cache: 'no-store' });
    if (r.ok) setS(await r.json());
  }, []);

  useEffect(() => {
    load();
    const p = new URLSearchParams(window.location.search);
    const r = p.get('googleDrive');
    if (r && RESULT[r]) {
      setMsg(RESULT[r]);
      p.delete('googleDrive');
      window.history.replaceState(null, '', window.location.pathname + (p.toString() ? `?${p}` : ''));
    }
  }, [load]);

  if (!s || (!s.connected && !s.canManage)) return null;

  const connect = () => {
    window.location.href = `/api/auth/google/drive?redirect=${encodeURIComponent(window.location.pathname)}`;
  };
  const moveAll = async () => {
    setBusy('move');
    const r = await fetch('/api/integrations/google-drive', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    setBusy(null);
    setMsg(r.ok ? (d.failed?.length ? `Spostati ${d.moved} di ${d.total}. Non riusciti: ${d.failed.join(', ')}` : `Spostati su Drive ${d.moved} documenti.`) : d.error || 'Non riuscito');
    load();
  };
  const disconnect = async () => {
    if (!window.confirm('Scollegare Google Drive? I file restano sul Drive; il CRM non li mostrerà più finché non lo ricolleghi.')) return;
    setBusy('off');
    await fetch('/api/integrations/google-drive', { method: 'DELETE' });
    setBusy(null);
    setMsg('Google Drive scollegato.');
    load();
  };
  const btn = 'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm disabled:opacity-60';

  return (
    <section aria-label="Google Drive" className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2">
          <HardDrive className="mt-0.5 h-5 w-5 text-amber-300" />
          <div>
            <h2 className="text-sm font-semibold text-white">Google Drive</h2>
            <p className="text-xs text-slate-400">
              {s.connected
                ? `Collegato${s.googleEmail ? ` (${s.googleEmail})` : ''}. Ogni progetto e scheda ha la sua cartella in “CRM” sul Drive.`
                : s.needsReconnect
                  ? 'Il collegamento è scaduto: ricollegalo.'
                  : 'Non collegato: i documenti restano solo nel CRM.'}
            </p>
          </div>
        </div>
        {s.canManage && (
          <div className="flex flex-wrap gap-2">
            {s.connected && s.rootFolderUrl && (
              <a href={s.rootFolderUrl} target="_blank" rel="noreferrer" className={`${btn} border-slate-700 text-slate-200 hover:bg-slate-800`}>
                <FolderOpen className="h-4 w-4 text-amber-300" /> Apri cartella CRM
              </a>
            )}
            {!s.connected && (
              <button type="button" onClick={connect} disabled={!s.configured} className={`${btn} border-blue-600/60 bg-blue-600/15 text-blue-100 hover:bg-blue-600/25`}>
                {s.needsReconnect ? 'Ricollega Google Drive' : 'Collega Google Drive'}
              </button>
            )}
            {s.connected && s.localDocs > 0 && (
              <button type="button" onClick={moveAll} disabled={!!busy} className={`${btn} border-amber-700/60 text-amber-100 hover:bg-amber-950/40`}>
                {busy === 'move' && <Loader2 className="h-4 w-4 animate-spin" />} Sposta su Drive i {s.localDocs} documenti già caricati
              </button>
            )}
            {s.connected && (
              <button type="button" onClick={disconnect} disabled={!!busy} className={`${btn} border-slate-700 text-slate-400 hover:text-rose-200`}>
                Scollega
              </button>
            )}
          </div>
        )}
      </div>
      {s.connected && (
        <p className="text-xs text-slate-500">
          Su Drive puoi rinominare o spostare le cartelle e metterci dentro anche cartelle già esistenti (es. “commercialista/2025”): il CRM le mostra lo stesso.
        </p>
      )}
      {msg && <p role="status" className="rounded-lg border border-blue-700/50 bg-blue-950/40 px-3 py-2 text-xs text-blue-100">{msg}</p>}
    </section>
  );
}
