/**
 * Creditori di un progetto (es. liquidazione di una società).
 * Gli importi sono salvati in centesimi; un importo vuoto resta vuoto (dato mancante),
 * non diventa zero.
 */

import crypto from 'crypto';
import { and, asc, eq } from 'drizzle-orm';
import { db, projectCreditors, leads, companies, type ProjectCreditor } from '@ai-crm/db';

export const CREDITOR_STATES = ['aperto', 'in_trattativa', 'accordo', 'in_causa', 'pagato', 'chiuso'] as const;
export type CreditorState = (typeof CREDITOR_STATES)[number];

export const CREDITOR_FIELDS = [
  'name',
  'category',
  'leadId',
  'companyId',
  'amountStart',
  'amountCurrent',
  'amountDate',
  'state',
  'privilege',
  'procedureNotes',
  'changeReason',
  'source',
  'reliability',
  'toVerify',
] as const;

export type CreditorView = {
  id: string;
  name: string;
  category: string | null;
  leadId: string | null;
  companyId: string | null;
  contactName: string | null;
  contactHref: string | null;
  amountStart: number | null;
  amountCurrent: number | null;
  amountDate: string | null;
  state: CreditorState;
  privilege: string | null;
  procedureNotes: string | null;
  changeReason: string | null;
  source: string | null;
  reliability: string | null;
  toVerify: string | null;
  sortOrder: number;
  updatedAt: string;
};

/**
 * Legge un importo in euro: numero, oppure testo italiano ("1.234,56", "€ 20.696,11", "-10.106,37").
 * Testo vuoto o null → null. Testo non leggibile → undefined (errore).
 */
export function parseEuroToCents(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : undefined;
  if (typeof value !== 'string') return undefined;
  let s = value.replace(/€|eur|\s/gi, '').trim();
  if (!s || s === '—' || s === '-') return null;
  // Formato italiano: punto per le migliaia, virgola per i decimali
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return undefined;
  return Math.round(parseFloat(s) * 100);
}

/** Date in input: "gg/mm/aaaa" o "aaaa-mm-gg" → "aaaa-mm-gg". Vuoto → null. Non valida → undefined. */
export function parseDate(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const s = value.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return s;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t ? t.slice(0, 4000) : null;
}

function toView(row: ProjectCreditor): CreditorView {
  let contactName: string | null = null;
  let contactHref: string | null = null;
  if (row.leadId) {
    const l = db.select({ companyName: leads.companyName, contactName: leads.contactName }).from(leads).where(eq(leads.id, row.leadId)).get();
    if (l) {
      contactName = l.contactName?.trim() || l.companyName;
      contactHref = `/crm/leads/${row.leadId}`;
    }
  } else if (row.companyId) {
    const c = db.select({ name: companies.name }).from(companies).where(eq(companies.id, row.companyId)).get();
    if (c) {
      contactName = c.name;
      contactHref = `/crm/companies/${row.companyId}`;
    }
  }
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    leadId: row.leadId,
    companyId: row.companyId,
    contactName,
    contactHref,
    amountStart: row.amountStartCents === null ? null : row.amountStartCents / 100,
    amountCurrent: row.amountCurrentCents === null ? null : row.amountCurrentCents / 100,
    amountDate: row.amountDate,
    state: (CREDITOR_STATES as readonly string[]).includes(row.state) ? (row.state as CreditorState) : 'aperto',
    privilege: row.privilege,
    procedureNotes: row.procedureNotes,
    changeReason: row.changeReason,
    source: row.source,
    reliability: row.reliability,
    toVerify: row.toVerify,
    sortOrder: row.sortOrder,
    updatedAt: row.updatedAt,
  };
}

export function listCreditors(projectId: string): CreditorView[] {
  return db
    .select()
    .from(projectCreditors)
    .where(eq(projectCreditors.projectId, projectId))
    .orderBy(asc(projectCreditors.sortOrder), asc(projectCreditors.createdAt))
    .all()
    .map(toView);
}

export function countCreditors(projectId: string): number {
  return db.select({ id: projectCreditors.id }).from(projectCreditors).where(eq(projectCreditors.projectId, projectId)).all().length;
}

type Result = { ok: true; id: string } | { ok: false; error: string; status: number };

