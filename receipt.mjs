// receipt.mjs - builds data/receipt-latest.json (the full receipt the kitchen page, Home Assistant and Alexa read).
// Usage: node receipt.mjs     (also used as a module by server.mjs)
import { fileURLToPath } from "node:url";
import {
  cfg, readJSON, writeJSON, DATA, DAYS, DAY_NAMES, headcount, dateForDay, londonISO, ratings, cupboard,
  r2, productLink, shortName, settings, hhmmToMins, minsToHHMM, mealMinutes, planConfig, THEMES,
} from "./lib.mjs";

export function buildReceipt() {
  const c = cfg();
  const plan = readJSON(DATA + "plan-latest.json");
  const preview = readJSON(DATA + "basket-preview.json");
  if (!plan || !preview) throw new Error("No plan or preview yet - run a weekly shop first.");
  const basket = readJSON(DATA + "basket-latest.json");
  const order = readJSON(DATA + "order-latest.json");
  const prev = readJSON(DATA + "receipt-latest.json");
  const rt = ratings(), votes = rt.votes || {}, kidsVotes = rt.kids || {};
  const recipes = readJSON(DATA + "recipes.json", { recipes: {} }).recipes || {};
  const pics = readJSON(DATA + "images.json", { images: {} }).images || {};     // filled by images.mjs
  const photos = readJSON(DATA + "photos.json", { photos: {} }).photos || {};   // photos of the cooked dinner
  const weekStart = plan.week_start || preview.week_start;
  const mode = c.fill_mode === "list" ? "list" : "basket";
  const thisOrder = order && order.week_start === weekStart ? order : null;
  const status = mode === "list" ? "list" : thisOrder ? thisOrder.status : "basket";

  const dateOf = d => (weekStart ? dateForDay(weekStart, d) : d);
  const subs = new Map(((thisOrder && thisOrder.substitutions) || []).map(s => [String(s.id), s]));
  const unav = new Set(((thisOrder && thisOrder.unavailable) || []).map(u => String(u.id)));

  const toItem = (l, group) => {
    // Clubcard price only when this quantity actually gets the deal (multi-buys need enough of them)
    const unitCC = l.line_total < l.shelf_total - 0.004 ? l.line_total / l.qty : null;
    const sku = String(l.sku);
    let st = l.fill_status === "not_added" ? "not_added" : "ok";
    if (subs.has(sku)) st = "substituted";
    if (unav.has(sku)) st = "unavailable";
    return {
      id: sku, name: l.title, short: l.short || shortName(l.title), qty: l.qty,
      price: l.price, clubcard_price: unitCC != null ? r2(unitCC) : null, clubcard_text: l.clubcard || null,
      line_total: l.line_total, group, meals: (l.days || []).map(dateOf), status: st,
      substitute: subs.has(sku) ? subs.get(sku).substitute_name || subs.get(sku).substitute : undefined,
      picked_instead_of: l.fill_status === "substituted" ? l.wanted : undefined,
      fav: !!l.fav, link: productLink(sku), estimated: l.staple && !l.real_price ? true : undefined,
      image: l.image || pics[sku] || null,
    };
  };
  const items = [
    ...preview.dinnerLines.map(l => toItem(l, "meal")),
    ...preview.staples.map(l => toItem(l, "staple")),
    ...preview.extraLines.map(l => toItem(l, "extra")),
    ...(preview.essentialLines || []).map(l => ({ ...toItem(l, l.carried ? "carried" : "essential"), essential_id: l.essential_id })),
  ];

  const del = c.delivery || { weekday: "Mon", start: "18:00", end: "19:00" };
  const delDate = weekStart ? dateForDay(weekStart, del.weekday || "Mon") : null;
  const st = settings();
  const tea = hhmmToMins(st.tea_time) ?? 17 * 60 + 30;
  const delEnd = hhmmToMins(del.end) ?? 19 * 60;
  // when to start cooking: tea time minus how long the dinner takes; on delivery day, not before the shop arrives
  const timing = (m, date) => {
    if (m.away) return { total_minutes: null, start_at: null, tea_at: null, delivery_day: date === delDate };
    const mins = mealMinutes(m, recipes[date]);
    let start = tea - mins, teaAt = tea;
    if (date === delDate) { start = Math.max(start, delEnd); teaAt = Math.max(tea, start + mins); }
    return { total_minutes: mins, start_at: minsToHHMM(start), tea_at: minsToHHMM(teaAt), delivery_day: date === delDate };
  };
  const cupByDay = {};
  for (const u of preview.cupboardUsed || []) (cupByDay[u.day] = cupByDay[u.day] || []).push(u.item);
  const meals = plan.meals.map((m, i) => {
    const day = m.day || DAYS[i % 7];
    const date = dateOf(day);
    const mine = preview.dinnerLines.filter(l => (l.days || []).includes(day));
    const h = headcount(planConfig(c, plan), day);
    const g = (plan.guests && plan.guests[day]) || null;
    const rec = recipes[date] && recipes[date].name === m.name ? recipes[date] : null;
    return {
      date, day: DAY_NAMES[day], dow: day, name: m.name, note: null, away: m.away || null,
      theme: m.theme && THEMES[m.theme] ? m.theme : null, theme_name: m.theme && THEMES[m.theme] ? THEMES[m.theme].name : null,
      guests: g && (g.adults || g.kids) ? g : null, recipe_subs: rec && rec.substitutions ? rec.substitutions.map(x => ({ ordered: shortName(x.ordered), substitute: shortName(x.substitute) })) : null,
      people: h.text, eaters: h.eaters, cook_minutes: m.cook_minutes || null,
      ingredients: [...mine.map(l => l.short || shortName(l.title)), ...(cupByDay[day] || []).map(x => `${x} (cupboard)`)],
      item_ids: mine.map(l => String(l.sku)), steps: m.steps || [],
      cost: preview.mealCosts ? preview.mealCosts[day] : null, rating: votes[date] || null, kids: kidsVotes[date] || null,
      has_recipe: !!(recipes[date] && recipes[date].name === m.name),
      ...timing(m, date),
      photo: photos[date] ? `/photos/${date}.jpg?v=${Date.parse(photos[date].at) || 0}` : null,
    };
  });

  meals.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));   // always Monday to Sunday
  const counted = items.filter(i => i.status !== "not_added");
  const t = preview.totals;
  const previous_meals = prev && prev.week_start && prev.week_start !== weekStart ? prev.meals : (prev && prev.previous_meals) || [];

  const receipt = {
    version: 2, generated_at: new Date().toISOString(), week_start: weekStart, mode, status,
    delivery: delDate ? { start: londonISO(delDate, del.start), end: londonISO(delDate, del.end) } : null,
    budget: preview.budget,
    totals: {
      dinners: t.dinners, staples: t.staples, food: t.food, extras: t.extras, essentials: t.essentials || 0,
      budgeted: t.budgeted != null ? t.budgeted : t.total, total: t.total,
      subtotal: t.shelf, clubcard_savings: t.savings,
      item_count: counted.reduce((s, i) => s + i.qty, 0), line_count: counted.length,
      guide_price: basket && basket.at && Date.parse(basket.at) >= Date.parse(preview.generated_at) - 6 * 3600e3 ? basket.guidePrice : null,
      over_budget_by: preview.overBy > 0.005 ? preview.overBy : 0,
      waste_saved: t.waste_saved || 0,
    },
    meals, previous_meals, items,
    settings: { tea_time: st.tea_time, start_nudge: st.start_nudge, freezer_reminder: st.freezer_reminder, freezer_time: st.freezer_time, alexa_timers: st.alexa_timers },
    missing: preview.missing || [],
    location: c.home_location && Number.isFinite(Number(c.home_location.lat)) ? { lat: Number(c.home_location.lat), lng: Number(c.home_location.lng) } : null,   // for the Auto theme's sunset
    cupboard: [...new Set((cupboard().items || []).map(i => i.name))],
    waste: (preview.waste || []).map(w => ({ ...w, short: shortName(w.title) })),
    cupboard_items: (cupboard().items || []).map(i => ({ name: i.name, place: i.place || null })),
    cupboard_places: cupboard().places || {},
    swaps: plan.swaps || [],
    basket_id: basket ? basket.id : null,
    order: thisOrder
      ? { number: thisOrder.number || null, placed_at: thisOrder.placed_at || null, checked_at: thisOrder.checked_at || null, total: thisOrder.total ?? null, substitutions: thisOrder.substitutions || [], unavailable: thisOrder.unavailable || [] }
      : { number: null, placed_at: null, checked_at: null, total: null, substitutions: [], unavailable: [] },
  };
  writeJSON(DATA + "receipt-latest.json", receipt);
  // spend history for the kitchen page's History tab: one entry per week, kept up to date
  if (weekStart && receipt.totals.total > 0) {
    const sp = readJSON(DATA + "spend.json", { weeks: {} });
    const charged = thisOrder && thisOrder.total != null ? thisOrder.total : null;
    sp.weeks[weekStart] = { total: charged ?? receipt.totals.total, food: receipt.totals.food, extras: receipt.totals.extras, essentials: receipt.totals.essentials,
      savings: receipt.totals.clubcard_savings || 0, waste_saved: receipt.totals.waste_saved || 0, budget: (preview.budget && preview.budget.food != null) ? r2(preview.budget.food + (preview.budget.extras || 0)) : null, status };
    const keys = Object.keys(sp.weeks).sort(); for (const k of keys.slice(0, -52)) delete sp.weeks[k];
    writeJSON(DATA + "spend.json", sp);
  }
  return receipt;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = buildReceipt();
  console.log(`Receipt for week ${r.week_start}: ${r.meals.length} dinners, ${r.totals.line_count} lines, £${r.totals.total.toFixed(2)} (${r.status})`);
}
