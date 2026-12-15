// tesco.mjs (v2) - matches data/plan-latest.json (+ staples + extras) to real products and prices at the shop
// in use ("shop" in config.json: Tesco, the default, or Sainsbury's; the file name is from when it was Tesco only).
// Usage: node tesco.mjs           preview only: writes data/basket-preview.json, never touches the basket
//        node tesco.mjs --fill    preview, then makes the shop basket match it (adds, changes, removes our lines)
// Never checks out or pays. In config "fill_mode": "list", --fill leaves the basket alone.
import { existsSync } from "node:fs";
import {
  cfg, readJSON, writeJSON, DATA, DAYS, basketeer, clubcardInfo, lineCost, effectiveUnit, r2,
  cupboard, inCupboard, shortName, essentials, productImage, settings, applyMixedOffers, allergyList, allergyHits,
  shop, essProduct, dietList, dietCheckers, dietNeedsHits, isOwnBrand,
} from "./lib.mjs";
import { wasteCheck, isDrink, packSize, recentBuys } from "./waste.mjs";
import { dayMealsOn, dayMealBudget } from "./daymeals.mjs";
import { christmasShopping } from "./christmas.mjs";
import { orderCheck, basketProof, problemText } from "./mealcheck.mjs";

const c = cfg();
const SHOP = shop();                       // Tesco or Sainsbury's
// Settings → Brands: "branded" (brands first), "mixed" (brands only for config.json's brand_terms, as before)
// or "saver" (always the cheapest, usually the shop's own brand)
const BRANDS = ["branded", "mixed", "saver"].includes(settings().brands) ? settings().brands : "mixed";
const ALLERGY = allergyList(settings());   // whole household: products naming these are never picked
const DIET = dietList(), DIETX = dietCheckers(), DIET_STRICT = dietCheckers(settings(), { dinner: false });   // Settings → Diet
const FILL = process.argv.includes("--fill");
const planPath = DATA + "plan-latest.json";
if (!existsSync(planPath)) { console.error("Run planner.mjs first."); process.exit(1); }
const plan = readJSON(planPath);
plan.meals.forEach((m, i) => { if (!m.day) m.day = DAYS[i % 7]; });       // v1 plans had no days
const weekKey = plan.week_start || plan.meals.map(m => m.name).join("|");
const cupItems = cupboard().items || [];

// ---------- 1. merge ingredients across meals ----------
const MAX_MERGE = /onion|carrot|potato|pepper|garlic|stock|sauce|seasoning|powder|oil|herb|spice|peas|rice|pasta|spaghetti|fusilli|penne|flour|gravy/i;  // one pack covers several meals
const merged = new Map();
const cupboardUsed = [];
for (const meal of plan.meals) {
  // the dinner's ingredients, then that night's kids' tea (Settings → Household → Kids' tea): both are that night's shopping
  const uses = [...(meal.ingredients || []).map(i => [i, false]), ...((meal.kids_tea && meal.kids_tea.items) || []).map(i => [i, true])];
  for (const [ing, kids] of uses) {
    if (!ing || !ing.search_term) continue;
    const key = ing.search_term.toLowerCase().trim();
    const cup = inCupboard(ing.search_term, cupItems);
    if (!ing.quantity || ing.quantity < 1 || cup) {
      if (cup || ing.quantity === 0) cupboardUsed.push({ term: ing.search_term, day: meal.day, item: cup ? cup.name : ing.search_term, ...(kids ? { kids: true } : {}) });
      continue;
    }
    const cur = merged.get(key) || { term: ing.search_term, qty: 0, byDay: {}, kidsByDay: {}, meals: [], kidsN: 0, kidsPer: 0 };
    if (kids && ing.per) { cur.kidsN += ing.n || 1; cur.kidsPer = ing.per; }         // kids' tea: whole packs for the week's portions
    else cur.qty = MAX_MERGE.test(key) ? Math.max(cur.qty, ing.quantity) : cur.qty + ing.quantity;
    cur.byDay[meal.day] = (cur.byDay[meal.day] || 0) + ing.quantity;
    if (kids) cur.kidsByDay[meal.day] = (cur.kidsByDay[meal.day] || 0) + ing.quantity;
    cur.meals.push(meal.day);
    merged.set(key, cur);
  }
}
for (const [key, cur] of merged) if (cur.kidsN) {
  const kq = Math.min(6, Math.ceil(cur.kidsN / cur.kidsPer));
  cur.qty = MAX_MERGE.test(key) ? Math.max(cur.qty, kq) : cur.qty + kq;
}

// ---------- 1b. extras (fixed + rotating, kept stable for the whole week so a meal swap doesn't reshuffle them) ----------
const ex = c.extras || { fixed: [], rotating_pool: [], rotating_count: 0 };
const exPath = DATA + "extras-latest.json";
const exHistPath = DATA + "extras-history.json";
let extrasPick = readJSON(exPath);
if (!extrasPick || (extrasPick.weekKey !== weekKey && extrasPick.planStamp !== weekKey)) {
  const hist = readJSON(exHistPath, { weeks: [] });
  const last = new Set((hist.weeks.at(-1) || {}).items || []);
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // the ones not had last week first; last week's only fill the gaps (it used to start again from the whole list)
  const pool = [...shuffle(ex.rotating_pool.filter(p => !last.has(p.term))), ...shuffle(ex.rotating_pool.filter(p => last.has(p.term)))];
  const fixedNow = ex.fixed.filter(f => {
    const n = f.every_n_weeks || 1;
    return n <= 1 || !hist.weeks.slice(-(n - 1)).some(w => (w.fixedItems || []).includes(f.term));
  });
  extrasPick = { weekKey, fixed: fixedNow, rotating: pool.slice(0, ex.rotating_count) };
  writeJSON(exPath, extrasPick);
}
if (ALLERGY.length || DIET_STRICT.length) {   // snacks and drinks too (and vegetarian, halal and the other strict diets)
  const ok = e => !allergyHits(e.term, ALLERGY).length && !allergyHits(e.term, DIET_STRICT).length;
  extrasPick = { ...extrasPick, fixed: extrasPick.fixed.filter(ok), rotating: extrasPick.rotating.filter(ok) };
}
const rotTerms = new Set(extrasPick.rotating.map(r => r.term));
for (const e of [...extrasPick.fixed, ...extrasPick.rotating]) {
  merged.set("extras:" + e.term.toLowerCase(), { term: e.term, qty: e.qty || 1, byDay: {}, meals: ["extras"] });
}

