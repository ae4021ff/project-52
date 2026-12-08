// Household status: the numbers that matter at a glance.
import { people, inventory } from './db.js';

// "Metformin 500 mg — twice daily with food — 90 on hand" -> { name, perDay: 2, onHand: 90, days: 45 }
export function parseMedication(line) {
  const name = line.split(/[—–\-:,(]/)[0].trim();
  const l = line.toLowerCase();
  let perDay = 1;
  const x = /(\d+(?:\.\d+)?)\s*(?:x|times?)\s*(?:a|per)?\s*day|(\d+)\s*(?:x|times?)\s*daily/.exec(l);
  if (x) perDay = Number(x[1] || x[2]);
  else if (/\btwice\b|\bbid\b|2x/.test(l)) perDay = 2;
  else if (/three times|\btid\b|3x/.test(l)) perDay = 3;
  else if (/four times|\bqid\b|4x/.test(l)) perDay = 4;
  else if (/every other day|alternate days/.test(l)) perDay = 0.5;
  else if (/weekly|once a week/.test(l)) perDay = 1 / 7;
  else if (/as needed|prn|when needed/.test(l)) perDay = 0;
  const h = /(\d+(?:\.\d+)?)\s*(?:tablets?|tabs?|pills?|caps?(?:ules)?|doses?|days?|units?|vials?|pens?|inhalers?|patches?|sachets?)?\s*(?:on hand|left|remaining|in stock|supply)/.exec(l) || /(?:on hand|left|remaining|have)\s*:?\s*(\d+)/.exec(l);
  const onHand = h ? Number(h[1]) : null;
  const daysWord = /(\d+)\s*days?\s*(?:supply|left|on hand|remaining)/.exec(l);
  let days = null;
  if (daysWord) days = Number(daysWord[1]);
  else if (onHand !== null && perDay > 0) days = Math.floor(onHand / perDay);
  return { name: name.replace(CRIT_TAG, '').trim(), perDay, onHand, days, line, critical: CRIT_TAG.test(line) };
}

// One medication per entry. People type "Lisinopril, Atorvastatin, Omeprazole" on one line as often as one per line,
// so a line with no numbers is split on commas/semicolons/" and "; a dosed line ("Metformin 500 mg — twice daily, 90 on hand") stays whole.
export function medicationLines(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim(); if (!line) continue;
    if (!/\d/.test(line) && /[,;]|\band\b/i.test(line)) for (const part of line.split(/\s*[,;]\s*|\s+and\s+/i)) { if (part.trim()) out.push(part.trim()); }
    else out.push(line);
  }
  return out;
}
// Rewrite a person's medications as one entry per line with an updated "— N days left".
export const DAYS_TAIL = /\s*[—–-]?\s*(?:\d+(?:\.\d+)?\s*(?:tablets?|tabs?|pills?|caps?(?:ules)?|doses?|units?|vials?|pens?|inhalers?|patches?|sachets?)?\s*(?:on hand|left|remaining|in stock|supply)|\d+(?:\.\d+)?\s*days?(?:\s*(?:supply|left|on hand|remaining))?)\s*$/i;
export function setMedDays(personId, index, days) {
  const p = people.get(personId); if (!p) throw new Error('No such person.');
  const lines = medicationLines(p.medications); if (!lines[index]) throw new Error('No such medication.');
  const n = Math.max(0, Math.round(Number(days)));
  lines[index] = lines[index].replace(DAYS_TAIL, '').trim() + ` — ${n} days left`;   // tag [critical], if any, stays in the name part
  people.update(personId, { ...p, medications: lines.join('\n') });
  return lines[index];
}
export const CRIT_TAG = /\s*\[(?:critical|vital|essential|life.?saving)\]/i;
export const isCritical = line => CRIT_TAG.test(line);
export const medName = line => line.replace(DAYS_TAIL, '').replace(CRIT_TAG, '').trim();
export function setMedCritical(personId, index, on) {
  const p = people.get(personId); if (!p) throw new Error('No such person.');
  const lines = medicationLines(p.medications); if (!lines[index]) throw new Error('No such medication.');
  const tail = (DAYS_TAIL.exec(lines[index]) || [''])[0];
  lines[index] = medName(lines[index]) + (on ? ' [critical]' : '') + tail;
  people.update(personId, { ...p, medications: lines.join('\n') });
  return lines[index];
}
export function medicationStatus() {
  const out = [];
  for (const p of people.all()) for (const line of medicationLines(p.medications)) {
    const m = parseMedication(line);
    out.push({ person: p.name, personId: p.id, ...m, level: m.days === null ? 'unknown' : m.days <= 7 ? 'critical' : m.days <= 21 ? 'low' : 'ok' });
  }
  return out.sort((a, b) => (a.days ?? 1e9) - (b.days ?? 1e9));
}

