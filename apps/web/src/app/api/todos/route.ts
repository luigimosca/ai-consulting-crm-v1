import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { listTodos } from '@/lib/todo-service';

export const dynamic = 'force-dynamic';

/** Elenco unico "Da fare". ?team=1 (solo admin) mostra anche quelle dei colleghi. */
export async function GET(request: Request) {
  const user = await requireApiUser(['admin', 'operator']);
  if (user instanceof NextResponse) return user;
  const team = new URL(request.url).searchParams.get('team') === '1' && user.role === 'admin';
  try {
    const result = listTodos({ userId: user.userId, team });
    return NextResponse.json({ success: true, team, ...result });
  } catch (e) {
    console.error('[todos] errore', e);
    return NextResponse.json({ error: 'Impossibile caricare le cose da fare' }, { status: 500 });
  }
}
