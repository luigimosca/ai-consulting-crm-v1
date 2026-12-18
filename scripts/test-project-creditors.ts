import path from 'path';
import fs from 'fs';
import os from 'os';

// Database temporaneo isolato, impostato PRIMA di importare il CRM
const tempDbFile = path.join(os.tmpdir(), `crm_creditors_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.db`);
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
  const { initDatabase, db, users, projects, leads, projectCreditors } = await import('@ai-crm/db');
  initDatabase();
  const lib = await import('../apps/web/src/lib/project-creditors');
  const paste = await import('../apps/web/src/lib/creditors-paste');

  const now = new Date().toISOString();
  db.insert(users).values({ id: 'u1', email: 't@example.test', name: 'Test', passwordHash: 'x', role: 'admin', createdAt: now, updatedAt: now } as any).run();
  db.insert(projects).values({ id: 'p1', code: 'PRJ-T-1', title: 'Liquidazione test', status: 'in_corso', projectType: 'internal', createdBy: 'u1', createdAt: now, updatedAt: now } as any).run();
  db.insert(projects).values({ id: 'p2', code: 'PRJ-T-2', title: 'Altro', status: 'in_corso', projectType: 'internal', createdBy: 'u1', createdAt: now, updatedAt: now } as any).run();
  db.insert(leads).values({ id: 'l1', companyName: 'Studio Legale Test', contactName: 'Avv. Test', status: 'new', createdAt: now, updatedAt: now } as any).run();

  console.log('\n1. Lettura importi e date');
  check('1.234,56 → 123456', lib.parseEuroToCents('1.234,56') === 123456);
  check('€ 20.696,11 → 2069611', lib.parseEuroToCents('€ 20.696,11') === 2069611);
  check('-10.106,37 → negativo', lib.parseEuroToCents('-10.106,37') === -1010637);
  check('numero 12.5 → 1250', lib.parseEuroToCents(12.5) === 1250);
  check('vuoto → null (non zero)', lib.parseEuroToCents('') === null && lib.parseEuroToCents('—') === null);
  check('0,00 → 0', lib.parseEuroToCents('0,00') === 0);
  check('20.000 → 2000000', lib.parseEuroToCents('20.000') === 2000000);
  check('testo → errore', lib.parseEuroToCents('abc') === undefined);
  check('data 06/07/2026 → 2026-07-06', lib.parseDate('06/07/2026') === '2026-07-06');
  check('data non valida → errore', lib.parseDate('luglio') === undefined);

  console.log('\n2. Aggiunta, modifica, eliminazione');
  const noName = lib.addCreditor('p1', { name: '  ' }, 'u1');
  check('senza nome → rifiutato', !noName.ok);
  const badAmount = lib.addCreditor('p1', { name: 'X', amountCurrent: 'tanti' }, 'u1');
  check('importo non valido → rifiutato', !badAmount.ok);
  const badState = lib.addCreditor('p1', { name: 'X', state: 'boh' }, 'u1');
  check('stato non valido → rifiutato', !badState.ok);
  const badLead = lib.addCreditor('p1', { name: 'X', leadId: 'non-esiste' }, 'u1');
  check('contatto inesistente → rifiutato', !badLead.ok);
  check('nessuna riga scritta dopo i rifiuti', lib.listCreditors('p1').length === 0);

  const a = lib.addCreditor('p1', { name: 'Banca Test', category: 'Banche', amountStart: '20.000,00', amountCurrent: '10.589,74', amountDate: '06/07/2026', leadId: 'l1' }, 'u1');
  check('creditore aggiunto', a.ok);
  const b = lib.addCreditor('p1', { name: 'Fornitore senza importo', category: 'Fornitori' }, 'u1');
  check('creditore senza importo aggiunto', b.ok);
  let list = lib.listCreditors('p1');
  const bank = list.find((c) => c.name === 'Banca Test')!;
  check('importi in euro', bank.amountStart === 20000 && bank.amountCurrent === 10589.74);
  check('data salvata', bank.amountDate === '2026-07-06');
  check('stato predefinito "aperto"', bank.state === 'aperto');
  check('contatto collegato con link', bank.contactName === 'Avv. Test' && bank.contactHref === '/crm/leads/l1');
  const missing = list.find((c) => c.name === 'Fornitore senza importo')!;
  check('importo mancante resta vuoto', missing.amountCurrent === null && missing.amountStart === null);

  const upd = lib.updateCreditor('p1', bank.id, { state: 'in_trattativa', amountCurrent: '9.000', privilege: 'Chirografario' });
  check('modifica parziale ok', upd.ok);
  list = lib.listCreditors('p1');
  const bank2 = list.find((c) => c.id === bank.id)!;
  check('stato, importo e privilegio aggiornati', bank2.state === 'in_trattativa' && bank2.amountCurrent === 9000 && bank2.privilege === 'Chirografario');
  check('campi non inviati restano', bank2.amountStart === 20000 && bank2.category === 'Banche' && bank2.leadId === 'l1');
  check('modifica da un altro progetto → non trovato', !lib.updateCreditor('p2', bank.id, { state: 'pagato' }).ok);
  check('eliminazione da un altro progetto → no', lib.removeCreditor('p2', bank.id) === false);

  const s = lib.summarize(list);
  check('riepilogo: 2 creditori, 2 aperti', s.count === 2 && s.openCount === 2);
  check('riepilogo: totale oggi 9.000', s.totalCurrent === 9000);
  check('riepilogo: 1 senza importo', s.missingAmount === 1);

  check('eliminazione ok', lib.removeCreditor('p1', missing.id) === true);
  check('ne resta uno', lib.listCreditors('p1').length === 1);

  console.log('\n3. Incolla dal foglio Google');
  const sheet = [
    'Creditore\tCategoria\tAlla liquidazione 16/09/2025 (€)\tOggi – ultimo dato (€)\tVariazione (€)\tData ultimo dato\tStato / procedure\tPerché è cambiato\tFonte\tAffidabilità del dato\tDa verificare',
    'Banca Sella – mutuo\tBanche\t20.497,67\t0,00\t-20.497,67\t14/09/2026\tChiuso verso Sella\t"Pagato da MCC,\nsurroga"\tPiano mutuo\tCertificato dalla banca\tChiedere conferma',
    'BRT\tFornitori\t30.466,51\t30.466,51\t0,00\t11/03/2026\tDecreto ingiuntivo opposto\t\tEmail BRT\tEmail del creditore\t',
    'Dipendente – TFR\tDipendente\t\t2.733,05\t\t27/11/2025\tNon pagato\t\t\t\t',
    'Imposte non a ruolo\tErario ed enti\t\t\t\t\tImporto da determinare\t\t—\tMancante\tDal commercialista',
  ].join('\n');
  const p = paste.rowsFromPaste(sheet);
  check('nessun errore di lettura', !p.error, p.error);
  check('4 righe lette', p.rows.length === 4, p.rows.length);
  check('a capo dentro una cella', String(p.rows[0].changeReason).includes('surroga'));
  check('importi nelle colonne giuste', p.rows[0].amountStart === '20.497,67' && p.rows[0].amountCurrent === '0,00');
  check('data letta', p.rows[0].amountDate === '14/09/2026');
  check('oggi zero → "chiuso"', p.rows[0].state === 'chiuso');
  check('debito > 0 → "aperto"', p.rows[1].state === 'aperto');
  check('importo vuoto → "aperto"', p.rows[3].state === 'aperto');
  check('senza titoli → errore', !!paste.rowsFromPaste('BRT\tFornitori').error);

  const imp = lib.importCreditors('p1', p.rows, 'u1');
  check('importazione ok', imp.ok && imp.added === 4, imp);
  list = lib.listCreditors('p1');
  check('ora 5 creditori', list.length === 5);
  const tfr = list.find((c) => c.name === 'Dipendente – TFR')!;
  check('TFR: iniziale vuoto, oggi 2.733,05', tfr.amountStart === null && tfr.amountCurrent === 2733.05);
  const tax = list.find((c) => c.name === 'Imposte non a ruolo')!;
  check('imposte: importi vuoti, da verificare', tax.amountCurrent === null && tax.toVerify === 'Dal commercialista');
  check('fonte "—" salvata come testo', tax.source === '—');

  const bad = lib.importCreditors('p1', [{ name: 'Ok' }, { name: 'Errato', amountCurrent: 'xx' }], 'u1');
  check('importazione con una riga sbagliata → niente scritto', !bad.ok && lib.listCreditors('p1').length === 5);
  check('importazione vuota → rifiutata', !lib.importCreditors('p1', [], 'u1').ok);

  const s2 = lib.summarize(lib.listCreditors('p1'));
  check('riepilogo dopo import: 4 aperti su 5', s2.count === 5 && s2.openCount === 4, s2);
  check('riepilogo: totale oggi 9.000 + 30.466,51 + 2.733,05', s2.totalCurrent === 42199.56, s2.totalCurrent);
  check('variazione solo dove ci sono entrambi gli importi', s2.change === -20497.67 + (9000 - 20000), s2.change);
  check('riepilogo per categoria', s2.byCategory.some((c) => c.category === 'Fornitori' && c.current === 30466.51));
  check('altro progetto vuoto', lib.listCreditors('p2').length === 0);

  const raw = db.select().from(projectCreditors).all();
  check('importi salvati in centesimi interi', raw.every((r) => r.amountCurrentCents === null || Number.isInteger(r.amountCurrentCents)));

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
