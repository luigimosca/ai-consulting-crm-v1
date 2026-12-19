/**
 * Etichette dei contatti (prospect e clienti) e viste salvate della Rubrica.
 * Le etichette sono condivise da tutto il team; le viste salvate sono di ciascun utente.
 */
import { db, contactTags, contactTagLinks, savedViews, leads, companies } from '@ai-crm/db';
import { and, eq, inArray } from 'drizzle-orm';
import type { ContactRef } from '@/lib/contact-timeline';

export const TAG_COLORS = ['blue', 'green', 'amber', 'rose', 'violet', 'cyan', 'slate'] as const;
export type TagColor = (typeof TAG_COLORS)[number];

export interface TagWithCount {
  id: string;
  name: string;
  color: string;
  count: number;
}

const newId = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '');
const cleanColor = (v: unknown): TagColor => (TAG_COLORS.includes(v as TagColor) ? (v as TagColor) : 'blue');

/** Tutte le etichette, in ordine alfabetico, con quante schede le hanno. */
export function listTags(): TagWithCount[] {
  const tags = db.select().from(contactTags).all();
  const links = db.select().from(contactTagLinks).all();
  const seen = new Map<string, Set<string>>();
  for (const l of links) {
    const key = l.leadId ? `lead:${l.leadId}` : l.companyId ? `company:${l.companyId}` : '';
    if (!key) continue;
    if (!seen.has(l.tagId)) seen.set(l.tagId, new Set());
    seen.get(l.tagId)!.add(key);
  }
  return tags
    .map((t) => ({ id: t.id, name: t.name, color: t.color, count: seen.get(t.id)?.size || 0 }))
    .sort((a, b) => a.name.localeCompare(b.name, 'it'));
}

function findByName(name: string) {
  const lower = name.toLowerCase();
  return db.select().from(contactTags).all().find((t) => t.name.toLowerCase() === lower) || null;
}

export function createTag(nameIn: unknown, colorIn: unknown, userId: string): { ok: true; tag: TagWithCount; existed: boolean } | { ok: false; error: string } {
  const name = cleanName(nameIn);
  if (!name) return { ok: false, error: "Scrivi il nome dell'etichetta" };
  const existing = findByName(name);
  if (existing) return { ok: true, existed: true, tag: { id: existing.id, name: existing.name, color: existing.color, count: 0 } };
  const tag = { id: newId('tag'), name, color: cleanColor(colorIn), createdBy: userId, createdAt: new Date().toISOString() };
  db.insert(contactTags).values(tag).run();
  return { ok: true, existed: false, tag: { id: tag.id, name, color: tag.color, count: 0 } };
}

export function updateTag(id: string, input: { name?: unknown; color?: unknown }): { ok: true } | { ok: false; error: string; status: number } {
  const tag = db.select().from(contactTags).where(eq(contactTags.id, id)).get();
  if (!tag) return { ok: false, error: 'Etichetta non trovata', status: 404 };
  const set: Partial<typeof tag> = {};
  if (input.name !== undefined) {
    const name = cleanName(input.name);
    if (!name) return { ok: false, error: "Scrivi il nome dell'etichetta", status: 400 };
    const other = findByName(name);
    if (other && other.id !== id) return { ok: false, error: `Esiste già un'etichetta "${other.name}"`, status: 409 };
    set.name = name;
  }
  if (input.color !== undefined) set.color = cleanColor(input.color);
  if (Object.keys(set).length) db.update(contactTags).set(set).where(eq(contactTags.id, id)).run();
  return { ok: true };
}

/** Cancella l'etichetta: le schede restano, perdono solo l'etichetta. */
export function deleteTag(id: string): boolean {
  const tag = db.select().from(contactTags).where(eq(contactTags.id, id)).get();
  if (!tag) return false;
  db.transaction((tx) => {
    tx.delete(contactTagLinks).where(eq(contactTagLinks.tagId, id)).run();
    tx.delete(contactTags).where(eq(contactTags.id, id)).run();
  });
  return true;
}

const refCol = (ref: ContactRef) => (ref.type === 'lead' ? contactTagLinks.leadId : contactTagLinks.companyId);

/** Etichette di una scheda. */
export function tagsOf(ref: ContactRef): Array<{ id: string; name: string; color: string }> {
  const ids = new Set(
    db.select({ tagId: contactTagLinks.tagId }).from(contactTagLinks).where(eq(refCol(ref), ref.id)).all().map((r) => r.tagId)
  );
  if (!ids.size) return [];
  return db
    .select()
    .from(contactTags)
    .where(inArray(contactTags.id, [...ids]))
    .all()
    .map((t) => ({ id: t.id, name: t.name, color: t.color }))
    .sort((a, b) => a.name.localeCompare(b.name, 'it'));
}

