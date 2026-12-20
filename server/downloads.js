// Download manager: fetch archives, map tiles, climate data and helper tools
import * as regions from './regions.js';
// onto the box while it has a connection. Everything lands under files/ or
// data/ and works offline afterwards. Zero deps; resumable; one job at a time.

import { createWriteStream } from 'node:fs';
import { stat, mkdir, rename, readFile, writeFile, unlink, chmod, readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { settings } from './db.js';
import * as sync from './sync.js';
import * as llm from './llm.js';

export const ROOT = new URL('../', import.meta.url).pathname;
const LIB = path.join(ROOT, 'files', 'library');
const MAPS = path.join(ROOT, 'files', 'maps');
const TOOLS = path.join(ROOT, 'tools');
const VENDOR = path.join(ROOT, 'public', 'vendor');
const DATA = path.join(ROOT, 'data');
const KIWIX = 'https://download.kiwix.org/zim';

export async function isOnline() {
  for (const u of ['https://download.kiwix.org/', 'https://archive-api.open-meteo.com/', 'https://github.com/']) {
    try { const r = await fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(3000) }); if (r.status < 500) return true; } catch {}
  }
  return false;
}

// ---------- catalog (from download.kiwix.org listings, cached) ----------
const DIRS = ['wikipedia', 'wikihow', 'other', 'ifixit', 'wikibooks', 'wikiversity', 'wiktionary', 'wikivoyage', 'gutenberg', 'stack_exchange', 'ted', 'zimit', 'freecodecamp', 'phet', 'mooc'];
const CATALOG_FILE = path.join(DATA, 'catalog.json');
const SIZE = { K: 1e3, M: 1e6, G: 1e9 };

export const STARTER_PACKS = [
  { name: 'wikipedia_en_medicine_maxi',  title: 'WikiMed Medical Encyclopedia', blurb: 'Every medical article on Wikipedia, with images. The core medical reference.' },
  { name: 'nhs.uk_en_medicines',         title: 'NHS Medicines A–Z', blurb: 'Plain-language drug reference: doses, side effects, interactions, pregnancy. Pairs with the family profiles.' },
  { name: 'zimgit-post-disaster_en',     title: 'Post Disaster Resource Library', blurb: 'Curated PDFs: FEMA, Red Cross, field manuals.' },
  { name: 'zimgit-medicine_en',          title: 'Medical Library', blurb: 'Field medicine texts (Where There Is No Doctor and more).' },
  { name: 'zimgit-water_en',             title: 'Water Treatment Library', blurb: 'Water collection and purification texts.' },
  { name: 'zimgit-food-preparation_en',  title: 'Food for Preppers', blurb: 'Food storage and preparation.' },
  { name: 'zimgit-knots_en',             title: 'A Library of Knots', blurb: 'Illustrated knots.' },
  { name: 'appropedia_en_all_maxi',      title: 'Appropedia', blurb: 'Appropriate technology: water, solar, sanitation, food.' },
  { name: 'based.cooking_en_all',        title: 'Based Cooking', blurb: 'Simple recipes from basic ingredients, no fluff.' },
  { name: 'beready.campaign.gov.uk_en_all', title: 'Be Ready (UK gov)', blurb: 'Household emergency preparedness guidance.' },
  { name: 'cd3wdproject.org_en_all',     title: 'CD3WD', blurb: 'The classic appropriate-technology library: farming, building, water, energy, health.' },
  { name: 'armypubs_en_all',             title: 'US Army Publications', blurb: 'Field manuals and technical manuals: survival, first aid, engineering, communications.' },
  { name: 'ifixit_en_all',               title: 'iFixit', blurb: 'Repair guides for electronics, appliances and vehicles.' },
  { name: 'wikibooks_en_all_maxi',       title: 'Wikibooks', blurb: 'Textbooks: cookbook, first aid, survival, electronics.' },
  { name: 'gutenberg_en_lcc-r',          title: 'Project Gutenberg: Medicine', blurb: 'Public-domain medical and nursing books.' },
  { name: 'wikipedia_en_all_maxi',       title: 'English Wikipedia (full)', blurb: 'Everything, with images. About 100 GB. For the big drive.' },
  // Pet resources: listed in their own block on the Downloads page.
  { name: 'wikivet.net_en_all_maxi',     title: 'WikiVet', group: 'pets', blurb: 'Veterinary reference written by vet schools: anatomy, diseases, first aid, poisoning, dosing, for dogs, cats, horses, livestock and exotics.' },
  { name: 'pets.stackexchange.com_en_all', title: 'Pets Q&A (Stack Exchange)', group: 'pets', blurb: 'Thousands of answered questions on everyday pet care: feeding, behaviour, wounds, what is and isn\'t safe to give an animal.' },
];

