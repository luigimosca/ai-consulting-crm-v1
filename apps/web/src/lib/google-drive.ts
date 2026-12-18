// Documenti del CRM su Google Drive.
//
// - Un solo collegamento per tutto il team (riga 'org'), fatto da un amministratore.
//   Il refresh token è salvato cifrato e non lascia mai il server.
// - Permessi chiesti a Google: drive.readonly (legge anche i file messi nelle cartelle
//   direttamente da Drive) + drive.file (crea e modifica SOLO file e cartelle creati dal CRM).
// - Struttura: "CRM" / "Progetti" / <progetto>  e  "CRM" / "Contatti" / <persona o azienda>.
//   Le cartelle si possono rinominare o spostare su Drive: il CRM le ritrova per ID.
//
// Gli indirizzi delle API si possono cambiare con GOOGLE_DRIVE_API_BASE,
// GOOGLE_DRIVE_UPLOAD_BASE e GOOGLE_OAUTH_TOKEN_URL (solo nei test, con un server finto).

import crypto from 'crypto';
import { eq, and } from 'drizzle-orm';
import { db, googleDriveConnection, driveFolders, projects, leads, companies } from '@ai-crm/db';
import type { GoogleDriveConnection } from '@ai-crm/db';
import { getGoogleConfig } from './google-oauth';
import { decryptSecret, encryptSecret } from './google-calendar';

export const GOOGLE_DRIVE_READ_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const DRIVE_API = (process.env.GOOGLE_DRIVE_API_BASE || 'https://www.googleapis.com/drive/v3').replace(/\/+$/, '');
const UPLOAD_API = (process.env.GOOGLE_DRIVE_UPLOAD_BASE || 'https://www.googleapis.com/upload/drive/v3').replace(/\/+$/, '');
const TOKEN_URL = process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const TIMEOUT_MS = 30_000;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const ORG = 'org';

export type DriveEntityType = 'project' | 'lead' | 'company';
export const DRIVE_ENTITY_TYPES: DriveEntityType[] = ['project', 'lead', 'company'];

export class GoogleDriveError extends Error {
  constructor(message: string, public readonly httpStatus?: number) {
    super(message);
    this.name = 'GoogleDriveError';
  }
}

// ---------------------------------------------------------------------------
// Collegamento
// ---------------------------------------------------------------------------

export function getDriveConnection(): GoogleDriveConnection | null {
  return db.select().from(googleDriveConnection).where(eq(googleDriveConnection.id, ORG)).get() ?? null;
}

export function activeDriveConnection(): GoogleDriveConnection | null {
  const c = getDriveConnection();
  return c && c.status === 'active' ? c : null;
}

export function hasDriveScopes(scope: string | null | undefined): boolean {
  const s = (scope || '').split(/\s+/);
  return s.includes(GOOGLE_DRIVE_READ_SCOPE) && s.includes(GOOGLE_DRIVE_FILE_SCOPE);
}

export interface DriveStatus {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
  lastError: string | null;
  rootFolderUrl: string | null;
}

export function getDriveStatus(): DriveStatus {
  const c = getDriveConnection();
  return {
    configured: getGoogleConfig() !== null,
    connected: c?.status === 'active',
    needsReconnect: c?.status === 'revoked',
    googleEmail: c?.googleEmail ?? null,
    lastError: c?.lastError ?? null,
    rootFolderUrl: c?.rootFolderId ? folderUrl(c.rootFolderId) : null,
  };
}

export function saveDriveConnection(
  userId: string,
  data: { googleEmail: string; refreshToken: string | null; accessToken: string | null; expiresIn: number | null; scope: string | null }
): void {
  const now = new Date().toISOString();
  const existing = getDriveConnection();
  const refreshTokenEnc = data.refreshToken ? encryptSecret(data.refreshToken) : existing?.refreshTokenEnc;
  if (!refreshTokenEnc) throw new GoogleDriveError('Google non ha restituito un refresh token');
  const otherAccount = !!existing && existing.googleEmail !== data.googleEmail;
  const values = {
    userId,
    googleEmail: data.googleEmail,
    refreshTokenEnc,
    accessTokenEnc: data.accessToken ? encryptSecret(data.accessToken) : null,
    accessTokenExpiresAt: data.expiresIn ? new Date(Date.now() + data.expiresIn * 1000).toISOString() : null,
    scope: data.scope,
    status: 'active',
    lastError: null,
    updatedAt: now,
    // Un altro account Google: le cartelle del vecchio Drive non sono raggiungibili
    ...(otherAccount ? { rootFolderId: null, projectsFolderId: null, contactsFolderId: null } : {}),
  };
  if (otherAccount) db.delete(driveFolders).run();
  if (existing) db.update(googleDriveConnection).set(values).where(eq(googleDriveConnection.id, ORG)).run();
  else db.insert(googleDriveConnection).values({ id: ORG, connectedAt: now, ...values }).run();
}

