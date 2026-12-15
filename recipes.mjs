// recipes.mjs - writes a full "how to make it" recipe for each dinner in the current plan,
// using the actual products bought for it (Tesco or Sainsbury's) and that night's headcount.
// Usage: node recipes.mjs                 every dinner that has no recipe yet
//        node recipes.mjs --day Tue       just that day (rewrites it)
//        node recipes.mjs --date 2026-12-08
//        node recipes.mjs --force         rewrite the whole week
//        node recipes.mjs --appliance     rewrite today's and later dinners written for a different oven / air fryer setting
// Writes data/recipes.json. Uses the AI chosen in Settings (ai.mjs).
import { cfg, readJSON, writeJSON, DATA, DAYS, DAY_NAMES, headcount, dinnerHeadcount, dateForDay, addDays, londonToday, planConfig, THEMES, settings, allergyList, allergyHits, ALLERGENS, tidyNutrition, shop as shopNow,
  dietList, dietCheckers, dietNeedsHits, meatWithDairy, dietPrompt, dietLimitProblems, SPICE, spiceLevel, appliance } from "./lib.mjs";
const SHOPN = shopNow().name;                 // "Tesco" or "Sainsbury's"
import { chatJSON, aiReady } from "./ai.mjs";
import { familyRecipeFor, findRecipe, siteRecipe } from "./cookbook.mjs";

const c = cfg();
const argv = process.argv.slice(2);
const argAfter = f => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
const ONE_DAY = argAfter("--day"), ONE_DATE = argAfter("--date"), FORCE = argv.includes("--force"), REDO_APPLIANCE = argv.includes("--appliance");
const KIT = appliance();                       // "oven", "airfryer" (no oven) or "both" (Settings → Cooking)
const aiProblem = aiReady();                   // checked once we know a dinner needs the AI (a picked recipe doesn't)

const plan = readJSON(DATA + "plan-latest.json");
const preview = readJSON(DATA + "basket-preview.json", {});
if (!plan || !plan.meals || !plan.week_start) { console.error("No plan yet."); process.exit(1); }
const store = readJSON(DATA + "recipes.json", { version: 1, recipes: {} });
const hc = planConfig(c, plan);                      // that week's headcount, guests included
const ALLERGY = allergyList(settings());             // whole household
const DIET = dietList(), DIETX = dietCheckers();       // the house diets (Settings → Diet)
const SPICE_L = spiceLevel();                         // how hot the adults like it (null: not set)
// the shop's substitutions on the delivered order: the recipe is written for what actually arrived
const order = readJSON(DATA + "order-latest.json");
const subs = new Map(order && order.week_start === plan.week_start ? (order.substitutions || []).map(s => [String(s.id), s.substitute_name || s.substitute]) : []);

const schema = {
  name: "recipe",
  strict: true,
  schema: {
    type: "object", additionalProperties: false,
    required: ["serves", "prep_minutes", "cook_minutes", "oven_c", "fan_c", "gas_mark", "equipment", "ingredients", "steps", "tips", "little_ones", "nutrition", "allergens", "label_checks", "key_steps", "air_fryer", "fruit_veg_portions"],
    properties: {
      serves: { type: "string" },
      prep_minutes: { type: "integer" },
      cook_minutes: { type: "integer" },
      oven_c: { type: "integer" },
      fan_c: { type: "integer" },
      gas_mark: { type: "integer" },
      equipment: { type: "array", items: { type: "string" } },
      ingredients: {
        type: "array",
        items: {
          type: "object", additionalProperties: false, required: ["amount", "item", "source"],
          properties: { amount: { type: "string" }, item: { type: "string" }, source: { type: "string", enum: ["shop", "cupboard", "basics"] } },
        },
      },
      steps: {
        type: "array",
        items: {
          type: "object", additionalProperties: false, required: ["text", "minutes", "timer"],
          properties: { text: { type: "string" }, minutes: { type: "integer" }, timer: { type: "string" } },
        },
      },
      tips: { type: "array", items: { type: "string" } },
      little_ones: { type: "string" },
      nutrition: {
        type: "object", additionalProperties: false,
        required: ["portion_g", "kcal", "protein_g", "carbs_g", "sugars_g", "fat_g", "saturates_g", "fibre_g", "salt_g"],
        properties: { portion_g: { type: "number" }, kcal: { type: "number" }, protein_g: { type: "number" }, carbs_g: { type: "number" }, sugars_g: { type: "number" }, fat_g: { type: "number" }, saturates_g: { type: "number" }, fibre_g: { type: "number" }, salt_g: { type: "number" } },
      },
      allergens: { type: "array", items: { type: "string", enum: Object.keys(ALLERGENS) } },
      label_checks: { type: "array", items: { type: "string" } },
      key_steps: {
        type: "array",
        items: { type: "object", additionalProperties: false, required: ["step", "shows"], properties: { step: { type: "integer" }, shows: { type: "string" } } },
      },
      fruit_veg_portions: { type: "number" },
      air_fryer: {
        type: "object", additionalProperties: false, required: ["suitable", "temp_c", "minutes", "steps"],
        properties: {
          suitable: { type: "boolean" }, temp_c: { type: "integer" }, minutes: { type: "integer" },
          steps: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["text", "minutes", "timer"], properties: { text: { type: "string" }, minutes: { type: "integer" }, timer: { type: "string" } } },
          },
        },
      },
    },
  },
};

