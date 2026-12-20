// Household status: the numbers that matter at a glance.
import { people, pets, inventory } from './db.js';

// The people who actually live here. Someone marked 'lives elsewhere' is still tracked but not counted for water, food or the medication dashboard.
export const residents = () => people.all().filter(p => !p.away);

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
  else if (/monthly|once a month|every month|every 4 weeks/.test(l)) perDay = 1 / 30;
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
// Every medication line in the house, people and pets. By default anyone marked 'lives elsewhere' is left out
// (that is what the dashboard, the home counters and the Ask context want); { all: true } for a profile page.
export function medicationStatus({ all = false } = {}) {
  const out = [];
  const level = m => m.days === null ? 'unknown' : m.days <= 7 ? 'critical' : m.days <= 21 ? 'low' : 'ok';
  for (const p of people.all()) { if (p.away && !all) continue; for (const line of medicationLines(p.medications)) { const m = parseMedication(line); out.push({ person: p.name, personId: p.id, ...m, level: level(m) }); } }
  for (const p of pets.all()) { if (p.away && !all) continue; for (const line of medicationLines(p.medications)) { const m = parseMedication(line); out.push({ person: `${p.name} (pet)`, petId: p.id, pet: true, ...m, level: level(m) }); } }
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
  const fuel = i.category === 'fuel'; const n = (i.name || '').toLowerCase();
  const guess = fuel
    ? (/propane|lpg/.test(n) && /tank|cylinder/.test(u) ? 17.8 : /propane|lpg/.test(n) && /bottle|canister|can$/.test(u) ? 0.45 : /tank|cylinder/.test(u) ? 76 : /jerry|can|jug/.test(u) ? 18.9 : /drum|barrel/.test(u) ? 208 : /bottle/.test(u) ? 1 : null)
    : (/bottle|btl/.test(u) ? 0.5 : /case|flat|pack/.test(u) ? 12 : /jug|jerry|carboy/.test(u) ? 20 : /drum|barrel/.test(u) ? 200 : /tank/.test(u) ? 100 : null);
  return { litres: guess === null ? 0 : q * guess, exact: false, unknown: guess === null };
}
import { kcalPerUnit } from './nutrition.js';
export { kcalPerUnit };
export function foodStatus(heads, kcalPerDay = 2000) {
  const items = inventory.all().filter(i => i.category === 'food');
  let kcal = 0; const estimated = [], unknown = [];
  for (const i of items) { const r = kcalPerUnit(i); kcal += (Number(i.qty) || 0) * r.kcal; if (r.unknown) unknown.push(i); else if (!r.exact && r.kcal > 0) estimated.push(i); }
  const perDay = heads * (Number(kcalPerDay) > 0 ? Number(kcalPerDay) : 2000);
  return { kcal, heads, kcalPerPerson: perDay / heads, perDay, days: perDay ? kcal / perDay : null, items: items.length, estimated, unknown, exact: !unknown.length && !estimated.length };
}
// Fuel on hand by kind, and how long the generator runs on it.
export const FUEL_KINDS = [['gasoline', /gasoline|petrol|\bgas\b(?!.*(natural|stove|camp))|unleaded|e10/], ['propane', /propane|\blpg\b/], ['diesel', /diesel/], ['kerosene', /kerosene|paraffin|lamp oil/], ['wood', /firewood|\bwood\b|\blogs?\b|cord/], ['charcoal', /charcoal|briquet/], ['other', /./]];
export function fuelStatus(gen = {}) {
  const items = inventory.all().filter(i => i.category === 'fuel');
  const by = {}; const unknown = [];
  for (const i of items) {
    const kind = (FUEL_KINDS.find(([, re]) => re.test((i.name || '').toLowerCase())) || ['other'])[0];
    const liquid = ['gasoline', 'propane', 'diesel', 'kerosene'].includes(kind);
    if (liquid) { const r = itemLitres(i); if (r.unknown) unknown.push(i); by[kind] = (by[kind] || 0) + r.litres; }
    else by[kind] = (by[kind] || 0) + (Number(i.qty) || 0);
  }
  const fuel = ['gasoline', 'propane', 'diesel'].includes(gen.fuel) ? gen.fuel : 'gasoline';
  const lph = Number(gen.lph) > 0 ? Number(gen.lph) : 1.9, hours = Number(gen.hours) > 0 ? Number(gen.hours) : 4;
  const litres = by[fuel] || 0; const genHours = litres / lph;
  return { by, unknown, gen: { fuel, lph, hours, litres, hoursTotal: genHours, days: hours ? genHours / hours : null } };
}
export function waterStatus(unitsImperial, lpd = 4, yieldPerDay = 0) {
  const items = inventory.all().filter(i => i.category === 'water');
  let litres = 0, exactLitres = 0; const estimated = [], unknown = [];
  for (const i of items) {
    const r = itemLitres(i);
    litres += r.litres;
    if (r.exact) exactLitres += r.litres; else if (r.unknown) unknown.push(i); else estimated.push(i);
  }
  const heads = residents().length || 2;
  const perDay = heads * (Number(lpd) > 0 ? Number(lpd) : 4);
  const yieldL = Math.max(0, Number(yieldPerDay) || 0);                 // well, rain, filtered creek: litres per day
  const net = perDay - yieldL;                                           // what storage has to cover each day
  const days = net <= 0 ? Infinity : litres / net;
  return { litres, exactLitres, exact: !estimated.length && !unknown.length, estimated, unknown, heads, lpd: perDay / heads, perDay, yield: yieldL, days: perDay ? days : null, storedDays: perDay ? litres / perDay : null, items: items.length };
}

export function summary(units = 'metric', lpd = 4, kcal = 2000, s = {}) {
  const meds = medicationStatus();
  const water = waterStatus(units === 'imperial', lpd, s.water_yield);
  const fuel = fuelStatus({ fuel: s.gen_fuel, lph: s.gen_lph, hours: s.gen_hours });
  const food = foodStatus(residents().length || 2, kcal);
  const expiring = inventory.expiringSoon(30);
  return { meds, water, food, fuel, expiring,
    medsLow: meds.filter(m => m.level === 'critical' || m.level === 'low'),
    medsCritical: meds.filter(m => m.level === 'critical'),
    medsUnknown: meds.filter(m => m.level === 'unknown'),
    medsVital: meds.filter(m => m.critical),
    vitalMinDays: meds.filter(m => m.critical && m.days !== null).reduce((a, m) => Math.min(a, m.days), Infinity) };
}
