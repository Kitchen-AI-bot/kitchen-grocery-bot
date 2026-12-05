// planner.mjs (v2) - asks OpenAI for a week of family dinners, Monday to Sunday.
// Usage:  node planner.mjs                        plan a new week (writes data/plan-latest.json)
//         node planner.mjs --feedback-file F      same, but starts with extra feedback (e.g. real Tesco prices)
//         node planner.mjs --swap Thu             replace just Thursday's dinner in the current plan
//         node planner.mjs --save                 also record the week in data/history.json
// Uses the AI chosen in Settings (ai.mjs; OpenAI by default, OPENAI_BASE_URL can point at a test server).
import { readFileSync, existsSync } from "node:fs";
import {
  cfg, readJSON, writeJSON, DATA, DAYS, DAY_NAMES, headcount, nextWeekStart, r2,
  basketeer, ratingLists, cupboard, inCupboard, wishlistForPlanner, awayFor, withGuests, AWAY_NAMES, THEMES, allergyList, allergyHits, settings, shop,
  dietList, dietCheckers, dietNeedsHits, meatWithDairy, dietPrompt, SPICE, spiceLevel, appliance,
} from "./lib.mjs";
import { chatJSON, aiReady } from "./ai.mjs";

const c = cfg();
const S = shop();                            // the shop the dinners are bought from (Tesco or Sainsbury's)
const ALLERGY = allergyList(settings());   // whole household: never planned or bought
const DIET = dietList(), DIETX = dietCheckers();   // the house diets (Settings → Diet) and their word checks
const SPICE_L = spiceLevel();                 // how hot the adults like it (null: not set, the AI decides)
const THEME_HEAT = SPICE_L == null ? "medium spiced" : SPICE_L === 0 ? "not spicy at all" : SPICE[SPICE_L].name.toLowerCase() + " spiced";
const argv = process.argv.slice(2);
const argAfter = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
const SWAP = argAfter("--swap");
const FEEDBACK_FILE = argAfter("--feedback-file");
const aiProblem = aiReady();
if (aiProblem) { console.error(aiProblem); process.exit(1); }
if (SWAP && !DAYS.includes(SWAP)) { console.error(`--swap needs one of ${DAYS.join(", ")}`); process.exit(1); }

const history = readJSON(DATA + "history.json", { weeks: [] });
const stapleCost = c.pinned_staples.reduce((s, p) => s + p.qty * p.est_price_gbp, 0);
const foodBudget = c.weekly_budget_gbp - c.extras_allowance_gbp;
const mealsBudget = r2(foodBudget - stapleCost);
const ESTIMATE_SLACK = c.estimate_slack || 1.35;   // the AI's own price guesses run high; real prices are checked later
const QUICK_MAX = c.quick_meal_max_minutes || 30;
const QUICK_DAYS = c.quick_meal_days || ["Mon"];
// a re-run for the same week must not count that week's own (replaced) menu as "recent"
const recent = history.weeks.filter(w => !(w.week_start && w.week_start === (SWAP ? null : nextWeekStart()))).slice(-c.avoid_repeat_weeks).flatMap(w => w.meals);
const { loved, disliked, kidsLoved, kidsNo } = ratingLists();
const wish = SWAP ? { requests: [], voted: [] } : wishlistForPlanner();   // asked for and voted on, on the kitchen page
const cupItems = cupboard().items || [];
const deals = c.clubcard_first === false ? [] : (readJSON(DATA + "deals-latest.json", { deals: [] }).deals || []);
let favNames = [];
try {
  const r = basketeer("favourites", "--limit", "200");
  favNames = [...new Set((r.results || []).filter(f => f.available).map(f => f.title))].slice(0, 120);
} catch { console.error("Favourites unavailable for the planner."); }

const existing = SWAP ? readJSON(DATA + "plan-latest.json") : null;
if (SWAP && (!existing || !existing.meals)) { console.error("No current plan to swap a meal in."); process.exit(1); }
const weekStart = SWAP ? existing.week_start : nextWeekStart();

