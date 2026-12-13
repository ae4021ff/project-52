// Local messaging: everyone on the box's Wi-Fi can pick a name, chat privately with each other, and post to a
// shared family board. Plain HTTP on a home network: the PIN keeps a name from being borrowed, nothing more.
// Identity is a random token in a cookie; a name + PIN re-claims it from another device.
import { EventEmitter } from 'node:events';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { db } from './db.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS chat_users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, salt TEXT NOT NULL, pin TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
    created TEXT NOT NULL DEFAULT (datetime('now')), seen TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY, from_id INTEGER NOT NULL, to_id INTEGER,   -- to_id NULL = the family board
    body TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')));
  CREATE INDEX IF NOT EXISTS chat_messages_to ON chat_messages (to_id, id);
  CREATE INDEX IF NOT EXISTS chat_messages_from ON chat_messages (from_id, id);
  CREATE TABLE IF NOT EXISTS chat_reads (user_id INTEGER NOT NULL, peer INTEGER NOT NULL, last_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, peer));
`);

export const TABLES = ['chat_users', 'chat_messages', 'chat_reads'];
export const events = new EventEmitter(); events.setMaxListeners(500);
export const NAME_MAX = 24, BODY_MAX = 2000, BOARD = 0;   // peer id 0 = the board in chat_reads and in the API

const hash = (salt, pin) => createHash('sha256').update(`p52chat:${salt}:${pin}`).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const pub = u => u && { id: u.id, name: u.name, seen: u.seen, created: u.created };

export function cleanName(name) { return String(name || '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX); }
export function validPin(pin) { return /^\d{4,8}$/.test(String(pin || '')); }

// Returns { user, token } or { error }.
export function join(name, pin) {
  name = cleanName(name);
  if (name.length < 2) return { error: 'Pick a name of at least 2 characters.' };
  if (!/^[\p{L}\p{N} ._'-]+$/u.test(name)) return { error: 'Names can have letters, numbers, spaces and . _ \' -' };
  if (!validPin(pin)) return { error: 'The PIN is 4 to 8 digits.' };
  if (db.prepare('SELECT 1 FROM chat_users WHERE name = ?').get(name)) return { error: 'That name is taken. If it is yours, sign in with your PIN.' };
  const salt = randomBytes(8).toString('hex'), token = randomBytes(24).toString('hex');
  const r = db.prepare('INSERT INTO chat_users (name, salt, pin, token) VALUES (?,?,?,?)').run(name, salt, hash(salt, pin), token);
  const user = db.prepare('SELECT * FROM chat_users WHERE id = ?').get(Number(r.lastInsertRowid));
  events.emit('users');
  return { user: pub(user), token };
}

export function login(name, pin) {
  const u = db.prepare('SELECT * FROM chat_users WHERE name = ?').get(cleanName(name));
  if (!u || !validPin(pin) || !same(hash(u.salt, pin), u.pin)) return { error: 'No one by that name with that PIN.' };
  return { user: pub(u), token: u.token };
}

export function byToken(token) {
  if (!/^[a-f0-9]{48}$/.test(String(token || ''))) return null;
  const u = db.prepare('SELECT * FROM chat_users WHERE token = ?').get(token);
  return pub(u);
}
export function fromCookie(header) { const m = /(?:^|;\s*)p52m=([a-f0-9]{48})/.exec(header || ''); return m ? byToken(m[1]) : null; }

export function touch(id) { db.prepare("UPDATE chat_users SET seen = datetime('now') WHERE id = ?").run(id); }

export function changePin(id, oldPin, newPin) {
  const u = db.prepare('SELECT * FROM chat_users WHERE id = ?').get(id);
  if (!u || !validPin(oldPin) || !same(hash(u.salt, oldPin), u.pin)) return { error: 'The current PIN is wrong.' };
  if (!validPin(newPin)) return { error: 'The new PIN is 4 to 8 digits.' };
  db.prepare('UPDATE chat_users SET pin = ? WHERE id = ?').run(hash(u.salt, newPin), id);
  return { ok: true };
}

// Deletes the account and every message they sent or received.
export function remove(id) {
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM chat_messages WHERE from_id = ? OR to_id = ?').run(id, id);
    db.prepare('DELETE FROM chat_reads WHERE user_id = ? OR peer = ?').run(id, id);
    db.prepare('DELETE FROM chat_users WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  events.emit('users');
}

// Everyone except me, with unread counts; plus the board's unread count.
export function state(me) {
  const reads = Object.fromEntries(db.prepare('SELECT peer, last_id FROM chat_reads WHERE user_id = ?').all(me.id).map(r => [r.peer, r.last_id]));
  const unreadFrom = db.prepare('SELECT COUNT(*) AS n FROM chat_messages WHERE from_id = ? AND to_id = ? AND id > ?');
  const last = db.prepare('SELECT body, at, from_id FROM chat_messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 1');
  const users = db.prepare('SELECT id, name, seen FROM chat_users WHERE id != ? ORDER BY name COLLATE NOCASE').all(me.id).map(u => {
    const l = last.get(u.id, me.id, me.id, u.id);
    return { ...u, unread: unreadFrom.get(u.id, me.id, reads[u.id] || 0).n, last: l ? { body: l.body.slice(0, 80), at: l.at, mine: l.from_id === me.id } : null };
  });
  const bl = db.prepare('SELECT m.body, m.at, m.from_id, u.name FROM chat_messages m LEFT JOIN chat_users u ON u.id = m.from_id WHERE m.to_id IS NULL ORDER BY m.id DESC LIMIT 1').get();
  const board = {
    unread: db.prepare('SELECT COUNT(*) AS n FROM chat_messages WHERE to_id IS NULL AND from_id != ? AND id > ?').get(me.id, reads[BOARD] || 0).n,
    last: bl ? { body: bl.body.slice(0, 80), at: bl.at, mine: bl.from_id === me.id, name: bl.name || 'someone' } : null,
  };
  return { me: { id: me.id, name: me.name }, users, board };
}

// Thread with a peer (or the board when peer === 0). `after` for incremental fetches; `before` for scrolling back.
export function thread(me, peer, { after = 0, before = 0, limit = 60 } = {}) {
  limit = Math.min(Math.max(1, limit | 0), 200);
  const where = peer === BOARD ? 'm.to_id IS NULL' : '((m.from_id = ? AND m.to_id = ?) OR (m.from_id = ? AND m.to_id = ?))';
  const args = peer === BOARD ? [] : [me.id, peer, peer, me.id];
  let sql = `SELECT m.id, m.from_id, m.body, m.at, u.name FROM chat_messages m LEFT JOIN chat_users u ON u.id = m.from_id WHERE ${where}`;
  if (after) { sql += ' AND m.id > ? ORDER BY m.id LIMIT ?'; args.push(after, limit); }
  else if (before) { sql += ' AND m.id < ? ORDER BY m.id DESC LIMIT ?'; args.push(before, limit); }
  else { sql += ' ORDER BY m.id DESC LIMIT ?'; args.push(limit); }
  const rows = db.prepare(sql).all(...args);
  if (!after) rows.reverse();
  return rows.map(r => ({ id: r.id, from: r.from_id, name: r.name || 'someone', mine: r.from_id === me.id, body: r.body, at: r.at }));
}

export function send(me, peer, body) {
  body = String(body || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, BODY_MAX);
  if (!body) return { error: 'Nothing to send.' };
  if (peer !== BOARD && !db.prepare('SELECT 1 FROM chat_users WHERE id = ?').get(peer)) return { error: 'That person is gone.' };
  const r = db.prepare('INSERT INTO chat_messages (from_id, to_id, body) VALUES (?,?,?)').run(me.id, peer === BOARD ? null : peer, body);
  const id = Number(r.lastInsertRowid);
  markRead(me, peer, id);
  const msg = { id, from: me.id, to: peer, name: me.name, body, at: db.prepare('SELECT at FROM chat_messages WHERE id = ?').get(id).at };
  events.emit('message', msg);
  return { message: msg };
}

export function markRead(me, peer, lastId) {
  if (!lastId) { const r = db.prepare(peer === BOARD ? 'SELECT MAX(id) AS m FROM chat_messages WHERE to_id IS NULL' : 'SELECT MAX(id) AS m FROM chat_messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').get(...(peer === BOARD ? [] : [peer, me.id, me.id, peer])); lastId = r.m || 0; }
  db.prepare('INSERT INTO chat_reads (user_id, peer, last_id) VALUES (?,?,?) ON CONFLICT(user_id, peer) DO UPDATE SET last_id = MAX(last_id, excluded.last_id)').run(me.id, peer, lastId);
}

export function counts() { return { users: db.prepare('SELECT COUNT(*) AS n FROM chat_users').get().n, messages: db.prepare('SELECT COUNT(*) AS n FROM chat_messages').get().n }; }
