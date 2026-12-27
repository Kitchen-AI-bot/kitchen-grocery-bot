// planner.mjs (v2) - asks OpenAI for a week of family dinners, Monday to Sunday.
// Usage:  node planner.mjs                        plan a new week (writes data/plan-latest.json)
//         node planner.mjs --feedback-file F      same, but starts with extra feedback (e.g. real Tesco prices)
//         node planner.mjs --swap Thu             replace just Thursday's dinner in the current plan
//         node planner.mjs --full                 a whole new menu for this week from today on (none of the old dinners come back)
//         node planner.mjs --swap Thu --recipe ID  Thursday becomes a saved recipe (Recipes tab: "This week")
//         node planner.mjs --save                 also record the week in data/history.json
// Uses the AI chosen in Settings (ai.mjs; OpenAI by default, OPENAI_BASE_URL can point at a test server).
import { readFileSync, existsSync } from "node:fs";
import {
  cfg, readJSON, writeJSON, DATA, DAYS, DAY_NAMES, headcount, nextWeekStart, r2, londonToday, dateForDay,
  basketeer, ratingLists, cupboard, inCupboard, wishlistForPlanner, awayFor, withGuests, AWAY_NAMES, THEMES, allergyList, allergyHits, settings, shop,
  dietList, dietCheckers, dietNeedsHits, meatWithDairy, dietPrompt, SPICE, spiceLevel, appliance, wishlist,
} from "./lib.mjs";
import { findRecipe, servesNumber } from "./cookbook.mjs";
import { chatJSON, aiReady } from "./ai.mjs";
import { LUNCH_DAYS } from "./daymeals.mjs";
import { addNeeds, proteinGaps, aiDoubleCheck } from "./mealcheck.mjs";
import { kidsTeaDays, pickKidsTeas, kidsTeaCost, kidsShare, kidsLunchDays, kidsTeaOptions } from "./kidstea.mjs";

const c = cfg();
const S = shop();                            // the shop the dinners are bought from (Tesco or Sainsbury's)
const ALLERGY = allergyList(settings());   // whole household: never planned or bought
const DIET = dietList(), DIETX = dietCheckers();   // the house diets (Settings → Diet) and their word checks
const SPICE_L = spiceLevel();                 // how hot the adults like it (null: not set, the AI decides)
const THEME_HEAT = SPICE_L == null ? "medium spiced" : SPICE_L === 0 ? "not spicy at all" : SPICE[SPICE_L].name.toLowerCase() + " spiced";
const argv = process.argv.slice(2);
const argAfter = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
const SWAP = argAfter("--swap");
const IDEA = argAfter("--idea");
if (argv.includes("--idea") && (!SWAP || !dinners.some(x => x.name === IDEA))) throw new Error("Unknown dinner idea");
const FULL = !SWAP && argv.includes("--full");          // "Swap the whole menu": this week's dinners from today on, all new
const FEEDBACK_FILE = argAfter("--feedback-file");
const RECIPE_ID = argAfter("--recipe");                  // with --swap: that night becomes this saved recipe
const aiProblem = aiReady();
if (aiProblem) { console.error(aiProblem); process.exit(1); }
if (SWAP && !DAYS.includes(SWAP)) { console.error(`--swap needs one of ${DAYS.join(", ")}`); process.exit(1); }

const history = readJSON(DATA + "history.json", { weeks: [] });
const PLAN0 = SWAP || FULL ? readJSON(DATA + "plan-latest.json") : null;     // the plan being changed
if ((SWAP || FULL) && (!PLAN0 || !PLAN0.meals)) { console.error(SWAP ? "No current plan to swap a meal in." : "No current plan to swap."); process.exit(1); }
// a full swap keeps what's already been eaten (and a leftovers night whose dinner has been cooked), and nights nobody cooks
const TODAY = londonToday();
const KEEP = new Set(FULL ? PLAN0.meals.filter(m => !m.away && (dateForDay(PLAN0.week_start, m.day) < TODAY || (m.leftovers_of && dateForDay(PLAN0.week_start, m.leftovers_of) < TODAY))).map(m => m.day) : []);
const KEPT_MENU = FULL ? PLAN0.meals.filter(m => KEEP.has(m.day) && !m.leftovers_of).map(m => m.name) : [];
const OLD_MENU = FULL ? PLAN0.meals.filter(m => !m.away && !m.leftovers_of && !KEEP.has(m.day)).map(m => m.name) : [];
// dinners swapped out this week never come back this week (a whole menu, or one night at a time)
const SWAPPED_OUT = PLAN0 ? [...new Set([...(PLAN0.swapped_out || []), ...(PLAN0.swaps || []).map(x => x.from).filter(x => typeof x === "string")])] : [];
const stapleCost = c.pinned_staples.reduce((s, p) => s + p.qty * p.est_price_gbp, 0);
const foodBudget = c.weekly_budget_gbp - c.extras_allowance_gbp;
const mealsBudget = r2(foodBudget - stapleCost);
const ESTIMATE_SLACK = c.estimate_slack || 1.35;   // the AI's own price guesses run high; real prices are checked later
const QUICK_MAX = c.quick_meal_max_minutes || 30;
const QUICK_DAYS = c.quick_meal_days || ["Mon"];
// a re-run for the same week must not count that week's own (replaced) menu as "recent"
const recent = history.weeks.filter(w => !(w.week_start && w.week_start === (SWAP ? null : FULL ? PLAN0.week_start : nextWeekStart()))).slice(-c.avoid_repeat_weeks).flatMap(w => w.meals);
const { loved, disliked, kidsLoved, kidsNo } = ratingLists();
const wish = SWAP || FULL ? { requests: [], voted: [] } : wishlistForPlanner();   // asked for and voted on, on the kitchen page (for next week)
// recipes the family picked from websites (Recipes tab): a new week plans every one; "This week" puts one on a night
const PICKS0 = FULL ? [] : SWAP ? (RECIPE_ID ? [findRecipe(RECIPE_ID)] : []) : (wishlist().requests || []).filter(r => r.cookbook).map(r => findRecipe(r.cookbook));
if (SWAP && RECIPE_ID && !PICKS0[0]) { console.error("That recipe isn't saved any more."); process.exit(1); }
const cupItems = cupboard().items || [];
const deals = c.clubcard_first === false ? [] : (readJSON(DATA + "deals-latest.json", { deals: [] }).deals || []);
let favNames = [];
try {
  const r = basketeer("favourites", "--limit", "200");
  favNames = [...new Set((r.results || []).filter(f => f.available).map(f => f.title))].slice(0, 120);
} catch { console.error("Favourites unavailable for the planner."); }

