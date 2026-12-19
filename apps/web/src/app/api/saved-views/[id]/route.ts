import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { deleteView } from '@/lib/contact-tags';

export const dynamic = 'force-dynamic';

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const { id } = await params;
  if (!deleteView(user.userId, id)) return NextResponse.json({ error: 'Vista non trovata' }, { status: 404 });
  return NextResponse.json({ success: true });
}
