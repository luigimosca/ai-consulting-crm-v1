import { notePost, noteDelete } from '@/lib/contact-timeline-route';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return notePost({ type: 'lead', id }, request);
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return noteDelete({ type: 'lead', id }, request);
}
