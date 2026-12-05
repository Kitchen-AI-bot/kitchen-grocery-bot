// server.mjs (v2) - the grocery bot's web API, kitchen page and weekly run.
import http from "node:http";
import fs from "node:fs";
import { spawn } from "node:child_process";
import {
  cfg, readJSON, writeJSON, DATA, APP, DAYS, DAY_NAMES, londonToday, dayForDate, addDays, ratings, cupboard, shortName, r2,
  essentials, saveEssentials, essentialsPromote, ESSENTIAL_GROUPS, clubcardInfo, effectiveUnit, productImage,
  settings, saveSettings, londonClock, hhmmToMins, wishlist, saveWishlist, ratingLists,
  awayFor, withGuests, AWAY_MODES, headcount, nextWeekStart, dateForDay, THEMES, ALLERGENS, ALLERGEN_KEYS, mealPicKey,
  shop, shopCmd, essProduct, DIETS, SPICE, keySteps, stepPicKey, APPLIANCES,
} from "./lib.mjs";
import { VERSION } from "./version.mjs";
import { runPriceWatch, monthSummary, monthName, priceHistory } from "./pricewatch.mjs";
import { dayMealsOn } from "./daymeals.mjs";
import { freezerView, isFreezer, freezerItems, freezerSig } from "./freezer.mjs";
import { AI_PROVIDERS, aiConfig, aiReady, aiUsage, listModels, testAI, picConfig, PIC_PROVIDERS } from "./ai.mjs";
import { buildReceipt } from "./receipt.mjs";
import { buildCosts } from "./costs.mjs";
import { HA, haPublish, haNotify, haNotifyReady, haResult, haCalendar, haSchedule, kitchenUrl, haKitchen, haEchoReady, haOrderChanges } from "./ha.mjs";
import { scanCupboard, tidyName } from "./cupboardscan.mjs";
import { vapidKeys, addSubscription, removeSubscription, hasSubscriptions, subscriptions, sendPush } from "./push.mjs";

const PORT = 8787;
const TOKEN = process.env.RUN_TOKEN || "";
const HOOK = process.env.HA_WEBHOOK_URL || "";
// kitchen actions (Echo speech, Alexa timers, phone reminders) go to a second Home Assistant webhook:
// the same address with "-kitchen" on the end, handled by the kitchen_interactive.yaml package
const KHOOK = process.env.HA_KITCHEN_WEBHOOK_URL || (HOOK ? HOOK.replace(/\/+$/, "") + "-kitchen" : "");
const LOGIN = /AuthExpired|not signed in|sign-?in (incomplete|required|expired)|session (expired|invalid)|unauthori[sz]ed|\b401\b|\b403\b|login required/i;
const SN = () => shop().name;                // "Tesco" or "Sainsbury's" ("shop" in config.json)
const needSignin = () => `${SN()} sign-in needed before the basket can change.`;
let running = false;
let job = { task: null, started: null, finished: null, ok: null, message: null };
let last = { status: "never run" };

function run(cmd, args) {
  return new Promise(resolve => {
    const p = spawn(cmd, args, { cwd: APP, env: process.env });
    let out = "", err = "";
    p.stdout.on("data", d => { out += d; });
    p.stderr.on("data", d => { err += d; });
    p.on("close", code => resolve({ code, out, err }));
  });
}
// nutrition for older recipes, then the AI pictures, in the background (a few seconds each; never holds up a run)
let picsBusy = false, picsAgain = false;
async function afterRecipes() {
  if (picsBusy) { picsAgain = true; return; }
  picsBusy = true;
  try {
    do {
      picsAgain = false;
      const n = await run("node", ["nutrition.mjs"]);
      if (n.code !== 0) console.error("nutrition:", (n.err || n.out || "").trim().split("\n").at(-1));
      try { buildReceipt(); } catch { /* no week yet */ }
      const mp = await run("node", ["mealpics.mjs"]);
      if (mp.code !== 0) console.error("pictures:", (mp.err || mp.out || "").trim().split("\n").at(-1));
      try { buildReceipt(); } catch { /* no week yet */ }
      const sp = await run("node", ["stepics.mjs"]);                 // pictures of the key steps, after the dinner pictures
      if (sp.code !== 0) console.error("step pictures:", (sp.err || sp.out || "").trim().split("\n").at(-1));
    } while (picsAgain);
  } finally { picsBusy = false; }
}
setTimeout(() => { afterRecipes().catch(e => console.error("after recipes:", e.message)); }, 20000);   // after an update: fill in this week

async function notify(payload) {
  last = { ...payload, shop: SN(), at: new Date().toISOString() };      // shop: "Tesco" or "Sainsbury's" for Home Assistant's messages
  console.log("RESULT", JSON.stringify(last).slice(0, 500));
  if (HA) {                                     // Home Assistant app: the phone notification and the Meals calendar, no YAML needed
    haResult(payload, SN()).catch(e => console.error("Home Assistant:", e.message));
    if (payload.status === "ok" || payload.status === "swapped") haCalendar(readJSON(DATA + "receipt-latest.json")).catch(e => console.error("Meals calendar:", e.message));
  }
  if (!HOOK) return;
  try { await fetch(HOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...payload, shop: last.shop }) }); }
  catch (e) { console.error("webhook failed:", e.message); }
}
function block(text, header) {
  const i = text.indexOf(header);
  if (i < 0) return [];
  const lines = [];
  for (const l of text.slice(i).split("\n").slice(1)) { if (!l.trim()) break; lines.push(l.trim()); }
  return lines;
}
async function ensureDisplay() {
  if (shop().id !== "tesco") return;           // only Tesco's tool uses the virtual screen
  await run("sh", ["-c", "pgrep Xvfb >/dev/null || { rm -f /tmp/.X99-lock /tmp/.X11-unix/X99; nohup Xvfb :99 -screen 0 1280x800x24 >/dev/null 2>&1 & sleep 2; }"]);
}
const NOISE = /^(Searching:|  retrying as:|Favourites (loaded|unavailable)|npm notice)/;
function reason(r) {
  const out = (r.out || "").trim().split("\n").filter(l => /STOP|FAILED|Error|error|over|limit|rejected|could not/i.test(l)).slice(-6);
  const err = (r.err || "").trim().split("\n").filter(l => l.trim() && !NOISE.test(l)).slice(-6);
  return [...out, ...err].join("\n") || (r.out || "").trim().split("\n").slice(-4).join("\n");
}
async function fail(step, r, checkLogin) {
  const text = reason(r);
  const login = checkLogin && LOGIN.test(text);
  await notify({
    status: login ? "login_expired" : "error", step,
    detail: login ? `${SN()} sign-in needed: sign in by hand (${shop().signin}). ` + text.slice(-300) : text.slice(-600),
  });
}
// One "use tonight" line per dinner, Monday first
function buildUse(plan, preview) {
  return plan.meals.map((m, i) => {
    const day = m.day || DAYS[i % 7];
    const mine = (preview.dinnerLines || []).filter(l => (l.days || []).includes(day));
    let t = mine.map(l => `${(l.byDay && l.byDay[day]) || l.qty} x ${l.short || shortName(l.title)}`).join(", ");
    if (t.length > 250) t = t.slice(0, 249).replace(/,[^,]*$/, "") + "…";
    return t;
  });
}
function startJob(task) { running = true; job = { task, started: new Date().toISOString(), finished: null, ok: null, message: null }; }
function endJob(ok, message) { running = false; Object.assign(job, { finished: new Date().toISOString(), ok, message }); }
const preview = () => readJSON(DATA + "basket-preview.json");
const plan = () => readJSON(DATA + "plan-latest.json");

async function weekly() {
  if (running) return;
  startJob("weekly");
  const c = cfg();
  try {
    // Nothing is deleted or emptied until the shop answers and a new menu is ready,
    // so a failed run leaves the current week, basket and recipes as they were.
    await ensureDisplay();
    const listMode = c.fill_mode === "list";
    if (!listMode) {
      const pre = await run(...shopCmd(["basket", "get"]));   // still signed in? (signing in is always done by hand)
      if (pre.code !== 0) { endJob(false, "basket check failed"); return await fail("basket check", pre, true); }
    }
    fs.rmSync(DATA + "planner-feedback.txt", { force: true });
    if (c.clubcard_first !== false) {
      const d = await run("node", ["deals.mjs"]);
      if (d.code !== 0) console.error("deals skipped:", (d.err || "").slice(-200));
    }
    let p = await run("node", ["planner.mjs"]);
    if (p.code !== 0) p = await run("node", ["planner.mjs"]);
    if (p.code !== 0) { endJob(false, "menu planner failed"); return await fail("menu planner", p, false); }
    try { const pm = essentialsPromote(plan().week_start); if (pm.moved) console.log(`essentials: ${pm.moved} item(s) saved for this week`); }
    catch (e) { console.error("essentials promote failed:", e.message); }
    fs.rmSync(DATA + "extras-latest.json", { force: true });     // new week, new snack picks
    if (dayMealsOn()) {                                            // breakfast and lunch (Settings), with their own budget
      const dm = await run("node", ["daymeals.mjs"]);
      if (dm.code !== 0) console.error("breakfast and lunch skipped:", reason(dm));
    } else fs.rmSync(DATA + "daymeals-latest.json", { force: true });

    // Real shop prices: if the week is over the food budget, ask the planner for a cheaper week (twice at most)
    const tolerance = c.budget_tolerance_gbp ?? 2;
    let pv = await run("node", ["tesco.mjs"]);
    if (pv.code !== 0) { endJob(false, "pricing failed"); return await fail("pricing", pv, true); }
    for (let round = 1; round <= (c.replan_rounds ?? 2); round++) {
      const pr = preview();
      if (!pr || pr.overBy <= tolerance) break;
      const worst = Object.entries(pr.mealCosts).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([d, v]) => `${DAY_NAMES[d]} "${plan().meals.find(m => m.day === d)?.name}" £${v.toFixed(2)}`).join("; ");
      const fb = `REAL ${SN().toUpperCase()} PRICES for your last plan: dinners £${pr.totals.dinners.toFixed(2)} + staples £${pr.totals.staples.toFixed(2)} = £${pr.totals.food.toFixed(2)}, which is £${pr.overBy.toFixed(2)} over the £${pr.budget.food} food budget. The most expensive dinners were: ${worst}. Plan a week that costs at least £${(pr.overBy + 3).toFixed(2)} less, by choosing cheaper meals or cheaper cuts for those dinners, while keeping every other rule.`;
      fs.writeFileSync(DATA + "planner-feedback.txt", fb);
      console.log(`over budget by £${pr.overBy.toFixed(2)}, re-planning (round ${round})`);
      const rp = await run("node", ["planner.mjs", "--feedback-file", DATA + "planner-feedback.txt"]);
      if (rp.code !== 0) break;              // keep the previous plan and its prices
      pv = await run("node", ["tesco.mjs"]);
      if (pv.code !== 0) { endJob(false, "pricing failed"); return await fail("pricing", pv, true); }
    }
    if (!listMode) {
      // only now, with the new week priced, empty the old basket and refill it
      const clr = await run("node", ["clearbasket.mjs"]);
      if (clr.code !== 0) { endJob(false, "basket clear failed"); return await fail("basket clear", clr, true); }
      fs.rmSync(DATA + "basket-owned.json", { force: true });
    }
    const fill = listMode ? pv : await run("node", ["tesco.mjs", "--fill"]);
    if (fill.code !== 0) { endJob(false, "basket fill failed"); return await fail("basket fill", fill, true); }
    await run("node", ["saveplan.mjs"]);
    const r = buildReceipt();
    const pl = plan(), pr = preview();
    await notify({
      status: "ok", total: r.totals.total, food: r.totals.food, extras: r.totals.extras, essentials: r.totals.essentials || 0, savings: r.totals.clubcard_savings,
      over_budget_by: r.totals.over_budget_by, week_start: r.week_start, mode: r.mode,
      menu: pl.meals.map(m => m.name), days: pl.meals.map(m => m.day), use: buildUse(pl, pr),
      notAdded: block(fill.out, "NOT ADDED"), notFound: (pr.missing || []).map(m => m.term),
      waste: wasteText(r), waste_saved: r.totals.waste_saved || 0,
    });
    let pw = null;
    try { pw = runPriceWatch(); } catch (e) { console.error("price watch skipped:", e.message); }
    try { await sundaySummary(r, pw); } catch (e) { console.error("summary notification skipped:", e.message); }
    try { wishUsed(); } catch (e) { console.error("wishlist reset skipped:", e.message); }
    try { carryUsed(r.week_start); } catch (e) { console.error("carry reset skipped:", e.message); }
    // full "how to make it" recipes for the week (doesn't hold up the notification; a failure isn't fatal)
    const rc = await run("node", ["recipes.mjs", "--force"]);   // a new plan: rewrite every recipe for what was bought
    if (rc.code !== 0) console.error("recipes:", reason(rc));
    const im = await run("node", ["images.mjs"]);                 // product pictures for the kitchen page (not fatal)
    if (im.code !== 0) console.error("images:", reason(im));
    try { buildReceipt(); } catch { /* keep the receipt we have */ }
    endJob(true, `week of ${r.week_start} ready, £${r.totals.total.toFixed(2)}`);
    afterRecipes().catch(e => console.error("after recipes:", e.message));
  } catch (e) {
    endJob(false, String(e).slice(0, 200));
    await notify({ status: "error", step: "server", detail: String(e).slice(0, 500) });
  }
}

