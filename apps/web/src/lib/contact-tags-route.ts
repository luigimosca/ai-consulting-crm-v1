/** Gestori condivisi per etichette e consenso di prospect e clienti. */
import { NextResponse } from 'next/server';
import { db, leads, companies } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { requireApiUser } from '@/lib/auth';
import { getAccessScope, scopeAllows } from '@/lib/access-scope';
import { logActivity } from '@/lib/activity-logger';
import type { ContactRef } from '@/lib/contact-timeline';
import { consentOf, setConsent, setTags, tagsOf } from '@/lib/contact-tags';

function exists(ref: ContactRef) {
  return ref.type === 'lead'
    ? !!db.select({ id: leads.id }).from(leads).where(eq(leads.id, ref.id)).get()
    : !!db.select({ id: companies.id }).from(companies).where(eq(companies.id, ref.id)).get();
}

async function guard(ref: ContactRef) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return { error: user };
  const scope = getAccessScope(user);
  if (!scopeAllows(scope, ref.type, ref.id) || !exists(ref)) {
    return { error: NextResponse.json({ error: 'Scheda non trovata' }, { status: 404 }) };
  }
  return { user, scope };
}

export async function tagsGet(ref: ContactRef) {
  const g = await guard(ref);
  if ('error' in g) return g.error;
  return NextResponse.json({ tags: tagsOf(ref), consent: g.scope ? null : consentOf(ref) });
}

/** Sostituisce le etichette della scheda: { tagIds: string[] } */
export async function tagsPut(ref: ContactRef, request: Request) {
  const g = await guard(ref);
  if ('error' in g) return g.error;
  const body = await request.json().catch(() => ({}));
  const before = tagsOf(ref).map((t) => t.name);
  const tags = setTags(ref, body?.tagIds);
  await logActivity({
    entityType: ref.type,
    entityId: ref.id,
    action: 'contact_tags_changed',
    performedBy: g.user.userId,
    details: { before, after: tags.map((t) => t.name) },
  });
  return NextResponse.json({ success: true, tags });
}

/** Consenso ai messaggi di gruppo: { consent } — non per chi ha accesso limitato. */
export async function consentPatch(ref: ContactRef, request: Request) {
  const g = await guard(ref);
  if ('error' in g) return g.error;
  if (g.scope) return NextResponse.json({ error: 'Non hai accesso a questa funzione' }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  const before = consentOf(ref);
  const consent = setConsent(ref, body?.consent);
  if (!consent) return NextResponse.json({ error: 'Valore del consenso non valido' }, { status: 400 });
  await logActivity({
    entityType: ref.type,
    entityId: ref.id,
    action: 'marketing_consent_changed',
    performedBy: g.user.userId,
    details: { before, after: consent },
  });
  return NextResponse.json({ success: true, consent });
}
