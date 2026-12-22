// One index for everything. SQLite FTS5 (porter stemming, so "bleed" finds
// "bleeding") in data/index.db — derived data, rebuilt on demand.
//
// Sources: guide articles (full text), library archives (title + lead text of
// every document, indexed in the background), and household records.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { inventory, notes, log, contacts, recipes, people, pets, radio, tasks, events } from './db.js';

const DATA_DIR = new URL('../data/', import.meta.url).pathname;
mkdirSync(DATA_DIR, { recursive: true });
export const idx = new DatabaseSync(DATA_DIR + 'index.db');
idx.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = OFF;`);
// Schema v2 adds a body-length column (stub detection). Older index files are rebuilt from scratch.
try { idx.exec('SELECT len FROM docs LIMIT 1'); } catch { idx.exec('DROP TABLE IF EXISTS docs; DROP TABLE IF EXISTS indexed_archives;'); console.log('[p52] search index schema changed; rebuilding'); }
idx.exec(`
  CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(
    title, body, source UNINDEXED, ref UNINDEXED, kind UNINDEXED, url UNINDEXED, len UNINDEXED,
    tokenize = 'porter unicode61'
  );
  CREATE TABLE IF NOT EXISTS indexed_archives (name TEXT PRIMARY KEY, size INTEGER, docs INTEGER, at TEXT);