async function swapMeal(day) {
  startJob("swap " + day);
  const c = cfg();
  try {
    const before = plan()?.meals.find(m => m.day === day)?.name;
    await ensureDisplay();
    const op = await orderPlaced();
    if (op.placed) return endJob(false, `This week's order has already been placed, so change it in ${shop().site} instead.`);
    if (op.placed === null) return endJob(false, op.login ? needSignin() : `Couldn't check ${SN()} for an order, so nothing was changed. Try again in a minute.`);
    const sp = await run("node", ["planner.mjs", "--swap", day]);
    if (sp.code !== 0) return endJob(false, "No replacement found: " + (sp.err || "").trim().split("\n").at(-1));
    const f = await run("node", ["tesco.mjs", ...(c.fill_mode === "list" ? [] : ["--fill"])]);
    if (f.code !== 0) {
      const login = LOGIN.test((f.out || "") + (f.err || ""));
      return endJob(false, login ? needSignin() : "Basket update failed: " + (f.err || f.out).trim().split("\n").at(-1));
    }
    await run("node", ["saveplan.mjs"]);
    const r = buildReceipt();
    const after = r.meals.find(m => m.dow === day)?.name;
    await notify({ status: "swapped", day, from: before, to: after, total: r.totals.total, menu: r.meals.map(m => m.name), days: r.meals.map(m => m.dow), use: buildUse(plan(), preview()) });
    const rc = await run("node", ["recipes.mjs", "--day", day]);
    if (rc.code !== 0) console.error("recipe:", reason(rc));
    const im = await run("node", ["images.mjs"]);
    if (im.code !== 0) console.error("images:", reason(im));
    try { buildReceipt(); } catch { /* keep the receipt we have */ }
    endJob(true, `${DAY_NAMES[day]}: ${before} → ${after}`);
    afterRecipes().catch(e => console.error("after recipes:", e.message));
  } catch (e) { endJob(false, String(e).slice(0, 200)); }
}

// "Plan breakfast and lunch now" (Settings): plans them for this week and updates the basket; switched off, it takes them out
async function dayMealsNow() {
  startJob("breakfast and lunch");
  const c = cfg();
  try {
    if (!plan()) return endJob(false, "Plan a week first.");
    await ensureDisplay();
    const op = await orderPlaced();
    if (op.placed) return endJob(false, `This week's order has already been placed, so breakfast and lunch start from next week's shop.`);
    if (op.placed === null) return endJob(false, op.login ? needSignin() : `Couldn't check ${SN()} for an order, so nothing was changed. Try again in a minute.`);
    const on = dayMealsOn();
    if (on) {
      const dm = await run("node", ["daymeals.mjs"]);
      if (dm.code !== 0) return endJob(false, "Couldn't plan breakfast and lunch: " + reason(dm).split("\n").at(-1));
    } else fs.rmSync(DATA + "daymeals-latest.json", { force: true });
    const f = await run("node", ["tesco.mjs", ...(c.fill_mode === "list" ? [] : ["--fill"])]);
    if (f.code !== 0) {
      const login = LOGIN.test((f.out || "") + (f.err || ""));
      return endJob(false, login ? needSignin() : "Basket update failed: " + (f.err || f.out).trim().split("\n").at(-1));
    }
    const r = buildReceipt();
    endJob(true, on ? `Breakfast and lunch planned: £${(r.totals.daymeals || 0).toFixed(2)} added to the basket` : "Breakfast and lunch taken out of the basket");
  } catch (e) { endJob(false, String(e).slice(0, 200)); }
}

// "Get ideas" from the freezer list (also after a photo of the freezer is saved)
let freezerBusy = false;
async function freezerRefresh() {
  if (freezerBusy || settings().freezer_ideas === false) return;
  freezerBusy = true;
  try { const r = await run("node", ["freezer.mjs"]); if (r.code !== 0) console.error("freezer ideas:", reason(r)); }
  finally { freezerBusy = false; }
}

async function skip() {
  if (running) return { ok: false, msg: "busy" };
  startJob("skip");
  try {
    await ensureDisplay();
    const r = await run("node", ["clearbasket.mjs"]);
    let undone = false;
    try {
      const p = plan();
      const hp = DATA + "history.json";
      const h = readJSON(hp, { weeks: [] });
      const lastWeek = h.weeks[h.weeks.length - 1];
      if (lastWeek && JSON.stringify(lastWeek.meals) === JSON.stringify(p.meals.map(x => x.name))) { h.weeks.pop(); writeJSON(hp, h); undone = true; }
    } catch (e) { console.error("history undo skipped:", e.message); }
    fs.rmSync(DATA + "basket-owned.json", { force: true });
    try {                                                   // the waste check mustn't think this week's shop was bought
      const wk = plan()?.week_start, b = readJSON(DATA + "bought.json", { weeks: [] });
      if (wk) writeJSON(DATA + "bought.json", { weeks: (b.weeks || []).filter(w => w.week_start !== wk) });
    } catch (e) { console.error("bought undo skipped:", e.message); }
    try {
      const wk = plan()?.week_start, e = essentials();
      if (wk && e.wanted[wk]) { moveToNext(e, wk, e.wanted[wk]); saveEssentials(e); }
    } catch (e) { console.error("essentials keep skipped:", e.message); }
    endJob(r.code === 0, "basket cleared");
    return { ok: r.code === 0, undone };
  } catch (e) { endJob(false, String(e)); return { ok: false }; }
}

// ---------- order check (shared by swaps and essentials) ----------
// placed: true / false, or null when the shop couldn't be checked
async function orderPlaced() {
  const r0 = readJSON(DATA + "receipt-latest.json");
  if (!r0 || r0.mode === "list") return { placed: false };
  if (["ordered", "delivered"].includes(r0.status)) return { placed: true };
  const o = await run("node", ["order.mjs"]);
  let info = {};
  try { info = JSON.parse(o.out.trim().split("\n").at(-1)); } catch { /* not JSON */ }
  if (o.code !== 0 || info.ok === false) return { placed: null, login: LOGIN.test((o.out || "") + (o.err || "")) };
  let r = r0;
  try { r = buildReceipt(); } catch { /* keep the old receipt */ }
  subsFollowUp().catch(e => console.error("substitutions:", e.message));
  return { placed: ["ordered", "delivered"].includes(r.status) };
}

// ---------- essentials (household add-ons, outside the budget) ----------
function essTarget() {
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r || !r.week_start) return { target: "next", week: "next", reason: "No shop is planned yet, so these go into the next weekly shop." };
  if (["ordered", "delivered"].includes(r.status)) return { target: "next", week: "next", reason: "This week's order is placed, so these go into next week's shop." };
  if (r.delivery && r.delivery.end && Date.now() > Date.parse(r.delivery.end)) return { target: "next", week: "next", reason: "This week's delivery has been, so these go into next week's shop." };
  if (r.mode === "list") return { target: "list", week: r.week_start, reason: "These go on this week's shopping list." };
  return { target: "basket", week: r.week_start, reason: `These go straight into this week's ${SN()} basket.` };
}
function moveToNext(e, week, items) {
  const nx = e.wanted.next || (e.wanted.next = {});
  for (const [id, q] of Object.entries(items)) if (q > 0) nx[id] = Math.min(20, (nx[id] || 0) + q);
  delete e.wanted[week];
}
let essTimer = null, essLast = null;
function scheduleEssSync(ms = 4000) { clearTimeout(essTimer); essTimer = setTimeout(essSync, ms); }
async function essSync() {
  essTimer = null;
  if (running) { essTimer = setTimeout(essSync, 6000); return; }
  startJob("essentials");
  try {
    await ensureDisplay();
    const t = essTarget();
    if (t.target === "basket") {
      const op = await orderPlaced();
      if (op.placed === null) return endJob(false, op.login ? needSignin() : `Couldn't check ${SN()} for an order, so the basket wasn't changed. Tap again in a minute.`);
      if (op.placed) {
        // Whatever was already in the basket went with the order; anything tapped since goes to next week.
        const e = essentials(), filled = readJSON(DATA + "essentials-filled.json", {});
        const done = filled.week === t.week ? filled.items || {} : {};
        const extra = {};
        for (const [id, q] of Object.entries(e.wanted[t.week] || {})) if (q > (done[id] || 0)) extra[id] = q - (done[id] || 0);
        if (Object.keys(extra).length) moveToNext(e, "__none__", extra);
        if (Object.keys(done).length) e.wanted[t.week] = { ...done }; else delete e.wanted[t.week];
        saveEssentials(e);
        return endJob(true, "This week's order is already placed, so the new essentials are saved for next week's shop.");
      }
    }
    if (t.target === "next") return endJob(true, "Saved for next week's shop.");
    const f = await run("node", ["tesco.mjs", "--fill"]);        // list mode: refreshes the list only
    if (f.code !== 0) {
      const login = LOGIN.test((f.out || "") + (f.err || ""));
      return endJob(false, login ? needSignin() : "Basket update failed: " + reason(f).split("\n").at(-1));
    }
    const r = buildReceipt();
    const notAdded = (r.items || []).filter(i => i.group === "essential" && i.status === "not_added").map(i => i.short || i.name);
    endJob(true, (t.target === "list" ? "Shopping list updated" : "Basket updated") + ` · essentials £${(r.totals.essentials || 0).toFixed(2)}` + (notAdded.length ? `. Couldn't add: ${notAdded.join(", ")}` : ""));
  } catch (e) { endJob(false, String(e).slice(0, 200)); }
  finally { essLast = { ...job }; }
}
function essView() {
  const e = essentials(), t = essTarget(), r = readJSON(DATA + "receipt-latest.json");
  const week = r && r.week_start;
  const filled = readJSON(DATA + "essentials-filled.json", {});
  const lineFor = id => (r && (r.items || []).find(i => i.group === "essential" && i.essential_id === id)) || null;
  // latest known price per button: the shop's price from the last basket update, else the price when it was picked
  const cache = (readJSON(DATA + "pick-cache.json", {}) || {}).entries || {};
  const prices = {};
  for (const b of e.buttons) {
    if (!essProduct(b)) continue;
    const hit = cache["sku:" + b.product.sku];
    const shelf = hit && hit.prod && hit.prod.price && hit.prod.price.actual ? hit.prod.price.actual : Number(b.product.price) || 0;
    const cc = hit && hit.prod ? clubcardInfo(hit.prod.promotions) : b.product.clubcard ? clubcardInfo([{ attributes: ["CLUBCARD_PRICING"], description: b.product.clubcard }]) : null;
    const unit = effectiveUnit(shelf, cc);
    prices[b.id] = { shelf, unit: r2(unit), clubcard: cc && unit < shelf ? cc.text : null };
  }
  return {
    groups: ESSENTIAL_GROUPS, buttons: e.buttons.map(b => ({ ...b, product: essProduct(b), other_shop: !!b.product && !essProduct(b) })), prices, shop: shop().name, target: t.target, reason: t.reason,
    this_week: { week: week || null, items: (week && e.wanted[week]) || {}, in_basket: filled.week === week ? filled.items || {} : {},
      lines: Object.fromEntries(e.buttons.map(b => [b.id, lineFor(b.id)]).filter(([, l]) => l).map(([id, l]) => [id, { qty: l.qty, line_total: l.line_total, status: l.status }])) },
    next: e.wanted.next || {},
    sync: { pending: !!essTimer, running: running && job.task === "essentials", last: essLast },
  };
}
const ID = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
function essAdd(body) {
  const e = essentials(), b = e.buttons.find(x => x.id === body.id);
  if (!b) return [404, { error: "no such button" }];
  if (!essProduct(b)) return [409, { error: b.product ? `choose its ${SN()} product first` : "choose a product first" }];
  const t = essTarget();
  const where = body.where === "next" ? "next" : t.week;            // the page can edit next week's list directly
  const cur = e.wanted[where] || {};
  let q = body.qty != null ? Number(body.qty) : (cur[b.id] || 0) + Number(body.delta == null ? 1 : body.delta);
  q = Math.max(0, Math.min(20, Math.round(q) || 0));
  if (q) cur[b.id] = q; else delete cur[b.id];
  if (Object.keys(cur).length) e.wanted[where] = cur; else delete e.wanted[where];
  saveEssentials(e);
  if (where !== "next" && t.target !== "next") scheduleEssSync();
  return [200, { ok: true, id: b.id, label: b.label, qty: q, where: where === "next" ? "next" : "this", target: t.target, reason: t.reason }];
}
function essPick(body) {
  const e = essentials(), b = e.buttons.find(x => x.id === body.id);
  if (!b) return [404, { error: "no such button" }];
  const pr = body.product || {};
  if (!/^\d{4,14}$/.test(String(pr.sku || ""))) return [400, { error: `product needs a ${SN()} product number` }];
  const old = b.product && String(b.product.sku);
  b.product = { sku: String(pr.sku), title: clean(pr.title, 120), price: Number(pr.price) || 0, clubcard: pr.clubcard ? clean(pr.clubcard, 60) : null,
    image: /^https:\/\//.test(pr.image || "") ? String(pr.image).slice(0, 400) : null, link: /^https:\/\/www\.(tesco\.com|sainsburys\.co\.uk)\//.test(pr.link || "") ? String(pr.link).slice(0, 400) : null,
    shop: shop().id, picked: new Date().toISOString() };
  saveEssentials(e);
  const t = essTarget();
  const inThisWeek = t.target !== "next" && (e.wanted[t.week] || {})[b.id];
  if (body.add) return essAdd({ id: b.id, delta: 1 });
  if (inThisWeek && old !== b.product.sku) scheduleEssSync();      // swap the product already in the basket
  return [200, { ok: true, id: b.id, product: b.product }];
}
function essButton(body) {
  const e = essentials();
  if (body.action === "create") {
    const label = clean(body.label, 30);
    if (!label) return [400, { error: "give the button a name" }];
    if (e.buttons.length >= 40) return [400, { error: "that's the maximum of 40 buttons" }];
    let id = ID(label) || "item", n = 2;
    while (e.buttons.some(x => x.id === id)) id = ID(label) + "-" + n++;
    const group = clean(body.group, 24) || "Other";
    e.buttons.push({ id, label, group, search: clean(body.search, 60) || label.toLowerCase(), product: null });
    saveEssentials(e);
    return [200, { ok: true, id }];
  }
  const b = e.buttons.find(x => x.id === body.id);
  if (!b) return [404, { error: "no such button" }];
  if (body.action === "rename") { b.label = clean(body.label, 30) || b.label; if (body.group) b.group = clean(body.group, 24); saveEssentials(e); return [200, { ok: true }]; }
  if (body.action === "delete") {
    e.buttons = e.buttons.filter(x => x.id !== b.id);
    let touched = false;
    for (const [k, v] of Object.entries(e.wanted)) if (v[b.id]) { delete v[b.id]; touched = touched || k !== "next"; if (!Object.keys(v).length) delete e.wanted[k]; }
    saveEssentials(e);
    if (touched) scheduleEssSync();
    return [200, { ok: true }];
  }
  return [400, { error: "unknown action" }];
}
let searching = false;
const searchCache = new Map();
async function essSearch(q) {
  q = clean(q, 60);
  if (q.length < 2) return [400, { error: "type at least 2 letters" }];
  const hit = searchCache.get(q.toLowerCase());
  if (hit && Date.now() - hit.at < 10 * 60e3) return [200, hit.body];
  if (searching) return [429, { error: "one search at a time" }];
  searching = true;
  try {
    const r = await run(...shopCmd(["search", q, "--limit", "16"]));
    if (r.code !== 0) return [502, { error: LOGIN.test(r.err + r.out) ? `${SN()} sign-in needed` : `${SN()} search failed` }];
    let j; try { j = JSON.parse(r.out); } catch { return [502, { error: `${SN()} search failed` }]; }
    const img = x => productImage(x);
    const results = (j.results || []).filter(x => x && x.sku && x.price).map(x => {
      const cc = clubcardInfo(x.promotions);
      const unit = x.price.unitPrice != null && x.price.unitOfMeasure ? `£${Number(x.price.unitPrice).toFixed(2)}/${x.price.unitOfMeasure}` : null;
      return { sku: String(x.sku), title: x.title, price: x.price.actual, unit, clubcard: cc ? cc.text : null, available: x.available !== false, image: img(x), link: x.link || null };
    });
    const body = { q, results };
    searchCache.set(q.toLowerCase(), { at: Date.now(), body });
    return [200, body];
  } finally { searching = false; }
}

