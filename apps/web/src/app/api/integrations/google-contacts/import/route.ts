import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { db, leads } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { GoogleContactsError, importContactsAsLeads, listImportableContacts } from '@/lib/google-contacts';

export const dynamic = 'force-dynamic';

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : 'Errore Google Contatti';
  const status = error instanceof GoogleContactsError && error.httpStatus === 401 ? 401 : 502;
  return NextResponse.json({ success: false, error: message }, { status });
}

/** Contatti della rubrica Google, con l'indicazione di quelli già presenti nel CRM. */
export async function GET(request: Request) {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  const params = new URL(request.url).searchParams;
  const q = params.get('q') || '';
  // ?phone=… cerca il contatto con quel numero esatto (chi ha appena chiamato)
  const phone = (params.get('phone') || '').replace(/[^\d+]/g, '').slice(0, 20);
  if (params.has('phone') && phone.replace(/\D/g, '').length < 6) {
    return NextResponse.json({ success: true, total: 0, contacts: [] });
  }
  try {
    const contacts = await listImportableContacts(user.userId, q, phone ? { phone } : {});
    return NextResponse.json({ success: true, total: contacts.length, contacts: contacts.slice(0, 300) });
  } catch (error) {
    return failure(error);
  }
}

/** Importa come prospect (o partner) i contatti scelti. */
export async function POST(request: Request) {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  const body = (await request.json().catch(() => ({}))) as {
    items?: Array<{ resourceName?: unknown; leadType?: unknown }>;
    referredByLeadId?: unknown;
  };
  const items = (Array.isArray(body.items) ? body.items : [])
    .filter((i) => typeof i?.resourceName === 'string' && /^people\/[\w-]+$/.test(i.resourceName as string))
    .slice(0, 200)
    .map((i) => ({
      resourceName: i.resourceName as string,
      leadType: i.leadType === 'partner' ? ('partner' as const) : ('prospect' as const),
    }));
  if (!items.length) return NextResponse.json({ success: false, error: 'Nessun contatto scelto' }, { status: 400 });

  const referredByLeadId = typeof body.referredByLeadId === 'string' && body.referredByLeadId ? body.referredByLeadId : null;
  if (referredByLeadId && !db.select({ id: leads.id }).from(leads).where(eq(leads.id, referredByLeadId)).get()) {
    return NextResponse.json({ success: false, error: 'Il partner scelto non esiste' }, { status: 400 });
  }

  try {
    const result = await importContactsAsLeads(
      user.userId,
      items.map((i) => ({ ...i, referredByLeadId }))
    );
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return failure(error);
  }
}
