// "Sign in with Google" (OpenID Connect, authorization code flow + PKCE).
// Google only proves who the user is: access is granted solely to emails that
// already exist as active users in the CRM. No account is ever auto-created.

import { createRemoteJWKSet, jwtVerify } from 'jose';
import crypto from 'crypto';

export const GOOGLE_STATE_COOKIE = 'ai_crm_google_oauth';
export const GOOGLE_STATE_MAX_AGE = 10 * 60; // seconds

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export function getGoogleConfig(): GoogleOAuthConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** Public origin of the app, used to build the OAuth redirect URI. */
export function getAppOrigin(request: Request): string {
  const configured = process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || url.protocol.replace(':', '');
  return `${proto}://${host}`;
}

export function getRedirectUri(request: Request): string {
  return `${getAppOrigin(request)}/api/auth/google/callback`;
}

/** Only same-site relative paths are accepted as post-login destinations. */
export function sanitizeRedirect(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/crm';
  return value;
}

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const GOOGLE_CONTACTS_SCOPE = 'https://www.googleapis.com/auth/contacts';

/**
 * 'login' signs the user into the CRM; 'calendar' links the Google Calendar of
 * the already signed-in user `userId` (offline access, refresh token).
 */
export type GoogleOAuthPurpose = 'login' | 'calendar' | 'contacts' | 'drive';

export const GOOGLE_DRIVE_SCOPES =
  'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';

export interface GoogleOAuthState {
  state: string;
  nonce: string;
  verifier: string;
  redirect: string;
  purpose?: GoogleOAuthPurpose;
  userId?: string;
}

export function createOAuthState(
  redirect: string,
  extra?: { purpose: GoogleOAuthPurpose; userId?: string }
): GoogleOAuthState {
  return {
    state: base64url(crypto.randomBytes(24)),
    nonce: base64url(crypto.randomBytes(24)),
    verifier: base64url(crypto.randomBytes(48)),
    redirect: sanitizeRedirect(redirect),
    purpose: extra?.purpose ?? 'login',
    ...(extra?.userId ? { userId: extra.userId } : {}),
  };
}

export function buildAuthorizationUrl(
  config: GoogleOAuthConfig,
  redirectUri: string,
  s: GoogleOAuthState,
  options?: { loginHint?: string }
): string {
  const challenge = base64url(crypto.createHash('sha256').update(s.verifier).digest());
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: s.state,
    nonce: s.nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  if (s.purpose === 'calendar') {
    // Offline access is required to keep syncing when the user is not on the page;
    // prompt=consent makes Google return a refresh token on every new link.
    params.set('scope', `openid email ${GOOGLE_CALENDAR_SCOPE}`);
    params.set('access_type', 'offline');
    params.set('include_granted_scopes', 'true');
    params.set('prompt', 'consent select_account');
  }
  if (s.purpose === 'drive') {
    params.set('scope', `openid email ${GOOGLE_DRIVE_SCOPES}`);
    params.set('access_type', 'offline');
    params.set('include_granted_scopes', 'true');
    params.set('prompt', 'consent select_account');
  }
  if (s.purpose === 'contacts') {
    params.set('scope', `openid email ${GOOGLE_CONTACTS_SCOPE}`);
    params.set('access_type', 'offline');
    params.set('include_granted_scopes', 'true');
    params.set('prompt', 'consent select_account');
  }
  if (options?.loginHint) params.set('login_hint', options.loginHint);
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export function parseOAuthState(raw: string | undefined): GoogleOAuthState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.state === 'string' &&
      typeof parsed?.nonce === 'string' &&
      typeof parsed?.verifier === 'string' &&
      typeof parsed?.redirect === 'string'
    ) {
      const purpose: GoogleOAuthPurpose =
        parsed.purpose === 'calendar'
          ? 'calendar'
          : parsed.purpose === 'contacts'
            ? 'contacts'
            : parsed.purpose === 'drive'
              ? 'drive'
              : 'login';
      return {
        state: parsed.state,
        nonce: parsed.nonce,
        verifier: parsed.verifier,
        redirect: sanitizeRedirect(parsed.redirect),
        purpose,
        ...(typeof parsed.userId === 'string' ? { userId: parsed.userId } : {}),
      };
    }
  } catch {
    // fall through
  }
  return null;
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export interface GoogleIdentity {
  email: string;
  name: string | null;
  picture: string | null;
}

export interface GoogleTokenSet {
  accessToken: string | null;
  refreshToken: string | null;
  expiresIn: number | null;
  scope: string | null;
}

/** Exchanges the authorization code and returns the verified Google identity. */
export async function exchangeCodeForIdentity(
  config: GoogleOAuthConfig,
  code: string,
  redirectUri: string,
  s: GoogleOAuthState
): Promise<GoogleIdentity> {
  return (await exchangeCode(config, code, redirectUri, s)).identity;
}

/** Exchanges the authorization code: verified identity plus the raw OAuth tokens. */
export async function exchangeCode(
  config: GoogleOAuthConfig,
  code: string,
  redirectUri: string,
  s: GoogleOAuthState
): Promise<{ identity: GoogleIdentity; tokens: GoogleTokenSet }> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: s.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`GOOGLE_TOKEN_EXCHANGE_FAILED_${res.status}`);
  const tokens = (await res.json()) as {
    id_token?: string;
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!tokens.id_token) throw new Error('GOOGLE_NO_ID_TOKEN');

  const { payload } = await jwtVerify(tokens.id_token, GOOGLE_JWKS, {
    issuer: GOOGLE_ISSUERS,
    audience: config.clientId,
  });

  if (typeof payload.nonce !== 'string' || !safeEqual(payload.nonce, s.nonce)) {
    throw new Error('GOOGLE_NONCE_MISMATCH');
  }
  if (payload.email_verified !== true || typeof payload.email !== 'string') {
    throw new Error('GOOGLE_EMAIL_NOT_VERIFIED');
  }

  return {
    identity: {
      email: payload.email.trim().toLowerCase(),
      name: typeof payload.name === 'string' ? payload.name : null,
      picture: typeof payload.picture === 'string' ? payload.picture : null,
    },
    tokens: {
      accessToken: tokens.access_token ?? null,
      refreshToken: tokens.refresh_token ?? null,
      expiresIn: typeof tokens.expires_in === 'number' ? tokens.expires_in : null,
      scope: tokens.scope ?? null,
    },
  };
}
