import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getDriveStatus, ensureEntityFolder, folderUrl } from '@/lib/google-drive';
import { canSeeEntityDocs, isDriveEntity, moveLocalDocsToDrive } from '@/lib/drive-documents';

export const dynamic = 'force-dynamic';

/**
 * Cartella Drive di una scheda: { action: 'folder' } la crea (per aprirla e metterci file da Drive),
 * { action: 'move' } sposta su Drive i documenti di questa scheda ancora salvati solo nel CRM.
 */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(['admin', 'operator']);
    const body = await request.json().catch(() => ({}));
    const { entityType, entityId, action } = body as { entityType?: string; entityId?: string; action?: string };
    if (!entityType || !entityId || !isDriveEntity(entityType)) return NextResponse.json({ error: 'Scheda non valida' }, { status: 400 });
    if (!canSeeEntityDocs(user, entityType, entityId)) return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    if (!getDriveStatus().connected) return NextResponse.json({ error: 'Google Drive non è collegato' }, { status: 409 });
    if (action === 'move') {
      const r = await moveLocalDocsToDrive({ entityType, entityId });
      return NextResponse.json({ success: true, ...r });
    }
    const id = await ensureEntityFolder(entityType, entityId);
    return NextResponse.json({ success: true, folderUrl: folderUrl(id) });
  } catch (e: any) {
    if (e?.message === 'UNAUTHORIZED') return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
    if (e?.message === 'FORBIDDEN') return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    return NextResponse.json({ error: e?.message || 'Google Drive non ha risposto' }, { status: 502 });
  }
}
