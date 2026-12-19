import crypto from 'crypto';
import { db, users, leads, companies, decisionMakers, crmCalls, phoneCallEvents } from '@ai-crm/db';
import { and, desc, eq, gte, lt } from 'drizzle-orm';
import type { UserSessionPayload } from './auth';
import { getAccessScope } from './access-scope';
import { logCall } from './activities-service';
import { normalizePhone } from './google-contacts';

/**
 * Registrazione automatica delle chiamate dal telefono Android.
 *
 * Un'app di automazioni (MacroDroid) chiama l'indirizzo /api/public/phone-calls con il
 * codice personale dell'utente quando una chiamata inizia, finisce o è persa. Il CRM
 * calcola la durata, riconosce il contatto dal numero e salva la chiamata nella sua scheda.
 * I numeri che non sono nel CRM vengono ignorati: le chiamate private restano private.
 */

export type PhoneEvent = 'incoming' | 'outgoing' | 'ended' | 'missed';
export const PHONE_EVENTS: PhoneEvent[] = ['incoming', 'outgoing', 'ended', 'missed'];

/**
 * Con una sola macro MacroDroid manda il nome dell'attivatore scattato ({trigger_that_fired}),
 * scritto nella lingua del telefono: "Chiamata in arrivo", "Call Ended"… Qui lo traduciamo.
 * Restituisce 'active' per "chiamata attiva" (non serve: si ignora) e null se non si capisce.
 */
const EVENT_WORDS: Array<[PhoneEvent | 'active', RegExp]> = [
  ['missed', /\b(missed|persa|perse|non rispost|manqu|perdida|verpasst|entgangen)/],
  ['ended', /\b(ended|end|terminat|conclus|finit|fine|termin|finaliz|beendet)/],
  ['outgoing', /\b(outgoing|uscita|effettuat|sortant|saliente|ausgehend)/],
  ['incoming', /\b(incoming|arrivo|entrata|in ingresso|ricevut|entrant|eingehend)/],
  ['active', /\b(active|attiva|in corso|activo|aktiv)/],
];

