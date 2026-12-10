import path from 'path';
import fs from 'fs';
import os from 'os';

// ---------------------------------------------------------------------------
// Isolated temporary database: set BEFORE any module import.
// ---------------------------------------------------------------------------
const tempDbFile = path.join(
  os.tmpdir(),
  `crm_google_calendar_test_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.db`
);
process.env.DATABASE_PATH = tempDbFile;
const resolvedPath = path.resolve(tempDbFile);
if (resolvedPath.endsWith('sqlite.db') || resolvedPath.startsWith('/data') || resolvedPath.includes('/data/')) {
  throw new Error(`[CRITICAL SECURITY REFUSAL] unsafe DATABASE_PATH ${resolvedPath}`);
}
process.env.AUTH_SECRET = 'test-secret-for-google-calendar-suite-0123456789';
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';

// ---------------------------------------------------------------------------
// Fake Google: every outgoing fetch is recorded and answered by a handler.
// ---------------------------------------------------------------------------
interface Call {
  method: string;
  url: string;
  body: any;
  auth: string | null;
}
const calls: Call[] = [];
type Handler = (call: Call) => { status: number; json?: unknown } | null;
let handlers: Handler[] = [];

function jsonResponse(status: number, json?: unknown): Response {
  return new Response(json === undefined ? null : JSON.stringify(json), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

globalThis.fetch = (async (input: any, init?: any) => {
  const url = typeof input === 'string' ? input : input.url;
  const method = (init?.method || 'GET').toUpperCase();
  let body: any = init?.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      // keep raw
    }
  } else if (body instanceof URLSearchParams) {
    body = Object.fromEntries(body.entries());
  }
  const headers = (init?.headers || {}) as Record<string, string>;
  const call: Call = { method, url, body, auth: headers.Authorization || null };
  calls.push(call);
  for (const h of handlers) {
    const r = h(call);
    if (r) return jsonResponse(r.status, r.json);
  }
  throw new Error(`Unexpected fetch ${method} ${url}`);
}) as typeof fetch;