function markRevoked(reason: string): void {
  db.update(googleDriveConnection)
    .set({ status: 'revoked', lastError: reason, accessTokenEnc: null, updatedAt: new Date().toISOString() })
    .where(eq(googleDriveConnection.id, ORG))
    .run();
}

/** Scollega Drive: i file restano su Drive; il CRM dimentica token e cartelle. */
export async function disconnectDrive(): Promise<void> {
  const c = getDriveConnection();
  if (!c) return;
  // Il permesso non viene revocato su Google: revocarlo toglierebbe anche Calendario e Contatti
  // dello stesso account (permessi uniti). Si toglie da myaccount.google.com se serve.
  db.delete(driveFolders).run();
  db.delete(googleDriveConnection).where(eq(googleDriveConnection.id, ORG)).run();
}

// ---------------------------------------------------------------------------
// Token e chiamate
// ---------------------------------------------------------------------------

async function refreshAccessToken(c: GoogleDriveConnection): Promise<string> {
  const config = getGoogleConfig();
  if (!config) throw new GoogleDriveError('Accesso Google non configurato sul server');
  let refreshToken: string;
  try {
    refreshToken = decryptSecret(c.refreshTokenEnc);
  } catch {
    markRevoked('Token non più leggibile: ricollega Google Drive');
    throw new GoogleDriveError('Collegamento a Google Drive da rifare', 401);
  }
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    if (body.error === 'invalid_grant') {
      markRevoked('Accesso revocato o scaduto su Google: ricollega Google Drive');
      throw new GoogleDriveError('Collegamento a Google Drive da rifare', 401);
    }
    throw new GoogleDriveError(`Rinnovo token Google non riuscito (${res.status})`, res.status);
  }
  const expiresAt = new Date(Date.now() + (body.expires_in ?? 3600) * 1000).toISOString();
  const enc = encryptSecret(body.access_token);
  db.update(googleDriveConnection)
    .set({ accessTokenEnc: enc, accessTokenExpiresAt: expiresAt, updatedAt: new Date().toISOString() })
    .where(eq(googleDriveConnection.id, ORG))
    .run();
  c.accessTokenEnc = enc;
  c.accessTokenExpiresAt = expiresAt;
  return body.access_token;
}

async function accessToken(c: GoogleDriveConnection, force = false): Promise<string> {
  if (!force && c.accessTokenEnc && c.accessTokenExpiresAt && new Date(c.accessTokenExpiresAt).getTime() - Date.now() > 60_000) {
    try {
      return decryptSecret(c.accessTokenEnc);
    } catch {
      // si rinnova
    }
  }
  return refreshAccessToken(c);
}

