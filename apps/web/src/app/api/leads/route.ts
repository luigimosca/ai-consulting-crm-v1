import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { db, leads, demoRequests, websiteAnalysis, decisionMakers, quotes, users } from '@ai-crm/db';
import { desc, eq, and, sql } from 'drizzle-orm';
import { calculateScore } from '@ai-crm/ai';
import { syncLeadNextStepCallback } from '@/lib/lead-next-step';
import { scheduleGoogleContactSync } from '@/lib/google-contacts';
import { findExistingLead } from '@/lib/lead-duplicates';
import { getAccessScope, limitLead } from '@/lib/access-scope';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(request.url);
    const sector = searchParams.get('sector');
    const status = searchParams.get('status');
    const search = searchParams.get('search');

    const allLeads = db.select().from(leads).orderBy(desc(leads.createdAt)).all();
    
    // Recupera analisi website per badge e-commerce e tech stack
    let analysisByLead = new Map<string, any>();
    try {
      const allWebAnalysis = db.select().from(websiteAnalysis).all();
      for (const w of allWebAnalysis) {
        analysisByLead.set(w.leadId, w);
      }
    } catch (e) {
      // websiteAnalysis table might be empty
    }

    // Recupera decision maker principali per ciascun lead
    let dmByLead = new Map<string, any>();
    try {
      const allDms = db.select().from(decisionMakers).all();
      for (const dm of allDms) {
        if (!dmByLead.has(dm.leadId)) {
          dmByLead.set(dm.leadId, dm);
        } else {
          // Mantieni quello a seniority o confidence più alta
          const existing = dmByLead.get(dm.leadId);
          if ((dm.confidence || 0) > (existing.confidence || 0)) {
            dmByLead.set(dm.leadId, dm);
          }
        }
      }
    } catch (e) {
      // decisionMakers table might be empty
    }

    // Preventivi per lead: numero e valore di quelli ancora aperti
    const quotesByLead = new Map<string, { count: number; openValue: number; accepted: number }>();
    for (const q of db
      .select({ leadId: quotes.leadId, status: quotes.status, totalAmount: quotes.totalAmount })
      .from(quotes)
      .all()) {
      if (!q.leadId) continue;
      const s = quotesByLead.get(q.leadId) || { count: 0, openValue: 0, accepted: 0 };
      s.count += 1;
      if (['bozza', 'in_approvazione_interna', 'approvato_internamente', 'inviato'].includes(q.status)) s.openValue += q.totalAmount || 0;
      if (q.status === 'accettato') s.accepted += q.totalAmount || 0;
      quotesByLead.set(q.leadId, s);
    }
    const userNames = new Map(db.select({ id: users.id, name: users.name }).from(users).all().map((u) => [u.id, u.name]));

    // Partner: chi ci ha segnalato il prospect e quanti clienti ci ha portato
    const leadById = new Map(allLeads.map((l) => [l.id, l]));
    const referrals = new Map<string, { count: number; won: number; value: number }>();
    for (const l of allLeads) {
      if (!l.referredByLeadId) continue;
      const r = referrals.get(l.referredByLeadId) || { count: 0, won: 0, value: 0 };
      r.count += 1;
      if (l.status === 'convertito') r.won += 1;
      if (l.status !== 'perso') r.value += l.estimatedValue ?? quotesByLead.get(l.id)?.openValue ?? 0;
      referrals.set(l.referredByLeadId, r);
    }

    const enrichedLeads = allLeads.map((l) => {
      const w = analysisByLead.get(l.id);
      const dm = dmByLead.get(l.id);
      let isEcom = Boolean(w?.isEcommerce || l.sector === 'ecommerce');
      let platform = w?.cms || null;

      if (!isEcom && l.notes) {
        if (/shopify/i.test(l.notes)) {
          isEcom = true;
          platform = 'Shopify';
        } else if (/woocommerce/i.test(l.notes)) {
          isEcom = true;
          platform = 'WooCommerce';
        } else if (/prestashop/i.test(l.notes)) {
          isEcom = true;
          platform = 'PrestaShop';
        } else if (/magento/i.test(l.notes)) {
          isEcom = true;
          platform = 'Magento';
        } else if (/ecommerce|e-commerce|carrello|shop online/i.test(l.notes)) {
          isEcom = true;
        }
      }

      return {
        ...l,
        ownerName: l.ownerId ? userNames.get(l.ownerId) || null : null,
        referredByName: l.referredByLeadId ? leadById.get(l.referredByLeadId)?.companyName || null : null,
        referredByContact: l.referredByLeadId ? leadById.get(l.referredByLeadId)?.contactName || null : null,
        referralsCount: referrals.get(l.id)?.count || 0,
        referralsWon: referrals.get(l.id)?.won || 0,
        referralsValue: referrals.get(l.id)?.value || 0,
        quotesCount: quotesByLead.get(l.id)?.count || 0,
        openQuotesValue: quotesByLead.get(l.id)?.openValue || 0,
        acceptedQuotesValue: quotesByLead.get(l.id)?.accepted || 0,
        isEcommerce: isEcom,
        ecommercePlatform: platform,
        cms: w?.cms || null,
        hasWhatsapp: Boolean(w?.hasWhatsapp),
        hasBooking: Boolean(w?.hasBooking),
        primaryDecisionMaker: dm ? {
          fullName: dm.fullName,
          role: dm.role,
          seniority: dm.seniority,
          department: dm.department,
          email: dm.email,
          phone: dm.phone,
          linkedinUrl: dm.linkedinUrl,
          confidence: dm.confidence,
        } : null,
      };
    });

    let filtered = enrichedLeads;
    if (sector && sector !== 'all') {
      filtered = filtered.filter((l) => l.sector === sector);
    }
    if (status && status !== 'all') {
      filtered = filtered.filter((l) => l.status === status);
    }
    if (search) {
      const q = search.toLowerCase().trim();
      filtered = filtered.filter(
        (l) =>
          (l.companyName && l.companyName.toLowerCase().includes(q)) ||
          (l.contactName && l.contactName.toLowerCase().includes(q)) ||
          (l.city && l.city.toLowerCase().includes(q)) ||
          (l.email && l.email.toLowerCase().includes(q)) ||
          (l.ecommercePlatform && l.ecommercePlatform.toLowerCase().includes(q))
      );
    }

    const scope = getAccessScope(auth);
    if (scope) filtered = filtered.filter((l) => scope.leadIds.has(l.id)).map((l) => limitLead(l, scope));

    return NextResponse.json(
      { leads: filtered, count: filtered.length },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
        },
      }
    );
  } catch (error) {
    console.error('Error fetching leads:', error);
    return NextResponse.json({ error: 'Errore nel recupero dei lead' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();
    const {
      companyName,
      website,
      source = 'maps',
      sector = 'local_services',
      phone,
      email,
      address,
      city,
      notes,
      contactName,
      contactRole,
      nextAction,
      nextActionDate,
      estimatedValue,
      ownerId,
      leadType,
      referredByLeadId,
    } = body;

    if (!companyName) {
      return NextResponse.json({ error: 'Nome azienda obbligatorio' }, { status: 400 });
    }

    // Controllo duplicati esistenti nel database (per nome azienda e città)
    const existing = db
      .select()
      .from(leads)
      .where(eq(leads.companyName, companyName))
      .all();

    const person = typeof contactName === 'string' ? contactName.trim().toLowerCase() : '';
    const matchedLead = existing.find(
      (l) =>
        (!city || !l.city || l.city.toLowerCase() === city.toLowerCase()) &&
        // Stesso studio/azienda ma un'altra persona (es. due avvocati dello stesso studio): non è un doppione
        (!person || (l.contactName || '').trim().toLowerCase() === person)
    );

    if (matchedLead) {
      return NextResponse.json({
        success: true,
        alreadyExists: true,
        lead: matchedLead,
        message: 'Lead già presente nel CRM',
      });
    }

    // Stessa persona con un altro nome scheda: stesso telefono, stessa email o stesso nome e cognome
    // Il nome della persona, se c'è: due persone dello stesso studio non sono un doppione
    const same = findExistingLead({ names: [contactName || companyName], phones: [phone], emails: [email] });
    if (same) {
      return NextResponse.json({
        success: true,
        alreadyExists: true,
        matchedBy: same.reason,
        lead: { id: same.lead.id, companyName: same.lead.companyName },
        message: `Esiste già una scheda con lo stesso ${same.reason}`,
      });
    }

    if (leadType !== undefined && !['prospect', 'partner', 'professionista'].includes(leadType)) {
      return NextResponse.json({ error: 'Tipo non valido' }, { status: 400 });
    }
    if (referredByLeadId && !db.select({ id: leads.id }).from(leads).where(eq(leads.id, referredByLeadId)).get()) {
      return NextResponse.json({ error: 'Il contatto che ha segnalato il prospect non esiste' }, { status: 400 });
    }

    // Calculate score
    const scoreResult = calculateScore({
      sector,
      website,
      source,
      phone,
      email,
    });

    const now = new Date().toISOString();
    const newLeadId = `lead_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const newLead = {
      id: newLeadId,
      companyName,
      website: website || null,
      source: (referredByLeadId && !body.source ? 'referral' : source) as 'sito' | 'maps' | 'directory' | 'referral',
      leadType: (leadType || 'prospect') as 'prospect' | 'partner' | 'professionista',
      referredByLeadId: referredByLeadId || null,
      sector: sector as any,
      score: scoreResult.total,
      status: 'nuovo' as const,
      phone: phone || null,
      email: email || null,
      address: address || null,
      city: city || null,
      notes: notes || null,
      contactName: contactName || null,
      contactRole: contactRole || null,
      nextAction: nextAction || null,
      nextActionDate: nextActionDate || null,
      estimatedValue:
        estimatedValue === undefined || estimatedValue === null || estimatedValue === ''
          ? null
          : Math.max(0, Math.round(Number(estimatedValue)) || 0),
      ownerId: ownerId || auth.userId || null,
      createdAt: now,
      updatedAt: now,
    };

    db.insert(leads).values(newLead).run();
    if (newLead.nextActionDate) syncLeadNextStepCallback(newLeadId, auth.userId);
    scheduleGoogleContactSync('lead', newLeadId);

    // Il cliente (azienda) nasce solo con "Converti in azienda" o all'accettazione di un preventivo,
    // così Prospect e Clienti non si duplicano.

    return NextResponse.json({ success: true, lead: newLead }, { status: 201 });
  } catch (error) {
    console.error('Error creating lead:', error);
    return NextResponse.json({ error: 'Errore durante la creazione del lead' }, { status: 500 });
  }
}
