#!/usr/bin/env node
// Fetch everything the box needs while there is internet, then build the search index.
//   node scripts/setup.mjs [--tier minimal|starter|full] [--region <name>] [--radius <km>]
//                          [--lat N --lon N --location "Town, Region"] [--model name] [--wikipedia] [--dry-run]
// Reuses the in-app download manager (resumable; re-run after an interruption and it carries on).
import { statfs } from 'node:fs/promises';
import * as dl from '../server/downloads.js';
import * as regions from '../server/regions.js';
import { settings } from '../server/db.js';
import * as content from '../server/content.js';
import * as search from '../server/search.js';
import { geocode, looksLikeCoords } from '../server/geo.js';
import { library, loadLibrary } from '../server/zim.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : d; };
const tier = String(opt('tier', 'starter')); const dry = !!opt('dry-run', false); const wantWiki = !!opt('wikipedia', false);
const region = opt('region', null), radius = Number(opt('radius', 0)) || 0;
const human = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.round(n / 1e3) + ' KB';
const say = (...a) => console.log('▸', ...a);

if (!['minimal', 'starter', 'full'].includes(tier)) { console.error('tier must be minimal, starter or full'); process.exit(2); }
for (const k of ['lat', 'lon', 'location']) { const v = opt(k, null); if (v && v !== true) settings.set(k === 'location' ? 'location_name' : k, String(v)); }
// --location without --lat/--lon: look the place up (needs internet, which setup has anyway)
{ const loc = opt('location', null), lat = opt('lat', null);
  if (loc && loc !== true && (!lat || lat === true)) {
    if (looksLikeCoords(loc)) { const [la, lo] = String(loc).split(',').map(Number); settings.set('lat', String(la)); settings.set('lon', String(lo)); }
    else try { const hit = (await geocode(String(loc)))[0]; if (hit) { settings.set('lat', hit.lat.toFixed(4)); settings.set('lon', hit.lon.toFixed(4)); say(`location "${loc}" → ${hit.name} (${hit.lat.toFixed(4)}, ${hit.lon.toFixed(4)})`); } else say(`could not find "${loc}"; set the coordinates later in Settings`); } catch (e) { say(`location lookup failed (${e.message}); set the coordinates later in Settings`); }
  } }
const chosenModel = opt('model', null); if (chosenModel && chosenModel !== true) settings.set('model', String(chosenModel));
const s = settings.all();

if (!(await dl.isOnline())) { console.error('No internet connection. Connect the box and run this again; partial downloads resume.'); process.exit(1); }

// ---- plan ----
const STARTER = 11;   // the first eleven starter packs: medicine, drugs, disaster, water, food, knots, appropriate tech, cooking, preparedness
let packs = tier === 'minimal' ? [] : tier === 'starter' ? dl.STARTER_PACKS.slice(0, STARTER) : dl.STARTER_PACKS.filter(p => wantWiki || p.name !== 'wikipedia_en_all_maxi');
say('refreshing the archive catalog');
const catalog = (await dl.refreshCatalog().catch(() => null)) || (await dl.loadCatalog());
if (!catalog && packs.length) { console.error('Could not fetch the Kiwix catalog; try again later.'); process.exit(1); }
const installed = await dl.installedZims();
const plan = [];
for (const p of packs) { if (installed.has(p.name)) { say(`${p.title}: already on the box`); continue; } const e = catalog.entries.find(x => x.name === p.name); if (!e) { say(`${p.title}: not in the catalog right now, skipping`); continue; } plan.push({ kind: 'zim', title: p.title, bytes: e.bytes, entry: { ...e, title: p.title } }); }
let mapBox = null, mapLabel = '';
if (region) { const key = regions.slug(String(region)); const r = regions.REGIONS.get(key) || [...regions.REGIONS.values()].find(v => v.name.toLowerCase().includes(String(region).toLowerCase())); if (!r) { console.error(`Unknown region "${region}". Known: ${[...regions.REGIONS.values()].map(v => v.name).join(', ')}`); process.exit(2); } mapBox = r.box; mapLabel = r.name; plan.push({ kind: 'map', title: `Map of ${r.name}`, bytes: regions.estimateBytes(r.box), opts: { region: regions.slug(r.name), maxzoom: 14 } }); }
else if (radius && s.lat !== '') { mapBox = regions.boxAround(Number(s.lat), Number(s.lon), radius); mapLabel = `${radius} km around ${s.location_name || 'home'}`; plan.push({ kind: 'map', title: `Map ${mapLabel}`, bytes: regions.estimateBytes(mapBox), opts: { radiusKm: radius, maxzoom: 14 } }); }
if (mapBox && !(await dl.haveTool())) plan.unshift({ kind: 'tool', title: 'Map extraction tool', bytes: 15e6 });
if (mapBox && !(await dl.haveMapLibs())) plan.unshift({ kind: 'maplibs', title: 'Map viewer libraries and fonts', bytes: 30e6 });
if (s.lat !== '' && s.lon !== '') plan.push({ kind: 'climate', title: `Climate history for ${s.location_name || s.lat + ', ' + s.lon}`, bytes: 1e6 });
else say('no location set: skipping climate data and around-home map (pass --lat --lon --location, or set it later in Settings)');

