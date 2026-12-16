// Local ownership journal. Never infer ownership from search results.
import { DATA, readJSON, writeJSON, shop, basketeer, lineCost, applyMixedOffers, r2, shortName } from "./lib.mjs";
import { basketProof } from "./mealcheck.mjs";

export function quantities(b) {
  if (!Array.isArray(b?.items)) throw Error("Cannot verify basket contents");
  if (b.isInAmend) throw Error("Finish amending the existing order before using the bot.");
  const result = new Map();
  for (const item of b.items) {
    const key = String(item.sku ?? item.tpnc ?? item.product?.sku ?? item.product?.tpnc ?? item.productId ?? item.id ?? "");
    const q = Number(item.quantity);
    if (!key.trim() || result.has(key) || !Number.isSafeInteger(q) || q <= 0)
      throw Error("Unknown product or quantity in basket. Review it before retrying.");
    result.set(key, q);
  }
  return result;
}

export function session({ store = shop().id, path = DATA + "basket-owned.json",
  load = () => readJSON(path), save = state => writeJSON(path, state),
  run = (...args) => {
    if (shop().id !== store) throw Error("Shop changed during fill");
    return basketeer("basket", ...args);
  } } = {}) {
  const first = run("get"), current = quantities(first), old = load();
  const conflict = () => { throw Error("Basket changed or contains unverified items. Review it in the shop before retrying. No further changes made."); };
  let id = first.id ?? null;
  const same = (a, b) => a.size === b.size && [...a].every(([s,q]) => b.get(s) === q);
  if (current.size) {
    if (old?.shop !== store || !old.quantities) conflict();
    const creating = old.id === null && old.pending?.qty > 0 && !Object.keys(old.quantities).length;
    if (old.id !== id && !creating) conflict();
    const expected = new Map(Object.entries(old.quantities));
    if (!same(expected, current)) {
      if (!old.pending) conflict();
      const {sku, qty} = old.pending;
      if (qty) expected.set(sku, qty); else expected.delete(sku);
      if (!same(expected, current)) conflict();
    }
  }
  function record(pending) {
    save({ shop: store, id, skus: [...current.keys()], quantities: Object.fromEntries(current),
      pending, at: new Date().toISOString() });
  }
  record();
  function read(created = false) {
    const b = run("get");
    if (created && id === null) id = b.id ?? null;
    if ((b.id ?? null) !== id || !same(quantities(b), current)) conflict();
    return b;
  }
  function set(sku, qty) {
    if (!sku || !Number.isSafeInteger(qty) || qty < 0) throw Error("Invalid basket request");
    if ((current.get(sku) || 0) === qty) return;
    read();
    record({sku, qty});
    try {
      if (qty) run("set", sku, String(qty)); else run("remove", sku);
    } catch (e) {
      // Only try another product if the rejected write made no change.
      if (!qty || !/Unavailable/i.test(String(e.stderr || e.message))) throw e;
      read();
      record();
      return false;
    }
    const created = current.size === 0 && qty > 0;
    if (qty) current.set(sku, qty); else current.delete(sku);
    // Leave the pending record intact if the shop did not confirm the write.
    read(created);
    record();
    return true;
  }
  return { first, current, set, read };
}

export function priceLines(lines) {
  for (const l of lines) {
    delete l.mixed_offer;
    const k = lineCost(l.qty, l.price, l.cc);
    l.line_total = k.total;
    l.shelf_total = k.shelfTotal;
  }
  applyMixedOffers(lines);
  return r2(lines.reduce((n,l) => n + (l.essential ? 0 : l.line_total), 0));
}

