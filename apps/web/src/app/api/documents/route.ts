import { NextResponse } from 'next/server';
import { db, documents, users, leads, companies } from '@ai-crm/db';
import { eq, desc, and } from 'drizzle-orm';
import { requireAuth, canUserAccessDocument } from '@/lib/auth';
import { getAccessScope } from '@/lib/access-scope';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const entityType = searchParams.get('entityType');
    const entityId = searchParams.get('entityId');
    const q = searchParams.get('q');

    let allDocs = db
      .select({
        id: documents.id,
        originalName: documents.originalName,
        fileName: documents.fileName,
        mimeType: documents.mimeType,
        sizeBytes: documents.sizeBytes,
        storageKey: documents.storageKey,
        storageProvider: documents.storageProvider,
        entityType: documents.entityType,
        entityId: documents.entityId,
        version: documents.version,
        visibility: documents.visibility,
        uploadedBy: documents.uploadedBy,
        notes: documents.notes,
        isArchived: documents.isArchived,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
        uploaderName: users.name,
      })
      .from(documents)
      .leftJoin(users, eq(documents.uploadedBy, users.id))
      .where(eq(documents.isArchived, false))
      .orderBy(desc(documents.createdAt))
      .all();

    // Scheda cliente: mostra anche i file caricati quando era ancora prospect
    // (stesso nome azienda), così la presentazione non si perde dopo la conversione.
    if (entityType === 'company' && entityId && searchParams.get('withLeadDocs') === '1') {
      const company = db.select({ name: companies.name }).from(companies).where(eq(companies.id, entityId)).get();
      const norm = (s: string | null | undefined) => (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const leadIds = new Set(
        company
          ? db
              .select({ id: leads.id, name: leads.companyName })
              .from(leads)
              .all()
              .filter((l) => norm(l.name) === norm(company.name))
              .map((l) => l.id)
          : []
      );
      return NextResponse.json({
        success: true,
        documents: allDocs
          .filter((d) => (d.entityType === 'company' && d.entityId === entityId) || (d.entityType === 'lead' && leadIds.has(d.entityId)))
          .map((d) => ({ ...d, fromProspect: d.entityType === 'lead' })),
      });
    }

    // Accesso limitato: solo i file delle schede e dei progetti assegnati
    if (getAccessScope(user)) {
      allDocs = allDocs.filter((d) => canUserAccessDocument(user, d));
    }

    if (entityType) {
      allDocs = allDocs.filter((d) => d.entityType === entityType);
    }

    if (entityId) {
      allDocs = allDocs.filter((d) => d.entityId === entityId);
    }

    if (q) {
      const term = q.toLowerCase();
      allDocs = allDocs.filter(
        (d) =>
          d.originalName.toLowerCase().includes(term) ||
          (d.notes && d.notes.toLowerCase().includes(term))
      );
    }

    return NextResponse.json({ success: true, documents: allDocs });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    }
    return NextResponse.json({ error: error?.message || 'Errore recupero documenti' }, { status: 500 });
  }
}
