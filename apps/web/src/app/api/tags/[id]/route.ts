import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity-logger';
import { deleteTag, updateTag } from '@/lib/contact-tags';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const r = updateTag(id, { name: body?.name, color: body?.color });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ success: true });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const { id } = await params;
  if (!deleteTag(id)) return NextResponse.json({ error: 'Etichetta non trovata' }, { status: 404 });
  await logActivity({ entityType: 'contact_tag', entityId: id, action: 'contact_tag_deleted', performedBy: user.userId, details: {} });
  return NextResponse.json({ success: true });
}