// ---------- 1c. breakfast and lunch (Settings; both off unless switched on, with their own budget) ----------
const dmFile = readJSON(DATA + "daymeals-latest.json");
const DM = dmFile && dmFile.week_start === plan.week_start && dayMealsOn() ? dmFile : null;
// Settings → Household → Kids' lunch: the children's weekend lunches, paid from the lunch budget like breakfast and lunch
const KL = settings().kids_lunch === true && plan.kids_lunch && Object.keys(plan.kids_lunch).length ? plan.kids_lunch : null;
const DM_BUDGET = DM ? dayMealBudget() : { breakfast: 0, lunch: 0, total: 0 };
if (KL && !(DM && settings().lunch === true)) { const lb = Number(settings().lunch_budget_gbp) || 25; DM_BUDGET.lunch = r2(DM_BUDGET.lunch + lb); DM_BUDGET.total = r2(DM_BUDGET.total + lb); }
const DMX = DM || KL;                       // any breakfast, lunch or kids' lunch shopping this week
if (DM) for (const s of DM.shopping || []) {
  if (!s.search_term || !(s.quantity >= 1)) continue;
  const cup = inCupboard(s.search_term, cupItems);
  if (cup) { cupboardUsed.push({ term: s.search_term, day: "daymeals", item: cup.name }); continue; }
  const k = "dm:" + s.search_term.toLowerCase().trim();
  const cur = merged.get(k) || { term: s.search_term, qty: 0, byDay: {}, meals: ["daymeals"], dmFor: [] };
  cur.qty = Math.min(8, cur.qty + s.quantity);
  cur.dmFor = [...new Set([...cur.dmFor, ...(s.for === "both" ? ["breakfast", "lunch"] : [s.for])])];
  cur.dmNormal = true;
  merged.set(k, cur);
}
if (KL) for (const [d, x] of Object.entries(KL)) for (const s of x.items || []) {
  if (!s.search_term) continue;
  const cup = inCupboard(s.search_term, cupItems);
  if (cup) { cupboardUsed.push({ term: s.search_term, day: "daymeals", item: cup.name, kids_lunch: d }); continue; }
  const k = "dm:" + s.search_term.toLowerCase().trim();
  const cur = merged.get(k) || { term: s.search_term, qty: 0, byDay: {}, meals: ["daymeals"], dmFor: [] };
  cur.klN = (cur.klN || 0) + (s.n || 1); cur.klPer = s.per || 4;           // whole packs for the weekend's portions
  cur.dmFor = [...new Set([...cur.dmFor, "lunch"])];
  merged.set(k, cur);
}
for (const cur of merged.values()) if (cur.klN) cur.qty = Math.min(8, cur.qty + Math.ceil(cur.klN / cur.klPer));

// ---------- 2. search the shop (with a per-week cache so swaps only search new items) ----------
const cachePath = DATA + "pick-cache.json";
let cache = readJSON(cachePath, { weekKey: null, entries: {} });
if (cache.weekKey !== (plan.week_start || null) || (cache.shop || "tesco") !== SHOP.id || (cache.brands || "mixed") !== BRANDS) cache = { weekKey: plan.week_start || null, shop: SHOP.id, brands: BRANDS, entries: {} };
const CACHE_MS = 3 * 864e5;

let FAVS = [];
try {
  FAVS = basketeer("favourites", "--limit", "200").results || []; process.stderr.write("Favourites loaded: " + FAVS.length + "\n");
  writeJSON(DATA + "favs-latest.json", { at: new Date().toISOString(), shop: SHOP.id, items: FAVS.filter(f => f && f.sku && f.price).map(f => ({ sku: String(f.sku), title: f.title, price: f.price.actual, available: !!f.available, cc: clubcardInfo(f.promotions) })) });   // for the price watch
}
catch { process.stderr.write("Favourites unavailable, using search only\n"); }

const tok = s => s.toLowerCase().replace(/yoghurt/g, "yogurt").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
const eff = r => effectiveUnit(r.price.actual, clubcardInfo(r.promotions, r.price.actual));
const brandOK = t => BRANDS === "branded" ? !NOT_DINNER_BRANDLESS.test(t) : BRANDS === "saver" ? false : c.prefer_brands && new RegExp((c.brand_terms || []).join("|"), "i").test(t);
const NOT_DINNER_BRANDLESS = /^(onions?|carrots?|potatoes|garlic|mixed peppers|peppers?|lettuce|iceberg lettuce|cucumber|tomatoes|cherry tomatoes|broccoli|mushrooms?|bananas|apples|lemons?|limes?)\b/i;   // fresh produce has no brands
// snacks, drinks and staples only follow the strict diets (vegetarian, halal, coeliac...); dinners follow them all
const simpleTerm = t => tok(t).filter(w => !/^\d+(\.\d+)?(g|kg|ml|l)?$/.test(w) && !["pack", "each"].includes(w)).join(" ");
const NOT_DINNER = new Set([...(c.extras ? [...(c.extras.fixed || []), ...(c.extras.rotating_pool || [])].map(e => e.term) : []), ...(c.pinned_staples || []).map(s => s.name)]
  .flatMap(t => [String(t).toLowerCase().trim(), simpleTerm(String(t))]));
const FOOD_HEAD = /\b(potato(es)?|chips|fries|wedges|crisps|popcorn|biscuits?|cookies?|cakes?|breads?|rolls?|buns?|beans|nuts|peanuts|pies?|pizzas?|pasta|rice|noodles|soups?|yogh?urts?|ice ?creams?|chocolates?|croissants?|muffins?|pancakes?|crumpets?|cereals?|bars?|shortbread|crackers?|squash|spreads?|drinks?|juices?|sweets|mousses?|cheesecakes?|desserts?|sauces?|wraps?|tortillas?)\b/i;
// search words that are only an ingredient (or a describing word), never a product: "butter", "salted butter", "semi skimmed milk"
const FLAVOUR = new Set(("butter milk garlic honey cream lemon lemons lime limes chilli chillies ginger cinnamon vanilla mint coconut cheese cheddar " +
  "onion onions tomato tomatoes mushroom mushrooms pepper peppers sweetcorn apple apples strawberry strawberries banana bananas basil parsley " +
  "coriander herbs olive olives egg eggs chicken beef pork lamb bacon ham sausage sausages tuna salmon prawn prawns").split(" "));
