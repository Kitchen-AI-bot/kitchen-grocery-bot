// receipt.mjs - builds data/receipt-latest.json (the full receipt the kitchen page, Home Assistant and Alexa read).
// Usage: node receipt.mjs     (also used as a module by server.mjs)
import { fileURLToPath } from "node:url";
import {
  cfg, readJSON, writeJSON, DATA, DAYS, DAY_NAMES, headcount, dateForDay, londonISO, ratings, cupboard,
  r2, productLink, shortName, settings, hhmmToMins, minsToHHMM, mealMinutes, planConfig, THEMES, dinnerHeadcount,
  allergyList, allergyHits, ALLERGENS, trafficLights, RI, NUTRI_KEYS, mealPicKey, SHOPS, shopId, dietList, SPICE, spiceLevel, carbInfo,
  weekDelivery,
} from "./lib.mjs";
import { VERSION } from "./version.mjs";
import { priceStats } from "./pricewatch.mjs";
import { dayMealsOn, dayMealBudget } from "./daymeals.mjs";
import { orderCheck } from "./mealcheck.mjs";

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
  const mealPics = readJSON(DATA + "meal-pics.json", { pics: {} }).pics || {};   // AI pictures of each dinner (mealpics.mjs)
  const ALLERGY = allergyList(settings());
  const weekStart = plan.week_start || preview.week_start;
  const mode = c.fill_mode === "list" ? "list" : "basket";
  const thisOrder = order && order.week_start === weekStart ? order : null;
  const status = mode === "list" ? "list" : thisOrder ? thisOrder.status : "basket";
  const SHOP = SHOPS[shopId(preview.shop)];          // the shop this week was priced at (Tesco or Sainsbury's)
  const CARBS_ON = settings().carbs === true;          // carb counting (Settings)
  const priceStore = (readJSON(DATA + "prices.json", { items: {} }) || {}).items || {};   // price history (pricewatch.mjs)

  // a weekday in this week -> its date; "Spare1"... (a dinner left over when the delivery moved later) -> null
  const dateOf = d => (!DAYS.includes(d) ? null : weekStart ? dateForDay(weekStart, d) : d);
  const subs = new Map(((thisOrder && thisOrder.substitutions) || []).map(s => [String(s.id), s]));
  const unav = new Set(((thisOrder && thisOrder.unavailable) || []).map(u => String(u.id)));

  const toItem = (l, group) => {
    // Clubcard price only when this quantity actually gets the deal (multi-buys need enough of them)
    const unitCC = l.line_total < l.shelf_total - 0.004 ? l.line_total / l.qty : null;
    const sku = String(l.sku);
    const ps = priceStats(priceStore[sku], weekStart, l.qty ? l.line_total / l.qty : null);   // against this product's own price history
    let st = l.fill_status === "not_added" ? "not_added" : "ok";
    if (subs.has(sku)) st = "substituted";
    if (unav.has(sku)) st = "unavailable";
    return {
      id: sku, name: l.title, short: l.short || shortName(l.title), qty: l.qty,
      price: l.price, clubcard_price: unitCC != null ? r2(unitCC) : null, clubcard_text: l.clubcard || null,
      line_total: l.line_total, group, meals: (l.days || []).map(dateOf).filter(Boolean), status: st,
      spare: (l.days || []).some(d => /^Spare/.test(d)) ? true : undefined,
      substitute: subs.has(sku) ? subs.get(sku).substitute_name || subs.get(sku).substitute : undefined,
      picked_instead_of: l.fill_status === "substituted" ? l.wanted : undefined,
      fav: !!l.fav, link: productLink(sku, l.title, l.link, SHOP.id), estimated: l.staple && !l.real_price ? true : undefined,
      image: l.image || pics[sku] || null,
      allergy: ALLERGY.length && allergyHits(l.title, ALLERGY).length ? allergyHits(l.title, ALLERGY) : undefined,
      offer: l.mixed_offer || undefined,
      usual: ps ? ps.usual : undefined, price_basis: ps && (ps.cheaper_pct || ps.dearer_pct) ? ps.basis : undefined,
      cheaper_pct: ps && ps.cheaper_pct ? ps.cheaper_pct : undefined, dearer_pct: ps && ps.dearer_pct ? ps.dearer_pct : undefined,
      price_weeks: ps ? ps.weeks : 0,
    };
  };
  const items = [
    ...preview.dinnerLines.map(l => toItem(l, "meal")),
    ...(preview.dayMealLines || []).map(l => ({ ...toItem(l, "daymeal"), for: l.for, cheaper_pick: l.cheaper_pick || undefined })),
    ...preview.staples.map(l => toItem(l, "staple")),
    ...preview.extraLines.map(l => toItem(l, "extra")),
    ...(preview.essentialLines || []).map(l => ({ ...toItem(l, l.carried ? "carried" : l.christmas ? "christmas" : "essential"), essential_id: l.essential_id })),
  ];

  const del = weekDelivery(c, weekStart);                 // the usual slot, or the one the order was moved to in the shop's app
  const delDate = weekStart ? del.date : null;
  const started = readJSON(DATA + "tea-started.json", {}) || {};   // Cook now: when tea was started, and when it'll be ready
  const st = settings();
  const tea = hhmmToMins(st.tea_time) ?? 17 * 60 + 30;
  const delEnd = hhmmToMins(del.end) ?? 19 * 60;
  // when to start cooking: tea time minus how long the dinner takes; on delivery day, not before the shop arrives
  const timing = (m, date) => {
    if (m.away) return { total_minutes: null, start_at: null, tea_at: null, delivery_day: date === delDate };
    const mins = mealMinutes(m, recipes[date]);
    const go = started[date] && started[date].name === m.name ? started[date] : null;
    if (go) return { total_minutes: go.minutes || mins, start_at: go.start, tea_at: go.ready_at, delivery_day: date === delDate, started_at: go.started_at };
    let start = tea - mins, teaAt = tea;
    if (date === delDate) { start = Math.max(start, delEnd); teaAt = Math.max(tea, start + mins); }
    return { total_minutes: mins, start_at: minsToHHMM(start), tea_at: minsToHHMM(teaAt), delivery_day: date === delDate };
  };
  const KL = settings().kids_lunch === true && plan.kids_lunch ? plan.kids_lunch : null;
  const cupByDay = {};
  const kidsCupByDay = {};
  for (const u of preview.cupboardUsed || []) { const t = u.kids ? kidsCupByDay : cupByDay; (t[u.day] = t[u.day] || []).push(u.item); }
  const meals = plan.meals.map((m, i) => {
    const day = m.day || DAYS[i % 7];
    const date = dateOf(day);
    const kq = l => (l.kidsByDay && l.kidsByDay[day]) || 0, aq = l => ((l.byDay && l.byDay[day]) || l.qty) - kq(l);
    const all = preview.dinnerLines.filter(l => (l.days || []).includes(day));
    const mine = all.filter(l => aq(l) > 0), kidsLines = all.filter(l => kq(l) > 0);   // the adults' dinner and the kids' tea
    const h = dinnerHeadcount(planConfig(c, plan), day, m);
    const g = (plan.guests && plan.guests[day]) || null;
    const rec = recipes[date] && recipes[date].name === m.name ? recipes[date] : null;
    return {
      date, day: DAY_NAMES[day], dow: day, name: m.name, note: null, away: m.away || null, christmas: m.christmas ? true : undefined,
      leftovers_of: m.leftovers_of ? { dow: m.leftovers_of, day: DAY_NAMES[m.leftovers_of], date: dateOf(m.leftovers_of), name: null } : null,
      double_for: m.double_for || m.double_lunch ? { dow: m.double_for || m.double_lunch, day: DAY_NAMES[m.double_for || m.double_lunch], date: dateOf(m.double_for || m.double_lunch), meal: m.double_for ? "dinner" : "lunch" } : null,
      theme: m.theme && THEMES[m.theme] ? m.theme : null, theme_name: m.theme && THEMES[m.theme] ? THEMES[m.theme].name : null,
      guests: g && (g.adults || g.kids) ? g : null, recipe_subs: rec && rec.substitutions ? rec.substitutions.map(x => ({ ordered: shortName(x.ordered), substitute: shortName(x.substitute) })) : null,
      people: h.text, eaters: h.eaters, cook_minutes: m.cook_minutes || null,
      site: m.site || (rec && rec.from_site) || null, cookbook: m.cookbook || undefined,          // picked from a recipe website (Recipes tab)
      ingredients: [...mine.map(l => l.short || shortName(l.title)), ...(cupByDay[day] || []).map(x => `${x} (cupboard)`)],
      item_ids: mine.map(l => String(l.sku)), steps: m.steps || [],
      cost: preview.mealCosts ? preview.mealCosts[day] : null, rating: votes[date] || null, kids: kidsVotes[date] || null,
      has_recipe: !!(recipes[date] && recipes[date].name === m.name),
      ...timing(m, date),
      photo: photos[date] ? `/photos/${date}.jpg?v=${Date.parse(photos[date].at) || 0}` : null,
      picture: !m.away && mealPics[mealPicKey(m.name)] ? `/meal-pics/${mealPics[mealPicKey(m.name)].file}?v=${Date.parse(mealPics[mealPicKey(m.name)].at) || 0}` : null,
      hc: { adults: h.adults, kids: h.kids, toddlers: h.toddlers },
      nutrition: rec && rec.recipe && rec.recipe.nutrition ? rec.recipe.nutrition : null,
      lights: rec && rec.recipe && rec.recipe.nutrition ? trafficLights(rec.recipe.nutrition) : null,
      carbs: CARBS_ON && rec && rec.recipe && rec.recipe.nutrition ? carbInfo(rec.recipe.nutrition) : undefined,
      air_fryer: rec && rec.recipe && rec.recipe.air_fryer && rec.recipe.air_fryer.suitable ? (rec.recipe.air_fryer.main ? "only" : "option") : null,
      five_a_day: rec && rec.recipe && rec.recipe.fruit_veg_portions != null ? rec.recipe.fruit_veg_portions : null,
      contains: rec && rec.recipe && rec.recipe.allergens ? rec.recipe.allergens.map(k => ALLERGENS[k] ? ALLERGENS[k].name : k) : null,
      allergy_warning: rec && rec.recipe && ALLERGY.length ? (() => {
        const hit = new Set();
        for (const a of ALLERGY) if ((rec.recipe.allergens || []).includes(a.key)) hit.add(a.name);
        for (const i of rec.recipe.ingredients || []) for (const n of allergyHits(i.item, ALLERGY)) hit.add(n);
        return hit.size ? [...hit] : null;
      })() : null,
      label_checks: rec && rec.recipe && (rec.recipe.label_checks || []).length ? rec.recipe.label_checks : null,
      // Settings → Household → Kids' lunch: that day's kids' lunch (bought with breakfast and lunch, on the lunch budget)
      kids_lunch: KL && KL[day] ? { name: KL[day].name, kids: KL[day].kids || null,
        items: (KL[day].items || []).map(i => { const l = (preview.dayMealLines || []).find(x => x.kids_lunch && String(x.term).toLowerCase() === String(i.search_term).toLowerCase()); return l ? l.short || shortName(l.title) : i.search_term; }) } : null,
      kids_tea: m.kids_tea && !m.away ? { name: m.kids_tea.name, kids: h.kids_tea || m.kids_tea.kids || null,
        items: [...kidsLines.map(l => l.short || shortName(l.title)), ...(kidsCupByDay[day] || []).map(x => `${x} (cupboard)`)], item_ids: kidsLines.map(l => String(l.sku)),
        cost: preview.kidsTeaCosts && preview.kidsTeaCosts[day] != null ? preview.kidsTeaCosts[day] : null } : null,
    };
  });

  meals.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));   // always Monday to Sunday
  // spare dinners: the delivery moved later, so the week had more dinners than nights after it. The shopping still comes.
  const spareRecs = readJSON(DATA + "recipes.json", { spare: {} }).spare || {};
  const spare = (plan.spare || []).map(m => {
    const key = m.day, all = preview.dinnerLines.filter(l => (l.days || []).includes(key));
    const kq = l => (l.kidsByDay && l.kidsByDay[key]) || 0, aq = l => ((l.byDay && l.byDay[key]) || l.qty) - kq(l);
    const mine = all.filter(l => aq(l) > 0), kidsLines = all.filter(l => kq(l) > 0);
    const rec = spareRecs[key] && spareRecs[key].name === m.name ? spareRecs[key] : null;
    return {
      key, name: m.name, from: m.spare_from ? { dow: m.spare_from, day: DAY_NAMES[m.spare_from], date: dateOf(m.spare_from) } : null,
      people: m.spare_people || null, cook_minutes: m.cook_minutes || null, steps: m.steps || [],
      ingredients: [...mine.map(l => l.short || shortName(l.title)), ...(cupByDay[key] || []).map(x => `${x} (cupboard)`)], item_ids: mine.map(l => String(l.sku)),
      cost: preview.mealCosts ? preview.mealCosts[key] ?? null : null, has_recipe: !!rec, leftovers: !!m.leftovers_of || undefined,
      picture: mealPics[mealPicKey(m.name)] ? `/meal-pics/${mealPics[mealPicKey(m.name)].file}?v=${Date.parse(mealPics[mealPicKey(m.name)].at) || 0}` : null,
      kids_tea: m.kids_tea ? { name: m.kids_tea.name, items: kidsLines.map(l => l.short || shortName(l.title)), item_ids: kidsLines.map(l => String(l.sku)) } : null,
    };
  });
  // a leftovers night: the same dinner again, so its picture, nutrition and allergens come from the night it was cooked
  for (const m of meals) if (m.leftovers_of) {
    const a = meals.find(x => x.dow === m.leftovers_of.dow && !x.away);
    if (!a) continue;
    m.leftovers_of.name = a.name;
    for (const k of ["nutrition", "lights", "carbs", "five_a_day", "contains", "allergy_warning", "label_checks", "picture"]) if (m[k] == null && a[k] != null) m[k] = a[k];
  }
  // this week's dinners, per person: an adult eats a full portion, a child about three quarters
  const cookedN = meals.filter(m => !m.away);
  const withN = cookedN.filter(m => m.nutrition);
  const sumN = (list, f) => Object.fromEntries(NUTRI_KEYS.map(k => [k, Math.round(list.reduce((t, m) => t + (m.nutrition[k] || 0) * f, 0) * 10) / 10]));
  const adultMeals = withN.filter(m => m.hc.adults > 0), childMeals = withN.filter(m => m.hc.kids > 0);
  const adultWeek = adultMeals.length ? sumN(adultMeals, 1) : null;
  const nutrition = withN.length ? {
    dinners: withN.length, cooked: cookedN.length, adult_dinners: adultMeals.length, child_dinners: childMeals.length,
    adult: adultWeek, child: childMeals.length ? sumN(childMeals, 0.75) : null,
    adult_avg: adultMeals.length ? Object.fromEntries(NUTRI_KEYS.map(k => [k, Math.round((adultWeek[k] / adultMeals.length) * 10) / 10])) : null,
    ri_week: Object.fromEntries(NUTRI_KEYS.map(k => [k, RI[k] * 7])),
    adult_pct: adultWeek ? Object.fromEntries(NUTRI_KEYS.map(k => [k, Math.round((adultWeek[k] / (RI[k] * 7)) * 100)])) : null,
    high: Object.fromEntries(["fat_g", "saturates_g", "sugars_g", "salt_g"].map(k => [k, withN.filter(m => m.lights && m.lights[k] === "high").length])),
  } : null;
  const counted = items.filter(i => i.status !== "not_added");
  // breakfast and lunch (Settings): the week's plan, its budget and what it cost
  const dmf = readJSON(DATA + "daymeals-latest.json");
  const dmOn = dayMealsOn() && dmf && dmf.week_start === weekStart;
  const dmMeal = m => { const date = dateOf(m.day); return { ...m, date, dow: m.day, day: DAY_NAMES[m.day], carbs: CARBS_ON && m.carbs_g ? carbInfo({ carbs_g: m.carbs_g }) : undefined }; };
  const day_meals = dmOn ? {
    on: true, budget: preview.budget && preview.budget.daymeals != null ? { breakfast: preview.budget.breakfast || 0, lunch: preview.budget.lunch || 0, total: preview.budget.daymeals } : dayMealBudget(),
    costs: { breakfast: (preview.daymeal_costs || {}).breakfast || 0, lunch: (preview.daymeal_costs || {}).lunch || 0, total: preview.totals.daymeals || 0 },
    styles: dmf.styles || null, breakfasts: (dmf.breakfasts || []).map(dmMeal), lunches: (dmf.lunches || []).map(dmMeal),
    priced: !!preview.dayMealLines, cheaper_picks: preview.daymeal_cheaper_picks || 0,
  } : { on: dayMealsOn(), pending: dayMealsOn() };
  // a leftovers lunch is the night before's dinner again (its name follows a swap)
  if (day_meals.on && day_meals.lunches) for (const l of day_meals.lunches) if (l.leftover_of) {
    const a = meals.find(x => x.dow === l.leftover_of && !x.away);
    if (a) { l.name = "Leftover " + a.name; if (a.nutrition) l.kcal = Math.round(a.nutrition.kcal); if (a.five_a_day != null) l.fruit_veg = a.five_a_day; }
  }
  // each day as a whole (adult portions): dinner, plus breakfast and lunch when they're planned
  const KCAL_DAY = 2000;
  for (const m of meals) {
    if (m.away) continue;
    const b = day_meals.on && day_meals.breakfasts ? day_meals.breakfasts.find(x => x.date === m.date) : null;
    const l = day_meals.on && day_meals.lunches ? day_meals.lunches.find(x => x.date === m.date) : null;
    const dk = m.nutrition ? Math.round(m.nutrition.kcal) : null;
    if (dk == null && !b && !l) continue;
    const kcal = (dk || 0) + (b ? b.kcal || 0 : 0) + (l ? l.kcal || 0 : 0);
    const fv = (m.five_a_day || 0) + (b ? b.fruit_veg || 0 : 0) + (l ? l.fruit_veg || 0 : 0);
    m.day_totals = { kcal_adult: kcal, kcal_child: Math.round(kcal * 0.75), pct_adult: Math.round((kcal / KCAL_DAY) * 100), fruit_veg: Math.round(fv * 2) / 2,
      whole_day: !!(b && l && dk != null), parts: { breakfast: b ? b.kcal || 0 : null, lunch: l ? l.kcal || 0 : null, dinner: dk } };
  }
  const withDay = meals.filter(m => m.day_totals);
  const daily = withDay.length ? { days: withDay.length, whole_days: withDay.filter(m => m.day_totals.whole_day).length, kcal_guide: KCAL_DAY,
    avg_kcal_adult: Math.round(withDay.reduce((t, m) => t + m.day_totals.kcal_adult, 0) / withDay.length),
    avg_fruit_veg: Math.round((withDay.reduce((t, m) => t + m.day_totals.fruit_veg, 0) / withDay.length) * 2) / 2 } : null;
  const t = preview.totals;
  const previous_meals = prev && prev.week_start && prev.week_start !== weekStart ? prev.meals : (prev && prev.previous_meals) || [];

  const receipt = {
    version: 2, generated_at: new Date().toISOString(), week_start: weekStart, mode, status,
    shop: { id: SHOP.id, name: SHOP.name, card: SHOP.card },
    delivery: delDate ? { start: londonISO(delDate, del.start), end: londonISO(delDate, del.end),
      moved: del.moved ? { was: del.was ? { start: londonISO(del.was.date, del.was.start), end: londonISO(del.was.date, del.was.end) } : null, usual: del.usual } : undefined } : null,
    spare,
    budget: preview.budget,
    totals: {
      dinners: t.dinners, staples: t.staples, food: t.food, extras: t.extras, essentials: t.essentials || 0, daymeals: t.daymeals || 0,
      budgeted: t.budgeted != null ? t.budgeted : t.total, total: t.total,
      subtotal: t.shelf, clubcard_savings: t.savings, offer_savings: t.savings,
      item_count: counted.reduce((s, i) => s + i.qty, 0), line_count: counted.length,
      manual_lines: Object.keys(preview.manual || {}).length,
      guide_price: basket && basket.at && Date.parse(basket.at) >= Date.parse(preview.generated_at) - 6 * 3600e3 ? basket.guidePrice : null,
      over_budget_by: preview.overBy > 0.005 ? preview.overBy : 0,
      waste_saved: t.waste_saved || 0,
    },
    app_version: VERSION,
    meals, previous_meals, items, nutrition, day_meals, daily,
    allergies: ALLERGY.map(a => a.name),
    diets: dietList().map(d => d.name),
    spice: spiceLevel() != null ? SPICE[spiceLevel()].name : null,
    carbs_on: CARBS_ON,
    settings: { tea_time: st.tea_time, start_nudge: st.start_nudge, freezer_reminder: st.freezer_reminder, freezer_time: st.freezer_time, alexa_timers: st.alexa_timers },
    missing: preview.missing || [],
    // the order check: anything a dinner needs that isn't coming, and the last time the real basket was checked
    order_check: (() => {
      const oc = orderCheck(plan, preview, { breadOK: !allergyHits("burger buns", ALLERGY).length && !dietList().some(d => /keto|paleo|gluten/i.test(d.name)) });
      const live = readJSON(DATA + "ordercheck-live.json");
      const proof = live && live.week === weekStart && (!preview.basket_proof || live.at > preview.basket_proof.at) ? { ...live, live: true } : preview.basket_proof || null;
      const short = proof && proof.live && mode === "basket" ? proof.short || [] : [];   // straight after a fill these are already "not added" lines
      return { ...oc, ok: oc.ok && !short.length, proof: proof ? { at: proof.at, checked: proof.checked, live: !!proof.live, short } : null };
    })(),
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
    sp.weeks[weekStart] = { total: charged ?? receipt.totals.total, food: receipt.totals.food, extras: receipt.totals.extras, essentials: receipt.totals.essentials, daymeals: receipt.totals.daymeals || 0,
      dinners_cost: receipt.totals.dinners || 0, dinner_count: cookedN.length,
      savings: receipt.totals.clubcard_savings || 0, waste_saved: receipt.totals.waste_saved || 0, budget: (preview.budget && preview.budget.food != null) ? r2(preview.budget.food + (preview.budget.extras || 0)) : null, status,
      nutrition: nutrition && nutrition.adult_avg ? { ...nutrition.adult_avg, dinners: nutrition.adult_dinners } : (sp.weeks[weekStart] && sp.weeks[weekStart].nutrition) || null };
    const keys = Object.keys(sp.weeks).sort(); for (const k of keys.slice(0, -52)) delete sp.weeks[k];
    writeJSON(DATA + "spend.json", sp);
  }
  return receipt;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = buildReceipt();
  console.log(`Receipt for week ${r.week_start}: ${r.meals.length} dinners, ${r.totals.line_count} lines, £${r.totals.total.toFixed(2)} (${r.status})`);
}
