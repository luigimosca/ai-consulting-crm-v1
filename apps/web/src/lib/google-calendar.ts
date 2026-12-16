// Two-way link between the CRM calendar and the user's own Google Calendar.
//
// - Each CRM user can link one Google account (OAuth, scope calendar.events,
//   offline access). The refresh token is stored encrypted (AES-256-GCM, key
//   derived from AUTH_SECRET) and never leaves the server.
// - CRM appointments organised by a linked user are created/updated/removed on
//   their Google Calendar, optionally with a Google Meet link and invitations.
// - The user's other Google events are read live and shown in the CRM calendar.

import crypto from 'crypto';
import { db, crmAppointments, googleCalendarConnections } from '@ai-crm/db';
import type { GoogleCalendarConnection } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { GOOGLE_CALENDAR_SCOPE, getGoogleConfig } from './google-oauth';

// Sostituibili con GOOGLE_CALENDAR_API_BASE / GOOGLE_OAUTH_TOKEN_URL solo nei test (server finto)
const CALENDAR_API = (process.env.GOOGLE_CALENDAR_API_BASE || 'https://www.googleapis.com/calendar/v3').replace(/\/+$/, '');
const TOKEN_URL = process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const REQUEST_TIMEOUT_MS = 10_000;

export class GoogleCalendarError extends Error {
  constructor(message: string, public readonly httpStatus?: number) {
    super(message);
    this.name = 'GoogleCalendarError';
  }
}

// ---------------------------------------------------------------------------
// Token encryption at rest
// ---------------------------------------------------------------------------

function encryptionKey(): Buffer {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new GoogleCalendarError('AUTH_SECRET non configurato: impossibile cifrare i token Google');
  return crypto.createHash('sha256').update(`google-calendar-tokens:${secret}`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join('.');
}

export function decryptSecret(payload: string): string {
  const [version, iv, tag, enc] = payload.split('.');
  if (version !== 'v1' || !iv || !tag || !enc) throw new GoogleCalendarError('Token Google non leggibile');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(enc, 'base64')), decipher.final()]).toString('utf8');
}

// ---------------------------------------------------------------------------
// Connection storage
// ---------------------------------------------------------------------------

export function getConnection(userId: string): GoogleCalendarConnection | null {
  return db.select().from(googleCalendarConnections).where(eq(googleCalendarConnections.userId, userId)).get() ?? null;
}

function getActiveConnection(userId: string): GoogleCalendarConnection | null {
  const conn = getConnection(userId);
  return conn && conn.status === 'active' ? conn : null;
}

export function isGoogleCalendarConnected(userId: string): boolean {
  return getActiveConnection(userId) !== null;
}

export interface GoogleCalendarStatus {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
  connectedAt: string | null;
  lastError: string | null;
}

export function getGoogleCalendarStatus(userId: string): GoogleCalendarStatus {
  const conn = getConnection(userId);
  return {
    configured: getGoogleConfig() !== null,
    connected: conn?.status === 'active',
    needsReconnect: conn?.status === 'revoked',
    googleEmail: conn?.googleEmail ?? null,
    connectedAt: conn?.connectedAt ?? null,
    lastError: conn?.lastError ?? null,
  };
}

export function hasCalendarScope(scope: string | null | undefined): boolean {
  return (scope || '').split(/\s+/).includes(GOOGLE_CALENDAR_SCOPE);
}

export function saveConnection(
  userId: string,
  data: {
    googleEmail: string;
    refreshToken: string | null;
    accessToken: string | null;
    expiresIn: number | null;
    scope: string | null;
  }
): void {
  const now = new Date().toISOString();
  const existing = getConnection(userId);
  // Google may omit the refresh token on a re-consent: keep the stored one then.
  const refreshTokenEnc = data.refreshToken ? encryptSecret(data.refreshToken) : existing?.refreshTokenEnc;
  if (!refreshTokenEnc) throw new GoogleCalendarError('Google non ha restituito un refresh token');

  const values = {
    googleEmail: data.googleEmail,
    refreshTokenEnc,
    accessTokenEnc: data.accessToken ? encryptSecret(data.accessToken) : null,
    accessTokenExpiresAt: data.expiresIn ? new Date(Date.now() + data.expiresIn * 1000).toISOString() : null,
    scope: data.scope,
    status: 'active' as const,
    lastError: null,
    updatedAt: now,
  };

  if (existing) {
    db.update(googleCalendarConnections).set(values).where(eq(googleCalendarConnections.userId, userId)).run();
  } else {
    db.insert(googleCalendarConnections)
      .values({ userId, calendarId: 'primary', connectedAt: now, ...values })
      .run();
  }
}