`);

const LABELS = { guide: 'Guide', library: 'Library', notes: 'Note', recipes: 'Recipe', contacts: 'Contact', people: 'Family', inventory: 'Inventory', log: 'Log', radio: 'Radio' };

// ---------- helpers ----------
export function htmlToText(html, max = 3000) {
  let s = html.replace(/<(script|style|noscript|svg|table)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|br|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  return s.length > max ? s.slice(0, max) : s;
}

const del = idx.prepare('DELETE FROM docs WHERE source = ?');
const delOne = idx.prepare('DELETE FROM docs WHERE source = ? AND ref = ?');
const ins0 = idx.prepare('INSERT INTO docs (title, body, source, ref, kind, url, len) VALUES (?, ?, ?, ?, ?, ?, ?)');
const ins = { run: (title, body, source, ref, kind, url) => ins0.run(title, body, source, ref, kind, url, (body || '').length) };
const tx = fn => { idx.exec('BEGIN'); try { fn(); idx.exec('COMMIT'); } catch (e) { idx.exec('ROLLBACK'); throw e; } };

// ---------- guide ----------
export function indexGuide(pages, sections) {
  tx(() => {
    del.run('guide');
    for (const p of pages) ins.run(p.title, p.description + '\n' + p.text, 'guide', `${p.section}/${p.slug}`, sections[p.section]?.title || p.section, `/${p.section}/${p.slug}`);
  });
}

// ---------- household records (small; rebuild wholesale after any write) ----------
export function indexRecords() {
  tx(() => {
    for (const s of ['notes', 'recipes', 'contacts', 'people', 'pets', 'inventory', 'log', 'radio', 'tasks', 'events']) del.run(s);
    for (const r of radio.all()) ins.run(r.name, `${r.freq}\n${r.callsign}\n${r.location}\n${r.schedule}\n${r.notes}`, 'radio', String(r.id), 'Radio', `/radio/${r.id}`);
    for (const n of notes.all()) ins.run(n.title, n.body, 'notes', String(n.id), 'Note', `/notes/${n.id}`);
    for (const r of recipes.all()) { const f = recipes.get(r.id); ins.run(f.title, `${f.tags}\n${f.ingredients}\n${f.method}`, 'recipes', String(f.id), 'Recipe', `/recipes/${f.id}`); }
    for (const c of contacts.all()) ins.run(c.name, `${c.role}\n${c.skills || ''}\n${c.phone}\n${c.radio}\n${c.address}\n${c.notes}`, 'contacts', String(c.id), 'Contact', `/contacts/${c.id}`);
    for (const p of people.all()) ins.run(p.name, `${p.allergies}\n${p.conditions}\n${p.medications}\n${p.doctor}\n${p.skills || ''}\n${p.notes}`, 'people', String(p.id), 'Family', `/people/${p.id}`);
    for (const p of pets.all()) ins.run(p.name, `${p.species}\n${p.breed}\n${p.allergies}\n${p.conditions}\n${p.medications}\n${p.vet}\n${p.feeding}\n${p.microchip}\n${p.notes}`, 'pets', String(p.id), 'Pet', `/pets/${p.id}`);
    for (const t of tasks.all()) ins.run(t.title, `${t.owner}\n${t.due || ''}\n${t.notes}\n${t.done ? 'done' : 'open'}`, 'tasks', String(t.id), 'Task', `/tasks`);
    for (const e of events.all()) ins.run(e.title, `${e.date}\n${e.who}\n${e.notes}\n${e.repeat}`, 'events', String(e.id), 'Calendar', `/calendar?m=${e.date.slice(0, 7)}`);
    for (const i of inventory.all()) ins.run(i.name, `${i.category}\n${i.location}\n${i.notes}`, 'inventory', String(i.id), 'Inventory', `/inventory`);
    for (const l of log.recent(5000)) ins.run(l.at, l.entry, 'log', String(l.id), 'Log', `/log`);
  });
}

// ---------- library (background job) ----------
export const libJob = { running: false, archive: '', done: 0, total: 0, queue: [], errors: [] };

export function archiveIndexed(z) {
  const r = idx.prepare('SELECT size FROM indexed_archives WHERE name = ?').get(z.name);
  return r && r.size === z.size;
}

export async function indexLibrary(zims) {
  // drop index rows for archives that were removed or renamed
  const present = new Set(zims.map(z => z.name));
  for (const r of idx.prepare('SELECT name FROM indexed_archives').all()) if (!present.has(r.name)) { forgetArchive(r.name); console.log(`[p52] dropped index for ${r.name}`); }
  for (const z of zims) if (!archiveIndexed(z) && !libJob.queue.includes(z)) libJob.queue.push(z);
  if (libJob.running) return;
  libJob.running = true;
  try {
    while (libJob.queue.length) {
      const z = libJob.queue.shift();
      libJob.archive = z.title; libJob.done = 0; libJob.total = z.titles.length;
      const t0 = Date.now();
      try {
        tx(() => { idx.prepare('DELETE FROM docs WHERE source = ? AND ref LIKE ?').run('library', z.name + '/%'); });
        // Group by cluster so each cluster is decompressed once.
        const byCluster = new Map();
        for (const t of z.titles) { const e = z.entries[t.i]; const c = e.redirect !== undefined ? null : e.cluster; if (c === null) continue; (byCluster.get(c) || byCluster.set(c, []).get(c)).push({ t, e }); }
        const clusters = [...byCluster.keys()].sort((a, b) => a - b);
        let batch = [];
        const flush = () => { if (!batch.length) return; const rows = batch; batch = []; tx(() => { for (const r of rows) ins.run(...r); }); };
        for (const c of clusters) {
          let cl; try { cl = z.getCluster(c); } catch (e) { libJob.errors.push(`${z.name} cluster ${c}: ${e.message}`); continue; }
          for (const { t, e } of byCluster.get(c)) {
            const data = cl.data.subarray(cl.offs[e.blob], cl.offs[e.blob + 1]);
            const text = e.mime.startsWith('text/html') ? htmlToText(data.toString('utf8')) : '';
            batch.push([t.t, text, 'library', `${z.name}/${e.ns}/${e.url}`, z.title, `/library/${z.name}/${encodeURI(e.ns + '/' + e.url)}`]);
            libJob.done++;
          }
          if (batch.length >= 150) { flush(); await new Promise(r => setTimeout(r, 5)); }   // let requests through
        }
        flush();
        idx.prepare('INSERT OR REPLACE INTO indexed_archives (name, size, docs, at) VALUES (?, ?, ?, datetime(\'now\'))').run(z.name, z.size, z.titles.length);
        console.log(`[p52] indexed ${z.title}: ${z.titles.length.toLocaleString()} docs in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      } catch (e) { libJob.errors.push(`${z.name}: ${e.message}`); console.warn('[p52] index error', z.name, e); }
    }
  } finally { libJob.running = false; libJob.archive = ''; }
}

export function forgetArchive(name) { tx(() => { idx.prepare('DELETE FROM docs WHERE source = ? AND ref LIKE ?').run('library', name + '/%'); idx.prepare('DELETE FROM indexed_archives WHERE name = ?').run(name); }); }

// ---------- query ----------
function ftsTerms(q) { return q.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean); }
// each term must appear (AND); allow prefix so "generat" finds generator
// Prefix-match only the last term, and only when it's long enough to be a partial word ("generat" -> generator) — short tokens like GMRS must match whole.
function ftsQuery(q, col = '') { const t = ftsTerms(q); return t.length ? t.map((x, i) => `${col}"${x}"${i === t.length - 1 && x.length >= 6 ? '*' : ''}`).join(' ') : null; }

