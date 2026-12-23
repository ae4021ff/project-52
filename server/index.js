// Project 52 — offline survival guide server.
// Zero dependencies. Run with: node server/index.js
// Intended to live on a Raspberry Pi and be reached over local Wi-Fi.

import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readdir, stat, watch } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import * as content from './content.js';
import { render } from './markdown.js';
import { inventory, notes, log, contacts, recipes, people, pets, settings, resetHousehold, favorites, radio, asks, tasks, events, VOLUME_UNITS } from './db.js';
import { KINDS as RADIO_KINDS, PRESETS as RADIO_PRESETS, importCsv as radioImport, exportChirp } from './radio.js';
import { readMultipart } from './multipart.js';
import { writeFile, unlink, mkdir } from 'node:fs/promises';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import * as llm from './llm.js';
import { library, loadLibrary, LIBRARY_DIR } from './zim.js';
import * as search from './search.js';
import * as v from './views.js';
import * as exp from './export.js';
import * as dl from './downloads.js';
import * as pm from './pmtiles.js';
import * as regions from './regions.js';
import * as sync from './sync.js';
import { sunTimes, MONTHS, monthNotes } from './weather.js';
import { unitFns } from './units.js';
import { pantry, match as pantryMatch, loadStarterRecipes, keysForText } from './pantry.js';
import * as household from './household.js';
import * as actions from './actions.js';
import * as nutrition from './nutrition.js';
import * as backup from './backup.js';
import * as chat from './messages.js';
import * as wifi from './wifi.js';
import * as pulse from './pulse.js';
import * as geo from './geo.js';
import { dashboardPage } from './dashboard.js';
import * as news from './news.js';
import { newsPage } from './news-view.js';
import * as cal from './calendar.js';
import { calendarPage } from './calendar-view.js';
import { readFileSync } from 'node:fs';
const APP_VERSION = (() => { try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || ''; } catch { return ''; } })();
import { plan, plans, SECTIONS as PLAN_SECTIONS, pdf as planPdf } from './plan.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = new URL('../', import.meta.url).pathname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const FILES_DIR = path.join(ROOT, 'files');
const PHOTOS_DIR = path.join(ROOT, 'data', 'photos');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.zip': 'application/zip',
  '.epub': 'application/epub+zip', '.csv': 'text/csv; charset=utf-8', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.pmtiles': 'application/octet-stream', '.pbf': 'application/x-protobuf', '.zim': 'application/octet-stream',
};

const NO_STAR = /^\/(search|favorites|export|downloads|settings|api|messages|update)/;
const KIND = { dashboard: 'Dashboard', news: 'News', calendar: 'Calendar', plan: 'Family plan', pets: 'Family', tasks: 'Tasks', radio: 'Radio', home: 'Guide', inventory: 'Inventory', notes: 'Notes', log: 'Log', people: 'Family', contacts: 'Contacts', recipes: 'Recipes', library: 'Library', maps: 'Maps', weather: 'Weather', files: 'Files', ask: 'Ask', messages: 'Chat' };
const page = (res, title, body, opts = {}) => {
  const path = res.req.url.split('?')[0];
  const starrable = !opts.bare && !NO_STAR.test(path) && path !== '/guide';
  let rail = null;
  if (!opts.bare && opts.active !== 'dashboard') { try { const s = settings.all(); const house = houseNow(s); const u = unitFns(s); const tz = calTz(s); const t0 = cal.today(tz); rail = { house, u, internet: pulse.state.internet, weather: pulse.state.weather, at: pulse.state.at, name: s.household_name, today: t0, upcoming: cal.items({ from: t0, to: cal.addDays(t0, 21), house, u, tz }).slice(0, 5) }; } catch {} }
  send(res, 200, v.layout(title, body, { ...opts, path, fav: starrable ? favorites.has(path) : null, kind: KIND[opts.active] || '', codeWord: settings.get('code_word'), rail, accent: settings.get('accent') }));
};
function send(res, status, body, type = 'text/html; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  res.end(body);
}
function redirect(res, to) { res.writeHead(303, { Location: to }); res.end(); }
const reindexSoon = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => { try { search.indexRecords(); } catch (e) { console.warn('[p52] reindex', e.message); } }, 150); }; })();

async function readForm(req) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 1e6) throw new Error('Body too large'); }
  return Object.fromEntries(new URLSearchParams(body));
}

async function readFormMulti(req) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 1e6) throw new Error('Body too large'); }
  const out = {};
  for (const [k, v] of new URLSearchParams(body)) { if (k in out) out[k] = [].concat(out[k], v); else out[k] = v; }
  for (const k of ['parts', 'have', 'needs', 'optional']) out[k] = out[k] === undefined ? [] : [].concat(out[k]);
  return out;
}

// Serve a file from inside `base`, refusing anything that escapes it.
async function serveStatic(req, res, base, rel, { listing } = {}) {
  const target = path.normalize(path.join(base, decodeURIComponent(rel)));
  if (!target.startsWith(base)) return send(res, 403, 'Forbidden', 'text/plain');
  let st;
  try { st = await stat(target); } catch { return false; }
  if (st.isDirectory()) { if (!listing) return false; await listing(target, rel); return true; }
  const headers = { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'public, max-age=3600', 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range) { // range requests: big PDFs/videos on phones, and PMTiles depends on them
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    headers['Content-Length'] = end - start + 1;
    res.writeHead(206, headers);
    createReadStream(target, { start, end }).pipe(res);
  } else {
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    createReadStream(target).pipe(res);
  }
  return true;
}

async function listFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const items = [];
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'README.md') continue;
    const st = await stat(path.join(dir, e.name));
    items.push({ name: e.name, dir: e.isDirectory(), size: st.size, mtime: st.mtime });
  }
  return items.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
}
function humanSize(n) {
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
}

// One search across everything (see search.js).
function unifiedSearch(q) { return search.search(q); }

