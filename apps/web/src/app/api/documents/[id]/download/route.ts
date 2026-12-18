import { NextResponse } from 'next/server';
import { db, documents } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { requireAuth, canUserAccessDocument } from '@/lib/auth';
import { getStorageProvider } from '@/lib/storage';
import { downloadFile, driveIdOf, isDriveKey } from '@/lib/google-drive';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;

    const doc = db.select().from(documents).where(eq(documents.id, id)).get();
    if (!doc) {
      return NextResponse.json({ error: 'Documento non trovato' }, { status: 404 });
    }

    // Controllo di autorizzazione granulare sul documento / progetto / richiesta collegata
    if (!canUserAccessDocument(user, doc)) {
      return NextResponse.json(
        { error: 'Accesso negato: non sei autorizzato a scaricare questo documento' },
        { status: 403 }
      );
    }

    const fileResult = isDriveKey(doc.storageKey)
      ? await downloadFile(driveIdOf(doc.storageKey)).then((b) => (b ? { buffer: b } : null))
      : await getStorageProvider().download(doc.storageKey);

    if (!fileResult) {
      return NextResponse.json({ error: 'File fisico non presente sullo storage' }, { status: 404 });
    }

    // Set download headers
    const headers = new Headers();
    headers.set('Content-Type', doc.mimeType || 'application/octet-stream');
    headers.set('Content-Length', fileResult.buffer.length.toString());
    // ?inline=1 apre PDF e immagini direttamente nel browser (utile in videochiamata)
    const inlineSafe = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(doc.mimeType);
    const wantsInline = new URL(request.url).searchParams.get('inline') === '1' && inlineSafe;
    headers.set(
      'Content-Disposition',
      `${wantsInline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(doc.originalName)}`
    );
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate');

    return new Response(new Uint8Array(fileResult.buffer), {
      status: 200,
      headers,
    });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    }
    return NextResponse.json({ error: error?.message || 'Errore download documento' }, { status: 500 });
  }
}
