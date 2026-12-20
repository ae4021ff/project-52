// The outside world, checked from the box: is the internet up (with evidence), are the mobile carriers answering,
// what is the weather here right now and is there an official alert, any big earthquakes or disasters, the world's
// headlines, and which vulnerabilities are being exploited this week. Everything comes from public sources that
// need no account or key. Each section keeps its last good answer, on disk, so the dashboard still shows
// "last known" when the box is offline. Node built-ins only.
import dns from 'node:dns/promises';
import { settings } from './db.js';

const UA = { 'User-Agent': 'Project52/1.0 (household offline box; +https://github.com/ae4021ff/project-52)' };
export const INTERVAL = 15 * 60 * 1000;
export const DEFAULT_CELL_HOSTS = 'att.com, verizon.com, t-mobile.com';
const CARRIER_NAMES = { 'att.com': 'AT&T', 'verizon.com': 'Verizon', 't-mobile.com': 'T-Mobile', 'uscellular.com': 'UScellular', 'rogers.com': 'Rogers', 'bell.ca': 'Bell', 'telus.com': 'Telus', 'ee.co.uk': 'EE', 'vodafone.com': 'Vodafone', 'o2.co.uk': 'O2', 'three.co.uk': 'Three', 'telstra.com.au': 'Telstra', 'optus.com.au': 'Optus' };

// ---- state ----
const EMPTY = { at: null, running: false, internet: null, cell: null, weather: null, alerts: null, quakes: null, disasters: null, news: null, cyber: null, downSince: null };
export let state = load();
function load() { try { const j = JSON.parse(settings.get('pulse_cache') || ''); return { ...EMPTY, ...j, running: false }; } catch { return { ...EMPTY }; } }
function save() { try { const { running, ...rest } = state; settings.set('pulse_cache', JSON.stringify(rest)); } catch {} }

