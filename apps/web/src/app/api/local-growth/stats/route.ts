import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import {
  getLocalGrowthStats,
  listLocalGrowthCompanies,
  createLocalGrowthCompany,
  setupFullLocalGrowthForCompany,
} from '@/lib/local-growth-service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireAuth(['admin', 'operator']);
    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId') || undefined;

    const companies = listLocalGrowthCompanies();
    const stats = await getLocalGrowthStats(companyId);
    return NextResponse.json({ success: true, stats, companies });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    }
    return NextResponse.json(
      { error: error.message || 'Errore durante il recupero delle statistiche' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth(['admin', 'operator']);
    const body = await request.json();

    if (body.action === 'create_company') {
      if (!body.name || !body.name.trim()) {
        return NextResponse.json(
          { error: 'Il nome dell attività locale è obbligatorio' },
          { status: 400 }
        );
      }
      const company = await createLocalGrowthCompany(
        {
          name: body.name,
          city: body.city,
          sector: body.sector,
          address: body.address,
          phone: body.phone,
          email: body.email,
          website: body.website,
        },
        user
      );
      let setupResult = null;
      if (body.runFullSetup) {
        setupResult = await setupFullLocalGrowthForCompany(company.id, user, company.city);
      }
      const companies = listLocalGrowthCompanies();
      return NextResponse.json({
        success: true,
        company,
        companies,
        setupResult,
        message: body.runFullSetup
          ? `Attività "${company.name}" (${company.city}) creata con Setup Completo Fasi 1-4 attivo!`
          : `Attività "${company.name}" (${company.city}) creata e pronta all'uso!`,
      });
    }

    if (body.action === 'full_setup') {
      const result = await setupFullLocalGrowthForCompany(
        body.companyId,
        user,
        body.targetCity
      );
      const companies = listLocalGrowthCompanies();
      const stats = await getLocalGrowthStats(result.companyId);
      return NextResponse.json({
        success: true,
        result,
        companies,
        stats,
        message: `Setup Completo eseguito per ${result.companyName} (${result.city}): 12 post Social PED, Recensioni & Offerta Google Maps, Agente WhatsApp 24/7 + 3 Chat e Sito Vetrina Pubblico con 4 Articoli Blog SEO!`,
      });
    }

    return NextResponse.json({ error: 'Azione non valida' }, { status: 400 });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autenticato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    }
    return NextResponse.json(
      { error: error.message || 'Errore durante l operazione' },
      { status: 500 }
    );
  }
}
