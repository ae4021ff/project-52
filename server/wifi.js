// Wi-Fi hotspot: the box broadcasts a network of its own so phones and laptops can join it with no router.
// Linux with NetworkManager only; Raspberry Pi OS (Bookworm and newer) ships it, so a Pi 4 or 5 works out of the box.
// nmcli does the work. NetworkManager's "shared" mode runs its own dnsmasq, which hands out DHCP leases
// (the rest of the 10.52.0.x range) and answers DNS, and the installer's dnsmasq drop-in makes every name resolve to the box
// (captive portal). The service user needs the polkit rule install-pi.sh writes; otherwise nmcli says "not authorized".
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import os from 'node:os';

export const CON = 'p52-hotspot';      // NetworkManager connection name
export const ADDR = '10.52.0.1';       // the box's address on its own network
export const DEFAULT_SSID = 'Project52';

function run(cmd, args, ms = 25000) {
  return new Promise((res, rej) => {
    let p; try { p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return rej(e); }
    let out = '', err = ''; const t = setTimeout(() => { p.kill('SIGKILL'); rej(new Error(`${cmd} timed out`)); }, ms);
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('error', e => { clearTimeout(t); rej(e); });
    p.on('close', c => { clearTimeout(t); c === 0 ? res(out) : rej(new Error((err || out).trim().split('\n').pop() || `${cmd} exited ${c}`)); });
  });
}
const nmcli = (...args) => run('nmcli', ['--colors', 'no', ...args]);
const terse = (...args) => nmcli('-t', ...args).then(o => o.split('\n').filter(Boolean).map(l => l.split(':')));

export let last = null;   // result of the last change made from the browser: { ok, message, at }

// Can this machine do it at all? Cached a minute; nothing here is slow but Settings polls it.
let capAt = 0, capV = null;
export async function capability(fresh = false) {
  if (!fresh && capV && Date.now() - capAt < 60000) return capV;
  capV = await (async () => {
    const platform = process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : process.platform === 'linux' ? 'Linux' : os.platform();
    if (process.platform !== 'linux') return { ok: false, reason: 'platform', platform };
    try { await run('nmcli', ['--version'], 5000); } catch { return { ok: false, reason: 'no-networkmanager', platform }; }
    let dev = null;
    try { for (const [d, t, st] of await terse('-f', 'DEVICE,TYPE,STATE', 'device')) if (t === 'wifi') { dev = { name: d, state: st }; break; } }
    catch (e) { return { ok: false, reason: 'nm-error', platform, detail: e.message }; }
    if (!dev) return { ok: false, reason: 'no-wifi', platform };
    let model = ''; try { if (existsSync('/proc/device-tree/model')) model = readFileSync('/proc/device-tree/model', 'utf8').replace(/\0/g, '').trim(); } catch {}
    return { ok: true, platform, device: dev.name, model };
  })();
  capAt = Date.now(); return capV;
}

const unauthorized = e => /not authorized|insufficient privileges|permission denied|access denied/i.test(String(e && e.message));

// Everything Settings shows: whether the hotspot exists, is on, its name and password, who is connected.
export async function status() {
  const cap = await capability();
  if (!cap.ok) return { cap, exists: false, on: false, ssid: '', password: '', band: 'bg', clients: [], last };
  const st = { cap, exists: false, on: false, ssid: '', password: '', band: 'bg', clients: [], clientSsid: '', ethernet: false, last, authError: false };
  try {
    const cons = await terse('-f', 'NAME', 'connection', 'show');
    st.exists = cons.some(([n]) => n === CON);
  } catch (e) { st.error = e.message; st.authError = unauthorized(e); return st; }
  if (st.exists) {
    try {
      const out = await nmcli('-s', '-t', '-f', '802-11-wireless.ssid,802-11-wireless-security.psk,802-11-wireless.band', 'connection', 'show', CON);
      for (const line of out.split('\n')) { const i = line.indexOf(':'); if (i < 0) continue; const k = line.slice(0, i), val = line.slice(i + 1); if (k.endsWith('.ssid')) st.ssid = val; else if (k.endsWith('.psk')) st.password = val; else if (k.endsWith('.band')) st.band = val || 'bg'; }
    } catch (e) { st.authError = st.authError || unauthorized(e); st.error = e.message; }
  }
  try {
    for (const [d, t, state, con] of await terse('-f', 'DEVICE,TYPE,STATE,CONNECTION', 'device')) {
      if (t === 'wifi' && d === cap.device) { if (con === CON) st.on = /connected/.test(state); else if (con && con !== '--' && /connected/.test(state)) st.clientSsid = con; }
      if (t === 'ethernet' && /^connected/.test(state)) st.ethernet = true;
    }
  } catch {}
  if (st.on) st.clients = await clients(cap.device);
  return st;
}

