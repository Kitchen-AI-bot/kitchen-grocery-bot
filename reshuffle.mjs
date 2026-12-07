// reshuffle.mjs - this week's delivery moved to a later day, so the dinners before it have no shopping yet.
// relayout() moves the dinners on to the nights after the delivery, in the order they were planned:
//   - takeaway / eating-out / Christmas nights stay where they are
//   - quick nights (Settings, and the new delivery night) get a quick dinner if there is one
//   - a leftovers night stays a night or two after its double batch
//   - nights before the delivery become "Cupboard tea" (no shopping: What can I make?)
//   - a kids' tea stays on its night (Fri-Sun), unless that night is now before the delivery: then it goes to the next free night
//   - when there are more dinners than nights left, the ones that keep best become spare dinners ("Spare1"…):
//     the shopping still comes, so they can be cooked on another night or frozen
// Run again whenever the slot moves (later, earlier or back to usual): it works from each dinner's planned day (pref_day),
// so moving the delivery back puts everything back where it was.
// Pure functions: server.mjs reads and writes the files.
import { DAYS, dateForDay } from "./lib.mjs";
import { shelfLife } from "./useby.mjs";

const FIXED = m => !!m && (!!m.christmas || (!!m.away && m.away !== "cupboard"));
const isSpare = k => /^Spare\d+$/.test(String(k || ""));
export const CUPBOARD_NAME = "Cupboard tea";

export function relayout({ plan, preview, today, newDate, usualDate, quickDays = [], quickMax = 30, minutesOf = m => m.cook_minutes || 40 }) {
  const ws = plan.week_start, dateOf = d => dateForDay(ws, d);
  const from = [today, usualDate].filter(Boolean).sort().at(-1);   // eaten dinners, and nights before the usual delivery, stay as they are
  const meals = (plan.meals || []).map(m => ({ ...m }));
  const byDay = Object.fromEntries(meals.map(m => [m.day, m]));
  const winDays = DAYS.filter(d => dateOf(d) >= from);
  const open = winDays.filter(d => !FIXED(byDay[d]));
  const slots = open.filter(d => dateOf(d) >= newDate);
  const pool = [
    ...open.map(d => byDay[d]).filter(m => m && m.away !== "cupboard").map(m => ({ m, key: m.day, pref: m.pref_day || m.day })),
    ...(plan.spare || []).map(m => ({ m: { ...m }, key: m.day, pref: m.pref_day || m.spare_from || "Sun" })),
  ].sort((a, b) => DAYS.indexOf(a.pref) - DAYS.indexOf(b.pref) || String(a.key).localeCompare(String(b.key)));

  // which dinners become spare: leftovers nights first (the double batch's extra portions go in the freezer), then whatever keeps longest
  const keep = it => {
    if (it.m.leftovers_of) return 1e6;
    const lives = (preview.dinnerLines || []).filter(l => (l.days || []).includes(it.key)).map(l => { const s = shelfLife(l.title); return s ? s.days : 30; });
    return lives.length ? Math.min(...lives) : 30;
  };
  const nSpare = Math.max(0, pool.length - slots.length);
  const spareSet = new Set(pool.slice().sort((a, b) => keep(b) - keep(a) || DAYS.indexOf(b.pref) - DAYS.indexOf(a.pref)).slice(0, nSpare));
  let placedList = pool.filter(x => !spareSet.has(x)), spareList = pool.filter(x => spareSet.has(x));

  const quick = new Set(quickDays), at = {}, placedDay = new Map();
  const srcOf = it => (it.m.leftovers_of ? pool.find(x => x !== it && x.key === it.m.leftovers_of) : null);
  const fits = (it, d) => {
    if (!it.m.leftovers_of) return true;
    const src = srcOf(it);
    const sd = src ? placedDay.get(src) : DAYS.includes(it.m.leftovers_of) && !open.includes(it.m.leftovers_of) ? it.m.leftovers_of : null;   // cooked before the shuffle window
    if (!sd) return false;
    const gap = DAYS.indexOf(d) - DAYS.indexOf(sd);
    return gap >= 1 && gap <= 2;
  };
  const pick = (list, d) => {
    const ok = list.filter(it => fits(it, d));
    if (!ok.length) return null;
    if (quick.has(d)) { const q = ok.find(it => (it.m.leftovers_of ? 15 : minutesOf(it.m) || 99) <= quickMax); if (q) return q; }
    return ok[0];
  };
  for (const d of slots) {
    let it = pick(placedList, d);
    if (it) placedList = placedList.filter(x => x !== it);
    else if ((it = pick(spareList.filter(x => !x.m.leftovers_of), d))) spareList = spareList.filter(x => x !== it);
    if (it) { at[d] = it; placedDay.set(it, d); }
  }
  spareList = [...spareList, ...placedList].sort((a, b) => DAYS.indexOf(a.pref) - DAYS.indexOf(b.pref));

  const map = {};
  const out = meals.filter(m => !open.includes(m.day));
  const cupboard = [];
  for (const d of open) {
    const it = at[d];
    if (it) { const { kids_tea, ...m } = it.m; out.push({ ...m, day: d, pref_day: it.pref, _from: it.key }); map[it.key] = d; }
    else { out.push({ day: d, name: CUPBOARD_NAME, away: "cupboard", steps: [], cook_minutes: null, ingredients: [] }); if (dateOf(d) < newDate) cupboard.push(d); }
  }
  const spare = spareList.map((it, i) => { const k = `Spare${i + 1}`; map[it.key] = k; const { spare_from, kids_tea, ...m } = it.m; return { ...m, day: k, spare_from: it.pref, pref_day: it.pref, _from: it.key }; });
  // kids' teas stay on their nights (kmap: old key -> new key for the kids' tea shopping)
  const kmap = {}, kt = [...open.map(d => byDay[d]).filter(m => m && m.kids_tea).map(m => [m.day, m.kids_tea]), ...(plan.spare || []).filter(m => m.kids_tea).map(m => [m.day, m.kids_tea])];
  const cooked = d => out.find(m => m.day === d && !m.away);
  const homeless = [];
  for (const [k, t] of kt) { const m = DAYS.includes(k) && cooked(k); if (m && !m.kids_tea) { m.kids_tea = t; kmap[k] = k; } else homeless.push([k, t]); }
  for (const [k, t] of homeless) {
    const m = slots.map(cooked).find(x => x && !x.kids_tea) || spare.find(x => !x.kids_tea);
    if (m) { m.kids_tea = t; kmap[k] = m.day; }
  }

  // keep the double batch links pointing at the right nights
  const lunchDropped = [];
  const all = [...out, ...spare];
  for (const m of all) {
    if (m.leftovers_of && map[m.leftovers_of] !== undefined) m.leftovers_of = map[m.leftovers_of];
    if (m.double_for && map[m.double_for] !== undefined) m.double_for = map[m.double_for];
    if (m.double_for && (isSpare(m.double_for) || isSpare(m.day))) { delete m.double_for; m.double_spare = true; }   // cook the double batch anyway and freeze the extra
    if (m.double_lunch && m._from !== undefined && m._from !== m.day) {
      lunchDropped.push(m.double_lunch); delete m.double_lunch; m.double_spare = true;                   // it moved: tomorrow's leftovers lunch can't come from it
    }
    delete m._from;
  }
  out.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));
  const moves = pool.map(it => ({ name: it.m.name, from: it.key, to: map[it.key] })).filter(x => x.to !== undefined && x.to !== x.from);
  const kidsMoves = kt.map(([k, t]) => ({ name: t.name, from: k, to: kmap[k] })).filter(x => x.to !== undefined && x.to !== x.from);
  for (const k of Object.keys(map)) if (map[k] === k) delete map[k];
  for (const k of Object.keys(kmap)) if (kmap[k] === k) delete kmap[k];
  return { meals: out, spare, map, kmap, moves, kidsMoves, cupboard, lunchDropped, changed: moves.length > 0 || kidsMoves.length > 0 || cupboard.length !== meals.filter(m => m.away === "cupboard").length };
}

