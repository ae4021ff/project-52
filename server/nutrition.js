// Calorie estimates for stored food, nutrition-tracker style: kcal per 100 g for the food, and typical package
// weights (grams) per container word, so "2 large bags of rice" or "20 cans of soup" become a number of calories.
// Figures are USDA-typical and US packaging; they are for a countdown, not a diet plan.
const F = (match, kcal100, pack, opts = {}) => ({ match, kcal100, pack, ...opts });
// pack: grams per container; 'each' = one piece/serving with no container word; 'default' = typical purchase unit when none given
export const FOODS = [
  // staples
  F(/\b(white |brown |long.?grain |jasmine |basmati )?rice\b/, 365, { bag: 2270, sack: 9070, box: 900, can: 425, cup: 185, default: 2270 }),
  F(/\b(dry |dried )?(beans?|lentils?|chickpeas|split peas|black.?eyed peas|pinto|kidney beans)\b/, 340, { bag: 907, sack: 9070, can: 425, jar: 700, cup: 190, default: 907 }, { canned: 120 }),
  F(/\b(all.?purpose |bread |whole.?wheat )?flour\b|cornmeal|masa/, 364, { bag: 2270, sack: 11340, default: 2270 }),
  F(/\bpasta\b|spaghetti|macaroni|penne|noodles?/, 370, { box: 454, bag: 454, pack: 454, default: 454 }),
  F(/\b(rolled |quick |instant |steel.?cut )?oats?\b|oatmeal|porridge/, 380, { container: 1190, can: 1190, box: 1190, bag: 1190, pack: 40, default: 1190 }),
  F(/\bsugar\b/, 387, { bag: 1814, box: 454, default: 1814 }), F(/\bhoney\b/, 304, { jar: 454, bottle: 454, bear: 340, default: 454 }), F(/maple syrup|\bsyrup\b|molasses/, 260, { bottle: 354, jar: 354, default: 354 }),
  F(/\bsalt\b|baking (soda|powder)|\byeast\b|\bvinegar\b|spices?|bouillon|seasoning/, 0, { default: 1 }),
  F(/peanut butter|almond butter|nut butter/, 588, { jar: 454, container: 454, tub: 454, default: 454 }),
  F(/\b(vegetable |olive |canola |coconut |cooking |corn |sunflower )?oil\b/, 884, { bottle: 887, jug: 2840, can: 887, gal: 3480, L: 920, qt: 870, cup: 218, default: 887 }),
  F(/\blard\b|shortening|\bghee\b|\bbutter\b|margarine/, 850, { tub: 454, can: 1360, stick: 113, block: 454, default: 454 }),
  // canned and packaged protein
  F(/\btuna\b|sardines?|salmon|mackerel|anchov/, 130, { can: 142, pouch: 74, pack: 74, default: 142 }),
  F(/\bspam\b|corned beef|canned (meat|chicken|ham|turkey|beef)|\bvienna|potted meat/, 270, { can: 340, default: 340 }),
  F(/\bchicken\b|\bturkey\b|\bbeef\b|\bpork\b|\bham\b|\bsausage|hot ?dogs?|bacon/, 250, { lb: 454, pack: 454, can: 340, default: 454 }),
  F(/jerky|dried meat|pemmican|biltong/, 410, { bag: 85, pack: 85, default: 85 }),
  F(/\beggs?\b/, 155, { each: 50, dozen: 600, carton: 600, default: 600 }), F(/powdered eggs|egg powder/, 590, { can: 454, bag: 454, default: 454 }),
  F(/\bcheese\b/, 400, { block: 454, pack: 227, bag: 227, can: 425, default: 454 }), F(/powdered milk|dry milk|milk powder/, 496, { can: 1800, bag: 1800, box: 1800, default: 1800 }),
  F(/\bmilk\b/, 61, { gal: 3785, L: 1030, qt: 946, carton: 946, can: 354, default: 946 }, { liquid: true }),
  // ready meals
  F(/\bsoup\b|chowder|\bbroth\b/, 70, { can: 305, box: 946, pouch: 300, default: 305 }),
  F(/\bchili\b|\bstew\b|ravioli|spaghettios|canned (meal|pasta)|beefaroni|hash/, 110, { can: 425, default: 425 }),
  F(/\bmres?\b|emergency meals?|freeze.?dried|mountain house|dehydrated meals?|survival (food|ration)/, 400, { each: 300, pouch: 300, pack: 300, bucket: 4500, can: 600, case: 3600, default: 300 }),
  F(/ramen|instant noodles|cup noodles/, 440, { pack: 85, each: 85, case: 2040, default: 85 }),
  F(/instant (potatoes|mashed)|potato flakes/, 350, { box: 454, pouch: 113, default: 454 }), F(/mac(aroni)? (and|&|n) cheese|kraft dinner/, 370, { box: 206, cup: 58, default: 206 }),
  // produce and vegetables
  F(/canned (vegetables?|corn|peas|green beans|carrots|tomatoes|beets|spinach)|\btomato(es)? sauce|diced tomatoes/, 30, { can: 425, default: 425 }),
  F(/\bvegetables?\b|\bcorn\b|\bpeas\b|green beans|\bcarrots?\b|\bcabbage\b|\bsquash\b|\bonions?\b|\bgarlic\b/, 35, { can: 425, bag: 907, lb: 454, each: 150, default: 907 }),
  F(/\bpotato(es)?\b|sweet potato|\byams?\b/, 77, { bag: 2270, sack: 4540, lb: 454, each: 170, default: 2270 }),
  F(/canned (fruit|peaches|pears|pineapple|mandarin)|applesauce|fruit cocktail/, 65, { can: 425, cup: 113, jar: 680, default: 425 }),
  F(/\bapples?\b|\boranges?\b|\bbananas?\b|\bpears?\b|peaches|\bfruit\b/, 55, { each: 150, bag: 1360, lb: 454, default: 1360 }),
  F(/raisins|dried (fruit|apricots|cranberries|mango)|\bdates\b|\bprunes\b/, 300, { bag: 340, box: 425, pack: 43, default: 340 }),
  // snacks and bread
  F(/\bcrackers?\b|saltines|hardtack|pilot bread|\britz\b/, 430, { box: 368, sleeve: 113, pack: 368, default: 368 }),
  F(/\bcereal\b|granola\b|cheerios|corn ?flakes/, 380, { box: 400, bag: 800, default: 400 }),
  F(/pop.?tarts?|toaster pastr/, 400, { box: 400, pack: 100, each: 50, default: 400 }),
  F(/\bchips\b|crisps|pretzels|doritos|cheetos|popcorn|tortilla chips/, 530, { bag: 227, pack: 28, box: 454, default: 227 }),
  F(/\bcookies?\b|biscuits?|oreos?|graham/, 470, { box: 340, pack: 340, bag: 340, each: 15, default: 340 }),
  F(/\bchocolate\b|candy( bar)?s?|m&ms?|snickers|hershey/, 530, { bar: 45, each: 45, bag: 300, box: 300, default: 300 }),
  F(/energy bars?|granola bars?|protein bars?|cliff? bars?|nutrition bars?/, 420, { bar: 45, each: 45, box: 270, pack: 270, default: 270 }),
  F(/\bnuts?\b|almonds|peanuts|cashews|walnuts|pecans|trail mix|sunflower seeds|pumpkin seeds|\bseeds\b/, 600, { bag: 454, can: 454, jar: 454, container: 454, default: 454 }),
  F(/\bbread\b|\bbuns?\b|\brolls?\b|bagels?|tortillas?|pita|naan/, 265, { loaf: 567, pack: 567, bag: 567, each: 50, default: 567 }),
  F(/\bjam\b|\bjelly\b|preserves|marmalade|nutella|hazelnut spread/, 280, { jar: 510, default: 510 }),
  F(/\bpancake mix|biscuit mix|bisquick|cake mix|brownie mix|cornbread mix|baking mix/, 400, { box: 454, bag: 907, default: 454 }),
  F(/protein powder|whey|meal replacement|ensure|boost|slim.?fast/, 400, { tub: 907, container: 907, bottle: 237, can: 237, default: 907 }),
  F(/\bcoffee\b|\btea\b|cocoa mix|hot chocolate|drink mix|kool.?aid|gatorade powder|electrolyte/, 0, { default: 1 }),
  F(/\bjuice\b|\bsoda\b|\bpop\b|cola|gatorade|sports drink/, 42, { bottle: 591, can: 355, gal: 3785, L: 1030, jug: 1890, default: 591 }, { liquid: true }),
  F(/baby formula|formula/, 500, { can: 350, container: 350, default: 350 }), F(/baby food|puree/, 60, { jar: 113, pouch: 113, default: 113 }),
  F(/dog food|cat food|pet food|kibble/, 350, { bag: 9070, can: 374, default: 9070 }),
];
const MASS_G = { g: 1, gram: 1, grams: 1, kg: 1000, kilo: 1000, kilos: 1000, kilogram: 1000, kilograms: 1000, oz: 28.35, ounce: 28.35, ounces: 28.35, lb: 453.6, lbs: 453.6, pound: 453.6, pounds: 453.6 };
const VOL_ML = { ml: 1, l: 1000, litre: 1000, liter: 1000, litres: 1000, liters: 1000, gal: 3785, gallon: 3785, gallons: 3785, qt: 946, quart: 946, quarts: 946, pt: 473, pint: 473, pints: 473, cup: 237, cups: 237, 'fl oz': 29.6 };
const SIZE = { large: 2, big: 2, jumbo: 2.5, giant: 3, huge: 3, 'family size': 2, 'family-size': 2, 'economy': 2.5, bulk: 3, small: 0.5, little: 0.5, mini: 0.3, snack: 0.25, single: 0.25, regular: 1, medium: 1, standard: 1 };
const singular = w => w.replace(/ies$/, 'y').replace(/(ch|sh|x|s)es$/, '$1').replace(/ves$/, 'f').replace(/s$/, '');

