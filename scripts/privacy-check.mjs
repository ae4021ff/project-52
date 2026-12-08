#!/usr/bin/env node
// Privacy gate: nothing personal leaves this box in a git commit.
//   node scripts/privacy-check.mjs            checks everything git would publish (tracked + unignored files)
//   node scripts/privacy-check.mjs --staged   checks only what's staged (used by the pre-commit hook)
// It reads the household's own data from data/p52.db (names, phones, addresses, location, callsigns…) and
// refuses if any of it appears in the files, and it refuses private file types (databases, photos, archives).
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const staged = process.argv.includes('--staged');
const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

const problems = [];
const note = (file, what) => problems.push(`${file}: ${what}`);

// 1. .gitignore must cover the private folders
const ignore = existsSync(path.join(ROOT, '.gitignore')) ? readFileSync(path.join(ROOT, '.gitignore'), 'utf8') : '';
for (const must of ['data/', 'files/*', 'tools/', 'public/vendor/']) if (!ignore.split('\n').some(l => l.trim() === must)) note('.gitignore', `must contain the line "${must}"`);

// 2. The files that would be published
let files;
try {
  files = staged ? git(['diff', '--cached', '--name-only', '--diff-filter=ACMR']).split('\n')
                 : [...new Set([...git(['ls-files']).split('\n'), ...git(['ls-files', '--others', '--exclude-standard']).split('\n')])];
} catch (e) { console.error('not a git repository (run git init first)'); process.exit(2); }
files = files.filter(Boolean);

// 3. File types and paths that are private by nature
const PRIVATE_PATH = /^(data\/|files\/(?!README\.md$|\.gitkeep$)|tools\/|public\/vendor\/)/;
const PRIVATE_EXT = /\.(db|db-wal|db-shm|sqlite|zim|pmtiles|part|tgz|zip|jpg|jpeg|png|heic|webp|gif|mp4|mov|pdf|csv|log)$/i;
const ALLOWED_BINARY = new Set(['public/hero.jpg', 'public/icon-192.png', 'public/icon-512.png']);
for (const f of files) {
  if (PRIVATE_PATH.test(f)) note(f, 'private folder (household data, archives, photos) — must never be committed');
  else if (PRIVATE_EXT.test(f) && !ALLOWED_BINARY.has(f)) note(f, 'private or bulky file type');
}

// 4. Patterns that look like personal data
const PATTERNS = [
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, 'email address'],
  [/(?<![\d.])(?:\+?\d{1,2}[\s.-])?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\d.])/g, 'phone number'],
  [/(?<![\d.])(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}(?![\d.])/g, 'private IP address'],
  [/(?<![\d.])-?(?:[1-8]?\d)\.\d{4,}\s*,\s*-?(?:1[0-7]\d|\d{1,2})\.\d{4,}(?![\d.])/g, 'coordinate pair'],
  [/\b[A-Z][A-Za-z]+-?MacBook|\bDESKTOP-[A-Z0-9]{6,}\b/g, 'computer name'],
];
// ...plus the household's real data, pulled from the local database
const terms = [];
try {
  const { DatabaseSync } = await import('node:sqlite');
  const dbPath = path.join(ROOT, 'data', 'p52.db');
  if (existsSync(dbPath)) {
    const d = new DatabaseSync(dbPath, { readOnly: true });
    const add = (v, label) => { for (const w of String(v || '').split(/[\n,;/()]+/)) { const t = w.trim(); if (t.length >= 4 && !/^\d+$/.test(t) && !/^(none|unknown|n\/a)$/i.test(t)) terms.push([t, label]); } };
    for (const r of d.prepare("SELECT key, value FROM settings WHERE key IN ('household_name','location_name','lat','lon','repo')").all()) if (r.key !== 'repo') add(r.value, 'setting ' + r.key);
    for (const r of d.prepare('SELECT name, doctor, notes, conditions, allergies, medications FROM people').all()) { add(r.name, 'family name'); add(r.doctor, 'doctor'); add(r.notes, 'profile notes'); add(r.conditions, 'condition'); add(r.allergies, 'allergy'); }
    for (const r of d.prepare('SELECT name, phone, address, radio, notes FROM contacts').all()) { add(r.name, 'contact'); add(r.phone, 'contact phone'); add(r.address, 'address'); add(r.radio, 'contact radio'); }
    for (const r of d.prepare('SELECT callsign, location, name FROM radio').all()) { add(r.callsign, 'callsign'); add(r.location, 'radio location'); }
    for (const r of d.prepare('SELECT title FROM notes').all()) add(r.title, 'note title');
    d.close();
  }
} catch (e) { console.error('warning: could not read the household database:', e.message); }
const GENERIC = new Set(['town', 'region', 'country', 'shutoffs', 'shutoffs (fill me in)', 'fill me in', 'household', 'family', 'penicillin', 'diabetes', 'type 2 diabetes', 'high blood pressure', 'asthma']);
const realTerms = terms.filter(([t]) => !GENERIC.has(t.toLowerCase()) && !/^(metformin|lisinopril|insulin|salbutamol|ibuprofen|paracetamol|aspirin)\b/i.test(t));

const TEXT = /\.(js|mjs|md|json|sh|css|svg|html|txt|yml|yaml|toml)$/i;
for (const f of files) {
  if (!TEXT.test(f)) continue;
  let text; try { text = staged ? git(['show', ':' + f]) : readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
  if (f === 'scripts/privacy-check.mjs' || f === 'public/CREDITS.md') continue;
  for (const [re, label] of PATTERNS) for (const m of text.matchAll(re)) {
    if (label === 'email address' && /noreply@|example\.com|contact: none/.test(m[0])) continue;
    if (label === 'private IP address' && /10\.52\.0\.1/.test(m[0])) continue;   // the hotspot address the installer documents
    note(f, `${label}: "${m[0]}"`);
  }
  const lower = text.toLowerCase();
  for (const [t, label] of realTerms) if (lower.includes(t.toLowerCase())) note(f, `contains ${label} from this box's database: "${t}"`);
}

if (problems.length) {
  console.error(`\n✗ PRIVACY CHECK FAILED — ${problems.length} problem(s). Nothing was committed.\n`);
  for (const p of [...new Set(problems)].slice(0, 60)) console.error('  ' + p);
  console.error('\nRemove the personal data or keep the file out of git, then try again.');
  process.exit(1);
}
console.log(`✓ privacy check passed: ${files.length} file(s)${realTerms.length ? `, scanned against ${realTerms.length} term(s) from the household database` : ''}, no personal data found.`);
