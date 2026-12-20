// News that stays. Dozens of free RSS/Atom feeds are read while the internet is up and every headline (title,
// a short summary, link, time, source) is kept in SQLite, so the box holds the news right up to the moment the
// connection went away and shows it afterwards as "last known". Small and cheap by design: titles and ~240
// characters of text, no images, conditional requests (ETag / If-Modified-Since) so an unchanged feed costs a
// few hundred bytes, at most FEED_KEEP items per source. Node built-ins only.
import { db, settings } from './db.js';

export const INTERVAL = 30 * 60 * 1000;   // how often to look while online
export const FEED_KEEP = 80;              // newest items kept per source
const CONCURRENCY = 6, TIMEOUT = 15000;
const UA = { 'User-Agent': 'Project52/1.0 (household offline box; +https://github.com/ae4021ff/project-52)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' };

export const CATEGORIES = { world: 'World', us: 'United States', economy: 'Economy', health: 'Health & science', tech: 'Tech & cyber', hazards: 'Hazards', local: 'Near you' };

// Built-in sources: free, no key, tested to answer with proper items. [category, name, url]
export const FEEDS = [
  ['world', 'BBC World', 'https://feeds.bbci.co.uk/news/world/rss.xml'],
  ['world', 'NPR World', 'https://feeds.npr.org/1004/rss.xml'],
  ['world', 'Al Jazeera', 'https://www.aljazeera.com/xml/rss/all.xml'],
  ['world', 'The Guardian', 'https://www.theguardian.com/world/rss'],
  ['world', 'DW', 'https://rss.dw.com/rdf/rss-en-world'],
  ['world', 'France 24', 'https://www.france24.com/en/rss'],
  ['world', 'ABC Australia', 'https://www.abc.net.au/news/feed/51120/rss.xml'],
  ['world', 'UN News', 'https://news.un.org/feed/subscribe/en/news/all/rss.xml'],
  ['world', 'Sky News', 'https://feeds.skynews.com/feeds/rss/world.xml'],
  ['world', 'Japan Times', 'https://www.japantimes.co.jp/feed/'],
  ['world', 'Times of India', 'https://timesofindia.indiatimes.com/rssfeeds/296589292.cms'],
  ['us', 'NPR News', 'https://feeds.npr.org/1001/rss.xml'],
  ['us', 'New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml'],
  ['us', 'Washington Post', 'https://feeds.washingtonpost.com/rss/national'],
  ['us', 'Wall Street Journal', 'https://feeds.content.dowjones.io/public/rss/RSSWorldNews'],
  ['us', 'CBS News', 'https://www.cbsnews.com/latest/rss/main'],
  ['us', 'NBC News', 'https://feeds.nbcnews.com/nbcnews/public/news'],
  ['us', 'ABC News', 'https://abcnews.go.com/abcnews/usheadlines'],
  ['us', 'PBS NewsHour', 'https://www.pbs.org/newshour/feeds/rss/headlines'],
  ['us', 'Fox News', 'https://moxie.foxnews.com/google-publisher/latest.xml'],
  ['us', 'The Hill', 'https://thehill.com/feed/'],
  ['us', 'Politico', 'https://rss.politico.com/politics-news.xml'],
  ['us', 'AP News', 'https://news.google.com/rss/search?q=site:apnews.com&hl=en-US&gl=US&ceid=US:en'],
  ['us', 'Reuters', 'https://news.google.com/rss/search?q=site:reuters.com&hl=en-US&gl=US&ceid=US:en'],
  ['economy', 'BBC Business', 'https://feeds.bbci.co.uk/news/business/rss.xml'],
  ['economy', 'CNBC', 'https://www.cnbc.com/id/100003114/device/rss/rss.html'],
  ['economy', 'MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_topstories'],
  ['economy', 'NPR Business', 'https://feeds.npr.org/1006/rss.xml'],
  ['health', 'NPR Health', 'https://feeds.npr.org/1128/rss.xml'],
  ['health', 'WHO', 'https://www.who.int/rss-feeds/news-english.xml'],
  ['health', 'CDC Health Alerts', 'https://tools.cdc.gov/api/v2/resources/media/285676.rss'],
  ['health', 'STAT', 'https://www.statnews.com/feed/'],
  ['health', 'Medical Xpress', 'https://medicalxpress.com/rss-feed/'],
  ['health', 'Science Daily', 'https://www.sciencedaily.com/rss/top.xml'],
  ['health', 'Nature', 'https://www.nature.com/nature.rss'],
  ['health', 'NASA', 'https://www.nasa.gov/feed/'],
  ['tech', 'Ars Technica', 'https://feeds.arstechnica.com/arstechnica/index'],
  ['tech', 'The Verge', 'https://www.theverge.com/rss/index.xml'],
  ['tech', 'Wired', 'https://www.wired.com/feed/rss'],
  ['tech', 'MIT Technology Review', 'https://www.technologyreview.com/feed/'],
  ['tech', 'Krebs on Security', 'https://krebsonsecurity.com/feed/'],
  ['tech', 'BleepingComputer', 'https://www.bleepingcomputer.com/feed/'],
  ['tech', 'The Record', 'https://therecord.media/feed'],
  ['hazards', 'USGS significant quakes', 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_month.atom'],
  ['hazards', 'NHC Atlantic', 'https://www.nhc.noaa.gov/index-at.xml'],
  ['hazards', 'NHC Pacific', 'https://www.nhc.noaa.gov/index-ep.xml'],
  ['hazards', 'NOAA storm outlooks', 'https://www.spc.noaa.gov/products/spcacrss.xml'],
  ['hazards', 'Smithsonian volcanoes', 'https://volcano.si.edu/news/WeeklyVolcanoRSS.xml'],
  ['hazards', 'ReliefWeb', 'https://reliefweb.int/updates/rss.xml'],
  ['hazards', 'CDC travel notices', 'https://wwwnc.cdc.gov/travel/rss/notices.xml'],
];

// ---- tiny RSS/Atom reader (also used by pulse.js for GDACS) ----
const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
export const text = (s, n = 300) => ent(ent(String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, n);
export const tag = (xml, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml); return m ? m[1] : ''; };
const iso = d => { const t = Date.parse(d); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
export function parseFeed(xml, source) {
  const out = [];
  for (const m of xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const it = m[2];
    const title = text(tag(it, 'title'), 200); if (!title) continue;
    let link = text(tag(it, 'link'), 500); if (!link) { const a = /<link[^>]*href="([^"]+)"/i.exec(it); link = a ? text(a[1], 500) : ''; }
    const at = iso(tag(it, 'pubDate') || tag(it, 'published') || tag(it, 'updated') || tag(it, 'dc:date'));
    out.push({ title, link: /^https?:\/\//.test(link) ? link : '', at, source, summary: text(tag(it, 'description') || tag(it, 'summary') || tag(it, 'content'), 260), raw: it });
  }
  return out;
}

db.exec(`CREATE TABLE IF NOT EXISTS news_feeds (url TEXT PRIMARY KEY, name TEXT NOT NULL, cat TEXT NOT NULL, builtin INTEGER NOT NULL DEFAULT 1, etag TEXT, modified TEXT, last_try TEXT, last_ok TEXT, error TEXT, items INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS news (id INTEGER PRIMARY KEY, feed TEXT NOT NULL, title TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', at TEXT, seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), key TEXT NOT NULL, UNIQUE(feed, key));
CREATE INDEX IF NOT EXISTS news_at ON news(at DESC); CREATE INDEX IF NOT EXISTS news_feed ON news(feed, at DESC)`);

// ---- feed list = built-ins + the household's own (Settings → Advanced → News: "Name | URL" per line) + a local search ----
export function customFeeds() {
  return String(settings.get('news_feeds') || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const [a, b] = l.split('|').map(s => s.trim()); const url = /^https?:\/\//.test(b || '') ? b : /^https?:\/\//.test(a) ? a : '';
    if (!url) return null; const name = (url === a ? b : a) || url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
    return ['local', name.slice(0, 60), url];
  }).filter(Boolean);
}
function localFeed() {
  const loc = String(settings.get('location_name') || '').trim(); if (!loc || /^-?\d/.test(loc)) return null;
  return ['local', `Near ${loc}`, `https://news.google.com/rss/search?q=${encodeURIComponent(loc)}&hl=en-US&gl=US&ceid=US:en`];
}
export function allFeeds() { const lf = localFeed(); return [...FEEDS, ...(lf ? [lf] : []), ...customFeeds()]; }
function syncFeedTable() {
  const want = allFeeds(); const seen = new Set();
  const up = db.prepare(`INSERT INTO news_feeds (url, name, cat, builtin) VALUES (?, ?, ?, ?) ON CONFLICT(url) DO UPDATE SET name = excluded.name, cat = excluded.cat, builtin = excluded.builtin`);
  for (const [cat, name, url] of want) { if (seen.has(url)) continue; seen.add(url); up.run(url, name, cat, FEEDS.some(f => f[2] === url) ? 1 : 0); }
  for (const r of db.prepare(`SELECT url FROM news_feeds`).all()) if (!seen.has(r.url)) { db.prepare(`DELETE FROM news WHERE feed = ?`).run(r.url); db.prepare(`DELETE FROM news_feeds WHERE url = ?`).run(r.url); }
  return [...seen].map(u => db.prepare(`SELECT * FROM news_feeds WHERE url = ?`).get(u));
}

// ---- fetching ----
const keyOf = i => (i.link || i.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).slice(0, 400);
async function fetchOne(f) {
  const now = new Date().toISOString();
  const headers = {}; if (f.etag) headers['If-None-Match'] = f.etag; if (f.modified) headers['If-Modified-Since'] = f.modified;
  try {
    const r = await fetch(f.url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(TIMEOUT), redirect: 'follow' });
    if (r.status === 304) { db.prepare(`UPDATE news_feeds SET last_try = ?, last_ok = ?, error = NULL WHERE url = ?`).run(now, now, f.url); return { ok: true, added: 0, unchanged: true }; }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const xml = await r.text(); if (xml.length > 4e6) throw new Error('feed too large');
    const items = parseFeed(xml, f.name); if (!items.length) throw new Error('no items');
    const ins = db.prepare(`INSERT OR IGNORE INTO news (feed, title, link, summary, at, key) VALUES (?, ?, ?, ?, ?, ?)`);
    let added = 0; const anyDated = items.some(i => i.at);
    for (const i of items.slice(0, FEED_KEEP)) { if (!i.at && anyDated) continue; const t = (i.summary || '').startsWith(i.title) ? '' : i.summary; added += ins.run(f.url, i.title, i.link, t.slice(0, 240), i.at, keyOf(i)).changes; }
    db.prepare(`DELETE FROM news WHERE feed = ? AND id NOT IN (SELECT id FROM news WHERE feed = ? ORDER BY COALESCE(at, seen) DESC, id DESC LIMIT ?)`).run(f.url, f.url, FEED_KEEP);
    const n = db.prepare(`SELECT count(*) c FROM news WHERE feed = ?`).get(f.url).c;
    db.prepare(`UPDATE news_feeds SET etag = ?, modified = ?, last_try = ?, last_ok = ?, error = NULL, items = ? WHERE url = ?`).run(r.headers.get('etag'), r.headers.get('last-modified'), now, now, n, f.url);
    return { ok: true, added };
  } catch (e) {
    db.prepare(`UPDATE news_feeds SET last_try = ?, error = ? WHERE url = ?`).run(now, String(e.message || e).slice(0, 120), f.url);
    return { ok: false, error: e.message };
  }
}

let running = null, lastRun = 0;
// Coalesced; skips when it ran recently unless forced. pulse.refresh() calls this on its own cadence, so there is no separate timer.
export function refresh({ force = false } = {}) {
  if (running) return running;
  if (!force && Date.now() - lastRun < INTERVAL - 60000) return Promise.resolve(null);
  running = (async () => {
    const feeds = syncFeedTable(); let i = 0, ok = 0, added = 0;
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => { while (i < feeds.length) { const r = await fetchOne(feeds[i++]); if (r.ok) ok++; added += r.added || 0; } }));
    lastRun = Date.now(); if (ok) settings.set('news_last_ok', new Date().toISOString());
    return { feeds: feeds.length, ok, added };
  })().finally(() => { running = null; });
  return running;
}

