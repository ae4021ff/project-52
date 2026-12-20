// Backups and box-to-box mirroring. A backup is one JSON file with every household table plus the photo
// file names; photos are copied alongside. Nightly local backups go to data/backups/; a mirror pulls another
// box's backup over the LAN into data/mirrors/ so one dead SD card does not take the household with it.
import { readdir, mkdir, writeFile, readFile, unlink, copyFile, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { db, people, inventory, notes, log, contacts, recipes, tasks, radio, favorites, settings } from './db.js';

export const ROOT = new URL('../', import.meta.url).pathname;
const DATA = path.join(ROOT, 'data'), BACKUPS = path.join(DATA, 'backups'), MIRRORS = path.join(DATA, 'mirrors'), PHOTOS = path.join(DATA, 'photos');
const TABLES = ['people', 'pets', 'inventory', 'notes', 'log', 'contacts', 'recipes', 'tasks', 'radio', 'favorites', 'settings', 'chat_users', 'chat_messages', 'chat_reads', 'plans', 'plan_fields', 'plan_steps', 'plan_items'];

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
  if (snap.format !== 'p52-backup-1') throw new Error('Not a Project 52 backup.');
  db.exec('BEGIN');
  try {
    for (const t of TABLES) {
      db.exec(`DELETE FROM ${t}`);
      const rows = snap.tables[t] || []; if (!rows.length) continue;
      const cols = db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
      const ins = db.prepare(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
      for (const r of rows) ins.run(...cols.map(c => r[c] === undefined ? null : r[c]));
    }
    for (const ft of ['notes_fts', 'contacts_fts', 'recipes_fts', 'people_fts']) { try { db.exec(`INSERT INTO ${ft}(${ft}) VALUES ('rebuild')`); } catch {} }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  await mkdir(PHOTOS, { recursive: true });
  for (const p of snap.photos || []) await copyFile(path.join(dir, 'photos', p), path.join(PHOTOS, p)).catch(() => {});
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
