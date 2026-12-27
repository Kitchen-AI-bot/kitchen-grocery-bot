// lib.mjs - shared helpers for the grocery bot (v2)
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

export const APP = new URL("./", import.meta.url).pathname;           // /app/
export const DATA = APP + "data/";
try { mkdirSync(DATA, { recursive: true }); } catch {}   // a fresh install has no data folder yet
export const TZ = "Europe/London";
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAY_NAMES = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };

// ---------- files ----------
export function readJSON(path, fallback = null) {
  try { return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback; } catch { return fallback; }
}
export function writeJSON(path, obj) {
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(obj, null, 2));
  renameSync(tmp, path);            // atomic replace (data/ is a directory mount, so this is safe)
}
// config.json, plus anything changed on the kitchen page (data/settings.json, see settings() below)
export const cfg = () => {
  const c = JSON.parse(readFileSync(APP + "config.json", "utf8"));
  const s = settings();
  if ([1,2,3,4,6,8].includes(s.repeat_gap)) c.avoid_repeat_weeks=s.repeat_gap;
  if (s.extras_allowance_gbp != null) c.extras_allowance_gbp = s.extras_allowance_gbp;
  if (s.food_budget_gbp != null) c.weekly_budget_gbp = s.food_budget_gbp + c.extras_allowance_gbp;
  // set on the kitchen page (Settings → Household), so config.json needn't be edited
  if (s.headcount && typeof s.headcount === "object") { c.headcount = s.headcount; c.people = Math.max(1, ...Object.values(s.headcount).map(h => (h.adults || 0) + (h.kids || 0) + (h.toddlers || 0))); }
  if (s.delivery && s.delivery.weekday) c.delivery = { ...(c.delivery || {}), ...s.delivery };
  if (Array.isArray(s.pinned_staples)) c.pinned_staples = s.pinned_staples;
  if (Array.isArray(s.dislikes)) c.dislikes = s.dislikes;
  if (Array.isArray(s.quick_meal_days)) c.quick_meal_days = s.quick_meal_days;
  return c;
};

// ---------- kitchen page settings (data/settings.json) ----------
export const SETTING_DEFAULTS = { tea_time: "17:30", start_nudge: true, freezer_reminder: true, freezer_time: "19:30", alexa_timers: true, checkout_reminder: true, checkout_time: "20:30", push_start: true, push_delivery: true, push_vote: true, vote_time: "10:00",
  waste_check: true, drinks_per_week: 1, regular_away: {}, signin_check: true, signin_time: "09:30", price_watch: true,
  allergies: [], allergy_other: "", pictures: true, pic_provider: "auto", pic_models: {}, pic_quality: "low",
  diets: [], spice: null, step_pictures: true, carbs: false, brands: "mixed",
  breakfast: false, lunch: false, bf_quick: true, bf_fryup: true, fryup_days: ["Sat", "Sun"], lunch_quick: true, lunch_healthy: true, lunch_days: "every",
  breakfast_budget_gbp: 12, lunch_budget_gbp: 25, freezer_ideas: true, look: "sage", look_night: true, look_night_from: "19:00", look_night_to: "07:00", appliance: "oven",
  monthly_budget_gbp: null, backup_nightly: true, backup_time: "03:30", backup_keep: 14, kids_names: [], leftovers: false, useby_nudges: true, price_compare: true, order_check_ai: true,
  leftovers_use: "dinner", kids_day: "Fri", kids_tea: false, kids_tea_days: ["Fri", "Sat", "Sun"], kids_tea_off: [], kids_tea_own: [],
  kids_lunch: false, kids_lunch_days: ["Sat", "Sun"], kids_lunch_off: [], kids_lunch_own: [],
  cook_now_say: true, delivery_watch: true };
// what the kitchen cooks with (Settings → Cooking): an oven, an air fryer (no oven), or both
export const APPLIANCES = ["oven", "airfryer", "both"];
export const appliance = (st = settings()) => (APPLIANCES.includes(st.appliance) ? st.appliance : "oven");
export function settings() { return { ...SETTING_DEFAULTS, ...(readJSON(DATA + "settings.json", {}) || {}) }; }
export function saveSettings(s) { writeJSON(DATA + "settings.json", { ...s, updated: new Date().toISOString() }); }
export const hhmmToMins = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
export const minsToHHMM = n => `${String(Math.floor(((n % 1440) + 1440) % 1440 / 60)).padStart(2, "0")}:${String(((n % 60) + 60) % 60).padStart(2, "0")}`;
// London date and minutes past midnight right now
export function londonClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map(p => [p.type, p.value]));
  return { date: londonToday(now), mins: Number(parts.hour) * 60 + Number(parts.minute) };
}
// How long a dinner takes: the full recipe's prep + cook if it's written, else the planner's estimate
export function mealMinutes(meal, recipe) {
  const r = recipe && recipe.name === meal.name ? recipe.recipe : null;
  const t = r ? (Number(r.prep_minutes) || 0) + (Number(r.cook_minutes) || 0) : 0;
  return t > 0 ? t : Number(meal.cook_minutes) || 30;
}

// ---------- which supermarket: "shop" in config.json, "tesco" (the default) or "sainsburys" ----------
// Both answer the same commands in the same JSON shape: Tesco through basketeer, Sainsbury's through
// sainsburys.py (pysainsburys). Neither ever checks out or pays.
export const SHOPS = {
  tesco: { id: "tesco", name: "Tesco", card: "Clubcard", site: "the Tesco app or website",
    signin: process.env.HA_MODE === "1" ? "Kitchen > Settings > Sign in" : "docker exec -it grocery-bot sh /app/tesco-signin.sh login",
    search: q => `https://www.tesco.com/groceries/en-GB/search?query=${encodeURIComponent(q)}` },
  sainsburys: { id: "sainsburys", name: "Sainsbury's", card: "Nectar", site: "the Sainsbury's app or website",
    signin: process.env.HA_MODE === "1" ? "Kitchen > Settings > Sign in" : "docker exec -it grocery-bot sh /app/sainsburys-signin.sh",
    search: q => `https://www.sainsburys.co.uk/gol-ui/SearchResults/${encodeURIComponent(q)}` },
};
export function shopId(v) {
  const k = String(v || "tesco").toLowerCase().replace(/[^a-z]/g, "");
  return k.startsWith("sainsbury") ? "sainsburys" : "tesco";
}
export function shop() {
  let v = process.env.SHOP || "";              // the Home Assistant app's "shop" option wins
  if (!v) try { v = JSON.parse(readFileSync(APP + "config.json", "utf8")).shop; } catch { /* default */ }
  return SHOPS[shopId(v)];
}
const SB_PY = process.env.SB_PYTHON || (existsSync("/opt/sb/bin/python") ? "/opt/sb/bin/python" : "python3");
// [command, args] for the shop tool, for spawn() or execFileSync()
export function shopCmd(args) {
  return shop().id === "sainsburys" ? [SB_PY, [APP + "sainsburys.py", ...args]] : ["npx", ["basketeer", ...args]];
}
// runs a shop command and returns its JSON (the name is from when the bot was Tesco only)
export function basketeer(...args) {
  const [cmd, a] = shopCmd(args);
  const out = execFileSync(cmd, a, { encoding: "utf8", maxBuffer: 20e6, cwd: APP });
  return JSON.parse(out);
}

