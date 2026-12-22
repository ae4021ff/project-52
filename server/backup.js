// Backups and box-to-box mirroring. A backup is one JSON file with every household table plus the photo
// file names; photos are copied alongside. Nightly local backups go to data/backups/; a mirror pulls another
// box's backup over the LAN into data/mirrors/ so one dead SD card does not take the household with it.
import { readdir, mkdir, writeFile, readFile, unlink, copyFile, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto';
import { zip, unzip } from './zip.js';
import { db, people, inventory, notes, log, contacts, recipes, tasks, radio, favorites, settings } from './db.js';

export const ROOT = new URL('../', import.meta.url).pathname;
const DATA = path.join(ROOT, 'data'), BACKUPS = path.join(DATA, 'backups'), MIRRORS = path.join(DATA, 'mirrors'), PHOTOS = path.join(DATA, 'photos');
const TABLES = ['people', 'pets', 'inventory', 'notes', 'log', 'contacts', 'recipes', 'tasks', 'events', 'radio', 'favorites', 'settings', 'chat_users', 'chat_messages', 'chat_reads', 'plans', 'plan_fields', 'plan_steps', 'plan_items'];

export async function snapshot() {
  const out = { format: 'p52-backup-1', at: new Date().toISOString(), host: os.hostname(), tables: {}, photos: [] };
  for (const t of TABLES) out.tables[t] = db.prepare(`SELECT * FROM ${t}`).all().map(r => ({ ...r }));
  try { out.photos = (await readdir(PHOTOS)).filter(f => /^[a-f0-9]+\.[a-z]+$/i.test(f)); } catch {}
  return out;
}

export async function writeLocal() {
  await mkdir(BACKUPS, { recursive: true });
  const snap = await snapshot(); const name = `p52-${snap.at.slice(0, 10)}.json`;
  await writeFile(path.join(BACKUPS, name), JSON.stringify(snap));
  const dir = path.join(BACKUPS, 'photos'); await mkdir(dir, { recursive: true });
  for (const f of snap.photos) await copyFile(path.join(PHOTOS, f), path.join(dir, f)).catch(() => {});
  // keep the last 14 days
  const files = (await readdir(BACKUPS)).filter(f => /^p52-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 14))) await unlink(path.join(BACKUPS, f)).catch(() => {});
  return name;
}

export async function list() {
  const read = async (dir, re) => { try { const out = []; for (const f of (await readdir(dir)).filter(f => re.test(f)).sort().reverse()) { const st = await stat(path.join(dir, f)); let meta = {}; try { const j = JSON.parse(await readFile(path.join(dir, f), 'utf8')); meta = { at: j.at, host: j.host, people: (j.tables.people || []).length, items: (j.tables.inventory || []).length }; } catch {} out.push({ file: f, dir: path.basename(dir), size: st.size, ...meta }); } return out; } catch { return []; } };
  return { local: await read(BACKUPS, /^p52-.*\.json$/), mirrors: await read(MIRRORS, /\.json$/) };
}

// Pull another box's backup over the network. url like http://p52.local or http://10.52.0.1 ; pin if that box is locked.
export async function pullMirror(url, pin = '') {
  const base = url.replace(/\/+$/, '');
  const r = await fetch(`${base}/api/backup.json${pin ? '?pin=' + encodeURIComponent(pin) : ''}`, { signal: AbortSignal.timeout(60000) });
  if (r.status === 401) throw new Error('That box is locked with a PIN; enter its PIN below.');
  if (!r.ok) throw new Error(`${base} answered ${r.status}`);
  const snap = await r.json(); if (snap.format !== 'p52-backup-1') throw new Error('That is not a Project 52 box.');
  await mkdir(MIRRORS, { recursive: true });
  const name = `${(snap.host || 'box').replace(/[^a-z0-9.-]/gi, '_')}.json`;
  await writeFile(path.join(MIRRORS, name), JSON.stringify(snap));
  const dir = path.join(MIRRORS, 'photos'); await mkdir(dir, { recursive: true });
  for (const f of snap.photos || []) { try { const pr = await fetch(`${base}/photos/${f}${pin ? '?pin=' + encodeURIComponent(pin) : ''}`, { signal: AbortSignal.timeout(30000) }); if (pr.ok) await writeFile(path.join(dir, f), Buffer.from(await pr.arrayBuffer())); } catch {} }
  return { name, at: snap.at, host: snap.host, people: snap.tables.people.length };
}

// Replace this box's household with a backup. Caller has already demanded the typed word.
export async function restore(file) {
  const dir = file.startsWith('mirror:') ? MIRRORS : BACKUPS; const f = path.basename(file.replace(/^mirror:/, ''));
  const snap = JSON.parse(await readFile(path.join(dir, f), 'utf8'));
  return applySnapshot(snap, async p => { try { return await readFile(path.join(dir, 'photos', p)); } catch { return null; } });
}

