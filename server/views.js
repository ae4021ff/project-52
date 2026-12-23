// HTML templates. Plain template strings — no engine needed.
import { medicationLines, medName, isCritical, parseMedication } from './household.js';
import { escapeHtml as esc } from './markdown.js';
export { esc };
import { icon } from './icons.js';
import { PANTRY, LABEL, FUEL } from './pantry.js';
const V = Date.now().toString(36); // cache-buster for static assets, new per server start

// Grouped navigation: five groups + Ask. One markup for both layouts: a bar with dropdowns on a wide screen,
// a tab bar with bottom sheets on a phone. Items carry a data-badge key that app.js fills from /api/status.
const NAV = [
  ['guide', 'Guide', 'reference', ['home'], [
    ['/guide', 'Guide', 'Water, food, medical, shelter, power, comms', 'reference'],
    ['/reference/first-72-hours', 'First 72 hours', 'If it is happening right now', 'clock'],
    ['/reference/start-here', 'Start here', 'New to the box? Read this first', 'search'],
    ['/favorites', 'Favorites', 'Pages the household starred', 'star'],
  ]],
  ['household', 'Household', 'home', ['dashboard', 'calendar', 'people', 'inventory', 'tasks', 'log', 'notes', 'recipes'], [
    ['/dashboard', 'Dashboard', 'Is everything fine? Internet, carriers, weather, news, supplies', 'clock'],
    ['/calendar', 'Calendar', 'Events, and the days supplies run out', 'calendar'],
    ['/tasks', 'Tasks', 'Who does what, by when', 'skills', 'tasks'],
    ['/people', 'Family', 'Profiles, medications, allergies', 'people', 'meds'],
    ['/inventory', 'Inventory', 'Stock, water, fuel, expiry dates', 'inventory', 'expiring'],
    ['/plans', 'Family plans', 'Where we meet, where we go, who brings what', 'maps'],
    ['/recipes', 'Recipes', 'Pantry and no-cook meals', 'recipes'],
    ['/notes', 'Notes', 'This house, written down', 'notes'],
    ['/log', 'Log', 'A running diary', 'log'],
  ]],
  ['library', 'Library', 'library', ['library', 'news', 'maps', 'files', 'weather'], [
    ['/library', 'Library', 'Offline reference archives', 'library'],
    ['/news', 'News', 'Headlines from 50 sources, saved until the internet goes', 'news'],
    ['/maps', 'Maps', 'Street maps for your area', 'maps'],
    ['/weather', 'Weather', 'What each month brings here', 'clock'],
    ['/files', 'Files', 'Manuals, PDFs, video', 'files'],
  ]],
  ['connect', 'Connect', 'chat', ['messages', 'contacts', 'radio'], [
    ['/messages', 'Chat', 'Private messages and the family board', 'chat', 'chat'],
    ['/contacts', 'Contacts', 'Neighbours, doctors, radio', 'contacts'],
    ['/radio', 'Radio', 'Stations, repeaters, nets', 'communication'],
  ]],
  ['box', 'Settings', 'gear', ['settings', 'export', 'downloads', 'update'], [
    ['/settings', 'Settings', 'Location, units, model, updates', 'gear', 'update'],
    ['/downloads', 'Downloads', 'Add archives, maps, climate data', 'export'],
    ['/export', 'Export', 'Copy to a flash drive', 'export'],
    ['/print', 'Print pack', 'Paper copy of what matters', 'files'],
  ]],
];
const navIcon = k => k === 'star' ? '<span class="star-ic">★</span>' : icon(k);
function navHtml(active) {
  return '<nav class="main">' + NAV.map(([key, label, ic, actives, items]) => {
    const on = actives.includes(active);
    const badges = items.filter(i => i[4]).map(i => i[4]).join(' ');
    return `<details class="menu ${on ? 'on' : ''}" data-group="${key}">
      <summary><span class="m-ic">${icon(ic)}</span><span class="m-label">${label}</span>${badges ? `<span class="badge" data-badge-group="${badges}"></span>` : ''}</summary>
      <div class="panel"><div class="panel-head">${label}</div>${items.map(([href, t, d, ic2, badge]) => `<a href="${href}" class="${active && href === pageHref(active) ? 'on' : ''}"><span class="p-ic">${navIcon(ic2)}</span><span class="p-body"><b>${t}</b><small>${d}</small></span>${badge ? `<span class="badge" data-badge="${badge}"></span>` : ''}</a>`).join('')}</div>
    </details>`;
  }).join('') + `<a href="/ask" class="ask ${active === 'ask' ? 'on' : ''}"><span class="m-ic">${icon('ask')}</span><span class="m-label">Ask</span></a></nav>`;
}
const pageHref = active => active === 'home' ? '/guide' : '/' + active;

// The accent colour, chosen in Settings. The dark theme uses it as picked; the light theme deepens it so it holds up on white paper.
export const ACCENT_PRESETS = [['#4d8dff', 'Electric blue'], ['#8b7cff', 'Violet'], ['#ff4fa3', 'Magenta'], ['#27e8c6', 'Mint'], ['#a3e635', 'Lime'], ['#38bdf8', 'Sky'], ['#f2c94c', 'Gold'], ['#e5e7eb', 'Mono']];
export const DEFAULT_ACCENT = '#4d8dff';
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgbHex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const contrast = (a, b) => { const x = lum(a) + .05, y = lum(b) + .05; return x > y ? x / y : y / x; };
export const readable = (c, bg, toward, min = 4.5) => { let out = c; for (let i = 0; i < 30 && contrast(out, bg) < min; i++) out = mixRgb(out, toward, .1); return out; };
const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
export const validAccent = a => /^#[0-9a-f]{6}$/i.test(a || '') ? a.toLowerCase() : DEFAULT_ACCENT;
export function accentCss(a) {
  const dark = hexRgb(validAccent(a));
  const light = mixRgb(dark, [22, 28, 40], lum(dark) > .5 ? .38 : .16);
  // Text and icons in the accent colour must stay readable whatever colour is chosen: --accent-text is the accent
  // pushed towards white (dark theme) or towards ink (light theme) until it reads at 4.5:1 on the page background,
  // and --accent-side does the same against the sidebar, which is dark in both themes. Fills keep the raw --accent.
  const side = readable(dark, [11, 15, 22], [255, 255, 255], 6);
  const tok = (c, bg, toward) => { const h = rgbHex(c); return `--accent:${h};--accent-ink:${lum(c) > .4 ? '#06101a' : '#ffffff'};--accent-text:${rgbHex(readable(c, bg, toward))};--accent-side:${rgbHex(side)};--accent-soft:color-mix(in srgb, ${h} 16%, var(--surface));--glow:0 0 0 1px color-mix(in srgb, ${h} 35%, transparent), 0 0 22px -4px color-mix(in srgb, ${h} 55%, transparent);`; };
  const d = tok(dark, [11, 14, 20], [255, 255, 255]), l = tok(light, [243, 245, 249], [6, 16, 26]);
  return `<style id="accent">:root{${d}}@media (prefers-color-scheme: light){:root:not([data-theme="dark"]){${l}}}:root[data-theme="light"]{${l}}</style>`;
}

// The status rail: the house in one line on every page. Icon + word, never colour alone.
function railHtml(r) {
  if (!r || !r.house) return '';
  const h = r.house, u = r.u; const items = [];
  const days = d => d === null || d === undefined ? '—' : !Number.isFinite(d) ? '∞' : d >= 99 ? '99+' : d >= 10 ? String(Math.round(d)) : d.toFixed(1);
  const lvl = d => d === null || d === undefined ? '' : !Number.isFinite(d) ? 'ok' : d < 3 ? 'crit' : d < 7 ? 'warn' : 'ok';
  const net = r.internet; items.push(['/dashboard', net === null || net === undefined ? '' : net.up ? 'ok' : 'crit', 'Internet', net === null || net === undefined ? 'not checked' : net.up ? `up · ${net.ms} ms` : 'down']);
  if (r.weather && Number.isFinite(r.weather.tempC)) items.push(['/dashboard', '', 'Outside', `${u.temp(r.weather.tempC)} ${r.weather.text.toLowerCase()}`]);
  if (h.water.items) items.push(['/inventory#water', lvl(h.water.days), 'Water', `${days(h.water.days)} days`]);
  if (h.food.items) items.push(['/inventory#food', lvl(h.food.days), 'Food', `${days(h.food.days)} days`]);
  if (h.meds.length) items.push(['/people', h.medsCritical.length ? 'crit' : h.medsLow.length || h.medsUnknown.length ? 'warn' : 'ok', 'Medications', h.medsCritical.length ? `${h.medsCritical.length} under a week` : h.medsLow.length ? `${h.medsLow.length} running low` : 'stocked']);
  if (h.tasks.open) items.push(['/tasks', h.tasks.overdue ? 'warn' : '', 'Tasks', `${h.tasks.open} open${h.tasks.overdue ? `, ${h.tasks.overdue} overdue` : ''}`]);
  if (h.expiring.length) items.push(['/inventory', 'warn', 'Expiring', `${h.expiring.length} within 30 days`]);
  return `<div class="rail" aria-label="Household status">${items.map(([href, c, k, v]) => `<a href="${href}" class="r-item ${c}"><i aria-hidden="true"></i><span>${k}</span><b>${esc(v)}</b></a>`).join('')}<a href="/dashboard" class="r-more">Dashboard →</a></div>`;
}
// The dock: the house's vitals beside every page on a wide screen. Thin bars, a dot and a word, the next few dates.
function dockHtml(r) {
  if (!r || !r.house) return '';
  const h = r.house, u = r.u;
  const days = d => d === null || d === undefined ? '—' : !Number.isFinite(d) ? '∞' : d >= 99 ? '99+' : d >= 10 ? String(Math.round(d)) : d.toFixed(1);
  const lvl = d => d === null || d === undefined ? '' : !Number.isFinite(d) ? 'ok' : d < 3 ? 'crit' : d < 7 ? 'warn' : 'ok';
  const pct = d => d === null || d === undefined ? 0 : !Number.isFinite(d) ? 100 : Math.max(3, Math.min(100, Math.round(d / 30 * 100)));
  const bar = (href, label, d, sub) => `<a class="d-bar ${lvl(d)}" href="${href}"><span class="d-row"><span>${label}</span><b>${days(d)}<small> d</small></b></span><span class="d-track"><i style="width:${pct(d)}%"></i></span>${sub ? `<small class="d-sub">${esc(sub)}</small>` : ''}</a>`;
  const net = r.internet; const w = r.weather;
  const when = iso => { const n = Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(+r.today.slice(0, 4), +r.today.slice(5, 7) - 1, +r.today.slice(8, 10))) / 86400000); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} d`; };
  return `<aside class="dock" aria-label="Household status">
  <div class="d-head"><span class="d-k">${esc(r.name || 'This household')}</span><a href="/dashboard" class="d-link">Dashboard →</a></div>
  <div class="d-vitals">
    <a class="d-pill ${net === null || net === undefined ? '' : net.up ? 'ok' : 'crit'}" href="/dashboard"><i></i><span>Internet</span><b>${net === null || net === undefined ? 'not checked' : net.up ? `up · ${net.ms} ms` : 'down'}</b></a>
    ${w && Number.isFinite(w.tempC) ? `<a class="d-pill" href="/dashboard"><i></i><span>Outside</span><b>${u.temp(w.tempC)} ${esc(w.text.toLowerCase())}</b></a>` : ''}
  </div>
  <div class="d-bars">
    ${h.water.items ? bar('/inventory#water', 'Water', h.water.days, `${h.water.exact ? '' : '≈'}${u.litres(h.water.litres)} for ${h.water.heads}`) : `<a class="d-bar" href="/inventory#water"><span class="d-row"><span>Water</span><b>—</b></span><span class="d-track"></span><small class="d-sub">nothing counted yet</small></a>`}
    ${h.food.items ? bar('/inventory#food', 'Food', h.food.days, `${Math.round(h.food.kcal / 1000)}k kcal for ${h.food.heads}`) : `<a class="d-bar" href="/inventory#food"><span class="d-row"><span>Food</span><b>—</b></span><span class="d-track"></span><small class="d-sub">nothing counted yet</small></a>`}
    ${h.fuel && h.fuel.gen && h.fuel.gen.litres > 0 ? bar('/inventory#fuel', 'Generator', h.fuel.gen.days, `${u.litres(h.fuel.gen.litres)} ${h.fuel.gen.fuel}`) : ''}
    <a class="d-bar ${!h.meds.length ? '' : h.medsCritical.length ? 'crit' : h.medsLow.length || h.medsUnknown.length ? 'warn' : 'ok'}" href="/people"><span class="d-row"><span>Medications</span><b>${h.meds.length ? (h.medsCritical.length ? `${h.medsCritical.length} <small>critical</small>` : h.medsLow.length ? `${h.medsLow.length} <small>low</small>` : '✓') : '—'}</b></span><span class="d-track"><i style="width:${!h.meds.length ? 0 : h.medsCritical.length ? 15 : h.medsLow.length ? 50 : 100}%"></i></span><small class="d-sub">${h.meds.length ? `${h.meds.length} across the house` : 'none listed'}</small></a>
  </div>
  <div class="d-list">
    <div class="d-k">Next up</div>
    ${r.upcoming && r.upcoming.length ? `<ol>${r.upcoming.map(i => `<li class="l-${i.layer}${i.critical ? ' crit' : ''}"><i></i><span><b>${esc(i.title)}</b><small>${when(i.date)}${i.time ? ' · ' + esc(i.time) : ''}${i.who ? ' · ' + esc(i.who) : ''}</small></span></li>`).join('')}</ol>` : '<p class="d-empty">Nothing in the next three weeks.</p>'}
    <a href="/calendar" class="d-link">Calendar →</a>
  </div>
  <div class="d-list">
    <div class="d-k">Tasks</div>
    <p class="d-empty">${h.tasks.open ? `${h.tasks.open} open${h.tasks.overdue ? `, <b class="warn-text">${h.tasks.overdue} overdue</b>` : ''}${h.tasks.next ? ` · next: ${esc(h.tasks.next.title)}` : ''}` : 'All done.'}${h.expiring.length ? ` · ${h.expiring.length} item${h.expiring.length > 1 ? 's' : ''} expiring soon` : ''}</p>
    <a href="/tasks" class="d-link">Tasks →</a>
  </div>
</aside>`;
}
const paletteHtml = () => `<div id="pal" class="pal" hidden role="dialog" aria-label="Jump to anything"><div class="pal-box"><input id="pal-q" type="search" placeholder="Jump to a page, or search everything…" autocomplete="off" aria-label="Jump or search"><ol id="pal-list" class="pal-list"></ol><p class="pal-hint"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>↵</kbd> open · <kbd>esc</kbd> close</p></div></div>`;

export function layout(title, body, { active = '', bare = false, path = '', fav = null, kind = '', codeWord = '', rail = null, accent = '' } = {}) {
  if (bare) return layoutBare(title, body, accent);
  const star = fav === null ? '' : `<form method="post" action="/favorites/toggle" class="favform"><input type="hidden" name="url" value="${esc(path)}"><input type="hidden" name="title" value="${esc(title)}"><input type="hidden" name="kind" value="${esc(kind)}"><button class="star ${fav ? 'on' : ''}" title="${fav ? 'Remove from favorites' : 'Add to favorites'}" aria-label="favorite">${fav ? '★' : '☆'}</button></form>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<title>${esc(title)} · Project 52</title>
<link rel="stylesheet" href="/static/style.css?v=${V}">
${accentCss(accent)}
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
<link rel="manifest" href="/static/manifest.json">
<meta name="theme-color" content="#0b0e14">
<meta name="apple-mobile-web-app-capable" content="yes">
</head>
<body class="page-${active || 'other'}">
<div class="shell">
${navHtml(active).replace('<nav class="main">', `<nav class="main"><a class="side-brand" href="/" title="Project 52">${MARK_SVG(30)}</a>`)}
<div class="content">
<header class="top">
  <a class="brand" href="/">${MARK_SVG(24)}<span>Project <b>52</b></span></a>
  <form class="search cmd" action="/search" method="get" role="search">
    <span class="cmd-ic" aria-hidden="true">⌕</span>
    <input type="search" name="q" placeholder="Search or jump anywhere…" autocomplete="off" aria-label="Search" data-pal-focus>
    <kbd class="cmd-k">⌘K</kbd>
    <button type="submit">Go</button>
  </form>
  ${codeWord ? `<a class="code-word" href="/plans#code" title="Family code word. Hearing it means: this is real, start the plan."><span>Code word</span><b>${esc(codeWord)}</b></a>` : ''}
  <button class="theme" title="Light or dark" aria-label="Switch between light and dark" onclick="document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; try{localStorage.theme=document.documentElement.dataset.theme}catch(e){}">◐</button>
</header>
${railHtml(rail)}
<main>
${star}
${body}
</main>
</div>
${dockHtml(rail)}
</div>
${paletteHtml()}
<footer>
  <span>Project 52 · offline · <span id="status">—</span></span>
</footer>
<script src="/static/app.js?v=${V}"></script>${active === 'messages' ? `<script src="/static/messages.js?v=${V}"></script>` : active === 'dashboard' ? `<script src="/static/dashboard.js?v=${V}"></script>` : ''}
</body>
</html>`;
}

export const MARK_SVG = (size = 26, cls = 'mark') => `<svg class="${cls}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><path d="M32 6 L58 32 L32 58 L6 32 Z" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/><path d="M32 6 L32 32 L58 32" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="32" cy="32" r="5" fill="currentColor"/></svg>`;