const total = plan.reduce((a, p) => a + p.bytes, 0);
let free = Infinity; try { const st = await statfs(new URL('../', import.meta.url).pathname); free = st.bavail * st.bsize; } catch {}
console.log(`\nPlan (${tier}${wantWiki ? ' + full Wikipedia' : ''}):`);
for (const p of plan) console.log(`  ${p.title.padEnd(44)} ${human(p.bytes).padStart(8)}`);
console.log(`  ${'total (rough)'.padEnd(44)} ${human(total).padStart(8)}   free disk: ${human(free)}`);
if (free < total * 1.1) { console.error(`\nNot enough free disk for this plan (${human(total)} needed, ${human(free)} free). Pick a smaller tier or region.`); process.exit(1); }
if (dry) { console.log('\n--dry-run: nothing downloaded.'); process.exit(0); }
if (!plan.length) say('nothing to download');

// ---- run through the download manager ----
for (const p of plan) {
  if (p.kind === 'zim') dl.queueZim(p.entry);
  else if (p.kind === 'tool') dl.queueTool();
  else if (p.kind === 'maplibs') dl.queueMapLibs();
  else if (p.kind === 'map') dl.queueMap(p.opts);
  else if (p.kind === 'climate') dl.queueClimate();
}
let last = '';
while (dl.jobs.some(j => j.state === 'queued' || j.state === 'running')) {
  const j = dl.jobs.find(j => j.state === 'running');
  if (j) { const line = j.total > 1 ? `${j.title}: ${human(j.done)} of ${human(j.total)} (${Math.round(j.done / j.total * 100)}%)` : `${j.title}: ${j.note || 'working…'}`; if (line !== last) { process.stdout.write('\r  ' + line.slice(0, 110).padEnd(110)); last = line; } }
  await new Promise(r => setTimeout(r, 1000));
}
process.stdout.write('\n');
const failed = dl.jobs.filter(j => j.state === 'failed');
for (const j of dl.jobs.filter(j => j.state === 'done')) say(`done: ${j.title}`);
for (const j of failed) say(`FAILED: ${j.title} — ${j.error}`);

// ---- index ----
say('building the search index');
await content.load(); search.indexGuide(content.all(), content.SECTIONS); search.indexRecords();
await loadLibrary(); await search.indexLibrary([...library.values()]);
say(`indexed ${content.all().length} guide pages and ${library.size} archive(s)`);
if (failed.length) { console.error(`\n${failed.length} download(s) failed. Run this again: partial files resume where they stopped.`); process.exit(1); }
console.log('\nAll set. Start the box with: npm start   (then open http://localhost:8080)');
process.exit(0);
