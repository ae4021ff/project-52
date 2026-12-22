// Dynamic data lives in SQLite via Node's built-in `node:sqlite` (Node >= 22.13).
// One file on disk, no daemon, survives power loss (WAL mode), trivially
// backed up by copying data/p52.db to a USB stick.
//
// Static guide content stays as markdown files in /content — that's the
// right "database" for text you want to read and edit with any tool.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';

const DATA_DIR = new URL('../data/', import.meta.url).pathname;
mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DATA_DIR + 'p52.db');
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS inventory (
    id        INTEGER PRIMARY KEY,
    category  TEXT NOT NULL,            -- water, food, medical, fuel, tools, other
    name      TEXT NOT NULL,
    qty       REAL NOT NULL DEFAULT 1,
    unit      TEXT NOT NULL DEFAULT '',
    location  TEXT NOT NULL DEFAULT '',
    expires   TEXT,                     -- ISO date or NULL
    notes     TEXT NOT NULL DEFAULT '',
    updated   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notes (
    id        INTEGER PRIMARY KEY,
    title     TEXT NOT NULL,
    body      TEXT NOT NULL DEFAULT '',
    created   TEXT NOT NULL DEFAULT (datetime('now')),
    updated   TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS log (
    id        INTEGER PRIMARY KEY,
    at        TEXT NOT NULL DEFAULT (datetime('now')),
    entry     TEXT NOT NULL
  );

  -- Full-text index over notes so they show up in site search.
  CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(title, body, content='notes', content_rowid='id');
  CREATE TRIGGER IF NOT EXISTS notes_ai AFTER INSERT ON notes BEGIN
    INSERT INTO notes_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
  END;
  CREATE TRIGGER IF NOT EXISTS notes_ad AFTER DELETE ON notes BEGIN
    INSERT INTO notes_fts(notes_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
  END;
  CREATE TRIGGER IF NOT EXISTS notes_au AFTER UPDATE ON notes BEGIN
    INSERT INTO notes_fts(notes_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
    INSERT INTO notes_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
  END;
`);

// ---- Inventory ----
// Container size: "24 bottles × 16.9 fl oz" is qty=24, each=16.9, each_unit='fl oz'. Exact water totals come from this.
for (const col of ['each REAL NOT NULL DEFAULT 0', "each_unit TEXT NOT NULL DEFAULT ''", 'kcal REAL NOT NULL DEFAULT 0']) { try { db.exec(`ALTER TABLE inventory ADD COLUMN ${col}`); } catch {} }   // kcal = calories per unit (0 = use the estimate)
export const VOLUME_UNITS = ['fl oz', 'ml', 'L', 'gal', 'qt', 'pt', 'cup', 'UK gal'];
export const inventory = {
  all: () => db.prepare('SELECT * FROM inventory ORDER BY category, name').all(),
  get: id => db.prepare('SELECT * FROM inventory WHERE id=?').get(id),
  add: ({ category, name, qty, unit, location, expires, notes, each, each_unit }) =>
    db.prepare('INSERT INTO inventory (category,name,qty,unit,location,expires,notes,each,each_unit) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(category || 'other', name, Number(qty) || 0, unit || '', location || '', expires || null, notes || '', Math.max(0, Number(each) || 0), VOLUME_UNITS.includes(each_unit) ? each_unit : ''),
  edit: (id, c) => { const cur = db.prepare('SELECT * FROM inventory WHERE id=?').get(id); if (!cur) return; const n = { ...cur, ...c }; db.prepare("UPDATE inventory SET name=?, location=?, expires=?, notes=?, updated=datetime('now') WHERE id=?").run(n.name, n.location || '', n.expires || null, n.notes || '', id); },
  merge: (fromId, intoId) => { const a = db.prepare('SELECT * FROM inventory WHERE id=?').get(fromId), b = db.prepare('SELECT * FROM inventory WHERE id=?').get(intoId); if (!a || !b || a.id === b.id) return null; db.prepare("UPDATE inventory SET qty = qty + ?, notes = CASE WHEN notes = '' THEN ? ELSE notes END, location = CASE WHEN location = '' THEN ? ELSE location END, updated=datetime('now') WHERE id=?").run(Number(a.qty) || 0, a.notes, a.location, b.id); db.prepare('DELETE FROM inventory WHERE id=?').run(a.id); return db.prepare('SELECT * FROM inventory WHERE id=?').get(b.id); },
  setKcal: (id, kcal) => db.prepare("UPDATE inventory SET kcal=?, updated=datetime('now') WHERE id=?").run(Math.max(0, Number(kcal) || 0), id),
  setSize: (id, each, each_unit) => db.prepare("UPDATE inventory SET each=?, each_unit=?, updated=datetime('now') WHERE id=?").run(Math.max(0, Number(each) || 0), VOLUME_UNITS.includes(each_unit) ? each_unit : '', id),
  setQty: (id, qty) => db.prepare("UPDATE inventory SET qty=?, updated=datetime('now') WHERE id=?").run(Number(qty) || 0, id),
  remove: id => db.prepare('DELETE FROM inventory WHERE id=?').run(id),
  expiringSoon: (days = 60) =>
    db.prepare("SELECT * FROM inventory WHERE expires IS NOT NULL AND expires <= date('now', ? || ' days') ORDER BY expires").all(String(days)),
};

// ---- Notes ----
export const notes = {
  all: () => db.prepare('SELECT * FROM notes ORDER BY updated DESC').all(),
  get: id => db.prepare('SELECT * FROM notes WHERE id=?').get(id),
  add: (title, body) => db.prepare('INSERT INTO notes (title, body) VALUES (?,?)').run(title, body),
  update: (id, title, body) => db.prepare("UPDATE notes SET title=?, body=?, updated=datetime('now') WHERE id=?").run(title, body, id),
  remove: id => db.prepare('DELETE FROM notes WHERE id=?').run(id),
  search: q => {
    // FTS5 query syntax is picky; quote each term so punctuation doesn't break it.
    const expr = q.split(/\s+/).filter(Boolean).map(t => `"${t.replace(/"/g, '""')}"*`).join(' ');
    if (!expr) return [];
    return db.prepare(`SELECT n.id, n.title, snippet(notes_fts, 1, '<mark>', '</mark>', '…', 24) AS snippet
                       FROM notes_fts JOIN notes n ON n.id = notes_fts.rowid
                       WHERE notes_fts MATCH ? ORDER BY rank LIMIT 20`).all(expr);
  },
};