const timed = async (url, { method = 'GET', ms = 7000, headers = {} } = {}) => {
  const t0 = performance.now();
  const r = await fetch(url, { method, headers: { ...UA, ...headers }, signal: AbortSignal.timeout(ms), redirect: 'follow' });
  return { r, ms: Math.round(performance.now() - t0) };
};
const text = (s, n = 300) => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, ' ').trim().slice(0, n);
const tag = (xml, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml); return m ? m[1] : ''; };
const iso = d => { const t = Date.parse(d); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

// Tiny RSS/Atom reader: enough for headlines.
export function parseFeed(xml, source) {
  const out = [];
  for (const m of xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const it = m[2];
    const title = text(tag(it, 'title'), 200); if (!title) continue;
    let link = text(tag(it, 'link'), 500); if (!link) { const a = /<link[^>]*href="([^"]+)"/i.exec(it); link = a ? a[1] : ''; }
    const at = iso(tag(it, 'pubDate') || tag(it, 'published') || tag(it, 'updated') || tag(it, 'dc:date'));
    out.push({ title, link: /^https?:\/\//.test(link) ? link : '', at, source, summary: text(tag(it, 'description') || tag(it, 'summary'), 220), raw: it });
  }
  return out;
}

// ---- sections ----
async function internet() {
  const probes = [
    { name: 'Cloudflare', url: 'https://www.cloudflare.com/cdn-cgi/trace', read: async r => { const t = await r.text(); const g = k => (new RegExp(`^${k}=(.*)$`, 'm').exec(t) || [])[1]; return { colo: g('colo'), remoteTs: g('ts') ? new Date(Number(g('ts')) * 1000).toISOString() : null, proto: g('http') }; } },
    { name: 'Google', url: 'https://www.google.com/generate_204', ok: r => r.status === 204 },
    { name: 'GitHub', url: 'https://api.github.com/', ok: r => r.status < 500 },
  ];
  const t0 = performance.now(); let dnsMs = null, dnsOk = false;
  try { await dns.lookup('one.one.one.one'); dnsOk = true; dnsMs = Math.round(performance.now() - t0); } catch {}
  const results = await Promise.all(probes.map(async p => {
    try { const { r, ms } = await timed(p.url, { ms: 6000 }); const ok = p.ok ? p.ok(r) : r.ok; const extra = ok && p.read ? await p.read(r).catch(() => ({})) : {}; return { name: p.name, ok, ms, status: r.status, ...extra }; }
    catch (e) { return { name: p.name, ok: false, error: e.name === 'TimeoutError' ? 'timed out' : (e.cause && e.cause.code) || e.message }; }
  }));
  const okN = results.filter(r => r.ok); const cf = results.find(r => r.colo);
  const skew = cf && cf.remoteTs ? Math.round((Date.parse(cf.remoteTs) - Date.now()) / 1000) : null;
  return { up: okN.length > 0, strong: okN.length === results.length, answered: okN.length, of: results.length, ms: okN.length ? Math.min(...okN.map(r => r.ms)) : null, dns: { ok: dnsOk, ms: dnsMs }, probes: results.map(({ raw, ...r }) => r), colo: cf ? cf.colo : null, remoteTime: cf ? cf.remoteTs : null, skew };
}

export function cellHosts() {
  return String(settings.get('cell_hosts') || DEFAULT_CELL_HOSTS).split(/[,\s]+/).map(h => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(h => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)).slice(0, 6);
}
async function cell() {
  const hosts = cellHosts();
  const carriers = await Promise.all(hosts.map(async h => {
    const name = CARRIER_NAMES[h] || h;
    for (const url of [`https://www.${h}/`, `https://${h}/`]) {
      try { const { r, ms } = await timed(url, { method: 'HEAD', ms: 7000 }); if (r.status < 500) return { host: h, name, ok: true, ms, status: r.status }; }
      catch (e) { if (url.startsWith(`https://${h}`)) return { host: h, name, ok: false, error: e.name === 'TimeoutError' ? 'timed out' : (e.cause && e.cause.code) || e.message }; }
    }
    return { host: h, name, ok: false, error: 'server error' };
  }));
  const ok = carriers.filter(c => c.ok).length;
  return { carriers, answered: ok, of: carriers.length, up: ok > 0 && ok >= Math.ceil(carriers.length / 2) };
}

// WMO weather interpretation codes, as Open-Meteo returns them.
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Showers', 81: 'Showers', 82: 'Violent showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Severe thunderstorm with hail' };
async function weather(lat, lon) {
  const { r } = await timed(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=2&timezone=auto`, { ms: 8000 });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json(); const c = j.current || {}, d = j.daily || {};
  return { tempC: c.temperature_2m, feelsC: c.apparent_temperature, humidity: c.relative_humidity_2m, precipMm: c.precipitation, code: c.weather_code, text: WMO[c.weather_code] || 'Unknown', windKmh: c.wind_speed_10m, gustKmh: c.wind_gusts_10m, hiC: d.temperature_2m_max?.[0], loC: d.temperature_2m_min?.[0], rainPct: d.precipitation_probability_max?.[0], tomorrow: { hiC: d.temperature_2m_max?.[1], loC: d.temperature_2m_min?.[1], rainPct: d.precipitation_probability_max?.[1] }, observed: c.time || null };
}
// Official alerts for the point (United States, National Weather Service). Elsewhere the service answers with nothing or an error: 'not covered'.
async function alerts(lat, lon) {
  const { r } = await timed(`https://api.weather.gov/alerts/active?point=${lat},${lon}`, { ms: 8000, headers: { Accept: 'application/geo+json' } });
  if (r.status === 400 || r.status === 404) return { covered: false, items: [] };
  if (!r.ok) throw new Error(`weather.gov ${r.status}`);
  const j = await r.json();
  const items = (j.features || []).map(f => f.properties || {}).map(p => ({ event: p.event, severity: p.severity, urgency: p.urgency, headline: text(p.headline, 200), area: text(p.areaDesc, 120), ends: p.ends || p.expires || null, sender: p.senderName || '' })).slice(0, 8);
  return { covered: true, items };
}
const dist = (la1, lo1, la2, lo2) => { const R = 6371, r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(a)); };
async function quakes(lat, lon) {
  const { r } = await timed('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson', { ms: 8000 });
  if (!r.ok) throw new Error(`USGS ${r.status}`);
  const j = await r.json();
  const list = (j.features || []).map(f => ({ mag: f.properties.mag, place: text(f.properties.place, 100), at: new Date(f.properties.time).toISOString(), url: f.properties.url, tsunami: !!f.properties.tsunami, km: lat !== null ? Math.round(dist(lat, lon, f.geometry.coordinates[1], f.geometry.coordinates[0])) : null })).sort((a, b) => b.mag - a.mag);
  return { count: list.length, major: list.filter(q => q.mag >= 6).length, nearby: list.filter(q => q.km !== null && q.km <= 800).sort((a, b) => a.km - b.km).slice(0, 3), top: list.slice(0, 5) };
}
// GDACS: the UN/EC Global Disaster Alert and Coordination System. Red and orange alerts are the ones that matter.
async function disasters() {
  const { r } = await timed('https://www.gdacs.org/xml/rss.xml', { ms: 10000 });
  if (!r.ok) throw new Error(`GDACS ${r.status}`);
  const items = parseFeed(await r.text(), 'GDACS').map(i => ({ title: i.title, link: i.link, at: i.at, level: text(tag(i.raw, 'gdacs:alertlevel')).toLowerCase(), type: text(tag(i.raw, 'gdacs:eventtype')), country: text(tag(i.raw, 'gdacs:country'), 80) }));
  const serious = items.filter(i => i.level === 'red' || i.level === 'orange').sort((a, b) => (a.level === 'red' ? 0 : 1) - (b.level === 'red' ? 0 : 1));
  return { total: items.length, red: items.filter(i => i.level === 'red').length, orange: items.filter(i => i.level === 'orange').length, items: serious.slice(0, 8) };
}
const FEEDS = [['BBC World', 'https://feeds.bbci.co.uk/news/world/rss.xml'], ['NPR World', 'https://feeds.npr.org/1004/rss.xml'], ['Al Jazeera', 'https://www.aljazeera.com/xml/rss/all.xml']];
async function news() {
  const got = await Promise.allSettled(FEEDS.map(async ([name, url]) => { const { r } = await timed(url, { ms: 9000 }); if (!r.ok) throw new Error(`${name} ${r.status}`); return parseFeed(await r.text(), name).slice(0, 12); }));
  const items = got.flatMap(g => g.status === 'fulfilled' ? g.value : []).map(({ raw, ...i }) => i).sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0));
  const sources = FEEDS.map(([name], i) => ({ name, ok: got[i].status === 'fulfilled', error: got[i].status === 'rejected' ? got[i].reason.message : '' }));
  if (!items.length) throw new Error(sources.map(s => s.error).filter(Boolean).join('; ') || 'no headlines');
  // interleave sources so one outlet does not take the whole list
  const seen = new Set(), out = []; const bySrc = FEEDS.map(([name]) => items.filter(i => i.source === name));
  for (let round = 0; out.length < 14 && bySrc.some(l => l.length); round++) for (const l of bySrc) { const i = l.shift(); if (!i) continue; const k = i.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 60); if (seen.has(k)) continue; seen.add(k); out.push(i); }
  return { items: out, sources };
}
// CISA's Known Exploited Vulnerabilities: what attackers are actually using, not everything with a CVE number.
async function cyber() {
  const { r } = await timed('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', { ms: 20000 });
  if (!r.ok) throw new Error(`CISA ${r.status}`);
  const j = await r.json(); const all = j.vulnerabilities || [];
  const day = 86400000, now = Date.now();
  const recent = all.filter(v => now - Date.parse(v.dateAdded) <= 14 * day).sort((a, b) => Date.parse(b.dateAdded) - Date.parse(a.dateAdded));
  return { catalog: all.length, week: all.filter(v => now - Date.parse(v.dateAdded) <= 7 * day).length, ransomware: recent.filter(v => /known/i.test(v.knownRansomwareCampaignUse || '')).length, released: j.dateReleased || null,
    items: recent.slice(0, 10).map(v => ({ id: v.cveID, vendor: text(v.vendorProject, 60), product: text(v.product, 80), name: text(v.vulnerabilityName, 120), added: v.dateAdded, due: v.dueDate, ransomware: /known/i.test(v.knownRansomwareCampaignUse || ''), note: text(v.shortDescription, 200) })) };
}