// DHCP leases NetworkManager's dnsmasq handed out, marked live when the kernel still sees the device.
async function clients(dev) {
  const leases = [];
  for (const f of [`/var/lib/NetworkManager/dnsmasq-${dev}.leases`, '/var/lib/misc/dnsmasq.leases']) {
    if (!existsSync(f)) continue;
    try { for (const line of readFileSync(f, 'utf8').split('\n')) { const [exp, mac, ip, name] = line.trim().split(/\s+/); if (ip) leases.push({ ip, mac, name: name && name !== '*' ? name : '', expires: Number(exp) * 1000 }); } } catch {}
    break;
  }
  let live = new Set();
  try { for (const line of (await run('ip', ['-o', 'neigh', 'show', 'dev', dev], 5000)).split('\n')) { const m = /^(\S+).*\b(REACHABLE|STALE|DELAY|PROBE)\b/.exec(line); if (m) live.add(m[1]); } } catch {}
  return leases.map(l => ({ ...l, live: live.has(l.ip) })).sort((a, b) => (b.live - a.live) || a.ip.localeCompare(b.ip, undefined, { numeric: true }));
}

export function validName(ssid) { const b = Buffer.byteLength(String(ssid || '')); return b >= 1 && b <= 32 && !/[\x00-\x1f\x7f]/.test(ssid); }
export function validPassword(p) { return /^[\x20-\x7e]{8,63}$/.test(String(p || '')); }

// Create or update the hotspot and switch it on. Returns { ok, message }.
export async function apply({ ssid, password, band }) {
  const cap = await capability(true);
  if (!cap.ok) return done(false, 'This machine cannot broadcast Wi-Fi (see the note above).');
  ssid = String(ssid || '').trim(); band = band === 'a' ? 'a' : 'bg';
  if (!validName(ssid)) return done(false, 'The network name must be 1 to 32 characters.');
  if (!validPassword(password)) return done(false, 'The password must be 8 to 63 characters (letters, digits, punctuation).');
  try {
    const exists = (await terse('-f', 'NAME', 'connection', 'show')).some(([n]) => n === CON);
    const props = ['802-11-wireless.ssid', ssid, '802-11-wireless.mode', 'ap', '802-11-wireless.band', band, 'wifi-sec.key-mgmt', 'wpa-psk', 'wifi-sec.psk', password,
      'ipv4.method', 'shared', 'ipv4.addresses', `${ADDR}/24`, 'ipv6.method', 'disabled', 'connection.autoconnect', 'yes', 'connection.autoconnect-priority', '100', 'connection.interface-name', cap.device];
    if (exists) await nmcli('connection', 'modify', CON, ...props);
    else await nmcli('connection', 'add', 'type', 'wifi', 'con-name', CON, 'ifname', cap.device, 'ssid', ssid, ...props.slice(2));
    // (re)start so the new name and password take effect; this drops any home Wi-Fi the radio was on
    await nmcli('connection', 'down', CON).catch(() => {});
    await nmcli('connection', 'up', CON, 45000);
    return done(true, `Broadcasting “${ssid}”. Devices can join it now and open http://${ADDR}.`);
  } catch (e) { return done(false, unauthorized(e) ? 'not-authorized' : e.message); }
}

export async function setOn(on) {
  try {
    if (on) { await nmcli('connection', 'modify', CON, 'connection.autoconnect', 'yes'); await nmcli('connection', 'up', CON, 45000); return done(true, 'Hotspot is on.'); }
    await nmcli('connection', 'modify', CON, 'connection.autoconnect', 'no').catch(() => {});
    await nmcli('connection', 'down', CON);
    return done(true, 'Hotspot is off. The radio is free to join a home Wi-Fi network again.');
  } catch (e) { return done(false, unauthorized(e) ? 'not-authorized' : e.message); }
}

function done(ok, message) { last = { ok, message, at: new Date().toISOString() }; capAt = 0; return last; }