// Pull the best passages to ground the LLM.
function passagesFor(q, person) {
  const out = [];
  const seen = new Set();
  const push = (p) => { if (!seen.has(p.url)) { seen.add(p.url); out.push(p); } };
  // Full text straight from the archive (the index keeps only the first 3,000 characters).
  const libText = ref => {
    const [zimName, ns, ...rest] = ref.split('/');
    const z = library.get(zimName);
    if (z) { try { const item = z.get(ns, rest.join('/')); if (item && item.mime.startsWith('text/html')) { const t = search.htmlToText(item.data.toString('utf8'), 6000); if (t) return t; } } catch {} }
    const row = search.idx.prepare('SELECT body FROM docs WHERE source = ? AND ref = ?').get('library', ref); return row ? row.body.slice(0, 3000) : '';
  };
  // Whole article (raw markdown); focus() below picks the paragraphs that match the question.
  const guideText = (ref) => { const [section, slug] = ref.split('/'); const p = content.get(section, slug); return p ? (p.body || p.text) : ''; };
  const add = (a, firstTerm) => {
    if (a.source === 'guide') { const t = guideText(a.ref); if (t) push({ title: a.title, url: a.url, text: focus(t), full: t }); }
    else if (a.source === 'library') { const t = libText(a.ref); if (t) push({ title: a.title, url: a.url, text: focus(t), full: t }); }
    else if (a.source === 'notes') { const n = notes.get(Number(a.ref)); if (n) push({ title: 'Note: ' + n.title, url: a.url, text: n.body.slice(0, 1200) }); }
    else if (a.source === 'recipes') { const f = recipes.get(Number(a.ref)); if (f) push({ title: 'Recipe: ' + f.title, url: a.url, text: `${f.ingredients}\n${f.method}`.slice(0, 1200) }); }
  };
  const firstTerm = (search.keywords(q)[0] || q.toLowerCase().split(/\s+/)[0]);
  // Lay phrases that don't share words with the article that answers them. Deterministic, so a 3B model gets the right page.
  const TOPIC_HINTS = [
    [/chest pain|heart attack|crushing|pressure in (his|her|my|the) chest/i, ['medical/heart-attack-and-stroke'], ['heart attack', 'aspirin']],
    [/stroke|face droop|slurred|one side of (his|her|the) (face|body)/i, ['medical/heart-attack-and-stroke'], ['stroke', 'fast']],
    [/bent the wrong way|broken (leg|arm|bone|wrist|ankle)|fracture|fell (off|from|down)|splint/i, ['medical/fractures-and-sprains'], ['splint', 'fracture']],
    [/sprain|twisted (my|his|her|an) ankle|dislocat/i, ['medical/fractures-and-sprains'], ['sprain', 'dislocation']],
    [/stitches|deep cut|laceration|bleeding|wound|gash|slashed|stabbed|shot/i, ['medical/bleeding-and-wounds'], ['stop the bleed', 'close']],
    [/chok/i, ['medical/cpr-and-choking'], ['choking']],
    [/not breathing|no pulse|unconscious|collapsed|unresponsive|drown|cpr/i, ['medical/cpr-and-choking'], ['cpr', 'cardiac arrest', 'adults']],
    [/burn|scald/i, ['medical/burns']],
    [/appendicitis|stomach pain|abdominal|belly pain|vomiting blood|can't keep (anything|food|water) down/i, ['medical/abdominal-pain'], ['appendicitis without a surgeon', 'red flags']],
    [/diarrh|dehydrat|vomit|throwing up|rehydrat/i, ['medical/dehydration']],
    [/allerg|anaphyla|epipen|swollen (lips|tongue|face)|hives|bee sting|wasp/i, ['medical/anaphylaxis-and-allergies']],
    [/fever|infect|pus|antibiotic|abscess|tooth/i, ['medical/infections-and-antibiotics']],
    [/hypotherm|frostbite|too cold|freezing|heat ?stroke|heat exhaustion|overheat/i, ['medical/heat-and-cold-illness']],
    [/insulin|diabet|blood sugar|hypo\b|glucose/i, ['medical/diabetes-in-an-emergency']],
    [/labou?r|contraction|giving birth|pregnan|waters broke|baby is coming/i, ['medical/childbirth-basics']],
    [/depress|suicid|panic|anxiety|won't get out of bed|crying|grief/i, ['medical/mental-health']],
    [/medication|pills?|prescription|ran out of (my|his|her|their) (meds|medicine|pills)/i, ['medical/medications']],
    [/purif|clean water|safe to drink|boil water|river water|rain ?water/i, ['water/purifying-water']],
    [/generator|carbon monoxide|\bco\b/i, ['power/generators-and-batteries']],
    [/no heat|freezing in the house|keep warm|stay warm/i, ['shelter/staying-warm']],
    [/too hot|heat ?wave|keep cool|cool the house/i, ['shelter/cooling-without-power']],
    [/toilet|sewage|poop|waste|sanitation/i, ['shelter/sanitation']],
    [/fire (in|at) the (house|kitchen)|house fire|smoke alarm|grease fire/i, ['shelter/fire-safety']],
    [/gas leak|smell gas|shut ?off|turn off the (water|gas|power)/i, ['shelter/utilities-shutoff']],
    [/\b(dog|cat|puppy|kitten|pet|rabbit|horse|chicken|hens?|goat|vet)s?\b.*\b(ate|eaten|poison|chocolate|bleed|limp|vomit|seiz|hot|heat ?stroke|chok|hurt|sick|ill|wound|bite|bitten|stung|medicine|ibuprofen|paracetamol|tylenol|aspirin)/i, ['medical/pet-first-aid']],
    [/\b(pet|dog|cat|animal)s? (food|water|feed)|how much (water|food) (does|do) (a|the|my) (dog|cat)|evacuat\w* with (a |the |my )?(dog|cat|pet|animal)/i, ['reference/pets-and-livestock']],
  ];
  const hinted = []; const boosts = [];
  for (const [re, refs, boost] of TOPIC_HINTS) if (re.test(q)) { for (const ref of refs) if (!hinted.includes(ref)) hinted.push(ref); if (boost) boosts.push(...boost); }
  // For a hinted article, hand over the whole best-matching section (steps stay in order), not scattered lines.
  const sectionFocus = text => {
    const lines = text.split('\n');
    const sections = []; let cur = { head: '', body: [], i: 0 };
    for (const l of lines) { if (/^#{2,3}\s/.test(l)) { sections.push(cur); cur = { head: l, body: [], i: sections.length }; } else cur.body.push(l); }
    sections.push(cur);
    const GEN = new Set(['way', 'son', 'wrong', 'think', 'thing', 'like', 'just', 'really', 'very', 'husband', 'wife', 'daughter', 'mother', 'father', 'friend']);
    const terms = [...new Set([...kw, ...extra])].filter(t => t.length > 3 && !GEN.has(t));
    const hasWord = (t, k) => new RegExp('(^|[^a-z])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)', 'i').test(t);
    const score = sec => { const t = (sec.head + '\n' + sec.body.join('\n')).toLowerCase(); return terms.reduce((a, k) => a + (hasWord(t, k) ? 1 : 0), 0) * 2 + boosts.reduce((a, k) => a + (t.includes(k) ? 3 : 0) + (sec.head.toLowerCase().includes(k) ? 3 : 0), 0) + (/^\s*\d+\.\s/m.test(sec.body.join('\n')) ? 1 : 0) + (/\bdo\b|in order|steps/i.test(sec.head) ? 1 : 0); };
    const best = sections.slice(1).sort((a, b) => score(b) - score(a))[0];
    const intro = sections[0].body.join('\n').trim().slice(0, 500);
    if (!best) return text.slice(0, 2500);
    const out = (intro ? intro + '\n\n' : '') + best.head + '\n' + best.body.join('\n').trim();
    return out.slice(0, 2600);
  };
  const addRef = ref => { const [section, slug] = ref.split('/'); const p = content.get(section, slug); if (p) { const full = p.body || p.text; push({ title: p.title, url: `/${section}/${slug}`, text: sectionFocus(full), full, hinted: true }); } };
  // Within a long passage, keep the paragraphs that actually talk about the question (small models drown otherwise).
  const kw = search.keywords(q).map(k => k.replace(/(ing|ed|es|s)$/, ''));
  const extra = /painkiller|headache|pain/i.test(q) ? ['painkiller', 'ibuprofen', 'paracetamol', 'aspirin', 'nsaid', 'anti-inflammatory', 'acetaminophen'] : [];
  let focusCap = 4000;   // the first (best) guide passage gets the most room; later ones less
  const focus = text => {
    const paras = text.split(/\n+/).map(x => x.trim()).filter(x => x.length > 20 && !/^(skip to main content|search the nhs website|health a to z|nhs services|live well|mental health|care and support|back to)/i.test(x));
    if (paras.length <= 4 || text.length <= focusCap) { const cap = focusCap; focusCap = 2400; return text.slice(0, cap); }
    const terms = [...new Set([...kw, ...extra])].filter(t => t.length > 2);
    // rarer terms count for more: "egg" in two lines of a food article matters; "keep" in twenty lines doesn't
    const df = Object.fromEntries(terms.map(t => [t, paras.filter(x => x.toLowerCase().includes(t)).length || 1]));
    const scored = paras.map((x, i) => ({ i, x, n: terms.reduce((a, t) => a + (x.toLowerCase().includes(t) ? 1 / df[t] : 0), 0) }));
    const keep = scored.filter(p => p.n > 0).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 7).sort((a, b) => a.i - b.i);
    // bring each kept line's nearest heading along so the model knows what section it's reading
    const withHeads = []; const added = new Set();
    for (const p of keep) { for (let j = p.i; j >= 0; j--) { if (/^#{1,6}\s/.test(scored[j].x)) { if (!added.has(j)) { withHeads.push(scored[j]); added.add(j); } break; } } if (!added.has(p.i)) { withHeads.push(p); added.add(p.i); } }
    withHeads.sort((a, b) => a.i - b.i);
    const chosen = (keep.length ? [scored[0], ...withHeads.filter(p => p.i !== 0)] : scored.slice(0, 4)).map(p => p.x).join('\n');
    const cap = focusCap; focusCap = 2400; return chosen.slice(0, cap);
  };

  if (person) {
    push({ title: `Profile: ${person.name}`, url: `/people/${person.id}`, text:
      `Name: ${person.name}\nDOB: ${person.dob}\nBlood type: ${person.blood_type}\nWeight: ${person.weight}\nALLERGIES: ${person.allergies || 'none listed'}\nConditions: ${person.conditions || 'none listed'}\nMedications:\n${person.medications || 'none listed'}\nDoctor: ${person.doctor}\nNotes: ${person.notes}` });
    // One passage per medication: the drug's own entry, preferring "taking X with other medicines" pages for interaction questions.
    const interaction = /\b(with|together|interact|combine|mix|safe to take|alongside|painkiller|ibuprofen|paracetamol|aspirin|acetaminophen|otc|over.the.counter)\b/i.test(q);
    for (const line of household.medicationLines(person.medications)) {
      const name = line.split(/[—–\-:,(]|\d/)[0].trim().split(/\s+/).slice(0, 2).join(' ');
      if (name.length < 3) continue;
      const r = search.search(name, 30);
      const all = [r.top, ...r.results].filter(Boolean).filter(x => x.source === 'library');
      const mine = all.filter(x => x.title.toLowerCase().includes(name.toLowerCase().split(' ')[0]));   // pages about THIS drug, not ones that merely mention it
      if (!mine.length) continue;   // no page about this drug on the box: say nothing rather than something about another drug
      // Among this drug's pages, take the one that actually talks about what was asked (alcohol, pregnancy, missed dose…), plus the interactions page for interaction questions.
      const kws = search.keywords(q).map(k => k.replace(/(ing|ed|es|s)$/, '')).filter(k => k.length > 3 && !name.toLowerCase().includes(k));
      const scored = mine.slice(0, 6).map(x => { const t = x.source === 'library' ? libText(x.ref) : ''; const tl = t.toLowerCase(); return { x, t, n: kws.reduce((a, k) => a + (tl.includes(k) ? 1 : 0), 0) }; });
      scored.sort((a, b) => b.n - a.n);
      const best = scored[0] && scored[0].n > 0 ? scored[0].x : (mine.find(x => x.title.toLowerCase() === name.toLowerCase()) || mine[0]);
      add(best, name.toLowerCase());
      if (interaction) { const w = mine.find(x => /with other medicines|interactions?/i.test(x.title)); if (w) add(w, name.toLowerCase()); }
    }
  }
  // The question itself: guide first, then library.
  const r = search.search(q, 60, { any: true });
  const all = [r.top, ...r.results].filter(Boolean);
  if (person) {
    // Profile questions: the medication pages above are the evidence. Add at most one medical guide article; never recipes, notes or unrelated library hits.
    for (const ref of hinted.filter(r => r.startsWith('medical/')).slice(0, 1)) addRef(ref);
    const med = all.find(x => x.source === 'guide' && x.ref.startsWith('medical/'));
    if (med) add(med, firstTerm);
  } else {
    for (const ref of hinted.slice(0, 2)) addRef(ref);
    const guides = all.filter(x => x.source === 'guide').slice(0, 3);
    for (const a of guides) add(a, firstTerm);
    // Library passages ride along only when their title is on-topic (a title keyword matches the question); the guide is the curated source.
    const kwSet = search.keywords(q).map(k => k.replace(/(ing|ed|es|s)$/, ''));
    const onTopic = x => kwSet.some(k => k.length > 3 && x.title.toLowerCase().includes(k));
    // two or more guide articles answer it: the library stays out of the way
    const libs = guides.length >= 2 ? [] : all.filter(x => x.source === 'library' && (guides.length ? onTopic(x) : true)).slice(0, guides.length ? 1 : 2);
    for (const a of libs) add(a, firstTerm);
    for (const a of all.filter(x => x.source === 'notes' || x.source === 'recipes').slice(0, 1)) add(a, firstTerm);
  }
  return out.slice(0, 7);
}

// Model-free check: sentences from the person's own drug reference pages that mention what the question asks about.
// Small models invert "do not take X" sentences; quoting the source verbatim is the only reliable path.
const DRUG_WORDS = ['ibuprofen', 'paracetamol', 'acetaminophen', 'aspirin', 'naproxen', 'diclofenac', 'nsaid', 'anti-inflammatory', 'codeine', 'tramadol', 'morphine', 'antihistamine', 'diphenhydramine', 'loratadine', 'cetirizine', 'antacid', 'omeprazole', 'ranitidine', 'loperamide', 'laxative', 'decongestant', 'pseudoephedrine', 'cough', 'alcohol', 'grapefruit', 'potassium', 'salt substitute', 'st john', 'vitamin', 'supplement', 'herbal', 'contracept', 'pregnan', 'breastfeed', 'antibiotic', 'amoxicillin', 'doxycycline', 'metronidazole', 'ciprofloxacin', 'steroid', 'prednisolone', 'insulin', 'diuretic', 'water tablet'];
function referenceFacts(q, passages) {
  const ql = q.toLowerCase();
  let terms = DRUG_WORDS.filter(w => ql.includes(w));
  if (/painkill|headache|pain relief|sore|ache/.test(ql)) terms.push('ibuprofen', 'paracetamol', 'aspirin', 'anti-inflammatory', 'painkiller');
  terms = [...new Set(terms)];
  if (!terms.length) return [];
  const facts = [];
  for (const p of passages) {
    if (!/with other medicines|interactions?|^(about|common questions about) /i.test(p.title) && !/NHS/.test(p.title)) continue;
    const lines = (p.full || p.text).split(/\n+/).map(x => x.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const sl = lines[i].toLowerCase();
      if (lines[i].length < 12 || !terms.some(t => sl.includes(t))) continue;
      // A list item means nothing without its lead-in ("Tell your doctor if you're taking any of these:"). Walk back to it.
      let lead = '';
      for (let j = i - 1; j >= Math.max(0, i - 6); j--) { if (/[:：]$/.test(lines[j])) { lead = lines[j] + ' '; break; } if (/[.!?]$/.test(lines[j])) break; }
      const text = (lead + lines[i]).slice(0, 420);
      if (!facts.some(f => f.text === text)) facts.push({ source: p.title, url: p.url, text });
    }
  }
  return facts.slice(0, 8);
}

const routes = [];
const route = (method, pattern, handler) => routes.push({ method, pattern, handler });
const GET = (p, h) => route('GET', p, h), POST = (p, h) => route('POST', p, h);
const id = m => Number(m[1]);

async function stats() {
  const st = await llm.available();
  return { pages: content.all().length, archives: library.size, documents: [...library.values()].reduce((a, z) => a + z.articleCount, 0), llm: st.ok && st.hasModel, host: os.hostname() };
}
GET(/^\/$/, async (req, res) => send(res, 200, v.layout('Welcome', v.welcomePage(content, await stats()), { bare: true, accent: settings.get('accent') })));
// Everything the household counters know, in one object: the guide's status strip and the dashboard both read it.
function houseNow(s) {
  const o = tasks.open(); const today = new Date().toISOString().slice(0, 10); const all = people.all();
  return { ...household.summary(s.units, s.water_lpd, s.food_kcal, s), pantry: pantry.get().size, tasks: { open: o.length, overdue: o.filter(t => t.due && t.due < today).length, next: o[0] || null }, residents: household.residents().length, away: all.filter(p => p.away).length, pets: pets.all().filter(p => !p.away).length };
}
GET(/^\/guide$/, async (req, res) => { const s = settings.all(); page(res, 'Guide', v.homePage(content, { ...(await stats()), house: houseNow(s), u: unitFns(s) }), { active: 'home' }); });

// ---- Dashboard: the household's numbers beside what the box can learn from public sources while online ----
GET(/^\/dashboard$/, async (req, res, m, url) => {
  const s = settings.all(); const u = unitFns(s);
  let climate = null; try { climate = s.climate ? JSON.parse(s.climate) : null; } catch {}
  const haveLoc = s.lat !== '' && s.lon !== '' && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon));
  const tz = (climate && climate.timezone) || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sun = haveLoc ? sunTimes(new Date(), Number(s.lat), Number(s.lon)) : null;
  const [st, wifiSt, backups] = await Promise.all([stats(), Promise.race([wifi.status(), new Promise(r => setTimeout(() => r(null), 2500))]).catch(() => null), backup.list().catch(() => ({ local: [], mirrors: [] }))]);
  const up = Math.round(process.uptime()); const uptime = up >= 86400 ? `${Math.floor(up / 86400)} d ${Math.floor(up % 86400 / 3600)} h` : up >= 3600 ? `${Math.floor(up / 3600)} h ${Math.floor(up % 3600 / 60)} min` : `${Math.floor(up / 60)} min`;
  const box = { uptime, llm: st.llm, model: llm.model(), pages: st.pages, documents: st.documents, version: APP_VERSION, updateAvailable: (sync.appCheckCached()?.behind || 0) > 0, load: os.loadavg()[0], cpus: os.cpus().length, freeMem: os.freemem(),
    wifi: wifiSt && wifiSt.cap && wifiSt.cap.ok ? { on: wifiSt.on, ssid: wifiSt.ssid, clients: (wifiSt.clients || []).filter(c => c.live).length } : null, lastBackup: (backups.local[0] && backups.local[0].at) || null };
  const body = dashboardPage({ s, u, pulse: pulse.publicState(), house: houseNow(s), box, sun, tz });
  if (url.searchParams.has('partial')) return send(res, 200, body);   // the open page swaps itself in place every minute
  page(res, 'Dashboard', body, { active: 'dashboard' });
});
GET(/^\/news$/, async (req, res, m, url) => {
  const s = settings.all(); let climate = null; try { climate = s.climate ? JSON.parse(s.climate) : null; } catch {}
  const tz = (climate && climate.timezone) || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const cat = String(url.searchParams.get('cat') || ''), feed = String(url.searchParams.get('feed') || '').slice(0, 500), q = String(url.searchParams.get('q') || '').slice(0, 100);
  const pageNo = Math.max(1, Math.min(200, Number(url.searchParams.get('page')) || 1)); const limit = 100;
  const { items, more } = news.list({ cat, feed, q, limit, offset: (pageNo - 1) * limit });
  const st = news.status(); const online = !!(pulse.state.internet && pulse.state.internet.up);
  page(res, 'News', newsPage({ items, more, status: st, cat: news.CATEGORIES[cat] ? cat : '', feed, q, page: pageNo, online, tz }), { active: 'news' });
});
POST(/^\/news\/refresh$/, async (req, res) => { news.refresh({ force: true }).catch(() => {}); await new Promise(r => setTimeout(r, 1500)); redirect(res, '/news'); });
GET(/^\/api\/news$/, (req, res, m, url) => { const q = String(url.searchParams.get('q') || '').slice(0, 100), cat = String(url.searchParams.get('cat') || ''); const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit')) || 50)); send(res, 200, JSON.stringify({ ...news.status(), list: undefined, ...news.list({ cat, q, limit }) }), 'application/json'); });
GET(/^\/api\/geocode$/, async (req, res, m, url) => {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
  if (q.length < 2) return send(res, 400, JSON.stringify({ error: 'Type a town, a postcode or an address first.' }), 'application/json');
  try { send(res, 200, JSON.stringify({ q, results: geo.looksLikeCoords(q) ? [{ name: q, lat: Number(q.split(',')[0]), lon: Number(q.split(',')[1]), kind: 'coordinates', source: 'typed' }] : await geo.geocode(q) }), 'application/json'); }
  catch (e) { send(res, 502, JSON.stringify({ error: e.message }), 'application/json'); }
});
GET(/^\/api\/ping$/, async (req, res) => send(res, 200, JSON.stringify(await pulse.ping()), 'application/json'));
GET(/^\/api\/pulse$/, (req, res) => send(res, 200, JSON.stringify(pulse.publicState()), 'application/json'));
POST(/^\/api\/pulse\/refresh$/, async (req, res) => { await pulse.refresh({ force: true }); send(res, 200, JSON.stringify(pulse.publicState()), 'application/json'); });

let llmReady = false; const refreshLlm = async () => { try { const st = await llm.available(); llmReady = st.ok && st.hasModel; } catch { llmReady = false; } }; refreshLlm(); setInterval(refreshLlm, 30000).unref();
GET(/^\/search$/, (req, res, m, url) => {
  const q = (url.searchParams.get('q') || '').trim();
  const r = q ? unifiedSearch(q) : { top: null, results: [], counts: {} };
  // Commands and questions typed into the search box go to the assistant as well as the index.
  const questionish = /\?\s*$|^(how|what|what's|whats|why|when|where|who|who's|which|can|could|should|is|are|does|do|will|would|tell me|explain|help)\b/i.test(q);
  const namesPerson = people.all().some(p => { const f = p.name.split(/\s+/)[0]; return f.length >= 3 && new RegExp(`\\b${f}\\b`, 'i').test(q); });
  const assist = !!q && (!!actions.parse(q) || actions.COMMANDISH.test(q) || actions.STATEMENT.test(q) || questionish || namesPerson);
  page(res, q ? `Search: ${q}` : 'Search', v.searchPage(q, r, search.libJob, { assist, llm: llmReady }));
});
GET(/^\/api\/search$/, (req, res, m, url) => send(res, 200, JSON.stringify(unifiedSearch((url.searchParams.get('q') || '').trim())), 'application/json'));
GET(/^\/api\/status$/, async (req, res) => send(res, 200, JSON.stringify({
  name: 'Project 52', pages: content.all().length, archives: library.size, documents: [...library.values()].reduce((a, z) => a + z.articleCount, 0), uptime: Math.round(process.uptime()), host: os.hostname(), index: search.stats(),
  load: os.loadavg()[0], freeMem: os.freemem(), totalMem: os.totalmem(), llm: await llm.available(), model: llm.model(), totalMemGB: Math.round(os.totalmem() / 1e9), updateAvailable: (sync.appCheckCached()?.behind || 0) > 0,
  water: (() => { const w = household.waterStatus(settings.get('units') === 'imperial', settings.get('water_lpd'), settings.get('water_yield')); return { litres: w.litres, exact: w.exact, heads: w.heads, lpd: w.lpd, days: w.days }; })(),
}), 'application/json'));

// What the menus show as badges: unread chat for this browser's chat identity, tasks, low meds, expiring stock, app update.
GET(/^\/api\/nav$/, (req, res) => {
  const me = chat.fromCookie(req.headers.cookie);
  const st = me ? chat.state(me) : null;
  const o = tasks.open(); const today = new Date().toISOString().slice(0, 10);
  const meds = household.medicationStatus();
  send(res, 200, JSON.stringify({
    chat: st ? st.board.unread + st.users.reduce((a, u) => a + u.unread, 0) : 0,
    tasks: { open: o.length, overdue: o.filter(t => t.due && t.due < today).length },
    meds: meds.filter(m => Number.isFinite(m.days) && m.days <= 7).length,
    expiring: inventory.expiringSoon(30).length,
    updateAvailable: (sync.appCheckCached()?.behind || 0) > 0,
    update: (() => { const c = sync.appCheckCached(); return c && c.behind ? { behind: c.behind, sha: c.latest?.sha || '', date: c.latest?.date || '', subject: c.latest?.subject || '' } : null; })(),
  }), 'application/json');
});

// ---- Ask (local LLM, streamed as newline-delimited JSON) ----
GET(/^\/ask$/, async (req, res) => page(res, 'Ask', v.askPage(await llm.available(), llm.model(), asks.recent(8), people.all()), { active: 'ask' }));
// Foods the nutrition table can't place: ask the local model once, store kcal per unit on the row. Runs in the background.
let estimating = false;
async function estimateUnknownFoods() {
  if (estimating) return; estimating = true;
  try {
    const st = await llm.available(); if (!st.ok || !st.hasModel) return;
    for (const i of inventory.all().filter(i => i.category === 'food' && !(Number(i.kcal) > 0) && nutrition.kcalPerUnit(i).unknown)) {
      try { const k = await nutrition.estimateWithModel(llm, i); if (k !== null && k >= 0) { inventory.setKcal(i.id, k); console.log(`[p52] calories estimated by the model: ${i.name} ≈ ${k} kcal per ${i.unit || 'unit'}`); } } catch (e) { console.warn('[p52] calorie estimate failed:', i.name, e.message); }
    }
  } finally { estimating = false; }
}
// ---- What the model knows about this household ----
function ageOf(dob) { if (!dob) return ''; const d = new Date(dob); if (isNaN(d)) return ''; const n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a >= 0 && a < 130 ? `${a}` : ''; }
function personCard(p) {
  const a = ageOf(p.dob);
  return [`${p.name}${a ? `, age ${a}` : ''}${p.dob ? ` (born ${p.dob})` : ''}${p.blood_type ? `, blood type ${p.blood_type}` : ''}${p.weight ? `, ${p.weight}` : ''}`,
    `  ALLERGIES: ${p.allergies || 'none listed'}`, `  Conditions: ${p.conditions || 'none listed'}`,
    `  Medications: ${household.medicationLines(p.medications).map(l => (household.isCritical(l) ? 'CRITICAL ' : '') + l.replace(household.CRIT_TAG, '')).join('; ') || 'none listed'}`,
    p.doctor ? `  Doctor/pharmacy: ${p.doctor}` : '', p.skills ? `  Skills: ${p.skills}` : '', p.notes ? `  Notes: ${p.notes.replace(/\s+/g, ' ').slice(0, 300)}` : ''].filter(Boolean).join('\n');
}
// Picks the records the question touches: named people, the family as a whole, supplies, contacts, where we are.
function householdContext(q, person, nameSource = '') {
  const all = people.all(); const s = settings.all(); const ql = q.toLowerCase();
  const nameText = q + ' ' + nameSource;   // names may come from the previous turn; the topic regexes below look only at this question
  const mentioned = all.filter(p => { const first = p.name.split(/\s+/)[0]; return first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(nameText); });
  if (person && !mentioned.some(p => p.id === person.id)) mentioned.unshift(person);
  const familyQ = /\b(family|everyone|everybody|anyone|anybody|household|kids?|children|wife|husband|partner|spouse|son|daughter|mom|mum|dad|mother|father|grand\w*|baby|who)\b/i.test(q) || /\b(allerg\w*|medications?|meds|medicines?|pills|prescriptions?|conditions?|blood type|birthdays?|how old|ages?|profiles?)\b/i.test(q);
  const supplyQ = /\b(inventory|stock|supplies|supply|how (much|many|long)|do we have|have we got|on hand|pantry|food|water|fuel|propane|gasoline|diesel|batter(y|ies)|run(s|ning)? out|last us|days? left|ration\w*|expir\w*|low on)\b/i.test(q);
  const contactQ = /\b(contacts?|phone|numbers?|call|reach|neighbou?rs?|address|doctor|vet|pharmacy|dentist|church|station|callsign|frequency|channel|who (do|can|should|could) (we|i))\b/i.test(q);
  const placeQ = /\b(where|location|town|city|state|county|coordinates|latitude|longitude|weather|climate|season|month|winter|spring|summer|fall|autumn|sunrise|sunset|daylight|frost|snow|rain|temperature|today|date)\b/i.test(q);
  const out = [];
  const today = new Date();
  out.push(`Today is ${today.toISOString().slice(0, 10)}.${s.household_name ? ` Household: ${s.household_name}.` : ''} ${all.length ? `Family members on record: ${all.map(p => p.name).join(', ')}.` : 'No family profiles have been entered yet.'}`);
  const cards = (mentioned.length ? mentioned : familyQ ? all : []);
  if (cards.length) {
    out.push('FAMILY PROFILES:\n' + cards.map(personCard).join('\n'));
    const med = inventory.all().filter(i => i.category === 'medical');
    out.push(med.length ? 'HOUSEHOLD MEDICINE CABINET (shared, from the inventory; complete list): ' + med.slice(0, 60).map(i => `${i.name} ${i.qty}${i.unit ? ' ' + i.unit : ''}`).join('; ') : 'HOUSEHOLD MEDICINE CABINET: nothing logged in the inventory (medical category).');
    const others = household.medicationStatus({ all: true }).filter(m => !cards.some(c => c.id === m.personId));
    if (others.length) out.push("OTHER FAMILY MEMBERS' PRESCRIPTIONS ON HAND (prescribed to that person; sharing a prescription drug is a last resort, only when the guide's dosing applies and the allergies allow): " + others.map(m => `${m.person}: ${m.critical ? 'CRITICAL ' : ''}${m.name}${m.days !== null ? ` (${Math.round(m.days)} days left)` : ' (days left unknown)'}`).join('; '));
  }
  if (supplyQ || familyQ) {
    const hs = household.summary(s.units, s.water_lpd, s.food_kcal, s);
    if (hs.medsLow.length) out.push('MEDICATIONS RUNNING LOW: ' + hs.medsLow.map(m => `${m.person}: ${m.critical ? 'CRITICAL ' : ''}${m.name} (${Math.round(m.days)} days left)`).join('; '));
    if (hs.medsVital.length) out.push('LIFE-CRITICAL MEDICATIONS (cannot be skipped): ' + hs.medsVital.map(m => `${m.person}: ${m.name}${m.days !== null ? ` (${Math.round(m.days)} days left)` : ' (days left unknown)'}`).join('; '));
    if (hs.medsUnknown.length) out.push('MEDICATIONS WITH NO DAYS-LEFT FIGURE (supply unknown): ' + hs.medsUnknown.map(m => `${m.person}: ${m.name}`).join('; '));
    if (supplyQ) {
      const w = hs.water; out.push(w.litres > 0 ? `WATER: ${w.exact ? 'exactly' : 'about'} ${w.litres.toFixed(1)} L (${(w.litres / 3.785).toFixed(1)} US gal) logged for ${w.heads} people ≈ ${w.storedDays.toFixed(1)} days at ${w.lpd} L/person/day (drinking + cooking + washing).${w.yield > 0 ? ` A source yields ${w.yield} L/day (well/rain/filter), so stored water ${Number.isFinite(w.days) ? `stretches to about ${w.days.toFixed(1)} days` : 'is not being drawn down at all: the source covers daily needs'}.` : ''}${w.exact ? '' : ' Some water items have no container size set, so part of this is a guess: ' + [...w.estimated, ...w.unknown].map(i => i.name).join(', ') + '.'}` : `WATER: no stored water is logged in the inventory for ${w.heads} people (so the recorded supply is zero; any water they have is not entered yet).`);
      const fu = hs.fuel; out.push(Object.keys(fu.by).length ? `FUEL: ${Object.entries(fu.by).map(([k, v]) => `${k} ${['wood', 'charcoal', 'other'].includes(k) ? v + ' units' : v.toFixed(1) + ' L (' + (v / 3.785).toFixed(1) + ' gal)'}`).join('; ')}. Generator burns ${fu.gen.fuel} at ${fu.gen.lph} L/h; ${fu.gen.litres.toFixed(1)} L on hand ≈ ${fu.gen.hoursTotal.toFixed(0)} hours ≈ ${fu.gen.days === null ? '?' : fu.gen.days.toFixed(1)} days at ${fu.gen.hours} h/day.` : 'FUEL: none logged.');
      const fd = hs.food; out.push(fd.kcal > 0 ? `FOOD: about ${Math.round(fd.kcal).toLocaleString()} kcal logged for ${fd.heads} people ≈ ${fd.days.toFixed(1)} days at ${fd.kcalPerPerson} kcal/person/day.${fd.unknown.length ? ' Items with no calorie figure (not counted): ' + fd.unknown.map(i => i.name).join(', ') + '.' : ''}` : `FOOD: no food is logged in the inventory for ${fd.heads} people.`);
      const inv = inventory.all(); const byCat = {}; for (const i of inv) (byCat[i.category] ||= []).push(`${i.name} ${i.qty}${i.unit ? ' ' + i.unit : ''}${i.location ? ' @' + i.location : ''}${i.expires ? ' exp ' + i.expires : ''}`);
      out.push(inv.length ? 'INVENTORY (' + inv.length + ' items):\n' + Object.entries(byCat).map(([c, xs]) => `  ${c}: ${xs.slice(0, 40).join('; ')}${xs.length > 40 ? `; …${xs.length - 40} more` : ''}`).join('\n') : 'INVENTORY: nothing entered yet.');
      if (hs.expiring.length) out.push('EXPIRING WITHIN 30 DAYS: ' + hs.expiring.slice(0, 20).map(i => `${i.name} (${i.expires})`).join('; '));
    }
  }
  const calQ = /\b(calendar|events?|appointments?|birthdays?|anniversar\w*|schedule\w*|coming up|this (week|month|weekend)|next (week|month|few days)|tomorrow|upcoming|when (is|are|does|do|will)|what day|what date|run(s|ning)? out|expir\w*)\b/i.test(q);
  if (calQ) { const s0 = settings.all(); const tz = calTz(s0); const t0 = cal.today(tz); const xs = cal.items({ from: t0, to: cal.addDays(t0, 45), house: houseNow(s0), u: unitFns(s0), tz }); out.push(xs.length ? `CALENDAR, TODAY ${t0}, NEXT 45 DAYS: ` + xs.slice(0, 40).map(i => `${i.date}${i.time ? ' ' + i.time : ''} ${i.title}${i.who ? ' (' + i.who + ')' : ''}${i.estimate ? ' [estimate]' : ''}`).join('; ') : `CALENDAR: nothing in the next 45 days (today ${t0}).`); }
  const taskQ = /\b(tasks?|to.?dos?|chores?|jobs?|assign\w*|who (is|should|needs to|has to)|what (needs|should|has) to be done|due|overdue|checklist|responsib\w*)\b/i.test(q);
  const skillQ = /\b(who (can|knows|could|is able to)|skills?|knows how|able to|good at|handy|experience with|trained|certified|electrician|nurse|doctor|mechanic|weld\w*|plumb\w*|carpent\w*|hunt\w*|fish\w*|midwife|ham|radio operator)\b/i.test(q);
  if (taskQ) { const o = tasks.open(); const today = new Date().toISOString().slice(0, 10); out.push(o.length ? 'OPEN TASKS: ' + o.map(t => `${t.title}${t.owner ? ' (' + t.owner + ')' : ''}${t.due ? ' due ' + t.due + (t.due < today ? ' OVERDUE' : '') : ''}`).join('; ') : 'OPEN TASKS: none.'); }
  if (skillQ || familyQ) { const sk = [...people.all().filter(p => p.skills).map(p => `${p.name} (family): ${p.skills}`), ...contacts.all().filter(c => c.skills || c.role).map(c => `${c.name} (contact${c.role ? ', ' + c.role : ''}): ${c.skills || ''}`)]; if (sk.length) out.push('SKILLS DIRECTORY: ' + sk.join('; ')); }
  const logQ = /\b(log|diary|journal|yesterday|last (night|week)|earlier|happened|what did we|so far|recently)\b/i.test(q);
  const radioQ = /\b(radio|ham|gmrs|frs|repeater|frequenc\w*|channel|station|net\b|callsign|weather radio|noaa|broadcast)\b/i.test(q);
  const noteQ = /\b(notes?|wrote down|reminder|remember|favou?rites?|starred|saved|recipes? (we|i) (saved|added))\b/i.test(q);
  if (logQ) { const ls = log.recent(15); out.push(ls.length ? 'HOUSEHOLD LOG (newest first):\n' + ls.map(l => `  ${l.at}: ${l.entry.replace(/\s+/g, ' ').slice(0, 200)}`).join('\n') : 'HOUSEHOLD LOG: empty.'); }
  if (radioQ) { const rs = radio.all(); out.push(rs.length ? 'RADIO DIRECTORY:\n' + rs.slice(0, 40).map(r => `  [${r.kind}] ${r.name}${r.freq ? ' ' + r.freq : ''}${r.mode ? ' ' + r.mode : ''}${r.tone ? ' tone ' + r.tone : ''}${r.offset ? ' offset ' + r.offset : ''}${r.callsign ? ' ' + r.callsign : ''}${r.schedule ? ' (' + r.schedule + ')' : ''}${r.notes ? ' — ' + r.notes.replace(/\s+/g, ' ').slice(0, 100) : ''}`).join('\n') : 'RADIO DIRECTORY: empty.'); }
  if (noteQ) { const ns = notes.all().slice(0, 20), fs = favorites.all(); if (ns.length) out.push('NOTES (titles, newest first): ' + ns.map(n => n.title).join('; ')); if (fs.length) out.push('FAVOURITES: ' + fs.slice(0, 30).map(f => f.title).join('; ')); }
  if (contactQ) { const cs = contacts.all(); out.push(cs.length ? 'CONTACTS:\n' + cs.slice(0, 40).map(c => `  ${c.name}${c.role ? ' (' + c.role + ')' : ''}${c.phone ? ' phone ' + c.phone : ''}${c.radio ? ' radio ' + c.radio : ''}${c.address ? ' at ' + c.address : ''}${c.notes ? ' — ' + c.notes.replace(/\s+/g, ' ').slice(0, 120) : ''}`).join('\n') : 'CONTACTS: none entered yet.'); }
  if (placeQ) {
    const loc = s.location_name || (s.lat !== '' ? `${s.lat}, ${s.lon}` : '');
    if (loc) { let sun = ''; try { if (s.lat !== '') { const st = sunTimes(today, Number(s.lat), Number(s.lon)); const hm = m => m == null ? '—' : new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate(), 0, Math.round(m))).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); sun = ` Sunrise ${hm(st.riseUTC)}, sunset ${hm(st.setUTC)} today (${st.daylight.toFixed(1)} h of daylight).`; } } catch {} out.push(`LOCATION: ${loc}${s.lat !== '' ? ` (${s.lat}, ${s.lon})` : ''}. Units: ${s.units}, ${s.temp === 'C' ? '°C' : '°F'}.${sun}`); }
    else out.push('LOCATION: not set (Settings).');
  }
  const recordQ = supplyQ || contactQ || placeQ || logQ || radioQ || noteQ || taskQ || skillQ || (familyQ && !mentioned.length);
  return { text: out.join('\n\n'), roster: out[0], hasRecords: out.length > 1, recordQ, person: person || mentioned[0] || null };
}


// Deterministic allergy guard. Small models happily recommend a drug from the very class a person is allergic to;
// this names the class members verbatim so the warning reaches the page and the prompt regardless of what the model thinks.
const ALLERGY_CLASSES = [
  { match: /penicillin|amoxicillin|augmentin|co-amoxiclav|ampicillin|flucloxacillin|beta.?lactam/i, name: 'penicillins', members: 'penicillin V/G, amoxicillin, amoxicillin-clavulanate (Augmentin, co-amoxiclav), ampicillin, flucloxacillin, dicloxacillin, piperacillin', drugs: /\b(penicillin|amoxicillin|amoxicillin-clavulanate|augmentin|co-amoxiclav|ampicillin|flucloxacillin|dicloxacillin|piperacillin|tazocin)\b/i, caution: 'cephalosporins (cefalexin/cephalexin, cefuroxime, ceftriaxone) cross-react in a small minority; avoid them too if the penicillin reaction was anaphylaxis or severe. Usual alternatives for a dental or skin infection: clindamycin, doxycycline, erythromycin/clarithromycin/azithromycin, or metronidazole for dental abscess.' },
  { match: /sulfa|sulpha|sulfonamide|bactrim|septra|co-trimoxazole|trimethoprim/i, name: 'sulfonamides (sulfa drugs)', members: 'sulfamethoxazole-trimethoprim (Bactrim, Septra, co-trimoxazole), sulfadiazine, sulfasalazine, silver sulfadiazine cream', drugs: /\b(sulfamethoxazole|co-trimoxazole|bactrim|septra|sulfadiazine|sulfasalazine|silver sulfadiazine|flamazine)\b/i, caution: 'some diuretics (furosemide, hydrochlorothiazide) and sulfonylureas share the sulfonamide group but rarely cross-react.' },
  { match: /nsaid|ibuprofen|aspirin|naproxen|diclofenac|salicylate/i, name: 'NSAIDs / aspirin', members: 'ibuprofen (Advil, Motrin, Nurofen), naproxen (Aleve), aspirin, diclofenac (Voltaren), celecoxib, ketorolac, high-dose salicylates', drugs: /\b(ibuprofen|advil|motrin|nurofen|naproxen|aleve|aspirin|diclofenac|voltaren|celecoxib|ketorolac|indomethacin|meloxicam)\b/i, caution: 'paracetamol/acetaminophen is the usual safe painkiller for this group.' },
  { match: /codeine|opioid|opiate|morphine|tramadol|oxycodone/i, name: 'opioids', members: 'codeine, co-codamol, tramadol, morphine, oxycodone, hydrocodone, dihydrocodeine', drugs: /\b(codeine|co-codamol|tramadol|morphine|oxycodone|hydrocodone|dihydrocodeine|fentanyl)\b/i, caution: 'reactions to one opioid do not always mean all; but without medical help, treat the whole class as off-limits.' },
  { match: /erythromycin|macrolide|clarithromycin|azithromycin/i, name: 'macrolides', members: 'erythromycin, clarithromycin, azithromycin', drugs: /\b(erythromycin|clarithromycin|azithromycin)\b/i, caution: '' },
  { match: /tetracycline|doxycycline|minocycline/i, name: 'tetracyclines', members: 'doxycycline, minocycline, tetracycline', drugs: /\b(doxycycline|minocycline|tetracycline)\b/i, caution: '' },
  { match: /latex/i, name: 'latex', members: 'latex gloves, elastic bandages, some condoms, catheters, balloons', drugs: /\b(latex|gloves?|elastic bandage|tourniquet)\b/i, caution: 'use nitrile or vinyl gloves.' },
  { match: /iodine|povidone|betadine/i, name: 'iodine', members: 'povidone-iodine (Betadine) antiseptic, iodine water-purification tablets, iodine tincture', drugs: /\b(iodine|povidone|betadine|tincture)\b/i, caution: 'chlorhexidine or boiled saline for wounds; boiling or chlorine for water.' },
  { match: /bee|wasp|sting|venom/i, name: 'insect venom', members: 'bee, wasp and hornet stings', drugs: /\b(sting|stung|bee|wasp|hornet)\b/i, caution: 'anaphylaxis risk: epinephrine auto-injector first, then antihistamine.' },
];
function allergyFacts(persons, text) {
  const out = [];
  for (const p of persons) {
    if (!p || !p.allergies) continue;
    for (const c of ALLERGY_CLASSES) {
      if (!c.match.test(p.allergies)) continue;
      if (!c.drugs.test(text) && !c.match.test(text) && !/\b(antibiotic|painkiller|pain relief|infection|abscess|safe|take|give|medic\w*|drug|allerg\w*)\b/i.test(text)) continue;
      out.push({ text: `ALLERGY: ${p.name} is allergic to ${c.name} (profile says "${p.allergies}"). Do NOT give ${p.name}: ${c.members}.${c.caution ? ' ' + c.caution : ''}`, source: `${p.name}'s profile`, url: `/people/${p.id}`, allergy: true });
    }
  }
  return out;
}

// Deterministic condition guard: drugs that commonly make a listed condition worse. Same idea as the allergy guard.
const CONDITION_CLASSES = [
  { match: /crohn|colitis|\bibd\b|inflammatory bowel|ulcer(?!ative)|gastric ulcer|stomach ulcer|peptic|gerd|reflux|gastritis/i, name: 'Crohn\'s / colitis / ulcers / reflux', avoid: /\b(ibuprofen|advil|motrin|nurofen|naproxen|aleve|aspirin|diclofenac|voltaren|celecoxib|ketorolac|meloxicam|nsaids?|anti-inflammator\w*)\b/i, text: 'NSAIDs (ibuprofen, naproxen, aspirin, diclofenac) can trigger a flare or bleeding and should not be given. For pain use paracetamol/acetaminophen. For a Crohn\'s or colitis flare with no prescription left: fluids with salt and sugar, a low-residue diet (white rice, broth, bananas, eggs), rest; loperamide only for watery diarrhoea without fever or blood; a flare with fever, severe belly pain, or blood is beyond home care.' },
  { match: /kidney|renal|ckd|dialysis/i, name: 'kidney disease', avoid: /\b(ibuprofen|advil|motrin|naproxen|aleve|diclofenac|celecoxib|ketorolac|nsaids?|anti-inflammator\w*|magnesium|antacids?)\b/i, text: 'NSAIDs (ibuprofen, naproxen, diclofenac) harm failing kidneys; paracetamol/acetaminophen is the painkiller to use. Avoid magnesium-containing antacids and laxatives.' },
  { match: /asthma|copd|emphysema/i, name: 'asthma / COPD', avoid: /\b(aspirin|ibuprofen|naproxen|nsaids?|propranolol|metoprolol|atenolol|beta.?blockers?)\b/i, text: 'Aspirin and NSAIDs trigger attacks in some asthmatics; beta-blockers (propranolol, metoprolol, atenolol) can tighten the airways. Paracetamol/acetaminophen is safer.' },
  { match: /pregnan|expecting/i, name: 'pregnancy', avoid: /\b(ibuprofen|naproxen|aspirin|nsaids?|doxycycline|tetracycline|ciprofloxacin|warfarin|misoprostol|isotretinoin)\b/i, text: 'NSAIDs (especially after 20 weeks), doxycycline/tetracycline, ciprofloxacin and warfarin are not for pregnancy. Paracetamol/acetaminophen, amoxicillin (if no penicillin allergy) and cephalexin are the usual safe choices.' },
  { match: /high blood pressure|hypertension|heart failure|chf|cardiac|heart disease|coronary|afib|atrial fib/i, name: 'blood pressure / heart disease', avoid: /\b(pseudoephedrine|sudafed|phenylephrine|decongestants?|ibuprofen|naproxen|nsaids?|salt tablets?)\b/i, text: 'Decongestants (pseudoephedrine, phenylephrine) raise blood pressure and strain the heart; NSAIDs raise pressure and cause fluid retention. Use saline for congestion and paracetamol/acetaminophen for pain.' },
  { match: /warfarin|coumadin|blood thinner|anticoagul|eliquis|apixaban|xarelto|rivaroxaban|clopidogrel|plavix/i, name: 'blood thinners', avoid: /\b(aspirin|ibuprofen|naproxen|nsaids?|diclofenac)\b/i, text: 'Aspirin and NSAIDs on top of a blood thinner cause serious bleeding. Paracetamol/acetaminophen only.' },
  { match: /liver|cirrhosis|hepatitis|alcoholi/i, name: 'liver disease', avoid: /\b(paracetamol|acetaminophen|tylenol)\b/i, text: 'Paracetamol/acetaminophen must be limited (no more than 2 g a day, none with alcohol); NSAIDs are also risky. Small doses, spaced out.' },
  { match: /diabet/i, name: 'diabetes', avoid: /\b(prednisone|prednisolone|dexamethasone|steroids?|sugary drinks?|glucose tablets)\b/i, text: 'Steroids send blood sugar up sharply. Watch sugar closely with any illness; see the Diabetes in an Emergency article for running out of insulin or tablets.' },
  { match: /epilep|seizure/i, name: 'epilepsy / seizures', avoid: /\b(tramadol|bupropion|wellbutrin|diphenhydramine|benadryl)\b/i, text: 'Tramadol and bupropion lower the seizure threshold; so does stopping anti-seizure medication suddenly. Never skip doses to stretch supply; taper only if there is truly no more.' },
  { match: /g6pd/i, name: 'G6PD deficiency', avoid: /\b(sulfa\w*|bactrim|co-trimoxazole|aspirin|nitrofurantoin|primaquine|fava)\b/i, text: 'Sulfa drugs, aspirin in high doses, nitrofurantoin and fava beans cause red-cell breakdown.' },
  { match: /glaucoma|enlarged prostate|bph|urinary retention/i, name: 'glaucoma / prostate', avoid: /\b(diphenhydramine|benadryl|chlorphenamine|antihistamines?|pseudoephedrine|decongestants?)\b/i, text: 'Older antihistamines (diphenhydramine) and decongestants can trigger acute glaucoma or urinary retention. Loratadine or cetirizine are safer.' },
  { match: /vasovagal|syncope|faint/i, name: 'vasovagal fainting', avoid: /\b(dehydrat\w*|standing (still )?for long|hot (bath|shower)|skip\w* meals?)\b/i, text: 'Faints come with dehydration, heat, standing still and skipped meals: keep fluids and salt up, sit or lie down at the first warning, never let them stand up fast.' },
];
function conditionFacts(persons, text) {
  const out = [];
  for (const p of persons) {
    if (!p || !p.conditions) continue;
    for (const c of CONDITION_CLASSES) {
      if (!c.match.test(p.conditions)) continue;
      if (!c.avoid.test(text) && !c.match.test(text) && !/\b(give|take|medic\w*|drug|pill|pain\w*|out of|ran out|run out|flare|treat\w*|safe|ok)\b/i.test(text)) continue;
      out.push({ text: `CONDITION: ${p.name} has ${c.name} (profile says "${p.conditions}"). ${c.text}`, source: `${p.name}'s profile`, url: `/people/${p.id}`, guard: c.avoid, who: p.name });
    }
  }
  return out;
}

// Exact answers for questions about the household's own records: no model, no guessing.
function recordAnswer(q, s) {
  const ql = q.toLowerCase().trim();
  const hs = household.summary(s.units, s.water_lpd, s.food_kcal, s); const u = unitFns(s);
  const fmtDays = d => d === null ? 'unknown' : !Number.isFinite(d) ? 'indefinite (the source covers daily needs)' : `${d.toFixed(1)} days`;
  let m;
  if (/\b(how (many|much) (days?|long)|days? of|how long (will|does|do|can)|enough)\b/.test(ql) && /\bwater\b/.test(ql) && !/\b(purif|boil|filter|treat|safe to drink|find)\b/.test(ql)) {
    const w = hs.water; const need = /\b(week|7 days)\b/.test(ql) ? 7 : /\b(month|30 days)\b/.test(ql) ? 30 : /\b(two weeks|2 weeks|14 days)\b/.test(ql) ? 14 : null;
    return { text: `Water: ${u.litres(w.litres)} logged for ${w.heads} people at ${u.imp ? (w.lpd / 3.785).toFixed(2) + ' gal' : w.lpd + ' L'} each per day = ${fmtDays(w.storedDays)}${w.yield > 0 ? `, stretched to ${fmtDays(w.days)} by the ${u.litres(w.yield)}/day source` : ''}.${need ? ` ${(Number.isFinite(w.days) ? w.days : Infinity) >= need ? 'That covers' : 'That does NOT cover'} ${need} days.` : ''}${w.exact ? '' : ' Part of this is a guess: set container sizes on the inventory page for an exact figure.'}`, url: '/inventory#water' };
  }
  if (/\b(how (many|much) (days?|long)|days? of|how long (will|does|do|can)|enough)\b/.test(ql) && /\bfood\b/.test(ql) && !/\b(cook|preserv|store|grow|forage|find)\b/.test(ql)) {
    const f = hs.food; const need = /\b(week|7 days)\b/.test(ql) ? 7 : /\b(month|30 days)\b/.test(ql) ? 30 : /\b(two weeks|2 weeks|14 days)\b/.test(ql) ? 14 : null;
    return { text: `Food: about ${Math.round(f.kcal).toLocaleString()} kcal logged for ${f.heads} people at ${f.kcalPerPerson} kcal each per day = ${fmtDays(f.days)}.${need ? ` ${f.days >= need ? 'That covers' : 'That does NOT cover'} ${need} days.` : ''}${f.unknown.length ? ` Not counted (no calorie figure): ${f.unknown.map(i => i.name).join(', ')}.` : ''}`, url: '/inventory#food' };
  }
  if (/\b(how (many|much) (days?|long)|days? of|how long (will|does|do|can))\b/.test(ql) && /\b(fuel|generator|propane|gasoline|gas|diesel)\b/.test(ql)) {
    const g = hs.fuel.gen; return { text: g.litres > 0 ? `Generator fuel: ${u.litres(g.litres)} of ${g.fuel} logged; at ${g.lph} L/h for ${g.hours} h/day that is about ${g.hoursTotal.toFixed(0)} hours = ${fmtDays(g.days)}. Other fuel: ${Object.entries(hs.fuel.by).filter(([k]) => k !== g.fuel).map(([k, v]) => `${k} ${['wood', 'charcoal', 'other'].includes(k) ? v : u.litres(v)}`).join(', ') || 'none'}.` : `No ${g.fuel} is logged in the inventory, so the generator figure is zero. Other fuel logged: ${Object.entries(hs.fuel.by).map(([k, v]) => `${k} ${['wood', 'charcoal', 'other'].includes(k) ? v : u.litres(v)}`).join(', ') || 'none'}.`, url: '/inventory#fuel' };
  }
  // "do we have X", "how much X do we have", "do I have enough X to last a week", "is there any X"
  if ((m = /^(?:do (?:we|i) have|have we got|is there (?:any|some)|how (?:much|many)|do (?:we|i) have enough|have (?:we|i) got enough|enough)\s+(?:any\s+|some\s+|enough\s+)?(.+?)(?:\s+(?:do (?:we|i) have|have we got|left|on hand|in stock|in the (?:inventory|house|cabinet)|to last\b.*|for\b.*))?\s*\??$/.exec(ql)) && !/\b(water|food|fuel)\b/.test(m[1]) && m[1].split(/\s+/).length <= 4) {
    const name = m[1].replace(/^(the|our|my)\s+/, '').trim();
    const items = inventory.all().filter(i => i.name.toLowerCase().includes(name) || name.includes(i.name.toLowerCase()) || name.replace(/s$/, '') === i.name.toLowerCase().replace(/s$/, ''));
    if (!items.length) return { text: `No ${name} is logged in the inventory, so I can't say how much there is. If you have some, tell me: "add 2 ${name}" (with the amount).`, url: '/inventory' };
    return { text: items.map(i => `${i.name}: ${i.qty}${i.unit ? ' ' + i.unit : ''}${i.each ? ` × ${i.each} ${i.each_unit}` : ''}${i.location ? ' (' + i.location + ')' : ''}${i.expires ? ', expires ' + i.expires : ''}`).join('; ') + '.' + (/\b(enough|last|week|month|days?)\b/.test(ql) ? ' Whether that lasts depends on how fast it is used; the box only tracks the count.' : ''), url: '/inventory' };
  }
  // "out of <medication>": say whose prescription it is and what the profile shows
  if ((m = /\b(?:out of|ran out of|run out of|no more|finished)\s+(?:her |his |their |the |my )?([a-z][a-z0-9 .-]{2,40}?)(?:\s*[,.?!]|\s+(?:what|how|and|so|now|today|yesterday)\b|$)/.exec(ql))) {
    const med = m[1].trim(); const hits = household.medicationStatus({ all: true }).filter(x => x.name.toLowerCase().includes(med) || med.includes(x.name.toLowerCase()));
    if (hits.length) return { text: hits.map(x => `${x.name} is ${x.person}'s prescription${x.critical ? ' (marked CRITICAL)' : ''}; the profile shows ${x.days === null ? 'no days-left figure' : Math.round(x.days) + ' days left'}. To record it as gone: "${x.person} is out of ${x.name}".`).join(' '), url: `/people/${hits[0].personId}`, soft: true };
  }
  // people facts
  const fam = people.all(); const first = n => n.split(/\s+/)[0].toLowerCase();
  const who = fam.find(p => new RegExp(`\\b${first(p.name)}(?:'s|s')?\\b`, 'i').test(ql));
  if (/\bwho\b.*\ballerg/.test(ql) || /\ballergies\b.*\b(family|everyone|anyone|household)\b/.test(ql)) { const a = fam.filter(p => p.allergies); return { text: a.length ? a.map(p => `${p.name}: ${p.allergies}`).join('; ') + '.' : 'No allergies are listed on any profile.', url: '/people' }; }
  if (who && /\ballerg/.test(ql)) return { text: `${who.name}'s allergies: ${who.allergies || 'none listed'}.`, url: `/people/${who.id}` };
  if (who && /\b(medication|medicine|meds|take|taking|prescri)/.test(ql) && !/\b(give|can|should|safe|instead|alternative|out of|run)\b/.test(ql)) { const ms = household.medicationStatus({ all: true }).filter(x => x.personId === who.id); return { text: ms.length ? `${who.name}'s medications: ${ms.map(x => `${x.name}${x.critical ? ' (critical)' : ''}${x.days !== null ? `, ${Math.round(x.days)} days left` : ', days left not set'}`).join('; ')}.` : `${who.name} has no medications listed.`, url: `/people/${who.id}` }; }
  if (who && /\bcondition/.test(ql)) return { text: `${who.name}'s conditions: ${who.conditions || 'none listed'}.`, url: `/people/${who.id}` };
  if (who && /\bblood\b/.test(ql)) return { text: `${who.name}'s blood type: ${who.blood_type || 'not recorded'}.`, url: `/people/${who.id}` };
  if (who && /\b(born|birthday|date of birth|how old|age)\b/.test(ql)) return { text: `${who.name}: born ${who.dob || 'date not recorded'}${who.dob ? `, age ${ageOf(who.dob)}` : ''}.`, url: `/people/${who.id}` };
  if (who && /\b(weigh|weight)\b/.test(ql)) return { text: `${who.name}'s weight: ${who.weight || 'not recorded'}.`, url: `/people/${who.id}` };
  if (who && /\b(doctor|pharmacy)\b/.test(ql) && !/\b(call|contact|reach|phone)\b/.test(ql)) return { text: `${who.name}'s doctor/pharmacy: ${who.doctor || 'not recorded'}.`, url: `/people/${who.id}` };
  if (who && /\bskill/.test(ql)) return { text: `${who.name}'s skills: ${who.skills || 'none listed'}.`, url: `/people/${who.id}` };
  if (/\b(who|which (people|family members?)) (is|are) (in the family|on record|in the household)\b|^who('s| is) (here|in the house)/.test(ql)) return { text: fam.length ? `On record: ${fam.map(p => p.name).join(', ')} (${fam.length}).` : 'No family profiles yet.', url: '/people' };
  if (/\b(open tasks?|what tasks|to.?do list|what needs to be done|what('s| is) (left|outstanding))\b/.test(ql)) { const o = tasks.open(); return { text: o.length ? 'Open tasks: ' + o.map(t => `${t.title}${t.owner ? ' (' + t.owner + ')' : ''}${t.due ? ', due ' + t.due : ''}`).join('; ') + '.' : 'No open tasks.', url: '/tasks' }; }
  if ((m = /\b(?:what('s| is) |)(\w+)(?:'s)? (?:phone|number)\b/.exec(ql)) && !who) { const c = contacts.all().find(c => first(c.name) === m[2] || c.name.toLowerCase().includes(m[2])); if (c) return { text: `${c.name}: ${c.phone || 'no phone recorded'}${c.radio ? ', radio ' + c.radio : ''}${c.address ? ', ' + c.address : ''}.`, url: '/contacts' }; }
  if (/\b(where (do|are) we|our location|what('s| is) our (town|location|address)|where is (the|this) box)\b/.test(ql)) return { text: s.location_name || s.lat !== '' ? `Location: ${s.location_name || ''}${s.lat !== '' ? ` (${s.lat}, ${s.lon})` : ''}.` : 'No location is set (Settings).', url: '/settings' };
  return null;
}

// Conversation turns from the client: [{ q, a }] most recent last. Trimmed so the passages still fit.
function historyMessages(history) {
  const msgs = []; let budget = 6000;
  for (const t of (Array.isArray(history) ? history : []).slice(-6).reverse()) {
    const q = String(t.q || '').slice(0, 600), a = String(t.a || '').replace(/^EVIDENCE[\s\S]*?ANSWER:?\s*/i, '').slice(0, 1500);
    if (!q) continue; if (budget - q.length - a.length < 0) break; budget -= q.length + a.length;
    msgs.unshift({ role: 'user', content: q }, { role: 'assistant', content: a || '(no answer)' });
  }
  return msgs;
}

async function askHandler(req, res, { q, personId, history, debug, pendingToken }) {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  const emit = o => res.write(JSON.stringify(o) + '\n');
  if (!q) { emit({ error: 'empty question' }); return res.end(); }
  // ---- actions on the household's records ----
  let currentCall = null;
  const finishAction = (text, extra = {}) => { if (currentCall && extra.did) extra = { ...extra, tool: currentCall.tool, args: currentCall.args };  if (extra.keep && pendingToken) emit({ confirm: { token: pendingToken } }); emit({ action: { text, ...extra } }); emit({ final: text, struck: [] }); asks.add(q, personId ? Number(personId) : null, []); emit({ done: true, ms: 0 }); res.end(); };
  // An open "how much?" question: a bare amount answers it; anything else moves on.
  if (pendingToken && actions.isClarify(pendingToken)) {
    let answered = null; try { answered = actions.answerClarify(pendingToken, q); } catch (e) { if (e.clarify) { const c = actions.askClarify(e); emit({ confirm: { token: c.token } }); return finishAction(c.question); } }
    if (answered) { currentCall = answered; try { const r = await actions.prepare(answered); if (r.confirm) { emit({ confirm: r.confirm }); return finishAction(`I'll ${r.confirm.summary}. Say "yes" to confirm or "no" to cancel.`); } return finishAction(r.text, { url: r.url, did: true }); } catch (e) { return finishAction(e.message); } }
    actions.cancel(pendingToken);
  }
  const word = pendingToken ? actions.pendingWord(pendingToken) : null;
  if (pendingToken && (word ? q.trim() === word || actions.YES.test(q) : actions.YES.test(q))) { try { const r = await actions.confirm(pendingToken, q); setTimeout(() => estimateUnknownFoods().catch(() => {}), 50); return finishAction(r.text, { url: r.url, did: true }); } catch (e) { return finishAction(e.message, { url: '', did: false, keep: !/expired/.test(e.message) }); } }
  if (pendingToken && actions.NO.test(q)) { actions.cancel(pendingToken); return finishAction('Cancelled; nothing was changed.'); }
  if (!pendingToken && (actions.YES.test(q) || actions.NO.test(q)) && q.split(/\s+/).length <= 3) return finishAction(actions.YES.test(q) ? 'Nothing is waiting for a yes. Tell me what to do, e.g. "add 2 jugs of water, 5 gallons each".' : 'Okay, nothing was changed.');
  // Context for follow-ups: the last action this conversation took (the client sends it back with the history).
  const lastAction = (Array.isArray(history) ? [...history].reverse().map(t => t && t.action).find(a => a && a.tool) : null) || null;
  const follow = actions.resolveFollowUp(q, lastAction);
  if (follow && follow.ask) return finishAction(follow.ask);
  let call = follow || actions.parse(q);
  if (call && call.args && call.args.needsContext) { if (lastAction && lastAction.args && lastAction.args.name) call = { tool: call.tool, args: { ...call.args, name: lastAction.args.name, needsContext: undefined } }; else return finishAction(`${call.tool === 'inventory.use' ? 'Used some of what' : 'Add what'}? Name the item, e.g. "add another gallon of water".`); }
  // A parse the phrase parser isn't sure about (digits or size words left in the item name) is not acted on: the model gets a go, with context.
  const shaky = call && call.args && (call.args.shaky || (Array.isArray(call.args.items) && call.args.items.some(i => i.shaky)));
  if (shaky) call = null;
  if (!call && (shaky || actions.COMMANDISH.test(q) || actions.STATEMENT.test(q))) {
    try {
      const raw = await llm.complete([{ role: 'system', content: actions.toolPrompt() }, { role: 'user', content: (lastAction ? `Previous action in this conversation: ${lastAction.tool} ${JSON.stringify(lastAction.args)} — words like "another", "more", "it", "same" refer to that item.\n` : '') + q }], { json: true, signal: AbortSignal.timeout(60000) });
      let parsed = null; try { parsed = JSON.parse(raw); } catch {}
      const v = actions.validate(parsed);
      if (v && v.missing) return finishAction(`I can do that, but I need one more thing: ${v.missing.replace(/_/g, ' ')}.`);
      // The model's reading of a message is a proposal, never an action: it is always confirmed first.
      if (v && !v.none) { call = { ...v, confirmFirst: true }; if (call.tool === 'inventory.add' && call.args) { const n = String(call.args.name || ''); if (/\d/.test(n) || /,/.test(n) || !n.trim()) call = null; } }
    } catch (e) { console.warn('[p52] tool extraction', e.message); }
    if (!call && shaky) return finishAction(`I didn't follow that well enough to change anything. Say it like "add 5 jugs of water, 5 gallons each" (how many, what, and the size of each).`);
  }
  if (call && call.args && call.args.shaky !== undefined) call = { tool: call.tool, args: { ...call.args, shaky: undefined } };
  if (call) {
    currentCall = call;
    try {
      const r = await actions.prepare(call);
      if (r.confirm) { emit({ confirm: r.confirm }); return finishAction(r.confirm.word ? `⚠ I will ${r.confirm.summary}. To go ahead, type exactly ${r.confirm.word}. Anything else cancels.` : `I'll ${r.confirm.summary}. Say "yes" to confirm or "no" to cancel.`); }
      if (/^inventory\./.test(call.tool)) setTimeout(() => estimateUnknownFoods().catch(() => {}), 50);
      return finishAction(r.text, { url: r.url, did: true });
    } catch (e) { if (e.clarify) { const c = actions.askClarify(e); emit({ confirm: { token: c.token } }); return finishAction(c.question); } return finishAction(e.message); }
  }
  const explicit = personId ? people.get(Number(personId)) : null;
  const last = Array.isArray(history) && history.length ? history[history.length - 1] : null;
  const prev0 = last ? `${last.q || ''} ${String(last.a || '').slice(0, 1500)}` : '';
  const pronoun = /\b(he|she|they|him|her|his|hers|their|them|instead|also|too|same)\b/i.test(q);
  const ctx = householdContext(q, explicit, pronoun ? prev0 : '');   // a pronoun pulls the previous turn's people in; never its topics
  const person = ctx.person;
  // Follow-ups ("what about for her?", "and the dose?") carry the previous question into retrieval.
  const prev = Array.isArray(history) && history.length ? String(history[history.length - 1].q || '') : '';
  // A follow-up: a pronoun, a fragment, or a short statement that isn't a fresh question ("i dont have an ax", "no the tree"). A short new question ("can i watch netflix") is not.
  const words = q.split(/\s+/).length; const freshQ = /^(how|what|what's|who|where|when|why|which|can|could|should|is|are|do|does|did|will|would|tell|explain|give|show|list)\b/i.test(q) || /\?\s*$/.test(q);
  const followUp = !!prev && (/\b(it|that|this|them|those|these|he|she|they|him|her|his|their|same|also|too|instead|what about|and)\b/i.test(q) || words <= 3 || (words <= 7 && !freshQ));
  let passages = passagesFor(followUp ? `${q} ${prev}` : q, person);
  // Questions about the family's own records: the records are the evidence; keep at most one guide article and no library books.
  if (ctx.recordQ) passages = passages.filter(p => !p.url.startsWith('/library/') && !p.title.startsWith('Profile:')).slice(0, 1);
  else if (ctx.hasRecords) passages = passages.filter(p => !p.title.startsWith('Profile:'));
  if (ctx.hasRecords) passages.unshift({ title: 'HOUSEHOLD RECORDS (this family\'s own data on the box; complete and authoritative; anything not listed here is not logged)', url: ctx.recordQ ? '/inventory' : '/people', text: ctx.text });
  // Questions the records can answer exactly are answered from the records. The model only joins in when advice is asked for.
  const rec = recordAnswer(q, settings.all());
  const adviceQ = /\b(should|how (do|can|could|would|to)|what (should|can|could|do) (we|i|she|he|they)|recommend|advice|advise|safe|what if|conserve|ration|stretch|make it last|instead|alternative|treat|help)\b/i.test(q);
  if (rec && !adviceQ && !rec.soft) { emit({ facts: [{ text: rec.text, source: 'your records', url: rec.url }] }); emit({ final: rec.text, struck: [] }); const rid = asks.add(q, person ? person.id : null, ['records']); asks.finish(rid, rec.text, 0); emit({ done: true, ms: 0 }); return res.end(); }
  if (rec) passages.unshift({ title: 'FROM THE RECORDS (exact; use these numbers and nothing else for them)', url: rec.url, text: rec.text });
  const medicalQ = !!person && /\b(medic\w*|meds|drug|dose|dosage|pill|tablet|interact\w*|allerg\w*|safe|take|taking|symptom|condition|pain|fever|sick|ill|insulin|inhaler|blood|pressure|sugar|rash|swell\w*|breath\w*|chest|heart|stroke|run\w* out|substitut\w*|alternative)\b/i.test(q);
  emit({ sources: passages.map(p => ({ title: p.title, url: p.url })), person: person ? { id: person.id, name: person.name } : null });
  if (debug) emit({ passages: passages.map(p => ({ title: p.title, text: p.text })), household: ctx.text });
  const guideHit = passages.find(p => p.hinted);
  if (guideHit) emit({ guide: { title: guideHit.title, url: guideHit.url, html: render(guideHit.text.slice(0, 2600)).html } });
  const guardPersons = person ? [person] : [];
  const facts = [...(rec ? [{ text: rec.text, source: 'your records', url: rec.url }] : []), ...allergyFacts(guardPersons, q + ' ' + prev), ...conditionFacts(guardPersons, q + ' ' + prev), ...(person ? referenceFacts(q, passages) : [])];
  if (facts.length) { emit({ facts }); passages.unshift({ title: 'KEY FACTS from the drug reference (quote these exactly; they override everything else)', url: '', text: facts.map(f => `• ${f.text} (${f.source})`).join('\n') }); }
  const ctrl = new AbortController();
  req.on('close', () => ctrl.abort());
  const helpMode = settings.get('help') || 'none';
  const askId = asks.add((prev ? '↳ ' : '') + q, person ? person.id : null, passages.map(p => p.title)); const t0 = Date.now(); let answer = '';
  const kw = t => new Set(search.keywords(String(t || '')).map(k => k.replace(/(ing|ed|es|s)$/, '')));
  const qk = kw(q), pk = kw(prev);
  const related = followUp || [...qk].some(k => k.length > 3 && pk.has(k));
  const hist = related ? historyMessages(history) : [];   // a new subject gets a clean slate: no dragging the last topic along
  const messages = [{ role: 'system', content: llm.systemPrompt({ help: helpMode, household: ctx.roster }) }, ...hist, { role: 'user', content: (related ? '' : 'NEW TOPIC, unrelated to anything earlier. ') + llm.userTurn(q, passages, { medical: medicalQ, help: helpMode }) }];
  try { await llm.chat(messages, token => { answer += token; emit({ token }); }, { signal: ctrl.signal }); }
  catch (e) { if (!ctrl.signal.aborted) emit({ error: e.message }); answer += '\n[error: ' + e.message + ']'; }
  // Repetition guard: a reply that is mostly the previous reply is a model stuck on the last topic. Try once more with no history; failing that, say so.
  const sim = (a, b) => { const A = new Set(String(a).toLowerCase().split(/\W+/).filter(w => w.length > 3)), B = new Set(String(b).toLowerCase().split(/\W+/).filter(w => w.length > 3)); if (A.size < 25 || B.size < 25) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / (A.size + B.size - n); };   // Jaccard; short answers can't be 'repeats'
  const lastA = last ? String(last.a || '') : ''; const streamed = answer;
  if (lastA && sim(answer, lastA) > 0.5 && !ctrl.signal.aborted) {
    let retry = '';
    try { await llm.chat([{ role: 'system', content: llm.systemPrompt({ help: helpMode, household: ctx.roster }) }, { role: 'user', content: 'Answer ONLY this question, on its own, in a few lines. If the box has nothing on it, say so in one sentence and stop. ' + llm.userTurn(q, passages.filter(p => !/HOUSEHOLD RECORDS/.test(p.title)), { medical: medicalQ, help: helpMode }) }], t => { retry += t; }, { signal: ctrl.signal }); } catch {}
    answer = retry && sim(retry, lastA) <= 0.5 ? retry : `I don't have anything useful on this box about that, and I'd only be guessing. Try the search box, or ask it a different way.`;
  }
  let { text: cleaned, struck } = llm.stripHelpSentences(answer, helpMode);
  // condition post-check: the model named a drug this person's condition rules out
  for (const f of facts.filter(f => f.guard)) { const bad = answer.split(/(?<=[.!?])\s+|\n/).some(sent => f.guard.test(sent) && !/\b(not|never|no|avoid|cannot|can't|don't|do not|shouldn't|should not|unsafe|dangerous|rules? out|instead of|rather than|trigger|worse)\b/i.test(sent)); if (bad) cleaned += `\n\n⚠ CHECK: the answer above suggests something ${f.who}'s condition rules out. ${f.text}`; }
  const late = allergyFacts(person ? [person] : [], answer).filter(f => !facts.some(x => x.text === f.text));
  for (const f of [...facts.filter(f => f.allergy), ...late]) { const c = ALLERGY_CLASSES.find(c => f.text.includes(`allergic to ${c.name}`)); const positive = answer.split(/(?<=[.!?])\s+|\n/).some(sent => c && c.drugs.test(sent) && !/\b(not|never|no|avoid|cannot|can't|don't|do not|shouldn't|should not|out|allergic|rules? out|instead of|rather than|unsafe|dangerous)\b/i.test(sent)); if (positive) { cleaned += `\n\n⚠ CHECK: the answer above names a drug from a class ${person.name} is allergic to. ${f.text}`; struck = struck || []; } }
  if (struck.length || cleaned !== streamed) emit({ final: cleaned, struck });   // the page swaps the streamed text for the cleaned version
  asks.finish(askId, cleaned + (struck.length ? '\n[removed ' + struck.length + ' call-for-help sentence(s)]' : ''), Date.now() - t0);
  emit({ done: true, ms: Date.now() - t0 });
  res.end();
}
GET(/^\/api\/ask$/, (req, res, m, url) => askHandler(req, res, { q: (url.searchParams.get('q') || '').trim().slice(0, 500), personId: url.searchParams.get('person'), history: [], debug: url.searchParams.has('debug') }));
POST(/^\/api\/ask$/, async (req, res) => {
  let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 2e5) { res.writeHead(413); return res.end('too large'); } }
  let j = {}; try { j = JSON.parse(body || '{}'); } catch { res.writeHead(400); return res.end('bad json'); }
  return askHandler(req, res, { q: String(j.q || '').trim().slice(0, 500), personId: j.person, history: j.history, debug: !!j.debug, pendingToken: typeof j.pending === 'string' ? j.pending.slice(0, 16) : null });
});

// ---- Inventory ----
GET(/^\/inventory$/, (req, res) => { const s = settings.all(); page(res, 'Inventory', v.inventoryPage(inventory.all(), inventory.expiringSoon(), { water: household.waterStatus(s.units === 'imperial', s.water_lpd, s.water_yield), food: household.foodStatus(household.residents().length || 2, s.food_kcal), fuel: household.fuelStatus({ fuel: s.gen_fuel, lph: s.gen_lph, hours: s.gen_hours }), u: unitFns(s), itemLitres: household.itemLitres, kcalPerUnit: household.kcalPerUnit, VOLUME_UNITS }), { active: 'inventory' }); });
POST(/^\/inventory$/, async (req, res) => { const f = await readForm(req); if (f.name) { inventory.add(f); setTimeout(() => estimateUnknownFoods().catch(() => {}), 50); } redirect(res, '/inventory'); });
POST(/^\/inventory\/(\d+)\/qty$/, async (req, res, m) => {
  const f = await readForm(req);
  const qty = (Number.isFinite(Number(f.qty)) ? Number(f.qty) : 0) + (Number(f.delta) || 0);
  inventory.setQty(id(m), Math.max(0, qty)); reindexSoon();
  if (req.headers['x-requested-with'] === 'fetch') return send(res, 200, JSON.stringify({ qty: Math.max(0, qty) }), 'application/json');
  redirect(res, '/inventory');
});
POST(/^\/inventory\/merge$/, async (req, res) => { const f = await readForm(req); const r = inventory.merge(Number(f.from), Number(f.into)); reindexSoon(); redirect(res, '/inventory' + (r ? '#' + r.category : '')); });
POST(/^\/inventory\/(\d+)\/kcal$/, async (req, res, m) => { const f = await readForm(req); if (inventory.get(id(m))) inventory.setKcal(id(m), f.kcal); redirect(res, '/inventory#food'); });
POST(/^\/inventory\/(\d+)\/size$/, async (req, res, m) => { const f = await readForm(req); if (inventory.get(id(m))) inventory.setSize(id(m), f.each, f.each_unit); redirect(res, '/inventory'); });
POST(/^\/inventory\/(\d+)\/delete$/, (req, res, m) => { inventory.remove(id(m)); redirect(res, '/inventory'); });

// ---- Notes ----
GET(/^\/notes$/, (req, res) => page(res, 'Notes', v.notesPage(notes.all()), { active: 'notes' }));
POST(/^\/notes$/, async (req, res) => { const f = await readForm(req); if (f.title) notes.add(f.title, f.body || ''); redirect(res, '/notes'); });
GET(/^\/notes\/(\d+)$/, (req, res, m) => { const n = notes.get(id(m)); n ? page(res, n.title, v.notePage(n, render(n.body).html), { active: 'notes' }) : notFound(res, req.url); });
POST(/^\/notes\/(\d+)$/, async (req, res, m) => { const f = await readForm(req); notes.update(id(m), f.title, f.body || ''); redirect(res, `/notes/${id(m)}`); });
POST(/^\/notes\/(\d+)\/delete$/, (req, res, m) => { notes.remove(id(m)); redirect(res, '/notes'); });

// ---- Log ----
GET(/^\/log$/, (req, res) => page(res, 'Log', v.logPage(log.recent()), { active: 'log' }));

// ---- Captive portal: every OS probes one of these when it joins a Wi-Fi; answering with a redirect makes the phone open the box ----
for (const probe of ['/generate_204', '/gen_204', '/hotspot-detect.html', '/connecttest.txt', '/ncsi.txt', '/success.txt', '/canonical.html', '/redirect', '/check_network_status.txt'])
  GET(new RegExp('^' + probe.replace(/[.]/g, '\\.') + '$'), (req, res) => { res.writeHead(302, { Location: `http://${req.headers.host || 'localhost'}/`, 'Cache-Control': 'no-store' }); res.end(); });

// ---- Backup, mirror, print pack ----
GET(/^\/api\/backup\.json$/, async (req, res) => send(res, 200, JSON.stringify(await backup.snapshot()), 'application/json'));
// One-file backup: POST so the passphrase never sits in a URL or the browser history. The answer is a download.
POST(/^\/backup\/download$/, async (req, res) => {
  const f = await readForm(req);
  try { const b = await backup.bundle({ passphrase: String(f.passphrase || '') }); res.writeHead(200, { 'Content-Type': b.type, 'Content-Length': b.data.length, 'Content-Disposition': `attachment; filename="${b.name}"`, 'Cache-Control': 'no-store' }); res.end(b.data); }
  catch (e) { send(res, 500, v.layout('Backup', `<h1>Backup failed</h1><p>${v.esc(e.message)}</p><p><a href="/settings#backup">Back</a></p>`)); }
});
GET(/^\/backup\.zip$/, async (req, res) => { const b = await backup.bundle(); res.writeHead(200, { 'Content-Type': b.type, 'Content-Length': b.data.length, 'Content-Disposition': `attachment; filename="${b.name}"`, 'Cache-Control': 'no-store' }); res.end(b.data); });
POST(/^\/settings\/restore-file$/, async (req, res) => {
  let fields, files;
  try { ({ fields, files } = await readMultipart(req, { maxBytes: 512 * 1024 * 1024 })); } catch (e) { return send(res, 400, v.layout('Restore', `<h1>Restore failed</h1><p>${v.esc(e.message)}</p><p><a href="/settings#backup">Back</a></p>`)); }
  if ((fields.confirm || '').trim() !== 'RESTORE') return send(res, 400, v.layout('Restore', '<h1>Not restored</h1><p>You have to type <b>RESTORE</b> exactly. Nothing was changed. <a href="/settings#backup">Back</a></p>'));
  if (!files.file || !files.file.data?.length) return send(res, 400, v.layout('Restore', '<h1>No file</h1><p>Choose the backup file first. Nothing was changed. <a href="/settings#backup">Back</a></p>'));
  try { const r = await backup.restoreBundle(files.file.data, String(fields.passphrase || '')); search.indexRecords(); console.log('[p52] household restored from uploaded file'); send(res, 200, v.layout('Restored', `<h1>Restored</h1><p>Household data from <b>${v.esc(r.host || 'a backup file')}</b> taken ${v.esc((r.at || '').slice(0, 16).replace('T', ' '))}: ${r.people} profile(s). <a href="/guide">Home</a></p>`)); }
  catch (e) { send(res, 400, v.layout('Restore', `<h1>Restore failed</h1><p>${v.esc(e.message)}</p><p>Nothing was changed. <a href="/settings#backup">Back</a></p>`)); }
});
POST(/^\/settings\/backup$/, async (req, res) => { try { await backup.writeLocal(); } catch (e) { return send(res, 500, v.layout('Backup', `<h1>Backup failed</h1><p>${v.esc(e.message)}</p>`)); } redirect(res, '/settings?saved=1#backup'); });
POST(/^\/settings\/mirror$/, async (req, res) => { const f = await readForm(req); settings.set('mirror_url', String(f.mirror_url || '').trim().slice(0, 200).replace(/\/+$/, '')); settings.set('mirror_pin', String(f.mirror_pin || '').trim().slice(0, 8)); redirect(res, '/settings?saved=1#backup'); });
POST(/^\/settings\/mirror\/pull$/, async (req, res) => { try { await backup.pullMirror(settings.get('mirror_url'), settings.get('mirror_pin')); } catch (e) { return send(res, 400, v.layout('Mirror', `<h1>Could not pull</h1><p>${v.esc(e.message)}</p><p><a href="/settings#backup">Back</a></p>`)); } redirect(res, '/settings?saved=1#backup'); });
POST(/^\/settings\/restore$/, async (req, res) => {
  const f = await readForm(req);
  if ((f.confirm || '').trim() !== 'RESTORE') return send(res, 400, v.layout('Restore', '<h1>Not restored</h1><p>You have to type <b>RESTORE</b> exactly. Nothing was changed. <a href="/settings#backup">Back</a></p>'));
  try { const r = await backup.restore(String(f.file || '')); search.indexRecords(); console.log('[p52] household restored from', f.file); send(res, 200, v.layout('Restored', `<h1>Restored</h1><p>Household data from <b>${v.esc(r.host || '')}</b> taken ${v.esc((r.at || '').slice(0, 16).replace('T', ' '))}: ${r.people} profile(s). <a href="/guide">Home</a></p>`)); }
  catch (e) { send(res, 400, v.layout('Restore', `<h1>Restore failed</h1><p>${v.esc(e.message)}</p><p><a href="/settings#backup">Back</a></p>`)); }
});
GET(/^\/print$/, (req, res) => {
  const s = settings.all();
  const articles = ['reference/start-here', 'reference/first-72-hours', 'water/purifying-water', 'medical/bleeding-and-wounds', 'medical/cpr-and-choking', 'medical/burns', 'medical/fractures-and-sprains', 'medical/dehydration', 'shelter/utilities-shutoff', 'shelter/fire-safety', 'shelter/staying-warm', 'communication/radio-reference']
    .map(ref => { const [sec, slug] = ref.split('/'); const p = content.get(sec, slug); return p ? { title: p.title, html: render(p.body || p.text).html } : null; }).filter(Boolean);
  send(res, 200, v.printPage({ people: people.all().map(p => ({ ...p, meds: household.medicationStatus({ all: true }).filter(m => m.personId === p.id) })), pets: pets.all(), contacts: contacts.all(), radio: radio.all(), tasks: tasks.open(), house: household.summary(s.units, s.water_lpd, s.food_kcal, s), inventory: inventory.all(), articles, settings: s, u: unitFns(s), medName: household.medName }));
});

// ---- Tasks ----
// ---- Family plans (several: the household, a grandparent, a work day) ----
const planView = (res, p, saved = '') => page(res, p.name, v.planPage({ plans: plans.all(), current: p, fields: plan.fields(p.id), steps: plan.steps(p.id), items: plan.items(p.id), sections: PLAN_SECTIONS, progress: plan.progress(p.id), names: people.all().map(x => x.name), saved }), { active: 'plan', path: '/plan/' + p.id, kind: 'plan' });
const planOr404 = (res, m) => { const p = plans.get(id(m)); if (!p) { send(res, 404, v.layout('Not found', v.notFoundPage('/plan/' + m[1]))); return null; } return p; };
GET(/^\/plans$/, (req, res, m, url) => { const list = plans.ensure().map(p => ({ p, f: plan.fields(p.id), steps: plan.steps(p.id), items: plan.items(p.id), progress: plan.progress(p.id) })); page(res, 'Family plans', v.plansPage(list, PLAN_SECTIONS, { codeWord: settings.get('code_word'), saved: url.searchParams.has('saved') }), { active: 'plan' }); });
POST(/^\/plans\/code$/, async (req, res) => { const f = await readForm(req); settings.set('code_word', String(f.code_word || '').replace(/\s+/g, ' ').trim().slice(0, 40)); redirect(res, '/plans?saved=1#code'); });
GET(/^\/plan$/, (req, res) => redirect(res, '/plan/' + plans.ensure()[0].id));
GET(/^\/plan\.pdf$/, (req, res) => redirect(res, '/plan/' + plans.ensure()[0].id + '.pdf'));
POST(/^\/plan\/new$/, async (req, res) => { const f = await readForm(req); plans.ensure(); const nid = plans.add(f.name); redirect(res, '/plan/' + nid); });
GET(/^\/plan\/(\d+)$/, (req, res, m, url) => { plans.ensure(); const p = planOr404(res, m); if (p) planView(res, p, url.searchParams.get('saved') || ''); });
POST(/^\/plan\/(\d+)$/, async (req, res, m) => { const p = planOr404(res, m); if (!p) return; const f = await readForm(req); const sec = PLAN_SECTIONS.find(s => s.key === f.section); if (sec) plan.set(p.id, Object.fromEntries(sec.fields.map(([k]) => [k, f[k] ?? '']))); reindexSoon(); redirect(res, `/plan/${p.id}?saved=${encodeURIComponent(sec ? sec.key : '')}#plan-${sec ? sec.key : ''}`); });
POST(/^\/plan\/(\d+)\/rename$/, async (req, res, m) => { const p = planOr404(res, m); if (!p) return; const f = await readForm(req); plans.rename(p.id, f.name); redirect(res, '/plan/' + p.id); });
POST(/^\/plan\/(\d+)\/delete$/, (req, res, m) => { const p = planOr404(res, m); if (!p) return; if (plans.all().length > 1) plans.remove(p.id); redirect(res, '/plan'); });
POST(/^\/plan\/(\d+)\/steps$/, async (req, res, m) => { const p = planOr404(res, m); if (!p) return; const f = await readForm(req); if ((f.title || '').trim()) plan.addStep(p.id, f); redirect(res, `/plan/${p.id}?saved=steps#plan-steps`); });
POST(/^\/plan\/(\d+)\/steps\/(\d+)$/, async (req, res, m) => { const p = planOr404(res, m); if (!p) return; const f = await readForm(req); if ((f.title || '').trim()) plan.updateStep(p.id, Number(m[2]), f); redirect(res, `/plan/${p.id}?saved=steps#plan-steps`); });
POST(/^\/plan\/(\d+)\/steps\/(\d+)\/move$/, async (req, res, m) => { const p = planOr404(res, m); if (!p) return; const f = await readForm(req); plan.moveStep(p.id, Number(m[2]), Number(f.dir) < 0 ? -1 : 1); redirect(res, `/plan/${p.id}?saved=steps#plan-steps`); });
POST(/^\/plan\/(\d+)\/steps\/(\d+)\/delete$/, (req, res, m) => { const p = planOr404(res, m); if (!p) return; plan.removeStep(p.id, Number(m[2])); redirect(res, `/plan/${p.id}?saved=steps#plan-steps`); });
POST(/^\/plan\/(\d+)\/items$/, async (req, res, m) => { const p = planOr404(res, m); if (!p) return; const f = await readForm(req); if ((f.item || '').trim()) plan.addItem(p.id, f); redirect(res, `/plan/${p.id}?saved=items#plan-items`); });
POST(/^\/plan\/(\d+)\/items\/(\d+)$/, async (req, res, m) => { const p = planOr404(res, m); if (!p) return; const f = await readForm(req); if ((f.item || '').trim()) plan.updateItem(p.id, Number(m[2]), f); redirect(res, `/plan/${p.id}?saved=items#plan-items`); });
POST(/^\/plan\/(\d+)\/items\/(\d+)\/packed$/, async (req, res, m) => { const p = planOr404(res, m); if (!p) return; const f = await readForm(req); plan.setPacked(p.id, Number(m[2]), f.on === '1'); if (req.headers['x-requested-with'] === 'fetch') return send(res, 200, JSON.stringify({ ok: true }), 'application/json'); redirect(res, `/plan/${p.id}?saved=items#plan-items`); });
POST(/^\/plan\/(\d+)\/items\/(\d+)\/delete$/, (req, res, m) => { const p = planOr404(res, m); if (!p) return; plan.removeItem(p.id, Number(m[2])); redirect(res, `/plan/${p.id}?saved=items#plan-items`); });
GET(/^\/plan\/(\d+)\.pdf$/, (req, res, m) => { const p = planOr404(res, m); if (!p) return; const s = settings.all(); const buf = planPdf(p.id, { household: s.household_name, location: s.location_name }); const fname = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plan'; res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="${fname}.pdf"`, 'Cache-Control': 'no-store' }); res.end(buf); });

// ---- Calendar: events people write down beside the dates the household counters predict ----
function calTz(s) { let climate = null; try { climate = s.climate ? JSON.parse(s.climate) : null; } catch {} return (climate && climate.timezone) || Intl.DateTimeFormat().resolvedOptions().timeZone; }
GET(/^\/calendar$/, (req, res, m, url) => {
  const s = settings.all(); const u = unitFns(s); const tz = calTz(s); const today = cal.today(tz);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(url.searchParams.get('m') || '') ? url.searchParams.get('m') : cal.monthOf(today);
  const show = cal.parseShow(url.searchParams.get('show')); const add = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('add') || '') ? url.searchParams.get('add') : '';
  const house = houseNow(s);
  const monthItems = cal.items({ from: cal.monthStart(month), to: cal.monthEnd(month), show, house, u, tz });
  const upcoming = cal.items({ from: today, to: cal.addDays(today, 60), show, house, u, tz });
  page(res, 'Calendar', calendarPage({ month, show, monthItems, upcoming, today, names: people.all().map(p => p.name), add }), { active: 'calendar' });
});
POST(/^\/calendar$/, async (req, res) => { const f = await readForm(req); let to = '/calendar'; if ((f.title || '').trim() && /^\d{4}-\d{2}-\d{2}$/.test(f.date || '')) { try { events.add(f); reindexSoon(); to = `/calendar?m=${f.date.slice(0, 7)}`; } catch {} } redirect(res, to); });
POST(/^\/calendar\/(\d+)\/delete$/, async (req, res, m) => { const e = events.get(id(m)); events.remove(id(m)); reindexSoon(); redirect(res, e ? `/calendar?m=${e.date.slice(0, 7)}` : '/calendar'); });
GET(/^\/api\/calendar$/, (req, res, m, url) => {
  const s = settings.all(); const tz = calTz(s); const today = cal.today(tz); const ok = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  const from = ok(url.searchParams.get('from')) ? url.searchParams.get('from') : today; let to = ok(url.searchParams.get('to')) ? url.searchParams.get('to') : cal.addDays(from, 60); if (to < from) to = from; if (cal.daysBetween(from, to) > 400) to = cal.addDays(from, 400);
  send(res, 200, JSON.stringify({ today, from, to, items: cal.items({ from, to, show: cal.parseShow(url.searchParams.get('show')), house: houseNow(s), u: unitFns(s), tz }) }), 'application/json');
});
GET(/^\/tasks$/, (req, res) => page(res, 'Tasks', v.tasksPage(tasks.all(), people.all().map(p => p.name)), { active: 'tasks' }));
POST(/^\/tasks$/, async (req, res) => { const f = await readForm(req); if ((f.title || '').trim()) { tasks.add(f); reindexSoon(); } redirect(res, '/tasks'); });
POST(/^\/tasks\/(\d+)\/done$/, async (req, res, m) => { const f = await readForm(req); if (tasks.get(id(m))) tasks.setDone(id(m), f.done !== '0'); reindexSoon(); if (req.headers['x-requested-with'] === 'fetch') return send(res, 200, JSON.stringify({ done: f.done !== '0' }), 'application/json'); redirect(res, '/tasks'); });
POST(/^\/tasks\/(\d+)\/delete$/, (req, res, m) => { tasks.remove(id(m)); reindexSoon(); redirect(res, '/tasks'); });
POST(/^\/log$/, async (req, res) => { const f = await readForm(req); if (f.entry?.trim()) log.add(f.entry.trim()); redirect(res, '/log'); });
POST(/^\/log\/(\d+)\/delete$/, (req, res, m) => { log.remove(id(m)); redirect(res, '/log'); });

// ---- Contacts ----
GET(/^\/contacts$/, (req, res) => page(res, 'Contacts', v.contactsPage(contacts.all()), { active: 'contacts' }));
POST(/^\/contacts$/, async (req, res) => { const f = await readForm(req); if (f.name) contacts.add(f); redirect(res, '/contacts'); });
GET(/^\/contacts\/(\d+)$/, (req, res, m) => { const c = contacts.get(id(m)); c ? page(res, c.name, v.contactPage(c), { active: 'contacts' }) : notFound(res, req.url); });
POST(/^\/contacts\/(\d+)$/, async (req, res, m) => { const f = await readForm(req); contacts.update(id(m), f); redirect(res, `/contacts/${id(m)}`); });
POST(/^\/contacts\/(\d+)\/delete$/, (req, res, m) => { contacts.remove(id(m)); redirect(res, '/contacts'); });

// ---- Recipes ----
GET(/^\/recipes$/, (req, res, m, url) => page(res, 'Recipes', v.recipesPage(recipes.all(), { starterLoaded: recipes.starterCount() > 0, filter: url.searchParams.get('fuel') || '' }), { active: 'recipes' }));
POST(/^\/recipes$/, async (req, res) => { const f = await readFormMulti(req); if (f.title) recipes.add({ ...f, needs: f.needs, optional: f.optional }); redirect(res, '/recipes'); });
POST(/^\/recipes\/load-starter$/, async (req, res) => { const n = await loadStarterRecipes(); console.log(`[p52] loaded ${n} starter recipes`); redirect(res, '/recipes'); });
GET(/^\/recipes\/pantry$/, (req, res, m, url) => { const have = pantry.get(); page(res, 'What can I make?', v.pantryPage({ have, result: pantryMatch(have), fromInventory: Number(url.searchParams.get('inv') || 0) }), { active: 'recipes' }); });
POST(/^\/recipes\/pantry$/, async (req, res) => {
  const f = await readFormMulti(req);
  if (f.clear) { pantry.set([]); return redirect(res, '/recipes/pantry'); }
  const have = new Set(f.have);
  let added = 0;
  if (f.from_inventory) for (const i of inventory.all()) if (i.qty > 0) for (const k of keysForText(i.name)) if (!have.has(k)) { have.add(k); added++; }
  pantry.set([...have]);
  redirect(res, '/recipes/pantry' + (added ? `?inv=${added}` : ''));
});
GET(/^\/recipes\/(\d+)$/, (req, res, m) => { const r = recipes.get(id(m)); r ? page(res, r.title, v.recipePage(r, render(r.method).html), { active: 'recipes' }) : notFound(res, req.url); });
POST(/^\/recipes\/(\d+)$/, async (req, res, m) => { const f = await readFormMulti(req); recipes.update(id(m), { ...f, needs: f.needs, optional: f.optional }); redirect(res, `/recipes/${id(m)}`); });
POST(/^\/recipes\/(\d+)\/delete$/, (req, res, m) => { recipes.remove(id(m)); redirect(res, '/recipes'); });

// ---- People (family profiles) ----
async function savePhoto(file) {
  if (!file || !/^image\//.test(file.type)) return '';
  const ext = ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/heic': '.heic' })[file.type] || '.jpg';
  const name = randomBytes(8).toString('hex') + ext;
  await mkdir(PHOTOS_DIR, { recursive: true });   // a fresh install has no data/photos yet
  await writeFile(path.join(PHOTOS_DIR, name), file.data);
  return name;
}
GET(/^\/people$/, (req, res) => page(res, 'Family', v.peoplePage(people.all(), { cabinet: inventory.all().filter(i => i.category === 'medical').length, pets: pets.all() }), { active: 'people' }));
POST(/^\/people$/, async (req, res) => {
  const { fields, files } = await readMultipart(req);
  if (fields.name?.trim()) { fields.photo = await savePhoto(files.photo); people.add(fields); }
  redirect(res, '/people');
});
GET(/^\/people\/(\d+)$/, async (req, res, m) => {
  const p = people.get(id(m));
  if (!p) return notFound(res, req.url);
  const st = await llm.available();
  p.medStatus = household.medicationStatus({ all: true }).filter(m => m.personId === p.id);
  page(res, p.name, v.personPage(p, st.ok && st.hasModel), { active: 'people' });
});
POST(/^\/people\/(\d+)$/, async (req, res, m) => {
  const { fields, files } = await readMultipart(req);
  const prev = people.get(id(m));
  if (prev && fields.name?.trim()) {
    people.update(id(m), fields);
    if (files.photo) {
      const name = await savePhoto(files.photo);
      if (name) { people.setPhoto(id(m), name); if (prev.photo) unlink(path.join(PHOTOS_DIR, prev.photo)).catch(() => {}); }
    }
  }
  redirect(res, `/people/${id(m)}`);
});
POST(/^\/people\/(\d+)\/meds\/(\d+)$/, async (req, res, m) => {
  const f = await readForm(req); const p = people.get(id(m)); if (!p) return notFound(res, req.url);
  const st = household.medicationStatus({ all: true }).filter(x => x.personId === p.id)[Number(m[2])];
  const cur = st && st.days !== null ? st.days : 0;
  const base = f.days !== undefined && f.days !== '' && Number.isFinite(Number(f.days)) ? Number(f.days) : cur;
  const next = base + (Number(f.delta) || 0);   // typed value wins, then the −/+ step is applied to it
  let line = null; if (Number.isFinite(next)) { try { line = household.setMedDays(p.id, Number(m[2]), next); } catch {} }
  reindexSoon();
  if (req.headers['x-requested-with'] === 'fetch') return send(res, 200, JSON.stringify({ days: Math.max(0, Math.round(next)), line }), 'application/json');
  redirect(res, `/people/${p.id}`);
});
POST(/^\/people\/(\d+)\/meds\/(\d+)\/critical$/, async (req, res, m) => { const f = await readForm(req); const p = people.get(id(m)); if (!p) return notFound(res, req.url); const on = f.on === '1'; try { household.setMedCritical(p.id, Number(m[2]), on); } catch {} reindexSoon(); if (req.headers['x-requested-with'] === 'fetch') return send(res, 200, JSON.stringify({ critical: on }), 'application/json'); redirect(res, `/people/${p.id}`); });
POST(/^\/people\/(\d+)\/delete$/, async (req, res, m) => {
  const p = people.get(id(m));
  if (p?.photo) unlink(path.join(PHOTOS_DIR, p.photo)).catch(() => {});
  people.remove(id(m)); redirect(res, '/people');
});
// ---- Pets: same shape as a person, folded into the Family page ----
GET(/^\/pets$/, (req, res) => redirect(res, '/people#pets'));
POST(/^\/pets$/, async (req, res) => {
  const { fields, files } = await readMultipart(req);
  if (fields.name?.trim()) { fields.photo = await savePhoto(files.photo); pets.add(fields); reindexSoon(); }
  redirect(res, '/people#pets');
});
GET(/^\/pets\/(\d+)$/, (req, res, m) => { const p = pets.get(id(m)); p ? page(res, p.name, v.petPage(p), { active: 'people', kind: 'pets' }) : notFound(res, req.url); });
POST(/^\/pets\/(\d+)$/, async (req, res, m) => {
  const { fields, files } = await readMultipart(req);
  const prev = pets.get(id(m));
  if (prev && fields.name?.trim()) {
    pets.update(id(m), fields);
    if (files.photo) { const name = await savePhoto(files.photo); if (name) { pets.setPhoto(id(m), name); if (prev.photo) unlink(path.join(PHOTOS_DIR, prev.photo)).catch(() => {}); } }
    reindexSoon();
  }
  redirect(res, `/pets/${id(m)}`);
});
POST(/^\/pets\/(\d+)\/delete$/, (req, res, m) => { const p = pets.get(id(m)); if (p?.photo) unlink(path.join(PHOTOS_DIR, p.photo)).catch(() => {}); pets.remove(id(m)); reindexSoon(); redirect(res, '/people#pets'); });
GET(/^\/photos\/([a-f0-9]+\.[a-z]+)$/, async (req, res, m) => { if (!(await serveStatic(req, res, PHOTOS_DIR, m[1]))) send(res, 404, 'Not found', 'text/plain'); });

// ---- Library (ZIM archives) ----
const RETURN_BAR = `<div id="p52bar" style="position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#1d2126;color:#e9e4d8;font:13px/1.2 -apple-system,system-ui,sans-serif;padding:8px 14px;display:flex;gap:14px;align-items:center;border-top:2px solid #8fb4d6"><a href="/library" style="color:#8fb4d6;text-decoration:none;font-weight:600">◆ Project 52</a><span style="opacity:.7">Library · offline copy</span><form method="post" action="/favorites/toggle" style="margin-left:auto;display:inline"><input type="hidden" name="url" value="__URL__"><input type="hidden" name="title" value="__TITLE__"><input type="hidden" name="kind" value="Library"><button style="background:none;border:1px solid #3a4147;color:#e9e4d8;border-radius:4px;padding:3px 10px;cursor:pointer">__STAR__ Favorite</button></form><a href="javascript:history.back()" style="color:#e9e4d8">‹ Back</a></div><div style="height:40px"></div>`;
GET(/^\/library$/, async (req, res) => {
  let all = [];
  try { all = (await readdir(LIBRARY_DIR)).filter(f => f.endsWith('.zim')); } catch {}
  const downloading = all.filter(f => !library.has(path.basename(f, '.zim')));
  page(res, 'Library', v.libraryPage([...library.values()], downloading), { active: 'library' });
});
GET(/^\/library\/([A-Za-z0-9_.-]+)\/?$/, (req, res, m, url) => {
  const z = library.get(m[1]);
  if (!z) return notFound(res, req.url);
  const q = (url.searchParams.get('q') || '').trim();
  page(res, z.title, v.libraryBrowsePage(z, q, q ? z.search(q, 50) : []), { active: 'library' });
});
GET(/^\/library\/([A-Za-z0-9_.-]+)\/_icon$/, (req, res, m) => {
  const z = library.get(m[1]); const ic = z && z.icon();
  if (!ic) return send(res, 404, 'no icon', 'text/plain');
  res.writeHead(200, { 'Content-Type': ic.mime || 'image/png', 'Cache-Control': 'public, max-age=86400' }); res.end(ic.data);
});
GET(/^\/library\/([A-Za-z0-9_.-]+)\/([A-Za-z\-])\/(.*)$/, (req, res, m) => {
  const z = library.get(m[1]);
  if (!z) return notFound(res, req.url);
  let item;
  try { item = z.get(m[2], decodeURIComponent(m[3])); } catch (e) { return send(res, 500, v.layout('Error', `<h1>Couldn't read archive</h1><p>${String(e.message)}</p>`)); }
  if (!item) return notFound(res, req.url);
  // If a redirect took us to a different path, send the browser there so relative links resolve.
  if (item.path !== m[2] + '/' + decodeURIComponent(m[3])) return redirect(res, `/library/${m[1]}/${item.path.split('/').map(encodeURIComponent).join('/')}`);
  const mime = item.mime || 'application/octet-stream';
  if (mime.startsWith('text/html')) {
    let html = item.data.toString('utf8');
    const docUrl = req.url.split('?')[0];
    const docTitle = (/<title>([^<]*)<\/title>/i.exec(html)?.[1] || decodeURIComponent(m[3]).split('/').pop()).trim().slice(0, 200);
    const bar = RETURN_BAR.replace('__URL__', docUrl.replace(/"/g, '&quot;')).replace('__TITLE__', docTitle.replace(/"/g, '&quot;')).replace('__STAR__', favorites.has(docUrl) ? '★' : '☆');
    html = html.includes('</body>') ? html.replace('</body>', bar + '</body>') : html + bar;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(html);
  }
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': item.data.length, 'Cache-Control': 'public, max-age=86400' });
  res.end(item.data);
});

// ---- Export ----
GET(/^\/export$/, async (req, res) => {
  const [drives, sizes] = await Promise.all([exp.listDrives(), exp.partSizes()]);
  page(res, 'Export', v.exportPage({ drives, sizes, job: exp.job, humanSize, downloads: { parts: exp.PARTS, files: Object.keys(exp.renderings) } }), { active: 'export' });
});
POST(/^\/export$/, async (req, res) => {
  const body = await readFormMulti(req);
  const drives = await exp.listDrives();
  if (!exp.isAllowedDest(body.dest || '', drives)) return send(res, 400, v.layout('Export', '<h1>Not a removable drive</h1><p>Refusing to export anywhere except a detected drive. <a href="/export">Back</a></p>'));
  try { await exp.startExport(path.resolve(body.dest), body.parts); } catch (e) { return send(res, 400, v.layout('Export', `<h1>Can't start</h1><p>${String(e.message)}</p><p><a href="/export">Back</a></p>`)); }
  redirect(res, '/export');
});
POST(/^\/export\/reset$/, (req, res) => { if (!exp.job.running) Object.assign(exp.job, { phase: '', errors: [], total: 0, done: 0, files: 0, filesDone: 0 }); redirect(res, '/export'); });
GET(/^\/api\/export\/status$/, (req, res) => send(res, 200, JSON.stringify(exp.job), 'application/json'));
GET(/^\/export\/download\/([a-z]+\.(?:csv|md|json))$/, (req, res, m) => {
  const fn = exp.renderings[m[1]]; if (!fn) return notFound(res, req.url);
  res.writeHead(200, { 'Content-Type': exp.renderingMime(m[1]), 'Content-Disposition': `attachment; filename="p52-${m[1]}"` }); res.end(fn());
});
GET(/^\/export\/bundle\.tgz$/, (req, res, m, url) => {
  const parts = (url.searchParams.get('parts') || 'data').split(',');
  const name = `project52-${parts.join('-')}-${new Date().toISOString().slice(0, 10)}.tgz`;
  res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="${name}"` });
  const t = exp.tarStream(parts);
  t.stdout.pipe(res); t.stderr.on('data', d => console.warn('[p52] tar:', String(d).trim()));
  req.on('close', () => t.kill());
});

// ---- Radio directory ----
GET(/^\/radio$/, (req, res, m, url) => page(res, 'Radio directory', v.radioPage(radio.all(), { kinds: RADIO_KINDS, presets: RADIO_PRESETS, imported: url.searchParams.get('imported') || '' }), { active: 'radio' }));
POST(/^\/radio$/, async (req, res) => { const f = await readForm(req); if (f.name?.trim()) radio.add(f); redirect(res, '/radio'); });
POST(/^\/radio\/presets$/, async (req, res) => { const f = await readFormMulti(req); let n = 0; for (const i of [].concat(f.p || [])) { const p = RADIO_PRESETS[Number(i)]; if (p && !radio.exists(p.name, p.freq)) { radio.add(p); n++; } } redirect(res, `/radio?imported=${n}+preset(s)`); });
POST(/^\/radio\/import$/, async (req, res) => { const f = await readForm(req); const r = radioImport(String(f.csv || ''), RADIO_KINDS[f.kind] ? f.kind : 'repeater'); redirect(res, `/radio?imported=${r.added}+row(s),+${r.skipped}+skipped`); });
GET(/^\/radio\/export\.csv$/, (req, res) => { res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="p52-radio-chirp.csv"' }); res.end(exportChirp()); });
GET(/^\/radio\/print$/, (req, res) => send(res, 200, v.radioPrintPage(radio.all(), RADIO_KINDS, settings.get('household_name'))));
GET(/^\/radio\/(\d+)$/, (req, res, m) => { const r = radio.get(id(m)); r ? page(res, r.name, v.radioEntryPage(r, RADIO_KINDS), { active: 'radio' }) : notFound(res, req.url); });
POST(/^\/radio\/(\d+)$/, async (req, res, m) => { const f = await readForm(req); radio.update(id(m), f); redirect(res, '/radio'); });
POST(/^\/radio\/(\d+)\/delete$/, (req, res, m) => { radio.remove(id(m)); redirect(res, '/radio'); });

// ---- Favorites ----
GET(/^\/favorites$/, (req, res) => page(res, 'Favorites', v.favoritesPage(favorites.all()), { active: 'favorites' }));
POST(/^\/favorites\/toggle$/, async (req, res) => {
  const f = await readForm(req);
  const url = String(f.url || '').trim();
  if (!url.startsWith('/') || url.startsWith('//')) return send(res, 400, 'bad url', 'text/plain');
  favorites.toggle(url, String(f.title || url).slice(0, 200), String(f.kind || '').slice(0, 40));
  redirect(res, req.headers.referer && req.headers.referer.includes(req.headers.host) ? req.headers.referer : url);
});

// ---- PIN ----
GET(/^\/login$/, (req, res) => send(res, 200, v.layout('Unlock', v.loginPage(false), { bare: true })));
POST(/^\/login$/, async (req, res) => {
  const f = await readForm(req);
  const want = settings.get('pin');
  const got = pinHash(String(f.pin || '').trim());
  if (want && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
    res.writeHead(303, { 'Set-Cookie': `p52=${got}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly`, Location: (f.next && f.next.startsWith('/') ? f.next : '/guide') });
    return res.end();
  }
  await new Promise(r => setTimeout(r, 800));   // slow brute force
  send(res, 401, v.layout('Unlock', v.loginPage(true), { bare: true }));
});
POST(/^\/settings\/model$/, async (req, res) => {
  const f = await readForm(req); const name = String(f.model || '').trim().slice(0, 80);
  if (f.action === 'pull') { try { dl.queueModel(name, true); } catch (e) { return send(res, 400, v.layout('Settings', `<h1>Can't pull</h1><p>${v.esc(e.message)}</p><p><a href="/settings">Back</a></p>`)); } return redirect(res, '/downloads'); }
  if (f.action === 'remove') { try { await llm.remove(name); if (llm.model() === name) settings.set('model', ''); } catch (e) { return send(res, 400, v.layout('Settings', `<h1>Can't remove</h1><p>${v.esc(e.message)}</p><p><a href="/settings">Back</a></p>`)); } return redirect(res, '/settings?saved=1'); }
  if (!/^[\w.\-]+(:[\w.\-]+)?$/.test(name) && name !== '') return send(res, 400, v.layout('Settings', '<h1>Bad model name</h1><p><a href="/settings">Back</a></p>'));
  settings.set('model', name); redirect(res, '/settings?saved=1');
});
POST(/^\/settings\/pin$/, async (req, res) => {
  const f = await readForm(req);
  const pin = String(f.pin || '').trim();
  if (f.clear) { settings.set('pin', ''); return redirect(res, '/settings?saved=1'); }
  if (!/^\d{4,8}$/.test(pin)) return send(res, 400, v.layout('Settings', '<h1>PIN not set</h1><p>Use 4 to 8 digits. <a href="/settings">Back</a></p>'));
  if (pin !== String(f.pin2 || '').trim()) return send(res, 400, v.layout('Settings', '<h1>PIN not set</h1><p>The two entries didn\'t match. <a href="/settings">Back</a></p>'));
  const h = pinHash(pin); settings.set('pin', h);
  res.writeHead(303, { 'Set-Cookie': `p52=${h}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly`, Location: '/settings?saved=1' }); res.end();
});

// ---- Settings & reset ----
const isOnline = dl.isOnline;
GET(/^\/settings$/, async (req, res, m, url) => {
  const [online, st] = await Promise.all([isOnline(), stats()]);
  const llmSt = await llm.available();
  const wifiSt = await wifi.status().catch(e => ({ cap: { ok: false, reason: 'nm-error', detail: e.message }, clients: [], last: wifi.last }));
  page(res, 'Settings', v.settingsPage({ ...settings.all(), repo_detected: sync.repoSetting() }, { online, wifi: wifiSt, backups: await backup.list(), stats: { ...st, index: search.stats() }, saved: url.searchParams.has('saved'), found: url.searchParams.get('found') || '', model: { current: llm.model(), status: llmSt, recommended: llm.RECOMMENDED, ramGB: Math.round(os.totalmem() / 1e9), jobs: dl.summary().filter(j => j.kind === 'model' && (j.state === 'running' || j.state === 'queued')) } }), { active: 'settings' });
});
POST(/^\/settings$/, async (req, res) => {
  const f = await readForm(req);
  const clean = {};
  for (const k of ['units', 'temp', 'household_name', 'location_name', 'lat', 'lon', 'repo', 'branch', 'help', 'water_lpd', 'food_kcal', 'water_yield', 'gen_fuel', 'gen_lph', 'gen_hours', 'cell_hosts']) if (k in f) clean[k] = String(f[k]).trim().slice(0, 200);
  if ('news_feeds' in f) clean.news_feeds = String(f.news_feeds).replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 40).join('\n');
  if (clean.help && !['none', 'delayed', 'normal'].includes(clean.help)) delete clean.help;
  if ('auto_sync' in f || 'sync_form' in f) clean.auto_sync = f.auto_sync ? '1' : '0';
  if (clean.repo !== undefined) clean.repo = clean.repo.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
  if (clean.branch !== undefined && !/^[\w.\/-]{0,100}$/.test(clean.branch)) clean.branch = 'main';
  if (clean.units && !['metric', 'imperial'].includes(clean.units)) delete clean.units;
  if (clean.temp && !['C', 'F'].includes(clean.temp)) delete clean.temp;
  if ('accent' in f) clean.accent = v.validAccent(f.accent === 'custom' ? f.accent_custom : f.accent);
  for (const k of ['lat', 'lon']) if (clean[k] !== undefined && clean[k] !== '' && !Number.isFinite(Number(clean[k]))) clean[k] = '';
  if (clean.water_lpd !== undefined) { const n = Number(clean.water_lpd); clean.water_lpd = Number.isFinite(n) && n > 0 && n < 100 ? String(n) : '4'; }
  for (const k of ['water_yield', 'gen_lph', 'gen_hours']) if (clean[k] !== undefined) { const n = Number(clean[k]); clean[k] = Number.isFinite(n) && n >= 0 && n < 10000 ? String(n) : (k === 'gen_lph' ? '1.9' : k === 'gen_hours' ? '4' : '0'); }
  if (clean.gen_fuel !== undefined && !['gasoline', 'propane', 'diesel'].includes(clean.gen_fuel)) clean.gen_fuel = 'gasoline';
  if (clean.food_kcal !== undefined) { const n = Number(clean.food_kcal); clean.food_kcal = Number.isFinite(n) && n >= 500 && n <= 6000 ? String(Math.round(n)) : '2000'; }
  if (clean.lat !== undefined && clean.lat !== '' && Math.abs(Number(clean.lat)) > 90) clean.lat = '';
  if (clean.lon !== undefined && clean.lon !== '' && Math.abs(Number(clean.lon)) > 180) clean.lon = '';
  // a location needs both halves; half a coordinate is worse than none
  if ((clean.lat === '') !== (clean.lon === '') && clean.lat !== undefined && clean.lon !== undefined) { clean.lat = ''; clean.lon = ''; }
  // "Columbus, OH" with the coordinate boxes left empty (or the place changed and the old numbers left behind): look it up while online
  let looked = '';
  if (clean.location_name && clean.lat !== undefined && (clean.lat === '' || (clean.location_name !== settings.get('location_name') && clean.lat === settings.get('lat') && clean.lon === settings.get('lon')))) {
    if (geo.looksLikeCoords(clean.location_name)) { const [la, lo] = clean.location_name.split(',').map(Number); clean.lat = String(la); clean.lon = String(lo); }
    else try { const hit = (await geo.geocode(clean.location_name))[0]; if (hit) { clean.lat = hit.lat.toFixed(4); clean.lon = hit.lon.toFixed(4); looked = hit.name; } } catch {}
  }
  settings.setMany(clean);
  redirect(res, '/settings?saved=1' + (looked ? '&found=' + encodeURIComponent(looked) : ''));
});
// Wi-Fi hotspot (Linux + NetworkManager, i.e. a Raspberry Pi): name, password, on/off; who is connected.
POST(/^\/settings\/wifi$/, async (req, res) => {
  const f = await readForm(req);
  if (f.off) await wifi.setOn(false);
  else if (f.on) await wifi.setOn(true);
  else { const r = await wifi.apply({ ssid: f.wifi_ssid, password: f.wifi_pass, band: f.wifi_band }); if (r.ok) settings.setMany({ wifi_ssid: String(f.wifi_ssid).trim().slice(0, 32), wifi_band: f.wifi_band === 'a' ? 'a' : 'bg' }); }
  redirect(res, '/settings#wifi');
});
GET(/^\/api\/wifi$/, async (req, res) => send(res, 200, JSON.stringify(await wifi.status().catch(e => ({ cap: { ok: false, reason: 'nm-error', detail: e.message }, clients: [] }))), 'application/json'));

POST(/^\/settings\/reset$/, async (req, res) => {
  const f = await readForm(req);
  if ((f.confirm || '').trim() !== 'RESET') return send(res, 400, v.layout('Reset', '<h1>Not reset</h1><p>You have to type <b>RESET</b> exactly. Nothing was changed. <a href="/settings">Back</a></p>'));
  resetHousehold({ keepSettings: !f.settings });
  try { const { readdir, unlink } = await import('node:fs/promises'); for (const f of await readdir(PHOTOS_DIR)) await unlink(path.join(PHOTOS_DIR, f)).catch(() => {}); } catch {}
  search.indexRecords();
  console.log('[p52] household data reset');
  send(res, 200, v.layout('Reset complete', v.resetDonePage()));
});

// ---- Downloads ----
GET(/^\/downloads$/, async (req, res, m, url) => {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const [online, catalog, installed, partial, haveTool, haveLibs, syncState] = await Promise.all([dl.isOnline(), dl.loadCatalog(), dl.installedZims(), dl.partialZims(), dl.haveTool(), dl.haveMapLibs(), sync.status()]);
  let results = [];
  if (q && catalog) { const terms = q.split(/\s+/); results = catalog.entries.filter(e => e.lang === 'en' || !e.lang).filter(e => terms.every(t => e.name.includes(t) || e.dir.includes(t))).slice(0, 60); }
  page(res, 'Downloads', v.downloadsPage({ online, catalog, installed, partial, jobs: dl.summary(), packs: dl.STARTER_PACKS, haveTool, haveLibs, settings: settings.all(), humanSize, q, results, syncState, regions, maps: await listMaps() }), { active: 'settings' });
});
GET(/^\/api\/downloads$/, (req, res) => send(res, 200, JSON.stringify(dl.summary()), 'application/json'));
POST(/^\/downloads\/catalog$/, async (req, res) => { try { await dl.refreshCatalog(); } catch (e) { console.warn(e); } redirect(res, '/downloads'); });
POST(/^\/downloads\/zim$/, async (req, res) => {
  const f = await readForm(req); const catalog = await dl.loadCatalog() || (await dl.refreshCatalog().catch(() => null));
  const e = catalog?.entries.find(x => x.name === f.name);
  if (!e) return send(res, 400, v.layout('Downloads', `<h1>Not in catalog</h1><p>“${v.esc ? v.esc(f.name) : f.name}” isn't in the catalog. Refresh it from the <a href="/downloads">downloads page</a>.</p>`));
  const pack = dl.STARTER_PACKS.find(p => p.name === e.name);
  dl.queueZim({ ...e, title: pack ? pack.title : undefined }); redirect(res, '/downloads');
});
POST(/^\/downloads\/climate$/, (req, res) => { try { dl.queueClimate(); } catch (e) { return send(res, 400, v.layout('Downloads', `<h1>Can't fetch</h1><p>${String(e.message)}</p><p><a href="/settings">Settings</a></p>`)); } redirect(res, '/downloads'); });
POST(/^\/downloads\/tool$/, (req, res) => { try { dl.queueTool(); } catch (e) { return send(res, 400, v.layout('Downloads', `<h1>Can't install</h1><p>${String(e.message)}</p>`)); } redirect(res, '/downloads'); });
POST(/^\/downloads\/maplibs$/, (req, res) => { dl.queueMapLibs(); redirect(res, '/downloads'); });
POST(/^\/downloads\/map$/, async (req, res) => {
  const f = await readForm(req);
  const opts = { name: f.name, maxzoom: Number(f.maxzoom) || 14 };
  if (f.mode === 'region') opts.region = f.region;
  else if (f.mode === 'box') opts.box = [f.west, f.south, f.east, f.north];
  else opts.radiusKm = Number(f.radius) || 50;
  try { dl.queueMap(opts); } catch (e) { return send(res, 400, v.layout('Downloads', `<h1>Can't extract</h1><p>${v.esc(String(e.message))}</p><p><a href="/downloads">Back</a></p>`)); }
  redirect(res, '/downloads');
});
POST(/^\/downloads\/sync$/, async (req, res) => { const f = await readForm(req); try { dl.queueSync(!!f.force); } catch (e) { return send(res, 400, v.layout('Sync', `<h1>Can't sync</h1><p>${v.esc(e.message)}</p><p><a href="/settings">Settings</a></p>`)); } redirect(res, '/downloads'); });
POST(/^\/downloads\/gitpull$/, (req, res) => { dl.queueGitPull(); redirect(res, '/downloads'); });

// ---- The simple update page: one card, one button. /downloads stays as the advanced view. ----
const gitPullJob = () => dl.summary().find(j => j.kind === 'gitpull') || null;
GET(/^\/update$/, async (req, res, m, url) => {
  const [version, record, isClone] = await Promise.all([sync.appVersion(), sync.appUpdateRecord(), sync.status().then(s => s.isClone)]);
  const recent = record.at && Date.now() - Date.parse(record.at) < 15 * 60 * 1000 && version && record.to === version.sha;
  page(res, 'Update', v.updatePage({ isClone, version, record, repo: sync.repoSetting(), branch: sync.branchSetting(), running: url.searchParams.get('running') === '1', justUpdated: url.searchParams.get('done') === '1' && !!recent, job: gitPullJob() }), { active: 'settings' });
});
POST(/^\/update\/run$/, (req, res) => { dl.queueGitPull(); redirect(res, '/update?running=1'); });
GET(/^\/api\/update$/, async (req, res, m, url) => {
  const [version, record, online] = await Promise.all([sync.appVersion(), sync.appUpdateRecord(), dl.isOnline()]);
  let check = sync.appCheckCached();
  if (url.searchParams.get('check') === '1' && online) { try { check = await sync.checkApp({ fresh: true }); } catch (e) { check = { error: e.message }; } }   // a person is looking: always ask GitHub now
  send(res, 200, JSON.stringify({ online, version, record, check, job: gitPullJob(), uptime: Math.round(process.uptime()) }), 'application/json');
});
GET(/^\/api\/sync$/, async (req, res) => { const st = await sync.status(); let latest = null; try { latest = await sync.checkLatest(); } catch (e) { latest = { error: e.message }; } send(res, 200, JSON.stringify({ ...st, latest }), 'application/json'); });
POST(/^\/downloads\/cancel\/(\d+)$/, (req, res, m) => { dl.cancel(Number(m[1])); redirect(res, '/downloads'); });

// ---- Weather ----
GET(/^\/weather$/, (req, res) => {
  const s = settings.all(); const u = unitFns(s);
  let climate = null; try { climate = s.climate ? JSON.parse(s.climate) : null; } catch {}
  const today = new Date();
  // Sun times come from the saved location, or from the climate data's coordinates if the location was cleared.
  const haveLoc = s.lat !== '' && s.lon !== '' && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon));
  const lat = haveLoc ? Number(s.lat) : climate ? climate.lat : null, lon = haveLoc ? Number(s.lon) : climate ? climate.lon : null;
  const sun = lat === null ? [] : MONTHS.map((_, i) => sunTimes(new Date(today.getFullYear(), i, 15), lat, lon));
  if (climate && sun.length !== 12) climate = null;
  const notes = climate ? climate.normals.map(n => monthNotes(n, u)) : [];
  page(res, 'Weather', v.weatherPage({ s, climate, u, sun, notes, MONTHS, today }), { active: 'weather' });
});

// ---- Maps ----
GET(/^\/maps$/, async (req, res) => {
  const maps = await listMaps();
  const s = settings.all();
  page(res, 'Maps', v.mapsPage(maps, { haveLibs: await dl.haveMapLibs(), location: s.location_name, home: s.lat !== '' && s.lon !== '' ? [Number(s.lon), Number(s.lat)] : null, humanSize }), { active: 'maps' });
});
GET(/^\/maps\/view$/, async (req, res, m, url) => {
  const file = path.basename(url.searchParams.get('file') || '');
  if (!file.endsWith('.pmtiles')) return notFound(res, req.url);
  let meta; try { meta = await pm.info(path.join(FILES_DIR, 'maps', file)); } catch { return notFound(res, req.url); }
  const s = settings.all();
  const home = s.lon !== '' && s.lat !== '' ? [Number(s.lon), Number(s.lat)] : null;
  const inside = home && home[0] >= meta.bounds[0] && home[0] <= meta.bounds[2] && home[1] >= meta.bounds[1] && home[1] <= meta.bounds[3];
  page(res, file.replace(/\.pmtiles$/, ''), v.mapViewPage(file, { meta, home, start: inside ? home : meta.center, units: s.units }), { active: 'maps' });
});
POST(/^\/maps\/delete$/, async (req, res) => {
  const f = await readForm(req); const file = path.basename(f.file || '');
  if (file.endsWith('.pmtiles')) await unlink(path.join(FILES_DIR, 'maps', file)).catch(() => {});
  redirect(res, '/maps');
});
async function listMaps() {
  let names = [];
  try { names = (await readdir(path.join(FILES_DIR, 'maps'))).filter(f => f.endsWith('.pmtiles')).sort(); } catch {}
  const out = [];
  for (const file of names) { try { out.push({ file, ...(await pm.info(path.join(FILES_DIR, 'maps', file))) }); } catch { out.push({ file, broken: true }); } }
  return out;
}

// ---- Files & static ----
GET(/^\/files(?:\/(.*))?$/, async (req, res, m) => {
  const rel = m[1] || '';
  const ok = await serveStatic(req, res, FILES_DIR, rel, {
    listing: async dir => page(res, 'Files', v.filesPage(rel, await listFiles(dir), humanSize), { active: 'files' }),
  });
  if (!ok) notFound(res, req.url);
});
GET(/^\/static\/(.+)$/, async (req, res, m) => { if (!(await serveStatic(req, res, PUBLIC_DIR, m[1]))) send(res, 404, 'Not found', 'text/plain'); });

// ---- Guide sections & articles (last: catch-all shape) ----
// ---- Local messaging (/messages): private chats between people on the Wi-Fi, plus a family board ----
const chatCookie = token => `p52m=${token}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly`;
const chatUser = req => chat.fromCookie(req.headers.cookie);
const chatJson = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json');
async function readJson(req) {
  let body = ''; for await (const c of req) { body += c; if (body.length > 1e5) throw new Error('Body too large'); }
  const ct = req.headers['content-type'] || '';
  if (ct.includes('json')) { try { return JSON.parse(body || '{}'); } catch { return {}; } }
  return Object.fromEntries(new URLSearchParams(body));
}
const peerOf = v => { if (v === 'board' || v === '0' || v === 0) return chat.BOARD; const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
GET(/^\/messages$/, (req, res, m, url) => {
  const me = chatUser(req);
  if (!me) return page(res, 'Chat', v.messagesJoinPage({ error: url.searchParams.get('error') || '', name: url.searchParams.get('name') || '', mode: url.searchParams.get('mode') || 'join', count: chat.counts().users }), { active: 'messages' });
  chat.touch(me.id);
  return page(res, 'Chat', v.messagesPage(me), { active: 'messages' });
});
POST(/^\/messages\/(join|login)$/, async (req, res, m) => {
  const f = await readForm(req);
  const r = m[1] === 'join' ? chat.join(f.name, f.pin) : chat.login(f.name, f.pin);
  if (r.error) return redirect(res, `/messages?mode=${m[1]}&error=${encodeURIComponent(r.error)}&name=${encodeURIComponent(chat.cleanName(f.name))}`);
  res.writeHead(303, { 'Set-Cookie': chatCookie(r.token), Location: '/messages' }); res.end();
});
POST(/^\/messages\/logout$/, (req, res) => { res.writeHead(303, { 'Set-Cookie': 'p52m=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly', Location: '/messages' }); res.end(); });
POST(/^\/messages\/pin$/, async (req, res) => {
  const me = chatUser(req); if (!me) return redirect(res, '/messages');
  const f = await readForm(req); const r = chat.changePin(me.id, f.old, f.pin);
  return redirect(res, '/messages' + (r.error ? '?error=' + encodeURIComponent(r.error) : '?saved=pin'));
});
POST(/^\/messages\/leave$/, async (req, res) => {
  const me = chatUser(req); if (!me) return redirect(res, '/messages');
  const f = await readForm(req); if (f.confirm !== 'yes') return redirect(res, '/messages');
  chat.remove(me.id);
  res.writeHead(303, { 'Set-Cookie': 'p52m=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly', Location: '/messages' }); res.end();
});
GET(/^\/api\/messages\/state$/, (req, res) => { const me = chatUser(req); if (!me) return chatJson(res, 401, { error: 'sign in' }); chat.touch(me.id); return chatJson(res, 200, chat.state(me)); });
GET(/^\/api\/messages\/thread$/, (req, res, m, url) => {
  const me = chatUser(req); if (!me) return chatJson(res, 401, { error: 'sign in' });
  const peer = peerOf(url.searchParams.get('with')); if (peer === null) return chatJson(res, 400, { error: 'who?' });
  const after = Number(url.searchParams.get('after')) || 0, before = Number(url.searchParams.get('before')) || 0;
  const msgs = chat.thread(me, peer, { after, before });
  if (!before && url.searchParams.get('read') !== '0') chat.markRead(me, peer, after ? (msgs.length ? msgs[msgs.length - 1].id : 0) : 0);
  return chatJson(res, 200, { messages: msgs });
});
POST(/^\/api\/messages\/send$/, async (req, res) => {
  const me = chatUser(req); if (!me) return chatJson(res, 401, { error: 'sign in' });
  const b = await readJson(req); const peer = peerOf(b.with); if (peer === null) return chatJson(res, 400, { error: 'who?' });
  const r = chat.send(me, peer, b.body); if (r.error) return chatJson(res, 400, r);
  chat.touch(me.id); return chatJson(res, 200, r);
});
POST(/^\/api\/messages\/read$/, async (req, res) => {
  const me = chatUser(req); if (!me) return chatJson(res, 401, { error: 'sign in' });
  const b = await readJson(req); const peer = peerOf(b.with); if (peer === null) return chatJson(res, 400, { error: 'who?' });
  chat.markRead(me, peer, 0); return chatJson(res, 200, { ok: true });
});
// Live feed: one event per message that concerns me (sent to me, by me, or on the board) and one when the people list changes.
GET(/^\/api\/messages\/stream$/, (req, res) => {
  const me = chatUser(req); if (!me) return chatJson(res, 401, { error: 'sign in' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  const onMsg = msg => { if (msg.to === chat.BOARD || msg.to === me.id || msg.from === me.id) res.write(`event: message\ndata: ${JSON.stringify(msg)}\n\n`); };
  const onUsers = () => res.write('event: users\ndata: {}\n\n');
  chat.events.on('message', onMsg); chat.events.on('users', onUsers);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); chat.events.off('message', onMsg); chat.events.off('users', onUsers); });
});

GET(/^\/([a-z0-9-]+)\/?$/, (req, res, m) => {
  const s = m[1];
  content.SECTIONS[s] ? page(res, content.SECTIONS[s].title, v.sectionPage(s, content), { active: 'home' }) : notFound(res, req.url);
});
GET(/^\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/, (req, res, m) => {
  const p = content.get(m[1], m[2]);
  p ? page(res, p.title, v.articlePage(p, content), { active: 'home' }) : notFound(res, req.url);
});

function notFound(res, p) { send(res, 404, v.layout('Not found', v.notFoundPage(p))); }

// Optional PIN lock. Settings key `pin` holds sha256(salt:pin); a cookie carries the same hash.
const pinHash = pin => createHash('sha256').update('p52:' + pin).digest('hex');
function unlocked(req) {
  const want = settings.get('pin'); if (!want) return true;
  const m = /(?:^|;\s*)p52=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  return !!m && m[1].length === want.length && timingSafeEqual(Buffer.from(m[1]), Buffer.from(want));
}
const OPEN = /^\/(static\/|login$|api\/status$|generate_204$|gen_204$|hotspot-detect\.html$|connecttest\.txt$|ncsi\.txt$|success\.txt$|canonical\.html$|redirect$|check_network_status\.txt$)/;
function pinInQuery(url) { const want = settings.get('pin'); if (!want) return true; const got = url.searchParams.get('pin'); if (!got) return false; const h = pinHash(got); return h.length === want.length && timingSafeEqual(Buffer.from(h), Buffer.from(want)); }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (!OPEN.test(url.pathname) && !unlocked(req) && !((url.pathname === '/api/backup.json' || url.pathname.startsWith('/photos/')) && pinInQuery(url))) {
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, v.layout('Locked', v.loginPage(false), { bare: true }));
    return send(res, 401, v.layout('Locked', v.loginPage(false, url.pathname), { bare: true }));
  }
  try {
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.pattern.exec(url.pathname);
      if (m) { const out = await r.handler(req, res, m, url); if (req.method === 'POST') reindexSoon(); return out; }
    }
    notFound(res, url.pathname);
  } catch (err) {
    const msg = String(err && err.message || err);
    if (res.headersSent) return res.end();
    if (/Body too large|Upload too large/.test(msg)) return send(res, 413, v.layout('Too large', `<h1>That's too big</h1><p>${v.esc(msg)}. Keep text under 1 MB and photos under 15 MB. <a href="javascript:history.back()">Back</a></p>`));
    if (/Not multipart|multipart|boundary|Malformed/i.test(msg)) return send(res, 400, v.layout('Bad upload', `<h1>Couldn't read that upload</h1><p>${v.esc(msg)}. <a href="javascript:history.back()">Back</a></p>`));
    console.error('[p52]', req.method, url.pathname, err);
    send(res, 500, v.layout('Error', `<h1>Something broke</h1><p>The box hit an error on <code>${v.esc(url.pathname)}</code> and kept running. The details are in the server log.</p><pre>${v.esc(msg)}</pre>`));
  }
});

// Never let one bad request take the whole box down.
process.on('uncaughtException', e => console.error('[p52] uncaught', e));
process.on('unhandledRejection', e => console.error('[p52] unhandled', e));
server.on('clientError', (e, sock) => { if (sock.writable) sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'); });
server.headersTimeout = 30000; server.requestTimeout = 120000;

// Reload guide content when markdown files change.
async function watchContent() {
  try {
    let timer;
    for await (const _ of watch(content.CONTENT_DIR, { recursive: true })) {
      clearTimeout(timer);
      timer = setTimeout(async () => { const n = await content.load(); search.indexGuide(content.all(), content.SECTIONS); console.log(`[p52] content reloaded (${n} pages)`); }, 200);
    }
  } catch (e) { console.warn('[p52] content watching unavailable:', e.message); }
}

const n = await content.load();
search.indexGuide(content.all(), content.SECTIONS);
if (recipes.count() === 0) { try { console.log(`[p52] loaded ${await loadStarterRecipes()} starter recipes`); } catch (e) { console.warn('[p52] starter recipes:', e.message); } }
search.indexRecords();
backup.startNightly();
await loadLibrary();
search.indexLibrary([...library.values()]);
dl.resumeQueue();
pulse.start();
news.start();
sync.startAutoSync(() => dl.queueSync(), dl.isOnline);
server.listen(PORT, HOST, () => {
  const nets = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log(`\n  ▣ Project 52 — ${n} guide pages, ${library.size} library archives`);
  console.log(`  local:    http://localhost:${PORT}`);
  for (const ip of nets) console.log(`  network:  http://${ip}:${PORT}`);
  console.log('');
});
watchContent();
// Pick up new archives as they land (downloads finishing, USB copies).
(async () => {
  try { let t; for await (const _ of watch(LIBRARY_DIR)) { clearTimeout(t); t = setTimeout(loadLibrary, 3000); } }
  catch (e) { console.warn('[p52] library watching unavailable:', e.message); }
})();
