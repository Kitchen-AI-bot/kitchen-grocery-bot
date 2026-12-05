// pricewatch.mjs - watches the prices of the things you usually buy.
// Usage: node pricewatch.mjs     (server.mjs runs it after each weekly shop; also used as a module)
// Reads data/basket-preview.json (this week's prices), data/favs-latest.json (your shop favourites)
// and data/bought.json (what was bought each week). Keeps data/prices.json (price history per product)
// and writes data/pricewatch-latest.json: price rises and drops, new Clubcard or Nectar prices, favourites on offer.
import { fileURLToPath } from "node:url";
import { readJSON, writeJSON, DATA, r2, shortName, effectiveUnit } from "./lib.mjs";

const RISE_GBP = 0.25, RISE_PCT = 0.10;            // a change worth mentioning: at least 25p and 10%

export function runPriceWatch() {
  const pv = readJSON(DATA + "basket-preview.json");
  const week = pv && pv.week_start;
  if (!week) return { ok: false, reason: "no shop yet" };
  const favs = (readJSON(DATA + "favs-latest.json", { items: [] }) || {}).items || [];
  const bought = ((readJSON(DATA + "bought.json", { weeks: [] }) || {}).weeks || []).filter(w => w.week_start <= week).slice(-8);
  const store = readJSON(DATA + "prices.json", { items: {} }) || { items: {} };
  store.items = store.items || {};

  // this week's prices: everything in the shop, plus favourites that weren't bought
  const lines = [...(pv.dinnerLines || []), ...(pv.dayMealLines || []), ...(pv.extraLines || []), ...(pv.staples || []), ...(pv.essentialLines || [])].filter(l => l.sku && Number(l.price) > 0);
  const now = new Map();
  for (const l of lines) now.set(String(l.sku), { title: l.title, price: Number(l.price), cc: l.cc || null, basket: true, staple: !!l.staple });
  const favSkus = new Set(favs.map(f => String(f.sku)));
  for (const f of favs) if (!now.has(String(f.sku)) && Number(f.price) > 0 && f.available !== false) now.set(String(f.sku), { title: f.title, price: Number(f.price), cc: f.cc || null, basket: false });

  // how often each product has been bought lately: "usual" = 2 or more of the last 8 shops, staples, or a favourite
  const times = new Map();
  for (const w of bought) for (const sku of new Set((w.items || []).map(i => String(i.sku)))) times.set(sku, (times.get(sku) || 0) + 1);

  const rises = [], drops = [], newOffers = [];
  for (const [sku, x] of now) {
    const it = store.items[sku] || (store.items[sku] = { title: x.title, history: [] });
    it.title = x.title;
    const unit = r2(effectiveUnit(x.price, x.cc));
    const entry = { week, price: r2(x.price), unit, cc: x.cc && unit < x.price - 0.004 ? x.cc.text : null };
    const prev = it.history.filter(h => h.week < week).at(-1);
    it.history = [...it.history.filter(h => h.week !== week), entry].sort((a, b) => (a.week < b.week ? -1 : 1)).slice(-26);
    const usual = (times.get(sku) || 0) >= 2 || x.staple || favSkus.has(sku);
    if (!usual || !prev) continue;
    const base = { sku, title: x.title, short: shortName(x.title), in_basket: x.basket };
    const d = r2(entry.price - prev.price);
    if (d >= RISE_GBP && d >= prev.price * RISE_PCT) rises.push({ ...base, was: prev.price, now: entry.price, diff: d });
    if (d <= -RISE_GBP && -d >= prev.price * RISE_PCT) drops.push({ ...base, was: prev.price, now: entry.price, diff: d });
    if (entry.cc && !prev.cc) newOffers.push({ ...base, was: entry.price, now: entry.unit, offer: entry.cc });
  }
  // favourites on a Clubcard price this week that aren't in the basket
  const favOffers = [...now.entries()].filter(([sku, x]) => !x.basket && favSkus.has(sku)).map(([sku, x]) => {
    const unit = r2(effectiveUnit(x.price, x.cc));
    return { sku, title: x.title, short: shortName(x.title), was: r2(x.price), now: unit, saving: r2(x.price - unit), offer: x.cc ? x.cc.text : null };
  }).filter(o => o.offer && o.saving >= 0.2).sort((a, b) => b.saving - a.saving).slice(0, 8);

  // the usual shop: price now and four weeks ago
  const usual = [...times.entries()].filter(([sku, n]) => n >= 2 && store.items[sku]).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([sku, n]) => {
    const h = store.items[sku].history, last = h.at(-1), old = h.filter(e => e.week <= addWeeks(week, -4)).at(-1) || h[0];
    return { sku, title: store.items[sku].title, short: shortName(store.items[sku].title), times: n, now: last.price, unit: last.unit, offer: last.cc, was: old && old.week !== last.week ? old.price : null, since: old && old.week !== last.week ? old.week : null };
  });

  for (const k of Object.keys(store.items)) if (!(store.items[k].history || []).some(h => h.week >= addWeeks(week, -26))) delete store.items[k];
  writeJSON(DATA + "prices.json", store);
  const out = { week, at: new Date().toISOString(), rises: rises.sort((a, b) => b.diff - a.diff), drops: drops.sort((a, b) => a.diff - b.diff), new_offers: newOffers, fav_offers: favOffers, usual, learning: !bought.some(w => w.week_start < week) };
  writeJSON(DATA + "pricewatch-latest.json", out);
  return { ok: true, ...out };
}

