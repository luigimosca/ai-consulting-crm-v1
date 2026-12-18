import { timelineGet } from '@/lib/contact-timeline-route';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return timelineGet({ type: 'company', id });
}