function parseListing(html, dir) {
  const out = [];
  const re = /href="([^"]+\.zim)"[^<]*<\/a>\s+(\d{4}-\d{2}-\d{2}) [\d:]+\s+([\d.]+)([KMG])?/g;
  let m;
  while ((m = re.exec(html))) {
    const file = m[1];
    const name = file.replace(/_\d{4}-\d{2}[a-z]?\.zim$/, '').replace(/\.zim$/, '');   // some builds are re-cut as 2026-07a
    out.push({ file, name, dir, date: m[2], bytes: Math.round(parseFloat(m[3]) * (SIZE[m[4]] || 1)), url: `${KIWIX}/${dir}/${file}`, lang: (name.match(/_([a-z]{2,3})_/) || [])[1] || '' });
  }
  return out;
}

export async function refreshCatalog() {
  const all = [];
  for (const dir of DIRS) {
    try {
      const r = await fetch(`${KIWIX}/${dir}/`, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) continue;
      all.push(...parseListing(await r.text(), dir));
    } catch (e) { console.warn('[p52] catalog', dir, e.message); }
  }
  // keep only the newest build of each name
  const latest = new Map();
  for (const e of all) if (!latest.has(e.name) || latest.get(e.name).date < e.date) latest.set(e.name, e);
  const catalog = { at: new Date().toISOString(), entries: [...latest.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  await mkdir(DATA, { recursive: true });
  await writeFile(CATALOG_FILE, JSON.stringify(catalog));
  return catalog;
}
export async function loadCatalog() { try { return JSON.parse(await readFile(CATALOG_FILE, 'utf8')); } catch { return null; } }

export function describe(name) {
  // "wikipedia_en_medicine_maxi" -> "Wikipedia · en · medicine · maxi"
  return name.split('_').map((p, i) => i === 0 ? p[0].toUpperCase() + p.slice(1) : p).join(' · ');
}

// ---------- jobs ----------
export const jobs = [];   // { id, kind, title, state: queued|running|done|failed|cancelled, done, total, note, error, dest }
let running = null;
let seq = 1;

const QUEUE_FILE = path.join(DATA, 'downloads.json');
// Pending jobs are written to disk so a restart (or power cut) resumes them.
async function persist() {
  const pending = jobs.filter(j => j.state === 'queued' || j.state === 'running').map(j => j.spec).filter(Boolean);
  try { await writeFile(QUEUE_FILE, JSON.stringify(pending)); } catch {}
}
export async function resumeQueue() {
  let specs = []; try { specs = JSON.parse(await readFile(QUEUE_FILE, 'utf8')); } catch { return 0; }
  for (const spec of specs) { try { enqueue(spec); } catch (e) { console.warn('[p52] could not resume', spec, e.message); } }
  if (specs.length) console.log(`[p52] resumed ${specs.length} download(s)`);
  return specs.length;
}
function enqueue(spec) {
  if (spec.kind === 'zim') return queueZim(spec.entry);
  if (spec.kind === 'climate') return queueClimate();
  if (spec.kind === 'tool') return queueTool();
  if (spec.kind === 'maplibs') return queueMapLibs();
  if (spec.kind === 'map') return queueMap(spec.opts);
  if (spec.kind === 'sync') return queueSync(spec.force);
  if (spec.kind === 'gitpull') return queueGitPull();
  if (spec.kind === 'model') return queueModel(spec.name, spec.activate);
}
function addJob(job) { job.id = seq++; job.state = 'queued'; job.done = 0; job.total = 0; job.note = ''; job.error = ''; jobs.unshift(job); if (jobs.length > 40) jobs.length = 40; persist(); pump(); return job; }
async function pump() {
  if (running) return;
  const next = [...jobs].reverse().find(j => j.state === 'queued');
  if (!next) return;
  running = next; next.state = 'running'; next.startedAt = Date.now();
  try { await next.run(next); if (next.state === 'running') next.state = 'done'; }
  catch (e) { if (next.state !== 'cancelled') { next.state = 'failed'; next.error = e.message; } console.warn('[p52] download failed:', next.title, e.message); }
  finally { next.finishedAt = Date.now(); running = null; persist(); pump(); }
}
export function cancel(id) { const j = jobs.find(j => j.id === id); if (!j) return; if (j.state === 'queued') j.state = 'cancelled'; else if (j.state === 'running') { j.state = 'cancelled'; j.abort?.(); } persist(); }

// Resumable download to a file: writes to .part, renames when complete.
async function downloadTo(job, url, dest) {
  await mkdir(path.dirname(dest), { recursive: true });
  const part = dest + '.part';
  let have = 0; try { have = (await stat(part)).size; } catch {}
  const ctrl = new AbortController(); job.abort = () => ctrl.abort();
  const r = await fetch(url, { headers: have ? { Range: `bytes=${have}-` } : {}, signal: ctrl.signal, redirect: 'follow' });
  if (!r.ok && r.status !== 206) throw new Error(`HTTP ${r.status}`);
  const resumed = r.status === 206;
  if (!resumed) have = 0;
  const len = Number(r.headers.get('content-length') || 0);
  job.total = have + len; job.done = have;
  const out = createWriteStream(part, { flags: resumed ? 'a' : 'w' });
  const reader = r.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!out.write(value)) await new Promise(res => out.once('drain', res));
    job.done += value.length;
  }
  await new Promise((res, rej) => out.end(err => err ? rej(err) : res()));
  await rename(part, dest);
}

