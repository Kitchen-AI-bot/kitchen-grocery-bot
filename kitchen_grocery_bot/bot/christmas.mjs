// christmas.mjs - the Christmas dinner planner (Next week → Christmas dinner).
// You say how many are coming, when you want to eat and what you fancy; the AI chosen in Settings writes the menu with
// amounts, a timeline worked back from the eating time (for the oven, air fryer and hob you have, Settings → Cooking),
// and the shopping. Long-life things and fresh things can go into different weeks' shops (outside the budget, like
// essentials). On the day, the kitchen Echo reads out each step when it's due.
import { cfg, readJSON, writeJSON, DATA, settings, allergyList, allergyHits, dietList, dietCheckers, dietPrompt, appliance, londonToday, minsToHHMM, hhmmToMins, addDays, SPICE, spiceLevel } from "./lib.mjs";
import { chatJSON } from "./ai.mjs";

const FILE = DATA + "christmas.json";
export const MAINS = { turkey: "Roast turkey", beef: "Roast beef", gammon: "Glazed gammon", chicken: "Roast chicken", veggie: "A vegetarian centrepiece (e.g. nut roast or mushroom wellington)", choose: "You choose" };
export const DESSERTS = { pudding: "Christmas pudding", trifle: "Trifle", other: "Something else festive", none: "No dessert" };
const clip = (s, n) => String(s == null ? "" : s).replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const christmasDay = () => { const t = londonToday(), y = Number(t.slice(0, 4)); return t > `${y}-12-26` ? `${y + 1}-12-25` : `${y}-12-25`; };
export function christmas() {
  const x = readJSON(FILE, null) || {};
  return { setup: { adults: 4, kids: 0, eat_at: "15:00", date: christmasDay(), main: "turkey", starter: false, dessert: "pudding", notes: "", ...(x.setup || {}) },
    plan: x.plan || null, planned_at: x.planned_at || null, added: x.added || null, announce: x.announce !== false, announced: x.announced || {}, error: x.error || null };
}
const save = x => writeJSON(FILE, { setup: x.setup, plan: x.plan, planned_at: x.planned_at, added: x.added, announce: x.announce, announced: x.announced, error: x.error || null });

export function christmasSetup(body) {
  const x = christmas(), s = { ...x.setup };
  const int = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
  if (body.adults !== undefined) { const n = int(body.adults, 1, 30); if (n == null) return [400, { error: "adults: 1 to 30" }]; s.adults = n; }
  if (body.kids !== undefined) { const n = int(body.kids, 0, 20); if (n == null) return [400, { error: "children: 0 to 20" }]; s.kids = n; }
  if (body.eat_at !== undefined) { const m = hhmmToMins(body.eat_at); if (m == null || m < 11 * 60 || m > 21 * 60) return [400, { error: "eating time: between 11:00 and 21:00" }]; s.eat_at = String(body.eat_at).padStart(5, "0"); }
  if (body.date !== undefined) { if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date) || body.date < londonToday() || body.date > addDays(londonToday(), 400)) return [400, { error: "pick a date from today on" }]; s.date = body.date; }
  if (body.main !== undefined) { if (!MAINS[body.main]) return [400, { error: "main: " + Object.keys(MAINS).join(", ") }]; s.main = body.main; }
  if (body.dessert !== undefined) { if (!DESSERTS[body.dessert]) return [400, { error: "dessert: " + Object.keys(DESSERTS).join(", ") }]; s.dessert = body.dessert; }
  if (body.starter !== undefined) s.starter = !!body.starter;
  if (body.notes !== undefined) s.notes = clip(body.notes, 200);
  if (body.announce !== undefined) x.announce = !!body.announce;
  x.setup = s; save(x);
  return [200, christmasView()];
}

