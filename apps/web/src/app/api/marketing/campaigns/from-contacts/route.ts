import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { createCampaignFromContacts } from '@/lib/marketing-service';

export const dynamic = 'force-dynamic';

const CHANNELS = ['email', 'whatsapp', 'phone_outreach'] as const;

/** Campagna in bozza con i contatti scelti nella Rubrica. Non invia niente. */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(['admin', 'operator']);
    const body = await request.json().catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) return NextResponse.json({ error: 'Dai un nome alla campagna' }, { status: 400 });
    if (!CHANNELS.includes(body?.channel)) return NextResponse.json({ error: 'Scegli il canale' }, { status: 400 });
    if (!Array.isArray(body?.contacts) || body.contacts.length === 0) {
      return NextResponse.json({ error: 'Nessun contatto scelto' }, { status: 400 });
    }
    const contacts = body.contacts
      .filter((c: any) => c && (typeof c.leadId === 'string' || typeof c.companyId === 'string'))
      .map((c: any) => ({ leadId: typeof c.leadId === 'string' ? c.leadId : null, companyId: typeof c.companyId === 'string' ? c.companyId : null }));

    const r = await createCampaignFromContacts(
      {
        name: name.slice(0, 120),
        channel: body.channel,
        contentSubject: typeof body.contentSubject === 'string' ? body.contentSubject.slice(0, 200) : undefined,
        contentBody: typeof body.contentBody === 'string' ? body.contentBody.slice(0, 5000) : undefined,
        notes: typeof body.notes === 'string' ? body.notes.slice(0, 1000) : undefined,
        contacts,
      },
      user
    );
    return NextResponse.json({ success: true, ...r, campaignId: r.campaign.id }, { status: 201 });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') return NextResponse.json({ error: 'Non autenticato' }, { status: 401 });
    if (error?.message === 'FORBIDDEN') return NextResponse.json({ error: 'Accesso non autorizzato' }, { status: 403 });
    if (String(error?.message || '').startsWith('INVALID_INPUT:')) {
      return NextResponse.json({ error: error.message.replace('INVALID_INPUT: ', '') }, { status: 400 });
    }
    console.error('Errore campagna dai contatti:', error);
    return NextResponse.json({ error: 'Non sono riuscito a creare la campagna' }, { status: 500 });
  }
}
