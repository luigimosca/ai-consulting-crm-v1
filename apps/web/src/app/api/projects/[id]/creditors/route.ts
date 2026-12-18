import { NextResponse } from 'next/server';
import { db, projects } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { requireAuth, checkUserProjectAccess } from '@/lib/auth';
import { addCreditor, importCreditors, listCreditors, removeCreditor, summarize, updateCreditor } from '@/lib/project-creditors';
import { logActivity } from '@/lib/activity-logger';

export const dynamic = 'force-dynamic';

/** Creditori del progetto: elenco, aggiunta, modifica, eliminazione e importazione. */
function fail(error: any) {
  if (error?.message === 'UNAUTHORIZED') return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
  if (error?.message === 'FORBIDDEN') return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
  return NextResponse.json({ error: 'Operazione non riuscita' }, { status: 500 });
}

// Sono dati economici: leggerli basta essere nel progetto, modificarli serve almeno "editor"
async function guard(params: Promise<{ id: string }>, min: 'viewer' | 'editor') {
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

function payload(projectId: string, extra: Record<string, unknown> = {}) {
  const creditors = listCreditors(projectId);
  return NextResponse.json({ success: true, ...extra, creditors, summary: summarize(creditors) });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const g = await guard(params, 'viewer');
    if ('res' in g) return g.res;
    return payload(g.id);
  } catch (e) {
    return fail(e);
  }
}

/** Un creditore ({ name, … }) oppure un'importazione ({ rows: [...] }). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const g = await guard(params, 'editor');
    if ('res' in g) return g.res;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (Array.isArray(body.rows)) {
      const r = importCreditors(g.id, body.rows as Array<Record<string, unknown>>, g.user!.userId);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
      await logActivity({
        entityType: 'project',
        entityId: g.id,
        action: 'project_creditors_imported',
        performedBy: g.user!.userId,
        details: { added: r.added },
      });
      return payload(g.id, { added: r.added });
    }
    const r = addCreditor(g.id, body, g.user!.userId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    await logActivity({
      entityType: 'project',
      entityId: g.id,
      action: 'project_creditor_added',
      performedBy: g.user!.userId,
      details: { creditorId: r.id, name: body.name ?? null },
    });
    return payload(g.id, { id: r.id });
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const g = await guard(params, 'editor');
    if ('res' in g) return g.res;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (typeof body.creditorId !== 'string') return NextResponse.json({ error: 'Creditore mancante' }, { status: 400 });
    const { creditorId, ...fields } = body;
    const r = updateCreditor(g.id, creditorId as string, fields);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    await logActivity({
      entityType: 'project',
      entityId: g.id,
      action: 'project_creditor_updated',
      performedBy: g.user!.userId,
      details: { creditorId, fields: Object.keys(fields) },
    });
    return payload(g.id);
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const g = await guard(params, 'editor');
    if ('res' in g) return g.res;
    const creditorId = new URL(request.url).searchParams.get('creditorId') || '';
    if (!removeCreditor(g.id, creditorId)) return NextResponse.json({ error: 'Creditore non trovato nel progetto' }, { status: 404 });
    await logActivity({
      entityType: 'project',
      entityId: g.id,
      action: 'project_creditor_removed',
      performedBy: g.user!.userId,
      details: { creditorId },
    });
    return payload(g.id);
  } catch (e) {
    return fail(e);
  }
}
