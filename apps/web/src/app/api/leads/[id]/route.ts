import { NextResponse } from 'next/server';
import { removeTagsOf } from '@/lib/contact-tags';
import { requireApiUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity-logger';
import { getAccessScope, limitLead, LIMITED_LEAD_READONLY_FIELDS } from '@/lib/access-scope';
import { syncLeadNextStepCallback } from '@/lib/lead-next-step';
import { scheduleGoogleContactSync } from '@/lib/google-contacts';
import { 
  db, 
  leads, 
  enrichmentData, 
  demoRequests, 
  enrichmentRuns, 
  websiteAnalysis, 
  publicContacts, 
  financialIndicators, 
  reviewsSignals, 
  growthSignals, 
  enrichmentSources, 
  chatMessages,
  googleContactLinks,
  entityCollaborators
} from '@ai-crm/db';
import { and, eq, desc } from 'drizzle-orm';
import { calculateScore } from '@ai-crm/ai';

/** Partner: chi ha segnalato il lead e quali prospect ha portato lui. */
function withReferrals(lead: typeof leads.$inferSelect) {
  const referrer = lead.referredByLeadId
    ? db
        .select({ id: leads.id, companyName: leads.companyName, contactName: leads.contactName, leadType: leads.leadType })
        .from(leads)
        .where(eq(leads.id, lead.referredByLeadId))
        .get() || null
    : null;
  const referrals = db
    .select({
      id: leads.id,
      companyName: leads.companyName,
      contactName: leads.contactName,
      status: leads.status,
      estimatedValue: leads.estimatedValue,
    })
    .from(leads)
    .where(eq(leads.referredByLeadId, lead.id))
    .all();
  return { ...lead, referrer, referrals };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const lead = db.select().from(leads).where(eq(leads.id, id)).get();

    if (!lead) {
      return NextResponse.json({ error: 'Lead non trovato' }, { status: 404 });
    }

    // Fetch associated enrichment data
    const enrichment = db
      .select()
      .from(enrichmentData)
      .where(eq(enrichmentData.leadId, id))
      .orderBy(desc(enrichmentData.enrichedAt))
      .get();

    // Fetch demo requests
    const demos = db
      .select()
      .from(demoRequests)
      .where(eq(demoRequests.leadId, id))
      .orderBy(desc(demoRequests.createdAt))
      .all();

    let parsedEnrichment = null;
    if (enrichment) {
      try {
        parsedEnrichment = {
          ...enrichment,
          data: JSON.parse(enrichment.dataJson),
        };
      } catch (e) {
        parsedEnrichment = enrichment;
      }
    }

    return NextResponse.json({
      lead: limitLead(withReferrals(lead), getAccessScope(auth)),
      enrichment: parsedEnrichment,
      demoRequests: demos,
    });
  } catch (error) {
    console.error('Error fetching lead details:', error);
    return NextResponse.json({ error: 'Errore nel recupero del lead' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const body = await request.json();
    const scope = getAccessScope(auth);
    if (scope) {
      for (const k of LIMITED_LEAD_READONLY_FIELDS) delete body[k];
      if (body.status === 'convertito') {
        return NextResponse.json({ error: 'Solo il team interno può segnare un prospect come cliente' }, { status: 403 });
      }
    }
    const { status, notes, score, website, email, phone, companyName, address, city } = body;
    const VALID_STATUS = ['nuovo', 'arricchito', 'in_contatto', 'qualificato', 'proposta', 'convertito', 'perso'];
    if (status && !VALID_STATUS.includes(status)) {
      return NextResponse.json({ error: `Stato non valido: ${status}` }, { status: 400 });
    }

    const lead = db.select().from(leads).where(eq(leads.id, id)).get();
    if (!lead) {
      return NextResponse.json({ error: 'Lead non trovato' }, { status: 404 });
    }

    const updates: Partial<typeof leads.$inferInsert> = {
      updatedAt: new Date().toISOString(),
    };

    if (status) updates.status = status;
    if (notes !== undefined) updates.notes = notes;
    if (score !== undefined) updates.score = score;
    if (website !== undefined) updates.website = website;
    if (email !== undefined) updates.email = email;
    if (phone !== undefined) updates.phone = phone;
    if (companyName !== undefined) updates.companyName = companyName;
    if (address !== undefined) updates.address = address;
    if (city !== undefined) updates.city = city;

    // Campi commerciali: referente, prossimo passo, valore, responsabile, esito
    const clean = (v: unknown) => (typeof v === 'string' ? v.trim() || null : v ?? null) as string | null;
    if (body.contactName !== undefined) updates.contactName = clean(body.contactName);
    if (body.contactRole !== undefined) updates.contactRole = clean(body.contactRole);
    if (body.nextAction !== undefined) updates.nextAction = clean(body.nextAction);
    if (body.nextActionDate !== undefined) {
      const d = clean(body.nextActionDate);
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        return NextResponse.json({ error: 'Data del prossimo passo non valida' }, { status: 400 });
      }
      updates.nextActionDate = d;
    }
    if (body.estimatedValue !== undefined) {
      const v = body.estimatedValue === null || body.estimatedValue === '' ? null : Math.round(Number(body.estimatedValue));
      if (v !== null && (!Number.isFinite(v) || v < 0)) {
        return NextResponse.json({ error: 'Valore stimato non valido' }, { status: 400 });
      }
      updates.estimatedValue = v;
    }
    if (body.ownerId !== undefined) updates.ownerId = clean(body.ownerId);
    if (body.lostReason !== undefined) updates.lostReason = clean(body.lostReason);
    if (body.lastContactAt !== undefined) updates.lastContactAt = clean(body.lastContactAt);
    if (body.leadType !== undefined) {
      if (!['prospect', 'partner', 'professionista'].includes(body.leadType)) {
        return NextResponse.json({ error: 'Tipo non valido' }, { status: 400 });
      }
      updates.leadType = body.leadType;
    }
    if (body.referredByLeadId !== undefined) {
      const ref = clean(body.referredByLeadId);
      if (ref) {
        if (ref === id) return NextResponse.json({ error: 'Un contatto non può segnalare se stesso' }, { status: 400 });
        const referrer = db.select({ id: leads.id, referredByLeadId: leads.referredByLeadId }).from(leads).where(eq(leads.id, ref)).get();
        if (!referrer) return NextResponse.json({ error: 'Il contatto che ha segnalato non esiste' }, { status: 400 });
        if (referrer.referredByLeadId === id) {
          return NextResponse.json({ error: 'Questo contatto è già stato segnalato da questo prospect' }, { status: 400 });
        }
      }
      updates.referredByLeadId = ref;
    }
    // Passare a "contattato" registra il contatto; uscire da "perso" azzera il motivo
    if (status === 'in_contatto' && lead.status !== 'in_contatto' && body.lastContactAt === undefined) {
      updates.lastContactAt = new Date().toISOString();
    }
    if (status && status !== 'perso' && lead.status === 'perso' && body.lostReason === undefined) {
      updates.lostReason = null;
    }

    db.update(leads).set(updates).where(eq(leads.id, id)).run();
    // Il cambio di fase finisce nella cronologia della scheda
    if (status && status !== lead.status) {
      await logActivity({
        entityType: 'lead',
        entityId: id,
        action: 'lead_status_changed',
        performedBy: auth.userId,
        before: { status: lead.status },
        after: { status },
      });
    }
    if (
      status !== undefined ||
      body.nextAction !== undefined ||
      body.nextActionDate !== undefined ||
      body.ownerId !== undefined
    ) {
      syncLeadNextStepCallback(id, auth.userId);
    }
    if (['companyName', 'contactName', 'contactRole', 'phone', 'email', 'city', 'website'].some((k) => body[k] !== undefined)) {
      scheduleGoogleContactSync('lead', id);
    }

    const updatedLead = db.select().from(leads).where(eq(leads.id, id)).get();
    return NextResponse.json({ success: true, lead: updatedLead ? limitLead(withReferrals(updatedLead), scope) : updatedLead });
  } catch (error) {
    console.error('Error updating lead:', error);
    return NextResponse.json({ error: 'Errore nell aggiornamento del lead' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;

    // Cascade delete related records
    try {
      db.delete(websiteAnalysis).where(eq(websiteAnalysis.leadId, id)).run();
      db.delete(publicContacts).where(eq(publicContacts.leadId, id)).run();
      db.delete(financialIndicators).where(eq(financialIndicators.leadId, id)).run();
      db.delete(reviewsSignals).where(eq(reviewsSignals.leadId, id)).run();
      db.delete(growthSignals).where(eq(growthSignals.leadId, id)).run();
      db.delete(enrichmentSources).where(eq(enrichmentSources.leadId, id)).run();
      db.delete(enrichmentRuns).where(eq(enrichmentRuns.leadId, id)).run();
      db.delete(enrichmentData).where(eq(enrichmentData.leadId, id)).run();
      db.delete(demoRequests).where(eq(demoRequests.leadId, id)).run();
      db.delete(chatMessages).where(eq(chatMessages.leadId, id)).run();
    } catch (cascadeErr) {
      console.warn('Cascade delete note:', cascadeErr);
    }

    // I prospect segnalati da questo contatto restano, senza più il riferimento
    db.update(leads).set({ referredByLeadId: null }).where(eq(leads.referredByLeadId, id)).run();
    // Il contatto in Google resta: si dimentica solo il collegamento
    db.delete(googleContactLinks).where(and(eq(googleContactLinks.entityType, 'lead'), eq(googleContactLinks.entityId, id))).run();
    db.delete(entityCollaborators).where(and(eq(entityCollaborators.entityType, 'lead'), eq(entityCollaborators.entityId, id))).run();
    // Etichette e scheda insieme: se la cancellazione non riesce, le etichette restano
    db.transaction(() => {
      removeTagsOf({ type: 'lead', id });
      db.delete(leads).where(eq(leads.id, id)).run();
    });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error?.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
      return NextResponse.json(
        { error: 'Non posso cancellare questo contatto: è ancora collegato ad altri dati (per esempio una campagna o delle chiamate).' },
        { status: 409 }
      );
    }
    console.error('Error deleting lead:', error);
    return NextResponse.json({ error: 'Errore nella cancellazione del lead' }, { status: 500 });
  }
}
