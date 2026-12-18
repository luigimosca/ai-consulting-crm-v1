/** Gestori condivisi per la cronologia e le note di prospect e clienti. */
import { NextResponse } from 'next/server';
import { db, leads, companies } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { requireApiUser } from '@/lib/auth';
import { getAccessScope, scopeAllows } from '@/lib/access-scope';
import { logActivity } from '@/lib/activity-logger';
import { addNote, buildTimeline, removeNote, type ContactRef } from '@/lib/contact-timeline';

function exists(ref: ContactRef) {
  return ref.type === 'lead'
    ? !!db.select({ id: leads.id }).from(leads).where(eq(leads.id, ref.id)).get()
    : !!db.select({ id: companies.id }).from(companies).where(eq(companies.id, ref.id)).get();
}

/** Utente collegato, scheda esistente e visibile per lui; altrimenti la risposta d'errore. */
async function guard(ref: ContactRef) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return { error: user };
  const scope = getAccessScope(user);
  if (!scopeAllows(scope, ref.type, ref.id) || !exists(ref)) {
    return { error: NextResponse.json({ error: 'Scheda non trovata' }, { status: 404 }) };
  }
  return { user, scope };
}

export async function timelineGet(ref: ContactRef) {
  const g = await guard(ref);
  if ('error' in g) return g.error;
  try {
    return NextResponse.json(buildTimeline(ref, { hideMoney: !!g.scope }));
  } catch (e) {
    console.error('Errore cronologia contatto:', e);
    return NextResponse.json({ error: 'Non sono riuscito a leggere la cronologia' }, { status: 500 });
  }
}

export async function notePost(ref: ContactRef, request: Request) {
  const g = await guard(ref);
  if ('error' in g) return g.error;
  const body = await request.json().catch(() => ({}));
  const r = addNote(ref, body?.body, g.user.userId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  await logActivity({ entityType: ref.type, entityId: ref.id, action: 'contact_note_added', performedBy: g.user.userId, details: { noteId: r.id } });
  return NextResponse.json({ success: true, id: r.id });
}

export async function noteDelete(ref: ContactRef, request: Request) {
  const g = await guard(ref);
  if ('error' in g) return g.error;
  const noteId = new URL(request.url).searchParams.get('noteId') || '';
  const r = removeNote(ref, noteId, g.user);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  await logActivity({ entityType: ref.type, entityId: ref.id, action: 'contact_note_removed', performedBy: g.user.userId, details: { noteId } });
  return NextResponse.json({ success: true });
}