const existing = PLAN0;
const weekStart = SWAP || FULL ? existing.week_start : nextWeekStart();

// away nights (takeaway / out) and guests: a new week reads them from the kitchen page and Settings;
// a swap keeps the plan's own (and swapping an away night plans a dinner for it)
const awayMap = SWAP ? Object.fromEntries(DAYS.map(d => [d, { mode: d !== SWAP && existing.away && existing.away[d] ? existing.away[d] : "cook", adults: 0, kids: 0 }]))
  : FULL ? Object.fromEntries(DAYS.map(d => { const m = existing.meals.find(x => x.day === d) || {}; return [d, { mode: KEEP.has(d) ? "keep" : m.away || "cook", adults: 0, kids: 0, theme: !m.away && THEMES[m.theme] ? m.theme : null }]; }))
    : awayFor(weekStart);
if (SWAP || FULL) { if (existing.headcount) c.headcount = existing.headcount; } else c.headcount = withGuests(c, awayMap).headcount;
// Settings → Household → Kids' tea: on those nights the children have their own easy tea (kidstea.mjs, bought with that
// night's shopping) and the planned dinner is for the adults only. A swap or a full swap keeps each night's kids' tea.
const HC_FULL = Object.fromEntries(DAYS.map(d => { const h = headcount(c, d); return [d, { adults: h.adults, kids: h.kids, toddlers: h.toddlers }]; }));
const LAST_PLAN = !SWAP && !FULL ? readJSON(DATA + "plan-latest.json") : null;
const KT = SWAP ? Object.fromEntries(existing.meals.filter(m => m.day === SWAP && m.kids_tea).map(m => [m.day, m.kids_tea]))
  : FULL ? Object.fromEntries(existing.meals.filter(m => !KEEP.has(m.day) && !m.away && m.kids_tea).map(m => [m.day, m.kids_tea]))
    : newKidsTeas();