// away nights (takeaway / out) and guests: a new week reads them from the kitchen page and Settings;
// a swap keeps the plan's own (and swapping an away night plans a dinner for it)
const awayMap = SWAP ? Object.fromEntries(DAYS.map(d => [d, { mode: d !== SWAP && existing.away && existing.away[d] ? existing.away[d] : "cook", adults: 0, kids: 0 }])) : awayFor(weekStart);
if (SWAP) { if (existing.headcount) c.headcount = existing.headcount; } else c.headcount = withGuests(c, awayMap).headcount;
const cookDays = DAYS.filter(d => awayMap[d].mode === "cook");
const awayDays = DAYS.filter(d => awayMap[d].mode !== "cook");
const guestsText = d => { const a = awayMap[d] || {}; const n = (a.adults | 0) + (a.kids | 0); return n ? ` (including ${n} guest${n > 1 ? "s" : ""})` : ""; };
const weekMealsBudget = r2(mealsBudget * cookDays.length / 7);   // no shopping for nights nobody cooks
// theme nights (Indian, Mexican...): a new week takes them from the kitchen page; a swap keeps the old dinner's theme
const themeOf = d => { const t = SWAP ? (d === SWAP && existing.meals.find(m => m.day === SWAP)?.theme) : awayMap[d].theme; return t && THEMES[t] ? t : null; };
const themeDays = cookDays.filter(d => themeOf(d));
const themeRe = t => new RegExp(THEMES[t].re, "i");
const themeLine = d => { const t = THEMES[themeOf(d)]; return `- ${DAY_NAMES[d]} (${d}): ${t.name} night, e.g. ${t.examples}. Add one or two cheap sides that make it feel like a night in, such as ${t.sides}.`; };
let attemptNo = 1;
const awayMeal = (day, mode) => ({ day, name: AWAY_NAMES[mode] || "No dinner", away: mode, cook_minutes: 0, ingredients: [], steps: [] });

