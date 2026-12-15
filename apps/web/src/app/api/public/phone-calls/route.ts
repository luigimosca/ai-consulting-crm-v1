import { NextResponse } from 'next/server';
import { handlePhoneEvent, PHONE_EVENTS, userFromPhoneToken, type PhoneEvent } from '@/lib/phone-sync';

export const dynamic = 'force-dynamic';

/**
 * Riceve dal telefono (app MacroDroid) inizio, fine e chiamate perse.
 * Protetto dal codice personale nel parametro "token": senza codice valido non fa nulla.
 *   ?token=…&event=incoming|outgoing|ended|missed&number=…[&duration=secondi]
 * Accetta GET o POST (parametri nell'indirizzo, in JSON o in un modulo).
 */
async function handle(request: Request) {
  const url = new URL(request.url);
  const params: Record<string, string> = {};
  url.searchParams.forEach((v, k) => (params[k] = v));

  if (request.method === 'POST') {
    try {
      const type = request.headers.get('content-type') || '';
      if (type.includes('application/json')) {
        const body = await request.json();
        if (body && typeof body === 'object') for (const [k, v] of Object.entries(body)) if (v != null) params[k] ??= String(v);
      } else if (type.includes('form')) {
        const form = await request.formData();
        form.forEach((v, k) => (params[k] ??= String(v)));
      }
    } catch {
      // corpo non leggibile: valgono i parametri dell'indirizzo
    }
  }

  const user = userFromPhoneToken(params.token || request.headers.get('x-crm-token'));
  if (!user) return NextResponse.json({ ok: false, error: 'Codice non valido' }, { status: 401 });

  const event = (params.event || '').trim().toLowerCase() as PhoneEvent;
  if (!PHONE_EVENTS.includes(event)) {
    return NextResponse.json({ ok: false, error: 'Evento non riconosciuto' }, { status: 400 });
  }
  // MacroDroid scrive "+39…": nell'indirizzo il + può diventare uno spazio, ma contano solo le cifre
  const number = (params.number || params.call_number || '').slice(0, 40);
  const durationRaw = params.duration != null && params.duration !== '' ? Number(params.duration) : null;
  const durationSeconds = durationRaw != null && Number.isFinite(durationRaw) && durationRaw >= 0 ? Math.round(durationRaw) : null;

  try {
    const { result } = await handlePhoneEvent(user, event, number, { durationSeconds });
    return NextResponse.json({ ok: true, result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[phone-calls] errore registrazione chiamata', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: 'Errore interno' }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
