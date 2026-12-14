'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { FileText, Link2, Plus, Unlink, Loader2 } from 'lucide-react';
import { formatCentsToCurrency } from '@/lib/money';
import { cn } from '@/lib/utils';

export const QUOTE_STATUS: Record<string, { label: string; cls: string }> = {
  bozza: { label: 'Bozza', cls: 'bg-slate-700/60 text-slate-200 border-slate-600' },
  in_approvazione_interna: { label: 'In approvazione', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/40' },
  approvato_internamente: { label: 'Approvato', cls: 'bg-blue-500/15 text-blue-200 border-blue-500/40' },
  inviato: { label: 'Inviato al cliente', cls: 'bg-purple-500/15 text-purple-200 border-purple-500/40' },
  accettato: { label: 'Accettato', cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40' },
  rifiutato: { label: 'Rifiutato', cls: 'bg-rose-500/15 text-rose-200 border-rose-500/40' },
  scaduto: { label: 'Scaduto', cls: 'bg-slate-700/60 text-slate-300 border-slate-600' },
};

export function QuoteStatusBadge({ status }: { status: string }) {
  const s = QUOTE_STATUS[status] || { label: status, cls: 'bg-slate-700/60 text-slate-200 border-slate-600' };
  return <span className={cn('inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium', s.cls)}>{s.label}</span>;
}

interface QuoteRow {
  id: string;
  quoteNumber: string;
  title: string;
  status: string;
  totalAmount: number;
  validUntil: string | null;
  projectId: string | null;
  createdAt: string;
}

interface Props {
  projectId: string;
  leadId?: string | null;
  companyId?: string | null;
  clientName?: string | null;
  onCountChange?: (n: number) => void;
  onError?: (msg: string) => void;
}

export function ProjectQuotesPanel({ projectId, leadId, companyId, clientName, onCountChange, onError }: Props) {
  const [rows, setRows] = useState<QuoteRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/quotes?projectId=${encodeURIComponent(projectId)}&t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Errore caricamento preventivi');
      setRows(data.quotes || []);
    } catch (e: any) {
      setRows([]);
      onError?.(e.message);
    }
  }, [projectId, onError]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (rows) onCountChange?.(rows.filter((q) => q.projectId === projectId).length);
  }, [rows, projectId, onCountChange]);

  const link = async (quoteId: string, target: string | null) => {
    setBusyId(quoteId);
    try {
      const res = await fetch(`/api/quotes/${quoteId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'link_project', projectId: target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossibile aggiornare il collegamento');
      await load();
    } catch (e: any) {
      onError?.(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const params = new URLSearchParams({ new: '1', projectId });
  if (leadId) params.set('leadId', leadId);
  const newHref = `/crm/quotes?${params.toString()}`;

  const linked = (rows || []).filter((q) => q.projectId === projectId);
  const client = (rows || []).filter((q) => q.projectId !== projectId);
  const total = linked.filter((q) => q.status === 'accettato').reduce((s, q) => s + (q.totalAmount || 0), 0);
  const open = linked
    .filter((q) => ['bozza', 'in_approvazione_interna', 'approvato_internamente', 'inviato'].includes(q.status))
    .reduce((s, q) => s + (q.totalAmount || 0), 0);

  const renderRow = (q: QuoteRow, isLinked: boolean) => (
    <li key={q.id} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-slate-800/40">
      <FileText className="h-4 w-4 text-slate-400 shrink-0" />
      <Link href={`/crm/quotes/${q.id}`} className="min-w-0 flex-1 group">
        <div className="text-sm font-medium text-slate-100 group-hover:text-blue-300 truncate">{q.title}</div>
        <div className="text-xs text-slate-400">
          {q.quoteNumber}
          {q.validUntil ? ` · valido fino al ${new Date(`${q.validUntil.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT')}` : ''}
        </div>
      </Link>
      <QuoteStatusBadge status={q.status} />
      <span className="w-28 text-right text-sm font-semibold tabular-nums text-slate-100">{formatCentsToCurrency(q.totalAmount || 0)}</span>
      <button
        type="button"
        disabled={busyId === q.id}
        onClick={() => link(q.id, isLinked ? null : projectId)}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50',
          isLinked
            ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
            : 'border-blue-500/50 text-blue-200 hover:bg-blue-500/10'
        )}
        title={isLinked ? 'Scollega da questo progetto' : 'Collega a questo progetto'}
      >
        {busyId === q.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isLinked ? <Unlink className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
        {isLinked ? 'Scollega' : 'Collega'}
      </button>
    </li>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-1.5 text-slate-200">
            Accettati: <strong className="text-emerald-300 tabular-nums">{formatCentsToCurrency(total)}</strong>
          </span>
          <span className="rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-1.5 text-slate-200">
            In trattativa: <strong className="text-amber-200 tabular-nums">{formatCentsToCurrency(open)}</strong>
          </span>
        </div>
        <Link
          href={newHref}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500"
        >
          <Plus className="h-4 w-4" /> Nuovo preventivo
        </Link>
      </div>

      {rows === null ? (
        <div className="flex items-center gap-2 text-sm text-slate-300 py-6">
          <Loader2 className="h-4 w-4 animate-spin" /> Caricamento preventivi…
        </div>
      ) : (
        <>
          <section className="rounded-xl border border-slate-800 bg-slate-900/50">
            <header className="px-4 py-2.5 border-b border-slate-800 text-sm font-semibold text-slate-200">
              Preventivi di questo progetto ({linked.length})
            </header>
            {linked.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-300">
                Nessun preventivo collegato. Creane uno con <strong>Nuovo preventivo</strong>
                {client.length > 0 ? ' oppure collega uno di quelli del cliente qui sotto.' : '.'}
              </p>
            ) : (
              <ul className="divide-y divide-slate-800">{linked.map((q) => renderRow(q, true))}</ul>
            )}
          </section>

          {client.length > 0 && (
            <section className="rounded-xl border border-slate-800 bg-slate-900/30">
              <header className="px-4 py-2.5 border-b border-slate-800 text-sm font-semibold text-slate-300">
                Altri preventivi {clientName ? `di ${clientName}` : 'dello stesso cliente'} ({client.length})
              </header>
              <ul className="divide-y divide-slate-800">{client.map((q) => renderRow(q, false))}</ul>
            </section>
          )}

          {!leadId && !companyId && (
            <p className="text-xs text-slate-400">
              Il progetto non ha un cliente o un prospect associato: modifica il progetto per vedere qui anche i preventivi del cliente.
            </p>
          )}
        </>
      )}
    </div>
  );
}