// ---- Log (a running diary: "day 3, water down to 40L", etc.) ----
export const log = {
  recent: (n = 50) => db.prepare('SELECT * FROM log ORDER BY at DESC, id DESC LIMIT ?').all(n),
  add: entry => db.prepare('INSERT INTO log (entry) VALUES (?)').run(entry),
  remove: id => db.prepare('DELETE FROM log WHERE id=?').run(id),
};

// ---- Contacts (people, agencies, neighbours, doctors, radio nets) ----
db.exec(`
  CREATE TABLE IF NOT EXISTS contacts (
    id       INTEGER PRIMARY KEY,
    name     TEXT NOT NULL,
    role     TEXT NOT NULL DEFAULT '',      -- "neighbour / nurse", "county EMA", "vet"
    phone    TEXT NOT NULL DEFAULT '',
    radio    TEXT NOT NULL DEFAULT '',      -- GMRS ch / ham callsign / freq
    address  TEXT NOT NULL DEFAULT '',
    notes    TEXT NOT NULL DEFAULT '',
    updated  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS contacts_fts USING fts5(name, role, address, notes, content='contacts', content_rowid='id');
  CREATE TRIGGER IF NOT EXISTS contacts_ai AFTER INSERT ON contacts BEGIN
    INSERT INTO contacts_fts(rowid, name, role, address, notes) VALUES (new.id, new.name, new.role, new.address, new.notes); END;
  CREATE TRIGGER IF NOT EXISTS contacts_ad AFTER DELETE ON contacts BEGIN
    INSERT INTO contacts_fts(contacts_fts, rowid, name, role, address, notes) VALUES ('delete', old.id, old.name, old.role, old.address, old.notes); END;
  CREATE TRIGGER IF NOT EXISTS contacts_au AFTER UPDATE ON contacts BEGIN
    INSERT INTO contacts_fts(contacts_fts, rowid, name, role, address, notes) VALUES ('delete', old.id, old.name, old.role, old.address, old.notes);
    INSERT INTO contacts_fts(rowid, name, role, address, notes) VALUES (new.id, new.name, new.role, new.address, new.notes); END;

  CREATE TABLE IF NOT EXISTS recipes (
    id          INTEGER PRIMARY KEY,
    title       TEXT NOT NULL,
    tags        TEXT NOT NULL DEFAULT '',   -- "no-cook, shelf-stable, 4 servings"
    ingredients TEXT NOT NULL DEFAULT '',   -- one per line
    method      TEXT NOT NULL DEFAULT '',   -- markdown
    updated     TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS recipes_fts USING fts5(title, tags, ingredients, method, content='recipes', content_rowid='id');
  CREATE TRIGGER IF NOT EXISTS recipes_ai AFTER INSERT ON recipes BEGIN
    INSERT INTO recipes_fts(rowid, title, tags, ingredients, method) VALUES (new.id, new.title, new.tags, new.ingredients, new.method); END;
  CREATE TRIGGER IF NOT EXISTS recipes_ad AFTER DELETE ON recipes BEGIN
    INSERT INTO recipes_fts(recipes_fts, rowid, title, tags, ingredients, method) VALUES ('delete', old.id, old.title, old.tags, old.ingredients, old.method); END;
  CREATE TRIGGER IF NOT EXISTS recipes_au AFTER UPDATE ON recipes BEGIN
    INSERT INTO recipes_fts(recipes_fts, rowid, title, tags, ingredients, method) VALUES ('delete', old.id, old.title, old.tags, old.ingredients, old.method);
    INSERT INTO recipes_fts(rowid, title, tags, ingredients, method) VALUES (new.id, new.title, new.tags, new.ingredients, new.method); END;
`);