export function find(name) { const n = (name || '').toLowerCase(); return FOODS.find(f => f.match.test(n)) || null; }

// kcal in ONE unit of the item (a bag, a can, a pound…). { kcal, exact, unknown?, how }
export function kcalPerUnit(item) {
  if (Number(item.kcal) > 0) return { kcal: Number(item.kcal), exact: true, how: 'set by you' };
  const food = find(item.name);
  let unit = (item.unit || '').toLowerCase().trim(); let mul = 1;
  for (const [adj, m] of Object.entries(SIZE)) { const re = new RegExp(`\\b${adj}\\b\\s*`); if (re.test(unit)) { mul = m; unit = unit.replace(re, '').trim(); } }
  const um = /^(\d+(?:\.\d+)?)?\s*(.+)$/.exec(unit) || [null, null, unit]; const count = Number(um[1]) || 1; const uword = (um[2] || '').trim(); const su = singular(uword);
  // the unit itself is a weight or volume
  if (MASS_G[uword] || MASS_G[su]) { if (!food) return { kcal: 0, exact: false, unknown: true }; return { kcal: food.kcal100 * (MASS_G[uword] || MASS_G[su]) * count / 100, exact: false, how: `${food.kcal100} kcal/100 g` }; }
  if (VOL_ML[uword] || VOL_ML[su]) { if (!food) return { kcal: 0, exact: false, unknown: true }; const g = (VOL_ML[uword] || VOL_ML[su]) * count * (food.liquid ? 1.03 : /oil/.test(item.name) ? 0.92 : 0.85); return { kcal: food.kcal100 * g / 100, exact: false, how: `${food.kcal100} kcal/100 g` }; }
  // container size given on the item (e.g. 16.9 fl oz each)
  if (item.each > 0 && item.each_unit) { const eu = item.each_unit.toLowerCase(); if (!food) return { kcal: 0, exact: false, unknown: true }; const g = MASS_G[eu] ? item.each * MASS_G[eu] : VOL_ML[eu] ? item.each * VOL_ML[eu] * (food.liquid ? 1.03 : 0.9) : 0; if (g) return { kcal: food.kcal100 * g / 100, exact: false, how: `${food.kcal100} kcal/100 g` }; }
  if (!food) return { kcal: 0, exact: false, unknown: true };
  if (food.kcal100 === 0) return { kcal: 0, exact: true, how: 'no calories' };
  const g = food.pack[su] || food.pack[uword] || (uword === '' || /^(each|unit|item|pc|piece|serving)$/.test(su) ? (food.pack.each || food.pack.default) : null);
  if (!g) return { kcal: 0, exact: false, unknown: true };
  return { kcal: food.kcal100 * g * mul / 100, exact: false, how: `${food.kcal100} kcal/100 g × ~${Math.round(g * mul)} g per ${mul !== 1 ? uword || 'unit' : uword || 'unit'}` };
}

