import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { db, entityCollaborators, leads, companies, users } from '@ai-crm/db';
import { and, eq } from 'drizzle-orm';
import { collaboratorsOf } from '@/lib/access-scope';
import { scheduleGoogleContactSync } from '@/lib/google-contacts';

export const dynamic = 'force-dynamic';

type EntityType = 'lead' | 'company';

function parseEntity(type: unknown, id: unknown): { entityType: EntityType; entityId: string } | null {
  if ((type !== 'lead' && type !== 'company') || typeof id !== 'string' || !id.trim()) return null;
  return { entityType: type, entityId: id.trim() };
}

function entityExists(entityType: EntityType, entityId: string): boolean {
  return entityType === 'lead'
    ? !!db.select({ id: leads.id }).from(leads).where(eq(leads.id, entityId)).get()
    : !!db.select({ id: companies.id }).from(companies).where(eq(companies.id, entityId)).get();
}

/**
 * Persone con accesso a una scheda prospect/partner o cliente.
 * Riservato al team interno (chi ha accesso limitato riceve 403 dal controllo centrale).
 */
export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof NextResponse) return auth;
  const { searchParams } = new URL(request.url);
  const target = parseEntity(searchParams.get('entityType'), searchParams.get('entityId'));
  if (!target) return NextResponse.json({ error: 'Scheda non valida' }, { status: 400 });

  let owner: { id: string; name: string } | null = null;
  if (target.entityType === 'lead') {
    const lead = db.select({ ownerId: leads.ownerId }).from(leads).where(eq(leads.id, target.entityId)).get();
    if (lead?.ownerId) owner = db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, lead.ownerId)).get() || null;
  }

  return NextResponse.json(
    { collaborators: collaboratorsOf(target.entityType, target.entityId), owner },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof NextResponse) return auth;
  const body = await request.json().catch(() => ({}));
  const target = parseEntity(body.entityType, body.entityId);
  if (!target || typeof body.userId !== 'string') return NextResponse.json({ error: 'Dati non validi' }, { status: 400 });
  if (!entityExists(target.entityType, target.entityId)) return NextResponse.json({ error: 'Scheda non trovata' }, { status: 404 });
  const person = db.select({ id: users.id, status: users.status }).from(users).where(eq(users.id, body.userId)).get();
  if (!person || person.status !== 'active') return NextResponse.json({ error: 'Utente non trovato o non attivo' }, { status: 404 });

  const exists = db
    .select({ id: entityCollaborators.id })
    .from(entityCollaborators)
    .where(
      and(
        eq(entityCollaborators.userId, person.id),
        eq(entityCollaborators.entityType, target.entityType),
        eq(entityCollaborators.entityId, target.entityId)
      )
    )
    .get();
  if (!exists) {
    db.insert(entityCollaborators)
      .values({
        id: `ecol_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        userId: person.id,
        entityType: target.entityType,
        entityId: target.entityId,
        addedBy: auth.userId,
        createdAt: new Date().toISOString(),
      })
      .run();
    // Se ha collegato la rubrica Google, la scheda gli arriva anche sul telefono
    scheduleGoogleContactSync(target.entityType, target.entityId);
  }
  return NextResponse.json({ success: true, collaborators: collaboratorsOf(target.entityType, target.entityId) }, { status: exists ? 200 : 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof NextResponse) return auth;
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Dati non validi' }, { status: 400 });
  const row = db.select().from(entityCollaborators).where(eq(entityCollaborators.id, id)).get();
  if (!row) return NextResponse.json({ error: 'Non trovato' }, { status: 404 });
  db.delete(entityCollaborators).where(eq(entityCollaborators.id, id)).run();
  return NextResponse.json({ success: true, collaborators: collaboratorsOf(row.entityType, row.entityId) });
}
