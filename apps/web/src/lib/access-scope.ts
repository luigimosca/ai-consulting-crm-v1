import {
  db,
  users,
  leads,
  companies,
  projects,
  projectMembers,
  entityCollaborators,
  crmAppointments,
  crmCalls,
  crmCallbacks,
  crmReminders,
} from '@ai-crm/db';
import { and, eq } from 'drizzle-orm';

/**
 * "Accesso limitato": un utente con users.limited_access = 1 vede solo
 * - i progetti di cui è membro (o responsabile),
 * - i prospect/partner che segue ("Lo segue") o a cui è stato aggiunto,
 * - i clienti a cui è stato aggiunto o collegati ai suoi progetti/prospect,
 * e mai importi (preventivi, commesse, valore della trattativa).
 *
 * Il blocco è di tipo "nega tutto tranne": ogni API non elencata in LIMITED_API_RULES
 * risponde 403 per questi utenti (controllo in requireAuth/requireApiUser).
 */

export interface AccessScope {
  userId: string;
  leadIds: Set<string>;
  companyIds: Set<string>;
  projectIds: Set<string>;
}

type Who = { userId: string; role?: string; limitedAccess?: boolean };

export function isLimitedUser(user: Who | null | undefined): boolean {
  if (!user || user.role === 'admin') return false;
  if (typeof user.limitedAccess === 'boolean') return user.limitedAccess;
  const row = db.select({ limitedAccess: users.limitedAccess, role: users.role }).from(users).where(eq(users.id, user.userId)).get();
  return !!row && row.role !== 'admin' && !!row.limitedAccess;
}

