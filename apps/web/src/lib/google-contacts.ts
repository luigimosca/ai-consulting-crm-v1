// Sincronizzazione tra il CRM e Google Contatti (People API).
//
// - Ogni utente del CRM può collegare la propria rubrica Google (scope "contacts",
//   accesso offline). Il refresh token è salvato cifrato e non lascia mai il server.
// - CRM → Google, automatica: prospect, partner e clienti con telefono o email
//   diventano contatti Google nell'etichetta "CRM". Un contatto già presente in
//   rubrica (stesso telefono o email) viene collegato e arricchito, non duplicato,
//   e il suo nome non viene toccato.
// - Google → CRM, solo su richiesta: l'utente sceglie quali contatti importare.
//
// Gli indirizzi delle API si possono cambiare con GOOGLE_PEOPLE_API_BASE e
// GOOGLE_OAUTH_TOKEN_URL (usati solo nei test, con un server finto).

import { getAccessScope, scopeAllows } from '@/lib/access-scope';
import crypto from 'crypto';
import {
  db,
  leads,
  companies,
  googleContactsConnections,
  googleContactLinks,
  googleCalendarConnections,
} from '@ai-crm/db';
import type { GoogleContactsConnection, GoogleContactLink } from '@ai-crm/db';
import { and, eq } from 'drizzle-orm';
import { calculateScore } from '@ai-crm/ai';
import { findExistingLead } from './lead-duplicates';
import { GOOGLE_CONTACTS_SCOPE, getGoogleConfig } from './google-oauth';
import { decryptSecret, encryptSecret } from './google-calendar';

const PEOPLE_API = (process.env.GOOGLE_PEOPLE_API_BASE || 'https://people.googleapis.com/v1').replace(/\/+$/, '');
const TOKEN_URL = process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const REQUEST_TIMEOUT_MS = 15_000;
const GROUP_NAME = 'CRM';
const PERSON_FIELDS = 'names,phoneNumbers,emailAddresses,organizations,urls,memberships';

