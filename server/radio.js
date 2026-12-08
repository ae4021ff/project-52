// Radio directory helpers: CSV import (CHIRP / RepeaterBook exports / plain) and CSV export for CHIRP.
import { radio } from './db.js';

// FRS/GMRS (US/CA), PMR446 (EU), UHF CB (AU) and CB channel numbers -> MHz, so "GMRS ch 17" programs correctly.
const FRS = [462.5625,462.5875,462.6125,462.6375,462.6625,462.6875,462.7125,467.5625,467.5875,467.6125,467.6375,467.6625,467.6875,467.7125,462.5500,462.5750,462.6000,462.6250,462.6500,462.6750,462.7000,462.7250];
const CB = [26.965,26.975,26.985,27.005,27.015,27.025,27.035,27.055,27.065,27.075,27.085,27.105,27.115,27.125,27.135,27.155,27.165,27.175,27.185,27.205,27.215,27.225,27.255,27.235,27.245,27.265,27.275,27.285,27.295,27.305,27.315,27.325,27.335,27.345,27.355,27.365,27.375,27.385,27.395,27.405];
export function channelToMHz(text) {
  const t = String(text).toLowerCase();
  let m;
  if ((m = /(?:frs|gmrs)\s*(?:ch(?:annel)?)?\s*(\d{1,2})/.exec(t)) && FRS[m[1] - 1]) return FRS[m[1] - 1];
  if ((m = /pmr\s*(?:446)?\s*(?:ch(?:annel)?)?\s*(\d{1,2})/.exec(t)) && m[1] >= 1 && m[1] <= 16) return +(446.00625 + (m[1] - 1) * 0.0125).toFixed(5);
  if ((m = /uhf\s*cb\s*(?:ch(?:annel)?)?\s*(\d{1,2})/.exec(t)) && m[1] >= 1 && m[1] <= 80) return +(476.400 + (m[1] - 1) * 0.0125 + (m[1] > 40 ? -0.5 + 0.0 : 0)).toFixed(4);
  if ((m = /\bcb\s*(?:ch(?:annel)?)?\s*(\d{1,2})/.exec(t)) && CB[m[1] - 1]) return +CB[m[1] - 1];
  if ((m = /khz/.exec(t))) { const k = parseFloat(t); return Number.isFinite(k) ? +(k / 1000).toFixed(4) : null; }
  const n = parseFloat(t.replace(/[^0-9.]/g, ' ').trim().split(' ')[0]);
  return Number.isFinite(n) ? n : null;
}
// "147.260000" -> "147.26", "760" -> "760"
export const normFreq = f => { const s = String(f).trim(); if (!/^\d+(\.\d+)?$/.test(s)) return s; return String(Number(s)); };

export const KINDS = { household: 'Household channels', weather: 'Weather & alerts', broadcast: 'Broadcast stations', repeater: 'Repeaters', simplex: 'Simplex / calling', net: 'Nets & schedules', other: 'Other' };

// Reference rows anyone can add with one click; region-agnostic basics.
export const PRESETS = [
  { kind: 'weather', name: 'NOAA / Weatheradio (US & Canada)', freq: '162.400–162.550', mode: 'FM', notes: '7 channels: 162.400 .425 .450 .475 .500 .525 .550. Find the one that comes in clearest and note it.' },
  { kind: 'simplex', name: '2 m calling (North America)', freq: '146.520', mode: 'FM', notes: 'Ham. Listen first, then call.' },
  { kind: 'simplex', name: '70 cm calling (North America)', freq: '446.000', mode: 'FM', notes: 'Ham.' },
  { kind: 'simplex', name: '2 m calling (UK / Europe)', freq: '145.500', mode: 'FM', notes: 'Ham.' },
  { kind: 'simplex', name: 'CB channel 9 (emergency)', freq: '27.065', mode: 'AM', notes: 'Licence-free. Channel 19 (27.185) is the road channel.' },
  { kind: 'simplex', name: 'Marine VHF ch 16 (distress / calling)', freq: '156.800', mode: 'FM', notes: 'Coasts and big lakes. Listen; transmit for MAYDAY.' },
  { kind: 'net', name: 'Maritime Mobile Service Net (HF, emergency traffic)', freq: '14.300', mode: 'SSB', schedule: 'daily, daytime', notes: 'Ham, worldwide.' },
  { kind: 'broadcast', name: 'WWV time signal', freq: '5.000 / 10.000 / 15.000', mode: 'AM', notes: 'Shortwave. Exact time, 24 h.' },
];

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