const DESCRIBE = new Set("pack each x fresh salted unsalted semi skimmed whole full fat free range large medium small british red green white brown mixed mild mature grated block sliced unwaxed loose organic double single extra".split(" "));
const flavourOnly = q => { const w = tok(q).filter(x => !/^\d/.test(x) && !DESCRIBE.has(x)); return w.length > 0 && w.every(x => FLAVOUR.has(x)); };
function bad(title, term) {
  if (ALLERGY.length && allergyHits(title, ALLERGY).length) return true;    // allergies: never, whatever was searched
  const dinner = !NOT_DINNER.has(String(term).toLowerCase().trim());
  if (allergyHits(title, dinner ? DIETX : DIET_STRICT).length) return true;  // the house diet
  if (dinner && dietNeedsHits(title, DIET).length) return true;              // halal: meat must say halal
  const t = title.toLowerCase(), q = term.toLowerCase();
  // a one-ingredient search ("butter", "milk", "garlic") never lands on another food that's only flavoured with it
  // (Butter, Garlic & Herb Baby Potatoes, Milk Chocolate Digestives, Garlic Bread)
  if (dinner && flavourOnly(q) && !FOOD_HEAD.test(q) && FOOD_HEAD.test(t)) return true;
  const rules = [
    [/plant chef|no-chicken|no chicken|meat free|meat-free|vegan|vegetarian|quorn|plant based|plant-based|tofu/, /no-chicken|no chicken|meat free|meat-free|vegan|vegetarian|quorn|plant based|plant-based|tofu/],   // meat-free versions only when asked for
    [/pork|bacon|ham\b|gammon|chorizo|pepperoni|sausage/, /pork|bacon|ham\b|gammon|chorizo|pepperoni|sausage/],
    [/smoked|sweet chill/, /smoked/],
    [/instant|marrow ?fat|dried|powder mix/, /instant|marrow|dried|powder/],
    [/yuca|cassava|sweet potato/, /yuca|cassava|sweet potato/],
    [/glazed|cheese sauce|broccoli cheese|cauliflower cheese|lazy|cottage pie|spread|buttery|proactiv|cannellini|baked beans|heck/, /glazed|cheese|lazy|cottage|spread|buttery|cannellini|beans|heck/],
    [/chopped onion|chopped garlic/, /chopped onion|chopped garlic/],
    [/puree|purée|paste|ketchup|for one|single serve|snack pot|mini pot/, /puree|purée|paste|ketchup|for one|single|snack|mini/],
    [/passata|tinned|canned|chopped|sundried|sun-dried|soup|fruit snack|yoyo|fruit strip|fruit roll/, /passata|tinned|canned|chopped|sundried|sun-dried|soup|fruit snack|yoyo|strip|roll/],
    [/cholesterol|yogurt drink|yoghurt drink|drinking yogurt|drinking yoghurt|actimel|yakult|probiotic shot/, /cholesterol|drink|actimel|yakult|probiotic/],
    [/bean salad|vinaigrette|coleslaw|pasta salad|rice salad|couscous/, /bean|vinaigrette|coleslaw|pasta|rice|couscous/],
    [/seed tape|\bseeds?\b|thompson|morgan|t&m/, /seed/],
    [/baguette|heat and eat|heat & eat/, /baguette|heat/],
    [/snack pack|snack bag|snack pot|snack size/, /snack/],
    [/\bburgers?\b/, /burger/],
    [/\bsauce\b/, /sauce|bolognese|curry|carbonara|ketchup|gravy|dressing|mayo|marinade|paste|jar/],
    [/muesli|cereal bar|\bbars?\b|granola|protein|diablo/, /muesli|bar|granola|protein|diablo/],
    [/\bsingle\b|\bindividual\b/, /single|individual/],
  ];
  return rules.some(([b, allow]) => b.test(t) && !(allow && allow.test(q)));
}
// the dinners and lunches never ask for the shop's premium range ("finest baby potatoes" searches "baby potatoes")
const PREMIUM_ASK = /\b(tesco )?finest\b|taste the difference|extra special/gi;
const plainTerm = t => String(t).replace(PREMIUM_ASK, " ").replace(/\s+/g, " ").trim() || String(t);
// snacks: a single grab bag is never picked when there's a multipack or family bag
const COUNT_IN = t => /\bmulti ?-?pack\b|\b\d+\s*(x|pack|pk)\b|\b\d+x\d|\bx\s*\d+\b/i.test(t);
const SINGLE = t => /grab ?bag|\bsingle\b|snack bag|on the go|snack size|lunchbox bag/i.test(t) || ((s => s.unit === "g" && s.n < 60)(packSize(t)) && !COUNT_IN(t));
function search(term) { return basketeer("search", term, "--limit", "12").results || []; }
function pickSearch(term, opts = {}) {
  const results = search(term).filter(r => r.available);
  let q = tok(term);
  // "6 pack" / "multipack" match a count in the name: 6 X 70G, 6x23g, 6 Pack, 10 Fish Fingers
  const cm = /\b(\d+)\s*(?:pack|pk)\b/i.exec(term), N = cm ? cm[1] : null, multi = /\bmulti ?-?pack\b/i.test(term);
  if (N) { const i = q.indexOf(N); if (i >= 0) q.splice(i, 1); const j = q.indexOf("pack"); if (j >= 0) q.splice(j, 1); }
  if (multi) q = q.filter(w => w !== "multipack" && w !== "multi");
  if (!q.length && !N && !multi) q = tok(term);
  const countRe = N ? new RegExp(`\\b${N}\\s*(x|pack|pk)\\b|\\b${N}x\\d|\\bx\\s*${N}\\b|(^|\\s)${N}(\\s|$)`, "i") : null;
  const parts = q.length + (N ? 2 : 0) + (multi ? 1 : 0);
  let scored = results.map((r, i) => {
    const name = r.title + " " + (r.brand || ""), t = tok(name);
    const words = q.filter(w => t.includes(w) || t.some(x => x.startsWith(w))).length;
    const hit = (words + (N && countRe.test(r.title) ? 2 : 0) + (multi && COUNT_IN(r.title) ? 1 : 0)) / Math.max(1, parts);
    const premium = /finest|organic|free range|taste the difference|brioche/i.test(r.title) && !/finest|organic|free range|brioche/i.test(term);
    return { r, hit, premium, i };
  }).filter(x => x.hit >= 0.6 && !x.premium && !bad(x.r.title, term));
  if (opts.snack) {
    const notSingle = scored.filter(x => !SINGLE(x.r.title));
    if (notSingle.length) scored = notSingle;
    if (opts.multi) { const m = scored.filter(x => COUNT_IN(x.r.title)); if (m.length) scored = m; }
  }
  if (!scored.length) return [];
  for (const x of scored) x.r._hit = x.hit;
  if (brandOK(term)) { const cheapest = Math.min(...scored.map(x => eff(x.r))); scored = scored.filter(x => eff(x.r) <= Math.max(cheapest * 2, cheapest + 1.5)); }
  const best = Math.max(...scored.map(x => x.hit));
  const isOwn = x => (isOwnBrand(x.r.title, x.r.brand) ? 1 : 0);
  // Clubcard (or Nectar) deals first: compare on the price actually paid with the card
  const byPrice = (x, y) => brandOK(term) ? (isOwn(x) - isOwn(y)) || (eff(x.r) - eff(y.r)) || (x.i - y.i) : (eff(x.r) - eff(y.r)) || (BRANDS === "saver" ? isOwn(y) - isOwn(x) : 0);
  const top = scored.filter(x => x.hit >= best - 0.01).sort(byPrice);
  const rest = scored.filter(x => x.hit < best - 0.01).sort(byPrice);
  const out = [...top, ...rest].map(x => x.r).slice(0, opts.snack ? 6 : 4);
  // the cheapest good match, for "where to save" in the cost breakdown
  out.cheapest = top.slice().sort((x, y) => eff(x.r) - eff(y.r))[0]?.r || null;
  return out;
}
function favMatches(term, opts = {}) {
  if (!FAVS.length) return [];
  const toks = tok(term);
  const size = toks.filter(w => /^\d/.test(w));
  const core = toks.filter(w => !/^\d/.test(w) && !["pack", "each", "x"].includes(w));
  if (!core.length) return [];
  return FAVS.filter(f => {
    if (!f.available || bad(f.title, term) || (opts.snack && SINGLE(f.title))) return false;
    const t = tok(f.title + " " + (f.brand || ""));
    return core.every(w => { const s = w.replace(/s$/, ""); return t.some(x => x.startsWith(s)); }) && size.every(w => t.includes(w));
  }).sort((a, b) => eff(a) - eff(b));
}
const slim = r => ({ sku: r.sku, title: r.title, price: r.price.actual, cc: clubcardInfo(r.promotions, r.price.actual), fav: !!r.fav, image: productImage(r), link: r.link || null, brand: r.brand || "", hit: r._hit != null ? Math.round(r._hit * 100) / 100 : undefined });
function pickAll(term, opts = {}) {
  const key = (opts.snack ? (opts.multi ? "snack+:" : "snack:") : "") + term.toLowerCase().trim();
  const hitC = cache.entries[key];
  if (hitC && Date.now() - hitC.at < CACHE_MS) { const cc2 = hitC.cands.slice(); cc2.cheapest = hitC.cheap || null; return cc2; }
  let base = [], err = null;
  try { base = pickSearch(term, opts); } catch (e) { err = e; }
  const favs = favMatches(term, opts);
  let out;
  if (!favs.length) { if (err) throw err; out = base; }
  else {
    const cheapest = base.length ? Math.min(...base.map(eff)) : Infinity;
    const okFavs = favs.filter(f => BRANDS === "saver" ? eff(f) <= cheapest + 0.005 : eff(f) <= Math.max(cheapest * 1.6, cheapest + 1.0)).slice(0, 2).map(f => ({ ...f, fav: true }));
    const seen = new Set(okFavs.map(f => f.sku));
    out = [...okFavs, ...base.filter(b => !seen.has(b.sku))].slice(0, opts.snack ? 6 : 4);
  }
  const cands = out.map(slim);
  const cheap = base.cheapest ? slim(base.cheapest) : null;
  if (cheap && cands.length) cands.cheapest = cheap;
  if (cands.length) cache.entries[key] = { at: Date.now(), cands, cheap };
  return cands;
}

