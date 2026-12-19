import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { db, leads, companies, decisionMakers, quotes, orders, projects, googleContactLinks } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { normalizePhone } from '@/lib/google-contacts';
import { getAccessScope } from '@/lib/access-scope';
import { tagIdsByContact } from '@/lib/contact-tags';

export const dynamic = 'force-dynamic';

type Kind = 'prospect' | 'partner' | 'cliente' | 'professionista';

export interface RubricaContact {
  id: string;
  name: string;
  company: string | null;
  role: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  kind: Kind;
  /** Fase del prospect (nuovo, in_contatto, …) o null per i clienti */
  status: string | null;
  href: string;
  leadId: string | null;
  companyId: string | null;
  /** Referente trovato dall'arricchimento AI (non il referente principale) */
  fromEnrichment: boolean;
  inGoogle: boolean;
  /** Etichette della scheda (vuoto per i referenti trovati dall'AI) */
  tagIds: string[];
}

const normEmail = (v: string | null | undefined) => (v || '').trim().toLowerCase();
const normName = (v: string | null | undefined) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Rubrica: un solo elenco di persone e aziende da contattare, letto da prospect,
 * partner, clienti e referenti trovati dall'AI. Nessun archivio nuovo, niente doppioni.
 */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;

  const linked = new Set(
    db
      .select({ entityType: googleContactLinks.entityType, entityId: googleContactLinks.entityId })
      .from(googleContactLinks)
      .where(eq(googleContactLinks.userId, user.userId))
      .all()
      .map((l) => `${l.entityType}:${l.entityId}`)
  );

  const allLeads = db.select().from(leads).all();
  const contacts: RubricaContact[] = [];
  const seenPhones = new Set<string>();
  const seenEmails = new Set<string>();
  const remember = (phone: string | null, email: string | null) => {
    const p = normalizePhone(phone);
    if (p.length >= 6) seenPhones.add(p);
    const e = normEmail(email);
    if (e) seenEmails.add(e);
  };
  const isDuplicate = (phone: string | null, email: string | null) => {
    const p = normalizePhone(phone);
    return (p.length >= 6 && seenPhones.has(p)) || (!!normEmail(email) && seenEmails.has(normEmail(email)));
  };

  const kindOfLead = (l: typeof allLeads[number]): Kind =>
    l.leadType === 'partner' ? 'partner' : l.leadType === 'professionista' ? 'professionista' : l.status === 'convertito' ? 'cliente' : 'prospect';

  // 1. Prospect e partner (referente principale)
  for (const l of allLeads) {
    const person = l.contactName?.trim();
    contacts.push({
      id: `lead:${l.id}`,
      name: person || l.companyName,
      company: person ? l.companyName : null,
      role: l.contactRole?.trim() || null,
      phone: l.phone?.trim() || null,
      email: l.email?.trim() || null,
      city: l.city || null,
      kind: kindOfLead(l),
      status: l.status,
      href: `/crm/leads/${l.id}`,
      leadId: l.id,
      companyId: null,
      fromEnrichment: false,
      tagIds: [],
      inGoogle: linked.has(`lead:${l.id}`),
    });
    remember(l.phone, l.email);
  }

  // 2. Altri referenti trovati dall'AI (solo se hanno un recapito e non sono già in rubrica)
  const leadById = new Map(allLeads.map((l) => [l.id, l]));
  try {
    for (const dm of db.select().from(decisionMakers).all()) {
      const lead = leadById.get(dm.leadId);
      if (!lead || (!dm.phone && !dm.email)) continue;
      if (normName(dm.fullName) === normName(lead.contactName)) continue;
      if (isDuplicate(dm.phone, dm.email)) continue;
      contacts.push({
        id: `dm:${dm.id}`,
        name: dm.fullName.trim(),
        company: lead.companyName,
        role: dm.role?.trim() || null,
        phone: dm.phone?.trim() || null,
        email: dm.email?.trim() || null,
        city: lead.city || null,
        kind: kindOfLead(lead),
        status: lead.status,
        href: `/crm/leads/${lead.id}`,
        leadId: lead.id,
        companyId: null,
        fromEnrichment: true,
        tagIds: [],
        inGoogle: false,
      });
      remember(dm.phone, dm.email);
    }
  } catch {
    // tabella dei referenti vuota o assente: si prosegue
  }

  // 3. Clienti (aziende), esclusi i doppioni dei prospect ancora aperti
  const openLeadNames = new Set(allLeads.filter((l) => l.status !== 'convertito').map((l) => normName(l.companyName)));
  const convertedLeadNames = new Set(allLeads.filter((l) => l.status === 'convertito').map((l) => normName(l.companyName)));
  const busyCompanies = new Set<string>();
  for (const t of [quotes, orders, projects] as const) {
    for (const r of db.select({ companyId: t.companyId }).from(t).all()) if (r.companyId) busyCompanies.add(r.companyId);
  }
  for (const c of db.select().from(companies).all()) {
    const name = normName(c.name);
    const onlyProspect = openLeadNames.has(name) && !c.vatId && !busyCompanies.has(c.id);
    if (onlyProspect) continue;
    // Stessa azienda già presente come prospect convertito con gli stessi recapiti
    if (convertedLeadNames.has(name) && (isDuplicate(c.phone, c.email) || (!c.phone && !c.email))) continue;
    if ((c.phone || c.email) && isDuplicate(c.phone, c.email)) continue;
    contacts.push({
      id: `company:${c.id}`,
      name: c.name,
      company: c.legalName && normName(c.legalName) !== name ? c.legalName : null,
      role: null,
      phone: c.phone?.trim() || null,
      email: c.email?.trim() || null,
      city: c.city || null,
      kind: 'cliente',
      status: null,
      href: `/crm/companies/${c.id}`,
      leadId: null,
      companyId: c.id,
      fromEnrichment: false,
      tagIds: [],
      inGoogle: linked.has(`company:${c.id}`),
    });
    remember(c.phone, c.email);
  }

  // Accesso limitato: solo le schede assegnate
  const scope = getAccessScope(user);
  if (scope) {
    const visible = contacts.filter((c) => (c.leadId ? scope.leadIds.has(c.leadId) : !!c.companyId && scope.companyIds.has(c.companyId)));
    contacts.length = 0;
    contacts.push(...visible);
  }

  // Etichette: solo sulle schede vere, non sui referenti trovati dall'AI
  const tagMap = tagIdsByContact();
  for (const c of contacts) {
    c.tagIds = c.fromEnrichment ? [] : tagMap.get(c.leadId ? `lead:${c.leadId}` : `company:${c.companyId}`) || [];
  }

  contacts.sort((a, b) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' }));

  return NextResponse.json(
    { contacts, count: contacts.length },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