export class GoogleContactsError extends Error {
  constructor(message: string, public readonly httpStatus?: number) {
    super(message);
    this.name = 'GoogleContactsError';
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Collegamento
// ---------------------------------------------------------------------------

export function getContactsConnection(userId: string): GoogleContactsConnection | null {
  return db.select().from(googleContactsConnections).where(eq(googleContactsConnections.userId, userId)).get() ?? null;
}

function activeConnections(): GoogleContactsConnection[] {
  return db.select().from(googleContactsConnections).where(eq(googleContactsConnections.status, 'active')).all();
}

export function hasContactsScope(scope: string | null | undefined): boolean {
  return (scope || '').split(/\s+/).includes(GOOGLE_CONTACTS_SCOPE);
}

export interface SyncSummary {
  created: number;
  linked: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  errors: string[];
}

export interface GoogleContactsStatus {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
  connectedAt: string | null;
  lastError: string | null;
  lastSyncAt: string | null;
  lastSyncSummary: SyncSummary | null;
  linkedCount: number;
}

export function getGoogleContactsStatus(userId: string): GoogleContactsStatus {
  const conn = getContactsConnection(userId);
  let summary: SyncSummary | null = null;
  try {
    summary = conn?.lastSyncSummary ? JSON.parse(conn.lastSyncSummary) : null;
  } catch {
    summary = null;
  }
  const linkedCount = conn
    ? db.select({ id: googleContactLinks.id }).from(googleContactLinks).where(eq(googleContactLinks.userId, userId)).all().length
    : 0;
  return {
    configured: getGoogleConfig() !== null,
    connected: conn?.status === 'active',
    needsReconnect: conn?.status === 'revoked',
    googleEmail: conn?.googleEmail ?? null,
    connectedAt: conn?.connectedAt ?? null,
    lastError: conn?.lastError ?? null,
    lastSyncAt: conn?.lastSyncAt ?? null,
    lastSyncSummary: summary,
    linkedCount,
  };
}

export function saveContactsConnection(
  userId: string,
  data: { googleEmail: string; refreshToken: string | null; accessToken: string | null; expiresIn: number | null; scope: string | null }
): void {
  const now = new Date().toISOString();
  const existing = getContactsConnection(userId);
  const refreshTokenEnc = data.refreshToken ? encryptSecret(data.refreshToken) : existing?.refreshTokenEnc;
  if (!refreshTokenEnc) throw new GoogleContactsError('Google non ha restituito un refresh token');

  // Rubrica di un altro account Google: i vecchi collegamenti non valgono più
  if (existing && existing.googleEmail !== data.googleEmail) {
    db.delete(googleContactLinks).where(eq(googleContactLinks.userId, userId)).run();
  }

  const values = {
    googleEmail: data.googleEmail,
    refreshTokenEnc,
    accessTokenEnc: data.accessToken ? encryptSecret(data.accessToken) : null,
    accessTokenExpiresAt: data.expiresIn ? new Date(Date.now() + data.expiresIn * 1000).toISOString() : null,
    scope: data.scope,
    status: 'active' as const,
    lastError: null,
    updatedAt: now,
    ...(existing && existing.googleEmail !== data.googleEmail ? { contactGroupResourceName: null } : {}),
  };
  if (existing) {
    db.update(googleContactsConnections).set(values).where(eq(googleContactsConnections.userId, userId)).run();
  } else {
    db.insert(googleContactsConnections).values({ userId, connectedAt: now, ...values }).run();
  }
}

function markRevoked(userId: string, reason: string): void {
  db.update(googleContactsConnections)
    .set({ status: 'revoked', lastError: reason, accessTokenEnc: null, updatedAt: new Date().toISOString() })
    .where(eq(googleContactsConnections.userId, userId))
    .run();
}

function setLastError(userId: string, message: string | null): void {
  db.update(googleContactsConnections)
    .set({ lastError: message, updatedAt: new Date().toISOString() })
    .where(eq(googleContactsConnections.userId, userId))
    .run();
}

/**
 * Scollega la rubrica: dimentica i token e i collegamenti. I contatti già creati in
 * Google restano. Il permesso viene revocato su Google solo se l'utente non usa anche
 * Google Calendar (stesso permesso condiviso).
 */
export async function disconnectGoogleContacts(userId: string): Promise<void> {
  const conn = getContactsConnection(userId);
  if (!conn) return;
  const usesCalendar = !!db
    .select({ userId: googleCalendarConnections.userId })
    .from(googleCalendarConnections)
    .where(and(eq(googleCalendarConnections.userId, userId), eq(googleCalendarConnections.status, 'active')))
    .get();
  if (!usesCalendar) {
    try {
      await fetch(REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: decryptSecret(conn.refreshTokenEnc) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      console.warn('Revoca permesso Google Contatti non riuscita (il collegamento viene comunque rimosso):', error);
    }
  }
  db.delete(googleContactLinks).where(eq(googleContactLinks.userId, userId)).run();
  db.delete(googleContactsConnections).where(eq(googleContactsConnections.userId, userId)).run();
  peopleIndexCache.delete(userId);
}

// ---------------------------------------------------------------------------
// Token e chiamate alla People API
// ---------------------------------------------------------------------------

async function refreshAccessToken(conn: GoogleContactsConnection): Promise<string> {
  const config = getGoogleConfig();
  if (!config) throw new GoogleContactsError('Accesso Google non configurato sul server');
  let refreshToken: string;
  try {
    refreshToken = decryptSecret(conn.refreshTokenEnc);
  } catch {
    markRevoked(conn.userId, 'Token non più leggibile: ricollega Google Contatti');
    throw new GoogleContactsError('Collegamento Google da rifare');
  }
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    if (body.error === 'invalid_grant') {
      markRevoked(conn.userId, 'Accesso revocato o scaduto su Google: ricollega Google Contatti');
      throw new GoogleContactsError('Collegamento Google da rifare', 401);
    }
    throw new GoogleContactsError(`Rinnovo token Google non riuscito (${res.status})`, res.status);
  }
  const expiresAt = new Date(Date.now() + (body.expires_in ?? 3600) * 1000).toISOString();
  db.update(googleContactsConnections)
    .set({ accessTokenEnc: encryptSecret(body.access_token), accessTokenExpiresAt: expiresAt, updatedAt: new Date().toISOString() })
    .where(eq(googleContactsConnections.userId, conn.userId))
    .run();
  conn.accessTokenEnc = encryptSecret(body.access_token);
  conn.accessTokenExpiresAt = expiresAt;
  return body.access_token;
}

async function getAccessToken(conn: GoogleContactsConnection, forceRefresh = false): Promise<string> {
  if (!forceRefresh && conn.accessTokenEnc && conn.accessTokenExpiresAt) {
    if (new Date(conn.accessTokenExpiresAt).getTime() - Date.now() > 60_000) {
      try {
        return decryptSecret(conn.accessTokenEnc);
      } catch {
        // si rinnova
      }
    }
  }
  return refreshAccessToken(conn);
}

async function peopleFetch(conn: GoogleContactsConnection, path: string, init: RequestInit = {}): Promise<Response> {
  const send = async (token: string) =>
    fetch(`${PEOPLE_API}${path}`, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  let res = await send(await getAccessToken(conn));
  if (res.status === 401) res = await send(await getAccessToken(conn, true));
  // Troppe richieste ravvicinate: Google chiede di rallentare
  for (let attempt = 0; res.status === 429 && attempt < 2; attempt++) {
    await sleep(2000 * (attempt + 1));
    res = await send(await getAccessToken(conn));
  }
  return res;
}

async function errorMessage(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message || `Errore Google Contatti (${res.status})`;
}

// ---------------------------------------------------------------------------
// Etichetta "CRM"
// ---------------------------------------------------------------------------

async function ensureGroup(conn: GoogleContactsConnection): Promise<string> {
  if (conn.contactGroupResourceName) return conn.contactGroupResourceName;
  let groupName: string | null = null;

  const list = await peopleFetch(conn, '/contactGroups?pageSize=1000&groupFields=name,groupType');
  if (list.ok) {
    const body = (await list.json()) as { contactGroups?: Array<{ resourceName: string; name?: string; groupType?: string }> };
    groupName = body.contactGroups?.find((g) => g.groupType === 'USER_CONTACT_GROUP' && g.name === GROUP_NAME)?.resourceName ?? null;
  }
  if (!groupName) {
    const created = await peopleFetch(conn, '/contactGroups', {
      method: 'POST',
      body: JSON.stringify({ contactGroup: { name: GROUP_NAME } }),
    });
    if (!created.ok) throw new GoogleContactsError(await errorMessage(created), created.status);
    groupName = ((await created.json()) as { resourceName: string }).resourceName;
  }
  db.update(googleContactsConnections)
    .set({ contactGroupResourceName: groupName, updatedAt: new Date().toISOString() })
    .where(eq(googleContactsConnections.userId, conn.userId))
    .run();
  conn.contactGroupResourceName = groupName;
  return groupName;
}

// ---------------------------------------------------------------------------
// Rubrica Google: indice per telefono ed email (per non creare doppioni)
// ---------------------------------------------------------------------------

type GooglePerson = {
  resourceName: string;
  etag?: string;
  names?: Array<{ displayName?: string; unstructuredName?: string; givenName?: string; familyName?: string; metadata?: { primary?: boolean } }>;
  phoneNumbers?: Array<{ value?: string; type?: string; canonicalForm?: string }>;
  emailAddresses?: Array<{ value?: string; type?: string }>;
  organizations?: Array<{ name?: string; title?: string }>;
  urls?: Array<{ value?: string; type?: string }>;
  memberships?: Array<{ contactGroupMembership?: { contactGroupResourceName?: string } }>;
};

/** Solo le cifre, senza prefisso italiano: "+39 081 555 1234" e "0815551234" coincidono. */
export function normalizePhone(value: string | null | undefined): string {
  let d = (value || '').replace(/\D/g, '');
  if (d.startsWith('0039')) d = d.slice(4);
  else if (d.startsWith('39') && d.length >= 11) d = d.slice(2);
  return d;
}

const normalizeEmail = (v: string | null | undefined) => (v || '').trim().toLowerCase();

type PeopleIndex = { at: number; people: GooglePerson[]; byPhone: Map<string, GooglePerson>; byEmail: Map<string, GooglePerson> };
const peopleIndexCache = new Map<string, PeopleIndex>();
const INDEX_TTL_MS = 5 * 60 * 1000;

async function loadPeople(conn: GoogleContactsConnection, force = false): Promise<PeopleIndex> {
  const cached = peopleIndexCache.get(conn.userId);
  if (!force && cached && Date.now() - cached.at < INDEX_TTL_MS) return cached;

  const people: GooglePerson[] = [];
  let pageToken = '';
  for (let page = 0; page < 20; page++) {
    const res = await peopleFetch(
      conn,
      `/people/me/connections?personFields=${PERSON_FIELDS}&pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
    );
    if (!res.ok) throw new GoogleContactsError(await errorMessage(res), res.status);
    const body = (await res.json()) as { connections?: GooglePerson[]; nextPageToken?: string };
    people.push(...(body.connections || []));
    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }
  const byPhone = new Map<string, GooglePerson>();
  const byEmail = new Map<string, GooglePerson>();
  for (const p of people) {
    for (const ph of p.phoneNumbers || []) {
      const n = normalizePhone(ph.canonicalForm || ph.value);
      if (n.length >= 6 && !byPhone.has(n)) byPhone.set(n, p);
    }
    for (const em of p.emailAddresses || []) {
      const n = normalizeEmail(em.value);
      if (n && !byEmail.has(n)) byEmail.set(n, p);
    }
  }
  const index = { at: Date.now(), people, byPhone, byEmail };
  peopleIndexCache.set(conn.userId, index);
  return index;
}

function rememberPerson(userId: string, person: GooglePerson) {
  const idx = peopleIndexCache.get(userId);
  if (!idx) return;
  idx.people = idx.people.filter((p) => p.resourceName !== person.resourceName).concat(person);
  for (const ph of person.phoneNumbers || []) {
    const n = normalizePhone(ph.canonicalForm || ph.value);
    if (n.length >= 6) idx.byPhone.set(n, person);
  }
  for (const em of person.emailAddresses || []) {
    const n = normalizeEmail(em.value);
    if (n) idx.byEmail.set(n, person);
  }
}

// ---------------------------------------------------------------------------
// Dal CRM al contatto Google
// ---------------------------------------------------------------------------

type EntityType = 'lead' | 'company';

interface ContactData {
  displayName: string;
  company: string;
  title: string | null;
  phone: string | null;
  email: string | null;
  crmUrl: string;
}

function appUrl(): string {
  return (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://ai-consulting-crm.fly.dev').replace(/\/+$/, '');
}

function loadContactData(entityType: EntityType, entityId: string): ContactData | null {
  if (entityType === 'lead') {
    const l = db.select().from(leads).where(eq(leads.id, entityId)).get();
    if (!l || (!l.phone && !l.email)) return null;
    const person = l.contactName?.trim();
    return {
      displayName: person ? `${person} · ${l.companyName}` : l.companyName,
      company: l.companyName,
      title: l.contactRole?.trim() || (l.leadType === 'partner' ? 'Partner' : null),
      phone: l.phone?.trim() || null,
      email: l.email?.trim() || null,
      crmUrl: `${appUrl()}/crm/leads/${l.id}`,
    };
  }
  const c = db.select().from(companies).where(eq(companies.id, entityId)).get();
  if (!c || (!c.phone && !c.email)) return null;
  // Il cliente nato da un prospect è già in rubrica tramite il prospect
  const sameLead = db
    .select({ id: leads.id, phone: leads.phone, email: leads.email })
    .from(leads)
    .all()
    .find(
      (l) =>
        (c.phone && l.phone && normalizePhone(l.phone) === normalizePhone(c.phone)) ||
        (c.email && l.email && normalizeEmail(l.email) === normalizeEmail(c.email))
    );
  if (sameLead) return null;
  return {
    displayName: c.name,
    company: c.name,
    title: 'Cliente',
    phone: c.phone?.trim() || null,
    email: c.email?.trim() || null,
    crmUrl: `${appUrl()}/crm/companies/${c.id}`,
  };
}

function hashOf(d: ContactData, groupName: string): string {
  return crypto.createHash('sha256').update(JSON.stringify([d, groupName])).digest('hex').slice(0, 32);
}

function getLink(userId: string, entityType: EntityType, entityId: string): GoogleContactLink | null {
  return (
    db
      .select()
      .from(googleContactLinks)
      .where(
        and(
          eq(googleContactLinks.userId, userId),
          eq(googleContactLinks.entityType, entityType),
          eq(googleContactLinks.entityId, entityId)
        )
      )
      .get() ?? null
  );
}

function saveLink(
  userId: string,
  entityType: EntityType,
  entityId: string,
  data: { resourceName: string; etag: string | null; hash: string; phone: string | null; email: string | null; createdByCrm: boolean }
) {
  const now = new Date().toISOString();
  const existing = getLink(userId, entityType, entityId);
  const values = {
    resourceName: data.resourceName,
    etag: data.etag,
    syncedHash: data.hash,
    syncedPhone: data.phone,
    syncedEmail: data.email,
    createdByCrm: data.createdByCrm ? 1 : 0,
    syncedAt: now,
  };
  if (existing) {
    db.update(googleContactLinks).set(values).where(eq(googleContactLinks.id, existing.id)).run();
  } else {
    db.insert(googleContactLinks)
      .values({ id: `gcl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`, userId, entityType, entityId, ...values })
      .run();
  }
}

function strip<T extends object>(items: T[] | undefined): T[] {
  // La People API accetta in scrittura i campi letti, tranne i metadati
  return (items || []).map((i) => {
    const { metadata, ...rest } = i as T & { metadata?: unknown };
    void metadata;
    return rest as T;
  });
}

/** Unisce i dati del CRM a un contatto esistente senza perdere numeri, email o aziende già presenti. */
function mergedFields(person: GooglePerson, d: ContactData, link: GoogleContactLink | null, renameAllowed: boolean) {
  let phones = strip(person.phoneNumbers);
  if (link?.syncedPhone && normalizePhone(link.syncedPhone) !== normalizePhone(d.phone)) {
    phones = phones.filter((p) => normalizePhone(p.value) !== normalizePhone(link.syncedPhone));
  }
  if (d.phone && !phones.some((p) => normalizePhone(p.value) === normalizePhone(d.phone))) {
    phones = [{ value: d.phone, type: 'work' }, ...phones];
  }

  let emails = strip(person.emailAddresses);
  if (link?.syncedEmail && normalizeEmail(link.syncedEmail) !== normalizeEmail(d.email)) {
    emails = emails.filter((e) => normalizeEmail(e.value) !== normalizeEmail(link.syncedEmail));
  }
  if (d.email && !emails.some((e) => normalizeEmail(e.value) === normalizeEmail(d.email))) {
    emails = [{ value: d.email, type: 'work' }, ...emails];
  }

  let orgs = strip(person.organizations);
  const orgIdx = orgs.findIndex((o) => (o.name || '').trim().toLowerCase() === d.company.trim().toLowerCase());
  if (orgIdx >= 0) {
    if (d.title) orgs[orgIdx] = { ...orgs[orgIdx], title: d.title };
  } else if (renameAllowed && orgs.length) {
    orgs[0] = { name: d.company, ...(d.title ? { title: d.title } : {}) };
  } else {
    orgs = [{ name: d.company, ...(d.title ? { title: d.title } : {}) }, ...orgs];
  }

  let urls = strip(person.urls);
  if (!urls.some((u) => u.value === d.crmUrl)) {
    urls = urls.filter((u) => u.type !== 'CRM').concat({ value: d.crmUrl, type: 'CRM' });
  }

  const fields: Record<string, unknown> = { phoneNumbers: phones, emailAddresses: emails, organizations: orgs, urls };
  const mask = ['phoneNumbers', 'emailAddresses', 'organizations', 'urls'];
  if (renameAllowed) {
    fields.names = [{ unstructuredName: d.displayName }];
    mask.push('names');
  }
  return { fields, mask: mask.join(',') };
}

async function addToGroup(conn: GoogleContactsConnection, groupName: string, person: GooglePerson): Promise<void> {
  const isMember = (person.memberships || []).some((m) => m.contactGroupMembership?.contactGroupResourceName === groupName);
  if (isMember) return;
  const res = await peopleFetch(conn, `/${groupName}/members:modify`, {
    method: 'POST',
    body: JSON.stringify({ resourceNamesToAdd: [person.resourceName] }),
  });
  if (res.status === 404) {
    // Etichetta cancellata dall'utente in Google: la ricreiamo alla prossima occasione
    db.update(googleContactsConnections)
      .set({ contactGroupResourceName: null })
      .where(eq(googleContactsConnections.userId, conn.userId))
      .run();
    conn.contactGroupResourceName = null;
    return;
  }
  if (!res.ok) throw new GoogleContactsError(await errorMessage(res), res.status);
}

async function getPerson(conn: GoogleContactsConnection, resourceName: string): Promise<GooglePerson | null> {
  const res = await peopleFetch(conn, `/${resourceName}?personFields=${PERSON_FIELDS}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GoogleContactsError(await errorMessage(res), res.status);
  return (await res.json()) as GooglePerson;
}

async function updatePerson(
  conn: GoogleContactsConnection,
  person: GooglePerson,
  d: ContactData,
  link: GoogleContactLink | null,
  renameAllowed: boolean
): Promise<GooglePerson> {
  const { fields, mask } = mergedFields(person, d, link, renameAllowed);
  const res = await peopleFetch(conn, `/${person.resourceName}:updateContact?updatePersonFields=${mask}&personFields=${PERSON_FIELDS}`, {
    method: 'PATCH',
    body: JSON.stringify({ etag: person.etag, ...fields }),
  });
  if (!res.ok) throw new GoogleContactsError(await errorMessage(res), res.status);
  return (await res.json()) as GooglePerson;
}

export type EntitySyncResult = 'created' | 'linked' | 'updated' | 'unchanged' | 'skipped';

/** Porta un prospect/cliente nella rubrica Google di un utente. */
export async function syncEntityForConnection(
  conn: GoogleContactsConnection,
  entityType: EntityType,
  entityId: string,
  options: { force?: boolean } = {}
): Promise<EntitySyncResult> {
  const d = loadContactData(entityType, entityId);
  if (!d) return 'skipped';
  const groupName = await ensureGroup(conn);
  const hash = hashOf(d, groupName);
  const link = getLink(conn.userId, entityType, entityId);

  if (link) {
    if (!options.force && link.syncedHash === hash) return 'unchanged';
    const person = await getPerson(conn, link.resourceName);
    if (person) {
      const updated = await updatePerson(conn, person, d, link, link.createdByCrm === 1);
      await addToGroup(conn, groupName, updated);
      rememberPerson(conn.userId, updated);
      saveLink(conn.userId, entityType, entityId, {
        resourceName: updated.resourceName,
        etag: updated.etag ?? null,
        hash,
        phone: d.phone,
        email: d.email,
        createdByCrm: link.createdByCrm === 1,
      });
      return 'updated';
    }
    // Contatto cancellato in Google: lo si ricrea (o ricollega) sotto
    db.delete(googleContactLinks).where(eq(googleContactLinks.id, link.id)).run();
  }

  // Già in rubrica con lo stesso telefono o email? Lo colleghiamo senza duplicarlo
  const index = await loadPeople(conn);
  const existing =
    (d.phone && index.byPhone.get(normalizePhone(d.phone))) || (d.email && index.byEmail.get(normalizeEmail(d.email))) || null;
  if (existing) {
    const alreadyLinked = db
      .select({ id: googleContactLinks.id })
      .from(googleContactLinks)
      .where(and(eq(googleContactLinks.userId, conn.userId), eq(googleContactLinks.resourceName, existing.resourceName)))
      .get();
    if (!alreadyLinked) {
      const fresh = (await getPerson(conn, existing.resourceName)) || existing;
      const updated = await updatePerson(conn, fresh, d, null, false);
      await addToGroup(conn, groupName, updated);
      rememberPerson(conn.userId, updated);
      saveLink(conn.userId, entityType, entityId, {
        resourceName: updated.resourceName,
        etag: updated.etag ?? null,
        hash,
        phone: d.phone,
        email: d.email,
        createdByCrm: false,
      });
      return 'linked';
    }
  }

  const res = await peopleFetch(conn, `/people:createContact?personFields=${PERSON_FIELDS}`, {
    method: 'POST',
    body: JSON.stringify({
      names: [{ unstructuredName: d.displayName }],
      organizations: [{ name: d.company, ...(d.title ? { title: d.title } : {}) }],
      ...(d.phone ? { phoneNumbers: [{ value: d.phone, type: 'work' }] } : {}),
      ...(d.email ? { emailAddresses: [{ value: d.email, type: 'work' }] } : {}),
      urls: [{ value: d.crmUrl, type: 'CRM' }],
      memberships: [{ contactGroupMembership: { contactGroupResourceName: groupName } }],
    }),
  });
  if (!res.ok) throw new GoogleContactsError(await errorMessage(res), res.status);
  const created = (await res.json()) as GooglePerson;
  rememberPerson(conn.userId, created);
  saveLink(conn.userId, entityType, entityId, {
    resourceName: created.resourceName,
    etag: created.etag ?? null,
    hash,
    phone: d.phone,
    email: d.email,
    createdByCrm: true,
  });
  return 'created';
}

// Una coda per utente: le modifiche vanno a Google una alla volta, nell'ordine
const queues = new Map<string, Promise<unknown>>();

function enqueue<T>(userId: string, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(userId) || Promise.resolve();
  const next = prev.catch(() => {}).then(job);
  queues.set(
    userId,
    next.catch(() => {}).finally(() => {
      if (queues.get(userId) === next) queues.delete(userId);
    })
  );
  return next;
}

/**
 * Dopo una modifica nel CRM: aggiorna in sottofondo la rubrica di ogni utente collegato.
 * Non blocca mai la risposta e non fa fallire la modifica nel CRM.
 */
export function scheduleGoogleContactSync(entityType: EntityType, entityId: string): void {
  let conns: GoogleContactsConnection[] = [];
  try {
    conns = activeConnections();
  } catch {
    return;
  }
  for (const conn of conns) {
    // Accesso limitato: in rubrica vanno solo le schede assegnate
    const scope = getAccessScope({ userId: conn.userId });
    if (scope && !scopeAllows(scope, entityType, entityId)) continue;
    void enqueue(conn.userId, async () => {
      try {
        await syncEntityForConnection(conn, entityType, entityId);
        if (conn.lastError) setLastError(conn.userId, null);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.warn(`Google Contatti: sincronizzazione di ${entityType} ${entityId} non riuscita:`, msg);
        setLastError(conn.userId, msg);
      }
    });
  }
}

/** "Sincronizza ora": tutti i prospect, partner e clienti con telefono o email. */
export async function syncAllForUser(userId: string): Promise<SyncSummary> {
  const conn = getContactsConnection(userId);
  if (!conn || conn.status !== 'active') throw new GoogleContactsError('Google Contatti non collegato');

  return enqueue(userId, async () => {
    const summary: SyncSummary = { created: 0, linked: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, errors: [] };
    await loadPeople(conn, true);
    const scope = getAccessScope({ userId });
    const items: Array<[EntityType, string]> = [
      ...db.select({ id: leads.id }).from(leads).all().map((l) => ['lead', l.id] as [EntityType, string]),
      ...db.select({ id: companies.id }).from(companies).all().map((c) => ['company', c.id] as [EntityType, string]),
    ].filter(([type, id]) => !scope || scopeAllows(scope, type, id));
    for (const [type, id] of items) {
      try {
        const r = await syncEntityForConnection(conn, type, id);
        summary[r] += 1;
        if (r === 'created' || r === 'linked' || r === 'updated') await sleep(350);
      } catch (error) {
        summary.failed += 1;
        const msg = error instanceof Error ? error.message : String(error);
        if (summary.errors.length < 5) summary.errors.push(msg);
        if (error instanceof GoogleContactsError && error.httpStatus === 401) break;
      }
    }
    const now = new Date().toISOString();
    db.update(googleContactsConnections)
      .set({
        lastSyncAt: now,
        lastSyncSummary: JSON.stringify(summary),
        lastError: summary.failed ? summary.errors[0] || 'Alcuni contatti non sono stati sincronizzati' : null,
        updatedAt: now,
      })
      .where(eq(googleContactsConnections.userId, userId))
      .run();
    return summary;
  });
}

// ---------------------------------------------------------------------------
// Da Google al CRM (solo su richiesta)
// ---------------------------------------------------------------------------

export interface ImportableContact {
  resourceName: string;
  name: string;
  company: string | null;
  title: string | null;
  phone: string | null;
  email: string | null;
  inCrm: { id: string; companyName: string } | null;
}

function personName(p: GooglePerson): string {
  const n = p.names?.find((x) => x.metadata?.primary) || p.names?.[0];
  return (n?.displayName || n?.unstructuredName || [n?.givenName, n?.familyName].filter(Boolean).join(' ') || '').trim();
}

export async function listImportableContacts(
  userId: string,
  query = '',
  opts: { phone?: string } = {}
): Promise<ImportableContact[]> {
  // Ricerca per numero esatto (es. chi ha appena chiamato): vale qualsiasi numero del contatto, non solo il primo
  const wantedPhone = opts.phone ? normalizePhone(opts.phone) : '';
  const conn = getContactsConnection(userId);
  if (!conn || conn.status !== 'active') throw new GoogleContactsError('Google Contatti non collegato');
  const index = await loadPeople(conn, true);

  const linkByResource = new Map(
    db
      .select()
      .from(googleContactLinks)
      .where(eq(googleContactLinks.userId, userId))
      .all()
      .filter((l) => l.entityType === 'lead')
      .map((l) => [l.resourceName, l.entityId])
  );
  const allLeads = db
    .select({ id: leads.id, companyName: leads.companyName, contactName: leads.contactName, phone: leads.phone, email: leads.email })
    .from(leads)
    .all();
  const leadById = new Map(allLeads.map((l) => [l.id, l]));
  const leadByPhone = new Map(allLeads.filter((l) => l.phone).map((l) => [normalizePhone(l.phone), l]));
  const leadByEmail = new Map(allLeads.filter((l) => l.email).map((l) => [normalizeEmail(l.email), l]));

  const q = query.trim().toLowerCase();
  return index.people
    .filter((p) => !wantedPhone || (p.phoneNumbers || []).some((x) => normalizePhone(x.value) === wantedPhone))
    .map((p) => {
      const phone =
        (wantedPhone && (p.phoneNumbers || []).find((x) => normalizePhone(x.value) === wantedPhone)?.value) ||
        p.phoneNumbers?.[0]?.value ||
        null;
      const email = p.emailAddresses?.[0]?.value || null;
      const linked = linkByResource.get(p.resourceName);
      const lead =
        (linked && leadById.get(linked)) ||
        (p.phoneNumbers || []).map((x) => leadByPhone.get(normalizePhone(x.value))).find(Boolean) ||
        (p.emailAddresses || []).map((x) => leadByEmail.get(normalizeEmail(x.value))).find(Boolean) ||
        // Stessa persona già in CRM senza telefono né email: la riconosciamo da nome e cognome
        findExistingLead({ names: [personName(p) || p.organizations?.[0]?.name] }, allLeads)?.lead ||
        null;
      return {
        resourceName: p.resourceName,
        name: personName(p),
        company: p.organizations?.[0]?.name?.trim() || null,
        title: p.organizations?.[0]?.title?.trim() || null,
        phone,
        email,
        inCrm: lead ? { id: lead.id, companyName: lead.companyName } : null,
      };
    })
    .filter((c) => (c.name || c.company) && (c.phone || c.email))
    .filter(
      (c) =>
        !q ||
        [c.name, c.company, c.phone, c.email].some((v) => v && v.toLowerCase().includes(q)) ||
        (c.phone && normalizePhone(c.phone).includes(q.replace(/\D/g, '') || '\u0000'))
    )
    .sort((a, b) => (a.name || a.company || '').localeCompare(b.name || b.company || '', 'it'));
}

export async function importContactsAsLeads(
  userId: string,
  items: Array<{ resourceName: string; leadType?: 'prospect' | 'partner'; referredByLeadId?: string | null }>
): Promise<{ created: Array<{ id: string; companyName: string }>; merged: Array<{ id: string; companyName: string }>; skipped: number }> {
  const conn = getContactsConnection(userId);
  if (!conn || conn.status !== 'active') throw new GoogleContactsError('Google Contatti non collegato');
  const importable = await listImportableContacts(userId);
  const byResource = new Map(importable.map((c) => [c.resourceName, c]));

  const created: Array<{ id: string; companyName: string }> = [];
  const merged: Array<{ id: string; companyName: string }> = [];
  let skipped = 0;
  for (const item of items) {
    const c = byResource.get(item.resourceName);
    if (!c) {
      skipped += 1;
      continue;
    }
    if (c.inCrm) {
      // Niente doppione: completiamo la scheda che c'è già con telefono/email mancanti e la colleghiamo al contatto
      const existing = db.select().from(leads).where(eq(leads.id, c.inCrm.id)).get();
      if (existing) {
        const fill: Record<string, string> = {};
        if (!existing.phone && c.phone) fill.phone = c.phone;
        if (!existing.email && c.email) fill.email = c.email;
        if (Object.keys(fill).length) {
          db.update(leads).set({ ...fill, updatedAt: new Date().toISOString() }).where(eq(leads.id, existing.id)).run();
        }
        if (!getLink(userId, 'lead', existing.id)) {
          saveLink(userId, 'lead', existing.id, {
            resourceName: c.resourceName,
            etag: null,
            hash: '',
            phone: null,
            email: null,
            createdByCrm: false,
          });
        }
        merged.push({ id: existing.id, companyName: existing.companyName });
      } else {
        skipped += 1;
      }
      continue;
    }
    const now = new Date().toISOString();
    const id = `lead_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const companyName = c.company || c.name;
    const score = calculateScore({ sector: 'local_services', website: null, source: 'referral', phone: c.phone, email: c.email } as any);
    db.insert(leads)
      .values({
        id,
        companyName,
        contactName: c.company ? c.name || null : c.name || null,
        contactRole: c.title,
        phone: c.phone,
        email: c.email,
        source: 'referral',
        sector: 'local_services',
        score: score.total,
        status: 'nuovo',
        leadType: item.leadType === 'partner' ? 'partner' : 'prospect',
        referredByLeadId: item.referredByLeadId || null,
        ownerId: userId,
        notes: 'Importato da Google Contatti',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    // Già in rubrica: lo colleghiamo al contatto esistente (senza cambiargli il nome)
    saveLink(userId, 'lead', id, {
      resourceName: c.resourceName,
      etag: null,
      hash: '',
      phone: null,
      email: null,
      createdByCrm: false,
    });
    created.push({ id, companyName });
  }
  for (const c of [...created, ...merged]) scheduleGoogleContactSync('lead', c.id);
  return { created, merged, skipped };
}