// Volume units → litres
const TO_L = { 'fl oz': 0.0295735, 'ml': 0.001, 'L': 1, 'gal': 3.78541, 'qt': 0.946353, 'pt': 0.473176, 'cup': 0.236588, 'UK gal': 4.54609 };
export function toLitres(n, unit) { return (Number(n) || 0) * (TO_L[unit] || 0); }
// Litres in one inventory row. Exact when a container size is set; otherwise a guess from the unit word, flagged as such.
export function itemLitres(i) {
  if (i.each > 0 && TO_L[i.each_unit]) return { litres: (Number(i.qty) || 0) * toLitres(i.each, i.each_unit), exact: true };
  const u = (i.unit || '').toLowerCase().trim(), q = Number(i.qty) || 0;
  let per = null;
  // a unit like "5 gallons" or "16.9 oz bottles" states the size itself
  const inUnit = /(\d+(?:\.\d+)?)\s*(fl\.? ?oz|oz|ounces?|gal|gallons?|l|lt|ltr|litres?|liters?|ml|qt|quarts?|pt|pints?)\b/.exec(u);
  if (inUnit) { const f = /oz/.test(inUnit[2]) ? TO_L['fl oz'] : /gal/.test(inUnit[2]) ? TO_L.gal : /ml/.test(inUnit[2]) ? 0.001 : /^q/.test(inUnit[2]) ? TO_L.qt : /^p/.test(inUnit[2]) ? TO_L.pt : 1; return { litres: q * Number(inUnit[1]) * f, exact: true }; }
  if (/^(fl\.? ?oz|ounces?|oz)$/.test(u)) per = TO_L['fl oz'];
  else if (/^(gal|gallons?)$/.test(u)) per = TO_L.gal;
  else if (/^(l|lt|ltr|litres?|liters?)$/.test(u)) per = 1;
  else if (/^(ml|millilit)/.test(u)) per = 0.001;
  else if (/^(qt|quarts?)$/.test(u)) per = TO_L.qt;
  else if (/^(pt|pints?)$/.test(u)) per = TO_L.pt;
  if (per !== null) return { litres: q * per, exact: true };   // the unit itself is a volume
  const guess = /bottle|btl/.test(u) ? 0.5 : /case|flat|pack/.test(u) ? 12 : /jug|jerry|carboy/.test(u) ? 20 : /drum|barrel/.test(u) ? 200 : /tank/.test(u) ? 100 : null;
  return { litres: guess === null ? 0 : q * guess, exact: false, unknown: guess === null };
}
export function waterStatus(unitsImperial, lpd = 4) {
  const items = inventory.all().filter(i => i.category === 'water');
  let litres = 0, exactLitres = 0; const estimated = [], unknown = [];
  for (const i of items) {
    const r = itemLitres(i);
    litres += r.litres;
    if (r.exact) exactLitres += r.litres; else if (r.unknown) unknown.push(i); else estimated.push(i);
  }
  const heads = people.all().length || 2;
  const perDay = heads * (Number(lpd) > 0 ? Number(lpd) : 4);
  return { litres, exactLitres, exact: !estimated.length && !unknown.length, estimated, unknown, heads, lpd: perDay / heads, perDay, days: perDay ? litres / perDay : null, items: items.length };
}

export function summary(units = 'metric', lpd = 4) {
  const meds = medicationStatus();
  const water = waterStatus(units === 'imperial', lpd);
  const expiring = inventory.expiringSoon(30);
  return { meds, water, expiring,
    medsLow: meds.filter(m => m.level === 'critical' || m.level === 'low'),
    medsCritical: meds.filter(m => m.level === 'critical'),
    medsUnknown: meds.filter(m => m.level === 'unknown'),
    medsVital: meds.filter(m => m.critical),
    vitalMinDays: meds.filter(m => m.critical && m.days !== null).reduce((a, m) => Math.min(a, m.days), Infinity) };
}