// ---------- recipes ----------
function recipeFor(date) {
  const r = readJSON(DATA + "receipt-latest.json");
  const meal = r && [...(r.previous_meals || []), ...(r.meals || [])].find(m => m.date === date);
  if (!meal) return [404, { error: `no dinner on ${date}` }];
  const rec = (readJSON(DATA + "recipes.json", { recipes: {} }).recipes || {})[date];
  if (!rec || rec.name !== meal.name) return [404, { error: "no recipe yet", missing: true, date, name: meal.name, can_make: (r.meals || []).some(m => m.date === date) }];
  return [200, { date, name: meal.name, day: rec.day, people: meal.people, written_at: rec.written_at, recipe: rec.recipe, step_pics: stepPics(meal.name, rec.recipe) }];
}
// the key steps' pictures that have been made (stepics.mjs): [{ index, shows, picture }]
function stepPics(name, recipe) {
  if (settings().step_pictures === false || settings().pictures === false) return [];
  const pics = (readJSON(DATA + "step-pics.json", { pics: {} }) || {}).pics || {};
  return keySteps(recipe).map(k => {
    const have = pics[stepPicKey(name, recipe.steps[k.index].text)];
    return have && fs.existsSync(DATA + "step-pics/" + have.file) ? { index: k.index, shows: k.shows, picture: `/step-pics/${have.file}?v=${Date.parse(have.at) || 0}` } : null;
  }).filter(Boolean);
}
let recipeBusy = false;
async function makeRecipe(date, force) {
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r || !(r.meals || []).some(m => m.date === date)) return [400, { error: "that dinner isn't in this week's plan" }];
  if (!force) { const [code, have] = recipeFor(date); if (code === 200) return [200, have]; }
  if (recipeBusy) return [409, { error: "already writing a recipe, try again in a moment" }];
  recipeBusy = true;
  try {
    const rc = await run("node", ["recipes.mjs", "--date", date]);
    if (rc.code !== 0) return [502, { error: "couldn't write the recipe: " + reason(rc).split("\n").at(-1) }];
    try { buildReceipt(); } catch { /* fine */ }
    afterRecipes().catch(() => {});
    return recipeFor(date);
  } finally { recipeBusy = false; }
}

function rate(date, vote, who) {
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r) return { ok: false, error: "no receipt yet" };
  const meal = [...(r.meals || []), ...(r.previous_meals || [])].find(m => m.date === date);
  if (!meal) return { ok: false, error: `no dinner on ${date}` };
  const store = ratings();
  if (who === "kids") {                                   // the kids' faces: yum / ok / yuck
    store.kids = store.kids || {};
    const key = meal.name.toLowerCase().trim();
    const rec = store.meals[key] || { up: 0, down: 0, display: meal.name };
    const old = store.kids[date];
    if (old === "yum") rec.kids_yum = Math.max(0, (rec.kids_yum || 0) - 1);
    if (old === "yuck") rec.kids_yuck = Math.max(0, (rec.kids_yuck || 0) - 1);
    if (vote === "yum") rec.kids_yum = (rec.kids_yum || 0) + 1;
    if (vote === "yuck") rec.kids_yuck = (rec.kids_yuck || 0) + 1;
    if (vote === "clear") delete store.kids[date]; else store.kids[date] = vote;
    rec.last = date; rec.display = meal.name;
    store.meals[key] = rec;
    writeJSON(DATA + "ratings.json", store);
    try { buildReceipt(); } catch { /* receipt may predate the plan */ }
    return { ok: true, meal: meal.name, vote, who };
  }
  const key = meal.name.toLowerCase().trim();
  const rec = store.meals[key] || { up: 0, down: 0, display: meal.name };
  const old = store.votes[date];
  if (old === "up") rec.up = Math.max(0, rec.up - 1);
  if (old === "down") rec.down = Math.max(0, rec.down - 1);
  if (vote === "up") rec.up++;
  if (vote === "down") rec.down++;
  if (vote === "clear") delete store.votes[date]; else store.votes[date] = vote;
  rec.last = date; rec.display = meal.name;
  store.meals[key] = rec;
  writeJSON(DATA + "ratings.json", store);
  try { buildReceipt(); } catch { /* receipt may predate the plan */ }
  return { ok: true, meal: meal.name, vote };
}

function cupboardUpdate(body) {
  const cur = cupboard();
  let items = cur.items || [];
  const norm = s => String(s || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 40);
  if (Array.isArray(body.items)) {                                    // a whole new list: keep where each thing was photographed
    const old = new Map(items.map(i => [i.name, i]));
    items = [...new Set(body.items.map(norm).filter(Boolean))].map(name => old.get(name) || { name, added: londonToday() });
  }
  if (body.add) for (const a of [].concat(body.add)) { const n = norm(a); if (n && !items.some(i => i.name === n)) items.push({ name: n, added: londonToday() }); }
  if (body.remove) {
    const rm = new Set([].concat(body.remove).map(norm));
    // with a place, only that cupboard's one goes ("" = the ones added by hand); without, every copy goes
    const only = body.place === undefined ? null : String(body.place || "");
    items = items.filter(i => !(rm.has(i.name) && (only === null || (i.place || "") === only)));
  }
  const places = { ...(cur.places || {}) };
  for (const k of Object.keys(places)) if (!items.some(i => i.place === k)) delete places[k];
  const out = { items, places, updated: new Date().toISOString() };
  writeJSON(DATA + "cupboard.json", out);
  return out;
}

