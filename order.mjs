// order.mjs - checks the shop (Tesco or Sainsbury's) for this week's order (order number, total, substitutions, missing items).
// Usage: node order.mjs      writes data/order-latest.json (and data/orders-raw.json for troubleshooting)
// Uses `basketeer orders list` (upcoming orders). Read-only: never changes or cancels anything.
import { cfg, readJSON, writeJSON, DATA, basketeer, dateForDay, londonISO } from "./lib.mjs";

const c = cfg();
const receipt = readJSON(DATA + "receipt-latest.json");
const plan = readJSON(DATA + "plan-latest.json");
const weekStart = (receipt && receipt.week_start) || (plan && plan.week_start);
if (!weekStart) { console.log(JSON.stringify({ ok: false, reason: "no plan yet" })); process.exit(0); }
const del = c.delivery || { weekday: "Mon", start: "18:00", end: "19:00" };
const delDate = dateForDay(weekStart, del.weekday || "Mon");
const slotEnd = Date.parse(londonISO(delDate, del.end));
const prevOrder = readJSON(DATA + "order-latest.json");

let raw;
try { raw = basketeer("orders", "list"); }
catch (e) { console.log(JSON.stringify({ ok: false, reason: "orders list failed", detail: String(e.stderr || e.message).split("\n")[0] })); process.exit(2); }
writeJSON(DATA + "orders-raw.json", { at: new Date().toISOString(), raw });

// --- tolerant readers: basketeer's order objects may change shape between versions ---
const list = Array.isArray(raw) ? raw : raw.orders || raw.results || raw.items || raw.data || [];
const walk = (o, fn, path = []) => {
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { fn(k, v, path); walk(v, fn, [...path, k]); }
};
const firstDate = o => {
  let found = null;
  walk(o, (k, v) => { if (!found && typeof v === "string" && /slot|deliver|start|date/i.test(k) && /^\d{4}-\d{2}-\d{2}/.test(v)) found = v; });
  return found;
};
const pick = (o, keys) => { for (const k of keys) if (o && o[k] != null) return o[k]; return null; };
const orderNo = o => pick(o, ["orderNo", "orderNumber", "order_no", "number", "orderId", "id"]);
const totalOf = o => { const t = pick(o, ["total", "totalPrice", "guidePrice", "orderTotal", "amount"]); return typeof t === "object" && t ? Number(t.actual ?? t.amount ?? t.value) : t != null ? Number(t) : null; };

const mine = list.find(o => (firstDate(o) || "").slice(0, 10) === delDate) || null;
const now = Date.now();
let out;
if (mine) {
  const substitutions = [], unavailable = [];
  walk(mine, (k, v) => {
    if (!Array.isArray(v)) return;
    for (const it of v) {
      if (!it || typeof it !== "object") continue;
      const sku = String(pick(it, ["sku", "tpnc", "id", "productId"]) || pick(it.product || {}, ["sku", "tpnc", "id"]) || "");
      const title = pick(it, ["title", "name"]) || pick(it.product || {}, ["title", "name"]) || "";
      const subKey = Object.keys(it).find(x => /substitut/i.test(x));
      const sub = subKey ? it[subKey] : null;
      if (sub && typeof sub === "object" && !Array.isArray(sub) && (sub.title || sub.name || (sub.product && sub.product.title))) {
        const subTitle = sub.title || sub.name || sub.product.title;
        substitutions.push({ id: sku, ordered: title, ordered_name: title, substitute: subTitle, substitute_name: subTitle, qty: Number(pick(it, ["quantity", "qty"]) || 1), price_diff: null });
      }
      const st = String(pick(it, ["status", "availability", "state"]) || "");
      if (/unavailable|not.?available|missing|out.?of.?stock|removed/i.test(st)) unavailable.push({ id: sku, name: title, full_name: title, qty: Number(pick(it, ["quantity", "qty"]) || 1), refund: null });
    }
  });
  out = {
    week_start: weekStart, status: now > slotEnd ? "delivered" : "ordered", number: orderNo(mine) ? String(orderNo(mine)) : null,
    placed_at: pick(mine, ["placedAt", "createdAt", "orderDate"]) || (prevOrder && prevOrder.placed_at) || null,
    checked_at: new Date().toISOString(), total: totalOf(mine), substitutions, unavailable, source: "orders list",
  };
} else if (prevOrder && prevOrder.week_start === weekStart) {
  // Upcoming orders drop off the list once delivered; keep what we last saw.
  out = { ...prevOrder, status: now > slotEnd ? "delivered" : prevOrder.status, checked_at: new Date().toISOString() };
} else {
  console.log(JSON.stringify({ ok: true, found: false, note: `no upcoming order for ${delDate} yet (not checked out?)` }));
  process.exit(0);
}
writeJSON(DATA + "order-latest.json", out);
console.log(JSON.stringify({ ok: true, found: true, status: out.status, number: out.number, substitutions: out.substitutions.length, unavailable: out.unavailable.length }));
