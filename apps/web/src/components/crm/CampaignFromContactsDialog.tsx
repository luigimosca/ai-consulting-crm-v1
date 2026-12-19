'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, Mail, Megaphone, MessageCircle, Phone, X } from 'lucide-react';
import { cn } from '@/lib/utils';

type Channel = 'whatsapp' | 'email' | 'phone_outreach';

const CHANNELS: Array<{ key: Channel; label: string; icon: React.ReactNode }> = [
  { key: 'whatsapp', label: 'WhatsApp', icon: <MessageCircle className="h-4 w-4 text-green-400" /> },
  { key: 'email', label: 'Email', icon: <Mail className="h-4 w-4 text-blue-300" /> },
  { key: 'phone_outreach', label: 'Telefonate', icon: <Phone className="h-4 w-4 text-emerald-300" /> },
];

const VARIABLES = [
  { key: '[Nome]', label: 'Nome', code: '{{contactName}}' },
  { key: '[Azienda]', label: 'Azienda', code: '{{companyName}}' },
  { key: '[Città]', label: 'Città', code: '{{city}}' },
];

/** "[Nome]" scritto dall'utente diventa il segnaposto che la campagna sostituisce per ogni contatto. */
function toPlaceholders(text: string): string {
  return VARIABLES.reduce((t, v) => t.replace(new RegExp(v.key.replace(/[[\]]/g, '\\$&'), 'gi'), v.code), text);
}

interface Result {
  campaignId: string;
  total: number;
  ready: number;
  waitingConsent: number;
  excludedNoConsent: number;
  excludedMissingContact: number;
}

/** Crea una campagna in bozza con i contatti scelti nella Rubrica. Non invia niente. */
export function CampaignFromContactsDialog({
  isOpen,
  onClose,
  contacts,
  suggestedName,
}: {
  isOpen: boolean;
  onClose: () => void;
  contacts: Array<{ leadId: string | null; companyId: string | null }>;
  suggestedName: string;
}) {
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(suggestedName);
      setChannel('whatsapp');
      setSubject('');
      setBody('');
      setError(null);
      setResult(null);
    }
  }, [isOpen, suggestedName]);

  if (!isOpen) return null;

  const insertVar = (v: string) => {
    const el = bodyRef.current;
    if (!el) return setBody((b) => b + v);
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + v + body.slice(end);
    setBody(next);
    window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + v.length, start + v.length);
    }, 0);
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/marketing/campaigns/from-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          channel,
          contentSubject: channel === 'email' ? toPlaceholders(subject) : undefined,
          contentBody: body.trim() ? toPlaceholders(body) : undefined,
          contacts,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Non sono riuscito a creare la campagna');
      setResult(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const needsMessage = channel !== 'phone_outreach';
  const canCreate = !!name.trim() && (!needsMessage || !!body.trim()) && (channel !== 'email' || !!subject.trim()) && contacts.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Crea campagna"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="mb-3 flex items-center gap-2">
          <Megaphone className="h-5 w-5 text-blue-300" />
          <h2 className="flex-1 text-lg font-semibold text-white">Crea campagna</h2>
          <button type="button" onClick={onClose} aria-label="Chiudi" className="rounded-md p-1 text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {result ? (
          <div className="space-y-3 text-sm text-slate-200">
            <p className="flex items-center gap-2 font-medium text-emerald-200">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" /> Campagna creata in bozza con {result.total}{' '}
              {result.total === 1 ? 'contatto' : 'contatti'}.
            </p>
            <ul className="space-y-1 text-slate-300">
              <li>Pronti da contattare: {result.ready}</li>
              {result.waitingConsent > 0 && (
                <li>
                  Consenso da chiedere: {result.waitingConsent}{' '}
                  <span className="text-slate-400">(sulla scheda, in “Messaggi delle campagne”)</span>
                </li>
              )}
              {result.excludedMissingContact > 0 && (
                <li>Esclusi perché manca {channel === 'email' ? "l'email" : 'il telefono'}: {result.excludedMissingContact}</li>
              )}
              {result.excludedNoConsent > 0 && <li>Esclusi perché non vogliono messaggi: {result.excludedNoConsent}</li>}
            </ul>
            <p className="text-xs text-slate-400">Non è stato inviato niente. Dalla pagina della campagna apri i messaggi uno per uno e li invii tu.</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                href={`/crm/marketing/campaigns/${result.campaignId}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500"
              >
                Apri la campagna
              </Link>
              <button type="button" onClick={onClose} className="rounded-lg border border-slate-700 px-3.5 py-2 text-sm text-slate-200 hover:bg-slate-800">
                Resta nella rubrica
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            <p className="text-sm text-slate-300">
              {contacts.length} {contacts.length === 1 ? 'contatto scelto' : 'contatti scelti'}. La campagna resta in bozza: non viene
              inviato niente.
            </p>

            <label className="block text-sm text-slate-200">
              <span className="mb-1 block font-medium">Nome della campagna</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </label>

            <div role="radiogroup" aria-label="Canale" className="space-y-1">
              <span className="block text-sm font-medium text-slate-200">Come li contatti</span>
              <div className="flex flex-wrap gap-2">
                {CHANNELS.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    role="radio"
                    aria-checked={channel === c.key}
                    onClick={() => setChannel(c.key)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm',
                      channel === c.key ? 'border-blue-500 bg-blue-500/20 text-white' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    )}
                  >
                    {c.icon} {c.label}
                  </button>
                ))}
              </div>
            </div>

            {channel === 'email' && (
              <label className="block text-sm text-slate-200">
                <span className="mb-1 block font-medium">Oggetto</span>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={200}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </label>
            )}

            <div className="space-y-1">
              <label htmlFor="campaign-body" className="block text-sm font-medium text-slate-200">
                {channel === 'phone_outreach' ? 'Cosa dire al telefono (facoltativo)' : 'Messaggio'}
              </label>
              <textarea
                id="campaign-body"
                ref={bodyRef}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={5}
                maxLength={5000}
                placeholder={channel === 'phone_outreach' ? 'Punti da toccare nella chiamata' : 'Ciao [Nome], …'}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                Inserisci:
                {VARIABLES.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => insertVar(v.key)}
                    className="rounded-full border border-slate-700 px-2 py-0.5 text-slate-200 hover:bg-slate-800"
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">Al posto di [Nome], [Azienda] e [Città] comparirà il dato di ogni contatto.</p>
            </div>

            {error && <p className="text-sm text-rose-300">{error}</p>}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={create}
                disabled={!canCreate || busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Crea la campagna in bozza
              </button>
              <button type="button" onClick={onClose} className="rounded-lg border border-slate-700 px-3.5 py-2 text-sm text-slate-200 hover:bg-slate-800">
                Annulla
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
