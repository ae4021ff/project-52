// Actions the Ask page can take on the household's own records.
//
// Two ways a message becomes an action: a deterministic phrase parser for the everyday wordings
// ("add a gallon of water", "we used 3 bottles of water", "log: generator ran 2 hours"), and, when a
// message looks like a command the parser didn't catch, the model is asked for a JSON tool call
// against the TOOLS list below. Every call is validated here before anything is written, destructive
// ones wait for a "yes", and the full reset is never reachable from chat.
import { inventory, notes, log, contacts, people, settings, favorites, radio, recipes, resetHousehold, tasks, events, VOLUME_UNITS } from './db.js';
import * as cal from './calendar.js';
import * as news from './news.js';
import { createHash } from 'node:crypto';
import { readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pantry, keysForText } from './pantry.js';
import * as household from './household.js';
import * as search from './search.js';
import { KINDS as RADIO_KINDS } from './radio.js';
import * as dl from './downloads.js';
import * as exp from './export.js';
import * as regions from './regions.js';
import * as llm from './llm.js';
import * as backup from './backup.js';

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const num = s => s === undefined || s === '' ? null : (NUM[s.toLowerCase()] ?? (Number.isFinite(Number(s)) ? Number(s) : null));
const UNIT = [[/^(gallons?|gal)$/i, 'gal'], [/^(litres?|liters?|l|lt|ltr)$/i, 'L'], [/^(quarts?|qt)$/i, 'qt'], [/^(pints?|pt)$/i, 'pt'], [/^(fl\.? ?oz|ounces?|oz)$/i, 'fl oz'], [/^(ml|millilitres?|milliliters?)$/i, 'ml'], [/^cups?$/i, 'cup'],
  [/^(lbs?|pounds?)$/i, 'lb'], [/^(kg|kilos?|kilograms?)$/i, 'kg'], [/^(g|grams?)$/i, 'g'], [/^bottles?$/i, 'bottles'], [/^cans?$/i, 'cans'], [/^cases?$/i, 'cases'], [/^jugs?$/i, 'jugs'], [/^jars?$/i, 'jars'], [/^boxes?$/i, 'boxes'], [/^bags?$/i, 'bags'], [/^(packs?|packets?)$/i, 'packs'], [/^tanks?$/i, 'tanks'], [/^rolls?$/i, 'rolls'], [/^(containers?|tubs?)$/i, 'containers'], [/^pouch(es)?$/i, 'pouches'], [/^sticks?$/i, 'sticks'], [/^bars?$/i, 'bars'], [/^(loaf|loaves)$/i, 'loaves'], [/^(cartons?|dozens?)$/i, 'cartons'], [/^(buckets?|pails?)$/i, 'buckets'], [/^(sacks?)$/i, 'sacks'], [/^tubes?$/i, 'tubes'], [/^(tablets?|tabs?|pills?|caps?|capsules?)$/i, 'tablets'], [/^(units?|pieces?|pcs?|items?)$/i, ''], [/^pairs?$/i, 'pairs'], [/^(cords?|bundles?|logs?)$/i, 'bundles']];
const unitOf = s => { if (!s) return ''; for (const [re, u] of UNIT) if (re.test(s)) return u; return s.toLowerCase(); };
const VOL = u => ['gal', 'L', 'qt', 'pt', 'fl oz', 'ml', 'cup'].includes(u);
const SIZE_RE = String.raw`(?:(?:large|small|big|medium|giant|huge|little|jumbo|mini|family.?size|economy|bulk|regular|standard|snack)\s+)?`;
const UNIT_RE = String.raw`gallons?|gal|litres?|liters?|lt|ltr|quarts?|qt|pints?|pt|fl\.? ?oz|ounces?|oz|ml|millilit(?:re|er)s?|cups?|lbs?|pounds?|kg|kilos?|kilograms?|grams?|g|bottles?|cans?|cases?|jugs?|jars?|boxes?|bags?|packs?|packets?|tanks?|rolls?|containers?|tubs?|pouch(?:es)?|sticks?|bars?|loaf|loaves|cartons?|buckets?|pails?|sacks?|tubes?|tablets?|tabs?|pills?|capsules?|caps?|units?|pieces?|pcs?|items?|pairs?|cords?|bundles?|logs?|l`;
const QTY_RE = String.raw`\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|twenty|thirty|forty|fifty|hundred`;

const GENERIC_ITEM = /^(?:some\s+|more\s+|the\s+)?(food|foods|groceries|drinks?|fuel|supplies|stuff|things?|items?|stock|medicine|medicines|medications?|meds|medical supplies|medical|tools?|hygiene|toiletries|gear|equipment|provisions|rations|snacks|liquids?|something|anything|everything)$/i;
export function categoryFor(name) {
  const n = name.toLowerCase();
  if (/\bwater\b/.test(n) && !/water (filter|purif|tablet|bottle opener)/.test(n)) return 'water';
  if (/propane|gasoline|petrol|diesel|kerosene|butane|charcoal|firewood|wood\b|fuel|lamp oil|white gas|coleman|sterno|alcohol stove|pellets/.test(n)) return 'fuel';
  if (/bandage|gauze|ibuprofen|tylenol|advil|acetaminophen|paracetamol|aspirin|antibiotic|amoxicillin|insulin|inhaler|epipen|first.?aid|antiseptic|iodine|betadine|chlorine tab|purif|tablet|pill|capsule|ointment|cream|syringe|thermometer|splint|tourniquet|glove|mask|vitamin|medic|benadryl|antihistamine|imodium|loperamide|electrolyte|rehydration/.test(n)) return 'medical';
  if (/soap|toilet paper|toothpaste|toothbrush|shampoo|bleach|sanitizer|diaper|nappies|wipes|pads|tampons|razor|detergent|trash bag|garbage bag|hygiene/.test(n)) return 'hygiene';
  if (/knife|axe|hatchet|saw|rope|cord|tarp|battery|batteries|flashlight|torch|lantern|radio|matches|lighter|stove|duct tape|tool|shovel|generator|solar|charger|cable|bucket|filter|tent|sleeping bag|blanket|candle/.test(n)) return 'tools';
  if (keysForText(name).length || /food|rice|beans?|flour|oil|sugar|salt|canned|jar|pasta|noodle|oats?|oatmeal|peanut|meat|tuna|chicken|soup|snack|coffee|tea|milk|cereal|crackers|honey|jerky|mre|ration|fruit|vegetable|potato|onion|egg|cheese|butter|bread|spice|cocoa|chocolate/.test(n)) return 'food';
  return 'other';
}

