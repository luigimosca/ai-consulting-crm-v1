import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { listViews, saveView } from '@/lib/contact-tags';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const page = new URL(request.url).searchParams.get('page') || 'contacts';
  return NextResponse.json({ views: listViews(user.userId, page) });
}

export async function POST(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const body = await request.json().catch(() => ({}));
  const r = saveView(user.userId, body?.page, body?.name, body?.state);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ success: true, id: r.id });
}