// the basket preview, recipes and day meals follow their dinners (old key -> new key, all at once)
const remapKeys = (o, f) => (o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [f(k), v])) : o);
const ORDER = k => (DAYS.includes(k) ? DAYS.indexOf(k) : 7 + Number(String(k).replace(/\D/g, "") || 0));
export function remapPreview(pv, map, kmap = map) {
  const f = d => (map[d] !== undefined ? map[d] : d), fk = d => (kmap[d] !== undefined ? kmap[d] : d);
  const add = (o, k, q) => { o[k] = Math.round(((o[k] || 0) + q) * 1000) / 1000; };
  for (const l of pv.dinnerLines || []) {
    const by = {}, kids = {};
    const src = l.byDay && Object.keys(l.byDay).length ? l.byDay : Object.fromEntries((l.days || []).map(d => [d, l.qty]));
    for (const [d, q] of Object.entries(src)) { const k = (l.kidsByDay || {})[d] || 0; if (q - k > 0) add(by, f(d), q - k); }   // the adults' dinner follows the dinner
    for (const [d, q] of Object.entries(l.kidsByDay || {})) { add(by, fk(d), q); add(kids, fk(d), q); }                       // the kids' tea follows its night
    l.byDay = by;
    if (l.kidsByDay) l.kidsByDay = kids;
    l.days = Object.keys(by).sort((a, b) => ORDER(a) - ORDER(b));
    l.for = l.days.map(d => (isSpare(d) ? "spare" : d)).join(", ");
  }
  for (const u of pv.cupboardUsed || []) u.day = u.kids ? fk(u.day) : f(u.day);
  if (pv.mealCosts) {
    const mc = {}, kc = pv.kidsTeaCosts || {};
    for (const [d, v] of Object.entries(pv.mealCosts)) add(mc, f(d), Math.max(0, v - (kc[d] || 0)));
    for (const [d, v] of Object.entries(kc)) add(mc, fk(d), v);
    for (const d of DAYS) if (mc[d] == null) mc[d] = 0;
    pv.mealCosts = Object.fromEntries(Object.entries(mc).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  }
  if (pv.kidsTeaCosts) pv.kidsTeaCosts = remapKeys(pv.kidsTeaCosts, fk);
  for (const x of pv.missing || []) if (Array.isArray(x.days)) x.days = [...new Set(x.days.map(f))];
  if (pv.order_check && Array.isArray(pv.order_check.problems)) for (const p of pv.order_check.problems) if (p.day) p.day = f(p.day);
  return pv;
}
// recipes.json: { recipes: { "2026-12-08": {...} }, spare: { Spare1: {...} } }
export function remapRecipes(rec, map, weekStart) {
  const dateOf = d => dateForDay(weekStart, d);
  const take = {};
  for (const [a, b] of Object.entries(map)) {
    const src = isSpare(a) ? (rec.spare || {})[a] : rec.recipes[dateOf(a)];
    take[a] = src ? { ...src } : null;
  }
  for (const a of Object.keys(map)) { if (isSpare(a)) delete (rec.spare || {})[a]; else delete rec.recipes[dateOf(a)]; }
  for (const [a, b] of Object.entries(map)) {
    const r = take[a]; if (!r) continue;
    if (isSpare(b)) { rec.spare = rec.spare || {}; rec.spare[b] = { ...r, day: b }; } else rec.recipes[dateOf(b)] = { ...r, day: b };
  }
  return rec;
}
