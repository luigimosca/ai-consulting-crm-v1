import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getCompanyCampaignHistory } from '@/lib/marketing-service';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAuth(['admin', 'operator']);
    const { id } = await params;

    const history = await getCompanyCampaignHistory(id);
    return NextResponse.json({ success: true, history });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    }
    return NextResponse.json(
      { error: error.message || "Errore durante il recupero dello storico campagne dell'azienda" },
      { status: 500 }
    );
  }
}
