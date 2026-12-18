// Prepara un database temporaneo per provare la scheda Creditori nel browser (mai il DB vero)
import bcrypt from 'bcryptjs';
import path from 'path';
const target = process.env.DATABASE_PATH || '';
if (!target || path.resolve(target).endsWith('sqlite.db') || target.startsWith('/data')) throw new Error('DATABASE_PATH non sicuro');
(async () => {
  const { initDatabase, db, users, projects } = await import('@ai-crm/db');
  initDatabase();
  const now = new Date().toISOString();
  db.insert(users).values({ id: 'usr_prova', name: 'Prova', email: 'prova@crm.test', passwordHash: bcrypt.hashSync(process.env.TEST_PASSWORD || 'x', 10), role: 'admin', status: 'active', createdAt: now, updatedAt: now } as any).onConflictDoNothing().run();
  db.insert(projects).values({ id: 'prj_prova', code: 'PRJ-T-1', title: 'Liquidazione di prova', status: 'in_corso', projectType: 'internal', createdBy: 'usr_prova', managerId: 'usr_prova', createdAt: now, updatedAt: now } as any).onConflictDoNothing().run();
  console.log('ok', target);
})();
