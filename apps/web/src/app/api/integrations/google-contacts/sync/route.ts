import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { GoogleContactsError, getGoogleContactsStatus, syncAllForUser } from '@/lib/google-contacts';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** "Sincronizza ora": porta in Google tutti i prospect, partner e clienti con telefono o email. */
export async function POST() {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  try {
    const summary = await syncAllForUser(user.userId);
    return NextResponse.json({ success: true, summary, ...getGoogleContactsStatus(user.userId) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sincronizzazione non riuscita';
    const status = error instanceof GoogleContactsError && error.httpStatus === 401 ? 401 : 502;
    return NextResponse.json({ success: false, error: message, ...getGoogleContactsStatus(user.userId) }, { status });
  }
}