const lines = [];
const missing = [];
// snacks: not the same product as the last two weeks when another good match is there (variety)
const recentSkus = new Set(recentBuys(plan.week_start).filter(p => p.ago >= 1 && p.ago <= 2 && p.sku).map(p => p.sku));
for (const m of merged.values()) {
  const extra = m.meals[0] === "extras", daymeal = m.meals[0] === "daymeals";
  const snack = extra && !isDrink({ term: m.term });
  // snacks: multipacks first (lunchboxes), unless the search asks for a size ("700g tub")
  const opts = snack ? { snack: true, multi: !/\b\d+(\.\d+)?\s*(g|kg)\b/i.test(m.term) } : {};
  const want = extra ? m.term : plainTerm(m.term);
  process.stderr.write(`Searching: ${want}${want !== m.term ? `   (asked: ${m.term})` : ""}\n`);
  let cands = [];
  try { cands = pickAll(want, opts); } catch { /* retry below */ }
  if (!cands.length) {
    const simple = tok(want).filter(w => !/^\d+(\.\d+)?(g|kg|ml|l)?$/.test(w) && !["pack", "each", "multipack"].includes(w)).join(" ");
    // a snack multipack is looked for as a multipack first, then by name
    for (const alt of [...(opts.multi && simple && /\bmulti ?-?pack\b|\b\d+\s*(pack|pk)\b/i.test(m.term) ? [simple + " multipack"] : []), simple]) {
      if (cands.length || !alt || alt === want.toLowerCase()) continue;
      process.stderr.write(`  retrying as: ${alt}\n`);
      try { cands = pickAll(alt, opts); } catch { /* missing */ }
    }
  }
  let varied;
  if (snack && cands.length > 1 && recentSkus.has(String(cands[0].sku))) {
    const top = cands[0].hit ?? 1;
    const other = cands.find(x => !recentSkus.has(String(x.sku)) && (x.hit ?? 1) >= top - 0.01);
    if (other) { varied = cands[0].title; const cc0 = cands.cheapest; cands = [other, ...cands.filter(x => x !== other)]; cands.cheapest = cc0; }
  }
  if (!cands.length) { missing.push({ term: m.term, days: extra || daymeal ? [] : [...new Set(m.meals)], extra, daymeal: daymeal || undefined }); continue; }
  const p = cands[0];
  const dmFor = daymeal ? (m.klN && !m.dmNormal ? "kids' lunch" : m.dmFor.length === 2 ? "breakfast and lunch" : m.dmFor[0]) : null;
  lines.push({
    fav: !!p.fav, sku: p.sku, title: p.title, qty: m.qty, price: p.price, cc: p.cc, clubcard: p.cc ? p.cc.text : null, image: p.image || null, link: p.link || null,
    days: extra || daymeal ? [] : [...new Set(m.meals)], byDay: m.byDay, for: extra ? "extras" : daymeal ? dmFor : [...new Set(m.meals)].join(", "),
    kidsByDay: m.kidsByDay && Object.keys(m.kidsByDay).length ? m.kidsByDay : undefined,
    term: m.term, extra, daymeal: daymeal || undefined, dm_for: daymeal ? m.dmFor : undefined, varied_from: varied, kids_lunch: m.klN ? true : undefined, rotating: rotTerms.has(m.term), cands,
    alt: cands.cheapest && String(cands.cheapest.sku) !== String(p.sku) ? cands.cheapest : undefined,   // a cheaper match (cost breakdown)
  });
}
writeJSON(cachePath, cache);

