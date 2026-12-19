/**
 * Cronologia unica di una scheda contatto (prospect o cliente):
 * chiamate, appuntamenti, richiami, cose da fare, compiti, preventivi, documenti,
 * note, cambi di fase e richieste demo, tutto in una lista.
 */
import {
  db,
  activityLog,
  contactNotes,
  crmAppointments,
  crmCallbacks,
  crmCalls,
  crmReminders,
  demoRequests,
  documents,
  projects,
  quotes,
  tasks,
  users,
} from '@ai-crm/db';
import { and, eq, inArray } from 'drizzle-orm';
import { formatStatus } from '@/lib/utils';

export type ContactRef = { type: 'lead' | 'company'; id: string };

export type TimelineKind =
  | 'call'
  | 'appointment'
  | 'callback'
  | 'todo'
  | 'task'
  | 'quote'
  | 'document'
  | 'note'
  | 'status'
  | 'demo';

export type TimelineItem = {
  /** id unico nella lista: "<tipo>:<id>" */
  key: string;
  kind: TimelineKind;
  /** id della riga di origine (per modificare o eliminare) */
  sourceId: string;
  at: string;
  title: string;
  detail: string | null;
  /** etichetta breve di stato (es. "Interessato", "Fatto", "Annullato") */
  badge: string | null;
  tone: 'good' | 'bad' | 'warn' | 'neutral';
  href: string | null;
  by: string | null;
  /** importo in euro, solo per i preventivi e solo se visibile */
  amount: number | null;
  /** true = cosa ancora da fare o appuntamento futuro */
  upcoming: boolean;
  /** solo per le cose in programma: data già passata */
  overdue: boolean;
};

export type Timeline = { upcoming: TimelineItem[]; history: TimelineItem[] };

const OUTCOMES: Record<string, { label: string; tone: TimelineItem['tone'] }> = {
  answered_interested: { label: 'Interessato', tone: 'good' },
  answered_not_interested: { label: 'Non interessato', tone: 'bad' },
  no_answer: { label: 'Non ha risposto', tone: 'warn' },
  busy: { label: 'Occupato', tone: 'warn' },
  voicemail: { label: 'Segreteria', tone: 'warn' },
  wrong_number: { label: 'Numero sbagliato', tone: 'bad' },
  callback_requested: { label: 'Da richiamare', tone: 'warn' },
  talked: { label: 'Ci siamo sentiti', tone: 'neutral' },
  pending: { label: 'Esito da indicare', tone: 'neutral' },
};

const APPT_TYPES: Record<string, string> = {
  discovery_call: 'Chiamata conoscitiva',
  demo_presentation: 'Presentazione',
  quote_review: 'Revisione preventivo',
  kickoff_meeting: 'Avvio lavori',
  in_person_meeting: 'Incontro',
  other: 'Appuntamento',
};

const APPT_STATUS: Record<string, { label: string; tone: TimelineItem['tone'] }> = {
  scheduled: { label: 'In programma', tone: 'neutral' },
  confirmed: { label: 'Confermato', tone: 'good' },
  completed: { label: 'Fatto', tone: 'good' },
  cancelled: { label: 'Annullato', tone: 'bad' },
  rescheduled: { label: 'Spostato', tone: 'warn' },
  no_show: { label: 'Non si è presentato', tone: 'bad' },
};

const QUOTE_STATUS: Record<string, { label: string; tone: TimelineItem['tone'] }> = {
  bozza: { label: 'Bozza', tone: 'neutral' },
  in_approvazione_interna: { label: 'In approvazione', tone: 'neutral' },
  approvato_internamente: { label: 'Approvato', tone: 'neutral' },
  inviato: { label: 'Inviato', tone: 'warn' },
  accettato: { label: 'Accettato', tone: 'good' },
  rifiutato: { label: 'Rifiutato', tone: 'bad' },
  scaduto: { label: 'Scaduto', tone: 'bad' },
};

const TASK_STATUS: Record<string, string> = {
  da_fare: 'Da fare',
  in_corso: 'In corso',
  in_revisione: 'In revisione',
  bloccato: 'Bloccato',
  completato: 'Fatto',
};

function duration(sec: number) {
  if (!sec) return null;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m} min${s ? ` ${s} s` : ''}` : `${s} s`;
}

function item(p: Partial<TimelineItem> & Pick<TimelineItem, 'kind' | 'sourceId' | 'at' | 'title'>): TimelineItem {
  return {
    key: `${p.kind}:${p.sourceId}`,
    detail: null,
    badge: null,
    tone: 'neutral',
    href: null,
    by: null,
    amount: null,
    upcoming: false,
    overdue: false,
    ...p,
  };
}

/** Data di scadenza "solo giorno" (aaaa-mm-gg): scade a fine giornata. */
function dueInstant(d: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T23:59:59.999Z` : d;
}

/**
 * Raccoglie la cronologia.
 * @param hideMoney true per chi ha accesso limitato: niente importi dei preventivi.
 * @param now per le prove: momento di riferimento per "in programma" e "in ritardo".
 */
