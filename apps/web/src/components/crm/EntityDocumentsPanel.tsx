'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Eye, FileText, Folder, FolderOpen, Image as ImageIcon, Loader2, Paperclip, Trash2, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Doc {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploaderName: string | null;
  fromProspect?: boolean;
  /** 'drive' = messo direttamente nella cartella Drive, non passato dal CRM */
  source?: 'crm' | 'drive';
  webViewLink?: string | null;
  isFolder?: boolean;
}

interface DriveInfo {
  connected: boolean;
  folderUrl?: string | null;
  localCount?: number;
  error?: string | null;
}

const MAX_BYTES = 25 * 1024 * 1024;
const ACCEPT =
  '.pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.txt,.csv,.zip,application/pdf,image/*';
const VIEWABLE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

function formatSize(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('it-IT', { maximumFractionDigits: 1 })} MB`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}

const DRIVE_RESULT: Record<string, string> = {
  connected: 'Google Drive collegato: i nuovi documenti vanno nella cartella CRM del Drive.',
  cancelled: 'Collegamento a Google Drive annullato.',
  scope: 'Su Google vanno lasciate tutte e due le spunte (vedere i file e gestire quelli del CRM). Riprova.',
  admin_only: 'Solo un amministratore può collegare Google Drive.',
  not_configured: 'L’accesso Google non è configurato sul server.',
  failed: 'Collegamento a Google Drive non riuscito. Riprova.',
  state: 'Collegamento scaduto. Riprova.',
  session: 'Sessione cambiata durante il collegamento. Riprova.',
};

/**
 * Documenti di un progetto, prospect/partner (lead) o cliente (company).
 * Con Google Drive collegato i file stanno nella cartella della scheda su Drive e qui
 * compaiono anche quelli messi direttamente da Drive.
 */
export function EntityDocumentsPanel({
  entityType,
  entityId,
  className,
}: {
  entityType: 'lead' | 'company' | 'project';
  entityId: string;
  className?: string;
}) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [drive, setDrive] = useState<DriveInfo>({ connected: false });
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
      setDrive(data.drive || { connected: false });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetch('/api/integrations/google-drive', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: any) => setCanManage(!!d?.canManage))
      .catch(() => {});
    const r = new URLSearchParams(window.location.search).get('googleDrive');
    if (r && DRIVE_RESULT[r]) setNotice(DRIVE_RESULT[r]);
  }, []);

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
        if (data.driveWarning) setNotice(data.driveWarning);
      } catch (e: any) {
        setError(`"${file.name}": ${e.message}`);
      }
    }
    setUploading(null);
    if (inputRef.current) inputRef.current.value = '';
    load();
  };

  const remove = async (doc: Doc) => {
    const onDrive = !!doc.webViewLink;
    if (!window.confirm(`Togliere "${doc.originalName}" dai documenti?${onDrive ? ' Su Drive va nel cestino (recuperabile per 30 giorni).' : ''}`)) return;
    const res = await fetch(`/api/documents/${doc.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || 'Impossibile togliere il documento');
      return;
    }
    setDocs((d) => d.filter((x) => x.id !== doc.id));
  };

  const driveAction = async (action: 'folder' | 'move') => {
    setBusy(action);
    setError(null);
    // La finestra va aperta subito (prima dell'attesa) o il telefono la blocca
    const win = action === 'folder' ? window.open('about:blank', '_blank') : null;
    try {
      const res = await fetch('/api/documents/drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType, entityId, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Google Drive non ha risposto');
      if (action === 'folder' && data.folderUrl) {
        if (win) win.location.href = data.folderUrl;
        else window.location.href = data.folderUrl;
      }
      if (action === 'move') {
        setNotice(
          data.failed?.length
            ? `Spostati su Drive ${data.moved} di ${data.total}. Non riusciti: ${data.failed.join(', ')}`
            : `Spostati su Drive ${data.moved} documenti.`
        );
      }
      load();
    } catch (e: any) {
      win?.close();
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const iconBtn =
    'inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white';
  const connectHref = () => {
    const u = new URL(window.location.href);
    u.searchParams.delete('googleDrive');
    return `/api/auth/google/drive?redirect=${encodeURIComponent(u.pathname + u.search)}`;
  };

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
        <div className="flex flex-wrap items-center gap-2">
          {drive.connected &&
            (drive.folderUrl ? (
              <a
                href={drive.folderUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
              >
                <FolderOpen className="h-4 w-4 text-amber-300" /> Apri su Drive
              </a>
            ) : (
              <button
                type="button"
                onClick={() => driveAction('folder')}
                disabled={!!busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-60"
              >
                {busy === 'folder' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Folder className="h-4 w-4 text-amber-300" />} Crea cartella su Drive
              </button>
            ))}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={!!uploading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600/60 bg-blue-600/15 px-3 py-1.5 text-sm text-blue-100 hover:bg-blue-600/25 disabled:opacity-60"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Carica file
          </button>
        </div>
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

      {!drive.connected && canManage && !loading && (
        <p className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-300">
          I documenti sono salvati solo nel CRM.{' '}
          <a
            href="/api/auth/google/drive"
            onClick={(e) => {
              e.preventDefault();
              window.location.href = connectHref();
            }}
            className="font-semibold text-blue-300 hover:underline"
          >
            Collega Google Drive
          </a>{' '}
          per averli in una cartella condivisibile.
        </p>
      )}
      {drive.connected && (drive.localCount || 0) > 0 && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-xs text-amber-100">
          {drive.localCount === 1 ? '1 documento è' : `${drive.localCount} documenti sono`} ancora solo nel CRM.
          <button
            type="button"
            onClick={() => driveAction('move')}
            disabled={!!busy}
            className="inline-flex items-center gap-1 font-semibold underline disabled:opacity-60"
          >
            {busy === 'move' && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Sposta su Drive
          </button>
        </p>
      )}
      {uploading && (
        <p className="flex items-center gap-2 text-xs text-slate-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Caricamento di “{uploading}”…
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg border border-blue-700/50 bg-blue-950/40 px-3 py-2 text-xs text-blue-100">
          {notice}
        </p>
      )}
      {(error || drive.error) && (
        <p role="alert" className="rounded-lg border border-rose-700 bg-rose-950/60 px-3 py-2 text-xs text-rose-100">
          {error || drive.error}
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
          Nessun documento. Carica contratti, offerte, presentazioni (PDF, PowerPoint, Word, Excel, immagini — max 25 MB)
          {drive.connected ? ', oppure mettili nella cartella su Drive.' : '.'}
        </button>
      ) : (
        <ul className={cn('divide-y divide-slate-800 rounded-lg border', dragOver ? 'border-blue-500' : 'border-slate-800')}>
          {docs.map((d) => {
            const isImage = d.mimeType.startsWith('image/');
            const Icon = d.isFolder ? Folder : isImage ? ImageIcon : FileText;
            const fromDrive = d.source === 'drive';
            return (
              <li key={d.id} className="flex items-center gap-3 px-3 py-2.5">
                <Icon
                  className={cn(
                    'h-5 w-5 shrink-0',
                    d.isFolder ? 'text-amber-300' : d.mimeType === 'application/pdf' ? 'text-rose-300' : 'text-slate-300'
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words text-sm font-medium leading-snug text-slate-100" title={d.originalName}>
                    {d.originalName}
                  </p>
                  <p className="text-xs text-slate-400">
                    {[
                      d.isFolder ? 'Cartella' : formatSize(d.sizeBytes),
                      formatDate(d.createdAt),
                      d.uploaderName,
                      d.fromProspect ? 'dal prospect' : null,
                      fromDrive ? 'messo da Drive' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {d.webViewLink && (
                    <a href={d.webViewLink} target="_blank" rel="noreferrer" className={iconBtn} title="Apri su Drive">
                      <ExternalLink className="h-4 w-4" />
                      <span className="sr-only">Apri su Drive {d.originalName}</span>
                    </a>
                  )}
                  {!fromDrive && (
                    <>
                      {VIEWABLE.has(d.mimeType) && !d.webViewLink && (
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
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