// ---- the refresh ----
let inflight = null;
export function refresh({ force = false } = {}) {
  if (inflight) return inflight;
  if (!force && state.at && Date.now() - Date.parse(state.at) < 60000) return Promise.resolve(state);
  inflight = (async () => {
    state.running = true;
    const s = settings.all();
    const haveLoc = s.lat !== '' && s.lon !== '' && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lon));
    const lat = haveLoc ? Number(s.lat) : null, lon = haveLoc ? Number(s.lon) : null;
    const startedAt = new Date().toISOString();
    const net = await internet().catch(e => ({ up: false, answered: 0, of: 3, probes: [], error: e.message }));
    state.internet = { ...net, at: startedAt };
    state.downSince = net.up ? null : (state.downSince || startedAt);
    if (net.up) {
      const jobs = { cell: cell(), news: news(), cyber: cyber(), disasters: disasters(), quakes: quakes(lat, lon) };
      if (haveLoc) { jobs.weather = weather(lat, lon); jobs.alerts = alerts(lat, lon); }
      const keys = Object.keys(jobs); const got = await Promise.allSettled(keys.map(k => jobs[k]));
      keys.forEach((k, i) => {
        const g = got[i];
        if (g.status === 'fulfilled') state[k] = { ...g.value, at: new Date().toISOString(), error: null };
        else state[k] = { ...(state[k] || {}), error: g.reason && g.reason.message || 'failed', failedAt: new Date().toISOString() };
      });
      if (!haveLoc) { state.weather = null; state.alerts = null; }
    } else if (state.cell) state.cell = { ...state.cell, error: 'no internet' };
    state.at = new Date().toISOString(); state.running = false; save();
    return state;
  })().catch(e => { state.running = false; state.error = e.message; return state; }).finally(() => { inflight = null; });
  return inflight;
}