// ---------- 3. staples: real price for the pinned products (falls back to the config estimate) ----------
// A staple's product number is for one shop: "sku" is Tesco's, "sainsburys_sku" Sainsbury's. With no number
// for the shop in use, it's found by name like any other item ("sainsburys_search" or "search" to say how).
const BRAND_WORDS = /^(tesco finest|tesco|rosedene farms|hearty food co\.?|grower'?s? harvest|creamfields|stockwell & co\.?|boswell farms|h\.?w\.? nevill'?s|sainsbury'?s|by sainsbury'?s)\s+/i;
const staples = [];
for (const s of c.pinned_staples || []) {
  const sku = SHOP.id === "tesco" ? s.sku : s[SHOP.id + "_sku"];
  if (!sku) {
    const terms = [s[SHOP.id + "_search"] || s.search || String(s.name).replace(BRAND_WORDS, "").replace(/[,()]/g, " ").replace(/\s+/g, " ").trim(), shortName(s.name)];
    let cands = [];
    for (const t of terms) { NOT_DINNER.add(t.toLowerCase().trim()); NOT_DINNER.add(simpleTerm(t)); }   // staples follow the strict diets only
    for (const t of [...new Set(terms)]) { if (cands.length) break; process.stderr.write(`Searching (staple): ${t}\n`); try { cands = pickAll(t); } catch { /* next */ } }
    if (!cands.length) { missing.push({ term: s.name, days: [], extra: false, staple: true }); continue; }
    const p = cands[0];
    staples.push({ sku: p.sku, title: p.title, qty: s.qty, price: p.price, cc: p.cc, clubcard: p.cc ? p.cc.text : null, for: "staple", days: [], term: s.name, staple: true, real_price: true, image: p.image || null, link: p.link || null, cands });
    continue;
  }
  let price = s.est_price_gbp, cc = null, title = s.name, real = false, image = null, link = null;
  try {
    const key = "sku:" + sku;
    const hitC = cache.entries[key];
    const prod = hitC && Date.now() - hitC.at < CACHE_MS ? hitC.prod : basketeer("product", String(sku));
    const p0 = prod.product || prod.result || prod;
    if (p0 && p0.price && p0.price.actual) {
      price = p0.price.actual; cc = clubcardInfo(p0.promotions, p0.price.actual); title = p0.title || title; real = true; image = p0.image || productImage(p0); link = p0.link || null;
      cache.entries[key] = { at: Date.now(), prod: { price: p0.price, promotions: p0.promotions || [], title: p0.title, image, link } };
    }
  } catch { /* keep estimate */ }
  staples.push({ sku: String(sku), title, qty: s.qty, price, cc, clubcard: cc ? cc.text : null, for: "staple", days: [], term: s.name, staple: true, real_price: real, image, link });
}
writeJSON(cachePath, cache);

// ---------- 3b. essentials: household add-ons tapped on the kitchen page (exact product, outside the budget) ----------
const ess = essentials();
const essWanted = (plan.week_start && ess.wanted[plan.week_start]) || {};
const essentialLines = [];
for (const [id, qty] of Object.entries(essWanted)) {
  const b = ess.buttons.find(x => x.id === id);
  if (!b || !(qty > 0)) continue;
  if (b.product && !essProduct(b)) { missing.push({ term: `${b.label} (choose its ${SHOP.name} product in Essentials)`, days: [], extra: true, essential: true }); continue; }
  if (!b.product || !b.product.sku) continue;
  let price = Number(b.product.price) || 0, cc = null, title = b.product.title || b.label, image = b.product.image || null, link = b.product.link || null;
  try {
    const key = "sku:" + b.product.sku;
    const hitC = cache.entries[key];
    const prod = hitC && Date.now() - hitC.at < CACHE_MS ? hitC.prod : basketeer("product", String(b.product.sku));
    const p0 = prod.product || prod.result || prod;
    if (p0 && p0.price && p0.price.actual) {
      price = p0.price.actual; cc = clubcardInfo(p0.promotions, p0.price.actual); image = image || p0.image || productImage(p0); link = link || p0.link || null;
      cache.entries[key] = { at: Date.now(), prod: { price: p0.price, promotions: p0.promotions || [], title: p0.title, image, link } };
    }
  } catch { /* keep the price from when it was picked */ }
  essentialLines.push({ sku: b.product.sku, title, qty: Math.min(20, qty), price, cc, clubcard: cc ? cc.text : null, for: "essentials", days: [], term: b.label, essential: true, essential_id: id, image, link });
}
// ---------- 3c. carried over: items missing from last week's delivery, same product again (outside the budget) ----------
const carry = readJSON(DATA + "carry.json", { items: [] });
const buying = new Set([...lines, ...staples, ...essentialLines].map(l => String(l.sku)));   // already in this week's shop: no need to carry it
for (const it of (carry.items || []).filter(i => i.for_week === plan.week_start && (i.shop || "tesco") === SHOP.id)) {
  if (!/^\d{4,14}$/.test(String(it.sku)) || buying.has(String(it.sku))) continue;
  let price = Number(it.price) || 0, cc = null, image = it.image || null;
  try {
    const key = "sku:" + it.sku;
    const hitC = cache.entries[key];
    const prod = hitC && Date.now() - hitC.at < CACHE_MS ? hitC.prod : basketeer("product", String(it.sku));
    const p0 = prod.product || prod.result || prod;
    if (p0 && p0.price && p0.price.actual) {
      price = p0.price.actual; cc = clubcardInfo(p0.promotions, p0.price.actual); image = image || p0.image || productImage(p0);
      cache.entries[key] = { at: Date.now(), prod: { price: p0.price, promotions: p0.promotions || [], title: p0.title, image } };
    }
  } catch { /* keep the price from last week */ }
  essentialLines.push({ sku: String(it.sku), title: it.title, qty: Math.min(20, Number(it.qty) || 1), price, cc, clubcard: cc ? cc.text : null, for: "carried", days: [], term: it.title, essential: true, carried: true, essential_id: "carry:" + it.sku, image });
}
writeJSON(cachePath, cache);

// ---------- 3d. waste check: take out what would be wasted before anything is bought ----------
const cost = l => lineCost(l.qty, l.price, l.cc);
const st = settings();
let waste = [];
if (st.waste_check !== false) {
  const keepFile = readJSON(DATA + "waste-keep.json", {});
  const res = wasteCheck({ lines, staples, essentialLines, weekStart: plan.week_start, cupItems, drinksMax: st.drinks_per_week, keep: keepFile.week === plan.week_start ? keepFile.terms : [], cost });
  waste = res.removed;
  cupboardUsed.push(...res.fromHome);
  if (waste.length) console.log("\n=== WASTE CHECK (taken out) ===\n" + waste.map(w => `  - ${w.qty} x ${w.title}: ${w.why} (saves £${w.saved.toFixed(2)})`).join("\n"));
}
const wasteSaved = r2(waste.reduce((t, w) => t + w.saved, 0));