// ---- One-file backup: a zip holding household.json and the photos, optionally sealed with a passphrase. ----
// Plain:  project52-backup-DATE.zip         (opens in any file manager; household.json is readable JSON)
// Sealed: project52-backup-DATE.p52         ('P52SEAL1' + 16-byte salt + 12-byte nonce + 16-byte tag + AES-256-GCM ciphertext of that zip)
const MAGIC = Buffer.from('P52SEAL1');
const keyFor = (pass, salt) => scryptSync(String(pass).normalize('NFKC'), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
export async function bundle({ passphrase = '' } = {}) {
  const snap = await snapshot();
  const entries = [{ name: 'household.json', data: Buffer.from(JSON.stringify(snap, null, 1)) },
    { name: 'README.txt', data: Buffer.from(`Project 52 household backup, taken ${snap.at} on ${snap.host}.\n\nhousehold.json holds every record (family, pets, inventory, notes, log, contacts, recipes, tasks, radio, plans, chat, settings).\nphotos/ holds the profile pictures it refers to.\n\nTo restore: Settings -> Backup -> Restore from a file, on any Project 52 box.\n`) }];
  for (const f of snap.photos) { try { entries.push({ name: 'photos/' + f, data: await readFile(path.join(PHOTOS, f)), store: true }); } catch {} }
  const z = zip(entries, new Date(snap.at));
  const stamp = snap.at.slice(0, 10);
  if (!passphrase) return { name: `project52-backup-${stamp}.zip`, type: 'application/zip', data: z, at: snap.at, people: snap.tables.people.length };
  const salt = randomBytes(16), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyFor(passphrase, salt), iv);
  const body = Buffer.concat([c.update(z), c.final()]);
  return { name: `project52-backup-${stamp}.p52`, type: 'application/octet-stream', data: Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]), at: snap.at, people: snap.tables.people.length, sealed: true };
}
export const isSealed = buf => Buffer.isBuffer(buf) && buf.length > 52 && buf.subarray(0, 8).equals(MAGIC);
export function unseal(buf, passphrase) {
  if (!passphrase) throw new Error('This backup is sealed with a passphrase. Enter it to restore.');
  const salt = buf.subarray(8, 24), iv = buf.subarray(24, 36), tag = buf.subarray(36, 52), body = buf.subarray(52);
  const d = createDecipheriv('aes-256-gcm', keyFor(passphrase, salt), iv); d.setAuthTag(tag);
  try { return Buffer.concat([d.update(body), d.final()]); } catch { throw new Error('Wrong passphrase, or the file is damaged.'); }
}
// Restore from an uploaded one-file backup (zip or sealed). Also accepts a bare household.json.
export async function restoreBundle(buf, passphrase = '') {
  if (isSealed(buf)) buf = unseal(buf, passphrase);
  let snap, files = new Map();
  if (buf.length > 1 && buf[0] === 0x7b) { try { snap = JSON.parse(buf.toString('utf8')); } catch { throw new Error('Not a Project 52 backup.'); } }
  else {
    try { files = unzip(buf); } catch (e) { throw new Error(/zip/i.test(e.message) ? 'That is not a Project 52 backup file (expected the .zip or .p52 the Backup card produces).' : e.message); }
    const j = files.get('household.json') || [...files.entries()].find(([n]) => n.endsWith('/household.json'))?.[1];
    if (!j) throw new Error('That zip has no household.json in it: not a Project 52 backup.');
    try { snap = JSON.parse(j.toString('utf8')); } catch { throw new Error('household.json in that backup is damaged.'); }
  }
  return applySnapshot(snap, async p => files.get('photos/' + p) || [...files.entries()].find(([n]) => n.endsWith('/photos/' + p))?.[1] || null);
}

async function applySnapshot(snap, photo) {
  if (!snap || snap.format !== 'p52-backup-1' || !snap.tables) throw new Error('Not a Project 52 backup.');
  db.exec('BEGIN');
  try {
    for (const t of TABLES) {
      db.exec(`DELETE FROM ${t}`);
      const rows = snap.tables[t] || []; if (!rows.length) continue;
      // Insert only the columns the row actually has, so a backup from an older version gets the defaults for new columns
      // (and columns this version no longer has are ignored).
      const known = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name)); const stmts = new Map();
      for (const r of rows) {
        const cols = Object.keys(r).filter(c => known.has(c) && r[c] !== undefined); if (!cols.length) continue;
        const key = cols.join(','); let ins = stmts.get(key); if (!ins) stmts.set(key, ins = db.prepare(`INSERT INTO ${t} (${key}) VALUES (${cols.map(() => '?').join(',')})`));
        ins.run(...cols.map(c => r[c]));
      }
    }
    for (const ft of ['notes_fts', 'contacts_fts', 'recipes_fts', 'people_fts']) { try { db.exec(`INSERT INTO ${ft}(${ft}) VALUES ('rebuild')`); } catch {} }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  await mkdir(PHOTOS, { recursive: true });
  for (const p of snap.photos || []) { if (!/^[a-f0-9]+\.[a-z]+$/i.test(p)) continue; const b = await photo(p); if (b) await writeFile(path.join(PHOTOS, p), b).catch(() => {}); }
  return { at: snap.at, host: snap.host, people: (snap.tables.people || []).length };
}

// Nightly: local backup, and a mirror pull if one is configured.
export function startNightly({ everyMs = 24 * 3600 * 1000, firstDelayMs = 90 * 1000 } = {}) {
  const run = async () => {
    try { console.log('[p52] nightly backup:', await writeLocal()); } catch (e) { console.warn('[p52] backup failed:', e.message); }
    const url = (settings.get('mirror_url') || '').trim();
    if (url) { try { const r = await pullMirror(url, settings.get('mirror_pin') || ''); console.log('[p52] mirrored', r.host, 'from', url); } catch (e) { console.warn('[p52] mirror pull failed:', e.message); } }
  };
  setTimeout(run, firstDelayMs).unref(); setInterval(run, everyMs).unref();
}