const noDot = t => String(t || "").trim().replace(/\.+$/, "");
function prompt(meal, day, date) {
  const h = dinnerHeadcount(hc, day, meal);                   // a kids' tea night: the dinner is for the adults only
  const adultQty = l => ((l.byDay && l.byDay[day]) || l.qty) - ((l.kidsByDay && l.kidsByDay[day]) || 0);
  const mine = (preview.dinnerLines || []).filter(l => (l.days || []).includes(day) && adultQty(l) > 0).map(l => (l.kidsByDay && l.kidsByDay[day] ? { ...l, byDay: { ...l.byDay, [day]: adultQty(l) } } : l));
  const shared = l => (l.days || []).length > 1;
  const swappedIn = mine.filter(l => subs.has(String(l.sku))).map(l => `${l.title} -> ${subs.get(String(l.sku))}`);
  const shop = mine.map(l => `- ${(l.byDay && l.byDay[day]) || l.qty} x ${subs.has(String(l.sku)) ? `${subs.get(String(l.sku))} (${SHOPN} substitute for ${l.title})` : l.title}${shared(l) ? ` (pack shared with ${l.days.filter(d => d !== day).map(d => (DAY_NAMES[d] ? `${DAY_NAMES[d]}'s dinner` : "a spare dinner")).join(" and ")}, so use only what this meal needs)` : l.dm_shared ? ` (pack shared with this week's ${l.dm_shared.join(" and ")}, so use only what this meal needs)` : ""}`);
  const cup = (preview.cupboardUsed || []).filter(u => u.day === day && !u.kids).map(u => `- ${u.item}`);
  const quick = (c.quick_meal_days || ["Mon"]).includes(day);
  return [
    `Write a complete, reliable recipe for "${meal.name}", tonight's family dinner (${DAY_NAMES[day]} ${date}) in the UK.`,
    `Cooking for ${h.text}. Portions: adults a full portion, a child about three quarters, a toddler about half. Scale every amount for exactly these people${meal.double_for || meal.double_lunch || meal.double_spare ? ", plus the second batch below" : ""}.`,
    meal.double_spare && !meal.double_for && !meal.double_lunch ? `DOUBLE BATCH FOR THE FREEZER: the shopping was bought for a double batch, so also cook enough for ${h.text} again, to cool within 2 hours and freeze. Give amounts for the whole double batch, say in "serves" that it includes the batch for the freezer, and finish with a step on cooling and freezing it.` : "",
    meal.double_for || meal.double_lunch ? `DOUBLE BATCH (cook once, eat twice): also cook enough for ${headcount(hc, meal.double_for || meal.double_lunch).text} for ${meal.double_for ? `${DAY_NAMES[meal.double_for]}'s dinner` : `lunch on ${DAY_NAMES[meal.double_lunch]}`}, eaten as leftovers. Give amounts for the whole double batch, say in "serves" that it includes the second batch, and finish with a step on cooling the extra within 2 hours and keeping it covered in the fridge (eat within 2 days, reheat once until piping hot) or freezing it.` : "",
    `Use these ingredients bought from ${SHOPN} for this meal:`,
    ...(shop.length ? shop : ["- (none listed; use sensible supermarket ingredients for this dish)"]),
    cup.length ? `Also from the cupboard:\n${cup.join("\n")}` : "",
    meal.theme && THEMES[meal.theme] ? `Tonight is ${THEMES[meal.theme].name} night. Make it ${SPICE_L == null ? "medium spiced" : SPICE_L === 0 ? "with no chilli heat" : SPICE[SPICE_L].name.toLowerCase() + " spiced"} for the adults${h.kids || h.toddlers ? `, and include a clear step that keeps a mild portion back for the ${h.kids + h.toddlers > 1 ? "children" : "child"} before the heat goes in (or serve the chilli or hot sauce on the side)` : ""}. Use the sides that were bought to make it feel like a night in.` : "",
    swappedIn.length ? `${SHOPN} substituted some products on the delivery (${swappedIn.join("; ")}). Write the recipe for what arrived: adjust amounts, cooking times and steps so they suit the substitute.` : "",
    `You may also use cooking oil, salt, black pepper, water and butter. Don't add other ingredients that weren't bought, except that if the dish really needs a common dried herb or spice (e.g. ground cumin, paprika, dried oregano, garlic granules) you may add at most two, with source "cupboard" and "(optional)" at the end of the item.`,
    `The planner's short method was: ${noDot((meal.steps || []).join(" ")) || "(none)"}. Keep to the same dish, but write it out properly.`,
    (fam => fam ? `THE FAMILY'S OWN RECIPE for this dish (from their cookbook${fam.source && fam.source.site ? `, originally ${fam.source.site}` : ""}). Follow it closely, scaled for tonight's people and using what was bought:\nIngredients: ${fam.ingredients.join("; ")}\nMethod: ${fam.steps.map((x, i) => `${i + 1}. ${x}`).join(" ")}` : "")(familyRecipeFor(meal.name)),
    `Total time from starting to eating should be about ${meal.cook_minutes || 40} minutes${quick ? ` and must be ${c.quick_meal_max_minutes || 30} minutes or less (tonight the shopping arrives late)` : ""}.`,
    dietPrompt(DIET),
    SPICE_L != null && !(meal.theme && THEMES[meal.theme]) ? `SPICE: make it ${SPICE[SPICE_L].rule}, for the adults. Say exactly how much chilli, hot sauce or curry paste to use for that.${(h.kids || h.toddlers) && SPICE_L >= 2 ? ` Include a clear step that keeps a mild portion back for the ${h.kids + h.toddlers > 1 ? "children" : "child"} before the heat goes in (or serve the chilli or hot sauce on the side).` : ""}` : "",
    `Dietary rules: ${noDot(c.dietary_notes) || "none"}. Never use: ${(c.dislikes || []).join(", ") || "nothing"}.`,
    ALLERGY.length ? `ALLERGIES - STRICT, SAFETY CRITICAL: someone in this house is allergic to ${ALLERGY.map(a => a.name.toLowerCase()).join(", ")}. The recipe must not contain any of these in any form: no ingredient, sauce, stock, seasoning, garnish or "optional" extra containing them. Don't add butter or cheese if milk is listed; use oil instead. If a bought product might contain one, add it to "label_checks". Never suggest serving it with anything containing them.` : "",
    `FORMAT:`,
    `- "serves": e.g. "2 adults and 1 child".`,
    `- "prep_minutes" and "cook_minutes" as whole numbers.`,
    `- "oven_c", "fan_c", "gas_mark": the oven temperature if the oven or grill is used, otherwise 0 for all three.`,
    KIT === "airfryer" ? `- KITCHEN: this family has NO OVEN, only a hob, a microwave and an AIR FRYER. Write "steps" using the air fryer and hob only: say the air fryer temperature and time, how much fits in one go (cook in batches if needed, keeping the first batch warm), and to shake or turn halfway. Set "oven_c", "fan_c" and "gas_mark" to 0. Set "air_fryer" to {"suitable": true, "temp_c": the air fryer temperature (°C), "minutes": the air fryer cooking time, "steps": []}.`
      : KIT === "both" ? `- KITCHEN: this family has an oven AND an air fryer. Write "steps" for the oven as normal. In "air_fryer": if the air fryer would do part of this dish well (chips, wedges, chicken, fish, sausages, roast veg, meatballs...), give the complete method again using the air fryer instead of the oven: "suitable": true, "temp_c" (air fryer °C), "minutes" (air fryer cooking time) and "steps" (the full step list, same format as "steps", with batches and shaking halfway where needed). If the air fryer doesn't help (a soup, stew, curry or pasta made on the hob), "suitable": false, "temp_c": 0, "minutes": 0 and empty "steps".`
      : `- "air_fryer": {"suitable": false, "temp_c": 0, "minutes": 0, "steps": []}.`,
    `- "equipment": the pans, trays and tools needed (short names).`,
    `- "ingredients": every ingredient with a UK "amount" (g, ml, tsp, tbsp, or a count like "2 fillets" or "half the bag") and "item"; "source" is shop, cupboard or basics.`,
    `- "steps": 5 to 12 clear steps in order, 1 to 3 sentences each, written for a busy home cook. Say the heat (low, medium, high), timings and what it should look like ("until golden", "no pink in the middle"). Run things side by side where sensible so everything is ready together (say when to start the sides). For any step with a wait (boiling, simmering, oven, resting) set "minutes" to that wait and "timer" to a 1 to 3 word label like "Pasta" or "Chicken in oven"; otherwise minutes 0 and timer "".`,
    `- Food safety: chicken, mince and burgers must be cooked until piping hot with no pink meat and clear juices (75°C in the thickest part); fish until it flakes easily. Say this in the relevant step.`,
    `- "tips": up to 3 short practical tips (getting ahead, leftovers, swaps using what was bought).`,
    `- "nutrition": your best estimate for ONE ADULT PORTION as served (including its share of the sides): portion_g (cooked weight in grams), kcal, protein_g, carbs_g, sugars_g, fat_g, saturates_g, fibre_g, salt_g. Base it on the amounts in your ingredients list, using typical UK supermarket product values.`,
    `- "fruit_veg_portions": how many of the 5-a-day portions one adult portion gives (80g of veg or fruit is one; beans and pulses count once however much; potatoes don't count), to the nearest half.`,
    `- "allergens": which of the 14 UK allergens the recipe as written contains (keys: ${Object.keys(ALLERGENS).join(", ")}). Include ones hidden in products (e.g. gluten in sausages, stock cubes and soy sauce; milk in butter; fish in Worcestershire sauce).`,
    `- "label_checks": up to 4 bought products whose label is worth checking for allergens (e.g. "stock cubes", "sausages"); empty if none${ALLERGY.length ? "" : " or no allergies"}.`,
    `- "key_steps": the 3 or 4 steps where a picture helps the cook most (e.g. how browned the meat should be, how thick the sauce is, how to fold or layer something, the finished plate), as step numbers counting from 1. For each, "shows": what the picture should show, in under 15 words (e.g. "mince browned in the pan with soft onions").`,
    `- "little_ones": one sentence on serving it for the child${h.toddlers ? " and the toddler (small pieces, cooled, mildly seasoned)" : ""}${h.kids || h.toddlers ? "" : " - leave empty, no children tonight"}.`,
  ].filter(Boolean).join("\n");
}

async function ask(content) {
  return chatJSON({ system: "You are an experienced UK home cook who writes clear, safe, family-friendly recipes.", user: content, schema, timeoutMs: 120000, job: "recipes" });
}
function check(rec, attempt = 1) {
  const p = [];
  if (DIET.length) {
    const broke = new Set();
    const texts = [...(rec.ingredients || []).map(i => i.item), ...(rec.tips || []), rec.little_ones || ""];
    for (const t of texts) { for (const d of allergyHits(t, DIETX)) broke.add(d); for (const d of dietNeedsHits(t, DIET)) broke.add(d); }
    const said = new Set((rec.allergens || []).map(String));
    for (const d of DIET) for (const a of d.allergens || []) if (said.has(a)) broke.add(d.name);
    if (DIET.some(d => d.noMeatWithDairy) && meatWithDairy((rec.ingredients || []).map(i => i.item))) broke.add("Kosher style");
    if (broke.size) p.push(`it doesn't fit the house's ${[...broke].join(" and ")} diet - rewrite it so every ingredient does`);
    if (attempt < 3) p.push(...dietLimitProblems(rec.nutrition, DIET).map(x => x + " - adjust the amounts or sides"));   // estimates: asked, not insisted on
  }
  if (ALLERGY.length) {
    const said = new Set((rec.allergens || []).map(String));
    const bad = new Set();
    for (const a of ALLERGY) if (said.has(a.key)) bad.add(a.name);
    for (const i of rec.ingredients || []) for (const n of allergyHits(i.item, ALLERGY)) bad.add(n);
    for (const t of [...(rec.tips || []), rec.little_ones || ""]) for (const n of allergyHits(t, ALLERGY)) bad.add(n);
    if (bad.size) p.push(`it contains ${[...bad].join(", ").toLowerCase()}, which someone in the house is allergic to - rewrite it without them`);
  }
  if (!rec.ingredients || rec.ingredients.length < 2) p.push("too few ingredients");
  if (!rec.steps || rec.steps.length < 4) p.push("too few steps");
  if ((rec.steps || []).some(s => !String(s.text || "").trim())) p.push("empty step");
  return p;
}
const tidy = rec => ({
  ...rec,
  ...(KIT === "airfryer" ? { oven_c: 0, fan_c: 0, gas_mark: 0 } : {}),            // no oven in this kitchen
  prep_minutes: Math.max(0, rec.prep_minutes | 0), cook_minutes: Math.max(0, rec.cook_minutes | 0),
  steps: rec.steps.map(s => ({ text: String(s.text).trim(), minutes: Math.max(0, Math.min(240, s.minutes | 0)), timer: s.minutes > 0 ? String(s.timer || "Timer").slice(0, 30) : "" })),
  tips: (rec.tips || []).slice(0, 3), equipment: (rec.equipment || []).slice(0, 10),
  nutrition: tidyNutrition(rec.nutrition), allergens: [...new Set((rec.allergens || []).filter(k => ALLERGENS[k]))],
  label_checks: (rec.label_checks || []).map(x => String(x).slice(0, 60)).slice(0, 4),
  key_steps: [...new Map((rec.key_steps || []).filter(k => Number.isInteger(k.step) && k.step >= 1 && k.step <= rec.steps.length)
    .map(k => [k.step, { step: k.step, shows: String(k.shows || "").trim().slice(0, 140) }])).values()].sort((a, b) => a.step - b.step).slice(0, 4),
  // the air fryer method: the main steps already are it with no oven; with both, a second full method (or none)
  air_fryer: (() => {
    const a = rec.air_fryer || {};
    const steps = (a.steps || []).map(s => ({ text: String(s.text).trim(), minutes: Math.max(0, Math.min(240, s.minutes | 0)), timer: s.minutes > 0 ? String(s.timer || "Timer").slice(0, 30) : "" })).filter(s => s.text);
    if (KIT === "airfryer") return { suitable: true, main: true, temp_c: Math.max(0, Math.min(230, a.temp_c | 0)), minutes: Math.max(0, a.minutes | 0), steps: [] };
    if (KIT === "both" && a.suitable && steps.length >= 3) return { suitable: true, main: false, temp_c: Math.max(0, Math.min(230, a.temp_c | 0)), minutes: Math.max(0, a.minutes | 0), steps };
    return { suitable: false, main: false, temp_c: 0, minutes: 0, steps: [] };
  })(),
  appliance: KIT,
  fruit_veg_portions: Math.max(0, Math.min(6, Math.round((Number(rec.fruit_veg_portions) || 0) * 2) / 2)),
});

// which dinners need a recipe
const todo = [];
for (const [i, meal] of plan.meals.entries()) {
  const day = meal.day || DAYS[i % 7];
  const date = dateForDay(plan.week_start, day);
  if (meal.away) continue;                           // takeaway / out: nothing to cook
  if (meal.leftovers_of) continue;                   // a leftovers night: the page shows how to reheat it
  if (ONE_DAY && day !== ONE_DAY) continue;
  if (ONE_DATE && date !== ONE_DATE) continue;
  const have = store.recipes[date];
  if (REDO_APPLIANCE) {                              // Settings → Cooking changed: rewrite tonight's and later ones written for the other kitchen
    if (date < londonToday() || !have || have.name !== meal.name || ((have.recipe && have.recipe.appliance) || "oven") === KIT) continue;
  } else if (!FORCE && !ONE_DAY && !ONE_DATE && have && have.name === meal.name) continue;
  todo.push({ meal, day, date });
}
if (!todo.length) { console.log(JSON.stringify({ ok: true, written: 0, note: "every dinner already has a recipe" })); process.exit(0); }
const picked = m => (m.cookbook && findRecipe(m.cookbook)) || null;      // a recipe the family chose from a website (Recipes tab)
if (aiProblem && todo.some(t => !picked(t.meal))) { console.error(aiProblem); process.exit(1); }

// a chosen recipe is cooked as the site wrote it, amounts scaled for who's eating that night (no AI)
function fromSite(meal, day, e) {
  const h0 = dinnerHeadcount(hc, day, meal), more = meal.double_for || meal.double_lunch;
  const h = more ? (x => ({ ...h0, portions: h0.portions + x.portions, text: `${h0.text}, plus ${x.text} for ${meal.double_for ? `${DAY_NAMES[meal.double_for]}'s dinner` : `lunch on ${DAY_NAMES[meal.double_lunch]}`}` }))(headcount(hc, more)) : h0;
  const rec = siteRecipe(e, h);
  const blob = [e.name, ...e.ingredients].join(" ");
  rec.allergens = Object.keys(ALLERGENS).filter(k => allergyHits(blob, [{ key: k, ...ALLERGENS[k] }]).length);
  if (more) rec.steps = [...rec.steps, { text: "Cool the extra portion within 2 hours, then keep it covered in the fridge (eat within 2 days and reheat once until piping hot) or freeze it.", minutes: 0, timer: "" }];
  if (KIT === "airfryer") rec.tips = [...rec.tips, "No oven here: anything this recipe bakes can go in the air fryer at about 20°C lower, for a little less time. Check it's piping hot."].slice(0, 3);
  return { ...rec, appliance: KIT };
}

let written = 0;
const failed = [];
async function one({ meal, day, date }) {
  process.stderr.write(`Writing recipe: ${DAY_NAMES[day]} ${meal.name}\n`);
  let rec = null, err = null;
  const e = picked(meal);
  if (e) rec = fromSite(meal, day, e);
  for (let attempt = 1; attempt <= 3 && !rec; attempt++) {
    try {
      const r = await ask(prompt(meal, day, date) + (err && attempt > 1 ? `\n\nYour previous recipe was rejected: ${err.message}.` : ""));
      const p = check(r, attempt);
      if (p.length) err = new Error(p.join(", ")); else rec = tidy(r);
    } catch (e) { err = e; }
  }
  if (!rec) { failed.push(`${day}: ${err && err.message}`); return; }
  // re-read before writing so parallel runs don't lose each other's work
  const cur = readJSON(DATA + "recipes.json", { version: 1, recipes: {} });
  const mine = (preview.dinnerLines || []).filter(l => (l.days || []).includes(day));
  const forSubs = mine.filter(l => subs.has(String(l.sku))).map(l => ({ ordered: l.short || l.title, substitute: subs.get(String(l.sku)) }));
  cur.recipes[date] = { name: meal.name, day, written_at: new Date().toISOString(), recipe: rec, ...(rec.from_site ? { from_site: rec.from_site, cookbook: meal.cookbook } : {}), ...(forSubs.length ? { substitutions: forSubs } : {}) };
  const keepFrom = addDays(londonToday(), -21);
  for (const k of Object.keys(cur.recipes)) if (k < keepFrom) delete cur.recipes[k];
  writeJSON(DATA + "recipes.json", cur);
  written++;
}
const queue = [...todo];
await Promise.all([0, 1, 2].map(async () => { while (queue.length) await one(queue.shift()); }));
console.log(JSON.stringify({ ok: !failed.length, written, failed }));
process.exit(failed.length && !written ? 2 : 0);
