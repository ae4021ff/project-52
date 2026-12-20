// The /news page: everything the box saved from its feeds, newest first, by category, source or search.
// Offline it reads the same way; the banner says how old the newest item is.
import { esc } from './views.js';
import { CATEGORIES } from './news.js';

const ago = (iso, now) => { const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000)); if (s < 60) return 'just now'; const m = Math.round(s / 60); if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); if (h < 48) return `${h} h ago`; return `${Math.round(h / 24)} days ago`; };
const dayKey = (iso, tz) => { try { return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(iso)); } catch { return iso.slice(0, 10); } };
const clock = (iso, tz) => { try { return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(iso)); } catch { return ''; } };

export function newsPage({ items, more, status, cat = '', feed = '', q = '', page = 1, online = true, tz, now = new Date() }) {
  const qs = o => { const u = new URLSearchParams(); for (const [k, v] of Object.entries({ cat, feed, q, ...o })) if (v && !(k === 'page' && v === 1)) u.set(k, v); const s = u.toString(); return '/news' + (s ? '?' + s : ''); };
  const stale = status.lastOk ? now.getTime() - Date.parse(status.lastOk) > 2 * 3600000 : true;
  const banner = !status.items ? `<div class="callout">Nothing saved yet. Headlines are fetched whenever the box is online; the first batch arrives a few minutes after it starts.</div>`
    : (!online || stale) ? `<div class="callout news-stale"><b>Last known news.</b> The newest item was saved ${status.newest ? ago(status.newest, now.getTime()) : 'a while ago'}${status.lastOk ? `; the feeds last answered ${ago(status.lastOk, now.getTime())}` : ''}. Everything below stays readable with no internet.</div>` : '';
  const sources = status.list.filter(f => !cat || f.cat === cat).sort((a, b) => a.name.localeCompare(b.name));
  const tabs = [['', 'All'], ...Object.entries(CATEGORIES)].map(([k, label]) => `<a class="chip ${k === cat ? 'on' : ''}" href="${qs({ cat: k, feed: '', page: 1 })}">${label}</a>`).join('');
  const groups = []; let last = null;
  for (const i of items) { const d = dayKey(i.at || i.seen, tz); if (d !== last) { groups.push({ day: d, items: [] }); last = d; } groups[groups.length - 1].items.push(i); }
  const row = i => `<li>${i.link ? `<a href="${esc(i.link)}" target="_blank" rel="noopener">${esc(i.title)}</a>` : `<span>${esc(i.title)}</span>`}${i.summary ? `<p>${esc(i.summary)}</p>` : ''}<span class="f-meta"><a href="${qs({ feed: i.feed, page: 1 })}" class="src">${esc(i.source)}</a> · ${clock(i.at || i.seen, tz)} · ${ago(i.at || i.seen, now.getTime())}</span></li>`;
  return `
<div class="news-head">
  <div><h1>News</h1>
  <p class="lede">${status.feeds} sources, saved on this box as they publish. Current while the internet is up and still here when it is not: the last thing the world said before the line went quiet.</p></div>
  <p class="small news-status">${status.lastOk ? `Feeds last answered <b>${ago(status.lastOk, now.getTime())}</b>` : 'Feeds not reached yet'}${status.answering ? ` · <b>${status.answering}</b> of ${status.feeds} sources answering` : ''} · <b>${status.items.toLocaleString()}</b> items saved${status.running ? ' · fetching now…' : ''}${online ? ` <form method="post" action="/news/refresh" class="inline"><button class="ghost small" type="submit">Fetch now</button></form>` : ''}</p>
</div>
${banner}
<form method="get" action="/news" class="news-filter">
  ${cat ? `<input type="hidden" name="cat" value="${esc(cat)}">` : ''}
  <input type="search" name="q" value="${esc(q)}" placeholder="Search saved headlines…" aria-label="Search saved headlines">
  <select name="feed" aria-label="Source"><option value="">All sources${cat ? ' in ' + CATEGORIES[cat] : ''}</option>${sources.map(f => `<option value="${esc(f.url)}" ${f.url === feed ? 'selected' : ''}>${esc(f.name)}${f.error && (!f.last_ok || f.last_ok < f.last_try) ? ' (not answering)' : ''}</option>`).join('')}</select>
  <button type="submit">Show</button>${q || feed ? `<a class="ghost small" href="${qs({ q: '', feed: '', page: 1 })}">Clear</a>` : ''}
</form>
<div class="chips news-cats">${tabs}</div>
${items.length ? groups.map(g => `<h2 class="news-day">${esc(g.day)}</h2><ol class="feed news-list">${g.items.map(row).join('')}</ol>`).join('') : `<p class="empty">${q ? 'Nothing saved matches that.' : 'Nothing saved in this view yet.'}</p>`}
<div class="pager">${page > 1 ? `<a href="${qs({ page: page - 1 })}">← Newer</a>` : '<span></span>'}${more ? `<a href="${qs({ page: page + 1 })}">Older →</a>` : ''}</div>
<p class="small news-foot">Only titles and a line or two are kept, about half a kilobyte each, at most 80 per source, so the whole archive stays a few megabytes. Links open the publisher's site and only work while online. Add your own local sources under Settings → Advanced → News.</p>`;
}