function ftsExpr(q) {
  return q.split(/\s+/).filter(Boolean).map(t => `"${t.replace(/"/g, '""')}"*`).join(' ');
}

export const contacts = {
  all: () => db.prepare('SELECT * FROM contacts ORDER BY name').all(),
  get: id => db.prepare('SELECT * FROM contacts WHERE id=?').get(id),
  add: c => db.prepare('INSERT INTO contacts (name,role,phone,radio,address,notes,skills) VALUES (?,?,?,?,?,?,?)')
    .run(c.name, c.role || '', c.phone || '', c.radio || '', c.address || '', c.notes || '', c.skills || ''),
  update: (id, c) => db.prepare("UPDATE contacts SET name=?,role=?,phone=?,radio=?,address=?,notes=?,skills=?,updated=datetime('now') WHERE id=?")
    .run(c.name, c.role || '', c.phone || '', c.radio || '', c.address || '', c.notes || '', c.skills || '', id),
  remove: id => db.prepare('DELETE FROM contacts WHERE id=?').run(id),
  search: q => { const e = ftsExpr(q); if (!e) return [];
    return db.prepare(`SELECT c.id, c.name AS title, c.role, snippet(contacts_fts, -1, '<mark>', '</mark>', '…', 20) AS snippet
      FROM contacts_fts JOIN contacts c ON c.id = contacts_fts.rowid WHERE contacts_fts MATCH ? ORDER BY rank LIMIT 20`).all(e); },
};

