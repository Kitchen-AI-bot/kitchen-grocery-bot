// waste.mjs - the basket waste check. Runs inside tesco.mjs after everything is priced and before
// anything goes in the basket: takes out what would be wasted and says why and how much it saved.
//   1. snacks & drinks already in the basket another way (same product as a dinner, staple or essential)
//   2. the same snack or drink product picked twice
//   3. one pack that covers two dinners (two dinners' search words landing on the same product)
//   3b. the same fresh food bought twice on different packs (dinners and breakfast & lunch, or two dinners):
//       baby potatoes, tomatoes, cucumber, green beans... become one line with enough for all of them
//   3c. breakfast & lunch fruit or milk that the weekly staples already bring
//   4. snacks & drinks already in the cupboard
//   5. long-lasting things bought in the last few weeks (squash, sauces, stock, spices, flour...)
//   6. too many drinks in one week (Settings: drinks a week)
// Things tapped in by hand (essentials, carried-over items) are never taken out.
import { readJSON, DATA, inCupboard, r2 } from "./lib.mjs";

const DRINK = /\b(squash|cordial|juice|smoothies?|lemonade|cola|coke|pepsi|fanta|sprite|tango|irn bru|ribena|fruit shoots?|j2o|still water|sparkling water|flavoured water|fizzy|pop)\b/i;
const NOT_DRINK = /yog|jelly|lolly|lollies|ice ?cream|lime juice|lemon juice|gravy/i;   // lemon juice is for cooking
export const isDrink = l => { const t = `${l.term || ""} ${l.title || ""}`; return DRINK.test(t) && !NOT_DRINK.test(t); };

// one pack covers several dinners (same list tesco.mjs uses when merging the same search words)
const SHARE = /onion|carrot|potato|pepper|garlic|stock|sauce|seasoning|powder|oil|herb|spice|peas|rice|pasta|spaghetti|fusilli|penne|flour|gravy/i;

// things that last for weeks once bought: [pattern, weeks one buy lasts, fixed key]
const LONG = [
  [/\bsquash\b|\bcordial\b/i, 2, "squash"],
  [/soy sauce|worcestershire|ketchup|mayonnaise|\bmayo\b|mustard|vinegar|olive oil|vegetable oil|sunflower oil|rapeseed oil|cooking oil|honey|sweet chilli sauce|hot sauce|sriracha|tabasco|brown sauce|bbq sauce|barbecue sauce|fish sauce|oyster sauce|hoisin/i, 6],
  [/stock cubes?|stock pots?|gravy granules|bouillon|\boxo\b/i, 4],
  [/mixed herbs|dried herbs|oregano|paprika|cumin|chilli powder|chilli flakes|curry powder|garam masala|turmeric|cinnamon|black pepper|ground ginger|garlic granules|onion granules|cajun|italian seasoning|\bsalt\b/i, 8],
  [/plain flour|self raising flour|cornflour|caster sugar|granulated sugar|brown sugar|baking powder|bicarbonate/i, 8],
  [/tomato pur[eé]e/i, 3],
];
export function longLife(text) {
  for (const [re, weeks, key] of LONG) { const m = re.exec(text || ""); if (m) return { key: key || m[0].toLowerCase().replace(/\s+/g, " ").trim(), weeks }; }
  return null;
}

