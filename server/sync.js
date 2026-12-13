// Keep the box current from GitHub while it has a connection; serve the cache when it doesn't.
//   content sync  — guides (content/**) and starter recipes, from the repo tarball; safe to run automatically
//   app update    — `git pull` when the install is a clone; restarts the service
// Files you've edited locally are never overwritten: we remember the hash of every file we installed.

import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir, stat, cp, rm, copyFile } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { settings, recipes } from './db.js';

export const ROOT = new URL('../', import.meta.url).pathname;
const DATA = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA, 'sync.json');
const UA = { 'User-Agent': 'Project52-box (offline survival library)', Accept: 'application/vnd.github+json' };

// The repo comes from Settings; if that's empty, from package.json's "repository"; if that's empty and this is a
// git clone, from the origin remote. So a box cloned from GitHub knows where it came from without any setup.
let detected = null;
const norm = r => { r = String(r || '').trim().replace(/^git\+/, '').replace(/^https?:\/\/github\.com\//, '').replace(/^git@github\.com:/, '').replace(/\.git$/, '').replace(/\/+$/, ''); return /^[\w.-]+\/[\w.-]+$/.test(r) ? r : ''; };
export function repoSetting() {
  const fromSettings = norm(settings.get('repo'));
  if (fromSettings) return fromSettings;
  if (detected === null) {
    detected = '';
    try { const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')); detected = norm(typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url); } catch {}
    if (!detected) { try { detected = norm(execFileSync('git', ['-C', ROOT, 'remote', 'get-url', 'origin'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()); } catch {} }
  }
  return detected;
}
export const branchSetting = () => (settings.get('branch') || 'main').trim() || 'main';

async function loadState() { try { return JSON.parse(await readFile(STATE_FILE, 'utf8')); } catch { return { files: {} }; } }
async function saveState(s) { await mkdir(DATA, { recursive: true }); await writeFile(STATE_FILE, JSON.stringify(s, null, 1)); }
const sha1 = buf => createHash('sha1').update(buf).digest('hex');

export async function checkLatest() {
  const repo = repoSetting(); if (!repo) throw new Error('Set the GitHub repository in Settings (owner/name).');
  const r = await fetch(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branchSetting())}`, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) throw new Error(`Repository or branch not found: ${repo}@${branchSetting()}`);
  if (r.status === 403) throw new Error('GitHub rate limit reached; try again in an hour.');
  if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
  const j = await r.json();
  return { sha: j.sha, date: j.commit?.committer?.date || j.commit?.author?.date || '', message: (j.commit?.message || '').split('\n')[0].slice(0, 120) };
}

export async function status() {
  const st = await loadState();
  return { repo: repoSetting(), branch: branchSetting(), lastSha: st.sha || '', lastAt: st.at || '', lastResult: st.result || '', auto: settings.get('auto_sync') !== '0', isClone: await isGitClone(), localEdits: Object.keys(st.localEdits || {}) };
}

async function isGitClone() { try { await stat(path.join(ROOT, '.git')); return true; } catch { return false; } }

// The box's own folder is trusted even when the service runs as a different user than the one who cloned it
// (git otherwise refuses with "dubious ownership"). Passed per command, so nothing is written to git's global config.
const git = (args, opts) => run('git', ['-c', `safe.directory=${ROOT.replace(/\/$/, '')}`, ...args], opts);
function run(cmd, args, opts = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { cwd: opts.cwd || ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('error', rej); p.on('close', c => c === 0 ? res(out) : rej(new Error((err || out).trim().split('\n').pop() || `${cmd} exited ${c}`)));
  });
}

// Walk a directory, yielding relative paths of files.
async function walk(dir, base = dir, out = []) {
  let ents = []; try { ents = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) { const f = path.join(dir, e.name); if (e.isDirectory()) await walk(f, base, out); else if (e.isFile()) out.push(path.relative(base, f)); }
  return out;
}

// Install a content/ tree from `src` into the box. Pure file logic, used by syncContent and tests.
export async function installContent(src, st, { force = false } = {}) {
  const files = await walk(src);
  st.files ||= {}; st.localEdits ||= {};
  let changed = 0, skipped = 0;
  for (const rel of files) {
    if (rel.split(path.sep).some(seg => seg === '..' || seg.startsWith('.'))) continue;   // never write outside content/, skip dotfiles
    const from = path.join(src, rel), to = path.join(ROOT, 'content', rel);
    const incoming = await readFile(from);
    const incomingHash = sha1(incoming);
    let localHash = null; try { localHash = sha1(await readFile(to)); } catch {}
    if (localHash === incomingHash) { st.files[rel] = incomingHash; delete st.localEdits[rel]; continue; }
    // Local file exists and differs from what we last installed (or we never installed it): a local edit. Keep it.
    const locallyEdited = localHash && st.files[rel] !== localHash;
    if (locallyEdited && !force) { skipped++; st.localEdits[rel] = incomingHash; continue; }
    await mkdir(path.dirname(to), { recursive: true });
    await copyFile(from, to);
    st.files[rel] = incomingHash; delete st.localEdits[rel]; changed++;
  }
  return { changed, skipped };
}

// Merge starter.json into the recipes table: add new titles, refresh starter-sourced ones, leave the household's own alone.
export async function mergeStarterRecipes() {
  let list; try { list = JSON.parse(await readFile(path.join(ROOT, 'content', 'recipes', 'starter.json'), 'utf8')); } catch { return { added: 0, updated: 0 }; }
  const byTitle = new Map(recipes.all().map(x => [x.title, x]));
  let added = 0, updated = 0;
  for (const r of list) {
    const cur = byTitle.get(r.title);
    if (!cur) { recipes.add({ ...r, source: 'starter' }); added++; }
    else if (cur.source === 'starter') { const full = recipes.get(cur.id); if (full.method !== r.method || full.ingredients !== r.ingredients || full.tags !== r.tags) { recipes.update(cur.id, r); updated++; } }
  }
  return { added, updated };
}

// Download the repo tarball and install content/. Returns a summary.
export async function syncContent(job, { force = false } = {}) {
  const repo = repoSetting(); if (!repo) throw new Error('Set the GitHub repository in Settings (owner/name).');
  const branch = branchSetting();
  job.note = 'checking GitHub';
  const latest = await checkLatest();
  const st = await loadState();
  if (!force && st.sha === latest.sha) { job.note = 'already current'; return { changed: 0, skipped: 0, sha: latest.sha, current: true }; }

  const tmp = path.join(os.tmpdir(), `p52-sync-${Date.now()}`);
  await mkdir(tmp, { recursive: true });
  try {
    job.note = 'downloading ' + repo + '@' + branch;
    const r = await fetch(`https://codeload.github.com/${repo}/tar.gz/${encodeURIComponent(branch)}`, { headers: UA, signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(`Tarball HTTP ${r.status}`);
    const tgz = path.join(tmp, 'repo.tgz');
    await writeFile(tgz, Buffer.from(await r.arrayBuffer()));
    job.note = 'unpacking';
    await run('tar', ['-xzf', tgz, '-C', tmp]);
    const [top] = (await readdir(tmp)).filter(n => n !== 'repo.tgz');
    const src = path.join(tmp, top, 'content');
    try { await stat(src); } catch { throw new Error('That repository has no content/ folder.'); }
    job.note = 'installing guides and recipes';
    const { changed, skipped } = await installContent(src, st, { force });
    const rec = await mergeStarterRecipes();
    Object.assign(st, { sha: latest.sha, at: new Date().toISOString(), repo, branch, result: `${changed} file(s) updated, ${skipped} local edit(s) kept, ${rec.added} recipe(s) added` });
    await saveState(st);
    job.done = job.total = 1;
    return { changed, skipped, recipesAdded: rec.added, recipesUpdated: rec.updated, sha: latest.sha, message: latest.message };
  } finally { await rm(tmp, { recursive: true, force: true }); }
}

// Full app update for installs that are git clones. Restarts afterwards (systemd / --watch bring it back).
// ---- App version and update check (the simple /update page) ----
const parseCommit = line => { const [sha, date, ...rest] = String(line).trim().split('|'); return sha ? { sha, date, subject: rest.join('|') } : null; };
export async function appVersion() { try { return parseCommit(await git(['log', '-1', '--format=%H|%cI|%s'])); } catch { return null; } }
let appCheck = { at: 0, result: null };
export const appCheckCached = () => appCheck.result;
// Fetches origin and reports how far behind this box is. Cached for ten minutes; `fresh` forces a fetch.
export async function checkApp({ fresh = false } = {}) {
  if (!(await isGitClone())) return { isClone: false };
  if (!fresh && appCheck.result && Date.now() - appCheck.at < 10 * 60 * 1000) return appCheck.result;
  await git(['fetch', '--quiet', 'origin']);
  const branch = branchSetting();
  const behind = Number((await git(['rev-list', '--count', `HEAD..origin/${branch}`])).trim()) || 0;
  const latest = parseCommit(await git(['log', '-1', '--format=%H|%cI|%s', `origin/${branch}`]));
  const changes = behind ? (await git(['log', '--format=%s', `HEAD..origin/${branch}`])).trim().split('\n').filter(Boolean).slice(0, 12) : [];
  const result = { isClone: true, behind, latest, changes, checkedAt: new Date().toISOString() };
  appCheck = { at: Date.now(), result }; return result;
}
export async function appUpdateRecord() { const st = await loadState(); return { at: st.appAt || '', from: st.appFrom || '', to: st.appTo || '' }; }

export async function gitPull(job) {
  if (!(await isGitClone())) throw new Error('This install is not a git clone; update the app by replacing the folder from a fresh download.');
  job.note = 'git fetch';
  await git(['fetch', '--quiet', 'origin']);
  const branch = branchSetting();
  const behind = (await git(['rev-list', '--count', `HEAD..origin/${branch}`])).trim();
  if (behind === '0') { job.note = 'already current'; appCheck = { at: 0, result: null }; return { updated: false }; }
  job.note = `pulling ${behind} commit(s)`;
  const before = await appVersion();
  const out = await git(['pull', '--ff-only', 'origin', branch]);
  job.done = job.total = 1;
  const after = await appVersion(); appCheck = { at: 0, result: null };
  const st = await loadState(); st.appAt = new Date().toISOString(); st.appFrom = before?.sha || ''; st.appTo = after?.sha || ''; await saveState(st);
  setTimeout(() => { console.log('[p52] app updated; restarting'); process.exit(0); }, 1500);
  return { updated: true, commits: Number(behind), out: out.trim().split('\n').slice(-3).join(' ') };
}

// Background: check every few hours while online, if auto-sync is on and a repo is set.
export function startAutoSync(enqueue, isOnline, { firstDelayMs = 60000, everyMs = 6 * 3600 * 1000 } = {}) {
  const tick = async () => {
    try {
      if (settings.get('auto_sync') === '0' || !repoSetting()) return;
      if (!(await isOnline())) return;
      const latest = await checkLatest(); const st = await loadState();
      if (latest.sha !== st.sha) { console.log('[p52] new content on GitHub; syncing'); enqueue(); }
      try { const a = await checkApp({ fresh: true }); if (a.behind) console.log(`[p52] app update available: ${a.behind} commit(s) behind`); } catch (e) { console.warn('[p52] app update check:', e.message); }
    } catch (e) { console.warn('[p52] auto-sync check:', e.message); }
  };
  setTimeout(tick, firstDelayMs); setInterval(tick, everyMs);
}
