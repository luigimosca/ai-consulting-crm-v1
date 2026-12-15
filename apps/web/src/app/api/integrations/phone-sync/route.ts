import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { createPhoneSyncToken, disablePhoneSync, isPhoneSyncEnabled, listCallsToComplete } from '@/lib/phone-sync';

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
  return NextResponse.json({ enabled: isPhoneSyncEnabled(user.userId), toComplete: listCallsToComplete(user) }, { headers: noStore });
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
      urls: {
        incoming: `${base}&event=incoming&number={call_number}`,
        outgoing: `${base}&event=outgoing&number={call_number}`,
        ended: `${base}&event=ended&number={call_number}`,
        missed: `${base}&event=missed&number={call_number}`,
      },
    },
    { headers: noStore }
  );
}

/** Scollega il telefono: il codice smette di funzionare. */
export async function DELETE() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  disablePhoneSync(user.userId);
  return NextResponse.json({ enabled: false }, { headers: noStore });
}