// The product picture in a Tesco search or product result. The field name differs between
// API versions, so look in the likely places for an https image URL (Tesco's are on digitalcontent.api.tesco.com).
const IMG_URL = /^https:\/\/[^\s"'<>]+\.(jpe?g|png|webp)(\?[^\s"'<>]*)?$|^https:\/\/digitalcontent\.api\.tesco\.com\/[^\s"'<>]+$/i;
export function productImage(x, depth = 0) {
  if (x == null || depth > 4) return null;
  if (typeof x === "string") return IMG_URL.test(x) ? x.slice(0, 400) : null;
  if (Array.isArray(x)) { for (const v of x.slice(0, 6)) { const u = productImage(v, depth + 1); if (u) return u; } return null; }
  if (typeof x !== "object") return null;
  for (const k of ["image", "imageUrl", "defaultImageUrl", "defaultImage", "media", "images", "thumbnail", "src", "url"]) {
    if (k in x && (depth > 0 || k !== "url")) { const u = productImage(x[k], depth + 1); if (u) return u; }
  }
  for (const [k, v] of Object.entries(x)) if (/image|media|thumb|picture|photo/i.test(k)) { const u = productImage(v, depth + 1); if (u) return u; }
  return null;
}

// ---------- dates (Europe/London) ----------
export function londonToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function addDays(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function dowIndex(iso) { return (new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7; } // Mon=0
// The dinners always run Monday-Sunday. A run on Sunday plans from tomorrow; any other day plans from next Monday.
export function nextWeekStart(today = londonToday()) {
  const i = dowIndex(today);
  return addDays(today, 7 - i);
}
export function dateForDay(weekStart, day) { return addDays(weekStart, DAYS.indexOf(day)); }

// ---------- this week's delivery: the usual slot (Settings), unless the order's slot was changed in the shop's app ----------
// data/delivery-week.json { week_start, date, weekday, start, end, was: { date, start, end }, changed_at }, only for that week
export const USUAL_DELIVERY = c => ({ weekday: "Mon", start: "18:00", end: "19:00", ...((c && c.delivery) || {}) });
export function deliveryMoved(weekStart) {
  const o = readJSON(DATA + "delivery-week.json");
  return o && weekStart && o.week_start === weekStart && /^\d{4}-\d{2}-\d{2}$/.test(o.date || "") && hhmmToMins(o.start) != null && hhmmToMins(o.end) != null ? o : null;
}
export function weekDelivery(c, weekStart) {
  const u = USUAL_DELIVERY(c), o = deliveryMoved(weekStart);
  if (o) return { weekday: o.weekday || dayForDate(weekStart, o.date) || u.weekday, start: o.start, end: o.end, date: o.date, moved: true, was: o.was || null, usual: u };
  return { ...u, date: weekStart ? dateForDay(weekStart, u.weekday || "Mon") : null, moved: false, usual: u };
}

// ---------- away nights and guests (set on the kitchen page for the next shop, plus regular ones in Settings) ----------
export const AWAY_MODES = ["cook", "takeaway", "out"];
export const AWAY_NAMES = { takeaway: "Takeaway night", out: "Eating out", cupboard: "Cupboard tea" };   // cupboard: a night before a delivery that moved later (never picked by hand)
// theme nights: picked for a night on the kitchen page; "re" checks the planner's dinner fits the theme
import {newThemes} from "./dinner-ideas.mjs";
export const THEMES = {
  ...newThemes,
  indian: { name: "Indian", examples: "tikka masala, butter chicken, biryani", sides: "naan breads, poppadoms, mango chutney", re: "curry|tikka|masala|korma|balti|biryani|jalfrezi|bhuna|madras|dhansak|butter chicken|tandoori|saag|keema|dopiaza|rogan|pasanda|vindaloo|dh?al|indian" },
  mexican: { name: "Mexican", examples: "fajitas, tacos, burritos, enchiladas", sides: "tortilla chips, salsa, soured cream", re: "fajita|taco|burrito|enchilada|quesadilla|nacho|chilli|chili|mexican|chimichanga|tostada" },
  italian: { name: "Italian", examples: "lasagne, carbonara, homemade pizza, meatballs", sides: "garlic bread, a bag of salad", re: "pasta|spaghetti|lasagne|lasagna|pizza|risotto|carbonara|bolognese|penne|tagliatelle|fusilli|gnocchi|cacciatore|parmigiana|italian|meatball|arrabbiata|ravioli|tortellini|calzone|milanese|linguine" },
  chinese: { name: "Chinese", examples: "sweet and sour chicken, chow mein, crispy chilli beef", sides: "prawn crackers, spring rolls", re: "chinese|sweet (and|&) sour|chow mein|kung pao|szechuan|sichuan|black bean|hoisin|crispy chilli|egg fried rice|lemon chicken|salt (and|&) pepper|stir.?fry|orange chicken|honey chilli|cantonese" },
  thai: { name: "Thai", examples: "green curry, satay chicken, pad Thai", sides: "prawn crackers, jasmine rice", re: "thai|green curry|red curry|massaman|pad thai|satay|panang|penang|basil chicken|yellow curry" },
  american: { name: "American diner", examples: "burgers, BBQ chicken, loaded fries", sides: "coleslaw, corn on the cob, onion rings", re: "burger|hot ?dog|bbq|barbecue|wings|mac (and|&) cheese|pulled|ribs|sloppy joe|philly|fried chicken|buffalo|southern|cajun|loaded|diner|american" },
  british: { name: "British classics", examples: "a roast, pie and mash, fish and chips", sides: "Yorkshire puddings, gravy, mushy peas", re: "roast|\\bpie\\b|fish (and|&) chips|toad in the hole|shepherd|cottage|steak|yorkshire|mash|british|chippy|wellington" },
  fakeaway: { name: "Fakeaway", examples: "homemade kebab, fried chicken, katsu curry", sides: "garlic mayo, chips, pitta breads", re: "kebab|fakeaway|fried chicken|doner|katsu|pizza|burger|chicken shop|nugget|sweet (and|&) sour|curry|salt (and|&) pepper|popcorn chicken|loaded|wrap|shawarma|gyros" },
  japanese: { name: "Japanese", examples: "katsu curry, teriyaki chicken, ramen", sides: "edamame, gyoza", re: "katsu|teriyaki|ramen|yakitori|japanese|udon|gyoza|donburi|miso|yaki ?soba|tempura" },
  greek: { name: "Greek", examples: "chicken souvlaki, gyros, halloumi bake", sides: "pitta breads, tzatziki", re: "greek|souvlaki|gyros|moussaka|kleftiko|tzatziki|halloumi|mediterranean|feta|pitta|kofta|orzo" },
  caribbean: { name: "Caribbean", examples: "jerk chicken, rice and peas, curried chicken", sides: "plantain, coleslaw", re: "jerk|caribbean|rice (and|&) peas|plantain|jamaican|curry chicken|curried chicken" },
};
// for each day of a week: cooking, takeaway or out, and any guests (a one-off for a date beats the regular rule)
export function awayFor(weekStart) {
  const reg = settings().regular_away || {}, one = (readJSON(DATA + "away.json", { days: {} }) || {}).days || {};
  const xm = readJSON(DATA + "christmas.json", null), xmasDate = xm && xm.plan && xm.plan.for ? xm.plan.for.date : null;   // the Christmas dinner planner has that day
  const out = {};
  for (const d of DAYS) {
    const date = weekStart ? dateForDay(weekStart, d) : null;
    const o = (date && one[date]) || {};
    const xmas = !!date && date === xmasDate && o.mode !== "cook";
    const mode = xmas ? "out" : AWAY_MODES.includes(o.mode) ? o.mode : AWAY_MODES.includes(reg[d]) ? reg[d] : "cook";
    out[d] = { date, mode, regular: !xmas && !o.mode && AWAY_MODES.includes(reg[d]) && reg[d] !== "cook", adults: o.adults | 0, kids: o.kids | 0, theme: mode === "cook" && THEMES[o.theme] ? o.theme : null, ...(xmas ? { christmas: true } : {}) };
  }
  return out;
}
// the household for each day with that week's guests added
export function withGuests(c, away) {
  const hc = {};
  for (const d of DAYS) {
    const h = (c.headcount && c.headcount[d]) || { adults: c.people || 4, kids: 0, toddlers: 0 }, a = (away && away[d]) || {};
    hc[d] = { adults: (h.adults || 0) + (a.adults | 0), kids: (h.kids || 0) + (a.kids | 0), toddlers: h.toddlers || 0 };
  }
  return { ...c, headcount: hc };
}
// who eats the planned dinner: on a kids' tea night (the meal has kids_tea) the children have their own tea, so the
// dinner is for the adults only
export function dinnerHeadcount(c, day, meal) {
  const h = headcount(c, day);
  if (!meal || !meal.kids_tea || !h.adults) return h;
  return { adults: h.adults, kids: 0, toddlers: 0, eaters: h.adults, portions: h.adults, text: `${h.adults} adult${h.adults > 1 ? "s" : ""}`, kids_tea: h.kids + h.toddlers };
}
// a plan's own headcount (with that week's guests) when it has one
export const planConfig = (c, plan) => (plan && plan.headcount ? { ...c, headcount: plan.headcount } : c);
export function dayForDate(weekStart, iso) {
  const diff = Math.round((Date.parse(iso + "T12:00:00Z") - Date.parse(weekStart + "T12:00:00Z")) / 864e5);
  return diff >= 0 && diff < 7 ? DAYS[diff] : null;
}
// "2026-12-07" + "18:00" in London -> "2026-12-07T18:00:00+00:00" (or +01:00 in summer)
export function londonISO(iso, hhmm) {
  const probe = new Date(`${iso}T12:00:00Z`);
  const name = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, timeZoneName: "shortOffset" })
    .formatToParts(probe).find(p => p.type === "timeZoneName").value;   // "GMT" or "GMT+1"
  const m = /GMT([+-]\d+)?/.exec(name);
  const off = m && m[1] ? Number(m[1]) : 0;
  const sign = off < 0 ? "-" : "+";
  return `${iso}T${hhmm}:00${sign}${String(Math.abs(off)).padStart(2, "0")}:00`;
}