function layoutBare(title, body, accent = '') {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Project 52</title>
<link rel="stylesheet" href="/static/style.css?v=${V}">
${accentCss(accent)}
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
<link rel="manifest" href="/static/manifest.json">
<meta name="theme-color" content="#0a0d12">
</head>
<body class="page-welcome">
${body}
<script src="/static/app.js?v=${V}"></script>
</body>
</html>`;
}

export function welcomePage(content, stats) {
  return `
<div class="hero-bg" role="img" aria-label="A lone house in a field under a storm sky, torn open to a city skyline at night"></div>
<main class="welcome">
  <header class="w-top">
    <nav><a href="/guide">Guide</a><a href="/dashboard">Dashboard</a><a href="/news">News</a><a href="/library">Library</a><a href="/people">Family</a><a href="/maps">Maps</a><a href="/ask">Ask</a></nav>
  </header>
  <section class="w-hero">
    <div class="w-glass">
    ${MARK_SVG(96, 'w-mark')}
    <h1>Project <span>52</span></h1>
    <p>A survival library for your household.<br>100%&nbsp;offline.</p>
    <div class="w-actions">
      <a class="w-btn primary" href="/guide">Survive <span aria-hidden="true">→</span></a>
      <a class="w-link" href="/reference/first-72-hours">It's an emergency right now →</a>
    </div>
    </div>
  </section>
  <footer class="w-foot">
    <span>${stats.pages} guides</span><span>${stats.documents.toLocaleString()} reference documents</span><span>${stats.llm ? 'local model ready' : 'fully offline'}</span>
  </footer>
</main>`;
}

function statusStrip(h, u) {
  const waterDays = h.water.days === null ? '—' : !Number.isFinite(h.water.days) ? '∞' : h.water.days >= 30 ? '30+' : h.water.days.toFixed(h.water.days < 10 ? 1 : 0);
  const cls = v => v === null ? '' : v < 3 ? 'crit' : v < 7 ? 'warn' : 'ok';
  const medCls = h.medsCritical.length ? 'crit' : (h.medsLow.length || (h.medsUnknown && h.medsUnknown.length)) ? 'warn' : 'ok';
  return `
<section class="status-strip">
  <a href="/inventory#water" class="stat ${Number.isFinite(h.water.days) ? cls(h.water.days) : 'ok'}"><b>${waterDays}</b><span>days of water · ${h.water.exact ? '' : '≈'}${u.litres(h.water.litres)} for ${h.water.heads}${h.water.yield > 0 ? ' + ' + u.litres(h.water.yield) + '/day source' : ''}</span></a>
  ${h.fuel && h.fuel.gen.litres > 0 ? `<a href="/inventory#fuel" class="stat ${cls(h.fuel.gen.days)}"><b>${h.fuel.gen.days === null ? '—' : h.fuel.gen.days >= 30 ? '30+' : h.fuel.gen.days.toFixed(h.fuel.gen.days < 10 ? 1 : 0)}</b><span>days of generator fuel · ${u.litres(h.fuel.gen.litres)} ${esc(h.fuel.gen.fuel)} at ${h.fuel.gen.hours} h/day</span></a>` : ''}
  ${h.medsVital && h.medsVital.length ? `<a href="/people" class="stat ${!Number.isFinite(h.vitalMinDays) ? 'warn' : h.vitalMinDays <= 7 ? 'crit' : h.vitalMinDays <= 21 ? 'warn' : 'ok'}"><b>${Number.isFinite(h.vitalMinDays) ? Math.round(h.vitalMinDays) : '?'}</b><span>days of critical meds · ${h.medsVital.length} critical: ${h.medsVital.slice(0, 3).map(m => esc(m.name)).join(', ')}${h.medsVital.length > 3 ? '…' : ''}${!Number.isFinite(h.vitalMinDays) ? ' · days not entered' : ''}</span></a>` : ''}
  <a href="/inventory#food" class="stat ${h.food ? cls(h.food.days) : ''}"><b>${!h.food || h.food.days === null ? '—' : h.food.days >= 30 ? '30+' : h.food.days.toFixed(h.food.days < 10 ? 1 : 0)}</b><span>days of food · ${h.food ? Math.round(h.food.kcal / 1000) + 'k kcal for ' + h.food.heads : ''}${h.food && (h.food.unknown.length) ? ' · ' + h.food.unknown.length + ' item(s) uncounted' : ''}</span></a>
  <a href="/people" class="stat ${medCls}"><b>${h.medsCritical.length || h.medsLow.length || (h.medsUnknown && h.medsUnknown.length) || (h.meds.length ? '✓' : '—')}</b><span>${h.medsCritical.length ? 'medication(s) under a week' : h.medsLow.length ? 'medication(s) under 3 weeks' : (h.medsUnknown && h.medsUnknown.length) ? 'medication(s) · amount on hand not entered' : h.meds.length ? `medication(s) stocked for 3+ weeks` : 'no medications listed'}</span></a>
  <a href="/inventory" class="stat ${h.expiring.length ? 'warn' : 'ok'}"><b>${h.expiring.length || '✓'}</b><span>${h.expiring.length ? 'item(s) expiring in 30 days' : 'nothing expiring soon'}</span></a>
  ${h.tasks ? `<a href="/tasks" class="stat ${h.tasks.overdue ? 'crit' : h.tasks.open ? 'warn' : 'ok'}"><b>${h.tasks.open || '✓'}</b><span>${h.tasks.overdue ? h.tasks.overdue + ' overdue · ' : ''}${h.tasks.open ? 'open task(s)' + (h.tasks.next ? ' · next: ' + esc(h.tasks.next.title.slice(0, 40)) : '') : 'no open tasks'}</span></a>` : ''}
  <a href="/recipes/pantry" class="stat"><b>${h.pantry}</b><span>pantry items ticked</span></a>
</section>`;
}

export function homePage(content, stats) {
  const h = stats.house, u = stats.u;
  const days = d => d === null || d === undefined ? '—' : !Number.isFinite(d) ? '∞' : d >= 99 ? '99+' : d >= 10 ? String(Math.round(d)) : d.toFixed(1);
  const lvl = d => d === null || d === undefined ? 'none' : !Number.isFinite(d) ? 'ok' : d < 3 ? 'crit' : d < 7 ? 'warn' : 'ok';
  const pct = d => d === null || d === undefined ? 0 : !Number.isFinite(d) ? 100 : Math.max(4, Math.min(100, Math.round(d / 30 * 100)));
  const gauge = ({ href, label, value, unit, sub, level, p }) => `<a class="b-tile b-gauge ${level}" href="${href}"><span class="ring" style="--p:${p}"><b>${value}</b></span><span class="g-txt"><span class="g-l">${label}</span><span class="g-v">${unit}</span><small>${esc(sub)}</small></span></a>`;
  const gauges = h ? [
    gauge({ href: '/inventory#water', label: 'Water', value: days(h.water.days), unit: 'days', sub: h.water.items ? `${h.water.exact ? '' : '≈'}${u.litres(h.water.litres)} for ${h.water.heads}` : 'nothing counted yet', level: lvl(h.water.items ? h.water.days : null), p: pct(h.water.items ? h.water.days : null) }),
    gauge({ href: '/inventory#food', label: 'Food', value: days(h.food.items ? h.food.days : null), unit: 'days', sub: h.food.items ? `${Math.round(h.food.kcal / 1000)}k kcal for ${h.food.heads}` : 'nothing counted yet', level: lvl(h.food.items ? h.food.days : null), p: pct(h.food.items ? h.food.days : null) }),
    gauge({ href: '/people', label: 'Medications', value: h.meds.length ? (h.medsCritical.length ? h.medsCritical.length : h.medsLow.length ? h.medsLow.length : '✓') : '—', unit: h.meds.length ? (h.medsCritical.length ? 'under a week' : h.medsLow.length ? 'running low' : 'stocked') : 'none listed', sub: h.meds.length ? `${h.meds.length} across the house` : 'add them on each profile', level: !h.meds.length ? 'none' : h.medsCritical.length ? 'crit' : h.medsLow.length || h.medsUnknown.length ? 'warn' : 'ok', p: !h.meds.length ? 0 : h.medsCritical.length ? 15 : h.medsLow.length ? 50 : 100 }),
    gauge({ href: '/tasks', label: 'Tasks', value: h.tasks.open || '✓', unit: h.tasks.open ? (h.tasks.overdue ? `open, ${h.tasks.overdue} overdue` : 'open') : 'all done', sub: h.tasks.next ? `next: ${h.tasks.next.title}` : 'nothing waiting', level: h.tasks.overdue ? 'warn' : 'ok', p: h.tasks.open ? Math.max(10, 100 - h.tasks.open * 10) : 100 }),
  ].join('') : '';
  const secs = Object.entries(content.SECTIONS).map(([key, s]) => { const pages = content.bySection(key); return `<a class="b-tile b-sec" href="/${key}"><span class="b-ic">${icon(key)}</span><span class="b-sec-t"><strong>${esc(s.title)}</strong><small>${pages.length} article${pages.length === 1 ? '' : 's'}</small></span><p>${esc(s.blurb)}</p><span class="b-eg">${pages.slice(0, 2).map(p => esc(p.title)).join(' · ')}</span></a>`; }).join('');
  const tools = [
    ['/people', 'people', 'Family', 'Profiles, medications, allergies'],
    ['/inventory', 'inventory', 'Inventory', 'Stock levels and expiry'],
    ['/calendar', 'calendar', 'Calendar', 'Events and run-out dates'],
    ['/plans', 'maps', 'Family plans', 'Meet, go, call, bring'],
    ['/contacts', 'contacts', 'Contacts', 'Neighbours, doctors, radio'],
    ['/recipes', 'recipes', 'Recipes', 'Pantry and no-cook meals'],
    ['/notes', 'notes', 'Notes', 'This house, written down'],
    ['/log', 'log', 'Log', 'A running diary'],
  ].map(([href, i, t, d]) => `<a class="b-tool" href="${href}"><span class="b-ic">${icon(i)}</span><span><strong>${t}</strong><small>${d}</small></span></a>`).join('');
  const more = [
    ['/library', 'library', 'Library', `${stats.archives} archives · ${stats.documents.toLocaleString()} documents`],
    ['/maps', 'maps', 'Maps', 'Street maps for your area, offline'],
    ['/news', 'news', 'News', 'Headlines saved until the internet goes'],
    ['/weather', 'clock', 'Weather', 'What each month brings here'],
    ['/radio', 'communication', 'Radio', 'Stations, repeaters, nets'],
    ['/files', 'files', 'Files', 'Manuals, PDFs, video'],
    ['/favorites', 'star', 'Favorites', 'Pages the household starred'],
    ['/export', 'export', 'Export', 'Copy to a flash drive'],
  ].map(([href, i, t, d]) => `<a class="b-tool" href="${href}"><span class="b-ic">${i === 'star' ? '★' : icon(i)}</span><span><strong>${t}</strong><small>${d}</small></span></a>`).join('');
  return `
<section class="bento">
  <div class="b-tile b-search">
    <p class="eyebrow">Field guide · ${stats.pages} articles · ${stats.documents.toLocaleString()} library documents</p>
    <h1>What do you need to know?</h1>
    <form class="search big" action="/search" method="get" role="search"><input type="search" name="q" placeholder="Purify water, stop bleeding, run a generator, make bread…" autofocus autocomplete="off"><button type="submit">Search</button></form>
    <p class="g-hint">Guide, library, notes, recipes, contacts and family at once. <kbd>/</kbd> jumps here, <kbd>⌘K</kbd> jumps anywhere. New here? <a href="/reference/start-here">Start here →</a></p>
  </div>
  <a class="b-tile b-now" href="/reference/first-72-hours">
    <span class="eyebrow">If it's happening now</span>
    <strong>First 72 hours →</strong>
    <span>Safety, water, power, settling in. In order.</span>
  </a>
  <a class="b-tile b-ask" href="/ask">
    <span class="b-ic">${icon('ask')}</span>
    <strong>Ask the box</strong>
    <span>“How do I purify cloudy river water?” · “Which of our medications are running low?”</span>
    <small>${stats.llm ? 'Local model ready · works with no internet' : 'Local model not running'}</small>
  </a>
  ${gauges}
</section>
<p class="eyebrow">Guide</p>
<section class="bento secs">${secs}</section>
<p class="eyebrow">This household</p>
<section class="tools">${tools}</section>
<p class="eyebrow">Also on the box</p>
<section class="tools">${more}</section>`;
}



export function sectionPage(section, content) {
  const s = content.SECTIONS[section];
  const list = content.bySection(section).map(p => `
    <li><a href="/${section}/${p.slug}"><strong>${esc(p.title)}</strong>${p.description ? `<span>${esc(p.description)}</span>` : ''}</a></li>`).join('');
  return `
<nav class="crumbs"><a href="/guide">Guide</a> › ${esc(s.title)}</nav>
<h1 class="with-icon"><span class="h-icon">${icon(section)}</span>${esc(s.title)}</h1>
<p class="lede">${esc(s.blurb)}</p>
${list ? `<ul class="articles">${list}</ul>` : `<p class="empty">No articles yet. Drop markdown files into <code>content/${section}/</code>.</p>`}`;
}

export function articlePage(page, content) {
  const s = content.SECTIONS[page.section];
  const toc = page.toc.length > 2
    ? `<aside class="toc"><strong>On this page</strong><ul>${page.toc.map(t => `<li class="l${t.level}"><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}</ul></aside>`
    : '';
  const siblings = content.bySection(page.section);
  const i = siblings.indexOf(page);
  const prev = siblings[i - 1], next = siblings[i + 1];
  return `
<nav class="crumbs"><a href="/guide">Guide</a> › <a href="/${page.section}">${esc(s.title)}</a> › ${esc(page.title)}</nav>
<div class="article-wrap">
  ${toc}
  <article class="prose">${page.html}</article>
</div>
<nav class="pager">
  ${prev ? `<a href="/${prev.section}/${prev.slug}">‹ ${esc(prev.title)}</a>` : '<span></span>'}
  ${next ? `<a href="/${next.section}/${next.slug}">${esc(next.title)} ›</a>` : '<span></span>'}
</nav>`;
}

export function searchPage(q, r, libJob, { assist = false, llm = false } = {}) {
  const row = x => `<li class="hit ${x.source}"><a href="${x.url}"><em>${esc(x.kind || x.label)}</em><strong>${esc(x.title)}</strong><span>${x.snippet}</span></a></li>`;
  const total = r.results.length + (r.top ? 1 : 0);
  const indexing = libJob && libJob.running ? `<p class="small">Still indexing <b>${esc(libJob.archive)}</b> (${libJob.done.toLocaleString()} / ${libJob.total.toLocaleString()}) — library results will fill in as it finishes.</p>` : '';
  return `
<h1>Search</h1>
<form class="search big" action="/search" method="get"><input type="search" name="q" value="${esc(q)}" autofocus placeholder="e.g. bleeding, purify water, generator, chili"><button>Search</button></form>
${indexing}
${q ? `<section class="assist ${assist ? 'open' : ''}" id="assist">
  ${assist ? `<p class="eyebrow">Assistant${llm ? '' : ' · model not running'}</p><div id="chat"></div>` : `<button type="button" class="ghost small" id="assist-btn">✦ Ask the assistant about “${esc(q.slice(0, 60))}”</button><div id="chat" hidden></div>`}
</section>` : ''}
${q ? (total ? `
  ${r.top ? `<a class="top-hit" href="${r.top.url}"><span class="eyebrow">Top result · ${esc(r.top.kind || r.top.label)}</span><strong>${esc(r.top.title)}</strong><span>${r.top.snippet}</span></a>` : ''}
  <p class="eyebrow">${r.results.length} more result${r.results.length === 1 ? '' : 's'}${Object.keys(r.counts).length ? ' · ' + Object.entries(r.counts).map(([k, n]) => `${n} ${k}`).join(', ') : ''}</p>
  <ul class="articles results">${r.results.map(row).join('')}</ul>`
  : `<p class="empty">Nothing matched “${esc(q)}” in the index.${assist ? '' : ' Use the assistant button above to ask instead.'}</p>`) : ''}
${q ? `<script src="/static/chat.js?v=${V}"></script>
<script>
(function(){ const q = ${JSON.stringify(q)}; const el = document.getElementById('chat'); if (!el) return;
  const start = (initial) => { el.hidden = false; P52Chat(el, { disabled: ${llm ? 'false' : 'true'}, initial, placeholder: 'Keep going: follow up, add to inventory, ask about anyone…' }); };
  const b = document.getElementById('assist-btn');
  if (b) b.addEventListener('click', () => { b.remove(); document.getElementById('assist').classList.add('open'); start(q); }); else start(q);
})();
</script>` : ''}`;
}

export function filesPage(rel, items, humanSize) {
  const crumbs = rel ? rel.split('/').filter(Boolean) : [];
  const trail = ['<a href="/files">Files</a>', ...crumbs.map((c, i) => `<a href="/files/${crumbs.slice(0, i + 1).join('/')}">${esc(c)}</a>`)].join(' › ');
  const base = '/files' + (rel ? '/' + rel.replace(/\/$/, '') : '');
  const rows = items.map(f => `
    <tr><td><a href="${base}/${encodeURIComponent(f.name)}">${f.dir ? '📁' : '📄'} ${esc(f.name)}</a></td>
        <td>${f.dir ? '' : humanSize(f.size)}</td><td>${f.mtime.toISOString().slice(0, 10)}</td></tr>`).join('');
  return `
<nav class="crumbs">${trail}</nav>
<h1>Files</h1>
<p class="lede">PDFs, maps, manuals, offline Wikipedia dumps, videos — anything dropped into the <code>files/</code> folder shows up here.</p>
${rows ? `<table class="files"><thead><tr><th>Name</th><th>Size</th><th>Modified</th></tr></thead><tbody>${rows}</tbody></table>`
       : '<p class="empty">Empty. Copy files into <code>files/</code> on the box.</p>'}`;
}

export function inventoryPage(items, expiring, { water, food, fuel, u, itemLitres, kcalPerUnit, VOLUME_UNITS }) {
  const cats = ['water', 'food', 'medical', 'fuel', 'tools', 'hygiene', 'other'];
  const vol = i => { const r = itemLitres(i); if (!r.litres && r.unknown) return '<small class="warn-text">size unknown</small>'; return `<small>${r.exact ? '=' : '≈'} ${u.litres(r.litres)}${r.exact ? '' : ' (guess)'}</small>`; };
  const sizeForm = i => `<form method="post" action="/inventory/${i.id}/size" class="inline size"><input name="each" value="${i.each || ''}" size="5" inputmode="decimal" placeholder="size"><select name="each_unit">${VOLUME_UNITS.map(x => `<option ${i.each_unit === x ? 'selected' : ''}>${x}</option>`).join('')}</select><button class="ghost small">each</button></form>`;
  const groups = cats.map(c => {
    const rows = items.filter(i => i.category === c);
    if (!rows.length) return '';
    const liquid = c === 'water' || c === 'fuel';
    return `<h2 id="${c}">${c === 'medical' ? 'Medicine cabinet <span class="small">shared household medicines and first aid; prescriptions live on each person\'s profile</span>' : esc(c[0].toUpperCase() + c.slice(1))}</h2>
    ${c === 'food' ? `<p class="small water-sum">${food.kcal > 0 ? `<b>${Math.round(food.kcal).toLocaleString()} kcal</b> on hand · ${food.heads} people at ${food.kcalPerPerson} kcal each per day · <b>${food.days === null ? '—' : food.days.toFixed(1)} days</b>` : 'No food logged yet.'}${food.unknown.length ? ` · <span class="warn-text">no calorie estimate for: ${food.unknown.map(i => esc(i.name)).join(', ')} (set kcal each)</span>` : ''}${food.estimated.length ? ' · the rest are estimates; set kcal each on the label to be exact' : ''}</p>` : ''}
    ${c === 'fuel' && fuel ? `<p class="small water-sum">${Object.keys(fuel.by).length ? Object.entries(fuel.by).map(([k, v]) => `<b>${['wood', 'charcoal', 'other'].includes(k) ? v : u.litres(v)}</b> ${esc(k)}`).join(' · ') : 'No fuel logged yet.'}${fuel.gen.litres > 0 ? ` · generator (${esc(fuel.gen.fuel)}, ${fuel.gen.lph} L/h, ${fuel.gen.hours} h/day): <b>${fuel.gen.hoursTotal.toFixed(0)} hours ≈ ${fuel.gen.days.toFixed(1)} days</b>` : ''}${fuel.unknown.length ? ` · <span class="warn-text">set a container size for: ${fuel.unknown.map(i => esc(i.name)).join(', ')}</span>` : ''} · <a href="/settings">generator settings</a></p>` : ''}
    ${c === 'water' ? `<p class="small water-sum">${water.litres > 0 ? `<b>${u.litres(water.litres)}</b> on hand${water.exact ? '' : ' (part guessed)'} · ${water.heads} people at ${u.imp ? (water.lpd / 3.785).toFixed(2) + ' gal' : water.lpd + ' L'} each per day · <b>${water.storedDays === null ? '—' : water.storedDays.toFixed(1)} days</b>${water.yield > 0 ? ` · plus a source giving ${u.litres(water.yield)}/day → <b>${Number.isFinite(water.days) ? water.days.toFixed(1) + ' days' : 'covers daily needs'}</b>` : ''}` : 'No water logged yet.'}${(water.estimated.length || water.unknown.length) ? ` · <span class="warn-text">set a container size for: ${[...water.estimated, ...water.unknown].map(i => esc(i.name)).join(', ')}</span>` : ''}</p>` : ''}
    <table class="inv"><thead><tr><th>Item</th><th>Qty</th>${liquid ? '<th>Each</th><th>Total</th>' : ''}${c === 'food' ? '<th>kcal each</th>' : ''}<th>Location</th><th>Expires</th><th></th></tr></thead><tbody>
    ${rows.map(i => `<tr>
      <td><strong>${esc(i.name)}</strong>${i.notes ? `<small>${esc(i.notes)}</small>` : ''}</td>
      <td class="qty">
        <form method="post" action="/inventory/${i.id}/qty" class="inline stepper" data-kind="qty">
          <button name="delta" value="-1" aria-label="minus">−</button>
          <input name="qty" value="${i.qty}" size="4" inputmode="decimal"> ${esc(i.unit)}
          <button name="delta" value="1" aria-label="plus">+</button>
        </form></td>
      ${liquid ? `<td>${sizeForm(i)}</td><td>${vol(i)}</td>` : ''}
      ${c === 'food' ? `<td>${(() => { const k = kcalPerUnit(i); return `<form method="post" action="/inventory/${i.id}/kcal" class="inline size"><input name="kcal" value="${i.kcal > 0 ? i.kcal : ''}" size="5" inputmode="numeric" placeholder="${k.unknown ? '?' : Math.round(k.kcal)}"><button class="ghost small">set</button></form><small>${k.unknown ? '<span class="warn-text">unknown</span>' : (i.kcal > 0 ? 'set' : '≈ estimate')}</small>`; })()}</td>` : ''}
      <td>${esc(i.location)}</td>
      <td class="${i.expires && i.expires < new Date().toISOString().slice(0,10) ? 'expired' : ''}">${i.expires ? esc(i.expires) : ''}</td>
      <td><form method="post" action="/inventory/${i.id}/delete" class="inline" onsubmit="return confirm('Remove ${esc(i.name)}?')"><button class="danger">✕</button></form></td>
    </tr>`).join('')}</tbody></table>
    ${rows.length > 1 ? `<form method="post" action="/inventory/merge" class="inline merge small">Merge <select name="from">${rows.map(i => `<option value="${i.id}">${esc(i.name)} (${i.qty}${i.unit ? ' ' + esc(i.unit) : ''})</option>`).join('')}</select> into <select name="into">${rows.map((i, k) => `<option value="${i.id}" ${k === 1 ? 'selected' : ''}>${esc(i.name)} (${i.qty}${i.unit ? ' ' + esc(i.unit) : ''})</option>`).join('')}</select> <button class="ghost small" onclick="return confirm('Add the first item\'s quantity to the second and delete the first?')">merge</button></form>` : ''}`;
  }).join('');
  return `
<h1>Inventory</h1>
<p class="lede">What's on hand. Tap − / + to adjust counts. For water, give each item a container size (24 bottles × 16.9 fl oz, 2 jugs × 5 gal) and the days-of-water figure on the home page is exact. Food is counted in calories (estimated from the name and unit, or set per item) against the daily allowance per person in <a href="/settings">Settings</a>.</p>
${expiring.length ? `<div class="callout warn"><strong>Expiring within 60 days:</strong> ${expiring.map(e => esc(e.name) + ' (' + esc(e.expires) + ')').join(', ')}</div>` : ''}
<details class="add" ${items.length ? '' : 'open'}><summary>+ Add item</summary>
<form method="post" action="/inventory" class="form">
  <label>Category <select name="category" id="inv-cat">${cats.map(c => `<option>${c}</option>`).join('')}</select></label>
  <label>Name <input name="name" required placeholder="Bottled water"></label>
  <label>How many <input name="qty" inputmode="decimal" value="1"></label>
  <label>Counted as <input name="unit" placeholder="bottles, cans, boxes"></label>
  <label class="liquid-only">Size of each <input name="each" inputmode="decimal" placeholder="16.9"></label>
  <label class="liquid-only">Size unit <select name="each_unit">${VOLUME_UNITS.map(x => `<option>${x}</option>`).join('')}</select></label>
  <label>Location <input name="location" placeholder="Basement shelf B"></label>
  <label>Expires <input name="expires" type="date"></label>
  <label class="wide">Notes <input name="notes"></label>
  <button type="submit">Add</button>
</form></details>
${groups || '<p class="empty">Nothing tracked yet.</p>'}
<script>
(function(){ const c = document.getElementById('inv-cat'); if (!c) return; const show = () => document.querySelectorAll('.liquid-only').forEach(el => el.style.display = (c.value === 'water' || c.value === 'fuel') ? '' : 'none'); c.addEventListener('change', show); show(); })();
</script>`;
}

export function notesPage(list) {
  return `
<h1>Notes</h1>
<p class="lede">Household-specific knowledge: where the shutoff valves are, neighbours' skills, medication schedules, plans.</p>
<details class="add" open><summary>+ New note</summary>
<form method="post" action="/notes" class="form">
  <label class="wide">Title <input name="title" required></label>
  <label class="wide">Body (markdown ok) <textarea name="body" rows="6"></textarea></label>
  <button type="submit">Save</button>
</form></details>
<ul class="articles">${list.map(n => `<li><a href="/notes/${n.id}"><strong>${esc(n.title)}</strong><span>${esc(n.body.slice(0, 140))}</span><em>${n.updated}</em></a></li>`).join('') || '<li class="empty">No notes yet.</li>'}</ul>`;
}

export function notePage(n, html) {
  return `
<nav class="crumbs"><a href="/notes">Notes</a> › ${esc(n.title)}</nav>
<article class="prose"><h1>${esc(n.title)}</h1>${html}</article>
<details class="add"><summary>Edit</summary>
<form method="post" action="/notes/${n.id}" class="form">
  <label class="wide">Title <input name="title" value="${esc(n.title)}" required></label>
  <label class="wide">Body <textarea name="body" rows="10">${esc(n.body)}</textarea></label>
  <button type="submit">Save</button>
</form>
<form method="post" action="/notes/${n.id}/delete" onsubmit="return confirm('Delete this note?')"><button class="danger">Delete note</button></form>
</details>`;
}

export function printPage({ people, pets = [], contacts, radio, tasks, house, inventory, articles, settings: s, u, medName }) {
  const today = new Date().toISOString().slice(0, 10);
  const cat = c => inventory.filter(i => i.category === c);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Project 52 · print pack</title>
<style>
  body { font: 11pt/1.4 Georgia, 'Times New Roman', serif; color: #000; margin: 1.2cm; } h1 { font-size: 20pt; margin: 0 0 .2cm; } h2 { font-size: 14pt; border-bottom: 2px solid #000; margin: .8cm 0 .2cm; page-break-after: avoid; } h3 { font-size: 12pt; margin: .5cm 0 .1cm; }
  table { border-collapse: collapse; width: 100%; margin: .2cm 0; font-size: 10pt; } th, td { border: 1px solid #999; padding: 3px 6px; text-align: left; vertical-align: top; } th { background: #eee; }
  .person { page-break-inside: avoid; margin-bottom: .4cm; } .crit { font-weight: bold; } .small { font-size: 9pt; color: #333; } .article { page-break-before: always; } .article h1 { font-size: 16pt; }
  .article table, .article pre { font-size: 9.5pt; } blockquote { border-left: 3px solid #000; margin: .3cm 0; padding: .1cm .4cm; } .toc li { margin: .1cm 0; } @media print { a { color: #000; text-decoration: none; } .noprint { display: none; } }
</style></head><body>
<p class="noprint small">Print this page (File → Print, or Save as PDF). It is laid out for paper: <a href="/">back to the box</a>.</p>
<h1>Project 52 · household print pack</h1>
<p class="small">${esc(s.household_name || '')}${s.location_name ? ' · ' + esc(s.location_name) : ''} · printed ${today}. Keep with the paper maps and the radio card.</p>
<h2>Status today</h2>
<table><tr><th>Water</th><td>${u.litres(house.water.litres)} for ${house.water.heads} people ≈ ${house.water.storedDays === null ? '—' : house.water.storedDays.toFixed(1)} days${house.water.yield > 0 ? ' + source ' + u.litres(house.water.yield) + '/day' : ''}</td></tr>
<tr><th>Food</th><td>${Math.round(house.food.kcal).toLocaleString()} kcal ≈ ${house.food.days === null ? '—' : house.food.days.toFixed(1)} days at ${house.food.kcalPerPerson} kcal/person</td></tr>
<tr><th>Fuel</th><td>${Object.entries(house.fuel.by).map(([k, v]) => `${k} ${['wood', 'charcoal', 'other'].includes(k) ? v : u.litres(v)}`).join(', ') || 'none logged'}${house.fuel.gen.litres > 0 ? ` · generator ≈ ${house.fuel.gen.days.toFixed(1)} days at ${house.fuel.gen.hours} h/day` : ''}</td></tr>
<tr><th>Medications</th><td>${house.medsVital.length ? 'critical: ' + house.medsVital.map(m => `${m.person} ${m.name} (${m.days === null ? '?' : Math.round(m.days)} d)`).join('; ') : 'no critical medications flagged'}</td></tr></table>
<h2>Family</h2>
${people.map(p => `<div class="person"><h3>${esc(p.name)}${p.dob ? ` <span class="small">born ${esc(p.dob)}</span>` : ''}${p.blood_type ? ` <span class="small">blood ${esc(p.blood_type)}</span>` : ''}${p.weight ? ` <span class="small">${esc(p.weight)}</span>` : ''}</h3>
<table><tr><th style="width:22%">Allergies</th><td class="crit">${esc(p.allergies) || 'none listed'}</td></tr><tr><th>Conditions</th><td>${esc(p.conditions) || '—'}</td></tr>
<tr><th>Medications</th><td>${p.meds.length ? p.meds.map(m => `${m.critical ? '<b>CRITICAL</b> ' : ''}${esc(m.name)}${m.days !== null ? ` — ${Math.round(m.days)} days left` : ''}`).join('<br>') : '—'}</td></tr>
${p.doctor ? `<tr><th>Doctor</th><td>${esc(p.doctor)}</td></tr>` : ''}${p.skills ? `<tr><th>Skills</th><td>${esc(p.skills)}</td></tr>` : ''}${p.notes ? `<tr><th>Notes</th><td>${esc(p.notes)}</td></tr>` : ''}</table></div>`).join('') || '<p>No profiles.</p>'}
${pets.length ? `<h2>Pets</h2>${pets.map(p => `<div class="person"><h3>${esc(p.name)} <span class="small">${esc([p.species, p.breed, p.sex, p.weight].filter(Boolean).join(' · '))}</span></h3>
<table>${p.markings || p.microchip ? `<tr><th style="width:22%">Looks like</th><td>${esc(p.markings)}${p.microchip ? ` · chip ${esc(p.microchip)}` : ''}</td></tr>` : ''}<tr><th style="width:22%">Allergies</th><td class="crit">${esc(p.allergies) || 'none listed'}</td></tr>${p.conditions ? `<tr><th>Conditions</th><td>${esc(p.conditions)}</td></tr>` : ''}
<tr><th>Medications</th><td>${medicationLines(p.medications).map(esc).join('<br>') || '—'}</td></tr>${p.vet ? `<tr><th>Vet</th><td>${esc(p.vet)}</td></tr>` : ''}${p.feeding ? `<tr><th>Feeding</th><td>${esc(p.feeding)}</td></tr>` : ''}${p.notes ? `<tr><th>Notes</th><td>${esc(p.notes)}</td></tr>` : ''}</table></div>`).join('')}` : ''}
<h2>Contacts</h2>
${contacts.length ? `<table><tr><th>Name</th><th>Role · skills</th><th>Phone</th><th>Radio</th><th>Address</th></tr>${contacts.map(c => `<tr><td>${esc(c.name)}</td><td>${esc([c.role, c.skills].filter(Boolean).join(' · '))}</td><td>${esc(c.phone)}</td><td>${esc(c.radio)}</td><td>${esc(c.address)}</td></tr>`).join('')}</table>` : '<p>No contacts.</p>'}
<h2>Radio</h2>
${radio.length ? `<table><tr><th>Kind</th><th>Name</th><th>Frequency</th><th>Mode</th><th>Tone / offset</th><th>Schedule</th></tr>${radio.map(r => `<tr><td>${esc(r.kind)}</td><td>${esc(r.name)}${r.callsign ? ' ' + esc(r.callsign) : ''}</td><td>${esc(r.freq)}</td><td>${esc(r.mode)}</td><td>${esc([r.tone, r.offset].filter(Boolean).join(' / '))}</td><td>${esc(r.schedule)}</td></tr>`).join('')}</table>` : '<p>No radio entries.</p>'}
<h2>Open tasks</h2>
${tasks.length ? `<ul>${tasks.map(t => `<li>☐ ${esc(t.title)}${t.owner ? ' — ' + esc(t.owner) : ''}${t.due ? ' (due ' + esc(t.due) + ')' : ''}</li>`).join('')}</ul>` : '<p>None.</p>'}
<h2>Inventory</h2>
${['water', 'food', 'medical', 'fuel', 'tools', 'hygiene', 'other'].map(c => cat(c).length ? `<h3>${c[0].toUpperCase() + c.slice(1)}</h3><table>${cat(c).map(i => `<tr><td>${esc(i.name)}</td><td>${i.qty}${i.unit ? ' ' + esc(i.unit) : ''}${i.each ? ` × ${i.each} ${esc(i.each_unit)}` : ''}</td><td>${esc(i.location)}</td><td>${i.expires ? 'exp ' + esc(i.expires) : ''}</td></tr>`).join('')}</table>` : '').join('')}
<h2>Guide articles in this pack</h2>
<ol class="toc">${articles.map(a => `<li>${esc(a.title)}</li>`).join('')}</ol>
${articles.map(a => `<section class="article"><h1>${esc(a.title)}</h1>${a.html}</section>`).join('')}
</body></html>`;
}

export function tasksPage(list, names = []) {
  const today = new Date().toISOString().slice(0, 10);
  const open = list.filter(t => !t.done), done = list.filter(t => t.done);
  const row = t => `<li class="task ${t.done ? 'done' : ''} ${!t.done && t.due && t.due < today ? 'overdue' : ''}">
    <form method="post" action="/tasks/${t.id}/done" class="inline toggle"><label class="chk"><input type="checkbox" name="done" value="1" ${t.done ? 'checked' : ''}></label></form>
    <div><strong>${esc(t.title)}</strong>${t.notes ? `<small>${esc(t.notes)}</small>` : ''}</div>
    <span class="small">${t.owner ? esc(t.owner) : '<em>anyone</em>'}${t.due ? ` · due ${esc(t.due)}${!t.done && t.due < today ? ' · <b class="warn-text">overdue</b>' : ''}` : ''}</span>
    <form method="post" action="/tasks/${t.id}/delete" class="inline" onsubmit="return confirm('Delete this task?')"><button class="danger">✕</button></form></li>`;
  return `
<h1>Tasks</h1>
<p class="lede">Who does what, by when. Fill the bathtubs, rotate the fuel, check on the neighbour. Tick it when it's done; the assistant can add and tick them too ("remind Sam to fill the bathtubs by Friday", "done: fill the bathtubs").</p>
<details class="add" ${list.length ? '' : 'open'}><summary>+ Add task</summary>
<form method="post" action="/tasks" class="form">
  <label class="wide">Task <input name="title" required placeholder="Fill every bathtub and pot with water"></label>
  <label>Who <input name="owner" list="owners" placeholder="anyone"><datalist id="owners">${names.map(n => `<option>${esc(n)}</option>`).join('')}</datalist></label>
  <label>Due <input name="due" type="date"></label>
  <label class="wide">Notes <input name="notes"></label>
  <button type="submit">Add</button>
</form></details>
<ul class="tasks">${open.map(row).join('') || '<li class="empty">Nothing open.</li>'}</ul>
${done.length ? `<details><summary>${done.length} done</summary><ul class="tasks">${done.map(row).join('')}</ul></details>` : ''}`;
}

export function logPage(entries) {
  return `
<h1>Log</h1>
<p class="lede">A running diary. Short entries: what changed, what was used, who's unwell, what the radio said.</p>
<form method="post" action="/log" class="form row">
  <input name="entry" required placeholder="Day 3 — rationing down to 3L/person. Radio says power back Thursday." autofocus>
  <button type="submit">Log it</button>
</form>
<ul class="log">${entries.map(e => `<li><time>${esc(e.at)}</time>${esc(e.entry)} <form method="post" action="/log/${e.id}/delete" class="inline" onsubmit="return confirm('Delete this entry?')"><button class="danger" title="Delete">✕</button></form></li>`).join('') || '<li class="empty">No entries yet.</li>'}</ul>`;
}

export function notFoundPage(p) {
  return `<h1>Not found</h1><p>Nothing lives at <code>${esc(p)}</code>. <a href="/">Back to the guide.</a></p>`;
}

export function contactsPage(list) {
  return `
<h1>Contacts</h1>
<p class="lede">People and agencies to reach when phones are flaky: neighbours and their skills, doctors, vets, county emergency management, radio nets.</p>
<details class="add"><summary>+ Add contact</summary>
<form method="post" action="/contacts" class="form">
  <label>Name <input name="name" required></label>
  <label>Role <input name="role" placeholder="Neighbour, county EMA, vet"></label>
  <label>Skills <input name="skills" placeholder="RN, welding, has a generator"></label>
  <label>Phone <input name="phone" inputmode="tel"></label>
  <label>Radio <input name="radio" placeholder="GMRS ch 17 / KD8XXX / 146.520"></label>
  <label class="wide">Address <input name="address"></label>
  <label class="wide">Notes <textarea name="notes" rows="2"></textarea></label>
  <button type="submit">Add</button>
</form></details>
${list.length ? `<table class="inv contacts"><thead><tr><th>Name</th><th>Role</th><th>Skills</th><th>Phone</th><th>Radio</th><th>Address</th></tr></thead><tbody>
${list.map(c => `<tr><td><a href="/contacts/${c.id}"><strong>${esc(c.name)}</strong></a>${c.notes ? `<small>${esc(c.notes)}</small>` : ''}</td>
  <td>${esc(c.role)}</td><td>${esc(c.skills || '')}</td><td>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : ''}</td><td>${esc(c.radio)}</td><td>${esc(c.address)}</td></tr>`).join('')}
</tbody></table>` : '<p class="empty">No contacts yet.</p>'}`;
}

export function contactPage(c) {
  return `
<nav class="crumbs"><a href="/contacts">Contacts</a> › ${esc(c.name)}</nav>
<h1>${esc(c.name)}</h1>
<form method="post" action="/contacts/${c.id}" class="form">
  <label>Name <input name="name" value="${esc(c.name)}" required></label>
  <label>Role <input name="role" value="${esc(c.role)}"></label>
  <label>Skills <input name="skills" value="${esc(c.skills || '')}"></label>
  <label>Phone <input name="phone" value="${esc(c.phone)}"></label>
  <label>Radio <input name="radio" value="${esc(c.radio)}"></label>
  <label class="wide">Address <input name="address" value="${esc(c.address)}"></label>
  <label class="wide">Notes <textarea name="notes" rows="3">${esc(c.notes)}</textarea></label>
  <button type="submit">Save</button>
</form>
<form method="post" action="/contacts/${c.id}/delete" onsubmit="return confirm('Delete ${esc(c.name)}?')"><button class="danger">Delete contact</button></form>`;
}

export function recipesPage(list, { starterLoaded, filter }) {
  const fuels = ['none', 'low', 'medium', 'high'];
  const shown = filter ? list.filter(r => r.fuel === filter) : list;
  return `
<h1 class="with-icon"><span class="h-icon">${icon('recipes')}</span>Recipes</h1>
<p class="lede">Food you can actually make from the pantry with little or no fuel: no-cook, one-pot, camp-stove, and ways to keep food from spoiling.</p>
<a class="top-hit" href="/recipes/pantry"><span class="eyebrow">Start here</span><strong>What can I make with what I have?</strong><span>Tick what's in the cupboard and get the recipes that work right now, plus the ones that are one ingredient away.</span></a>
<div class="chips">
  <a class="chip ${!filter ? 'on' : ''}" href="/recipes">All (${list.length})</a>
  ${fuels.map(f => `<a class="chip ${filter === f ? 'on' : ''}" href="/recipes?fuel=${f}">${FUEL[f]} (${list.filter(r => r.fuel === f).length})</a>`).join('')}
</div>
${!starterLoaded ? `<form method="post" action="/recipes/load-starter" class="inline"><button>Load the ${80} starter recipes</button></form>` : ''}
<details class="add"><summary>+ Add your own recipe</summary>
<form method="post" action="/recipes" class="form">
  <label class="wide">Title <input name="title" required></label>
  <label class="wide">Tags <input name="tags" placeholder="no-cook, 4 servings, 15 min"></label>
  <label>Serves <input name="serves" inputmode="numeric"></label>
  <label>Minutes <input name="minutes" inputmode="numeric"></label>
  <label>Fuel <select name="fuel">${fuels.map(f => `<option value="${f}">${FUEL[f]}</option>`).join('')}</select></label>
  <label class="wide">Ingredients (one per line) <textarea name="ingredients" rows="5"></textarea></label>
  <label class="wide">Method (markdown ok) <textarea name="method" rows="6"></textarea></label>
  <div class="wide field"><span class="lbl">Pantry items this needs (for the "what can I make" matcher)</span>${pantryPicker('needs', new Set())}</div>
  <button type="submit">Save</button>
</form></details>
<ul class="articles">${shown.map(r => `<li><a href="/recipes/${r.id}"><strong>${esc(r.title)}</strong><em>${esc(r.tags)}</em>${r.needs.length ? `<span>Needs: ${r.needs.map(k => esc(LABEL[k] || k)).join(', ')}</span>` : ''}</a></li>`).join('') || '<li class="empty">No recipes yet.</li>'}</ul>`;
}

function pantryPicker(name, have, { compact = false } = {}) {
  return `<div class="pantry ${compact ? 'compact' : ''}">${Object.entries(PANTRY).map(([group, items]) => `
    <fieldset><legend>${esc(group)}</legend>${items.map(([k, label]) => `<label class="pcheck"><input type="checkbox" name="${name}" value="${k}" ${have.has(k) ? 'checked' : ''}><span>${esc(label)}</span></label>`).join('')}</fieldset>`).join('')}</div>`;
}

export function pantryPage({ have, result, fromInventory }) {
  const card = r => `<a class="rcard" href="/recipes/${r.id}">
    <strong>${esc(r.title)}</strong>
    <span class="meta">${r.serves ? 'serves ' + r.serves + ' · ' : ''}${r.minutes ? r.minutes + ' min · ' : ''}${esc(FUEL[r.fuel] || '')}</span>
    ${r.missing.length ? `<span class="missing">needs ${r.missingLabels.map(esc).join(' + ')}</span>` : r.bonus ? `<span class="bonus">uses ${r.bonus} of your extras</span>` : ''}
  </a>`;
  return `
<h1 class="with-icon"><span class="h-icon">${icon('recipes')}</span>What can I make?</h1>
<p class="lede">Tick what you have. The list updates when you save, and it's remembered for the whole household.</p>
<form method="post" action="/recipes/pantry" id="pantry-form">
  <div class="pantry-bar">
    <button type="submit" class="primary">Update</button>
    <button type="submit" name="from_inventory" value="1" class="secondary" title="Tick everything your Inventory says you have">Tick from inventory</button>
    <button type="submit" name="clear" value="1" class="secondary">Clear all</button>
    <span class="small">${have.size} ticked${fromInventory ? ` · ${fromInventory} added from inventory` : ''}</span>
  </div>
  ${pantryPicker('have', have, { compact: true })}
</form>
${have.size ? `
<h2>Make now <span class="count">${result.canMake.length}</span></h2>
${result.canMake.length ? `<div class="rgrid">${result.canMake.map(card).join('')}</div>` : `<p class="empty">Nothing matches every required ingredient with only ${have.size} item${have.size === 1 ? '' : 's'} ticked. Staples count: tick salt, oil, sugar and spices if you have them.</p>`}
${result.suggestions && result.suggestions.length ? `<p class="small">Biggest unlocks: ${result.suggestions.map(x => `<b>${esc(x.label)}</b> (+${x.n})`).join(' · ')}</p>` : ''}
<h2>One ingredient away <span class="count">${result.oneAway.length}</span></h2>
${result.oneAway.length ? `<div class="rgrid">${result.oneAway.map(card).join('')}</div>` : '<p class="empty">—</p>'}
${result.twoAway.length ? `<details class="add"><summary>Two ingredients away (${result.twoAway.length})</summary><div class="rgrid">${result.twoAway.map(card).join('')}</div></details>` : ''}
<p class="small">${result.total} recipes in the database. Add your own from the <a href="/recipes">recipes page</a>; tick the pantry items they need and they'll show up here.</p>
` : '<p class="empty">Tick some items and press Update.</p>'}`;
}

export function recipePage(r, methodHtml) {
  return `
<nav class="crumbs"><a href="/recipes">Recipes</a> › ${esc(r.title)}</nav>
<article class="prose">
  <h1>${esc(r.title)}</h1>
  ${r.tags ? `<p class="lede">${esc(r.tags)}</p>` : ''}
  <p class="small">${r.serves ? 'Serves ' + r.serves + ' · ' : ''}${r.minutes ? r.minutes + ' min · ' : ''}${esc(FUEL[r.fuel] || '')}${r.needs?.length ? ' · Needs: ' + r.needs.map(k => esc(LABEL[k] || k)).join(', ') : ''}${r.optional?.length ? ' · Nice to have: ' + r.optional.map(k => esc(LABEL[k] || k)).join(', ') : ''}</p>
  <h2>Ingredients</h2>
  <ul>${r.ingredients.split('\n').filter(Boolean).map(l => `<li class="task"><label><input type="checkbox"> ${esc(l)}</label></li>`).join('')}</ul>
  <h2>Method</h2>
  ${methodHtml}
</article>
<details class="add"><summary>Edit</summary>
<form method="post" action="/recipes/${r.id}" class="form">
  <label class="wide">Title <input name="title" value="${esc(r.title)}" required></label>
  <label class="wide">Tags <input name="tags" value="${esc(r.tags)}"></label>
  <label class="wide">Ingredients <textarea name="ingredients" rows="5">${esc(r.ingredients)}</textarea></label>
  <label class="wide">Method <textarea name="method" rows="8">${esc(r.method)}</textarea></label>
  <label>Serves <input name="serves" value="${r.serves || ''}"></label><label>Minutes <input name="minutes" value="${r.minutes || ''}"></label>
  <label>Fuel <select name="fuel">${['none','low','medium','high'].map(f => `<option value="${f}" ${r.fuel === f ? 'selected' : ''}>${FUEL[f]}</option>`).join('')}</select></label>
  <div class="wide field"><span class="lbl">Needs</span>${pantryPicker('needs', new Set(r.needs || []))}</div>
  <div class="wide field"><span class="lbl">Nice to have</span>${pantryPicker('optional', new Set(r.optional || []))}</div>
  <button type="submit">Save</button>
</form>
<form method="post" action="/recipes/${r.id}/delete" onsubmit="return confirm('Delete this recipe?')"><button class="danger">Delete recipe</button></form>
</details>`;
}

export function askPage(status, model, recent = [], people = []) {
  const ready = status.ok && status.hasModel;
  const banner = !status.ok
    ? `<div class="callout warn"><strong>Local model not running.</strong> Install Ollama on the box and start it, then <code>ollama pull ${esc(model)}</code>. See <a href="/power/running-the-box">Running the Box</a>.</div>`
    : !status.hasModel
      ? `<div class="callout warn"><strong>Ollama is running but <code>${esc(model)}</code> isn't downloaded.</strong> Run <code>ollama pull ${esc(model)}</code>. Available: ${status.models.map(esc).join(', ') || 'none'}.</div>`
      : `<p class="lede">A conversation with a small model running on this box. It knows the family profiles, medications, allergies, inventory, contacts and location you've entered here, plus the guide and library, and it remembers what you said earlier in the conversation. It assumes you are on your own: no 911, no hospital, no pharmacy (change that in <a href="/settings">Settings</a>). It is slow and can be wrong: treat it as a well-read friend, not a doctor.</p>`;
  const first = people[0] ? people[0].name.split(' ')[0] : null;
  const starters = [first ? `What is ${first} allergic to?` : 'Who is in the family?', 'How many days of water do we have?', 'How do I purify cloudy river water?', 'Which of our medications are running low?'];
  const pre = ''; // filled client-side from ?q=
  return `
<h1>Ask</h1>
${banner}
<div id="chat"></div>
${recent.length ? `<details class="recent"><summary>Recent questions</summary><ul class="articles">${recent.map(r => `<li><a href="/ask?q=${encodeURIComponent(r.question.replace(/^↳ /, ''))}"><strong>${esc(r.question)}</strong><span>${esc((r.answer || '').replace(/^EVIDENCE[\s\S]*?ANSWER:?\s*/i, '').replace(/\s+/g, ' ').slice(0, 140))}</span><em>${esc(r.at)} · ${r.ms ? Math.round(r.ms / 1000) + ' s' : ''}</em></a></li>`).join('')}</ul></details>` : ''}
<script src="/static/chat.js?v=${V}"></script>
<script>
P52Chat(document.getElementById('chat'), { disabled: ${ready ? 'false' : 'true'}, starters: ${JSON.stringify(starters)}, initial: new URLSearchParams(location.search).get('q') || '' });
</script>`;
}

export function mapsPage(maps, { haveLibs, location, home, humanSize }) {
  const inside = m => home && !m.broken && home[0] >= m.bounds[0] && home[0] <= m.bounds[2] && home[1] >= m.bounds[1] && home[1] <= m.bounds[3];
  const span = m => { const w = (m.bounds[2] - m.bounds[0]) * 111 * Math.cos((m.bounds[1] + m.bounds[3]) / 2 * Math.PI / 180), h = (m.bounds[3] - m.bounds[1]) * 111; return `${Math.round(w)} × ${Math.round(h)} km`; };
  return `
<h1>Maps</h1>
<p class="lede">Offline street maps with road names, stored as single <code>.pmtiles</code> files in <code>files/maps/</code> and drawn in the browser. No internet needed once they're here.</p>
${!haveLibs ? `<div class="callout warn"><strong>Map viewer not installed.</strong> Install it once from the <a href="/downloads#maps">download manager</a> while online.</div>` : ''}
${maps.length ? `<ul class="articles maps">${maps.map(m => `<li>
  <a href="/maps/view?file=${encodeURIComponent(m.file)}"><strong>${esc(m.file.replace(/\.pmtiles$/, '').replace(/-/g, ' '))}</strong></a>
  ${m.broken ? '<span class="small">unreadable file</span>' : `<span class="small">${span(m)} · ${m.maxzoom >= 14 ? 'full street detail' : m.maxzoom >= 12 ? 'towns and main roads' : 'overview'} · ${humanSize(m.size)}${inside(m) ? ' · <b>covers home</b>' : ''}</span>`}
  <form method="post" action="/maps/delete" class="inline" onsubmit="return confirm('Delete this map file? You would have to extract it again while online.')"><input type="hidden" name="file" value="${esc(m.file)}"><button class="ghost small">Delete</button></form>
</li>`).join('')}</ul>`
: `<div class="callout"><strong>No maps yet.</strong> Extract a whole state or country, or a radius around ${location ? `<b>${esc(location)}</b>` : 'home'}, from the <a href="/downloads#maps">download manager</a>, or copy any <code>.pmtiles</code> file into <code>files/maps/</code>.</div>`}
<p class="small">${maps.length ? `Add more from the <a href="/downloads#maps">download manager</a>. ` : ''}Paper backups still matter: print road maps for the box too.</p>`;
}

export function mapViewPage(file, { meta, home, start, units }) {
  const b = meta.bounds;
  return `
<nav class="crumbs"><a href="/maps">Maps</a> › ${esc(file.replace(/\.pmtiles$/, ''))}</nav>
<div class="map-tools">
  <input id="mapfind" type="search" placeholder="Find a street, town or place on screen…" autocomplete="off">
  <span id="mapmsg" class="small"></span>
  ${home ? '<button type="button" class="ghost small" id="gohome">Home</button>' : ''}
  <button type="button" class="ghost small" id="fitall">Whole map</button>
</div>
<div id="map" style="height:78vh;border:1px solid var(--line);border-radius:var(--radius)"></div>
<p class="small">Covers ${b[1].toFixed(2)}° to ${b[3].toFixed(2)}° N, ${b[0].toFixed(2)}° to ${b[2].toFixed(2)}° E · zoom to ${meta.maxzoom} · click any road or place for its name. © OpenStreetMap contributors.</p>
<link rel="stylesheet" href="/static/vendor/maplibre-gl.css">
<script src="/static/vendor/maplibre-gl.js"></script>
<script src="/static/vendor/pmtiles.js"></script>
<script src="/static/map-style.js?v=${V}"></script>
<script>
if (!window.maplibregl || !window.pmtiles) {
  document.getElementById('map').innerHTML = '<p class="empty" style="padding:1rem">Map viewer libraries are not installed. Install them from the download manager while online, or run <code>npm run fetch-map-libs</code> on a machine with internet and copy <code>public/vendor/</code> to the box.</p>';
} else {
  const protocol = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  const url = 'pmtiles://' + location.origin + '/files/maps/${encodeURIComponent(file)}';
  const bounds = ${JSON.stringify(b)}, home = ${JSON.stringify(home)}, maxzoom = ${meta.maxzoom};
  const map = new maplibregl.Map({ container: 'map', ${home && start === home ? `center: ${JSON.stringify(start)}, zoom: 12,` : `bounds: [[${b[0]}, ${b[1]}], [${b[2]}, ${b[3]}]], fitBoundsOptions: { padding: 20 },`} maxBounds: [[bounds[0] - 1, bounds[1] - 1], [bounds[2] + 1, bounds[3] + 1]], attributionControl: false,
    style: P52_MAP_STYLE(url, maxzoom, matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light') });
  window.__m = map; map.on('error', e => { window.__err = (window.__err || '') + (e.error && e.error.message || '') + ' | '; });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }));
  map.addControl(new maplibregl.ScaleControl({ unit: ${units === 'metric' ? "'metric'" : "'imperial'"} }));
  map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: true, positionOptions: { enableHighAccuracy: true } }));
  if (home) new maplibregl.Marker({ color: '#2f6b9a' }).setLngLat(home).setPopup(new maplibregl.Popup({ offset: 30 }).setText('Home')).addTo(map);
  document.getElementById('fitall').onclick = () => map.fitBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: 20 });
  const gh = document.getElementById('gohome'); if (gh) gh.onclick = () => map.flyTo({ center: home, zoom: 13 });
  // click → name of the road / place / water under the cursor
  map.on('click', e => {
    const f = map.queryRenderedFeatures(e.point, { layers: ['roads-label', 'places', 'places-minor', 'pois', 'water-label', 'water-line-label', 'roads-minor', 'roads-medium', 'roads-major', 'roads-highway', 'buildings'] }).find(x => x.properties.name || x.properties.addr_housenumber);
    if (!f) return;
    const p = f.properties; const what = p.name || (p.addr_housenumber ? 'No. ' + p.addr_housenumber : '');
    new maplibregl.Popup({ closeButton: false }).setLngLat(e.lngLat).setHTML('<b>' + what.replace(/</g, '&lt;') + '</b>' + (p.kind_detail || p.kind ? '<br><small>' + (p.kind_detail || p.kind).replace(/_/g, ' ') + '</small>' : '') + '<br><small>' + e.lngLat.lat.toFixed(5) + ', ' + e.lngLat.lng.toFixed(5) + '</small>').addTo(map);
  });
  // find: searches names in the tiles currently loaded (the area on and around the screen)
  const find = document.getElementById('mapfind'), msg = document.getElementById('mapmsg');
  find.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter') return; const q = find.value.trim().toLowerCase(); if (!q) return;
    const seen = new Set(); let hits = [];
    for (const layer of ['places', 'roads', 'pois', 'water']) for (const f of map.querySourceFeatures('p', { sourceLayer: layer })) {
      const n = f.properties.name; if (!n || seen.has(layer + n) || !n.toLowerCase().includes(q)) continue; seen.add(layer + n);
      const g = f.geometry; const c = g.type === 'Point' ? g.coordinates : g.type === 'LineString' ? g.coordinates[Math.floor(g.coordinates.length / 2)] : g.type === 'MultiLineString' ? g.coordinates[0][0] : g.type === 'Polygon' ? g.coordinates[0][0] : null;
      if (c) hits.push({ n, c, layer, exact: n.toLowerCase() === q });
    }
    hits.sort((a, b) => (b.exact - a.exact) || (a.layer === 'places' ? -1 : 1));
    if (!hits.length) { msg.textContent = 'Nothing by that name in the loaded area. Zoom in on the right town and try again.'; return; }
    msg.textContent = hits.length === 1 ? hits[0].n : hits[0].n + ' (+' + (hits.length - 1) + ' more)';
    map.flyTo({ center: hits[0].c, zoom: Math.max(map.getZoom(), hits[0].layer === 'places' ? 12 : 15) });
    new maplibregl.Popup({ closeButton: false }).setLngLat(hits[0].c).setText(hits[0].n).addTo(map);
  });
  map.on('error', e => { if (e.error && /glyph|font/i.test(e.error.message || '')) msg.textContent = 'Label fonts missing: reinstall the map viewer from Downloads.'; });
}
</script>`;
}

export function peoplePage(list, { cabinet = 0, pets = [] } = {}) {
  return `
<h1>Family</h1>
<p class="lede">One profile per person: medications, allergies, conditions, and a photo. Everything the household needs if someone is hurt or unwell and the usual helpers can't be reached.</p>
<details class="add" ${list.length ? '' : 'open'}><summary>+ Add person</summary>
<form method="post" action="/people" class="form" enctype="multipart/form-data">
  <label>Name <input name="name" required></label>
  <label>Date of birth <input name="dob" type="date"></label>
  <label>Blood type <input name="blood_type" placeholder="O+" list="bt"><datalist id="bt">${['O+','O−','A+','A−','B+','B−','AB+','AB−','unknown'].map(b => `<option>${b}</option>`).join('')}</datalist></label>
  <label>Weight <input name="weight" placeholder="72 kg / 160 lb"></label>
  <label class="wide">Allergies (drug, food, environmental) <input name="allergies" placeholder="Penicillin (rash), bee stings (EpiPen)"></label>
  <label class="wide">Conditions <input name="conditions" placeholder="Type 2 diabetes, asthma"></label>
  <label class="wide">Medications — one per line: name, dose, schedule, how many on hand <textarea name="medications" rows="4" placeholder="Metformin 500 mg — twice daily with food — 90 tablets on hand"></textarea></label>
  <label class="wide">Doctor / pharmacy <input name="doctor"></label>
  <label class="wide">Skills <input name="skills" placeholder="Nurse, HAM licence, can weld, hunts"></label>
  <label class="wide">Notes <textarea name="notes" rows="3" placeholder="Needs glasses to read. Hates needles. Insulin in basement fridge."></textarea></label>
  <label class="wide chk away"><input type="checkbox" name="away" value="1"> <span>Lives elsewhere. This person is looked after from here but not in the house: leave their medications out of the dashboard and the water and food head count.</span></label>
  <label class="wide">Photo <input name="photo" type="file" accept="image/*"></label>
  <button type="submit">Add</button>
</form></details>
<p class="small cabinet-link">Prescriptions belong on each person's profile with a count on hand. Shared medicines (painkillers, vitamins, first aid) go in the household <a href="/inventory#medical">medicine cabinet</a>${cabinet ? ` · ${cabinet} item${cabinet === 1 ? '' : 's'} there now` : ''}.</p>
<section class="grid people">${list.map(p => `
  <a class="card person" href="/people/${p.id}">
    ${p.photo ? `<img src="/photos/${esc(p.photo)}" alt="">` : '<div class="avatar">👤</div>'}
    <h2>${esc(p.name)}</h2>
    <p>${[p.away && 'Lives elsewhere', p.blood_type && 'Blood ' + p.blood_type, p.allergies && '⚠ ' + p.allergies].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</p>
    <small>${medicationLines(p.medications).length ? medicationLines(p.medications).length + ' medication(s)' : 'No medications listed'}</small>
  </a>`).join('')}</section>
${petsSection(pets)}`;
}

// Pets live on the Family page, folded up by default so a household without animals never sees the form.
const SPECIES = ['Dog', 'Cat', 'Rabbit', 'Bird', 'Chickens', 'Horse', 'Goat', 'Fish', 'Reptile', 'Other'];
function petsSection(pets) {
  return `
<details class="pets" id="pets"><summary><span>🐾 Pets${pets.length ? ` <em>${pets.length}</em>` : ''}</span><small>${pets.length ? pets.map(p => esc(p.name)).join(', ') : 'Add the animals in the household: photo, medications, vet, feeding'}</small></summary>
<p class="small">Same idea as a person's profile: what someone else would need to look after this animal, or to find it if it bolts. Food and water for animals belong in the <a href="/inventory">inventory</a> too. Guides: <a href="/medical/pet-first-aid">Pet first aid</a> · <a href="/reference/pets-and-livestock">Pets &amp; animals</a>. Offline references for the box: <a href="/downloads#pets">pet resources</a>.</p>
${pets.length ? `<section class="grid people pets-grid">${pets.map(p => `
  <a class="card person pet" href="/pets/${p.id}">
    ${p.photo ? `<img src="/photos/${esc(p.photo)}" alt="">` : '<div class="avatar">🐾</div>'}
    <h2>${esc(p.name)}</h2>
    <p>${[[p.species, p.breed].filter(Boolean).join(' · '), p.allergies && '⚠ ' + p.allergies].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</p>
    <small>${medicationLines(p.medications).length ? medicationLines(p.medications).length + ' medication(s)' : 'No medications listed'}</small>
  </a>`).join('')}</section>` : ''}
<details class="add" ${pets.length ? '' : 'open'}><summary>+ Add pet</summary>
<form method="post" action="/pets" class="form" enctype="multipart/form-data">
  <label>Name <input name="name" required></label>
  <label>Species <input name="species" list="species" placeholder="Dog"><datalist id="species">${SPECIES.map(x => `<option>${x}</option>`).join('')}</datalist></label>
  <label>Breed <input name="breed" placeholder="Border collie mix"></label>
  <label>Sex <input name="sex" list="petsex" placeholder="Female, spayed"><datalist id="petsex"><option>Male</option><option>Male, neutered</option><option>Female</option><option>Female, spayed</option></datalist></label>
  <label>Date of birth <input name="dob" type="date"></label>
  <label>Weight <input name="weight" placeholder="22 kg / 48 lb"></label>
  <label class="wide">Colour, markings, collar <input name="markings" placeholder="Black and white, torn left ear, red collar with tag"></label>
  <label>Microchip no. <input name="microchip" inputmode="numeric"></label>
  <label class="wide">Allergies <input name="allergies" placeholder="Chicken (itching), penicillin"></label>
  <label class="wide">Conditions <input name="conditions" placeholder="Arthritis, epilepsy, kidney disease"></label>
  <label class="wide">Medications — one per line: name, dose, schedule, how many on hand <textarea name="medications" rows="3" placeholder="Phenobarbital 30 mg — twice daily — 60 tablets on hand"></textarea></label>
  <label class="wide">Vet <input name="vet" placeholder="Clinic name, phone, after-hours number"></label>
  <label class="wide">Feeding <textarea name="feeding" rows="2" placeholder="Dry kibble 300 g twice a day, 1 bag (12 kg) on hand. Fresh water bowl. No grapes, chocolate, onions."></textarea></label>
  <label class="wide">Notes <textarea name="notes" rows="2" placeholder="Scared of thunder, hides under the bed. Carrier in the garage. Vaccination card in the document folder."></textarea></label>
  <label class="wide chk away"><input type="checkbox" name="away" value="1"> <span>Lives elsewhere. This animal is looked after from here but not in the house: leave its medications out of the dashboard.</span></label>
  <label class="wide">Photo <input name="photo" type="file" accept="image/*"></label>
  <button type="submit">Add</button>
</form></details>
</details>`;
}

export function petPage(p) {
  const meds = medicationLines(p.medications).map(parseMedication);
  const f = (label, name, value, type = 'text', wide = false, extra = '') =>
    `<label${wide ? ' class="wide"' : ''}>${label} <input name="${name}" type="${type}" value="${esc(value)}"${extra}></label>`;
  const who = [p.species, p.breed, p.sex].filter(Boolean).join(' · ');
  return `
<nav class="crumbs"><a href="/people">Family</a> › <a href="/people#pets">Pets</a> › ${esc(p.name)}</nav>
<div class="person-head">
  ${p.photo ? `<img class="portrait" src="/photos/${esc(p.photo)}" alt="">` : '<div class="portrait avatar">🐾</div>'}
  <div>
    <h1>${esc(p.name)}</h1>
    <p class="lede">${[who, p.dob && 'Born ' + p.dob, p.weight].filter(Boolean).map(esc).join(' · ') || 'Pet'}${p.away ? '<br><span class="tag">lives elsewhere · not counted on the dashboard</span>' : ''}</p>
    ${p.allergies ? `<div class="callout warn"><strong>Allergies:</strong> ${esc(p.allergies)}</div>` : ''}
  </div>
</div>
<div class="two-col">
<article class="prose">
  <h2>Identification</h2><p>${esc(p.markings) || '<span class="empty">No description yet</span>'}${p.microchip ? `<br>Microchip <b>${esc(p.microchip)}</b>` : ''}</p>
  <h2>Conditions</h2><p>${esc(p.conditions) || '<span class="empty">None listed</span>'}</p>
  <h2>Medications</h2>${meds.length ? `<table class="inv meds"><thead><tr><th>Medication</th><th>Schedule</th><th>Days left</th></tr></thead><tbody>${meds.map(m => `<tr><td><strong>${esc(m.name)}</strong><small>${esc(m.line)}</small></td><td>${m.perDay === 0 ? 'as needed' : m.perDay === 0.5 ? 'every other day' : m.perDay < 0.1 ? 'monthly' : m.perDay < 1 ? 'weekly' : m.perDay + '× a day'}</td><td class="${m.days === null ? 'unknown' : m.days <= 7 ? 'crit' : m.days <= 21 ? 'warn' : 'ok'}">${m.days === null ? '<span class="empty">not set</span>' : Math.round(m.days) + ' d'}</td></tr>`).join('')}</tbody></table>
  <p class="small">Days left comes from the line itself ("60 tablets on hand" at twice daily = 30 days). Edit the line below to update it.</p>` : '<p class="empty">None listed. Add them under Edit, one per line.</p>'}
  <h2>Vet</h2><p>${esc(p.vet) || '<span class="empty">—</span>'}</p>
  <h2>Feeding</h2><p>${esc(p.feeding).replace(/\n/g, '<br>') || '<span class="empty">—</span>'}</p>
  <h2>Notes</h2><p>${esc(p.notes).replace(/\n/g, '<br>') || '<span class="empty">—</span>'}</p>
</article>
<aside class="prose">
  <h2>If ${esc(p.name)} is hurt or sick</h2>
  <p class="small">Start with <a href="/medical/pet-first-aid">Pet first aid</a>: bleeding, choking, heat stroke, poisoning, seizures, and what human medicines are dangerous to animals. <a href="/reference/pets-and-livestock">Pets &amp; animals</a> covers food, water, cold, heat and evacuating with animals. If the veterinary library is on the box, search it: <a href="/search?q=${encodeURIComponent((p.species || 'dog').toLowerCase() + ' ')}">library search</a>.</p>
  <p class="small">Photo and description above are what you'd put on a lost-pet notice. Keep the vaccination record with the family documents.</p>
</aside>
</div>
<details class="add"><summary>Edit</summary>
<form method="post" action="/pets/${p.id}" class="form" enctype="multipart/form-data">
  ${f('Name', 'name', p.name)} ${f('Species', 'species', p.species, 'text', false, ' list="species"')}<datalist id="species">${SPECIES.map(x => `<option>${x}</option>`).join('')}</datalist> ${f('Breed', 'breed', p.breed)} ${f('Sex', 'sex', p.sex)}
  ${f('Date of birth', 'dob', p.dob, 'date')} ${f('Weight', 'weight', p.weight)} ${f('Colour, markings, collar', 'markings', p.markings, 'text', true)} ${f('Microchip no.', 'microchip', p.microchip)}
  ${f('Allergies', 'allergies', p.allergies, 'text', true)} ${f('Conditions', 'conditions', p.conditions, 'text', true)}
  <label class="wide">Medications <textarea name="medications" rows="4">${esc(p.medications)}</textarea></label>
  ${f('Vet', 'vet', p.vet, 'text', true)}
  <label class="wide">Feeding <textarea name="feeding" rows="2">${esc(p.feeding)}</textarea></label>
  <label class="wide">Notes <textarea name="notes" rows="3">${esc(p.notes)}</textarea></label>
  <label class="wide chk away"><input type="checkbox" name="away" value="1"${p.away ? ' checked' : ''}> <span>Lives elsewhere. This animal is looked after from here but not in the house: leave its medications out of the dashboard.</span></label>
  <label class="wide">Replace photo <input name="photo" type="file" accept="image/*"></label>
  <button type="submit">Save</button>
</form>
<form method="post" action="/pets/${p.id}/delete" onsubmit="return confirm('Delete ${esc(p.name)}?')"><button class="danger">Delete pet</button></form>
</details>`;
}

export function personPage(p, llmOk) {
  const meds = medicationLines(p.medications);
  const f = (label, name, value, type = 'text', wide = false) =>
    `<label${wide ? ' class="wide"' : ''}>${label} <input name="${name}" type="${type}" value="${esc(value)}"></label>`;
  return `
<nav class="crumbs"><a href="/people">Family</a> › ${esc(p.name)}</nav>
<div class="person-head">
  ${p.photo ? `<img class="portrait" src="/photos/${esc(p.photo)}" alt="">` : '<div class="portrait avatar">👤</div>'}
  <div>
    <h1>${esc(p.name)}</h1>
    <p class="lede">${[p.dob && 'Born ' + p.dob, p.blood_type && 'Blood type ' + p.blood_type, p.weight].filter(Boolean).map(esc).join(' · ')}${p.away ? '<br><span class="tag">lives elsewhere · not counted on the dashboard</span>' : ''}</p>
    ${p.allergies ? `<div class="callout warn"><strong>Allergies:</strong> ${esc(p.allergies)}</div>` : ''}
  </div>
</div>
<div class="two-col">
<article class="prose">
  <h2>Conditions</h2><p>${esc(p.conditions) || '<span class="empty">None listed</span>'}</p>
  <h2>Medications <span class="small">(${esc(p.name.split(' ')[0])}'s own)</span></h2>${meds.length ? `<table class="inv meds"><thead><tr><th>Medication</th><th>Days left</th><th title="Life-critical: insulin, heart or seizure medication, inhalers. Shown separately on the home page.">Critical</th></tr></thead><tbody>${meds.map((m, i) => { const st = (p.medStatus || [])[i]; const d = st && st.days !== null ? Math.round(st.days) : null; const cls = d === null ? 'unknown' : d <= 7 ? 'crit' : d <= 21 ? 'warn' : 'ok'; return `<tr>
      <td><strong>${esc(medName(m))}</strong>${isCritical(m) ? ' <span class="tag crit">critical</span>' : ''}</td>
      <td class="qty"><form method="post" action="/people/${p.id}/meds/${i}" class="inline days stepper ${cls}" data-kind="days"><button name="delta" value="-1" aria-label="one day less">−</button><input name="days" value="${d === null ? '' : d}" size="3" inputmode="numeric" placeholder="?" aria-label="days left"><button name="delta" value="1" aria-label="one day more">+</button><span class="small" data-role="status">${d === null ? 'not set' : d <= 7 ? 'under a week' : d <= 21 ? 'under 3 wks' : 'days'}</span></form></td>
      <td><form method="post" action="/people/${p.id}/meds/${i}/critical" class="inline toggle"><label class="chk nowrap"><input type="checkbox" name="on" value="1" ${isCritical(m) ? 'checked' : ''}></label></form></td></tr>`; }).join('')}</tbody></table>
  <p class="small">One number per medication: how many days it will last. Tap − / + or type it. Tick <b>critical</b> for anything someone cannot safely go without (insulin, heart, seizure or breathing medication); those get their own figure on the home page. Shared household medicines (painkillers, vitamins, first aid) live in the <a href="/inventory#medical">medicine cabinet</a>.</p>` : `<p class="empty">None listed. Add them under Edit profile, one per line. Shared household medicines go in the <a href="/inventory#medical">medicine cabinet</a>.</p>`}
  <h2>Doctor / pharmacy</h2><p>${esc(p.doctor) || '<span class="empty">—</span>'}</p>
  <h2>Skills</h2><p>${esc(p.skills || '') || '<span class="empty">—</span>'}</p>
  <h2>Notes</h2><p>${esc(p.notes).replace(/\n/g, '<br>') || '<span class="empty">—</span>'}</p>
</article>
<aside class="prose askbox">
  <h2>✦ Ask about ${esc(p.name.split(' ')[0])}</h2>
  <p class="small">A conversation with the local model about ${esc(p.name.split(' ')[0])}: it has this profile, the drug reference and the medical guides, and remembers earlier turns. Good for "can they take ibuprofen with this", "what if we run out of X", "what should we watch for". It can be wrong: the quoted reference lines are what the source actually says.</p>
  ${llmOk ? '' : '<div class="callout warn">Local model isn\'t running right now. <a href="/ask">Details</a>.</div>'}
  <div id="chat-p"></div>
</aside>
</div>
<details class="add"><summary>Edit profile</summary>
<form method="post" action="/people/${p.id}" class="form" enctype="multipart/form-data">
  ${f('Name', 'name', p.name)} ${f('Date of birth', 'dob', p.dob, 'date')} ${f('Blood type', 'blood_type', p.blood_type)} ${f('Weight', 'weight', p.weight)}
  ${f('Allergies', 'allergies', p.allergies, 'text', true)} ${f('Conditions', 'conditions', p.conditions, 'text', true)}
  <label class="wide">Medications <textarea name="medications" rows="5">${esc(p.medications)}</textarea></label>
  ${f('Doctor / pharmacy', 'doctor', p.doctor, 'text', true)} ${f('Skills', 'skills', p.skills || '', 'text', true)}
  <label class="wide">Notes <textarea name="notes" rows="3">${esc(p.notes)}</textarea></label>
  <label class="wide chk away"><input type="checkbox" name="away" value="1"${p.away ? ' checked' : ''}> <span>Lives elsewhere. This person is looked after from here but not in the house: leave their medications out of the dashboard and the water and food head count.</span></label>
  <label class="wide">Replace photo <input name="photo" type="file" accept="image/*"></label>
  <button type="submit">Save</button>
</form>
<form method="post" action="/people/${p.id}/delete" onsubmit="return confirm('Delete ${esc(p.name)}\\'s profile?')"><button class="danger">Delete profile</button></form>
</details>
<script src="/static/chat.js?v=${V}"></script>
<script>
P52Chat(document.getElementById('chat-p'), { person: ${p.id}, disabled: ${llmOk ? 'false' : 'true'}, placeholder: 'Ask about ${p.name.split(' ')[0]}…', starters: ${JSON.stringify([`List possible interactions between ${p.name}'s medications and common over-the-counter painkillers.`, `If ${p.name} runs out of their medications, what are the risks and what should we do in the meantime?`, `What warning signs should we watch for given ${p.name}'s conditions?`])} });
</script>`;
}


export function libraryPage(zims, downloading) {
  return `
<h1>Library</h1>
<p class="lede">Whole reference works stored on this box: medical encyclopaedias, how-to collections, field manuals. Search them from the main search bar, or browse each one.</p>
${downloading.length ? `<div class="callout"><strong>Still downloading or incomplete:</strong> ${downloading.map(esc).join(', ')}. They'll appear here when finished.</div>` : ''}
${zims.length ? `<ul class="articles library">${zims.map(z => `
  <li><a href="/library/${esc(z.name)}">
    ${z.hasIcon ? `<img class="zicon" src="/library/${esc(z.name)}/_icon" alt="">` : '<span class="zicon">📚</span>'}
    <strong>${esc(z.title)}</strong>
    <span>${esc(z.description)}</span>
    <em>${z.articleCount.toLocaleString()} ${z.articleCount === 1 ? 'document' : 'documents'}${z.date ? ' · ' + esc(z.date) : ''} · ${(z.size / 1048576).toFixed(0)} MB</em>
  </a></li>`).join('')}</ul>`
: `<p class="empty">No archives yet. Run <code>scripts/fetch-library.sh</code> on a machine with internet, or copy <code>.zim</code> files into <code>files/library/</code>.</p>`}`;
}

export function libraryBrowsePage(z, q, results) {
  return `
<nav class="crumbs"><a href="/library">Library</a> › ${esc(z.title)}</nav>
<h1>${esc(z.title)}</h1>
<p class="lede">${esc(z.description)}</p>
<form class="search big" action="/library/${esc(z.name)}" method="get"><input type="search" name="q" value="${esc(q)}" autofocus placeholder="Search titles in ${esc(z.title)}"><button>Search</button></form>
<p><a href="/library/${esc(z.name)}/${encodeURI(z.mainPath() || '')}">Open the archive's front page →</a></p>
${q ? (results.length ? `<ul class="articles">${results.map(r => `<li><a href="/library/${esc(z.name)}/${encodeURI(r.path)}"><strong>${esc(r.title)}</strong>${r.pdf ? '<em>PDF</em>' : ''}</a></li>`).join('')}</ul>` : `<p class="empty">No titles matched “${esc(q)}”.</p>`) : ''}`;
}

export function exportPage({ drives, sizes, job, downloads, humanSize }) {
  const PARTS = downloads.parts;
  const pct = job.total ? Math.round(job.done / job.total * 100) : 0;
  const partRows = Object.entries(PARTS).map(([k, p]) => `
    <label class="part"><input type="checkbox" name="parts" value="${k}" ${k === 'library' ? '' : 'checked'}>
      <span><strong>${esc(p.title)}</strong><span>${esc(p.blurb)}</span></span>
      <em>${sizes[k].files.toLocaleString()} files · ${humanSize(sizes[k].bytes)}</em></label>`).join('');
  return `
<h1 class="with-icon"><span class="h-icon">${icon('export')}</span>Export</h1>
<p class="small"><a class="chip" href="/print" target="_blank">Print pack</a> profiles, medications, contacts, radio card, inventory and the key guide articles as one printable page. Paper works when nothing else does.</p>
<p class="lede">Copy the box to a flash drive, or download the household data as plain files. A drive export is a complete, runnable second copy: plug it into any computer with Node and it works.</p>

<div class="two-col export">
<section>
  <h2>To a drive</h2>
  ${job.running || job.phase === 'done' || job.phase === 'failed' ? `
  <div class="job ${job.phase}" id="job" data-running="${job.running}">
    <div class="job-head"><strong>${job.running ? 'Exporting…' : job.phase === 'done' ? 'Export complete' : 'Export failed'}</strong><span class="small">${esc(job.dest)}/Project52</span></div>
    <div class="bar"><div style="width:${pct}%"></div></div>
    <div class="small"><span id="job-pct">${pct}%</span> · <span id="job-files">${job.filesDone.toLocaleString()} / ${job.files.toLocaleString()} files</span> · <span id="job-phase">${esc(job.phase)}</span><br><span id="job-cur" class="mono">${esc(job.current)}</span></div>
    ${job.errors.length ? `<details><summary>${job.errors.length} problem(s)</summary><pre>${esc(job.errors.join('\n'))}</pre></details>` : ''}
    ${job.running ? '' : '<form method="post" action="/export/reset"><button class="danger">Clear</button></form>'}
  </div>` : ''}
  ${drives.length ? `
  <form method="post" action="/export" class="form export-form" ${job.running ? 'style="display:none"' : ''}>
    <label class="wide">Drive
      <select name="dest">${drives.map(d => `<option value="${esc(d.path)}">${esc(d.name)} — ${humanSize(d.free)} free of ${humanSize(d.total)}</option>`).join('')}</select>
    </label>
    <div class="wide parts">${partRows}</div>
    <button type="submit">Copy to drive</button>
    <p class="small wide">Copies into a <code>Project52</code> folder on the drive. Running it again only copies what changed. Eject the drive properly when done.</p>
  </form>` : `
  <div class="callout"><strong>No drive detected.</strong> Plug in a USB stick or external drive and <a href="/export">refresh</a>. On the Pi, drives appear under <code>/media</code>; on a Mac, under <code>/Volumes</code>.</div>`}
</section>

<aside>
  <h2>Download</h2>
  <p class="small">Plain files that open anywhere. Good for a phone, or for printing.</p>
  <ul class="dl">
    ${downloads.files.map(f => `<li><a href="/export/download/${f}" download>${f}</a></li>`).join('')}
  </ul>
  <h3>Bundles</h3>
  <ul class="dl">
    <li><a href="/export/bundle.tgz?parts=data" download>household-data.tgz</a> <span class="small">database, photos, plain exports</span></li>
    <li><a href="/export/bundle.tgz?parts=data,guide,app" download>project52-small.tgz</a> <span class="small">runnable copy without big files</span></li>
    <li><a href="/export/bundle.tgz?parts=data,guide,files,app" download>project52-with-files.tgz</a> <span class="small">adds manuals &amp; maps, not the library</span></li>
  </ul>
  <h3>Restore</h3>
  <p class="small">Copy the <code>data/</code> folder from an export back over this box's <code>data/</code> folder while it's stopped, then start it again.</p>
</aside>
</div>
<script>
(function(){
  const j = document.getElementById('job'); if (!j || j.dataset.running !== 'true') return;
  const t = setInterval(async () => {
    const s = await (await fetch('/api/export/status')).json();
    const pct = s.total ? Math.round(s.done / s.total * 100) : 0;
    j.querySelector('.bar div').style.width = pct + '%';
    document.getElementById('job-pct').textContent = pct + '%';
    document.getElementById('job-files').textContent = s.filesDone.toLocaleString() + ' / ' + s.files.toLocaleString() + ' files';
    document.getElementById('job-phase').textContent = s.phase;
    document.getElementById('job-cur').textContent = s.current;
    if (!s.running) { clearInterval(t); location.reload(); }
  }, 1000);
})();
</script>`;
}

// Hotspot card on Settings. Only a Linux box with NetworkManager and a Wi-Fi radio (a Raspberry Pi) can do this;
// everywhere else the card says so plainly instead of showing controls that cannot work.
function wifiCard(s, w) {
  const head = '<h2 id="wifi">Wi-Fi hotspot</h2>';
  if (!w) return '';
  const cap = w.cap || {};
  if (!cap.ok) {
    const why = cap.reason === 'platform' ? `This box is running <b>${esc(cap.platform || 'another operating system')}</b>, which this feature does not support.`
      : cap.reason === 'no-wifi' ? 'This box has <b>no Wi-Fi radio</b> that NetworkManager can see.'
      : cap.reason === 'no-networkmanager' ? 'This Linux box does not use <b>NetworkManager</b>, which this feature relies on.'
      : `NetworkManager could not be asked (${esc(cap.detail || 'unknown error')}).`;
    return `${head}
<div class="callout"><strong>Raspberry Pi only.</strong> A Raspberry Pi 4 or 5 running Raspberry Pi OS can broadcast its own Wi-Fi network, so phones and laptops can join the box when there is no router. ${why} Nothing to set up here; the controls appear by themselves on a Pi.</div>
<p class="small">Any Linux computer with NetworkManager and a Wi-Fi adapter that supports access-point mode works the same way. Run <code>bash scripts/install-pi.sh</code> once on such a machine so the service may manage Wi-Fi.</p>`;
  }
  const ssid = w.ssid || s.wifi_ssid || 'Project52', band = w.band || s.wifi_band || 'bg';
  const live = w.clients.filter(c => c.live).length;
  const msg = w.last ? (w.last.message === 'not-authorized'
    ? `<div class="callout warn"><strong>The box isn't allowed to manage Wi-Fi yet.</strong> On the Pi, run <code>bash scripts/install-pi.sh</code> once (it adds the permission), or <code>sudo usermod -aG netdev $USER</code> and reboot. Then try again.</div>`
    : `<div class="callout ${w.last.ok ? '' : 'warn'}">${esc(w.last.message)}</div>`) : '';
  const authNote = w.authError && !w.last ? '<div class="callout warn">NetworkManager refused to answer this service. Run <code>bash scripts/install-pi.sh</code> once on the Pi to grant it Wi-Fi permissions.</div>' : '';
  return `${head}
<p class="small">${esc(cap.model || 'This box')} can broadcast a Wi-Fi network of its own. Phones and laptops join it like any other network, get an address automatically (DHCP), and the box answers at <b>http://${ADDR_TXT}</b>. The sign-in prompt most phones show on joining opens Project 52 directly.</p>
${msg}${authNote}
<div class="status-row">
  <span class="dot ${w.on ? 'on' : 'off'}"></span>
  <span>${w.on ? `Broadcasting <b>${esc(w.ssid)}</b> · ${live} device${live === 1 ? '' : 's'} connected now${w.clients.length > live ? `, ${w.clients.length} seen recently` : ''}` : w.exists ? 'Hotspot is off.' : 'No hotspot set up yet.'}</span>
  ${w.on ? '<form method="post" action="/settings/wifi" class="inline"><button name="off" value="1" class="danger">Turn off</button></form>' : w.exists ? '<form method="post" action="/settings/wifi" class="inline"><button name="on" value="1">Turn on</button></form>' : ''}
</div>
${w.clientSsid ? `<div class="callout warn">The radio is currently joined to <b>${esc(w.clientSsid)}</b> for internet. A Pi has one Wi-Fi radio: turning the hotspot on drops that connection, so downloads and updates then need an ethernet cable${w.ethernet ? ' (one is plugged in now)' : ''}.</div>` : w.on && !w.ethernet ? '<p class="small">No ethernet cable detected: while the hotspot is on, this box has no internet. That is fine for everyday use; plug one in for downloads and updates.</p>' : ''}
<form method="post" action="/settings/wifi" class="form">
  <label>Network name (SSID) <input name="wifi_ssid" value="${esc(ssid)}" maxlength="32" required autocomplete="off"></label>
  <label>Password <input name="wifi_pass" value="${esc(w.password || '')}" minlength="8" maxlength="63" required autocomplete="off" placeholder="8 to 63 characters"></label>
  <label>Band <select name="wifi_band"><option value="bg" ${band !== 'a' ? 'selected' : ''}>2.4 GHz · longest range, every device</option><option value="a" ${band === 'a' ? 'selected' : ''}>5 GHz · faster, shorter range</option></select></label>
  <button type="submit">${w.exists ? 'Save & restart hotspot' : 'Create hotspot'}</button>
  <p class="small wide">Write the name and password on the box. The hotspot comes back by itself after a reboot until you turn it off here. Set a <a href="#lock">PIN</a> below if neighbours could be in range.</p>
</form>
${w.on && w.clients.length ? `<table class="inv kv wifi-clients"><tr><th>Device</th><th>Address</th><th></th></tr>${w.clients.map(c => `<tr><td>${esc(c.name || 'unnamed device')}</td><td><code>${esc(c.ip)}</code></td><td class="small">${c.live ? 'connected' : 'lease held'}</td></tr>`).join('')}</table>` : ''}`;
}
const ADDR_TXT = '10.52.0.1';

export function settingsPage(s, { online, stats, saved, model, wifi = null, backups = { local: [], mirrors: [] }, found = '' }) {
  const opt = (name, val, label, cur) => `<label class="seg"><input type="radio" name="${name}" value="${val}" ${cur === val ? 'checked' : ''}><span>${label}</span></label>`;
  return `
<h1>Settings</h1>
<p class="lede">How this box shows things, where it is, and what it keeps.</p>
${saved ? '<div class="callout">Saved.</div>' : ''}
<div class="mode-row"><div class="segs mode" role="tablist"><label class="seg"><input type="radio" name="smode" value="simple" checked><span>Simple</span></label><label class="seg"><input type="radio" name="smode" value="advanced"><span>Advanced</span></label></div><span class="small" id="mode-hint">The essentials. Advanced adds the assistant model, Wi-Fi hotspot, lock, mirroring, rationing figures and the reset.</span></div>
<div id="sset" class="simple">
<a class="upd-banner" id="upd-banner" href="/update">
  <span class="upd-banner-icon" aria-hidden="true">↑</span>
  <span class="upd-banner-text"><b>Updates</b><span id="upd-banner-sub">${online ? 'Checking for a new version…' : 'Offline right now. Open to see the version this box is on.'}</span></span>
  <span class="upd-btn" id="upd-banner-btn">Open</span>
</a>
<script>(function(){ const sub = document.getElementById('upd-banner-sub'), btn = document.getElementById('upd-banner-btn'), box = document.getElementById('upd-banner'); const nice = iso => { const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }); };
  fetch('/api/update?check=1', { cache: 'no-store' }).then(r => r.json()).then(j => {
    if (!j.online) { sub.textContent = 'Offline right now. Updates need an internet connection.'; return; }
    if (!j.check || j.check.error || !('behind' in j.check)) { sub.textContent = 'Could not check just now. Open to see details.'; return; }
    if (j.check.behind) { box.classList.add('new'); sub.textContent = j.check.behind + ' change' + (j.check.behind === 1 ? '' : 's') + ' available, newest from ' + nice(j.check.latest.date) + '.'; btn.textContent = 'Update now'; }
    else { box.classList.add('ok'); box.querySelector('.upd-banner-icon').textContent = '✓'; sub.textContent = "You're up to date: version from " + nice(j.check.latest.date) + "."; btn.textContent = 'Details'; }
  }).catch(() => { sub.textContent = 'Could not check just now. Open to see details.'; });
})();</script>
<form method="post" action="/settings" class="form settings">
  <div class="wide field">
    <span class="lbl">Units</span>
    <div class="segs">${opt('units', 'metric', 'Metric · litres, kg, km', s.units)}${opt('units', 'imperial', 'Imperial · gallons, lb, miles', s.units)}</div>
  </div>
  <div class="wide field">
    <span class="lbl">Temperature</span>
    <div class="segs">${opt('temp', 'C', '°C', s.temp)}${opt('temp', 'F', '°F', s.temp)}</div>
  </div>
  <div class="wide field">
    <span class="lbl">Accent colour</span>
    <div class="swatches">${(() => { const cur = validAccent(s.accent); const preset = ACCENT_PRESETS.some(([h]) => h === cur); return ACCENT_PRESETS.map(([h, n]) => `<label class="sw" style="--sw:${h}"><input type="radio" name="accent" value="${h}" ${cur === h ? 'checked' : ''} onchange="window.p52Accent && p52Accent(this.value)"><span></span><small>${n}</small></label>`).join('') + `<label class="sw custom" style="--sw:${preset ? 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' : cur}"><input type="radio" name="accent" value="custom" ${preset ? '' : 'checked'}><span></span><small>Custom</small><input type="color" name="accent_custom" value="${cur}" aria-label="Pick any accent colour" oninput="const l = this.closest('.sw'); l.querySelector('input[type=radio]').checked = true; l.style.setProperty('--sw', this.value); window.p52Accent && p52Accent(this.value)"></label>`; })()}</div>
    <p class="small">Buttons, links, the active tab, the glow. The light theme deepens whichever you pick so it stays readable on white. Applies to everyone on the box once saved.</p>
  </div>
  <div class="adv">
  <div class="wide field">
    <span class="lbl">What the Ask page assumes about outside help</span>
    <div class="segs">${opt('help', 'none', 'None · we are on our own', s.help || 'none')}${opt('help', 'delayed', 'Delayed · hours or days away', s.help || 'none')}${opt('help', 'normal', 'Normal · 911 and hospitals work', s.help || 'none')}</div>
    <p class="small">"None" is the default: answers never tell you to call an ambulance or see a doctor, because there isn't one. They say what to do with what's in the house, and when something is beyond home care.</p>
  </div>
  </div>
  <label class="wide">Household name <input name="household_name" value="${esc(s.household_name)}" placeholder="The Smiths, 14 Elm St"></label>
  <div class="adv">
  <label>Water per person per day (litres) <input name="water_lpd" value="${esc(s.water_lpd || '4')}" inputmode="decimal"></label>
  <label>Food per person per day (kcal) <input name="food_kcal" value="${esc(s.food_kcal || '2000')}" inputmode="numeric"></label>
  <label>Water source yield (litres per day) <input name="water_yield" value="${esc(s.water_yield || '0')}" inputmode="decimal" placeholder="0"></label>
  <p class="small">A well, rain catchment or filtered creek that produces water every day. The countdown counts only what storage has to cover; if the source covers daily needs the figure reads ∞.</p>
  <div class="wide field"><span class="lbl">Generator</span>
    <div class="segs">${opt('gen_fuel', 'gasoline', 'Gasoline', s.gen_fuel || 'gasoline')}${opt('gen_fuel', 'propane', 'Propane', s.gen_fuel || 'gasoline')}${opt('gen_fuel', 'diesel', 'Diesel', s.gen_fuel || 'gasoline')}</div></div>
  <label>Burn rate (litres per hour) <input name="gen_lph" value="${esc(s.gen_lph || '1.9')}" inputmode="decimal"></label>
  <label>Hours run per day <input name="gen_hours" value="${esc(s.gen_hours || '4')}" inputmode="decimal"></label>
  <p class="small wide">Small portable generators burn roughly 1.5–3 L/h (0.4–0.8 gal/h) at half load; a 20 lb propane tank holds about 17.8 L. Fuel items in the inventory named gasoline, propane, diesel or kerosene are summed by kind.</p>
  <p class="small">These drive the days-of-water and days-of-food countdowns on the home page. 4 L (about 1 gallon) covers drinking, cooking and basic washing; 2 L is a bare drinking minimum in cool weather. 2,000 kcal is a normal adult day; 1,500 stretches stores in a sit-tight situation; hard physical work needs 3,000+.</p>
  </div>
  <label class="wide">Location <span class="loc-row"><input name="location_name" value="${esc(s.location_name)}" placeholder="Columbus, OH · a postcode · a street address" autocomplete="off"><button type="button" class="ghost small" id="geo-lookup" title="Find the coordinates for this place">Look up</button></span></label>
  <div class="wide small" id="geo-status" role="status">${found ? `Found <b>${esc(found)}</b> and filled in the coordinates below.` : ''}</div>
  <label>Latitude <input name="lat" value="${esc(s.lat)}" inputmode="decimal" placeholder="e.g. 39.9612"></label>
  <label>Longitude <input name="lon" value="${esc(s.lon)}" inputmode="decimal" placeholder="e.g. -82.9988"></label>
  <p class="small wide">Type the place and press <b>Look up</b> (or just Save): the coordinates are found for you while the box is online. They drive the <a href="/weather">weather</a>, the dashboard's alerts and the map downloads. You can also <button type="button" class="chip" id="geo">use this device's location</button>, or long-press a spot in any map app and type the numbers.</p>
  <button type="submit">Save settings</button>
</form>

<div class="adv">
<h2 id="model">Assistant model</h2>
${!model.status.ok ? `<div class="callout warn"><strong>Ollama is not running</strong> on this box, so the Ask page is off. Install it from <a href="https://ollama.com">ollama.com</a> (the setup script does this) and start it; then come back here to pick a model.</div>` : `
<p class="small">The assistant's knowledge, tools, safety guards and household access are the same whichever model runs underneath; a bigger model just reasons better and makes fewer mistakes. This box has <b>${model.ramGB} GB</b> of memory. ${model.ramGB >= 64 ? 'It can run anything below.' : model.ramGB >= 32 ? 'Up to the 14B class is comfortable here.' : model.ramGB >= 16 ? 'The 7B–8B class is the sweet spot here.' : 'Stay with the 3B class unless you add memory.'}</p>
<form method="post" action="/settings/model" class="form">
  <div class="wide field"><span class="lbl">Installed · in use: <b>${esc(model.current)}</b>${model.status.hasModel ? '' : ' (not installed!)'}</span>
    ${model.status.models.length ? `<div class="segs">${model.status.models.map(m => `<label class="seg"><input type="radio" name="model" value="${esc(m)}" ${m === model.current ? 'checked' : ''}><span>${esc(m)}</span></label>`).join('')}</div>` : '<p class="small">No models installed yet. Pull one below.</p>'}
  </div>
  <button type="submit" name="action" value="use">Use selected</button>
  ${model.status.models.length > 1 ? `<button type="submit" name="action" value="remove" class="danger" onclick="return confirm('Delete the selected model from disk? You can pull it again while online.')">Delete selected</button>` : ''}
</form>
${model.jobs.length ? `<div class="callout">Pulling ${model.jobs.map(j => esc(j.title)).join(', ')}: progress on the <a href="/downloads">Downloads page</a>.</div>` : ''}
<table class="inv kv models">
  <thead><tr><th>Model</th><th>Needs</th><th>Download</th><th></th><th></th></tr></thead><tbody>
  ${model.recommended.map(r => { const have = model.status.models.includes(r.name); const fits = model.ramGB >= r.ram; return `<tr class="${fits ? '' : 'dim'}">
    <td><strong>${esc(r.name)}</strong>${have ? ' <span class="tag ok">installed</span>' : ''}</td><td>${r.ram} GB RAM${fits ? '' : ' · more than this box has'}</td><td>${r.disk} GB</td>
    <td class="small">${esc(r.note)}</td>
    <td>${have ? '' : `<form method="post" action="/settings/model" class="inline"><input type="hidden" name="model" value="${esc(r.name)}"><button name="action" value="pull" ${online ? '' : 'disabled'}>Pull${online ? '' : ' (offline)'}</button></form>`}</td></tr>`; }).join('')}
  </tbody></table>
<form method="post" action="/settings/model" class="form"><label>Any other Ollama model <input name="model" placeholder="e.g. mistral:7b, phi4:14b"></label><button name="action" value="pull" ${online ? '' : 'disabled'}>Pull and use</button><span class="small wide">Browse the catalogue at ollama.com/library. Bigger machine later? Just pull a bigger model here; nothing else changes.</span></form>`}

</div>
<h2 id="backup">Backup</h2>
<p class="small">Everything the household has entered, as <b>one file</b>: profiles, pets, inventory, notes, log, contacts, recipes, tasks, radio, plans, chat and photos. Keep it anywhere you keep important files: a flash drive, a laptop, a cloud drive, an email to yourself. Any Project 52 box can restore from it.</p>
<form method="post" action="/backup/download" class="form bk-form">
  <label class="wide">Passphrase (optional) <input name="passphrase" type="password" autocomplete="new-password" placeholder="Leave empty for a plain zip anyone can open"></label>
  <button type="submit">Download backup</button>
  <p class="small wide">Empty: a normal <b>.zip</b> with a readable <code>household.json</code> inside. With a passphrase: a sealed <b>.p52</b> file (AES-256) that is unreadable without it, safe to leave on a shared or cloud drive. There is no way to recover a forgotten passphrase.</p>
</form>
<form method="post" action="/settings/restore-file" class="form bk-form" enctype="multipart/form-data" onsubmit="return confirm('Replace EVERYTHING on this box with the data in this file?')">
  <label class="wide">Restore from a file <input name="file" type="file" accept=".zip,.p52,.json,application/zip" required></label>
  <label>Passphrase, if sealed <input name="passphrase" type="password" autocomplete="off"></label>
  <label>Type RESTORE <input name="confirm" placeholder="RESTORE" size="10" required autocomplete="off"></label>
  <button type="submit" class="danger">Restore</button>
  <p class="small wide">Replaces every record on this box with the file's contents. Take a backup first if there is anything here you want.</p>
</form>
<div class="tool-row"><a class="chip" href="/print" target="_blank">Open the print pack</a><a class="chip" href="/export">Copy to a flash drive</a></div>
<details class="add bk-more"><summary>Copies kept on the box, and mirroring to a second box</summary>
<p class="small">Every night the box also writes a copy to <code>data/backups/</code> (last 14 kept). A second box can mirror this one over the network, so one dead SD card does not take the family's records with it.</p>
<div class="tool-row"><form method="post" action="/settings/backup" class="inline"><button>Write a copy now</button></form></div>
${backups.local.length ? `<table class="inv kv"><thead><tr><th>Local backup</th><th>Taken</th><th>Contents</th><th></th></tr></thead><tbody>${backups.local.slice(0, 7).map(b => `<tr><td>${esc(b.file)}</td><td>${esc((b.at || '').slice(0, 16).replace('T', ' '))}</td><td class="small">${b.people ?? '?'} profiles · ${b.items ?? '?'} inventory items</td><td><form method="post" action="/settings/restore" class="inline" onsubmit="return confirm('Replace EVERYTHING on this box with this backup?')"><input type="hidden" name="file" value="${esc(b.file)}"><input name="confirm" placeholder="type RESTORE" size="12" required><button class="danger">Restore</button></form></td></tr>`).join('')}</tbody></table>` : '<p class="small">No local backups yet.</p>'}
<form method="post" action="/settings/mirror" class="form">
  <label class="wide">Mirror another box (its address) <input name="mirror_url" value="${esc(s.mirror_url || '')}" placeholder="http://p52-2.local"></label>
  <label>Its PIN, if locked <input name="mirror_pin" value="${esc(s.mirror_pin || '')}" inputmode="numeric" autocomplete="off"></label>
  <button type="submit">Save</button>${s.mirror_url ? '<button type="submit" formaction="/settings/mirror/pull">Pull now</button>' : ''}
  <p class="small wide">Pulled nightly while reachable. To mirror <i>this</i> box from another one, give the other box this box's address.</p>
</form>
</details>
${backups.mirrors.length ? `<table class="inv kv"><thead><tr><th>Mirror of</th><th>Taken</th><th>Contents</th><th></th></tr></thead><tbody>${backups.mirrors.map(b => `<tr><td>${esc(b.host || b.file)}</td><td>${esc((b.at || '').slice(0, 16).replace('T', ' '))}</td><td class="small">${b.people ?? '?'} profiles · ${b.items ?? '?'} inventory items</td><td><form method="post" action="/settings/restore" class="inline" onsubmit="return confirm('Replace EVERYTHING on this box with the other box\\'s data?')"><input type="hidden" name="file" value="mirror:${esc(b.file)}"><input name="confirm" placeholder="type RESTORE" size="12" required><button class="danger">Restore here</button></form></td></tr>`).join('')}</tbody></table>` : ''}

<div class="adv">
<h2 id="dashboard">Dashboard</h2>
<form method="post" action="/settings" class="form">
  <label class="wide">Mobile carriers to check <input name="cell_hosts" value="${esc(s.cell_hosts || '')}" placeholder="att.com, verizon.com, t-mobile.com"></label>
  <p class="small wide">The dashboard reaches each carrier's public website to show their networks are up. Use the domains of the carriers your household's phones are on, separated by commas (up to six). Alerts, earthquakes and vulnerability data come from fixed public sources and need no setup.</p>
  <button>Save</button>
</form>
<h2 id="news">News</h2>
<form method="post" action="/settings" class="form">
  <label class="wide">Your own news sources <textarea name="news_feeds" rows="3" placeholder="Local paper | https://example.com/feed&#10;County alerts | https://example.org/rss.xml">${esc(s.news_feeds || '')}</textarea></label>
  <p class="small wide">The box already follows about 50 national and world feeds (see <a href="/news">News</a>) plus a "Near you" search for the saved location. Add any RSS or Atom address here, one per line as <i>Name | URL</i>: the local paper, the county emergency office, a school district. Most sites have one at /feed or /rss.</p>
  <button>Save</button>
</form>
</div>

<div class="adv">
<h2 id="sync">Content sync</h2>
<form method="post" action="/settings" class="form">
  <input type="hidden" name="sync_form" value="1">
  <label class="wide">GitHub repository this box pulls from <input name="repo" value="${esc(s.repo || s.repo_detected || '')}" placeholder="ae4021ff/project-52"></label>
  <label>Branch <input name="branch" value="${esc(s.branch)}"></label>
  <label class="chk wide"><input type="checkbox" name="auto_sync" value="1" ${s.auto_sync !== '0' ? 'checked' : ''}> Fetch new guides and recipes automatically whenever the box is online</label>
  <button type="submit">Save</button>
  <p class="small wide">Content you've edited on this box is never overwritten by a sync. App updates are on the <a href="/update">Update page</a>: one button, and the box restarts itself.</p>
</form>

<h2>Connect &amp; download</h2>
<div class="status-row">
  <span class="dot ${online ? 'on' : 'off'}"></span>
  <span>${online ? 'This box can reach the internet right now.' : 'This box is offline right now.'}</span>
  <a class="w-btn small" href="/downloads">Open the download manager →</a>
</div>
<p class="small">Archives, maps for your region and climate data are fetched from the download manager when the box has a connection, then stay on the box forever. Plug an ethernet cable into the Pi or join it to your home Wi-Fi to download; it doesn't need the internet afterwards.</p>

${wifiCard(s, wifi)}
<h2 id="lock">Lock</h2>
<p class="small">Optional. With a PIN set, every device must enter it once before seeing anything on the box. Worth it if the box runs its own Wi-Fi where neighbours could join. There is no recovery: if everyone forgets it, delete the <code>pin</code> row from <code>data/p52.db</code> or reset the box from the command line.</p>
${s.pin ? `<form method="post" action="/settings/pin" class="form row"><span class="small">A PIN is set. Devices stay unlocked for a year or until the browser clears cookies.</span><button name="clear" value="1" class="danger">Remove PIN</button></form>`
: `<form method="post" action="/settings/pin" class="form"><label>New PIN (4–8 digits) <input name="pin" inputmode="numeric" pattern="[0-9]{4,8}" required autocomplete="off"></label><label>Again <input name="pin2" inputmode="numeric" pattern="[0-9]{4,8}" required autocomplete="off"></label><button type="submit">Set PIN</button></form>`}

<h2>About this box</h2>
<table class="inv kv">
  <tr><td>Guide articles</td><td>${stats.pages}</td></tr>
  <tr><td>Library archives</td><td>${stats.archives} · ${stats.documents.toLocaleString()} documents</td></tr>
  <tr><td>Search index</td><td>${stats.index.docs.toLocaleString()} entries${stats.index.job.running ? ' · indexing ' + esc(stats.index.job.archive) : ''}</td></tr>
  <tr><td>Local model</td><td>${stats.llm ? 'ready · ' + esc(model.current) : 'not running'}</td></tr>
  <tr><td>Host</td><td>${esc(stats.host)}</td></tr>
</table>
<p><a href="/export">Export to a drive or download your data →</a></p>

<h2 class="danger-h">Danger zone</h2>
<div class="danger-box">
  <p><strong>Reset this box.</strong> Permanently deletes every family profile and photo, all medications, inventory, contacts, recipes, notes and the log. Guide articles, the library and files are kept. There is no undo. <a href="/export">Export first</a> if there is any chance you want this back.</p>
  <form method="post" action="/settings/reset" class="form reset-form">
    <label class="wide">Type RESET to confirm <input name="confirm" autocomplete="off" spellcheck="false" placeholder="RESET"></label>
    <label class="wide chk"><input type="checkbox" name="settings" value="1"> also clear these settings</label>
    <button type="submit" class="danger-btn">Erase household data</button>
  </form>
</div>
</div>
</div>
<script>
(function () {
  const box = document.getElementById('sset'), radios = [...document.querySelectorAll('input[name=smode]')], hint = document.getElementById('mode-hint');
  const HINT = { simple: 'The essentials. Advanced adds the assistant model, Wi-Fi hotspot, lock, mirroring, rationing figures and the reset.', advanced: 'Everything. Switch back to Simple to hide the rarely used parts.' };
  const set = (m, remember) => { box.className = m; radios.forEach(r => r.checked = r.value === m); hint.textContent = HINT[m]; if (remember) { try { localStorage.setItem('p52:settings-mode', m); } catch (e) {} } };
  let m = 'simple'; try { m = localStorage.getItem('p52:settings-mode') || 'simple'; } catch (e) {}
  const target = location.hash && document.querySelector(location.hash);
  if (target && target.closest('.adv')) m = 'advanced';                      // a link straight to an advanced section opens it
  if (location.search.includes('mode=advanced')) m = 'advanced';
  set(m, false);
  if (target) setTimeout(() => target.scrollIntoView(), 0);
  radios.forEach(r => r.addEventListener('change', () => set(r.value, true)));
})();
(() => {
  const status = document.getElementById('geo-status'), lat = document.querySelector('[name=lat]'), lon = document.querySelector('[name=lon]'), loc = document.querySelector('[name=location_name]');
  const say = (html, bad) => { if (status) { status.innerHTML = html; status.className = 'wide small' + (bad ? ' bad' : ''); } };
  const fill = r => { lat.value = r.lat.toFixed(4); lon.value = r.lon.toFixed(4); say('Found <b>' + esc(r.name) + '</b> (' + esc(r.source) + '). Coordinates filled in; press Save.'); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let last = '';
  const lookup = async () => {
    const q = loc.value.trim(); if (q.length < 2) return say('Type a town, a postcode or an address first.', true);
    say('Looking up ' + esc(q) + '…');
    try {
      const r = await fetch('/api/geocode?q=' + encodeURIComponent(q)); const j = await r.json();
      if (!r.ok) return say(esc(j.error || 'Lookup failed.'), true);
      if (!j.results.length) return say('Nothing found for ' + esc(q) + '. Try adding the region or country, or type the coordinates.', true);
      fill(j.results[0]); last = q;
      if (j.results.length > 1) status.innerHTML += '<br>Not it? ' + j.results.slice(1, 5).map((x, i) => '<button type="button" class="chip" data-i="' + (i + 1) + '">' + esc(x.name.length > 60 ? x.name.slice(0, 57) + '…' : x.name) + '</button>').join(' ');
      status.querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', () => fill(j.results[Number(b.dataset.i)])));
    } catch (e) { say('Could not reach the lookup service. Is the box online?', true); }
  };
  document.getElementById('geo-lookup')?.addEventListener('click', lookup);
  loc?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); lookup(); } });
  loc?.addEventListener('change', () => { if (loc.value.trim().length >= 2 && (!lat.value || !lon.value) && loc.value.trim() !== last) lookup(); });
  document.getElementById('geo')?.addEventListener('click', () => {
    // Browsers only hand out a device's position to https pages and to localhost. This box is usually plain http on the
    // home network, so the prompt never appears there; say so instead of failing silently.
    if (!window.isSecureContext || !navigator.geolocation) return say('This browser will not share the device\\'s location with a plain <code>http://</code> address (only https or localhost get the prompt). Type the town above and press <b>Look up</b> instead.', true);
    say('Asking the browser for this device\\'s location…');
    navigator.geolocation.getCurrentPosition(p => { lat.value = p.coords.latitude.toFixed(4); lon.value = p.coords.longitude.toFixed(4); say('Coordinates filled in from this device (±' + Math.round(p.coords.accuracy) + ' m). Press Save.'); },
      err => say(err.code === 1 ? 'The browser blocked the request. Allow location for this site in its address-bar settings, or type the town and press Look up.' : err.code === 3 ? 'Timed out waiting for a position. Try again, or type the town and press Look up.' : 'No position available on this device. Type the town and press Look up.', true),
      { enableHighAccuracy: false, timeout: 20000, maximumAge: 600000 });
  });
})();
</script>`;
}

export function resetDonePage() {
  return `<h1>Reset complete</h1><p class="lede">Household data has been erased. The guides, library and files are untouched.</p><p><a href="/people">Start fresh with a family profile →</a></p>`;
}

export function downloadsPage({ online, catalog, installed, partial, jobs, packs, haveTool, haveLibs, settings: s, humanSize, q, results, syncState, regions, maps = [] }) {
  const row = (e, title, blurb) => {
    const have = installed.has(e.name), part = partial.has(e.name), active = jobs.find(j => j.kind === 'zim' && j.state !== 'done' && j.state !== 'failed' && j.state !== 'cancelled' && j.title === (title || e.name));
    return `<li class="dl-row">
      <div><strong>${esc(title || e.name)}</strong><span>${esc(blurb || e.file || '')}</span></div>
      <em>${e.bytes ? humanSize(e.bytes) : '?'}${e.date ? ' · ' + esc(e.date) : ''}</em>
      ${have ? '<span class="tag ok">on the box</span>' : active ? '<span class="tag">queued</span>' : `<form method="post" action="/downloads/zim" class="inline"><input type="hidden" name="name" value="${esc(e.name)}"><button ${online ? '' : 'disabled'}>${part ? 'Resume' : 'Download'}</button></form>`}
    </li>`;
  };
  const byName = new Map((catalog?.entries || []).map(e => [e.name, e]));
  const lookup = name => byName.get(name) || [...byName.values()].find(e => e.name.startsWith(name + '_')) || { name };   // some builds carry a date suffix in the name
  const packRows = packs.filter(p => !p.group).map(p => row(lookup(p.name), p.title, p.blurb)).join('');
  const petRows = packs.filter(p => p.group === 'pets').map(p => row(lookup(p.name), p.title, p.blurb)).join('');
  const active = jobs.filter(j => j.state === 'running' || j.state === 'queued');
  const recent = jobs.filter(j => !(j.state === 'running' || j.state === 'queued')).slice(0, 8);
  const jobRow = j => `<li class="job-row ${j.state}" data-id="${j.id}">
    <div><strong>${esc(j.title)}</strong><span class="small">${j.state === 'running' ? (j.total > 1 ? `${humanSize(j.done)} of ${humanSize(j.total)} · ${Math.round(j.done / j.total * 100)}%` : esc(j.note || 'working…')) : esc(j.state) + (j.error ? ' · ' + esc(j.error) : '')}</span>
      ${j.state === 'running' && j.total > 1 ? `<div class="bar"><div style="width:${Math.round(j.done / j.total * 100)}%"></div></div>` : ''}</div>
    ${j.state === 'running' || j.state === 'queued' ? `<form method="post" action="/downloads/cancel/${j.id}" class="inline"><button class="danger">Cancel</button></form>` : ''}
  </li>`;
  return `
<h1>Downloads</h1>
<p class="small">Looking for the simple app update? It's at <a href="/update">Update</a>. This page is the advanced view: library archives, maps, models, and content sync.</p>
<p class="lede">Put the box online, pick what to keep, go offline again. Everything downloaded here stays on the box.</p>
<div class="status-row">
  <span class="dot ${online ? 'on' : 'off'}"></span>
  <span>${online ? 'Online. Downloads will work.' : 'Offline. Connect the box to a network with internet, then reload this page.'}</span>
  <span class="small">${catalog ? 'Catalog from ' + esc(catalog.at.slice(0, 10)) + ' · ' + catalog.entries.length.toLocaleString() + ' archives' : 'No catalog yet'}</span>
  <form method="post" action="/downloads/catalog" class="inline"><button ${online ? '' : 'disabled'}>Refresh catalog</button></form>
</div>

<h2>Latest guides &amp; recipes from GitHub</h2>
${syncState && syncState.repo ? `
<div class="sync-box" id="sync" data-online="${online ? 1 : 0}">
  <div class="status-row">
    <span class="small">Repository <b>${esc(syncState.repo)}</b> · branch <b>${esc(syncState.branch)}</b> · ${syncState.auto ? 'checks automatically every 6 hours while online' : 'automatic checks off'}</span>
  </div>
  <p class="small">On this box: ${syncState.lastSha ? `<code>${esc(syncState.lastSha.slice(0, 7))}</code> from ${esc(syncState.lastAt.slice(0, 16).replace('T', ' '))} — ${esc(syncState.lastResult)}` : 'nothing synced yet (the guides shipped with the install)'}. <span id="sync-latest">${online ? 'Checking GitHub…' : 'Offline: serving the cached copy.'}</span></p>
  ${syncState.localEdits.length ? `<p class="small">Kept your local edits to: ${syncState.localEdits.map(esc).join(', ')}. Use “Force” to replace them with the GitHub versions.</p>` : ''}
  <div class="chips">
    <form method="post" action="/downloads/sync" class="inline"><button ${online ? '' : 'disabled'}>Update guides &amp; recipes</button></form>
    <form method="post" action="/downloads/sync" class="inline"><input type="hidden" name="force" value="1"><button class="danger" ${online ? '' : 'disabled'} title="Overwrites files you edited locally">Force</button></form>
    ${syncState.isClone ? `<form method="post" action="/downloads/gitpull" class="inline" onsubmit="return confirm('Pull the latest app code and restart the box?')"><button ${online ? '' : 'disabled'}>Update the app (git pull + restart)</button></form>` : '<span class="small">App code updates: this install isn\'t a git clone, so replace the folder to update the code.</span>'}
  </div>
</div>
<script>(function(){ const el = document.getElementById('sync'); if (!el || el.dataset.online !== '1') return; fetch('/api/sync').then(r => r.json()).then(j => { const t = document.getElementById('sync-latest'); if (!t) return; if (j.latest && j.latest.error) t.textContent = 'GitHub: ' + j.latest.error; else if (j.latest) t.innerHTML = (j.lastSha === j.latest.sha ? 'Up to date with GitHub.' : '<b>Newer content on GitHub</b> (' + j.latest.date.slice(0, 10) + ': ' + j.latest.message.replace(/</g, '&lt;') + ').'); }).catch(() => {}); })();</script>`
: `<div class="callout">Tell the box which GitHub repository it came from in <a href="/settings">Settings → Updates</a> and it will fetch the latest guides and recipes whenever it has a connection, then serve them offline.</div>`}

${active.length || recent.length ? `<h2>Activity</h2><ul class="jobs" id="jobs" data-active="${active.length ? 1 : 0}">${[...active, ...recent].map(jobRow).join('')}</ul>` : ''}

<h2>Starter packs</h2>
<p class="small">The references most households want. Sizes are what they'll take on the drive.</p>
<ul class="dl-list">${packRows}</ul>

<h2 id="pets">Pet resources</h2>
<p class="small">For the animals on the <a href="/people#pets">Family page</a>. Small archives: veterinary reference and practical pet-care answers. The built-in <a href="/medical/pet-first-aid">Pet first aid</a> guide is always on the box.</p>
<ul class="dl-list">${petRows}</ul>

<h2>Find more</h2>
<form method="get" action="/downloads" class="search big"><input type="search" name="q" value="${esc(q || '')}" placeholder="Search the Kiwix catalog: wikipedia, medicine, gardening, electronics, cooking…"><button ${catalog ? '' : 'disabled'}>Search</button></form>
${q ? (results.length ? `<ul class="dl-list">${results.map(e => row(e, describeName(e.name), `${e.dir} · ${e.file}`)).join('')}</ul>` : '<p class="empty">Nothing in the catalog matches. Try a shorter word, or refresh the catalog.</p>') : ''}

<h2 id="maps">Maps</h2>
<p class="small">Street-level vector maps with every road name, extracted from the OpenStreetMap planet and stored as one file each in <code>files/maps/</code>. Take a whole state or country, a radius around home, or any box you draw. Sizes are rough; cities are denser than countryside.</p>
<div class="tool-row">
  <span class="tag ${haveTool ? 'ok' : ''}">${haveTool ? 'extraction tool installed' : 'extraction tool missing'}</span>
  ${haveTool ? '' : `<form method="post" action="/downloads/tool" class="inline"><button ${online ? '' : 'disabled'}>Install tool</button></form>`}
  <span class="tag ${haveLibs ? 'ok' : ''}">${haveLibs ? 'map viewer installed' : 'map viewer missing'}</span>
  ${haveLibs ? '' : `<form method="post" action="/downloads/maplibs" class="inline"><button ${online ? '' : 'disabled'}>Install viewer</button></form>`}
  ${maps.length ? `<span class="small">${maps.length} map${maps.length > 1 ? 's' : ''} on the box · <a href="/maps">open</a></span>` : ''}
</div>
<form method="post" action="/downloads/map" class="form map-form" id="mapform">
  <div class="segs wide">
    <label class="seg"><input type="radio" name="mode" value="region" checked><span>Whole state or country</span></label>
    <label class="seg"><input type="radio" name="mode" value="radius" ${s.lat === '' ? 'disabled' : ''}><span>Around home</span></label>
    <label class="seg"><input type="radio" name="mode" value="box"><span>Custom box</span></label>
  </div>
  <label class="wide mode-region">Region <select name="region">${regions.GROUPS.map(g => `<optgroup label="${esc(g.name)}">${g.items.map(([name, ...box]) => `<option value="${regions.slug(name)}">${esc(name)} · about ${humanSize(regions.estimateBytes(box))}</option>`).join('')}</optgroup>`).join('')}</select></label>
  <label class="mode-radius">Radius <select name="radius">${[[25, 'the town'], [50, 'the county'], [150, 'the region'], [400, 'several states']].map(([r, t]) => `<option value="${r}" ${r === 50 ? 'selected' : ''}>${r} km · ${t}${s.lat !== '' ? ' · about ' + humanSize(regions.estimateBytes(regions.boxAround(Number(s.lat), Number(s.lon), r))) : ''}</option>`).join('')}</select></label>
  <label class="mode-box">West (lon) <input name="west" inputmode="decimal" placeholder="-90.42"></label>
  <label class="mode-box">South (lat) <input name="south" inputmode="decimal" placeholder="41.70"></label>
  <label class="mode-box">East (lon) <input name="east" inputmode="decimal" placeholder="-82.41"></label>
  <label class="mode-box">North (lat) <input name="north" inputmode="decimal" placeholder="48.31"></label>
  <label>Detail <select name="maxzoom"><option value="14" selected>Full street detail</option><option value="12">Towns and main roads (¼ the size)</option><option value="10">Overview only (tiny)</option></select></label>
  <label>File name <input name="name" placeholder="optional"></label>
  <button ${online && haveTool ? '' : 'disabled'}>Extract map</button>
  ${!online ? '<span class="small wide">Extraction needs an internet connection.</span>' : ''}
</form>
<p class="small">Whole states take a while: the tool streams only the tiles inside the box from a planet file of about 120 GB, so an hour or more for a large state is normal. Interrupted extracts restart from the beginning. ${s.lat === '' ? 'Set your location in <a href="/settings">Settings</a> to enable the around-home option.' : ''}</p>
<script>
(function(){ const f = document.getElementById('mapform'); if (!f) return;
  const show = () => { const m = f.querySelector('input[name=mode]:checked').value; for (const k of ['region','radius','box']) f.querySelectorAll('.mode-' + k).forEach(el => el.style.display = k === m ? '' : 'none'); };
  f.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', show)); show(); })();
</script>

<h2>Climate data</h2>
${s.lat === '' ? `<div class="callout">Set your location in <a href="/settings">Settings</a> first.</div>` : `
<p class="small">Ten years of daily weather history for your coordinates, boiled down to month-by-month expectations for the <a href="/weather">Weather page</a>. About 1 MB.</p>
<form method="post" action="/downloads/climate" class="inline"><button ${online ? '' : 'disabled'}>${s.climate ? 'Refresh climate data' : 'Download climate data'}</button></form>
${s.climate ? `<span class="small"> · last fetched ${esc(JSON.parse(s.climate).at.slice(0, 10))}</span>` : ''}`}
<script>
(function(){ const el = document.getElementById('jobs'); if (!el || el.dataset.active !== '1') return;
  setInterval(async () => { const js = await (await fetch('/api/downloads')).json(); const anyActive = js.some(j => j.state === 'running' || j.state === 'queued');
    for (const j of js) { const li = el.querySelector('[data-id="' + j.id + '"]'); if (!li) continue; const sm = li.querySelector('.small'); const bar = li.querySelector('.bar div');
      if (j.state === 'running') { sm.textContent = j.total > 1 ? human(j.done) + ' of ' + human(j.total) + ' · ' + Math.round(j.done / j.total * 100) + '%' : (j.note || 'working…'); if (bar) bar.style.width = Math.round(j.done / j.total * 100) + '%'; }
      else if (!li.classList.contains(j.state)) location.reload(); }
    if (!anyActive) location.reload(); }, 1500);
  function human(n) { const u = ['B','KB','MB','GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return n.toFixed(i ? 1 : 0) + ' ' + u[i]; }
})();
</script>`;
}
function describeName(name) { return name.split('_').map((p, i) => i === 0 ? p[0].toUpperCase() + p.slice(1) : p).join(' · '); }

export function weatherPage({ s, climate, u, sun, notes, MONTHS, today }) {
  if (!climate) return `
<h1>Weather</h1>
<p class="lede">Month-by-month expectations for where this box lives: temperatures, rain and snow, frost, daylight. Useful for planning fuel, water and when to expect trouble.</p>
<div class="callout">${s.lat === '' ? 'Set your location in <a href="/settings">Settings</a>, then' : 'No climate data on the box yet:'} fetch it once from the <a href="/downloads">download manager</a> while online. ${s.lat !== '' ? 'Daylight hours below are computed offline from your coordinates already.' : ''}</div>
${s.lat === '' ? '' : sunTable(sun, MONTHS, today)}`;
  const n = climate.normals;
  const annual = { precip: n.reduce((a, m) => a + m.precip, 0), snow: n.reduce((a, m) => a + m.snow, 0), frost: n.reduce((a, m) => a + m.frostDays, 0), hot: n.reduce((a, m) => a + m.hotDays, 0) };
  const coldest = n.reduce((b, m, i) => m.tmin < n[b].tmin ? i : b, 0), hottest = n.reduce((b, m, i) => m.tmax > n[b].tmax ? i : b, 0);
  // Heating season may wrap the year end: find the longest frost-free run, the season is everything else.
  const frosty = n.map(m => m.frostDays >= 3);
  let bestStart = -1, bestLen = 0;
  for (let st = 0; st < 12; st++) { if (frosty[st]) continue; let len = 0; while (len < 12 && !frosty[(st + len) % 12]) len++; if (len > bestLen) { bestLen = len; bestStart = st; } }
  const seasonStart = bestLen === 12 ? -1 : (bestStart + bestLen) % 12, seasonEnd = bestLen === 12 ? -1 : (bestStart + 11) % 12;
  const frostMonths = seasonStart < 0 ? [] : [seasonStart, seasonEnd];
  return `
<h1>Weather</h1>
<p class="lede">What a typical year looks like at <b>${esc(s.location_name || climate.lat + ', ' + climate.lon)}</b>, from ${climate.years} years of daily records. Elevation ${u.m(climate.elevation)}.</p>
<section class="w-stats">
  <div><b>${u.temp(n[coldest].tmin)}</b><span>typical ${MONTHS[coldest]} low</span></div>
  <div><b>${u.temp(n[hottest].tmax)}</b><span>typical ${MONTHS[hottest]} high</span></div>
  <div><b>${Math.round(annual.frost)}</b><span>frost nights / year</span></div>
  <div><b>${Math.round(annual.hot)}</b><span>days ≥ ${u.temp(30)}</span></div>
  <div><b>${u.mm(annual.precip)}</b><span>rain + melt / year</span></div>
  <div><b>${u.cm(annual.snow)}</b><span>snowfall / year</span></div>
</section>
<table class="inv weather">
<thead><tr><th>Month</th><th>High</th><th>Low</th><th>Record</th><th>Rain</th><th>Snow</th><th>Frost nights</th><th>Daylight</th><th>What to expect</th></tr></thead>
<tbody>${n.map((m, i) => `<tr class="${i === today.getMonth() ? 'now' : ''}">
  <td><strong>${MONTHS[i]}</strong></td><td>${u.temp(m.tmax)}</td><td>${u.temp(m.tmin)}</td><td class="small">${u.temp(m.recLo)} / ${u.temp(m.recHi)}</td>
  <td>${u.mm(m.precip)}</td><td>${m.snow >= 1 ? u.cm(m.snow) : '—'}</td><td>${Math.round(m.frostDays) || '—'}</td>
  <td>${sun[i].daylight.toFixed(1)} h</td><td class="small">${notes[i].map(esc).join(' ')}</td></tr>`).join('')}</tbody></table>
<p class="small">Temperatures are averages of daily highs and lows; "record" is the lowest and highest seen in the period. Daylight is computed from your coordinates for the 15th of each month. Mid-month sunrise/sunset in local time: ${sunTimesLine(sun, MONTHS, climate.timezone)}</p>
<h2>Planning notes</h2>
<ul>
  <li><strong>Heating season:</strong> ${frostMonths.length ? MONTHS[frostMonths[0]] + ' to ' + MONTHS[frostMonths[1]] + ' (' + (12 - bestLen) + ' months). Have fuel in by ' + MONTHS[(frostMonths[0] + 11) % 12] + '.' : 'no regular frost; heating is a comfort, not a survival, issue.'}</li>
  <li><strong>Water:</strong> ${annual.precip >= 600 ? 'enough rain for roof collection most of the year.' : 'rain collection is marginal; storage matters more.'} Driest month: ${MONTHS[n.reduce((b, m, i) => m.precip < n[b].precip ? i : b, 0)]}.</li>
  <li><strong>Heat:</strong> ${annual.hot >= 20 ? 'expect a real heat season; see <a href="/medical/heat-and-cold-illness">Heat & Cold Illness</a>.' : annual.hot >= 3 ? 'occasional hot spells.' : 'heat is rarely a danger here.'}</li>
  <li><strong>Darkness:</strong> shortest day gives ${Math.min(...sun.map(x => x.daylight)).toFixed(1)} h of light, longest ${Math.max(...sun.map(x => x.daylight)).toFixed(1)} h. Lighting and battery needs follow that curve.</li>
</ul>`;
}
function sunTable(sun, MONTHS, today) {
  return `<table class="inv"><thead><tr><th>Month</th><th>Daylight (15th)</th></tr></thead><tbody>${sun.map((x, i) => `<tr class="${i === today.getMonth() ? 'now' : ''}"><td>${MONTHS[i]}</td><td>${x.daylight.toFixed(1)} h</td></tr>`).join('')}</tbody></table>`;
}
function sunTimesLine(sun, MONTHS, tz) {
  const fmt = min => { if (min == null) return '—'; const d = new Date(Date.UTC(2000, 0, 1, 0, Math.round(min))); try { return d.toLocaleTimeString('en-GB', { timeZone: tz || 'UTC', hour: '2-digit', minute: '2-digit' }); } catch { return `${Math.floor(min / 60) % 24}:${String(Math.round(min % 60)).padStart(2, '0')} UTC`; } };
  return sun.map((x, i) => `${MONTHS[i].slice(0, 3)} ${fmt(x.riseUTC)}–${fmt(x.setUTC)}`).join(' · ');
}


export function favoritesPage(list) {
  const groups = {};
  for (const f of list) (groups[f.kind || 'Other'] ||= []).push(f);
  return `
<h1>★ Favorites</h1>
<p class="lede">Pages anyone in the house starred. Tap the star at the top of any page to add it.</p>
${list.length ? Object.entries(groups).map(([k, items]) => `<p class="eyebrow">${esc(k)}</p><ul class="articles">${items.map(f => `
  <li class="favrow"><a href="${esc(f.url)}"><strong>${esc(f.title)}</strong><span>${esc(f.url)}</span></a>
    <form method="post" action="/favorites/toggle" class="inline"><input type="hidden" name="url" value="${esc(f.url)}"><input type="hidden" name="title" value="${esc(f.title)}"><button class="danger" title="Remove">✕</button></form></li>`).join('')}</ul>`).join('')
: '<p class="empty">Nothing starred yet.</p>'}`;
}


// ---- Update page: plain language, one button ----
export function updatePage({ isClone, version, record, repo, branch, running, justUpdated, job }) {
  const nice = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? esc(iso) : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }); };
  const now = version ? `<p class="upd-now small">This box is on the version from <b>${nice(version.date)}</b>${version.subject ? `: ${esc(version.subject)}` : ''}.</p>` : '';
  let card;
  if (!isClone) card = `<div class="upd-card"><h2>This copy can't update itself</h2><p>It wasn't installed from GitHub with git, so there is nothing to pull from. To update, replace the folder with a fresh download and keep your <code>data/</code> and <code>files/</code> folders.</p></div>`;
  else if (justUpdated) card = `<div class="upd-card ok"><div class="upd-icon">✓</div><h2>Updated successfully</h2><p>You're now on the version from <b>${nice(version?.date)}</b>. Everything else on the box is just as you left it.</p><p><a class="upd-btn secondary" href="/guide">Back to the guide</a></p></div>`;
  else if (running || (job && (job.state === 'running' || job.state === 'queued'))) card = `<div class="upd-card busy" id="upd-busy"><div class="upd-spin" aria-hidden="true"></div><h2>Updating…</h2><p>Fetching the new version. The box restarts on its own when it's done, and this page comes back by itself. It usually takes under a minute.</p></div>`;
  else card = `<div class="upd-card" id="upd-check"><div class="upd-spin" aria-hidden="true"></div><h2>Checking for updates…</h2><p class="small">Asking GitHub whether there is a newer version.</p></div>`;
  return `
<section class="upd" id="upd" data-mode="${!isClone ? 'static' : justUpdated ? 'done' : running || (job && (job.state === 'running' || job.state === 'queued')) ? 'running' : 'check'}">
  <p class="eyebrow">Updates</p>
  <h1>Keep the box current</h1>
  ${card}
  ${now}
  <details class="upd-adv">
    <summary>Advanced</summary>
    <ul class="small">
      <li>Source: <b>${esc(repo || 'not set')}</b>, branch <b>${esc(branch)}</b> (change in <a href="/settings">Settings → Updates</a>).</li>
      <li>${record.at ? `Last app update: ${nice(record.at)}${record.to ? ` to <code>${esc(record.to.slice(0, 7))}</code>` : ''}.` : 'This box has not updated itself yet.'}${version ? ` Current commit <code>${esc(version.sha.slice(0, 7))}</code>.` : ''}</li>
      <li>Guides and recipes refresh on their own every six hours while online. Library archives, maps, and the model are on the <a href="/downloads">Downloads</a> page.</li>
      <li>From a terminal: <code>git pull --ff-only</code> in the app folder, then restart the service.</li>
      ${job && job.state === 'failed' ? `<li>Last attempt failed: <code>${esc(job.error || 'unknown error')}</code></li>` : ''}
    </ul>
  </details>
</section>
<script>
(function () {
  const root = document.getElementById('upd'); const mode = root.dataset.mode; if (mode === 'static' || mode === 'done') return;
  const nice = iso => { const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const card = html => { const old = root.querySelector('.upd-card'); old.outerHTML = html; };
  const fail = (msg, canRetry) => card('<div class="upd-card bad"><div class="upd-icon">!</div><h2>The update didn\\'t go through</h2><p>' + esc(msg) + '</p><p>' + (canRetry ? '<form method="post" action="/update/run" class="inline"><button class="upd-btn">Try again</button></form> ' : '') + '<a class="upd-btn secondary" href="/update">Check again</a></p><p class="small">The box still works exactly as before. If it keeps failing, open <b>Advanced</b> below.</p></div>');
  if (mode === 'running') {
    let misses = 0;
    const poll = () => fetch('/api/update', { cache: 'no-store' }).then(r => r.json()).then(j => {
      if (j.job && (j.job.state === 'running' || j.job.state === 'queued')) return setTimeout(poll, 2000);
      if (j.job && j.job.state === 'failed') return fail(j.job.error || 'unknown error', true);
      if (j.job && j.job.state === 'done' && /already current/.test(j.job.note || '')) return location.replace('/update');
      if (j.uptime < 120 || misses) return location.replace('/update?done=1');     // the box came back on the new version
      setTimeout(poll, 2000);
    }).catch(() => { misses++; if (misses > 90) return fail('The box did not come back within three minutes. Give it a moment and reload this page.', false); setTimeout(poll, 2000); });
    setTimeout(poll, 1500); return;
  }
  // mode === 'check'
  fetch('/api/update?check=1', { cache: 'no-store' }).then(r => r.json()).then(j => {
    if (!j.online) return card('<div class="upd-card"><div class="upd-icon">⌁</div><h2>No internet right now</h2><p>Updates need a connection. The box keeps working offline, and you can check again any time it is back online.</p><p><a class="upd-btn secondary" href="/update">Check again</a></p></div>');
    if (!j.check || j.check.error) return fail((j.check && j.check.error) || 'Could not reach GitHub.', false);
    if (!j.check.behind) return card('<div class="upd-card ok"><div class="upd-icon">✓</div><h2>You\\'re up to date</h2><p>Checked just now. The newest version is from <b>' + esc(nice(j.check.latest.date)) + '</b>, and that is what this box is running.</p><p><a class="upd-btn secondary" href="/update">Check again</a></p></div>');
    const n = j.check.behind, list = (j.check.changes || []).slice(0, 5).map(c => '<li>' + esc(c) + '</li>').join('');
    card('<div class="upd-card new"><div class="upd-icon">↑</div><h2>A new version is available</h2><p>' + n + ' change' + (n === 1 ? '' : 's') + ' since this box was last updated, newest from <b>' + esc(nice(j.check.latest.date)) + '</b>.</p>' + (list ? '<ul class="upd-changes small">' + list + (n > 5 ? '<li>…and ' + (n - 5) + ' more</li>' : '') + '</ul>' : '') + '<form method="post" action="/update/run"><button class="upd-btn">Update now</button></form><p class="small">Takes about a minute. The box restarts itself and comes right back; your records are untouched.</p></div>');
  }).catch(() => fail('Could not check for updates.', false));
})();
</script>`;
}

// ---- Local messaging ----
export function messagesJoinPage({ error = '', name = '', mode = 'join', count = 0 } = {}) {
  const join = mode !== 'login';
  return `
<section class="msg-join">
  <div class="msg-join-card">
    <p class="eyebrow">Chat on this box</p>
    <h1>${join ? 'Pick a name' : 'Welcome back'}</h1>
    <p class="lede">Private messages between people on this Wi-Fi, and a family board everyone can read. It all stays on the box.${count ? ` <b>${count}</b> ${count === 1 ? 'person is' : 'people are'} here.` : ''}</p>
    ${error ? `<p class="callout warn">${esc(error)}</p>` : ''}
    <form method="post" action="/messages/${join ? 'join' : 'login'}" class="msg-form">
      <label>Name<input name="name" value="${esc(name)}" maxlength="24" autocomplete="nickname" autocapitalize="words" required autofocus placeholder="e.g. Sam"></label>
      <label>PIN <small>${join ? '4 to 8 digits, so nobody else can use your name' : 'the one you chose'}</small><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="${join ? 'new-password' : 'current-password'}" required placeholder="••••"></label>
      <button type="submit">${join ? 'Start chatting' : 'Sign in'}</button>
    </form>
    <p class="small">${join ? 'Already have a name here? <a href="/messages?mode=login">Sign in</a>.' : 'New here? <a href="/messages?mode=join">Pick a name</a>.'}</p>
  </div>
</section>`;
}

export function messagesPage(me) {
  return `
<div class="msg-app" id="msg" data-me="${me.id}" data-name="${esc(me.name)}">
  <aside class="msg-list" id="msg-list">
    <header class="msg-list-head">
      <h1>Chat</h1>
      <details class="msg-me">
        <summary title="You">${esc(me.name)} ▾</summary>
        <div class="msg-me-menu">
          <form method="post" action="/messages/pin" class="msg-form compact">
            <label>Current PIN<input name="old" type="password" inputmode="numeric" maxlength="8" required></label>
            <label>New PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" required></label>
            <button type="submit">Change PIN</button>
          </form>
          <form method="post" action="/messages/logout"><button type="submit" class="ghost">Sign out on this device</button></form>
          <form method="post" action="/messages/leave" onsubmit="return confirm('Delete your name and every message you sent or received? This cannot be undone.')"><input type="hidden" name="confirm" value="yes"><button type="submit" class="ghost danger">Delete my name and messages</button></form>
        </div>
      </details>
    </header>
    <nav class="msg-threads" id="msg-threads" aria-label="Conversations"></nav>
    <p class="msg-hint small">Everyone who opens <b>Chat</b> on this Wi-Fi and picks a name shows up here.</p>
  </aside>
  <section class="msg-thread" id="msg-thread" hidden>
    <header class="msg-thread-head">
      <button class="msg-back" id="msg-back" aria-label="Back to conversations">‹</button>
      <div class="msg-who"><b id="msg-title">—</b><span id="msg-sub" class="small"></span></div>
    </header>
    <div class="msg-scroll" id="msg-scroll"><button class="msg-more" id="msg-more" hidden>Earlier messages</button><div class="msg-log" id="msg-log"></div></div>
    <form class="msg-compose" id="msg-compose" autocomplete="off">
      <textarea id="msg-input" rows="1" placeholder="Message" enterkeyhint="send" aria-label="Message"></textarea>
      <button type="submit" id="msg-send" aria-label="Send">➤</button>
    </form>
  </section>
  <section class="msg-empty" id="msg-empty"><p>Pick a conversation.</p></section>
</div>`;
}

export function loginPage(wrong, next = '/guide') {
  return `
<main class="welcome lock">
  <section class="w-hero">
    ${MARK_SVG(72, 'w-mark')}
    <h1 style="font-size:2.4rem">Project <span>52</span></h1>
    <p>This box is locked. Enter the household PIN.</p>
    <form method="post" action="/login" class="pinform">
      <input type="hidden" name="next" value="${esc(next)}">
      <input name="pin" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" autofocus placeholder="PIN" aria-label="PIN">
      <button class="w-btn primary">Unlock</button>
    </form>
    ${wrong ? '<p class="small" style="color:#e07a6a">Wrong PIN.</p>' : ''}
  </section>
</main>`;
}

export function radioPage(list, { kinds, presets, imported }) {
  const groups = {};
  for (const r of list) (groups[r.kind] ||= []).push(r);
  const order = Object.keys(kinds);
  const sel = (name, cur) => `<select name="${name}">${order.map(k => `<option value="${k}" ${cur === k ? 'selected' : ''}>${kinds[k]}</option>`).join('')}</select>`;
  return `
<h1 class="with-icon"><span class="h-icon">${icon('communication')}</span>Radio directory</h1>
<p class="lede">Your local stations, weather transmitter, repeaters, nets, and the channels this household agreed on. Fill it in while the internet still works; print it; program the handhelds from it. The fixed reference (channel tables, procedure, licences) is in <a href="/communication/radio-reference">Radio Reference</a>.</p>
${imported ? `<div class="callout">Imported ${imported}.</div>` : ''}
<div class="chips">
  <a class="chip" href="/radio/export.csv" download>⬇ CHIRP CSV (program a radio)</a>
  <a class="chip" href="/radio/print" target="_blank">🖨 Printable card</a>
</div>
${!list.length ? `<div class="callout"><strong>Empty.</strong> Start with the one-click basics below, then add your local AM/FM stations, your weather transmitter, and the repeaters from a RepeaterBook search for your area (export as CSV, import here).</div>` : ''}
${order.filter(k => groups[k]).map(k => `
<h2>${esc(kinds[k])} <span class="count">${groups[k].length}</span></h2>
<table class="inv radio"><thead><tr><th>Name</th><th>Frequency</th><th>Mode / offset / tone</th><th>Callsign</th><th>Location / schedule</th><th></th></tr></thead><tbody>
${groups[k].map(r => `<tr>
  <td><a href="/radio/${r.id}"><strong>${esc(r.name)}</strong></a>${r.notes ? `<small>${esc(r.notes)}</small>` : ''}</td>
  <td class="mono-cell">${esc(r.freq)}</td>
  <td class="small">${[r.mode, r.offset, r.tone && 'tone ' + r.tone].filter(Boolean).map(esc).join(' · ')}</td>
  <td class="mono-cell">${esc(r.callsign)}</td>
  <td class="small">${[r.location, r.schedule].filter(Boolean).map(esc).join(' · ')}</td>
  <td><form method="post" action="/radio/${r.id}/delete" class="inline" onsubmit="return confirm('Remove ${esc(r.name)}?')"><button class="danger">✕</button></form></td>
</tr>`).join('')}</tbody></table>`).join('')}

<h2>Add an entry</h2>
<form method="post" action="/radio" class="form">
  <label>Kind ${sel('kind', 'broadcast')}</label>
  <label>Name <input name="name" required placeholder="Local AM news station / W1XYZ repeater / Family GMRS"></label>
  <label>Frequency <input name="freq" placeholder="760 kHz · 146.520 · GMRS ch 17"></label>
  <label>Mode <input name="mode" placeholder="AM, FM, SSB, DMR"></label>
  <label>Offset <input name="offset" placeholder="+0.600 / −5"></label>
  <label>Tone <input name="tone" placeholder="100.0"></label>
  <label>Callsign <input name="callsign"></label>
  <label>Location <input name="location" placeholder="Town, direction, distance"></label>
  <label>Schedule <input name="schedule" placeholder="Net Mon 19:30 · news top of hour"></label>
  <label class="wide">Notes <input name="notes"></label>
  <button type="submit">Add</button>
</form>

<h2>Quick-add the basics</h2>
<p class="small">Region-agnostic calling frequencies and alert channels. Add what applies to you.</p>
<form method="post" action="/radio/presets" class="form">
  <div class="wide parts">${presets.map((p, i) => `<label class="part"><input type="checkbox" name="p" value="${i}" ${radioHas(list, p) ? 'disabled checked' : ''}><span><strong>${esc(p.name)}</strong><span>${esc(p.notes || '')}</span></span><em>${esc(p.freq)} ${esc(p.mode || '')}</em></label>`).join('')}</div>
  <button type="submit">Add selected</button>
</form>

<h2>Import a CSV</h2>
<p class="small">Paste a CHIRP export, a RepeaterBook CSV, or any list with <code>name,frequency</code> columns. Duplicates are skipped.</p>
<form method="post" action="/radio/import" class="form">
  <label>Treat rows as ${sel('kind', 'repeater')}</label>
  <label class="wide">CSV <textarea name="csv" rows="6" placeholder="Name,Frequency,Offset,Tone,Callsign,Location
W1XYZ Hilltop,147.260,+0.600,94.8,W1XYZ,Your town"></textarea></label>
  <button type="submit">Import</button>
</form>`;
}
function radioHas(list, p) { return list.some(r => r.name === p.name && r.freq === p.freq); }

export function radioEntryPage(r, kinds) {
  const order = Object.keys(kinds);
  return `
<nav class="crumbs"><a href="/radio">Radio directory</a> › ${esc(r.name)}</nav>
<h1>${esc(r.name)}</h1>
<form method="post" action="/radio/${r.id}" class="form">
  <label>Kind <select name="kind">${order.map(k => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${kinds[k]}</option>`).join('')}</select></label>
  <label>Name <input name="name" value="${esc(r.name)}" required></label>
  <label>Frequency <input name="freq" value="${esc(r.freq)}"></label>
  <label>Mode <input name="mode" value="${esc(r.mode)}"></label>
  <label>Offset <input name="offset" value="${esc(r.offset)}"></label>
  <label>Tone <input name="tone" value="${esc(r.tone)}"></label>
  <label>Callsign <input name="callsign" value="${esc(r.callsign)}"></label>
  <label>Location <input name="location" value="${esc(r.location)}"></label>
  <label>Schedule <input name="schedule" value="${esc(r.schedule)}"></label>
  <label class="wide">Notes <input name="notes" value="${esc(r.notes)}"></label>
  <button type="submit">Save</button>
</form>
<form method="post" action="/radio/${r.id}/delete" onsubmit="return confirm('Remove this entry?')"><button class="danger">Delete</button></form>`;
}

export function radioPrintPage(list, kinds, household) {
  const groups = {};
  for (const r of list) (groups[r.kind] ||= []).push(r);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Radio card · Project 52</title>
<style>body{font:11pt/1.3 -apple-system,system-ui,sans-serif;margin:1.5cm;color:#000}h1{font-size:16pt;margin:0 0 .2cm}h2{font-size:11pt;margin:.5cm 0 .1cm;border-bottom:1px solid #000}table{width:100%;border-collapse:collapse;font-size:10pt}td,th{text-align:left;padding:2px 6px;border-bottom:1px solid #ccc;vertical-align:top}th{font-size:8pt;text-transform:uppercase;letter-spacing:.05em}.m{font-family:ui-monospace,Menlo,monospace}.foot{margin-top:.6cm;font-size:9pt}@media print{a{text-decoration:none;color:#000}}</style></head><body>
<h1>Radio card${household ? ' — ' + esc(household) : ''}</h1>
<div class="foot">Distress: MAYDAY ×3 (life in danger) · PAN PAN ×3 (urgent) · Three of anything = help · Check-ins: top of the hour, 5 minutes, then radios off.</div>
${Object.keys(kinds).filter(k => groups[k]).map(k => `<h2>${esc(kinds[k])}</h2><table><thead><tr><th>Name</th><th>Freq</th><th>Mode / offset / tone</th><th>Call</th><th>Where / when</th></tr></thead><tbody>
${groups[k].map(r => `<tr><td>${esc(r.name)}${r.notes ? '<br><small>' + esc(r.notes) + '</small>' : ''}</td><td class="m">${esc(r.freq)}</td><td>${[r.mode, r.offset, r.tone && 'T ' + r.tone].filter(Boolean).map(esc).join(' · ')}</td><td class="m">${esc(r.callsign)}</td><td>${[r.location, r.schedule].filter(Boolean).map(esc).join(' · ')}</td></tr>`).join('')}</tbody></table>`).join('')}
<div class="foot">Phonetic: Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliet Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu · SOS ··· −−− ··· · Printed ${new Date().toISOString().slice(0, 10)} from Project 52</div>
<script>window.print()</script></body></html>`;
}

