import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { createTag, listTags } from '@/lib/contact-tags';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  return NextResponse.json({ tags: listTags() });
}

export async function POST(request: Request) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const body = await request.json().catch(() => ({}));
  const r = createTag(body?.name, body?.color, user.userId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ success: true, tag: r.tag, existed: r.existed }, { status: r.existed ? 200 : 201 });
}
