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
// Calories for common stored foods. [name pattern, kcal per lb, kcal per typical container]. Rough, for a countdown, not a diet.
const FOOD_KCAL = [
  [/\brice\b/, 1650, { can: 300 }], [/\b(dry |dried )?beans?\b|lentils?|chickpeas|split peas/, 1550, { can: 350, jar: 700 }], [/\bflour\b/, 1650, {}], [/\bpasta\b|spaghetti|macaroni|noodles?/, 1600, { box: 1600, pack: 800 }],
  [/\boats?\b|oatmeal|porridge/, 1700, { can: 2200, box: 2500 }], [/\bsugar\b/, 1750, {}], [/\bhoney\b/, 1380, { jar: 1500 }], [/\bsalt\b/, 0, {}], [/peanut butter/, 2680, { jar: 2700 }],
  [/\b(vegetable |olive |canola |cooking )?oil\b|\blard\b|shortening|\bghee\b|\bbutter\b/, 4000, { bottle: 7700, jug: 15400, jar: 3400 }],
  [/\btuna\b|sardines?|salmon|mackerel/, 800, { can: 180 }], [/\bspam\b|corned beef|canned (meat|chicken|ham)|\bchicken\b|\bbeef\b|\bpork\b/, 1000, { can: 400 }],
  [/\bsoup\b|chili|stew|ravioli|canned (meal|pasta)/, 450, { can: 250 }], [/canned (vegetables?|corn|peas|green beans|carrots|tomatoes)|\bvegetables?\b|\bcorn\b|\bpeas\b|tomatoes?/, 200, { can: 120 }],
  [/canned (fruit|peaches|pears|pineapple)|\bfruit\b|peaches|pears|pineapple|applesauce/, 300, { can: 250, jar: 400 }], [/\bcrackers?\b|hardtack|pilot bread/, 2000, { box: 1400, pack: 1400 }],
  [/\bcereal\b|granola/, 1800, { box: 1800 }], [/jerky|dried meat|pemmican/, 1800, { bag: 300, pack: 300 }], [/powdered milk|dry milk|milk powder/, 1600, { can: 2600, bag: 2600, box: 2600 }],
  [/\bmres?\b|ration|emergency meal|freeze.?dried|mountain house|dehydrated meal/, 1250, { pack: 1250, pouch: 800, bucket: 20000, can: 2400 }], [/\bchocolate\b|candy|energy bars?|granola bars?|protein bars?/, 2300, { bar: 250, box: 2500, bag: 2300 }],
  [/\bnuts?\b|almonds|peanuts|trail mix|seeds/, 2700, { bag: 2700, can: 2700, jar: 2700 }], [/\bpotato(es)?\b/, 350, { bag: 3500 }], [/\bonions?\b|\bcarrots?\b|\bcabbage\b|\bapples?\b/, 200, { bag: 1000 }],
  [/\beggs?\b/, 650, { dozen: 850, carton: 850 }], [/\bbread\b|tortillas?/, 1200, { loaf: 1200, pack: 1200, bag: 1200 }], [/\bcheese\b/, 1800, { block: 1800, pack: 800 }],
  [/instant (potatoes|mashed)|potato flakes/, 1600, { box: 1600, pouch: 400 }], [/ramen|instant noodles/, 2000, { pack: 380, case: 4500 }], [/\bjam\b|jelly|preserves/, 1200, { jar: 1300 }],
  [/\bcoffee\b|\btea\b|spices?|bouillon|vinegar|baking (soda|powder)|yeast/, 0, {}],
];
const UNIT_LB = { lb: 1, lbs: 1, pound: 1, pounds: 1, kg: 2.205, kilo: 2.205, kilos: 2.205, g: 0.0022, gram: 0.0022, grams: 0.0022, oz: 0.0625, ounce: 0.0625, ounces: 0.0625 };
export function kcalPerUnit(item) {
  if (Number(item.kcal) > 0) return { kcal: Number(item.kcal), exact: true };
  const n = (item.name || '').toLowerCase(), u = (item.unit || '').toLowerCase().trim();
  const row = FOOD_KCAL.find(([re]) => re.test(n)); if (!row) return { kcal: 0, exact: false, unknown: true };
  const [, perLb, containers] = row;
  if (perLb === 0) return { kcal: 0, exact: true };
  const um = /^(\d+(?:\.\d+)?)?\s*(lbs?|pounds?|kg|kilos?|g|grams?|oz|ounces?)$/.exec(u);
  if (um) return { kcal: perLb * (UNIT_LB[um[2]] || 1) * (Number(um[1]) || 1), exact: false };
  if (item.each > 0 && /oz|lb|kg|g/.test(item.each_unit || '')) return { kcal: perLb * (UNIT_LB[item.each_unit] || 1) * item.each, exact: false };
  const forms = [u, u.replace(/es$/, ''), u.replace(/s$/, '')]; for (const [k, v] of Object.entries(containers)) if (forms.includes(k)) return { kcal: v, exact: false };
  if (u === '' || /^(each|units?|items?|pcs?|pieces?)$/.test(u)) { const first = Object.values(containers)[0]; return { kcal: first || perLb, exact: false }; }
  return { kcal: 0, exact: false, unknown: true };
}
export function foodStatus(heads, kcalPerDay = 2000) {
  const items = inventory.all().filter(i => i.category === 'food');
  let kcal = 0; const estimated = [], unknown = [];
  for (const i of items) { const r = kcalPerUnit(i); kcal += (Number(i.qty) || 0) * r.kcal; if (r.unknown) unknown.push(i); else if (!r.exact && r.kcal > 0) estimated.push(i); }
  const perDay = heads * (Number(kcalPerDay) > 0 ? Number(kcalPerDay) : 2000);
  return { kcal, heads, kcalPerPerson: perDay / heads, perDay, days: perDay ? kcal / perDay : null, items: items.length, estimated, unknown, exact: !unknown.length && !estimated.length };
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

export function summary(units = 'metric', lpd = 4, kcal = 2000) {
  const meds = medicationStatus();
  const water = waterStatus(units === 'imperial', lpd);
  const food = foodStatus(people.all().length || 2, kcal);
  const expiring = inventory.expiringSoon(30);
  return { meds, water, food, expiring,
    medsLow: meds.filter(m => m.level === 'critical' || m.level === 'low'),
    medsCritical: meds.filter(m => m.level === 'critical'),
    medsUnknown: meds.filter(m => m.level === 'unknown'),
    medsVital: meds.filter(m => m.critical),
    vitalMinDays: meds.filter(m => m.critical && m.days !== null).reduce((a, m) => Math.min(a, m.days), Infinity) };
}