/** Imposta le etichette di una scheda (sostituisce quelle che aveva). Ignora gli id inesistenti. */
export function setTags(ref: ContactRef, tagIdsIn: unknown): Array<{ id: string; name: string; color: string }> {
  const wanted = Array.isArray(tagIdsIn) ? [...new Set(tagIdsIn.filter((v): v is string => typeof v === 'string'))] : [];
  const valid = wanted.length ? db.select({ id: contactTags.id }).from(contactTags).where(inArray(contactTags.id, wanted)).all().map((r) => r.id) : [];
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.delete(contactTagLinks).where(eq(refCol(ref), ref.id)).run();
    for (const tagId of valid) {
      tx.insert(contactTagLinks)
        .values({
          id: newId('ctl'),
          tagId,
          leadId: ref.type === 'lead' ? ref.id : null,
          companyId: ref.type === 'company' ? ref.id : null,
          createdAt: now,
        })
        .run();
    }
  });
  return tagsOf(ref);
}

/** Per la Rubrica: id delle etichette di ogni scheda, con chiave "lead:<id>" o "company:<id>". */
export function tagIdsByContact(): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  for (const l of db.select().from(contactTagLinks).all()) {
    const key = l.leadId ? `lead:${l.leadId}` : l.companyId ? `company:${l.companyId}` : '';
    if (!key) continue;
    if (!out.has(key)) out.set(key, new Set());
    out.get(key)!.add(l.tagId);
  }
  return new Map([...out].map(([k, v]) => [k, [...v]]));
}

/** Quando una scheda viene cancellata. */
export function removeTagsOf(ref: ContactRef) {
  db.delete(contactTagLinks).where(eq(refCol(ref), ref.id)).run();
}

// ---------------------------------------------------------------------------
// Consenso ai messaggi di gruppo (campagne)
// ---------------------------------------------------------------------------
export const CONSENT_VALUES = ['pending', 'granted', 'revoked', 'not_applicable'] as const;
export type Consent = (typeof CONSENT_VALUES)[number];

export function consentOf(ref: ContactRef): Consent | null {
  const row =
    ref.type === 'lead'
      ? db.select({ c: leads.marketingConsentStatus }).from(leads).where(eq(leads.id, ref.id)).get()
      : db.select({ c: companies.marketingConsentStatus }).from(companies).where(eq(companies.id, ref.id)).get();
  return (row?.c as Consent) || null;
}

export function setConsent(ref: ContactRef, value: unknown): Consent | null {
  if (!CONSENT_VALUES.includes(value as Consent)) return null;
  const now = new Date().toISOString();
  if (ref.type === 'lead') {
    db.update(leads).set({ marketingConsentStatus: value as Consent, updatedAt: now }).where(eq(leads.id, ref.id)).run();
  } else {
    db.update(companies).set({ marketingConsentStatus: value as Consent, updatedAt: now }).where(eq(companies.id, ref.id)).run();
  }
  return value as Consent;
}

// ---------------------------------------------------------------------------
// Viste salvate
// ---------------------------------------------------------------------------
export const VIEW_PAGES = ['contacts'] as const;

export function listViews(userId: string, page: string) {
  return db
    .select()
    .from(savedViews)
    .where(and(eq(savedViews.userId, userId), eq(savedViews.page, page)))
    .all()
    .sort((a, b) => a.name.localeCompare(b.name, 'it'))
    .map((v) => {
      let state: unknown = {};
      try {
        state = JSON.parse(v.stateJson);
      } catch {}
      return { id: v.id, name: v.name, state };
    });
}

export function saveView(userId: string, page: unknown, nameIn: unknown, state: unknown): { ok: true; id: string } | { ok: false; error: string } {
  if (!VIEW_PAGES.includes(page as (typeof VIEW_PAGES)[number])) return { ok: false, error: 'Pagina non valida' };
  const name = cleanName(nameIn);
  if (!name) return { ok: false, error: 'Dai un nome alla vista' };
  const json = JSON.stringify(state ?? {});
  if (json.length > 4000) return { ok: false, error: 'Vista troppo grande' };
  // Stesso nome: la vista viene aggiornata
  const same = db
    .select()
    .from(savedViews)
    .where(and(eq(savedViews.userId, userId), eq(savedViews.page, page as string)))
    .all()
    .find((v) => v.name.toLowerCase() === name.toLowerCase());
  if (same) {
    db.update(savedViews).set({ stateJson: json, name }).where(eq(savedViews.id, same.id)).run();
    return { ok: true, id: same.id };
  }
  const id = newId('view');
  db.insert(savedViews).values({ id, userId, page: page as string, name, stateJson: json, createdAt: new Date().toISOString() }).run();
  return { ok: true, id };
}

export function deleteView(userId: string, id: string): boolean {
  const r = db.delete(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.userId, userId))).run();
  return r.changes > 0;
}
