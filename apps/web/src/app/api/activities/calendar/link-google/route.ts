import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { db, leads, companies } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { GoogleCalendarError, linkGoogleEventToCrm } from '@/lib/google-calendar';
import { logActivity } from '@/lib/activity-logger';

export const dynamic = 'force-dynamic';

/** Collega un evento del proprio Google Calendar a una scheda. Body: { googleEventId, leadId? | companyId? } */
export async function POST(request: Request) {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  const body = (await request.json().catch(() => ({}))) as { googleEventId?: unknown; leadId?: unknown; companyId?: unknown };
  const raw = typeof body.googleEventId === 'string' ? body.googleEventId.replace(/^google_/, '') : '';
  if (!/^[a-zA-Z0-9_-]{5,200}$/.test(raw)) return NextResponse.json({ error: 'Evento non valido' }, { status: 400 });
  const leadId = typeof body.leadId === 'string' && body.leadId ? body.leadId : null;
  const companyId = !leadId && typeof body.companyId === 'string' && body.companyId ? body.companyId : null;
  if (!leadId && !companyId) return NextResponse.json({ error: 'Scegli la scheda da collegare' }, { status: 400 });
  if (leadId && !db.select({ id: leads.id }).from(leads).where(eq(leads.id, leadId)).get()) {
    return NextResponse.json({ error: 'Scheda non trovata' }, { status: 404 });
  }
  if (companyId && !db.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId)).get()) {
    return NextResponse.json({ error: 'Scheda non trovata' }, { status: 404 });
  }

  try {
    const result = await linkGoogleEventToCrm(user.userId, raw, { leadId, companyId });
    await logActivity({
      entityType: leadId ? 'lead' : 'company',
      entityId: (leadId || companyId)!,
      action: 'google_event_linked',
      performedBy: user.userId,
      details: { appointmentId: result.appointmentId },
    });
    return NextResponse.json({ success: true, ...result });
  } catch (e) {
    if (e instanceof GoogleCalendarError) {
      return NextResponse.json({ error: e.message }, { status: e.httpStatus && e.httpStatus < 500 ? e.httpStatus : 502 });
    }
    console.error('[calendar/link-google] errore', e);
    return NextResponse.json({ error: 'Collegamento non riuscito' }, { status: 500 });
  }
}
