import { NextResponse } from 'next/server';
import { requireAuth, checkUserProjectAccess } from '@/lib/auth';
import { openProjectsFor } from '@/lib/project-contacts';

export const dynamic = 'force-dynamic';

/** Progetti aperti in cui compare una persona o azienda: per "Riguarda:" nelle finestre dell'esito. */
export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const q = new URL(request.url).searchParams;
    const leadId = q.get('leadId');
    const companyId = q.get('companyId');
    const list = openProjectsFor({ leadId, companyId }).filter((p) => checkUserProjectAccess(user, p.id, 'viewer'));
    return NextResponse.json({ success: true, projects: list });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
    return NextResponse.json({ projects: [] });
  }
}