// Live pings, only while a dashboard is open in a browser (the page asks every 10 s). One quick round trip to Cloudflare for
// the internet, and one carrier per call in rotation for the mobile networks. Kept in memory for the sparkline; never on disk.
export const pings = []; export const cellPings = {};
let lastPing = null, pingInflight = null, cellIdx = 0;
export function ping() {
  if (pingInflight) return pingInflight;
  if (lastPing && Date.now() - Date.parse(lastPing.at) < 2500) return Promise.resolve(lastPing);
  pingInflight = (async () => {
    let net;
    try { const { r, ms } = await timed('https://www.cloudflare.com/cdn-cgi/trace', { ms: 4000 }); const t = await r.text(); net = { at: new Date().toISOString(), ok: r.ok, ms, colo: (/^colo=(.*)$/m.exec(t) || [])[1] || null }; }
    catch (e) { net = { at: new Date().toISOString(), ok: false, ms: null, error: e.name === 'TimeoutError' ? 'timed out' : (e.cause && e.cause.code) || e.message }; }
    pings.push(net); if (pings.length > 180) pings.shift();
    let cell = null; const hosts = cellHosts();
    if (hosts.length && net.ok) {
      const h = hosts[cellIdx++ % hosts.length]; const name = CARRIER_NAMES[h] || h;
      try { const { r, ms } = await timed(`https://www.${h}/`, { method: 'HEAD', ms: 5000 }); cell = { host: h, name, ok: r.status < 500, ms, status: r.status, at: new Date().toISOString() }; }
      catch (e) { const prev = cellPings[h]; cell = { host: h, name, ok: false, ms: null, error: e.name === 'TimeoutError' ? 'timed out' : (e.cause && e.cause.code) || e.message, at: new Date().toISOString(), lastOk: prev ? (prev.ok ? { ms: prev.ms, at: prev.at } : prev.lastOk || null) : null }; }
      cellPings[h] = cell;
    }
    // Pings notice a change before the 15-minute check does: three misses in a row means down; the first hit after a down spell triggers a full check.
    const last3 = pings.slice(-3);
    if (state.internet && state.internet.up && last3.length === 3 && last3.every(p => !p.ok)) { state.internet = { ...state.internet, up: false, strong: false, answered: 0, at: net.at }; state.downSince = state.downSince || last3[0].at; save(); }
    else if (state.internet && !state.internet.up && net.ok) refresh({ force: true }).catch(() => {});
    lastPing = { at: net.at, net, cell, cells: cellPings };
    return lastPing;
  })().finally(() => { pingInflight = null; });
  return pingInflight;
}

export function start() {
  setTimeout(() => refresh().catch(() => {}), 4000).unref();
  setInterval(() => refresh().catch(() => {}), INTERVAL).unref();
}

// What the page sends to the browser: the state without the private bits (nothing in it is private, but keep it tidy).
export const publicState = () => ({ ...state, cellHosts: cellHosts(), interval: INTERVAL, pings: pings.slice(-90), cellPings });
