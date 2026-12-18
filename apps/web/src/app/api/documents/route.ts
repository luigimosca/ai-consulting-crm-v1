import { NextResponse } from 'next/server';
import { db, documents, users, leads, companies } from '@ai-crm/db';
import { eq, desc, and } from 'drizzle-orm';
import { requireAuth, canUserAccessDocument } from '@/lib/auth';
import { getAccessScope } from '@/lib/access-scope';
import {
  activeDriveConnection,
  DRIVE_KEY_PREFIX,
  existingFolderId,
  folderUrl,
  GoogleDriveError,
  listFolder,
  resolveSubfolderPath,
  type DriveFile,
} from '@/lib/google-drive';
import { canSeeEntityDocs, countLocalDocs, isDriveEntity } from '@/lib/drive-documents';

function driveItem(f: DriveFile) {
  return {
    id: `gdrive:${f.id}`,
    originalName: f.name,
    mimeType: f.mimeType,
    sizeBytes: f.size,
    createdAt: f.modifiedTime,
    uploaderName: f.modifiedBy,
    source: 'drive' as const,
    isFolder: f.isFolder,
    webViewLink: f.webViewLink,
    /** id da usare per l'anteprima (per le scorciatoie, il file vero) */
    driveFileId: f.targetId || f.id,
  };
}

/** Contenuto di una sottocartella Drive della scheda (?path=id1,id2): si naviga senza uscire dal CRM. */
async function driveSubfolder(user: { userId: string; role: string }, entityType: string, entityId: string, rawPath: string) {
  if (!isDriveEntity(entityType) || !canSeeEntityDocs(user, entityType, entityId)) {
    return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
  }
  const conn = activeDriveConnection();
  const rootId = conn ? existingFolderId(entityType, entityId) : null;
  if (!conn || !rootId) return NextResponse.json({ error: 'Cartella Drive non disponibile' }, { status: 404 });
  const path = rawPath.split(',').map((s) => s.trim()).filter(Boolean);
  try {
    const crumbs = await resolveSubfolderPath(rootId, path);
    const current = crumbs.length ? crumbs[crumbs.length - 1].folderId : rootId;
    const files = await listFolder(current);
    return NextResponse.json({
      success: true,
      documents: files.map(driveItem),
      path: crumbs.map((c) => ({ id: c.id, name: c.name })),
      drive: { connected: true, folderUrl: folderUrl(current), localCount: 0, error: null },
    });
  } catch (e: any) {
    const status = e instanceof GoogleDriveError && e.httpStatus === 404 ? 404 : 502;
    return NextResponse.json(
      { error: status === 404 ? 'Questa cartella non è più dentro la scheda (forse è stata spostata su Drive).' : 'Google Drive non risponde, riprova tra poco.' },
      { status }
    );
  }
}

/**
 * Aggiunge ai documenti della scheda quelli presenti nella sua cartella Google Drive
 * (anche messi direttamente da Drive) e lo stato del collegamento.
 */