const SEARCH = idx.prepare(`
  SELECT title, source, ref, kind, url, len,
         snippet(docs, 1, '<mark>', '</mark>', '…', 22) AS snippet,
         bm25(docs, 2.0, 1.0) AS score
  FROM docs WHERE docs MATCH ?
  ORDER BY score LIMIT ?`);
// Title-only pass so an exactly-titled document is never lost below the body-match cutoff.
const SEARCH_TITLE = idx.prepare(`
  SELECT title, source, ref, kind, url, len,
         snippet(docs, 1, '<mark>', '</mark>', '…', 22) AS snippet,
         bm25(docs, 12.0, 1.0) AS score
  FROM docs WHERE docs MATCH ? AND source = 'library'
  ORDER BY length(title) LIMIT ?`);
// Body search over everything that isn't the library, so a guide article is never cut off by 100k library docs.
const SEARCH_OWN = idx.prepare(`
  SELECT title, source, ref, kind, url, len,
         snippet(docs, 1, '<mark>', '</mark>', '…', 22) AS snippet,
         bm25(docs, 2.0, 1.0) AS score
  FROM docs WHERE docs MATCH ? AND source != 'library'
  ORDER BY score LIMIT 25`);
// ...and the same over everything that isn't the library (small tables: guide, notes, recipes, people…)
const SEARCH_TITLE_OWN = idx.prepare(`
  SELECT title, source, ref, kind, url, len,
         snippet(docs, 1, '<mark>', '</mark>', '…', 22) AS snippet,
         bm25(docs, 12.0, 1.0) AS score
  FROM docs WHERE docs MATCH ? AND source != 'library'
  ORDER BY length(title) LIMIT ?`);

// crude stemmer for title comparison: burns/burn, bleeding/bleed, filters/filter
const stem = w => w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w.replace(/s$/, '');
const tokens = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem);
const DEMOTE = /\((disambiguation|album|song|film|band|novel|tv series|video game)\)/i;
// Source priority: what you wrote > the guide > the library
const PRIO = { people: 0, notes: 1, radio: 1, guide: 2, recipes: 3, contacts: 4, inventory: 5, library: 6, log: 7 };

function titleMatch(title, qTokens) {
  const t = tokens(title);
  if (!t.length || !qTokens.length) return 0;
  const same = t.length === qTokens.length && t.every((w, i) => w === qTokens[i]);
  if (same) return 3;
  const starts = qTokens.every((w, i) => t[i] === w);
  if (starts) return 2;
  const all = qTokens.every(w => t.includes(w));
  if (all) return 1;
  const prefix = qTokens.every(w => t.some(x => x.startsWith(w)));
  return prefix ? 0.5 : 0;
}

const STOP = new Set('a an and are as at be but by can could do does for from had has have how i if in into is it its me my of on or our per should so some than that the their them then there these they this to was we what when where which who why will with would you your get got need needs want wants'.split(' '));
// Question -> keywords: drop stopwords; for retrieval we'd rather match some terms than none.
export function keywords(q) { return ftsTerms(q).filter(t => !STOP.has(t) && t.length > 1); }

