// Zero-dependency smoke and abuse test. Run against a live server:  node test/smoke.mjs [http://localhost:8080]
// Every request must come back with a status < 500 and the server must still be alive afterwards.
const B = process.argv[2] || 'http://localhost:8080';
let fails = 0, n = 0;
const form = o => new URLSearchParams(o).toString();
async function hit(method, path, { body, type = 'application/x-www-form-urlencoded', expect, headers = {} } = {}) {
  n++;
  let r;
  try { r = await fetch(B + path, { method, body, headers: body ? { 'Content-Type': type, ...headers } : headers, redirect: 'manual' }); }
  catch (e) { fails++; console.log('✗ NETWORK', method, path, e.message); return null; }
  const ok = expect ? expect.includes(r.status) : r.status < 500;
  if (!ok) { fails++; console.log('✗', r.status, method, path, (await r.text()).slice(0, 120).replace(/\s+/g, ' ')); }
  return r;
}
const TAG = 'SMOKETEST';
// Snapshot the settings table so the junk this test posts into the settings form can be put back exactly.
let settingsSnapshot = null, dbPath = null;
try {
  const { DatabaseSync } = await import('node:sqlite');
  dbPath = new URL('../data/p52.db', import.meta.url).pathname;
  const d = new DatabaseSync(dbPath, { readOnly: true }); settingsSnapshot = d.prepare('SELECT key, value FROM settings').all(); d.close();
} catch { console.log('  (settings not snapshotted: database not reachable from here)'); }
const big = 'x'.repeat(50000);
const weird = ['', ' ', '"', '"a"b', '*', '()', 'a OR b', 'NOT', '-', '--', '\'; DROP TABLE docs; --', '%00', '%', '😀 água naïve 北京', '<script>alert(1)</script>', '../../etc/passwd', big.slice(0, 2000)];

console.log('→ pages');
for (const p of ['/', '/guide', '/dashboard', '/dashboard?partial=1', '/news', '/news?cat=world&q=the&page=2', '/news?cat=nope&feed=x', '/api/news?limit=5&q=a', '/calendar', '/calendar?m=2027-02&show=water,food', '/calendar?m=bad&show=none&add=2027-02-03', '/api/calendar', '/api/calendar?from=2026-01-01&to=2028-01-01&show=meds', '/api/pulse', '/api/ping', '/api/geocode?q=', '/api/geocode?q=%00', '/water', '/water/purifying-water', '/nope', '/water/nope', '/nope/nope', '/plan', '/plans', '/plan.pdf', '/plan/1', '/plan/1.pdf', '/inventory', '/notes', '/log', '/people', '/pets', '/contacts', '/recipes', '/recipes/pantry', '/library', '/maps', '/weather', '/ask', '/files', '/export', '/downloads', '/settings', '/favorites', '/radio', '/radio/print', '/radio/export.csv', '/login', '/update', '/update?done=1', '/update?running=1', '/api/update', '/api/wifi', '/backup.zip', '/api/status', '/api/downloads', '/static/style.css', '/static/manifest.json', '/skills', '/skills/fire-starting', '/export/download/inventory.csv', '/export/download/people.md'])
  await hit('GET', p);
for (const p of ['/notes/999999', '/recipes/999999', '/contacts/999999', '/people/999999', '/pets/999999', '/radio/999999', '/notes/abc', '/library/nope', '/library/nope/C/x', '/library/wikipedia_en_medicine_maxi/C/does-not-exist', '/library/wikipedia_en_medicine_maxi/Z/x', '/library/../../etc/passwd', '/files/../server/index.js', '/files/%2e%2e/server/index.js', '/static/../server/index.js', '/photos/zz.png', '/photos/../p52.db', '/maps/view?file=../../etc/passwd', '/maps/view', '/export/download/evil.sh', '/export/bundle.tgz?parts=../..', '/search', '/search?q=', '/api/search?q='])
  await hit('GET', p, { expect: [200, 303, 400, 403, 404] });

console.log('→ search abuse');
for (const q of weird) { await hit('GET', '/search?q=' + encodeURIComponent(q)); await hit('GET', '/api/search?q=' + encodeURIComponent(q)); }