// ---------- 4. costs ----------
const sum = a => r2(a.reduce((t, l) => t + cost(l).total, 0));
const shelfSum = a => r2(a.reduce((t, l) => t + cost(l).shelfTotal, 0));
// breakfast and lunch: a staple already brings it (bread, milk...), so it isn't bought twice
const stapleSkus = new Set(staples.map(l => String(l.sku)));
for (const l of lines.filter(x => x.daymeal && stapleSkus.has(String(x.sku)))) {
  lines.splice(lines.indexOf(l), 1);
  waste.push({ term: l.term, title: l.title, sku: String(l.sku), qty: l.qty, why: "already in the weekly staples", saved: cost(l).total, group: "breakfast & lunch", how: "removed" });
}
const dinnerLines = lines.filter(l => !l.extra && !l.daymeal);
let dayMealLines = lines.filter(l => l.daymeal);
// over the breakfast and lunch budget: switch to the cheapest good match where there is one, most saved first
let dmSwitched = 0;
if (DMX && DM_BUDGET.total > 0) {
  const over = () => r2(dayMealLines.reduce((t, l) => t + cost(l).total, 0) - DM_BUDGET.total);
  const cheaper = dayMealLines.filter(l => l.alt && l.alt.price).map(l => ({ l, save: cost(l).total - lineCost(l.qty, l.alt.price, l.alt.cc).total })).filter(x => x.save > 0.05).sort((a, b) => b.save - a.save);
  for (const { l } of cheaper) {
    if (over() <= 0.5) break;
    Object.assign(l, { sku: l.alt.sku, title: l.alt.title, price: l.alt.price, cc: l.alt.cc, clubcard: l.alt.cc ? l.alt.cc.text : null, image: l.alt.image || l.image, link: l.alt.link || null, cheaper_pick: true, alt: undefined });
    l.cands = [l.alt || { sku: l.sku, title: l.title, price: l.price, cc: l.cc }, ...(l.cands || []).filter(x => String(x.sku) !== String(l.sku))];
    dmSwitched++;
  }
}
let extraLines = lines.filter(l => l.extra);
const allowance = c.extras_allowance_gbp;
const dropped = [];
while (sum(extraLines) > allowance) {
  const rot = extraLines.filter(l => l.rotating).sort((x, y) => cost(y).total - cost(x).total)[0];
  if (!rot) break;
  extraLines = extraLines.filter(l => l !== rot);
  dropped.push(rot.title);
}
// ---------- 3e. Christmas dinner (Next week → Christmas dinner): its shopping in the weeks chosen, outside the budget ----------
for (const x of christmasShopping(plan.week_start)) {
  process.stderr.write(`Searching (Christmas): ${x.search_term}\n`);
  let cands = [];
  try { cands = pickAll(x.search_term); } catch { /* missing */ }
  if (!cands.length) { missing.push({ term: `${x.search_term} (Christmas dinner)`, days: [], extra: true, christmas: true }); continue; }
  const p = cands[0];
  essentialLines.push({ sku: p.sku, title: p.title, qty: x.quantity, price: p.price, cc: p.cc, clubcard: p.cc ? p.cc.text : null, for: "christmas", days: [], term: x.search_term,
    essential: true, christmas: true, essential_id: "xmas:" + x.search_term.toLowerCase(), image: p.image || null, link: p.link || null, cands });
}
writeJSON(cachePath, cache);
const all = [...dinnerLines, ...dayMealLines, ...extraLines, ...staples, ...essentialLines];
for (const l of all) { const k = cost(l); l.line_total = k.total; l.shelf_total = k.shelfTotal; l.short = shortName(l.title); }
const mixedSaved = applyMixedOffers(all);          // "Any 2 for £5" across different products in the basket
if (mixedSaved) console.log(`Mixed offers ("any 2 for...") save another £${mixedSaved.toFixed(2)}`);
const tot = a => r2(a.reduce((t, l) => t + l.line_total, 0));
const mealCosts = Object.fromEntries(DAYS.map(d => [d, 0]));
for (const l of dinnerLines) {
  const total = l.line_total;
  const req = Object.values(l.byDay).reduce((a, b) => a + b, 0) || 1;
  for (const [d, q] of Object.entries(l.byDay)) mealCosts[d] = r2(mealCosts[d] + total * (q / req));
}
// what each night's kids' tea costs (its share of the lines it uses)
const kidsTeaCosts = {};
for (const l of dinnerLines.filter(x => x.kidsByDay)) {
  const req = Object.values(l.byDay || {}).reduce((a, b) => a + b, 0) || 1;
  for (const [d, q] of Object.entries(l.kidsByDay)) kidsTeaCosts[d] = r2((kidsTeaCosts[d] || 0) + l.line_total * (q / req));
}
const dinners = tot(dinnerLines), extrasTotal = tot(extraLines), stp = tot(staples), essTotal = tot(essentialLines), dmTotal = tot(dayMealLines);
const foodBudget = c.weekly_budget_gbp - c.extras_allowance_gbp;
// breakfast and lunch have their own budget on top; essentials sit outside the budget
const food = r2(dinners + stp), budgeted = r2(food + extrasTotal + dmTotal), total = r2(budgeted + essTotal);
const shelf = r2(shelfSum(dinnerLines) + shelfSum(dayMealLines) + shelfSum(extraLines) + shelfSum(staples) + shelfSum(essentialLines));
const dmCosts = { breakfast: 0, lunch: 0 };
for (const l of dayMealLines) { const f = l.dm_for || []; for (const k of f) dmCosts[k] = r2(dmCosts[k] + l.line_total / f.length); }

