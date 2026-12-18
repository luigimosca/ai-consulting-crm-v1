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
  sanitizeRedirect,
} from '@/lib/google-oauth';

export const dynamic = 'force-dynamic';

// Collega il Google Drive del team (solo amministratori): i documenti del CRM finiscono lì.
export async function GET(request: Request) {
  const origin = getAppOrigin(request);
  const back = sanitizeRedirect(new URL(request.url).searchParams.get('redirect') || '/crm');
  const user = await getCurrentUser();
  if (!user || user.status === 'inactive') {
    return NextResponse.redirect(`${origin}/login?redirect=${encodeURIComponent(back)}`);
  }
  const sep = back.includes('?') ? '&' : '?';
  if (user.role !== 'admin') return NextResponse.redirect(`${origin}${back}${sep}googleDrive=admin_only`);
  const config = getGoogleConfig();
  if (!config) return NextResponse.redirect(`${origin}${back}${sep}googleDrive=not_configured`);

  const oauthState = createOAuthState(back, { purpose: 'drive', userId: user.userId });
  const response = NextResponse.redirect(buildAuthorizationUrl(config, getRedirectUri(request), oauthState, { loginHint: user.email }));
  response.cookies.set(GOOGLE_STATE_COOKIE, JSON.stringify(oauthState), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth/google',
    maxAge: GOOGLE_STATE_MAX_AGE,
  });
  return response;
}
