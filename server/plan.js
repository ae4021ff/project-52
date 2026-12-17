// Family plan: where we meet, where we go, when, who brings what, in what order. One plan per box.
// Stored as a few fields plus two ordered lists; exported as a branded PDF from server/pdf.js.
import { db } from './db.js';
import { Pdf, PAGE } from './pdf.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS plan_fields (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE IF NOT EXISTS plan_steps (id INTEGER PRIMARY KEY, position INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS plan_items (id INTEGER PRIMARY KEY, item TEXT NOT NULL, who TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', packed INTEGER NOT NULL DEFAULT 0);
`);
export const TABLES = ['plan_fields', 'plan_steps', 'plan_items'];

// The guided sections, in order. Each field: [key, label, hint, kind]. kind: 'text' | 'area'.
export const SECTIONS = [
  { key: 'when', n: 1, title: 'When we go', blurb: 'Decide this now, calmly, so nobody has to decide it in the moment.', fields: [
    ['trigger', 'What makes us leave', 'An evacuation order for our area. Fire within 10 miles. No power or water for 48 hours. Flood water reaching the road.', 'area'],
    ['decider', 'Who makes the call', 'Mum, or Sam if she is not home', 'text'],
    ['stay_put', 'When we stay put instead', 'Most emergencies are better ridden out at home. Write down what that looks like.', 'area'],
  ] },
  { key: 'meet', n: 2, title: 'Where we meet', blurb: 'Two spots: one just outside the house, one outside the neighbourhood in case the street is blocked.', fields: [
    ['meet_near', 'Near home', 'The big oak at the end of the driveway / the mailbox across the street', 'text'],
    ['meet_far', 'Outside the neighbourhood', 'The library car park on Main St / grandma\'s house', 'text'],
  ] },
  { key: 'go', n: 3, title: 'Where we\'re going', blurb: 'The place you would drive to. Write the address so anyone can give it to a stranger with a car.', fields: [
    ['dest_name', 'Destination', 'Aunt Jo\'s farm', 'text'],
    ['dest_address', 'Address', '123 County Road 9, Springfield', 'text'],
    ['dest_phone', 'Phone there', '', 'text'],
    ['dest_route', 'How we get there', 'Route 4 north, avoid the river bridge. About 90 minutes. Fuel up at Miller\'s if it is open.', 'area'],
    ['alt_name', 'Backup destination', 'The community shelter at the high school', 'text'],
    ['alt_address', 'Backup address', '', 'text'],
  ] },
  { key: 'call', n: 4, title: 'Who we call', blurb: 'An out-of-area contact is easier to reach than each other when local lines are jammed. Everyone checks in with them.', fields: [
    ['contact_name', 'Out-of-area contact', 'Uncle Dev in Denver', 'text'],
    ['contact_phone', 'Their phone', '', 'text'],
    ['contact_note', 'What to tell them', 'Where you are, who is with you, where you are heading, when you will call again.', 'area'],
  ] },
  { key: 'notes', n: 7, title: 'Don\'t forget', blurb: 'Pets, documents, medications, shut-offs. The things that get left behind in a hurry.', fields: [
    ['notes', 'Notes', 'Cat carrier is in the garage. Passports and insurance folder in the top desk drawer. Turn off the gas at the meter if we smell it. Grandad\'s insulin from the fridge, in the cool bag.', 'area'],
  ] },
];
export const KEYS = SECTIONS.flatMap(s => s.fields.map(f => f[0]));

export const plan = {
  fields() { const o = Object.fromEntries(KEYS.map(k => [k, ''])); let updated = null; for (const r of db.prepare('SELECT key, value, updated FROM plan_fields').all()) { if (k_ok(r.key)) o[r.key] = r.value; if (!updated || r.updated > updated) updated = r.updated; } return { ...o, updated }; },
  set(obj) {
    const up = db.prepare("INSERT INTO plan_fields (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated = datetime('now')");
    for (const [k, v] of Object.entries(obj)) if (k_ok(k)) up.run(k, String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, 2000));
  },
  steps: () => db.prepare('SELECT * FROM plan_steps ORDER BY position, id').all(),
  addStep(s) { const pos = (db.prepare('SELECT MAX(position) AS m FROM plan_steps').get().m || 0) + 1; return db.prepare('INSERT INTO plan_steps (position, title, detail, owner) VALUES (?,?,?,?)').run(pos, clean(s.title, 200), clean(s.detail, 1000), clean(s.owner, 80)); },
  updateStep: (id, s) => db.prepare('UPDATE plan_steps SET title=?, detail=?, owner=? WHERE id=?').run(clean(s.title, 200), clean(s.detail, 1000), clean(s.owner, 80), id),
  removeStep: id => db.prepare('DELETE FROM plan_steps WHERE id=?').run(id),
  moveStep(id, dir) {   // swap positions with the neighbour above (-1) or below (+1)
    const all = plan.steps(); const i = all.findIndex(s => s.id === id); const j = i + dir; if (i < 0 || j < 0 || j >= all.length) return;
    const set = db.prepare('UPDATE plan_steps SET position=? WHERE id=?');
    all.forEach((s, k) => set.run(k + 1, s.id));   // normalise first, then swap
    set.run(j + 1, all[i].id); set.run(i + 1, all[j].id);
  },
  items: () => db.prepare('SELECT * FROM plan_items ORDER BY who, id').all(),
  addItem: it => db.prepare('INSERT INTO plan_items (item, who, notes) VALUES (?,?,?)').run(clean(it.item, 200), clean(it.who, 80), clean(it.notes, 500)),
  updateItem: (id, it) => db.prepare('UPDATE plan_items SET item=?, who=?, notes=? WHERE id=?').run(clean(it.item, 200), clean(it.who, 80), clean(it.notes, 500), id),
  setPacked: (id, on) => db.prepare('UPDATE plan_items SET packed=? WHERE id=?').run(on ? 1 : 0, id),
  removeItem: id => db.prepare('DELETE FROM plan_items WHERE id=?').run(id),
  // How far along the plan is, for the page header: sections with at least one field filled.
  progress() { const f = plan.fields(); const done = SECTIONS.filter(s => s.fields.some(([k]) => f[k])).length + (plan.steps().length ? 1 : 0) + (plan.items().length ? 1 : 0); return { done, total: SECTIONS.length + 2 }; },
};
const k_ok = k => KEYS.includes(k);
const clean = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, n);

// ---- PDF ----
export function pdf({ household = '', location = '' } = {}) {
  const f = plan.fields(), steps = plan.steps(), items = plan.items();
  const title = household ? `${household} family plan` : 'Family plan';
  const date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const doc = new Pdf({
    margin: 54,
    header(d, n) {
      const H = 58;
      d.rect(0, PAGE.h - H, PAGE.w, H, { fill: '#1d2126' });
      d.mark(54, PAGE.h - H + 13, 32, { color: '#8fb4d6', lw: 5 });
      d.text(96, PAGE.h - 27, 'Project 52', { size: 13, bold: true, color: '#ffffff' });
      d.text(96, PAGE.h - 40, (location ? location.toUpperCase() + '  ·  ' : '') + 'FAMILY PLAN', { size: 7, color: '#9aa1a8' });
      d.text(PAGE.w - 54 - 34, PAGE.h - 34, `Page ${n}`, { size: 8, color: '#9aa1a8' });
      d.y = PAGE.h - H - 28;
      if (n === 1) {
        d.text(54, d.y - 18, title, { size: 22, bold: true });
        d.text(54, d.y - 34, `Printed ${date}. Keep a copy in the car, one by the door, one with the out-of-area contact.`, { size: 9, color: '#6b7279' });
        d.y -= 50; d.line(54, d.y, PAGE.w - 54, d.y, { color: '#2f6b9a', lw: 1.2 }); d.y -= 14;
      }
    },
    footer(d, n) { d.line(54, 40, PAGE.w - 54, 40); d.text(54, 28, 'Project 52  ·  offline survival library  ·  this page works when nothing else does', { size: 7, color: '#6b7279' }); },
  });
  const section = (n, t) => { doc.need(40); doc.space(6); doc.text(54, doc.y - 12, String(n).padStart(2, '0'), { size: 8, bold: true, color: '#2f6b9a' }); doc.text(74, doc.y - 13, t, { size: 14, bold: true }); doc.y -= 20; doc.line(54, doc.y, PAGE.w - 54, doc.y); doc.y -= 10; };
  for (const s of SECTIONS) {
    if (s.key === 'notes') continue;   // goes last
    section(s.n, s.title);
    for (const [k, label] of s.fields) doc.field(label, f[k]);
  }
  section(5, 'Steps, in order');
  if (!steps.length) doc.para('No steps written yet.', { color: '#9aa1a8' });
  steps.forEach((s, i) => {
    doc.need(30);
    const y0 = doc.y;
    doc.rect(54, y0 - 16, 16, 16, { fill: '#2f6b9a' }); doc.text(54 + (i + 1 < 10 ? 5 : 2.5), y0 - 11.5, String(i + 1), { size: 8, bold: true, color: '#ffffff' });
    doc.y = y0 + 1;
    doc.para(s.title + (s.owner ? `   —   ${s.owner}` : ''), { size: 10.5, bold: true, x: 78, w: doc.maxW - 24, after: s.detail ? 1 : 6 });
    if (s.detail) doc.para(s.detail, { size: 9.5, color: '#3f464d', x: 78, w: doc.maxW - 24, after: 7 });
  });
  section(6, 'Who brings what');
  if (!items.length) doc.para('Nothing assigned yet.', { color: '#9aa1a8' });
  else {
    const byWho = new Map(); for (const it of items) { const w = it.who || 'Anyone'; if (!byWho.has(w)) byWho.set(w, []); byWho.get(w).push(it); }
    for (const [who, list] of byWho) {
      doc.need(24); doc.para(who, { size: 10.5, bold: true, after: 2 });
      for (const it of list) {
        doc.need(16); const y0 = doc.y;
        doc.rect(60, y0 - 11, 8, 8, { stroke: '#6b7279', lw: .6 });
        doc.y = y0 + 1; doc.para(it.item + (it.notes ? `  ·  ${it.notes}` : ''), { size: 9.5, x: 74, w: doc.maxW - 20, after: 2 });
      }
      doc.space(4);
    }
  }
  const notes = SECTIONS.find(s => s.key === 'notes');
  section(notes.n, notes.title);
  doc.para(f.notes || 'Nothing noted yet.', { size: 10, color: f.notes ? '#1d2126' : '#9aa1a8' });
  return doc.end();
}
