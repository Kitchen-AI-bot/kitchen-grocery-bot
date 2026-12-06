// pricecompare.mjs - Tesco vs Sainsbury's: after Sunday's shop is planned, the same basket is priced at the other shop
// (its product search, which needs no sign-in), and the kitchen page and a phone notification say which is cheaper
// and where the big differences are. It only tells you: nothing is switched or bought.
// Usage: node pricecompare.mjs     writes data/compare-latest.json
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readJSON, writeJSON, DATA, APP, SHOPS, shop, clubcardInfo, effectiveUnit, shortName, r2 } from "./lib.mjs";

const FILE = DATA + "compare-latest.json";
const SB_PY = process.env.SB_PYTHON || (existsSync("/opt/sb/bin/python") ? "/opt/sb/bin/python" : "python3");
export const otherShop = () => (shop().id === "tesco" ? SHOPS.sainsburys : SHOPS.tesco);
function otherSearch(term) {
  const [cmd, args] = otherShop().id === "sainsburys" ? [SB_PY, [APP + "sainsburys.py", "search", term, "--limit", "8"]] : ["npx", ["basketeer", "search", term, "--limit", "8"]];
  const out = execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 10e6, cwd: APP, timeout: 45000, stdio: ["ignore", "pipe", "pipe"] });
  return (JSON.parse(out).results || []).filter(r => r && r.available !== false && r.price && r.price.actual);
}
// pack size in grams / ml / items, for a like-for-like match
function size(t) {
  const s = String(t || "").toLowerCase().replace(/\s+/g, " ");
  let m = /(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(g|kg|ml|l)\b/.exec(s);
  if (m) return Number(m[1]) * Number(m[2]) * (/k|^l$/.test(m[3]) ? 1000 : 1);
  m = /(\d+(?:\.\d+)?)\s*(kg|g|ml|l|ltr|litre)\b/.exec(s);
  if (m) return Number(m[1]) * (["kg", "l", "ltr", "litre"].includes(m[2]) ? 1000 : 1);
  m = /(\d+(?:\.\d+)?)\s*pints?\b/.exec(s); if (m) return Number(m[1]) * 568;
  m = /(\d+)\s*(pack|pk|rolls?|pieces?|eggs?)\b/.exec(s); if (m) return Number(m[1]);
  return null;
}
const words = t => shortName(t).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length > 2 && !/^\d/.test(w) && !["and", "with", "the", "fav", "value", "pack"].includes(w));
export function bestMatch(item, results) {
  const want = words(item.name), sz = size(item.name);
  if (!want.length) return null;
  let best = null;
  for (const r of results) {
    const got = new Set(words(r.title));
    const hit = want.filter(w => got.has(w) || [...got].some(g => g.startsWith(w.replace(/s$/, "")))).length / want.length;
    if (hit < 0.6) continue;
    const rs = size(r.title);
    if (sz && rs && (rs / sz > 1.35 || rs / sz < 0.74)) continue;            // not the same size
    const cc = clubcardInfo(r.promotions, r.price.actual), unit = effectiveUnit(r.price.actual, cc);
    const score = hit + (sz && rs ? 0.2 : 0);
    if (!best || score > best.score + 0.01 || (Math.abs(score - best.score) <= 0.01 && unit < best.unit)) best = { score, unit, title: r.title, sku: String(r.sku), card: cc && unit < r.price.actual ? cc.text : null };
  }
  return best;
}
export async function compareBasket() {
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r || !r.week_start) return { ok: false, note: "no shop planned yet" };
  const here = shop(), there = otherShop();
  // Sainsbury's shoppers: Tesco's search runs on the bot's Tesco sign-in, so without one there's nothing to compare with
  if (there.id === "tesco" && !existsSync("/root/.basketeer/session.json")) { const out = { week: r.week_start, at: new Date().toISOString(), here: here.name, there: there.name, matched: 0, of: 0, note: "Tesco isn't signed in on this bot, so there's nothing to compare with." }; writeJSON(FILE, out); return { ok: false, ...out }; }
  const items = (r.items || []).filter(i => i.status !== "not_added" && ["meal", "daymeal", "staple", "extra", "essential", "carried"].includes(i.group) && i.line_total > 0).slice(0, 70);
  const rows = [], unmatched = [];
  let failures = 0;
  for (const it of items) {
    let res = [];
    try { res = otherSearch(shortName(it.name)); } catch (e) { failures++; if (failures >= 4 && !rows.length) return { ok: false, note: `${there.name}'s search isn't working from here (${String(e.message).split("\n")[0].slice(0, 80)})` }; continue; }
    const m = bestMatch(it, res);
    if (!m) { unmatched.push(it.short || it.name); continue; }
    const theirs = r2(m.unit * it.qty);
    rows.push({ name: it.short || shortName(it.name), group: it.group, qty: it.qty, here: r2(it.line_total), there: theirs, diff: r2(theirs - it.line_total), there_title: m.title, there_card: m.card });
  }
  const hereT = r2(rows.reduce((t, x) => t + x.here, 0)), thereT = r2(rows.reduce((t, x) => t + x.there, 0)), diff = r2(thereT - hereT);
  const out = { week: r.week_start, at: new Date().toISOString(), here: here.name, there: there.name, matched: rows.length, of: items.length,
    here_total: hereT, there_total: thereT, diff, pct: hereT ? Math.round((diff / hereT) * 100) : 0,
    cheaper: Math.abs(diff) < 0.5 ? "same" : diff > 0 ? here.name : there.name,
    there_cheaper: rows.filter(x => x.diff < -0.2).sort((a, b) => a.diff - b.diff).slice(0, 8),
    here_cheaper: rows.filter(x => x.diff > 0.2).sort((a, b) => b.diff - a.diff).slice(0, 5),
    unmatched: unmatched.slice(0, 30), rows, cards: `${here.card} and ${there.card} prices where there are offers` };
  writeJSON(FILE, out);
  return { ok: true, ...out };
}
export const compareView = () => readJSON(FILE, null);
export function compareMessage(c) {
  if (!c || !c.matched) return null;
  const by = Math.abs(c.diff).toFixed(2);
  const top = c.there_cheaper.slice(0, 2).map(x => `${x.name} £${Math.abs(x.diff).toFixed(2)}`).join(", ");
  return { title: c.cheaper === "same" ? `${c.here} and ${c.there} cost about the same this week` : c.cheaper === c.there ? `This week's shop is £${by} cheaper at ${c.there}` : `${c.here} is £${by} cheaper than ${c.there} this week`,
    body: `${c.matched} of ${c.of} items compared.${top && c.cheaper !== c.here ? ` Biggest differences: ${top}.` : ""} Nothing has been changed: it's just so you know.` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  compareBasket().then(r => console.log(JSON.stringify({ ok: r.ok, matched: r.matched, of: r.of, diff: r.diff, note: r.note }))).catch(e => { console.error("price check failed: " + e.message); process.exit(1); });
}
