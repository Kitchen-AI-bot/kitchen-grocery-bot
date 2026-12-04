// lib.mjs - shared helpers for the grocery bot (v2)
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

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
  if (s.extras_allowance_gbp != null) c.extras_allowance_gbp = s.extras_allowance_gbp;
  if (s.food_budget_gbp != null) c.weekly_budget_gbp = s.food_budget_gbp + c.extras_allowance_gbp;
  return c;
};

// ---------- kitchen page settings (data/settings.json) ----------
export const SETTING_DEFAULTS = { tea_time: "17:30", start_nudge: true, freezer_reminder: true, freezer_time: "19:30", alexa_timers: true, checkout_reminder: true, checkout_time: "20:30", push_start: true, push_delivery: true, push_vote: true, vote_time: "10:00",
  waste_check: true, drinks_per_week: 1, regular_away: {}, signin_check: true, signin_time: "09:30", price_watch: true };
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

// ---------- basketeer ----------
export function basketeer(...args) {
  const out = execFileSync("npx", ["basketeer", ...args], { encoding: "utf8", maxBuffer: 20e6, cwd: APP });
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

// ---------- away nights and guests (set on the kitchen page for the next shop, plus regular ones in Settings) ----------
export const AWAY_MODES = ["cook", "takeaway", "out"];
export const AWAY_NAMES = { takeaway: "Takeaway night", out: "Eating out" };
// theme nights: picked for a night on the kitchen page; "re" checks the planner's dinner fits the theme
export const THEMES = {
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
  const out = {};
  for (const d of DAYS) {
    const date = weekStart ? dateForDay(weekStart, d) : null;
    const o = (date && one[date]) || {};
    const mode = AWAY_MODES.includes(o.mode) ? o.mode : AWAY_MODES.includes(reg[d]) ? reg[d] : "cook";
    out[d] = { date, mode, regular: !o.mode && AWAY_MODES.includes(reg[d]) && reg[d] !== "cook", adults: o.adults | 0, kids: o.kids | 0, theme: mode === "cook" && THEMES[o.theme] ? o.theme : null };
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
export function clubcardInfo(promotions) {
  const p = (promotions || []).find(x => (x.attributes || []).includes("CLUBCARD_PRICING"));
  if (!p) return null;
  const text = String(p.description || "Clubcard Price").trim();
  const multi = /(\d+)\s*for\s*£\s*(\d+(?:\.\d{1,2})?)/i.exec(text);
  if (multi) return { text, unit: null, multi: { n: Number(multi[1]), total: Number(multi[2]) } };
  const single = /£\s*(\d+(?:\.\d{1,2})?)\s*clubcard/i.exec(text) || /clubcard price[^£\d]*£\s*(\d+(?:\.\d{1,2})?)/i.exec(text);
  if (single) return { text, unit: Number(single[1]), multi: null };
  const pence = /(\d+)p\s*clubcard/i.exec(text);
  if (pence) return { text, unit: Number(pence[1]) / 100, multi: null };
  return { text, unit: null, multi: null };
}
export const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
// What a line actually costs with Clubcard pricing (falls back to shelf price)
export function lineCost(qty, shelf, cc) {
  const shelfTotal = r2(qty * shelf);
  if (!cc) return { total: shelfTotal, shelfTotal, unitPaid: shelf };
  if (cc.unit != null && cc.unit < shelf) return { total: r2(qty * cc.unit), shelfTotal, unitPaid: cc.unit };
  if (cc.multi && qty >= cc.multi.n) {
    const sets = Math.floor(qty / cc.multi.n), rest = qty - sets * cc.multi.n;
    const total = r2(sets * cc.multi.total + rest * shelf);
    if (total < shelfTotal) return { total, shelfTotal, unitPaid: r2(total / qty) };
  }
  return { total: shelfTotal, shelfTotal, unitPaid: shelf };
}
export const effectiveUnit = (shelf, cc) => (cc && cc.unit != null && cc.unit < shelf ? cc.unit : cc && cc.multi ? Math.min(shelf, cc.multi.total / cc.multi.n) : shelf);

// ---------- names ----------
// "Tesco British Chicken Breast Fillets 650G" -> "chicken breast fillets"
export function shortName(s) {
  return String(s)
    .replace(/^(tesco|tesco finest|hearty food co\.?|grower'?s? harvest|creamfields|rosedene farms|stockwell & co\.?|boswell farms|h\.?w\.? nevill'?s)\s+/i, "")
    .replace(/\b(british|fresh|classic|original|large|medium|small|everyday|essentials)\b/gi, "")
    .replace(/\b\d+(\.\d+)?\s*(g|kg|ml|l|ltr|litre|pints?|pack|pk|x)\b/gi, "")
    .replace(/\b\d+\s*x\s*\d+(\.\d+)?\s*(g|ml)\b/gi, "")
    .replace(/[,()]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40) || String(s).toLowerCase();
}
export const productLink = sku => `https://www.tesco.com/groceries/en-GB/products/${sku}`;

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
  return { requests: (w.requests || []).map(r => r.text), voted };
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
export function inCupboard(term, items) {
  const t = String(term).toLowerCase();
  return items.find(i => {
    const w = String(i.name || i).toLowerCase().trim();
    if (!w) return false;
    const core = w.replace(/s$/, "");
    return new RegExp(`\\b${core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`).test(t);
  }) || null;
}