function markRevoked(userId: string, reason: string): void {
  db.update(googleCalendarConnections)
    .set({ status: 'revoked', lastError: reason, accessTokenEnc: null, updatedAt: new Date().toISOString() })
    .where(eq(googleCalendarConnections.userId, userId))
    .run();
}

/** Revokes the grant at Google (best effort) and forgets the stored tokens. */
export async function disconnectGoogleCalendar(userId: string): Promise<void> {
  const conn = getConnection(userId);
  if (!conn) return;
  try {
    const token = decryptSecret(conn.refreshTokenEnc);
    await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    console.warn('Revoca token Google non riuscita (il collegamento viene comunque rimosso):', error);
  }
  db.delete(googleCalendarConnections).where(eq(googleCalendarConnections.userId, userId)).run();
}

// ---------------------------------------------------------------------------
// Access tokens and API calls
// ---------------------------------------------------------------------------

async function refreshAccessToken(conn: GoogleCalendarConnection): Promise<string> {
  const config = getGoogleConfig();
  if (!config) throw new GoogleCalendarError('Accesso Google non configurato sul server');

  let refreshToken: string;
  try {
    refreshToken = decryptSecret(conn.refreshTokenEnc);
  } catch {
    markRevoked(conn.userId, 'Token non più leggibile: ricollega Google Calendar');
    throw new GoogleCalendarError('Collegamento Google da rifare');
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
      markRevoked(conn.userId, 'Accesso revocato o scaduto su Google: ricollega Google Calendar');
      throw new GoogleCalendarError('Collegamento Google da rifare', 401);
    }
    throw new GoogleCalendarError(`Rinnovo token Google non riuscito (${res.status})`, res.status);
  }

  const expiresAt = new Date(Date.now() + (body.expires_in ?? 3600) * 1000).toISOString();
  db.update(googleCalendarConnections)
    .set({ accessTokenEnc: encryptSecret(body.access_token), accessTokenExpiresAt: expiresAt, updatedAt: new Date().toISOString() })
    .where(eq(googleCalendarConnections.userId, conn.userId))
    .run();
  return body.access_token;
}

async function getAccessToken(conn: GoogleCalendarConnection, forceRefresh = false): Promise<string> {
  if (!forceRefresh && conn.accessTokenEnc && conn.accessTokenExpiresAt) {
    if (new Date(conn.accessTokenExpiresAt).getTime() - Date.now() > 60_000) {
      try {
        return decryptSecret(conn.accessTokenEnc);
      } catch {
        // fall through to refresh
      }
    }
  }
  return refreshAccessToken(conn);
}

