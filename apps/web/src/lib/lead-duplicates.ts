import { db, leads } from '@ai-crm/db';

/** Stessa regola di google-contacts: solo cifre, senza prefisso italiano. */
function normalizePhone(value: string | null | undefined): string {
  let d = (value || '').replace(/\D/g, '');
  if (d.startsWith('0039')) d = d.slice(4);
  else if (d.startsWith('39') && d.length >= 11) d = d.slice(2);
  return d;
}

/** Perché due schede sono la stessa persona. */
export type DuplicateReason = 'telefono' | 'email' | 'nome';

export type LeadRow = { id: string; companyName: string; contactName: string | null; phone: string | null; email: string | null };

const normEmail = (v: string | null | undefined) => (v || '').trim().toLowerCase();

/** "Pasquale  Scafà" e "pasquale scafa" coincidono. */
export function normalizeName(value: string | null | undefined): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Un nome basta a riconoscere una persona solo se è nome e cognome (almeno due parole). */
const isFullName = (n: string) => n.split(' ').filter((w) => w.length >= 2).length >= 2;

/**
 * Cerca una scheda già esistente per la stessa persona:
 * prima per telefono, poi per email, poi per nome e cognome (solo se una sola scheda corrisponde).
 */
export function findExistingLead(
  input: { names: Array<string | null | undefined>; phones?: Array<string | null | undefined>; emails?: Array<string | null | undefined> },
  all: LeadRow[] = db
    .select({ id: leads.id, companyName: leads.companyName, contactName: leads.contactName, phone: leads.phone, email: leads.email })
    .from(leads)
    .all()
): { lead: LeadRow; reason: DuplicateReason } | null {
  const phones = new Set((input.phones || []).map((p) => normalizePhone(p)).filter((p) => p.length >= 6));
  if (phones.size) {
    const hit = all.find((l) => l.phone && phones.has(normalizePhone(l.phone)));
    if (hit) return { lead: hit, reason: 'telefono' };
  }
  const emails = new Set((input.emails || []).map(normEmail).filter(Boolean));
  if (emails.size) {
    const hit = all.find((l) => l.email && emails.has(normEmail(l.email)));
    if (hit) return { lead: hit, reason: 'email' };
  }
  const names = new Set(input.names.map(normalizeName).filter(isFullName));
  if (names.size) {
    const hits = all.filter((l) => names.has(normalizeName(l.companyName)) || names.has(normalizeName(l.contactName)));
    if (hits.length === 1) return { lead: hits[0], reason: 'nome' };
  }
  return null;
}