// ---------- household ----------
export function headcount(c, day) {
  const h = (c.headcount && c.headcount[day]) || { adults: c.people || 4, kids: 0, toddlers: 0 };
  const adults = h.adults || 0, kids = h.kids || 0, toddlers = h.toddlers || 0;
  const eaters = adults + kids + toddlers;
  const portions = adults + kids * 0.75 + toddlers * 0.5;
  const parts = [];
  if (adults) parts.push(`${adults} adult${adults > 1 ? "s" : ""}`);
  if (kids) parts.push(`${kids} child${kids > 1 ? "ren" : ""}`);
  if (toddlers) parts.push(`${toddlers} toddler${toddlers > 1 ? "s" : ""}`);
  const text = parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts.at(-1) : parts[0] || "nobody";
  return { adults, kids, toddlers, eaters, portions, text };
}

// ---------- prices ----------
// Tesco promotion descriptions look like "£2.50 Clubcard Price" or "Any 2 for £5 Clubcard Price".
// The best offer on a product: Clubcard Prices first-class, plus ordinary Tesco offers
// (multibuys like "Any 3 for £5", "3 for 2", "Buy 1 get 1 free"). Price cuts like "Was £2 Now £1.50"
// are already in the shelf price. Returns { text, unit, multi: { n, total } | { n, pay }, clubcard, id } or null.
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
// Real Tesco wording (via basketeer), for example:
//   "£1.20 Clubcard Price"   "£1.75 Save 25% Clubcard Price"   "£8.00 Save 1/3 Clubcard Price"
//   "Any 2 for £2 Clubcard Price - Selected Drinks 2 Litre"
//   "2 for £3.25 or 3 for £4.50 Clubcard Price - Selected Walkers & Doritos Crisps"
//   "£5.50 Meal Deal Drink Clubcard Price ..." (skipped: needs a sandwich and a snack too)
// Offers have no id, so "Any 2 for..." across different products is matched on the same wording and dates.
// Sainsbury's offers (from sainsburys.py) come in the same shape, as "£1.00 Nectar Price" or "Any 3 for £5",
// with Sainsbury's own offer number as the id.
function parseOffer(p) {
  const text = String(p.description || p.offerText || p.text || "").trim();
  const attrs = p.attributes || [];
  const clubcard = attrs.includes("CLUBCARD_PRICING") || attrs.includes("NECTAR_PRICING") || /clubcard|nectar/i.test(text);   // the loyalty-card price (Sainsbury's: Nectar)
  if (!text) return clubcard ? { text: "Clubcard Price", unit: null, multi: null, tiers: null, clubcard, id: null } : null;
  if (/meal deal/i.test(text)) return null;                                   // needs other products, can't plan for it
  const range = / - (?:selected|any|all|mix)\b/i.test(text);                   // "... - Selected Drinks 2 Litre": a mix-and-match range
  const id = p.id || p.promotionId || (range ? `${text}|${p.startDate || ""}|${p.endDate || ""}` : null);
  const head = text.split(" - ")[0].toLowerCase().replace(/\b(one|two|three|four|five|six)\b/g, w => WORDNUM[w]);
  const tiers = [];
  for (const m of head.matchAll(/(\d+)\s*for\s*£\s*(\d+(?:\.\d{1,2})?)/g)) tiers.push({ n: Number(m[1]), total: Number(m[2]) });
  for (const m of head.matchAll(/(\d+)\s*for\s*(\d+)\s*p\b/g)) tiers.push({ n: Number(m[1]), total: Number(m[2]) / 100 });
  let m = /buy\s*(\d+)\s*get\s*(\d+)\s*(?:for\s*)?free/.exec(head);
  if (m) tiers.push({ n: Number(m[1]) + Number(m[2]), pay: Number(m[1]) });
  if (!tiers.length) { m = /\b(\d+)\s*for\s*(\d+)\b(?!\s*(?:p|g|kg|ml|l)\b)/.exec(head); if (m && Number(m[2]) < Number(m[1])) tiers.push({ n: Number(m[1]), pay: Number(m[2]) }); }
  if (tiers.length) { tiers.sort((x, y) => x.n - y.n); return { text, unit: null, multi: tiers[0], tiers, clubcard, id }; }
  m = /^£\s*(\d+(?:\.\d{1,2})?)\b/.exec(head) || /clubcard price[^£\d]*£\s*(\d+(?:\.\d{1,2})?)/.exec(head);   // "£1.75 Save 25% Clubcard Price"
  if (m && clubcard) return { text, unit: Number(m[1]), multi: null, tiers: null, clubcard: true, id };
  m = /^(\d+)p\b/.exec(head) || /(\d+)p\s*(?:clubcard|nectar)/.exec(head);
  if (m && clubcard) return { text, unit: Number(m[1]) / 100, multi: null, tiers: null, clubcard: true, id };
  return clubcard ? { text, unit: null, multi: null, tiers: null, clubcard, id } : null;
}
const tierPrice = (t, shelf) => (t.total != null ? t.total : shelf * t.pay);
// what one item costs with an offer, assuming you buy enough to get the best tier
function offerUnit(shelf, o) {
  if (!o) return shelf;
  if (o.unit != null) return Math.min(shelf, o.unit);
  const tiers = o.tiers || (o.multi ? [o.multi] : []);
  return tiers.reduce((best, t) => Math.min(best, tierPrice(t, shelf) / t.n), shelf);
}
// cheapest way to pay for qty items: any mix of the offer's tiers plus single items at shelf price
function bestCost(qty, shelf, tiers) {
  const best = [0];
  for (let q = 1; q <= qty; q++) {
    best[q] = best[q - 1] + shelf;
    for (const t of tiers) if (t.n <= q) best[q] = Math.min(best[q], best[q - t.n] + tierPrice(t, shelf));
  }
  return best[qty];
}
export function offerInfo(promotions, shelf = null) {
  const offers = (promotions || []).map(parseOffer).filter(Boolean);
  if (!offers.length) return null;
  if (offers.length === 1 || shelf == null) return offers.sort((a, b) => (b.unit != null) - (a.unit != null) || b.clubcard - a.clubcard)[0];
  return offers.sort((a, b) => offerUnit(shelf, a) - offerUnit(shelf, b))[0];
}
// kept for the older callers: any offer counts now, not just Clubcard Prices
export function clubcardInfo(promotions, shelf = null) { return offerInfo(promotions, shelf); }
export const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
// What a line actually costs with its offer (falls back to shelf price)
export function lineCost(qty, shelf, cc) {
  const shelfTotal = r2(qty * shelf);
  if (!cc) return { total: shelfTotal, shelfTotal, unitPaid: shelf };
  if (cc.unit != null && cc.unit < shelf) return { total: r2(qty * cc.unit), shelfTotal, unitPaid: cc.unit };
  const tiers = cc.tiers || (cc.multi ? [cc.multi] : []);
  if (tiers.length && qty >= Math.min(...tiers.map(t => t.n))) {
    const total = r2(bestCost(qty, shelf, tiers));
    if (total < shelfTotal - 0.004) return { total, shelfTotal, unitPaid: r2(total / qty) };
  }
  return { total: shelfTotal, shelfTotal, unitPaid: shelf };
}
export const effectiveUnit = (shelf, cc) => offerUnit(shelf, cc);