// ---------- the same kind of fresh food (3b, 3c) ----------
// [key, what it's called, pattern, not when]. The search words AND the product found must both be this kind,
// so a wrong match (searched "butter", got buttery baby potatoes) is never merged away.
const NOT_FRESH = /\b(tinned|tins?|canned|cans?|passata|pur[eé]e|paste|sauces?|soups?|ketchup|chutney|relish|pickled?|pickles|crisps|juice|smoothies?|frozen|dried|powder|granules|jars?|pesto|salsa|hou?m?mous|hummus|dips?|ready meal|pies?|cakes?|muffins?|gratin|stock|gravy|oil|vinegar|dressing|coleslaw|in water|in brine|flavour|flavoured)\b/i;
const SMALL_POT = /\b(baby|new|salad|mini|charlotte|jersey)\b/i;
const POT_NOT = /sweet|potato salad|butter|herb|garlic|season|glazed|roast potatoes|mash|wedge|chips|fries|hash|croquette|waffle|rosti|skins|aunt bessie|crispy|dauphinoise|filled|topped/i;
export const KINDS = [
  ["baby-potatoes", "baby potatoes", t => /\bpotato(es)?\b/i.test(t) && SMALL_POT.test(t), POT_NOT],
  ["potatoes", "potatoes", t => /\bpotato(es)?\b/i.test(t) && !SMALL_POT.test(t), POT_NOT],
  ["sweet-potatoes", "sweet potatoes", /\bsweet potato(es)?\b/i, /fries|wedges|chips|mash/i],
  ["tomatoes", "tomatoes", /\btomato(es)?\b/i, /sun ?-?dried|sundried|tomatoes in|chopped|stuffed|roasted|mozzarella|kit\b/i],
  ["cucumber", "cucumber", /\bcucumbers?\b/i, /gherkin|tzatziki|raita/i],
  ["green-beans", "green beans", /\b(green|fine|runner|french) beans\b/i, /baked/i],
  ["salad", "salad leaves", /\blettuce\b|\bsalad leaves\b|\bmixed lea(f|ves)\b|\bbaby ?leaf\b|\bleafy\b|\bsalad bag\b|\brocket\b|\bwatercress\b|\biceberg\b|\bromaine\b|\bgem\b|\bcrispy salad\b|\bcrunchy salad\b|\bherb salad\b/i, /pasta salad|potato salad|rice salad|bean salad|salad cream|caesar|kit\b|with dressing|wraps?\b|sandwich|seeds/i],
  ["spinach", "spinach", /\bspinach\b/i, /ricotta|cannelloni|pasta|wrap|curry|saag/i],
  ["peppers", "peppers", /\bpeppers?\b/i, /corn|black|white|ground|cracked|jalape|chill|piquant|peppadew|stuffed|roasted|cayenne|pepperoni|salt|grinder|mill|steak/i],
  ["red-onions", "red onions", /\bred onions?\b/i, /marmalade|crispy|fried/i],
  ["spring-onions", "spring onions", /\b(spring|salad) onions?\b/i, null],
  ["onions", "onions", /\bonions?\b/i, /\bred onion|spring onion|salad onion|shallot|rings|fried|crispy|french onion|bhaji|marmalade|silverskin|sage|chopped/i],
  ["carrots", "carrots", /\bcarrots?\b/i, /swede|mixed|peas|crudit/i],
  ["mushrooms", "mushrooms", /\bmushrooms?\b/i, /stroganoff|risotto|stuffed|p[aâ]t[eé]|garlic mushrooms|creamy|breaded/i],
  ["broccoli", "broccoli", /\bbroccoli\b|\btenderstem\b/i, /cheese|bake|cauliflower/i],
  ["cauliflower", "cauliflower", /\bcauliflower\b/i, /cheese|rice|bake|broccoli|steak|bites/i],
  ["courgettes", "courgettes", /\bcourgettes?\b/i, /spiral|spaghetti|noodle|courgetti|ribbons/i],
  ["celery", "celery", /\bcelery\b/i, /salt|seed/i],
  ["leeks", "leeks", /\bleeks?\b/i, /cheese|potato/i],
  ["avocados", "avocados", /\bavocados?\b/i, /guacamole/i],
  ["lemons", "lemons", /\blemons?\b/i, /curd|drizzle|lemonade|tea|pepper|squash|sole|meringue|mousse|tart/i],
  ["limes", "limes", /\blimes?\b/i, /cordial|leaves|key lime|chilli|tortilla/i],
  ["garlic", "garlic", /\bgarlic\b/i, /bread|butter|salt|mayo|baguette|mushroom|chicken|kiev|infused|ginger|herb|potato|chopped|crushed|minced/i],
  ["ginger", "ginger", /\bginger\b/i, /ground|biscuit|nut|beer|ale|syrup|stem ginger|crystallised|shot|tea|garlic|snap/i],
  ["coriander", "coriander", /\bcoriander\b/i, /ground|seeds?|cumin/i],
  ["parsley", "parsley", /\bparsley\b/i, /butter/i],
  ["basil", "basil", /\bbasil\b/i, /tomato|mozzarella/i],
  ["mint", "mint", /\bmint\b/i, /choc|humbug|imperial|polo|tea|aero|after eight|peas|yogh?urt|lamb/i],
  ["cabbage", "cabbage", /\bcabbage\b/i, /braised/i],
  ["kale", "kale", /\bkale\b/i, null],
];
// only for 3c (breakfast & lunch against the staples): fruit and milk get eaten up, so dinners keep their own
export const STAPLE_KINDS = [
  ["bananas", "bananas", /\bbananas?\b/i, /chips|bread|cake|milkshake|yogh?urt|foam|split|muffin/i],
  ["apples", "apples", /\bapples?\b/i, /sauce|crumble|turnover|strudel|cider|crisps|toffee|cinnamon|& apple|and apple|apple &|apple and|bramley|cooking/i],
  ["blueberries", "blueberries", /\bblueberr(y|ies)\b/i, /yogh?urt|bar|jam|pancake/i],
  ["strawberries", "strawberries", /\bstrawberr(y|ies)\b/i, /jam|yogh?urt|jelly|milkshake|laces|mousse|dessert|cheesecake/i],
  ["raspberries", "raspberries", /\braspberr(y|ies)\b/i, /jam|yogh?urt|jelly|ripple|sorbet/i],
  ["grapes", "grapes", /\bgrapes?\b/i, null],
  ["easy-peelers", "easy peelers", /satsumas?|clementines?|mandarins?|easy peelers?|tangerines?/i, /segments|syrup/i],
  ["pears", "pears", /\bpears?\b/i, /halves|syrup/i],
  ["milk", "milk", /\bmilk\b/i, /chocolate|choc|coconut|oat|soya|soy|almond|condensed|evaporated|shake|buttons|bar|biscuit|tray|rice|lactose|goat|buttermilk|toffee|formula|baby|growing/i],
];
const kindIn = (text, list) => {
  const t = String(text || "");
  if (!t.trim() || NOT_FRESH.test(t)) return null;
  for (const [key, label, re, not] of list) if ((typeof re === "function" ? re(t) : re.test(t)) && !(not && not.test(t))) return { key, label };
  return null;
};
// a line's kind: its search words and the product found have to agree
export function kindOf(l, list = KINDS) {
  const a = kindIn(l.term, list), b = kindIn(l.title, list);
  return a && b && a.key === b.key ? a : null;
}
// pack size from the product name: 1Kg -> 1000 g, 4 x 330ml -> 1320 ml, 3 Pack -> 3 each, Each -> 1 each
export function packSize(title) {
  const t = String(title || "").toLowerCase();
  const norm = (n, u) => (/^k/.test(u) ? { unit: "g", n: n * 1000 } : u === "g" ? { unit: "g", n } : /^l/.test(u) ? { unit: "ml", n: n * 1000 } : { unit: "ml", n });
  let m = t.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ltr|litres?)\b/);
  if (m) return norm(Number(m[1]) * Number(m[2]), m[3]);
  m = t.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ltr|litres?)\b/);
  if (m) return norm(Number(m[1]), m[2]);
  m = t.match(/(\d+)\s*(?:pack|pk|x)\b/) || t.match(/\bx\s*(\d+)\b/);
  if (m && Number(m[1]) > 0) return { unit: "each", n: Number(m[1]) };
  return { unit: "each", n: 1 };
}
const PREMIUM = /finest|organic|taste the difference|extra special/i;
const dayWord = d => (/^spare/i.test(d) ? "spare" : d);
const andList = a => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1));

