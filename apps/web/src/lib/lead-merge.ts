/**
 * Unione di due schede prospect doppie: tutto quello che è collegato alla scheda da togliere
 * (chiamate, richiami, promemoria, preventivi, documenti, analisi…) passa a quella da tenere,
 * i dati che mancano a quella da tenere vengono completati, poi il doppione viene cancellato.
 */

import { db, sqlite, leads } from '@ai-crm/db';
import { eq } from 'drizzle-orm';
import { syncLeadNextStepCallback } from '@/lib/lead-next-step';
import { scheduleGoogleContactSync } from '@/lib/google-contacts';

const STATUS_RANK: Record<string, number> = { nuovo: 0, arricchito: 1, in_contatto: 2, qualificato: 3, proposta: 4, convertito: 5 };

/** Colonne che puntano a un prospect, in qualsiasi tabella (lette dal database, così non se ne perde nessuna). */
function leadColumns(): Array<{ table: string; column: string }> {
  const tables = sqlite.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%'").all() as Array<{ name: string }>;
  const out: Array<{ table: string; column: string }> = [];
  for (const { name } of tables) {
    if (name === 'leads') continue;
    const cols = sqlite.prepare(`pragma table_info("${name.replace(/"/g, '""')}")`).all() as Array<{ name: string }>;
    for (const c of cols) if (['lead_id', 'linked_lead_id'].includes(c.name)) out.push({ table: name, column: c.name });
  }
  return out;
}

function hasTable(name: string): boolean {
  return !!sqlite.prepare("select 1 from sqlite_master where type='table' and name=?").get(name);
}

export class MergeError extends Error {}

export function mergeLeads(keepId: string, removeId: string, userId: string): { keepId: string; moved: number } {
  if (keepId === removeId) throw new MergeError('Le due schede sono la stessa');
  const keep = db.select().from(leads).where(eq(leads.id, keepId)).get();
  const remove = db.select().from(leads).where(eq(leads.id, removeId)).get();
  if (!keep || !remove) throw new MergeError('Una delle due schede non esiste più');

  let moved = 0;
  const run = sqlite.transaction(() => {
    // 1. Il prossimo passo del doppione: lo eredita la scheda tenuta solo se non ne ha uno
    sqlite.prepare('delete from crm_callbacks where id = ?').run(`cb_next_${removeId}`);

    // 2. Tutto ciò che punta al doppione passa alla scheda tenuta
    for (const { table, column } of leadColumns()) {
      const r = sqlite.prepare(`update "${table}" set "${column}" = ? where "${column}" = ?`).run(keepId, removeId);
      moved += r.changes;
    }
    sqlite.prepare('update leads set referred_by_lead_id = ? where referred_by_lead_id = ?').run(keepId, removeId);
    // Un prospect non può essere segnalato da se stesso
    sqlite.prepare('update leads set referred_by_lead_id = null where id = ? and referred_by_lead_id = ?').run(keepId, keepId);

    // Tabelle "tipo + id": documenti e storico vanno spostati, i collegamenti unici solo se mancano
    if (hasTable('documents')) moved += sqlite.prepare("update documents set entity_id = ? where entity_type = 'lead' and entity_id = ?").run(keepId, removeId).changes;
    if (hasTable('activity_log')) sqlite.prepare("update activity_log set entity_id = ? where entity_type = 'lead' and entity_id = ?").run(keepId, removeId);
    for (const table of ['google_contact_links', 'entity_collaborators']) {
      if (!hasTable(table)) continue;
      sqlite.prepare(`update or ignore "${table}" set entity_id = ? where entity_type = 'lead' and entity_id = ?`).run(keepId, removeId);
      sqlite.prepare(`delete from "${table}" where entity_type = 'lead' and entity_id = ?`).run(removeId);
    }

    // 3. Dati mancanti presi dal doppione
    const fill: Record<string, unknown> = {};
    const fields = ['contactName', 'contactRole', 'phone', 'email', 'address', 'city', 'website', 'estimatedValue'] as const;
    for (const f of fields) if ((keep as any)[f] == null || (keep as any)[f] === '') if ((remove as any)[f] != null && (remove as any)[f] !== '') fill[f] = (remove as any)[f];
    if (!keep.nextActionDate && remove.nextActionDate) {
      fill.nextAction = remove.nextAction;
      fill.nextActionDate = remove.nextActionDate;
    }
    if (remove.notes && remove.notes.trim() && !(keep.notes || '').includes(remove.notes.trim())) {
      fill.notes = [keep.notes, remove.notes.trim()].filter(Boolean).join('\n\n');
    }
    if ((remove.score || 0) > (keep.score || 0)) fill.score = remove.score;
    if (remove.lastContactAt && (!keep.lastContactAt || remove.lastContactAt > keep.lastContactAt)) fill.lastContactAt = remove.lastContactAt;
    if (keep.status !== 'perso' && remove.status !== 'perso' && (STATUS_RANK[remove.status] ?? 0) > (STATUS_RANK[keep.status] ?? 0)) {
      fill.status = remove.status;
    }
    db.update(leads).set({ ...fill, updatedAt: new Date().toISOString() }).where(eq(leads.id, keepId)).run();

    // 4. Il doppione, ormai vuoto, si cancella
    db.delete(leads).where(eq(leads.id, removeId)).run();
  });
  run();

  syncLeadNextStepCallback(keepId, userId);
  scheduleGoogleContactSync('lead', keepId);
  return { keepId, moved };
}
