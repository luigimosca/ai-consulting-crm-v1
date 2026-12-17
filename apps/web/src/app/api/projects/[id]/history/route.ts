import { NextResponse } from 'next/server';
import { db, projects } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { requireAuth, checkUserProjectAccess } from '@/lib/auth';
import { projectHistory } from '@/lib/project-contacts';

export const dynamic = 'force-dynamic';

/** Storico del progetto: chiamate, riunioni, richiamate e task (?mode=tutto per includere il resto delle persone coinvolte). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth();
    const { id } = await params;
    if (!db.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get()) {
      return NextResponse.json({ error: 'Progetto non trovato' }, { status: 404 });
    }
    if (!checkUserProjectAccess(user, id, 'viewer')) {
      return NextResponse.json({ error: 'Accesso negato al progetto' }, { status: 403 });
    }
    const mode = new URL(request.url).searchParams.get('mode') === 'tutto' ? 'tutto' : 'progetto';
    return NextResponse.json({ success: true, mode, items: projectHistory(id, mode) });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
    if (error?.message === 'FORBIDDEN') return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    return NextResponse.json({ error: 'Storico non disponibile' }, { status: 500 });
  }
}