const weeksBetween = (a, b) => Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / (7 * 864e5));
// what was bought in earlier weeks: data/bought.json (written when the basket is filled), plus the
// snack history for weeks before that file existed
export function recentBuys(weekStart) {
  const out = [];
  if (!weekStart) return out;
  for (const w of (readJSON(DATA + "bought.json", { weeks: [] }) || {}).weeks || []) {
    if (!w.week_start || w.week_start >= weekStart) continue;
    for (const it of w.items || []) out.push({ week: w.week_start, ago: weeksBetween(weekStart, w.week_start), sku: String(it.sku), text: `${it.term || ""} ${it.title || ""}` });
  }
  const known = new Set(out.map(x => x.week));
  for (const w of (readJSON(DATA + "extras-history.json", { weeks: [] }) || {}).weeks || []) {
    const wk = /^\d{4}-\d{2}-\d{2}$/.test(w.weekKey || "") ? w.weekKey : null;
    if (!wk || wk >= weekStart || known.has(wk)) continue;
    for (const t of [...(w.items || []), ...(w.fixedItems || [])]) out.push({ week: wk, ago: weeksBetween(weekStart, wk), sku: null, text: t });
  }
  return out;
}

// lines: dinner + snack lines (changed in place), staples and essentials (never changed)
export function wasteCheck({ lines, staples, essentialLines, weekStart, cupItems, drinksMax, keep, cost }) {
  const removed = [], fromHome = [];
  const kept = new Set((keep || []).map(s => String(s).toLowerCase()));
  const isKept = l => kept.has(String(l.term || "").toLowerCase());
  const sku = l => String(l.sku);
  const where = l => (l.extra ? "snacks & drinks" : l.daymeal ? "breakfast & lunch" : "dinners");
  const drop = (l, why, how = "removed", saved = null) => {
    const i = lines.indexOf(l);
    if (i < 0) return;
    lines.splice(i, 1);
    removed.push({ term: l.term, title: l.title, sku: sku(l), qty: l.qty, why, saved: r2(saved ?? cost(l).total), group: where(l), how });
  };

  // 1. a snack or drink that's already coming as a dinner ingredient, a staple or an essential
  const elsewhere = new Map();
  for (const l of [...staples, ...essentialLines, ...lines.filter(x => !x.extra)]) elsewhere.set(sku(l), l);
  for (const l of lines.filter(x => x.extra && !isKept(x))) {
    const o = elsewhere.get(sku(l));
    if (o) drop(l, `already in the basket (${o.essential ? (o.carried ? "carried over" : "essentials") : o.staple ? "weekly staples" : "a dinner"})`);
  }
  // 2. two snack picks landing on the same product
  const seen = new Set();
  for (const l of lines.filter(x => x.extra)) { if (seen.has(sku(l)) && !isKept(l)) drop(l, "the same product twice"); else seen.add(sku(l)); }
  // 3. one pack covers two dinners: keep one line with the bigger quantity instead of adding them up
  const bySku = new Map();
  for (const l of lines.filter(x => !x.extra && !x.daymeal)) { if (!bySku.has(sku(l))) bySku.set(sku(l), []); bySku.get(sku(l)).push(l); }
  for (const group of bySku.values()) {
    if (group.length < 2 || !SHARE.test(group.map(g => `${g.term} ${g.title}`).join(" "))) continue;
    const [first, ...rest] = group;
    for (const l of rest) {
      if (isKept(l)) continue;
      const before = cost(first).total + cost(l).total;
      first.qty = Math.max(first.qty, l.qty);
      first.days = [...new Set([...(first.days || []), ...(l.days || [])])];
      first.byDay = { ...(l.byDay || {}), ...(first.byDay || {}) };
      if (l.kidsByDay || first.kidsByDay) first.kidsByDay = { ...(l.kidsByDay || {}), ...(first.kidsByDay || {}) };
      first.for = first.days.join(", ");
      drop(l, `one pack covers ${first.days.length} dinners`, "merged", before - cost(first).total);
    }
  }
  // 3b. the same fresh food on different packs: dinners and breakfast & lunch share one buy
  //     (veg is rarely used up by one meal), and two dinners' different packs become one product
  const groups = new Map();
  for (const l of lines) {
    if (l.extra || l.kids_lunch || isKept(l)) continue;
    const k = kindOf(l);
    if (!k) continue;
    if (!groups.has(k.key)) groups.set(k.key, { k, ls: [] });
    groups.get(k.key).ls.push(l);
  }
  for (const { k, ls } of groups.values()) {
    if (ls.length < 2) continue;
    const D = ls.filter(l => !l.daymeal), M = ls.filter(l => l.daymeal);
    if (!M.length && new Set(ls.map(sku)).size === 1) continue;        // two dinners on one product: added up as before
    const sizes = new Map(ls.map(l => [l, packSize(l.title)]));
    const one = [...sizes.values()][0].unit;
    const same = [...sizes.values()].every(s => s.unit === one);       // can only compare packs when they're measured the same way
    const sz = l => (same ? sizes.get(l).n : 1);
    const amt = l => (Number(l.qty) || 1) * sz(l);
    const dNeed = D.reduce((t, l) => t + amt(l), 0), mNeed = M.reduce((t, l) => t + amt(l), 0);
    const mMax = M.length ? Math.max(...M.map(amt)) : 0;
    const need = M.length ? Math.max(dNeed, mMax, (dNeed + mNeed) / 2) : dNeed;
    const maxPacks = ls.reduce((t, l) => t + (Number(l.qty) || 1), 0);
    const opts = ls.map(l => {
      const packs = Math.min(maxPacks, Math.max(1, Math.ceil(need / sz(l) - 0.05)));
      return { l, packs, total: cost({ ...l, qty: packs }).total, prem: PREMIUM.test(l.title) };
    });
    const plain = opts.some(o => !o.prem);
    const pick = opts.filter(o => !plain || !o.prem).sort((a, b) => (a.packs - b.packs) || (a.total - b.total) || ((a.l.daymeal ? 1 : 0) - (b.l.daymeal ? 1 : 0)))[0];
    const carrier = D.find(l => sku(l) === sku(pick.l)) || D[0] || pick.l;
    const before = ls.reduce((t, l) => t + cost(l).total, 0);
    const dropping = ls.filter(l => l !== carrier);
    const dropCost = new Map(dropping.map(l => [l, cost(l).total]));
    // what each dinner needs, in packs of the product kept
    const by = {}, kids = {};
    for (const l of D) {
      const f = sz(l) / sz(pick.l);
      for (const [d, q] of Object.entries(l.byDay || {})) by[d] = (by[d] || 0) + q * f;
      for (const [d, q] of Object.entries(l.kidsByDay || {})) kids[d] = (kids[d] || 0) + q * f;
    }
    const fit = o => Object.fromEntries(Object.entries(o).map(([d, q]) => [d, Math.min(pick.packs, Math.max(1, Math.round(q)))]));
    // the dinner's line takes the other pack's product: what goes is the dinner's first product
    const dmWord = l => { const f = l.dm_for || []; return f.includes("breakfast") && f.includes("lunch") ? "breakfast & lunch" : f[0] || "breakfast & lunch"; };
    const whose = l => (l.daymeal ? dmWord(l) : `${andList([...new Set((l.days || []).map(dayWord))])} dinner`).replace(/^./, ch => ch.toUpperCase());
    const whoseNow = new Map(ls.map(l => [l, whose(l)]));     // before the dinner's line takes on the others' days
    const swapped = sku(carrier) !== sku(pick.l) ? { term: carrier.term, title: carrier.title, sku: sku(carrier), qty: carrier.qty, group: where(carrier), whose: whoseNow.get(carrier) } : null;
    if (swapped) {
      const p = pick.l;
      const first = { sku: p.sku, title: p.title, price: p.price, cc: p.cc, fav: !!p.fav, image: p.image || null, link: p.link || null, brand: p.brand || "" };
      const seenC = new Set([String(p.sku)]);
      const cands = [first, ...(p.cands || []), ...(carrier.cands || [])].filter(x => x && (x === first || !seenC.has(String(x.sku))) && seenC.add(String(x.sku)));
      Object.assign(carrier, { sku: p.sku, title: p.title, price: p.price, cc: p.cc, clubcard: p.cc ? p.cc.text : null, image: p.image || null, link: p.link || null, fav: !!p.fav, alt: p.alt, cands: cands.slice(0, 5) });
    }
    carrier.qty = pick.packs;
    const dmFor = [...new Set(M.flatMap(l => l.dm_for || []))];
    const dmText = dmFor.includes("breakfast") && dmFor.includes("lunch") ? "breakfast & lunch" : dmFor[0] || "breakfast & lunch";
    if (D.length) {
      carrier.days = [...new Set(D.flatMap(l => l.days || []))];
      carrier.byDay = fit(by);
      if (Object.keys(kids).length) carrier.kidsByDay = fit(kids);
      carrier.for = carrier.days.join(", ") + (M.length ? ` + ${dmText}` : "");
      if (M.length) carrier.dm_shared = dmFor.length ? dmFor : ["lunch"];
    } else {
      carrier.dm_for = dmFor;
      carrier.for = dmText === "breakfast & lunch" ? "breakfast and lunch" : dmText;
    }
    const dDays = carrier.days && D.length ? carrier.days.map(dayWord) : [];
    const covers = andList([...(dDays.length ? [`${andList([...new Set(dDays)])} dinner${dDays.length > 1 ? "s" : ""}`] : []), ...(M.length ? [dmText] : [])]);
    const saved = Math.max(0, before - cost(carrier).total);
    const dropTotal = [...dropCost.values()].reduce((a, b) => a + b, 0) || 1;
    const why = who => `${who}: one buy covers it (${carrier.qty} x ${carrier.title} for ${covers})`;
    for (const l of dropping) {
      const share = saved * (dropCost.get(l) / dropTotal);
      if (swapped && l === pick.l) {                 // its product lives on in the dinner's line: what goes is the dinner's first pick
        lines.splice(lines.indexOf(l), 1);
        const { whose: w, ...rec } = swapped;
        removed.push({ ...rec, why: why(w), saved: r2(share), how: "merged" });
      } else drop(l, why(whoseNow.get(l)), "merged", share);
    }
  }
  // 3c. breakfast & lunch fruit or milk the weekly staples already bring (staples are bought for exactly that)
  const stapleKind = new Map();
  for (const s of staples) { const k = kindIn(s.title, [...STAPLE_KINDS, ...KINDS]) || kindIn(s.term, [...STAPLE_KINDS, ...KINDS]); if (k && !stapleKind.has(k.key)) stapleKind.set(k.key, s); }
  for (const l of lines.filter(x => x.daymeal && !x.kids_lunch && !isKept(x))) {
    const k = kindOf(l, [...STAPLE_KINDS, ...KINDS]);
    const s = k && stapleKind.get(k.key);
    if (s && sku(s) !== sku(l)) drop(l, `the weekly staples already bring ${k.label} (${s.title})`);
  }
  // 4. snacks & drinks already in the cupboard (dinner ingredients are checked when the plan is read)
  for (const l of lines.filter(x => x.extra && !isKept(x))) {
    const cup = inCupboard(l.term, cupItems || []);
    if (cup) drop(l, `already in the cupboard (${cup.name})`);
  }
  // 5. long-lasting things bought recently are still in the house
  const past = recentBuys(weekStart);
  for (const l of [...lines]) {
    if (isKept(l)) continue;
    const ll = longLife(`${l.term} ${l.title}`);
    if (!ll) continue;
    const hit = past.filter(p => p.ago >= 1 && p.ago < ll.weeks && (p.sku === sku(l) || (longLife(p.text) || {}).key === ll.key)).sort((a, b) => a.ago - b.ago)[0];
    if (!hit) continue;
    drop(l, `bought ${hit.ago === 1 ? "last week" : hit.ago + " weeks ago"}, should still be in`);
    if (!l.extra) for (const d of l.days || []) fromHome.push({ term: l.term, day: d, item: l.term });
  }
  // 6. too many drinks: hand-picked essentials count first, then the regular squash, then the cheapest
  const max = Number.isFinite(Number(drinksMax)) ? Math.max(0, Number(drinksMax)) : 1;
  let room = Math.max(0, max - essentialLines.filter(isDrink).length);
  const drinks = lines.filter(l => l.extra && isDrink(l)).sort((a, b) => ((a.rotating ? 1 : 0) - (b.rotating ? 1 : 0)) || (cost(a).total - cost(b).total));
  for (const l of drinks) {
    if (isKept(l)) continue;                             // put back by hand: an exception, doesn't use up the week's drink
    if (room > 0) { room--; continue; }
    drop(l, `only ${max} drink${max === 1 ? "" : "s"} a week`);
  }
  return { removed, fromHome };
}