// one product's price against its own history: "usual" is the middle price of the weeks before this one
// (3 or more weeks), otherwise the last time it was seen. cheaper_pct / dearer_pct when it's 15% or more out.
export function priceStats(entry, weekStart, nowUnit) {
  if (!entry || !Array.isArray(entry.history)) return null;
  const past = entry.history.filter(h => h.week && (!weekStart || h.week < weekStart) && Number(h.unit) > 0);
  if (!past.length) return null;
  const units = past.map(h => Number(h.unit)).sort((a, b) => a - b), n = units.length;
  const usual = n >= 3 ? (n % 2 ? units[(n - 1) / 2] : (units[n / 2 - 1] + units[n / 2]) / 2) : Number(past.at(-1).unit);
  const out = { weeks: n, basis: n >= 3 ? "usual" : "last time", usual: r2(usual), low: r2(units[0]), high: r2(units[n - 1]) };
  const now = Number(nowUnit);
  if (now > 0 && usual > 0) {
    const pct = Math.round(((usual - now) / usual) * 100);
    if (pct >= 15) out.cheaper_pct = pct; else if (pct <= -15) out.dearer_pct = -pct;
  }
  return out;
}
export function priceHistory(sku) {
  const store = readJSON(DATA + "prices.json", { items: {} }) || { items: {} };
  const it = (store.items || {})[String(sku)];
  if (!it) return null;
  const h = it.history || [], last = h.at(-1);
  return { sku: String(sku), title: it.title, short: shortName(it.title), history: h, stats: last ? priceStats(it, last.week, last.unit) : null,
    low: h.length ? Math.min(...h.map(x => x.unit)) : null, high: h.length ? Math.max(...h.map(x => x.unit)) : null };
}

function addWeeks(iso, n) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n * 7); return d.toISOString().slice(0, 10); }

// one month's spending from data/spend.json (weeks are counted in the month their shop starts)
export function monthSummary(ym) {
  const weeks = Object.entries((readJSON(DATA + "spend.json", { weeks: {} }) || {}).weeks || {}).filter(([wk]) => wk.slice(0, 7) === ym).map(([, w]) => w);
  if (!weeks.length) return null;
  const sum = k => r2(weeks.reduce((t, w) => t + (Number(w[k]) || 0), 0));
  const total = sum("total");
  return { month: ym, shops: weeks.length, total, average: r2(total / weeks.length), clubcard: sum("savings"), waste: sum("waste_saved"), essentials: sum("essentials") };
}
export function monthName(ym) { return new Date(ym + "-15T12:00:00Z").toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }); }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = runPriceWatch();
  console.log(JSON.stringify(r.ok ? { ok: true, rises: r.rises.length, drops: r.drops.length, new_offers: r.new_offers.length, fav_offers: r.fav_offers.length } : r));
}
