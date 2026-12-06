// cooknow.mjs - "What can I make right now?": dinner tonight from what's already in the house, with no shopping.
// A photo of the fridge (optional) plus the Cupboard and Freezer lists go to the AI chosen in Settings; it suggests
// three dinners, and the one you pick gets a full recipe that opens in cook mode.
// Also writes the recipe format cook mode uses for dishes that aren't in the week's plan.
import { cfg, readJSON, writeJSON, DATA, DAYS, settings, headcount, cupboard, londonToday, allergyList, allergyHits, dietList, dietCheckers, dietPrompt,
  tidyNutrition, ALLERGENS, appliance, SPICE, spiceLevel, ratingLists } from "./lib.mjs";
import { chatJSON } from "./ai.mjs";
import { isFreezer } from "./freezer.mjs";

const FILE = DATA + "cooknow.json";
const todayKey = () => DAYS[(new Date(londonToday() + "T12:00:00Z").getUTCDay() + 6) % 7];
export const tonightPeople = () => headcount(cfg(), todayKey());

const IDEAS = {
  name: "cook_now_ideas", strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["seen", "ideas", "note"],
    properties: {
      seen: { type: "array", items: { type: "string" } },
      ideas: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "uses", "minutes", "why"],
        properties: { name: { type: "string" }, uses: { type: "array", items: { type: "string" } }, minutes: { type: "integer" }, why: { type: "string" } } } },
      note: { type: "string" },
    },
  },
};
// the cook mode recipe (the same shape as recipes.mjs writes, without the picture and air fryer extras)
export const RECIPE = {
  name: "recipe", strict: true,
  schema: {
    type: "object", additionalProperties: false,
    required: ["serves", "prep_minutes", "cook_minutes", "oven_c", "fan_c", "gas_mark", "equipment", "ingredients", "steps", "tips", "little_ones", "nutrition", "allergens", "fruit_veg_portions"],
    properties: {
      serves: { type: "string" }, prep_minutes: { type: "integer" }, cook_minutes: { type: "integer" },
      oven_c: { type: "integer" }, fan_c: { type: "integer" }, gas_mark: { type: "integer" },
      equipment: { type: "array", items: { type: "string" } },
      ingredients: { type: "array", items: { type: "object", additionalProperties: false, required: ["amount", "item", "source"],
        properties: { amount: { type: "string" }, item: { type: "string" }, source: { type: "string", enum: ["shop", "cupboard", "basics"] } } } },
      steps: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "minutes", "timer"],
        properties: { text: { type: "string" }, minutes: { type: "integer" }, timer: { type: "string" } } } },
      tips: { type: "array", items: { type: "string" } }, little_ones: { type: "string" },
      nutrition: { type: "object", additionalProperties: false, required: ["portion_g", "kcal", "protein_g", "carbs_g", "sugars_g", "fat_g", "saturates_g", "fibre_g", "salt_g"],
        properties: { portion_g: { type: "number" }, kcal: { type: "number" }, protein_g: { type: "number" }, carbs_g: { type: "number" }, sugars_g: { type: "number" }, fat_g: { type: "number" }, saturates_g: { type: "number" }, fibre_g: { type: "number" }, salt_g: { type: "number" } } },
      allergens: { type: "array", items: { type: "string", enum: Object.keys(ALLERGENS) } },
      fruit_veg_portions: { type: "number" },
    },
  },
};
const clip = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const steps = list => (list || []).map(s => ({ text: clip(s.text, 500), minutes: Math.max(0, Math.min(240, s.minutes | 0)), timer: (s.minutes | 0) > 0 ? clip(s.timer || "Timer", 30) : "" })).filter(s => s.text);
export function tidyRecipe(rec, kit = appliance()) {
  return {
    serves: clip(rec.serves, 80), prep_minutes: Math.max(0, rec.prep_minutes | 0), cook_minutes: Math.max(0, rec.cook_minutes | 0),
    ...(kit === "airfryer" ? { oven_c: 0, fan_c: 0, gas_mark: 0 } : { oven_c: Math.max(0, rec.oven_c | 0), fan_c: Math.max(0, rec.fan_c | 0), gas_mark: Math.max(0, rec.gas_mark | 0) }),
    equipment: (rec.equipment || []).map(x => clip(x, 40)).slice(0, 10),
    ingredients: (rec.ingredients || []).map(i => ({ amount: clip(i.amount, 40), item: clip(i.item, 120), source: ["shop", "cupboard", "basics"].includes(i.source) ? i.source : "cupboard" })).filter(i => i.item).slice(0, 40),
    steps: steps(rec.steps).slice(0, 20), tips: (rec.tips || []).map(x => clip(x, 200)).slice(0, 3), little_ones: clip(rec.little_ones, 300),
    nutrition: rec.nutrition ? tidyNutrition(rec.nutrition) : null, allergens: [...new Set((rec.allergens || []).filter(k => ALLERGENS[k]))],
    fruit_veg_portions: Math.max(0, Math.min(6, Math.round((Number(rec.fruit_veg_portions) || 0) * 2) / 2)),
    label_checks: [], key_steps: [], air_fryer: { suitable: kit === "airfryer", main: kit === "airfryer", temp_c: 0, minutes: 0, steps: [] }, appliance: kit,
  };
}
// the house rules every recipe follows (allergies, diet, spice, kitchen)
export function houseRules(h) {
  const st = settings(), c = cfg(), ALLERGY = allergyList(st), DIET = dietList(st), sp = spiceLevel(st), kit = appliance(st);
  return [
    dietPrompt(DIET),
    sp != null && SPICE[sp] ? `SPICE: make it ${SPICE[sp].rule} for the adults.${h && (h.kids || h.toddlers) && sp >= 2 ? " Keep a mild portion back for the children before the heat goes in." : ""}` : "",
    `Never use: ${(c.dislikes || []).join(", ") || "nothing"}. Dietary notes: ${c.dietary_notes || "none"}.`,
    ALLERGY.length ? `ALLERGIES - STRICT, SAFETY CRITICAL: someone in this house is allergic to ${ALLERGY.map(a => a.name.toLowerCase()).join(", ")}. Nothing may contain these in any form.` : "",
    kit === "airfryer" ? "KITCHEN: there is NO OVEN, only a hob, a microwave and an air fryer. Cook with those only; oven_c, fan_c and gas_mark are 0." : kit === "both" ? "KITCHEN: there is an oven and an air fryer; use the air fryer where it's quicker." : "",
  ].filter(Boolean).join("\n");
}
export function recipeProblems(rec, name) {
  const st = settings(), ALLERGY = allergyList(st), DIETX = dietCheckers(st), p = [];
  const texts = [name, ...(rec.ingredients || []).map(i => i.item), ...(rec.tips || [])];
  const bad = new Set();
  for (const t of texts) for (const a of allergyHits(t, ALLERGY)) bad.add(a);
  for (const a of ALLERGY) if ((rec.allergens || []).includes(a.key)) bad.add(a.name);
  if (bad.size) p.push(`it contains ${[...bad].join(", ").toLowerCase()} (allergy) - rewrite it without them`);
  const diet = new Set(); for (const t of texts) for (const d of allergyHits(t, DIETX)) diet.add(d);
  if (diet.size) p.push(`it doesn't fit the ${[...diet].join(" and ")} diet`);
  if (!rec.ingredients || rec.ingredients.length < 2) p.push("too few ingredients");
  if (!rec.steps || rec.steps.length < 3) p.push("too few steps");
  return p;
}
export const RECIPE_FORMAT = [
  `FORMAT: "serves" e.g. "2 adults and 1 child". "prep_minutes" and "cook_minutes" whole numbers. "oven_c", "fan_c", "gas_mark": the oven temperature if the oven is used, else 0.`,
  `"equipment": pans and tools. "ingredients": each with a UK "amount" and "item"; "source" is cupboard (in the house) or basics (oil, salt, pepper, water, butter).`,
  `"steps": 4 to 10 clear steps with the heat, timings and what it should look like. For any step with a wait set "minutes" and a 1 to 3 word "timer", otherwise 0 and "".`,
  `Food safety: chicken, mince and burgers piping hot with no pink (75°C); fish until it flakes; anything from the freezer defrosted properly (microwave defrost is fine) and cooked straight away.`,
  `"tips": up to 3. "little_ones": one sentence for any children, or "". "nutrition": one adult portion. "fruit_veg_portions": 5-a-day portions in one adult portion, to the nearest half. "allergens": which of the 14 UK allergens it contains.`,
].join("\n");

