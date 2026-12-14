import { db, leads, crmCallbacks, users } from '@ai-crm/db';
import { eq } from 'drizzle-orm';

/** Id fisso del richiamo che rappresenta il "prossimo passo" di un lead. */
export const leadNextStepCallbackId = (leadId: string) => `cb_next_${leadId}`;

const CLOSED_STATUSES = ['convertito', 'perso'];

/**
 * Tiene allineato il richiamo in calendario con il prossimo passo del lead:
 * con una data crea o aggiorna il richiamo, senza data (o a trattativa chiusa) lo toglie.
 */
export function syncLeadNextStepCallback(leadId: string, fallbackUserId: string) {
  const lead = db.select().from(leads).where(eq(leads.id, leadId)).get();
  if (!lead) return;
  const cbId = leadNextStepCallbackId(leadId);
  const existing = db.select().from(crmCallbacks).where(eq(crmCallbacks.id, cbId)).get();
  const now = new Date().toISOString();

  const active = !!lead.nextActionDate && !CLOSED_STATUSES.includes(lead.status);
  if (!active) {
    // Il richiamo aperto non serve più: lo togliamo dal calendario (quelli completati restano come storico)
    if (existing && existing.status !== 'completed') {
      db.delete(crmCallbacks).where(eq(crmCallbacks.id, cbId)).run();
    }
    return;
  }

  const ownerExists = lead.ownerId
    ? !!db.select({ id: users.id }).from(users).where(eq(users.id, lead.ownerId)).get()
    : false;
  const assignedUserId = ownerExists ? lead.ownerId! : fallbackUserId;
  const values = {
    leadId,
    assignedUserId,
    scheduledAt: `${lead.nextActionDate}T09:00`,
    status: 'pending' as const,
    reason: `${lead.companyName}: ${lead.nextAction || 'ricontattare'}`,
    completedAt: null,
    completedNotes: null,
    updatedAt: now,
  };
  if (existing && existing.status === 'completed') {
    // Il passo precedente è stato fatto: lo conserviamo come storico con un altro id
    db.update(crmCallbacks)
      .set({ id: `cb_done_${leadId}_${Date.now()}` })
      .where(eq(crmCallbacks.id, cbId))
      .run();
    db.insert(crmCallbacks).values({ id: cbId, priority: 'medium', createdAt: now, ...values }).run();
  } else if (existing) {
    db.update(crmCallbacks).set(values).where(eq(crmCallbacks.id, cbId)).run();
  } else {
    db.insert(crmCallbacks).values({ id: cbId, priority: 'medium', createdAt: now, ...values }).run();
  }
}

/** Quando il richiamo viene segnato come fatto dal calendario, il prossimo passo del lead si svuota. */
export function onLeadNextStepCallbackCompleted(callbackId: string) {
  if (!callbackId.startsWith('cb_next_')) return;
  const leadId = callbackId.slice('cb_next_'.length);
  const now = new Date().toISOString();
  db.update(leads)
    .set({ nextAction: null, nextActionDate: null, lastContactAt: now, updatedAt: now })
    .where(eq(leads.id, leadId))
    .run();
}
