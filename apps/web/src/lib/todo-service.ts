/**
 * Elenco unico "Da fare": riunisce in un solo posto
 *  - i prossimi passi dei prospect (salvati come richiami con id "cb_next_…"),
 *  - gli altri richiami (dopo una chiamata, dal calendario),
 *  - i promemoria,
 *  - i compiti dei progetti con una scadenza, assegnati a me.
 * Solo lettura: completare o spostare usa le API già esistenti di ciascun tipo.
 */

import { db, crmCallbacks, crmReminders, leads, companies, tasks, taskAssignments, projects, users } from '@ai-crm/db';
import { and, eq, inArray, ne } from 'drizzle-orm';

export type TodoKind = 'next_step' | 'callback' | 'reminder' | 'task';
export type TodoPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface TodoItem {
  key: string;
  kind: TodoKind;
  id: string;
  title: string;
  /** Contatto, cliente o progetto a cui si riferisce. */
  who: string | null;
  /** Per i compiti collegati a una persona: il progetto a cui appartengono. */
  project?: string | null;
  href: string | null;
  phone: string | null;
  leadId: string | null;
  companyId: string | null;
  /** Giorno di scadenza (ora italiana), YYYY-MM-DD; null = senza data. */
  dueDate: string | null;
  /** Ora, se è stata scelta davvero (HH:mm). */
  dueTime: string | null;
  /** Valore originale della scadenza, per spostarla mantenendo l'ora. */
  dueRaw: string | null;
  priority: TodoPriority;
  ownerId: string | null;
  ownerName: string | null;
}

const ROME_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' });
const ROME_TIME = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hour12: false });

/**
 * Le scadenze sono salvate in due modi: con fuso (ISO "…Z", es. promemoria)
 * oppure come ora locale senza fuso ("2026-12-18T09:00", es. prossimi passi).
 */
export function splitDue(raw: string | null | undefined): { date: string | null; time: string | null } {
  if (!raw) return { date: null, time: null };
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { date: raw, time: null };
  if (/(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return { date: null, time: null };
    return { date: ROME_DAY.format(d), time: ROME_TIME.format(d) };
  }
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/);
  return m ? { date: m[1], time: m[2] || null } : { date: null, time: null };
}

const TASK_PRIORITY: Record<string, TodoPriority> = { bassa: 'low', media: 'medium', alta: 'high', urgente: 'urgent' };

