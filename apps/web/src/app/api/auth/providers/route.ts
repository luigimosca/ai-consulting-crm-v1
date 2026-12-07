import { NextResponse } from 'next/server';
import { getGoogleConfig } from '@/lib/google-oauth';

export const dynamic = 'force-dynamic';

// Tells the login page which sign-in methods are available.
export async function GET() {
  return NextResponse.json({ google: getGoogleConfig() !== null });
}