// ---- Family plan: guided sections, each its own small form ----
export function planPage({ plans, current, fields: f, steps, items, sections, progress, names = [], saved = '' }) {
  const base = `/plan/${current.id}`;
  const ph = (text) => esc(text);
  const fieldHtml = ([k, label, hint, kind]) => kind === 'area'
    ? `<label class="wide">${esc(label)}<textarea name="${k}" rows="3" placeholder="${ph(hint)}">${esc(f[k])}</textarea></label>`
    : `<label class="${/address|route|dest_name|meet_/.test(k) ? 'wide' : ''}">${esc(label)}<input name="${k}" value="${esc(f[k])}" placeholder="${ph(hint)}"></label>`;
  // Each section is a collapsed card; the one just saved stays open so the "Saved" mark is visible.
  const card = (n, title, blurb, done, body, id, open = false) => `<details class="plan-card ${done ? 'done' : ''}" id="${id}" ${open ? 'open' : ''}>
    <summary class="plan-head"><span class="plan-n">${done ? '✓' : String(n).padStart(2, '0')}</span><div><h2>${esc(title)}</h2><p>${esc(blurb)}</p></div><span class="plan-arrow" aria-hidden="true"></span></summary>${body}</details>`;
  const sectionCard = s => card(s.n, s.title, s.blurb, s.fields.some(([k]) => f[k]), `<form method="post" action="${base}" class="form"><input type="hidden" name="section" value="${s.key}">${s.fields.map(fieldHtml).join('')}<button type="submit">Save</button>${saved === s.key ? '<span class="small plan-saved">Saved</span>' : ''}</form>`, 'plan-' + s.key, saved === s.key);
  const owners = `<datalist id="plan-owners">${names.map(n => `<option>${esc(n)}</option>`).join('')}</datalist>`;
  const stepRow = (s, i, all) => `<li class="plan-step">
    <span class="plan-step-n">${i + 1}</span>
    <div class="plan-step-body"><strong>${esc(s.title)}</strong>${s.owner ? ` <span class="small">· ${esc(s.owner)}</span>` : ''}${s.detail ? `<small>${esc(s.detail)}</small>` : ''}
      <details class="plan-edit"><summary>edit</summary><form method="post" action="${base}/steps/${s.id}" class="form"><label class="wide">Step <input name="title" value="${esc(s.title)}" required></label><label>Who <input name="owner" value="${esc(s.owner)}" list="plan-owners"></label><label class="wide">Detail <input name="detail" value="${esc(s.detail)}"></label><button type="submit">Save</button></form></details></div>
    <span class="plan-step-tools"><form method="post" action="${base}/steps/${s.id}/move" class="inline"><button name="dir" value="-1" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button><button name="dir" value="1" ${i === all.length - 1 ? 'disabled' : ''} title="Move down">↓</button></form><form method="post" action="${base}/steps/${s.id}/delete" class="inline" onsubmit="return confirm('Remove this step?')"><button class="danger" title="Remove">✕</button></form></span></li>`;
  const stepsBody = `<ol class="plan-steps">${steps.map(stepRow).join('') || '<li class="empty">No steps yet. Start with the first thing anyone should do.</li>'}</ol>
    <form method="post" action="${base}/steps" class="form"><label class="wide">Next step <input name="title" required placeholder="Grab the go-bags from the hall cupboard"></label><label>Who <input name="owner" list="plan-owners" placeholder="anyone"></label><label class="wide">Detail <input name="detail" placeholder="One bag per person, plus the document folder"></label><button type="submit">Add step</button></form>`;
  const itemRow = it => `<li class="plan-item ${it.packed ? 'packed' : ''}">
    <form method="post" action="${base}/items/${it.id}/packed" class="inline toggle"><label class="chk"><input type="checkbox" name="on" value="1" ${it.packed ? 'checked' : ''} title="Packed"></label></form>
    <div class="plan-step-body"><strong>${esc(it.item)}</strong> <span class="small">· ${it.who ? esc(it.who) : '<em>anyone</em>'}</span>${it.notes ? `<small>${esc(it.notes)}</small>` : ''}
      <details class="plan-edit"><summary>edit</summary><form method="post" action="${base}/items/${it.id}" class="form"><label class="wide">Item <input name="item" value="${esc(it.item)}" required></label><label>Who <input name="who" value="${esc(it.who)}" list="plan-owners"></label><label class="wide">Notes <input name="notes" value="${esc(it.notes)}"></label><button type="submit">Save</button></form></details></div>
    <form method="post" action="${base}/items/${it.id}/delete" class="inline" onsubmit="return confirm('Remove this item?')"><button class="danger" title="Remove">✕</button></form></li>`;
  const itemsBody = `<ul class="plan-items">${items.map(itemRow).join('') || '<li class="empty">Nothing assigned yet.</li>'}</ul>
    <form method="post" action="${base}/items" class="form"><label class="wide">Item <input name="item" required placeholder="Water: 2 jugs"></label><label>Who <input name="who" list="plan-owners" placeholder="anyone"></label><label class="wide">Notes <input name="notes" placeholder="From the garage shelf"></label><button type="submit">Add</button></form>`;
  const byN = Object.fromEntries(sections.map(s => [s.n, s]));
  return `
<div class="plan-top">
  <div><h1>${esc(current.name)}</h1>
  <p class="lede">One page everyone knows: when we leave, where we meet, where we go, who we call, what we grab. Fill it in a section at a time; it saves as you go. Then print it and put a copy in the car.</p></div>
  <div class="plan-actions"><div class="plan-btns"><a class="w-btn primary" href="/plans#plan-${current.id}">View plan</a><a class="w-btn primary secondary" href="${base}.pdf">Download PDF</a></div><span class="small">${progress.done} of ${progress.total} sections filled</span></div>
</div>
<div class="plan-switch">
  <label>Plan <select onchange="location.href='/plan/'+this.value">${plans.map(p => `<option value="${p.id}" ${p.id === current.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
  <details class="plan-manage"><summary>+ New plan</summary><form method="post" action="/plan/new" class="form row"><input name="name" required placeholder="Work-day plan, Winter storm, Cabin weekend…" maxlength="80"><button type="submit">Create</button></form></details>
  <details class="plan-manage"><summary>Rename</summary><form method="post" action="${base}/rename" class="form row"><input name="name" value="${esc(current.name)}" required maxlength="80"><button type="submit">Rename</button></form></details>
  ${plans.length > 1 ? `<form method="post" action="${base}/delete" class="inline" onsubmit="return confirm('Delete the plan “${esc(current.name).replace(/'/g, '’')}” and everything in it?')"><button class="danger">Delete this plan</button></form>` : ''}
</div>
<p class="small">Different people, different plans: one for the household, one for a grandparent who lives alone, one for a work day when everyone is scattered. Each has its own PDF.</p>
<div class="plan-progress"><i style="width:${Math.round(progress.done / progress.total * 100)}%"></i></div>
${owners}
${[1, 2, 3, 4].map(n => sectionCard(byN[n])).join('')}
${card(5, 'Steps, in order', 'What happens first, second, third. Short and concrete, with a name on each.', steps.length > 0, stepsBody, 'plan-steps', saved === 'steps')}
${card(6, 'Who brings what', 'Everyone owns a few things, so nothing is forgotten and nobody carries it all.', items.length > 0, itemsBody, 'plan-items', saved === 'items')}
${sectionCard(byN[7])}
<p class="small">Print the PDF and keep it with the <a href="/print" target="_blank">print pack</a> (profiles, medications, contacts). ${f.updated ? 'Last edited ' + esc(f.updated) + '.' : ''}</p>`;
}

// Read-only view of a plan: used inside the modal on /plans. Only what was written.
export function planView(p, f, steps, items, sections) {
  const filled = sections.filter(s => s.fields.some(([k]) => f[k]) && s.key !== 'notes');
  if (!filled.length && !steps.length && !items.length && !f.notes) return `<p class="small">Nothing written yet. <a href="/plan/${p.id}">Start filling it in →</a></p>`;
  const sec = (n, t, body) => `<section class="pv-sec"><h3><span>${String(n).padStart(2, '0')}</span>${esc(t)}</h3>${body}</section>`;
  let html = filled.map(s => sec(s.n, s.title, `<dl class="pv-fields">${s.fields.filter(([k]) => f[k]).map(([k, label]) => `<div><dt>${esc(label)}</dt><dd>${esc(f[k]).replace(/\n/g, '<br>')}</dd></div>`).join('')}</dl>`)).join('');
  if (steps.length) html += sec(5, 'Steps, in order', `<ol class="pv-steps">${steps.map(s => `<li><b>${esc(s.title)}</b>${s.owner ? ` <span class="small">· ${esc(s.owner)}</span>` : ''}${s.detail ? `<small>${esc(s.detail)}</small>` : ''}</li>`).join('')}</ol>`);
  if (items.length) {
    const byWho = new Map(); for (const it of items) { const w = it.who || 'Anyone'; if (!byWho.has(w)) byWho.set(w, []); byWho.get(w).push(it); }
    html += sec(6, 'Who brings what', [...byWho].map(([who, list]) => `<h4>${esc(who)}</h4><ul class="pv-items">${list.map(it => `<li class="${it.packed ? 'packed' : ''}"><i></i>${esc(it.item)}${it.notes ? ` <span class="small">· ${esc(it.notes)}</span>` : ''}</li>`).join('')}</ul>`).join(''));
  }
  if (f.notes) html += sec(7, "Don't forget", `<p>${esc(f.notes).replace(/\n/g, '<br>')}</p>`);
  return html;
}

// /plans: every plan as a card; a card opens the plan in a modal (a <dialog>, no scripting needed to read it).
export function plansPage(list, sections, { codeWord = '', saved = false } = {}) {
  const cards = list.map(({ p, f, steps, items, progress }) => `
<a class="pv-card ${progress.done ? '' : 'empty'}" href="#plan-${p.id}" data-open="dlg-${p.id}">
  <strong>${esc(p.name)}</strong>
  <span class="pv-meta">${progress.done} of ${progress.total} sections${f.updated ? ' · edited ' + esc(String(f.updated).slice(0, 10)) : ''}</span>
  <ul class="pv-facts">
    ${f.dest_name ? `<li><b>Going to</b> ${esc(f.dest_name)}</li>` : ''}
    ${f.meet_near ? `<li><b>Meet</b> ${esc(f.meet_near)}</li>` : ''}
    ${f.contact_name ? `<li><b>Call</b> ${esc(f.contact_name)}${f.contact_phone ? ' · ' + esc(f.contact_phone) : ''}</li>` : ''}
    ${steps.length ? `<li><b>${steps.length}</b> step${steps.length === 1 ? '' : 's'}${items.length ? ` · <b>${items.length}</b> item${items.length === 1 ? '' : 's'}` : ''}</li>` : items.length ? `<li><b>${items.length}</b> item${items.length === 1 ? '' : 's'}</li>` : ''}
  </ul>
  <span class="pv-open">Open →</span>
</a>`).join('');
  const dialogs = list.map(({ p, f, steps, items }) => `
<dialog class="pv-dialog" id="dlg-${p.id}">
  <div class="pv-top"><div><p class="eyebrow">Family plan</p><h2>${esc(p.name)}</h2></div>
    <div class="pv-tools"><a class="chip" href="/plan/${p.id}">Edit</a><a class="chip" href="/plan/${p.id}.pdf">PDF</a><form method="dialog"><button class="pv-close" aria-label="Close">✕</button></form></div></div>
  <div class="pv-body">${planView(p, f, steps, items, sections)}</div>
</dialog>`).join('');
  return `
<h1>Family plans</h1>
<p class="lede">Every plan on the box, ready to read. Tap one to see it; edit it or download the PDF from there.</p>
<section class="code-card ${codeWord ? 'set' : ''}" id="code">
  <div class="code-text">
    <h2>Family code word</h2>
    <p>One word everyone knows. If anyone says it, texts it, or writes it, it means <b>this is real: stop what you are doing and start the plan</b>. No explanation needed, no arguing. Pick something you would never say by accident.</p>
    ${codeWord ? `<p class="small">It shows in red at the top of every page on this box so nobody forgets it.${saved ? ' <b class="plan-saved">Saved.</b>' : ''}</p>` : '<p class="small">Not set yet. Once it is, it appears in red at the top of every page on this box.</p>'}
  </div>
  <form method="post" action="/plans/code" class="code-form">
    <label>Code word <input name="code_word" value="${esc(codeWord)}" maxlength="40" placeholder="e.g. Pineapple" autocomplete="off"></label>
    <button type="submit">${codeWord ? 'Change' : 'Set code word'}</button>
    ${codeWord ? '<button type="submit" name="code_word" value="" class="danger" onclick="return confirm(\'Remove the family code word?\')">Remove</button>' : ''}
  </form>
</section>
<div class="pv-grid">${cards}<a class="pv-card new" href="/plan" data-open="dlg-new"><strong>+ New plan</strong><span class="pv-meta">Start another: a grandparent, a work day, a winter storm.</span></a></div>
<dialog class="pv-dialog pv-new" id="dlg-new">
  <form method="post" action="/plan/new" class="pv-newform">
    <p class="eyebrow">New plan</p>
    <h2>What should we call it?</h2>
    <input name="name" required maxlength="80" placeholder="Work-day plan, Winter storm, Cabin weekend…" autocomplete="off">
    <div class="pv-tools"><button type="submit">Create plan</button><button type="button" class="pv-close" data-close="dlg-new">Cancel</button></div>
  </form>
</dialog>
${dialogs}
<script>
(function () {
  const open = id => { const d = document.getElementById(id); if (d && !d.open) d.showModal(); };
  document.querySelectorAll('[data-open]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); if (a.dataset.open !== 'dlg-new') history.replaceState(null, '', a.getAttribute('href')); open(a.dataset.open); const i = document.querySelector('#' + a.dataset.open + ' input'); if (i) setTimeout(() => i.focus(), 50); }));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => document.getElementById(b.dataset.close).close()));
  document.querySelectorAll('dialog.pv-dialog').forEach(d => { d.addEventListener('click', e => { if (e.target === d) d.close(); }); d.addEventListener('close', () => history.replaceState(null, '', location.pathname)); });
  const m = /^#plan-(\\d+)$/.exec(location.hash); if (m) open('dlg-' + m[1]);
})();
</script>`;
}