console.log('→ forms: empty, junk, oversized');
await hit('POST', '/inventory', { body: form({}) });
await hit('POST', '/inventory', { body: form({ name: TAG + ' Junk', qty: 'abc', unit: big.slice(0, 300), expires: 'not-a-date', category: 'zzz' }) });
await hit('POST', '/inventory', { body: form({ name: TAG + big }) });
await hit('POST', '/inventory/999999/qty', { body: form({ qty: 'x', delta: 'y' }) });
await hit('POST', '/inventory/abc/qty', { body: form({ qty: '1' }), expect: [303, 404] });
await hit('POST', '/inventory/999999/delete', { body: form({}) });
// water arithmetic: 24 × 16.9 fl oz + 2 × 5 gal + 3 × "5 Gallons" must add exactly 11.9976 + 37.8541 + 56.7812 L
{
  const before = (await (await fetch(B + '/api/status')).json()).water.litres;
  await hit('POST', '/inventory', { body: form({ name: TAG + ' bottles', category: 'water', qty: 24, unit: 'bottles', each: 16.9, each_unit: 'fl oz' }) });
  await hit('POST', '/inventory', { body: form({ name: TAG + ' jugs', category: 'water', qty: 2, unit: 'jugs', each: 5, each_unit: 'gal' }) });
  await hit('POST', '/inventory', { body: form({ name: TAG + ' reserve', category: 'water', qty: 3, unit: '5 Gallons' }) });
  await hit('POST', '/inventory', { body: form({ name: TAG + ' bad size', category: 'water', qty: 1, unit: 'bottles', each: 'abc', each_unit: 'furlongs' }) });
  const after = (await (await fetch(B + '/api/status')).json()).water.litres;
  const expect = 24 * 16.9 * 0.0295735 + 2 * 5 * 3.78541 + 3 * 5 * 3.78541 + 0.5;   // + the unsized bottle, guessed at 0.5 L and flagged
  n++; if (Math.abs(after - before - expect) > 0.01) { fails++; console.log('✗ water total off: got', (after - before).toFixed(3), 'L, expected', expect.toFixed(3)); } else console.log('  water arithmetic ok (+' + expect.toFixed(2) + ' L)');
}
// chat actions must not run on junk, and the parser must survive every weird string
for (const w of weird) await hit('POST', '/api/ask', { body: JSON.stringify({ q: 'add ' + TAG + ' ' + w, history: [], pending: '../x' }), type: 'application/json' });
await hit('POST', '/api/ask', { body: JSON.stringify({ q: 'yes', history: [], pending: 'nonexistent' }), type: 'application/json' });
await hit('POST', '/api/ask', { body: 'not json', type: 'application/json', expect: [400] });
await hit('POST', '/notes', { body: form({}) });
await hit('POST', '/notes', { body: form({ title: TAG + ' ' + weird[12], body: weird[13] }) });
await hit('POST', '/notes/999999', { body: form({ title: 'x', body: 'y' }) });
await hit('POST', '/log', { body: form({ entry: '' }) });
await hit('POST', '/log', { body: form({ entry: TAG + big }) });
await hit('POST', '/contacts', { body: form({}) });
await hit('POST', '/contacts', { body: form({ name: TAG + ' ' + weird[12], phone: weird[13] }) });
await hit('POST', '/contacts/999999', { body: form({ name: 'x' }) });
await hit('POST', '/recipes', { body: form({}) });
await hit('POST', '/recipes', { body: form({ title: TAG + ' recipe', serves: 'many', minutes: '-5', fuel: 'nuclear', needs: 'not-a-key' }) });
await hit('POST', '/recipes/999999', { body: form({ title: 'x' }) });
await hit('POST', '/recipes/pantry', { body: form({}) });                           // zero ticked
await hit('POST', '/recipes/pantry', { body: form({ have: 'salt' }) });             // one ticked
await hit('POST', '/recipes/pantry', { body: form({ have: 'not-a-real-key' }) });
await hit('POST', '/recipes/pantry', { body: form({ from_inventory: '1' }) });
await hit('POST', '/recipes/pantry', { body: form({ clear: '1' }) });
await hit('POST', '/radio', { body: form({}) });
await hit('POST', '/radio', { body: form({ name: TAG + ' ' + weird[12], freq: weird[11], kind: 'zzz' }) });
await hit('POST', '/radio/import', { body: form({ csv: '' }) });
await hit('POST', '/radio/import', { body: form({ csv: 'garbage,,,\n"unterminated' }) });
await hit('POST', '/radio/import', { body: form({ csv: big }) });
await hit('POST', '/radio/presets', { body: form({ p: '999' }) });   // invalid index: adds nothing
await hit('POST', '/favorites/toggle', { body: form({}) , expect: [400] });
await hit('POST', '/favorites/toggle', { body: form({ url: 'javascript:alert(1)', title: 'x' }), expect: [400] });
await hit('POST', '/favorites/toggle', { body: form({ url: '/guide', title: big }) });
await hit('POST', '/favorites/toggle', { body: form({ url: '/guide', title: 'x' }) });   // toggle back
await hit('POST', '/settings', { body: form({ units: 'furlongs', temp: 'K', lat: 'abc', lon: '999', household_name: big }) });
await hit('POST', '/settings/reset', { body: form({ confirm: 'reset' }), expect: [400] });
await hit('POST', '/settings/reset', { body: form({}), expect: [400] });
await hit('POST', '/settings/pin', { body: form({ pin: '12', pin2: '12' }), expect: [400] });
await hit('POST', '/settings/pin', { body: form({ pin: '1234', pin2: '9999' }), expect: [400] });
await hit('POST', '/login', { body: form({ pin: '' }), expect: [303, 401] });
await hit('POST', '/export', { body: form({ dest: '/etc', parts: 'data' }), expect: [400] });
await hit('POST', '/export', { body: form({}), expect: [400] });
await hit('POST', '/downloads/zim', { body: form({ name: '../../x' }), expect: [303, 400] });
await hit('POST', '/downloads/map', { body: form({ radius: 'x', maxzoom: 'y', name: weird[14] }), expect: [303, 400] });
await hit('POST', '/downloads/cancel/999999', { body: form({}) });
await hit('GET', '/api/sync');
await hit('POST', '/downloads/sync', { body: form({}), expect: [303, 400] });
await hit('POST', '/downloads/sync', { body: form({ force: '1' }), expect: [303, 400] });
await hit('POST', '/settings', { body: form({ sync_form: '1', repo: 'javascript:alert(1)', branch: '../../x' }) });
await hit('POST', '/settings', { body: form({ sync_form: '1', repo: big, branch: big }) });
await hit('POST', '/ask', { body: form({}), expect: [404] });
await hit('GET', '/api/ask?q=' + encodeURIComponent(TAG + ' ' + weird[13]));
await hit('GET', '/api/ask?q=' + encodeURIComponent(TAG + ' ' + weird[12]));
await hit('GET', '/api/ask?q=&person=abc');

