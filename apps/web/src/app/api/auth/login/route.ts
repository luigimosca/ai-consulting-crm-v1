import { NextResponse } from 'next/server';
import { db, users } from '@ai-crm/db';
import { eq, ne } from 'drizzle-orm';
import { verifyPassword, createSessionToken, COOKIE_NAME, hashPassword } from '@/lib/auth';
import { cookies } from 'next/headers';
import { timingSafeEqual } from 'crypto';

const MIN_BOOTSTRAP_PASSWORD_LENGTH = 12;

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Creates the first admin account from environment variables.
 * Works only while no real (password-enabled) user exists, so it can never be
 * used to take over an already-configured installation.
 */
async function bootstrapInitialAdmin(email: string, password: string) {
  const envEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const envPassword = process.env.INITIAL_ADMIN_PASSWORD;
  if (!envEmail || !envPassword) return undefined;
  if (envPassword.length < MIN_BOOTSTRAP_PASSWORD_LENGTH) {
    console.error(
      `INITIAL_ADMIN_PASSWORD ignorata: deve avere almeno ${MIN_BOOTSTRAP_PASSWORD_LENGTH} caratteri.`
    );
    return undefined;
  }
  if (!safeEqual(email, envEmail) || !safeEqual(password, envPassword)) return undefined;

  // System placeholder users (passwordHash 'system_fallback') cannot log in and don't count.
  const realUser = db
    .select({ id: users.id })
    .from(users)
    .where(ne(users.passwordHash, 'system_fallback'))
    .limit(1)
    .get();
  if (realUser) return undefined;

  const now = new Date().toISOString();
  const newAdmin = {
    id: `usr_admin_${Date.now().toString(36)}`,
    name: 'Amministratore',
    email: envEmail,
    passwordHash: await hashPassword(envPassword),
    role: 'admin' as const,
    status: 'active' as const,
    avatar: null,
    invitedBy: null,
    activatedAt: now,
    calendarSyncToken: null,
    phoneSyncTokenHash: null,
    phoneSyncLastAt: null,
    phoneSyncLastInfo: null,
    limitedAccess: false,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(users).values(newAdmin).run();
  console.log(`Admin iniziale creato: ${envEmail}`);
  return newAdmin;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password } = body;

    if (!email || !password) {
      return NextResponse.json({ error: 'Email e password richieste' }, { status: 400 });
    }

    const cleanEmail = email.trim().toLowerCase();

    // Query user in DB
    let user = db.select().from(users).where(eq(users.email, cleanEmail)).get();

    // First-run bootstrap: only when no user can log in yet, and only with the
    // credentials configured in INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_PASSWORD.
    if (!user) {
      user = await bootstrapInitialAdmin(cleanEmail, password);
    }

    if (!user) {
      return NextResponse.json({ error: 'Credenziali non valide' }, { status: 401 });
    }

    // Check if account is inactive
    if (user.status === 'inactive') {
      return NextResponse.json(
        { error: 'Account disattivato. Contatta l\'amministratore del sistema.' },
        { status: 401 }
      );
    }

    const isMatch = await verifyPassword(password, user.passwordHash);
    if (!isMatch) {
      return NextResponse.json({ error: 'Credenziali non valide' }, { status: 401 });
    }

    // Generate JWT token
    const token = await createSessionToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
    });

    // Set cookie
    const cookieStore = await cookies();
    cookieStore.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    return NextResponse.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error: any) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Errore interno durante il login' }, { status: 500 });
  }
}