const SCHEMA = {
  name: "christmas_plan", strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["menu", "timeline", "shopping", "tips"],
    properties: {
      menu: { type: "array", items: { type: "object", additionalProperties: false, required: ["course", "dish", "amount", "notes"],
        properties: { course: { type: "string", enum: ["starter", "main", "side", "sauce", "dessert"] }, dish: { type: "string" }, amount: { type: "string" }, notes: { type: "string" } } } },
      timeline: { type: "array", items: { type: "object", additionalProperties: false, required: ["day_before", "minutes_before", "text", "uses", "temp_c", "timer_minutes"],
        properties: { day_before: { type: "boolean" }, minutes_before: { type: "integer" }, text: { type: "string" }, uses: { type: "string", enum: ["oven", "air fryer", "hob", "microwave", "none"] }, temp_c: { type: "integer" }, timer_minutes: { type: "integer" } } } },
      shopping: { type: "array", items: { type: "object", additionalProperties: false, required: ["search_term", "quantity", "keeps", "for", "est_cost_gbp"],
        properties: { search_term: { type: "string" }, quantity: { type: "integer" }, keeps: { type: "boolean" }, for: { type: "string" }, est_cost_gbp: { type: "number" } } } },
      tips: { type: "array", items: { type: "string" } },
    },
  },
};
function prompt(s, feedback) {
  const st = settings(), c = cfg(), ALLERGY = allergyList(st), DIET = dietList(st), kit = appliance(st), sp = spiceLevel(st);
  const who = `${s.adults} adult${s.adults > 1 ? "s" : ""}${s.kids ? ` and ${s.kids} child${s.kids > 1 ? "ren" : ""}` : ""}`;
  return [
    `Plan a traditional UK Christmas dinner for ${who}, eating at ${s.eat_at} on ${s.date}, with the shopping from a UK supermarket.`,
    `Main: ${MAINS[s.main]}. ${s.starter ? "Include a simple starter that can be made ahead." : "No starter."} Dessert: ${DESSERTS[s.dessert]}.`,
    `Sides: the classics (roast potatoes, pigs in blankets unless the diet rules them out, stuffing, Yorkshire puddings only with beef, carrots and parsnips, sprouts, red cabbage or peas) and gravy, plus cranberry or bread sauce where they suit. Keep it achievable for one home cook.`,
    kit === "airfryer" ? `KITCHEN: there is NO OVEN, only a hob, a microwave and a family-size AIR FRYER. Choose a main that works without an oven (e.g. a turkey breast joint or crown small enough for the air fryer, cooked in batches if needed, or on the hob), cook the potatoes and veg in air fryer batches in a sensible order, and keep things warm in foil.`
      : kit === "both" ? `KITCHEN: one oven AND an air fryer. Use the air fryer to free up oven space (roast potatoes, pigs in blankets, parsnips or stuffing balls while the main rests).`
        : `KITCHEN: one oven and a hob. Plan around the single oven: the main comes out to rest (covered in foil, 30 to 60 minutes) while the potatoes and other trays go in at a higher heat.`,
    `TIMELINE: every step in order, worked back from eating at ${s.eat_at}. "day_before": true for jobs done the day before (prepping the veg, making stuffing or sauces), with "minutes_before" 0; a frozen turkey needs days to defrost in the fridge, so say how many in the tips. On the day, "minutes_before" is how long before eating the step starts (e.g. 240 for "turkey in the oven"). Say temperatures and times in the text; set "uses" to the appliance, "temp_c" for the oven or air fryer (else 0) and "timer_minutes" for a step with a wait (else 0). Include resting the meat, making the gravy, warming plates and carving. Cooking times must suit the size of the meat for ${who}.`,
    `MENU: each dish with its "course", the "amount" to make for ${who} (e.g. "2.5kg turkey crown", "1.5kg potatoes"), and short "notes".`,
    `SHOPPING: everything to buy, each once: a short supermarket "search_term" (e.g. "turkey crown 2kg", "maris piper potatoes 2.5kg", "pigs in blankets 12 pack"), "quantity" in packs, "keeps": true for things that last weeks (frozen, tins, jars, dried, sauces, crackers, puddings, long-life cream) and false for fresh things (meat that isn't frozen, veg, fresh cream), "for" (which dish) and "est_cost_gbp". Leave out salt, pepper, oil, flour and butter unless lots are needed.`,
    `TIPS: up to 5 short practical tips (defrosting, what to do ahead, keeping things warm, leftovers).`,
    dietPrompt(DIET).replace(/every dinner/g, "every dish"),
    sp != null && SPICE[sp] && sp >= 3 ? `The adults like food ${SPICE[sp].rule}, but keep Christmas dinner traditional and mild.` : "",
    `Never use: ${(c.dislikes || []).join(", ") || "nothing"}. Dietary notes: ${c.dietary_notes || "none"}.`,
    ALLERGY.length ? `ALLERGIES - STRICT, SAFETY CRITICAL: someone here is allergic to ${ALLERGY.map(a => a.name.toLowerCase()).join(", ")}. No dish, sauce, stuffing, gravy or dessert may contain them; choose free-from versions and say so in the search terms (stuffing, gravy, pigs in blankets and puddings often contain gluten, milk, nuts or sulphites).` : "",
    s.notes ? `The family's notes (only about the food): ${s.notes}` : "",
    feedback || "",
  ].filter(Boolean).join("\n");
}
function problems(p) {
  const st = settings(), ALLERGY = allergyList(st), DIETX = dietCheckers(st), out = [];
  const texts = [...(p.menu || []).map(m => m.dish), ...(p.shopping || []).map(x => x.search_term)];
  for (const t of texts) { for (const a of allergyHits(t, ALLERGY)) out.push(`"${t}" has ${a.toLowerCase()} (allergy)`); for (const d of allergyHits(t, DIETX)) out.push(`"${t}" doesn't fit the ${d} diet`); }
  if (!(p.menu || []).some(m => m.course === "main")) out.push("there's no main");
  if ((p.timeline || []).filter(x => !x.day_before).length < 6) out.push("the timeline needs every step on the day");
  if ((p.shopping || []).length < 6) out.push("the shopping list is too short");
  return [...new Set(out)].slice(0, 10);
}
function tidy(p, s) {
  const eat = hhmmToMins(s.eat_at);
  const timeline = (p.timeline || []).map(x => ({ day_before: !!x.day_before, minutes_before: x.day_before ? 0 : Math.max(0, Math.min(720, x.minutes_before | 0)), text: clip(x.text, 300),
    uses: ["oven", "air fryer", "hob", "microwave", "none"].includes(x.uses) ? x.uses : "none", temp_c: Math.max(0, Math.min(260, x.temp_c | 0)), timer_minutes: Math.max(0, Math.min(480, x.timer_minutes | 0)) })).filter(x => x.text)
    .sort((a, b) => (a.day_before === b.day_before ? b.minutes_before - a.minutes_before : a.day_before ? -1 : 1))
    .map((x, i) => ({ ...x, id: i, at: x.day_before ? null : minsToHHMM(eat - x.minutes_before) }));
  const seen = new Set(), shopping = [];
  for (const x of p.shopping || []) {
    const t = clip(x.search_term, 60), k = t.toLowerCase(); if (!t || seen.has(k)) continue; seen.add(k);
    shopping.push({ search_term: t, quantity: Math.max(1, Math.min(10, x.quantity | 0 || 1)), keeps: !!x.keeps, for: clip(x.for, 40), est_cost_gbp: Math.max(0, Math.round((Number(x.est_cost_gbp) || 0) * 100) / 100) });
  }
  return { menu: (p.menu || []).map(m => ({ course: m.course, dish: clip(m.dish, 80), amount: clip(m.amount, 80), notes: clip(m.notes, 160) })).filter(m => m.dish).slice(0, 20),
    timeline: timeline.slice(0, 40), shopping: shopping.slice(0, 50), tips: (p.tips || []).map(t => clip(t, 200)).slice(0, 5),
    est_total: Math.round(shopping.reduce((t, x) => t + x.est_cost_gbp, 0) * 100) / 100 };
}
export async function planChristmas() {
  const x = christmas(), s = x.setup;
  let out = null, err = "";
  for (let attempt = 1; attempt <= 2 && !out; attempt++) {
    const r = await chatJSON({ system: "You are an experienced UK home cook who has made Christmas dinner many times and plans it so everything is ready together.", user: prompt(s, err ? `Your previous plan was rejected: ${err}. Fix that.` : ""), schema: SCHEMA, timeoutMs: 180000, job: "christmas" });
    const p = problems(r);
    if (p.length && attempt === 1) { err = p.join("; "); continue; }
    if (p.length) throw new Error(p.join("; "));
    out = tidy(r, s);
  }
  const now = christmas();
  now.plan = { ...out, for: { ...s } }; now.planned_at = new Date().toISOString(); now.announced = {}; now.error = null;
  // the weeks chosen for the shopping stay: the new plan's list goes into them
  save(now);
  return now;
}
export function christmasError(msg) { const x = christmas(); x.error = clip(msg, 200); save(x); }
export function christmasView() {
  const x = christmas();
  const p = x.plan, s = x.setup;
  return { ...x, mains: MAINS, desserts: DESSERTS, appliance: appliance(), stale: !!(p && p.for && ["adults", "kids", "eat_at", "date", "main", "starter", "dessert"].some(k => p.for[k] !== s[k])),
    today: londonToday(), keep_count: p ? p.shopping.filter(i => i.keeps).length : 0, fresh_count: p ? p.shopping.filter(i => !i.keeps).length : 0 };
}
// Shopping → the chosen weeks (long-life things and fresh things separately). null removes it.
export function christmasAdd(body) {
  const x = christmas();
  if (!x.plan) return [409, { error: "plan the dinner first" }];
  if (body.remove) { x.added = null; save(x); return [200, christmasView()]; }
  const wk = v => v == null || v === "" ? null : /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + "T12:00:00Z").getUTCDay() === 1 && v >= addDays(londonToday(), -6) ? v : undefined;
  const keep = wk(body.keep_week), fresh = wk(body.fresh_week);
  if (keep === undefined || fresh === undefined) return [400, { error: "pick a week (its Monday) from this week on" }];
  if (!keep && !fresh) return [400, { error: "pick a week for at least one of them" }];
  x.added = { keep_week: keep, fresh_week: fresh, at: new Date().toISOString() }; save(x);
  return [200, christmasView()];
}
// what tesco.mjs adds to the basket for a week
export function christmasShopping(weekStart) {
  const x = christmas();
  if (!x.plan || !x.added) return [];
  return x.plan.shopping.filter(i => (i.keeps ? x.added.keep_week : x.added.fresh_week) === weekStart);
}
// the step due now on the day (for the kitchen Echo), once each
export function christmasDue(nowDate, nowMins) {
  const x = christmas();
  if (!x.plan || !x.announce || x.plan.for.date !== nowDate) return [];
  const due = x.plan.timeline.filter(t => !t.day_before && t.at && !x.announced[t.id] && nowMins >= hhmmToMins(t.at) && nowMins <= hhmmToMins(t.at) + 5);
  if (due.length) { for (const t of due) x.announced[t.id] = new Date().toISOString(); save(x); }
  return due;
}
// the evening before: what to do tonight
export function christmasEve(nowDate) {
  const x = christmas();
  if (!x.plan || addDays(nowDate, 1) !== x.plan.for.date || x.announced.eve) return null;
  x.announced.eve = new Date().toISOString(); save(x);
  const jobs = x.plan.timeline.filter(t => t.day_before).map(t => t.text);
  return { title: "Christmas dinner tomorrow", body: (jobs.length ? "Tonight: " + jobs.join(" ") : "Everything's set for tomorrow.").slice(0, 300) };
}