// ---------- schema ----------
const schema = {
  name: "weekly_plan",
  strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["meals"],
    properties: {
      meals: {
        type: "array",
        items: {
          type: "object", additionalProperties: false,
          required: ["day", "name", "cook_minutes", "ingredients", "steps"],
          properties: {
            day: { type: "string", enum: DAYS },
            name: { type: "string" },
            cook_minutes: { type: "integer" },
            ingredients: {
              type: "array",
              items: {
                type: "object", additionalProperties: false,
                required: ["search_term", "quantity", "est_cost_gbp"],
                properties: {
                  search_term: { type: "string" },
                  quantity: { type: "integer" },
                  est_cost_gbp: { type: "number" },
                },
              },
            },
            steps: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
  },
};

// ---------- prompt ----------
const whoLine = d => {
  const h = headcount(c, d);
  return `- ${DAY_NAMES[d]}: cooking for ${h.text}${guestsText(d)} (${h.eaters} eating${h.toddlers ? "; the toddler eats a small portion" : ""}).`;
};

function spiceText() {
  if (SPICE_L == null) return "";
  const kids = cookDays.some(d => { const h = headcount(c, d); return h.kids || h.toddlers; });
  return `SPICE: the adults like their food ${SPICE[SPICE_L].rule}.${kids && SPICE_L >= 2 ? " Choose dishes where a mild portion can easily be kept back for the children (the heat goes in at the end, or chilli and hot sauce served on the side)." : ""}`;
}
// Settings → Cooking: an oven, an air fryer instead of an oven, or both
function kitchenText() {
  const k = appliance();
  if (k === "airfryer") return `KITCHEN: there is NO OVEN, only a hob, a microwave and an air fryer. Every dinner must cook on the hob or in a family-size air fryer (no lasagne, big bakes, whole roasts or traybakes that need an oven; a chicken thigh "roast dinner" with air fryer potatoes is fine).`;
  if (k === "both") return `KITCHEN: there is an oven and an air fryer. Dishes where the air fryer does the work (chips, wedges, chicken, fish, sausages, roast veg) are welcome on busy nights.`;
  return "";
}
function rules() {
  return [
    `WHO IS EATING (portions change day to day - buy for that day's people only, never for the whole household every night):`,
    ...cookDays.filter(d => !SWAP || d === SWAP).map(whoLine),
    QUICK_DAYS.some(d => cookDays.includes(d)) && `QUICK NIGHTS: ${QUICK_DAYS.filter(d => cookDays.includes(d)).map(d => DAY_NAMES[d]).join(" and ")} must be ready in ${QUICK_MAX} minutes or less (the shopping arrives on ${DAY_NAMES[(c.delivery || {}).weekday || "Mon"]} between ${(c.delivery || {}).start || "18:00"} and ${(c.delivery || {}).end || "19:00"}), e.g. stir fry, fajitas, pasta, or fish with oven chips.`,
    `Never repeat a meal from this recent list: ${recent.length ? recent.join("; ") : "(none yet)"}.`,
    disliked.length ? `The family did NOT like these, never plan them again: ${disliked.join("; ")}.` : "",
    loved.length ? `The family LOVED these: ${loved.join("; ")}. Bring back one of them this week if it is not in the recent list.` : "",
    kidsLoved.length ? `The children loved these: ${kidsLoved.join("; ")}. Good choices for the children.` : "",
    kidsNo.length ? `The children would not eat these: ${kidsNo.join("; ")}. Avoid them, or only plan them when the side dishes are things children eat.` : "",
    themeDays.length ? [`THEME NIGHTS - these dinners must fit their theme:`, ...themeDays.map(themeLine), `Theme nights are ${THEME_HEAT} for the adults, using a dish where a mild portion can easily be kept back for the children. The sides are normal ingredients inside the budget.`].join("\n") : "",
    ALLERGY.length ? `ALLERGIES IN THE HOUSE - STRICT, SAFETY CRITICAL: someone in this house is allergic to ${ALLERGY.map(a => a.name.toLowerCase()).join(", ")}. No dinner may contain any of these, not even as a minor ingredient, sauce, seasoning, stock or topping. Choose dishes that are naturally free of them, or use a clearly labelled free-from version and say so in the search_term (e.g. "gluten free pasta", "dairy free cheese"). Avoid foods that commonly hide them (for gluten: sausages, burgers, breaded or battered foods, stock cubes, soy sauce; for milk: butter, cheese, cream sauces; for fish: Worcestershire sauce).` : "",
    dietPrompt(DIET),
    spiceText(),
    kitchenText(),
    `Do not use: ${c.dislikes.length ? c.dislikes.join(", ") : "(no restrictions)"}. Dietary notes: ${c.dietary_notes || "none"}.`,
    `Family notes: ${c.family_notes}`,
    `RULES: (1) If a meal includes fish fingers (a kid meal), add an adult supplement as a separate ingredient in the same meal, e.g. breaded haddock fillets or scampi, plus chips and peas. (2) Burgers: buy at least one burger and one bun per person eating that day; ${S.name} buns come in 4 packs. (3) Chicken kievs, nuggets and dippers: everyone eating that day needs at least one piece, so state the pack size in the search_term (e.g. 'chicken kievs 2 pack') and choose the quantity so there are enough pieces. (4) Peas: always use 'garden peas 1kg', never 'frozen peas'. (5) Potatoes: only one potato side per meal, never combine mash with chips or other potatoes; one mashed potato pack is enough.`,
    deals.length ? `THIS WEEK'S ${S.name.toUpperCase()} ${S.card.toUpperCase()} DEALS - build several dinners around these to save money, where they suit the family and the rules (use a short generic search_term for them): ${deals.slice(0, 25).map(d => `${d.title} (${d.deal})`).join("; ")}.` : "",
    favNames.length ? `The family ${S.name} favourites (products they already buy): ${favNames.join("; ")}. Where it suits a meal, build dinners around ingredients like these, but keep every search_term short and generic.` : "",
    cupItems.length ? `ALREADY IN THE CUPBOARD: ${[...new Set(cupItems.map(i => i.name))].join(", ")}. These are already in the house. Use these where they suit a dinner, and when you do, still list them as an ingredient but with quantity 0 so they are not bought.` : "",
    `DINNER INGREDIENTS ONLY. Never include milk, dairy drinks, yoghurts, fruit (bananas, apples, berries etc), juice, squash, drinks, snacks, crisps, biscuits, chocolate, sweets, desserts, cakes or household items. These are bought separately.`,
    `Meal names must be real meals. Never add a total or summary line as a meal.`,
    `Use simple supermarket-pack ingredients. "search_term" must be a short ${S.name} search phrase (e.g. "beef mince 500g"). Share ingredients between meals where sensible to avoid waste. Leave out pantry basics (oil, salt, pepper) unless they need buying.`,
    `QUANTITIES: "quantity" is the number of packs to buy for THAT day's eaters for ONE meal. Be realistic, do not over-buy: a 500g pack of mince feeds 3 to 5 with veg and pasta or rice; a 650g pack of chicken breast feeds 3 or 4 (use quantity 2 for 5 people). Use quantity 1 unless one pack clearly will not feed that day's eaters. Use quantity 0 only for cupboard items.`,
    `RECIPES: for each dinner give "steps": 3 to 6 short cooking steps (under 20 words each) with timings, written for a busy home cook, and "cook_minutes": total minutes from starting to eating.`,
    `Never list these (already bought as staples): ${c.pinned_staples.map(s => s.name).join("; ")}, or plain milk.`,
  ].filter(Boolean).join("\n");
}

function weekPrompt(feedback) {
  return [
    cookDays.length === 7
      ? `Plan 7 different hearty family dinners for the week Monday to Sunday, one per day, to be bought from ${S.name} UK. Give each meal its "day" (Mon to Sun).`
      : `Plan ${cookDays.length} different hearty family dinners, one for each of these days only: ${cookDays.map(d => DAY_NAMES[d]).join(", ")}, to be bought from ${S.name} UK. Give each meal its "day" (${cookDays.join(", ")}). No dinner is needed on ${awayDays.map(d => `${DAY_NAMES[d]} (${awayMap[d].mode === "takeaway" ? "takeaway night" : "eating out"})`).join(", ").replace(/, ([^,]*)$/, " or $1")}, so plan nothing for ${awayDays.length > 1 ? "those days" : "that day"}.`,
    `Budget for ALL dinner ingredients combined: £${weekMealsBudget} (hard limit, estimate realistic ${S.name} prices). Vary cuisines and proteins across the week.`,
    wish.requests.length ? `FAMILY REQUESTS from the kitchen page: ${wish.requests.join("; ")}. Include these this week where they fit the rules and budget; a request that names a day goes on that day.` : "",
    wish.voted.length ? `FAMILY VOTES for this week's dinners: ${wish.voted.map(([n, v]) => `${n} (${v} vote${v > 1 ? "s" : ""})`).join("; ")}. Include the most-voted two or three where they fit the rules and budget.` : "",
    rules(),
    feedback || "",
  ].join("\n");
}

function swapPrompt(old, others, target, feedback) {
  return [
    `Suggest ONE ${old.away ? "" : "replacement "}family dinner for ${DAY_NAMES[SWAP]} (day "${SWAP}"), to be bought from ${S.name} UK. Return a list with exactly one meal.`,
    old.away ? `It was going to be a ${old.away === "takeaway" ? "takeaway night" : "night out"}, but now the family is cooking.` : `It replaces "${old.name}", which the family does not fancy this week, so it must be clearly different from it.`,
    old.theme && THEMES[old.theme] ? `It is ${THEMES[old.theme].name} night, so it must be another ${THEMES[old.theme].name} dinner (e.g. ${THEMES[old.theme].examples}), ${THEME_HEAT} with a mild portion easy to keep back for the children, plus one or two cheap sides such as ${THEMES[old.theme].sides}.` : "",
    `The other dinners this week are: ${others.join("; ")}. Do not repeat any of them or their main protein two nights running.`,
    `Keep the ingredients for this one dinner to about £${target.toFixed(2)} or less.`,
    rules(),
    feedback || "",
  ].join("\n");
}

async function ask(content) {
  return chatJSON({ system: "You are a practical UK family meal planner.", user: content, schema, job: "plan" });
}

// ---------- checks ----------
const BANNED = /(?<!coconut )\bmilk\b|yoghurt|yogurt|crisps|snack|biscuit|chocolate|sweets|dessert|(?<!fish\s)\bcakes?\b|juice|squash|banana|\bapples?\b|berries|blueberr|strawberr|grapes|ice cream/i;
const disWords = (c.dislikes || []).map(d => d.toLowerCase().trim()).filter(d => d && !d.includes(" "));
const DIS = disWords.length ? new RegExp("\\b(" + disWords.join("|") + ")\\b", "i") : null;
const lower = s => String(s || "").toLowerCase();
const term = i => String(i.search_term || "");
const qty = i => Number.isFinite(Number(i.quantity)) ? Number(i.quantity) : 1;
const packOf = (i, dflt = 1) => {
  const t = term(i);
  const m = /(\d+)\s*(?:pack|pk|x|pieces?)\b/i.exec(t);
  if (m) return Number(m[1]);
  const g = /(\d+(?:\.\d+)?)\s*(kg|g)\b/i.exec(t);          // Tesco often lists these by weight, e.g. "chicken dippers 635g"
  if (g) {
    const grams = Number(g[1]) * (g[2].toLowerCase() === "kg" ? 1000 : 1);
    if (/kiev/i.test(t)) return Math.max(1, Math.floor(grams / 125));
    if (/nugget|dipper|goujon|popcorn/i.test(t)) return Math.max(1, Math.floor(grams / 22));
    if (/burger/i.test(t)) return Math.max(1, Math.floor(grams / 113));
  }
  return dflt;
};
const estTotal = meals => meals.flatMap(m => m.ingredients).reduce((s, i) => s + (Number(i.est_cost_gbp) || 0), 0);
const banList = () => new Set([...recent, ...disliked].map(lower));

// Small slips the AI keeps making are fixed here instead of rejecting the whole week.
const fixes = [];
function autoFix(pm) {
  const h = headcount(c, pm.day);
  const name = pm.name || "meal";
  const ings = (pm.ingredients = Array.isArray(pm.ingredients) ? pm.ingredients : []);
  const note = t => fixes.push(`${pm.day || ""} ${name}: ${t}`);
  const set = (i, t) => { if (i.search_term !== t) { note(`"${i.search_term}" -> "${t}"`); i.search_term = t; } };
  for (const i of ings) {
    const t = term(i), tl = lower(t);
    if (qty(i) < 0) { i.quantity = 1; note(`${t} quantity -> 1`); }
    if (qty(i) === 0 && !inCupboard(t, cupItems)) { i.quantity = 1; note(`${t} quantity 0 -> 1 (not in the cupboard)`); }
    if (/\bfrozen peas\b|^peas\b/.test(tl)) set(i, "garden peas 1kg");
    if (/garlic (bulb|clove|head)s?/.test(tl)) set(i, "garlic");
    if (/breaded chicken breast/.test(tl)) set(i, "chicken breast fillets 650g");
    else if (/chicken breast/.test(tl) && !/650g|1kg/.test(tl)) set(i, "chicken breast fillets 650g");
    if (/bell pepper/.test(tl)) set(i, "mixed peppers");
    if (/carrot batons/.test(tl)) set(i, "carrots 1kg");
    if (/stir fry veg/.test(tl) && !/stir fry vegetable mix 320g/.test(tl)) set(i, "stir fry vegetable mix 320g");
  }
  // mixed salad -> the three separate items the family buys
  const salad = ings.findIndex(i => /mixed salad|salad bag/.test(lower(term(i))));
  if (salad >= 0) {
    ings.splice(salad, 1, { search_term: "iceberg lettuce", quantity: 1, est_cost_gbp: 0.7 }, { search_term: "cherry tomatoes", quantity: 1, est_cost_gbp: 1 }, { search_term: "cucumber", quantity: 1, est_cost_gbp: 0.8 });
    note("mixed salad -> lettuce, cherry tomatoes, cucumber");
  }
  if (/fajita/.test(lower(name)) && !ings.some(i => /fajita seasoning|fajita kit/.test(lower(term(i))))) {
    ings.push({ search_term: "fajita seasoning mix", quantity: 1, est_cost_gbp: 1.2 }); note("added fajita seasoning mix");
  }
  const mash = ings.filter(i => /mash/.test(lower(term(i))));
  if (mash.reduce((a, i) => a + qty(i), 0) > 1) { mash.forEach((i, k) => { i.quantity = k ? 0 : 1; }); pm.ingredients = ings.filter(i => !(mash.includes(i) && i.quantity === 0)); note("one mashed potato pack"); }
  // burgers and buns: enough for everyone eating that night
  const burgers = pm.ingredients.filter(i => /burger/.test(lower(term(i))) && !/bun|roll/.test(lower(term(i))));
  if (burgers.length) {
    let buns = pm.ingredients.filter(i => /bun|roll/.test(lower(term(i))));
    const nB = burgers.reduce((s2, i) => s2 + packOf(i, 4) * qty(i), 0);
    if (nB < h.eaters) { const b = burgers[0]; b.quantity = qty(b) + Math.ceil((h.eaters - nB) / packOf(b, 4)); note(`burgers raised to ${b.quantity} pack(s)`); }
    if (!buns.length) { pm.ingredients.push({ search_term: "burger buns 4 pack", quantity: Math.ceil(h.eaters / 4), est_cost_gbp: 1.1 }); note("added burger buns"); buns = pm.ingredients.filter(i => /bun|roll/.test(lower(term(i)))); }
    const nU = buns.reduce((s2, i) => s2 + packOf(i, 4) * qty(i), 0);
    if (nU < h.eaters) { const b = buns[0]; b.quantity = qty(b) + Math.ceil((h.eaters - nU) / packOf(b, 4)); note(`buns raised to ${b.quantity} pack(s)`); }
  }
  if (Array.isArray(pm.steps) && pm.steps.length > 8) { pm.steps = pm.steps.slice(0, 8); note("trimmed steps to 8"); }
  return pm;
}

function checkMeal(pm) {
  const p = [];
  const h = headcount(c, pm.day);
  const name = pm.name || "this meal";
  const ings = pm.ingredients || [];
  const blob = lower(JSON.stringify(pm));
  if (/total|estimated|summary|cost/i.test(name)) p.push(`"${name}" is not a meal; remove it.`);
  if (DIS && DIS.test(name)) p.push(`"${name}" contains a disliked food.`);
  for (const a of allergyHits(name, ALLERGY)) p.push(`"${name}" contains ${a.toLowerCase()}, which someone in the house is allergic to. Choose a different dinner.`);
  for (const d of new Set(allergyHits(name, DIETX))) p.push(`"${name}" doesn't fit the house's ${d} diet. Choose a different dinner.`);
  if (QUICK_DAYS.includes(pm.day) && Number(pm.cook_minutes) > QUICK_MAX) p.push(`${DAY_NAMES[pm.day]} must be ready in ${QUICK_MAX} minutes or less; "${name}" takes ${pm.cook_minutes}. Choose a quicker dinner for ${DAY_NAMES[pm.day]}.`);
  if (!Array.isArray(pm.steps) || pm.steps.length < 3 || pm.steps.length > 8) p.push(`Give 3 to 6 cooking steps for ${name}.`);
  for (const i of ings) {
    if (BANNED.test(term(i))) p.push(`Remove "${term(i)}" (not a dinner ingredient).`);
    if (DIS && DIS.test(term(i))) p.push(`Remove "${term(i)}" (disliked).`);
    for (const a of allergyHits(term(i), ALLERGY)) p.push(`"${term(i)}" in ${name} contains ${a.toLowerCase()} (allergy). Remove it, or use a labelled free-from version in the search_term.`);
    for (const d of new Set(allergyHits(term(i), DIETX))) p.push(`"${term(i)}" in ${name} doesn't fit the ${d} diet. Swap it for something that does, or choose a different dinner.`);
    for (const d of dietNeedsHits(term(i), DIET)) p.push(`"${term(i)}" in ${name}: the ${d} diet needs ${d.toLowerCase()} meat, so put "${d.toLowerCase()}" in the search_term (e.g. "${d.toLowerCase()} ${term(i)}").`);
    if (qty(i) === 0 && !inCupboard(term(i), cupItems)) p.push(`"${term(i)}" has quantity 0 but is not in the cupboard; give it a real quantity.`);
    if (qty(i) < 0) p.push(`"${term(i)}" has a negative quantity.`);
    if (/kiev|nugget|dipper|goujon/i.test(term(i)) && packOf(i) * qty(i) < h.eaters) p.push(`In ${name}, ${h.eaters} people eat on ${DAY_NAMES[pm.day]} so they need at least ${h.eaters} pieces of ${term(i)}; state the pack size in the search_term and raise the quantity.`);
    if (/\bfrozen peas\b|^peas\b/i.test(term(i))) p.push(`Use garden peas 1kg instead of ${term(i)}.`);
  }
  if (DIET.some(d => d.noMeatWithDairy) && meatWithDairy([name, ...ings.map(term)])) p.push(`${name} has meat and dairy together, which the Kosher style diet doesn't allow. Drop the dairy (cheese, butter, cream, milk) or the meat.`);
  if (/garlic bulb|garlic clove|garlic head/.test(blob)) p.push(`Use the search term garlic, not garlic bulb, in ${name}.`);
  const cb = blob.match(/chicken breast[^"]*/);
  if (cb && !/650g|1kg/.test(cb[0])) p.push(`Chicken breast must say 650g, use chicken breast fillets 650g in ${name}.`);
  if (/fajita/.test(lower(name)) && !/fajita seasoning|fajita kit/.test(blob)) p.push(`Fajitas need fajita seasoning mix in ${name}.`);
  if (/mixed salad|salad bag/.test(blob)) p.push(`Do not use mixed salad. Use iceberg lettuce, cherry tomatoes and cucumber separately in ${name}.`);
  if (/bell pepper/.test(blob)) p.push(`Use "mixed peppers" instead of "bell pepper".`);
  if (/carrot batons/.test(blob)) p.push(`Use "carrots 1kg" instead of "carrot batons".`);
  if (/stir fry veg/.test(blob) && !/stir fry vegetable mix 320g/.test(blob)) p.push(`Use "stir fry vegetable mix 320g".`);
  if (/breaded chicken breast/.test(blob)) p.push(`Use "chicken breast fillets" instead of "breaded chicken breast fillets".`);
  const ff = ings.some(i => /fish finger|fish dipper|fish nugget/i.test(term(i))) || /fish finger/i.test(name);
  if (ff && h.adults && !ings.some(i => !/fish finger|fish dipper|fish nugget/i.test(term(i)) && /haddock|cod|scampi|goujon|battered|breaded|salmon|hoki|fillet/i.test(term(i))))
    p.push(`Meal ${name} has fish fingers: add an adult supplement such as breaded haddock fillets or scampi as a separate ingredient.`);
  const burgers = ings.filter(i => /burger/i.test(term(i)) && !/bun|roll/i.test(term(i)));
  const buns = ings.filter(i => /bun|roll/i.test(term(i)));
  if (burgers.length) {
    const nB = burgers.reduce((s, i) => s + packOf(i, 4) * qty(i), 0);
    const nU = buns.reduce((s, i) => s + packOf(i, 4) * qty(i), 0);
    const bunsBreakDiet = allergyHits("burger buns", DIETX).length > 0;   // keto, paleo: bunless burgers are fine
    if (!buns.length && !bunsBreakDiet) p.push(`Burger meal ${name} needs burger buns.`);
    if (nB < h.eaters) p.push(`${name}: ${h.eaters} people eat on ${DAY_NAMES[pm.day]}, so buy at least ${h.eaters} burgers (state the pack size, e.g. beef burgers 4 pack).`);
    if (buns.length && !bunsBreakDiet && nU < Math.min(nB, h.eaters)) p.push(`${name}: buy at least as many buns as burgers eaten (burger buns 4 pack, raise the quantity).`);
  }
  if (ings.some(i => /mash/i.test(term(i))) && ings.some(i => /chips|wedges|roast potato|potatoes/i.test(term(i)))) p.push(`Meal ${name} has mash plus another potato side, use only one.`);
  if (ings.filter(i => /mash/i.test(term(i))).reduce((a, i) => a + qty(i), 0) > 1) p.push(`Only 1 mashed potato pack is needed in ${name}.`);
  return p;
}

function checkWeek(plan) {
  const p = [];
  const meals = plan.meals || [];
  if (meals.length !== cookDays.length) p.push(`Need exactly ${cookDays.length} meals, one for each of: ${cookDays.join(", ")}.`);
  const days = meals.map(m => m.day);
  const missingDays = cookDays.filter(d => !days.includes(d));
  if (missingDays.length) p.push(`Each of these days needs one dinner; missing: ${missingDays.join(", ")}.`);
  const onAway = days.filter(d => awayDays.includes(d));
  if (onAway.length) p.push(`No dinner on ${[...new Set(onAway)].join(", ")} (nobody is cooking that night); remove ${onAway.length > 1 ? "those" : "it"}.`);
  const dup = days.filter((d, i) => days.indexOf(d) !== i);
  if (dup.length) p.push(`Only one dinner per day; ${[...new Set(dup)].join(", ")} appear more than once.`);
  const est = estTotal(meals);
  if (est > weekMealsBudget * ESTIMATE_SLACK) p.push(`Estimated cost £${est.toFixed(2)} is well over £${weekMealsBudget}; make it cheaper.`);
  const bans = banList();
  const rep = meals.map(m => lower(m.name).trim()).filter(n => bans.has(n));
  if (rep.length) p.push(`Repeated or disliked meals: ${rep.join(", ")}.`);
  const names = meals.map(m => lower(m.name).trim());
  if (new Set(names).size !== names.length) p.push(`All the dinners must be different.`);
  const chipsMeals = meals.filter(m => /(?<!tortilla )chips/.test(lower(JSON.stringify(m.ingredients)))).length;
  if (chipsMeals > 1) p.push(`Chips appear in ${chipsMeals} dinners; use chips in at most one.`);
  for (const m of meals) p.push(...checkMeal(m));
  // a theme night has to fit its theme (asked firmly at first, then let go so a week is never lost over it)
  if (attemptNo <= 3) for (const d of themeDays) {
    const m = meals.find(x => x.day === d), t = themeOf(d);
    if (m && !themeRe(t).test(`${m.name} ${JSON.stringify(m.ingredients)}`)) p.push(`${DAY_NAMES[d]} is ${THEMES[t].name} night, so it must be a ${THEMES[t].name} dinner (e.g. ${THEMES[t].examples}); "${m.name}" isn't.`);
  }
  return p;
}

function checkSwap(plan, old, others, target) {
  const p = [];
  const meals = plan.meals || [];
  if (meals.length !== 1) p.push(`Return exactly one meal.`);
  const m = meals[0];
  if (!m) return p;
  m.day = SWAP;
  const n = lower(m.name).trim();
  if (!old.away && n === lower(old.name).trim()) p.push(`That is the same meal as before; suggest something different.`);
  if (others.map(lower).includes(n)) p.push(`"${m.name}" is already on this week's menu.`);
  if (banList().has(n)) p.push(`"${m.name}" was eaten recently or was disliked.`);
  const est = estTotal([m]);
  if (est > target * 1.6) p.push(`Estimated £${est.toFixed(2)} is too much for one dinner; keep it near £${target.toFixed(2)}.`);
  const otherChips = existing.meals.filter(x => x.day !== SWAP && !x.away && /chips/.test(lower(JSON.stringify(x.ingredients)))).length;
  if (otherChips && /chips/.test(lower(JSON.stringify(m.ingredients)))) p.push(`Chips are already on another night this week; choose a different side.`);
  p.push(...checkMeal(m));
  if (old.theme && THEMES[old.theme] && attemptNo <= 2 && !themeRe(old.theme).test(`${m.name} ${JSON.stringify(m.ingredients)}`)) p.push(`It is ${THEMES[old.theme].name} night: suggest a ${THEMES[old.theme].name} dinner (e.g. ${THEMES[old.theme].examples}).`);
  return p;
}

// ---------- run ----------
let feedback = FEEDBACK_FILE && existsSync(FEEDBACK_FILE) ? readFileSync(FEEDBACK_FILE, "utf8").trim() : "";
let plan = null, ok = false;

if (!SWAP) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    attemptNo = attempt;
    plan = await ask(weekPrompt(feedback));
    (plan.meals || []).forEach(autoFix);
    const problems = checkWeek(plan);
    if (!problems.length) { ok = true; break; }
    console.error(`Attempt ${attempt} rejected: ${problems.join(" ")}`);
    feedback = "Your previous plan was rejected: " + problems.join(" ");
  }
  if (!ok) { console.error("\nThe planner could not produce a valid menu after 6 attempts. Nothing was saved. Please run it again."); process.exit(1); }
  for (const m of plan.meals) if (themeOf(m.day)) m.theme = themeOf(m.day);
  for (const d of awayDays) plan.meals.push(awayMeal(d, awayMap[d].mode));     // takeaway / out nights keep their place in the week
  plan.meals.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));
  const guests = Object.fromEntries(DAYS.filter(d => (awayMap[d].adults | 0) + (awayMap[d].kids | 0)).map(d => [d, { adults: awayMap[d].adults | 0, kids: awayMap[d].kids | 0 }]));
  plan = { version: 2, week_start: weekStart, generated_at: new Date().toISOString(), meals_budget: weekMealsBudget, meals: plan.meals,
    away: Object.fromEntries(awayDays.map(d => [d, awayMap[d].mode])), guests, headcount: c.headcount };
} else {
  const old = existing.meals.find(m => m.day === SWAP);
  if (!old) { console.error(`No ${SWAP} dinner in the current plan.`); process.exit(1); }
  const others = existing.meals.filter(m => m.day !== SWAP && !m.away).map(m => m.name);
  const preview = readJSON(DATA + "basket-preview.json", {});
  // aim for this dinner's real cost, but never less than the week's average dinner (the receipt flags it if the week goes over)
  const weekAvg = preview.totals ? preview.totals.dinners / Math.max(1, existing.meals.filter(m => !m.away).length) : 0;
  const target = Math.max(5, weekAvg, (preview.mealCosts && preview.mealCosts[SWAP]) || estTotal([old]));
  let one = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    attemptNo = attempt;
    const res = await ask(swapPrompt(old, others, target, feedback));
    (res.meals || []).forEach(m => { m.day = SWAP; autoFix(m); });
    const problems = checkSwap(res, old, others, target);
    if (!problems.length) { one = res.meals[0]; ok = true; break; }
    console.error(`Swap attempt ${attempt} rejected: ${problems.join(" ")}`);
    feedback = "Your previous suggestion was rejected: " + problems.join(" ");
  }
  if (!ok) { console.error(`\nCould not find a replacement for ${DAY_NAMES[SWAP]}. Nothing changed.`); process.exit(1); }
  one.day = SWAP;
  if (old.theme) one.theme = old.theme;
  const away = { ...(existing.away || {}) }; delete away[SWAP];
  plan = { ...existing, away, meals: existing.meals.map(m => (m.day === SWAP ? one : m)), swaps: [...(existing.swaps || []), { day: SWAP, from: old.name, to: one.name, at: new Date().toISOString() }] };
}

console.log(`\nWeek starting ${plan.week_start}. Meals budget: £${mealsBudget}  (staples £${stapleCost.toFixed(2)} + extras £${c.extras_allowance_gbp} reserved)`);
for (const m of plan.meals) {
  if (m.away) { console.log(`\n${m.day}: ${m.name}  (nobody cooking)`); continue; }
  console.log(`\n${m.day}: ${m.name}  (${headcount(c, m.day).text}, ${m.cook_minutes} min)`);
  m.ingredients.forEach(x => console.log(`   - ${x.quantity} x ${x.search_term}  (~£${Number(x.est_cost_gbp).toFixed(2)})`));
}
console.log(`\nEstimated dinner total: £${estTotal(plan.meals).toFixed(2)}`);
if (fixes.length) console.log(`Auto-fixed: ${[...new Set(fixes)].join("; ")}`);
writeJSON(DATA + "plan-latest.json", plan);
if (argv.includes("--save")) {
  history.weeks.push({ date: new Date().toISOString().slice(0, 10), meals: plan.meals.filter(m => !m.away).map(m => m.name) });
  writeJSON(DATA + "history.json", history);
  console.log("Saved to history.");
}
