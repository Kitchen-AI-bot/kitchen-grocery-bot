// useby.mjs - the use-by tracker. After the delivery (from Unpack, or once the delivery slot has passed) the fresh
// things - chicken, mince, fish, salad and so on - get a use-by date estimated from typical supermarket shelf life.
// If one is meant for a dinner after that date, the kitchen page offers to swap the two days (the usual Move), and the
// night before something runs out a phone notification says so (Settings → Shopping checks → Use-by nudges).
// These are estimates: the date on the pack always wins.
import { readJSON, writeJSON, DATA, addDays, londonToday, DAY_NAMES, dayForDate } from "./lib.mjs";

const FILE = DATA + "useby.json";
// [pattern, days after delivery, kind]; the first match wins. null days = not tracked (frozen, tinned, dried...)
export const USEBY_RULES = [
  [/\b(frozen|tinned|tins?|canned|cans?|dried|long life|uht|ambient|jars?|stock|gravy|seasoning|flavour|cubes?|granules|paste|sauce|crisps|noodles?|soup|spices?|mix|powder|coconut milk|oat milk|almond milk|soya milk|chocolate|breaded|battered|fish fingers|kievs?|nuggets?|dippers|goujons|scampi|oven chips|wedges|hash browns|yorkshire|buns?|rolls?|bread|wraps?|pittas?|naans?|tortillas?)\b/i, null],
  [/\bsmoked (salmon|mackerel|haddock)\b/i, 5, "fish"],
  [/\b(salmon|cod|haddock|hake|pollock|sea ?bass|trout|tuna steaks?|mackerel|plaice|basa|prawns?|scallops|mussels|fish fillets?|fish pie mix|white fish)\b/i, 2, "fish"],
  [/\bmince\b|\bburgers?\b|\bmeatballs?\b/i, 3, "mince"],
  [/\bwhole chicken\b/i, 6, "chicken"],
  [/\b(chicken|turkey|duck)\b/i, 4, "chicken"],
  [/\bsausages?\b/i, 5, "meat"],
  [/\b(bacon|gammon|pancetta|lardons)\b/i, 7, "meat"],
  [/\b(steaks?|pork chops?|pork loin|pork belly|lamb|diced beef|stewing beef|braising steak|beef joint|ribs|pork shoulder)\b/i, 4, "meat"],
  [/\b(ham|chorizo|salami|pastrami|cooked meats?)\b/i, 5, "meat"],
  [/\b(salad|lettuce|spinach|rocket|watercress|baby leaf|coriander|basil|parsley|mint|beansprouts|bean sprouts)\b/i, 4, "salad"],
  [/\b(strawberr\w*|raspberr\w*|blueberr\w*|blackberr\w*|berries)\b/i, 3, "fruit"],
  [/\bmushrooms?\b/i, 4, "veg"],
  [/\b(fresh pasta|gnocchi|tortellini|ravioli)\b/i, 5, "chilled"],
  [/\b(double cream|single cream|soured cream|sour cream|creme fraiche|crème fraîche)\b/i, 5, "dairy"],
  [/\b(houmous|hummus|guacamole|coleslaw)\b/i, 4, "chilled"],
];
export function shelfLife(name) {
  for (const [re, days, kind] of USEBY_RULES) if (re.test(String(name || ""))) return days == null ? null : { days, kind };
  return null;
}
const state = () => readJSON(FILE, { week: null, done: {}, warned: null }) || { week: null, done: {} };