export function listTodos(opts: { userId: string; team?: boolean }): { items: TodoItem[]; tasksWithoutDate: number } {
  const mine = !opts.team;
  const userNames = new Map(db.select({ id: users.id, name: users.name }).from(users).all().map((u) => [u.id, u.name]));
  const items: TodoItem[] = [];

  // Richiami e prossimi passi
  const cbRows = db
    .select({
      cb: crmCallbacks,
      leadName: leads.companyName,
      leadContact: leads.contactName,
      leadAction: leads.nextAction,
      leadPhone: leads.phone,
      companyName: companies.name,
      companyPhone: companies.phone,
    })
    .from(crmCallbacks)
    .leftJoin(leads, eq(crmCallbacks.leadId, leads.id))
    .leftJoin(companies, eq(crmCallbacks.companyId, companies.id))
    .where(
      and(
        inArray(crmCallbacks.status, ['pending', 'overdue']),
        mine ? eq(crmCallbacks.assignedUserId, opts.userId) : undefined
      )
    )
    .all();
  for (const r of cbRows) {
    const isNext = r.cb.id.startsWith('cb_next_');
    const due = splitDue(r.cb.scheduledAt);
    const who = r.leadName || r.companyName || null;
    // Il motivo dei richiami è spesso "Azienda: cosa fare": tolgo il nome ripetuto
    let title = isNext ? r.leadAction || 'Ricontattare' : r.cb.reason || 'Richiamare';
    if (!isNext && who && title.startsWith(`${who}: `)) title = title.slice(who.length + 2);
    items.push({
      key: `cb:${r.cb.id}`,
      kind: isNext ? 'next_step' : 'callback',
      id: r.cb.id,
      title,
      who: who && r.leadContact && r.leadContact !== who ? `${who} · ${r.leadContact}` : who,
      href: r.cb.leadId ? `/crm/leads/${r.cb.leadId}` : r.cb.companyId ? `/crm/companies/${r.cb.companyId}` : null,
      phone: r.leadPhone || r.companyPhone || null,
      leadId: r.cb.leadId,
      companyId: r.cb.companyId,
      dueDate: due.date,
      // I prossimi passi hanno un orario di comodo (9:00): non lo mostro
      dueTime: isNext ? null : due.time,
      dueRaw: r.cb.scheduledAt,
      priority: (r.cb.priority as TodoPriority) || 'medium',
      ownerId: r.cb.assignedUserId,
      ownerName: userNames.get(r.cb.assignedUserId) || null,
    });
  }

  // Promemoria
  const remRows = db
    .select({ rem: crmReminders, leadName: leads.companyName, leadPhone: leads.phone, companyName: companies.name, companyPhone: companies.phone })
    .from(crmReminders)
    .leftJoin(leads, eq(crmReminders.leadId, leads.id))
    .leftJoin(companies, eq(crmReminders.companyId, companies.id))
    .where(and(eq(crmReminders.isCompleted, false), mine ? eq(crmReminders.userId, opts.userId) : undefined))
    .all();
  for (const r of remRows) {
    const due = splitDue(r.rem.dueDateTime);
    items.push({
      key: `rm:${r.rem.id}`,
      kind: 'reminder',
      id: r.rem.id,
      title: r.rem.title,
      who: r.leadName || r.companyName || null,
      href: r.rem.leadId ? `/crm/leads/${r.rem.leadId}` : r.rem.companyId ? `/crm/companies/${r.rem.companyId}` : null,
      phone: r.leadPhone || r.companyPhone || null,
      leadId: r.rem.leadId,
      companyId: r.rem.companyId,
      dueDate: due.date,
      dueTime: due.time === '00:00' ? null : due.time,
      dueRaw: r.rem.dueDateTime,
      priority: (r.rem.priority as TodoPriority) || 'medium',
      ownerId: r.rem.userId,
      ownerName: userNames.get(r.rem.userId) || null,
    });
  }

  // Compiti dei progetti: assegnati a me (o creati da me e non assegnati a nessuno)
  const openTasks = db
    .select({ t: tasks, projectName: projects.title })
    .from(tasks)
    .leftJoin(projects, eq(tasks.projectId, projects.id))
    .where(ne(tasks.status, 'completato'))
    .all();
  // Persone collegate ai compiti
  const taskLeadIds = [...new Set(openTasks.map((r) => r.t.leadId).filter((x): x is string => !!x))];
  const taskCompanyIds = [...new Set(openTasks.map((r) => r.t.companyId).filter((x): x is string => !!x))];
  const taskLeads = new Map(
    (taskLeadIds.length ? db.select({ id: leads.id, name: leads.companyName, contact: leads.contactName, phone: leads.phone }).from(leads).where(inArray(leads.id, taskLeadIds)).all() : []).map((l) => [l.id, l])
  );
  const taskCompanies = new Map(
    (taskCompanyIds.length ? db.select({ id: companies.id, name: companies.name, phone: companies.phone }).from(companies).where(inArray(companies.id, taskCompanyIds)).all() : []).map((c) => [c.id, c])
  );
  const assignments = db.select({ taskId: taskAssignments.taskId, userId: taskAssignments.userId }).from(taskAssignments).all();
  const assignees = new Map<string, string[]>();
  for (const a of assignments) assignees.set(a.taskId, [...(assignees.get(a.taskId) || []), a.userId]);
  let tasksWithoutDate = 0;
  for (const r of openTasks) {
    const who = assignees.get(r.t.id) || [];
    const isMine = who.includes(opts.userId) || (who.length === 0 && r.t.createdBy === opts.userId);
    if (mine && !isMine) continue;
    if (!r.t.plannedEndDate) {
      tasksWithoutDate += 1;
      continue;
    }
    const due = splitDue(r.t.plannedEndDate);
    const ownerId = who[0] || r.t.createdBy || null;
    items.push({
      key: `task:${r.t.id}`,
      kind: 'task',
      id: r.t.id,
      title: r.t.title,
      ...(() => {
        const l = r.t.leadId ? taskLeads.get(r.t.leadId) : undefined;
        const c = !l && r.t.companyId ? taskCompanies.get(r.t.companyId) : undefined;
        if (l)
          return {
            who: l.contact && l.contact !== l.name ? `${l.name} · ${l.contact}` : l.name,
            href: `/crm/leads/${l.id}`,
            phone: l.phone || null,
            leadId: l.id,
            companyId: null,
            project: r.projectName || null,
          };
        if (c) return { who: c.name, href: `/crm/companies/${c.id}`, phone: c.phone || null, leadId: null, companyId: c.id, project: r.projectName || null };
        return { who: r.projectName || null, href: `/crm/projects/${r.t.projectId}`, phone: null, leadId: null, companyId: null, project: null };
      })(),
      dueDate: due.date,
      dueTime: null,
      dueRaw: r.t.plannedEndDate,
      priority: TASK_PRIORITY[r.t.priority || 'media'] || 'medium',
      ownerId,
      ownerName: ownerId ? userNames.get(ownerId) || null : null,
    });
  }

  const RANK: Record<TodoPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
  items.sort(
    (a, b) =>
      (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
      (a.dueTime || '99').localeCompare(b.dueTime || '99') ||
      RANK[a.priority] - RANK[b.priority] ||
      a.title.localeCompare(b.title, 'it')
  );
  return { items, tasksWithoutDate };
}