// "Any 2 for £5" across different products: lines that share an offer id get the deal together.
// Changes line_total on the lines it applies to and returns how much it saved.
export function applyMixedOffers(lines) {
  const groups = new Map();
  for (const l of lines) {
    const o = l.cc;
    if (!o || !o.id || !(o.tiers || o.multi) || l.fill_status === "not_added") continue;
    if (!groups.has(o.id)) groups.set(o.id, []);
    groups.get(o.id).push(l);
  }
  let saved = 0;
  for (const g of groups.values()) {
    if (g.length < 2) continue;                                   // a single product is already priced by lineCost
    const tiers = (g[0].cc.tiers || [g[0].cc.multi]).filter(t => t.total != null);   // "any N for £X" across products
    if (!tiers.length) continue;
    const units = [];
    for (const l of g) for (let i = 0; i < l.qty; i++) units.push({ l, price: l.price });
    units.sort((a, b) => b.price - a.price);                      // Tesco puts the dearest ones into the deal
    // cheapest split of the sorted items into tier sets (in order) plus singles
    const n = units.length, best = [0], how = [null];
    for (let q = 1; q <= n; q++) {
      best[q] = best[q - 1] + units[q - 1].price; how[q] = 1;
      for (const t of tiers) if (t.n <= q && best[q - t.n] + t.total < best[q]) { best[q] = best[q - t.n] + t.total; how[q] = t; }
    }
    const before = g.reduce((t, l) => t + l.line_total, 0);
    if (best[n] >= before - 0.004) continue;
    const paid = new Map(g.map(l => [l, 0]));
    for (let q = n; q > 0;) {
      const h = how[q];
      if (h === 1) { paid.set(units[q - 1].l, paid.get(units[q - 1].l) + units[q - 1].price); q -= 1; }
      else { const set = units.slice(q - h.n, q), full = set.reduce((t, u) => t + u.price, 0); for (const u of set) paid.set(u.l, paid.get(u.l) + (u.price / full) * h.total); q -= h.n; }
    }
    for (const l of g) { const t = r2(paid.get(l)); if (Math.abs(t - l.line_total) > 0.004) { saved += l.line_total - t; l.line_total = t; l.mixed_offer = g[0].cc.text; } }
  }
  return r2(saved);
}