async function withDrive<T extends { storageKey: string; id: string }>(
  docs: T[],
  user: { userId: string; role: string },
  entityType: string | null,
  entityId: string | null
) {
  const conn = activeDriveConnection();
  if (!entityType || !entityId || !isDriveEntity(entityType) || !canSeeEntityDocs(user, entityType, entityId)) {
    return { documents: docs, drive: { connected: !!conn } };
  }
  const folderId = conn ? existingFolderId(entityType, entityId) : null;
  const drive = {
    connected: !!conn,
    folderUrl: folderId ? folderUrl(folderId) : null,
    localCount: conn ? countLocalDocs({ entityType, entityId }) : 0,
    error: null as string | null,
  };
  if (!conn || !folderId) return { documents: docs, drive };
  try {
    const files = await listFolder(folderId);
    const byId = new Map(files.map((f) => [f.id, f]));
    const known = new Set(docs.filter((d) => d.storageKey.startsWith(DRIVE_KEY_PREFIX)).map((d) => d.storageKey.slice(DRIVE_KEY_PREFIX.length)));
    const crmDocs = docs.map((d) => {
      const f = d.storageKey.startsWith(DRIVE_KEY_PREFIX) ? byId.get(d.storageKey.slice(DRIVE_KEY_PREFIX.length)) : undefined;
      return {
        ...d,
        source: 'crm' as const,
        webViewLink: f?.webViewLink ?? null,
        driveFileId: d.storageKey.startsWith(DRIVE_KEY_PREFIX) ? d.storageKey.slice(DRIVE_KEY_PREFIX.length) : null,
        ...(f ? { originalName: f.name } : {}),
      };
    });
    const fromDrive = files.filter((f) => !known.has(f.id)).map(driveItem);
    return { documents: [...crmDocs, ...fromDrive], drive };
  } catch (e: any) {
    drive.error = 'Google Drive non risponde: vedi solo i documenti salvati nel CRM.';
    console.warn('Google Drive: elenco non riuscito', e?.message);
    return { documents: docs, drive };
  }
}

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const entityType = searchParams.get('entityType');
    const entityId = searchParams.get('entityId');
    const q = searchParams.get('q');
    const drivePath = searchParams.get('path');
    if (drivePath && entityType && entityId) return driveSubfolder(user, entityType, entityId, drivePath);

    let allDocs = db
      .select({
        id: documents.id,
        originalName: documents.originalName,
        fileName: documents.fileName,
        mimeType: documents.mimeType,
        sizeBytes: documents.sizeBytes,
        storageKey: documents.storageKey,
        storageProvider: documents.storageProvider,
        entityType: documents.entityType,
        entityId: documents.entityId,
        version: documents.version,
        visibility: documents.visibility,
        uploadedBy: documents.uploadedBy,
        notes: documents.notes,
        isArchived: documents.isArchived,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
        uploaderName: users.name,
      })
      .from(documents)
      .leftJoin(users, eq(documents.uploadedBy, users.id))
      .where(eq(documents.isArchived, false))
      .orderBy(desc(documents.createdAt))
      .all();

    // Scheda cliente: mostra anche i file caricati quando era ancora prospect
    // (stesso nome azienda), così la presentazione non si perde dopo la conversione.
    if (entityType === 'company' && entityId && searchParams.get('withLeadDocs') === '1') {
      const company = db.select({ name: companies.name }).from(companies).where(eq(companies.id, entityId)).get();
      const norm = (s: string | null | undefined) => (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const leadIds = new Set(
        company
          ? db
              .select({ id: leads.id, name: leads.companyName })
              .from(leads)
              .all()
              .filter((l) => norm(l.name) === norm(company.name))
              .map((l) => l.id)
          : []
      );
      const merged = await withDrive(
        allDocs
          .filter((d) => (d.entityType === 'company' && d.entityId === entityId) || (d.entityType === 'lead' && leadIds.has(d.entityId)))
          .map((d) => ({ ...d, fromProspect: d.entityType === 'lead' })),
        user,
        entityType,
        entityId
      );
      return NextResponse.json({ success: true, ...merged });
    }

    // Accesso limitato: solo i file delle schede e dei progetti assegnati
    if (getAccessScope(user)) {
      allDocs = allDocs.filter((d) => canUserAccessDocument(user, d));
    }

    if (entityType) {
      allDocs = allDocs.filter((d) => d.entityType === entityType);
    }

    if (entityId) {
      allDocs = allDocs.filter((d) => d.entityId === entityId);
    }

    if (q) {
      const term = q.toLowerCase();
      allDocs = allDocs.filter(
        (d) =>
          d.originalName.toLowerCase().includes(term) ||
          (d.notes && d.notes.toLowerCase().includes(term))
      );
    }

    if (entityType && entityId && !q) {
      return NextResponse.json({ success: true, ...(await withDrive(allDocs, user, entityType, entityId)) });
    }
    return NextResponse.json({ success: true, documents: allDocs });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    }
    return NextResponse.json({ error: error?.message || 'Errore recupero documenti' }, { status: 500 });
  }
}
