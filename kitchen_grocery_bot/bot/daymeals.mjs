// daymeals.mjs - breakfast and lunch for the week. Both are off unless switched on in Settings, and each has its
// own weekly budget on top of the dinner budget.
//   Breakfast: quick weekday breakfasts (5 minutes or less) and weekend fry-ups.
//   Lunch: 15-minute lunches and healthy lunches, on every day, weekdays or weekends.
// Usage: node daymeals.mjs     writes data/daymeals-latest.json for the plan's week (or removes it when both are off).
// tesco.mjs puts the shopping list in the basket under "Breakfast & lunch".
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  cfg, readJSON, writeJSON, DATA, DAYS, DAY_NAMES, settings, headcount, planConfig, allergyList, allergyHits,
  dietList, dietPrompt, dietCheckers, shop, SPICE, spiceLevel, appliance,
} from "./lib.mjs";
import { chatJSON } from "./ai.mjs";

const OUT = DATA + "daymeals-latest.json";
export const dayMealsOn = (st = settings()) => st.breakfast === true || st.lunch === true;
export const LUNCH_DAYS = { every: DAYS, weekdays: DAYS.slice(0, 5), weekend: DAYS.slice(5) };

// the budgets that apply (only for what's switched on)
export function dayMealBudget(st = settings()) {
  const b = st.breakfast === true ? Number(st.breakfast_budget_gbp) || 0 : 0;
  const l = st.lunch === true ? Number(st.lunch_budget_gbp) || 0 : 0;
  return { breakfast: b, lunch: l, total: Math.round((b + l) * 100) / 100 };
}

const MEAL = {
  type: "object", additionalProperties: false, required: ["day", "name", "kind", "minutes", "uses", "steps", "kcal", "carbs_g", "fruit_veg"],
  properties: {
    day: { type: "string", enum: DAYS },
    name: { type: "string" },
    kind: { type: "string", enum: ["quick", "fryup", "weekend", "healthy", "lunch"] },
    minutes: { type: "integer" },
    uses: { type: "array", items: { type: "string" } },
    steps: { type: "array", items: { type: "string" } },
    kcal: { type: "integer" },
    carbs_g: { type: "integer" },
    fruit_veg: { type: "number" },
  },
};
const schema = {
  name: "day_meals",
  strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["breakfasts", "lunches", "shopping"],
    properties: {
      breakfasts: { type: "array", items: MEAL },
      lunches: { type: "array", items: MEAL },
      shopping: {
        type: "array",
        items: {
          type: "object", additionalProperties: false, required: ["search_term", "quantity", "for", "est_cost_gbp"],
          properties: {
            search_term: { type: "string" },
            quantity: { type: "integer" },
            for: { type: "string", enum: ["breakfast", "lunch", "both"] },
            est_cost_gbp: { type: "number" },
          },
        },
      },
    },
  },
};