export const cookNowView = () => readJSON(FILE, null);
export async function cookNowIdeas(jpeg) {
  const st = settings(), c = cfg(), h = tonightPeople(), ALLERGY = allergyList(st), DIETX = dietCheckers(st);
  const items = cupboard().items || [];
  const cup = [...new Set(items.filter(i => !isFreezer(i.place)).map(i => i.name))], frz = [...new Set(items.filter(i => isFreezer(i.place)).map(i => i.name))];
  if (!jpeg && !cup.length && !frz.length) return [409, { error: "take a photo of the fridge, or add what's in the cupboard and freezer first (Cupboard)" }];
  const { kidsNo } = ratingLists();
  const text = [
    jpeg ? "The photo is of this UK family's fridge. List the food you can see in it (short generic names, no brands) in \"seen\"." : `There's no fridge photo; "seen" is an empty list.`,
    cup.length ? `In the cupboard: ${cup.join("; ")}.` : "", frz.length ? `In the freezer: ${frz.join("; ")}.` : "",
    `Suggest 3 different dinners for TONIGHT for ${h.text}, using ONLY what's in the fridge, cupboard and freezer, plus basics (oil, salt, pepper, butter, water, flour, and common dried herbs and spices). NOTHING may need buying.`,
    `Ready in about 45 minutes or less (frozen food can be defrosted in the microwave). For each: "name" (a real dinner), "uses" (the things from the house it uses, as named above or seen), "minutes" (start to eating), "why" (one short friendly line under 14 words).`,
    kidsNo.length ? `The children won't eat: ${kidsNo.join("; ")}.` : "",
    houseRules(h),
    `If there isn't enough for a proper dinner, return fewer ideas (or none) and say why in "note" (one short sentence); otherwise "note" is "".`,
  ].filter(Boolean).join("\n");
  const user = jpeg ? [{ type: "text", text }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + jpeg.toString("base64"), detail: "high" } }] : text;
  const out = await chatJSON({ system: "You are a practical UK family cook who makes dinner from whatever is in the house.", user, schema: IDEAS, timeoutMs: 120000, job: "cooknow" });
  const ok = t => !allergyHits(t, ALLERGY).length && !allergyHits(t, DIETX).length;
  const ideas = (out.ideas || []).filter(i => i && i.name && [i.name, ...(i.uses || [])].every(ok)).slice(0, 4).map(i => ({
    name: clip(i.name, 60), uses: (i.uses || []).map(x => clip(x, 40)).filter(Boolean).slice(0, 10), minutes: Math.max(5, Math.min(120, i.minutes | 0 || 30)), why: clip(i.why, 120) }));
  const res = { at: new Date().toISOString(), date: londonToday(), people: h.text, photo: !!jpeg, seen: (out.seen || []).map(x => clip(x, 40)).filter(Boolean).slice(0, 40),
    cupboard: cup.length, freezer: frz.length, ideas, note: clip(out.note, 200) || (ideas.length ? "" : "Nothing came up: try a clearer photo, or add more to the Cupboard list."), recipes: {} };
  writeJSON(FILE, res);
  return [200, res];
}
export async function cookNowRecipe(name) {
  const cur = cookNowView();
  const idea = cur && (cur.ideas || []).find(i => i.name === name);
  if (!idea) return [404, { error: "pick one of the ideas" }];
  if (cur.recipes && cur.recipes[name]) return [200, { name, recipe: cur.recipes[name] }];
  const h = tonightPeople();
  const base = [
    `Write a complete, reliable recipe for "${idea.name}", tonight's dinner in the UK, made only from what's already in the house: ${idea.uses.join(", ")}${(cur.seen || []).length ? ` (the fridge also has: ${cur.seen.join(", ")})` : ""}.`,
    `Cooking for ${h.text}. Portions: adults a full portion, a child about three quarters, a toddler about half. Nothing may need buying: only those things plus basics (oil, salt, pepper, butter, water, flour, common dried herbs and spices).`,
    `About ${idea.minutes} minutes from starting to eating.`, houseRules(h), RECIPE_FORMAT,
  ].join("\n");
  let rec = null, err = null;
  for (let attempt = 1; attempt <= 2 && !rec; attempt++) {
    const r = await chatJSON({ system: "You are an experienced UK home cook who writes clear, safe, family-friendly recipes.", user: base + (err ? `\nYour previous recipe was rejected: ${err}.` : ""), schema: RECIPE, timeoutMs: 120000, job: "cooknow" });
    const p = recipeProblems(r, idea.name);
    if (p.length) err = p.join(", "); else rec = tidyRecipe(r);
  }
  if (!rec) return [422, { error: "couldn't write a safe recipe for that one: " + err }];
  const now = readJSON(FILE, cur) || cur;
  now.recipes = { ...(now.recipes || {}), [name]: rec };
  writeJSON(FILE, now);
  return [200, { name, recipe: rec }];
}