console.log(`\n(shop: ${SHOP.name})\n=== DINNER INGREDIENTS ===`);
for (const l of dinnerLines) console.log(`${l.qty} x ${l.title}${l.fav ? "  [fav]" : ""}  £${l.line_total.toFixed(2)}${l.clubcard ? `   [${l.cc && l.cc.clubcard ? SHOP.card : "Offer"}: ` + l.clubcard + "]" : ""}\n      for: ${l.for}   (searched: ${l.term})`);
console.log("\n=== EXTRAS (snacks & drinks) ===");
for (const l of extraLines) console.log(`${l.qty} x ${l.title}${l.fav ? "  [fav]" : ""}  £${l.line_total.toFixed(2)}${l.rotating ? "   (this week's pick)" : "   (every week)"}`);
if (dropped.length) console.log(`  (dropped to stay within £${allowance}: ${dropped.join("; ")})`);
console.log("\n=== STAPLES ===");
for (const l of staples) console.log(`${l.qty} x ${l.title}  £${l.line_total.toFixed(2)}${l.real_price ? "" : "  (estimated)"}`);
if (dayMealLines.length) { console.log(`\n=== BREAKFAST & LUNCH (own budget £${DM_BUDGET.total}) ===`); for (const l of dayMealLines) console.log(`${l.qty} x ${l.title}  £${l.line_total.toFixed(2)}   (${l.for})${l.cheaper_pick ? "   (cheaper pick, to stay in budget)" : ""}`); }
if (essentialLines.length) { console.log("\n=== ESSENTIALS (outside the budget) ==="); for (const l of essentialLines) console.log(`${l.qty} x ${l.title}  £${l.line_total.toFixed(2)}${l.christmas ? "   (Christmas dinner)" : ""}`); }
if (cupboardUsed.length) console.log("\n=== FROM THE CUPBOARD (not bought) ===\n" + cupboardUsed.map(x => `  - ${x.item} (${x.day})`).join("\n"));
if (missing.length) { console.log("\n=== NOT FOUND (needs a look) ==="); missing.forEach(m => console.log("  - " + m.term)); }
console.log(`\nDinners £${dinners.toFixed(2)} + staples £${stp.toFixed(2)} = food £${food.toFixed(2)} (budget £${foodBudget})   + extras £${extrasTotal.toFixed(2)} (budget £${allowance})${DMX ? `   + ${DM ? "breakfast & lunch" : "kids' lunch"} £${dmTotal.toFixed(2)} (budget £${DM_BUDGET.total})` : ""}   = £${budgeted.toFixed(2)}${essTotal ? `   + essentials £${essTotal.toFixed(2)} = £${total.toFixed(2)}` : ""}`);
console.log(`Offers save £${r2(shelf - total).toFixed(2)} (shelf price £${shelf.toFixed(2)})`);
console.log("Per dinner: " + DAYS.map(d => `${d} £${mealCosts[d].toFixed(2)}`).join(", "));

const preview = {
  version: 2, shop: SHOP.id, week_start: plan.week_start || null, weekKey, generated_at: new Date().toISOString(),
  dinnerLines, dayMealLines, extraLines, staples, essentialLines, missing, cupboardUsed, dropped, mealCosts, waste,
  kidsTeaCosts: Object.keys(kidsTeaCosts).length ? kidsTeaCosts : undefined,
  totals: { dinners, staples: stp, food, extras: extrasTotal, daymeals: dmTotal, budgeted, essentials: essTotal, total, shelf, savings: r2(shelf - total), waste_saved: r2(waste.reduce((t, w) => t + w.saved, 0)) },
  budget: { food: foodBudget, extras: allowance, ...(DMX ? { daymeals: DM_BUDGET.total, breakfast: DM_BUDGET.breakfast, lunch: DM_BUDGET.lunch } : {}) },
  daymeal_costs: DMX ? dmCosts : undefined, daymeal_cheaper_picks: dmSwitched || undefined, overBy: r2(food - foodBudget),
};
// ---------- 4b. order check: every dinner has what it needs (the products found, not just the search words) ----------
const breadOK = !allergyHits("burger buns", DIETX).length && !allergyHits("burger buns", ALLERGY).length;
const runCheck = () => {
  preview.order_check = orderCheck(plan, preview, { breadOK });
  const oc = preview.order_check;
  console.log(`\n=== ORDER CHECK ===\n${oc.ok ? `All ${oc.checked} dinners have what they need.` : oc.problems.map(p => "  ! " + problemText(p)).join("\n")}`);
};
runCheck();
writeJSON(DATA + "basket-preview.json", preview);

// ---------- 5. make the basket match (only with --fill) ----------
if (!FILL) { console.log("\n(Preview only. Nothing was added to your basket. Add --fill to fill it.)"); process.exit(0); }
if (c.fill_mode === "list") { console.log(`\nList mode: the ${SHOP.name} basket was not touched.`); process.exit(0); }

// Safety limits cover the planned shop; essentials have their own cap because they're tapped in by hand.
const items = all.filter(l => !l.essential).reduce((t, l) => t + l.qty, 0);
const essItems = essentialLines.filter(l => !l.christmas).reduce((t, l) => t + l.qty, 0);
const xmasItems = essentialLines.filter(l => l.christmas).reduce((t, l) => t + l.qty, 0), maxXmas = c.christmas_max_items || 80;
const maxItems = (c.max_items || 70) + (DMX ? (c.daymeal_max_items || 40) : 0), maxEss = c.essentials_max_items || 30;
if (items > maxItems) { console.error(`\nSTOP: ${items} items is over the ${maxItems} item safety limit.`); process.exit(1); }
if (essItems > maxEss) { console.error(`\nSTOP: ${essItems} essentials is over the ${maxEss} item safety limit.`); process.exit(1); }
if (xmasItems > maxXmas) { console.error(`\nSTOP: ${xmasItems} Christmas dinner items is over the ${maxXmas} item safety limit.`); process.exit(1); }
if (budgeted > (c.weekly_budget_gbp + DM_BUDGET.total) * 1.15) { console.error(`\nSTOP: £${budgeted.toFixed(2)} is more than 15% over the £${r2(c.weekly_budget_gbp + DM_BUDGET.total)} budget.`); process.exit(1); }
if (missing.length) console.log(`\nNote: ${missing.length} item(s) were not found and will be skipped.`);

const ownedPath = DATA + "basket-owned.json";
const ownedFile = readJSON(ownedPath, { skus: [] }) || {};
const owned = new Set((shop().id === (ownedFile.shop || "tesco") ? ownedFile.skus || [] : []).map(String));   // lines we put in this shop's basket
const ours = new Set([...owned, ...all.flatMap(l => (l.cands || [l]).map(x => String(x.sku)))]);
const before = basketeer("basket", "get");
const inBasket = new Map((before.items || []).map(i => [String(i.sku), Number(i.quantity)]));
const offSkus = new Set((before.items || []).filter(i => i.available === false).map(i => String(i.sku)));   // in the basket, but not available for the slot
const foreign = (before.items || []).filter(i => !ours.has(String(i.sku)));
if (foreign.length) {
  console.error(`\nSTOP: your ${SHOP.name} basket contains items that are not part of this plan:`);
  foreign.forEach(i => console.error(`  ${i.quantity} x ${i.title || "product " + i.sku}`));
  console.error(`Remove them in ${SHOP.site} first and run again.`);
  process.exit(1);
}

console.log("\nUpdating basket...");
const chosen = new Map(), swapped = [], skipped = [];   // sku -> quantity we want in the basket
for (const l of all) {
  const options = l.cands && l.cands.length ? l.cands : [{ sku: l.sku, title: l.title, price: l.price, cc: l.cc }];
  let done = false;
  for (let i = 0; i < options.length && !done; i++) {
    const o = options[i];
    const sku = String(o.sku);
    const want = (chosen.get(sku) || 0) + l.qty;   // two search terms can land on the same product: add them up
    if (offSkus.has(sku) && i < options.length - 1) { console.log(`  unavailable for your slot: ${o.title}`); continue; }   // try the next match instead
    if (inBasket.get(sku) === want) { done = true; chosen.set(sku, want); console.log(`  ok  ${want} x ${o.title}`); }
    else {
      try {
        basketeer("basket", "set", sku, String(want));
        inBasket.set(sku, want);
        console.log(`  set ${want} x ${o.title}${i ? "   (substitute)" : ""}`);
        done = true; chosen.set(sku, want);
      } catch (e) {
        const msg = String(e.stderr || e.message);
        if (/Unavailable/i.test(msg)) { console.log(`  unavailable for your slot: ${o.title}`); continue; }
        console.log(`  FAILED (${msg.trim().split("\n")[0]}): ${o.title}`);
        break;
      }
    }
    if (done && i) {
      swapped.push(`${l.title}  ->  ${o.title}`);
      Object.assign(l, { fill_status: "substituted", wanted: l.title, sku: o.sku, title: o.title, price: o.price, cc: o.cc, clubcard: o.cc ? o.cc.text : null });
      const k = cost(l); l.line_total = k.total; l.shelf_total = k.shelfTotal; l.short = shortName(o.title);
    } else if (done) l.fill_status = "ok";
  }
  if (!done) { l.fill_status = "not_added"; skipped.push(`${l.qty} x ${l.title}   (for: ${l.for})`); }
}
for (const sku of owned) {
  if (!chosen.has(sku) && inBasket.has(sku)) {
    try { basketeer("basket", "remove", sku); console.log(`  removed sku ${sku} (no longer needed)`); } catch (e) { console.log(`  could not remove sku ${sku}`); }
  }
}
// ---------- 5b. basket proof: read the real basket back and check every product we set is there, by product number ----------
let after = basketeer("basket", "get");
let short = basketProof(chosen, after);
const proofN = chosen.size;
if (short.length) {
  console.log(`\nBasket proof: ${short.length} product(s) not in the ${SHOP.name} basket as asked, trying once more...`);
  const offNow = new Set((after.items || []).filter(i => i.available === false).map(i => String(i.sku)));
  for (const x of short) {
    if (!x.unavailable) { try { basketeer("basket", "set", x.sku, String(x.want)); } catch (e) { console.log(`  still FAILED: sku ${x.sku}`); } continue; }
    // not available for the slot: the next good match instead, like an unavailable product when it's first added
    for (const l of all.filter(l => String(l.sku) === x.sku)) {
      const alt = (l.cands || []).find(o => String(o.sku) !== x.sku && !offNow.has(String(o.sku)));
      if (!alt) continue;
      const altWant = (chosen.get(String(alt.sku)) || 0) + l.qty;
      try {
        basketeer("basket", "set", String(alt.sku), String(altWant));
        chosen.set(String(alt.sku), altWant);
        const left = (chosen.get(x.sku) || 0) - l.qty;
        if (left > 0) { basketeer("basket", "set", x.sku, String(left)); chosen.set(x.sku, left); } else { basketeer("basket", "remove", x.sku); chosen.delete(x.sku); }
        console.log(`  set ${altWant} x ${alt.title}   (substitute: ${l.title} isn't available for your slot)`);
        swapped.push(`${l.title}  ->  ${alt.title}`);
        Object.assign(l, { fill_status: "substituted", wanted: l.wanted || l.title, sku: alt.sku, title: alt.title, price: alt.price, cc: alt.cc, clubcard: alt.cc ? alt.cc.text : null });
        const k = cost(l); l.line_total = k.total; l.shelf_total = k.shelfTotal; l.short = shortName(alt.title);
      } catch (e) { console.log(`  substitute FAILED: ${alt.title}`); }
    }
  }
  after = basketeer("basket", "get");
  short = basketProof(chosen, after);
}
for (const x of short) {
  for (const l of all.filter(l => String(l.sku) === x.sku && l.fill_status !== "not_added")) {
    l.fill_status = "not_added";
    l.not_added_why = x.unavailable ? `${SHOP.name} says it's not available for your slot` : `${SHOP.name}'s basket didn't keep it (${x.have} of ${x.want} there)`;
    skipped.push(`${l.qty} x ${l.title}   (for: ${l.for}) - ${l.not_added_why}`);
  }
  if (!x.have) chosen.delete(x.sku);
}
preview.basket_proof = { at: new Date().toISOString(), checked: proofN, short };
console.log(short.length ? `Basket proof: ${short.length} product(s) missing from the real basket (listed under NOT ADDED).` : `Basket proof: all ${proofN} products are in the real ${SHOP.name} basket.`);
writeJSON(ownedPath, { shop: SHOP.id, skus: [...chosen.keys()], at: new Date().toISOString() });
// essentials the shop wouldn't take don't count towards what you'll pay
const essMissed = essentialLines.filter(l => l.fill_status === "not_added");
if (essMissed.length) {
  preview.totals.essentials = sum(essentialLines.filter(l => l.fill_status !== "not_added"));
  preview.totals.total = r2(preview.totals.budgeted + preview.totals.essentials);
  preview.totals.shelf = r2(preview.totals.shelf - shelfSum(essMissed));
  preview.totals.savings = r2(preview.totals.shelf - preview.totals.total);
}
// which essentials made it into the basket (so taps after checkout can go to next week instead)
writeJSON(DATA + "essentials-filled.json", { week: plan.week_start || null, at: new Date().toISOString(),
  items: Object.fromEntries(essentialLines.filter(l => !l.carried && !l.christmas && l.fill_status && l.fill_status !== "not_added").map(l => [l.essential_id, l.qty])) });
writeJSON(DATA + "basket-latest.json", { id: after.id, guidePrice: after.guidePrice, items: (after.items || []).map(i => ({ sku: i.sku, quantity: i.quantity })), at: new Date().toISOString() });
runCheck();                                         // again, now that the shop has answered
writeJSON(DATA + "basket-preview.json", preview);   // now with fill_status on each line
if (plan.week_start) {                                  // what this week's shop bought: next weeks' waste check and the price watch read it
  const bought = readJSON(DATA + "bought.json", { weeks: [] });
  const entry = { week_start: plan.week_start, at: new Date().toISOString(),
    items: all.filter(l => l.fill_status && l.fill_status !== "not_added" && !l.christmas).map(l => ({ sku: String(l.sku), title: l.title, term: l.term, qty: l.qty, price: l.price, unit: r2(cost(l).total / Math.max(1, l.qty)), group: l.essential ? "essential" : l.staple ? "staple" : l.extra ? "extra" : "meal" })) };
  bought.weeks = [...(bought.weeks || []).filter(w => w.week_start !== plan.week_start), entry].sort((a, b) => (a.week_start < b.week_start ? -1 : 1)).slice(-16);
  writeJSON(DATA + "bought.json", bought);
}
console.log(`\nBasket now has ${(after.items || []).length} lines, ${SHOP.name} guide price £${after.guidePrice} (our estimate £${total.toFixed(2)})`);
if (swapped.length) { console.log("\nSubstituted because first choice was unavailable:"); swapped.forEach(x => console.log("  " + x)); }
if (skipped.length) { console.log("\nNOT ADDED (check these by hand):"); skipped.forEach(x => console.log("  " + x)); }
const hist2 = readJSON(exHistPath, { weeks: [] });
const entry = { date: new Date().toISOString().slice(0, 10), weekKey, items: extraLines.filter(l => l.rotating).map(l => l.term), fixedItems: extraLines.filter(l => !l.rotating).map(l => l.term) };
if (hist2.weeks.length && (hist2.weeks.at(-1).weekKey === weekKey || hist2.weeks.at(-1).planStamp === weekKey)) hist2.weeks[hist2.weeks.length - 1] = entry; else hist2.weeks.push(entry);
writeJSON(exHistPath, hist2);
console.log(`\nNOT checked out - open ${SHOP.site} to choose a slot and pay.`);
