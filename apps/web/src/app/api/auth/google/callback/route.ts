import { NextResponse } from 'next/server';
import { db, users } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { COOKIE_NAME, createSessionToken, getCurrentUser } from '@/lib/auth';
import { hasCalendarScope, saveConnection } from '@/lib/google-calendar';
import { hasContactsScope, saveContactsConnection, syncAllForUser } from '@/lib/google-contacts';
import { hasDriveScopes, saveDriveConnection } from '@/lib/google-drive';
import {
  GOOGLE_STATE_COOKIE,
  exchangeCode,
  exchangeCodeForIdentity,
  getAppOrigin,
  getGoogleConfig,
  getRedirectUri,
  parseOAuthState,
  safeEqual,
  type GoogleOAuthState,
} from '@/lib/google-oauth';

export const dynamic = 'force-dynamic';

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export async function GET(request: Request) {
  const origin = getAppOrigin(request);
  const url = new URL(request.url);

  const fail = (code: string) => {
    const res = NextResponse.redirect(`${origin}/login?error=${code}`);
    res.cookies.set(GOOGLE_STATE_COOKIE, '', { path: '/api/auth/google', maxAge: 0 });
    return res;
  };

  const saved = parseOAuthState(readCookie(request, GOOGLE_STATE_COOKIE));

  // Linking Google Calendar (user already signed in to the CRM).
  if (saved?.purpose === 'calendar') {
    return handleCalendarLink(request, url, origin, saved);
  }
  // Linking Google Contatti (user already signed in to the CRM).
  if (saved?.purpose === 'contacts') {
    return handleContactsLink(request, url, origin, saved);
  }
  // Linking the team's Google Drive (admin already signed in to the CRM).
  if (saved?.purpose === 'drive') {
    return handleDriveLink(request, url, origin, saved);
  }

  const config = getGoogleConfig();
  if (!config) return fail('google_not_configured');

  // User pressed "Cancel" on Google's screen, or Google returned an error.
  if (url.searchParams.get('error')) return fail('google_cancelled');

  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  if (!code || !returnedState || !saved || !safeEqual(returnedState, saved.state)) {
    return fail('google_state');
  }

  let identity;
  try {
    identity = await exchangeCodeForIdentity(config, code, getRedirectUri(request), saved);
  } catch (error) {
    console.error('Google login error:', error);
    return fail('google_failed');
  }

  const user = db.select().from(users).where(eq(users.email, identity.email)).get();
  if (!user || user.passwordHash === 'system_fallback') {
    console.warn(`Google login rifiutato: ${identity.email} non è un utente del CRM`);
    return fail('google_no_account');
  }
  if (user.status === 'inactive') {
    return fail('google_inactive');
  }

  // A pending invite accepted through Google counts as activation.
  if (!user.activatedAt) {
    const now = new Date().toISOString();
    db.update(users).set({ activatedAt: now, updatedAt: now }).where(eq(users.id, user.id)).run();
  }

  const token = await createSessionToken({
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
  });

  const response = NextResponse.redirect(`${origin}${saved.redirect}`);
  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
  response.cookies.set(GOOGLE_STATE_COOKIE, '', { path: '/api/auth/google', maxAge: 0 });
  return response;
}

async function handleCalendarLink(
  request: Request,
  url: URL,
  origin: string,
  saved: GoogleOAuthState
): Promise<NextResponse> {
  const done = (result: string) => {
    const res = NextResponse.redirect(`${origin}/crm/calendar?google=${result}`);
    res.cookies.set(GOOGLE_STATE_COOKIE, '', { path: '/api/auth/google', maxAge: 0 });
    return res;
  };

  const config = getGoogleConfig();
  if (!config) return done('not_configured');
  if (url.searchParams.get('error')) return done('cancelled');

  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  if (!code || !returnedState || !safeEqual(returnedState, saved.state)) return done('state');

  // The link must be completed by the same CRM user who started it.
  const current = await getCurrentUser();
  if (!current || current.status === 'inactive' || !saved.userId || current.userId !== saved.userId) {
    return done('session');
  }

  let result;
  try {
    result = await exchangeCode(config, code, getRedirectUri(request), saved);
  } catch (error) {
    console.error('Google Calendar link error:', error);
    return done('failed');
  }

  // The user can untick the calendar permission on Google's consent screen.
  if (!hasCalendarScope(result.tokens.scope)) return done('scope');

  try {
    saveConnection(current.userId, {
      googleEmail: result.identity.email,
      refreshToken: result.tokens.refreshToken,
      accessToken: result.tokens.accessToken,
      expiresIn: result.tokens.expiresIn,
      scope: result.tokens.scope,
    });
  } catch (error) {
    console.error('Google Calendar link save error:', error);
    return done('failed');
  }
  return done('connected');
}