// "24 bottles of water, 16.9 oz each" / "a gallon of water" / "20 lb rice" / "water, 2 gallons" → { name, qty, unit, each, each_unit }
export function parseItem(phrase, defaultName = '') {
  let s = phrase.trim().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
  s = s.replace(/^(?:another|one more|an extra|a further)\s+/i, '1 ');
  let each = 0, each_unit = '';
  let ofThem = null; const ot = new RegExp(String.raw`,?\s*(${QTY_RE})\s+of\s+them\s*$`, 'i').exec(s); if (ot) { ofThem = num(ot[1]); s = s.slice(0, ot.index); }
  // trailing container size: ", 16.9 oz each" / "(16.9 fl oz)" / "x 5 gal" / "@ 1 L"
  const tail = new RegExp(String.raw`[,(]?\s*(?:each|at|@|of|x|×)?\s*(\d+(?:\.\d+)?)\s*(${UNIT_RE})\s*(?:each|ea\.?|apiece|a piece|per|bottles?|cans?|jugs?|containers?)?\)?\s*$`, 'i');
  const t = tail.exec(s);
  if (t && VOL(unitOf(t[2])) && (/\b(each|ea|apiece|a piece|per|of|@|\(|x|×)\b|[(x×@]/i.test(s.slice(t.index)))) { each = Number(t[1]); each_unit = unitOf(t[2]); s = s.slice(0, t.index).replace(/[,\s]+$/, ''); }
  // "5, 5 gallon water jugs" / "five 5-gallon jugs of water" / "2 x 1 L bottles of water": count, size, container, name
  const csz = new RegExp(String.raw`^(${QTY_RE})(?:\s*[,x×]\s*|\s+)(\d+(?:\.\d+)?)\s*-?\s*(${UNIT_RE})\s+(.+)$`, 'i').exec(s);
  if (csz && VOL(unitOf(csz[3])) && num(csz[1]) !== null) {
    let rest = csz[4].trim(); let unit = '';
    let cm = /^(bottles?|cans?|jugs?|jars?|containers?|drums?|tanks?|bags?|boxes?)\s+(?:of\s+)?(.+)$/i.exec(rest); if (cm) { unit = unitOf(cm[1]); rest = cm[2]; }
    else if ((cm = /^(.+?)\s+(bottles?|cans?|jugs?|jars?|containers?|drums?|tanks?|bags?|boxes?)$/i.exec(rest))) { unit = unitOf(cm[2]); rest = cm[1]; }
    const name = rest.replace(/^(?:the|some|more|of)\s+/i, '').trim();
    if (name) return { name: name[0].toUpperCase() + name.slice(1), qty: num(csz[1]), unit: unit || 'containers', each: Number(csz[2]), each_unit: unitOf(csz[3]) };
  }
  // leading "N unit of name"  |  "N name"  |  "name, N unit"
  let m; let qty, unit, name;
  let qtyGiven = true;
  if (defaultName && (m = new RegExp(String.raw`^(${QTY_RE})\s*(?:x\s*)?(${UNIT_RE})?\s*(?:of\s+(?:it|them|those|these|that))?\s*$`, 'i').exec(s)) && num(m[1]) !== null) { qty = num(m[1]); unit = unitOf(m[2]); name = defaultName; }
  else if ((m = new RegExp(String.raw`^(${QTY_RE})\s*(?:x\s*)?(${SIZE_RE})(${UNIT_RE})?\s+(?:of\s+)?(.+)$`, 'i').exec(s)) && (m[3] || num(m[1]) !== null)) { qty = num(m[1]); unit = unitOf(m[3]); if (m[2] && unit) unit = m[2].trim().toLowerCase() + ' ' + unit; name = m[4]; }
  else if ((m = new RegExp(String.raw`^(.+?),\s*(${QTY_RE})\s*(${UNIT_RE})?$`, 'i').exec(s))) { name = m[1]; qty = num(m[2]); unit = unitOf(m[3]); }
  else { name = s; qty = 1; unit = ''; qtyGiven = false; }
  // "16.9 oz bottles of water" style: size then container
  const sz = new RegExp(String.raw`^(\d+(?:\.\d+)?)\s*(${UNIT_RE})\s+(bottles?|cans?|jugs?|jars?|containers?)\s+(?:of\s+)?(.+)$`, 'i').exec(name);
  if (sz && VOL(unitOf(sz[2]))) { each = Number(sz[1]); each_unit = unitOf(sz[2]); unit = unit || unitOf(sz[3]); name = sz[4]; }
  name = name.replace(/\s+(?:on hand|left|remaining|in stock)\s*$/i, '').replace(/^(?:the|some|more)\s+/i, '').replace(/\s+(?:to|into|in)\s+(?:the\s+|my\s+|our\s+)?(?:inventory|stock|supplies|pantry|stores|list)$/i, '').replace(/^(?:of\s+)?(?:it|them|those|these|that)$/i, '').trim();
  if (!name) name = defaultName;
  if (!name) return null;
  if (/^(another|more|one more|some more|the same|same|it|that|them|those|these|this|one|ones|again)\b/i.test(name) || /^(another|more)\s+(one|ones)$/i.test(name)) return { needsContext: true, qty, unit, each, each_unit };
  if (ofThem !== null && VOL(unit) && !each) { each = qty; each_unit = unit; qty = ofThem; unit = /bottle/i.test(name) ? 'bottles' : 'containers'; name = name.replace(/^(bottles?|cans?|jugs?|jars?)\s+of\s+/i, ''); }
  else if (ofThem !== null) qty = ofThem;
  if (VOL(unit) && !each) { each = 1; each_unit = unit; }   // "2 gallons of water": 2 × 1 gal
  const shaky = /\d/.test(name) || /,/.test(name) || new RegExp(String.raw`\b(${UNIT_RE})\b`, 'i').test(name) || name.split(/\s+/).length > 5;
  if (ofThem !== null || each) qtyGiven = true;
  return { name: name[0].toUpperCase() + name.slice(1), qty: qty ?? 1, unit: unit || (each ? 'containers' : ''), each, each_unit, shaky, qtyGiven };
}

// "2 bags of rice, 4 boxes of pasta and 20 cans of soup" → one parse per item (a segment must start with a quantity to count as a new item)
export function parseItems(phrase) {
  const parts = phrase.split(new RegExp(String.raw`\s*,\s*(?:and\s+)?(?=(?:${QTY_RE})\b)|\s+and\s+(?=(?:${QTY_RE})\b)|\s*;\s*`, 'i')).map(x => x.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const items = parts.map(x => parseItem(x)).filter(Boolean);
  if (items.length < 2) return null;
  // unknown categories follow the majority of the list ("…, 2 boxes of poptarts" in a grocery run is food)
  const cats = items.map(i => categoryFor(i.name)); const counts = {}; for (const c of cats) counts[c] = (counts[c] || 0) + 1;
  const major = Object.entries(counts).filter(([c]) => c !== 'other').sort((a, b) => b[1] - a[1])[0];
  return items.map((it, i) => ({ ...it, category: cats[i] === 'other' && major && major[1] >= items.length / 2 ? major[0] : cats[i] }));
}
function findByName(list, name, field = 'name') {
  const n = name.toLowerCase().trim();
  const exact = list.filter(x => x[field].toLowerCase() === n); if (exact.length) return { hit: exact[0], candidates: exact };
  const words = n.split(/\s+/).filter(w => w.length > 2 && !/^(the|some|our|my)$/.test(w));
  const inc = list.filter(x => { const t = x[field].toLowerCase(); return t.includes(n) || n.includes(t) || (words.length && words.every(w => t.includes(w.replace(/s$/, '')))); });
  if (inc.length === 1) return { hit: inc[0], candidates: inc };
  const loose = list.filter(x => words.some(w => x[field].toLowerCase().includes(w.replace(/s$/, ''))));
  return { hit: inc[0] || null, candidates: inc.length ? inc : loose };
}
const fmtL = (l, imp) => imp ? `${(l / 3.78541).toFixed(1)} gal` : `${l.toFixed(1)} L`;
function waterLine() { const s = settings.all(); const w = household.waterStatus(s.units === 'imperial', s.water_lpd); return `Water on hand: ${fmtL(w.litres, s.units === 'imperial')} for ${w.heads} people, about ${w.days === null ? '—' : w.days.toFixed(1)} days.`; }
const str = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const houseSummary = s => household.summary(s.units, s.water_lpd, s.food_kcal, s);

// ---------- the tools ----------
export const TOOLS = {
  'inventory.add': { desc: 'Add an item to the inventory (or top up an existing one with the same name and unit).', args: { name: 'string', qty: 'number', unit: 'string? (bottles, cans, lb, gal…)', each: 'number? size of one container', each_unit: `string? one of ${VOLUME_UNITS.join('/')}`, category: 'string? water/food/medical/fuel/tools/hygiene/other', location: 'string?', expires: 'string? YYYY-MM-DD' },
    run(a) {
      const name = str(a.name, 120); if (!name) throw new Error('What is the item called?');
      const qty = Number(a.qty); if (!Number.isFinite(qty) || qty <= 0) throw new Error(`How many ${name}?`);
      const unit = unitOf(str(a.unit, 30)); const each = Math.max(0, Number(a.each) || 0); const each_unit = VOLUME_UNITS.includes(a.each_unit) ? a.each_unit : unitOf(a.each_unit || '');
      const category = ['water', 'food', 'medical', 'fuel', 'tools', 'hygiene', 'other'].includes(a.category) ? a.category : categoryFor(name);
      if (GENERIC_ITEM.test(name)) { const err = new Error(`What ${name.toLowerCase()} exactly, and how much? e.g. ${category === 'water' ? '"2 jugs of water, 5 gallons each"' : category === 'fuel' ? '"2 tanks of propane", "10 gallons of gasoline"' : category === 'medical' ? '"100 ibuprofen tablets", "2 boxes of bandages"' : '"20 lb of rice", "24 cans of beans"'}.`); err.clarify = { tool: 'inventory.add', args: { ...a, needName: true, qtyGiven: undefined } }; throw err; }
      // Water counted in containers with no size: ask for the size, so the days-of-water figure stays exact.
      if (category === 'water' && !each && !VOL(unit) && a.qtyGiven !== false && a.sizeAsked !== true) { const err = new Error(`${qty} ${unit || 'containers'} of ${name.toLowerCase()}: how big is each one? e.g. "16.9 fl oz", "1 L", "5 gallons".`); err.clarify = { tool: 'inventory.add', args: { ...a, sizeAsked: true, qtyGiven: undefined } }; throw err; }
      if (a.qtyGiven === false) { const countable = ['tools', 'hygiene', 'other'].includes(category); const err = new Error(category === 'water' ? `How much water? Say it like "2 jugs, 5 gallons each", "24 bottles of 16.9 oz" or "10 gallons".` : `How ${countable ? 'many' : 'much'} ${name.toLowerCase()}${countable && !/s$/i.test(name) ? 's' : ''}? e.g. ${category === 'food' ? '"20 lb", "3 cans", "2 jars"' : category === 'fuel' ? '"2 tanks", "5 gallons"' : category === 'medical' ? '"100 tablets", "2 boxes"' : '"3", "2 packs"'}.`); err.clarify = { tool: 'inventory.add', args: { ...a, qtyGiven: undefined } }; throw err; }
      const { hit } = findByName(inventory.all().filter(i => i.category === category), name);
      if (hit && hit.name.toLowerCase() === name.toLowerCase() && unitOf(hit.unit) === unit && (!each || (hit.each === each && hit.each_unit === each_unit))) {
        inventory.setQty(hit.id, Number(hit.qty) + qty);
        return { text: `Topped up ${hit.name}: ${hit.qty} → ${Number(hit.qty) + qty} ${hit.unit}.${category === 'water' ? ' ' + waterLine() : ''}`, url: '/inventory' };
      }
      inventory.add({ category, name, qty, unit, each, each_unit: VOLUME_UNITS.includes(each_unit) ? each_unit : '', location: str(a.location, 80), expires: /^\d{4}-\d{2}-\d{2}$/.test(a.expires || '') ? a.expires : null, notes: '' });
      const sized = each && !(each === 1 && each_unit === unit) ? ` × ${each} ${each_unit}` : '';
      const unitShown = qty === 1 ? unit.replace(/(ch|sh|x|s)es$/, '$1').replace(/ies$/, 'y').replace(/([^s])s$/, '$1') : unit;
      return { text: `Added to ${category}: ${name}, ${qty}${unitShown ? ' ' + unitShown : ''}${sized}.${category === 'water' ? ' ' + waterLine() : ''}`, url: '/inventory' };
    } },
  'inventory.addMany': { desc: 'Add several inventory items in one go.', args: { items: 'array of inventory.add args' },
    run(a) {
      const done = [], asked = [];
      for (const it of (a.items || [])) { try { const r = TOOLS['inventory.add'].run(it); done.push(r.text.replace(/^(Added to \w+: |Topped up )/, '').replace(/\.\s*Water on hand.*$/, '').replace(/\.$/, '')); } catch (e) { asked.push(`${it.name || '?'} (${e.message.split('?')[0].replace(/^How (much|many) /i, 'how much ')}?)`); } }
      if (!done.length) throw new Error(`I could not add any of those. ${asked.join('; ')}`);
      return { text: `Added ${done.length} item${done.length === 1 ? '' : 's'}: ${done.join('; ')}.${asked.length ? ` Not added, need an amount: ${asked.join('; ')}.` : ''}${a.items.some(i => categoryFor(i.name) === 'water' || i.category === 'water') ? ' ' + waterLine() : ''}`, url: '/inventory' };
    } },
  'inventory.useMany': { desc: 'Record several items used in one go.', args: { items: 'array of inventory.use args' },
    run(a) { const done = [], failed = []; for (const it of (a.items || [])) { try { const r = TOOLS['inventory.use'].run(it); done.push(r.text.replace(/\.\s*Water on hand.*$/, '')); } catch (e) { failed.push(e.message); } } if (!done.length) throw new Error(failed.join(' ')); return { text: `${done.join('; ')}.${failed.length ? ' ' + failed.join(' ') : ''}`, url: '/inventory' }; } },
  'inventory.use': { desc: 'Record that some of an item was used or consumed (lowers the count). Negative delta not needed; give the amount used.', args: { name: 'string', qty: 'number', unit: 'string?' },
    run(a) {
      const u = unitOf(str(a.unit, 30));
      let { hit, candidates } = findByName(inventory.all(), str(a.name, 120));
      // several rows share the name ("Water" in gallons and "Water" in bottles): take the one counted in the unit mentioned
      if (candidates.length > 1 && u) { const byUnit = candidates.find(c => unitOf(c.unit) === u) || (VOL(u) ? candidates.find(c => VOL(unitOf(c.unit)) || c.each > 0) : null); if (byUnit) hit = byUnit; }
      if (!hit) throw new Error(candidates.length ? `Which one: ${candidates.map(c => c.name).join(', ')}?` : `There is no "${a.name}" in the inventory.`);
      let n = Number(a.qty); if (!Number.isFinite(n) || n <= 0) throw new Error(`How much ${hit.name} was used?`);
      if (u && VOL(u) && hit.each > 0 && VOLUME_UNITS.includes(hit.each_unit)) n = household.toLitres(n, u) / household.toLitres(hit.each, hit.each_unit);   // "used 2 gallons" of a bottled item → bottles
      else if (u && VOL(u) && VOL(unitOf(hit.unit)) && unitOf(hit.unit) !== u) n = household.toLitres(n, u) / household.toLitres(1, unitOf(hit.unit));
      const left = Math.max(0, Number(hit.qty) - n); inventory.setQty(hit.id, Math.round(left * 100) / 100);
      return { text: `${hit.name}: ${hit.qty} → ${Math.round(left * 100) / 100} ${hit.unit}.${hit.category === 'water' ? ' ' + waterLine() : ''}${left === 0 ? ' That is the last of it.' : ''}`, url: '/inventory' };
    } },
  'inventory.set': { desc: 'Set the count of an inventory item to an exact number.', args: { name: 'string', qty: 'number' },
    run(a) { const { hit, candidates } = findByName(inventory.all(), str(a.name, 120)); if (!hit) throw new Error(candidates.length ? `Which one: ${candidates.map(c => c.name).join(', ')}?` : `No "${a.name}" in the inventory.`); const n = Number(a.qty); if (!Number.isFinite(n) || n < 0) throw new Error('Set it to what number?'); inventory.setQty(hit.id, n); return { text: `${hit.name} set to ${n} ${hit.unit}.${hit.category === 'water' ? ' ' + waterLine() : ''}`, url: '/inventory' }; } },
  'inventory.size': { desc: 'Set the container size of an inventory item (e.g. each bottle is 16.9 fl oz).', args: { name: 'string', each: 'number', each_unit: `string one of ${VOLUME_UNITS.join('/')}` },
    run(a) { const { hit, candidates } = findByName(inventory.all(), str(a.name, 120)); if (!hit) throw new Error(candidates.length ? `Which one: ${candidates.map(c => c.name).join(', ')}?` : `No "${a.name}" in the inventory.`); const u = VOLUME_UNITS.includes(a.each_unit) ? a.each_unit : unitOf(a.each_unit || ''); if (!VOLUME_UNITS.includes(u) || !(Number(a.each) > 0)) throw new Error('Give the size as a number and a volume unit, like 16.9 fl oz.'); inventory.setSize(hit.id, Number(a.each), u); return { text: `${hit.name}: each is now ${a.each} ${u}. ${waterLine()}`, url: '/inventory' }; } },
  'inventory.merge': { desc: 'Combine two inventory rows (adds the first quantity to the second and deletes the first).', args: { from: 'string item name', into: 'string item name' }, confirm: true,
    plan(a) { const all = inventory.all(); const f = findByName(all, str(a.from, 120)), t = findByName(all.filter(x => !f.hit || x.id !== f.hit.id), str(a.into, 120)); if (!f.hit) throw new Error(`No item called "${a.from}".`); if (!t.hit) throw new Error(`No item called "${a.into}".`); return { summary: `merge "${f.hit.name}" (${f.hit.qty} ${f.hit.unit}) into "${t.hit.name}" (${t.hit.qty} ${t.hit.unit})${unitOf(f.hit.unit) !== unitOf(t.hit.unit) ? ' — note the units differ, quantities are simply added' : ''}`, args: { from: f.hit.id, into: t.hit.id } }; },
    run(a) { const r = inventory.merge(a.from, a.into); return { text: r ? `Merged: ${r.name} is now ${r.qty} ${r.unit}.` : 'Nothing merged.', url: '/inventory' }; } },
  'inventory.remove': { desc: 'Delete an inventory item entirely.', args: { name: 'string' }, confirm: true,
    plan(a) { const { hit, candidates } = findByName(inventory.all(), str(a.name, 120)); if (!hit) throw new Error(candidates.length ? `Which one: ${candidates.map(c => c.name).join(', ')}?` : `No "${a.name}" in the inventory.`); return { summary: `delete "${hit.name}" (${hit.qty} ${hit.unit}) from the inventory`, args: { id: hit.id, name: hit.name } }; },
    run(a) { inventory.remove(a.id); return { text: `Removed ${a.name} from the inventory.`, url: '/inventory' }; } },
  'news.latest': { desc: 'The latest saved headlines (world/us/economy/health/tech/hazards/local), optionally matching words. Works offline: it reads what the box saved while online.', args: { category: 'string?', query: 'string?', limit: 'number? default 8' },
    run(a) {
      const cat = String(a.category || '').toLowerCase().replace(/[^a-z]/g, ''); const q = String(a.query || '').slice(0, 80); const n = Math.max(1, Math.min(20, Number(a.limit) || 8));
      const st = news.status(); const items = q || cat ? news.list({ cat: news.CATEGORIES[cat] ? cat : '', q, limit: n }).items : news.headlines(n);
      if (!items.length) return { text: st.items ? 'Nothing saved matches that.' : 'No news saved yet; the box fetches headlines whenever it is online.', url: '/news' };
      const when = st.newest ? ` (newest saved ${new Date(st.newest).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })})` : '';
      return { text: `Latest headlines${when}: ` + items.map(i => `${i.title} [${i.source}]`).join('; ') + '.', url: '/news' };
    } },
  'log.add': { desc: 'Write an entry in the household log/diary (what happened, when, who).', args: { entry: 'string' },
    run(a) { const e = str(a.entry, 2000); if (!e) throw new Error('What should the log entry say?'); log.add(e); return { text: `Logged: "${e}"`, url: '/log' }; } },
  'notes.add': { desc: 'Save a note (title + body) for the household.', args: { title: 'string', body: 'string' },
    run(a) { const body = str(a.body, 5000) || str(a.title, 5000); const title = str(a.title, 80) || body.slice(0, 60); if (!body) throw new Error('What should the note say?'); const r = notes.add(title, body); return { text: `Saved note "${title}".`, url: `/notes/${r.lastInsertRowid}` }; } },
  'contacts.add': { desc: 'Add a contact (person, neighbour, doctor, service).', args: { name: 'string', role: 'string?', phone: 'string?', radio: 'string? callsign or channel', address: 'string?', notes: 'string?' },
    run(a) { const name = str(a.name, 100); if (!name) throw new Error('Whose contact is it?'); contacts.add({ name, role: str(a.role, 100), phone: str(a.phone, 60), radio: str(a.radio, 60), address: str(a.address, 200), notes: str(a.notes, 500) }); return { text: `Added contact ${name}${a.role ? ' (' + str(a.role, 100) + ')' : ''}${a.phone ? ', ' + str(a.phone, 60) : ''}.`, url: '/contacts' }; } },
  'tasks.add': { desc: 'Add a task: what, optionally who (a family member or contact) and a due date.', args: { title: 'string', owner: 'string?', due: 'string? YYYY-MM-DD', notes: 'string?' },
    run(a) { const title = str(a.title, 200); if (!title) throw new Error('What is the task?'); let owner = str(a.owner, 80); if (owner) { const h = findByName(people.all(), owner).hit || findByName(contacts.all(), owner).hit; if (h) owner = h.name; } tasks.add({ title, owner, due: a.due, notes: str(a.notes, 1000) }); return { text: `Task added: ${title}${owner ? ' for ' + owner : ''}${a.due ? ', due ' + a.due : ''}.`, url: '/tasks' }; } },
  'tasks.done': { desc: 'Mark a task done (or not done) by its title.', args: { title: 'string', done: 'boolean? default true' },
    run(a) { const open = tasks.all(); const { hit, candidates } = findByName(open.filter(t => a.done === false ? t.done : !t.done).length ? open.filter(t => a.done === false ? t.done : !t.done) : open, str(a.title, 200), 'title'); if (!hit) throw new Error(candidates.length ? `Which task: ${candidates.map(c => c.title).join('; ')}?` : `No task called "${a.title}". Open: ${tasks.open().map(t => t.title).join('; ') || 'none'}.`); const d = a.done !== false; tasks.setDone(hit.id, d); return { text: `${d ? 'Done' : 'Reopened'}: ${hit.title}.`, url: '/tasks' }; } },
  'tasks.remove': { desc: 'Delete a task by title.', args: { title: 'string' }, confirm: true,
    plan(a) { const { hit, candidates } = findByName(tasks.all(), str(a.title, 200), 'title'); if (!hit) throw new Error(candidates.length ? `Which task: ${candidates.map(c => c.title).join('; ')}?` : `No task called "${a.title}".`); return { summary: `delete the task "${hit.title}"`, args: { id: hit.id, title: hit.title } }; },
    run(a) { tasks.remove(a.id); return { text: `Deleted task "${a.title}".`, url: '/tasks' }; } },
  'calendar.add': { desc: 'Put something on the household calendar: what, the date (YYYY-MM-DD), optional time (HH:MM), who is adding it, notes, and whether it repeats (weekly | monthly | yearly).', args: { title: 'string', date: 'string YYYY-MM-DD', time: 'string? HH:MM', who: 'string?', notes: 'string?', repeat: 'string? weekly|monthly|yearly', end: 'string? YYYY-MM-DD for a multi-day event' },
    run(a) { const title = str(a.title, 200); if (!title) throw new Error('What should go on the calendar?'); if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date || '')) throw new Error('Which date? Give it as YYYY-MM-DD.'); let who = str(a.who, 80); if (who) { const h = findByName(people.all(), who).hit; if (h) who = h.name; } events.add({ title, date: a.date, end: a.end, time: a.time, who, notes: str(a.notes, 1000), repeat: str(a.repeat, 10).toLowerCase() }); return { text: `On the calendar: ${title}, ${a.date}${a.time ? ' at ' + a.time : ''}${a.repeat ? ', repeating ' + a.repeat : ''}${who ? ' (added by ' + who + ')' : ''}.`, url: `/calendar?m=${a.date.slice(0, 7)}` }; } },
  'calendar.upcoming': { desc: 'What is coming up: events, task due dates, and the days water, food, fuel and medications are predicted to run out.', args: { days: 'number? default 14', layers: 'string? comma list of events,tasks,water,food,fuel,meds,expiry' },
    run(a) { const s = settings.all(); const tz = (() => { try { return (s.climate && JSON.parse(s.climate).timezone) || undefined; } catch { return undefined; } })(); const t = cal.today(tz); const n = Math.max(1, Math.min(365, Number(a.days) || 14)); const xs = cal.items({ from: t, to: cal.addDays(t, n), show: cal.parseShow(a.layers), house: houseSummary(s), tz }); return { text: xs.length ? `Next ${n} days: ` + xs.slice(0, 30).map(i => `${i.date}${i.time ? ' ' + i.time : ''}: ${i.title}${i.who ? ' (' + i.who + ')' : ''}${i.estimate ? ', estimated' : ''}`).join('; ') + '.' : `Nothing on the calendar in the next ${n} days.`, url: '/calendar' }; } },
  'calendar.remove': { desc: 'Take an event off the calendar by its title.', args: { title: 'string' }, confirm: true,
    plan(a) { const { hit, candidates } = findByName(events.all(), str(a.title, 200), 'title'); if (!hit) throw new Error(candidates.length ? `Which event: ${candidates.map(c => c.title + ' (' + c.date + ')').join('; ')}?` : `No event called "${a.title}".`); return { summary: `remove "${hit.title}" (${hit.date}${hit.repeat ? ', every ' + hit.repeat.replace(/ly$/, '') : ''}) from the calendar`, args: { id: hit.id, title: hit.title } }; },
    run(a) { events.remove(a.id); return { text: `Removed "${a.title}" from the calendar.`, url: '/calendar' }; } },
  'people.add': { desc: 'Create a family profile.', args: { name: 'string', dob: 'string? YYYY-MM-DD', blood_type: 'string?', weight: 'string?', allergies: 'string?', conditions: 'string?', medications: 'string? one per line: name, dose, schedule, count on hand', doctor: 'string?', notes: 'string?' },
    run(a) { const name = str(a.name, 100); if (!name) throw new Error('What is their name?'); if (people.all().some(p => p.name.toLowerCase() === name.toLowerCase())) throw new Error(`${name} already has a profile.`); const r = people.add({ ...a, name }); return { text: `Created a profile for ${name}.`, url: `/people/${r.lastInsertRowid}` }; } },
  'people.update': { desc: "Change one field of a family member's profile. mode 'append' adds to the existing text (use for a new allergy or medication), 'set' replaces it.", args: { name: 'string', field: 'string one of allergies/conditions/medications/doctor/notes/blood_type/weight/dob', value: 'string', mode: 'string? append|set (default append for allergies/conditions/medications/notes)' },
    plan(a) { const f = ['allergies', 'conditions', 'medications', 'doctor', 'notes', 'blood_type', 'weight', 'dob', 'skills'].includes(a.field) ? a.field : null; if (!f) throw new Error('Which field: allergies, conditions, medications, doctor, notes, skills, blood type, weight or date of birth?'); const { hit, candidates } = findByName(people.all(), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which person: ${candidates.map(c => c.name).join(', ')}?` : `No profile for "${a.name}". Family on record: ${people.all().map(p => p.name).join(', ') || 'none'}.`); const value = str(a.value, 2000); if (!value) throw new Error(`What should ${hit.name}'s ${f.replace('_', ' ')} be?`); const append = a.mode === 'set' ? false : a.mode === 'append' ? true : ['allergies', 'conditions', 'medications', 'notes', 'skills'].includes(f); const sep = f === 'medications' ? '\n' : f === 'notes' ? '\n' : ', '; const next = append && hit[f] ? hit[f] + sep + value : value; return { summary: `${append && hit[f] ? 'add to' : 'set'} ${hit.name}'s ${f.replace('_', ' ')}: "${value}"`, args: { id: hit.id, name: hit.name, field: f, next }, confirm: !append || f === 'medications' }; },
    run(a) { const p = people.get(a.id); people.update(a.id, { ...p, [a.field]: a.next }); return { text: `${a.name}'s ${a.field.replace('_', ' ')} is now: ${a.next.replace(/\n/g, '; ')}`, url: `/people/${a.id}` }; } },
  'people.meddays': { desc: "Record how many days of a medication a family member has left (the only supply figure the box tracks).", args: { name: 'string person', medication: 'string', days: 'number' },
    run(a) { const { hit, candidates } = findByName(people.all(), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which person: ${candidates.map(c => c.name).join(', ')}?` : `No profile for "${a.name}".`); const n = Number(a.days); if (!Number.isFinite(n) || n < 0) throw new Error('How many days?'); const med = str(a.medication, 80).toLowerCase(); const lines = household.medicationLines(hit.medications); const i = lines.findIndex(l => household.medName(l).toLowerCase().includes(med)); if (i < 0) throw new Error(`${hit.name}'s profile has no medication called "${a.medication}". Listed: ${lines.map(l => household.medName(l)).join(', ') || 'none'}. Say "${hit.name} takes ${a.medication}" to add it.`); const line = household.setMedDays(hit.id, i, n); return { text: `${hit.name}: ${line}.`, url: `/people/${hit.id}` }; } },
  'people.medcritical': { desc: "Mark a family member's medication as critical (cannot be skipped: insulin, heart, seizure, breathing) or as merely should-have.", args: { name: 'string person', medication: 'string', critical: 'boolean' },
    run(a) { const { hit, candidates } = findByName(people.all(), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which person: ${candidates.map(c => c.name).join(', ')}?` : `No profile for "${a.name}".`); const med = str(a.medication, 80).toLowerCase(); const lines = household.medicationLines(hit.medications); const i = lines.findIndex(l => household.medName(l).toLowerCase().includes(med)); if (i < 0) throw new Error(`${hit.name}'s profile has no medication called "${a.medication}". Listed: ${lines.map(l => household.medName(l)).join(', ') || 'none'}.`); const on = a.critical === true || /^(true|1|yes|on)$/i.test(String(a.critical)); household.setMedCritical(hit.id, i, on); return { text: `${hit.name}'s ${household.medName(lines[i])} is now ${on ? 'marked CRITICAL' : 'a should-have, not critical'}.`, url: `/people/${hit.id}` }; } },
  'people.remove': { desc: 'Delete a family profile.', args: { name: 'string' }, confirm: true,
    plan(a) { const { hit, candidates } = findByName(people.all(), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which person: ${candidates.map(c => c.name).join(', ')}?` : `No profile for "${a.name}".`); return { summary: `delete ${hit.name}'s profile and everything in it`, args: { id: hit.id, name: hit.name } }; },
    run(a) { people.remove(a.id); return { text: `Deleted ${a.name}'s profile.`, url: '/people' }; } },
  'radio.add': { desc: 'Add a radio entry (station, repeater, channel, net).', args: { name: 'string', kind: `string? ${Object.keys(RADIO_KINDS).join('/')}`, freq: 'string? e.g. 146.520, 760 kHz, GMRS ch 17', mode: 'string?', tone: 'string?', offset: 'string?', callsign: 'string?', location: 'string?', schedule: 'string?', notes: 'string?' },
    run(a) { const name = str(a.name, 100); if (!name) throw new Error('What is the station or channel called?'); radio.add({ name, kind: RADIO_KINDS[a.kind] ? a.kind : 'other', freq: str(a.freq, 40), mode: str(a.mode, 20), tone: str(a.tone, 20), offset: str(a.offset, 20), callsign: str(a.callsign, 30), location: str(a.location, 100), schedule: str(a.schedule, 100), notes: str(a.notes, 500) }); return { text: `Added radio entry ${name}${a.freq ? ' at ' + str(a.freq, 40) : ''}.`, url: '/radio' }; } },
  'favorites.add': { desc: 'Mark a guide article, library page or recipe as a favourite, found by title.', args: { title: 'string' },
    run(a) { const q = str(a.title, 100); const r = search.search(q, 5); const hit = r.top || r.results[0]; if (!hit) throw new Error(`Nothing on the box is called "${q}".`); if (!favorites.has(hit.url)) favorites.toggle(hit.url, hit.title, hit.source); return { text: `Starred "${hit.title}".`, url: hit.url }; } },
  'favorites.remove': { desc: 'Remove a favourite by title.', args: { title: 'string' },
    run(a) { const { hit } = findByName(favorites.all(), str(a.title, 100), 'title'); if (!hit) throw new Error(`No favourite called "${a.title}".`); favorites.remove(hit.url); return { text: `Un-starred "${hit.title}".`, url: '/favorites' }; } },
  'pantry.tick': { desc: 'Tick ingredients as available on the recipe pantry page (comma-separated).', args: { items: 'string' },
    run(a) { const keys = keysForText(str(a.items, 500)); if (!keys.length) throw new Error('I did not recognise any pantry ingredients in that.'); pantry.set([...pantry.get(), ...keys]); return { text: `Ticked in the pantry: ${keys.join(', ')}.`, url: '/recipes/pantry' }; } },
  'pantry.untick': { desc: 'Untick ingredients on the recipe pantry page.', args: { items: 'string' },
    run(a) { const keys = keysForText(str(a.items, 500)); const cur = pantry.get(); const gone = keys.filter(k => cur.has(k)); for (const k of gone) cur.delete(k); pantry.set([...cur]); return { text: gone.length ? `Unticked: ${gone.join(', ')}.` : 'None of those were ticked.', url: '/recipes/pantry' }; } },
  'recipes.add': { desc: 'Save a recipe.', args: { title: 'string', ingredients: 'string one per line', method: 'string', serves: 'number?', minutes: 'number?' },
    run(a) { const title = str(a.title, 100); if (!title || !str(a.ingredients, 4000)) throw new Error('A recipe needs a title and ingredients.'); const r = recipes.add({ title, tags: '', ingredients: str(a.ingredients, 4000), method: str(a.method, 8000), needs: keysForText(str(a.ingredients, 4000)), optional: [], serves: Number(a.serves) || null, minutes: Number(a.minutes) || null, fuel: '', source: 'chat' }); return { text: `Saved recipe "${title}".`, url: `/recipes/${r.lastInsertRowid}` }; } },
  'inventory.edit': { desc: 'Change where an inventory item is kept, its expiry date, its name or its notes.', args: { name: 'string', location: 'string?', expires: 'string? YYYY-MM-DD', new_name: 'string?', notes: 'string?' },
    run(a) { const { hit, candidates } = findByName(inventory.all(), str(a.name, 120)); if (!hit) throw new Error(candidates.length ? `Which one: ${candidates.map(c => c.name).join(', ')}?` : `No "${a.name}" in the inventory.`); const changes = {}; if (a.location !== undefined) changes.location = str(a.location, 80); if (a.notes !== undefined) changes.notes = str(a.notes, 500); if (a.new_name) changes.name = str(a.new_name, 120); if (a.expires !== undefined) { if (a.expires && !/^\d{4}-\d{2}-\d{2}$/.test(a.expires)) throw new Error('Expiry needs to be a date like 2027-03-01.'); changes.expires = a.expires || null; } if (!Object.keys(changes).length) throw new Error('Change what: location, expiry, name or notes?'); inventory.edit(hit.id, changes); return { text: `${hit.name}: ${Object.entries(changes).map(([k, v]) => `${k.replace('_', ' ')} → ${v || 'cleared'}`).join(', ')}.`, url: '/inventory' }; } },
  'log.remove_last': { desc: 'Delete the most recent log entry (e.g. it was a mistake).', args: {}, confirm: true,
    plan() { const l = log.recent(1)[0]; if (!l) throw new Error('The log is empty.'); return { summary: `delete the last log entry: "${l.entry.slice(0, 120)}"`, args: { id: l.id } }; },
    run(a) { log.remove(a.id); return { text: 'Deleted the last log entry.', url: '/log' }; } },
  'notes.update': { desc: 'Append text to an existing note, or replace its body.', args: { title: 'string', text: 'string', mode: 'string? append|replace (default append)' },
    plan(a) { const { hit, candidates } = findByName(notes.all(), str(a.title, 100), 'title'); if (!hit) throw new Error(candidates.length ? `Which note: ${candidates.map(c => c.title).join(', ')}?` : `No note called "${a.title}".`); const t = str(a.text, 5000); if (!t) throw new Error('What should be added?'); const replace = a.mode === 'replace'; return { summary: `${replace ? 'replace the body of' : 'add to'} note "${hit.title}"`, args: { id: hit.id, title: hit.title, body: replace ? t : (hit.body + '\n\n' + t) }, confirm: replace }; },
    run(a) { notes.update(a.id, a.title, a.body); return { text: `Updated note "${a.title}".`, url: `/notes/${a.id}` }; } },
  'notes.remove': { desc: 'Delete a note by title.', args: { title: 'string' }, confirm: true,
    plan(a) { const { hit, candidates } = findByName(notes.all(), str(a.title, 100), 'title'); if (!hit) throw new Error(candidates.length ? `Which note: ${candidates.map(c => c.title).join(', ')}?` : `No note called "${a.title}".`); return { summary: `delete the note "${hit.title}"`, args: { id: hit.id, title: hit.title } }; },
    run(a) { notes.remove(a.id); return { text: `Deleted note "${a.title}".`, url: '/notes' }; } },
  'contacts.update': { desc: "Change a contact's role, phone, radio, address or notes.", args: { name: 'string', role: 'string?', phone: 'string?', radio: 'string?', address: 'string?', notes: 'string?', skills: 'string?' },
    run(a) { const { hit, candidates } = findByName(contacts.all(), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which contact: ${candidates.map(c => c.name).join(', ')}?` : `No contact called "${a.name}".`); const next = { ...hit }; const changed = []; for (const k of ['role', 'phone', 'radio', 'address', 'notes', 'skills']) if (a[k] !== undefined) { next[k] = str(a[k], 300); changed.push(k); } if (!changed.length) throw new Error('Change what: role, phone, radio, address or notes?'); contacts.update(hit.id, next); return { text: `${hit.name}: updated ${changed.join(', ')}.`, url: '/contacts' }; } },
  'contacts.remove': { desc: 'Delete a contact.', args: { name: 'string' }, confirm: true,
    plan(a) { const { hit, candidates } = findByName(contacts.all(), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which contact: ${candidates.map(c => c.name).join(', ')}?` : `No contact called "${a.name}".`); return { summary: `delete the contact ${hit.name}`, args: { id: hit.id, name: hit.name } }; },
    run(a) { contacts.remove(a.id); return { text: `Deleted contact ${a.name}.`, url: '/contacts' }; } },
  'radio.remove': { desc: 'Delete a radio entry by name.', args: { name: 'string' }, confirm: true,
    plan(a) { const { hit, candidates } = findByName(radio.all(), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which entry: ${candidates.map(c => c.name).join(', ')}?` : `No radio entry called "${a.name}".`); return { summary: `delete the radio entry ${hit.name}${hit.freq ? ' (' + hit.freq + ')' : ''}`, args: { id: hit.id, name: hit.name } }; },
    run(a) { radio.remove(a.id); return { text: `Deleted radio entry ${a.name}.`, url: '/radio' }; } },
  'recipes.remove': { desc: 'Delete a recipe by title.', args: { title: 'string' }, confirm: true,
    plan(a) { const { hit, candidates } = findByName(recipes.all(), str(a.title, 100), 'title'); if (!hit) throw new Error(candidates.length ? `Which recipe: ${candidates.map(c => c.title).join(', ')}?` : `No recipe called "${a.title}".`); return { summary: `delete the recipe "${hit.title}"`, args: { id: hit.id, title: hit.title } }; },
    run(a) { recipes.remove(a.id); return { text: `Deleted recipe "${a.title}".`, url: '/recipes' }; } },
  'downloads.archive': { desc: 'Download a reference archive from the Kiwix catalog by name or topic (needs internet). Starter packs by title also work: WikiMed, NHS Medicines, Post Disaster, Appropedia, iFixit, Wikibooks, US Army Publications, Gutenberg Medicine, Wikipedia.', args: { name: 'string' }, confirm: true,
    async plan(a) { const q = str(a.name, 100).toLowerCase(); const pack = dl.STARTER_PACKS.find(p => p.title.toLowerCase().includes(q) || p.name.includes(q.replace(/\s+/g, '_'))); const catalog = await dl.loadCatalog(); if (!catalog) throw new Error('The catalog has not been fetched yet; open Downloads while online and refresh it.'); const terms = q.split(/\s+/); const e = pack ? catalog.entries.find(x => x.name === pack.name) : catalog.entries.filter(x => x.lang === 'en' || !x.lang).find(x => terms.every(t => x.name.includes(t) || x.dir.includes(t))); if (!e) throw new Error(`Nothing in the catalog matches "${a.name}". Try the Downloads page search.`); return { summary: `download ${pack ? pack.title : dl.describe(e.name)} (${(e.bytes / 1e9).toFixed(1)} GB) to the library`, args: { entry: { ...e, title: pack ? pack.title : undefined } } }; },
    run(a) { dl.queueZim(a.entry); return { text: `Queued ${a.entry.title || dl.describe(a.entry.name)}. Progress is on the Downloads page.`, url: '/downloads' }; } },
  'downloads.map': { desc: 'Extract an offline street map (needs internet and the map tool): a named region/state/country, or a radius in km around home.', args: { region: 'string? e.g. Michigan, Ontario, United Kingdom', radius_km: 'number?', maxzoom: 'number? 14 full detail, 12 towns, 10 overview' }, confirm: true,
    plan(a) { const maxzoom = [10, 11, 12, 13, 14].includes(Number(a.maxzoom)) ? Number(a.maxzoom) : 14; if (a.region) { const key = regions.slug(str(a.region, 80)); const r = regions.REGIONS.get(key) || [...regions.REGIONS.entries()].find(([k, v]) => v.name.toLowerCase().includes(str(a.region, 80).toLowerCase()))?.[1]; if (!r) throw new Error(`I don't have a region called "${a.region}". The Downloads page lists them.`); return { summary: `extract a street map of ${r.name} (about ${(regions.estimateBytes(r.box, maxzoom) / 1e9).toFixed(1)} GB)`, args: { region: regions.slug(r.name), maxzoom } }; } const radius = Number(a.radius_km) || 50; return { summary: `extract a street map ${radius} km around home`, args: { radiusKm: radius, maxzoom } }; },
    run(a) { dl.queueMap(a); return { text: 'Map extraction queued. Progress is on the Downloads page.', url: '/downloads' }; } },
  'downloads.climate': { desc: 'Fetch ten years of climate history for the set location (needs internet, ~1 MB).', args: {},
    run() { dl.queueClimate(); return { text: 'Climate download queued; the Weather page fills in when it finishes.', url: '/weather' }; } },
  'downloads.sync': { desc: 'Pull the latest guides and recipes from the GitHub repository now (needs internet and a repo set in Settings).', args: {},
    run() { dl.queueSync(false); return { text: 'Content sync queued. Progress is on the Downloads page.', url: '/downloads' }; } },
  'export.start': { desc: 'Copy parts of the box to a connected flash drive. parts: data (household records), guide, files (library/maps), app, or all.', args: { drive: 'string? name of the drive; the only one connected is used if omitted', parts: 'string? comma-separated, default data,guide' }, confirm: true,
    async plan(a) { const drives = await exp.listDrives(); if (!drives.length) throw new Error('No flash drive is connected.'); const want = str(a.drive, 100).toLowerCase(); const d = want ? drives.find(x => x.name.toLowerCase().includes(want) || x.path.toLowerCase().includes(want)) : drives.length === 1 ? drives[0] : null; if (!d) throw new Error(drives.length > 1 ? `Which drive: ${drives.map(x => x.name).join(', ')}?` : `No drive called "${a.drive}".`); const parts = (str(a.parts, 100) || 'data,guide').split(/[,\s]+/).filter(Boolean); const keys = parts.includes('all') ? Object.keys(exp.PARTS) : parts.filter(p => exp.PARTS[p]); if (!keys.length) throw new Error(`Parts can be: ${Object.keys(exp.PARTS).join(', ')}, or all.`); return { summary: `copy ${keys.join(' + ')} to the drive "${d.name}"`, args: { dest: d.path, parts: keys, name: d.name } }; },
    async run(a) { await exp.startExport(a.dest, a.parts); return { text: `Export to ${a.name} started. Progress is on the Export page.`, url: '/export' }; } },
  'radio.update': { desc: 'Change a field of a radio entry (freq, mode, tone, offset, callsign, location, schedule, notes, kind).', args: { name: 'string', field: 'string', value: 'string' },
    run(a) { const { hit, candidates } = findByName(radio.all(), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which entry: ${candidates.map(c => c.name).join(', ')}?` : `No radio entry called "${a.name}".`); const f = ['freq', 'mode', 'tone', 'offset', 'callsign', 'location', 'schedule', 'notes', 'kind', 'name'].includes(a.field) ? a.field : null; if (!f) throw new Error('Which field: freq, mode, tone, offset, callsign, location, schedule, notes, kind or name?'); const v = f === 'kind' ? (RADIO_KINDS[a.value] ? a.value : 'other') : str(a.value, 300); radio.update(hit.id, { ...hit, [f]: v }); return { text: `${hit.name}: ${f} → ${v}.`, url: `/radio/${hit.id}` }; } },
  'downloads.cancel': { desc: 'Cancel a running or queued download/extract by part of its title (or "all").', args: { title: 'string' },
    run(a) { const q = str(a.title, 100).toLowerCase(); const live = dl.jobs.filter(j => j.state === 'queued' || j.state === 'running'); const hits = q === 'all' ? live : live.filter(j => j.title.toLowerCase().includes(q)); if (!hits.length) throw new Error(live.length ? `Nothing running matches "${a.title}". Running: ${live.map(j => j.title).join('; ')}` : 'Nothing is downloading right now.'); for (const j of hits) dl.cancel(j.id); return { text: `Cancelled: ${hits.map(j => j.title).join('; ')}.`, url: '/downloads' }; } },
  'downloads.tools': { desc: 'Install the map extraction tool and the map viewer libraries (needs internet, once).', args: {},
    run() { dl.queueTool(); dl.queueMapLibs(); return { text: 'Map tool and viewer installs queued.', url: '/downloads' }; } },
  'downloads.catalog': { desc: 'Refresh the Kiwix archive catalog (needs internet).', args: {},
    async run() { await dl.refreshCatalog(); return { text: 'Catalog refreshed.', url: '/downloads' }; } },
  'maps.remove': { desc: 'Delete an offline map file by name.', args: { name: 'string' }, confirm: true,
    async plan(a) { const dir = path.join(dl.ROOT, 'files', 'maps'); const files = (await readdir(dir).catch(() => [])).filter(f => f.endsWith('.pmtiles')); const { hit, candidates } = findByName(files.map(f => ({ name: f.replace(/\.pmtiles$/, '').replace(/-/g, ' '), file: f })), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which map: ${candidates.map(c => c.name).join(', ')}?` : `No map called "${a.name}". Maps on the box: ${files.join(', ') || 'none'}.`); return { summary: `delete the map file ${hit.file}`, args: { file: hit.file } }; },
    async run(a) { await unlink(path.join(dl.ROOT, 'files', 'maps', path.basename(a.file))); return { text: `Deleted map ${a.file}.`, url: '/maps' }; } },
  'library.remove': { desc: 'Delete a downloaded reference archive (.zim) from the library by name.', args: { name: 'string' }, confirm: true,
    async plan(a) { const dir = path.join(dl.ROOT, 'files', 'library'); const files = (await readdir(dir).catch(() => [])).filter(f => f.endsWith('.zim')); const { hit, candidates } = findByName(files.map(f => ({ name: f.replace(/\.zim$/, '').replace(/[_.]/g, ' '), file: f })), str(a.name, 100)); if (!hit) throw new Error(candidates.length ? `Which archive: ${candidates.map(c => c.name).join(', ')}?` : `No archive called "${a.name}".`); return { summary: `delete the archive ${hit.file} from the library (re-downloadable while online)`, args: { file: hit.file } }; },
    async run(a) { await unlink(path.join(dl.ROOT, 'files', 'library', path.basename(a.file))); return { text: `Deleted ${a.file}. The library reloads on the next restart or file change.`, url: '/library' }; } },
  'pin.set': { desc: 'Set the 4–8 digit PIN that locks the box.', args: { pin: 'string' }, confirm: true,
    plan(a) { const pin = str(a.pin, 8); if (!/^\d{4,8}$/.test(pin)) throw new Error('A PIN is 4 to 8 digits.'); return { summary: `set the box PIN to ${pin} (every device will have to enter it)`, args: { pin } }; },
    run(a) { settings.set('pin', createHash('sha256').update('p52:' + a.pin).digest('hex')); return { text: `PIN set. This device may be asked for it on the next page load.`, url: '/settings' }; } },
  'pin.clear': { desc: 'Remove the PIN lock.', args: {}, confirm: true,
    plan() { if (!settings.get('pin')) throw new Error('There is no PIN set.'); return { summary: 'remove the PIN lock from the box', args: {} }; },
    run() { settings.set('pin', ''); return { text: 'PIN removed; the box is open to anyone on the network.', url: '/settings' }; } },
  'reset.household': { desc: 'FULL RESET: erase every family profile, photo, inventory item, note, log entry, contact and recipe on the box. Cannot be undone.', args: { settings_too: 'boolean? also wipe settings' }, confirm: true,
    plan(a) { return { summary: `ERASE ALL HOUSEHOLD DATA${a.settings_too ? ' AND SETTINGS' : ''}: profiles, photos, inventory, notes, log, contacts, recipes. This cannot be undone`, args: { keepSettings: !a.settings_too }, word: 'RESET' }; },
    async run(a) { resetHousehold({ keepSettings: a.keepSettings }); const dir = path.join(dl.ROOT, 'data', 'photos'); for (const f of await readdir(dir).catch(() => [])) await unlink(path.join(dir, f)).catch(() => {}); search.indexRecords(); console.log('[p52] household data reset (from chat)'); return { text: 'Household data erased. The box is back to a blank household.', url: '/guide' }; } },
  'model.switch': { desc: 'Switch the assistant to another installed Ollama model (e.g. qwen2.5:7b). Lists what is installed if the name is unknown.', args: { name: 'string' },
    async run(a) { const st = await llm.available(); if (!st.ok) throw new Error('Ollama is not running.'); const want = str(a.name, 80).toLowerCase(); const hit = st.models.find(m => m.toLowerCase() === want) || st.models.find(m => m.toLowerCase().startsWith(want)) || st.models.find(m => m.toLowerCase().includes(want)); if (!hit) throw new Error(`"${a.name}" is not installed. Installed: ${st.models.join(', ') || 'none'}. Say "download the ${a.name} model" to fetch it (needs internet).`); settings.set('model', hit); return { text: `Switched the assistant to ${hit}. It takes effect on the next question.`, url: '/settings' }; } },
  'model.pull': { desc: 'Download an Ollama model and switch to it when done (needs internet; sizes 2–40 GB).', args: { name: 'string' }, confirm: true,
    plan(a) { const name = str(a.name, 80); const rec = llm.RECOMMENDED.find(r => r.name === name || r.name.split(':')[0] === name.split(':')[0]); return { summary: `download the model ${name}${rec ? ` (about ${rec.disk} GB; wants ${rec.ram} GB RAM)` : ''} and switch to it when it finishes`, args: { name } }; },
    run(a) { dl.queueModel(a.name, true); return { text: `Pulling ${a.name}. Progress is on the Downloads page; the assistant switches over when it is done.`, url: '/downloads' }; } },
  'backup.now': { desc: 'Write a backup of all household data to data/backups on this box now.', args: {},
    async run() { const n = await backup.writeLocal(); return { text: `Backup written: ${n}.`, url: '/settings#backup' }; } },
  'mirror.pull': { desc: 'Copy another Project 52 box\'s household data onto this box as a mirror (needs its address, e.g. http://p52-2.local).', args: { url: 'string?' },
    async run(a) { const url = str(a.url, 200) || settings.get('mirror_url'); if (!url) throw new Error('Which box? Give its address, e.g. http://p52-2.local'); if (str(a.url, 200)) settings.set('mirror_url', url); const r = await backup.pullMirror(url, settings.get('mirror_pin')); return { text: `Mirrored ${r.host}: ${r.people} profile(s), taken ${r.at.slice(0, 16).replace('T', ' ')}.`, url: '/settings#backup' }; } },
  'settings.set': { desc: 'Change a setting: units (metric/imperial), temp (C/F), help (none/delayed/normal), location_name, lat, lon, household_name, water_lpd (litres per person per day), repo (GitHub owner/name), branch, auto_sync (on/off).', args: { key: 'string', value: 'string' },
    plan(a) { const keys = ['units', 'temp', 'help', 'location_name', 'lat', 'lon', 'household_name', 'water_lpd', 'food_kcal', 'water_yield', 'gen_fuel', 'gen_lph', 'gen_hours', 'mirror_url', 'repo', 'branch', 'auto_sync', 'language', 'model']; if (!keys.includes(a.key)) throw new Error(`I can change: ${keys.join(', ')}.`); let v = str(a.value, 200); if (a.key === 'units' && !['metric', 'imperial'].includes(v)) throw new Error('Units are metric or imperial.'); if (a.key === 'temp') { v = /f/i.test(v) ? 'F' : 'C'; } if (a.key === 'help' && !['none', 'delayed', 'normal'].includes(v)) throw new Error('Help is none, delayed or normal.'); if (['lat', 'lon', 'water_lpd', 'food_kcal', 'water_yield', 'gen_lph', 'gen_hours'].includes(a.key) && !Number.isFinite(Number(v))) throw new Error(`${a.key} must be a number.`); if (a.key === 'auto_sync') v = /^(1|true|on|yes)$/i.test(v) ? '1' : '0'; return { summary: `set ${a.key.replace('_', ' ')} to "${v}"`, args: { key: a.key, value: v }, confirm: ['lat', 'lon', 'location_name', 'household_name'].includes(a.key) }; },
    run(a) { settings.set(a.key, a.value); return { text: `${a.key.replace('_', ' ')} is now ${a.value}.`, url: '/settings' }; } },
};

// ---------- deterministic phrases ----------
const findInv = name => findByName(inventory.all(), name).hit;
const LEAD = String.raw`^(?:hey\s+|please\s+|can you\s+|could you\s+|would you\s+|go ahead and\s+)?`;
const TAIL = String.raw`(?:\s+(?:to|into|in|on)\s+(?:the\s+|my\s+|our\s+)?(?:inventory|stock|supplies|pantry|stores|list))?\s*[.!]*$`;
export function parse(msg) {
  const m0 = msg.trim();
  const dueOf = w => { if (!w) return undefined; const d = new Date(); const t = w.toLowerCase(); const days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday']; if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t; if (t === 'today') return d.toISOString().slice(0, 10); if (t === 'tomorrow') { d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); } const wd = days.indexOf(t.replace(/^(this|next)\s+/, '')); if (wd >= 0) { let diff = (wd - d.getDay() + 7) % 7; if (diff === 0 || /^next/.test(t)) diff += 7; d.setDate(d.getDate() + diff); return d.toISOString().slice(0, 10); } const n = /^(?:in\s+)?(\d+)\s*(days?|weeks?)$/.exec(t); if (n) { d.setDate(d.getDate() + Number(n[1]) * (/week/.test(n[2]) ? 7 : 1)); return d.toISOString().slice(0, 10); } return undefined; };
  // "March 4", "4 March", "Mar 4th 2027", "3/4": a day without a year means the next time it comes round.
  const monthDay = w => { if (!w) return undefined; const MO = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']; let m, mo, dd, yy; const t = w.toLowerCase().trim();
    if ((m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?$/.exec(t))) { mo = MO.indexOf(m[1].slice(0, 3)); dd = +m[2]; yy = m[3]; }
    else if ((m = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\.?(?:,?\s*(\d{4}))?$/.exec(t))) { mo = MO.indexOf(m[2].slice(0, 3)); dd = +m[1]; yy = m[3]; }
    else if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(t))) { mo = +m[1] - 1; dd = +m[2]; yy = m[3]; }
    if (mo === undefined || mo < 0 || !(dd >= 1 && dd <= 31)) return undefined;
    const today = new Date().toISOString().slice(0, 10); let y = yy ? +yy : +today.slice(0, 4); let iso = `${y}-${String(mo + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`; if (!yy && iso < today) iso = `${y + 1}${iso.slice(4)}`; return iso; };
  let t;
  if ((t = new RegExp(LEAD + String.raw`(?:put|add|write)\s+(.+?)\s+(?:on|to|in)\s+the\s+calendar(?:\s+(?:for|on)\s+(.+?))?\s*[.!]*$`, 'i').exec(m0))) { const d = dueOf(t[2]) || monthDay(t[2]); return d ? { tool: 'calendar.add', args: { title: t[1], date: d } } : null; }
  if (new RegExp(LEAD + String.raw`(?:what(?:'s| is)\s+)?(?:coming up|on the calendar|upcoming)(?:\s+(?:this|next)\s+(week|month))?\s*\??\s*$`, 'i').test(m0)) return { tool: 'calendar.upcoming', args: { days: /month/i.test(m0) ? 31 : 7 } };
  let m;
  if ((m = new RegExp(LEAD + String.raw`(?:log|diary|journal)(?:\s+(?:entry|this|that|it))?\s*[:\-–]\s*(.+)$`, 'i').exec(m0)) || (m = new RegExp(LEAD + String.raw`log\s+that\s+(.+)$`, 'i').exec(m0))) return { tool: 'log.add', args: { entry: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:note|notes|make a note|save a note|write down|remember)(?:\s+that)?\s*[:\-–]\s*(.+)$`, 'i').exec(m0)) || (m = new RegExp(LEAD + String.raw`(?:make a note|write down|remember)(?:\s+that)?\s+(.+)$`, 'i').exec(m0))) return { tool: 'notes.add', args: { title: m[1].slice(0, 60), body: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:add|save|create)\s+(?:a\s+)?(?:new\s+)?contact\s*[:\-–]?\s*(.+)$`, 'i').exec(m0))) { const parts = m[1].split(/\s*[,;]\s*|\s+-\s+/); const phone = (m[1].match(/\+?\d[\d\s().-]{6,}\d/) || [''])[0].trim(); return { tool: 'contacts.add', args: { name: parts[0].replace(phone, '').trim(), role: parts.slice(1).filter(p => !p.includes(phone)).join(', '), phone } }; }
  if ((m = new RegExp(LEAD + String.raw`(?:remove|delete|drop|get rid of|take)\s+(?:the\s+)?(.+?)\s+(?:from|out of|off)\s+(?:the\s+|my\s+|our\s+)?(?:inventory|stock|supplies|list)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'inventory.remove', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:we|i)?\s*(?:just\s+)?(?:used|drank|ate|consumed|took|burned|burnt|went through|finished|used up)\s+(?:up\s+)?(.+?)` + TAIL, 'i').exec(m0))) { const many = parseItems(m[1]); if (many) return { tool: 'inventory.useMany', args: { items: many.map(it => ({ name: it.name, qty: it.qty, unit: VOL(it.each_unit) && it.each === 1 ? it.each_unit : it.unit })) } }; const it = parseItem(m[1]); if (it) return { tool: 'inventory.use', args: { name: it.name, qty: it.qty, unit: VOL(it.each_unit) && it.each === 1 ? it.each_unit : it.unit } }; }
  if ((m = new RegExp(LEAD + String.raw`(?:set|change|update)\s+(?:the\s+)?(?:count|quantity|qty|number)\s+(?:of|for)\s+(.+?)\s+to\s+(\d+(?:\.\d+)?)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'inventory.set', args: { name: m[1], qty: Number(m[2]) } };
  if ((m = /^(?:(?:mark|set|flag|make)\s+)?(\w+)(?:'s|’s)?\s+(.+?)\s+(?:is|as)\s+(not\s+)?(?:critical|vital|essential|life.?saving)\s*[.!]*$/i.exec(m0)) && !/^(what|which|is|the|mark|set|flag|make)$/i.test(m[1])) return { tool: 'people.medcritical', args: { name: m[1], medication: m[2], critical: !m[3] } };
  if ((m = /^(?:mark|flag|set)\s+(.+?)\s+as\s+(not\s+)?(?:critical|vital|essential)\s*[.!]*$/i.exec(m0))) { const os = people.all().filter(p => household.medicationLines(p.medications).some(l => household.medName(l).toLowerCase().includes(m[1].toLowerCase()))); if (os.length === 1) return { tool: 'people.medcritical', args: { name: os[0].name, medication: m[1], critical: !m[2] } }; }
  if ((m = /^(?:(?:add|record|note|update)\s*:?\s*(?:that\s+)?)?(\w+)\s+(?:is|has run|ran|just ran|has)\s+(?:all\s+)?out of\s+(?:her |his |their )?([a-z][a-z0-9 .-]{2,40}?)\s*[.!]*$/i.exec(m0)) && !/^(we|i|you|they|it|the|she|he)$/i.test(m[1])) { const who = people.all().find(p => p.name.split(/\s+/)[0].toLowerCase() === m[1].toLowerCase()); if (who && household.medicationLines(who.medications).some(l => household.medName(l).toLowerCase().includes(m[2].toLowerCase()))) return { tool: 'people.meddays', args: { name: who.name, medication: m[2], days: 0 } }; }
  { const toDays = (n, u) => Math.round(Number(n) * (/week/i.test(u || '') ? 7 : /month/i.test(u || '') ? 30 : 1));
    const owner = med => { const os = people.all().filter(p => household.medicationLines(p.medications).some(l => household.medName(l).toLowerCase().includes(med.toLowerCase()))); return os.length === 1 ? os[0].name : null; };
    let d;
    if ((d = /^(?:(?:add|record|note|update|set)\s*:?\s*(?:that\s+)?)?(\w+)(?:'s|’s)?\s+(.+?)\s+(?:will|should|'ll)\s+last\s+(?:about\s+|another\s+)?(\d+(?:\.\d+)?)\s*(days?|weeks?|months?)\s*[.!]*$/i.exec(m0)) && !/^(we|i|it|the|our)$/i.test(d[1])) return { tool: 'people.meddays', args: { name: d[1], medication: d[2], days: toDays(d[3], d[4]) } };
    if ((d = /^(?:(?:add|record|note|update|set)\s*:?\s*(?:that\s+)?)?(\w+)\s+(?:has|have|got|is down to|now has)\s+(?:about\s+)?(\d+(?:\.\d+)?)\s*(days?|weeks?|months?)\s+(?:of\s+|worth of\s+)?(.+?)(?:\s+(?:left|remaining|on hand|supply))?\s*[.!]*$/i.exec(m0))) { const who = /^(we|i|you|they)$/i.test(d[1]) ? owner(d[4]) : d[1]; if (who) return { tool: 'people.meddays', args: { name: who, medication: d[4], days: toDays(d[2], d[3]) } }; }
    if ((d = /^(?:(?:add|record|note|update|set)\s*:?\s*(?:that\s+)?)?(\w+)\s+(?:has|have|got|is down to|now has)\s+(?:about\s+)?(\d+(?:\.\d+)?)\s+(?:(?:tablets?|tabs?|pills?|capsules?|doses?)\s+(?:of\s+)?)?(.+?)\s+(?:left|remaining|on hand|in stock)\s*[.!]*$/i.exec(m0))) { const who = /^(we|i|you|they)$/i.test(d[1]) ? owner(d[3]) : (owner(d[3]) && people.all().some(p => p.name.split(/\s+/)[0].toLowerCase() === d[1].toLowerCase()) ? d[1] : owner(d[3]) || d[1]); const isMed = owner(d[3]) || people.all().some(p => p.name.split(/\s+/)[0].toLowerCase() === d[1].toLowerCase()); if (isMed) return { tool: 'people.meddays', args: { name: who, medication: d[3].replace(/^(?:tablets?|pills?|of)\s+/i, ''), days: toDays(d[2], 'days') } }; return { tool: 'inventory.set', args: { name: d[3].replace(new RegExp(String.raw`^(?:${UNIT_RE})\s+(?:of\s+)?`, 'i'), ''), qty: Number(d[2]) } }; }
  }
  if ((m = /^(\w+)\s+(?:is allergic to|has an allergy to|can't have|cannot have)\s+(.+?)\s*[.!]*$/i.exec(m0)) && !/^(what|who|which|the|my|he|she)$/i.test(m[1])) return { tool: 'people.update', args: { name: m[1], field: 'allergies', value: m[2], mode: 'append' } };
  if ((m = /^(\w+)\s+(?:takes|is taking|is on|started taking|now takes)\s+(.+?)\s*[.!]*$/i.exec(m0)) && !/^(what|who|which|the|my|he|she|it)$/i.test(m[1])) return { tool: 'people.update', args: { name: m[1], field: 'medications', value: m[2], mode: 'append' } };
  if ((m = /^(\w+)\s+(?:weighs)\s+(.+?)\s*[.!]*$/i.exec(m0))) return { tool: 'people.update', args: { name: m[1], field: 'weight', value: m[2], mode: 'set' } };
  if ((m = /^(\w+)\s+(?:was born|was born on)\s+(?:on\s+)?(.+?)\s*[.!]*$/i.exec(m0))) return { tool: 'people.update', args: { name: m[1], field: 'dob', value: m[2], mode: 'set' } };
  if ((m = new RegExp(LEAD + String.raw`(?:add|record|note)\s+(?:that\s+)?(\w+)\s+(?:is\s+)?allergic\s+to\s+(.+?)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'people.update', args: { name: m[1], field: 'allergies', value: m[2], mode: 'append' } };
  if ((m = new RegExp(LEAD + String.raw`(?:add|record|note)\s+(?:that\s+)?(\w+)\s+(?:takes|is on|is taking|started)\s+(.+?)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'people.update', args: { name: m[1], field: 'medications', value: m[2], mode: 'append' } };
  if ((m = new RegExp(LEAD + String.raw`(?:add|record|note)\s+(?:that\s+)?(\w+)\s+has\s+(.+?)\s*[.!]*$`, 'i').exec(m0)) && !/\b(left|remaining|on hand)\b/i.test(m[2])) return { tool: 'people.update', args: { name: m[1], field: 'conditions', value: m[2], mode: 'append' } };
  if ((m = new RegExp(LEAD + String.raw`(?:move|put|store|keep)\s+(?:the\s+)?(.+?)\s+(?:back\s+)?(?:to|in|into|on)\s+(?:the\s+)?(.+?)\s*[.!]*$`, 'i').exec(m0)) && !/inventory|stock|supplies|pantry|list|drive|stick/i.test(m[2]) && findInv(m[1])) return { tool: 'inventory.edit', args: { name: m[1], location: m[2] } };
  if ((m = new RegExp(LEAD + String.raw`(?:add|put|stock)\s+(.+?)\s+(?:to|into|in)\s+(?:the\s+|our\s+|my\s+)?(?:medicine cabinet|med cabinet|first.?aid kit|med kit|medical supplies|medical kit)\s*[.!]*$`, 'i').exec(m0))) { const it = parseItem(m[1]); if (it) return { tool: 'inventory.add', args: { ...it, category: 'medical' } }; }
  if ((m = new RegExp(LEAD + String.raw`(?:add|put|stock|record|we (?:have|got|bought|found|picked up)|i (?:have|got|bought|found|picked up)|there (?:is|are))\s+(.+?)` + TAIL, 'i').exec(m0)) && !/\b(contact|note|profile|person|recipe|station|repeater|channel|favou?rite|allerg|medication|condition|task|todo|to-do|chore|reminder)\b/i.test(m[1])) { const many = parseItems(m[1]); if (many) return { tool: 'inventory.addMany', args: { items: many } }; const it = parseItem(m[1]); if (it) return { tool: 'inventory.add', args: it }; }
  if ((m = new RegExp(LEAD + String.raw`(?:delete|remove|erase|undo)\s+(?:the\s+)?last\s+log(?:\s+entry)?`, 'i').exec(m0))) return { tool: 'log.remove_last', args: {} };
  if ((m = new RegExp(LEAD + String.raw`(?:delete|remove)\s+(?:the\s+)?note\s+(?:called\s+|titled\s+|about\s+)?["“]?(.+?)["”]?\s*[.!]*$`, 'i').exec(m0))) return { tool: 'notes.remove', args: { title: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:delete|remove)\s+(?:the\s+)?contact\s+(?:for\s+|called\s+)?(.+?)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'contacts.remove', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:delete|remove)\s+(?:the\s+)?(?:radio\s+)?(?:station|repeater|channel|entry)\s+(?:called\s+)?(.+?)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'radio.remove', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:delete|remove)\s+(?:the\s+)?recipe\s+(?:called\s+|for\s+)?["“]?(.+?)["”]?\s*[.!]*$`, 'i').exec(m0))) return { tool: 'recipes.remove', args: { title: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:delete|remove)\s+(?:the\s+)?(?:profile|person)\s+(?:for\s+|called\s+)?(.+?)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'people.remove', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:download|fetch|get|install)\s+(?:the\s+)?(.+?)\s+(?:archive|library|encyclopedia|pack)\s*[.!]*$`, 'i').exec(m0)) || (m = new RegExp(LEAD + String.raw`download\s+(wikipedia|wikimed|nhs medicines|ifixit|wikibooks|appropedia|post disaster|gutenberg)\b.*$`, 'i').exec(m0))) return { tool: 'downloads.archive', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:download|extract|get|fetch)\s+(?:a\s+|the\s+)?(?:street\s+|offline\s+)?maps?\s+(?:of|for)\s+(.+?)\s*[.!]*$`, 'i').exec(m0))) { const r = /^(\d+)\s*(?:km|kilomet\w+)\s+around\s+(?:home|here|us)$/i.exec(m[1]); return { tool: 'downloads.map', args: r ? { radius_km: Number(r[1]) } : { region: m[1] } }; }
  if (new RegExp(LEAD + String.raw`(?:download|fetch|refresh|update)\s+(?:the\s+)?(?:climate|weather)\s+(?:data|history|normals)`, 'i').test(m0)) return { tool: 'downloads.climate', args: {} };
  if (new RegExp(LEAD + String.raw`(?:sync|update|pull|refresh)\s+(?:the\s+)?(?:latest\s+)?(?:guides?|recipes?|content)(?:\s+from\s+github)?`, 'i').test(m0) || /^sync now$/i.test(m0)) return { tool: 'downloads.sync', args: {} };
  if ((m = new RegExp(LEAD + String.raw`(?:export|copy|back ?up)\s+(?:the\s+)?(.+?)\s+to\s+(?:the\s+|a\s+|my\s+)?(?:flash\s+|usb\s+|thumb\s+)?(?:drive|stick)(?:\s+(?:called\s+|named\s+)?(.+?))?\s*[.!]*$`, 'i').exec(m0))) { const w = m[1].toLowerCase(); const parts = w.includes('everything') || w === 'the box' || w === 'all' ? 'all' : ['data', 'guide', 'files', 'app'].filter(p => w.includes(p) || (p === 'data' && /record|household|family|inventory/.test(w)) || (p === 'files' && /librar|map|archive/.test(w))).join(',') || 'data,guide'; return { tool: 'export.start', args: { parts, drive: m[2] || '' } }; }
  if (/^(?:please\s+)?(?:do a\s+|run a\s+|perform a\s+)?(?:full\s+|factory\s+|complete\s+)?reset(?:\s+(?:the\s+)?(?:box|household|everything|all data))?\s*[.!]*$/i.test(m0) || /^(?:erase|wipe|delete)\s+(?:all|everything|all (?:the|our) data|the household)\b/i.test(m0)) return { tool: 'reset.household', args: {} };
  if ((m = new RegExp(LEAD + String.raw`(?:set|change)\s+(?:the\s+)?pin\s+to\s+(\d{4,8})\b`, 'i').exec(m0))) return { tool: 'pin.set', args: { pin: m[1] } };
  if (new RegExp(LEAD + String.raw`(?:remove|clear|disable|turn off)\s+(?:the\s+)?pin\b`, 'i').test(m0)) return { tool: 'pin.clear', args: {} };
  if ((m = new RegExp(LEAD + String.raw`(?:cancel|stop|abort)\s+(?:the\s+)?(.+?)\s+(?:download|extract|extraction|sync)s?\s*[.!]*$`, 'i').exec(m0)) || (m = new RegExp(LEAD + String.raw`(?:cancel|stop)\s+(?:all\s+)?(?:the\s+)?downloads?\s*[.!]*$`, 'i').exec(m0))) return { tool: 'downloads.cancel', args: { title: m[1] || 'all' } };
  if (new RegExp(LEAD + String.raw`(?:install|set up)\s+(?:the\s+)?map\s+(?:tools?|viewer|libraries|extraction)`, 'i').test(m0)) return { tool: 'downloads.tools', args: {} };
  if (new RegExp(LEAD + String.raw`(?:refresh|update|reload)\s+(?:the\s+)?(?:kiwix\s+|archive\s+)?catalog`, 'i').test(m0)) return { tool: 'downloads.catalog', args: {} };
  if ((m = new RegExp(LEAD + String.raw`(?:delete|remove)\s+(?:the\s+)?map\s+(?:of\s+|called\s+|for\s+)?(.+?)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'maps.remove', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:delete|remove)\s+(?:the\s+)?(.+?)\s+(?:archive|library|zim)(?:\s+from\s+the\s+library)?\s*[.!]*$`, 'i').exec(m0))) return { tool: 'library.remove', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:turn|switch)\s+(on|off)\s+(?:auto|automatic)\s*(?:-|\s)?sync`, 'i').exec(m0)) || (m = new RegExp(LEAD + String.raw`(?:turn|switch)\s+(?:auto|automatic)\s*(?:-|\s)?sync\s+(on|off)`, 'i').exec(m0))) return { tool: 'settings.set', args: { key: 'auto_sync', value: m[1].toLowerCase() } };
  if ((m = new RegExp(LEAD + String.raw`(?:switch|change|set)\s+(?:the\s+)?(?:assistant\s+|ai\s+|llm\s+)?model\s+to\s+([\w.:-]+)`, 'i').exec(m0)) || (m = new RegExp(LEAD + String.raw`(?:use|switch to)\s+(?:the\s+)?([\w.:-]+)\s+model\b`, 'i').exec(m0))) return { tool: 'model.switch', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:download|pull|install|get)\s+(?:the\s+)?([\w.:-]+)\s+model\b`, 'i').exec(m0)) || (m = new RegExp(LEAD + String.raw`(?:download|pull|install)\s+(?:the\s+)?model\s+([\w.:-]+)`, 'i').exec(m0))) return { tool: 'model.pull', args: { name: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:merge|combine)\s+(?:the\s+)?(.+?)\s+(?:into|with|and)\s+(?:the\s+)?(.+?)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'inventory.merge', args: { from: m[1], into: m[2] } };
  if ((m = new RegExp(LEAD + String.raw`(?:set|change)\s+(?:the\s+)?(?:water\s+)?(?:source|well|rain|catchment)\s+(?:yield\s+)?to\s+(\d+(?:\.\d+)?)\s*(` + UNIT_RE + String.raw`)?(?:\s*(?:a|per|\/)\s*day)?`, 'i').exec(m0))) { const u = unitOf(m[2]) || 'L'; return { tool: 'settings.set', args: { key: 'water_yield', value: String(Math.round(household.toLitres(Number(m[1]), VOL(u) ? u : 'L') * 100) / 100) } }; }
  if ((m = new RegExp(LEAD + String.raw`(?:the\s+)?generator\s+(?:runs|burns|uses)\s+(\d+(?:\.\d+)?)\s*(` + UNIT_RE + String.raw`)\s*(?:an?|per|\/)\s*hour`, 'i').exec(m0))) { const u = unitOf(m[2]) || 'L'; return { tool: 'settings.set', args: { key: 'gen_lph', value: String(Math.round(household.toLitres(Number(m[1]), VOL(u) ? u : 'L') * 100) / 100) } }; }
  if ((m = new RegExp(LEAD + String.raw`(?:we|i)\s+run\s+the\s+generator\s+(\d+(?:\.\d+)?)\s*hours?\s*(?:a|per|\/)\s*day`, 'i').exec(m0))) return { tool: 'settings.set', args: { key: 'gen_hours', value: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:the\s+)?generator\s+(?:runs on|uses|burns|is)\s+(gasoline|gas|petrol|propane|diesel)\b`, 'i').exec(m0))) return { tool: 'settings.set', args: { key: 'gen_fuel', value: /gas|petrol/i.test(m[1]) ? 'gasoline' : m[1].toLowerCase() } };
  {
    const DUE = String.raw`(?:\s+(?:(?:by|before|on|due|due by)\s+)?(today|tomorrow|(?:this |next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in \d+ (?:days?|weeks?)|\d{4}-\d{2}-\d{2}))?`;
    let t;
    if ((t = new RegExp(LEAD + String.raw`(?:remind|ask|tell|get)\s+(\w+)\s+to\s+(.+?)` + DUE + String.raw`\s*[.!]*$`, 'i').exec(m0))) return { tool: 'tasks.add', args: { title: t[2], owner: /^(me|us|everyone|someone|anyone)$/i.test(t[1]) ? '' : t[1], due: dueOf(t[3]) } };
    if ((t = new RegExp(LEAD + String.raw`(?:add\s+(?:a\s+)?)?(?:task|todo|to-do|chore)(?:\s+for\s+(\w+))?\s*[:\-–]\s*(.+?)` + DUE + String.raw`\s*[.!]*$`, 'i').exec(m0))) return { tool: 'tasks.add', args: { title: t[2], owner: t[1] || '', due: dueOf(t[3]) } };
    if ((t = new RegExp(LEAD + String.raw`(\w+)\s+(?:needs|has|should)\s+to\s+(.+?)` + DUE + String.raw`\s*[.!]*$`, 'i').exec(m0)) && people.all().some(p => p.name.split(/\s+/)[0].toLowerCase() === t[1].toLowerCase())) return { tool: 'tasks.add', args: { title: t[2], owner: t[1], due: dueOf(t[3]) } };
    if ((t = new RegExp(LEAD + String.raw`(?:done|finished|completed)\s*[:\-–]\s*(.+?)\s*[.!]*$`, 'i').exec(m0)) || ((t = new RegExp(LEAD + String.raw`(?:done|finished|completed)\s+(.+?)\s*[.!]*$`, 'i').exec(m0)) && tasks.open().length)) return { tool: 'tasks.done', args: { title: t[1].replace(/^(?:the\s+)?task\s+/i, '') } };
    if ((t = new RegExp(LEAD + String.raw`(?:mark|tick|check off)\s+(?:the\s+)?(?:task\s+)?["“]?(.+?)["”]?\s+(?:as\s+)?(?:done|complete|completed|finished)\s*[.!]*$`, 'i').exec(m0))) return { tool: 'tasks.done', args: { title: t[1] } };
    if ((t = new RegExp(LEAD + String.raw`(?:delete|remove)\s+(?:the\s+)?task\s+(?:called\s+)?["“]?(.+?)["”]?\s*[.!]*$`, 'i').exec(m0))) return { tool: 'tasks.remove', args: { title: t[1] } };
    if ((t = /^(\w+)\s+(?:can|knows how to|is able to|is a|is an|is trained as a|is certified in|has experience with)\s+(.+?)\s*[.!]*$/i.exec(m0)) && !/^(what|who|which|the|it|he|she|they|we|i|you|that|this)$/i.test(t[1]) && !/\b(allergic|take|taking)\b/i.test(t[2])) { const first = t[1]; const fam = people.all().find(p => p.name.split(/\s+/)[0].toLowerCase() === first.toLowerCase()); const con = contacts.all().find(c => c.name.split(/\s+/)[0].toLowerCase() === first.toLowerCase()); if (fam) return { tool: 'people.update', args: { name: fam.name, field: 'skills', value: t[2], mode: 'append' } }; if (con) return { tool: 'contacts.update', args: { name: con.name, skills: (con.skills ? con.skills + ', ' : '') + t[2] } }; }
  }
  if (new RegExp(LEAD + String.raw`(?:back ?up|make a backup|run a backup|backup now|back up now)`, 'i').test(m0) && !/drive|stick|usb/i.test(m0)) return { tool: 'backup.now', args: {} };
  if ((m = new RegExp(LEAD + String.raw`(?:mirror|pull a copy|copy)\s+(?:from\s+)?(?:the\s+)?(?:other\s+)?(?:box\s+)?(?:at\s+)?(https?:\/\/\S+|[\w.-]+\.local)`, 'i').exec(m0))) return { tool: 'mirror.pull', args: { url: /^http/.test(m[1]) ? m[1] : 'http://' + m[1] } };
  if (/^(?:please\s+)?(?:mirror|pull the mirror|sync the mirror|update the mirror)\s*(?:now)?\s*[.!]*$/i.test(m0)) return { tool: 'mirror.pull', args: {} };
  if ((m = new RegExp(LEAD + String.raw`(?:favou?rite|star|bookmark)\s+(?:the\s+)?(.+?)(?:\s+(?:article|page|recipe|guide))?\s*[.!]*$`, 'i').exec(m0))) return { tool: 'favorites.add', args: { title: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:tick|check|mark)\s+(.+?)\s+(?:in|on)\s+(?:the\s+)?pantry`, 'i').exec(m0))) return { tool: 'pantry.tick', args: { items: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:untick|uncheck|unmark)\s+(.+?)(?:\s+(?:in|on|from)\s+(?:the\s+)?pantry)?\s*[.!]*$`, 'i').exec(m0))) return { tool: 'pantry.untick', args: { items: m[1] } };
  if ((m = new RegExp(LEAD + String.raw`(?:switch|change|set)\s+(?:the\s+)?(?:units?\s+)?to\s+(metric|imperial)`, 'i').exec(m0))) return { tool: 'settings.set', args: { key: 'units', value: m[1].toLowerCase() } };
  if ((m = new RegExp(LEAD + String.raw`(?:switch|change|set)\s+(?:the\s+)?(?:temperature\s+|temp\s+)?to\s+(celsius|fahrenheit|°?[cf])\b`, 'i').exec(m0))) return { tool: 'settings.set', args: { key: 'temp', value: /f/i.test(m[1]) ? 'F' : 'C' } };
  if ((m = new RegExp(LEAD + String.raw`(?:set|change)\s+(?:the\s+)?water\s+(?:allowance|ration|per person|budget)\s+to\s+(\d+(?:\.\d+)?)\s*(` + UNIT_RE + String.raw`)?`, 'i').exec(m0))) { const u = unitOf(m[2]) || 'L'; return { tool: 'settings.set', args: { key: 'water_lpd', value: String(Math.round(household.toLitres(Number(m[1]), VOL(u) ? u : 'L') * 100) / 100) } }; }
  return null;
}

// "add another gallon", "2 more", "same again", "we used one of those": rewrite against the previous action's item.
export function resolveFollowUp(msg, last) {
  const m0 = msg.trim().replace(/^(?:and|also|then|oh and|plus)\s+/i, '');
  const re = new RegExp(LEAD + String.raw`(add|put|we used|i used|used|drank|remove|take off|take away)\s+(?:(?:another|one more|an extra|a further)\b|(${QTY_RE})\s+more\b|more\b|(?:the\s+)?same(?:\s+again)?\b|(${QTY_RE})\s+(?:of\s+)?(?:them|those|these|it)\b|(?:another|an)\s+(?:one|of those|of them|of it)\b)(?:\s+(${UNIT_RE}))?(?:\s+of\s+(?:it|that|them|those|these|the same))?` + TAIL, 'i');
  let m = re.exec(m0);
  if (!m && /^(?:(?:the\s+)?same(?:\s+again)?|again|one more|another(?:\s+one)?)\s*[.!]*$/i.test(m0)) m = [m0, 'add', undefined, undefined, undefined];
  let vm; if (!m && (vm = new RegExp(String.raw`^(${QTY_RE})\s+more(?:\s+(${UNIT_RE}))?\s*[.!]*$`, 'i').exec(m0))) m = [m0, 'add', vm[1], undefined, vm[2]];
  if (!m) return null;
  if (!last || !last.args || !last.args.name) return { ask: `Another what? Tell me the item, e.g. "add another gallon of water".` };
  const verb = /used|drank|remove|take/i.test(m[1]) ? 'used' : 'add';
  const qty = m[2] !== undefined ? num(m[2]) : m[3] !== undefined ? num(m[3]) : /same/i.test(m0) ? (Number(last.args.qty) || 1) : 1;
  const unit = m[4] ? unitOf(m[4]) : (last.args.unit || '');
  if (verb === 'used') return { tool: 'inventory.use', args: { name: last.args.name, qty, unit } };
  const a = { name: last.args.name, qty, unit, each: 0, each_unit: '', category: last.args.category };
  if (VOL(unit)) { a.each = 1; a.each_unit = unit; }
  else if (unit === (last.args.unit || '') && last.args.each) { a.each = last.args.each; a.each_unit = last.args.each_unit; }
  return { tool: 'inventory.add', args: a };
}

// Does this look like a request to change something (rather than a question)?
export const COMMANDISH = /^(?:hey\s+|please\s+|can you\s+|could you\s+|would you\s+|go ahead and\s+)?(add|put|remove|delete|drop|erase|undo|update|change|set|move|log|note|record|mark|tick|check off|untick|star|favou?rite|bookmark|save|create|make|write|remember|switch|rename|download|fetch|install|extract|sync|pull|export|copy|back ?up|reset|erase|wipe|cancel|stop|abort|turn|refresh|reload|use|remind|task|todo|chore|done|finished|completed|merge|combine|mirror|backup|we (?:used|drank|ate|have|got|bought)|i (?:used|drank|ate|have|got|bought)|used|drank|ate|increase|decrease|lower|raise|top up|restock|stock)\b/i;
export const STATEMENT = /^(?:\w+(?:'s)?)\s+(?:blood type|weight|doctor|date of birth|birthday|dob)\s+is\b|^\w+\s+(?:is allergic to|takes|is taking|is on|weighs|was born|has been diagnosed)\b/i;
export const YES = /^(?:yes|yep|yeah|yup|y|ok|okay|sure|do it|go ahead|confirm|confirmed|please do|affirmative)\b[.!]*$/i;
export const NO = /^(?:no|nope|nah|cancel|never ?mind|don'?t|stop|abort|forget it)\b[.!]*$/i;

// Prompt for the model when the phrase parser draws a blank.
export function toolPrompt() {
  return `You convert one household request into exactly one JSON tool call for an offline home-management system. Reply with JSON only, no prose.
Tools (name → arguments; "?" marks optional):
${Object.entries(TOOLS).map(([n, t]) => `- ${n}: ${t.desc} args ${JSON.stringify(t.args)}`).join('\n')}
Rules: copy names, numbers and units exactly from the request; never invent values; if the request is a question or does not match any tool, reply {"tool":"none"}; if a required value is missing reply {"tool":"<name>","missing":"<what to ask for>"}.
Format: {"tool":"<name>","args":{...}}`;
}
export function validate(call) {
  if (!call || typeof call !== 'object' || typeof call.tool !== 'string') return null;
  if (call.tool === 'none') return { none: true };
  const t = TOOLS[call.tool]; if (!t) return null;
  if (call.missing) return { tool: call.tool, missing: String(call.missing).slice(0, 200) };
  const args = call.args && typeof call.args === 'object' ? call.args : {};
  for (const [k, spec] of Object.entries(t.args)) if (!spec.includes('?') && (args[k] === undefined || args[k] === null || args[k] === '')) return { tool: call.tool, missing: k };
  return { tool: call.tool, args };
}

// Plan then run. Returns { text, url } or { confirm: { summary, token } } or throws with a question for the user.
const pending = new Map();
// Plain-English summary of a call, for confirmations.
export function describe(call) {
  const a = call.args || {};
  if (call.tool === 'inventory.addMany') return `add ${(a.items || []).map(i => `${i.qty} ${i.unit || ''} ${i.name}`.replace(/\s+/g, ' ')).join(', ')}`;
  if (call.tool === 'inventory.add') return `add ${a.qty} ${a.unit || ''} ${a.name}${a.each ? ` (${a.each} ${a.each_unit} each)` : ''}`.replace(/\s+/g, ' ');
  if (call.tool === 'inventory.use') return `record ${a.qty} ${a.unit || ''} of ${a.name} as used`.replace(/\s+/g, ' ');
  if (call.tool === 'inventory.set') return `set ${a.name} to ${a.qty}`;
  if (call.tool === 'log.add') return `log "${a.entry}"`;
  if (call.tool === 'notes.add') return `save a note "${a.title}"`;
  if (call.tool === 'contacts.add') return `add contact ${a.name}${a.phone ? ' ' + a.phone : ''}`;
  if (call.tool === 'people.update') return `${a.mode === 'set' ? 'set' : 'add to'} ${a.name}'s ${a.field}: "${a.value}"`;
  return `${call.tool.replace('.', ' ')} ${Object.entries(a).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${v}`).join(', ')}`;
}
export async function prepare(call) {
  const t = TOOLS[call.tool]; if (!t) throw new Error('Unknown action.');
  const planned = t.plan ? await t.plan(call.args) : { summary: '', args: call.args, confirm: t.confirm };
  if (call.confirmFirst && !planned.summary) planned.summary = describe(call);
  const needsConfirm = (planned.confirm ?? t.confirm) || call.confirmFirst;
  if (needsConfirm) { const token = Math.random().toString(36).slice(2, 10); pending.set(token, { tool: call.tool, args: planned.args, at: Date.now(), word: planned.word || null }); for (const [k, v] of pending) if (Date.now() - v.at > 15 * 60e3) pending.delete(k); return { confirm: { token, summary: planned.summary || `${call.tool} ${JSON.stringify(planned.args)}`, word: planned.word || null } }; }
  return await t.run(planned.args);
}
export function pendingWord(token) { return pending.get(token)?.word || null; }
export function askClarify(err) { const token = Math.random().toString(36).slice(2, 10); pending.set(token, { clarify: err.clarify, at: Date.now() }); return { token, question: err.message }; }
export function isClarify(token) { return !!pending.get(token)?.clarify; }
// "2 jugs, 5 gallons each" / "10 gallons" / "24 bottles 16.9 oz" as the answer to "how much?"
export function answerClarify(token, msg) {
  const p = pending.get(token); if (!p || !p.clarify) return null;
  const base = p.clarify.args; const m = msg.trim().replace(/^(?:about|around|roughly|just|only|we have|there are|there's|its|it's|they are|they're|each is|each one is)\s+/i, '');
  if (base.sizeAsked) { const sz = new RegExp(String.raw`^(\d+(?:\.\d+)?)\s*-?\s*(${UNIT_RE})\b`, 'i').exec(m); if (sz && VOL(unitOf(sz[2]))) { pending.delete(token); return { tool: 'inventory.add', args: { ...base, each: Number(sz[1]), each_unit: unitOf(sz[2]) } }; } return null; }
  if (base.needName) { const it = parseItem(m); if (!it || it.shaky || GENERIC_ITEM.test(it.name)) return null; pending.delete(token); if (it.qtyGiven === false) { const err = new Error(`How much ${it.name.toLowerCase()}?`); err.clarify = { tool: 'inventory.add', args: { ...it, needName: undefined, qtyGiven: undefined } }; throw err; } return { tool: 'inventory.add', args: { ...it, qtyGiven: true } }; }
  const it = parseItem(m, base.name);
  if (!it || it.qtyGiven === false || it.shaky) return null;
  pending.delete(token);
  return { tool: 'inventory.add', args: { ...base, qty: it.qty, unit: it.unit || base.unit, each: it.each, each_unit: it.each_unit, name: it.name.toLowerCase() === base.name.toLowerCase() || /^(it|them|those)$/i.test(it.name) ? base.name : it.name, qtyGiven: true } };
}
export async function confirm(token, reply = '') { const p = pending.get(token); if (!p) throw new Error('That action has expired; ask again.'); if (p.word && reply.trim() !== p.word) throw new Error(`To go ahead you must type exactly ${p.word}. Nothing was changed.`); pending.delete(token); return await TOOLS[p.tool].run(p.args); }
export function cancel(token) { pending.delete(token); }
