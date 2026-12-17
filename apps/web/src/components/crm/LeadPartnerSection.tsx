'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Handshake, Loader2, Pencil, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCentsToCurrency } from '@/lib/money';

const STATUS_LABELS: Record<string, string> = {
  nuovo: 'Nuovo',
  arricchito: 'Nuovo',
  in_contatto: 'In contatto',
  qualificato: 'Qualificato',
  proposta: 'Proposta',
  convertito: 'Cliente',
  perso: 'Perso',
};

interface LeadLike {
  id: string;
  leadType?: 'prospect' | 'partner' | 'professionista';
  referredByLeadId?: string | null;
  referrer?: { id: string; companyName: string; contactName: string | null } | null;
  referrals?: Array<{ id: string; companyName: string; contactName: string | null; status: string; estimatedValue: number | null }>;
}

/** Tipo (prospect/partner), "Segnalato da" e, per i partner, i prospect che ci hanno portato. */
export function LeadPartnerSection({ lead, onLeadChange }: { lead: LeadLike; onLeadChange: (lead: any) => void }) {
  const [editing, setEditing] = useState(false);
  const [options, setOptions] = useState<Array<{ id: string; companyName: string; contactName: string | null; leadType?: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isPartner = lead.leadType === 'partner';

  useEffect(() => {
    if (!editing || options.length) return;
    fetch(`/api/leads?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { leads: [] }))
      .then((d) =>
        setOptions(
          (d.leads || [])
            .filter((l: any) => l.id !== lead.id && l.referredByLeadId !== lead.id)
            .sort((a: any, b: any) =>
              a.leadType === b.leadType ? a.companyName.localeCompare(b.companyName, 'it') : a.leadType === 'partner' ? -1 : 1
            )
        )
      )
      .catch(() => {});
  }, [editing, options.length, lead.id]);

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Salvataggio non riuscito');
      onLeadChange(data.lead);
      setEditing(false);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const partners = options.filter((o) => o.leadType === 'partner');
  const others = options.filter((o) => o.leadType !== 'partner');
  const referrals = lead.referrals || [];
  const won = referrals.filter((r) => r.status === 'convertito').length;
  const inPlay = referrals.filter((r) => r.status !== 'perso').reduce((s, r) => s + (r.estimatedValue || 0), 0);

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/40 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-400">Tipo:</span>
        <div role="radiogroup" aria-label="Tipo di contatto" className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
          {(
            [
              { key: 'prospect', label: 'Prospect' },
              { key: 'partner', label: 'Partner' },
              { key: 'professionista', label: 'Professionista' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={(lead.leadType || 'prospect') === t.key}
              disabled={saving}
              onClick={() => (lead.leadType || 'prospect') !== t.key && save({ leadType: t.key })}
              className={cn(
                'rounded-md px-3 py-1 text-sm',
                (lead.leadType || 'prospect') === t.key
                  ? t.key === 'partner'
                    ? 'bg-violet-600 text-white'
                    : t.key === 'professionista'
                      ? 'bg-amber-600 text-white'
                      : 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {!editing ? (
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 sm:ml-2">
            <span className="text-slate-400">Segnalato da:</span>
            {lead.referrer ? (
              <Link href={`/crm/leads/${lead.referrer.id}`} className="truncate text-violet-200 hover:text-white">
                {lead.referrer.companyName}
                {lead.referrer.contactName ? ` · ${lead.referrer.contactName}` : ''}
              </Link>
            ) : (
              <span className="text-slate-500">nessuno</span>
            )}
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-slate-300 hover:bg-slate-800"
              aria-label="Cambia chi l'ha segnalato"
            >
              <Pencil className="h-3 w-3" /> Cambia
            </button>
          </span>
        ) : (
          <span className="flex w-full items-center gap-2 sm:ml-2 sm:w-auto">
            <select
              aria-label="Segnalato da"
              autoFocus
              defaultValue={lead.referredByLeadId || ''}
              disabled={saving}
              onChange={(e) => save({ referredByLeadId: e.target.value || null })}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 sm:w-72"
            >
              <option value="">Nessuno</option>
              {partners.length > 0 && (
                <optgroup label="Partner">
                  {partners.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.companyName}
                      {o.contactName ? ` · ${o.contactName}` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
              {others.length > 0 && (
                <optgroup label="Altri prospect e clienti">
                  {others.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.companyName}
                      {o.contactName ? ` · ${o.contactName}` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
            ) : (
              <button type="button" onClick={() => setEditing(false)} aria-label="Annulla" className="rounded-md p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            )}
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}

      {(isPartner || referrals.length > 0) && (
        <div className="space-y-2 border-t border-slate-800 pt-3">
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-200">
            <Handshake className="h-4 w-4 text-violet-300" />
            {referrals.length ? (
              <>
                Ci ha portato <strong>{referrals.length}</strong> prospect
                {won ? <>, {won} diventati clienti</> : null}
                {inPlay ? <span className="text-slate-400"> · in gioco {formatCentsToCurrency(inPlay)}</span> : null}
              </>
            ) : (
              <span className="text-slate-400">
                Nessun prospect segnalato ancora. Quando crei un prospect che ti presenta, scegli questo partner in “Segnalato da”.
              </span>
            )}
          </p>
          {referrals.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {referrals.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/crm/leads/${r.id}`}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-sm text-slate-100 hover:border-slate-500"
                  >
                    {r.companyName}
                    <span
                      className={cn(
                        'rounded-full px-1.5 text-xs',
                        r.status === 'convertito'
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : r.status === 'perso'
                            ? 'bg-slate-700 text-slate-300'
                            : 'bg-blue-500/20 text-blue-200'
                      )}
                    >
                      {STATUS_LABELS[r.status] || r.status}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
