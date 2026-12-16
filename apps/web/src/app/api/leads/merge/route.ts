import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { MergeError, mergeLeads } from '@/lib/lead-merge';
import { logActivity } from '@/lib/activity-logger';

export const dynamic = 'force-dynamic';

/** Unisce una o più schede doppie in quella da tenere. Body: { keepId, removeIds: string[] } */
export async function POST(request: Request) {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  const body = (await request.json().catch(() => ({}))) as { keepId?: unknown; removeIds?: unknown };
  const keepId = typeof body.keepId === 'string' ? body.keepId : '';
  const removeIds = Array.isArray(body.removeIds) ? body.removeIds.filter((x): x is string => typeof x === 'string' && x !== keepId).slice(0, 20) : [];
  if (!keepId || !removeIds.length) return NextResponse.json({ error: 'Scegli quale scheda tenere e quali unire' }, { status: 400 });

  try {
    let moved = 0;
    for (const id of removeIds) moved += mergeLeads(keepId, id, user.userId).moved;
    await logActivity({
      entityType: 'lead',
      entityId: keepId,
      action: 'lead_merged',
      performedBy: user.userId,
      details: { mergedLeadIds: removeIds, movedRecords: moved },
    });
    return NextResponse.json({ success: true, keepId, merged: removeIds.length, moved });
  } catch (e) {
    if (e instanceof MergeError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error('[leads/merge] errore', e);
    return NextResponse.json({ error: 'Unione non riuscita: nessuna modifica fatta' }, { status: 500 });
  }
}
