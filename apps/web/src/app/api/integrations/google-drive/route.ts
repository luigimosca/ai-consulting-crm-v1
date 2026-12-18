import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { disconnectDrive, getDriveStatus } from '@/lib/google-drive';
import { countLocalDocs, moveLocalDocsToDrive } from '@/lib/drive-documents';
import { logActivity } from '@/lib/activity-logger';

export const dynamic = 'force-dynamic';

function fail(e: any) {
  if (e?.message === 'UNAUTHORIZED') return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
  if (e?.message === 'FORBIDDEN') return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
  return NextResponse.json({ error: e?.message || 'Operazione non riuscita' }, { status: 500 });
}

/** Stato del collegamento a Google Drive (per tutti); l'email e i dettagli solo agli amministratori. */
export async function GET() {
  try {
    const user = await requireAuth();
    const s = getDriveStatus();
    const admin = user.role === 'admin';
    return NextResponse.json({
      success: true,
      ...s,
      googleEmail: admin ? s.googleEmail : null,
      lastError: admin ? s.lastError : null,
      canManage: admin,
      localDocs: admin && s.connected ? countLocalDocs() : 0,
    });
  } catch (e) {
    return fail(e);
  }
}

/** Sposta su Drive tutti i documenti già caricati nel CRM (solo amministratori). */
export async function POST() {
  try {
    const user = await requireAuth(['admin']);
    if (!getDriveStatus().connected) return NextResponse.json({ error: 'Google Drive non è collegato' }, { status: 409 });
    const r = await moveLocalDocsToDrive();
    await logActivity({ entityType: 'integration', entityId: 'google_drive', action: 'drive_migrated', performedBy: user.userId, details: { moved: r.moved, failed: r.failed.length } });
    return NextResponse.json({ success: true, ...r });
  } catch (e) {
    return fail(e);
  }
}

/** Scollega Drive (i file restano su Drive). */
export async function DELETE() {
  try {
    const user = await requireAuth(['admin']);
    await disconnectDrive();
    await logActivity({ entityType: 'integration', entityId: 'google_drive', action: 'drive_disconnected', performedBy: user.userId, details: {} });
    return NextResponse.json({ success: true });
  } catch (e) {
    return fail(e);
  }
}
