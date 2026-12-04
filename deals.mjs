// deals.mjs - finds this week's Clubcard deals on the things the family actually eats.
// Usage: node deals.mjs            (uses a cached list if it is less than 20 hours old)
//        node deals.mjs --fresh    (always searches again)
// Writes data/deals-latest.json. Never touches the basket.
import { basketeer, readJSON, writeJSON, DATA, cfg, clubcardInfo, effectiveUnit, r2, settings, allergyList, allergyHits, shop } from "./lib.mjs";

const c = cfg();
const path = DATA + "deals-latest.json";
const SHOP = shop();
const cached = readJSON(path);
if (!process.argv.includes("--fresh") && cached && (cached.shop || "tesco") === SHOP.id && Date.now() - Date.parse(cached.generated_at) < 20 * 3600e3) {
  console.log(`Using cached deals (${cached.deals.length}) from ${cached.generated_at}`);
  process.exit(0);
}

const TERMS = c.deal_terms || [
  "chicken breast fillets", "chicken thighs", "whole chicken", "beef mince", "beef steak", "lamb mince",
  "salmon fillets", "cod fillets", "haddock fillets", "chicken kievs", "fish fingers", "beef burgers",
  "king prawns", "pasta", "rice", "potatoes", "tortilla wraps", "cheddar cheese",
];
// skip meat-free versions (unless the search asks for them) and anything on the dislikes list
const MEATFREE = /plant chef|no-chicken|meat free|meat-free|vegan|vegetarian|quorn|tofu|plant based|plant-based/i;
const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const dis = (c.dislikes || []).map(d => String(d).toLowerCase().trim().replace(/s$/, "")).filter(d => d && !d.includes(" "));
const DISLIKED = dis.length ? new RegExp("\\b(" + dis.map(esc).join("|") + ")s?\\b", "i") : null;
const ALLERGY = allergyList(settings());
const skip = (title, term) => (MEATFREE.test(title) && !MEATFREE.test(term)) || (DISLIKED && DISLIKED.test(title) && !DISLIKED.test(term)) || allergyHits(title, ALLERGY).length > 0;

const deals = [];
const seen = new Set();
for (const term of TERMS) {
  let results = [];
  try { results = basketeer("search", term, "--limit", "12").results || []; } catch (e) { console.error(`  search failed: ${term}`); continue; }
  const found = results
    .filter(r => r.available && !skip(r.title, term) && !seen.has(r.sku))
    .map(r => ({ r, cc: clubcardInfo(r.promotions, r.price.actual) }))
    .filter(x => x.cc && effectiveUnit(x.r.price.actual, x.cc) < x.r.price.actual - 0.01)
    .map(x => ({
      term, sku: x.r.sku, title: x.r.title, shelf: x.r.price.actual, deal: x.cc.text,
      unit_after: r2(effectiveUnit(x.r.price.actual, x.cc)),
      saving_pct: Math.round((1 - effectiveUnit(x.r.price.actual, x.cc) / x.r.price.actual) * 100),
    }))
    .sort((a, b) => b.saving_pct - a.saving_pct)
    .slice(0, 2);
  for (const d of found) { seen.add(d.sku); deals.push(d); }
  console.log(`${term}: ${found.length ? found.map(d => `${d.title} (${d.deal})`).join("; ") : "no deals"}`);
}
writeJSON(path, { generated_at: new Date().toISOString(), shop: SHOP.id, deals });
console.log(`\n${deals.length} ${SHOP.name} deals saved.`);
