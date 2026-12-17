/**
 * Persone coinvolte in un progetto (avvocato, commercialista, consulenti, associazione…)
 * e storico delle attività del progetto: chiamate, riunioni, richiamate e task.
 *
 * Logica: ogni attività resta sulla scheda della persona; se riguarda un progetto porta
 * anche il suo projectId, e così compare pure nello storico del progetto.
 */

import crypto from 'crypto';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import {
  db,
  projects,
  projectContacts,
  leads,
  companies,
  crmCalls,
  crmAppointments,
  crmCallbacks,
  crmReminders,
  users,
} from '@ai-crm/db';

export type ProjectPerson = {
  id: string;
  /** Il riferimento principale scritto nel progetto stesso: non si toglie da qui */
  main: boolean;
  leadId: string | null;
  companyId: string | null;
  role: string | null;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  href: string;
};

function describeLead(id: string) {
  const l = db
    .select({ id: leads.id, companyName: leads.companyName, contactName: leads.contactName, phone: leads.phone, email: leads.email })
    .from(leads)
    .where(eq(leads.id, id))
    .get();
  if (!l) return null;
  const contact = l.contactName?.trim();
  return {
    name: contact || l.companyName,
    company: contact && l.companyName !== contact ? l.companyName : null,
    phone: l.phone,
    email: l.email,
    href: `/crm/leads/${l.id}`,
  };
}

function describeCompany(id: string) {
  const c = db
    .select({ id: companies.id, name: companies.name, phone: companies.phone, email: companies.email })
    .from(companies)
    .where(eq(companies.id, id))
    .get();
  if (!c) return null;
  return { name: c.name, company: null, phone: c.phone, email: c.email, href: `/crm/companies/${c.id}` };
}

export function listProjectPeople(projectId: string): ProjectPerson[] {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) return [];
  const out: ProjectPerson[] = [];
  const seen = new Set<string>();
  const push = (p: Omit<ProjectPerson, 'name' | 'company' | 'phone' | 'email' | 'href'>) => {
    const key = p.leadId ? `l:${p.leadId}` : `c:${p.companyId}`;
    if (seen.has(key)) return;
    const d = p.leadId ? describeLead(p.leadId) : p.companyId ? describeCompany(p.companyId) : null;
    if (!d) return;
    seen.add(key);
    out.push({ ...p, ...d });
  };
  if (project.leadId) push({ id: 'main-lead', main: true, leadId: project.leadId, companyId: null, role: 'Riferimento principale' });
  if (project.companyId) push({ id: 'main-company', main: true, leadId: null, companyId: project.companyId, role: 'Cliente' });
  const rows = db.select().from(projectContacts).where(eq(projectContacts.projectId, projectId)).orderBy(projectContacts.createdAt).all();
  for (const r of rows) push({ id: r.id, main: false, leadId: r.leadId, companyId: r.companyId, role: r.role });
  return out;
}

