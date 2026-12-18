import path from 'path';
import fs from 'fs';
import os from 'os';

// Database temporaneo isolato, impostato PRIMA di importare il CRM
const tempDbFile = path.join(os.tmpdir(), `crm_timeline_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.db`);
process.env.DATABASE_PATH = tempDbFile;
const resolved = path.resolve(tempDbFile);
if (resolved.endsWith('sqlite.db') || resolved.startsWith('/data') || resolved.includes('/data/')) {
  throw new Error(`[RIFIUTO] DATABASE_PATH non sicuro: ${resolved}`);
}

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) {
    passed++;
    console.log(`  ✔ ${name}`);
  } else {
    failed++;
    console.log(`  ✘ ${name}`, extra ?? '');
  }
}

async function main() {
  console.log(`DB isolato: ${tempDbFile}`);
  const dbm = await import('@ai-crm/db');
  const { initDatabase, db, users, projects, leads, companies, crmCalls, crmAppointments, crmCallbacks, crmReminders, tasks, quotes, documents, activityLog, contactNotes } = dbm;
  initDatabase();
  const lib = await import('../apps/web/src/lib/contact-timeline');
  const scope = await import('../apps/web/src/lib/access-scope');

  const NOW = new Date('2026-12-18T10:00:00.000Z');
  const ts = (d: string) => new Date(d).toISOString();
  const c = ts('2026-12-01T09:00:00Z');
  db.insert(users).values({ id: 'u1', email: 'a@crm.test', name: 'Luigi', passwordHash: 'x', role: 'admin', createdAt: c, updatedAt: c } as any).run();
  db.insert(users).values({ id: 'u2', email: 'b@crm.test', name: 'Fausto', passwordHash: 'x', role: 'operator', createdAt: c, updatedAt: c } as any).run();
  db.insert(leads).values({ id: 'l1', companyName: 'Bar Prova', status: 'in_contatto', createdAt: c, updatedAt: c } as any).run();
  db.insert(leads).values({ id: 'l2', companyName: 'Altro', status: 'nuovo', createdAt: c, updatedAt: c } as any).run();
  db.insert(companies).values({ id: 'c1', name: 'Cliente Srl', sector: 'ecommerce', createdAt: c, updatedAt: c } as any).run();
  db.insert(projects).values({ id: 'p1', code: 'PRJ-T', title: 'Sito nuovo', status: 'in_corso', projectType: 'internal', createdBy: 'u1', createdAt: c, updatedAt: c } as any).run();

  // Storico del prospect l1
  db.insert(crmCalls).values({ id: 'call1', leadId: 'l1', callerUserId: 'u1', direction: 'outbound', callOutcome: 'answered_interested', durationSeconds: 125, notes: 'Vuole il preventivo', calledAt: ts('2026-12-10T10:00:00Z'), createdAt: c } as any).run();
  db.insert(crmCalls).values({ id: 'call2', leadId: 'l1', callerUserId: 'u1', direction: 'inbound', callOutcome: 'no_answer', durationSeconds: 0, calledAt: ts('2026-12-12T10:00:00Z'), createdAt: c } as any).run();
  db.insert(crmCalls).values({ id: 'callX', leadId: 'l2', callerUserId: 'u1', callOutcome: 'busy', calledAt: ts('2026-12-12T10:00:00Z'), createdAt: c } as any).run();
  db.insert(crmAppointments).values({ id: 'ap1', leadId: 'l1', title: 'Incontro al bar', appointmentType: 'in_person_meeting', status: 'scheduled', scheduledStartTime: ts('2026-12-20T15:00:00Z'), scheduledEndTime: ts('2026-12-20T16:00:00Z'), locationType: 'client_office', organizerUserId: 'u1', createdAt: c, updatedAt: c } as any).run();
  db.insert(crmAppointments).values({ id: 'ap2', leadId: 'l1', title: 'Demo passata', appointmentType: 'demo_presentation', status: 'scheduled', scheduledStartTime: ts('2026-12-05T15:00:00Z'), scheduledEndTime: ts('2026-12-05T16:00:00Z'), locationType: 'video_call', organizerUserId: 'u1', createdAt: c, updatedAt: c } as any).run();
  db.insert(crmCallbacks).values({ id: 'cb1', leadId: 'l1', assignedUserId: 'u1', scheduledAt: ts('2026-12-15T09:00:00Z'), status: 'pending', priority: 'medium', reason: 'Sentire per il preventivo', createdAt: c, updatedAt: c } as any).run();
  db.insert(crmCallbacks).values({ id: 'cb2', leadId: 'l1', assignedUserId: 'u1', scheduledAt: ts('2026-12-09T09:00:00Z'), status: 'cancelled', priority: 'medium', reason: 'Annullato', createdAt: c, updatedAt: c } as any).run();
  db.insert(crmReminders).values({ id: 'r1', userId: 'u1', title: 'Mandare il listino', dueDateTime: ts('2026-12-22T00:00:00Z'), isCompleted: false, leadId: 'l1', createdAt: c, updatedAt: c } as any).run();
  db.insert(crmReminders).values({ id: 'r2', userId: 'u1', title: 'Cercare il numero', isCompleted: true, completedAt: ts('2026-12-08T11:00:00Z'), leadId: 'l1', createdAt: c, updatedAt: c } as any).run();
  db.insert(tasks).values({ id: 't1', projectId: 'p1', title: 'Foto del locale', status: 'da_fare', priority: 'media', plannedEndDate: '2026-12-17', leadId: 'l1', createdBy: 'u1', createdAt: c, updatedAt: c } as any).run();
  db.insert(quotes).values({ id: 'q1', quoteNumber: 'PRV-1', leadId: 'l1', title: 'Sito vetrina', status: 'inviato', totalAmount: 150000, createdBy: 'u1', createdAt: ts('2026-12-11T10:00:00Z'), updatedAt: c } as any).run();
  db.insert(documents).values({ id: 'd1', originalName: 'menu.pdf', fileName: 'm.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: 'k1', entityType: 'lead', entityId: 'l1', uploadedBy: 'u1', createdAt: ts('2026-12-11T11:00:00Z'), updatedAt: c } as any).run();
  db.insert(documents).values({ id: 'd2', originalName: 'vecchio.pdf', fileName: 'v.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: 'k2', entityType: 'lead', entityId: 'l1', uploadedBy: 'u1', isArchived: true, createdAt: c, updatedAt: c } as any).run();
  db.insert(activityLog).values({ id: 'log1', entityType: 'lead', entityId: 'l1', action: 'lead_status_changed', performedBy: 'u1', beforeJson: '{"status":"nuovo"}', afterJson: '{"status":"in_contatto"}', createdAt: ts('2026-12-10T10:05:00Z') } as any).run();
  db.insert(activityLog).values({ id: 'log2', entityType: 'lead', entityId: 'l1', action: 'lead_updated_random', performedBy: 'u1', createdAt: c } as any).run();

  console.log('\n1. Note');
  check('nota vuota rifiutata', !lib.addNote({ type: 'lead', id: 'l1' }, '   ', 'u1').ok);
  check('nota non testo rifiutata', !lib.addNote({ type: 'lead', id: 'l1' }, { x: 1 }, 'u1').ok);
  const n1 = lib.addNote({ type: 'lead', id: 'l1' }, '  Preferisce essere chiamato la mattina  ', 'u2');
  check('nota salvata', n1.ok);
  const nRow = db.select().from(contactNotes).all()[0];
  check('testo ripulito, collegata solo al prospect', nRow.body === 'Preferisce essere chiamato la mattina' && nRow.leadId === 'l1' && nRow.companyId === null);
  const n2 = lib.addNote({ type: 'company', id: 'c1' }, 'Nota cliente', 'u1');
  check('nota sul cliente', n2.ok);

  console.log('\n2. Cronologia del prospect');
  const t = lib.buildTimeline({ type: 'lead', id: 'l1' }, { now: NOW });
  const all = [...t.upcoming, ...t.history];
  const byKey = (k: string) => all.find((i) => i.key === k);
  check('solo le cose del prospect (niente chiamata di un altro)', !byKey('call:callX'));
  check('chiamata fatta con esito e durata', byKey('call:call1')?.badge === 'Interessato' && !!byKey('call:call1')?.detail?.includes('2 min 5 s') && !!byKey('call:call1')?.detail?.includes('Vuole il preventivo'));
  check('chiamata ricevuta senza risposta = "Persa"', byKey('call:call2')?.title === 'Chiamata ricevuta' && byKey('call:call2')?.badge === 'Persa');
  check('chi ha chiamato', byKey('call:call1')?.by === 'Luigi');
  check('appuntamento futuro in programma', byKey('appointment:ap1')?.upcoming === true);
  check('appuntamento passato senza esito → "Esito da indicare"', byKey('appointment:ap2')?.upcoming === false && byKey('appointment:ap2')?.badge === 'Esito da indicare');
  check('richiamo scaduto in programma e in ritardo', byKey('callback:cb1')?.upcoming === true && byKey('callback:cb1')?.overdue === true);
  check('richiamo annullato non compare', !byKey('callback:cb2'));
  check('cosa da fare aperta in programma, non in ritardo', byKey('todo:r1')?.upcoming === true && byKey('todo:r1')?.overdue === false);
  check('cosa da fare completata nello storico come "Fatto"', byKey('todo:r2')?.upcoming === false && byKey('todo:r2')?.badge === 'Fatto' && byKey('todo:r2')?.at === ts('2026-12-08T11:00:00Z'));
  check('compito di progetto scaduto ieri → in ritardo, con nome progetto', byKey('task:t1')?.overdue === true && byKey('task:t1')?.detail === 'Progetto: Sito nuovo');
  check('preventivo con importo e stato', byKey('quote:q1')?.amount === 1500 && byKey('quote:q1')?.badge === 'Inviato' && byKey('quote:q1')?.href === '/crm/quotes/q1');
  check('documento archiviato escluso', !!byKey('document:d1') && !byKey('document:d2'));
  check('cambio di fase leggibile', byKey('status:log1')?.title === 'Fase: Nuovo → Contattato', byKey('status:log1')?.title);
  check('azioni tecniche del registro non compaiono', !byKey('status:log2'));
  check('nota nello storico con autore', byKey(`note:${(n1 as any).id}`)?.by === 'Fausto');
  check('storico dal più recente', t.history.every((it, i) => i === 0 || t.history[i - 1].at >= it.at));
  check('in programma: prima le cose in ritardo', t.upcoming[0].overdue && t.upcoming[t.upcoming.length - 1].overdue === false);
  check('in programma ordinate per data tra quelle non in ritardo', (() => { const f = t.upcoming.filter((i) => !i.overdue); return f.every((it, i) => i === 0 || f[i - 1].at <= it.at); })());

  console.log('\n3. Accesso limitato e cliente');
  const hidden = lib.buildTimeline({ type: 'lead', id: 'l1' }, { now: NOW, hideMoney: true });
  check('importi nascosti a chi ha accesso limitato', [...hidden.history].find((i) => i.kind === 'quote')?.amount === null);
  const tc = lib.buildTimeline({ type: 'company', id: 'c1' }, { now: NOW });
  check('cronologia del cliente: solo la sua nota', tc.history.length === 1 && tc.history[0].kind === 'note' && tc.upcoming.length === 0);
  check('regola: timeline del prospect consentita se assegnato', scope.isLimitedRequestAllowed('GET', '/api/leads/l1/timeline', { userId: 'u2', leadIds: new Set(['l1']), companyIds: new Set(), projectIds: new Set() }));
  check('regola: timeline di un prospect non assegnato rifiutata', !scope.isLimitedRequestAllowed('GET', '/api/leads/l2/timeline', { userId: 'u2', leadIds: new Set(['l1']), companyIds: new Set(), projectIds: new Set() }));
  check('regola: nota su cliente non assegnato rifiutata', !scope.isLimitedRequestAllowed('POST', '/api/companies/c1/notes', { userId: 'u2', leadIds: new Set(), companyIds: new Set(), projectIds: new Set() }));

  console.log('\n4. Eliminare le note');
  const id1 = (n1 as any).id;
  check('altro utente non può eliminarla', lib.removeNote({ type: 'lead', id: 'l1' }, id1, { userId: 'u1x', role: 'operator' }).ok === false);
  check('dalla scheda sbagliata → non trovata', (lib.removeNote({ type: 'lead', id: 'l2' }, id1, { userId: 'u2' }) as any).status === 404);
  check("chi l'ha scritta può eliminarla", lib.removeNote({ type: 'lead', id: 'l1' }, id1, { userId: 'u2', role: 'operator' }).ok);
  check('admin può eliminare la nota di altri', lib.removeNote({ type: 'company', id: 'c1' }, (n2 as any).id, { userId: 'u9', role: 'admin' }).ok);
  check('nessuna nota rimasta', db.select().from(contactNotes).all().length === 0);

  console.log(`\nRisultato: ${passed} superati, ${failed} falliti`);
  try {
    fs.unlinkSync(tempDbFile);
  } catch {}
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  try {
    fs.unlinkSync(tempDbFile);
  } catch {}
  process.exit(1);
});
