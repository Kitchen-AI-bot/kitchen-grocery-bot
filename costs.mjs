// costs.mjs - this week's cost breakdown, where to save, and the "coupons" (offers) for the kitchen page.
// Used by server.mjs for GET /api/costs. Reads data/basket-preview.json (what the shop costs), the plan,
// data/pricewatch-latest.json (your usual things on offer) and data/deals-latest.json (this week's deals).
import { readJSON, DATA, DAYS, DAY_NAMES, cfg, r2, shortName, lineCost, effectiveUnit, isOwnBrand, packSize, headcount, planConfig, dateForDay, SHOPS, shopId, settings } from "./lib.mjs";

// rough aisles for the breakdown (dinner ingredients only; the rest go by what they're for)
const AISLES = [
  ["Frozen", /\b(frozen|garden peas|oven chips|chips|wedges|fish fingers|ice cream|potato smiles|hash browns|yorkshire puddings)\b/i],
  ["Cupboard", /\b(chopped tomatoes|tinned|tin|passata|puree|purée|beans|chickpeas|lentils|sauce|stock|gravy|seasoning|spice|paste|rice|pasta|spaghetti|penne|fusilli|noodles|couscous|flour|oil|vinegar|soy|honey|sugar|jar|kit|coconut milk)\b/i],
  ["Meat, fish and protein", /\b(chicken|beef|steak|mince|lamb|pork|turkey|duck|fish|salmon|cod|haddock|prawns?|tuna|sausages?|burgers?|kievs?|nuggets?|dippers?|goujons?|bacon|ham|meatballs?|quorn|tofu|halloumi|scampi|gammon|chorizo)\b/i],
  ["Dairy and eggs", /\b(cheese|cheddar|mozzarella|parmesan|milk|cream|butter|yogh?urt|eggs?|cr[eè]me fra[iî]che|feta|paneer)\b/i],
  ["Bread and bakery", /\b(bread|wraps|tortillas?|buns|rolls|naan|pittas?|baguettes?|bagels?|garlic bread|pastry)\b/i],
  ["Fruit and veg", /\b(onions?|peppers?|carrots?|potato(es)?|tomato(es)?|lettuce|cucumber|garlic|mushrooms?|broccoli|sweetcorn|spinach|veg|vegetables?|salad|lemons?|limes?|avocados?|courgettes?|cabbage|leeks?|herbs|coriander|parsley|ginger|chillies|chilli|celery|cauliflower|beansprouts|spring onions?)\b/i],
];
const aisle = l => l.essential ? (l.carried ? "Carried over" : "Household") : l.staple ? "Staples" : l.extra ? "Snacks and drinks" : l.daymeal ? "Breakfast and lunch"
  : (AISLES.find(([, re]) => re.test(`${l.term || ""} ${l.title || ""}`)) || ["Other"])[0];

