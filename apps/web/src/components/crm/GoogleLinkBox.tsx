'use client';

import React, { useState } from 'react';
import { ContactPicker } from '@/components/crm/ContactPicker';

/** Collega un evento del Google Calendar a una scheda: diventa un appuntamento del CRM, nessuna email agli invitati. */
export function GoogleLinkBox({
  googleEventId,
  onLinked,
  startOpen = false,
  onCancel,
}: {
  googleEventId: string;
  onLinked: () => void;
  startOpen?: boolean;
  onCancel?: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const link = async (c: { leadId: string | null; companyId: string | null; name: string }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/activities/calendar/link-google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ googleEventId, leadId: c.leadId, companyId: c.leadId ? null : c.companyId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Collegamento non riuscito');
      onLinked();
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500"
      >
        Collega a una scheda del CRM
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-blue-800/50 bg-blue-950/20 p-3">
      <p className="text-xs text-slate-300">
        Scegli la persona: l&apos;evento finisce nello storico della sua scheda. Su Google resta tutto uguale (stesso link e invitati), nessuna email.
      </p>
      {busy ? (
        <p className="text-sm text-slate-300">Collego…</p>
      ) : (
        <ContactPicker autoFocus placeholder="Chi è? Cerca nel CRM o in Google…" onPick={link} />
      )}
      {error && <p className="text-xs text-rose-300">{error}</p>}
      <button type="button" onClick={() => (onCancel ? onCancel() : setOpen(false))} className="text-xs text-slate-400 underline hover:text-white">
        Annulla
      </button>
    </div>
  );
}