/** Trasforma i campi ricevuti in valori da salvare. `partial` = solo i campi presenti (modifica). */
function readFields(body: Record<string, unknown>, partial: boolean): { error: string } | { values: Partial<typeof projectCreditors.$inferInsert> } {
  const v: Partial<typeof projectCreditors.$inferInsert> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

  if (!partial || has('name')) {
    const name = text(body.name);
    if (!name) return { error: 'Scrivi il nome del creditore' };
    v.name = name.slice(0, 300);
  }
  for (const [k, col] of [
    ['category', 'category'],
    ['privilege', 'privilege'],
    ['procedureNotes', 'procedureNotes'],
    ['changeReason', 'changeReason'],
    ['source', 'source'],
    ['reliability', 'reliability'],
    ['toVerify', 'toVerify'],
  ] as const) {
    if (!partial || has(k)) (v as Record<string, unknown>)[col] = text(body[k]);
  }
  for (const [k, col] of [
    ['amountStart', 'amountStartCents'],
    ['amountCurrent', 'amountCurrentCents'],
  ] as const) {
    if (!partial || has(k)) {
      const cents = parseEuroToCents(body[k]);
      if (cents === undefined) return { error: 'Importo non valido: usa un numero, es. 1.234,56' };
      (v as Record<string, unknown>)[col] = cents;
    }
  }
  if (!partial || has('amountDate')) {
    const d = parseDate(body.amountDate);
    if (d === undefined) return { error: 'Data non valida: usa gg/mm/aaaa' };
    v.amountDate = d;
  }
  if (!partial || has('state')) {
    const st = typeof body.state === 'string' && body.state ? body.state : 'aperto';
    if (!(CREDITOR_STATES as readonly string[]).includes(st)) return { error: 'Stato non valido' };
    v.state = st;
  }
  for (const [k, col] of [
    ['leadId', 'leadId'],
    ['companyId', 'companyId'],
  ] as const) {
    if (!partial || has(k)) {
      const id = typeof body[k] === 'string' && body[k] ? (body[k] as string) : null;
      if (id) {
        const exists =
          k === 'leadId'
            ? db.select({ id: leads.id }).from(leads).where(eq(leads.id, id)).get()
            : db.select({ id: companies.id }).from(companies).where(eq(companies.id, id)).get();
        if (!exists) return { error: 'Il contatto collegato non esiste' };
      }
      (v as Record<string, unknown>)[col] = id;
    }
  }
  // Un creditore è collegato a una persona oppure a un'azienda, non a entrambe
  if (v.leadId) v.companyId = null;
  else if (v.companyId) v.leadId = null;
  return { values: v };
}

export function addCreditor(projectId: string, body: Record<string, unknown>, userId: string | null): Result {
  const r = readFields(body, false);
  if ('error' in r) return { ok: false, error: r.error, status: 400 };
  const now = new Date().toISOString();
  const id = `cred_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const last = listCreditors(projectId).reduce((m, c) => Math.max(m, c.sortOrder), 0);
  db.insert(projectCreditors)
    .values({
      ...(r.values as typeof projectCreditors.$inferInsert),
      id,
      projectId,
      sortOrder: typeof body.sortOrder === 'number' ? body.sortOrder : last + 1,
      createdBy: userId,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return { ok: true, id };
}

export function updateCreditor(projectId: string, creditorId: string, body: Record<string, unknown>): Result {
  const row = db
    .select({ id: projectCreditors.id })
    .from(projectCreditors)
    .where(and(eq(projectCreditors.id, creditorId), eq(projectCreditors.projectId, projectId)))
    .get();
  if (!row) return { ok: false, error: 'Creditore non trovato nel progetto', status: 404 };
  const r = readFields(body, true);
  if ('error' in r) return { ok: false, error: r.error, status: 400 };
  db.update(projectCreditors)
    .set({ ...r.values, updatedAt: new Date().toISOString() })
    .where(eq(projectCreditors.id, creditorId))
    .run();
  return { ok: true, id: creditorId };
}

export function removeCreditor(projectId: string, creditorId: string): boolean {
  const res = db
    .delete(projectCreditors)
    .where(and(eq(projectCreditors.id, creditorId), eq(projectCreditors.projectId, projectId)))
    .run();
  return res.changes > 0;
}

/** Importa più righe in una volta (es. dal foglio Google). Tutto o niente. */
export function importCreditors(
  projectId: string,
  rows: Array<Record<string, unknown>>,
  userId: string | null
): { ok: true; added: number } | { ok: false; error: string; status: number } {
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: 'Nessuna riga da importare', status: 400 };
  if (rows.length > 500) return { ok: false, error: 'Massimo 500 righe per volta', status: 400 };
  // Controlla tutto prima di scrivere
  for (let i = 0; i < rows.length; i++) {
    const r = readFields(rows[i] || {}, false);
    if ('error' in r) return { ok: false, error: `Riga ${i + 1}: ${r.error}`, status: 400 };
  }
  let added = 0;
  db.transaction(() => {
    for (const row of rows) {
      const r = addCreditor(projectId, row, userId);
      if (r.ok) added++;
    }
  });
  return { ok: true, added };
}

export function summarize(list: CreditorView[]) {
  const open = list.filter((c) => c.state !== 'pagato' && c.state !== 'chiuso');
  const sum = (xs: Array<number | null>) => Math.round(xs.reduce<number>((s, x) => s + (x ?? 0), 0) * 100) / 100;
  const byCategory = new Map<string, { count: number; current: number }>();
  for (const c of list) {
    const k = c.category || 'Senza categoria';
    const e = byCategory.get(k) || { count: 0, current: 0 };
    e.count++;
    e.current = Math.round((e.current + (c.amountCurrent ?? 0)) * 100) / 100;
    byCategory.set(k, e);
  }
  return {
    count: list.length,
    openCount: open.length,
    totalStart: sum(list.map((c) => c.amountStart)),
    totalCurrent: sum(list.map((c) => c.amountCurrent)),
    missingAmount: list.filter((c) => c.amountCurrent === null).length,
    // Variazione solo dove ci sono entrambi gli importi, così un dato mancante non falsa il confronto
    change: sum(list.filter((c) => c.amountStart !== null && c.amountCurrent !== null).map((c) => (c.amountCurrent as number) - (c.amountStart as number))),
    toVerify: list.filter((c) => !!c.toVerify).length,
    byCategory: [...byCategory.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.current - a.current),
  };
}
