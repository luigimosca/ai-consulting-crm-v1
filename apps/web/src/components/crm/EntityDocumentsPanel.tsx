'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ExternalLink, Eye, FileText, Folder, FolderOpen, Image as ImageIcon, Loader2, Paperclip, Trash2, Upload, X } from 'lucide-react';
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
  /** file su Drive da mostrare in anteprima */
  driveFileId?: string | null;
}

interface Crumb {
  id: string;
  name: string;
}

interface Viewer {
  name: string;
  src: string;
  driveLink: string | null;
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
  onCount,
}: {
  entityType: 'lead' | 'company' | 'project';
  entityId: string;
  className?: string;
  /** Numero di voci nella cartella principale (per l'etichetta della scheda) */
  onCount?: (n: number) => void;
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
  const [path, setPath] = useState<Crumb[]>([]);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCountRef = useRef(onCount);
  onCountRef.current = onCount;
  const inSubfolder = path.length > 0;

  const load = useCallback(
    async (target: Crumb[] = []) => {
      setLoading(true);
      setError(null);
      try {
        const extra = target.length
          ? `&path=${target.map((c) => encodeURIComponent(c.id)).join(',')}`
          : entityType === 'company'
            ? '&withLeadDocs=1'
            : '';
        const res = await fetch(`/api/documents?entityType=${entityType}&entityId=${encodeURIComponent(entityId)}${extra}`, {
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Impossibile caricare i documenti');
        setDocs(data.documents || []);
        setDrive(data.drive || { connected: false });
        setPath(target.length ? data.path || target : []);
        if (!target.length) onCountRef.current?.((data.documents || []).length);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    },
    [entityType, entityId]
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setViewer(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer]);

  /** Apre il file dentro il CRM (anteprima), senza uscire dalla pagina */
  const preview = (d: Doc): Viewer | null => {
    if (d.isFolder) return null;
    if (d.driveFileId) {
      return { name: d.originalName, src: `https://drive.google.com/file/d/${d.driveFileId}/preview`, driveLink: d.webViewLink || null };
    }
    if (d.source !== 'drive' && VIEWABLE.has(d.mimeType)) {
      return { name: d.originalName, src: `/api/documents/${d.id}/download?inline=1`, driveLink: null };
    }
    return null;
  };

  const openItem = (d: Doc) => {
    if (d.isFolder) {
      load([...path, { id: d.id.replace(/^gdrive:/, ''), name: d.originalName }]);
      return;
    }
    const v = preview(d);
    if (v) setViewer(v);
    else if (d.source !== 'drive') window.location.href = `/api/documents/${d.id}/download`;
  };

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
    try {
      const res = await fetch('/api/documents/drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType, entityId, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Google Drive non ha risposto');
      if (action === 'folder') setNotice('Cartella creata su Drive: quello che ci metti compare qui.');
      if (action === 'move') {
        setNotice(
          data.failed?.length
            ? `Spostati su Drive ${data.moved} di ${data.total}. Non riusciti: ${data.failed.join(', ')}`
            : `Spostati su Drive ${data.moved} documenti.`
        );
      }
      load();
    } catch (e: any) {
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
        if (!inSubfolder) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (!inSubfolder && e.dataTransfer.files?.length) upload(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Paperclip className="h-4 w-4 text-blue-400" /> Documenti
          {docs.length > 0 && !inSubfolder && <span className="text-xs font-normal text-slate-400">({docs.length})</span>}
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
                <FolderOpen className="h-4 w-4 text-amber-300" /> {inSubfolder ? 'Questa cartella su Drive' : 'Apri su Drive'}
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
          {!inSubfolder && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={!!uploading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600/60 bg-blue-600/15 px-3 py-1.5 text-sm text-blue-100 hover:bg-blue-600/25 disabled:opacity-60"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Carica file
          </button>
          )}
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
      {inSubfolder && (
        <nav aria-label="Cartella aperta" className="flex flex-wrap items-center gap-1 text-sm">
          <button
            type="button"
            onClick={() => load(path.slice(0, -1))}
            className="mr-1 inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-slate-200 hover:bg-slate-800"
          >
            <ChevronLeft className="h-4 w-4" /> Indietro
          </button>
          <button type="button" onClick={() => load([])} className="text-blue-300 hover:underline">
            Documenti
          </button>
          {path.map((c, i) => (
            <React.Fragment key={c.id}>
              <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
              {i === path.length - 1 ? (
                <span className="font-medium text-white">{c.name}</span>
              ) : (
                <button type="button" onClick={() => load(path.slice(0, i + 1))} className="text-blue-300 hover:underline">
                  {c.name}
                </button>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}
      {!inSubfolder && drive.connected && (drive.localCount || 0) > 0 && (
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
      ) : docs.length === 0 && inSubfolder ? (
        <p className="rounded-lg border border-dashed border-slate-700 px-3 py-5 text-center text-sm text-slate-400">
          Cartella vuota. Per aggiungere file qui usa «Questa cartella su Drive».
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
                <button
                  type="button"
                  onClick={() => openItem(d)}
                  disabled={!d.isFolder && !preview(d) && fromDrive}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left hover:bg-slate-900/60 disabled:cursor-default disabled:hover:bg-transparent"
                >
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
                      fromDrive && !inSubfolder ? 'messo da Drive' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {d.isFolder && <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />}
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  {d.webViewLink && !d.isFolder && (
                    <a href={d.webViewLink} target="_blank" rel="noreferrer" className={iconBtn} title="Apri su Drive">
                      <ExternalLink className="h-4 w-4" />
                      <span className="sr-only">Apri su Drive {d.originalName}</span>
                    </a>
                  )}
                  {!fromDrive && (
                    <>
                      {preview(d) && (
                        <button type="button" onClick={() => setViewer(preview(d))} className={iconBtn}>
                          <Eye className="h-4 w-4" />
                          <span className="sr-only">Apri {d.originalName}</span>
                        </button>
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

      {viewer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={viewer.name}
          className="fixed inset-0 z-[80] flex flex-col bg-slate-950/95 p-2 sm:p-4"
          onClick={() => setViewer(null)}
        >
          <div className="mb-2 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <p className="min-w-0 flex-1 truncate text-sm font-medium text-white" title={viewer.name}>
              {viewer.name}
            </p>
            {viewer.driveLink && (
              <a
                href={viewer.driveLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Apri su Drive
              </a>
            )}
            <button
              type="button"
              onClick={() => setViewer(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-sm text-white hover:bg-slate-700"
            >
              <X className="h-4 w-4" /> Chiudi
            </button>
          </div>
          <iframe
            src={viewer.src}
            title={viewer.name}
            className="min-h-0 w-full flex-1 rounded-lg border border-slate-800 bg-white"
            allow="autoplay"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </section>
  );
}
