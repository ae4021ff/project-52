// The pantry taxonomy: canonical ingredient keys a survival kitchen is likely
// to have. Recipes declare what they `need` and what's `optional` in these
// keys, so "what can I make with what I've ticked" is a set operation.

export const PANTRY = {
  'Grains & starch': [
    ['rice', 'Rice', ['white rice', 'brown rice', 'basmati', 'jasmine']],
    ['pasta', 'Pasta / noodles', ['spaghetti', 'macaroni', 'noodles', 'penne']],
    ['oats', 'Oats', ['rolled oats', 'oatmeal', 'porridge']],
    ['flour', 'Flour', ['all purpose', 'plain flour', 'bread flour', 'wheat flour']],
    ['cornmeal', 'Cornmeal / polenta', ['polenta', 'grits', 'masa']],
    ['instant-potatoes', 'Instant potato flakes', ['potato flakes', 'mashed potato mix']],
    ['crackers', 'Crackers', ['saltines', 'biscuits', 'rice cakes']],
    ['bread', 'Bread / tortillas', ['tortillas', 'pita', 'flatbread', 'wraps']],
    ['ramen', 'Instant noodles', ['ramen', 'cup noodles']],
    ['barley', 'Barley / bulgur / couscous', ['bulgur', 'couscous', 'quinoa']],
    ['popcorn', 'Popcorn kernels', []],
  ],
  'Beans & protein': [
    ['dried-beans', 'Dried beans', ['kidney beans', 'black beans', 'pinto', 'navy beans', 'chickpeas dried']],
    ['lentils', 'Lentils / split peas', ['red lentils', 'split peas', 'dal']],
    ['canned-beans', 'Canned beans', ['baked beans', 'chickpeas', 'black beans can', 'kidney beans can', 'refried']],
    ['canned-fish', 'Canned fish', ['tuna', 'salmon', 'sardines', 'mackerel']],
    ['canned-meat', 'Canned meat', ['chicken', 'spam', 'corned beef', 'ham', 'luncheon meat']],
    ['peanut-butter', 'Peanut butter', ['nut butter', 'almond butter']],
    ['nuts', 'Nuts & seeds', ['peanuts', 'almonds', 'sunflower seeds', 'walnuts', 'trail mix']],
    ['jerky', 'Jerky / dried meat', ['biltong', 'pepperoni', 'salami']],
    ['eggs', 'Eggs', ['powdered eggs']],
    ['tvp', 'Textured vegetable protein / soy', ['tvp', 'tofu', 'soy chunks']],
    ['fresh-meat', 'Fresh meat / fish / bones', ['meat', 'beef', 'pork', 'chicken fresh', 'fish', 'venison', 'bones']],
  ],
  'Dairy & fat': [
    ['powdered-milk', 'Milk (powdered, canned, UHT)', ['powdered milk', 'milk powder', 'dry milk', 'evaporated milk', 'condensed milk', 'uht milk', 'long life milk', 'milk']],
    ['oil', 'Cooking oil', ['vegetable oil', 'olive oil', 'lard', 'shortening']],
    ['butter', 'Butter / ghee', ['ghee', 'margarine']],
    ['cheese', 'Cheese', ['parmesan', 'hard cheese', 'processed cheese']],
  ],
  'Vegetables & fruit': [
    ['canned-tomatoes', 'Canned tomatoes / sauce', ['tomato paste', 'passata', 'pasta sauce', 'ketchup']],
    ['canned-veg', 'Canned vegetables', ['corn', 'peas', 'green beans', 'carrots can', 'mixed veg']],
    ['canned-fruit', 'Canned fruit', ['peaches', 'pineapple', 'fruit cocktail', 'applesauce']],
    ['dried-fruit', 'Dried fruit', ['raisins', 'dates', 'apricots', 'prunes', 'cranberries']],
    ['onion', 'Onions', ['shallots', 'dried onion', 'onion powder']],
    ['garlic', 'Garlic', ['garlic powder']],
    ['potatoes', 'Potatoes', ['sweet potatoes']],
    ['carrots', 'Carrots / root veg', ['turnips', 'parsnips', 'beets']],
    ['cabbage', 'Cabbage / hardy greens', ['kale', 'collards', 'sauerkraut']],
    ['apples', 'Apples / hardy fruit', ['pears', 'oranges', 'citrus']],
    ['dried-veg', 'Dried vegetables / mushrooms', ['dehydrated vegetables', 'dried mushrooms', 'sun dried tomatoes']],
  ],
  'Flavour & basics': [
    ['salt', 'Salt', []],
    ['sugar', 'Sugar', ['brown sugar']],
    ['honey', 'Honey / syrup', ['maple syrup', 'golden syrup', 'molasses']],
    ['spices', 'Spices', ['pepper', 'chili powder', 'cumin', 'paprika', 'curry powder', 'cinnamon', 'herbs']],
    ['bouillon', 'Bouillon / stock cubes', ['stock', 'broth', 'soup base']],
    ['vinegar', 'Vinegar', ['white vinegar', 'cider vinegar']],
    ['soy-sauce', 'Soy sauce / hot sauce', ['hot sauce', 'fish sauce', 'worcestershire']],
    ['baking-soda', 'Baking soda / powder', ['baking powder', 'bicarbonate']],
    ['yeast', 'Yeast', ['instant yeast', 'sourdough starter']],
    ['cocoa', 'Cocoa / chocolate', ['chocolate', 'chocolate chips', 'cocoa powder']],
    ['coffee', 'Coffee / tea', ['tea bags', 'instant coffee']],
    ['canned-soup', 'Canned soup', ['cream of mushroom', 'chicken noodle', 'tomato soup']],
  ],
};

