import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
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

// Starts linking the signed-in user's Google Calendar. It reuses the same
// OAuth client and callback URL as "Sign in with Google": the state cookie
// records that this flow is for the calendar and for which CRM user.
export async function GET(request: Request) {
  const origin = getAppOrigin(request);

  const user = await getCurrentUser();
  if (!user || user.status === 'inactive') {
    return NextResponse.redirect(`${origin}/login?redirect=/crm/calendar`);
  }

  const config = getGoogleConfig();
  if (!config) {
    return NextResponse.redirect(`${origin}/crm/calendar?google=not_configured`);
  }

  const oauthState = createOAuthState('/crm/calendar', { purpose: 'calendar', userId: user.userId });
  const response = NextResponse.redirect(
    buildAuthorizationUrl(config, getRedirectUri(request), oauthState, { loginHint: user.email })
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