export function buildCosts() {
  const pv = readJSON(DATA + "basket-preview.json");
  const plan = readJSON(DATA + "plan-latest.json");
  if (!pv || !plan) return null;
  const c = cfg(), hc = planConfig(c, plan), SHOP = SHOPS[shopId(pv.shop)];
  const all = [...(pv.dinnerLines || []), ...(pv.dayMealLines || []), ...(pv.staples || []), ...(pv.extraLines || []), ...(pv.essentialLines || [])]
    .filter(l => l.fill_status !== "not_added");
  const t = pv.totals || {};

  // ---- items and aisles ----
  const items = all.map(l => {
    const saved = r2((l.shelf_total ?? l.line_total) - l.line_total);
    return { name: l.title, short: l.short || shortName(l.title), qty: l.qty, price: l.price, line_total: l.line_total, shelf_total: l.shelf_total ?? l.line_total,
      saved: saved > 0.004 ? saved : 0, offer: saved > 0.004 ? (l.mixed_offer || l.clubcard || null) : null, aisle: aisle(l), own: isOwnBrand(l.title, l.brand),
      for: l.staple ? "staple" : l.extra ? "snacks" : l.essential ? "household" : l.daymeal ? l.for : (l.days || []).join(", ") };
  }).sort((a, b) => b.line_total - a.line_total);
  const byAisle = {};
  for (const i of items) { const a = byAisle[i.aisle] || (byAisle[i.aisle] = { name: i.aisle, total: 0, items: 0, saved: 0 }); a.total = r2(a.total + i.line_total); a.items += i.qty; a.saved = r2(a.saved + i.saved); }

  // ---- dinners ----
  const dinners = DAYS.map(d => {
    const m = (plan.meals || []).find(x => x.day === d);
    if (!m || m.away) return null;
    const cost = r2((pv.mealCosts || {})[d] || 0), h = headcount(hc, d);
    return { day: d, date: plan.week_start ? dateForDay(plan.week_start, d) : null, name: m.name, cost, eaters: h.eaters, each: h.eaters ? r2(cost / h.eaters) : null };
  }).filter(Boolean);

  // ---- where to save ----
  const tips = [];
  const effOf = x => effectiveUnit(Number(x.price) || 0, x.cc || null);
  let saverTotal = 0;
  for (const l of all) {
    const a = l.alt;
    if (!a || l.essential) continue;
    const now = effOf(l), then = effOf(a);
    if (!(then < now - 0.009)) continue;
    const sa = packSize(a.title), sl = packSize(l.title);
    if (sa !== sl) continue;                                  // only like-for-like sizes
    const save = r2((now - then) * l.qty);
    if (save < 0.2) continue;
    saverTotal = r2(saverTotal + save);
    tips.push({ kind: isOwnBrand(a.title, a.brand) && !isOwnBrand(l.title, l.brand) ? "own_brand" : "cheaper", save,
      text: `Swap ${l.title} (${money(now)}) for ${a.title} (${money(then)})`, from: l.title, to: a.title });
  }
  for (const l of all) {                                     // offers you're one or two short of (long-life things only)
    const cc = l.cc, tiers = cc && (cc.tiers || (cc.multi ? [cc.multi] : []));
    if (!tiers || !tiers.length || l.mixed_offer) continue;
    const a = aisle(l);
    if (!["Cupboard", "Frozen", "Snacks and drinks", "Household", "Staples"].includes(a)) continue;
    const tier = tiers.filter(x => x.n > l.qty && x.n - l.qty <= 2).sort((x, y) => x.n - y.n)[0];
    if (!tier) continue;
    const extra = tier.n - l.qty, withDeal = lineCost(tier.n, l.price, cc).total, extraCost = r2(withDeal - l.line_total), alone = r2(extra * l.price);
    if (!(extraCost < alone - 0.1)) continue;
    tips.push({ kind: "near_offer", save: r2(alone - extraCost), text: `${extra} more ${l.title} gets "${cc.text}": the extra ${extra > 1 ? "ones" : "one"} ${extraCost < 0.005 ? (extra > 1 ? "are" : "is") + " free" : (extra > 1 ? "cost " : "costs ") + money(extraCost)} (${money(alone)} on ${extra > 1 ? "their" : "its"} own)`, from: l.title });
  }
  tips.sort((a, b) => b.save - a.save);

  // ---- coupons: offers in the basket, and on things you usually buy ----
  const inBasket = items.filter(i => i.offer).map(i => ({ name: i.name, offer: i.offer, saved: i.saved })).sort((a, b) => b.saved - a.saved);
  const pw = readJSON(DATA + "pricewatch-latest.json", {}) || {};
  const buying = new Set(all.map(l => String(l.sku)));
  const usual = [...(pw.fav_offers || []), ...((pw.usual || []).filter(u => u.offer && u.unit != null && u.unit < u.now - 0.004).map(u => ({ sku: u.sku, title: u.title, was: u.now, now: u.unit, saving: r2(u.now - u.unit), offer: u.offer })))]
    .filter(o => !buying.has(String(o.sku))).filter((o, i, arr) => arr.findIndex(x => String(x.sku) === String(o.sku)) === i)
    .map(o => ({ name: o.title, offer: o.offer, was: o.was, now: o.now, saving: o.saving })).slice(0, 10);
  const dl = readJSON(DATA + "deals-latest.json", {}) || {};
  const deals = (dl.deals || []).filter(d => !buying.has(String(d.sku))).map(d => ({ name: d.title, offer: d.deal, was: d.shelf, now: d.unit_after, saving_pct: d.saving_pct })).slice(0, 10);

  return {
    week_start: pv.week_start, shop: { id: SHOP.id, name: SHOP.name, card: SHOP.card }, brands: settings().brands || "mixed",
    totals: { total: t.total, shelf: t.shelf, offers_saved: t.savings || 0, waste_saved: t.waste_saved || 0, food: t.food, extras: t.extras, essentials: t.essentials || 0,
      daymeals: t.daymeals || 0, budget_daymeals: pv.budget && pv.budget.daymeals || 0, breakfast: pv.daymeal_costs ? pv.daymeal_costs.breakfast : 0, lunch: pv.daymeal_costs ? pv.daymeal_costs.lunch : 0,
      budget_food: pv.budget && pv.budget.food, budget_extras: pv.budget && pv.budget.extras, own_brand_share: items.length ? Math.round((items.filter(i => i.own).length / items.length) * 100) : 0 },
    dinners, aisles: Object.values(byAisle).sort((a, b) => b.total - a.total), items,
    tips: tips.slice(0, 12), saver_total: saverTotal,
    coupons: { in_basket: inBasket, usual, deals },
  };
}
const money = n => "£" + Number(n || 0).toFixed(2);