export function addProjectPerson(
  projectId: string,
  input: { leadId?: string | null; companyId?: string | null; role?: string | null },
  userId: string
): { ok: true; id: string } | { ok: false; error: string; status: number } {
  const leadId = input.leadId || null;
  const companyId = leadId ? null : input.companyId || null;
  if (!leadId && !companyId) return { ok: false, error: 'Scegli una persona o un’azienda', status: 400 };
  if (leadId && !db.select({ id: leads.id }).from(leads).where(eq(leads.id, leadId)).get())
    return { ok: false, error: 'Persona non trovata', status: 404 };
  if (companyId && !db.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId)).get())
    return { ok: false, error: 'Azienda non trovata', status: 404 };
  const role = (input.role || '').trim().slice(0, 80) || null;
  const existing = db
    .select()
    .from(projectContacts)
    .where(
      and(
        eq(projectContacts.projectId, projectId),
        leadId ? eq(projectContacts.leadId, leadId) : eq(projectContacts.companyId, companyId!)
      )
    )
    .get();
  if (existing) {
    if (role && role !== existing.role) db.update(projectContacts).set({ role }).where(eq(projectContacts.id, existing.id)).run();
    return { ok: true, id: existing.id };
  }
  const id = `pc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  db.insert(projectContacts)
    .values({ id, projectId, leadId, companyId, role, addedBy: userId, createdAt: new Date().toISOString() })
    .run();
  return { ok: true, id };
}

export function updateProjectPersonRole(projectId: string, id: string, role: string | null): boolean {
  const r = db
    .update(projectContacts)
    .set({ role: (role || '').trim().slice(0, 80) || null })
    .where(and(eq(projectContacts.id, id), eq(projectContacts.projectId, projectId)))
    .run();
  return r.changes > 0;
}

export function removeProjectPerson(projectId: string, id: string): boolean {
  const r = db.delete(projectContacts).where(and(eq(projectContacts.id, id), eq(projectContacts.projectId, projectId))).run();
  return r.changes > 0;
}

/** Progetti aperti in cui compare questa persona o azienda (per "Riguarda:" nelle finestre dell'esito). */
export function openProjectsFor(target: { leadId?: string | null; companyId?: string | null }): Array<{ id: string; title: string; role: string | null }> {
  const { leadId, companyId } = target;
  if (!leadId && !companyId) return [];
  const open = (s: string) => s !== 'completato' && s !== 'annullato';
  const found = new Map<string, { id: string; title: string; role: string | null }>();
  const direct = db
    .select({ id: projects.id, title: projects.title, status: projects.status })
    .from(projects)
    .where(leadId ? eq(projects.leadId, leadId) : eq(projects.companyId, companyId!))
    .all();
  for (const p of direct) if (open(p.status)) found.set(p.id, { id: p.id, title: p.title, role: null });
  const viaContacts = db
    .select({ id: projects.id, title: projects.title, status: projects.status, role: projectContacts.role })
    .from(projectContacts)
    .innerJoin(projects, eq(projects.id, projectContacts.projectId))
    .where(leadId ? eq(projectContacts.leadId, leadId) : eq(projectContacts.companyId, companyId!))
    .all();
  for (const p of viaContacts) if (open(p.status) && !found.has(p.id)) found.set(p.id, { id: p.id, title: p.title, role: p.role });
  return [...found.values()];
}

export type HistoryItem = {
  kind: 'call' | 'meeting' | 'callback' | 'task';
  id: string;
  at: string;
  title: string;
  detail: string | null;
  status: string | null;
  who: string | null;
  whoHref: string | null;
  byName: string | null;
  inProject: boolean;
  direction?: string | null;
  outcome?: string | null;
};

/**
 * Storico del progetto. mode "progetto": solo ciò che è stato segnato su questo progetto;
 * "tutto": anche le altre attività delle persone coinvolte (utile per non perdere nulla).
 */
export function projectHistory(projectId: string, mode: 'progetto' | 'tutto' = 'progetto'): HistoryItem[] {
  const people = listProjectPeople(projectId);
  const leadIds = people.map((p) => p.leadId).filter(Boolean) as string[];
  const companyIds = people.map((p) => p.companyId).filter(Boolean) as string[];
  const nameOf = new Map<string, { name: string; href: string }>();
  for (const p of people) nameOf.set(p.leadId ? `l:${p.leadId}` : `c:${p.companyId}`, { name: p.name, href: p.href });
  const userNames = new Map(db.select({ id: users.id, name: users.name }).from(users).all().map((u) => [u.id, u.name]));

  const who = (leadId: string | null, companyId: string | null) => {
    const k = leadId ? `l:${leadId}` : companyId ? `c:${companyId}` : '';
    if (nameOf.has(k)) return nameOf.get(k)!;
    const d = leadId ? describeLead(leadId) : companyId ? describeCompany(companyId) : null;
    return d ? { name: d.name, href: d.href } : null;
  };

  // Condizione: segnato sul progetto, oppure (in "tutto") di una persona coinvolta
  const cond = (col: { projectId: any; leadId: any; companyId: any }) => {
    const parts = [eq(col.projectId, projectId)];
    if (mode === 'tutto') {
      if (leadIds.length) parts.push(inArray(col.leadId, leadIds));
      if (companyIds.length) parts.push(and(inArray(col.companyId, companyIds), isNull(col.leadId))!);
    }
    return parts.length === 1 ? parts[0] : or(...parts)!;
  };

  const items: HistoryItem[] = [];
  for (const c of db.select().from(crmCalls).where(cond(crmCalls)).orderBy(desc(crmCalls.calledAt)).limit(300).all()) {
    const w = who(c.leadId, c.companyId);
    items.push({
      kind: 'call',
      id: c.id,
      at: c.calledAt,
      title: c.direction === 'inbound' ? 'Chiamata ricevuta' : 'Chiamata fatta',
      detail: c.notes,
      status: null,
      who: w?.name || c.phoneNumber,
      whoHref: w?.href || null,
      byName: userNames.get(c.callerUserId) || null,
      inProject: c.projectId === projectId,
      direction: c.direction,
      outcome: c.callOutcome,
    });
  }
  for (const a of db.select().from(crmAppointments).where(cond(crmAppointments)).orderBy(desc(crmAppointments.scheduledStartTime)).limit(200).all()) {
    const w = who(a.leadId, a.companyId);
    items.push({
      kind: 'meeting',
      id: a.id,
      at: a.scheduledStartTime,
      title: a.title,
      detail: a.outcomeNotes,
      status: a.status,
      who: w?.name || null,
      whoHref: w?.href || null,
      byName: userNames.get(a.organizerUserId) || null,
      inProject: a.projectId === projectId,
    });
  }
  for (const cb of db.select().from(crmCallbacks).where(cond(crmCallbacks)).orderBy(desc(crmCallbacks.scheduledAt)).limit(200).all()) {
    const w = who(cb.leadId, cb.companyId);
    items.push({
      kind: 'callback',
      id: cb.id,
      at: cb.scheduledAt,
      title: cb.reason,
      detail: cb.completedNotes,
      status: cb.status,
      who: w?.name || null,
      whoHref: w?.href || null,
      byName: userNames.get(cb.assignedUserId) || null,
      inProject: cb.projectId === projectId,
    });
  }
  for (const r of db.select().from(crmReminders).where(cond(crmReminders)).orderBy(desc(crmReminders.createdAt)).limit(200).all()) {
    const w = who(r.leadId, r.companyId);
    items.push({
      kind: 'task',
      id: r.id,
      at: r.dueDateTime || r.createdAt,
      title: r.title,
      detail: r.description,
      status: r.isCompleted ? 'completed' : 'pending',
      who: w?.name || null,
      whoHref: w?.href || null,
      byName: userNames.get(r.userId) || null,
      inProject: r.projectId === projectId,
    });
  }
  return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** projectId arrivato da una richiesta: valido solo se il progetto esiste e l'utente lo vede. */
export function safeProjectId(raw: unknown, canSee: (projectId: string) => boolean): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  if (!db.select({ id: projects.id }).from(projects).where(eq(projects.id, raw)).get()) return null;
  return canSee(raw) ? raw : null;
}