// what the week's dinners already buy (search words, once each), so breakfast and lunch share it instead of buying it again
export function dinnerShopping(plan) {
  const seen = new Map();
  for (const m of (plan && plan.meals) || []) {
    if (m.away) continue;
    for (const i of m.ingredients || []) {
      const t = String((i && i.search_term) || "").replace(/\s+/g, " ").trim();
      if (!t || !(Number(i.quantity) >= 1)) continue;
      const k = t.toLowerCase();
      if (!seen.has(k)) seen.set(k, t.slice(0, 50));
    }
  }
  return [...seen.values()].slice(0, 45);
}
// Settings → Cooking → Cook once, eat twice (lunch): the day after a double-batch dinner, lunch is its leftovers
export const leftoverLunches = plan => Object.fromEntries(((plan && plan.meals) || []).filter(m => m.double_lunch && !m.away).map(m => [m.double_lunch, { from: m.day, name: m.name }]));
export function dayMealPlanText(st, c, plan) {
  const S = shop(), pc = planConfig(c, plan || {});
  const bf = st.breakfast === true;
  const leftL = leftoverLunches(plan);
  const fryDays = bf && st.bf_fryup !== false ? (st.fryup_days || ["Sat", "Sun"]).filter(d => DAYS.includes(d)) : [];
  const lunchDays = st.lunch === true ? (LUNCH_DAYS[st.lunch_days] || DAYS).filter(d => !leftL[d]) : [];
  const ln = lunchDays.length > 0;
  const B = dayMealBudget(st);
  const ALLERGY = allergyList(st), DIET = dietList(st);
  const veg = DIET.some(d => ["vegetarian", "vegan"].includes(d.key));
  const lunchStyle = st.lunch_quick !== false && st.lunch_healthy !== false ? "HEALTHY and ready in 15 minutes or less (lighter: salads, soups, wraps, wholegrain, lean protein and plenty of veg; lower in fat, sugar and salt)"
    : st.lunch_quick !== false ? "ready in 15 minutes or less (hot or cold, easy to make or pack)"
      : st.lunch_healthy !== false ? "HEALTHY (lighter: salads, soups, wraps, wholegrain, lean protein and plenty of veg; lower in fat, sugar and salt), up to 25 minutes"
        : "simple family lunches, up to 20 minutes";
  const quickDays = bf ? DAYS.filter(d => !fryDays.includes(d)) : [];
  const one = DAYS.every(d => headcount(pc, d).eaters === 1);          // Settings → Household → "Just me"
  const L = [
    `Plan ${[bf && "breakfasts", ln && "lunches"].filter(Boolean).join(" and ")} for ${one ? "one person living alone" : "a UK family"} for one week, Monday to Sunday, to be bought from ${S.name} UK.`,
    `WHO IS EATING (the same people as at dinner): ${DAYS.map(d => `${DAY_NAMES[d]}: ${headcount(pc, d).text}`).join("; ")}.`,
    (() => {                                             // Settings → Household → Kids' lunch: those lunches are for the adults only
      const kl = st.kids_lunch === true && plan && plan.kids_lunch ? DAYS.filter(d => plan.kids_lunch[d] && lunchDays.includes(d)) : [];
      return kl.length ? `KIDS' LUNCH: on ${kl.map(d => DAY_NAMES[d]).join(" and ")} the children have their own lunch (already bought), so lunch those days is for the adults only (${kl.map(d => `${DAY_NAMES[d]}: ${headcount(pc, d).adults} adults`).join("; ")}).` : "";
    })(),
    one ? `COOKING FOR ONE: buy the smallest packs and share them across the week (one loaf or pack of wraps lasts the week; freeze half the bread if needed); nothing that only comes in family packs.` : "",
    bf ? `BREAKFAST every day (one per day, day "Mon" to "Sun"):` : "",
    bf && quickDays.length ? `- ${quickDays.map(d => DAY_NAMES[d]).join(", ")}: ${st.bf_quick !== false ? `QUICK breakfasts, ready in 5 minutes or less (porridge, cereal, toast, yoghurt and fruit, overnight oats, crumpets). Repeating a simple breakfast on several days is fine. kind "quick".` : `simple breakfasts, up to 15 minutes (eggs on toast, pancakes, porridge with toppings). kind "weekend" at weekends, "quick" on weekdays.`}` : "",
    bf && fryDays.length ? `- ${fryDays.map(d => DAY_NAMES[d]).join(" and ")}: a ${veg ? "VEGGIE fry-up (veggie sausages, eggs if allowed, beans, mushrooms, tomatoes, hash browns, toast)" : "full English FRY-UP (sausages, bacon, eggs, beans, mushrooms, tomatoes, hash browns or toast)"}, about 25 minutes. kind "fryup". Buy the sausages, bacon and hash browns once for all the fry-ups.` : "",
    ln ? `LUNCH on ${lunchDays.length === 7 ? "every day" : lunchDays.map(d => DAY_NAMES[d]).join(", ")} only (one per day): ${lunchStyle}. kind "${st.lunch_healthy !== false ? "healthy" : st.lunch_quick !== false ? "quick" : "lunch"}". Vary them across the week, but reuse the same few ingredients (one loaf or pack of wraps, one pack of ham or chicken, one bag of salad) so nothing is wasted.` : "",
    Object.keys(leftL).length && st.lunch === true ? `Lunch on ${Object.keys(leftL).map(d => `${DAY_NAMES[d]} is leftover ${leftL[d].name} from the night before`).join("; ")}, so plan nothing and buy nothing for ${Object.keys(leftL).length > 1 ? "those lunches" : "that lunch"}.` : "",
    `BUDGET (hard limits, realistic ${S.name} prices): ${[bf && `breakfasts £${B.breakfast} for the whole week`, ln && `lunches £${B.lunch} for the whole week`].filter(Boolean).join(", ")}.`,
    ALLERGY.length ? `ALLERGIES IN THE HOUSE - STRICT, SAFETY CRITICAL: nothing may contain ${ALLERGY.map(a => a.name.toLowerCase()).join(", ")}, not even as a minor ingredient, spread or sauce.` : "",
    dietPrompt(DIET).replace("every dinner", "every breakfast and lunch"),
    spiceLevel(st) != null && SPICE[spiceLevel(st)] ? `The adults like food ${SPICE[spiceLevel(st)].rule}, but keep breakfasts mild.` : "",
    `Do not use: ${(c.dislikes || []).length ? c.dislikes.join(", ") : "(no restrictions)"}. Dietary notes: ${c.dietary_notes || "none"}.`,
    appliance(st) === "airfryer" ? `KITCHEN: no oven, only a hob, a microwave, a toaster and an air fryer: cook fry-up sausages, bacon and hash browns in the air fryer, and keep lunches to the hob, microwave, toaster or air fryer.`
      : appliance(st) === "both" ? `KITCHEN: there is an oven and an air fryer; the air fryer is quicker for fry-up sausages, bacon and hash browns.` : "",
    (() => {
      const ds = dinnerShopping(plan);
      return ds.length ? `THE DINNERS THIS WEEK ALREADY BUY: ${ds.join("; ")}. Never put these in "shopping" again, and no second pack of the same fresh food under another name (e.g. no extra bag of baby potatoes, tomatoes, cucumber, peppers, salad or green beans when a dinner buys some): breakfasts and lunches share what the dinners buy, and a pack is rarely used up by one dinner. Plan lunches that use up the dinners' spare veg.` : "";
    })(),
    `Already bought every week as staples, so never put them in "shopping": ${(c.pinned_staples || []).map(s => s.name).join("; ") || "(none)"}, and plain milk. Leave out salt, pepper and cooking oil.`,
    `"shopping" is ONE combined list for the whole week: each thing once, with "quantity" = packs to buy for the whole week for everyone, and "for" = breakfast, lunch or both. "search_term" must be a short ${S.name} search phrase (e.g. "porridge oats 1kg", "wholemeal wraps 8 pack", "pork sausages 8 pack"). Be realistic and don't over-buy: one box of cereal lasts a family about a week, a dozen eggs covers two fry-ups.`,
    `For each meal: "name", "minutes" (from starting to eating), "uses" (the ingredients by plain name, including staples like bread or milk), "steps" (2 to 5 short steps, under 15 words each), "kcal" and "carbs_g" (an estimate for one adult portion), and "fruit_veg" (how many of the 5-a-day portions one adult portion gives, to the nearest half).`,
    bf ? "" : `Return an empty "breakfasts" list.`,
    ln ? "" : `Return an empty "lunches" list.`,
  ];
  return L.filter(Boolean).join("\n");
}

