// waste.mjs - the basket waste check. Runs inside tesco.mjs after everything is priced and before
// anything goes in the basket: takes out what would be wasted and says why and how much it saved.
//   1. snacks & drinks already in the basket another way (same product as a dinner, staple or essential)
//   2. the same snack or drink product picked twice
//   3. one pack that covers two dinners (two dinners' search words landing on the same product)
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