export function buildTimeline(ref: ContactRef, opts: { hideMoney?: boolean; now?: Date } = {}): Timeline {
  const now = (opts.now ?? new Date()).toISOString();
  const isLead = ref.type === 'lead';
  const userName = new Map(db.select({ id: users.id, name: users.name }).from(users).all().map((u) => [u.id, u.name]));
  const who = (id: string | null | undefined) => (id ? userName.get(id) ?? null : null);
  const out: TimelineItem[] = [];

  // Chiamate
  const calls = db
    .select()
    .from(crmCalls)
    .where(isLead ? eq(crmCalls.leadId, ref.id) : eq(crmCalls.companyId, ref.id))
    .all();
  for (const c of calls) {
    const o = OUTCOMES[c.callOutcome] ?? { label: c.callOutcome, tone: 'neutral' as const };
    const inbound = c.direction === 'inbound';
    out.push(
      item({
        kind: 'call',
        sourceId: c.id,
        at: c.calledAt,
        title: inbound ? 'Chiamata ricevuta' : 'Chiamata fatta',
        detail: [duration(c.durationSeconds), c.notes?.trim() || null].filter(Boolean).join(' · ') || null,
        badge: inbound && c.callOutcome === 'no_answer' ? 'Persa' : o.label,
        tone: inbound && c.callOutcome === 'no_answer' ? 'bad' : o.tone,
        by: who(c.callerUserId),
      })
    );
  }

  // Appuntamenti
  for (const a of db
    .select()
    .from(crmAppointments)
    .where(isLead ? eq(crmAppointments.leadId, ref.id) : eq(crmAppointments.companyId, ref.id))
    .all()) {
    const st = APPT_STATUS[a.status] ?? { label: a.status, tone: 'neutral' as const };
    const open = a.status === 'scheduled' || a.status === 'confirmed' || a.status === 'rescheduled';
    const future = a.scheduledStartTime >= now;
    out.push(
      item({
        kind: 'appointment',
        sourceId: a.id,
        at: a.scheduledStartTime,
        title: a.title || APPT_TYPES[a.appointmentType] || 'Appuntamento',
        detail: [APPT_TYPES[a.appointmentType], a.meetingAddress, a.outcomeNotes || a.description].filter(Boolean).join(' · ') || null,
        badge: open && !future ? 'Esito da indicare' : st.label,
        tone: open && !future ? 'warn' : st.tone,
        by: who(a.organizerUserId),
        href: '/crm/calendar',
        upcoming: open && future,
      })
    );
  }

  // Richiami
  for (const cb of db
    .select()
    .from(crmCallbacks)
    .where(isLead ? eq(crmCallbacks.leadId, ref.id) : eq(crmCallbacks.companyId, ref.id))
    .all()) {
    const pending = cb.status === 'pending' || cb.status === 'overdue';
    if (cb.status === 'cancelled') continue; // un richiamo annullato non è un fatto da ricordare
    out.push(
      item({
        kind: 'callback',
        sourceId: cb.id,
        at: pending ? cb.scheduledAt : cb.completedAt || cb.updatedAt,
        title: pending ? `Richiamare: ${cb.reason}` : `Richiamato: ${cb.reason}`,
        detail: pending ? null : cb.completedNotes || null,
        badge: pending ? null : 'Fatto',
        tone: pending ? 'neutral' : 'good',
        by: who(cb.assignedUserId),
        upcoming: pending,
        overdue: pending && cb.scheduledAt < now,
      })
    );
  }

  // Cose da fare (promemoria)
  for (const r of db
    .select()
    .from(crmReminders)
    .where(isLead ? eq(crmReminders.leadId, ref.id) : eq(crmReminders.companyId, ref.id))
    .all()) {
    const open = !r.isCompleted;
    out.push(
      item({
        kind: 'todo',
        sourceId: r.id,
        at: open ? r.dueDateTime || r.createdAt : r.completedAt || r.updatedAt,
        title: r.title,
        detail: r.description || null,
        badge: open ? null : 'Fatto',
        tone: open ? 'neutral' : 'good',
        by: who(r.userId),
        href: '/crm/da-fare',
        upcoming: open,
        overdue: open && !!r.dueDateTime && r.dueDateTime < now,
      })
    );
  }

  // Compiti dei progetti collegati alla persona
  const taskRows = db
    .select()
    .from(tasks)
    .where(isLead ? eq(tasks.leadId, ref.id) : eq(tasks.companyId, ref.id))
    .all();
  const projIds = [...new Set(taskRows.map((t) => t.projectId))];
  const projTitle = new Map(
    projIds.length ? db.select({ id: projects.id, title: projects.title }).from(projects).where(inArray(projects.id, projIds)).all().map((p) => [p.id, p.title]) : []
  );
  for (const t of taskRows) {
    const open = t.status !== 'completato';
    const due = t.plannedEndDate ? dueInstant(t.plannedEndDate) : null;
    out.push(
      item({
        kind: 'task',
        sourceId: t.id,
        at: open ? due || t.createdAt : t.actualEndDate ? dueInstant(t.actualEndDate) : t.updatedAt,
        title: t.title,
        detail: projTitle.get(t.projectId) ? `Progetto: ${projTitle.get(t.projectId)}` : null,
        badge: TASK_STATUS[t.status] ?? t.status,
        tone: open ? (t.status === 'bloccato' ? 'bad' : 'neutral') : 'good',
        href: `/crm/projects/${t.projectId}`,
        upcoming: open,
        overdue: open && !!due && due < now,
      })
    );
  }

  // Preventivi
  for (const q of db
    .select()
    .from(quotes)
    .where(isLead ? eq(quotes.leadId, ref.id) : eq(quotes.companyId, ref.id))
    .all()) {
    const st = QUOTE_STATUS[q.status] ?? { label: q.status, tone: 'neutral' as const };
    out.push(
      item({
        kind: 'quote',
        sourceId: q.id,
        at: q.createdAt,
        title: `Preventivo ${q.quoteNumber}: ${q.title}`,
        badge: st.label,
        tone: st.tone,
        by: who(q.createdBy),
        href: `/crm/quotes/${q.id}`,
        amount: opts.hideMoney ? null : Math.round(q.totalAmount) / 100,
      })
    );
  }

  // Documenti
  for (const d of db
    .select()
    .from(documents)
    .where(and(eq(documents.entityType, ref.type), eq(documents.entityId, ref.id), eq(documents.isArchived, false)))
    .all()) {
    out.push(
      item({
        kind: 'document',
        sourceId: d.id,
        at: d.createdAt,
        title: `Documento: ${d.originalName}`,
        detail: d.notes || null,
        by: who(d.uploadedBy),
        href: `/api/documents/${d.id}/download`,
      })
    );
  }

  // Note
  for (const n of db
    .select()
    .from(contactNotes)
    .where(isLead ? eq(contactNotes.leadId, ref.id) : eq(contactNotes.companyId, ref.id))
    .all()) {
    out.push(item({ kind: 'note', sourceId: n.id, at: n.createdAt, title: 'Nota', detail: n.body, by: who(n.createdBy) }));
  }

  // Cambi di fase, conversione in cliente, schede unite
  for (const l of db
    .select()
    .from(activityLog)
    .where(and(eq(activityLog.entityType, ref.type), eq(activityLog.entityId, ref.id)))
    .all()) {
    let title: string | null = null;
    if (l.action === 'lead_status_changed') {
      try {
        const before = JSON.parse(l.beforeJson || '{}').status;
        const after = JSON.parse(l.afterJson || '{}').status;
        title = before ? `Fase: ${formatStatus(before)} → ${formatStatus(after)}` : `Fase: ${formatStatus(after)}`;
      } catch {
        title = 'Fase cambiata';
      }
    } else if (l.action === 'lead_converted_to_company') title = 'Diventato cliente';
    else if (l.action === 'lead_merged') title = 'Unita a una scheda doppia';
    else if (l.action === 'company_created') title = 'Scheda cliente creata';
    if (!title) continue;
    out.push(item({ kind: 'status', sourceId: l.id, at: l.createdAt, title, by: who(l.performedBy) }));
  }

  // Richieste demo dal sito
  if (isLead) {
    for (const d of db.select().from(demoRequests).where(eq(demoRequests.leadId, ref.id)).all()) {
      out.push(item({ kind: 'demo', sourceId: d.id, at: d.createdAt, title: 'Richiesta demo dal sito', tone: 'good' }));
    }
  }

  const upcoming = out
    .filter((i) => i.upcoming)
    // prima le cose in ritardo, poi per data
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.at.localeCompare(b.at));
  const history = out.filter((i) => !i.upcoming).sort((a, b) => b.at.localeCompare(a.at));
  return { upcoming, history };
}