// a new week: fresh kids' teas, not last week's; a re-plan of the same week (real prices) keeps the ones already picked
function newKidsTeas() {
  const days = kidsTeaDays({ cookDays: DAYS.filter(d => awayMap[d].mode === "cook"), c, weekStart });
  const same = LAST_PLAN && LAST_PLAN.week_start === weekStart ? Object.fromEntries((LAST_PLAN.meals || []).filter(m => m.kids_tea && days.includes(m.day)).map(m => [m.day, m.kids_tea])) : {};
  const prev = LAST_PLAN && LAST_PLAN.week_start !== weekStart ? (LAST_PLAN.meals || []).filter(m => m.kids_tea).map(m => m.kids_tea.name) : [];
  const fresh = pickKidsTeas(days.filter(d => !same[d]), d => headcount(c, d), [...prev, ...Object.values(same).map(x => x.name)]);
  return Object.fromEntries(days.filter(d => same[d] || fresh[d]).map(d => [d, same[d] || fresh[d]]));
}
const KT_DAYS = Object.keys(KT);
// Settings → Household → Kids' lunch: the children's lunch on the chosen days (lunch budget). A swap keeps the week's.
const KL = SWAP || FULL ? null : newKidsLunches();
function newKidsLunches() {
  const days = kidsLunchDays({ c: { ...c, headcount: HC_FULL } });
  const old = LAST_PLAN && LAST_PLAN.kids_lunch ? LAST_PLAN.kids_lunch : {};
  const same = LAST_PLAN && LAST_PLAN.week_start === weekStart ? Object.fromEntries(days.filter(d => old[d]).map(d => [d, old[d]])) : {};
  const prev = LAST_PLAN && LAST_PLAN.week_start !== weekStart ? Object.values(old).map(x => x.name) : [];
  const fresh = pickKidsTeas(days.filter(d => !same[d]), d => HC_FULL[d], [...prev, ...Object.values(same).map(x => x.name)], kidsTeaOptions(settings(), c, "lunch"));
  const out = Object.fromEntries(days.filter(d => same[d] || fresh[d]).map(d => [d, same[d] || fresh[d]]));
  return Object.keys(out).length ? out : null;
}
if (KT_DAYS.length) c.headcount = { ...HC_FULL, ...Object.fromEntries(KT_DAYS.map(d => [d, { adults: HC_FULL[d].adults, kids: 0, toddlers: 0 }])) };   // the dinner: adults only
// Settings → Cooking → Cook once, eat twice: one dinner is a double batch, and the extra is a later dinner (nothing is
// bought for that night) or the next day's lunch. The bot picks the nights; cooked leftovers are eaten within 2 days.
const LEFT = SWAP ? null : leftoverNights();
function leftoverNights() {
  const st = settings();
  if (st.leftovers !== true) return null;
  const cook0 = DAYS.filter(d => awayMap[d].mode === "cook"), quick = c.quick_meal_days || ["Mon"];
  const plain = d => cook0.includes(d) && !awayMap[d].theme && !KT_DAYS.includes(d);
  const after = (d, n) => DAYS[DAYS.indexOf(d) + n];
  if (st.leftovers_use === "lunch" && st.lunch === true) {
    const lunchDays = LUNCH_DAYS[st.lunch_days] || DAYS;
    for (const a of cook0) { const b = after(a, 1); if (plain(a) && !quick.includes(a) && b && lunchDays.includes(b)) return { mode: "lunch", a, b }; }
    return null;
  }
  const pairs = [];
  for (const a of cook0) for (const n of [2, 1]) {
    const b = after(a, n);
    if (plain(a) && !quick.includes(a) && b && plain(b) && headcount(c, b).eaters <= headcount(c, a).eaters + 2) pairs.push({ a, b, quick: quick.includes(b) });
  }
  const pick = pairs.find(x => x.quick) || pairs[0];          // a quick night suits reheating best
  return pick ? { mode: "dinner", a: pick.a, b: pick.b } : null;
}
const LEFT_NIGHT = LEFT && LEFT.mode === "dinner" ? LEFT.b : null;
const cookDays = DAYS.filter(d => awayMap[d].mode === "cook" && d !== LEFT_NIGHT);
const awayDays = DAYS.filter(d => !["cook", "keep"].includes(awayMap[d].mode));
const guestsText = d => { const a = awayMap[d] || {}; const n = (a.adults | 0) + (a.kids | 0); return n ? ` (including ${n} guest${n > 1 ? "s" : ""})` : ""; };
const weekMealsBudget0 = mealsBudget * (cookDays.length + (LEFT_NIGHT ? 1 : 0)) / 7;   // no shopping for nights nobody cooks (the leftovers night is in the double batch)
// the kids' teas come out of the same food budget: what they cost, less the children's share of those nights' family dinners
const KT_RESERVE = SWAP ? 0 : Math.max(0, kidsTeaCost(KT) - KT_DAYS.reduce((s, d) => s + (mealsBudget / 7) * kidsShare(HC_FULL[d]), 0));
const weekMealsBudget = r2(Math.max(weekMealsBudget0 * 0.5, weekMealsBudget0 - KT_RESERVE));
// Settings → Household → "Just me": one person eats every night that's cooked
const ONE = cookDays.length > 0 && cookDays.every(d => headcount(c, d).eaters === 1);
// theme nights (Indian, Mexican...): a new week takes them from the kitchen page; a swap keeps the old dinner's theme
const themeOf = d => { const t = SWAP ? (!IDEA && d === SWAP && existing.meals.find(m => m.day === SWAP)?.theme) : awayMap[d].theme; return t && THEMES[t] ? t : null; };
const themeDays = cookDays.filter(d => themeOf(d));
const themeRe = t => new RegExp(THEMES[t].re, "i");
const themeLine = d => { const t = THEMES[themeOf(d)]; return `- ${DAY_NAMES[d]} (${d}): ${t.name} night, e.g. ${t.examples}. Add one or two cheap sides that make it feel like a night in, such as ${t.sides}.`; };
let attemptNo = 1;
// a picked recipe whose name has an allergen in it can't be planned (its shopping would have to leave out the main thing)
const PICKS = PICKS0.filter(Boolean).filter(e => { const a = allergyHits(e.name, ALLERGY); if (a.length) console.error(`Skipped "${e.name}": it contains ${a.join(", ").toLowerCase()} (allergy).`); return !a.length; }).slice(0, SWAP ? 1 : cookDays.length);
const normName = n => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const pickOf = m => (m && m.cookbook ? PICKS.find(e => e.id === m.cookbook) : null) || null;
// a meal the AI planned for a pick gets linked to it by name (it's told to use exactly the recipe's name)
function markPicks(meals) {
  for (const m of meals || []) {
    if (m.cookbook) continue;
    const n = normName(m.name), e = PICKS.find(x => normName(x.name) === n) || PICKS.find(x => n.length >= 8 && (normName(x.name).includes(n) || n.includes(normName(x.name))));
    if (!e || meals.some(o => o !== m && o.cookbook === e.id)) continue;
    m.cookbook = e.id; m.name = e.name;
    if (e.minutes) m.cook_minutes = e.minutes;
    if (e.source && e.source.url) m.site = { site: e.source.site || "", url: e.source.url };
  }
}
function picksText() {
  if (!PICKS.length) return "";
  return `CHOSEN RECIPES: the family picked these from recipe websites. Every one MUST be one of the dinners, with exactly this name, on a night that suits it (a quick night only if it's ready in ${QUICK_MAX} minutes, and a theme night only if it's that kind of food).
${PICKS.map((e, i) => `${i + 1}. "${e.name}" (serves ${servesNumber(e.serves)}${e.minutes ? `, about ${e.minutes} minutes` : ""}). Its ingredients: ${e.ingredients.join("; ")}.`).join("\n")}
For a chosen recipe, "ingredients" is what to buy for that night's eaters (scale it from what the recipe serves), as ${S.name} search terms with pack sizes. Leave out oil, salt, pepper and anything in the cupboard. "steps" are 3 to 6 short steps that sum up its method, and "cook_minutes" is its total time. The other nights are planned as usual around them${cookDays.length > PICKS.length ? "" : " (there are no other nights)"}.`;
}
const awayMeal = (day, mode, xmas) => ({ day, name: xmas ? "Christmas dinner" : AWAY_NAMES[mode] || "No dinner", away: mode, ...(xmas ? { christmas: true } : {}), cook_minutes: 0, ingredients: [], steps: [] });
const leftoverMeal = (day, from) => ({ day, name: "Leftover " + String(from.name).replace(/^leftovers?\s+/i, ""), leftovers_of: from.day, cook_minutes: 15, ingredients: [],
  steps: [`Take ${DAY_NAMES[from.day]}'s leftovers out of the fridge (covered, they keep 2 days).`, "Reheat until steaming hot all the way through (75°C in the middle), stirring halfway. Reheat it only once.", "Serve with any fresh sides you have."] });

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