const norm = (s: string | null | undefined) => (s || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** null = nessun limite (admin o utente normale). */
export function getAccessScope(user: Who | null | undefined): AccessScope | null {
  if (!user || !isLimitedUser(user)) return null;
  const userId = user.userId;

  const projectIds = new Set<string>();
  for (const m of db
    .select({ projectId: projectMembers.projectId, status: projectMembers.status })
    .from(projectMembers)
    .where(eq(projectMembers.userId, userId))
    .all()) {
    if (m.status === 'active') projectIds.add(m.projectId);
  }
  for (const p of db.select({ id: projects.id }).from(projects).where(eq(projects.managerId, userId)).all()) projectIds.add(p.id);

  const leadIds = new Set<string>();
  const companyIds = new Set<string>();
  for (const l of db.select({ id: leads.id }).from(leads).where(eq(leads.ownerId, userId)).all()) leadIds.add(l.id);
  for (const c of db.select().from(entityCollaborators).where(eq(entityCollaborators.userId, userId)).all()) {
    (c.entityType === 'lead' ? leadIds : companyIds).add(c.entityId);
  }
  for (const p of db.select({ id: projects.id, leadId: projects.leadId, companyId: projects.companyId }).from(projects).all()) {
    if (!projectIds.has(p.id)) continue;
    if (p.leadId) leadIds.add(p.leadId);
    if (p.companyId) companyIds.add(p.companyId);
  }

  // Un prospect diventato cliente: la scheda cliente con lo stesso nome resta visibile
  if (leadIds.size) {
    const names = new Set(
      db.select({ id: leads.id, name: leads.companyName }).from(leads).all().filter((l) => leadIds.has(l.id)).map((l) => norm(l.name))
    );
    for (const c of db.select({ id: companies.id, name: companies.name }).from(companies).all()) {
      if (names.has(norm(c.name))) companyIds.add(c.id);
    }
  }

  return { userId, leadIds, companyIds, projectIds };
}

export function scopeAllows(scope: AccessScope | null, type: 'lead' | 'company' | 'project', id: string | null | undefined): boolean {
  if (!scope) return true;
  if (!id) return false;
  if (type === 'lead') return scope.leadIds.has(id);
  if (type === 'company') return scope.companyIds.has(id);
  return scope.projectIds.has(id);
}

/** Campi con importi da non mostrare a chi ha accesso limitato. */
const MONEY_KEYS = [
  'estimatedValue',
  'referralsValue',
  'referralsWon',
  'totalRevenue',
  'revenue',
  'totalValue',
  'quotesTotal',
  'ordersTotal',
  'quotes',
  'orders',
  'quotesCount',
  'ordersCount',
  'openQuotesValue',
  'wonValue',
  'budgetAmount',
  'hourlyRate',
] as const;

export function stripMoney<T extends Record<string, any>>(obj: T): T {
  if (!obj || typeof obj !== 'object') return obj;
  const out: Record<string, any> = { ...obj };
  for (const k of MONEY_KEYS) if (k in out) out[k] = Array.isArray(out[k]) ? [] : null;
  if (Array.isArray(out.referrals)) out.referrals = out.referrals.map((r: any) => ({ ...r, estimatedValue: null }));
  return out as T;
}

/** Scheda prospect vista da chi ha accesso limitato: niente importi né schede di altri. */
export function limitLead<T extends Record<string, any>>(lead: T, scope: AccessScope | null): T {
  if (!scope || !lead) return lead;
  const out: Record<string, any> = stripMoney(lead);
  if (out.referrer && !scope.leadIds.has(out.referrer.id)) out.referrer = null;
  if ('referredByName' in out && out.referredByLeadId && !scope.leadIds.has(out.referredByLeadId)) {
    out.referredByName = null;
    out.referredByContact = null;
  }
  if (Array.isArray(out.referrals)) out.referrals = out.referrals.filter((r: any) => scope.leadIds.has(r.id));
  if ('referralsCount' in out) out.referralsCount = Array.isArray(out.referrals) ? out.referrals.length : 0;
  return out as T;
}

/**
 * Attività (appuntamento, chiamata, richiamo, promemoria) visibile con accesso limitato:
 * se legata a una scheda/progetto deve essere tra quelli assegnati, altrimenti deve essere sua.
 */
export function activityVisible(scope: AccessScope | null, a: Record<string, any> | null | undefined): boolean {
  if (!scope) return true;
  if (!a) return false;
  const linked = a.leadId || a.companyId || a.projectId || a.orderId;
  if (linked) {
    if (a.orderId && !a.leadId && !a.companyId && !a.projectId) return false;
    return (
      (!!a.leadId && scope.leadIds.has(a.leadId)) ||
      (!!a.companyId && scope.companyIds.has(a.companyId)) ||
      (!!a.projectId && scope.projectIds.has(a.projectId))
    );
  }
  return [a.organizerUserId, a.callerUserId, a.assignedUserId, a.userId, a.createdBy].includes(scope.userId);
}

/** Crea un'attività: le schede indicate devono essere tra quelle assegnate. */
export function activityTargetAllowed(scope: AccessScope | null, body: Record<string, any> | null | undefined): boolean {
  if (!scope || !body) return true;
  if (body.orderId) return false;
  if (body.leadId && !scope.leadIds.has(body.leadId)) return false;
  if (body.companyId && !scope.companyIds.has(body.companyId)) return false;
  if (body.projectId && !scope.projectIds.has(body.projectId)) return false;
  return true;
}

function activityRowAllowed(scope: AccessScope, kind: string, id: string): boolean {
  const table =
    kind === 'appointments' ? crmAppointments : kind === 'calls' ? crmCalls : kind === 'callbacks' ? crmCallbacks : crmReminders;
  const row = db.select().from(table as any).where(eq((table as any).id, id)).get() as Record<string, any> | undefined;
  return activityVisible(scope, row);
}

/** Campi della scheda prospect che chi ha accesso limitato non può cambiare. */
export const LIMITED_LEAD_READONLY_FIELDS = ['estimatedValue', 'ownerId', 'leadType', 'referredByLeadId', 'score'];

// ---------------------------------------------------------------------------
// API consentite a chi ha accesso limitato. Il secondo elemento indica, se presente,
// quale parte del percorso è l'id di una scheda da verificare.
// ---------------------------------------------------------------------------
type Rule = { methods: string[]; re: RegExp; check?: 'lead' | 'company' | 'project' | 'activity' };

const RULES: Rule[] = [
  { methods: ['GET'], re: /^\/api\/leads$/ },
  { methods: ['GET', 'PATCH'], re: /^\/api\/leads\/([^/]+)$/, check: 'lead' },
  { methods: ['GET'], re: /^\/api\/leads\/([^/]+)\/(decision-makers|reviews)$/, check: 'lead' },
  { methods: ['GET'], re: /^\/api\/enrichment\/([^/]+)$/, check: 'lead' },
  { methods: ['GET'], re: /^\/api\/companies$/ },
  { methods: ['GET'], re: /^\/api\/companies\/([^/]+)$/, check: 'company' },
  { methods: ['GET'], re: /^\/api\/leads\/([^/]+)\/timeline$/, check: 'lead' },
  { methods: ['GET'], re: /^\/api\/companies\/([^/]+)\/timeline$/, check: 'company' },
  { methods: ['POST', 'DELETE'], re: /^\/api\/leads\/([^/]+)\/notes$/, check: 'lead' },
  { methods: ['POST', 'DELETE'], re: /^\/api\/companies\/([^/]+)\/notes$/, check: 'company' },
  { methods: ['GET'], re: /^\/api\/contacts$/ },
  { methods: ['GET'], re: /^\/api\/tags$/ },
  { methods: ['GET', 'PUT'], re: /^\/api\/leads\/([^/]+)\/tags$/, check: 'lead' },
  { methods: ['GET', 'PUT'], re: /^\/api\/companies\/([^/]+)\/tags$/, check: 'company' },
  { methods: ['GET', 'POST'], re: /^\/api\/saved-views$/ },
  { methods: ['DELETE'], re: /^\/api\/saved-views\/[^/]+$/ },
  { methods: ['GET'], re: /^\/api\/quotes$/ },
  { methods: ['GET'], re: /^\/api\/orders$/ },
  { methods: ['GET'], re: /^\/api\/documents$/ },
  { methods: ['POST'], re: /^\/api\/documents\/upload$/ },
  { methods: ['GET', 'DELETE'], re: /^\/api\/documents\/[^/]+$/ },
  { methods: ['GET'], re: /^\/api\/documents\/[^/]+\/download$/ },
  { methods: ['GET'], re: /^\/api\/projects$/ },
  { methods: ['GET', 'PATCH'], re: /^\/api\/projects\/([^/]+)$/, check: 'project' },
  { methods: ['GET', 'POST', 'PATCH', 'DELETE'], re: /^\/api\/projects\/([^/]+)\/(milestones|members|applied-templates|client-requests)(\/.*)?$/, check: 'project' },
  { methods: ['GET', 'POST'], re: /^\/api\/tasks$/ },
  { methods: ['GET', 'PATCH', 'DELETE', 'POST'], re: /^\/api\/tasks\/[^/]+(\/dependencies)?$/ },
  { methods: ['GET', 'POST'], re: /^\/api\/activities\/(appointments|callbacks|calls|reminders)$/ },
  { methods: ['GET', 'PATCH', 'DELETE'], re: /^\/api\/activities\/(appointments|callbacks|calls|reminders)\/([^/]+)(\/ics)?$/, check: 'activity' },
  { methods: ['GET'], re: /^\/api\/activities\/calendar$/ },
  { methods: ['GET', 'POST'], re: /^\/api\/activities\/calendar\/sync-token$/ },
  { methods: ['GET', 'DELETE'], re: /^\/api\/integrations\/google-calendar$/ },
  { methods: ['GET', 'POST', 'DELETE'], re: /^\/api\/integrations\/phone-sync$/ },
  { methods: ['GET'], re: /^\/api\/users$/ },
  { methods: ['GET'], re: /^\/api\/process-templates$/ },
];

/** true se la richiesta è consentita a un utente con accesso limitato. */
export function isLimitedRequestAllowed(method: string, pathname: string, scope: AccessScope): boolean {
  if (pathname.startsWith('/api/auth/')) return true; // login, logout, me, Google: controlli propri
  if (!pathname.startsWith('/api/')) return true; // pagine: i dati arrivano comunque dalle API
  const m = method.toUpperCase();
  for (const r of RULES) {
    const match = pathname.match(r.re);
    if (!match) continue;
    if (!r.methods.includes(m)) continue;
    if (r.check === 'activity') return activityRowAllowed(scope, match[1], decodeURIComponent(match[2]));
    if (r.check) return scopeAllows(scope, r.check, decodeURIComponent(match[1]));
    return true;
  }
  return false;
}

/** Pagine del CRM visibili a chi ha accesso limitato (le altre rimandano alla Rubrica). */
export function isLimitedPageAllowed(pathname: string): boolean {
  return [
    /^\/crm\/contacts$/,
    /^\/crm\/leads\/[^/]+$/,
    /^\/crm\/companies\/[^/]+$/,
    /^\/crm\/calendar$/,
    /^\/crm\/projects(\/.*)?$/,
    /^\/crm\/tasks(\/.*)?$/,
  ].some((re) => re.test(pathname));
}

export function collaboratorsOf(entityType: 'lead' | 'company', entityId: string) {
  return db
    .select({ id: entityCollaborators.id, userId: entityCollaborators.userId, name: users.name, email: users.email, limitedAccess: users.limitedAccess })
    .from(entityCollaborators)
    .innerJoin(users, eq(entityCollaborators.userId, users.id))
    .where(and(eq(entityCollaborators.entityType, entityType), eq(entityCollaborators.entityId, entityId)))
    .all();
}
