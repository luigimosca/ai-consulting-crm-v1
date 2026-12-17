'use client';

/**
 * "Aggiungi" della Rubrica: un contatto nuovo con i soli dati essenziali,
 * pensato per il telefono (es. subito dopo la chiamata di un numero sconosciuto).
 */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

const fieldCls =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none sm:text-sm';
const labelCls = 'mb-1 block text-sm font-medium text-slate-200';

export interface CreatedContact {
  leadId: string;
  name: string;
  phone: string;
  /** Solo se aperto dopo una chiamata: chi ha chiamato chi. */
  direction: 'inbound' | 'outbound';
}

export function QuickAddContact({
  isOpen,
  onClose,
  initialPhone = '',
  initialName = '',
  initialType = 'prospect',
  requireContact = true,
  fromCall = false,
  onCreated,
  onUseExisting,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialPhone?: string;
  /** Aperto dopo la chiamata di un numero sconosciuto: dopo il salvataggio chiede com'è andata. */
  fromCall?: boolean;
  onCreated: (c: CreatedContact) => void;
  initialName?: string;
  initialType?: 'prospect' | 'partner' | 'professionista';
  /** Telefono o email obbligatori (in Rubrica sì; nel progetto si possono aggiungere dopo). */
  requireContact?: boolean;
  /** Se il contatto c'è già: "Usa questo" invece di aprire la scheda (es. dal progetto). */
  onUseExisting?: (c: { leadId: string; name: string }) => void;
}) {
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [leadType, setLeadType] = useState<'prospect' | 'partner' | 'professionista'>(initialType);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<{ id: string; name: string } | null>(null);
  const [direction, setDirection] = useState<'inbound' | 'outbound'>('inbound');

  useEffect(() => {
    if (!isOpen) return;
    setName(initialName);
    setCompany('');
    setEmail('');
    setLeadType(initialType);
    setPhone(initialPhone);
    setError(null);
    setExisting(null);
    setDirection('inbound');
  }, [isOpen, initialPhone, initialName, initialType]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    const c = company.trim();
    if (!n && !c) {
      setError('Scrivi almeno il nome o l’azienda.');
      return;
    }
    if (requireContact && !phone.trim() && !email.trim()) {
      setError('Serve un telefono o un’email per ricontattarlo.');
      return;
    }
    setSaving(true);
    setError(null);
    setExisting(null);
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: c || n,
          contactName: n || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          leadType,
          source: 'referral',
          nextAction: null,
          nextActionDate: null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossibile salvare il contatto');
      if (data.alreadyExists) {
        setExisting({ id: data.lead?.id, name: data.lead?.companyName || c || n });
        return;
      }
      const label = n && c && n !== c ? `${n} · ${c}` : c || n;
      onCreated({ leadId: data.lead?.id, name: label, phone: phone.trim(), direction });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Nuovo contatto"
      description={fromCall ? 'Salva chi ti ha appena chiamato. Il resto lo completi dopo dalla scheda.' : 'Bastano il nome e un modo per ricontattarlo.'}
    >
      <form onSubmit={submit} className="space-y-3 pt-1">
        {error && (
          <div role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-sm text-rose-100">
            {error}
          </div>
        )}
        {existing && (
          <div role="alert" className="rounded-lg border border-amber-600/60 bg-amber-950/50 px-3 py-2 text-sm text-amber-100">
            &ldquo;{existing.name}&rdquo; è già nel CRM.{' '}
            {existing.id && onUseExisting && (
              <button
                type="button"
                onClick={() => onUseExisting({ leadId: existing.id, name: existing.name })}
                className="mr-2 font-semibold underline"
              >
                Usa questo
              </button>
            )}
            {existing.id && (
              <Link href={`/crm/leads/${existing.id}`} className="font-semibold underline">
                Apri la scheda
              </Link>
            )}
          </div>
        )}
        <div role="radiogroup" aria-label="Tipo di contatto" className="grid grid-cols-3 gap-2">
          {(
            [
              { key: 'prospect', label: 'Prospect', hint: 'Possibile cliente' },
              { key: 'partner', label: 'Partner', hint: 'Ci porta clienti' },
              { key: 'professionista', label: 'Professionista', hint: 'Avvocato, commercialista…' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={leadType === t.key}
              onClick={() => setLeadType(t.key)}
              className={cn(
                'rounded-lg border px-3 py-2 text-left',
                leadType === t.key ? 'border-blue-500 bg-blue-500/15' : 'border-slate-700 hover:bg-slate-800'
              )}
            >
              <span className="block text-sm font-medium text-slate-100">{t.label}</span>
              <span className="block text-xs text-slate-400">{t.hint}</span>
            </button>
          ))}
        </div>
        <div>
          <label htmlFor="qa-name" className={labelCls}>
            Nome e cognome
          </label>
          <input id="qa-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className={fieldCls} />
        </div>
        <div>
          <label htmlFor="qa-company" className={labelCls}>
            Azienda o studio <span className="font-normal text-slate-400">(se c’è)</span>
          </label>
          <input id="qa-company" value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="off" className={fieldCls} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="qa-phone" className={labelCls}>
              Telefono
            </label>
            <input id="qa-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+39 …" className={fieldCls} />
          </div>
          <div>
            <label htmlFor="qa-email" className={labelCls}>
              Email
            </label>
            <input id="qa-email" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} className={fieldCls} />
          </div>
        </div>
        {fromCall && (
          <div role="radiogroup" aria-label="Chi ha chiamato" className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
            <span>La chiamata:</span>
            {(
              [
                { key: 'inbound', label: 'l’ho ricevuta' },
                { key: 'outbound', label: 'l’ho fatta io' },
              ] as const
            ).map((d) => (
              <button
                key={d.key}
                type="button"
                role="radio"
                aria-checked={direction === d.key}
                onClick={() => setDirection(d.key)}
                className={cn(
                  'rounded-full border px-3 py-1',
                  direction === d.key ? 'border-blue-500 bg-blue-500/20 text-white' : 'border-slate-700 hover:bg-slate-800'
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">
            Annulla
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {fromCall ? 'Salva e dai l’esito' : 'Salva'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