export function fill(lines, limit, basket) {
  if (!lines.length && basket.current.size) throw Error("No products found. Use Skip to clear the basket deliberately.");
  const active = () => lines.filter(l => l.fill_status !== "not_added");
  const allowed = () => priceLines(active().map(l => ({...l}))) <= limit;
  if (!Number.isFinite(limit) || !allowed()) throw Error("Basket exceeds the agreed safety limit");
  const blocked = new Set();
  let after = basket.first;
  // A rejected product is never tried again in this run. Rebuild the
  // aggregate target so shared products are always set in whole quantities.
  for (;;) {
    for (const x of basketProof(basket.current, after)) if (x.unavailable) blocked.add(x.sku);
    for (const l of active()) {
      if (!blocked.has(String(l.sku))) continue;
      const original = {...l};
      let found = false;
      for (const o of l.cands || []) {
        if (!o.sku || blocked.has(String(o.sku)) || !(o.price > 0)) continue;
        Object.assign(l, {sku:o.sku, title:o.title, price:o.price, cc:o.cc, clubcard:o.cc?.text || null,
          image:o.image || null, link:o.link || null, short:shortName(o.title),
          wanted:original.wanted || original.title, fill_status:"substituted"});
        if (allowed()) { found = true; break; }
      }
      if (!found) {
        for (const k of Object.keys(l)) if (!(k in original)) delete l[k];
        Object.assign(l, original, {fill_status:"not_added", not_added_why:"Unavailable and no suitable replacement within budget"});
      }
    }
    if (!allowed()) throw Error("Lost offer puts the shop over the safety limit. Review before retrying.");
    const want = new Map();
    for (const l of active()) {
      if (!l.sku || !Number.isSafeInteger(l.qty) || l.qty < 1) throw Error("Invalid planned product or quantity");
      const s = String(l.sku);
      want.set(s, (want.get(s) || 0) + l.qty);
    }
    let retry = false;
    if (!want.size && basket.current.size) throw Error("No available products. Review the basket before retrying.");
    for (const [s,q] of want) {
      if (basket.set(s,q) === false) { blocked.add(s); retry = true; break; }
    }
    if (retry) { after = basket.read(); continue; }
    for (const s of basket.current.keys()) if (!want.has(s)) basket.set(s,0);
    after = basket.read();
    const issues = basketProof(want, after);
    if (issues.some(x => x.unavailable)) continue;
    if (issues.length) throw Error("Basket does not match the plan. Review before retrying.");
    for (const l of active()) l.fill_status ||= "ok";
    return { after, checked: want.size };
  }
}

// Rebuild the receipt from confirmed products, including cross-product deals.
export function refreshTotals(p) {
  const kept = a => a.filter(l => l.fill_status !== "not_added");
  const groups = [p.dinnerLines,p.staples,p.extraLines,p.dayMealLines,p.essentialLines].map(kept);
  const lines = groups.flat();
  const budgeted = priceLines(lines);
  const [dinners,staples,extras,daymeals,essentials] = groups.map(group =>
    r2(group.reduce((n,l) => n + l.line_total, 0)));
  const food = r2(dinners + staples), total = r2(budgeted + essentials);
  const shelf = r2(lines.reduce((n,l) => n + l.shelf_total, 0));
  Object.assign(p.totals,{dinners,staples,food,extras,daymeals,essentials,budgeted,total,shelf,savings:r2(shelf-total)});
  p.overBy = r2(food - p.budget.food);
  for (const costs of [p.mealCosts,p.kidsTeaCosts,p.daymeal_costs]) {
    if (costs) for (const key of Object.keys(costs)) costs[key] = 0;
  }
  for (const l of groups[0]) {
    const n = Object.values(l.byDay || {}).reduce((a,b) => a+b,0) || 1;
    for (const [shares,costs] of [[l.byDay,p.mealCosts],[l.kidsByDay,p.kidsTeaCosts]]) {
      if (costs) for (const [day,q] of Object.entries(shares || {}))
        costs[day] = r2((costs[day] || 0) + l.line_total*q/n);
    }
  }
  for (const l of groups[3]) {
    const keys = l.dm_for || [];
    for (const k of keys) p.daymeal_costs[k] = r2((p.daymeal_costs[k] || 0) + l.line_total/keys.length);
  }
}