export function search(q, limit = 60, { any = false } = {}) {
  if (any) {
    const kw = keywords(q);
    if (!kw.length) return { q, top: null, results: [], counts: {} };
    // A guide article whose short title IS one of the keywords ("burn" -> Burns) goes first, whatever else matches.
    const titleHits = [];
    const GENERIC = new Set(['keep', 'keeping', 'make', 'making', 'take', 'find', 'give', 'help', 'know', 'long', 'much', 'many', 'good', 'best', 'right', 'safe', 'start', 'stop', 'use', 'using', 'run', 'running', 'home', 'house', 'family', 'people', 'person', 'someone', 'thing', 'things', 'time', 'week', 'month', 'first', 'last']);
    for (const k of kw) {
      if (k.length < 4 || GENERIC.has(k)) continue;
      const r1 = search(k, 10);
      for (const x of [r1.top, ...r1.results].filter(Boolean)) if (x.source === 'guide' && x.exact >= 2 && tokens(x.title).length <= 3) titleHits.push(x);
    }
    let base = search(kw.join(' '), limit);
    if (!base.top && !base.results.length && kw.length >= 3) {
      // not every keyword together: try leaving one out before accepting any single word
      const merged = { q, top: null, results: [], counts: {} }; const seen = new Set();
      for (let i = 0; i < kw.length; i++) {
        const sub = search(kw.filter((_, j) => j !== i).join(' '), 20);
        for (const x of [sub.top, ...sub.results].filter(Boolean)) { const key = x.source + '|' + x.ref; if (!seen.has(key)) { seen.add(key); merged.results.push(x); } }
      }
      merged.results.sort((a, b) => a.rank - b.rank); base = merged;
    }
    if (!base.top && !base.results.length) {
      const expr = kw.map(x => `"${x}"`).join(' OR ');
      try {
        const rows = [...SEARCH_OWN.all(expr), ...SEARCH.all(expr, limit)];
        const results = rows.map(x => ({ ...x, label: LABELS[x.source] || x.source, exact: 0, prio: PRIO[x.source] ?? 9, rank: x.score * (x.source === 'library' ? 1 : 1.6) - (6 - (PRIO[x.source] ?? 9)) * 1.2 })).sort((a, b) => a.rank - b.rank);
        base = { q, top: null, results, counts: {} };
      } catch { base = { q, top: null, results: [], counts: {} }; }
    }
    const seen = new Set(); const ordered = [];
    for (const x of [...titleHits, base.top, ...base.results].filter(Boolean)) { const key = x.source + '|' + x.ref; if (!seen.has(key)) { seen.add(key); ordered.push(x); } }
    return { q, top: ordered[0] || null, results: ordered.slice(1), counts: base.counts || {} };
  }
  const expr = ftsQuery(q);
  if (!expr) return { q, top: null, results: [], counts: {} };
  let rows;
  try {
    const seen = new Set();
    rows = [];
    const tq = ftsQuery(q, 'title:');
    for (const r of [...SEARCH_TITLE_OWN.all(tq, 40), ...SEARCH_OWN.all(expr), ...SEARCH_TITLE.all(tq, 40), ...SEARCH.all(expr, limit)]) {
      const k = r.source + '|' + r.ref; if (seen.has(k)) continue; seen.add(k); rows.push(r);
    }
  } catch (e) { return { q, top: null, results: [], counts: {}, error: e.message }; }
  const qTokens = tokens(q);
  const results = rows.map(r => {
    let exact = titleMatch(r.title, qTokens);
    if (DEMOTE.test(r.title)) exact = Math.min(exact, 0.5);
    const prio = PRIO[r.source] ?? 9;
    // "C/Codeine/Ibuprofen" is a sub-page; the plain "C/Ibuprofen" should win ties
    const depth = r.source === 'library' ? Math.max(0, r.ref.split('/').length - 3) : 0;
    // a partial title match in a 100k-document library is weak evidence; in your own records it's strong
    const bonus = r.source === 'library' ? ({ 0.5: 0.3, 1: 1, 2: 3.5, 3: 6 }[exact] || 0) : exact * 4;
    // bm25 favours the library's short, capped bodies; scale your own long articles up to compete
    const scale = r.source === 'library' ? 1 : 1.6;
    // stubs (a sentence or two) score absurdly well in bm25; push them down unless the title really matches
    const stub = r.source === 'library' && exact < 2 ? ((r.len || 0) < 300 ? 5 : (r.len || 0) < 800 ? 2 : 0) : 0;
    return { ...r, label: LABELS[r.source] || r.source, exact, prio, depth, rank: r.score * scale - bonus - (6 - prio) * 1.2 + depth * 1.5 + stub };
  });
  // Front and center: the best title match, with your own records and the guide ahead of the library.
  // Library titles need a strong match to take the top slot; your own records and the guide qualify on a word match.
  const titleHits = results.filter(r => r.exact >= (r.source === 'library' ? 2 : 1)).sort((a, b) => a.prio - b.prio || b.exact - a.exact || a.depth - b.depth || a.score - b.score);
  const top = titleHits[0] || null;
  const rest = results.filter(r => r !== top).sort((a, b) => a.rank - b.rank);
  const counts = {};
  for (const r of results) counts[r.source] = (counts[r.source] || 0) + 1;
  return { q, top, results: rest, counts };
}

export function stats() {
  const n = idx.prepare('SELECT count(*) AS n FROM docs').get().n;
  const bySource = Object.fromEntries(idx.prepare('SELECT source, count(*) AS n FROM docs GROUP BY source').all().map(r => [r.source, r.n]));
  return { docs: n, bySource, job: libJob };
}