// what's wrong with a plan (sent back once to be fixed)
export function dayMealProblems(out, st) {
  const p = [];
  const ALLERGY = allergyList(st), DIETX = dietCheckers(st);
  const all = [...(out.breakfasts || []), ...(out.lunches || [])];
  for (const m of all) {
    for (const t of [m.name, ...(m.uses || [])]) {
      const a = allergyHits(t, ALLERGY); if (a.length) p.push(`"${m.name}" has ${a.join(", ")} (allergy): change it.`);
      const d = allergyHits(t, DIETX); if (d.length) p.push(`"${m.name}" doesn't fit the ${d.join(", ")} diet ("${t}"): change it.`);
    }
  }
  for (const s of out.shopping || []) {
    const a = allergyHits(s.search_term, ALLERGY); if (a.length) p.push(`Shopping "${s.search_term}" has ${a.join(", ")} (allergy).`);
    const d = allergyHits(s.search_term, DIETX); if (d.length) p.push(`Shopping "${s.search_term}" doesn't fit the ${d.join(", ")} diet.`);
  }
  if (st.lunch === true && st.lunch_quick !== false) for (const m of out.lunches || []) if (m.minutes > 15) p.push(`Lunch "${m.name}" takes ${m.minutes} minutes; lunches must take 15 minutes or less.`);
  if (st.breakfast === true && st.bf_quick !== false) for (const m of out.breakfasts || []) if (m.kind === "quick" && m.minutes > 5) p.push(`Breakfast "${m.name}" takes ${m.minutes} minutes; quick breakfasts must take 5 minutes or less.`);
  return [...new Set(p)].slice(0, 12);
}

