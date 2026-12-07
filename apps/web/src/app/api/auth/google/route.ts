import { NextResponse } from 'next/server';
import {
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_MAX_AGE,
  buildAuthorizationUrl,
  createOAuthState,
  getAppOrigin,
  getGoogleConfig,
  getRedirectUri,
} from '@/lib/google-oauth';

export const dynamic = 'force-dynamic';

// Starts the Google sign-in: stores state/nonce/PKCE verifier in a short-lived
// httpOnly cookie and redirects the browser to Google's consent screen.
export async function GET(request: Request) {
  const origin = getAppOrigin(request);
  const config = getGoogleConfig();
  if (!config) {
    return NextResponse.redirect(`${origin}/login?error=google_not_configured`);
  }

  const redirect = new URL(request.url).searchParams.get('redirect');
  const oauthState = createOAuthState(redirect || '/crm');

  const response = NextResponse.redirect(
    buildAuthorizationUrl(config, getRedirectUri(request), oauthState)
  );
  response.cookies.set(GOOGLE_STATE_COOKIE, JSON.stringify(oauthState), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth/google',
    maxAge: GOOGLE_STATE_MAX_AGE,
  });
  return response;
}