// Recipe columns added after the first release (safe to run every start)
for (const col of ['needs TEXT NOT NULL DEFAULT \'[]\'', 'optional TEXT NOT NULL DEFAULT \'[]\'', 'serves INTEGER', 'minutes INTEGER', 'fuel TEXT NOT NULL DEFAULT \'\'', 'source TEXT NOT NULL DEFAULT \'user\'']) {
  try { db.exec(`ALTER TABLE recipes ADD COLUMN ${col}`); } catch {}
}
const J = v => { try { return Array.isArray(v) ? v : JSON.parse(v || '[]'); } catch { return []; } };
export const recipes = {
  all: () => db.prepare('SELECT id, title, tags, updated, needs, optional, serves, minutes, fuel, source FROM recipes ORDER BY title').all().map(r => ({ ...r, needs: J(r.needs), optional: J(r.optional) })),
  get: id => { const r = db.prepare('SELECT * FROM recipes WHERE id=?').get(id); return r ? { ...r, needs: J(r.needs), optional: J(r.optional) } : r; },
  add: r => db.prepare('INSERT INTO recipes (title,tags,ingredients,method,needs,optional,serves,minutes,fuel,source) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(r.title, r.tags || '', r.ingredients || '', r.method || '', JSON.stringify(J(r.needs)), JSON.stringify(J(r.optional)), r.serves || null, r.minutes || null, r.fuel || '', r.source || 'user'),
  update: (id, r) => db.prepare("UPDATE recipes SET title=?,tags=?,ingredients=?,method=?,needs=?,optional=?,serves=?,minutes=?,fuel=?,updated=datetime('now') WHERE id=?")
    .run(r.title, r.tags || '', r.ingredients || '', r.method || '', JSON.stringify(J(r.needs)), JSON.stringify(J(r.optional)), r.serves || null, r.minutes || null, r.fuel || '', id),
  count: () => db.prepare('SELECT count(*) AS n FROM recipes').get().n,
  starterCount: () => db.prepare("SELECT count(*) AS n FROM recipes WHERE source = 'starter'").get().n,
  titles: () => new Set(db.prepare('SELECT title FROM recipes').all().map(r => r.title)),
  remove: id => db.prepare('DELETE FROM recipes WHERE id=?').run(id),
  search: q => { const e = ftsExpr(q); if (!e) return [];
    return db.prepare(`SELECT r.id, r.title, r.tags, snippet(recipes_fts, -1, '<mark>', '</mark>', '…', 20) AS snippet
      FROM recipes_fts JOIN recipes r ON r.id = recipes_fts.rowid WHERE recipes_fts MATCH ? ORDER BY rank LIMIT 20`).all(e); },
};

// ---- People (family profiles) ----
db.exec(`
  CREATE TABLE IF NOT EXISTS people (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    dob         TEXT NOT NULL DEFAULT '',
    blood_type  TEXT NOT NULL DEFAULT '',
    weight      TEXT NOT NULL DEFAULT '',   -- free text, "72 kg / 160 lb"
    allergies   TEXT NOT NULL DEFAULT '',
    conditions  TEXT NOT NULL DEFAULT '',
    medications TEXT NOT NULL DEFAULT '',   -- one per line: "Metformin 500mg — 2x daily with food — 90 on hand"
    doctor      TEXT NOT NULL DEFAULT '',
    notes       TEXT NOT NULL DEFAULT '',
    photo       TEXT NOT NULL DEFAULT '',   -- filename under data/photos/
    updated     TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS people_fts USING fts5(name, allergies, conditions, medications, notes, content='people', content_rowid='id');
  CREATE TRIGGER IF NOT EXISTS people_ai AFTER INSERT ON people BEGIN
    INSERT INTO people_fts(rowid, name, allergies, conditions, medications, notes) VALUES (new.id, new.name, new.allergies, new.conditions, new.medications, new.notes); END;
  CREATE TRIGGER IF NOT EXISTS people_ad AFTER DELETE ON people BEGIN
    INSERT INTO people_fts(people_fts, rowid, name, allergies, conditions, medications, notes) VALUES ('delete', old.id, old.name, old.allergies, old.conditions, old.medications, old.notes); END;
  CREATE TRIGGER IF NOT EXISTS people_au AFTER UPDATE ON people BEGIN
    INSERT INTO people_fts(people_fts, rowid, name, allergies, conditions, medications, notes) VALUES ('delete', old.id, old.name, old.allergies, old.conditions, old.medications, old.notes);
    INSERT INTO people_fts(rowid, name, allergies, conditions, medications, notes) VALUES (new.id, new.name, new.allergies, new.conditions, new.medications, new.notes); END;
`);

try { db.exec("ALTER TABLE people ADD COLUMN skills TEXT NOT NULL DEFAULT ''"); } catch {}
try { db.exec("ALTER TABLE people ADD COLUMN away INTEGER NOT NULL DEFAULT 0"); } catch {}   // 1 = looked after but lives elsewhere: left out of the dashboard counts
try { db.exec("ALTER TABLE contacts ADD COLUMN skills TEXT NOT NULL DEFAULT ''"); } catch {}
const PEOPLE_FIELDS = ['name', 'dob', 'blood_type', 'weight', 'allergies', 'conditions', 'medications', 'doctor', 'notes', 'skills'];
const pick = p => PEOPLE_FIELDS.map(k => (p[k] ?? '').toString().trim());
const flag = v => v === 1 || v === true || v === '1' || v === 'on' ? 1 : 0;

export const people = {
  all: () => db.prepare('SELECT * FROM people ORDER BY name').all(),
  get: id => db.prepare('SELECT * FROM people WHERE id=?').get(id),
  add: p => db.prepare(`INSERT INTO people (${PEOPLE_FIELDS.join(',')}, photo, away) VALUES (${PEOPLE_FIELDS.map(() => '?').join(',')}, ?, ?)`).run(...pick(p), p.photo || '', flag(p.away)),
  update: (id, p) => db.prepare(`UPDATE people SET ${PEOPLE_FIELDS.map(k => k + '=?').join(',')}, away=?, updated=datetime('now') WHERE id=?`).run(...pick(p), flag(p.away), id),
  setPhoto: (id, photo) => db.prepare('UPDATE people SET photo=? WHERE id=?').run(photo, id),
  remove: id => db.prepare('DELETE FROM people WHERE id=?').run(id),
  search: q => { const e = ftsExpr(q); if (!e) return [];
    return db.prepare(`SELECT p.id, p.name AS title, snippet(people_fts, -1, '<mark>', '</mark>', '…', 20) AS snippet
      FROM people_fts JOIN people p ON p.id = people_fts.rowid WHERE people_fts MATCH ? ORDER BY rank LIMIT 20`).all(e); },
};

// ---- Pets (animals in the household: species, meds, vet, feeding, photo) ----
db.exec(`
  CREATE TABLE IF NOT EXISTS pets (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    species     TEXT NOT NULL DEFAULT '',   -- dog, cat, rabbit, chickens…
    breed       TEXT NOT NULL DEFAULT '',
    sex         TEXT NOT NULL DEFAULT '',
    dob         TEXT NOT NULL DEFAULT '',
    weight      TEXT NOT NULL DEFAULT '',
    markings    TEXT NOT NULL DEFAULT '',   -- colour, markings, collar: what a stranger would need to recognise it
    microchip   TEXT NOT NULL DEFAULT '',
    allergies   TEXT NOT NULL DEFAULT '',
    conditions  TEXT NOT NULL DEFAULT '',
    medications TEXT NOT NULL DEFAULT '',   -- one per line, same shape as a person's
    vet         TEXT NOT NULL DEFAULT '',
    feeding     TEXT NOT NULL DEFAULT '',   -- what, how much, how often; what's on hand
    notes       TEXT NOT NULL DEFAULT '',
    photo       TEXT NOT NULL DEFAULT '',
    away        INTEGER NOT NULL DEFAULT 0,   -- lives elsewhere: medications left out of the dashboard
    updated     TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
try { db.exec("ALTER TABLE pets ADD COLUMN away INTEGER NOT NULL DEFAULT 0"); } catch {}
const PET_FIELDS = ['name', 'species', 'breed', 'sex', 'dob', 'weight', 'markings', 'microchip', 'allergies', 'conditions', 'medications', 'vet', 'feeding', 'notes'];
const pickPet = p => PET_FIELDS.map(k => (p[k] ?? '').toString().trim());
export const pets = {
  all: () => db.prepare('SELECT * FROM pets ORDER BY name').all(),
  get: id => db.prepare('SELECT * FROM pets WHERE id=?').get(id),
  add: p => db.prepare(`INSERT INTO pets (${PET_FIELDS.join(',')}, photo, away) VALUES (${PET_FIELDS.map(() => '?').join(',')}, ?, ?)`).run(...pickPet(p), p.photo || '', flag(p.away)),
  update: (id, p) => db.prepare(`UPDATE pets SET ${PET_FIELDS.map(k => k + '=?').join(',')}, away=?, updated=datetime('now') WHERE id=?`).run(...pickPet(p), flag(p.away), id),
  setPhoto: (id, photo) => db.prepare('UPDATE pets SET photo=? WHERE id=?').run(photo, id),
  remove: id => db.prepare('DELETE FROM pets WHERE id=?').run(id),
};

// ---- Tasks: who does what, by when ----
db.exec(`CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', due TEXT, done INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT (datetime('now')), updated TEXT NOT NULL DEFAULT (datetime('now')))`);
export const tasks = {
  all: () => db.prepare('SELECT * FROM tasks ORDER BY done, CASE WHEN due IS NULL THEN 1 ELSE 0 END, due, id').all(),
  open: () => db.prepare('SELECT * FROM tasks WHERE done = 0 ORDER BY CASE WHEN due IS NULL THEN 1 ELSE 0 END, due, id').all(),
  get: id => db.prepare('SELECT * FROM tasks WHERE id=?').get(id),
  add: t => db.prepare('INSERT INTO tasks (title, owner, due, notes) VALUES (?,?,?,?)').run(String(t.title).trim().slice(0, 200), (t.owner || '').trim().slice(0, 80), /^\d{4}-\d{2}-\d{2}$/.test(t.due || '') ? t.due : null, (t.notes || '').slice(0, 1000)),
  setDone: (id, done) => db.prepare("UPDATE tasks SET done=?, updated=datetime('now') WHERE id=?").run(done ? 1 : 0, id),
  update: (id, t) => db.prepare("UPDATE tasks SET title=?, owner=?, due=?, notes=?, updated=datetime('now') WHERE id=?").run(t.title, t.owner || '', t.due || null, t.notes || '', id),
  remove: id => db.prepare('DELETE FROM tasks WHERE id=?').run(id),
};

// ---- Calendar: events anyone in the house writes down, tagged with who wrote them ----
db.exec(`CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL, end TEXT, time TEXT, who TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  repeat TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT (datetime('now')))`);
const isoDay = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null;
export const EVENT_REPEATS = ['', 'weekly', 'monthly', 'yearly'];
export const events = {
  all: () => db.prepare('SELECT * FROM events ORDER BY date, time, id').all(),
  // Everything that can land in [from, to]: one-off and multi-day events in the window plus every repeating event that started by `to`.
  range: (from, to) => db.prepare("SELECT * FROM events WHERE (repeat != '' AND date <= ?) OR (date <= ? AND COALESCE(end, date) >= ?) ORDER BY date, time, id").all(to, to, from),
  get: id => db.prepare('SELECT * FROM events WHERE id=?').get(id),
  add: e => { const date = isoDay(e.date); if (!date) throw new Error('A date is needed (YYYY-MM-DD).'); const end = isoDay(e.end); return db.prepare('INSERT INTO events (title, date, end, time, who, notes, repeat) VALUES (?,?,?,?,?,?,?)').run(String(e.title).trim().slice(0, 200), date, end && end > date ? end : null, /^\d{2}:\d{2}$/.test(e.time || '') ? e.time : null, String(e.who || '').trim().slice(0, 80), String(e.notes || '').trim().slice(0, 1000), EVENT_REPEATS.includes(e.repeat) ? e.repeat : ''); },
  remove: id => db.prepare('DELETE FROM events WHERE id=?').run(id),
};

// ---- Settings (one household, so global key/value) ----
db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
const SETTING_DEFAULTS = {
  model: '',                // Ollama model for the Ask page; empty = default (qwen2.5:3b or OLLAMA_MODEL)
  water_lpd: '4',           // litres per person per day the water countdown assumes
  food_kcal: '2000',        // calories per person per day the food countdown assumes
  water_yield: '0',         // litres per day from a well, rain catchment or filtered source (sustains the water countdown)
  gen_fuel: 'gasoline',     // what the generator burns: gasoline | propane | diesel
  gen_lph: '1.9',           // litres per hour at typical load (0.5 gal/h is a small portable generator)
  gen_hours: '4',           // hours per day you plan to run it
  mirror_url: '',           // another Project 52 box to pull a nightly copy from (http://p52-2.local)
  mirror_pin: '',           // that box's PIN, if it has one
  units: 'metric',          // metric | imperial
  temp: 'C',                // C | F
  accent: '#4d8dff',        // the one accent colour: buttons, links, active tab, glow (Settings → Accent colour)
  location_name: '',        // free text, e.g. "Town, Region, Country"
  lat: '', lon: '',
  household_name: '',
  language: 'en',
  repo: '',            // GitHub owner/name this box pulls guides and recipes from
  branch: 'main',
  auto_sync: '1',
  code_word: '',           // family code word: said out loud or sent, it means "this is real, start the plan"
  wifi_ssid: 'Project52', // name of the box's own Wi-Fi network (hotspot), when the hardware can broadcast one
  wifi_band: 'bg',        // bg = 2.4 GHz (range, every device) | a = 5 GHz (faster, shorter range)
  cell_hosts: 'att.com, verizon.com, t-mobile.com',
  news_feeds: '',   // extra RSS/Atom feeds, 'Name | URL' per line (local paper, county alerts), shown under News → Near you   // mobile carriers the dashboard checks for reachability (their public sites)
  help: 'none',         // what the Ask page assumes about outside help: none | delayed | normal
};
export const settings = {
  all: () => { const o = { ...SETTING_DEFAULTS }; for (const r of db.prepare('SELECT key, value FROM settings').all()) o[r.key] = r.value; return o; },
  get: k => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k); return r ? r.value : SETTING_DEFAULTS[k] ?? ''; },
  set: (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v ?? '')),
  setMany: o => { for (const [k, v] of Object.entries(o)) settings.set(k, v); },
};

