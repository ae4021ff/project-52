// The calendar: dates people write down (tagged with who wrote them) beside the dates the household counters
// predict: the day the water, food, generator fuel and each medication run out, and when stock expires.
// Everything is computed on request from the same numbers the dashboard shows; nothing is scheduled or stored twice.
import { events, tasks, inventory } from './db.js';

export const LAYERS = {
  events: { label: 'Events', hint: 'What people wrote down' },
  tasks: { label: 'Tasks due', hint: 'Open tasks with a due date' },
  water: { label: 'Water runs out', hint: 'From the inventory, people at home and litres a day' },
  food: { label: 'Food runs out', hint: 'From the inventory, people at home and calories a day' },
  fuel: { label: 'Generator fuel', hint: 'From the fuel on hand and the hours a day it runs' },
  meds: { label: 'Medications run out', hint: 'Each medication with a count on hand' },
  expiry: { label: 'Stock expires', hint: 'Inventory items with an expiry date' },
};
export const DEFAULT_SHOW = Object.keys(LAYERS);

// Date arithmetic on YYYY-MM-DD strings, in UTC so no local clock change can skip or repeat a day.
const toMs = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromMs = ms => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => fromMs(toMs(iso) + n * 86400000);
export const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / 86400000);
export const today = tz => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); } };
export const monthOf = iso => iso.slice(0, 7);
export const monthStart = ym => ym + '-01';
export const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return fromMs(Date.UTC(y, m, 0)); };
export const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return fromMs(Date.UTC(y, m - 1 + n, 1)).slice(0, 7); };
export const parseShow = v => { if (v === undefined || v === null || v === '') return DEFAULT_SHOW; const set = String(v).split(',').map(s => s.trim()).filter(k => LAYERS[k]); return set; };

// Each day a repeating or multi-day event lands on inside [from, to].
export function occurrences(e, from, to) {
  const out = [];
  if (!e.repeat) { const a = e.date > from ? e.date : from, b = (e.end || e.date) < to ? (e.end || e.date) : to; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; }
  if (e.repeat === 'weekly') { let d = e.date; if (d < from) d = addDays(d, Math.ceil(daysBetween(d, from) / 7) * 7); for (; d <= to; d = addDays(d, 7)) out.push(d); }
  else if (e.repeat === 'monthly') { const dom = e.date.slice(8); for (let ym = monthOf(from); monthStart(ym) <= to; ym = shiftMonth(ym, 1)) { const d = ym + '-' + dom; if (d >= e.date && d >= from && d <= to && d <= monthEnd(ym)) out.push(d); } }
  else if (e.repeat === 'yearly') { const md = e.date.slice(5); for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) { const d = `${y}-${md}`; if (d >= e.date && d >= from && d <= to && d <= monthEnd(d.slice(0, 7))) out.push(d); } }
  return out;
}

const runOut = (days, t) => days === null || days === undefined || !Number.isFinite(days) ? null : addDays(t, Math.max(0, Math.floor(days)));

// Every dated item in [from, to] for the chosen layers. `house` is houseNow(); `u` the unit formatter.
export function items({ from, to, show = DEFAULT_SHOW, house, u, tz }) {
  const t = today(tz); const on = new Set(show); const out = [];
  const push = o => { if (o.date >= from && o.date <= to) out.push(o); };
  if (on.has('events')) for (const e of events.range(from, to)) for (const d of occurrences(e, from, to)) push({ layer: 'events', date: d, time: e.time, title: e.title, who: e.who, notes: e.notes, id: e.id, repeat: e.repeat, span: e.end && !e.repeat ? daysBetween(e.date, e.end) + 1 : 1, first: d === e.date });
  if (on.has('tasks')) for (const k of tasks.open()) if (k.due) push({ layer: 'tasks', date: k.due, title: k.title, who: k.owner, href: '/tasks', late: k.due < t });
  if (house) {
    const w = house.water, f = house.food, g = house.fuel && house.fuel.gen;
    if (on.has('water') && w && w.items) { const d = runOut(w.days, t); if (d) push({ layer: 'water', date: d, title: 'Water runs out', href: '/inventory#water', why: `${w.exact ? '' : 'about '}${u ? u.litres(w.litres) : Math.round(w.litres) + ' L'} for ${w.heads} at ${u ? u.litres(w.lpd) : w.lpd + ' L'} a day${w.yield > 0 ? ', counting your source' : ''}`, estimate: true }); }
    if (on.has('food') && f && f.items) { const d = runOut(f.days, t); if (d) push({ layer: 'food', date: d, title: 'Food runs out', href: '/inventory#food', why: `${Math.round(f.kcal / 1000)}k kcal for ${f.heads} at ${Math.round(f.kcalPerPerson)} a day${f.unknown.length ? `, ${f.unknown.length} item${f.unknown.length > 1 ? 's' : ''} uncounted` : ''}`, estimate: true }); }
    if (on.has('fuel') && g && g.litres > 0) { const d = runOut(g.days, t); if (d) push({ layer: 'fuel', date: d, title: 'Generator fuel runs out', href: '/inventory#fuel', why: `${u ? u.litres(g.litres) : Math.round(g.litres) + ' L'} ${g.fuel} at ${g.hours} h a day`, estimate: true }); }
    if (on.has('meds') && house.meds) for (const m of house.meds) { const d = runOut(m.days, t); if (d) push({ layer: 'meds', date: d, title: `${m.name} runs out`, who: m.person, href: m.petId ? `/pets/${m.petId}` : `/people/${m.personId}`, why: `${m.onHand} on hand, ${m.perDay} a day`, critical: !!m.critical, estimate: true }); }
  }
  if (on.has('expiry')) for (const i of inventory.all()) if (i.expires && i.expires >= from && i.expires <= to) push({ layer: 'expiry', date: i.expires, title: `${i.name} expires`, href: '/inventory', why: `${i.qty}${i.unit ? ' ' + i.unit : ''}${i.location ? ' in ' + i.location : ''}` });
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '~').localeCompare(b.time || '~') || a.layer.localeCompare(b.layer) || a.title.localeCompare(b.title));
}
