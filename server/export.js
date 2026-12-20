// Export: copy the box (or parts of it) to a flash drive, and render the
// household data as plain files people can open anywhere.
// Zero deps: walks the tree itself so it can report progress and resume.

import { readdir, stat, mkdir, copyFile, utimes, writeFile, statfs } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { inventory, notes, log, contacts, recipes, people, pets, radio } from './db.js';
import { medicationLines } from './household.js';
import { bundle } from './backup.js';

export const ROOT = new URL('../', import.meta.url).pathname;

// What can be exported. Paths are relative to ROOT.
export const PARTS = {
  data:    { title: 'Household data',   blurb: 'Family profiles and photos, inventory, contacts, recipes, notes, log. The irreplaceable part.', paths: ['data'] },
  guide:   { title: 'Guide articles',   blurb: 'The markdown guides, editable anywhere.', paths: ['content'] },
  files:   { title: 'Files',            blurb: 'Manuals, PDFs, maps, video from the Files area.', paths: ['files'], exclude: ['files/library'] },
  library: { title: 'Library archives', blurb: 'The big reference archives (WikiMed, Appropedia…). Several GB.', paths: ['files/library'] },
  app:     { title: 'The app itself',   blurb: 'Server code and scripts, so the drive can be plugged into any machine with Node and run.', paths: ['server', 'public', 'scripts', 'package.json', 'README.md', 'LICENSE', '.gitignore'] },
};

// ---------- drives ----------
export async function listDrives() {
  const candidates = [];
  const extra = (process.env.P52_EXPORT_DIRS || '').split(':').filter(Boolean);
  const scan = async (dir, depth = 0) => {
    let names = []; try { names = await readdir(dir); } catch { return; }
    for (const n of names) {
      if (n.startsWith('.')) continue;
      const p = path.join(dir, n);
      try { if ((await stat(p)).isDirectory()) { if (depth > 0) await scan(p, depth - 1); else candidates.push(p); } } catch {}
    }
  };
  if (process.platform === 'darwin') await scan('/Volumes');
  else { await scan('/media', 1); await scan('/mnt'); await scan('/run/media', 1); }
  candidates.push(...extra);
  const rootDev = (await stat('/')).dev;
  const out = [];
  for (const p of candidates) {
    try {
      const st = await stat(p);
      if (st.dev === rootDev && !extra.includes(p)) continue;       // the system disk itself
      const fs = await statfs(p);
      out.push({ path: p, name: path.basename(p), free: Number(fs.bavail) * Number(fs.bsize), total: Number(fs.blocks) * Number(fs.bsize) });
    } catch {}
  }
  return out;
}
export function isAllowedDest(dest, drives) {
  const d = path.resolve(dest);
  return drives.some(v => d === v.path || d.startsWith(v.path + path.sep));
}

// ---------- sizes ----------
async function walk(dir, exclude, onFile) {
  let entries; try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.gitignore') continue;
    const full = path.join(dir, e.name);
    if (exclude.some(x => full === x || full.startsWith(x + path.sep))) continue;
    if (e.isDirectory()) await walk(full, exclude, onFile);
    else if (e.isFile()) await onFile(full, await stat(full));
  }
}
export async function partSizes() {
  const out = {};
  for (const [k, p] of Object.entries(PARTS)) {
    let bytes = 0, files = 0;
    const ex = (p.exclude || []).map(x => path.join(ROOT, x));
    for (const rel of p.paths) {
      const full = path.join(ROOT, rel);
      try { const st = await stat(full); if (st.isFile()) { bytes += st.size; files++; continue; } } catch { continue; }
      await walk(full, ex, (f, st) => { bytes += st.size; files++; });
    }
    out[k] = { bytes, files };
  }
  return out;
}

