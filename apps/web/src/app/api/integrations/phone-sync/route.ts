import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { clearUnmatchedCall, createPhoneSyncToken, disablePhoneSync, isPhoneSyncEnabled, lastPhoneSignal, lastUnmatchedCall, listCallsToComplete } from '@/lib/phone-sync';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

function baseUrl(request: Request) {
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || 'ai-consulting-crm.fly.dev';
  const proto = request.headers.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

/** Stato del collegamento col telefono e chiamate a cui manca l'esito. */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  return NextResponse.json(
    {
      enabled: isPhoneSyncEnabled(user.userId),
      lastSignal: lastPhoneSignal(user.userId),
      toComplete: listCallsToComplete(user),
      // Chiamata appena finita che il server non ha collegato: verso e durata per la finestra dell'esito
      lastUnmatched: lastUnmatchedCall(user.userId),
    },
    { headers: noStore }
  );
}

/** Crea un nuovo codice personale (il precedente smette di funzionare) e restituisce gli indirizzi da copiare. */
export async function POST(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const token = createPhoneSyncToken(user.userId);
  const base = `${baseUrl(request)}/api/public/phone-calls?token=${encodeURIComponent(token)}`;
  return NextResponse.json(
    {
      enabled: true,
      // Una sola macro: MacroDroid mette al posto delle parentesi il tipo di chiamata e il numero
      url: `${base}&event={trigger_that_fired}&number={call_number}`,
    },
    { headers: noStore }
  );
}

/** Scollega il telefono (oppure, con ?unmatched=1, dimentica la chiamata appena usata). */
export async function DELETE(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (new URL(request.url).searchParams.get('unmatched') === '1') {
    clearUnmatchedCall(user.userId);
    return NextResponse.json({ ok: true }, { headers: noStore });
  }
  disablePhoneSync(user.userId);
  return NextResponse.json({ enabled: false }, { headers: noStore });
}