// everything tracked this week, with any dinner planned after its use-by
export function useByView(now = new Date()) {
  const r = readJSON(DATA + "receipt-latest.json");
  const today = londonToday(now);
  if (!r || !r.week_start || !r.delivery || !r.delivery.start) return { items: [], problems: 0, soon: 0, delivered: false };
  let st = state(); if (st.week !== r.week_start) st = { week: r.week_start, done: {}, warned: null };
  const un = readJSON(DATA + "unpack.json", { week: null, items: {} }) || {};
  const ticks = un.week === r.week_start ? un.items || {} : {};
  const unpacked = Object.values(ticks).some(v => v === "ok");
  const delivered = unpacked || now.getTime() > Date.parse(r.delivery.end || r.delivery.start);
  if (!delivered) return { items: [], problems: 0, soon: 0, delivered: false };
  const delDate = r.delivery.start.slice(0, 10);
  const meals = (r.meals || []).filter(m => !m.away);
  const mealOn = d => meals.find(m => m.date === d);
  const items = [];
  for (const it of r.items || []) {
    if (it.status === "not_added" || ticks[String(it.id)] === "missing") continue;
    if (unpacked && ticks[String(it.id)] !== "ok") continue;          // using Unpack: only what was put away
    const life = shelfLife(it.name);
    if (!life) continue;
    const useBy = addDays(delDate, life.days);
    const dates = (it.meals || []).filter(d => d >= today);
    items.push({ id: String(it.id), name: it.name, short: it.short || it.name, kind: life.kind, use_by: useBy,
      days_left: Math.round((Date.parse(useBy) - Date.parse(today)) / 864e5), dates, done: st.done[String(it.id)] || null,
      for: dates.map(d => { const m = mealOn(d); return m ? { date: d, day: m.day, name: m.name } : null; }).filter(Boolean) });
  }
  // a dinner after the use-by: find an earlier night (today to the use-by) whose own fresh things last long enough to swap with
  const fresh = items.filter(x => !x.done);
  for (const x of fresh) {
    if (x.days_left < 0) { x.problem = "past"; continue; }
    const late = x.for.filter(f => f.date > x.use_by);
    if (!late.length) continue;
    x.problem = "late"; x.late = late;
    const L = late[0];
    const lastsUntil = d => Math.min(...fresh.filter(y => y.for.some(f => f.date === d)).map(y => Date.parse(y.use_by)), Infinity);
    const options = meals.filter(m => m.date >= today && m.date <= x.use_by && m.date !== L.date && !m.leftovers_of && !m.double_for && !x.dates.includes(m.date) && lastsUntil(m.date) >= Date.parse(L.date))
      .sort((a, b) => (a.date < b.date ? 1 : -1));
    const lm = mealOn(L.date);
    if (options.length && lm && !lm.leftovers_of && !lm.double_for) x.swap = { from: L.date, from_day: L.day, from_name: L.name, to: options[0].date, to_day: options[0].day, to_name: options[0].name };
  }
  items.sort((a, b) => (a.use_by < b.use_by ? -1 : a.use_by > b.use_by ? 1 : a.short < b.short ? -1 : 1));
  return { week: r.week_start, delivered: true, today, items,
    problems: items.filter(x => !x.done && x.problem).length, soon: items.filter(x => !x.done && !x.problem && x.days_left <= 1).length };
}
export function useByUpdate(body) {
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r) return [404, { error: "no week planned yet" }];
  let st = state(); if (st.week !== r.week_start) st = { week: r.week_start, done: {}, warned: null };
  const id = String(body.id || "");
  if (!(r.items || []).some(i => String(i.id) === id)) return [400, { error: "not on this week's shop" }];
  if (body.action === "clear") delete st.done[id];
  else if (["frozen", "used"].includes(body.action)) st.done[id] = body.action;
  else return [400, { error: "action must be frozen, used or clear" }];
  writeJSON(FILE, st);
  return [200, useByView()];
}
// the night-before message: things that run out tomorrow (or today), once a day
export function useByNudge(now = new Date()) {
  const v = useByView(now);
  if (!v.delivered) return null;
  let st = state(); if (st.week !== v.week) st = { week: v.week, done: {}, warned: null };
  if (st.warned === v.today) return null;
  const tomorrow = addDays(v.today, 1);
  const due = v.items.filter(x => !x.done && x.use_by <= tomorrow && x.days_left >= 0);
  const late = v.items.filter(x => !x.done && x.problem === "late" && !due.includes(x));
  if (!due.length && !late.length) return null;
  const bits = due.map(x => {
    const later = x.for.find(f => f.date > tomorrow);
    return `${x.short} (use by ${x.use_by === v.today ? "today" : "tomorrow"}${later ? `, but it's for ${later.day}: ${x.swap ? `swap ${x.swap.from_day} with ${x.swap.to_day}` : "cook it tomorrow or freeze it tonight"}` : ""})`;
  }).concat(late.slice(0, 2).map(x => `${x.short} for ${x.late[0].day} (use by ${DAY_NAMES[dayForDate(v.week, x.use_by)] || x.use_by}${x.swap ? `: swap with ${x.swap.to_day}` : ": freeze it in time"})`));
  writeJSON(FILE, { ...st, warned: v.today });
  return { title: due.length ? "Use it up" : "Use-by check", body: bits.join("; ").slice(0, 300), count: due.length + late.length };
}