async function handleContactsLink(
  request: Request,
  url: URL,
  origin: string,
  saved: GoogleOAuthState
): Promise<NextResponse> {
  const done = (result: string) => {
    const res = NextResponse.redirect(`${origin}${saved.redirect}${saved.redirect.includes('?') ? '&' : '?'}googleContacts=${result}`);
    res.cookies.set(GOOGLE_STATE_COOKIE, '', { path: '/api/auth/google', maxAge: 0 });
    return res;
  };

  const config = getGoogleConfig();
  if (!config) return done('not_configured');
  if (url.searchParams.get('error')) return done('cancelled');

  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  if (!code || !returnedState || !safeEqual(returnedState, saved.state)) return done('state');

  const current = await getCurrentUser();
  if (!current || current.status === 'inactive' || !saved.userId || current.userId !== saved.userId) {
    return done('session');
  }

  let result;
  try {
    result = await exchangeCode(config, code, getRedirectUri(request), saved);
  } catch (error) {
    console.error('Google Contatti link error:', error);
    return done('failed');
  }

  // L'utente può togliere la spunta al permesso sui contatti nella schermata di Google
  if (!hasContactsScope(result.tokens.scope)) return done('scope');

  try {
    saveContactsConnection(current.userId, {
      googleEmail: result.identity.email,
      refreshToken: result.tokens.refreshToken,
      accessToken: result.tokens.accessToken,
      expiresIn: result.tokens.expiresIn,
      scope: result.tokens.scope,
    });
  } catch (error) {
    console.error('Google Contatti link save error:', error);
    return done('failed');
  }

  // Prima sincronizzazione in sottofondo: la pagina mostra l'avanzamento
  void syncAllForUser(current.userId).catch((error) => console.warn('Google Contatti: prima sincronizzazione non riuscita:', error));
  return done('connected');
}

async function handleDriveLink(request: Request, url: URL, origin: string, saved: GoogleOAuthState): Promise<NextResponse> {
  const done = (result: string) => {
    const res = NextResponse.redirect(`${origin}${saved.redirect}${saved.redirect.includes('?') ? '&' : '?'}googleDrive=${result}`);
    res.cookies.set(GOOGLE_STATE_COOKIE, '', { path: '/api/auth/google', maxAge: 0 });
    return res;
  };
  const config = getGoogleConfig();
  if (!config) return done('not_configured');
  if (url.searchParams.get('error')) return done('cancelled');
  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  if (!code || !returnedState || !safeEqual(returnedState, saved.state)) return done('state');
  const current = await getCurrentUser();
  if (!current || current.status === 'inactive' || current.role !== 'admin' || !saved.userId || current.userId !== saved.userId) {
    return done('session');
  }
  let result;
  try {
    result = await exchangeCode(config, code, getRedirectUri(request), saved);
  } catch (error) {
    console.error('Google Drive link error:', error);
    return done('failed');
  }
  // Nella schermata di Google si possono togliere le spunte: servono entrambi i permessi
  if (!hasDriveScopes(result.tokens.scope)) return done('scope');
  try {
    saveDriveConnection(current.userId, {
      googleEmail: result.identity.email,
      refreshToken: result.tokens.refreshToken,
      accessToken: result.tokens.accessToken,
      expiresIn: result.tokens.expiresIn,
      scope: result.tokens.scope,
    });
  } catch (error) {
    console.error('Google Drive link save error:', error);
    return done('failed');
  }
  return done('connected');
}
