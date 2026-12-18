// Collega l'archivio documenti del CRM a Google Drive (vedi lib/google-drive.ts).
import { db, documents } from '@ai-crm/db';
import { and, eq } from 'drizzle-orm';
import { checkUserProjectAccess } from '@/lib/auth';
import { getAccessScope } from '@/lib/access-scope';
import { getStorageProvider } from '@/lib/storage';
import {
  activeDriveConnection,
  DRIVE_KEY_PREFIX,
  ensureEntityFolder,
  uploadToFolder,
  type DriveEntityType,
} from '@/lib/google-drive';

export const isDriveEntity = (t: string): t is DriveEntityType => t === 'project' || t === 'lead' || t === 'company';

/** Può vedere i documenti di questa scheda? (stesse regole dei documenti del CRM) */
export function canSeeEntityDocs(user: { userId: string; role: string }, type: DriveEntityType, id: string): boolean {
  if (user.role === 'admin') return true;
  const scope = getAccessScope(user as any);
  if (type === 'project') return checkUserProjectAccess(user, id);
  if (!scope) return true;
  return type === 'lead' ? scope.leadIds.has(id) : scope.companyIds.has(id);
}

/** Carica su Drive se collegato; altrimenti (o se Drive non risponde) sul server del CRM. */
export async function storeDocument(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  entityType: string;
  entityId: string;
}): Promise<{ storageKey: string; storageProvider: string; fileName: string; sizeBytes: number; driveWarning?: string }> {
  if (isDriveEntity(params.entityType) && activeDriveConnection()) {
    try {
      const folderId = await ensureEntityFolder(params.entityType, params.entityId);
      const f = await uploadToFolder(folderId, { buffer: params.buffer, name: params.originalName, mimeType: params.mimeType });
      return { storageKey: DRIVE_KEY_PREFIX + f.id, storageProvider: 'google_drive', fileName: params.originalName, sizeBytes: params.buffer.length };
    } catch (e: any) {
      console.warn('Google Drive: caricamento non riuscito, salvo sul server del CRM:', e?.message);
      const local = await getStorageProvider().upload(params);
      return { ...local, driveWarning: 'Google Drive non ha risposto: il file è salvato nel CRM e si potrà spostare su Drive dopo.' };
    }
  }
  const local = await getStorageProvider().upload(params);
  return { storageKey: local.storageKey, storageProvider: local.storageProvider, fileName: local.fileName, sizeBytes: local.sizeBytes };
}

/** Sposta su Drive i documenti già caricati nel CRM (di una scheda o di tutte). Il file locale resta come copia. */
export async function moveLocalDocsToDrive(filter?: { entityType: DriveEntityType; entityId: string }) {
  const rows = db
    .select()
    .from(documents)
    .where(
      filter
        ? and(eq(documents.isArchived, false), eq(documents.entityType, filter.entityType as any), eq(documents.entityId, filter.entityId))
        : eq(documents.isArchived, false)
    )
    .all()
    .filter((d) => isDriveEntity(d.entityType) && !d.storageKey.startsWith(DRIVE_KEY_PREFIX));
  let moved = 0;
  const failed: string[] = [];
  for (const d of rows) {
    try {
      const file = await getStorageProvider().download(d.storageKey);
      if (!file) {
        failed.push(`${d.originalName} (file non trovato sul server)`);
        continue;
      }
      const folderId = await ensureEntityFolder(d.entityType as DriveEntityType, d.entityId);
      const up = await uploadToFolder(folderId, { buffer: file.buffer, name: d.originalName, mimeType: d.mimeType });
      db.update(documents)
        .set({ storageKey: DRIVE_KEY_PREFIX + up.id, storageProvider: 'google_drive', updatedAt: new Date().toISOString() })
        .where(eq(documents.id, d.id))
        .run();
      moved++;
    } catch (e: any) {
      failed.push(`${d.originalName} (${e?.message || 'errore'})`);
    }
  }
  return { total: rows.length, moved, failed };
}

/** Quanti documenti di questa scheda (o in tutto) sono ancora solo sul server del CRM. */
export function countLocalDocs(filter?: { entityType: DriveEntityType; entityId: string }): number {
  return db
    .select({ k: documents.storageKey, t: documents.entityType, e: documents.entityId })
    .from(documents)
    .where(eq(documents.isArchived, false))
    .all()
    .filter((d) => isDriveEntity(d.t) && !d.k.startsWith(DRIVE_KEY_PREFIX) && (!filter || (d.t === filter.entityType && d.e === filter.entityId))).length;
}
