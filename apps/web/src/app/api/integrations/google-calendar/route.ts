import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { disconnectGoogleCalendar, getGoogleCalendarStatus } from '@/lib/google-calendar';

export const dynamic = 'force-dynamic';

/** State of the signed-in user's Google Calendar link (no tokens are ever returned). */
export async function GET() {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  return NextResponse.json({ success: true, ...getGoogleCalendarStatus(user.userId) });
}

/** Unlinks Google Calendar: revokes the grant at Google and deletes the stored tokens. */
export async function DELETE() {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  await disconnectGoogleCalendar(user.userId);
  return NextResponse.json({ success: true, ...getGoogleCalendarStatus(user.userId) });
}