// For foods the table does not know: ask the local model once and remember the answer on the item.
export async function estimateWithModel(llm, item) {
  const unitWord = singular((item.unit || '').toLowerCase().replace(/^\d+(?:\.\d+)?\s*/, '').replace(/^(large|small|big|medium|jumbo|giant|huge|little|mini|family.?size|economy|bulk|regular|standard|snack)\s+/, ''));
  const prompt = `Nutrition facts lookup for stored food. Reply with JSON only: {"kcal_per_100g": <number>, "grams_per_${unitWord || 'unit'}": <number>, "food": true|false}.
Item: "${item.name}", counted in ${unitWord || 'units'}. kcal_per_100g is for the food as sold (dry weight for grains, pasta, beans). grams_per_${unitWord || 'unit'} is the weight of one typical retail ${unitWord || 'unit'} of it.
Examples: {"kcal_per_100g": 365, "grams_per_bag": 2270, "food": true} for a bag of rice; {"kcal_per_100g": 70, "grams_per_can": 305, "food": true} for a can of soup. If it is not food or drink, {"food": false}.`;
  const raw = await llm.complete([{ role: 'system', content: 'You are a nutrition database. JSON only.' }, { role: 'user', content: prompt }], { json: true, signal: AbortSignal.timeout(45000) });
  const j = JSON.parse(raw); if (!j || j.food === false) return null;
  const k = Number(j.kcal_per_100g); const gKey = Object.keys(j).find(x => x.startsWith('grams_per')); const g = Number(gKey ? j[gKey] : j.typical_package_grams);
  if (!Number.isFinite(k) || k < 0 || k > 950) return null;
  // typical retail weights by container, used when the model's figure is missing or implausible
  const TYPICAL = { bag: 907, sack: 9070, box: 400, can: 400, jar: 454, container: 907, tub: 907, pack: 200, packet: 100, pouch: 150, bottle: 500, jug: 1890, bucket: 4500, case: 5000, loaf: 567, bar: 45, each: 150, unit: 300, '': 300 };
  const typical = TYPICAL[unitWord] ?? 300;
  let mul = 1; const sz = /^(large|big|jumbo|giant|huge|family.?size|economy|bulk)\b/.exec((item.unit || '').toLowerCase()); if (sz) mul = 2; else if (/^(small|little|mini|snack)\b/.test((item.unit || '').toLowerCase())) mul = 0.5;
  const grams = MASS_G[unitWord] ? MASS_G[unitWord] : (Number.isFinite(g) && g >= typical / 4 && g <= typical * 6 ? g : typical) * mul;
  return Math.round(k * grams / 100);
}