async function driveFetch(c: GoogleDriveConnection, url: string, init: RequestInit = {}): Promise<Response> {
  const send = async (token: string) =>
    fetch(url, {
      ...init,
      headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  let res = await send(await accessToken(c));
  if (res.status === 401) res = await send(await accessToken(c, true));
  for (let i = 0; (res.status === 429 || res.status === 503) && i < 2; i++) {
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    res = await send(await accessToken(c));
  }
  return res;
}

async function driveJson<T>(c: GoogleDriveConnection, url: string, init: RequestInit = {}): Promise<T> {
  const res = await driveFetch(c, url, init);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new GoogleDriveError(`Google Drive ha risposto ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`, res.status);
  }
  return (await res.json()) as T;
}

export function folderUrl(id: string): string {
  return `https://drive.google.com/drive/folders/${id}`;
}

// ---------------------------------------------------------------------------
// Cartelle
// ---------------------------------------------------------------------------

/** La cartella esiste ancora (non cestinata)? */
async function folderAlive(c: GoogleDriveConnection, id: string | null): Promise<boolean> {
  if (!id) return false;
  const res = await driveFetch(c, `${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,trashed&supportsAllDrives=true`);
  if (res.status === 404) return false;
  if (!res.ok) throw new GoogleDriveError(`Google Drive ha risposto ${res.status}`, res.status);
  const f = (await res.json()) as { trashed?: boolean };
  return !f.trashed;
}

async function createFolder(c: GoogleDriveConnection, name: string, parent: string | null): Promise<string> {
  const f = await driveJson<{ id: string }>(c, `${DRIVE_API}/files?fields=id&supportsAllDrives=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: safeName(name), mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
  });
  return f.id;
}

function safeName(name: string): string {
  return (name || 'Senza nome').replace(/[\\/]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Senza nome';
}

async function ensureBaseFolders(c: GoogleDriveConnection): Promise<{ projects: string; contacts: string }> {
  let root = c.rootFolderId;
  if (!(await folderAlive(c, root))) {
    root = await createFolder(c, 'CRM', null);
    c.projectsFolderId = null;
    c.contactsFolderId = null;
  }
  let prj = c.projectsFolderId;
  if (!(await folderAlive(c, prj))) prj = await createFolder(c, 'Progetti', root);
  let con = c.contactsFolderId;
  if (!(await folderAlive(c, con))) con = await createFolder(c, 'Contatti', root);
  if (root !== c.rootFolderId || prj !== c.projectsFolderId || con !== c.contactsFolderId) {
    db.update(googleDriveConnection)
      .set({ rootFolderId: root, projectsFolderId: prj, contactsFolderId: con, updatedAt: new Date().toISOString() })
      .where(eq(googleDriveConnection.id, ORG))
      .run();
    Object.assign(c, { rootFolderId: root, projectsFolderId: prj, contactsFolderId: con });
  }
  return { projects: prj!, contacts: con! };
}

export function entityFolderName(type: DriveEntityType, id: string): string | null {
  if (type === 'project') {
    const p = db.select({ title: projects.title }).from(projects).where(eq(projects.id, id)).get();
    return p ? p.title : null;
  }
  if (type === 'lead') {
    const l = db.select({ c: leads.companyName, n: leads.contactName }).from(leads).where(eq(leads.id, id)).get();
    if (!l) return null;
    const n = l.n?.trim();
    return n && n.toLowerCase() !== l.c.trim().toLowerCase() ? `${n} · ${l.c}` : l.c;
  }
  const co = db.select({ name: companies.name }).from(companies).where(eq(companies.id, id)).get();
  return co ? co.name : null;
}

function storedFolder(type: DriveEntityType, id: string) {
  return db
    .select()
    .from(driveFolders)
    .where(and(eq(driveFolders.entityType, type), eq(driveFolders.entityId, id)))
    .get();
}

/** Cartella già creata per la scheda (senza crearla). */
export function existingFolderId(type: DriveEntityType, id: string): string | null {
  return storedFolder(type, id)?.folderId ?? null;
}

/** Cartella della scheda: la crea (con "CRM/Progetti" o "CRM/Contatti") se non c'è o è stata cestinata. */
export async function ensureEntityFolder(type: DriveEntityType, id: string): Promise<string> {
  const c = activeDriveConnection();
  if (!c) throw new GoogleDriveError('Google Drive non collegato');
  const row = storedFolder(type, id);
  if (row && (await folderAlive(c, row.folderId))) return row.folderId;
  const name = entityFolderName(type, id);
  if (!name) throw new GoogleDriveError('Scheda non trovata', 404);
  const base = await ensureBaseFolders(c);
  const folderId = await createFolder(c, name, type === 'project' ? base.projects : base.contacts);
  if (row) db.update(driveFolders).set({ folderId }).where(eq(driveFolders.id, row.id)).run();
  else
    db.insert(driveFolders)
      .values({ id: `drf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`, entityType: type, entityId: id, folderId, createdAt: new Date().toISOString() })
      .run();
  return folderId;
}

// ---------------------------------------------------------------------------
// File
// ---------------------------------------------------------------------------

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
  webViewLink: string | null;
  modifiedBy: string | null;
  /** Cartella, oppure scorciatoia a una cartella */
  isFolder: boolean;
  /** Per le scorciatoie: la cartella/il file a cui puntano */
  targetId: string | null;
}

const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

/** File e sottocartelle dentro la cartella (anche quelli messi direttamente da Drive). */
export async function listFolder(folderId: string): Promise<DriveFile[]> {
  const c = activeDriveConnection();
  if (!c) return [];
  const out: DriveFile[] = [];
  let pageToken = '';
  for (let page = 0; page < 5; page++) {
    const q = encodeURIComponent(`'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`);
    const fields = encodeURIComponent(
      'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,lastModifyingUser(displayName),shortcutDetails(targetId,targetMimeType))'
    );
    const data = await driveJson<{
      nextPageToken?: string;
      files: Array<{
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        modifiedTime?: string;
        webViewLink?: string;
        lastModifyingUser?: { displayName?: string };
        shortcutDetails?: { targetId?: string; targetMimeType?: string };
      }>;
    }>(
      c,
      `${DRIVE_API}/files?q=${q}&fields=${fields}&pageSize=200&orderBy=folder,modifiedTime desc&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
    );
    for (const f of data.files || []) {
      out.push({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        size: Number(f.size || 0),
        modifiedTime: f.modifiedTime || new Date(0).toISOString(),
        webViewLink: f.webViewLink || null,
        modifiedBy: f.lastModifyingUser?.displayName || null,
        isFolder: f.mimeType === FOLDER_MIME || (f.mimeType === SHORTCUT_MIME && f.shortcutDetails?.targetMimeType === FOLDER_MIME),
        targetId: f.mimeType === SHORTCUT_MIME ? f.shortcutDetails?.targetId || null : null,
      });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return out;
}

export interface DriveCrumb {
  /** id della voce come compare nell'elenco (cartella o scorciatoia) */
  id: string;
  name: string;
  /** cartella vera da elencare */
  folderId: string;
}

/**
 * Percorso di sottocartelle dentro la cartella della scheda. Ogni passo deve comparire
 * nell'elenco del passo prima: così dal CRM si entra solo in cartelle che stanno
 * (anche come scorciatoia) dentro quella della scheda, mai in altre parti del Drive.
 */
export async function resolveSubfolderPath(rootFolderId: string, path: string[]): Promise<DriveCrumb[]> {
  if (path.length > 10) throw new GoogleDriveError('Percorso troppo lungo', 400);
  const crumbs: DriveCrumb[] = [];
  let current = rootFolderId;
  for (const step of path) {
    const item = (await listFolder(current)).find((f) => f.id === step && f.isFolder);
    if (!item) throw new GoogleDriveError('Cartella non trovata in questa scheda', 404);
    const folderId = item.targetId || item.id;
    crumbs.push({ id: item.id, name: item.name, folderId });
    current = folderId;
  }
  return crumbs;
}

export async function uploadToFolder(
  folderId: string,
  file: { buffer: Buffer; name: string; mimeType: string }
): Promise<{ id: string; webViewLink: string | null }> {
  const c = activeDriveConnection();
  if (!c) throw new GoogleDriveError('Google Drive non collegato');
  const boundary = `crm${crypto.randomBytes(12).toString('hex')}`;
  const meta = JSON.stringify({ name: file.name, parents: [folderId] });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${file.mimeType}\r\n\r\n`),
    file.buffer,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  return driveJson<{ id: string; webViewLink?: string }>(
    c,
    `${UPLOAD_API}/files?uploadType=multipart&fields=id,webViewLink&supportsAllDrives=true`,
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: new Uint8Array(body) }
  ).then((r) => ({ id: r.id, webViewLink: r.webViewLink || null }));
}

export async function downloadFile(fileId: string): Promise<Buffer | null> {
  const c = activeDriveConnection();
  if (!c) throw new GoogleDriveError('Google Drive non collegato');
  const res = await driveFetch(c, `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GoogleDriveError(`Google Drive ha risposto ${res.status}`, res.status);
  return Buffer.from(await res.arrayBuffer());
}

/** Cestina un file creato dal CRM (resta recuperabile dal cestino di Drive per 30 giorni). */
export async function trashFile(fileId: string): Promise<boolean> {
  const c = activeDriveConnection();
  if (!c) return false;
  const res = await driveFetch(c, `${DRIVE_API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
  return res.ok || res.status === 404;
}

export const DRIVE_KEY_PREFIX = 'gdrive:';
export const isDriveKey = (key: string | null | undefined) => !!key && key.startsWith(DRIVE_KEY_PREFIX);
export const driveIdOf = (key: string) => key.slice(DRIVE_KEY_PREFIX.length);