// ---------- Note ----------

export function addNote(ref: ContactRef, body: unknown, userId: string) {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) return { ok: false as const, error: 'Scrivi il testo della nota' };
  if (text.length > 10000) return { ok: false as const, error: 'Nota troppo lunga' };
  const now = new Date().toISOString();
  const id = `note_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  db.insert(contactNotes)
    .values({
      id,
      leadId: ref.type === 'lead' ? ref.id : null,
      companyId: ref.type === 'company' ? ref.id : null,
      body: text,
      createdBy: userId,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return { ok: true as const, id };
}

/** Elimina una nota della scheda: solo chi l'ha scritta o un amministratore. */
export function removeNote(ref: ContactRef, noteId: string, user: { userId: string; role?: string }) {
  const n = db.select().from(contactNotes).where(eq(contactNotes.id, noteId)).get();
  const belongs = n && (ref.type === 'lead' ? n.leadId === ref.id : n.companyId === ref.id);
  if (!n || !belongs) return { ok: false as const, status: 404, error: 'Nota non trovata' };
  if (n.createdBy !== user.userId && user.role !== 'admin') {
    return { ok: false as const, status: 403, error: 'Puoi eliminare solo le note che hai scritto tu' };
  }
  db.delete(contactNotes).where(eq(contactNotes.id, noteId)).run();
  return { ok: true as const };
}