export const KEYS = Object.values(PANTRY).flat().map(([k]) => k);
export const LABEL = Object.fromEntries(Object.values(PANTRY).flat().map(([k, l]) => [k, l]));
const ALIASES = Object.values(PANTRY).flat().map(([k, l, a]) => [k, [l.toLowerCase(), ...l.toLowerCase().split(/\s*\/\s*|\s*&\s*/), ...a].map(s => s.toLowerCase())]);

// Map a free-text inventory item ("Bottled water", "Basmati rice 5kg") to pantry keys.
// Whole-word matching, longest alias wins ("peanut butter" beats "butter" and "peanut").
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function keysForText(text) {
  const t = String(text).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const hits = [];
  for (const [k, names] of ALIASES) for (const n of names) {
    if (n.length < 3) continue;
    const re = new RegExp(`(^|\\s)${esc(n.replace(/s$/, ''))}(s|es)?(\\s|$)`);
    if (re.test(t)) hits.push([k, n]);
  }
  const out = new Set();
  const base = n => n.replace(/s$/, '');
  for (const [k, n] of hits) if (!hits.some(([k2, n2]) => n2 !== n && base(n2).includes(base(n)))) out.add(k);
  return [...out];
}

export const FUEL = { none: 'No cooking', low: 'Boil once', medium: 'Simmer 20–40 min', high: 'Long cook / bake' };

import { readFile } from 'node:fs/promises';
import { recipes, settings } from './db.js';

// Load content/recipes/starter.json into the recipes table (skips titles already present).
export async function loadStarterRecipes() {
  const file = new URL('../content/recipes/starter.json', import.meta.url);
  const list = JSON.parse(await readFile(file, 'utf8'));
  const have = recipes.titles(); let n = 0;
  for (const r of list) if (!have.has(r.title)) { recipes.add({ ...r, source: 'starter' }); n++; }
  return n;
}

export const pantry = {
  get: () => { try { return new Set(JSON.parse(settings.get('pantry') || '[]')); } catch { return new Set(); } },
  set: keys => settings.set('pantry', JSON.stringify([...new Set(keys)].filter(k => KEYS.includes(k)))),
};

// What can be made from a set of pantry keys. Staples that are nearly always
// around (water, salt) aren't blockers unless truly unticked.
export function match(have) {
  const all = recipes.all();
  const canMake = [], oneAway = [], twoAway = [];
  for (const r of all) {
    const missing = r.needs.filter(k => !have.has(k));
    const bonus = r.optional.filter(k => have.has(k)).length;
    const item = { ...r, missing, bonus, missingLabels: missing.map(k => LABEL[k] || k) };
    if (!r.needs.length) continue;
    if (!missing.length) canMake.push(item);
    else if (missing.length === 1) oneAway.push(item);
    else if (missing.length === 2) twoAway.push(item);
  }
  const fuelOrder = { none: 0, low: 1, medium: 2, high: 3, '': 2 };
  canMake.sort((a, b) => fuelOrder[a.fuel] - fuelOrder[b.fuel] || b.bonus - a.bonus || a.title.localeCompare(b.title));
  oneAway.sort((a, b) => a.missingLabels[0].localeCompare(b.missingLabels[0]) || a.title.localeCompare(b.title));
  // What single additional item would unlock the most recipes?
  const unlock = {};
  for (const r of oneAway) unlock[r.missing[0]] = (unlock[r.missing[0]] || 0) + 1;
  const suggestions = Object.entries(unlock).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => ({ key: k, label: LABEL[k] || k, n }));
  return { canMake, oneAway, twoAway, total: all.length, suggestions };
}