// At boot: make the feed table match the list right away (so Settings edits and removed feeds take effect), and do a first
// fetch shortly after start. After that pulse.refresh() drives the cadence while it polls the outside world.
export function start() { try { syncFeedTable(); } catch {} setTimeout(() => refresh({ force: true }).catch(() => {}), 20000).unref(); }

// ---- reading ----
export function status() {
  const feeds = db.prepare(`SELECT * FROM news_feeds`).all();
  const total = db.prepare(`SELECT count(*) c, min(at) oldest, max(at) newest FROM news`).get();
  return { feeds: feeds.length, answering: feeds.filter(f => f.last_ok && f.last_try && f.last_ok >= f.last_try).length, lastOk: settings.get('news_last_ok') || null, lastTry: feeds.map(f => f.last_try).filter(Boolean).sort().pop() || null, items: total.c, oldest: total.oldest, newest: total.newest, running: !!running, list: feeds };
}
export function list({ cat = '', feed = '', q = '', limit = 100, offset = 0 } = {}) {
  const w = [], p = [];
  if (cat && CATEGORIES[cat]) { w.push('f.cat = ?'); p.push(cat); }
  if (feed) { w.push('n.feed = ?'); p.push(feed); }
  if (q) for (const word of q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)) { w.push(`(lower(n.title) LIKE ? OR lower(n.summary) LIKE ?)`); p.push(`%${word}%`, `%${word}%`); }
  const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const rows = db.prepare(`SELECT n.id, n.title, n.link, n.summary, n.at, n.seen, f.name AS source, f.cat, n.feed FROM news n JOIN news_feeds f ON f.url = n.feed ${where} ORDER BY (n.at IS NULL), n.at DESC, n.id DESC LIMIT ? OFFSET ?`).all(...p, limit + 1, offset);
  return { items: rows.slice(0, limit), more: rows.length > limit };
}
// A few of the newest items, one outlet at a time, for the dashboard and the assistant.
export function headlines(n = 14, cats = ['world', 'us']) {
  const rows = db.prepare(`SELECT n.title, n.link, n.at, f.name AS source, n.feed FROM news n JOIN news_feeds f ON f.url = n.feed WHERE f.cat IN (${cats.map(() => '?').join(',')}) AND n.at >= ? ORDER BY n.at DESC LIMIT 300`).all(...cats, new Date(Date.now() - 3 * 86400000).toISOString());
  const by = new Map(); for (const r of rows) { if (!by.has(r.feed)) by.set(r.feed, []); by.get(r.feed).push(r); }
  const out = [], seen = new Set(), lists = [...by.values()];
  while (out.length < n && lists.some(l => l.length)) for (const l of lists) { const i = l.shift(); if (!i) continue; const k = i.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 60); if (seen.has(k)) continue; seen.add(k); out.push(i); if (out.length >= n) break; }
  return out;
}
