import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';

const JWT_SECRET = new TextEncoder().encode(
  process.env.AUTH_SECRET || 'super-secret-ai-agency-key-change-in-prod-2026'
);

// Public API endpoints: auth flow, public chatbot/demo form, public showcase
// sites, and the token-protected ICS calendar feed.
const PUBLIC_API_PREFIXES = [
  '/api/auth/',
  '/api/chat',
  '/api/demo-requests',
  '/api/public/',
  '/api/activities/calendar/feed',
];

function isPublicApi(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some((p) =>
    p.endsWith('/') ? pathname.startsWith(p) : pathname === p || pathname.startsWith(p + '/')
  );
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get('ai_crm_session')?.value;

  let isValidUser = false;
  if (token) {
    try {
      await jwtVerify(token, JWT_SECRET);
      isValidUser = true;
    } catch {
      isValidUser = false;
    }
  }

  // Protect API routes by default (defense in depth: handlers also check the session).
  // Only the explicitly public endpoints below are reachable without a session.
  if (pathname.startsWith('/api/') && !isPublicApi(pathname) && !isValidUser) {
    return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
  }

  // Protect /crm routes
  if (pathname.startsWith('/crm')) {
    if (!isValidUser) {
      const loginUrl = new URL('/login', request.url);
      // Conserva anche i parametri (es. ?esito=ultima aperto dal telefono) per tornarci dopo l'accesso
      loginUrl.searchParams.set('redirect', pathname + request.nextUrl.search);
      return NextResponse.redirect(loginUrl);
    }
  }

  // If already logged in, redirect /login to /crm
  if (pathname === '/login' && isValidUser) {
    return NextResponse.redirect(new URL('/crm', request.url));
  }

  // Percorso e metodo per il controllo "accesso limitato" (requireAuth/requireApiUser).
  // Sempre sovrascritti qui: il browser non può falsificarli.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-crm-path', pathname);
  requestHeaders.set('x-crm-method', request.method);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ['/crm/:path*', '/login', '/api/:path*'],
};