// ---------- one of each kind of dish a week (never two stir fries, two curries...) ----------
const KINDS = [
  ["stir fry", /stir[ -]?fr(y|ied|ies)|chow mein|lo mein|pad thai|teriyaki noodle|noodle stir/i],
  ["curry", /curry|tikka|masala|korma|jalfrezi|balti|madras|dhansak|rogan josh|biryani|dopiaza|vindaloo|massaman|\bdh?al\b|saag|bhuna/i],
  ["pasta bake", /pasta bake|macaroni|mac (and|n|&) cheese|baked (pasta|penne|ziti)/i],
  ["lasagne", /lasagne|lasagna/i],
  ["bolognese or ragu", /bolognese|\bragu\b|spag bol/i],
  ["chilli", /\bchilli con carne\b|\bchili con carne\b|\bchilli\b(?! (sauce|flakes|chicken|prawns?))/i],
  ["fajitas, tacos or burritos", /fajita|taco|burrito|enchilada|quesadilla|nachos/i],
  ["burgers", /burger/i],
  ["pizza", /pizza|calzone/i],
  ["pie", /\bpie\b|wellington/i],
  ["roast dinner", /\broast (dinner|chicken|beef|pork|lamb|gammon)\b|sunday roast/i],
  ["risotto", /risotto/i],
  ["stew or casserole", /stew|casserole|hotpot|goulash|tagine/i],
  ["kebabs", /kebab|souvlaki|kofta|shawarma|gyros/i],
  ["fish and chips", /fish (and|&|n) chips|fish fingers|fish cakes?|scampi|battered (cod|haddock|fish)/i],
  ["sausages", /sausage|bangers|toad in the hole/i],
  ["jacket potatoes", /jacket potato|baked potato/i],
  ["breaded chicken", /kiev|nugget|goujon|schnitzel|katsu(?! curry)|popcorn chicken|chicken dippers/i],
  ["wraps", /\bwraps?\b/i],
  ["traybake", /traybake|tray bake|sheet pan/i],
  ["soup", /\bsoup\b|\bramen\b|\bpho\b/i],
  ["paella", /paella|jambalaya/i],
  ["carbonara", /carbonara/i],
];
const kindOf = name => { for (const [k, re] of KINDS) if (re.test(String(name || ""))) return k; return null; };
function kindClashes(meals) {
  const seen = new Map(), out = [];
  for (const m of meals) {
    if (!m || m.away || m.leftovers_of) continue;
    const k = kindOf(m.name); if (!k) continue;
    if (seen.has(k)) out.push(`Only one ${k} a week: "${seen.get(k)}" and "${m.name}" are both ${k}. Change ${seen.get(k) === m.name ? "one" : `"${m.name}"`} to a different kind of dinner.`);
    else seen.set(k, m.name);
  }
  return out;
}

