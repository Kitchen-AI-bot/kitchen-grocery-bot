// kids.mjs - kids' night and the "tried a new food" sticker charts (the Kids tab).
//  - Each week the children pick one dinner for next week from picture cards (taking turns when there are names);
//    it goes to the planner as a family request for kids' night (Settings → Household → Kids' night).
//  - One sticker chart per child. The names live in Settings and data/kids.json only: they're never sent to the AI.
import { readJSON, writeJSON, DATA, DAY_NAMES, DAYS, addDays, settings, cfg, wishlist, saveWishlist, ratingLists, allergyList, allergyHits, dietCheckers, mealPicKey } from "./lib.mjs";
const planNow = () => readJSON(DATA + "plan-latest.json");

const FILE = DATA + "kids.json";
const IDEAS = ["Fish Fingers, Chips and Peas", "Spaghetti Bolognese", "Homemade Pizza", "Chicken Nuggets and Wedges", "Macaroni Cheese", "Sausage and Mash",
  "Chicken Fajitas", "Cheesy Jacket Potatoes", "Mini Meatballs and Pasta", "Mild Chicken Curry and Rice", "Burgers and Chips", "Breakfast for Tea",
  "Chicken Noodle Stir Fry", "Cottage Pie", "Tacos", "Chicken Wraps"];
const clean = (s, n) => String(s || "").replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const data = () => ({ picks: {}, stickers: {}, ...(readJSON(FILE, {}) || {}) });
const weekFor = () => { const p = planNow(); return p && p.week_start ? addDays(p.week_start, 7) : null; };

function cards() {
  const st = settings(), c = cfg(), ALLERGY = allergyList(st), DIETX = dietCheckers(st);
  const { kidsLoved, kidsNo, disliked } = ratingLists();
  const words = (c.dislikes || []).map(d => String(d).toLowerCase().replace(/e?s$/, "")).filter(Boolean);
  const no = new Set([...kidsNo, ...disliked].map(x => x.toLowerCase()));
  const ok = n => !no.has(n.toLowerCase()) && !words.some(w => n.toLowerCase().includes(w)) && !allergyHits(n, ALLERGY).length && !allergyHits(n, DIETX).length;
  const pics = (readJSON(DATA + "meal-pics.json", { pics: {} }) || {}).pics || {};
  return [...new Set([...kidsLoved, ...IDEAS])].filter(ok).slice(0, 8).map(name => {
    const p = pics[mealPicKey(name)];
    return { name, loved: kidsLoved.includes(name), picture: p && p.file ? `/meal-pics/${p.file}?v=${Date.parse(p.at) || 0}` : null };
  });
}
export function kidsView() {
  const st = settings(), names = st.kids_names || [], wk = weekFor(), d = data();
  const n = wk ? Math.round(Date.parse(wk) / (7 * 864e5)) : 0;
  const pick = wk && d.picks[wk] ? d.picks[wk] : null;
  const since = addDays(new Date().toISOString().slice(0, 10), -6);
  return {
    names, week_for: wk, day: st.kids_day || "Fri", day_name: DAY_NAMES[st.kids_day || "Fri"], turn: names.length ? names[((n % names.length) + names.length) % names.length] : null,
    pick, cards: cards(),
    // this week's kids' teas (Settings → Household → Kids' tea)
    teas: st.kids_tea === true ? ((planNow() || {}).meals || []).filter(m => m.kids_tea && !m.away).map(m => ({ day: m.day, day_name: DAY_NAMES[m.day], name: m.kids_tea.name, date: (planNow() || {}).week_start ? addDays(planNow().week_start, DAYS.indexOf(m.day)) : null })) : [],
    kids_tea: st.kids_tea === true, kids_tea_days: st.kids_tea_days || ["Fri", "Sat", "Sun"],
    lunches: st.kids_lunch === true ? Object.entries((planNow() || {}).kids_lunch || {}).sort((a, b) => DAYS.indexOf(a[0]) - DAYS.indexOf(b[0])).map(([d, x]) => ({ day: d, day_name: DAY_NAMES[d], name: x.name })) : [],
    charts: names.map(k => { const list = (d.stickers[k] || []); return { name: k, total: list.length, week: list.filter(x => x.at.slice(0, 10) >= since).length, recent: list.slice(-24).reverse() }; }),
  };
}
export function kidsUpdate(body) {
  const st = settings(), names = st.kids_names || [], d = data();
  if (body.action === "pick") {
    const wk = weekFor();
    if (!wk) return [409, { error: "plan a week first" }];
    const meal = cards().find(x => x.name === body.meal);
    if (!meal) return [400, { error: "pick one of the cards" }];
    const by = names.includes(body.by) ? body.by : null;
    const day = st.kids_day || "Fri";
    const w = wishlist();
    const others = (w.requests || []).filter(r => !r.kids);
    if (others.length >= 12) return [400, { error: "next week already has plenty of requests" }];
    w.requests = [...others, { id: "k" + Date.now().toString(36), text: clean(`${meal.name} on ${DAY_NAMES[day]}`, 60), note: `kids' night${by ? `, ${by}'s pick` : ""}: something the children chose`, kids: true, at: new Date().toISOString() }];
    saveWishlist(w);
    d.picks[wk] = { name: meal.name, by, day, at: new Date().toISOString() };
    for (const k of Object.keys(d.picks)) if (k < addDays(wk, -56)) delete d.picks[k];
    writeJSON(FILE, d);
    return [200, kidsView()];
  }
  if (body.action === "sticker" || body.action === "unsticker") {
    if (!names.includes(body.child)) return [400, { error: "add the children's names in Settings → Household first" }];
    const list = d.stickers[body.child] || [];
    if (body.action === "sticker") {
      const food = clean(body.food, 40);
      if (food.length < 2) return [400, { error: "what did they try?" }];
      list.push({ at: new Date().toISOString(), food });
      d.stickers[body.child] = list.slice(-500);
    } else d.stickers[body.child] = list.filter(x => x.at !== body.at);
    writeJSON(FILE, d);
    return [200, kidsView()];
  }
  return [400, { error: "action must be pick, sticker or unsticker" }];
}
export const kidsDays = DAYS;