export function queueZim(entry) {
  const dest = path.join(LIB, entry.name + '.zim');
  return addJob({ kind: 'zim', spec: { kind: 'zim', entry }, title: entry.title || describe(entry.name), url: entry.url, dest, bytes: entry.bytes,
    run: j => downloadTo(j, entry.url, dest) });
}
export async function installedZims() { try { return new Set((await readdir(LIB)).filter(f => f.endsWith('.zim')).map(f => f.replace(/\.zim$/, ''))); } catch { return new Set(); } }
export async function partialZims() { try { return new Set((await readdir(LIB)).filter(f => f.endsWith('.zim.part')).map(f => f.replace(/\.zim\.part$/, ''))); } catch { return new Set(); } }

// ---------- climate normals (Open-Meteo ERA5 archive, 10 years) ----------
export function queueClimate() {
  const lat = Number(settings.get('lat')), lon = Number(settings.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || settings.get('lat') === '') throw new Error('Set a latitude and longitude in Settings first.');
  return addJob({ kind: 'climate', spec: { kind: 'climate' }, title: `Climate data for ${settings.get('location_name') || lat + ', ' + lon}`, run: async job => {
    const end = new Date(); end.setDate(end.getDate() - 10);
    const start = new Date(end); start.setFullYear(end.getFullYear() - 10);
    const iso = d => d.toISOString().slice(0, 10);
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${iso(start)}&end_date=${iso(end)}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max&timezone=auto`;
    job.note = 'fetching';
    const r = await fetch(url, { signal: AbortSignal.timeout(90000) });
    if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    const d = j.daily; const months = Array.from({ length: 12 }, () => ({ n: 0, tmax: 0, tmin: 0, precip: 0, snow: 0, frost: 0, hot: 0, wind: 0, recHi: -Infinity, recLo: Infinity }));
    for (let i = 0; i < d.time.length; i++) {
      const m = Number(d.time[i].slice(5, 7)) - 1, M = months[m];
      const hi = d.temperature_2m_max[i], lo = d.temperature_2m_min[i];
      if (hi == null || lo == null) continue;
      M.n++; M.tmax += hi; M.tmin += lo; M.precip += d.precipitation_sum[i] || 0; M.snow += d.snowfall_sum[i] || 0; M.wind = Math.max(M.wind, d.wind_speed_10m_max[i] || 0);
      if (lo <= 0) M.frost++; if (hi >= 30) M.hot++; M.recHi = Math.max(M.recHi, hi); M.recLo = Math.min(M.recLo, lo);
    }
    const years = Math.max(1, d.time.length / 365.25);
    const normals = months.map(M => ({ tmax: M.tmax / M.n, tmin: M.tmin / M.n, precip: M.precip / years, snow: M.snow / years, frostDays: M.frost / years, hotDays: M.hot / years, windMax: M.wind, recHi: M.recHi, recLo: M.recLo }));
    settings.set('climate', JSON.stringify({ at: new Date().toISOString(), lat, lon, elevation: j.elevation, timezone: j.timezone, years: Math.round(years), normals }));
    job.done = job.total = 1;
  } });
}

// ---------- maps ----------
const PM_VER = '1.31.2';
function pmAsset() {
  const k = `${process.platform}-${process.arch}`;
  return { 'darwin-arm64': `go-pmtiles-${PM_VER}_Darwin_arm64.zip`, 'darwin-x64': `go-pmtiles-${PM_VER}_Darwin_x86_64.zip`, 'linux-arm64': `go-pmtiles_${PM_VER}_Linux_arm64.tar.gz`, 'linux-x64': `go-pmtiles_${PM_VER}_Linux_x86_64.tar.gz` }[k];
}
export const pmtilesBin = path.join(TOOLS, 'pmtiles');
export async function haveTool() { try { await stat(pmtilesBin); return true; } catch { return false; } }
export async function haveMapLibs() { try { await stat(path.join(VENDOR, 'maplibre-gl.js')); await stat(path.join(VENDOR, 'pmtiles.js')); return true; } catch { return false; } }

export function queueTool() {
  const asset = pmAsset(); if (!asset) throw new Error(`No pmtiles build for ${process.platform}/${process.arch}`);
  return addJob({ kind: 'tool', spec: { kind: 'tool' }, title: 'Map extraction tool (pmtiles)', run: async job => {
    await mkdir(TOOLS, { recursive: true });
    const pkg = path.join(TOOLS, asset);
    await downloadTo(job, `https://github.com/protomaps/go-pmtiles/releases/download/v${PM_VER}/${asset}`, pkg);
    job.note = 'unpacking';
    await run(asset.endsWith('.zip') ? 'unzip' : 'tar', asset.endsWith('.zip') ? ['-qo', pkg, 'pmtiles', '-d', TOOLS] : ['-xzf', pkg, '-C', TOOLS, 'pmtiles']);
    await chmod(pmtilesBin, 0o755); await unlink(pkg).catch(() => {});
  } });
}
export function queueMapLibs() {
  return addJob({ kind: 'tool', spec: { kind: 'maplibs' }, title: 'Map viewer libraries (MapLibre, PMTiles, fonts)', run: async job => {
    await mkdir(path.join(VENDOR, 'fonts'), { recursive: true });
    const ML = '4.7.1', PM = '3.2.1';
    const files = [
      [`https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/${ML}/maplibre-gl.js`, 'maplibre-gl.js'],
      [`https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/${ML}/maplibre-gl.css`, 'maplibre-gl.css'],
      [`https://unpkg.com/pmtiles@${PM}/dist/pmtiles.js`, 'pmtiles.js'],
    ];
    for (const [u, f] of files) { job.note = f; await downloadTo(job, u, path.join(VENDOR, f)); }
    // glyphs: Noto Sans Regular, 256-codepoint ranges 0..65535 (only the ranges that exist)
    job.note = 'fonts';
    const fontDir = path.join(VENDOR, 'fonts', 'Noto Sans Regular'); await mkdir(fontDir, { recursive: true });
    for (let s = 0; s < 65536; s += 256) {
      const range = `${s}-${s + 255}`;
      try { await downloadTo(job, `https://protomaps.github.io/basemaps-assets/fonts/Noto%20Sans%20Regular/${range}.pbf`, path.join(fontDir, `${range}.pbf`)); } catch {}
      if (s > 0x2FFF && s < 0xFE00) s = 0xFDFF; // skip CJK blocks; they're huge and Latin/Cyrillic/Greek/Arabic are below
    }
  } });
}
// opts: { maxzoom, name?, radiusKm? | region? | box? }  (radius is centred on the Settings location)
export function queueMap(opts) {
  const maxzoom = [10, 11, 12, 13, 14].includes(Number(opts.maxzoom)) ? Number(opts.maxzoom) : 14;
  let box, label;
  if (opts.region) {
    const r = regions.REGIONS.get(opts.region); if (!r) throw new Error('Unknown region.');
    box = r.box; label = r.name;
  } else if (opts.box) {
    box = regions.parseBox(Object.fromEntries(['west', 'south', 'east', 'north'].map((k, i) => [k, opts.box[i]])));
    label = `box ${box.map(n => n.toFixed(2)).join(', ')}`;
  } else {
    const lat = Number(settings.get('lat')), lon = Number(settings.get('lon'));
    if (settings.get('lat') === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('Set a latitude and longitude in Settings first.');
    const radiusKm = Number(opts.radiusKm) || 50;
    box = regions.boxAround(lat, lon, radiusKm); label = `${radiusKm} km around ${settings.get('location_name') || 'home'}`;
    opts = { ...opts, radiusKm };
  }
  const base = (opts.name || (opts.region ? opts.region : label)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'map';
  const file = base + (maxzoom < 14 ? `-z${maxzoom}` : '') + '.pmtiles';
  const dest = path.join(MAPS, file);
  const bbox = box.map(n => n.toFixed(4)).join(',');
  return addJob({ kind: 'map', spec: { kind: 'map', opts: { maxzoom, name: opts.name, radiusKm: opts.radiusKm, region: opts.region, box: opts.box } },
    title: `Map: ${label} (zoom ≤ ${maxzoom}, about ${humanSize(regions.estimateBytes(box, maxzoom))})`, dest, run: async job => {
    if (!(await haveTool())) throw new Error('Install the map extraction tool first.');
    await mkdir(MAPS, { recursive: true });
    const d = new Date(); d.setUTCDate(d.getUTCDate() - 1);
    const planet = `https://build.protomaps.com/${d.toISOString().slice(0, 10).replace(/-/g, '')}.pmtiles`;
    job.note = 'extracting from ' + planet;
    const ctrl = new AbortController(); job.abort = () => ctrl.abort();
    await run(pmtilesBin, ['extract', planet, dest, `--bbox=${bbox}`, `--maxzoom=${maxzoom}`], { signal: ctrl.signal, onLine: l => { job.note = l.slice(0, 120); const m = /(\d+)%/.exec(l); if (m) { job.total = 100; job.done = Number(m[1]); } } });
    job.done = job.total = 1;
  } });
}

function run(cmd, args, { signal, onLine } = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { signal, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    const feed = d => { const s = String(d); err = (err + s).slice(-4000); if (onLine) for (const l of s.split(/\r?\n|\r/)) if (l.trim()) onLine(l.trim()); };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    p.on('error', rej); p.on('close', c => c === 0 ? res() : rej(new Error(`${path.basename(cmd)} exited ${c}: ${err.trim().split('\n').pop()}`)));
  });
}

export function summary() {
  return jobs.map(j => ({ id: j.id, kind: j.kind, title: j.title, state: j.state, done: j.done, total: j.total, note: j.note, error: j.error, bytes: j.bytes }));
}

// ---------- GitHub content sync / app update ----------
export function queueModel(name, activate = true) {
  if (!/^[\w.\-]+(:[\w.\-]+)?$/.test(name)) throw new Error('That does not look like an Ollama model name (e.g. qwen2.5:7b).');
  return addJob({ kind: 'model', spec: { kind: 'model', name, activate }, title: `Model ${name} (Ollama)`, run: async job => {
    const st = await llm.available(); if (!st.ok) throw new Error('Ollama is not running on this box.');
    const ctrl = new AbortController(); job.abort = () => ctrl.abort();
    await llm.pull(name, p => { job.note = p.status || ''; if (p.total) { job.total = p.total; job.done = p.completed || 0; } }, { signal: ctrl.signal });
    job.done = job.total = 1;
    if (activate) settings.set('model', name);
  } });
}
export function queueSync(force = false) {
  if (jobs.some(j => j.kind === 'sync' && (j.state === 'queued' || j.state === 'running'))) return null;
  return addJob({ kind: 'sync', spec: { kind: 'sync', force }, title: `Guides & recipes from GitHub (${sync.repoSetting() || 'repo not set'})`, run: async job => {
    const r = await sync.syncContent(job, { force });
    job.note = r.current ? 'already current' : `${r.changed} file(s) updated · ${r.skipped} local edit(s) kept · ${r.recipesAdded} recipe(s) added`;
  } });
}
export function queueGitPull() {
  return addJob({ kind: 'gitpull', spec: { kind: 'gitpull' }, title: 'App update (git pull, restarts the box)', run: async job => {
    const r = await sync.gitPull(job); job.note = r.updated ? `pulled ${r.commits} commit(s); restarting` : 'already current';
  } });
}

function humanSize(n) { if (n >= 1e9) return (n / 1e9).toFixed(1) + ' GB'; if (n >= 1e6) return Math.round(n / 1e6) + ' MB'; return Math.round(n / 1e3) + ' KB'; }
