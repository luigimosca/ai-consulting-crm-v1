import { consentPatch, tagsGet, tagsPut } from '@/lib/contact-tags-route';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return tagsGet({ type: 'company', id });
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return tagsPut({ type: 'company', id }, request);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return consentPatch({ type: 'company', id }, request);
}