// ---------- prompt ----------
const whoLine = d => {
  const h = headcount(c, d);
  const dbl = LEFT && LEFT.a === d ? headcount(c, LEFT.b) : null;
  const kt = KT[d] ? `; the children have their own kids' tea that night (${KT[d].name}, already bought), so this dinner is for the adults only: make it a proper grown-up dinner, not children's food` : "";
  return `- ${DAY_NAMES[d]}: cooking for ${h.text}${guestsText(d)} (${h.eaters} eating${h.toddlers ? "; the toddler eats a small portion" : ""}${kt})${dbl ? `, PLUS a second batch for ${dbl.text} (${LEFT.mode === "dinner" ? `${DAY_NAMES[LEFT.b]}'s dinner` : `${DAY_NAMES[LEFT.b]}'s lunch`}), so buy enough for both` : ""}.`;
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
// the use-by tracker's other half: fresh fish and mince early in the week, so fewer swaps are needed
function freshText() {
  if (settings().useby_nudges === false) return "";
  const dd = (c.delivery || {}).weekday || "Mon", i = DAYS.indexOf(dd), after = n => DAY_NAMES[DAYS[(i + n) % 7]];
  return `FRESHNESS: the shopping arrives on ${DAY_NAMES[dd]}. Put dinners with fresh fish or fresh mince on ${after(0)}, ${after(1)} or ${after(2)}, and fresh chicken by ${after(3)}. Later in the week, use things that keep (frozen, tinned, cured, or a whole chicken or joint for the weekend).`;
}
function leftText() {
  if (!LEFT) return "";
  return `COOK ONCE, EAT TWICE: ${DAY_NAMES[LEFT.a]}'s dinner must be a double batch of something that keeps and reheats well (chilli, curry, bolognese, stew, casserole, pie, soup, a traybake or a roast chicken), with quantities for ${DAY_NAMES[LEFT.a]}'s eaters plus ${LEFT.mode === "dinner" ? `${DAY_NAMES[LEFT.b]}'s dinner, which is the leftovers (plan nothing and buy nothing for ${DAY_NAMES[LEFT.b]})` : `lunch on ${DAY_NAMES[LEFT.b]}, which is the leftovers`}. Begin its first step with "Double batch:". No fish or rice dish for this one.`;
}
function oneText() {
  if (!ONE) return "";
  return `COOKING FOR ONE: only one adult eats each night. Choose dishes that scale down well, or that make 2 portions on purpose (tonight plus a lunch or a second dinner later in the week, or one to freeze). Buy the smallest packs (e.g. "chicken breast 2 pack", "beef mince 250g", single fish fillets, a small bag of salad) and share packs across days so nothing is wasted (half the mince on Monday, the rest in Thursday's chilli). No family-size bakes, whole roasts or big multipacks.`;
}
function rules() {
  return [
    `WHO IS EATING (portions change day to day - buy for that day's people only, never for the whole household every night):`,
    ...cookDays.filter(d => !SWAP || d === SWAP).map(whoLine),
    QUICK_DAYS.some(d => cookDays.includes(d)) && `QUICK NIGHTS: ${QUICK_DAYS.filter(d => cookDays.includes(d)).map(d => DAY_NAMES[d]).join(" and ")} must be ready in ${QUICK_MAX} minutes or less (the shopping arrives on ${DAY_NAMES[(c.delivery || {}).weekday || "Mon"]} between ${(c.delivery || {}).start || "18:00"} and ${(c.delivery || {}).end || "19:00"}), e.g. stir fry, fajitas, pasta, or fish with oven chips.`,
    `Never repeat a meal from this recent list: ${recent.length ? recent.join("; ") : "(none yet)"}.`,
    `VARIETY: every dinner this week must be a different kind of dish: never two stir fries, two curries, two pasta bakes, two pies, two burger nights, two roasts or two of anything else in the same week.`,
    SWAPPED_OUT.length && !FULL ? `Swapped out this week, so never plan these again this week: ${SWAPPED_OUT.join("; ")}.` : "",
    disliked.length ? `The family did NOT like these, never plan them again: ${disliked.join("; ")}.` : "",
    loved.length ? `The family LOVED these: ${loved.join("; ")}. Bring back one of them this week if it is not in the recent list.` : "",
    kidsLoved.length ? `The children loved these: ${kidsLoved.join("; ")}. Good choices for the children.` : "",
    kidsNo.length ? `The children would not eat these: ${kidsNo.join("; ")}. Avoid them, or only plan them when the side dishes are things children eat.` : "",
    themeDays.length ? [`THEME NIGHTS - these dinners must fit their theme:`, ...themeDays.map(themeLine), `Theme nights are ${THEME_HEAT} for the adults, using a dish where a mild portion can easily be kept back for the children. The sides are normal ingredients inside the budget.`].join("\n") : "",
    ALLERGY.length ? `ALLERGIES IN THE HOUSE - STRICT, SAFETY CRITICAL: someone in this house is allergic to ${ALLERGY.map(a => a.name.toLowerCase()).join(", ")}. No dinner may contain any of these, not even as a minor ingredient, sauce, seasoning, stock or topping. Choose dishes that are naturally free of them, or use a clearly labelled free-from version and say so in the search_term (e.g. "gluten free pasta", "dairy free cheese"). Avoid foods that commonly hide them (for gluten: sausages, burgers, breaded or battered foods, stock cubes, soy sauce; for milk: butter, cheese, cream sauces; for fish: Worcestershire sauce).` : "",
    dietPrompt(DIET),
    spiceText(),
    kitchenText(),
    oneText(),
    leftText(),
    freshText(),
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

import {menuStyles,dinners} from "./dinner-ideas.mjs";
function weekPrompt(feedback) {
  return [
    cookDays.length === 7
      ? `Plan 7 different ${ONE ? "dinners for one person" : "hearty family dinners"} for the week Monday to Sunday, one per day, to be bought from ${S.name} UK. Give each meal its "day" (Mon to Sun).`
      : `Plan ${cookDays.length} different ${ONE ? "dinners for one person" : "hearty family dinners"}, one for each of these days only: ${cookDays.map(d => DAY_NAMES[d]).join(", ")}, to be bought from ${S.name} UK. Give each meal its "day" (${cookDays.join(", ")}). No dinner is needed on ${[...awayDays.map(d => `${DAY_NAMES[d]} (${awayMap[d].christmas ? "Christmas dinner, planned separately" : awayMap[d].mode === "takeaway" ? "takeaway night" : "eating out"})`), ...(LEFT_NIGHT ? [`${DAY_NAMES[LEFT_NIGHT]} (leftovers from ${DAY_NAMES[LEFT.a]}'s double batch)`] : [])].join(", ").replace(/, ([^,]*)$/, " or $1")}, so plan nothing for ${awayDays.length + (LEFT_NIGHT ? 1 : 0) > 1 ? "those days" : "that day"}.`,
    `Budget for ALL dinner ingredients combined: £${weekMealsBudget} (hard limit, estimate realistic ${S.name} prices). Vary cuisines and proteins across the week.`,
    FULL ? `FULL MENU SWAP: the family didn't fancy this week's menu, so plan a completely different one. None of these may come back, and don't plan the same kind of dish as any of them either if you can help it: ${[...new Set([...OLD_MENU, ...SWAPPED_OUT])].join("; ")}.` : "",
    FULL && KEPT_MENU.length ? `Already eaten earlier this week, so don't repeat them or the same kind of dish: ${KEPT_MENU.join("; ")}.` : "",
    picksText(),
    "Menu preference, subject to the family's requests, diet, budget and all other rules: "+(menuStyles[settings().menu_style]||menuStyles.balanced),
    wish.requests.length ? `FAMILY REQUESTS from the kitchen page: ${wish.requests.join("; ")}. Include these this week where they fit the rules and budget; a request that names a day goes on that day.` : "",
    wish.voted.length ? `FAMILY VOTES for this week's dinners: ${wish.voted.map(([n, v]) => `${n} (${v} vote${v > 1 ? "s" : ""})`).join("; ")}. Include the most-voted two or three where they fit the rules and budget.` : "",
    rules(),
    feedback || "",
  ].join("\n");
}

function swapPrompt(old, others, target, feedback) {
  if (PICKS.length) return [
    `The family wants ${DAY_NAMES[SWAP]}'s dinner (day "${SWAP}") to be a recipe they picked from a website${old.away ? "" : `, instead of "${old.name}"`}. Return a list with exactly one meal, with exactly this name: "${PICKS[0].name}".`,
    picksText(),
    `The other dinners this week are: ${others.join("; ")}.`,
    rules(),
    feedback || "",
  ].join("\n");
  return [
    `Suggest ONE ${old.away ? "" : "replacement "}family dinner for ${DAY_NAMES[SWAP]} (day "${SWAP}"), to be bought from ${S.name} UK. Return a list with exactly one meal.`,
    old.away ? `It was going to be a ${old.away === "takeaway" ? "takeaway night" : "night out"}, but now the family is cooking.` : `It replaces "${old.name}", which the family does not fancy this week, so it must be clearly different from it.`,
    IDEA ? `The family chose exactly "${IDEA}". Use that exact name, ingredients and instructions for that dish. This replaces the previous theme. Do not substitute another dinner.` :
    old.theme && THEMES[old.theme] ? `It is ${THEMES[old.theme].name} night, so it must be another ${THEMES[old.theme].name} dinner (e.g. ${THEMES[old.theme].examples}), ${THEME_HEAT} with a mild portion easy to keep back for the children, plus one or two cheap sides such as ${THEMES[old.theme].sides}.` : "",
    old.double_for || old.double_lunch ? `COOK ONCE, EAT TWICE: it must be a double batch of something that keeps and reheats well (chilli, curry, bolognese, stew, casserole, pie, soup, a traybake or a roast chicken): buy enough for tonight plus ${old.double_for ? `${DAY_NAMES[old.double_for]}'s dinner` : `lunch on ${DAY_NAMES[old.double_lunch]}`} (${headcount(c, old.double_for || old.double_lunch).text}). Begin its first step with "Double batch:".` : "",
    `The other dinners this week are: ${others.join("; ")}. Do not repeat any of them or their main protein two nights running, and make it a different kind of dish from all of them (no second stir fry, curry, pie, pasta bake and so on).`,
    SWAPPED_OUT.length ? `These were swapped out this week, so don't suggest them: ${SWAPPED_OUT.join("; ")}.` : "",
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
// ---------- the order check: every dinner gets what it needs (tacos -> shells and seasoning, curry -> rice...) ----------
const allowedTerm = t => !BANNED.test(t) && !(DIS && DIS.test(t)) && !allergyHits(t, ALLERGY).length && !allergyHits(t, DIETX).length && !dietNeedsHits(t, DIET).length;
const NEEDS_CTX = {
  cupText: cupItems.map(i => i.name || i).join(" | "),
  stapleText: (c.pinned_staples || []).map(s => s.name).join(" | "),
  eaters: d => headcount(c, d).eaters, allowed: allowedTerm,
  breadOK: !allergyHits("burger buns", DIETX).length && !allergyHits("burger buns", ALLERGY).length,
};
const needFixes = (meals, others = []) => { for (const n of addNeeds(meals, { ...NEEDS_CTX, others })) fixes.push(n); };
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
const banList = () => new Set([...recent, ...disliked, ...SWAPPED_OUT, ...OLD_MENU, ...KEPT_MENU].map(lower));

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
  const picked = !!pickOf(pm);                       // the family chose this recipe: its own foods are fine, allergies and diets still count
  if (/total|estimated|summary|cost/i.test(name) && !picked) p.push(`"${name}" is not a meal; remove it.`);
  if (DIS && DIS.test(name) && !picked) p.push(`"${name}" contains a disliked food.`);
  for (const a of allergyHits(name, ALLERGY)) p.push(`"${name}" contains ${a.toLowerCase()}, which someone in the house is allergic to. Choose a different dinner.`);
  for (const d of new Set(allergyHits(name, DIETX))) p.push(`"${name}" doesn't fit the house's ${d} diet. Choose a different dinner.`);
  if (QUICK_DAYS.includes(pm.day) && Number(pm.cook_minutes) > QUICK_MAX) p.push(`${DAY_NAMES[pm.day]} must be ready in ${QUICK_MAX} minutes or less; "${name}" takes ${pm.cook_minutes}. Choose a quicker dinner for ${DAY_NAMES[pm.day]}.`);
  if (!Array.isArray(pm.steps) || pm.steps.length < 3 || pm.steps.length > 8) p.push(`Give 3 to 6 cooking steps for ${name}.`);
  for (const i of ings) {
    if (BANNED.test(term(i)) && (!picked || /^\s*(semi[- ]skimmed |whole |skimmed )?milk\b/i.test(term(i)))) p.push(`Remove "${term(i)}" (${picked ? "milk is bought as a staple" : "not a dinner ingredient"}).`);
    if (DIS && DIS.test(term(i)) && !picked) p.push(`Remove "${term(i)}" (disliked).`);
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
  if (attemptNo <= 4) for (const g of proteinGaps(pm, [ings.map(term).join(" | "), NEEDS_CTX.cupText].join(" | "))) p.push(`"${name}" is named after ${g}, but there's no ${g} in its ingredients. Add it (with a pack size)${picked ? " from the chosen recipe's ingredients" : " or rename the dinner"}.`);
  return p;
}

function checkWeek(plan) {
  const p = [];
  const meals = plan.meals || [];
  if (meals.length !== cookDays.length) p.push(`Need exactly ${cookDays.length} meals, one for each of: ${cookDays.join(", ")}.`);
  const days = meals.map(m => m.day);
  const missingDays = cookDays.filter(d => !days.includes(d));
  if (missingDays.length) p.push(`Each of these days needs one dinner; missing: ${missingDays.join(", ")}.`);
  if (LEFT_NIGHT && days.includes(LEFT_NIGHT)) p.push(`No dinner on ${LEFT_NIGHT}: that night is the leftovers from ${DAY_NAMES[LEFT.a]}'s double batch.`);
  const onAway = days.filter(d => awayDays.includes(d));
  if (onAway.length) p.push(`No dinner on ${[...new Set(onAway)].join(", ")} (nobody is cooking that night); remove ${onAway.length > 1 ? "those" : "it"}.`);
  const dup = days.filter((d, i) => days.indexOf(d) !== i);
  if (dup.length) p.push(`Only one dinner per day; ${[...new Set(dup)].join(", ")} appear more than once.`);
  markPicks(meals);
  const lost = PICKS.filter(e => !meals.some(m => m.cookbook === e.id));
  if (lost.length) p.push(`These chosen recipes are missing: ${lost.map(e => `"${e.name}"`).join(", ")}. Include each one, with exactly that name.`);
  // the chosen recipes cost what they cost: the budget check is on the other dinners and what's left for them
  const pickEst = estTotal(meals.filter(m => m.cookbook)), est = estTotal(meals.filter(m => !m.cookbook)), others = meals.filter(m => !m.cookbook).length;
  const left = PICKS.length ? Math.max(weekMealsBudget - pickEst, others * 4) : weekMealsBudget;
  if (est > left * ESTIMATE_SLACK) p.push(`Estimated cost £${(est + pickEst).toFixed(2)} is well over £${weekMealsBudget}; make ${PICKS.length ? "the other dinners" : "it"} cheaper.`);
  const bans = banList();
  const rep = meals.filter(m => !m.cookbook).map(m => lower(m.name).trim()).filter(n => bans.has(n));
  if (rep.length) p.push(`Repeated or disliked meals: ${rep.join(", ")}.`);
  const names = meals.map(m => lower(m.name).trim());
  if (new Set(names).size !== names.length) p.push(`All the dinners must be different.`);
  const chipsMeals = meals.filter(m => /(?<!tortilla )chips/.test(lower(JSON.stringify(m.ingredients)))).length;
  if (chipsMeals > 1) p.push(`Chips appear in ${chipsMeals} dinners; use chips in at most one.`);
  for (const m of meals) p.push(...checkMeal(m));
  if (attemptNo <= 4) p.push(...kindClashes([...existing && FULL ? existing.meals.filter(m => KEEP.has(m.day)) : [], ...meals.filter(m => !m.cookbook)]));   // asked firmly, then let go so a week is never lost over it
  // a theme night has to fit its theme (asked firmly at first, then let go so a week is never lost over it)
  if (attemptNo <= 3) for (const d of themeDays) {
    const m = meals.find(x => x.day === d), t = themeOf(d);
    if (m && !m.cookbook && !(PICKS.length >= cookDays.length) && !themeRe(t).test(`${m.name} ${JSON.stringify(m.ingredients)}`)) p.push(`${DAY_NAMES[d]} is ${THEMES[t].name} night, so it must be a ${THEMES[t].name} dinner (e.g. ${THEMES[t].examples}); "${m.name}" isn't.`);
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
  if (PICKS.length) {                                 // "This week": the night becomes the family's chosen recipe
    markPicks(meals);
    if (m.cookbook !== PICKS[0].id) p.push(`The meal must be "${PICKS[0].name}", with exactly that name.`);
    p.push(...checkMeal(m));
    return p;
  }
  const n = lower(m.name).trim();
  if (IDEA && m.name !== IDEA) p.push(`Use the exact dinner name "${IDEA}".`);
  if (!old.away && n === lower(old.name).trim()) p.push(`That is the same meal as before; suggest something different.`);
  if (others.map(lower).includes(n)) p.push(`"${m.name}" is already on this week's menu.`);
  if (banList().has(n)) p.push(`"${m.name}" was eaten recently, was swapped out this week, or was disliked.`);
  if (!IDEA && attemptNo <= 2) { const k = kindOf(m.name), same = k && existing.meals.find(x => x.day !== SWAP && !x.away && !x.leftovers_of && kindOf(x.name) === k); if (same) p.push(`"${same.name}" is already this week's ${k}, so choose a different kind of dinner.`); }
  const est = estTotal([m]);
  if (est > target * 1.6) p.push(`Estimated £${est.toFixed(2)} is too much for one dinner; keep it near £${target.toFixed(2)}.`);
  const otherChips = existing.meals.filter(x => x.day !== SWAP && !x.away && /chips/.test(lower(JSON.stringify(x.ingredients)))).length;
  if (otherChips && /chips/.test(lower(JSON.stringify(m.ingredients)))) p.push(`Chips are already on another night this week; choose a different side.`);
  p.push(...checkMeal(m));
  if (!IDEA && !PICKS.length && old.theme && THEMES[old.theme] && attemptNo <= 2 && !themeRe(old.theme).test(`${m.name} ${JSON.stringify(m.ingredients)}`)) p.push(`It is ${THEMES[old.theme].name} night: suggest a ${THEMES[old.theme].name} dinner (e.g. ${THEMES[old.theme].examples}).`);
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
    needFixes(plan.meals || [], FULL ? existing.meals.filter(m => KEEP.has(m.day)) : []);
    const problems = checkWeek(plan);
    if (!problems.length) { ok = true; break; }
    console.error(`Attempt ${attempt} rejected: ${problems.join(" ")}`);
    feedback = "Your previous plan was rejected: " + problems.join(" ");
  }
  if (!ok) { console.error("\nThe planner could not produce a valid menu after 6 attempts. Nothing was saved. Please run it again."); process.exit(1); }
  for (const m of plan.meals) if (themeOf(m.day) && (!m.cookbook || themeRe(themeOf(m.day)).test(m.name))) m.theme = themeOf(m.day);   // a picked recipe on a theme night keeps the badge only if it fits
  if (FULL) plan.meals.push(...existing.meals.filter(m => m.away || KEEP.has(m.day)));      // a full swap: what's been eaten and nights nobody cooks stay
  else for (const d of awayDays) plan.meals.push(awayMeal(d, awayMap[d].mode, awayMap[d].christmas));     // takeaway / out nights keep their place in the week
  const big = LEFT && plan.meals.find(m => m.day === LEFT.a);
  if (big && LEFT.mode === "dinner") { big.double_for = LEFT.b; plan.meals.push(leftoverMeal(LEFT.b, big)); }
  else if (big) big.double_lunch = LEFT.b;
  plan.meals.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));
  for (const m of plan.meals) if (KT[m.day] && !m.away && !m.leftovers_of && !KEEP.has(m.day)) m.kids_tea = KT[m.day];
  const guests = FULL ? existing.guests || {} : Object.fromEntries(DAYS.filter(d => (awayMap[d].adults | 0) + (awayMap[d].kids | 0)).map(d => [d, { adults: awayMap[d].adults | 0, kids: awayMap[d].kids | 0 }]));
  if (FULL) {
    const fresh = plan.meals.filter(m => !m.away && !KEEP.has(m.day) && !m.leftovers_of).map(m => m.name);
    plan = { ...existing, generated_at: new Date().toISOString(), meals_budget: weekMealsBudget, meals: plan.meals, leftovers: big ? LEFT : (existing.leftovers && KEEP.has(existing.leftovers.b) ? existing.leftovers : null),
      swapped_out: [...new Set([...(existing.swapped_out || []), ...OLD_MENU])], swaps: [...(existing.swaps || []), { full: true, from: OLD_MENU, to: fresh, at: new Date().toISOString() }] };
  } else
  plan = { version: 2, week_start: weekStart, generated_at: new Date().toISOString(), meals_budget: weekMealsBudget, meals: plan.meals,
    away: Object.fromEntries(awayDays.map(d => [d, awayMap[d].mode])), guests, headcount: HC_FULL, leftovers: big ? LEFT : null, ...(KL ? { kids_lunch: KL } : {}) };
} else {
  const old = existing.meals.find(m => m.day === SWAP);
  if (!old) { console.error(`No ${SWAP} dinner in the current plan.`); process.exit(1); }
  const others = existing.meals.filter(m => m.day !== SWAP && !m.away && !m.leftovers_of).map(m => m.name);
  const preview = readJSON(DATA + "basket-preview.json", {});
  // aim for this dinner's real cost, but never less than the week's average dinner (the receipt flags it if the week goes over)
  const weekAvg = preview.totals ? preview.totals.dinners / Math.max(1, existing.meals.filter(m => !m.away).length) : 0;
  const target = Math.max(5, weekAvg, (preview.mealCosts && preview.mealCosts[SWAP]) || estTotal([old]));
  let one = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    attemptNo = attempt;
    const res = await ask(swapPrompt(old, others, target, feedback));
    (res.meals || []).forEach(m => { m.day = SWAP; autoFix(m); });
    needFixes(res.meals || [], existing.meals.filter(m => m.day !== SWAP));
    const problems = checkSwap(res, old, others, target);
    if (!problems.length) { one = res.meals[0]; ok = true; break; }
    console.error(`Swap attempt ${attempt} rejected: ${problems.join(" ")}`);
    feedback = "Your previous suggestion was rejected: " + problems.join(" ");
  }
  if (!ok) { console.error(`\nCould not find a replacement for ${DAY_NAMES[SWAP]}. Nothing changed.`); process.exit(1); }
  one.day = SWAP;
  if (old.theme && (!IDEA || themeRe(old.theme).test(one.name))) one.theme = old.theme;
  const away = { ...(existing.away || {}) }; delete away[SWAP];
  if (old.double_for) one.double_for = old.double_for;
  if (old.double_lunch) one.double_lunch = old.double_lunch;
  if (old.kids_tea) one.kids_tea = old.kids_tea;
  const pairFix = m => {
    if (old.double_for && m.day === old.double_for && m.leftovers_of === SWAP) return { ...m, name: "Leftover " + one.name };          // the leftovers night follows the new dinner
    if (old.leftovers_of && m.day === old.leftovers_of) { const { double_for, ...rest } = m; return rest; }                     // a fresh dinner instead of the leftovers
    return m;
  };
  plan = { ...existing, away, leftovers: old.leftovers_of ? null : existing.leftovers || null, meals: existing.meals.map(m => (m.day === SWAP ? one : pairFix(m))), swaps: [...(existing.swaps || []), { day: SWAP, from: old.name, to: one.name, at: new Date().toISOString() }] };
}

// ---------- the AI double-check: anything else a new dinner's steps use that isn't on its list ----------
{
  const fresh = SWAP ? plan.meals.filter(m => m.day === SWAP) : plan.meals.filter(m => !m.away && !m.leftovers_of && !KEEP.has(m.day));
  if (settings().order_check_ai !== false && fresh.length) {
    const dc = await aiDoubleCheck(fresh, { ...NEEDS_CTX, shopName: S.name });
    if (dc.error) console.error("Order double-check skipped:", dc.error.slice(0, 160));
    for (const n of dc.notes) fixes.push(n + " [AI double-check]");
    if (dc.ran) console.log(`Order double-check: ${dc.notes.length ? dc.notes.length + " thing(s) added" : "nothing missing"}`);
  }
}
console.log(`\nWeek starting ${plan.week_start}. Meals budget: £${mealsBudget}  (staples £${stapleCost.toFixed(2)} + extras £${c.extras_allowance_gbp} reserved)`);
for (const m of plan.meals) {
  if (m.away) { console.log(`\n${m.day}: ${m.name}  (nobody cooking)`); continue; }
  console.log(`\n${m.day}: ${m.name}  (${headcount(c, m.day).text}, ${m.cook_minutes} min)${m.kids_tea ? `  + kids' tea: ${m.kids_tea.name}` : ""}`);
  m.ingredients.forEach(x => console.log(`   - ${x.quantity} x ${x.search_term}  (~£${Number(x.est_cost_gbp).toFixed(2)})`));
}
console.log(`\nEstimated dinner total: £${estTotal(plan.meals).toFixed(2)}`);
if (plan.kids_lunch) console.log("Kids' lunch: " + Object.entries(plan.kids_lunch).map(([d, x]) => `${d} ${x.name}`).join("; "));
if (fixes.length) console.log(`Auto-fixed: ${[...new Set(fixes)].join("; ")}`);
writeJSON(DATA + (IDEA ? "plan-idea.json" : "plan-latest.json"), plan);
if (argv.includes("--save")) {
  history.weeks.push({ date: new Date().toISOString().slice(0, 10), meals: plan.meals.filter(m => !m.away && !m.leftovers_of).map(m => m.name) });
  writeJSON(DATA + "history.json", history);
  console.log("Saved to history.");
}
