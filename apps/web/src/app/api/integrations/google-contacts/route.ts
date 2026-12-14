import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { disconnectGoogleContacts, getGoogleContactsStatus } from '@/lib/google-contacts';

export const dynamic = 'force-dynamic';

/** Stato del collegamento a Google Contatti (nessun token viene mai restituito). */
export async function GET() {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  return NextResponse.json({ success: true, ...getGoogleContactsStatus(user.userId) });
}

/** Scollega la rubrica: i contatti già creati in Google restano, i token vengono cancellati. */
export async function DELETE() {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  await disconnectGoogleContacts(user.userId);
  return NextResponse.json({ success: true, ...getGoogleContactsStatus(user.userId) });
}
