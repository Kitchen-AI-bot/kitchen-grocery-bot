// kidstea.mjs - kids' tea (Settings → Household → Kids' tea): on the chosen nights (Friday to Sunday by default) the
// children have their own easy tea (chicken nuggets, fish fingers...) and the planned dinner is for the adults only.
// The bot picks a different kids' tea each night from the favourites, changes them every week, and buys them as part
// of that night's dinner shopping (inside the food budget). No AI is involved, and nothing about the children goes anywhere.
import { DAYS, DAY_NAMES, settings, cfg, readJSON, DATA, allergyList, allergyHits, dietCheckers, headcount } from "./lib.mjs";

// [name, [[search words, children one pack feeds, rough £], ...]] - none of these are pork
export const KIDS_TEAS = [
  ["Chicken nuggets, smiley faces and beans", [["chicken nuggets 600g", 5, 2.5], ["potato smiles 900g", 6, 1.9], ["baked beans 4 pack", 8, 1.6]]],
  ["Fish fingers, chips and peas", [["fish fingers 10 pack", 3, 2.3], ["oven chips 1.5kg", 8, 2.2], ["garden peas 1kg", 10, 1.2]]],
  ["Chicken dippers, potato waffles and sweetcorn", [["chicken dippers 500g", 4, 2.5], ["potato waffles 12 pack", 6, 1.8], ["sweetcorn 3 pack", 9, 1.2]]],
  ["Cheese and tomato pizza with garlic bread", [["cheese and tomato pizza", 2, 1.5], ["garlic bread baguette", 4, 0.9], ["cucumber", 6, 0.6]]],
  ["Chicken burgers and chips", [["breaded chicken burgers 4 pack", 4, 2.5], ["burger buns 6 pack", 6, 1.0], ["oven chips 1.5kg", 8, 2.2]]],
  ["Turkey dinosaurs, smiley faces and beans", [["turkey dinosaurs", 3, 2.3], ["potato smiles 900g", 6, 1.9], ["baked beans 4 pack", 8, 1.6]]],
  ["Chicken sausages, mash and beans", [["chicken sausages 6 pack", 3, 2.4], ["mashed potato 400g", 3, 1.3], ["baked beans 4 pack", 8, 1.6]]],
  ["Cheesy tomato pasta", [["fusilli pasta 500g", 6, 0.8], ["tomato pasta sauce 500g", 5, 1.1], ["grated mild cheddar 250g", 6, 2.3]]],
  ["Chicken goujons, wedges and peas", [["breaded chicken goujons", 3, 2.6], ["potato wedges 750g", 4, 1.7], ["garden peas 1kg", 10, 1.2]]],
];
// kids' lunch (Settings → Household → Kids' lunch): an easy lunch for the children on the chosen days (Saturday and
// Sunday by default), paid from the lunch budget. Same shape: [name, [[search words, children one pack feeds, rough £], ...]]
export const KIDS_LUNCHES = [
  ["Beans on toast", [["baked beans 4 pack", 8, 1.6], ["thick white bread 800g", 8, 1.0]]],
  ["Cheese toasties", [["thick white bread 800g", 8, 1.0], ["mild cheddar 400g", 8, 2.6]]],
  ["Spaghetti hoops on toast", [["spaghetti hoops 4 pack", 8, 1.8], ["thick white bread 800g", 8, 1.0]]],
  ["Tomato soup and crusty rolls", [["cream of tomato soup 4 pack", 6, 2.4], ["crusty white rolls 6 pack", 6, 1.0]]],
  ["Chicken sandwiches and cucumber sticks", [["cooked chicken slices", 3, 2.0], ["soft white rolls 6 pack", 6, 1.0], ["cucumber", 6, 0.6]]],
  ["Cheese and tomato pizza bagels", [["plain bagels 5 pack", 5, 1.1], ["tomato pizza sauce", 8, 1.0], ["grated mozzarella 250g", 6, 2.0]]],
  ["Fish finger sandwiches", [["fish fingers 10 pack", 3, 2.3], ["soft white rolls 6 pack", 6, 1.0]]],
  ["Jacket potato with beans and cheese", [["baking potatoes 4 pack", 4, 1.2], ["baked beans 4 pack", 8, 1.6], ["grated mild cheddar 250g", 6, 2.3]]],
  ["Cheese, crackers and grapes", [["cheese crackers", 6, 1.2], ["mild cheddar 400g", 8, 2.6], ["seedless grapes 500g", 5, 2.0]]],
];
export const KIDS_LUNCH_NAMES = KIDS_LUNCHES.map(([n]) => n);
const clean = (s, n) => String(s || "").replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
export const KIDS_TEA_NAMES = KIDS_TEAS.map(([n]) => n);