// cupboard photos: the ticked list from a photo replaces what was saved for that cupboard
function cupboardPlace(body) {
  const place = String(body.place || "").replace(/[^\w '&-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
  if (!place) return [400, { error: "say which cupboard" }];
  if (!Array.isArray(body.items)) return [400, { error: "need the list of items" }];
  const cur = cupboard(), today = londonToday(), before = (cur.items || []).filter(i => i.place === place).length;
  const keep = (cur.items || []).filter(i => i.place !== place);
  const fresh = [...new Set(body.items.map(tidyName).filter(Boolean))].slice(0, 80).map(name => ({ name, added: today, place }));
  const places = { ...(cur.places || {}) };
  if (fresh.length) places[place] = { photo: today }; else delete places[place];
  const out = { items: [...keep, ...fresh], places, updated: new Date().toISOString() };
  writeJSON(DATA + "cupboard.json", out);
  try { buildReceipt(); } catch { /* no week yet */ }
  return [200, { ok: true, place, saved: fresh.length, replaced: before, ...out }];
}
async function cupboardScan(req) {
  const chunks = []; let size = 0;
  for await (const ch of req) { size += ch.length; if (size > 6e6) return [413, { error: "photo too big (6 MB max)" }]; chunks.push(ch); }
  const buf = Buffer.concat(chunks);
  if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) return [400, { error: "send a JPEG photo" }];
  try { return [200, await scanCupboard(buf)]; }
  catch (e) { console.error("cupboard photo:", e.message); return [502, { error: "couldn't read the photo (" + e.message.slice(0, 80) + ")" }]; }
}

// date can be "YYYY-MM-DD", a day ("Thu"), "today" or "tomorrow"
function resolveDate(x) {
  const today = londonToday();
  if (!x || x === "today") return today;
  if (x === "tomorrow") return addDays(today, 1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return x;
  const r = readJSON(DATA + "receipt-latest.json");
  const m = r && [...(r.previous_meals || []), ...(r.meals || [])].find(mm => mm.dow === x);
  return m ? m.date : null;
}

// home network, plus Tailscale (100.64.0.0/10) so the phone app works away from home over the tailnet
const PRIVATE = /^(::ffff:)?(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^::1$/;
const ASSETS = { "/manifest.webmanifest": "application/manifest+json", "/icon-180.png": "image/png", "/icon-192.png": "image/png", "/icon-512.png": "image/png", "/apple-touch-icon.png": "image/png" };
// ---------- kitchen extras: Echo speech, Alexa timers, cook mode by voice, nudges ----------
// a notification to my phone: from the Kitchen app when it's set up, otherwise through Home Assistant
async function phoneNotify(msg) {
  if (haNotifyReady() && await haNotify(msg.title, msg.body, { url: msg.url })) return true;   // Home Assistant app
  if (hasSubscriptions()) { const r = await sendPush(msg); if (r.sent) return true; }
  return kitchenHook({ action: "notify", title: msg.title, message: msg.body });
}
const money = n => "£" + Number(n || 0).toFixed(2);
const pence = n => (Math.abs(n) < 1 ? Math.round(Math.abs(n) * 100) + "p" : money(Math.abs(n)));
function wasteText(r) {
  const w = (r && r.waste) || [];
  if (!w.length) return "";
  return w.slice(0, 4).map(x => `${x.short || shortName(x.title)} (${x.why})`).join(", ") + (w.length > 4 ? ` and ${w.length - 4} more` : "") + ` · saved ${money(r.totals.waste_saved)}`;
}
// after Sunday's shop: what the waste check took out and what the price watch spotted, in one notification
async function sundaySummary(r, pw) {
  const st = settings(), parts = [];
  const w = (r && r.waste) || [];
  if (w.length) parts.push(`Waste check took off ${w.length} thing${w.length > 1 ? "s" : ""} (saved ${money(r.totals.waste_saved)}): ${w.slice(0, 3).map(x => `${x.short || shortName(x.title)} (${x.why})`).join(", ")}${w.length > 3 ? "…" : "."}`);
  if (pw && pw.ok && st.price_watch !== false) {
    const bits = [];
    if (pw.rises.length) bits.push(pw.rises.slice(0, 2).map(x => `${x.short} up ${pence(x.diff)}`).join(", "));
    if (pw.drops.length) bits.push(pw.drops.slice(0, 2).map(x => `${x.short} down ${pence(x.diff)}`).join(", "));
    if (pw.fav_offers.length) bits.push(`on ${shop().card}: ${pw.fav_offers.slice(0, 2).map(x => `${x.short} ${money(x.now)}`).join(", ")}`);
    if (bits.length) parts.push("Prices: " + bits.join("; ") + ".");
  }
  if (!parts.length) return false;
  const title = w.length && parts.length > 1 ? `Saved ${money(r.totals.waste_saved)} · price watch` : w.length ? `Waste check saved ${money(r.totals.waste_saved)}` : "Price watch";
  return phoneNotify({ title, body: parts.join(" ").slice(0, 290), url: w.length ? "/kitchen?app=1&view=receipt" : "/kitchen?app=1&view=more", tag: "summary-" + (r && r.week_start) });
}

// ---------- shop sign-in check (read-only: looks at the basket; never signs in by itself) ----------
async function signinCheck(why) {
  if (running) return { state: "busy" };
  startJob("sign-in check");
  let res;
  try {
    await ensureDisplay();
    const r = await run(...shopCmd(["basket", "get"]));
    const text = (r.out || "") + (r.err || "");
    const state = r.code === 0 ? "ok" : LOGIN.test(text) ? "expired" : "unknown";
    res = { at: new Date().toISOString(), shop: shop().id, state, why, detail: state === "unknown" ? reason(r).slice(-200) : null };
    writeJSON(DATA + "signin.json", res);
    endJob(state !== "unknown", state === "ok" ? `Signed in to ${SN()}` : state === "expired" ? `${SN()} sign-in needed` : `Couldn't reach ${SN()}`);
  } catch (e) { endJob(false, String(e).slice(0, 200)); return { state: "unknown", detail: String(e).slice(0, 200) }; }
  if (res.state === "expired") {
    await phoneNotify({ title: `${SN()} sign-in needed`, body: `The grocery bot isn't signed in to ${SN()}, so ${why === "saturday" ? "tomorrow's" : "the next"} shop would fail. Sign in by hand: ${shop().signin}`, url: "/kitchen?app=1&view=more", tag: "signin" });
  }
  return res;
}

// ---------- once-a-day checks: Saturday sign-in check, monthly spending summary ----------
async function dailyChecks() {
  const st = settings(), now = londonClock(), dow = (new Date(now.date + "T12:00:00Z").getUTCDay() + 6) % 7;
  const done = readJSON(DATA + "nudges.json", {}), day = done[now.date] || (done[now.date] = {});
  const save = () => writeJSON(DATA + "nudges.json", done);
  const at = hhmmToMins(st.signin_time) ?? 570;
  if (st.signin_check !== false && dow === 5 && !day.signin && now.mins >= at && now.mins <= at + 30 && !running) {
    day.signin = "checking"; save();
    const r = await signinCheck("saturday");
    const d2 = readJSON(DATA + "nudges.json", {}); (d2[now.date] = d2[now.date] || {}).signin = r.state; writeJSON(DATA + "nudges.json", d2);
    return;
  }
  if (st.price_watch !== false && now.date.slice(8) === "01" && !day.month && now.mins >= 9 * 60 && now.mins <= 9 * 60 + 30) {
    const prev = new Date(now.date + "T12:00:00Z"); prev.setUTCMonth(prev.getUTCMonth() - 1);
    const m = monthSummary(prev.toISOString().slice(0, 7));
    day.month = m ? "sent" : "nothing"; save();
    if (m) await phoneNotify({ title: `${monthName(m.month)}: ${money(m.total)} on food shopping`, body: `${m.shops} shop${m.shops > 1 ? "s" : ""}, about ${money(m.average)} a week. ${shop().card} and offers saved ${money(m.clubcard)}${m.waste ? `, the waste check ${money(m.waste)}` : ""}.`, url: "/kitchen?app=1&view=more", tag: "month-" + m.month });
  }
}
setInterval(() => { dailyChecks().catch(e => console.error("daily checks:", e.message)); }, 60 * 1000);

// ---------- shop substitutions: rewrite the affected dinners' recipes for what's actually coming ----------
async function subsFollowUp() {
  const o = readJSON(DATA + "order-latest.json"), pl = plan(), pv = preview();
  if (!o || !pl || !pv || o.week_start !== pl.week_start || !(o.substitutions || []).length) return;
  const done = readJSON(DATA + "subs-done.json", { week: null, ids: [] });
  if (done.week !== o.week_start) { done.week = o.week_start; done.ids = []; }
  const fresh = o.substitutions.filter(x => !done.ids.includes(String(x.id)));
  if (!fresh.length) return;
  done.ids.push(...fresh.map(x => String(x.id)));
  writeJSON(DATA + "subs-done.json", done);
  const today = londonToday(), affected = new Map();
  for (const x of fresh) {
    const l = (pv.dinnerLines || []).find(d => String(d.sku) === String(x.id));
    if (!l) continue;                                     // a snack or staple: the receipt shows it, no recipe to change
    for (const d of l.days || []) {
      const m = pl.meals.find(mm => mm.day === d), date = dateForDay(pl.week_start, d);
      if (!m || m.away || date < today) continue;
      if (!affected.has(date)) affected.set(date, { day: d, meal: m.name, swaps: [] });
      affected.get(date).swaps.push(`${l.short || shortName(l.title)} → ${shortName(x.substitute_name || x.substitute)}`);
    }
  }
  if (!affected.size) return;
  for (const date of affected.keys()) {
    const rc = await run("node", ["recipes.mjs", "--date", date]);
    if (rc.code !== 0) console.error("substitution recipe:", reason(rc));
  }
  try { buildReceipt(); } catch { /* keep */ }
  afterRecipes().catch(() => {});
  const list = [...affected.values()];
  await phoneNotify({ title: `${SN()} swapped something: recipe updated`, body: list.map(a => `${DAY_NAMES[a.day]}'s ${a.meal}: ${a.swaps.join(", ")}`).join(". ") + ". The recipe now uses what's arriving.", url: "/kitchen?app=1", tag: "subs-" + o.week_start });
}

// ---------- away nights and guests for the next shop ----------
function awayView() {
  const pl = plan(), c = cfg();
  const nx = nextWeekStart();                               // the week Sunday's run plans next (same as the Next week panel)
  const weekFor = pl && pl.week_start && addDays(pl.week_start, 7) >= nx ? addDays(pl.week_start, 7) : nx;
  const a = awayFor(weekFor), cg = withGuests(c, a);
  return { week_for: weekFor, planned_on: addDays(weekFor, -1), regular: settings().regular_away || {},
    days: DAYS.map(d => ({ day: d, name: DAY_NAMES[d], date: a[d].date, mode: a[d].mode, regular: a[d].regular, adults: a[d].adults, kids: a[d].kids, theme: a[d].theme, people: headcount(cg, d).text, usual: headcount(c, d).text })),
    themes: Object.entries(THEMES).map(([id, t]) => ({ id, name: t.name, examples: t.examples, sides: t.sides })) };
}
function awayUpdate(body) {
  const date = String(body.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [400, { error: "need a date" }];
  if (date < londonToday()) return [400, { error: "that day has been" }];
  const f = readJSON(DATA + "away.json", { days: {} }), cur = { ...(f.days[date] || {}) };
  if (body.mode !== undefined) {
    if (body.mode && !AWAY_MODES.includes(body.mode)) return [400, { error: "mode is cook, takeaway or out" }];
    if (body.mode) cur.mode = body.mode; else delete cur.mode;
  }
  if (body.theme !== undefined) {
    if (body.theme && !THEMES[body.theme]) return [400, { error: "unknown theme" }];
    if (body.theme) cur.theme = body.theme; else delete cur.theme;
  }
  for (const k of ["adults", "kids"]) if (body[k] !== undefined) { const n = Math.round(Number(body[k])); if (!(n >= 0 && n <= 12)) return [400, { error: "guests must be 0 to 12" }]; if (n) cur[k] = n; else delete cur[k]; }
  if (Object.keys(cur).length) f.days[date] = cur; else delete f.days[date];
  const today = londonToday();
  for (const k of Object.keys(f.days)) if (k < today) delete f.days[k];
  writeJSON(DATA + "away.json", f);
  return [200, awayView()];
}

const kitchenReady = () => !!KHOOK || haEchoReady() || (HA && haNotifyReady());   // anything that can take speech, timers or reminders
async function kitchenHook(payload) {
  if (HA) { const ok = await haKitchen(payload); if (ok || !KHOOK) return ok; }   // Home Assistant app: straight to the Echo and phone
  if (!KHOOK) return false;
  try {
    const r = await fetch(KHOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
    return r.ok;
  } catch (e) { console.error("kitchen webhook failed:", e.message); return false; }
}
const timerLabel = s => String(s || "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" ").slice(0, 24) || "tea";
const spoken = hhmm => { const m = hhmmToMins(hhmm); if (m == null) return hhmm; const h = Math.floor(m / 60) % 24, mm = m % 60, h12 = h % 12 || 12; return h12 + (mm ? ":" + String(mm).padStart(2, "0") : "") + (h < 12 ? "am" : "pm"); };

// "Alexa, next step" etc. arrive from Home Assistant; any open kitchen page picks the latest one up
let cookRemote = { id: 0, command: null, at: 0 };
const COOK_COMMANDS = ["open", "next", "back", "timer", "close"];

const MEAT = /\b(chicken|beef|mince|steak|salmon|haddock|cod|fish|sausages?|pork|turkey|prawns?|lamb|gammon|meatballs)\b/i;
async function kitchenNudges() {
  const push = hasSubscriptions();
  if (!kitchenReady() && !push) return;
  const r = readJSON(DATA + "receipt-latest.json"); if (!r) return;
  const st = settings(), now = londonClock(), done = readJSON(DATA + "nudges.json", {});
  const day = done[now.date] || {};
  const meals = [...(r.previous_meals || []), ...(r.meals || [])];
  const save = () => { done[now.date] = day; for (const k of Object.keys(done)) if (k < addDays(now.date, -7)) delete done[k]; writeJSON(DATA + "nudges.json", done); };
  // 1. time to start cooking (worked out from tea time and how long tonight's dinner takes)
  const today = meals.filter(m => m.date === now.date).at(-1);
  if (today && today.start_at && (!day.start || !day.push_start)) {
    const at = hhmmToMins(today.start_at);
    if (now.mins >= at && now.mins <= at + 10) {
      const msg = today.delivery_day
        ? `Once the ${SN()} shop's in, tonight's ${today.name} takes about ${today.total_minutes} minutes.`
        : `Time to start tea. ${today.name} takes about ${today.total_minutes} minutes, ready for ${spoken(today.tea_at)}.`;
      if (!day.start) day.start = st.start_nudge && (KHOOK || haEchoReady()) ? ((await kitchenHook({ action: "say", message: msg })) ? "sent" : "failed") : "off";
      // on delivery day the start time is the end of the delivery slot: one notification ("has it arrived?") carries both
      const del0 = r.delivery || {}, withDelivery = today.delivery_day && st.push_delivery !== false && del0.end && !day.push_del_end && Math.abs(londonClock(new Date(del0.end)).mins - at) <= 10;
      if (!day.push_start && withDelivery && push) { day.push_start = "with delivery"; day.push_del_dinner = `${today.name}, about ${today.total_minutes} minutes`; }
      if (!day.push_start) day.push_start = st.push_start !== false && push
        ? ((await sendPush({ title: today.delivery_day ? "Tea after the delivery" : "Time to start tea", body: today.delivery_day ? `${today.name} takes about ${today.total_minutes} minutes once the shop's in.` : `${today.name} takes about ${today.total_minutes} minutes, ready for ${spoken(today.tea_at)}. Tap for the recipe.`, url: "/kitchen?app=1&cook=1", tag: "start-" + now.date })).sent ? "sent" : "failed")
        : "off";
      save();
    }
  }
  // 2. evening reminder to defrost tomorrow's meat or fish (not in the first few days after delivery, when it's fresh in the fridge)
  if (st.freezer_reminder && !day.freezer) {
    const at = hhmmToMins(st.freezer_time) ?? 19 * 60 + 30;
    if (now.mins >= at && now.mins <= at + 10) {
      const tmr = meals.filter(m => m.date === addDays(now.date, 1)).at(-1);
      const delDate = r.delivery && r.delivery.start ? r.delivery.start.slice(0, 10) : null;
      const hit = tmr && (MEAT.exec(tmr.name) || MEAT.exec((tmr.ingredients || []).join(" ")));
      const dow = iso => (new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7;
      const sinceDelivery = tmr && delDate ? (dow(tmr.date) - dow(delDate) + 7) % 7 : 99;   // days since that week's delivery
      if (hit && sinceDelivery >= 3) {
        const ok = await kitchenHook({ action: "say", message: `Tomorrow it's ${tmr.name}. If the ${hit[1].toLowerCase()} is in the freezer, take it out now and put it in the fridge to defrost.` });
        day.freezer = ok ? "sent" : "failed";
      } else day.freezer = "skipped";
      save();
    }
  }
  if (!push) return;
  // 3. phone: delivery due in 30 minutes, then "has it arrived?" with unpack mode
  const del = r.delivery || {};
  if (st.push_delivery !== false && del.start && del.start.slice(0, 10) === now.date) {
    const sm = londonClock(new Date(del.start)).mins, em = londonClock(new Date(del.end || del.start)).mins;
    if (!day.push_del_pre && now.mins >= sm - 30 && now.mins <= sm - 20) {
      day.push_del_pre = (await sendPush({ title: `${SN()} delivery in 30 minutes`, body: `Due between ${spoken(minsHHMM(sm))} and ${spoken(minsHHMM(em))}.`, url: "/kitchen?app=1", tag: "delivery-" + now.date, urgency: "high" })).sent ? "sent" : "failed"; save();
    }
    if (!day.push_del_end && now.mins >= em && now.mins <= em + 10) {
      day.push_del_end = (await sendPush({ title: "Has the shop arrived?", body: "Tap to unpack: tick things off as they go away, and mark anything missing." + (day.push_del_dinner ? ` Then tea: ${day.push_del_dinner}.` : ""), url: "/kitchen?app=1&unpack=1", tag: "delivery-" + now.date })).sent ? "sent" : "failed"; save();
    }
  }
  // 4. phone: Saturday morning, ask for or vote on next week's dinners before Sunday's plan
  const dowNow = (new Date(now.date + "T12:00:00Z").getUTCDay() + 6) % 7;
  if (st.push_vote !== false && dowNow === 5 && !day.push_vote) {
    const at = hhmmToMins(st.vote_time) ?? 600;
    if (now.mins >= at && now.mins <= at + 10) {
      const w = wishView(), n = w.requests.length + w.shortlist.filter(x => x.votes > 0).length;
      day.push_vote = (await sendPush({ title: "Next week's dinners", body: `They're planned tomorrow. ${n ? n + " asked for so far. " : ""}Ask for something or vote now.`, url: "/kitchen?app=1&view=week", tag: "vote-" + now.date })).sent ? "sent" : "failed"; save();
    }
  }
}
const minsHHMM = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
setInterval(() => { kitchenNudges().catch(e => console.error("nudge:", e.message)); }, 30 * 1000);

// ---------- next week: requests and votes ----------
const IDEAS = ["Spaghetti Bolognese", "Homemade Pizza Night", "Sausage and Mash with Gravy", "Chicken Tikka Masala with Rice", "Fish Pie",
  "Beef Tacos", "Toad in the Hole", "Chilli Con Carne", "Beef Lasagne", "Sweet and Sour Chicken", "Homemade Beef Burgers and Wedges",
  "Chicken Kievs with Chips and Peas", "Cottage Pie", "Chicken Caesar Wraps", "Pork Chops with Mash", "Katsu Chicken Curry",
  "Macaroni Cheese", "Teriyaki Salmon Noodles", "Chicken Enchiladas", "Meatball Subs", "Breakfast for Tea", "Chicken Noodle Stir Fry",
  "Jacket Potatoes with Chilli", "Prawn and Pea Risotto", "Gammon, Egg and Chips", "Chicken Fajitas", "Fish and Chips", "Carbonara"];
const lower = x => String(x || "").toLowerCase().trim();
function wishView() {
  const w = wishlist(), c = cfg(), pl = plan();
  const weekFor = pl && pl.week_start ? addDays(pl.week_start, 7) : null;
  if (w.shortlist_for !== weekFor || !w.shortlist.length) {
    // a fresh shortlist for the next shop: a few the family loved, then ideas; nothing disliked, eaten lately or on this week
    const { loved, disliked } = ratingLists();
    const hist = readJSON(DATA + "history.json", { weeks: [] }).weeks.slice(-(c.avoid_repeat_weeks || 2)).flatMap(x => x.meals);
    const ban = new Set([...disliked, ...hist, ...((pl && pl.meals) || []).map(m => m.name)].map(lower));
    const words = (c.dislikes || []).map(d => lower(d).replace(/e?s$/, "")).filter(Boolean);
    const bad = words.length ? new RegExp(words.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i") : null;
    const ok = n => !ban.has(lower(n)) && !(bad && bad.test(n));
    let seed = [...String(weekFor)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
    const ideas = IDEAS.filter(ok).map(n => [rnd(), n]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const pick = [...new Set([...loved.filter(ok).slice(0, 3), ...ideas])].slice(0, 8);
    Object.assign(w, { shortlist_for: weekFor, shortlist: pick, votes: {} });
    saveWishlist(w);
  }
  const plans = weekFor ? addDays(weekFor, -1) : null;      // the Sunday run that plans it
  return { week_for: weekFor, planned_on: plans, requests: w.requests || [], shortlist: w.shortlist.map(n => ({ name: n, votes: (w.votes || {})[n] || 0 })) };
}
function wishUpdate(body) {
  const w = wishlist();
  if (body.action === "add") {
    const text = clean(body.text, 60);
    if (text.length < 2) return [400, { error: "type what you'd like" }];
    if ((w.requests || []).some(r => r.text.toLowerCase() === text.toLowerCase())) return [200, wishView()];   // already asked for
    if ((w.requests || []).length >= 12) return [400, { error: "that's plenty for one week" }];
    w.requests = [...(w.requests || []), { id: "r" + Date.now().toString(36), text, at: new Date().toISOString() }];
  } else if (body.action === "remove") {
    w.requests = (w.requests || []).filter(r => r.id !== body.id);
  } else if (body.action === "vote") {
    if (!(w.shortlist || []).includes(body.name)) return [400, { error: "not on this week's shortlist" }];
    const n = Math.max(0, Math.min(20, ((w.votes || {})[body.name] || 0) + (Number(body.delta) < 0 ? -1 : 1)));
    w.votes = { ...(w.votes || {}), [body.name]: n };
  } else return [400, { error: "action must be add, remove or vote" }];
  saveWishlist(w);
  return [200, wishView()];
}
function wishUsed() {                // after a successful weekly run: the requests and votes have been planned
  const w = wishlist();
  saveWishlist({ ...w, requests: [], votes: {}, shortlist: [], shortlist_for: null, used_at: new Date().toISOString() });
}

// ---------- move a dinner to another day (swaps the two days; the shopping stays the same) ----------
async function moveMeal(fromDate, toDate) {
  const r = readJSON(DATA + "receipt-latest.json"), pl = plan(), pv = preview();
  if (!r || !pl || !pv) return [404, { error: "no week planned yet" }];
  const A = dayForDate(r.week_start, fromDate), B = dayForDate(r.week_start, toDate);
  if (!A || !B || A === B) return [400, { error: "pick two different days in this week" }];
  if (fromDate < londonToday() || toDate < londonToday()) return [400, { error: "can't move a dinner to or from a day that's gone" }];
  const ma = pl.meals.find(m => m.day === A), mb = pl.meals.find(m => m.day === B);
  if (!ma || !mb) return [400, { error: "no dinner on one of those days" }];
  const sw = d => (d === A ? B : d === B ? A : d);
  ma.day = B; mb.day = A;
  pl.meals.sort((x, y) => DAYS.indexOf(x.day) - DAYS.indexOf(y.day));
  if (pl.away) pl.away = Object.fromEntries(pl.meals.filter(m => m.away).map(m => [m.day, m.away]));   // a takeaway night moves with its day
  writeJSON(DATA + "plan-latest.json", pl);
  for (const l of pv.dinnerLines || []) {
    l.days = (l.days || []).map(sw);
    l.byDay = Object.fromEntries(Object.entries(l.byDay || {}).map(([d, q]) => [sw(d), q]));
    l.for = l.days.join(", ");
  }
  for (const u of pv.cupboardUsed || []) u.day = sw(u.day);
  if (pv.mealCosts) { const t = pv.mealCosts[A]; pv.mealCosts[A] = pv.mealCosts[B]; pv.mealCosts[B] = t; }
  writeJSON(DATA + "basket-preview.json", pv);
  // the written recipes follow their dinner, then get rewritten for the new day's headcount
  const rp = DATA + "recipes.json", rec = readJSON(rp, { version: 1, recipes: {} });
  const ra = rec.recipes[fromDate], rb = rec.recipes[toDate];
  if (rb) rec.recipes[fromDate] = { ...rb, day: A }; else delete rec.recipes[fromDate];
  if (ra) rec.recipes[toDate] = { ...ra, day: B }; else delete rec.recipes[toDate];
  writeJSON(rp, rec);
  const out = buildReceipt();
  for (const [day, name, from] of [[B, ma.name, mb.name], [A, mb.name, ma.name]])
    await notify({ status: "swapped", day, from, to: name, total: out.totals.total, menu: out.meals.map(m => m.name), days: out.meals.map(m => m.dow), use: buildUse(plan(), preview()) });
  (async () => {                   // portions: rewrite both recipes for who's eating on their new day (not fatal)
    for (const d of [A, B]) { const rc = await run("node", ["recipes.mjs", "--day", d]); if (rc.code !== 0) console.error("recipe:", reason(rc)); }
    try { buildReceipt(); } catch { /* keep */ }
    afterRecipes().catch(() => {});
  })();
  return [200, { ok: true, moved: [{ name: ma.name, to: toDate }, { name: mb.name, to: fromDate }] }];
}

// ---------- delivery day: unpack the shopping, carry anything missing to next week ----------
function unpackView() {
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r) return [404, { error: "no receipt yet" }];
  let u = readJSON(DATA + "unpack.json", { week: null, items: {} });
  if (u.week !== r.week_start) u = { week: r.week_start, items: {} };
  const carry = readJSON(DATA + "carry.json", { items: [] });
  return [200, { week: u.week, items: u.items, carry: carry.items || [] }];
}
function unpackUpdate(body) {
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r) return [404, { error: "no receipt yet" }];
  let u = readJSON(DATA + "unpack.json", { week: null, items: {} });
  if (u.week !== r.week_start) u = { week: r.week_start, items: {} };
  if (body.action === "reset") u.items = {};
  else {
    const id = String(body.id || "");
    if (!(r.items || []).some(i => String(i.id) === id)) return [400, { error: "not on this week's receipt" }];
    if (body.state === "clear") delete u.items[id];
    else if (["ok", "missing"].includes(body.state)) u.items[id] = body.state;
    else return [400, { error: "state must be ok, missing or clear" }];
  }
  u.updated = new Date().toISOString();
  writeJSON(DATA + "unpack.json", u);
  return unpackView();
}
// missing items go into next week's basket as the same product (outside the budget, like essentials)
function carryUpdate(body) {
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r) return [404, { error: "no receipt yet" }];
  const forWeek = addDays(r.week_start, 7);
  const c = readJSON(DATA + "carry.json", { items: [] });
  c.items = (c.items || []).filter(i => i.for_week >= forWeek);      // drop anything from older weeks
  if (body.action === "remove") c.items = c.items.filter(i => String(i.sku) !== String(body.sku));
  else {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 40);
    for (const it of (r.items || []).filter(i => ids.includes(String(i.id)))) {
      if (!/^\d{4,14}$/.test(String(it.id))) continue;
      const have = c.items.find(x => String(x.sku) === String(it.id));
      if (have) have.qty = it.qty; else c.items.push({ sku: String(it.id), title: it.name, qty: it.qty, price: it.price, image: it.image || null, shop: (r.shop && r.shop.id) || "tesco", for_week: forWeek, added: new Date().toISOString() });
    }
  }
  writeJSON(DATA + "carry.json", c);
  return [200, { for_week: forWeek, items: c.items }];
}
function carryUsed(week) {             // after the weekly run has put them in the basket
  const c = readJSON(DATA + "carry.json", { items: [] });
  writeJSON(DATA + "carry.json", { items: (c.items || []).filter(i => i.for_week > week) });
}

// ---------- history: spend, savings, the family's favourite dinners, photos ----------
function historyView() {
  const sp = readJSON(DATA + "spend.json", { weeks: {} });
  const weeks = Object.entries(sp.weeks || {}).map(([week_start, w]) => ({ week_start, ...w })).sort((a, b) => (a.week_start < b.week_start ? -1 : 1)).slice(-12);
  const rt = ratings(), hist = readJSON(DATA + "history.json", { weeks: [] });
  const times = {};
  for (const w of hist.weeks || []) for (const n of w.meals || []) times[lower(n)] = (times[lower(n)] || 0) + 1;
  const top = Object.entries(rt.meals || {}).map(([k, v]) => ({ name: v.display || k, up: v.up || 0, down: v.down || 0, kids_yum: v.kids_yum || 0, kids_yuck: v.kids_yuck || 0, times: times[k] || 0 }))
    .map(x => ({ ...x, score: x.up - x.down + (x.kids_yum - x.kids_yuck) * 0.75 })).filter(x => x.score > 0).sort((a, b) => b.score - a.score || b.times - a.times).slice(0, 6);
  const ph = readJSON(DATA + "photos.json", { photos: {} }).photos || {};
  const photos = Object.entries(ph).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 24).map(([date, x]) => ({ date, name: x.name, url: `/photos/${date}.jpg?v=${Date.parse(x.at) || 0}`, rating: (rt.votes || {})[date] || null, kids: (rt.kids || {})[date] || null }));
  return { weeks, savings_total: Math.round(weeks.reduce((t, w) => t + (w.savings || 0), 0) * 100) / 100, top, photos };
}
async function savePhoto(req, date) {
  const r = readJSON(DATA + "receipt-latest.json");
  const meal = r && [...(r.previous_meals || []), ...(r.meals || [])].find(m => m.date === date);
  if (!meal) return [400, { error: `no dinner on ${date}` }];
  const chunks = []; let size = 0;
  for await (const ch of req) { size += ch.length; if (size > 4e6) return [413, { error: "photo too big (4 MB max)" }]; chunks.push(ch); }
  const buf = Buffer.concat(chunks);
  if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) return [400, { error: "send a JPEG photo" }];
  fs.mkdirSync(DATA + "photos", { recursive: true });
  fs.writeFileSync(DATA + `photos/${date}.jpg`, buf);
  const pj = readJSON(DATA + "photos.json", { photos: {} });
  pj.photos[date] = { name: meal.name, at: new Date().toISOString() };
  writeJSON(DATA + "photos.json", pj);
  try { buildReceipt(); } catch { /* keep */ }
  return [200, { ok: true, url: `/photos/${date}.jpg?v=${Date.now()}` }];
}

// ---------- Sunday evening: remind me if the basket still isn't checked out ----------
async function checkoutReminder() {
  if (!kitchenReady()) return;
  const st = settings(); if (st.checkout_reminder === false) return;
  const r = readJSON(DATA + "receipt-latest.json"); if (!r || r.status !== "basket" || !r.delivery || !r.delivery.start) return;
  const now = londonClock(), delDate = r.delivery.start.slice(0, 10);
  if (now.date !== addDays(delDate, -1)) return;                 // the day before delivery
  const at = hhmmToMins(st.checkout_time || "20:30");
  if (now.mins < at || now.mins > at + 10) return;
  const done = readJSON(DATA + "nudges.json", {}), day = done[now.date] || {};
  if (day.checkout) return;
  const ok = await kitchenHook({ action: "notify", title: `${SN()} basket not checked out`, message: `This week's shop (£${Number(r.totals.total).toFixed(2)}) is still in the basket. Check out tonight for tomorrow's delivery.` });
  day.checkout = ok ? "sent" : "failed"; done[now.date] = day; writeJSON(DATA + "nudges.json", done);
}
setInterval(() => { checkoutReminder().catch(e => console.error("checkout reminder:", e.message)); }, 60 * 1000);

// ---------- Home Assistant app: sensors, the weekly run at its time, "what's for tea" ----------
// check the shop's order (number, total, swaps); Home Assistant's automation or the app's own schedule calls this
async function orderRefresh() {
  await ensureDisplay();
  const o = await run("node", ["order.mjs"]);
  let info = {};
  try { info = JSON.parse(o.out.trim().split("\n").at(-1)); } catch { info = { ok: false, detail: (o.err || o.out).slice(-200) }; }
  try { buildReceipt(); } catch {}
  if (o.code === 0) {
    subsFollowUp().catch(e => console.error("substitutions:", e.message));
    if (HA) haOrderChanges(readJSON(DATA + "receipt-latest.json"), SN()).catch(e => console.error("order changes:", e.message));
  }
  return [o.code === 0 ? 200 : 502, info];
}
async function haTick() {
  if (!HA) return;
  haSchedule({ running: () => running, weekly: () => weekly().catch(e => console.error("weekly:", e.message)), receipt: () => readJSON(DATA + "receipt-latest.json"),
    orderCheck: () => orderRefresh().catch(e => console.error("order check:", e.message)), delivery: cfg().delivery });
  let costs = null; try { costs = buildCosts(); } catch { /* no week yet */ }
  await haPublish({ costs, job: running ? job : { ...job, task: null }, version: VERSION, signin: readJSON(DATA + "signin.json", null) });
}
if (HA) { setTimeout(() => haTick().catch(e => console.error("Home Assistant:", e.message)), 8000); setInterval(() => haTick().catch(e => console.error("Home Assistant:", e.message)), 60 * 1000); }

// ---------- signing in from the kitchen page (no terminal needed; still by hand) ----------
// Tesco: opens the bot's sign-in window and screen sharing (VNC, port 5900); you sign in yourself, then tap Done.
// Sainsbury's: a link to Sainsbury's own sign-in page; you paste back the address it ends on.
let tescoLogin = null;
async function signinStart(req) {
  const sh = shop();
  if (sh.id === "sainsburys") {
    const r = await run(...shopCmd(["signin-url"]));
    if (r.code !== 0) return [502, { error: (r.err || r.out).trim().split("\n").at(-1) || "couldn't start the sign-in" }];
    return [200, { kind: "sainsburys", url: JSON.parse(r.out).url }];
  }
  if (!fs.existsSync("/root/.basketeer/vncpass")) return [409, { error: HA ? "Set a screen sharing password first: in Home Assistant, Settings > Apps > Kitchen grocery bot > Configuration > vnc_password, then restart the app." : "Set a screen sharing password first: docker exec -it grocery-bot sh /app/tesco-signin.sh password" }];
  if (running) return [409, { error: "the bot is busy, try again in a minute" }];
  if (!tescoLogin) {
    await ensureDisplay();
    const p = spawn("sh", [APP + "tesco-signin.sh", "login"], { cwd: APP, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    tescoLogin = { p, out: "", started: Date.now() };
    p.stdout.on("data", d => { if (tescoLogin) tescoLogin.out = (tescoLogin.out + d).slice(-2000); });
    p.stderr.on("data", d => { if (tescoLogin) tescoLogin.out = (tescoLogin.out + d).slice(-2000); });
    p.on("close", () => { tescoLogin = null; });
    setTimeout(() => { if (tescoLogin && tescoLogin.p === p) { p.kill(); } }, 20 * 60e3);   // give up after 20 minutes
  }
  const host = (await kitchenUrl() ? new URL(await kitchenUrl()).hostname : null) || String(req.headers.host || "").split(":")[0] || "THIS-COMPUTER";
  return [200, { kind: "tesco", vnc: `vnc://${host}:5900`, host }];
}
async function signinFinish(body) {
  const sh = shop();
  if (sh.id === "sainsburys") {
    const addr = String(body.redirect || "").trim().slice(0, 4000);
    const r = await run(...shopCmd(["signin-finish", addr]));
    if (r.code !== 0) return [400, { error: (r.err || r.out).trim().split("\n").at(-1) }];
    return [200, await signinCheck("signed in")];
  }
  if (!tescoLogin) return [409, { error: "no sign-in is open: tap Sign in first" }];
  const p = tescoLogin.p;
  try { p.stdin.write("\n"); } catch { /* already closed */ }
  await new Promise(res => { const t = setTimeout(res, 60000); p.on("close", () => { clearTimeout(t); res(); }); });
  return [200, await signinCheck("signed in")];
}

// ---------- moving the bot: import from the old one, download a backup ----------
const IMPORT_OK = /^(\.\/)?(data\/|basketeer\/|sainsburys\/|config\.json$|data$|basketeer$|sainsburys$|\.\/?$)/;
async function importBundle(req) {
  if (running) return [409, { error: "the bot is busy, try again in a minute" }];
  const tmp = "/tmp/kitchen-import.tgz", dir = "/tmp/kitchen-import";
  fs.rmSync(tmp, { force: true }); fs.rmSync(dir, { recursive: true, force: true });
  let size = 0;
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(tmp);
    req.on("data", d => { size += d.length; if (size > 700e6) { req.destroy(); reject(new Error("that file is too big")); } else out.write(d); });
    req.on("end", () => out.end(resolve)); req.on("error", reject);
  });
  const list = await run("tar", ["-tzf", tmp]);
  if (list.code !== 0) return [400, { error: "that isn't a .tgz backup from the bot" }];
  const names = list.out.split("\n").filter(Boolean);
  if (!names.length || names.some(n => n.startsWith("/") || n.includes("..") || !IMPORT_OK.test(n))) return [400, { error: "that file has things in it the bot doesn't know, so nothing was imported" }];
  fs.mkdirSync(dir, { recursive: true });
  const x = await run("tar", ["-xzf", tmp, "-C", dir, "--no-same-owner"]);
  if (x.code !== 0) return [400, { error: "couldn't unpack it" }];
  await run("find", [dir, "!", "-type", "f", "!", "-type", "d", "-delete"]);   // links and other odd files never come across (Chrome's lock links get remade)
  fs.rmSync(dir + "/basketeer/tesco-creds.txt", { force: true });               // a saved Tesco password never comes across (the sign-in is by hand)
  const got = [];
  const copy = async (from, to) => { if (!fs.existsSync(from)) return; fs.mkdirSync(to, { recursive: true }); const c = await run("cp", ["-a", from + "/.", to + "/"]); if (c.code === 0) got.push(from.split("/").pop()); };
  await copy(dir + "/data", DATA.replace(/\/$/, ""));
  fs.mkdirSync("/root/.basketeer", { recursive: true });
  await copy(dir + "/basketeer", fs.realpathSync("/root/.basketeer"));
  if (fs.existsSync(dir + "/sainsburys")) { fs.mkdirSync("/root/.config/pysainsburys", { recursive: true }); await copy(dir + "/sainsburys", fs.realpathSync("/root/.config/pysainsburys")); }
  if (fs.existsSync(dir + "/config.json")) { try { JSON.parse(fs.readFileSync(dir + "/config.json", "utf8")); fs.writeFileSync(APP + "config.json", fs.readFileSync(dir + "/config.json")); got.push("config.json"); } catch { /* not valid JSON: keep ours */ } }
  fs.rmSync(tmp, { force: true }); fs.rmSync(dir, { recursive: true, force: true });
  try { buildReceipt(); } catch { /* no week yet */ }
  return [200, { ok: true, imported: got }];
}
async function exportBundle(res, withSignin) {
  // data/ and config.json (and, if asked, the sign-ins), in the same layout /api/import takes
  const args = ["-czhf", "-", "--exclude=*.tmp", "--exclude=Singleton*", "--exclude=*Cache*", "-C", APP, "data", "config.json"];
  if (withSignin) {
    args.push("--transform=s,^\\.basketeer,basketeer,", "--transform=s,^pysainsburys,sainsburys,", "-C", "/root", ".basketeer");
    if (fs.existsSync("/root/.config/pysainsburys")) args.push("-C", "/root/.config", "pysainsburys");
  }
  const p = spawn("tar", args, { cwd: APP });
  res.writeHead(200, { "content-type": "application/gzip", "content-disposition": `attachment; filename="kitchen-bot-backup-${londonToday()}.tgz"`, "cache-control": "no-store" });
  p.stdout.pipe(res);
  p.on("error", () => res.end());
}

// what the Settings page reads (also sent back after every change)
function settingsView() {
  const c = cfg(), sh = shop();
  return { ...settings(), ha: HA, ha_notify: haNotifyReady(), budget_food: r2(c.weekly_budget_gbp - c.extras_allowance_gbp), budget_extras: c.extras_allowance_gbp, shop: { id: sh.id, name: sh.name, card: sh.card, signin: sh.signin },
    diet_list: Object.entries(DIETS).map(([k, d]) => ({ key: k, name: d.name, strict: !!d.strict })), spice_list: SPICE.map(x => x.name) };
}
function settingsUpdate(body) {
  const s = settings(), out = {};
  const time = (v, lo, hi) => { const m = hhmmToMins(v); return m != null && m >= lo && m <= hi ? String(v).padStart(5, "0") : undefined; };
  if (body.tea_time !== undefined) { const t = time(body.tea_time, 11 * 60, 22 * 60); if (!t) return [400, { error: "tea time must be between 11:00 and 22:00" }]; out.tea_time = t; }
  if (body.checkout_time !== undefined) { const t = time(body.checkout_time, 12 * 60, 23 * 60 + 30); if (!t) return [400, { error: "reminder time must be between 12:00 and 23:30" }]; out.checkout_time = t; }
  if (body.vote_time !== undefined) { const t = time(body.vote_time, 7 * 60, 21 * 60); if (!t) return [400, { error: "the Saturday reminder must be between 07:00 and 21:00" }]; out.vote_time = t; }
  if (body.freezer_time !== undefined) { const t = time(body.freezer_time, 12 * 60, 23 * 60); if (!t) return [400, { error: "reminder time must be between 12:00 and 23:00" }]; out.freezer_time = t; }
  for (const k of ["start_nudge", "freezer_reminder", "alexa_timers", "checkout_reminder", "push_start", "push_delivery", "push_vote", "waste_check", "signin_check", "price_watch"]) if (body[k] !== undefined) out[k] = !!body[k];
  if (body.signin_time !== undefined) { const t = time(body.signin_time, 6 * 60, 22 * 60); if (!t) return [400, { error: "the sign-in check must be between 06:00 and 22:00" }]; out.signin_time = t; }
  // AI (beta): which company, which model (remembered per company), and the local AI's address
  if (body.ai_provider !== undefined) { if (!AI_PROVIDERS[body.ai_provider]) return [400, { error: "unknown AI provider" }]; out.ai_provider = body.ai_provider; }
  if (body.ai_model !== undefined) {
    const m = String(body.ai_model || "").trim();
    if (m && !/^[\w.:/@+-]{1,100}$/.test(m)) return [400, { error: "that doesn't look like a model name" }];
    const prov = out.ai_provider || s.ai_provider || "openai";
    out.ai_models = { ...(s.ai_models || {}) }; if (m) out.ai_models[prov] = m; else delete out.ai_models[prov];
  }
  if (body.ai_local_url !== undefined) {
    const u = String(body.ai_local_url || "").trim();
    if (u && !/^https?:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(u)) return [400, { error: "local AI address should look like http://192.168.1.30:11434/v1" }];
    out.ai_local_url = u;
  }
  if (body.allergies !== undefined) {
    if (!Array.isArray(body.allergies) || body.allergies.some(k => !ALLERGENS[k])) return [400, { error: "unknown allergen" }];
    out.allergies = [...new Set(body.allergies)];
  }
  if (body.allergy_other !== undefined) out.allergy_other = String(body.allergy_other || "").replace(/[^\w ,;'-]/g, "").slice(0, 200);
  if (body.pictures !== undefined) out.pictures = !!body.pictures;
  if (body.step_pictures !== undefined) out.step_pictures = !!body.step_pictures;
  if (body.carbs !== undefined) out.carbs = !!body.carbs;
  // breakfast and lunch (off unless switched on), freezer ideas, and the look
  for (const k of ["breakfast", "lunch", "bf_quick", "bf_fryup", "lunch_quick", "lunch_healthy", "freezer_ideas"]) if (body[k] !== undefined) out[k] = !!body[k];
  if (body.fryup_days !== undefined) {
    if (!Array.isArray(body.fryup_days) || body.fryup_days.some(d => !DAYS.includes(d))) return [400, { error: "fry-up days: Mon to Sun" }];
    out.fryup_days = DAYS.filter(d => body.fryup_days.includes(d));
  }
  if (body.lunch_days !== undefined) { if (!["every", "weekdays", "weekend"].includes(body.lunch_days)) return [400, { error: "lunch days: every, weekdays or weekend" }]; out.lunch_days = body.lunch_days; }
  if (body.breakfast_budget_gbp !== undefined) { const n = Math.round(Number(body.breakfast_budget_gbp)); if (!(n >= 3 && n <= 60)) return [400, { error: "breakfast budget must be £3-£60" }]; out.breakfast_budget_gbp = n; }
  if (body.lunch_budget_gbp !== undefined) { const n = Math.round(Number(body.lunch_budget_gbp)); if (!(n >= 5 && n <= 100)) return [400, { error: "lunch budget must be £5-£100" }]; out.lunch_budget_gbp = n; }
  if (body.appliance !== undefined) { if (!APPLIANCES.includes(body.appliance)) return [400, { error: "cook with: oven, airfryer or both" }]; out.appliance = body.appliance; }
  if (body.look !== undefined) { if (!["photo", "midnight", "sunny", "classic"].includes(body.look)) return [400, { error: "look: photo, midnight, sunny or classic" }]; out.look = body.look; }
  if (body.brands !== undefined) { if (!["branded", "mixed", "saver"].includes(body.brands)) return [400, { error: "brands: branded, mixed or saver" }]; out.brands = body.brands; }
  if (body.diets !== undefined) {
    if (!Array.isArray(body.diets) || body.diets.some(k => !DIETS[k])) return [400, { error: "unknown diet" }];
    out.diets = [...new Set(body.diets)].slice(0, 8);
  }
  if (body.spice !== undefined) {
    if (body.spice !== null && !(Number.isInteger(body.spice) && SPICE[body.spice])) return [400, { error: "spice: 0 (none) to 4 (extra hot), or null" }];
    out.spice = body.spice;
  }
  if (body.pic_quality !== undefined) { if (!["low", "medium", "high"].includes(body.pic_quality)) return [400, { error: "picture quality: low, medium or high" }]; out.pic_quality = body.pic_quality; }
  if (body.pic_provider !== undefined) { if (body.pic_provider !== "auto" && !PIC_PROVIDERS[body.pic_provider]) return [400, { error: "pictures: auto, openai, gemini, openrouter or local" }]; out.pic_provider = body.pic_provider; }
  if (body.pic_model !== undefined) {                    // remembered per picture company
    const m = String(body.pic_model || "").trim();
    if (m && !/^[\w.:/@+-]{1,80}$/.test(m)) return [400, { error: "that doesn't look like a model name" }];
    const pid = picConfig({ ...s, ...out }).id;
    if (!pid) return [400, { error: "no picture company to set a model for yet" }];
    out.pic_models = { ...(s.pic_models || {}) }; if (m) out.pic_models[pid] = m; else delete out.pic_models[pid];
  }
  if (body.drinks_per_week !== undefined) { const n = Math.round(Number(body.drinks_per_week)); if (!(n >= 0 && n <= 6)) return [400, { error: "drinks a week must be 0 to 6" }]; out.drinks_per_week = n; }
  if (body.regular_away !== undefined) {
    if (!body.regular_away || typeof body.regular_away !== "object") return [400, { error: "regular nights must be a list of days" }];
    const reg = { ...(s.regular_away || {}) };
    for (const [d, m] of Object.entries(body.regular_away)) {
      if (!DAYS.includes(d) || (m && !AWAY_MODES.includes(m))) return [400, { error: "regular nights: day Mon-Sun, cook, takeaway or out" }];
      if (!m || m === "cook") delete reg[d]; else reg[d] = m;
    }
    out.regular_away = reg;
  }
  if (body.food_budget_gbp !== undefined) { const n = Math.round(Number(body.food_budget_gbp)); if (!(n >= 40 && n <= 250)) return [400, { error: "food budget must be £40-£250" }]; out.food_budget_gbp = n; }
  if (body.extras_allowance_gbp !== undefined) { const n = Math.round(Number(body.extras_allowance_gbp)); if (!(n >= 0 && n <= 80)) return [400, { error: "snacks budget must be £0-£80" }]; out.extras_allowance_gbp = n; }
  const { updated, ...keep } = s;
  saveSettings({ ...keep, ...out });
  if ((out.pictures === true && s.pictures === false) || (out.step_pictures === true && s.step_pictures === false)) afterRecipes().catch(() => {});
  if (out.appliance && out.appliance !== (s.appliance || "oven")) {      // oven / air fryer changed: tonight's and later recipes are rewritten for it
    run("node", ["recipes.mjs", "--appliance"]).then(r => { if (r.code !== 0) console.error("recipes for the new kitchen:", reason(r)); try { buildReceipt(); } catch { /* keep */ } }).catch(() => {});
  }
  try { buildReceipt(); } catch { /* no week yet */ }
  return [200, settingsView()];
}

function readBody(req) {
  return new Promise(resolve => {
    let b = "";
    req.on("data", d => { b += d; if (b.length > 1e5) req.destroy(); });
    req.on("end", () => { try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({}); } });
  });
}

http.createServer(async (req, res) => {
  // inside Home Assistant (ingress) the page lives under /api/hassio_ingress/<token>/: pictures get that path in front
  const ING = /^\/api\/hassio_ingress\/[A-Za-z0-9_-]{8,200}$/.test(String(req.headers["x-ingress-path"] || "")) ? String(req.headers["x-ingress-path"]) : "";
  const send = (code, obj) => {
    let body = JSON.stringify(obj);
    if (ING) body = body.replace(/"\/(meal-pics|step-pics|photos)\//g, `"${ING}/$1/`);
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(body);
  };
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  const lan = PRIVATE.test(req.socket.remoteAddress || "");

  // ---- open to the home network (kitchen page, Home Assistant sensors) ----
  if (p === "/health") return send(200, { ok: true, version: VERSION, shop: shop().id, running, task: running ? job.task : null });
  if (req.method === "GET" && /^\/step-pics\/[a-z0-9-]{1,90}\.(jpg|png|webp)$/.test(p)) {
    const file = p.slice(11), type = file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : "image/jpeg";
    try { const b = fs.readFileSync(DATA + "step-pics/" + file); res.writeHead(200, { "content-type": type, "cache-control": "public, max-age=604800" }); return res.end(b); }
    catch { return send(404, { error: "no picture" }); }
  }
  if (req.method === "GET" && /^\/meal-pics\/[a-z0-9-]{1,90}\.(jpg|png|webp)$/.test(p)) {
    const file = p.slice(11), type = file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : "image/jpeg";
    try { const b = fs.readFileSync(DATA + "meal-pics/" + file); res.writeHead(200, { "content-type": type, "cache-control": "public, max-age=604800" }); return res.end(b); }
    catch { return send(404, { error: "no picture" }); }
  }
  if (p === "/api/version") {               // the kitchen page reloads itself when this changes (after an update)
    let page = 0; try { page = Math.round(fs.statSync(APP + "public/kitchen.html").mtimeMs); } catch { /* missing */ }
    return send(200, { page });
  }
  if (req.method === "GET" && (p === "/" || p === "/kitchen" || p === "/kitchen.html")) {
    try {
      const html = fs.readFileSync(APP + "public/kitchen.html", "utf8").replace("<head>", `<head><base href="${ING}/"><script>window.KBASE=${JSON.stringify(ING)};</script>`);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); return res.end(html);
    }
    catch { return send(500, { error: "kitchen page missing" }); }
  }
  if (req.method === "GET" && p === "/sw.js") {           // the Kitchen app's notifications worker
    try { res.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" }); return res.end(fs.readFileSync(APP + "public/sw.js")); }
    catch { return send(404, { error: "not found" }); }
  }
  if (req.method === "GET" && p === "/api/push/key") return send(200, { publicKey: vapidKeys().publicKey, phones: subscriptions().length });
  if (req.method === "POST" && ["/api/push/subscribe", "/api/push/unsubscribe", "/api/push/test"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    const body = await readBody(req);
    if (p === "/api/push/subscribe") {
      try { return send(200, { ok: true, phones: addSubscription(body.subscription, body.label, req.headers.origin) }); }
      catch (e) { return send(400, { error: e.message }); }
    }
    if (p === "/api/push/unsubscribe") return send(200, { ok: true, removed: removeSubscription(String(body.endpoint || "")) });
    const r = await sendPush({ title: "Kitchen notifications are on", body: "This is what they'll look like: time to start tea, the delivery, and Saturday's vote.", url: "/kitchen?app=1", tag: "test" });
    return send(r.sent ? 200 : r.phones ? 502 : 409, r.sent ? { ok: true, ...r } : { error: r.phones ? "the push service didn't accept it (see the bot's logs)" : "no phone has turned notifications on yet", ...r });
  }
  if (req.method === "GET" && /^\/fonts\/(lora|poppins-(regular|medium|bold))\.ttf$/.test(p)) {   // the looks' fonts (Settings → Appearance)
    try { res.writeHead(200, { "content-type": "font/ttf", "cache-control": "public, max-age=2592000" }); return res.end(fs.readFileSync(APP + "public" + p)); }
    catch { return send(404, { error: "not found" }); }
  }
  if (req.method === "GET" && ASSETS[p]) {
    const file = p === "/apple-touch-icon.png" ? "icon-180.png" : p.slice(1);
    try { res.writeHead(200, { "content-type": ASSETS[p], "cache-control": "public, max-age=86400" }); return res.end(fs.readFileSync(APP + "public/" + file)); }
    catch { return send(404, { error: "not found" }); }
  }
  if (req.method === "GET" && p === "/api/receipt") {
    const r = readJSON(DATA + "receipt-latest.json");
    return r ? send(200, r) : send(404, { error: "no receipt yet" });
  }
  if (req.method === "GET" && p === "/api/job") return send(200, { running, ...job });
  if (req.method === "GET" && p === "/api/settings") return send(200, settingsView());
  if (req.method === "GET" && p === "/api/wishlist") return send(200, wishView());
  if (req.method === "GET" && p === "/api/unpack") { const [code, out] = unpackView(); return send(code, out); }
  if (req.method === "GET" && p === "/api/history") return send(200, historyView());
  if (req.method === "GET" && p === "/api/away") return send(200, awayView());
  if (req.method === "GET" && p === "/api/ai") {           // never sends the keys themselves
    const ai = aiConfig(), st = settings();
    const pc = picConfig(st);
    return send(200, { beta: true, provider: ai.id, name: ai.name, model: ai.model, local_url: st.ai_local_url || "", problem: aiReady(), usage: aiUsage(),
      pictures: { on: pc.on, chosen: pc.chosen, auto: pc.auto, provider: pc.id, name: pc.name, model: pc.model, default_model: pc.id ? PIC_PROVIDERS[pc.id].model : "", quality: pc.quality, key_env: pc.keyEnv, problem: pc.problem, busy: picsBusy,
        providers: Object.entries(PIC_PROVIDERS).map(([id, x]) => ({ id, name: x.name, key_env: x.keyEnv, key_set: x.keyEnv ? !!process.env[x.keyEnv] : true })) },
      providers: Object.entries(AI_PROVIDERS).map(([id, x]) => ({ id, name: x.name, key_env: x.keyEnv, key_set: x.keyEnv ? !!process.env[x.keyEnv] : true, keys_url: x.keysUrl, default_model: x.model, model: (st.ai_models || {})[id] || (id === "openai" ? cfg().openai_model : "") || x.model })) });
  }
  if (req.method === "GET" && p === "/api/ai/models") {
    if (!lan) return send(403, { error: "home network only" });
    const id = url.searchParams.get("provider") || aiConfig().id;
    if (!AI_PROVIDERS[id]) return send(400, { error: "unknown AI provider" });
    return send(200, await listModels(id));
  }
  if (req.method === "POST" && ["/api/signin/start", "/api/signin/finish", "/api/signin/cancel"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    if (p === "/api/signin/start") { const [code, out] = await signinStart(req); return send(code, out); }
    if (p === "/api/signin/cancel") { if (tescoLogin) tescoLogin.p.kill(); return send(200, { ok: true }); }
    const body = await readBody(req); const [code, out] = await signinFinish(body); return send(code, out);
  }
  if (req.method === "POST" && p === "/api/import") {
    if (!lan) return send(403, { error: "home network only" });
    try { const [code, out] = await importBundle(req); return send(code, out); } catch (e) { return send(400, { error: e.message }); }
  }
  if (req.method === "GET" && p === "/api/export") {
    if (!lan) return send(403, { error: "home network only" });
    return exportBundle(res, url.searchParams.get("signin") === "1");
  }
  if (req.method === "GET" && p === "/api/costs") { const out = buildCosts(); return send(out ? 200 : 404, out || { error: "no shop yet" }); }
  if (req.method === "GET" && p === "/api/signin") {             // the last check, if it was for the shop in use now
    const sh = shop(), last = readJSON(DATA + "signin.json", { state: null }) || {};
    return send(200, { ...((last.shop || "tesco") === sh.id ? last : { state: null }), shop: sh.id, name: sh.name, command: sh.signin });
  }
  if (req.method === "GET" && p === "/api/freezer") return send(200, { ...freezerView(), busy: freezerBusy });
  if (req.method === "GET" && p === "/api/prices/item") {
    const h = priceHistory(String(url.searchParams.get("sku") || "").replace(/[^\w-]/g, "").slice(0, 30));
    return h ? send(200, h) : send(404, { error: "no price history for that product yet" });
  }
  if (req.method === "GET" && p === "/api/prices") {
    const months = [];
    const d = new Date(londonToday() + "T12:00:00Z");
    for (let i = 0; i < 6; i++) { const m = monthSummary(d.toISOString().slice(0, 7)); if (m) months.push({ ...m, name: monthName(m.month) }); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); }
    return send(200, { ...(readJSON(DATA + "pricewatch-latest.json", {}) || {}), months, on: settings().price_watch !== false });
  }
  if (req.method === "GET" && /^\/photos\/\d{4}-\d{2}-\d{2}\.jpg$/.test(p)) {
    try { const b = fs.readFileSync(DATA + "photos/" + p.slice(8)); res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "public, max-age=604800" }); return res.end(b); }
    catch { return send(404, { error: "no photo" }); }
  }
  if (req.method === "POST" && p === "/api/meal-pic/redo") {       // "New picture" on a dinner
    if (!lan) return send(403, { error: "home network only" });
    const body = await readBody(req);
    const r = readJSON(DATA + "receipt-latest.json");
    const m = r && (r.meals || []).find(x => x.date === String(body.date || ""));
    if (!m || m.away) return send(400, { error: "that dinner isn't in this week's plan" });
    { const pcx = picConfig(); if (pcx.problem) return send(400, { error: pcx.problem }); }
    if (picsBusy) return send(409, { error: "already making pictures, try again in a minute" });
    picsBusy = true;
    const mp = await run("node", ["mealpics.mjs", "--redo", m.name]);
    picsBusy = false;
    try { buildReceipt(); } catch { /* keep */ }
    if (mp.code !== 0) return send(502, { error: "couldn't make a picture: " + (mp.err || mp.out || "").trim().split("\n").at(-1).slice(0, 200) });
    const out = readJSON(DATA + "receipt-latest.json");
    return send(200, { ok: true, picture: ((out.meals || []).find(x => x.date === m.date) || {}).picture || null });
  }
  if (req.method === "POST" && p === "/api/ai/test") {
    if (!lan) return send(403, { error: "home network only" });
    try { return send(200, await testAI()); } catch (e) { return send(502, { error: e.message.slice(0, 300) }); }
  }
  if (req.method === "POST" && ["/api/away", "/api/signin/check", "/api/waste/keep"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    const body = await readBody(req);
    if (p === "/api/away") { const [code, out] = awayUpdate(body); return send(code, out); }
    if (p === "/api/signin/check") { const r = await signinCheck("by hand"); return send(r.state === "busy" ? 409 : 200, r.state === "busy" ? { error: "the bot is busy, try again in a minute" } : r); }
    // put something the waste check took out back in the basket
    const r = readJSON(DATA + "receipt-latest.json"), term = String(body.term || "").slice(0, 80);
    if (!r || !(r.waste || []).some(w => w.term === term)) return send(400, { error: "that isn't on the waste check list" });
    const k = readJSON(DATA + "waste-keep.json", {});
    const terms = k.week === r.week_start ? k.terms || [] : [];
    writeJSON(DATA + "waste-keep.json", { week: r.week_start, terms: [...new Set([...terms, term])] });
    scheduleEssSync(800);
    return send(200, { ok: true, reason: essTarget().reason });
  }
  if (req.method === "POST" && (p === "/api/cupboard/scan" || p === "/api/cupboard/place")) {
    if (!lan) return send(403, { error: "home network only" });
    const [code, out] = p === "/api/cupboard/scan" ? await cupboardScan(req) : cupboardPlace(await readBody(req));
    if (p === "/api/cupboard/place" && code === 200 && isFreezer(out.place)) freezerRefresh().catch(() => {});   // new freezer list: new ideas
    return send(code, out);
  }
  if (req.method === "POST" && p === "/api/photo") {
    if (!lan) return send(403, { error: "home network only" });
    const date = resolveDate(url.searchParams.get("date"));
    if (!url.searchParams.get("date") || !date) return send(400, { error: "need date" });
    const [code, out] = await savePhoto(req, date);
    return send(code, out);
  }
  if (req.method === "GET" && p === "/api/cook/remote") {
    const after = Number(url.searchParams.get("after"));
    const fresh = cookRemote.id > after && Date.now() - cookRemote.at < 20000;
    return send(200, { id: cookRemote.id, command: fresh ? cookRemote.command : null });
  }
  if (req.method === "GET" && p === "/api/cupboard") return send(200, cupboard());
  if (req.method === "GET" && p === "/api/essentials") return send(200, essView());
  if (req.method === "GET" && p === "/api/recipe") {
    const date = resolveDate(url.searchParams.get("date") || url.searchParams.get("day"));
    if (!date) return send(400, { error: "need date or day" });
    const [code, body] = recipeFor(date);
    return send(code, body);
  }
  if (req.method === "POST" && p === "/api/recipe/make") {
    if (!lan) return send(403, { error: "home network only" });
    const body = await readBody(req);
    const date = resolveDate(body.date || body.day);
    if (!date) return send(400, { error: "need date or day" });
    const [code, out] = await makeRecipe(date, !!body.force);
    return send(code, out);
  }
  if (req.method === "GET" && p === "/api/essentials/search") {
    if (!lan) return send(403, { error: "home network only" });
    const [code, body] = await essSearch(url.searchParams.get("q"));
    return send(code, body);
  }
  if (req.method === "POST" && ["/api/essentials/add", "/api/essentials/pick", "/api/essentials/button"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    const body = await readBody(req);
    const [code, out] = p.endsWith("/add") ? essAdd(body) : p.endsWith("/pick") ? essPick(body) : essButton(body);
    return send(code, out);
  }
  if (req.method === "POST" && ["/api/settings", "/api/cook/remote", "/api/alexa/timer", "/api/alexa/timer/cancel", "/api/wishlist", "/api/move", "/api/unpack", "/api/carry", "/api/skip", "/api/daymeals/plan", "/api/freezer/ideas"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    const body = await readBody(req);
    if (p === "/api/daymeals/plan") {
      if (running) return send(409, { error: "the bot is busy, try again in a minute" });
      dayMealsNow();
      return send(202, { started: true });
    }
    if (p === "/api/freezer/ideas") {
      if (settings().freezer_ideas === false) return send(409, { error: "freezer ideas are switched off in Settings" });
      if (!freezerItems().length) return send(409, { error: "take a photo of the freezer first" });
      await freezerRefresh();
      return send(200, { ...freezerView(), busy: freezerBusy });
    }
    if (p === "/api/skip") {                    // "Skip this week" on the kitchen page: empties the basket (the same as Home Assistant's Skip button)
      if (body.confirm !== true) return send(400, { error: "send confirm: true to empty the basket" });
      const r = await skip();
      try { buildReceipt(); } catch { /* keep */ }
      return send(r.ok ? 200 : r.msg === "busy" ? 409 : 502, r.ok ? r : { error: r.msg === "busy" ? "the bot is busy, try again in a minute" : `couldn't empty the ${SN()} basket`, ...r });
    }
    if (p === "/api/unpack") { const [code, out] = unpackUpdate(body); return send(code, out); }
    if (p === "/api/carry") { const [code, out] = carryUpdate(body); return send(code, out); }
    if (p === "/api/wishlist") { const [code, out] = wishUpdate(body); return send(code, out); }
    if (p === "/api/move") {
      if (running) return send(409, { error: "busy, try again in a minute", task: job.task });
      if (!body.from || !body.to) return send(400, { error: "need from and to" });
      const [code, out] = await moveMeal(resolveDate(body.from), resolveDate(body.to));
      return send(code, out);
    }
    if (p === "/api/settings") { const [code, out] = settingsUpdate(body); return send(code, out); }
    if (p === "/api/cook/remote") {
      if (!COOK_COMMANDS.includes(body.command)) return send(400, { error: "command must be one of " + COOK_COMMANDS.join(", ") });
      cookRemote = { id: cookRemote.id + 1, command: body.command, at: Date.now() };
      return send(200, { ok: true, id: cookRemote.id });
    }
    if (!settings().alexa_timers) return send(200, { ok: false, off: true });
    if (!KHOOK && !haEchoReady()) return send(200, { ok: false, error: HA ? "Kitchen Echo not set: add echo_speak_entity in the app's Configuration" : "Home Assistant webhook not set" });
    if (p === "/api/alexa/timer") {
      const minutes = Math.round(Number(body.minutes));
      if (!(minutes >= 1 && minutes <= 240)) return send(400, { error: "minutes must be 1-240" });
      return send(200, { ok: await kitchenHook({ action: "timer", minutes, label: timerLabel(body.label) }) });
    }
    return send(200, { ok: await kitchenHook({ action: "cancel_timer", label: timerLabel(body.label) }) });
  }
  if (req.method === "POST" && ["/api/cupboard", "/api/rate", "/api/swap"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    const body = await readBody(req);
    if (p === "/api/cupboard") { const out = cupboardUpdate(body); try { buildReceipt(); } catch {} return send(200, out); }
    if (p === "/api/rate") {
      const date = resolveDate(body.date || body.day);
      const kids = body.who === "kids";
      const ok = kids ? ["yum", "ok", "yuck", "clear"] : ["up", "down", "clear"];
      if (!date || !ok.includes(body.vote)) return send(400, { error: `need date (or day) and vote ${ok.join("/")}` });
      return send(200, rate(date, body.vote, kids ? "kids" : "adults"));
    }
    if (p === "/api/swap") {
      if (running) return send(409, { error: "busy", task: job.task });
      const date = resolveDate(body.date || body.day);
      const r = readJSON(DATA + "receipt-latest.json");
      if (!r) return send(404, { error: "no receipt yet" });
      if (!["basket", "list"].includes(r.status)) return send(409, { error: `already ordered - change it in ${shop().site} instead` });
      const day = date && dayForDate(r.week_start, date);
      if (!day) return send(400, { error: "that day is not in this week's plan" });
      swapMeal(day);
      return send(202, { started: true, day, date });
    }
  }

  // ---- token required (Home Assistant) ----
  if (!TOKEN || req.headers["x-token"] !== TOKEN) return send(401, { error: "bad token" });
  if (req.method === "GET" && p === "/status") return send(200, { running, last, job });
  if (req.method === "GET" && p === "/use-preview") {
    try { return send(200, { menu: plan().meals.map(x => x.name), use: buildUse(plan(), preview()) }); }
    catch (e) { return send(500, { error: e.message }); }
  }
  if (req.method === "POST" && p === "/run-weekly") {
    if (running) return send(409, { error: "already running" });
    weekly();
    return send(202, { started: true });
  }
  if (req.method === "POST" && p === "/skip") { skip().then(r => send(200, r)); return; }
  if (req.method === "POST" && p === "/api/order/refresh") {
    if (running) return send(409, { error: "busy" });
    const [code, info] = await orderRefresh();
    return send(code, info);
  }
  send(404, { error: "not found" });
}).listen(PORT, () => console.log("grocery-bot listening on " + PORT));
