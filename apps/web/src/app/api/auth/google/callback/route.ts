import { NextResponse } from 'next/server';
import { db, users } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { COOKIE_NAME, createSessionToken } from '@/lib/auth';
import {
  GOOGLE_STATE_COOKIE,
  exchangeCodeForIdentity,
  getAppOrigin,
  getGoogleConfig,
  getRedirectUri,
  parseOAuthState,
  safeEqual,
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

  const config = getGoogleConfig();
  if (!config) return fail('google_not_configured');

  // User pressed "Cancel" on Google's screen, or Google returned an error.
  if (url.searchParams.get('error')) return fail('google_cancelled');

  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  const saved = parseOAuthState(readCookie(request, GOOGLE_STATE_COOKIE));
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
