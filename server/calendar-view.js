// The /calendar page: a month grid plus the next weeks as a list, with the layer filters as toggles.
import { esc } from './views.js';
import { LAYERS, DEFAULT_SHOW, addDays, daysBetween, monthStart, monthEnd, shiftMonth, monthOf } from './calendar.js';
import { EVENT_REPEATS } from './db.js';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const monthName = ym => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };
const dayName = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const dow = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
const clock = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const rel = (d, t) => { const n = daysBetween(t, d); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`; };

const pill = (i, t) => {
  const cls = `cal-item l-${i.layer}${i.critical ? ' crit' : ''}${i.late ? ' late' : ''}${i.date < t && i.layer !== 'events' ? ' past' : ''}`;
  const text = `${i.time ? `<time>${clock(i.time)}</time> ` : ''}${esc(i.title)}${i.who ? ` <small>· ${esc(i.who)}</small>` : ''}`;
  const title = [LAYERS[i.layer].label, i.why, i.notes].filter(Boolean).join(' · ');
  return i.href ? `<a class="${cls}" href="${esc(i.href)}" title="${esc(title)}">${text}</a>` : `<span class="${cls}" title="${esc(title)}">${text}</span>`;
};

export function calendarPage({ month, show, monthItems, upcoming, today, names = [], add = '' }) {
  const on = new Set(show);
  const qs = o => { const u = new URLSearchParams(); const v = { m: month, show: show.length === DEFAULT_SHOW.length ? '' : show.join(','), ...o }; for (const [k, x] of Object.entries(v)) if (x) u.set(k, x); const s = u.toString(); return '/calendar' + (s ? '?' + s : ''); };
  const toggle = k => { const next = on.has(k) ? show.filter(x => x !== k) : [...DEFAULT_SHOW.filter(x => on.has(x) || x === k)]; return qs({ show: next.length === DEFAULT_SHOW.length ? '' : next.join(',') || 'none' }); };
  const chips = Object.entries(LAYERS).map(([k, l]) => `<a class="chip cal-chip l-${k} ${on.has(k) ? 'on' : ''}" href="${toggle(k)}" title="${esc(l.hint)}" aria-pressed="${on.has(k)}"><i></i>${l.label}</a>`).join('');
  const byDay = {}; for (const i of monthItems) (byDay[i.date] ||= []).push(i);
  const first = monthStart(month), last = monthEnd(month);
  const cells = []; for (let i = 0; i < dow(first); i++) cells.push('<div class="cal-cell pad"></div>');
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const xs = byDay[d] || []; const shown = xs.slice(0, 4);
    cells.push(`<div class="cal-cell ${d === today ? 'today' : ''} ${d < today ? 'gone' : ''} ${xs.length ? 'has' : ''}"><a class="cal-num" href="${qs({ add: d })}#add" title="Add something on ${dayName(d)}">${+d.slice(8)}</a>${shown.map(i => pill(i, today)).join('')}${xs.length > shown.length ? `<span class="cal-more">+${xs.length - shown.length} more</span>` : ''}</div>`);
  }
  const groups = []; let lastDay = null;
  for (const i of upcoming) { if (i.date !== lastDay) { groups.push({ day: i.date, items: [] }); lastDay = i.date; } groups[groups.length - 1].items.push(i); }
  const row = i => `<li class="l-${i.layer}${i.critical ? ' crit' : ''}${i.late ? ' late' : ''}"><i class="dot"></i><div><b>${i.time ? `<time>${clock(i.time)}</time> ` : ''}${i.href ? `<a href="${esc(i.href)}">${esc(i.title)}</a>` : esc(i.title)}</b>${i.who ? ` <span class="small">· ${esc(i.who)}</span>` : ''}${i.why || i.notes ? `<small>${esc(i.why || i.notes)}${i.estimate ? ' · an estimate from today’s counts' : ''}</small>` : ''}${i.repeat ? `<small>repeats ${esc(i.repeat)}</small>` : ''}</div>${i.layer === 'events' ? `<form method="post" action="/calendar/${i.id}/delete" class="inline" onsubmit="return confirm('Delete this event${i.repeat ? ' and every repeat of it' : ''}?')"><button class="danger" title="Delete">✕</button></form>` : `<span class="small cal-layer">${{ tasks: 'Task', meds: 'Medication', expiry: 'Expiry' }[i.layer] || ''}</span>`}</li>`;
  const thisMonth = monthOf(today);
  return `
<div class="cal-head">
  <div><h1>Calendar</h1>
  <p class="lede">What is coming up: the dates people write down and the dates the counts predict, the day the water, the food, the fuel and each medication run out. The predictions move as the inventory changes.</p></div>
</div>
<div class="chips cal-filters">${chips}${show.length !== DEFAULT_SHOW.length ? `<a class="chip ghost-chip" href="${qs({ show: '' })}">Show all</a>` : ''}</div>
<details class="add" id="add" ${add ? 'open' : ''}><summary>+ Add to the calendar</summary>
<form method="post" action="/calendar" class="form">
  <label class="wide">What <input name="title" required placeholder="Check on the Kowalskis · Water-filter change · Grandma's birthday" ${add ? 'autofocus' : ''}></label>
  <label>Date <input name="date" type="date" required value="${esc(add || today)}"></label>
  <label>Until (optional) <input name="end" type="date"></label>
  <label>Time (optional) <input name="time" type="time"></label>
  <label>Repeats <select name="repeat">${EVENT_REPEATS.map(r => `<option value="${r}">${r ? r[0].toUpperCase() + r.slice(1) : 'No'}</option>`).join('')}</select></label>
  <label>Your name <input name="who" list="cal-names" placeholder="Who is writing this" data-remember="p52:who"><datalist id="cal-names">${names.map(n => `<option>${esc(n)}</option>`).join('')}</datalist></label>
  <label class="wide">Notes <input name="notes"></label>
  <input type="hidden" name="m" value="${esc(add ? monthOf(add) : month)}">
  <button type="submit">Add</button>
</form></details>
<div class="cal-nav">
  <a class="ghost" href="${qs({ m: shiftMonth(month, -1), add: '' })}" aria-label="Previous month">←</a>
  <h2>${monthName(month)}</h2>
  <a class="ghost" href="${qs({ m: shiftMonth(month, 1), add: '' })}" aria-label="Next month">→</a>
  ${month !== thisMonth ? `<a class="ghost small" href="${qs({ m: thisMonth, add: '' })}">Today</a>` : ''}
</div>
<div class="cal-grid" role="grid" aria-label="${monthName(month)}">${DOW.map(d => `<div class="cal-dow">${d}</div>`).join('')}${cells.join('')}</div>
<div class="cal-month-list">${Object.keys(byDay).sort().map(d => `<h3 class="cal-day ${d === today ? 'today' : ''}">${dayName(d)}</h3><ul class="cal-list">${byDay[d].map(row).join('')}</ul>`).join('') || `<p class="empty">Nothing in ${monthName(month)}${show.length !== DEFAULT_SHOW.length ? ' for the layers you have on' : ''}.</p>`}</div>
<section class="cal-upcoming">
  <h2>Next 60 days</h2>
  ${groups.length ? groups.map(g => `<h3 class="cal-day ${g.day === today ? 'today' : ''}">${dayName(g.day)} <span class="small">· ${rel(g.day, today)}</span></h3><ul class="cal-list">${g.items.map(row).join('')}</ul>`).join('') : `<p class="empty">Nothing in the next 60 days${show.length !== DEFAULT_SHOW.length ? ' for the layers you have on' : ''}. Add something above, or give the inventory counts so the run-out dates can be worked out.</p>`}
</section>
<p class="small cal-foot">Run-out dates come from today's counts divided by today's use, so they are estimates and move as you add or use stock. Medications come from each profile, tasks from <a href="/tasks">Tasks</a>, expiry dates from the <a href="/inventory">Inventory</a>. The assistant can add events too ("put Grandma's birthday on the calendar for March 4", "what's coming up this week").</p>`;
}