export function parsePhoneEvent(raw: string | null | undefined): PhoneEvent | 'active' | null {
  const text = (raw || '').trim().toLowerCase();
  if (!text) return null;
  if ((PHONE_EVENTS as string[]).includes(text)) return text as PhoneEvent;
  // Il nome "dettagliato" può aggiungere la configurazione dopo i due punti: conta l'inizio
  const head = text.split(/[:(]/)[0];
  for (const [event, re] of EVENT_WORDS) if (re.test(head)) return event;
  for (const [event, re] of EVENT_WORDS) if (re.test(text)) return event;
  return null;
}

/** Ricorda l'ultimo segnale arrivato, per far vedere nel CRM che il telefono è collegato. */
export function recordPhoneSignal(userId: string, info: string): void {
  db.update(users)
    .set({ phoneSyncLastAt: new Date().toISOString(), phoneSyncLastInfo: info.slice(0, 120) })
    .where(eq(users.id, userId))
    .run();
}

export function lastPhoneSignal(userId: string): { at: string; info: string | null } | null {
  const row = db.select({ at: users.phoneSyncLastAt, info: users.phoneSyncLastInfo }).from(users).where(eq(users.id, userId)).get();
  return row?.at ? { at: row.at, info: row.info } : null;
}

/** Oltre questo tempo un inizio chiamata senza fine viene dimenticato. */
const START_TTL_MS = 6 * 60 * 60 * 1000;
/** Una chiamata persa e la "fine chiamata" dello stesso squillo arrivano a pochi secondi. */
const SAME_RING_MS = 5 * 60 * 1000;
/** Finestra entro cui la stessa chiamata registrata a mano e dal telefono coincidono. */
const TWIN_WINDOW_MS = 30 * 60 * 1000;
/** Il tocco su "Chiama" nel CRM avviene pochi istanti prima che il telefono segnali l'inizio. */
const MANUAL_BEFORE_START_MS = 2 * 60 * 1000;

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

// ---------------------------------------------------------------------------
// Codice personale
// ---------------------------------------------------------------------------

/** Crea (o sostituisce) il codice personale. Il codice in chiaro si vede solo ora. */
export function createPhoneSyncToken(userId: string): string {
  const token = `ph_${crypto.randomBytes(24).toString('base64url')}`;
  db.update(users)
    .set({ phoneSyncTokenHash: hashToken(token), phoneSyncLastAt: null, phoneSyncLastInfo: null, updatedAt: new Date().toISOString() })
    .where(eq(users.id, userId))
    .run();
  return token;
}

export function disablePhoneSync(userId: string): void {
  db.update(users).set({ phoneSyncTokenHash: null, phoneSyncLastAt: null, phoneSyncLastInfo: null, updatedAt: new Date().toISOString() }).where(eq(users.id, userId)).run();
  db.delete(phoneCallEvents).where(eq(phoneCallEvents.userId, userId)).run();
}

export function isPhoneSyncEnabled(userId: string): boolean {
  const row = db.select({ h: users.phoneSyncTokenHash }).from(users).where(eq(users.id, userId)).get();
  return !!row?.h;
}

/** Utente a cui appartiene il codice, solo se attivo. */
export function userFromPhoneToken(token: string | null | undefined): UserSessionPayload | null {
  if (!token || token.length < 20 || token.length > 200) return null;
  const u = db.select().from(users).where(eq(users.phoneSyncTokenHash, hashToken(token))).get();
  if (!u || u.status !== 'active') return null;
  return { userId: u.id, email: u.email, name: u.name, role: u.role, status: u.status, limitedAccess: !!u.limitedAccess };
}

// ---------------------------------------------------------------------------
// Riconoscimento del contatto dal numero
// ---------------------------------------------------------------------------

type Match = { leadId: string | null; companyId: string | null };

function samePhone(a: string, b: string): boolean {
  if (a.length < 6 || b.length < 6) return false;
  if (a === b) return true;
  // Prefissi scritti in modi diversi: confronta le ultime cifre se il numero è lungo
  return a.length >= 9 && b.length >= 9 && (a.endsWith(b) || b.endsWith(a));
}

export function findContactByPhone(user: UserSessionPayload, rawNumber: string): Match | null {
  const digits = normalizePhone(rawNumber);
  if (digits.length < 6) return null;
  const scope = getAccessScope(user);
  const leadOk = (id: string) => !scope || scope.leadIds.has(id);
  const companyOk = (id: string) => !scope || scope.companyIds.has(id);

  const allLeads = db.select({ id: leads.id, phone: leads.phone, status: leads.status }).from(leads).all();
  // Prima i prospect ancora aperti, poi i convertiti
  allLeads.sort((a, b) => Number(a.status === 'convertito') - Number(b.status === 'convertito'));
  for (const l of allLeads) {
    if (l.phone && leadOk(l.id) && samePhone(normalizePhone(l.phone), digits)) return { leadId: l.id, companyId: null };
  }
  try {
    for (const dm of db.select({ leadId: decisionMakers.leadId, phone: decisionMakers.phone }).from(decisionMakers).all()) {
      if (dm.phone && leadOk(dm.leadId) && samePhone(normalizePhone(dm.phone), digits)) return { leadId: dm.leadId, companyId: null };
    }
  } catch {
    // tabella dei referenti assente: si prosegue
  }
  for (const c of db.select({ id: companies.id, phone: companies.phone }).from(companies).all()) {
    if (c.phone && companyOk(c.id) && samePhone(normalizePhone(c.phone), digits)) return { leadId: null, companyId: c.id };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Eventi dal telefono
// ---------------------------------------------------------------------------

/**
 * Ultima chiamata finita che il server non ha saputo collegare a una scheda (numero arrivato
 * vuoto o diverso). La pagina che si apre a fine chiamata ha il numero giusto: con questa
 * recupera verso e durata. Tenuta in memoria per pochi minuti (globalThis: condivisa fra le API).
 */
export type UnmatchedCall = { direction: 'inbound' | 'outbound'; startedAt: string; endedAt: string; durationSeconds: number; numberDigits: string };
const UNMATCHED_TTL_MS = 15 * 60 * 1000;
const unmatchedStore: Map<string, UnmatchedCall> = ((globalThis as any).__crmUnmatchedCalls ??= new Map());

export function lastUnmatchedCall(userId: string): UnmatchedCall | null {
  const c = unmatchedStore.get(userId);
  if (!c) return null;
  if (Date.now() - new Date(c.endedAt).getTime() > UNMATCHED_TTL_MS) {
    unmatchedStore.delete(userId);
    return null;
  }
  return c;
}

/** Usata dalla finestra dell'esito: non va riproposta. */
export function clearUnmatchedCall(userId: string): void {
  unmatchedStore.delete(userId);
}

export type PhoneEventResult =
  | 'started'
  | 'logged'
  | 'merged'
  | 'missed_logged'
  | 'ignored_unknown_number'
  | 'ignored_no_start'
  | 'ignored_duplicate';

function recentPhoneCalls(userId: string, sinceMs: number) {
  return db
    .select()
    .from(crmCalls)
    .where(and(eq(crmCalls.callerUserId, userId), gte(crmCalls.calledAt, new Date(Date.now() - sinceMs).toISOString())))
    .orderBy(desc(crmCalls.calledAt))
    .all();
}

export async function handlePhoneEvent(
  user: UserSessionPayload,
  event: PhoneEvent,
  rawNumber: string,
  opts: { durationSeconds?: number | null; now?: Date } = {}
): Promise<{ result: PhoneEventResult; callId?: string }> {
  const now = opts.now || new Date();
  const nowIso = now.toISOString();
  const digits = normalizePhone(rawNumber);

  // Inizi rimasti senza fine (telefono spento, app chiusa…)
  db.delete(phoneCallEvents)
    .where(and(eq(phoneCallEvents.userId, user.userId), lt(phoneCallEvents.startedAt, new Date(now.getTime() - START_TTL_MS).toISOString())))
    .run();

  const pendingStarts = db
    .select()
    .from(phoneCallEvents)
    .where(eq(phoneCallEvents.userId, user.userId))
    .orderBy(desc(phoneCallEvents.startedAt))
    .all();
  const startFor = (d: string) => {
    const byNumber = d ? pendingStarts.find((p) => p.numberDigits && samePhone(p.numberDigits, d)) : undefined;
    // Numero non arrivato in uno dei due momenti: vale l'ultimo inizio
    return byNumber || pendingStarts.find((p) => !p.numberDigits) || (d ? undefined : pendingStarts[0]);
  };
  const dropStart = (id?: string) => {
    if (id) db.delete(phoneCallEvents).where(eq(phoneCallEvents.id, id)).run();
  };

  // 1. Inizio chiamata: si ricorda l'ora per calcolare la durata alla fine
  if (event === 'incoming' || event === 'outgoing') {
    const direction = event === 'incoming' ? 'inbound' : 'outbound';
    for (const p of pendingStarts) if (!digits || (p.numberDigits && samePhone(p.numberDigits, digits))) dropStart(p.id);
    db.insert(phoneCallEvents)
      .values({ id: `pce_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`, userId: user.userId, numberDigits: digits || null, direction, startedAt: nowIso })
      .run();
    return { result: 'started' };
  }

  const start = startFor(digits);
  const number = digits || start?.numberDigits || '';
  const phoneNumber = rawNumber.trim() || start?.numberDigits || null;

  // 2. Chiamata persa
  if (event === 'missed') {
    dropStart(start?.id);
    const match = number ? findContactByPhone(user, number) : null;
    if (!match) return { result: 'ignored_unknown_number' };

    const recent = recentPhoneCalls(user.userId, SAME_RING_MS).filter(
      (c) => c.direction === 'inbound' && c.phoneNumber && samePhone(normalizePhone(c.phoneNumber), number)
    );
    if (recent.some((c) => c.callOutcome === 'no_answer')) return { result: 'ignored_duplicate' };
    // La "fine chiamata" di questo squillo è arrivata prima: era in realtà persa
    for (const c of recent) if (c.source === 'phone' && c.callOutcome === 'pending') db.delete(crmCalls).where(eq(crmCalls.id, c.id)).run();

    const { call } = await logCall(
      {
        ...match,
        direction: 'inbound',
        phoneNumber,
        callOutcome: 'no_answer',
        durationSeconds: 0,
        calledAt: start?.startedAt || nowIso,
        source: 'phone',
        scheduleCallback: { scheduledAt: nowIso, reason: 'Chiamata persa: richiamare', priority: 'high' },
      },
      user
    );
    return { result: 'missed_logged', callId: call.id };
  }

  // 3. Fine chiamata
  dropStart(start?.id);
  if (!start && !number) return { result: 'ignored_no_start' };
  const direction = start?.direction || 'inbound';
  const startedAt = start?.startedAt || nowIso;
  const measured = start ? Math.round((now.getTime() - new Date(start.startedAt).getTime()) / 1000) : 0;
  const durationSeconds = Math.max(0, Math.min(opts.durationSeconds ?? measured, 6 * 60 * 60));

  const match = number ? findContactByPhone(user, number) : null;
  if (!match) {
    unmatchedStore.set(user.userId, { direction, startedAt, endedAt: nowIso, durationSeconds, numberDigits: number });
    return { result: 'ignored_unknown_number' };
  }
  unmatchedStore.delete(user.userId);

  const recent = recentPhoneCalls(user.userId, TWIN_WINDOW_MS);
  const sameTarget = (c: (typeof recent)[number]) =>
    (match.leadId ? c.leadId === match.leadId : c.companyId === match.companyId) && c.direction === direction;

  // Lo stesso squillo è già stato registrato come chiamata persa
  if (
    direction === 'inbound' &&
    recent.some((c) => sameTarget(c) && c.callOutcome === 'no_answer' && now.getTime() - new Date(c.calledAt).getTime() < SAME_RING_MS)
  ) {
    return { result: 'ignored_duplicate' };
  }
  // Già registrata a mano nel CRM (pulsante Chiama o "Chiamata ricevuta") per questa stessa
  // chiamata, cioè non prima che iniziasse: si aggiunge solo la durata e le due restano unite
  const earliest = new Date(startedAt).getTime() - MANUAL_BEFORE_START_MS;
  const manual = recent.find((c) => sameTarget(c) && c.source === 'manual' && new Date(c.calledAt).getTime() >= earliest);
  if (manual) {
    db.update(crmCalls)
      .set({ source: 'both', ...(!manual.durationSeconds && durationSeconds ? { durationSeconds } : {}) })
      .where(eq(crmCalls.id, manual.id))
      .run();
    return { result: 'merged', callId: manual.id };
  }

  const { call } = await logCall(
    { ...match, direction, phoneNumber, callOutcome: 'pending', durationSeconds, calledAt: startedAt, source: 'phone' },
    user
  );
  return { result: 'logged', callId: call.id };
}

/** Chiamate arrivate dal telefono a cui manca ancora l'esito. */
export function listCallsToComplete(user: UserSessionPayload) {
  const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const rows = db
    .select({ call: crmCalls, leadName: leads.companyName, leadContact: leads.contactName, companyName: companies.name })
    .from(crmCalls)
    .leftJoin(leads, eq(crmCalls.leadId, leads.id))
    .leftJoin(companies, eq(crmCalls.companyId, companies.id))
    .where(and(eq(crmCalls.callerUserId, user.userId), eq(crmCalls.callOutcome, 'pending'), gte(crmCalls.calledAt, since)))
    .orderBy(desc(crmCalls.calledAt))
    .all();
  const scope = getAccessScope(user);
  return rows
    .filter((r) => !scope || (r.call.leadId ? scope.leadIds.has(r.call.leadId) : !!r.call.companyId && scope.companyIds.has(r.call.companyId)))
    .map((r) => ({
      id: r.call.id,
      leadId: r.call.leadId,
      companyId: r.call.companyId,
      name: r.leadContact?.trim() ? `${r.leadContact.trim()} · ${r.leadName}` : r.leadName || r.companyName || r.call.phoneNumber || 'Contatto',
      phone: r.call.phoneNumber,
      direction: r.call.direction,
      // Senza il segnale di inizio dal telefono la durata è 0 e chi ha chiamato non si sa
      directionKnown: r.call.source !== 'phone' || (r.call.durationSeconds || 0) > 0,
      durationSeconds: r.call.durationSeconds,
      calledAt: r.call.calledAt,
    }));
}