async function calendarFetch(conn: GoogleCalendarConnection, path: string, init: RequestInit = {}): Promise<Response> {
  const send = async (token: string) =>
    fetch(`${CALENDAR_API}${path}`, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

  let res = await send(await getAccessToken(conn));
  if (res.status === 401) {
    res = await send(await getAccessToken(conn, true));
  }
  return res;
}

async function googleErrorMessage(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message || `Errore Google Calendar (${res.status})`;
}

function calendarPath(conn: GoogleCalendarConnection): string {
  return `/calendars/${encodeURIComponent(conn.calendarId || 'primary')}`;
}

// ---------------------------------------------------------------------------
// CRM appointment -> Google event
// ---------------------------------------------------------------------------

type CrmAppointmentRow = typeof crmAppointments.$inferSelect;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function appointmentAttendees(appt: Pick<CrmAppointmentRow, 'attendeesJson'>): Array<{ email: string; displayName?: string }> {
  let list: Array<{ name?: string; email?: string }> = [];
  try {
    const parsed = JSON.parse(appt.attendeesJson || '[]');
    if (Array.isArray(parsed)) list = parsed;
  } catch {
    // ignore malformed attendees
  }
  const seen = new Set<string>();
  const result: Array<{ email: string; displayName?: string }> = [];
  for (const a of list) {
    const email = (a?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    result.push(a?.name && a.name.trim() && a.name.trim().toLowerCase() !== email ? { email, displayName: a.name.trim() } : { email });
  }
  return result;
}

const LOCATION_LABELS: Record<string, string> = {
  video_call: 'Videochiamata',
  client_office: 'Presso il cliente',
  our_office: 'Nostra sede',
  phone_call: 'Telefonata',
  other: 'Altro',
};

function buildGoogleEvent(appt: CrmAppointmentRow, createMeet: boolean): Record<string, unknown> {
  const isGoogleMeet = !!appt.meetingUrl && appt.meetingUrl.includes('meet.google.com');
  const descriptionParts = [
    appt.description || '',
    appt.meetingUrl && !isGoogleMeet ? `Link riunione: ${appt.meetingUrl}` : '',
    `Modalità: ${LOCATION_LABELS[appt.locationType] || appt.locationType}`,
  ].filter(Boolean);

  const event: Record<string, unknown> = {
    summary: appt.title,
    description: descriptionParts.join('\n\n'),
    location: appt.meetingAddress || (appt.meetingUrl && !isGoogleMeet ? appt.meetingUrl : ''),
    start: { dateTime: new Date(appt.scheduledStartTime).toISOString() },
    end: { dateTime: new Date(appt.scheduledEndTime).toISOString() },
    attendees: appointmentAttendees(appt),
    extendedProperties: { private: { crmAppointmentId: appt.id } },
    reminders: { useDefault: true },
  };
  if (createMeet) {
    event.conferenceData = {
      createRequest: {
        requestId: `crm-${appt.id}-${crypto.randomBytes(4).toString('hex')}`,
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    };
  }
  return event;
}

export interface GoogleSyncOptions {
  /** Ask Google to create a Meet link (only for video calls without a link). */
  createMeet?: boolean;
  /** Email the attendees about the creation/change/cancellation. */
  notifyAttendees?: boolean;
}

export interface GoogleSyncResult {
  status: 'synced' | 'removed' | 'skipped' | 'error';
  meetingUrl?: string | null;
  error?: string;
}

function setSyncState(id: string, data: Partial<CrmAppointmentRow>): void {
  db.update(crmAppointments).set(data).where(eq(crmAppointments.id, id)).run();
}

async function deleteGoogleEvent(conn: GoogleCalendarConnection, eventId: string, notify: boolean): Promise<void> {
  const res = await calendarFetch(
    conn,
    `${calendarPath(conn)}/events/${encodeURIComponent(eventId)}?sendUpdates=${notify ? 'all' : 'none'}`,
    { method: 'DELETE' }
  );
  // 404/410: already gone on Google, nothing left to remove.
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new GoogleCalendarError(await googleErrorMessage(res), res.status);
  }
}

/**
 * Pushes the current state of a CRM appointment to the organiser's Google
 * Calendar. Never throws: failures are stored on the appointment and returned.
 */
export async function syncAppointmentToGoogle(appointmentId: string, options: GoogleSyncOptions = {}): Promise<GoogleSyncResult> {
  const appt = db.select().from(crmAppointments).where(eq(crmAppointments.id, appointmentId)).get();
  if (!appt) return { status: 'skipped' };

  const conn = getActiveConnection(appt.organizerUserId);
  if (!conn) {
    if (appt.googleEventId) {
      const error = 'Google Calendar non collegato: modifica non inviata a Google';
      setSyncState(appt.id, { googleSyncStatus: 'error', googleSyncError: error });
      return { status: 'error', error };
    }
    return { status: 'skipped' };
  }

  const notify = !!options.notifyAttendees && appointmentAttendees(appt).length > 0;

  try {
    if (appt.status === 'cancelled') {
      if (appt.googleEventId) await deleteGoogleEvent(conn, appt.googleEventId, notify);
      setSyncState(appt.id, { googleEventId: null, googleSyncStatus: 'removed', googleSyncError: null });
      return { status: 'removed' };
    }

    const createMeet = !!options.createMeet && appt.locationType === 'video_call' && !appt.meetingUrl;
    const body = JSON.stringify(buildGoogleEvent(appt, createMeet));
    const query = `conferenceDataVersion=1&sendUpdates=${notify ? 'all' : 'none'}`;

    let res: Response | null = null;
    if (appt.googleEventId) {
      res = await calendarFetch(conn, `${calendarPath(conn)}/events/${encodeURIComponent(appt.googleEventId)}?${query}`, {
        method: 'PATCH',
        body,
      });
      if (res.status === 404 || res.status === 410) res = null; // deleted on Google: create it again
    }
    if (!res) {
      res = await calendarFetch(conn, `${calendarPath(conn)}/events?${query}`, { method: 'POST', body });
    }
    if (!res.ok) throw new GoogleCalendarError(await googleErrorMessage(res), res.status);

    const event = (await res.json()) as { id: string; hangoutLink?: string };
    const meetingUrl = appt.meetingUrl || event.hangoutLink || null;
    setSyncState(appt.id, {
      googleEventId: event.id,
      googleSyncStatus: 'synced',
      googleSyncError: null,
      meetingUrl,
    });
    return { status: 'synced', meetingUrl };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Errore sconosciuto con Google Calendar';
    console.error(`Sync Google Calendar fallita per ${appt.id}:`, error);
    setSyncState(appt.id, { googleSyncStatus: 'error', googleSyncError: error });
    return { status: 'error', error };
  }
}

/** Removes the Google copy of an appointment that is being deleted from the CRM. */
export async function removeAppointmentFromGoogle(appt: CrmAppointmentRow, notifyAttendees = false): Promise<GoogleSyncResult> {
  if (!appt.googleEventId) return { status: 'skipped' };
  const conn = getActiveConnection(appt.organizerUserId);
  if (!conn) return { status: 'skipped' };
  try {
    await deleteGoogleEvent(conn, appt.googleEventId, notifyAttendees && appointmentAttendees(appt).length > 0);
    return { status: 'removed' };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Errore sconosciuto con Google Calendar';
    console.error(`Rimozione evento Google fallita per ${appt.id}:`, error);
    return { status: 'error', error };
  }
}

// ---------------------------------------------------------------------------
// Google events -> CRM calendar (read only)
// ---------------------------------------------------------------------------

export interface GoogleCalendarEventView {
  id: string;
  eventType: 'google';
  title: string;
  startTime: string;
  endTime: string;
  status: string;
  allDay: boolean;
  meetingUrl: string | null;
  htmlLink: string | null;
  location: string | null;
  /** Occurrence of a repeating Google event. */
  recurring: boolean;
}

interface GoogleApiEvent {
  id: string;
  recurringEventId?: string;
  status?: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
}

function allDayToIso(date: string): string {
  // All-day events carry a calendar date: anchor it at local noon so it stays on the same day in any view.
  return new Date(`${date}T12:00:00`).toISOString();
}

/** Events of the user's Google Calendar in the range, excluding copies of CRM appointments. */
export async function listGoogleEvents(userId: string, startIso: string, endIso: string): Promise<GoogleCalendarEventView[]> {
  const conn = getActiveConnection(userId);
  if (!conn) return [];

  const params = new URLSearchParams({
    timeMin: new Date(startIso).toISOString(),
    timeMax: new Date(endIso).toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
  });
  const res = await calendarFetch(conn, `${calendarPath(conn)}/events?${params.toString()}`);
  if (!res.ok) throw new GoogleCalendarError(await googleErrorMessage(res), res.status);
  const body = (await res.json()) as { items?: GoogleApiEvent[] };

  const events: GoogleCalendarEventView[] = [];
  for (const item of body.items || []) {
    if (item.status === 'cancelled') continue;
    if (item.extendedProperties?.private?.crmAppointmentId) continue; // already shown as CRM appointment
    const allDay = !item.start?.dateTime;
    const start = item.start?.dateTime || (item.start?.date ? allDayToIso(item.start.date) : null);
    const end = item.end?.dateTime || (item.start?.date ? allDayToIso(item.start.date) : null);
    if (!start || !end) continue;
    events.push({
      id: `google_${item.id}`,
      eventType: 'google',
      title: item.summary || '(senza titolo)',
      startTime: start,
      endTime: end,
      status: 'google',
      allDay,
      meetingUrl: item.hangoutLink || null,
      htmlLink: item.htmlLink || null,
      location: item.location || null,
      recurring: Boolean(item.recurringEventId),
    });
  }
  return events;
}

/** Accepts only the two known boolean flags from a request body. */
export function parseGoogleSyncOptions(value: unknown): GoogleSyncOptions | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  return {
    ...(typeof v.createMeet === 'boolean' ? { createMeet: v.createMeet } : {}),
    ...(typeof v.notifyAttendees === 'boolean' ? { notifyAttendees: v.notifyAttendees } : {}),
  };
}

// ---------------------------------------------------------------------------
// Google event -> CRM appointment (collegamento a una scheda)
// ---------------------------------------------------------------------------

interface GoogleApiEventFull extends GoogleApiEvent {
  description?: string;
  attendees?: Array<{ email?: string; displayName?: string; self?: boolean; organizer?: boolean; resource?: boolean }>;
}

/**
 * Trasforma un evento del Google Calendar dell'utente in un appuntamento del CRM
 * collegato a una scheda. L'evento Google resta lo stesso (stesso link Meet, stessi
 * invitati): gli si aggiunge solo il riferimento all'appuntamento, senza inviare email.
 */
export async function linkGoogleEventToCrm(
  userId: string,
  googleEventId: string,
  target: { leadId: string | null; companyId: string | null }
): Promise<{ appointmentId: string; alreadyLinked: boolean }> {
  const existing = db.select({ id: crmAppointments.id }).from(crmAppointments).where(eq(crmAppointments.googleEventId, googleEventId)).get();
  if (existing) {
    db.update(crmAppointments)
      .set({ leadId: target.leadId, companyId: target.leadId ? null : target.companyId, updatedAt: new Date().toISOString() })
      .where(eq(crmAppointments.id, existing.id))
      .run();
    return { appointmentId: existing.id, alreadyLinked: true };
  }

  const conn = getActiveConnection(userId);
  if (!conn) throw new GoogleCalendarError('Google Calendar non collegato');
  const path = `${calendarPath(conn)}/events/${encodeURIComponent(googleEventId)}`;
  const res = await calendarFetch(conn, path);
  if (!res.ok) throw new GoogleCalendarError(res.status === 404 ? 'Evento non trovato su Google' : await googleErrorMessage(res), res.status);
  const ev = (await res.json()) as GoogleApiEventFull;
  if (ev.status === 'cancelled') throw new GoogleCalendarError('Evento annullato su Google', 410);
  const start = ev.start?.dateTime || (ev.start?.date ? allDayToIso(ev.start.date) : null);
  const end = ev.end?.dateTime || (ev.start?.date ? allDayToIso(ev.start.date) : null);
  if (!start || !end) throw new GoogleCalendarError('Evento Google senza data', 422);

  const attendees = (ev.attendees || [])
    .filter((a) => a.email && !a.self && !a.resource)
    .map((a) => ({ name: a.displayName || a.email, email: (a.email || '').toLowerCase() }));
  const meetingUrl = ev.hangoutLink || null;
  const now = new Date().toISOString();
  const id = `appt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  db.insert(crmAppointments)
    .values({
      id,
      leadId: target.leadId,
      companyId: target.leadId ? null : target.companyId,
      title: ev.summary || '(senza titolo)',
      description: ev.description || null,
      appointmentType: meetingUrl ? 'discovery_call' : ev.location ? 'in_person_meeting' : 'other',
      status: 'scheduled',
      scheduledStartTime: new Date(start).toISOString(),
      scheduledEndTime: new Date(end).toISOString(),
      locationType: meetingUrl ? 'video_call' : ev.location ? 'client_office' : 'other',
      meetingUrl,
      meetingAddress: ev.location || null,
      organizerUserId: userId,
      attendeesJson: JSON.stringify(attendees),
      googleEventId,
      googleSyncStatus: 'synced',
      googleSyncError: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  // Segno l'evento Google come copia di questo appuntamento (così non compare due volte). Nessuna email.
  try {
    const patch = await calendarFetch(conn, `${path}?sendUpdates=none`, {
      method: 'PATCH',
      body: JSON.stringify({ extendedProperties: { private: { ...(ev.extendedProperties?.private || {}), crmAppointmentId: id } } }),
    });
    if (!patch.ok) throw new GoogleCalendarError(await googleErrorMessage(patch), patch.status);
  } catch (err) {
    // L'appuntamento esiste comunque: al massimo nel calendario si vede anche la copia Google
    const error = err instanceof Error ? err.message : 'Errore Google Calendar';
    setSyncState(id, { googleSyncStatus: 'error', googleSyncError: error });
  }
  return { appointmentId: id, alreadyLinked: false };
}
