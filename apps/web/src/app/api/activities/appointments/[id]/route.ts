import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getAccessScope, activityTargetAllowed } from '@/lib/access-scope';
import {
  getAppointmentById,
  updateAppointment,
  deleteAppointment,
} from '@/lib/activities-service';
import { parseGoogleSyncOptions } from '@/lib/google-calendar';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth(['admin', 'operator']);
    const { id } = await params;
    const appointment = await getAppointmentById(id);

    if (!appointment) {
      return NextResponse.json({ error: 'Appuntamento non trovato' }, { status: 404 });
    }

    return NextResponse.json({ success: true, appointment });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso non autorizzato' }, { status: 403 });
    }
    return NextResponse.json(
      { error: error.message || "Errore durante il recupero dell'appuntamento" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(['admin', 'operator']);
    const { id } = await params;
    const body = await request.json();

    if (!activityTargetAllowed(getAccessScope(user), body)) {
      return NextResponse.json({ error: 'Non hai accesso a questa scheda' }, { status: 403 });
    }
    const updated = await updateAppointment(id, { ...body, google: parseGoogleSyncOptions(body?.google) }, user);
    if (!updated) {
      return NextResponse.json({ error: 'Appuntamento non trovato' }, { status: 404 });
    }

    return NextResponse.json({ success: true, appointment: updated });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso non autorizzato' }, { status: 403 });
    }
    return NextResponse.json(
      { error: error.message || "Errore durante l'aggiornamento dell'appuntamento" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth(['admin', 'operator']);
    const { id } = await params;

    // ?notify=1 also emails the Google Calendar attendees about the cancellation.
    const notify = new URL(request.url).searchParams.get('notify') === '1';
    const ok = await deleteAppointment(id, user, { notifyAttendees: notify });
    if (!ok) {
      return NextResponse.json({ error: 'Appuntamento non trovato' }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: 'Appuntamento eliminato con successo' });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso non autorizzato' }, { status: 403 });
    }
    return NextResponse.json(
      { error: error.message || "Errore durante l'eliminazione dell'appuntamento" },
      { status: 500 }
    );
  }
}
