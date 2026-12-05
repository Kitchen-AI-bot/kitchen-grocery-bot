// images.mjs - finds a product picture (Tesco or Sainsbury's) for every item on this week's receipt, for the kitchen page.
// Usage: node images.mjs        (safe to re-run; only looks up items it hasn't got a picture for)
// Product lookups are anonymous (no Tesco sign-in needed) and basketeer keeps them to about one a second.
import { fileURLToPath } from "node:url";
import { readJSON, writeJSON, DATA, basketeer, productImage, shop } from "./lib.mjs";
import { buildReceipt } from "./receipt.mjs";

const RETRY_MS = 7 * 864e5;            // an item with no picture is looked up again after a week
const KEEP = 800;                      // most recent items kept in data/images.json

export function findImages() {
  const pv = readJSON(DATA + "basket-preview.json");
  if (!pv) throw new Error("No basket preview yet - run a weekly shop first.");
  const store = readJSON(DATA + "images.json", { images: {}, tried: {} });
  store.images ||= {}; store.tried ||= {};
  const lines = [...(pv.dinnerLines || []), ...(pv.staples || []), ...(pv.extraLines || []), ...(pv.essentialLines || [])];
  let found = 0, none = 0, failed = 0, known = 0;
  for (const l of lines) {
    const sku = String(l.sku || "");
    if (!/^\d{5,14}$/.test(sku)) continue;
    if (l.image) { store.images[sku] = l.image; store.tried[sku] = Date.now(); known++; continue; }
    if (store.images[sku]) { known++; continue; }
    if (store.tried[sku] && Date.now() - store.tried[sku] < RETRY_MS) continue;
    try {
      const p = basketeer("product", sku);
      const u = productImage(p.product || p.result || p);
      store.images[sku] = u || null; u ? found++ : none++;
    } catch (e) {
      failed++;
      if (/RateLimited|429|403/i.test(String(e.stderr || e.message))) { console.error(`${shop().name} asked us to slow down, stopping for now`); break; }
      if (failed >= 3 && found === 0) { console.error(`${shop().name} product lookups are failing, stopping for now`); break; }
      continue;
    }
    store.tried[sku] = Date.now();
  }
  // keep the file small: drop the oldest lookups
  const order = Object.entries(store.tried).sort((a, b) => b[1] - a[1]).slice(0, KEEP).map(([k]) => k);
  const keep = new Set(order);
  for (const k of Object.keys(store.images)) if (!keep.has(k)) delete store.images[k];
  store.tried = Object.fromEntries(order.map(k => [k, store.tried[k]]));
  store.updated_at = new Date().toISOString();
  writeJSON(DATA + "images.json", store);
  return { found, none, failed, known, total: lines.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const r = findImages();
    let note = "";
    try { buildReceipt(); note = ", receipt updated"; } catch (e) { note = ", receipt not rebuilt: " + e.message; }
    const pics = (readJSON(DATA + "receipt-latest.json", { items: [] }).items || []).filter(i => i.image).length;
    console.log(`Pictures: ${r.known + r.found} of ${r.total} items (${r.found} new, ${r.none} without a picture, ${r.failed} failed)${note}. Receipt items with a picture: ${pics}`);
    if (r.failed && !r.found && !r.known) process.exit(2);
  } catch (e) { console.error(e.message); process.exit(1); }
}
