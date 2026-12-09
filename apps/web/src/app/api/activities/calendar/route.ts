import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getCalendarEvents, type CalendarEvent } from '@/lib/activities-service';
import { isGoogleCalendarConnected, listGoogleEvents } from '@/lib/google-calendar';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const user = await requireAuth(['admin', 'operator']);
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');
    const userId = searchParams.get('userId') || undefined;
    const leadId = searchParams.get('leadId') || undefined;
    const companyId = searchParams.get('companyId') || undefined;

    if (!startDate || !endDate) {
      return NextResponse.json(
        { error: 'Parametri startDate e endDate obbligatori' },
        { status: 400 }
      );
    }

    const events: CalendarEvent[] = await getCalendarEvents({
      startDate,
      endDate,
      userId,
      leadId,
      companyId,
    });

    // The signed-in user's own Google Calendar (read live), only in the
    // unfiltered personal view.
    let google: { connected: boolean; error?: string } = { connected: false };
    if (!leadId && !companyId && (!userId || userId === user.userId) && isGoogleCalendarConnected(user.userId)) {
      google = { connected: true };
      try {
        events.push(...(await listGoogleEvents(user.userId, startDate, endDate)));
        events.sort((a, b) => a.startTime.localeCompare(b.startTime));
      } catch (err) {
        google.error = err instanceof Error ? err.message : 'Google Calendar non raggiungibile';
      }
    }

    return NextResponse.json({ success: true, events, google });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso non autorizzato' }, { status: 403 });
    }
    return NextResponse.json(
      { error: error.message || 'Errore durante il recupero del calendario' },
      { status: 500 }
    );
  }
}