// ---------- plain-file renderings of the database ----------
const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = (rows, cols) => [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\n') + '\n';
export const renderings = {
  'inventory.csv': () => csv(inventory.all(), ['category', 'name', 'qty', 'unit', 'each', 'each_unit', 'location', 'expires', 'notes', 'updated']),
  'contacts.csv':  () => csv(contacts.all(), ['name', 'role', 'phone', 'radio', 'address', 'notes']),
  'log.csv':       () => csv(log.recent(100000), ['at', 'entry']),
  'radio.csv':     () => csv(radio.all(), ['kind', 'name', 'freq', 'mode', 'offset', 'tone', 'callsign', 'location', 'schedule', 'notes']),
  'people.json':   () => JSON.stringify(people.all(), null, 2) + '\n',
  'people.md':     () => people.all().map(p => `# ${p.name}\n\n- DOB: ${p.dob}\n- Blood type: ${p.blood_type}\n- Weight: ${p.weight}\n- **Allergies:** ${p.allergies || 'none listed'}\n- Conditions: ${p.conditions}\n- Doctor: ${p.doctor}\n\n## Medications\n${medicationLines(p.medications).filter(Boolean).map(m => '- ' + m).join('\n') || '_none_'}\n\n## Notes\n${p.notes}\n`).join('\n---\n\n') || '_No profiles._\n',
  'pets.md':       () => pets.all().map(p => `# ${p.name}\n\n- ${[p.species, p.breed, p.sex].filter(Boolean).join(', ')}\n- DOB: ${p.dob}\n- Weight: ${p.weight}\n- Markings: ${p.markings}\n- Microchip: ${p.microchip}\n- **Allergies:** ${p.allergies || 'none listed'}\n- Conditions: ${p.conditions}\n- Vet: ${p.vet}\n- Feeding: ${p.feeding}\n\n## Medications\n${medicationLines(p.medications).filter(Boolean).map(m => '- ' + m).join('\n') || '_none_'}\n\n## Notes\n${p.notes}\n`).join('\n---\n\n') || '_No pets._\n',
  'notes.md':      () => notes.all().map(n => `# ${n.title}\n_${n.updated}_\n\n${n.body}\n`).join('\n---\n\n') || '_No notes._\n',
  'recipes.md':    () => recipes.all().map(r => { const f = recipes.get(r.id); return `# ${f.title}\n_${f.tags}_\n\n## Ingredients\n${f.ingredients.split('\n').filter(Boolean).map(i => '- ' + i).join('\n')}\n\n## Method\n${f.method}\n`; }).join('\n---\n\n') || '_No recipes._\n',
};
export const renderingMime = n => n.endsWith('.csv') ? 'text/csv; charset=utf-8' : n.endsWith('.json') ? 'application/json' : 'text/markdown; charset=utf-8';

// ---------- the copy job ----------
export const job = { running: false, phase: '', dest: '', parts: [], total: 0, done: 0, files: 0, filesDone: 0, current: '', errors: [], startedAt: null, finishedAt: null };

export async function startExport(dest, partKeys) {
  if (job.running) throw new Error('An export is already running');
  const parts = partKeys.filter(k => PARTS[k]);
  if (!parts.length) throw new Error('Nothing selected');
  Object.assign(job, { running: true, phase: 'measuring', dest, parts, total: 0, done: 0, files: 0, filesDone: 0, current: '', errors: [], startedAt: new Date().toISOString(), finishedAt: null });
  (async () => {
    try {
      const target = path.join(dest, 'Project52');
      const plan = [];  // { src, rel, size, mtime }
      for (const k of parts) {
        const p = PARTS[k]; const ex = (p.exclude || []).map(x => path.join(ROOT, x));
        for (const rel of p.paths) {
          const full = path.join(ROOT, rel);
          try { const st = await stat(full); if (st.isFile()) { plan.push({ src: full, rel, size: st.size, mtime: st.mtime }); continue; } } catch { continue; }
          await walk(full, ex, (f, st) => { plan.push({ src: f, rel: path.relative(ROOT, f), size: st.size, mtime: st.mtime }); });
        }
      }
      job.total = plan.reduce((a, f) => a + f.size, 0); job.files = plan.length; job.phase = 'copying';
      for (const f of plan) {
        const out = path.join(target, f.rel);
        job.current = f.rel;
        try {
          await mkdir(path.dirname(out), { recursive: true });
          let skip = false;
          try { const o = await stat(out); skip = o.size === f.size && Math.abs(o.mtimeMs - f.mtime.getTime()) < 2000; } catch {}
          if (!skip) { await copyFile(f.src, out); await utimes(out, f.mtime, f.mtime); }
        } catch (e) { job.errors.push(`${f.rel}: ${e.message}`); }
        job.done += f.size; job.filesDone++;
      }
      // plain-file renderings + a note on the drive
      job.phase = 'writing exports';
      if (parts.includes('data')) {
        const ex = path.join(target, 'exports'); await mkdir(ex, { recursive: true });
        for (const [name, fn] of Object.entries(renderings)) await writeFile(path.join(ex, name), fn());
        try { const b = await bundle(); await writeFile(path.join(target, b.name), b.data); } catch (e) { job.errors.push('backup file: ' + e.message); }
      }
      await writeFile(path.join(target, 'READ-ME-FIRST.txt'),
`Project 52 — exported ${new Date().toISOString()} from ${os.hostname()}
Parts: ${parts.join(', ')}

To run this copy on any computer with Node.js 22+ installed:
    cd Project52
    node server/index.js
then open http://localhost:8080 in a browser.

project52-backup-DATE.zip   the whole household in one file (restore it from Settings -> Backup on any box)
exports/   plain CSV / Markdown / JSON copies of the household data (open in any editor)
data/      the live database and photos (restore by copying this folder back)
content/   guide articles (markdown)
files/     manuals, maps, library archives
`);
      job.phase = 'done';
    } catch (e) { job.errors.push(e.message); job.phase = 'failed'; }
    finally { job.running = false; job.finishedAt = new Date().toISOString(); job.current = ''; }
  })();
}

// Streams a .tgz of the selected parts (for phones / laptops without a drive).
export function tarStream(partKeys) {
  const parts = partKeys.filter(k => PARTS[k]);
  const args = ['-czf', '-', '-C', ROOT];
  for (const k of parts) for (const x of PARTS[k].exclude || []) args.push('--exclude', x);
  for (const k of parts) args.push(...PARTS[k].paths);
  return spawn('tar', args, { stdio: ['ignore', 'pipe', 'pipe'] });
}
