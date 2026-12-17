import { NextResponse } from 'next/server';
import { db, projects } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { requireAuth, checkUserProjectAccess } from '@/lib/auth';
import { listProjectPeople, addProjectPerson, updateProjectPersonRole, removeProjectPerson } from '@/lib/project-contacts';
import { logActivity } from '@/lib/activity-logger';

export const dynamic = 'force-dynamic';

/** Persone coinvolte nel progetto (avvocato, commercialista, consulenti…) */
function fail(error: any) {
  if (error?.message === 'UNAUTHORIZED') return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
  if (error?.message === 'FORBIDDEN') return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
  return NextResponse.json({ error: 'Operazione non riuscita' }, { status: 500 });
}

async function guard(params: Promise<{ id: string }>, min: 'viewer' | 'contributor') {
  const user = await requireAuth();
  const { id } = await params;
  if (!db.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get()) {
    return { res: NextResponse.json({ error: 'Progetto non trovato' }, { status: 404 }) };
  }
  if (!checkUserProjectAccess(user, id, min)) {
    return { res: NextResponse.json({ error: 'Accesso negato al progetto' }, { status: 403 }) };
  }
  return { user, id };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const g = await guard(params, 'viewer');
    if ('res' in g) return g.res;
    return NextResponse.json({ success: true, people: listProjectPeople(g.id) });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const g = await guard(params, 'contributor');
    if ('res' in g) return g.res;
    const body = await request.json().catch(() => ({}));
    const r = addProjectPerson(g.id, { leadId: body.leadId, companyId: body.companyId, role: body.role }, g.user!.userId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    await logActivity({
      entityType: 'project',
      entityId: g.id,
      action: 'project_person_added',
      performedBy: g.user!.userId,
      details: { leadId: body.leadId || null, companyId: body.companyId || null, role: body.role || null },
    });
    return NextResponse.json({ success: true, id: r.id, people: listProjectPeople(g.id) });
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const g = await guard(params, 'contributor');
    if ('res' in g) return g.res;
    const body = await request.json().catch(() => ({}));
    if (typeof body.personId !== 'string') return NextResponse.json({ error: 'Persona mancante' }, { status: 400 });
    if (!updateProjectPersonRole(g.id, body.personId, typeof body.role === 'string' ? body.role : null)) {
      return NextResponse.json({ error: 'Persona non trovata nel progetto' }, { status: 404 });
    }
    return NextResponse.json({ success: true, people: listProjectPeople(g.id) });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const g = await guard(params, 'contributor');
    if ('res' in g) return g.res;
    const personId = new URL(request.url).searchParams.get('personId') || '';
    if (!removeProjectPerson(g.id, personId)) return NextResponse.json({ error: 'Persona non trovata nel progetto' }, { status: 404 });
    await logActivity({ entityType: 'project', entityId: g.id, action: 'project_person_removed', performedBy: g.user!.userId, details: { personId } });
    return NextResponse.json({ success: true, people: listProjectPeople(g.id) });
  } catch (e) {
    return fail(e);
  }
}