// tidy what the AI sent: one per day, only the days asked for, sensible numbers
export function tidyDayMeals(out, st, skipLunch = {}) {
  const bfDays = st.breakfast === true ? DAYS : [], lnDays = st.lunch === true ? (LUNCH_DAYS[st.lunch_days] || DAYS).filter(d => !skipLunch[d]) : [];
  const fryDays = st.breakfast === true && st.bf_fryup !== false ? (st.fryup_days || ["Sat", "Sun"]) : [];
  const one = (list, days) => days.map(d => (list || []).find(m => m.day === d)).filter(Boolean).map(m => ({
    day: m.day, name: String(m.name || "").slice(0, 80), kind: m.kind, minutes: Math.max(0, Math.min(90, Math.round(Number(m.minutes) || 0))),
    uses: (m.uses || []).map(String).slice(0, 14), steps: (m.steps || []).map(String).slice(0, 6),
    kcal: Math.max(0, Math.round(Number(m.kcal) || 0)), carbs_g: Math.max(0, Math.round(Number(m.carbs_g) || 0)),
    fruit_veg: Math.max(0, Math.min(5, Math.round((Number(m.fruit_veg) || 0) * 2) / 2)),
    fryup: fryDays.includes(m.day) && m.kind === "fryup",
  }));
  const shopping = [];
  const seen = new Set();
  for (const s of out.shopping || []) {
    const t = String(s.search_term || "").trim().slice(0, 60), k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    shopping.push({ search_term: t, quantity: Math.max(1, Math.min(6, Math.round(Number(s.quantity) || 1))), for: ["breakfast", "lunch", "both"].includes(s.for) ? s.for : "both", est_cost_gbp: Math.max(0, Number(s.est_cost_gbp) || 0) });
  }
  const keep = shopping.filter(s => (s.for !== "breakfast" || bfDays.length) && (s.for !== "lunch" || lnDays.length));
  return { breakfasts: one(out.breakfasts, bfDays), lunches: one(out.lunches, lnDays), shopping: keep.slice(0, 30) };
}

export async function planDayMeals() {
  const st = settings(), c = cfg();
  const plan = readJSON(DATA + "plan-latest.json");
  if (!dayMealsOn(st)) { fs.rmSync(OUT, { force: true }); return { ok: true, off: true }; }
  if (!plan || !plan.week_start) throw new Error("plan the week's dinners first");
  const base = dayMealPlanText(st, c, plan);
  let out = null, problems = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const prompt = attempt === 1 ? base : `${base}\nYour previous plan was rejected: ${problems.join(" ")} Fix these and keep every other rule.`;
    const raw = await chatJSON({ system: "You are a practical UK family meal planner.", user: prompt, schema, job: "daymeals" });
    out = tidyDayMeals(raw, st, leftoverLunches(plan));
    problems = dayMealProblems(out, st);
    if (!problems.length) break;
    console.error("day meals: " + problems.join(" | "));
  }
  if (problems.length) {                                  // still wrong after a second go: leave out what breaks an allergy or diet
    const ALLERGY = allergyList(st), DIETX = dietCheckers(st);
    const badText = t => allergyHits(t, ALLERGY).length || allergyHits(t, DIETX).length;
    out.breakfasts = out.breakfasts.filter(m => ![m.name, ...m.uses].some(badText));
    out.lunches = out.lunches.filter(m => ![m.name, ...m.uses].some(badText));
    out.shopping = out.shopping.filter(s => !badText(s.search_term));
  }
  const leftL = leftoverLunches(plan);
  if (st.lunch === true) {                                // cook once, eat twice: the leftovers lunches (nothing to buy)
    for (const [d, x] of Object.entries(leftL)) if ((LUNCH_DAYS[st.lunch_days] || DAYS).includes(d)) out.lunches.push({ day: d, name: "Leftover " + x.name, kind: "lunch", minutes: 5, uses: ["leftover " + String(x.name).toLowerCase()],
      steps: ["Reheat until steaming hot all the way through (75°C in the middle).", "Reheat it only once; eat within 2 days of cooking."], kcal: 0, carbs_g: 0, fruit_veg: 0, fryup: false, leftover_of: x.from });
    out.lunches.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));
  }
  const B = dayMealBudget(st);
  const res = { week_start: plan.week_start, generated_at: new Date().toISOString(), budget: B,
    styles: { breakfast: st.breakfast === true, lunch: st.lunch === true, bf_quick: st.bf_quick !== false, bf_fryup: st.bf_fryup !== false, fryup_days: st.fryup_days || ["Sat", "Sun"], lunch_quick: st.lunch_quick !== false, lunch_healthy: st.lunch_healthy !== false, lunch_days: st.lunch_days || "every" },
    ...out, problems: problems.length ? problems : undefined };
  writeJSON(OUT, res);
  return { ok: true, breakfasts: res.breakfasts.length, lunches: res.lunches.length, shopping: res.shopping.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  planDayMeals().then(r => console.log(JSON.stringify(r))).catch(e => { console.error("day meals failed: " + e.message); process.exit(1); });
}