// ---------- allergies (whole household) ----------
// Word lists are a safety net, not a guarantee: product names don't list every ingredient.
export const ALLERGENS = {
  celery: { name: "Celery", re: /\bceler(y|iac)\b/i },
  gluten: { name: "Gluten", re: /\b(wheat|flour|bread(crumbs?)?|breaded|batter(ed)?|pasta|spaghetti|penne|fusilli|lasagne|macaroni|tagliatelle|linguine|noodles?|couscous|bulgur|barley|rye|oats?|semolina|wraps?|tortillas?|naan|pittas?|buns?|rolls?|baguettes?|yorkshire puddings?|pastry|pies?|pizzas?|crumpets?|biscuits?|cakes?|stuffing|gravy granules|stock cubes?|soy sauce|beer|croutons?|kievs?|fish fingers?|nuggets?|dippers?|goujons?|sausages?|burgers?|scampi|gnocchi|ravioli|tortellini|udon)(?:s|es)?\b/i, free: /gluten[ -]?free|free from|\bgf\b|coeliac/i },
  crustaceans: { name: "Crustaceans", re: /\b(prawns?|shrimps?|crabs?|lobsters?|crayfish|langoustines?|scampi)(?:s|es)?\b/i },
  eggs: { name: "Eggs", re: /\b(eggs?|mayonnaise|mayo|aioli|yorkshire puddings?|egg noodles|meringues?|quiche|brioche|hollandaise|egg fried rice)(?:s|es)?\b/i, free: /egg[ -]?free|free from|vegan/i },
  fish: { name: "Fish", re: /\b(fish|salmon|cod|haddock|tuna|mackerel|sardines?|anchov(y|ies)|pollock|hake|basa|trout|plaice|sea bass|hoki|kippers?|fish sauce|worcestershire)(?:s|es)?\b/i },
  lupin: { name: "Lupin", re: /\blupin\b/i },
  milk: { name: "Milk", re: /\b(milk|cheese|cheddar|mozzarella|parmesan|halloumi|feta|butter|cream|yogh?urt|cr[eè]me fra[iî]che|custard|ghee|paneer|mascarpone|ricotta|brie|camembert|whey|lactose|ice cream|milk chocolate|white sauce|cheese sauce|quark)(?:s|es)?\b/i,
    except: /\b(coconut|oat|soya|soy|almond|rice|cashew|plant) (milk|cream|yogh?urt|drink)\b|peanut butter|butternut|butter beans|cocoa butter|dairy[ -]?free|lactose[ -]?free|vegan|plant[ -]based/i, free: /dairy[ -]?free|lactose[ -]?free|milk[ -]?free|free from|vegan|plant[ -]based/i },
  molluscs: { name: "Molluscs", re: /\b(mussels?|clams?|squid|calamari|octopus|scallops?|oysters?|oyster sauce|cockles?|whelks?)(?:s|es)?\b/i },
  mustard: { name: "Mustard", re: /\b(mustard|piccalilli)(?:s|es)?\b/i },
  nuts: { name: "Tree nuts", re: /\b(almonds?|hazelnuts?|walnuts?|cashews?|pecans?|brazil nuts?|pistachios?|macadamias?|pine nuts|praline|marzipan|nutella|pesto|frangipane|mixed nuts|nuts)(?:s|es)?\b/i, except: /nut[ -]?free|free from/i },
  peanuts: { name: "Peanuts", re: /\b(peanuts?|groundnuts?|satay|monkey nuts)\b|peanut butter/i, except: /peanut[ -]?free|nut[ -]?free/i },
  sesame: { name: "Sesame", re: /\b(sesame|tahini|houmous|hummus|halva|za'?atar)(?:s|es)?\b/i },
  soya: { name: "Soya", re: /\b(soy|soya|tofu|edamame|miso|tempeh|teriyaki|hoisin)(?:s|es)?\b/i, except: /soy[ -]?free|soya[ -]?free/i },
  sulphites: { name: "Sulphites", re: /\b(sulphites?|sulfites?|wine|dried apricots|dried fruit|balsamic)(?:s|es)?\b/i },
};
export const ALLERGEN_KEYS = Object.keys(ALLERGENS);
const escRe = x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// the household's allergies as checkers: [{ key, name, re, free, except }]
export function allergyList(st = settings()) {
  const out = (st.allergies || []).filter(k => ALLERGENS[k]).map(k => ({ key: k, ...ALLERGENS[k] }));
  const other = String(st.allergy_other || "").split(/[,;\n]+/).map(x => x.trim().toLowerCase()).filter(x => x.length >= 3).slice(0, 10);
  for (const w of other) out.push({ key: "other:" + w, name: w.replace(/^\w/, ch => ch.toUpperCase()), re: new RegExp("\\b" + escRe(w).replace(/s$/, "") + "s?\\b", "i") });
  return out;
}
// which of the household's allergens a piece of text (a meal, ingredient or product name) mentions
export function allergyHits(text, list) {
  const t = String(text || "");
  if (!t || !list || !list.length) return [];
  const hits = [];
  for (const a of list) {
    if (!a.re.test(t)) continue;
    if (a.free && a.free.test(t)) continue;                       // "gluten free pasta" is fine for gluten
    if (a.except) { const left = t.replace(new RegExp(a.except.source, "gi"), " "); if (!a.re.test(left)) continue; }
    hits.push(a.name);
  }
  return hits;
}
export const allergyNames = list => list.map(a => a.name);

// ---------- diets (whole household, Settings → Diet) ----------
// "rule" goes to the AI for the plan and the recipes. "avoid" words break the diet (checked on the plan's
// ingredients, the recipes and the products picked); "except" words are fine even so, and "free" words make
// the whole name fine ("Quorn mince", "vegetarian sausages"). "allergens" reuses the
// allergy word lists (vegan: milk and eggs). "strict" diets apply to snacks and deals too (beliefs and medical
// needs); the others are about the dinners. "limits" are per adult portion, checked on the recipe's own estimate.
const MEAT_W = "chicken|beef|steak|mince|pork|bacon|ham|gammon|sausages?|chorizo|salami|pepperoni|lamb|mutton|turkey|duck|venison|meatballs?|burgers?|kievs?|nuggets?|dippers?|goujons?|hot ?dogs?|frankfurters?|pastrami|prosciutto|pancetta|black pudding|liver|oxtail|brisket|veal|gelatine|lard|suet|kebabs?|doner|pulled|ribs";
const FISH_W = "fish|salmon|cod|haddock|tuna|mackerel|sardines?|anchov(y|ies)|pollock|hake|basa|trout|plaice|sea bass|hoki|kippers?|prawns?|shrimps?|crabs?|lobsters?|mussels?|squid|calamari|scallops?|scampi|fish sauce|worcestershire|oyster sauce";
const PORK_W = "pork|bacon|ham|gammon|chorizo|salami|pepperoni|prosciutto|pancetta|lard|black pudding|hot ?dogs?|frankfurters?";
const ALCOHOL_W = "wine|beer|ale|cider|lager|stout|brandy|rum|vodka|whisky|sherry|port|gelatine";
const SHELL_W = "prawns?|shrimps?|crabs?|lobsters?|mussels?|squid|calamari|scallops?|scampi|clams?|oysters?|oyster sauce|crayfish|langoustines?";
const GRAIN_W = "bread|breadcrumbs|breaded|batter(ed)?|wraps?|tortillas?|pittas?|naan|buns?|rolls?|baguettes?|pasta|spaghetti|penne|fusilli|lasagne|macaroni|tagliatelle|linguine|noodles?|rice|couscous|bulgur|quinoa|oats|flour|yorkshire puddings?|pastry|pies?|pizzas?|crumpets?|stuffing|crackers";
const MEAT_FREE = /vegetarian|vegan|meat[ -]?free|plant[ -]?based|quorn|veggie|meatless|no[ -]?(meat|chicken|beef)|(chicken|beef|meat|fish)[ -]free|tofu|jackfruit|soya mince|vegetable (burgers?|sausages?|nuggets?)|bean burgers?/i;
// meat words that aren't meat: "burger buns", "beef tomatoes", "hot dog rolls"
const NOT_MEAT = /\b(burger|hot ?dog|hotdog) (buns?|rolls?|relish|sauce)\b|\bbeef ?(steak )?tomato(es)?\b|\bchicken[- ]style\b/i;
const wordsRe = w => new RegExp(`\\b(${w})(?:s|es)?\\b`, "i");
export const DIETS = {
  clean: { name: "Clean eating", rule: "Clean eating: whole, minimally processed food. Fresh meat, fish, eggs, beans, vegetables, wholegrains (brown rice, wholewheat pasta) and potatoes. No ready meals, no processed or breaded meat (nuggets, dippers, kievs, goujons, sausages, ham, bacon), no jar or packet sauces: make sauces from tinned tomatoes, herbs and spices.",
    avoid: /\b(ready meals?|nuggets?|dippers?|kievs?|goujons?|fish fingers?|sausages?|hot ?dogs?|frankfurters?|ham|bacon|salami|pepperoni|instant|pot noodles?|jar|cook[- ]in sauces?|pasta sauces?|curry sauces?|stir fry sauces?|sweet (and|&) sour sauces?|white bread|frozen pizzas?|potato smiles|alphabites)\b/i },
  keto: { name: "Keto", rule: "Keto: very low carb, about 20g of carbohydrate or less per adult portion. No bread, wraps, pasta, rice, noodles, potatoes, chips, couscous, sugar, flour, breaded or battered food, sweetcorn, beans, lentils or peas. Build dinners on meat, fish, eggs, cheese, cream, butter, olive oil and low-carb vegetables (broccoli, cauliflower, courgette, spinach, peppers, mushrooms, salad), with cauliflower rice or courgetti instead of rice or pasta.",
    avoid: wordsRe(`${GRAIN_W}|potato(es)?|chips|wedges|mash|hash browns?|sweet potato(es)?|sugar|honey|sweetcorn|corn|beans|lentils|chickpeas|peas`), except: /cauliflower rice|courgetti|low[ -]?carb|keto|green beans|sugar[ -]?free|no added sugar|mangetout|sugar snap|cauliflower mash|lettuce wraps?|unbreaded/i, limits: { carbs_g: 25 } },
  lowcarb: { name: "Low carb", rule: "Low carb: about 50g of carbohydrate or less per adult portion. Small portions of rice, pasta or potatoes at most, with plenty of vegetables and protein instead.", limits: { carbs_g: 55 } },
  coeliac: { name: "Coeliac (gluten free)", strict: true, allergens: ["gluten"], rule: "Coeliac: strictly gluten free. Use only labelled gluten-free pasta, bread, wraps, stock cubes, gravy, sausages, burgers and sauces, and put \"gluten free\" in their search_term. No wheat, barley, rye or ordinary oats. Tamari instead of soy sauce. Cook gluten-free food in clean pans to avoid cross-contamination." },
  vegetarian: { name: "Vegetarian", strict: true, rule: "Vegetarian: no meat or fish of any kind (no gelatine, fish sauce, Worcestershire sauce, or chicken or beef stock), and no Parmesan or Grana Padano (they're made with animal rennet: use a vegetarian hard cheese). Use eggs, cheese, beans, lentils, chickpeas, tofu, Quorn or other meat-free products, and put \"vegetarian\" or \"meat free\" in their search_term.",
    avoid: wordsRe(`${MEAT_W}|${FISH_W}|parmesan|parmigiano|grana padano`), except: NOT_MEAT, free: MEAT_FREE },
  vegan: { name: "Vegan", strict: true, allergens: ["milk", "eggs"], rule: "Vegan: no meat, fish, dairy, eggs or honey. Plant-based protein (beans, lentils, chickpeas, tofu, plant-based mince, vegan sausages), plant milk and vegan cheese. Put \"vegan\" in the search_term of meat-free and dairy-free products.",
    avoid: wordsRe(`${MEAT_W}|${FISH_W}|honey|parmesan|parmigiano|grana padano`), except: NOT_MEAT, free: MEAT_FREE },
  pescatarian: { name: "Pescatarian", strict: true, rule: "Pescatarian: no meat. Fish, seafood, eggs and dairy are fine.", avoid: wordsRe(MEAT_W), except: NOT_MEAT, free: MEAT_FREE },
  halal: { name: "Halal", strict: true, rule: "Halal: no pork or pork products, no alcohol in cooking (no wine, beer or cider) and no gelatine. All meat must be halal: put \"halal\" in every meat search_term (e.g. \"halal chicken breast fillets 650g\").",
    avoid: wordsRe(`${PORK_W}|${ALCOHOL_W}`), except: NOT_MEAT, free: /pork[ -]free|alcohol[ -]free|meat[ -]free|vegetarian|vegan/i, needs: { re: wordsRe(MEAT_W.replace(/\|gelatine\|lard\|suet/, "")), word: /\bhalal\b/i, what: "halal", except: new RegExp(MEAT_FREE.source + "|" + NOT_MEAT.source + "|stock|gravy|seasoning|flavou?r|crisps|noodles", "i") } },
  kosher: { name: "Kosher style", strict: true, rule: "Kosher style: no pork and no shellfish, and never meat and dairy in the same dinner (no cheese, butter, cream or milk with meat). Meat should be kosher: check the label.",
    avoid: wordsRe(`${PORK_W}|${SHELL_W}`), except: NOT_MEAT, free: /pork[ -]free|meat[ -]free|vegetarian|vegan/i, noMeatWithDairy: true },
  dairyfree: { name: "Dairy free", strict: true, allergens: ["milk"], rule: "Dairy free: no milk, cheese, butter, cream or yoghurt. Dairy-free alternatives are fine (put \"dairy free\" in their search_term)." },
  highprotein: { name: "High protein", rule: "High protein: at least 35g of protein per adult portion, with a generous portion of lean meat, fish, eggs, Greek yoghurt, beans or lentils.", limits: { protein_min: 35 } },
  lowcal: { name: "Low calorie", rule: "Low calorie: about 550 kcal or less per adult portion. Lean protein, lots of vegetables, small portions of carbs, little added fat and no creamy or cheesy sauces.", limits: { kcal: 600 } },
  lowfat: { name: "Low fat", rule: "Low fat: about 15g of fat or less per adult portion. Lean meat, grilling or baking instead of frying, and no creamy or cheesy sauces.", limits: { fat_g: 18 } },
  lowsugar: { name: "Low sugar", rule: "Low sugar: about 10g of sugar or less per adult portion. No sweet or sugary sauces (sweet chilli, sweet and sour, BBQ, honey or ketchup glazes).", limits: { sugars_g: 12 } },
  mediterranean: { name: "Mediterranean", rule: "Mediterranean: lots of vegetables, beans, wholegrains, olive oil, fish and chicken; red meat at most once a week; herbs, garlic and lemon for flavour." },
  paleo: { name: "Paleo", rule: "Paleo: meat, fish, eggs, vegetables, fruit, nuts and sweet potatoes. No grains (bread, pasta, rice, oats), beans, lentils, dairy, refined sugar or processed food.",
    avoid: wordsRe(`${GRAIN_W}|beans|lentils|chickpeas|peas|sugar|cheese|cheddar|mozzarella|cream|yogh?urt|milk|butter|sausages?|nuggets?|dippers?`), except: /cauliflower rice|courgetti|green beans|coconut (milk|cream|yogh?urt)|almond milk|sweet potato|mangetout|sugar snap|cauliflower mash/i },
  lowfodmap: { name: "Low FODMAP", strict: true, rule: "Low FODMAP: no onion, garlic, shallots or leeks (garlic-infused oil and the green part of spring onions are fine), no wheat pasta or bread (gluten-free versions are fine), no beans, lentils or chickpeas, no mushrooms, cauliflower or asparagus, and lactose-free dairy only.",
    avoid: /\b(onions?|shallots?|leeks?|garlic|beans|lentils|chickpeas|mushrooms?|cauliflower|asparagus)\b/i, except: /garlic[- ]infused|spring onion|green beans|gluten free/i },
};
export const DIET_KEYS = Object.keys(DIETS);
export const dietList = (st = settings()) => (st.diets || []).filter(k => DIETS[k]).map(k => ({ key: k, ...DIETS[k] }));
// the household's diets as word checkers, in the same shape as allergyList() so allergyHits() works on them
// (the names are the diets' names). dinner: false gives only the strict diets (for snacks and deals).
export function dietCheckers(st = settings(), { dinner = true } = {}) {
  const out = [];
  for (const d of dietList(st)) {
    if (!dinner && !d.strict) continue;
    for (const a of d.allergens || []) out.push({ key: `diet:${d.key}:${a}`, name: d.name, re: ALLERGENS[a].re, free: ALLERGENS[a].free, except: ALLERGENS[a].except });
    if (d.avoid) out.push({ key: `diet:${d.key}`, name: d.name, re: d.avoid, except: d.except, free: d.free });
  }
  return out;
}
// diets that need a word on some products (halal meat): the diets a text breaks
export function dietNeedsHits(text, diets) {
  const t = String(text || ""), out = [];
  for (const d of diets) if (d.needs && d.needs.re.test(t) && !d.needs.word.test(t) && !(d.needs.except && d.needs.except.test(t))) out.push(d.name);
  return out;
}
// kosher style: no meat and dairy in the same dinner
const DAIRY_RE = ALLERGENS.milk.re;
export function meatWithDairy(texts) {
  const meat = texts.some(t => wordsRe(MEAT_W).test(String(t).replace(new RegExp(NOT_MEAT.source, "gi"), " ")) && !MEAT_FREE.test(t));
  const dairy = texts.some(t => allergyHits(t, [{ name: "dairy", re: DAIRY_RE, free: ALLERGENS.milk.free, except: ALLERGENS.milk.except }]).length > 0);
  return meat && dairy;
}
// one paragraph for the AI: the diets' rules
export function dietPrompt(diets) {
  if (!diets.length) return "";
  return `HOUSE DIET - every dinner must follow ${diets.length > 1 ? "all of these" : "this"}: ${diets.map(d => d.rule).join(" ")} If the dietary or family notes disagree with the diet, the diet comes first.`;
}
// per adult portion limits from the diets, against a recipe's nutrition estimate: the problems found
export function dietLimitProblems(n, diets) {
  if (!n) return [];
  const p = [];
  for (const d of diets) {
    const L = d.limits || {};
    for (const k of ["carbs_g", "kcal", "fat_g", "sugars_g"]) if (L[k] != null && Number(n[k]) > L[k]) p.push(`it has about ${Math.round(n[k])}${k === "kcal" ? " kcal" : "g " + k.replace("_g", "")} per adult portion, but the ${d.name} diet allows about ${L[k]}${k === "kcal" ? " kcal" : "g"}`);
    if (L.protein_min != null && Number(n.protein_g) < L.protein_min) p.push(`it has only about ${Math.round(n.protein_g)}g protein per adult portion, but the ${d.name} diet needs at least ${L.protein_min}g`);
  }
  return p;
}

// ---------- spice (Settings → Spice: how hot the adults like it; children keep a mild option) ----------
export const SPICE = [
  { name: "No spice", rule: "no chilli at all: no fresh or dried chilli, chilli flakes, cayenne, hot sauce or hot curry paste; gentle herbs and mild spices (cumin, paprika, coriander) only" },
  { name: "Mild", rule: "mild: gentle warmth at most, like a korma or a mild chilli con carne" },
  { name: "Medium", rule: "medium: a noticeable kick, like a tikka masala or a medium chilli con carne" },
  { name: "Hot", rule: "hot: properly spicy, like a madras or a hot chilli; fresh chillies, chilli flakes and hot sauce are welcome" },
  { name: "Extra hot", rule: "extra hot: very spicy, like a vindaloo or jerk with scotch bonnet; plenty of fresh chilli and hot sauce" },
];
export const spiceLevel = (st = settings()) => (Number.isInteger(st.spice) && SPICE[st.spice] ? st.spice : null);

// ---------- nutrition ----------
// UK reference intakes for an adult per day (energy, fat, saturates, carbs, sugars, protein, salt) + fibre (SACN 30g)
export const RI = { kcal: 2000, fat_g: 70, saturates_g: 20, carbs_g: 260, sugars_g: 90, protein_g: 50, salt_g: 6, fibre_g: 30 };
// Food Standards Agency front-of-pack colours: per 100g, and "high" per portion over 30% of the RI
const TL = { fat_g: [3, 17.5, 21], saturates_g: [1.5, 5, 6], sugars_g: [5, 22.5, 27], salt_g: [0.3, 1.5, 1.8] };
export function trafficLights(n) {
  if (!n || !(Number(n.portion_g) > 0)) return null;
  const out = {};
  for (const [k, [lo, hi, portionHi]] of Object.entries(TL)) {
    const v = Number(n[k]); if (!Number.isFinite(v)) continue;
    const per100 = (v / Number(n.portion_g)) * 100;
    out[k] = v > portionHi || per100 > hi ? "high" : per100 <= lo ? "low" : "medium";
  }
  return out;
}
// file name for a dinner's AI picture: the same dinner always reuses its picture
export const mealPicKey = name => String(name || "dinner").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "dinner";
// the 3 or 4 steps of a recipe that get a picture: the ones the recipe named, or (older recipes) a spread of them
export function keySteps(rec) {
  const steps = (rec && rec.steps) || [], n = steps.length;
  if (!n) return [];
  let ks = (rec.key_steps || []).filter(k => Number.isInteger(k.step) && k.step >= 1 && k.step <= n).map(k => ({ index: k.step - 1, shows: String(k.shows || steps[k.step - 1].text) }));
  if (!ks.length) ks = [...new Set([Math.floor(n / 3), Math.floor((2 * n) / 3), n - 1])].map(i => ({ index: i, shows: String(steps[i].text) }));
  return ks.slice(0, 4);
}
// file name for a step's picture: the dinner plus the step's wording (a rewritten step gets a new picture)
export const stepPicKey = (mealName, stepText) => `${mealPicKey(mealName).slice(0, 60)}-s${createHash("sha1").update(String(stepText)).digest("hex").slice(0, 10)}`;
// carb counting (Settings → Carb counting): per portion as served, from the recipe's estimate.
// A child's portion is about three quarters of an adult's and a toddler's about half (the same as the shopping).
// Carb portions (CP) are 10g, rounded to the nearest half.
export function carbInfo(n) {
  if (!n || !Number.isFinite(Number(n.carbs_g))) return null;
  const g = Number(n.carbs_g), cp = x => Math.round((x / 10) * 2) / 2, r = x => Math.round(x);
  return { adult_g: r(g), child_g: r(g * 0.75), toddler_g: r(g * 0.5), adult_cp: cp(g), child_cp: cp(g * 0.75), toddler_cp: cp(g * 0.5),
    sugars_g: Math.round(Number(n.sugars_g) * 10) / 10, fibre_g: Math.round(Number(n.fibre_g) * 10) / 10 };
}
export const NUTRI_KEYS = ["kcal", "protein_g", "carbs_g", "sugars_g", "fat_g", "saturates_g", "fibre_g", "salt_g"];
export function tidyNutrition(n) {
  if (!n || typeof n !== "object") return null;
  const out = {};
  for (const k of [...NUTRI_KEYS, "portion_g"]) { const v = Number(n[k]); if (!Number.isFinite(v) || v < 0) return null; out[k] = k === "kcal" || k === "portion_g" ? Math.round(v) : Math.round(v * 10) / 10; }
  if (out.kcal < 80 || out.kcal > 2500 || out.portion_g < 80 || out.portion_g > 1500) return null;   // nonsense
  return out;
}

// ---------- names ----------
// "Tesco British Chicken Breast Fillets 650G" -> "chicken breast fillets"
export function shortName(s) {
  return String(s)
    .replace(/^(tesco|tesco finest|hearty food co\.?|grower'?s? harvest|creamfields|rosedene farms|stockwell & co\.?|boswell farms|h\.?w\.? nevill'?s)\s+/i, "")
    .replace(/^(sainsbury'?s taste the difference|taste the difference|by sainsbury'?s|sainsbury'?s|stamford street co\.?|hubbard'?s foodstore|so organic)\s+/i, "")
    .replace(/\b(british|fresh|classic|original|large|medium|small|everyday|essentials)\b/gi, "")
    .replace(/\b\d+(\.\d+)?\s*(g|kg|ml|l|ltr|litre|pints?|pack|pk|x)\b/gi, "")
    .replace(/\b\d+\s*x\s*\d+(\.\d+)?\s*(g|ml)\b/gi, "")
    .replace(/[,()]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40) || String(s).toLowerCase();
}
// shop own brands (Tesco, Sainsbury's and their value ranges): "own brand" in the cost breakdown and Super saver
export const OWN_BRAND = /^(tesco|hearty food co|grower'?s? harvest|creamfields|h\.?w\.? nevills|rosedene|stockwell|boswell|euro shopper|everyday essentials|sainsbury'?s|by sainsbury'?s|stamford street|hubbard'?s)\b/i;
export const isOwnBrand = (title, brand = "") => OWN_BRAND.test(String(brand || "")) || OWN_BRAND.test(String(title || ""));
// pack size from a product name, e.g. "4x400g" -> "4x400g", "Beef Mince 500G" -> "500g" (null if none)
export function packSize(title) {
  const t = String(title || "").toLowerCase().replace(/\s+/g, "");
  const m = /(\d+)x(\d+(?:\.\d+)?)(g|kg|ml|l)\b/.exec(t) || /(\d+(?:\.\d+)?)(g|kg|ml|l|ltr|litre)(?![a-z])/.exec(t);
  if (!m) { const p = /(\d+)(pack|pk)\b/.exec(t); return p ? p[1] + "pack" : null; }
  return m.length === 4 ? `${m[1]}x${m[2]}${m[3]}` : `${m[1]}${m[2].replace(/ltr|litre/, "l")}`;
}
// a product's page: Tesco's go by product number; Sainsbury's by the page address their search gave (else a search)
export function productLink(sku, title = "", link = null, shopKey = "tesco") {
  if (typeof link === "string" && /^https:\/\/www\.(tesco\.com|sainsburys\.co\.uk)\//.test(link)) return link;
  if (shopId(shopKey) === "sainsburys") return SHOPS.sainsburys.search(shortName(title || String(sku)));
  return `https://www.tesco.com/groceries/en-GB/products/${sku}`;
}

// ---------- small stores ----------
export const ratings = () => readJSON(DATA + "ratings.json", { meals: {}, votes: {} });
export const cupboard = () => readJSON(DATA + "cupboard.json", { items: [] });
export function ratingLists() {
  const r = ratings();
  const loved = [], disliked = [], kidsLoved = [], kidsNo = [];
  for (const [name, v] of Object.entries(r.meals || {})) {
    const net = (v.up || 0) - (v.down || 0);
    if (net >= 1) loved.push(v.display || name);
    if (net <= -1) disliked.push(v.display || name);
    const kids = (v.kids_yum || 0) - (v.kids_yuck || 0);          // the kids' faces on the kitchen page
    if (kids >= 1) kidsLoved.push(v.display || name);
    if (kids <= -1) kidsNo.push(v.display || name);
  }
  return { loved, disliked, kidsLoved, kidsNo };
}
// ---------- next week's wishlist: requests and votes from the kitchen page (data/wishlist.json) ----------
export const wishlist = () => ({ requests: [], votes: {}, shortlist: [], shortlist_for: null, ...(readJSON(DATA + "wishlist.json", {}) || {}) });
export const saveWishlist = w => writeJSON(DATA + "wishlist.json", { ...w, updated: new Date().toISOString() });
// what the planner is told: requests, and the dinners with votes, most wanted first
export function wishlistForPlanner() {
  const w = wishlist();
  const voted = Object.entries(w.votes || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
  // recipes picked on the Recipes tab aren't wishes: the planner plans each one as it is (planner.mjs, CHOSEN RECIPES)
  return { requests: (w.requests || []).filter(r => !r.cookbook).map(r => r.text + (r.note ? ` (${r.note})` : "")), voted };
}
// ---------- essentials (household add-ons, paid outside the food budget) ----------
// data/essentials.json: { buttons: [{ id, label, group, search, product: { sku, title, price, clubcard, image } | null }],
//                         wanted: { "<week_start>": { "<id>": qty }, "next": { "<id>": qty } } }
export const ESSENTIAL_GROUPS = ["Baby", "Bathroom", "Kitchen & cleaning", "Laundry", "Other"];
const ESSENTIAL_DEFAULTS = [
  ["nappies", "Nappies", "Baby", "nappies size"],
  ["baby-wipes", "Baby wipes", "Baby", "baby wipes"],
  ["toothpaste", "Toothpaste", "Bathroom", "toothpaste"],
  ["shower-gel", "Shower gel", "Bathroom", "shower gel"],
  ["toilet-roll", "Toilet roll", "Bathroom", "toilet roll"],
  ["washing-up", "Washing-up liquid", "Kitchen & cleaning", "washing up liquid"],
  ["dishwasher-tabs", "Dishwasher tablets", "Kitchen & cleaning", "dishwasher tablets"],
  ["bin-bags", "Bin bags", "Kitchen & cleaning", "bin bags"],
  ["kitchen-roll", "Kitchen roll", "Kitchen & cleaning", "kitchen roll"],
  ["laundry", "Washing detergent", "Laundry", "laundry detergent"],
  ["fabric-conditioner", "Fabric conditioner", "Laundry", "fabric conditioner"],
];
export function essentials() {
  const e = readJSON(DATA + "essentials.json");
  if (e && Array.isArray(e.buttons)) { e.wanted = e.wanted || {}; return e; }
  return { version: 1, buttons: ESSENTIAL_DEFAULTS.map(([id, label, group, search]) => ({ id, label, group, search, product: null })), wanted: {} };
}
// the button's product, if it was picked at the shop in use now (Tesco and Sainsbury's numbers differ)
export const essProduct = b => (b && b.product && shopId(b.product.shop) === shop().id ? b.product : null);
export const saveEssentials = e => writeJSON(DATA + "essentials.json", { ...e, updated: new Date().toISOString() });
// At the weekly run: anything saved "for next week" moves into the new week; old weeks are dropped.
export function essentialsPromote(weekStart) {
  if (!weekStart) return { moved: 0 };
  const e = essentials();
  const next = e.wanted.next || {};
  const cur = { ...(e.wanted[weekStart] || {}) };
  let moved = 0;
  for (const [id, q] of Object.entries(next)) { cur[id] = Math.min(20, (cur[id] || 0) + q); moved += q; }
  const wanted = {};
  for (const [k, v] of Object.entries(e.wanted)) if (k !== "next" && k > weekStart) wanted[k] = v;   // keep only future weeks
  if (Object.keys(cur).length) wanted[weekStart] = cur;
  e.wanted = wanted;
  saveEssentials(e);
  return { moved };
}

// fuzzy "is this search term already in the cupboard?"
const NOT_THE_SAME = "sauces?|bakes?|salads?|puddings?|cakes?|noodles?|vinegar|wine|paper|crackers?|kits?|mix|seasoning|paste|pur[eé]e|ketchup|soups?|pots?|sheets?|shells?|dips?|chips|crisps|bars?|drinks?";
export function inCupboard(term, items) {
  const t = String(term).toLowerCase();
  return items.find(i => {
    const w = String(i.name || i).toLowerCase().trim();
    if (!w) return false;
    const core = w.replace(/s$/, "");
    // "pasta" in the cupboard isn't pasta sauce, and "rice" isn't rice noodles
    return new RegExp(`\\b${core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b(?!\\s+(?:${NOT_THE_SAME})\\b)`).test(t);
  }) || null;
}