// Accepts CHIRP ("Location,Name,Frequency,Duplex,Offset,Tone,rToneFreq,..."), RepeaterBook
// ("Frequency,Input Freq,PL,TSQ,Callsign,...,Nearest City,..."), or any CSV with name/freq columns.
export function importCsv(text, defaultKind = 'repeater') {
  const rows = parseCsv(text);
  if (rows.length < 2) return { added: 0, skipped: 0 };
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
  const chirp = head.includes('duplex') && head.includes('rtonefreq');
  const iName = col('name', 'callsign', 'call sign', 'station'), iFreq = col('frequency', 'freq', 'output', 'output freq'), iInput = col('input freq', 'input'),
        iDuplex = col('duplex'), iOffset = col('offset'), iToneMode = chirp ? col('tone') : -1,
        iTone = chirp ? col('rtonefreq', 'ctonefreq') : col('pl', 'uplink tone', 'tsq', 'tone', 'ctcss'), iCall = col('callsign', 'call sign', 'call'),
        iCity = chirp ? col('comment') : col('nearest city', 'city', 'location', 'landmark'), iMode = col('mode'), iKind = col('kind'), iNotes = chirp ? -1 : col('notes', 'comment', 'use');
  let added = 0, skipped = 0;
  for (const r of rows.slice(1)) {
    const freq = normFreq((iFreq >= 0 ? r[iFreq] : '').trim());
    let name = (iName >= 0 ? r[iName] : '').trim() || (iCall >= 0 ? r[iCall] : '').trim() || freq;
    if (!freq && !name) { skipped++; continue; }
    let offset = iOffset >= 0 ? r[iOffset] : '';
    if (iDuplex >= 0 && r[iDuplex]) offset = r[iDuplex] + (offset ? offset : '');
    else if (iInput >= 0 && r[iInput] && freq) { const d = Number(r[iInput]) - Number(freq); if (Number.isFinite(d) && d !== 0) offset = (d > 0 ? '+' : '') + d.toFixed(3); }
    const tone = iTone >= 0 && (iToneMode < 0 || /tone|tsql/i.test(r[iToneMode] || '')) ? r[iTone] : '';
    const rec = { kind: (iKind >= 0 && r[iKind]) ? r[iKind].toLowerCase() : defaultKind, name, freq, mode: iMode >= 0 ? r[iMode] : '', offset, tone,
      callsign: iCall >= 0 ? r[iCall] : '', location: iCity >= 0 ? r[iCity] : '', notes: iNotes >= 0 && iNotes !== iCity ? r[iNotes] : '' };
    if (radio.exists(rec.name, rec.freq)) { skipped++; continue; }
    radio.add(rec); added++;
  }
  return { added, skipped };
}

// CHIRP-compatible CSV so the directory can be programmed straight into a handheld.
export function exportChirp() {
  const esc = v => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const lines = ['Location,Name,Frequency,Duplex,Offset,Tone,rToneFreq,cToneFreq,DtcsCode,DtcsPolarity,Mode,TStep,Skip,Comment,URCALL,RPT1CALL,RPT2CALL,DVCODE'];
  let i = 0;
  for (const r of radio.all()) {
    const f = channelToMHz(r.freq); if (!Number.isFinite(f) || f < 1 || f > 1300) continue;
    const dup = r.offset.startsWith('+') ? '+' : r.offset.startsWith('-') ? '-' : '';
    const off = Math.abs(Number(r.offset.replace(/[^0-9.]/g, ''))) || (f > 400 ? 5 : f > 140 ? 0.6 : 0);
    const tone = Number(r.tone) || 88.5;
    lines.push([i++, r.name.slice(0, 16), f.toFixed(6), dup, off.toFixed(6), r.tone ? 'Tone' : '', tone.toFixed(1), tone.toFixed(1), '023', 'NN', (r.mode || 'FM').toUpperCase().includes('AM') ? 'AM' : 'FM', '5.00', '', [r.location, r.notes].filter(Boolean).join(' · '), '', '', '', ''].map(v => esc(String(v))).join(','));
  }
  return lines.join('\n') + '\n';
}
