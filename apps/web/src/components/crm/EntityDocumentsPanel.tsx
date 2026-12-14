'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, FileText, Image as ImageIcon, Loader2, Paperclip, Trash2, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Doc {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploaderName: string | null;
  fromProspect?: boolean;
}

const MAX_BYTES = 25 * 1024 * 1024;
const ACCEPT =
  '.pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.txt,.csv,.zip,application/pdf,image/*';
const VIEWABLE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('it-IT', { maximumFractionDigits: 1 })} MB`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Documenti di un prospect/partner (entityType "lead") o di un cliente ("company"):
 * presentazioni, offerte, brochure. Caricamento, apertura e download.
 */
export function EntityDocumentsPanel({
  entityType,
  entityId,
  className,
}: {
  entityType: 'lead' | 'company';
  entityId: string;
  className?: string;
}) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const extra = entityType === 'company' ? '&withLeadDocs=1' : '';
      const res = await fetch(`/api/documents?entityType=${entityType}&entityId=${encodeURIComponent(entityId)}${extra}`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Impossibile caricare i documenti');
      setDocs(data.documents || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId]);

  useEffect(() => {
    load();
  }, [load]);

  const upload = async (files: FileList | File[]) => {
    setError(null);
    for (const file of Array.from(files)) {
      if (file.size > MAX_BYTES) {
        setError(`"${file.name}" supera i 25 MB consentiti.`);
        continue;
      }
      setUploading(file.name);
      try {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('entityType', entityType);
        fd.append('entityId', entityId);
        const res = await fetch('/api/documents/upload', { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Caricamento non riuscito');
      } catch (e: any) {
        setError(`"${file.name}": ${e.message}`);
      }
    }
    setUploading(null);
    if (inputRef.current) inputRef.current.value = '';
    load();
  };

  const remove = async (doc: Doc) => {
    if (!window.confirm(`Togliere "${doc.originalName}" dai documenti?`)) return;
    const res = await fetch(`/api/documents/${doc.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Impossibile togliere il documento');
      return;
    }
    setDocs((d) => d.filter((x) => x.id !== doc.id));
  };

  const iconBtn =
    'inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white';

  return (
    <section
      aria-label="Documenti"
      className={cn('space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4', className)}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files?.length) upload(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Paperclip className="h-4 w-4 text-blue-400" /> Documenti
          {docs.length > 0 && <span className="text-xs font-normal text-slate-400">({docs.length})</span>}
        </h3>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={!!uploading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600/60 bg-blue-600/15 px-3 py-1.5 text-sm text-blue-100 hover:bg-blue-600/25 disabled:opacity-60"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Carica file
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          aria-label="Scegli i file da caricare"
          onChange={(e) => e.target.files?.length && upload(e.target.files)}
        />
      </div>

      {uploading && (
        <p className="flex items-center gap-2 text-xs text-slate-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Caricamento di “{uploading}”…
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-xs text-rose-100">
          {error}
        </p>
      )}

      {loading ? (
        <p className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Caricamento…
        </p>
      ) : docs.length === 0 ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={cn(
            'w-full rounded-lg border border-dashed px-3 py-5 text-center text-sm',
            dragOver ? 'border-blue-500 bg-blue-500/10 text-blue-100' : 'border-slate-700 text-slate-400 hover:border-slate-500'
          )}
        >
          Nessun documento. Carica presentazioni, offerte o brochure (PDF, PowerPoint, Word, immagini — max 25 MB).
        </button>
      ) : (
        <ul className={cn('divide-y divide-slate-800 rounded-lg border', dragOver ? 'border-blue-500' : 'border-slate-800')}>
          {docs.map((d) => {
            const isImage = d.mimeType.startsWith('image/');
            const Icon = isImage ? ImageIcon : FileText;
            return (
              <li key={d.id} className="flex items-center gap-3 px-3 py-2.5">
                <Icon className={cn('h-5 w-5 shrink-0', d.mimeType === 'application/pdf' ? 'text-rose-300' : 'text-slate-300')} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words text-sm font-medium leading-snug text-slate-100" title={d.originalName}>
                    {d.originalName}
                  </p>
                  <p className="text-xs text-slate-400">
                    {formatSize(d.sizeBytes)} · {formatDate(d.createdAt)}
                    {d.uploaderName ? ` · ${d.uploaderName}` : ''}
                    {d.fromProspect ? ' · dal prospect' : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {VIEWABLE.has(d.mimeType) && (
                    <a href={`/api/documents/${d.id}/download?inline=1`} target="_blank" rel="noreferrer" className={iconBtn}>
                      <Eye className="h-4 w-4" />
                      <span className="sr-only">Apri {d.originalName}</span>
                    </a>
                  )}
                  <a href={`/api/documents/${d.id}/download`} className={iconBtn}>
                    <Download className="h-4 w-4" />
                    <span className="sr-only">Scarica {d.originalName}</span>
                  </a>
                  <button type="button" onClick={() => remove(d)} className={cn(iconBtn, 'hover:border-rose-700 hover:text-rose-200')}>
                    <Trash2 className="h-4 w-4" />
                    <span className="sr-only">Togli {d.originalName}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