// ---- Full reset of household data (keeps guides, library, files, settings unless asked) ----
export function resetHousehold({ keepSettings = true } = {}) {
  db.exec('BEGIN');
  try {
    for (const t of ['inventory', 'notes', 'log', 'contacts', 'recipes', 'people', 'pets', 'events', 'chat_messages', 'chat_reads', 'chat_users', 'plan_fields', 'plan_steps', 'plan_items', 'plans']) { try { db.exec(`DELETE FROM ${t}`); } catch {} }
    for (const f of ['notes_fts', 'contacts_fts', 'recipes_fts', 'people_fts']) db.exec(`INSERT INTO ${f}(${f}) VALUES ('rebuild')`);
    if (!keepSettings) db.exec('DELETE FROM settings');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  db.exec('VACUUM');
}

// ---- Favorites (any page on the box) ----
db.exec(`CREATE TABLE IF NOT EXISTS favorites (url TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', added TEXT NOT NULL DEFAULT (datetime('now')))`);
export const favorites = {
  all: () => db.prepare('SELECT * FROM favorites ORDER BY kind, title').all(),
  has: url => !!db.prepare('SELECT 1 FROM favorites WHERE url = ?').get(url),
  toggle: (url, title, kind) => {
    if (favorites.has(url)) { db.prepare('DELETE FROM favorites WHERE url = ?').run(url); return false; }
    db.prepare('INSERT INTO favorites (url, title, kind) VALUES (?, ?, ?)').run(url, title, kind); return true;
  },
  remove: url => db.prepare('DELETE FROM favorites WHERE url = ?').run(url),
};

// ---- Radio directory (local stations, repeaters, nets, household channels) ----
db.exec(`
  CREATE TABLE IF NOT EXISTS radio (
    id        INTEGER PRIMARY KEY,
    kind      TEXT NOT NULL DEFAULT 'other',   -- broadcast | weather | repeater | simplex | net | household | other
    name      TEXT NOT NULL,
    freq      TEXT NOT NULL DEFAULT '',        -- "146.520", "760 kHz", "GMRS ch 17"
    mode      TEXT NOT NULL DEFAULT '',        -- FM, AM, SSB, DMR...
    offset    TEXT NOT NULL DEFAULT '',        -- repeater offset "+0.600" / "-"
    tone      TEXT NOT NULL DEFAULT '',        -- CTCSS/DCS "100.0"
    callsign  TEXT NOT NULL DEFAULT '',
    location  TEXT NOT NULL DEFAULT '',
    schedule  TEXT NOT NULL DEFAULT '',        -- "Mon 19:30", "top of hour"
    notes     TEXT NOT NULL DEFAULT '',
    updated   TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS radio_fts USING fts5(name, freq, callsign, location, notes, content='radio', content_rowid='id');
  CREATE TRIGGER IF NOT EXISTS radio_ai AFTER INSERT ON radio BEGIN INSERT INTO radio_fts(rowid, name, freq, callsign, location, notes) VALUES (new.id, new.name, new.freq, new.callsign, new.location, new.notes); END;
  CREATE TRIGGER IF NOT EXISTS radio_ad AFTER DELETE ON radio BEGIN INSERT INTO radio_fts(radio_fts, rowid, name, freq, callsign, location, notes) VALUES ('delete', old.id, old.name, old.freq, old.callsign, old.location, old.notes); END;
  CREATE TRIGGER IF NOT EXISTS radio_au AFTER UPDATE ON radio BEGIN
    INSERT INTO radio_fts(radio_fts, rowid, name, freq, callsign, location, notes) VALUES ('delete', old.id, old.name, old.freq, old.callsign, old.location, old.notes);
    INSERT INTO radio_fts(rowid, name, freq, callsign, location, notes) VALUES (new.id, new.name, new.freq, new.callsign, new.location, new.notes); END;
`);
const RADIO_COLS = ['kind', 'name', 'freq', 'mode', 'offset', 'tone', 'callsign', 'location', 'schedule', 'notes'];
const normF = f => { const s = String(f).trim(); return /^\d+(\.\d+)?$/.test(s) ? String(Number(s)) : s; };
const rpick = r => RADIO_COLS.map(k => (k === 'freq' ? normF(r[k] ?? '') : String(r[k] ?? '').trim()).slice(0, 200));
export const radio = {
  all: () => db.prepare('SELECT * FROM radio ORDER BY kind, name').all(),
  get: id => db.prepare('SELECT * FROM radio WHERE id=?').get(id),
  add: r => db.prepare(`INSERT INTO radio (${RADIO_COLS.join(',')}) VALUES (${RADIO_COLS.map(() => '?').join(',')})`).run(...rpick(r)),
  update: (id, r) => db.prepare(`UPDATE radio SET ${RADIO_COLS.map(k => k + '=?').join(',')}, updated=datetime('now') WHERE id=?`).run(...rpick(r), id),
  remove: id => db.prepare('DELETE FROM radio WHERE id=?').run(id),
  exists: (name, freq) => !!db.prepare('SELECT 1 FROM radio WHERE name=? AND freq=?').get(name, normF(freq)),
  clear: () => db.prepare('DELETE FROM radio').run(),
  count: () => db.prepare('SELECT count(*) AS n FROM radio').get().n,
};

// ---- Ask log (local only; helps tune retrieval) ----
db.exec(`CREATE TABLE IF NOT EXISTS asks (id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), person_id INTEGER, question TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '', answer TEXT NOT NULL DEFAULT '', ms INTEGER)`);
export const asks = {
  add: (question, personId, sources) => db.prepare('INSERT INTO asks (question, person_id, sources) VALUES (?, ?, ?)').run(question, personId || null, JSON.stringify(sources || [])).lastInsertRowid,
  finish: (id, answer, ms) => db.prepare('UPDATE asks SET answer=?, ms=? WHERE id=?').run(answer.slice(0, 4000), ms, id),
  recent: (n = 20) => db.prepare('SELECT * FROM asks ORDER BY id DESC LIMIT ?').all(n),
};
