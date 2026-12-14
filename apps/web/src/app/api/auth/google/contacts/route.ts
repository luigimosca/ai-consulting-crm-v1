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

// Avvia il collegamento della rubrica Google dell'utente collegato al CRM.
// Usa lo stesso client OAuth e la stessa pagina di ritorno di "Accedi con Google".
export async function GET(request: Request) {
  const origin = getAppOrigin(request);
  const back = sanitizeRedirect(new URL(request.url).searchParams.get('redirect') || '/crm/leads');

  const user = await getCurrentUser();
  if (!user || user.status === 'inactive') {
    return NextResponse.redirect(`${origin}/login?redirect=${encodeURIComponent(back)}`);
  }

  // Accesso limitato: la sincronizzazione della rubrica è riservata al team interno
  if (user.limitedAccess) {
    return NextResponse.redirect(`${origin}/crm/contacts`);
  }

  const config = getGoogleConfig();
  if (!config) {
    return NextResponse.redirect(`${origin}${back}${back.includes('?') ? '&' : '?'}googleContacts=not_configured`);
  }

  const oauthState = createOAuthState(back, { purpose: 'contacts', userId: user.userId });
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