// the favourites in use: the built-in ones not switched off, plus the family's own, minus anything the house can't have
export function kidsTeaOptions(st = settings(), c = cfg(), kind = "tea") {
  const LIST = kind === "lunch" ? KIDS_LUNCHES : KIDS_TEAS;
  const off = new Set((st[`kids_${kind}_off`] || []).map(x => String(x).toLowerCase()));
  const own = (st[`kids_${kind}_own`] || []).map(o => [clean(o.name, 60), (o.items || []).map(t => [clean(t, 50), 4, 2]).filter(x => x[0].length > 1)]).filter(o => o[0] && o[1].length);
  const ALLERGY = allergyList(st), DIETX = dietCheckers(st);
  const words = (c.dislikes || []).map(d => String(d).toLowerCase().trim()).filter(d => d && !d.includes(" "));
  const dis = words.length ? new RegExp("\\b(" + words.join("|") + ")s?\\b", "i") : null;
  const bad = t => (dis && dis.test(t)) || allergyHits(t, ALLERGY).length || allergyHits(t, DIETX).length;
  return [...LIST.filter(([n]) => !off.has(n.toLowerCase())).map(([name, items]) => ({ name, items, own: false })), ...own.map(([name, items]) => ({ name, items, own: true }))]
    .filter(o => !bad(o.name) && !o.items.some(([t]) => bad(t)));
}

// which nights get a kids' tea this week: the chosen nights where someone cooks and there are both adults and children.
// A kids' night pick (Kids tab) wins on its night: everyone eats what the children chose.
export function kidsTeaDays({ cookDays, c, weekStart, st = settings() }) {
  if (st.kids_tea !== true) return [];
  const want = Array.isArray(st.kids_tea_days) ? st.kids_tea_days : ["Fri", "Sat", "Sun"];
  const kd = readJSON(DATA + "kids.json", {}) || {};
  const pick = weekStart && kd.picks && kd.picks[weekStart];
  return DAYS.filter(d => want.includes(d) && cookDays.includes(d) && !(pick && pick.day === d)).filter(d => { const h = headcount(c, d); return h.adults > 0 && h.kids + h.toddlers > 0; });
}

// which days get a kids' lunch: the chosen days with children eating at home
export function kidsLunchDays({ c, st = settings() }) {
  if (st.kids_lunch !== true) return [];
  const want = Array.isArray(st.kids_lunch_days) ? st.kids_lunch_days : ["Sat", "Sun"];
  return DAYS.filter(d => want.includes(d)).filter(d => { const h = headcount(c, d); return h.kids + h.toddlers > 0; });
}

// a different kids' tea each night, changed from last week where there are enough favourites
// kidsOn(day) -> { kids, toddlers }; avoid: last week's names. Returns { [day]: { name, kids, items: [{ search_term, quantity, est_cost_gbp }] } }
export function pickKidsTeas(days, kidsOn, avoid = [], opts = kidsTeaOptions(), rnd = Math.random) {
  if (!days.length || !opts.length) return {};
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const was = new Set(avoid.map(x => String(x).toLowerCase()));
  const order = [...shuffle(opts.filter(o => !was.has(o.name.toLowerCase()))), ...shuffle(opts.filter(o => was.has(o.name.toLowerCase())))];
  const out = {};
  days.forEach((d, i) => {
    const o = order[i % order.length], h = kidsOn(d), n = Math.max(1, (h.kids || 0) + Math.ceil((h.toddlers || 0) / 2));
    out[d] = { name: o.name, kids: (h.kids || 0) + (h.toddlers || 0), own: o.own || undefined,
      // n: portions this night (a toddler is half), per: portions one pack gives. The shop line adds up the week's
      // portions, so a bag of smiley faces or a 4-pack of beans covers more than one night when it can.
      items: o.items.map(([t, per, est]) => { const q = Math.max(1, Math.min(4, Math.ceil(n / (per || 4)))); return { search_term: t, quantity: q, est_cost_gbp: Math.round(est * q * 100) / 100, per: per || 4, n }; }) };
  });
  return out;
}
// the week's kids' teas, costed by whole packs across the nights (one bag of smiley faces can do two nights)
export function kidsTeaCost(kt) {
  const by = new Map();
  for (const x of Object.values(kt || {})) for (const i of x.items || []) {
    const k = String(i.search_term).toLowerCase().trim(), cur = by.get(k) || { n: 0, per: i.per || 4, unit: (Number(i.est_cost_gbp) || 0) / Math.max(1, i.quantity || 1) };
    cur.n += i.n || i.quantity || 1; by.set(k, cur);
  }
  return [...by.values()].reduce((s, x) => s + Math.ceil(x.n / x.per) * x.unit, 0);
}
// the children's share of a normal family dinner (a child eats about three quarters, a toddler half)
export const kidsShare = h => { const p = (h.adults || 0) + (h.kids || 0) * 0.75 + (h.toddlers || 0) * 0.5; return p ? ((h.kids || 0) * 0.75 + (h.toddlers || 0) * 0.5) / p : 0; };
export const kidsTeaText = (kt, d) => kt && kt[d] ? `${DAY_NAMES[d]}: ${kt[d].name}` : "";