console.log('→ multipart: people');
await hit('POST', '/people', { body: 'not multipart', type: 'text/plain', expect: [303, 400] });
const bnd = 'xxBOUNDARYxx';
const mp = (fields, file) => {
  let b = '';
  for (const [k, v] of Object.entries(fields)) b += `--${bnd}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
  if (file) b += `--${bnd}\r\nContent-Disposition: form-data; name="photo"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n${file.data}\r\n`;
  return b + `--${bnd}--\r\n`;
};
await hit('POST', '/people', { body: mp({}), type: `multipart/form-data; boundary=${bnd}` });
await hit('POST', '/people', { body: mp({ name: TAG + ' person', medications: big.slice(0, 5000) }, { name: 'evil.html', type: 'text/html', data: '<script>' }), type: `multipart/form-data; boundary=${bnd}` });
await hit('POST', '/people', { body: mp({ name: TAG + ' person 2' }, { name: '../../x.png', type: 'image/png', data: 'notapng' }), type: `multipart/form-data; boundary=${bnd}` });
await hit('POST', '/people', { body: `--${bnd}\r\nbroken`, type: `multipart/form-data; boundary=${bnd}`, expect: [303, 400] });
await hit('POST', '/people', { body: 'zzz', type: `multipart/form-data; boundary=${bnd}`, expect: [400] });
await hit('POST', '/people/999999', { body: mp({ name: 'x' }), type: `multipart/form-data; boundary=${bnd}` });
await hit('POST', '/people/999999/delete', { body: form({}) });
await hit('POST', '/pets', { body: mp({}), type: `multipart/form-data; boundary=${bnd}` });
await hit('POST', '/pets', { body: mp({ name: TAG + ' dog', species: weird[12], medications: 'Phenobarbital 30 mg — twice daily — 60 tablets on hand' }, { name: 'x.png', type: 'image/png', data: 'notapng' }), type: `multipart/form-data; boundary=${bnd}` });
await hit('POST', '/pets/999999', { body: mp({ name: 'x' }), type: `multipart/form-data; boundary=${bnd}` });
await hit('POST', '/pets/999999/delete', { body: form({}) });
await hit('POST', '/settings/restore-file', { body: mp({ confirm: 'RESTORE' }, { name: 'x.zip', type: 'application/zip', data: 'not a zip at all' }), type: `multipart/form-data; boundary=${bnd}`, expect: [400] });
await hit('POST', '/settings/restore-file', { body: mp({ confirm: 'nope' }, { name: 'x.zip', type: 'application/zip', data: 'x' }), type: `multipart/form-data; boundary=${bnd}`, expect: [400] });
await hit('POST', '/settings/restore-file', { body: mp({ confirm: 'RESTORE' }), type: `multipart/form-data; boundary=${bnd}`, expect: [400] });
await hit('POST', '/backup/download', { body: form({ passphrase: 'smoke test' }) });
console.log('→ oversized bodies');
await hit('POST', '/notes', { body: form({ title: TAG + ' t', body: 'y'.repeat(1500000) }), expect: [413] });
await hit('GET', '/' + 'a'.repeat(5000), { expect: [404, 414] });
// A 9 KB URL: Node closes the connection (431/400) — either response or a dropped socket is acceptable
try { const r = await fetch(B + '/search?q=' + 'a'.repeat(9000)); n++; if (r.status >= 500) { fails++; console.log('✗', r.status, 'huge url'); } } catch { n++; }

console.log('→ chat: join, sign in, private thread, board, bad input, leave');
{
  const fail = msg => { fails++; console.log('✗ chat:', msg); };
  const cookieOf = r => ((r.headers.get('set-cookie') || '').match(/p52m=[a-f0-9]{48}/) || [''])[0];
  const a = await hit('POST', '/messages/join', { body: form({ name: TAG + ' Ann', pin: '1234' }), expect: [303] });
  const b = await hit('POST', '/messages/join', { body: form({ name: TAG + ' Bob', pin: '5678' }), expect: [303] });
  const ca = cookieOf(a), cb = cookieOf(b);
  if (!ca || !cb) fail('chat join did not set a cookie');
  await hit('POST', '/messages/join', { body: form({ name: TAG + ' Ann', pin: '0000' }), expect: [303] });            // taken
  await hit('POST', '/messages/join', { body: form({ name: 'x', pin: '12' }), expect: [303] });                        // too short
  await hit('POST', '/messages/login', { body: form({ name: TAG + ' Ann', pin: '9999' }), expect: [303] });           // wrong pin
  await hit('GET', '/messages', { expect: [200] });
  await hit('GET', '/messages', { headers: { Cookie: ca }, expect: [200] });
  await hit('GET', '/api/messages/state', { expect: [401] });
  const st = await (await fetch(B + '/api/messages/state', { headers: { Cookie: ca } })).json();
  const bob = st.users.find(u => u.name === TAG + ' Bob'); if (!bob) fail('chat state is missing the other user');
  const sendAs = (c, w, body) => fetch(B + '/api/messages/send', { method: 'POST', headers: { Cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify({ with: w, body }) }).then(r => r.json());
  const before = await (await fetch(B + '/api/messages/state', { headers: { Cookie: cb } })).json();
  if ((await sendAs(ca, bob.id, 'hi bob ' + TAG)).error) fail('chat send failed');
  if ((await sendAs(ca, 'board', 'board post ' + TAG)).error) fail('chat board post failed');
  if (!(await sendAs(ca, 999999, 'nobody')).error) fail('chat sent to a missing user');
  if (!(await sendAs(ca, bob.id, '   ')).error) fail('chat sent an empty message');
  if ((await sendAs(ca, bob.id, big)).error) fail('chat rejected a long message instead of trimming it');
  const stb = await (await fetch(B + '/api/messages/state', { headers: { Cookie: cb } })).json();
  const ann = stb.users.find(u => u.name === TAG + ' Ann'); if (!ann || ann.unread !== 2) fail('chat unread count wrong: ' + (ann && ann.unread));
  if (stb.board.unread !== before.board.unread + 1) fail('chat board unread wrong: ' + stb.board.unread);
  const th = await (await fetch(B + '/api/messages/thread?with=' + ann.id, { headers: { Cookie: cb } })).json();
  if (th.messages.length !== 2 || th.messages[0].body !== 'hi bob ' + TAG || th.messages[0].mine) fail('chat thread wrong');
  const st2 = await (await fetch(B + '/api/messages/state', { headers: { Cookie: cb } })).json();
  if (st2.users.find(u => u.id === ann.id).unread !== 0) fail('chat thread fetch did not mark read');
  const tha = await (await fetch(B + '/api/messages/thread?with=' + ann.id, { headers: { Cookie: ca } })).json();
  if (tha.messages.length !== 0) fail('chat thread leaked to self-with-self');
  await hit('GET', '/api/messages/thread?with=abc', { headers: { Cookie: ca }, expect: [400] });
  await hit('GET', '/api/messages/thread?with=board', { headers: { Cookie: ca }, expect: [200] });
  await hit('POST', '/messages/pin', { body: form({ old: '1234', pin: '4321' }), headers: { Cookie: ca }, expect: [303] });
  const relog = await hit('POST', '/messages/login', { body: form({ name: TAG + ' Ann', pin: '4321' }), expect: [303] });
  if (!cookieOf(relog)) fail('chat login after pin change failed');
  await hit('POST', '/messages/leave', { body: form({ confirm: 'yes' }), headers: { Cookie: cb }, expect: [303] });
  const st3 = await (await fetch(B + '/api/messages/state', { headers: { Cookie: ca } })).json();
  if (st3.users.find(u => u.id === bob.id)) fail('chat leave did not remove the user');
}

console.log('→ clean up everything tagged ' + TAG);
// Tagged rows are removed straight from the database when it's reachable (same machine); the tag makes this safe.
try {
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(new URL('../data/p52.db', import.meta.url).pathname);
  const like = `%${TAG}%`;
  const counts = {};
  for (const [t, col] of [['inventory', 'name'], ['notes', 'title'], ['recipes', 'title'], ['contacts', 'name'], ['radio', 'name'], ['log', 'entry'], ['people', 'name'], ['pets', 'name']]) counts[t] = d.prepare(`DELETE FROM ${t} WHERE ${col} LIKE ?`).run(like).changes;
  counts.favorites = d.prepare("DELETE FROM favorites WHERE title LIKE ? OR url = '/guide'").run(like).changes;
  counts.asks = d.prepare('DELETE FROM asks WHERE question LIKE ?').run(like).changes;
  try { counts.chat_messages = d.prepare('DELETE FROM chat_messages WHERE body LIKE ? OR from_id IN (SELECT id FROM chat_users WHERE name LIKE ?)').run(like, like).changes; d.prepare('DELETE FROM chat_reads WHERE user_id IN (SELECT id FROM chat_users WHERE name LIKE ?)').run(like); counts.chat_users = d.prepare('DELETE FROM chat_users WHERE name LIKE ?').run(like).changes; } catch {}
  if (settingsSnapshot) { d.exec('DELETE FROM settings'); const ins = d.prepare('INSERT INTO settings (key, value) VALUES (?, ?)'); for (const r of settingsSnapshot) ins.run(r.key, r.value); counts.settingsRestored = settingsSnapshot.length; }
  for (const f of ['notes_fts', 'contacts_fts', 'recipes_fts', 'people_fts', 'radio_fts']) d.exec(`INSERT INTO ${f}(${f}) VALUES ('rebuild')`);
  d.close();
  console.log('  removed', JSON.stringify(counts));
  await fetch(B + '/log', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ entry: '' }) });   // any POST makes the server reindex search
} catch (e) { console.log('  database not reachable from here; remove rows containing', TAG, 'by hand:', e.message); }

console.log('→ still alive?');
const alive = await hit('GET', '/api/status');
console.log(`\n${n} requests, ${fails} failures${alive ? '' : ', SERVER DOWN'}`);
process.exit(fails || !alive ? 1 : 0);