async function main() {
  const { initDatabase, db, users, crmAppointments, googleCalendarConnections } = await import('../packages/db/src');
  const { eq } = await import('drizzle-orm');
  const svc = await import('../apps/web/src/lib/activities-service');
  const gcal = await import('../apps/web/src/lib/google-calendar');
  const oauth = await import('../apps/web/src/lib/google-oauth');

  let passed = 0;
  const assert = (cond: unknown, msg: string) => {
    if (!cond) {
      console.error(`FAIL ${msg}`);
      throw new Error(msg);
    }
    passed++;
    console.log(`PASS ${msg}`);
  };
  const appt = (id: string) => db.select().from(crmAppointments).where(eq(crmAppointments.id, id)).get()!;

  initDatabase();
  const now = new Date().toISOString();
  db.insert(users)
    .values({ id: 'usr_g1', email: 'owner@example.com', name: 'Owner', passwordHash: 'x', role: 'admin', createdAt: now } as any)
    .run();
  const session = { userId: 'usr_g1', email: 'owner@example.com', name: 'Owner', role: 'admin' as const };

  // 1. OAuth helpers
  const st = oauth.createOAuthState('/crm/calendar', { purpose: 'calendar', userId: 'usr_g1' });
  const authUrl = new URL(oauth.buildAuthorizationUrl(oauth.getGoogleConfig()!, 'https://crm.test/api/auth/google/callback', st, { loginHint: 'owner@example.com' }));
  assert(authUrl.searchParams.get('scope')?.includes(oauth.GOOGLE_CALENDAR_SCOPE), 'calendar flow asks the calendar.events scope');
  assert(authUrl.searchParams.get('access_type') === 'offline', 'calendar flow asks offline access');
  assert(authUrl.searchParams.get('prompt')?.includes('consent'), 'calendar flow forces consent (refresh token)');
  const loginUrl = new URL(oauth.buildAuthorizationUrl(oauth.getGoogleConfig()!, 'https://crm.test/cb', oauth.createOAuthState('/crm')));
  assert(loginUrl.searchParams.get('scope') === 'openid email profile' && !loginUrl.searchParams.get('access_type'), 'login flow unchanged');
  const parsed = oauth.parseOAuthState(JSON.stringify(st));
  assert(parsed?.purpose === 'calendar' && parsed.userId === 'usr_g1', 'state keeps purpose and userId');
  const tampered = oauth.parseOAuthState(JSON.stringify({ ...st, purpose: 'admin' }));
  assert(tampered?.purpose === 'login', 'unknown purpose falls back to login');

  // 2. Encryption
  const enc = gcal.encryptSecret('refresh-token-abc');
  assert(!enc.includes('refresh-token-abc') && gcal.decryptSecret(enc) === 'refresh-token-abc', 'tokens encrypted at rest and decryptable');

  // 3. No connection: nothing sent to Google
  calls.length = 0;
  const a0 = await svc.createAppointment(
    { title: 'Solo CRM', scheduledStartTime: '2026-12-15T09:00:00.000Z', scheduledEndTime: '2026-12-15T09:30:00.000Z' },
    session
  );
  assert(calls.length === 0 && a0.googleSync === undefined, 'without a Google link no call is made');

  // 4. Link
  gcal.saveConnection('usr_g1', { googleEmail: 'owner@gmail.com', refreshToken: 'rt-1', accessToken: 'at-1', expiresIn: 3600, scope: `openid email ${oauth.GOOGLE_CALENDAR_SCOPE}` });
  const status = gcal.getGoogleCalendarStatus('usr_g1');
  assert(status.connected && status.googleEmail === 'owner@gmail.com', 'status reports the linked account');
  const row = db.select().from(googleCalendarConnections).where(eq(googleCalendarConnections.userId, 'usr_g1')).get()!;
  assert(!row.refreshTokenEnc.includes('rt-1'), 'refresh token not stored in clear');
  assert(gcal.hasCalendarScope(row.scope) && !gcal.hasCalendarScope('openid email'), 'scope check');

  // 5. Create with Meet and invitations
  calls.length = 0;
  handlers = [
    (c) => (c.method === 'POST' && c.url.includes('/calendars/primary/events?') ? { status: 200, json: { id: 'gev1', hangoutLink: 'https://meet.google.com/abc-defg-hij' } } : null),
  ];
  const a1 = await svc.createAppointment(
    {
      title: 'Call con Adriano',
      description: 'Partnership portale',
      scheduledStartTime: '2026-12-16T10:00:00.000Z',
      scheduledEndTime: '2026-12-16T10:45:00.000Z',
      locationType: 'video_call',
      attendees: [{ name: 'Adriano', email: 'Adriano@Example.com' }, { name: 'dup', email: 'adriano@example.com' }, { name: 'no email' }],
      google: { createMeet: true, notifyAttendees: true },
    },
    session
  );
  const post = calls[0];
  assert(calls.length === 1 && post.auth === 'Bearer at-1', 'cached access token used, no refresh');
  assert(post.url.includes('sendUpdates=all') && post.url.includes('conferenceDataVersion=1'), 'invitations sent and Meet requested');
  assert(post.body.conferenceData?.createRequest?.conferenceSolutionKey?.type === 'hangoutsMeet', 'Meet create request in body');
  assert(post.body.attendees.length === 1 && post.body.attendees[0].email === 'adriano@example.com', 'attendees deduplicated and validated');
  assert(post.body.extendedProperties.private.crmAppointmentId === a1.id, 'event tagged with CRM id');
  assert(a1.googleSync?.status === 'synced' && a1.meetingUrl === 'https://meet.google.com/abc-defg-hij', 'Meet link saved on the appointment');
  assert(appt(a1.id).googleEventId === 'gev1', 'Google event id stored');

  // 6. CRM-only status change: no call
  calls.length = 0;
  await svc.updateAppointment(a1.id, { status: 'confirmed' }, session);
  assert(calls.length === 0, '"confirmed" status is not pushed to Google');

  // 7. Reschedule: PATCH without notifications by default
  handlers = [(c) => (c.method === 'PATCH' && c.url.includes('/events/gev1?') ? { status: 200, json: { id: 'gev1', hangoutLink: 'https://meet.google.com/abc-defg-hij' } } : null)];
  const u1 = await svc.updateAppointment(a1.id, { scheduledStartTime: '2026-12-16T11:00:00.000Z', scheduledEndTime: '2026-12-16T11:45:00.000Z' }, session);
  assert(calls.length === 1 && calls[0].url.includes('sendUpdates=none') && !calls[0].body.conferenceData, 'reschedule patches event, no new Meet, no emails');
  assert(u1?.googleSync?.status === 'synced', 'reschedule synced');

  // 8. Event deleted on Google: recreated
  calls.length = 0;
  handlers = [
    (c) => (c.method === 'PATCH' ? { status: 404, json: { error: { message: 'Not Found' } } } : null),
    (c) => (c.method === 'POST' ? { status: 200, json: { id: 'gev2' } } : null),
  ];
  await svc.updateAppointment(a1.id, { title: 'Call con Adriano (nuovo titolo)' }, session);
  assert(calls.map((c) => c.method).join(',') === 'PATCH,POST' && appt(a1.id).googleEventId === 'gev2', 'missing Google event is recreated');
  assert(appt(a1.id).meetingUrl === 'https://meet.google.com/abc-defg-hij', 'existing Meet link kept');

  // 9. ICS feed skips synced appointments
  const token = await svc.getOrCreateCalendarSyncToken('usr_g1');
  const ics = (await svc.generateUserIcsCalendarFeed(token))!;
  assert(!ics.includes(`appt-${a1.id}@`) && ics.includes(`appt-${a0.id}@`), 'iCal feed excludes appointments already on Google');

  // 10. Cancel with notification: deleted on Google
  calls.length = 0;
  handlers = [(c) => (c.method === 'DELETE' ? { status: 204 } : null)];
  const c1 = await svc.updateAppointment(a1.id, { status: 'cancelled', google: { notifyAttendees: true } }, session);
  assert(calls.length === 1 && calls[0].url.includes('/events/gev2?sendUpdates=all'), 'cancel deletes Google event and notifies attendees');
  assert(c1?.googleSync?.status === 'removed' && appt(a1.id).googleEventId === null, 'cancelled appointment unlinked from Google');

  // 11. Google error: appointment still saved, error recorded
  calls.length = 0;
  handlers = [(c) => (c.method === 'POST' ? { status: 500, json: { error: { message: 'Backend Error' } } } : null)];
  const a2 = await svc.createAppointment(
    { title: 'Visita Fio.Mar', scheduledStartTime: '2026-12-17T08:00:00.000Z', scheduledEndTime: '2026-12-17T09:00:00.000Z', locationType: 'client_office', meetingAddress: 'Casoria' },
    session
  );
  assert(a2.googleSync?.status === 'error' && appt(a2.id).googleSyncStatus === 'error' && appt(a2.id).googleSyncError === 'Backend Error', 'Google failure keeps the appointment and records the error');
  assert(!calls[0].body.conferenceData && calls[0].body.location === 'Casoria', 'in-person meeting: address, no Meet');

  // 12. Reading Google events
  handlers = [
    (c) =>
      c.method === 'GET' && c.url.includes('/events?')
        ? {
            status: 200,
            json: {
              items: [
                { id: 'x1', summary: 'Dentista', start: { dateTime: '2026-12-16T15:00:00Z' }, end: { dateTime: '2026-12-16T16:00:00Z' }, htmlLink: 'https://calendar.google.com/x1' },
                { id: 'x2', summary: 'Copia CRM', start: { dateTime: '2026-12-16T10:00:00Z' }, end: { dateTime: '2026-12-16T11:00:00Z' }, extendedProperties: { private: { crmAppointmentId: 'appt_x' } } },
                { id: 'x3', status: 'cancelled', start: { dateTime: '2026-12-16T10:00:00Z' }, end: { dateTime: '2026-12-16T11:00:00Z' } },
                { id: 'x4', summary: 'Ferie', start: { date: '2026-12-24' }, end: { date: '2026-12-25' } },
                { id: 'x5_20261217', recurringEventId: 'x5', summary: 'Pillola', start: { dateTime: '2026-12-17T07:39:00+01:00' }, end: { dateTime: '2026-12-17T07:40:00+01:00' } },
              ],
            },
          }
        : null,
  ];
  const gEvents = await gcal.listGoogleEvents('usr_g1', '2026-12-01T00:00:00Z', '2026-12-31T23:59:59Z');
  assert(gEvents.length === 3 && gEvents[0].id === 'google_x1' && gEvents[0].htmlLink, 'Google events listed, CRM copies and cancelled excluded');
  const ferie = gEvents.find((e) => e.title === 'Ferie')!;
  assert(ferie.allDay && new Date(ferie.startTime).getDate() === 24, 'all-day event kept on its day');
  const pillola = gEvents.find((e) => e.title === 'Pillola');
  assert(Boolean(pillola?.recurring) && !gEvents.find((e) => e.title === 'Dentista')?.recurring, 'recurring occurrences are flagged, single events are not');

  // 13. Expired token: refresh; revoked grant: link marked to redo
  db.update(googleCalendarConnections).set({ accessTokenExpiresAt: '2000-01-01T00:00:00Z' }).where(eq(googleCalendarConnections.userId, 'usr_g1')).run();
  calls.length = 0;
  handlers = [
    (c) => (c.url.startsWith('https://oauth2.googleapis.com/token') ? { status: 200, json: { access_token: 'at-2', expires_in: 3600 } } : null),
    (c) => (c.method === 'GET' ? { status: 200, json: { items: [] } } : null),
  ];
  await gcal.listGoogleEvents('usr_g1', '2026-12-01T00:00:00Z', '2026-12-31T23:59:59Z');
  assert(calls[0].body.grant_type === 'refresh_token' && calls[0].body.refresh_token === 'rt-1' && calls[1].auth === 'Bearer at-2', 'expired access token refreshed with the stored refresh token');

  db.update(googleCalendarConnections).set({ accessTokenExpiresAt: '2000-01-01T00:00:00Z' }).where(eq(googleCalendarConnections.userId, 'usr_g1')).run();
  handlers = [(c) => (c.url.startsWith('https://oauth2.googleapis.com/token') ? { status: 400, json: { error: 'invalid_grant' } } : null)];
  const a3 = await svc.createAppointment(
    { title: 'Dopo revoca', scheduledStartTime: '2026-12-18T08:00:00.000Z', scheduledEndTime: '2026-12-18T09:00:00.000Z' },
    session
  );
  const st2 = gcal.getGoogleCalendarStatus('usr_g1');
  assert(a3.googleSync?.status === 'error' && !st2.connected && st2.needsReconnect, 'revoked grant: appointment saved, user asked to reconnect');

  // 14. Request body sanitising
  assert(JSON.stringify(gcal.parseGoogleSyncOptions({ createMeet: 'yes', notifyAttendees: true, evil: 1 })) === '{"notifyAttendees":true}', 'only boolean flags accepted');
  assert(gcal.parseGoogleSyncOptions('x') === undefined, 'non-object options ignored');

  // 15. Disconnect
  gcal.saveConnection('usr_g1', { googleEmail: 'owner@gmail.com', refreshToken: 'rt-3', accessToken: null, expiresIn: null, scope: oauth.GOOGLE_CALENDAR_SCOPE });
  calls.length = 0;
  handlers = [(c) => (c.url.startsWith('https://oauth2.googleapis.com/revoke') ? { status: 200, json: {} } : null)];
  await gcal.disconnectGoogleCalendar('usr_g1');
  assert(calls.length === 1 && calls[0].body.token === 'rt-3' && !gcal.getConnection('usr_g1'), 'disconnect revokes at Google and deletes tokens');

  console.log(`\nAll ${passed} checks passed. DB: ${tempDbFile}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const f of [tempDbFile, `${tempDbFile}-wal`, `${tempDbFile}-shm`]) {
      try {
        fs.unlinkSync(f);
      } catch {
        // ignore
      }
    }
  });
