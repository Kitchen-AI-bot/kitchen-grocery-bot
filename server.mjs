// server.mjs (v2) - the grocery bot's web API, kitchen page and weekly run.
import {dinners,menuStyles,ideaConflict} from "./dinner-ideas.mjs";
import {eligible,reserveEvening} from "./reserve.mjs";
import {sundayState} from "./sunday.mjs";
import http from "node:http";
import fs from "node:fs";
import { spawn } from "node:child_process";
import {
  allergyList, allergyHits, dietList, dietCheckers, dietNeedsHits,
  cfg, readJSON, writeJSON, DATA, APP, DAYS, DAY_NAMES, londonToday, dayForDate, addDays, ratings, cupboard, shortName, r2,
  essentials, saveEssentials, essentialsPromote, ESSENTIAL_GROUPS, clubcardInfo, effectiveUnit, productImage,
  settings, saveSettings, londonClock, hhmmToMins, minsToHHMM, wishlist, saveWishlist, ratingLists,
  awayFor, withGuests, AWAY_MODES, headcount, nextWeekStart, dateForDay, THEMES, ALLERGENS, ALLERGEN_KEYS, mealPicKey,
  shop, shopCmd, essProduct, DIETS, SPICE, keySteps, stepPicKey, APPLIANCES,
  weekDelivery, deliveryMoved, dinnerHeadcount, planConfig, mealMinutes, AWAY_NAMES,
} from "./lib.mjs";
import { execFile } from "node:child_process";
import { fillSlot, deliveryOptions } from "./slot.mjs";
import { relayout, remapPreview, remapRecipes } from "./reshuffle.mjs";
import { VERSION } from "./version.mjs";
import { runPriceWatch, monthSummary, monthName, priceHistory } from "./pricewatch.mjs";
import { dayMealsOn } from "./daymeals.mjs";
import { monthlyReport, autoMonthlyBudget } from "./report.mjs";
import { useByView, useByUpdate, useByNudge } from "./useby.mjs";
import { cookNowView, cookNowIdeas, cookNowRecipe } from "./cooknow.mjs";
import { cookbook, importLink, importPhoto, importText, removeRecipe, findRecipe, asCookRecipe, siteRecipe, servesNumber, recipeFlags, SITES } from "./cookbook.mjs";
import { kidsView, kidsUpdate } from "./kids.mjs";
import { compareView, compareMessage } from "./pricecompare.mjs";
import { christmasView, christmasSetup, christmasAdd, planChristmas, christmasError, christmasDue, christmasEve } from "./christmas.mjs";
import { freezerView, isFreezer, freezerItems, freezerSig } from "./freezer.mjs";
import { AI_PROVIDERS, aiConfig, aiReady, aiUsage, listModels, testAI, picConfig, PIC_PROVIDERS } from "./ai.mjs";
import { buildReceipt } from "./receipt.mjs";
import { quantities, includeManual } from "./basket.mjs";
import { basketProof, problemText } from "./mealcheck.mjs";
import { KIDS_TEAS, KIDS_TEA_NAMES, KIDS_LUNCHES, KIDS_LUNCH_NAMES, kidsTeaDays, kidsLunchDays, pickKidsTeas, kidsTeaOptions } from "./kidstea.mjs";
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
// Tesco vs Sainsbury's (Settings → Shopping checks): the same basket priced at the other shop. It only tells you.
let compareBusy = false;
async function priceCompare(tell) {
  if (compareBusy) return { busy: true };
  compareBusy = true;
  try {
    const c = await run("node", ["pricecompare.mjs"]);
    if (c.code !== 0) { console.error("price check:", reason(c)); return { ok: false }; }
    const v = compareView(), msg = tell && v && v.at && Date.now() - Date.parse(v.at) < 10 * 60e3 ? compareMessage(v) : null;
    if (msg) await phoneNotify({ title: msg.title, body: msg.body, url: "/kitchen?app=1&view=more", tag: "compare-" + v.week }).catch(() => {});
    return { ok: true };
  } finally { compareBusy = false; }
}
// Christmas dinner: the plan is written in the background (it takes a minute); the kitchen Echo reads out each step on the day
let xmasBusy = false;
function christmasPlanNow() {
  if (xmasBusy) return false;
  xmasBusy = true;
  planChristmas().catch(e => { console.error("christmas:", e.message); christmasError("Couldn't plan it: " + e.message); }).finally(() => { xmasBusy = false; });
  return true;
}
setInterval(async () => {
  try {
    const now = londonClock();
    for (const t of christmasDue(now.date, now.mins)) {
      const msg = `Christmas dinner: ${t.text}`;
      if (KHOOK || haEchoReady()) await kitchenHook({ action: "say", message: msg.slice(0, 400) }); else if (hasSubscriptions()) await sendPush({ title: "Christmas dinner", body: t.text.slice(0, 200), url: "/kitchen?app=1", tag: "xmas-" + t.id });
    }
    if (now.mins >= 17 * 60 && now.mins <= 20 * 60) { const eve = christmasEve(now.date); if (eve) await phoneNotify({ title: eve.title, body: eve.body, url: "/kitchen?app=1" }); }
  } catch (e) { console.error("christmas reminders:", e.message); }
}, 30 * 1000);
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

const sundayPath=DATA+"sunday-start.json";
function scheduleInfo(){
  return sundayState(londonClock(),settings(),readJSON(sundayPath),readJSON(DATA+"receipt-latest.json"));
}
function backupTick(){
  if(HA || running || !settings().sunday_backup)return;
  if(scheduleInfo().due) weekly().catch(e=>console.error("Weekly fallback:",e.message));
}
if(!HA)setInterval(()=>{try{backupTick();}catch(e){console.error("Weekly fallback:",e.message);}},60000);

async function weekly(resume = false) {
  if (running) return;
  const sunday=scheduleInfo();
  if(sunday.sunday && !resume){
    if(sunday.paused || sunday.claimed) return;
    writeJSON(sundayPath,{week:sunday.week,started:new Date().toISOString()});
  }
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
    let pv;
    if (resume) {
      const saved = plan(), priced = preview();
      if (!saved?.meals?.length || saved.week_start !== nextWeekStart() ||
          priced?.week_start !== saved.week_start || priced.shop !== shop().id)
        return endJob(false, "No matching plan to resume for next week.");
      if (listMode) return endJob(false, "Basket filling is off in list mode.");
    } else {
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
      pv = await run("node", ["tesco.mjs"]);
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
    }
    const fill = listMode ? pv : await run("node", ["tesco.mjs", "--fill"]);
    if (fill.code !== 0) { endJob(false, "Basket fill failed. " + ((fill.err || "").split("\n").find(s=>s.startsWith("STOP:")) || "Check the basket and sign-in.")); return await fail("basket fill", fill, true); }
    await run("node", ["saveplan.mjs"]);
    const r = buildReceipt();
    const pl = plan(), pr = preview();
    await notify({
      status: "ok", total: r.totals.total, food: r.totals.food, extras: r.totals.extras, essentials: r.totals.essentials || 0, savings: r.totals.clubcard_savings,
      over_budget_by: r.totals.over_budget_by, week_start: r.week_start, mode: r.mode,
      menu: pl.meals.map(m => m.name), days: pl.meals.map(m => m.day), use: buildUse(pl, pr),
      notAdded: block(fill.out, "NOT ADDED"), notFound: (pr.missing || []).map(m => m.term), orderCheck: checkLines(),
      waste: wasteText(r), waste_saved: r.totals.waste_saved || 0,
    });
    await orderCheckAlert("weekly");
    let pw = null;
    try { pw = runPriceWatch(); } catch (e) { console.error("price watch skipped:", e.message); }
    try { await sundayHold(r,resume); } catch { console.error("Check Tesco for the slot status."); }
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
    if (settings().price_compare !== false) priceCompare(true).catch(e => console.error("price check:", e.message));
  } catch (e) {
    endJob(false, String(e).slice(0, 200));
    await notify({ status: "error", step: "server", detail: String(e).slice(0, 500) });
  }
}

async function swapMeal(day, opts = {}) {
  startJob(opts.recipe ? "recipe " + day : "swap " + day);
  const c = cfg();
  try {
    const before = plan()?.meals.find(m => m.day === day)?.name;
    await ensureDisplay();
    const op = await orderPlaced();
    if (op.placed) return endJob(false, `This week's order has already been placed, so change it in ${shop().site} instead.`);
    if (op.placed === null) return endJob(false, op.login ? needSignin() : `Couldn't check ${SN()} for an order, so nothing was changed. Try again in a minute.`);
    const sp = await run("node", ["planner.mjs", "--swap", day, ...(opts.recipe ? ["--recipe", opts.recipe] : opts.idea ? ["--idea", opts.idea] : [])]);
    if (sp.code !== 0) return endJob(false, (opts.recipe ? "Couldn't put that recipe in: " : "No replacement found: ") + (sp.err || "").trim().split("\n").at(-1));
    // Keep the original plan active until matching and basket checks succeed.
    const staged = DATA + "plan-idea.json";
    if (opts.idea && readJSON(staged)?.meals?.find(m => m.day === day)?.name !== opts.idea)
      return endJob(false, "The chosen dinner could not be matched.");
    const f = await run("node", ["tesco.mjs", ...(opts.idea ? ["--idea-plan"] : []), ...(c.fill_mode === "list" ? [] : ["--fill"])]);
    if (f.code !== 0) {
      const login = LOGIN.test((f.out || "") + (f.err || ""));
      return endJob(false, login ? needSignin() : "Basket update failed: " + (f.err || f.out).trim().split("\n").at(-1));
    }
    if (opts.idea) fs.renameSync(staged, DATA + "plan-latest.json");
    await run("node", ["saveplan.mjs"]);
    const r = buildReceipt();
    const after = r.meals.find(m => m.dow === day)?.name;
    await notify({ status: "swapped", day, from: before, to: after, total: r.totals.total, menu: r.meals.map(m => m.name), days: r.meals.map(m => m.dow), use: buildUse(plan(), preview()), orderCheck: checkLines() });
    await orderCheckAlert("swap");
    const rc = await run("node", ["recipes.mjs", "--day", day]);
    if (rc.code !== 0) console.error("recipe:", reason(rc));
    const im = await run("node", ["images.mjs"]);
    if (im.code !== 0) console.error("images:", reason(im));
    try { buildReceipt(); } catch { /* keep the receipt we have */ }
    endJob(true, `${DAY_NAMES[day]}: ${before} → ${after}`);
    afterRecipes().catch(e => console.error("after recipes:", e.message));
  } catch (e) { endJob(false, String(e).slice(0, 200)); }
}

// "Swap the whole menu": every dinner from today on is replaced, none of the old ones come back this week, and no two
// of the same kind (planner.mjs --full). What's been eaten, nights nobody cooks, and breakfast and lunch stay as they are.
async function swapMenu() {
  startJob("new menu");
  const c = cfg();
  try {
    await ensureDisplay();
    const op = await orderPlaced();
    if (op.placed) return endJob(false, `This week's order has already been placed, so change it in ${shop().site} instead.`);
    if (op.placed === null) return endJob(false, op.login ? needSignin() : `Couldn't check ${SN()} for an order, so nothing was changed. Try again in a minute.`);
    const sp = await run("node", ["planner.mjs", "--full"]);
    if (sp.code !== 0) return endJob(false, "No new menu this time, so nothing changed: " + reason(sp).split("\n").at(-1));
    const f = await run("node", ["tesco.mjs", ...(c.fill_mode === "list" ? [] : ["--fill"])]);
    if (f.code !== 0) {
      const login = LOGIN.test((f.out || "") + (f.err || ""));
      return endJob(false, login ? needSignin() : "Basket update failed: " + (f.err || f.out).trim().split("\n").at(-1));
    }
    await run("node", ["saveplan.mjs"]);
    let r = buildReceipt();
    const pl = plan(), pr = preview(), last = (pl.swaps || []).at(-1) || {};
    await notify({ status: "ok", full_swap: true, total: r.totals.total, food: r.totals.food, extras: r.totals.extras, essentials: r.totals.essentials || 0, savings: r.totals.clubcard_savings,
      over_budget_by: r.totals.over_budget_by, week_start: r.week_start, mode: r.mode, menu: pl.meals.map(m => m.name), days: pl.meals.map(m => m.day), use: buildUse(pl, pr),
      notAdded: block(f.out, "NOT ADDED"), notFound: (pr.missing || []).map(m => m.term), orderCheck: checkLines(), from: last.from || [], to: last.to || [] });
    await orderCheckAlert("new menu");
    const rc = await run("node", ["recipes.mjs"]);                  // recipes for the new dinners (the ones kept keep theirs)
    if (rc.code !== 0) console.error("recipes:", reason(rc));
    const im = await run("node", ["images.mjs"]);
    if (im.code !== 0) console.error("images:", reason(im));
    try { r = buildReceipt(); } catch { /* keep the receipt we have */ }
    endJob(true, `New menu: ${(last.to || []).join(", ")} · £${r.totals.total.toFixed(2)}`);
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
    if (r.code !== 0) {
      endJob(false, "Could not verify or clear the basket. Review it in the shop.");
      return { ok: false, msg: "Review the basket in the shop before skipping." };
    }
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

// ---------- Settings: the status checks at the top, and the setup checklist for new testers ----------
function settingsChecks() {
  const st = settings(), sh = shop(), c = cfg(), now = Date.now(), checks = [];
  const ago = iso => { const m = Math.round((now - Date.parse(iso)) / 60000); return !iso || !Number.isFinite(m) ? "never" : m < 2 ? "just now" : m < 90 ? `${m} minutes ago` : m < 36 * 60 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
  const add = (key, label, state, text, fix) => checks.push({ key, label, state, text, ...(fix ? { fix } : {}) });
  const r = readJSON(DATA + "receipt-latest.json");
  // the shop sign-in (Saturday's check, or the last basket fill)
  const si0 = readJSON(DATA + "signin.json", {}) || {}, si = (si0.shop || "tesco") === sh.id ? si0 : {};
  const filled = readJSON(DATA + "basket-latest.json"), filledAt = filled && filled.at;
  if (c.fill_mode === "list") add("signin", `${sh.name} sign-in`, "off", "List mode: the basket isn't used", null);
  else if (si.state === "expired" && !(filledAt && filledAt > (si.at || ""))) add("signin", `${sh.name} sign-in`, "bad", "Needs signing in again before the basket can change", { section: "signin", label: "Sign in" });
  else if (si.state === "ok" || filledAt) add("signin", `${sh.name} sign-in`, "ok", `Working (${si.state === "ok" && (!filledAt || si.at > filledAt) ? "checked" : "basket filled"} ${ago(si.state === "ok" && (!filledAt || si.at > filledAt) ? si.at : filledAt)})`, { section: "signin", label: "Check" });
  else add("signin", `${sh.name} sign-in`, "warn", "Not checked yet", { section: "signin", label: "Check" });
  // the AI
  const prob = aiReady(), ai = aiConfig(), u = aiUsage() || {};
  if (prob) add("ai", "AI", "bad", prob, { section: "ai", label: "Set up" });
  else if (u.last && u.last.ok === false) add("ai", "AI", "warn", `${ai.name}: the last job (${u.last.job || "?"}) failed ${ago(u.last.at)}`, { section: "ai", label: "Test" });
  else add("ai", "AI", "ok", `${ai.name} · ${ai.model}`, { section: "ai", label: "Change" });
  // this week's plan and order
  const monday = (() => { const t = londonToday(), dow = (new Date(t + "T12:00:00Z").getUTCDay() + 6) % 7; return addDays(t, -dow); })();
  const labels = { basket: "ready to check out", list: "shopping list", ordered: "ordered", delivered: "delivered" };
  const nice = d => `${Number(d.slice(8))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(d.slice(5, 7)) - 1]}`;
  if (!r || !r.week_start) add("plan", "This week's plan", "warn", "No week planned yet: it's planned on Sunday", null);
  else if (r.week_start >= monday) add("plan", "This week's plan", "ok", `Week of ${nice(r.week_start)}: ${labels[r.status] || r.status}`, { goto: "receipt", label: "Open" });
  else add("plan", "This week's plan", "warn", `The last plan was for the week of ${nice(r.week_start)}`, null);
  if (r && r.order_check && ["basket", "list"].includes(r.status)) {
    const n = (r.order_check.problems || []).length + ((r.order_check.proof && r.order_check.proof.short) || []).length;
    add("order", "Order check", n ? "warn" : "ok", n ? `${n} thing${n > 1 ? "s" : ""} missing from the order` : "Every dinner has what it needs", { goto: "receipt", label: n ? "Fix" : "See" });
  }
  // this week's delivery: moved in the shop's app?
  if (r && r.delivery && r.delivery.moved && ["ordered", "basket"].includes(r.status)) {
    const mv = deliveryMoved(r.week_start);
    if (mv) add("delivery", "Delivery", "ok", `Moved to ${slotText(mv)} this week (usually ${slotText({ date: dateForDay(r.week_start, (mv.usual || {}).weekday || "Mon"), ...(mv.usual || {}) }, true)})`, { goto: "week", label: "See the week" });
  } else if (st.delivery_watch === false && c.fill_mode !== "list") add("delivery", "Delivery", "off", `Not following slot changes made in the ${sh.name} app`, { section: "household", label: "Turn on" });
  // backups
  if (HA) add("backup", "Backups", "off", "Home Assistant's own backups cover the app", null);
  else if (st.backup_nightly === false) add("backup", "Backups", "off", "The nightly backup is off", { section: "backup", label: "Turn on" });
  else {
    const bv = backupView();
    if (!bv.folder) add("backup", "Backups", "warn", "No backups folder yet (one line in docker-compose.yml, see SETUP.md)", { section: "backup", label: "How" });
    else if (!bv.last_ok || now - Date.parse(bv.last_ok) > 2.2 * 864e5) add("backup", "Backups", "warn", bv.last_ok ? `The last backup was ${ago(bv.last_ok)}` : "No backup yet", { action: "backup", label: "Back up now" });
    else add("backup", "Backups", "ok", `Last backup ${ago(bv.last_ok)} (${bv.count} kept)`, { section: "backup", label: "Settings" });
  }
  // phone notifications
  if (haNotifyReady()) add("notify", "Phone notifications", "ok", "Through the Home Assistant app", { section: "push", label: "Choose" });
  else if (hasSubscriptions()) add("notify", "Phone notifications", "ok", `On (${subscriptions().length} phone${subscriptions().length > 1 ? "s" : ""})`, { section: "push", label: "Choose" });
  else if (HOOK) add("notify", "Phone notifications", "ok", "Through Home Assistant", { section: "push", label: "Choose" });
  else add("notify", "Phone notifications", "warn", "Not set up: you won't hear when the basket's ready", { section: "push", label: "Set up" });
  // setup checklist (new testers): the few things to look at first
  const setup = [
    { key: "household", label: "Who eats each night", done: !!st.headcount || !!(c.headcount && Object.keys(c.headcount).length), section: "household" },
    { key: "delivery", label: "Your usual delivery slot", done: !!st.delivery || !!c.delivery, section: "household" },
    { key: "budget", label: "Your weekly food budget", done: st.food_budget_gbp != null || Number(c.weekly_budget_gbp) > 0, section: "budget" },
    { key: "ai", label: "An AI key that works", done: !prob, section: "ai" },
    { key: "signin", label: `Sign in to ${sh.name}`, done: c.fill_mode === "list" || si.state === "ok" || !!filledAt, section: "signin" },
    { key: "notify", label: "Phone notifications", done: haNotifyReady() || hasSubscriptions() || !!HOOK, section: "push" },
    { key: "first", label: "The first weekly shop", done: !!(r && r.week_start), section: null },
  ];
  return { checks, setup, at: new Date().toISOString() };
}

// ---------- the order check: everything each dinner needs is on the order, and really in the shop's basket ----------
const checkNow = () => { try { return (buildReceipt().order_check) || null; } catch { return null; } };
function checkLines(oc = checkNow()) {
  if (!oc) return [];
  return [...(oc.problems || []).map(problemText), ...((oc.proof && oc.proof.short) || []).map(x => `${(x.titles || ["product " + x.sku]).join(", ")}: ${x.have > x.want ? "unexpected quantity " + x.have + " (expected " + x.want + ")" : x.unavailable ? "not available for your slot" : x.have ? `only ${x.have} of ${x.want} in the basket` : "not in the basket"}`)];
}
// a phone notification when something's missing (the Home Assistant message carries it too)
async function orderCheckAlert(why, oc = checkNow()) {
  const lines = checkLines(oc);
  if (!lines.length) return false;
  const body = (lines.length === 1 ? lines[0] : lines.slice(0, 3).join("; ") + (lines.length > 3 ? ` and ${lines.length - 3} more` : "")) + ". Open the kitchen page to fix it.";
  return phoneNotify({ title: `Order check: ${lines.length} thing${lines.length > 1 ? "s" : ""} missing`, body: body.slice(0, 290), url: "/kitchen?app=1&view=receipt", tag: "ordercheck-" + why });
}
// read the real basket and check every product the bot put in it is still there (read-only: changes nothing)
async function liveProof() {
  const pv = preview();
  if (!pv || cfg().fill_mode === "list") return { ok: true, skipped: "list" };
  await ensureDisplay();
  const r = await run(...shopCmd(["basket", "get"]));
  if (r.code !== 0) return { ok: false, error: LOGIN.test((r.out || "") + (r.err || "")) ? "signin" : "couldn't read the basket" };
  let b; try { b = JSON.parse(r.out); } catch { return { ok: false, error: "couldn't read the basket" }; }
  try { quantities(b); } catch { return { ok: false, error: "Cannot verify basket quantities" }; }
  const lines = [...(pv.dinnerLines || []), ...(pv.dayMealLines || []), ...(pv.extraLines || []), ...(pv.staples || []), ...(pv.essentialLines || [])].filter(l => l.sku && l.fill_status !== "not_added");
  const want = new Map(); for (const l of lines) want.set(String(l.sku), (want.get(String(l.sku)) || 0) + (Number(l.qty) || 1));
  const short = basketProof(includeManual(want,Object.entries(pv.manual || {})), b).map(x => { const ls = lines.filter(l => String(l.sku) === x.sku); return { ...x, titles: ls.length ? ls.map(l => l.short || shortName(l.title)) : ["product " + x.sku], for: [...new Set(ls.map(l => l.for))].join(", ") }; });
  const out = { week: pv.week_start, at: new Date().toISOString(), checked: want.size, short, ok: !short.length };
  writeJSON(DATA + "ordercheck-live.json", out);
  return out;
}
async function basketCheck() {
  if (running) return;
  startJob("basket check");
  try {
    const res = await liveProof();
    if (res.error) return endJob(false, res.error === "signin" ? needSignin() : `Couldn't read the ${SN()} basket just now. Try again in a minute.`);
    const oc = checkNow(), n = checkLines(oc).length;
    endJob(true, n ? `Order check: ${n} thing${n > 1 ? "s" : ""} missing` : res.skipped ? "Order check: every dinner has what it needs" : `Order check: all ${res.checked} products are in the ${SN()} basket, and every dinner has what it needs`);
  } catch (e) { endJob(false, String(e).slice(0, 200)); }
}
// "Add to this week's shop": kids' tea and kids' lunch switched on after Sunday's plan go on the days still to come,
// without changing the dinners, then the basket is filled again (the kids' tea nights' recipes are rewritten for the adults)
async function kidsAddWeek() {
  startJob("kids' meals");
  const c0 = cfg();
  try {
    await ensureDisplay();
    const op = await orderPlaced();
    if (op.placed) return endJob(false, `This week's order has already been placed, so the kids' meals start with next week's plan.`);
    if (op.placed === null) return endJob(false, op.login ? needSignin() : `Couldn't check ${SN()} for an order, so nothing was changed. Try again in a minute.`);
    const st = settings(), pl = plan(), before = JSON.stringify(pl), c = { ...c0, headcount: pl.headcount || c0.headcount }, today = londonToday();
    const ahead = d => dateForDay(pl.week_start, d) >= today, added = [];
    let teaDays = [];
    if (st.kids_tea === true) {
      const open = pl.meals.filter(m => !m.away && !m.leftovers_of && !m.kids_tea && ahead(m.day)).map(m => m.day);
      const used = pl.meals.filter(m => m.kids_tea).map(m => m.kids_tea.name);
      const kt = pickKidsTeas(kidsTeaDays({ cookDays: open, c, weekStart: pl.week_start, st }), d => headcount(c, d), used, kidsTeaOptions(st, c0, "tea"));
      for (const m of pl.meals) if (kt[m.day] && !m.away) { m.kids_tea = kt[m.day]; added.push(`kids' tea ${DAY_NAMES[m.day]}: ${kt[m.day].name}`); }
      teaDays = Object.keys(kt);
    }
    if (st.kids_lunch === true) {
      const have = pl.kids_lunch || {};
      const days = kidsLunchDays({ c, st }).filter(d => ahead(d) && !have[d]);
      const kl = pickKidsTeas(days, d => headcount(c, d), Object.values(have).map(x => x.name), kidsTeaOptions(st, c0, "lunch"));
      if (Object.keys(kl).length) { pl.kids_lunch = { ...have, ...kl }; for (const [d, x] of Object.entries(kl)) added.push(`kids' lunch ${DAY_NAMES[d]}: ${x.name}`); }
    }
    if (!added.length) return endJob(true, "Nothing to add: the kids' meals are already on this week, or none are switched on for the days left.");
    writeJSON(DATA + "plan-latest.json", pl);
    const f = await run("node", ["tesco.mjs", ...(c0.fill_mode === "list" ? [] : ["--fill"])]);
    if (f.code !== 0) {
      writeJSON(DATA + "plan-latest.json", JSON.parse(before));                  // nothing half-done
      const login = LOGIN.test((f.out || "") + (f.err || ""));
      return endJob(false, login ? needSignin() : "Basket update failed, so nothing was added: " + reason(f).split("\n").at(-1));
    }
    await run("node", ["saveplan.mjs"]);
    try { buildReceipt(); } catch { /* keep */ }
    endJob(true, `Added ${added.join("; ")}`);
    for (const d of teaDays) { const rc = await run("node", ["recipes.mjs", "--day", d]); if (rc.code !== 0) console.error("recipe:", reason(rc)); }
    try { buildReceipt(); } catch { /* keep */ }
  } catch (e) { endJob(false, String(e).slice(0, 200)); }
}

// "Fix it": the must-haves the check found missing go on that dinner's shopping, then the basket is filled again
async function orderFix() {
  startJob("order fix");
  const c = cfg();
  try {
    await ensureDisplay();
    const op = await orderPlaced();
    if (op.placed) return endJob(false, `This week's order has already been placed, so add it in ${shop().site} instead (you can change the order until the cut-off).`);
    if (op.placed === null) return endJob(false, op.login ? needSignin() : `Couldn't check ${SN()} for an order, so nothing was changed. Try again in a minute.`);
    const oc = checkNow(), pl = plan();
    const fixes = ((oc && oc.problems) || []).filter(p => p.kind === "need" && p.fix);
    const retry = ((oc && oc.problems) || []).filter(p => p.kind === "not_added").length + ((oc && oc.proof && oc.proof.short) || []).length;   // the refill tries these again
    if (!fixes.length && !retry) return endJob(true, "Nothing to add: every dinner has what it needs.");
    const added = [];
    for (const f of fixes) {
      const m = pl.meals.find(x => x.day === f.day && !x.away);
      if (!m) continue;
      m.ingredients = m.ingredients || [];
      if (m.ingredients.some(i => String(i.search_term).toLowerCase() === f.fix.search_term)) continue;
      m.ingredients.push({ search_term: f.fix.search_term, quantity: Math.max(1, Math.min(3, Math.ceil(headcount(c, m.day).eaters / (f.fix.per || 4)))), est_cost_gbp: f.fix.est || 1, added_by: "check" });
      added.push(`${f.fix.search_term} (${DAY_NAMES[f.day]})`);
    }
    writeJSON(DATA + "plan-latest.json", pl);
    const fl = await run("node", ["tesco.mjs", ...(c.fill_mode === "list" ? [] : ["--fill"])]);
    if (fl.code !== 0) {
      const login = LOGIN.test((fl.out || "") + (fl.err || ""));
      return endJob(false, login ? needSignin() : "Basket update failed: " + reason(fl).split("\n").at(-1));
    }
    await run("node", ["saveplan.mjs"]);
    try { fs.rmSync(DATA + "ordercheck-live.json", { force: true }); } catch { /* fine */ }
    const left = checkLines();
    endJob(true, (added.length ? `Added ${added.join(", ")}. ` : "Tried the basket again. ") + (left.length ? `Still to sort by hand: ${left.join("; ")}` : "Every dinner now has what it needs."));
  } catch (e) { endJob(false, String(e).slice(0, 200)); }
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
  if (["ordered", "delivered"].includes(r.status)) await followDelivery().catch(e => console.error("delivery slot:", e.message));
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
async function readJpeg(req, optional) {
  const chunks = []; let size = 0;
  for await (const ch of req) { size += ch.length; if (size > 6e6) return [413, { error: "photo too big (6 MB max)" }]; chunks.push(ch); }
  const buf = Buffer.concat(chunks);
  if (optional && buf.length === 0) return [200, null];
  if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) return [400, { error: "send a JPEG photo" }];
  return [200, buf];
}
let cookNowBusy = false, cookbookBusy = false;
const LOOK_KEYS = ["sage","dusk","kitchen","fresh", "afterdark", "cookbook", "photo", "midnight", "sunny", "classic"];   // Settings → Appearance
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
// Share one read-only Tesco lookup across all kitchen screens.
let slotCache, slotPending;
async function checkDeliveryOptions(r, refresh=false) {
  if (shop().id !== "tesco" || r?.shop?.id !== "tesco" || r.status !== "basket" || !r.week_start) return null;
  const preferred = weekDelivery(cfg(), r.week_start);
  const key = [r.week_start,preferred.date,preferred.start,preferred.end].join("/");
  if (slotCache?.key === key && Date.now()-slotCache.at < (refresh ? 15000 : 300000)) return slotCache.result;
  if (!slotPending) {
    const [cmd,args] = shopCmd(["slots"]);
    slotPending = new Promise(resolve => {
      execFile(cmd,args,{cwd:APP,timeout:15000,maxBuffer:2000000},(error,out)=>{
        try { resolve(error ? null : JSON.parse(out)); } catch { resolve(null); }
      });
    }).finally(()=>{ slotPending=null; });
  }
  const rows = await slotPending;
  const result = {week:r.week_start,...deliveryOptions(rows,preferred)};
  slotCache = {key,at:Date.now(),result};
  return result;
}

const holdFile = week => DATA+"tesco-hold-"+week+".json";
function holdView(week) {
  const hold = readJSON(holdFile(week));
  if (hold?.state==="held" && Date.parse(hold.expiry)<=Date.now()) return {state:"expired",message:"The hold deadline passed. Check your order in Tesco."};
  return hold;
}
async function sundayHold(r,resume) {
  const enabled=()=>settings().reserve_evening===true && shop().id==="tesco";
  if(!eligible(r,londonClock(),enabled(),resume))return;
  const file=holdFile(r.week_start);
  if(fs.existsSync(file))return;
  const claim=()=>{
    fs.writeFileSync(file,JSON.stringify({state:"unknown",message:"Reservation pending. Check Tesco before trying again."}),{flag:"wx"});
    return true;
  };
  let result;
  try {
    const {Basketeer,FileTokenStore}=await import("basketeer");
    const client=await Basketeer.resume({store:new FileTokenStore()});
    result=await reserveEvening({client,receipt:r,snapshot:readJSON(DATA+"basket-latest.json"),enabled,resume,claim});
  } catch { result={state:"error"}; }
  if(["skip","off"].includes(result.state))return;
  const reasons={
    none:"No Monday or Tuesday 6–7pm delivery within £6. Choose a slot in Tesco.",
    existing:"Possible existing reservation. Check your Tesco slot.",
    order:"An upcoming order already exists. Check Tesco.",
    basket:"The basket changed or is not a delivery basket. Check Tesco.",
    error:"Could not check availability. Choose a slot in Tesco.",
    unknown:"Reservation unconfirmed. Check Tesco before trying again."
  };
  const held=result.state==="held";
  const message=held ? slotText({date:result.start.slice(0,10),start:"18:00",end:"19:00"})+
    " · "+money(result.fee)+". Check out in Tesco by "+spoken(minsToHHMM(londonClock(new Date(result.expiry)).mins))+" UK time. No payment taken." : reasons[result.state];
  writeJSON(file,{...result,message});
  slotCache=null;
  await phoneNotify({title:held?"Tesco slot held · checkout needed":"Check Tesco delivery",body:message,url:"/kitchen?app=1",tag:"hold-"+r.week_start});
}

async function sundaySummary(r, pw) {
  const st = settings(), parts = [];
  const options = st.push_delivery === false || holdView(r.week_start) ? null : await checkDeliveryOptions(r,true);
  if (options) {
    const pick = options.suggested;
    parts.push(pick ? (options.fallback ? "Try the next day" : "Suggested Tesco delivery") +
      " · " + slotText(pick) + (pick.fee==null ? "" : " ("+money(pick.fee)+")") +
      ". Confirm in Tesco." : "No delivery time confirmed. Check both days in Tesco.");
  }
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
  const title = options ? "Tesco delivery options" : w.length && parts.length > 1 ? `Saved ${money(r.totals.waste_saved)} · price watch` : w.length ? `Waste check saved ${money(r.totals.waste_saved)}` : "Price watch";
  return phoneNotify({ title, body: parts.join(" ").slice(0, 290), url: options ? "/kitchen?app=1" : w.length ? "/kitchen?app=1&view=receipt" : "/kitchen?app=1&view=more", tag: "summary-" + (r && r.week_start) });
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
  // the use-by tracker: the evening before something runs out (at the defrost reminder's time)
  const ub = hhmmToMins(st.freezer_time) ?? 19 * 60 + 30;
  if (st.useby_nudges !== false && !day.useby && now.mins >= ub && now.mins <= ub + 120) {
    day.useby = "checked"; save();
    const n = useByNudge();
    if (n) { await phoneNotify({ title: n.title, body: n.body, url: "/kitchen?app=1", tag: "useby-" + now.date }); const d2 = readJSON(DATA + "nudges.json", {}); (d2[now.date] = d2[now.date] || {}).useby = "sent"; writeJSON(DATA + "nudges.json", d2); }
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
const IDEAS = [...dinners.map(x=>x.name),"Spaghetti Bolognese", "Homemade Pizza Night", "Sausage and Mash with Gravy", "Chicken Tikka Masala with Rice", "Fish Pie",
  "Beef Tacos", "Toad in the Hole", "Chilli Con Carne", "Beef Lasagne", "Sweet and Sour Chicken", "Homemade Beef Burgers and Wedges",
  "Chicken Kievs with Chips and Peas", "Cottage Pie", "Chicken Caesar Wraps", "Pork Chops with Mash", "Katsu Chicken Curry",
  "Macaroni Cheese", "Teriyaki Salmon Noodles", "Chicken Enchiladas", "Meatball Subs", "Breakfast for Tea", "Chicken Noodle Stir Fry",
  "Jacket Potatoes with Chilli", "Prawn and Pea Risotto", "Gammon, Egg and Chips", "Chicken Fajitas", "Fish and Chips", "Carbonara"];
const lower = x => String(x || "").toLowerCase().trim();
function dinnerView() {
  const c=cfg(), st=settings(), rules=[...allergyList(st), ...dietCheckers(st)], diets=dietList(st);
  const {disliked}=ratingLists();
  const excluded=new Set(disliked.map(lower));
  const words=(c.dislikes||[]).map(lower).filter(Boolean);
  const recent=new Set(readJSON(DATA+"history.json",{weeks:[]}).weeks.slice(-(c.avoid_repeat_weeks||2)).flatMap(w=>w.meals).map(lower));
  return dinners.filter(({name})=>!excluded.has(lower(name)) && !words.some(w=>lower(name).includes(w))
    && !allergyHits(name,rules).length && !dietNeedsHits(name,diets).length)
    .map(x=>({...x,recent:recent.has(lower(x.name))}));
}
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
    const rules=[...allergyList(),...dietCheckers()], diets=dietList();
    const ok = n => !ban.has(lower(n)) && !(bad && bad.test(n)) && !allergyHits(n,rules).length && !dietNeedsHits(n,diets).length;
    let seed = [...String(weekFor)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
    const ideas = IDEAS.filter(ok).map(n => [rnd(), n]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const pick = [...new Set([...loved.filter(ok).slice(0, 3), ...ideas])].slice(0, 14);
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
  const w = wishlist(), done = new Set(((plan() || {}).meals || []).map(m => m.cookbook).filter(Boolean));
  // a picked recipe that didn't fit (more picks than cooking nights) waits for the week after; one with an allergy can't be planned
  const keep = (w.requests || []).filter(r => r.cookbook && !done.has(r.cookbook) && (e => e && !recipeFlags(e).allergy.length)(findRecipe(r.cookbook)));
  saveWishlist({ ...w, requests: keep, votes: {}, shortlist: [], shortlist_for: null, used_at: new Date().toISOString() });
}

// ---------- the Recipes tab: recipes from websites, picked for next week, this week or tonight ----------
const PICKS_MAX = 7;
function cookbookView() {
  const w = wishlist(), pl = plan(), r = readJSON(DATA + "receipt-latest.json"), today = londonToday();
  const picks = (w.requests || []).filter(x => x.cookbook && findRecipe(x.cookbook)).map(x => x.cookbook);
  const weekFor = pl && pl.week_start ? addDays(pl.week_start, 7) : null;
  const open = !!r && ["basket", "list"].includes(r.status);
  // nights that can still become a picked recipe: this week, today on, while the shop hasn't been ordered
  const nights = open ? (r.meals || []).filter(m => m.date >= today && !m.leftovers_of && m.away !== "cupboard").map(m => ({ date: m.date, day: m.day, name: m.away ? (AWAY_NAMES[m.away] || "No dinner") : m.name, away: m.away || null, site: !!m.cookbook })) : [];
  return {
    busy: cookbookBusy, sites: SITES.map(({ key, name, home, search }) => ({ key, name, home, search })),
    picks, picks_max: PICKS_MAX, week_for: weekFor, planned_on: weekFor ? addDays(weekFor, -1) : null,
    this_week: { open, why: !r ? "no week planned yet" : open ? "" : `this week's shop has been ordered, so its dinners are set`, nights, busy: running },
    recipes: (cookbook().recipes || []).map(({ steps, ingredients, ...x }) => ({ ...x, ...recipeFlags({ name: x.name, ingredients }), n_ingredients: ingredients.length, n_steps: steps.length,
      serves_n: servesNumber(x.serves), picked: picks.includes(x.id), this_week: (r && (r.meals || []).find(m => m.cookbook === x.id && m.date >= today)) ? r.meals.find(m => m.cookbook === x.id && m.date >= today).date : null })),
  };
}
// cook a saved recipe now: amounts for whoever's eating tonight
function cookbookToday(e) {
  const pl = plan(), today = londonToday();
  const day = (pl && pl.week_start && dayForDate(pl.week_start, today)) || DAYS[(new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7];
  return siteRecipe(e, headcount(planConfig(cfg(), pl), day));
}
function cookbookPick(body) {
  const e = findRecipe(String(body.id || ""));
  if (!e) return [404, { error: "not in your recipes" }];
  const w = wishlist(), reqs = w.requests || [];
  if (body.action === "unplan") { w.requests = reqs.filter(r => r.cookbook !== e.id); saveWishlist(w); return [200, cookbookView()]; }
  if (reqs.some(r => r.cookbook === e.id)) return [200, cookbookView()];
  const fl = recipeFlags(e);
  if (fl.allergy.length) return [400, { error: `it has ${fl.allergy.join(", ").toLowerCase()} in it, and someone's allergic` }];
  if (reqs.filter(r => r.cookbook).length >= PICKS_MAX) return [400, { error: `that's ${PICKS_MAX} picked already: a whole week` }];
  if (reqs.length >= 12) return [400, { error: "that's plenty for one week" }];
  w.requests = [...reqs.filter(r => r.text.toLowerCase() !== e.name.toLowerCase().slice(0, 60)), { id: "r" + Date.now().toString(36), text: clean(e.name, 60), cookbook: e.id, at: new Date().toISOString() }];
  saveWishlist(w);
  return [200, cookbookView()];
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
  const cup = [ma, mb].find(m => m.away === "cupboard");
  if (cup) { const W = weekDelivery(cfg(), r.week_start); return [400, { error: `${DAY_NAMES[cup.day]} is a cupboard tea: the shopping doesn't come till ${DAY_NAMES[dayForDate(r.week_start, W.date)] || "later"}` }]; }
  const sw = d => (d === A ? B : d === B ? A : d);
  // cook once, eat twice: the leftovers stay a night or two after their double batch, and a lunch double batch stays put
  if (ma.double_lunch || mb.double_lunch) return [400, { error: `${(ma.double_lunch ? ma : mb).name} is a double batch for the next day's lunch, so it stays on its day` }];
  for (const m of pl.meals) if (m.leftovers_of) {
    const gap = DAYS.indexOf(sw(m.day)) - DAYS.indexOf(sw(m.leftovers_of));
    if (gap < 1 || gap > 2) return [400, { error: `${m.name} has to stay a night or two after the double batch it comes from` }];
  }
  for (const m of pl.meals) { if (m.leftovers_of) m.leftovers_of = sw(m.leftovers_of); if (m.double_for) m.double_for = sw(m.double_for); }
  ma.day = B; mb.day = A;
  if (ma.pref_day || mb.pref_day) { const pa = ma.pref_day || A, pb = mb.pref_day || B; ma.pref_day = pb; mb.pref_day = pa; }   // after a delivery reshuffle: keep this order
  pl.meals.sort((x, y) => DAYS.indexOf(x.day) - DAYS.indexOf(y.day));
  if (pl.away) pl.away = Object.fromEntries(pl.meals.filter(m => m.away).map(m => [m.day, m.away]));   // a takeaway night moves with its day
  writeJSON(DATA + "plan-latest.json", pl);
  for (const l of pv.dinnerLines || []) {
    l.days = (l.days || []).map(sw);
    l.byDay = Object.fromEntries(Object.entries(l.byDay || {}).map(([d, q]) => [sw(d), q]));
    if (l.kidsByDay) l.kidsByDay = Object.fromEntries(Object.entries(l.kidsByDay).map(([d, q]) => [sw(d), q]));   // a kids' tea moves with its dinner
    l.for = l.days.join(", ");
  }
  for (const u of pv.cupboardUsed || []) u.day = sw(u.day);
  if (pv.mealCosts) { const t = pv.mealCosts[A]; pv.mealCosts[A] = pv.mealCosts[B]; pv.mealCosts[B] = t; }
  if (pv.kidsTeaCosts) pv.kidsTeaCosts = Object.fromEntries(Object.entries(pv.kidsTeaCosts).map(([d, v]) => [sw(d), v]));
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
  day.checkout = "checking"; done[now.date] = day; writeJSON(DATA + "nudges.json", done);
  let extra = "";
  if (!running) {                                                // one last look at the real basket before you check out
    try { const res = await liveProof(); const n = checkLines().length; if (!res.error) extra = n ? ` Order check: ${n} thing${n > 1 ? "s" : ""} missing, see the kitchen page.` : " Order check: everything's in."; } catch { /* the reminder still goes */ }
  }
  const ok = await kitchenHook({ action: "notify", title: `${SN()} basket not checked out`, message: `This week's shop (£${Number(r.totals.total).toFixed(2)}) is still in the basket. Check out tonight for tomorrow's delivery.${extra}` });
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
    try { const mv = await followDelivery(); if (mv) info.delivery_moved = { was: mv.was, now: mv.now, moves: mv.moves.length, spare: mv.spare }; } catch (e) { console.error("delivery slot:", e.message); }
    if (HA) haOrderChanges(readJSON(DATA + "receipt-latest.json"), SN()).catch(e => console.error("order changes:", e.message));
  }
  return [o.code === 0 ? 200 : 502, info];
}

// ---------- the delivery slot was changed in the shop's app: follow it, this week only (2.4.0) ----------
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function slotText(s, short = false) {
  const d = new Date(s.date + "T12:00:00Z"), day = DAY_NAMES[DAYS[(d.getUTCDay() + 6) % 7]];
  return `${short ? day.slice(0, 3) : day} ${short ? "" : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, `}${spoken(s.start)}–${spoken(s.end)}`.replace(/  +/g, " ");
}
const daysApart = (a, b) => Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 864e5);
// dinners before the shopping arrives move on to the nights after it (reshuffle.mjs); recipes, basket lines and costs follow
function reshuffleWeek(newDate, W) {
  const pl = plan(), pv = preview();
  if (!pl || !pv) return null;
  const c = cfg(), ws = pl.week_start;
  const recs = readJSON(DATA + "recipes.json", { version: 1, recipes: {} }) || { recipes: {} };
  recs.recipes ||= {};
  const recOf = m => (DAYS.includes(m.day) ? recs.recipes[dateForDay(ws, m.day)] : (recs.spare || {})[m.day]);
  const minutesOf = m => mealMinutes(m, recOf(m) && recOf(m).name === m.name ? recOf(m) : null);
  const newDay = dayForDate(ws, newDate);
  const quickDays = [...new Set([...(c.quick_meal_days || [W.usual.weekday || "Mon"]), ...(newDay ? [newDay] : [])])];
  const lay = relayout({ plan: pl, preview: pv, today: londonToday(), newDate, usualDate: dateForDay(ws, W.usual.weekday || "Mon"), quickDays, quickMax: c.quick_meal_max_minutes || 30, minutesOf });
  if (!lay.changed) return lay;
  const head = (p, day, m) => { try { return dinnerHeadcount(planConfig(c, p), day, m).text; } catch { return ""; } };
  const oldPl = JSON.parse(JSON.stringify(pl));
  pl.meals = lay.meals;
  if (lay.spare.length) pl.spare = lay.spare; else delete pl.spare;
  if (pl.away) pl.away = Object.fromEntries(pl.meals.filter(m => m.away && m.away !== "cupboard").map(m => [m.day, m.away]));
  pl.reshuffled = { at: new Date().toISOString(), delivery: newDate, moves: lay.moves, kids: lay.kidsMoves };
  writeJSON(DATA + "plan-latest.json", pl);
  writeJSON(DATA + "basket-preview.json", remapPreview(pv, lay.map, lay.kmap));
  writeJSON(DATA + "recipes.json", remapRecipes(recs, lay.map, ws));
  if (lay.lunchDropped.length) {             // a leftovers lunch can't come from a dinner that moved: it becomes a lunch from the cupboard
    const dm = readJSON(DATA + "daymeals-latest.json");
    if (dm && dm.week_start === ws) {
      for (const l of dm.lunches || []) if (l.leftover_of && lay.lunchDropped.includes(l.day)) {
        delete l.leftover_of; l.name = "Lunch from the cupboard"; l.kcal = 0; l.fruit_veg = 0;
        l.steps = ["The dinner this was going to be the leftovers of moved with the delivery, so make something from the cupboard."];
      }
      writeJSON(DATA + "daymeals-latest.json", dm);
    }
  }
  // portions: rewrite the recipes whose night now has different eaters (in the background; not fatal)
  const redo = lay.moves.filter(x => DAYS.includes(x.to)).map(x => x.to).concat((lay.kidsMoves || []).filter(x => DAYS.includes(x.to)).map(x => x.to))
    .filter((d, i, a) => a.indexOf(d) === i)
    .filter(d => { const nm = pl.meals.find(m => m.day === d), mv = lay.moves.find(x => x.to === d), from = mv ? mv.from : d;
      const om = DAYS.includes(from) ? oldPl.meals.find(m => m.day === from) : (oldPl.spare || []).find(m => m.day === from);
      return nm && om && head(oldPl, DAYS.includes(from) ? from : (om.spare_from || d), om) !== head(pl, d, nm); });
  return { ...lay, redo };
}
async function followDelivery() {
  const o = readJSON(DATA + "order-latest.json"), pl = plan(), r = readJSON(DATA + "receipt-latest.json");
  // only a slot read with its time (a date on its own could be some other date on the order)
  if (!o || !o.slot || !o.slot.date || !o.slot.start || !pl || !r || o.week_start !== pl.week_start || r.mode === "list") return null;
  if (settings().delivery_watch === false) return null;
  const c = cfg(), W = weekDelivery(c, pl.week_start);
  const nu = fillSlot(o.slot, W);
  if (!nu || hhmmToMins(nu.start) == null || hhmmToMins(nu.end) == null) return null;
  if (nu.date === W.date && nu.start === W.start && nu.end === W.end) return null;
  if (Math.abs(daysApart(nu.date, W.date)) > 7) return null;            // not this week's order after all
  const was = { date: W.date, start: W.start, end: W.end };
  const usualDate = dateForDay(pl.week_start, W.usual.weekday || "Mon");
  const back = nu.date === usualDate && nu.start === W.usual.start && nu.end === W.usual.end;
  if (back) fs.rmSync(DATA + "delivery-week.json", { force: true });
  else writeJSON(DATA + "delivery-week.json", { week_start: pl.week_start, date: nu.date, weekday: dayForDate(pl.week_start, nu.date), start: nu.start, end: nu.end,
    was, usual: W.usual, changed_at: new Date().toISOString(), order: o.number || null, from: o.slot.from || null });
  let lay = null;
  if (nu.date !== was.date || (pl.meals || []).some(m => m.away === "cupboard") || (pl.spare || []).length) lay = reshuffleWeek(nu.date, W);
  try { buildReceipt(); } catch { /* keep */ }
  const moved = lay ? lay.moves.filter(x => DAYS.includes(x.to)) : [], spare = lay ? lay.spare : [], cup = lay ? lay.cupboard : [];
  const log = readJSON(DATA + "delivery-changes.json", { changes: [] }) || { changes: [] };
  log.changes = [...(log.changes || []), { at: new Date().toISOString(), week_start: pl.week_start, was, now: nu, back, moves: lay ? lay.moves : [], kids: lay ? lay.kidsMoves : [], cupboard: cup, spare: spare.map(m => m.name) }].slice(-20);
  writeJSON(DATA + "delivery-changes.json", log);
  const bits = [back ? `Back to your usual slot: ${slotText(nu)}.` : `Now ${slotText(nu)} (was ${slotText(was, nu.date === was.date)}).`];
  const and = a => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a.at(-1) : a.join(""));
  if (cup.length) bits.push(`${cup.length > 2 ? `${DAY_NAMES[cup[0]]} to ${DAY_NAMES[cup.at(-1)]}` : and(cup.map(d => DAY_NAMES[d]))}: cupboard tea, the shopping's not in yet.`);
  if (moved.length) bits.push(back ? "Dinners are back on their planned nights." : `${moved.length} dinner${moved.length > 1 ? "s" : ""} moved to after the delivery.`);
  if (spare.length) bits.push(`Spare: ${and(spare.slice(0, 2).map(m => m.name).concat(spare.length > 2 ? [`${spare.length - 2} more`] : []))} (cook on another night or freeze).`);
  if (!lay && nu.date === was.date) bits.push("Tea and delivery reminders follow it.");
  console.log(`delivery slot moved: ${was.date} ${was.start}-${was.end} -> ${nu.date} ${nu.start}-${nu.end}` + (moved.length ? `, ${moved.length} dinners moved` : "") + (spare.length ? `, spare: ${spare.map(m => m.name).join(", ")}` : ""));
  await phoneNotify({ title: `${SN()} delivery moved`, body: bits.join(" ").slice(0, 290), url: "/kitchen?app=1&view=week", tag: "delmove-" + pl.week_start }).catch(() => false);
  if (lay && lay.redo && lay.redo.length) (async () => {       // portions for the new nights' eaters (not fatal)
    for (const d of lay.redo) { const rc = await run("node", ["recipes.mjs", "--day", d]); if (rc.code !== 0) console.error("recipe:", reason(rc)); }
    try { buildReceipt(); } catch { /* keep */ }
    afterRecipes().catch(() => {});
  })();
  return { was, now: nu, back, moves: lay ? lay.moves : [], cupboard: cup, spare: spare.map(m => m.name) };
}
// keep an eye on the order's slot: every 3 hours, 7am to 10pm, from the weekend before the delivery until it's been
let slotWatchAt = 0;
async function slotWatch() {
  if (running || settings().delivery_watch === false || Date.now() - slotWatchAt < 3 * 3600e3) return;
  const r = readJSON(DATA + "receipt-latest.json");
  if (!r || !r.week_start || r.mode === "list" || !["basket", "ordered"].includes(r.status) || !r.delivery) return;
  const now = londonClock();
  if (now.mins < 7 * 60 || now.mins > 22 * 60 || now.date < addDays(r.week_start, -2) || Date.now() > Date.parse(r.delivery.end) + 3600e3) return;
  const si = readJSON(DATA + "signin.json", {}) || {};
  if (si.state === "expired" && (si.shop || "tesco") === shop().id) return;          // signed out: the Saturday check says so
  slotWatchAt = Date.now();
  const [code, info] = await orderRefresh();
  if (code !== 200) console.error("slot watch:", info.reason || info.detail || "order check failed");
}
setTimeout(() => { slotWatchAt = Date.now() - 2.5 * 3600e3; }, 1000);              // the first look half an hour after a restart
setInterval(() => { slotWatch().catch(e => console.error("slot watch:", e.message)); }, 5 * 60 * 1000);

// ---------- Cook now: start tonight's tea now (2.4.0) ----------
// The start-tea reminder stops, tea time moves to now + how long it takes, and the kitchen Echo says when it'll be ready.
async function teaStart(body) {
  const now = londonClock(), today = now.date;
  const f = readJSON(DATA + "tea-started.json", {}) || {};
  const done = readJSON(DATA + "nudges.json", {}) || {}, day = done[today] || {};
  if (body.cancel === true) {
    delete f[today]; writeJSON(DATA + "tea-started.json", f);
    for (const k of ["start", "push_start"]) if (day[k] === "cooking") delete day[k];
    done[today] = day; writeJSON(DATA + "nudges.json", done);
    try { buildReceipt(); } catch { /* keep */ }
    return [200, { ok: true, cancelled: true }];
  }
  const r = readJSON(DATA + "receipt-latest.json");
  const m = r && [...(r.previous_meals || []), ...(r.meals || [])].filter(x => x.date === today).pop();
  if (!m) return [404, { error: "no dinner planned for tonight" }];
  if (m.away === "cupboard") return [400, { error: "tonight's a cupboard tea: the shopping isn't in yet. Try What can I make?" }];
  if (m.away) return [400, { error: "no cooking tonight" }];
  if (m.christmas) return [400, { error: "Christmas dinner has its own timeline" }];
  const mins = Math.max(5, Math.min(300, Math.round(Number(m.total_minutes || m.cook_minutes)) || 30));
  const ready = minsToHHMM(Math.min(now.mins + mins, 23 * 60 + 59));
  f[today] = { name: m.name, started_at: new Date().toISOString(), start: minsToHHMM(now.mins), ready_at: ready, minutes: mins };
  for (const k of Object.keys(f)) if (k < addDays(today, -7)) delete f[k];
  writeJSON(DATA + "tea-started.json", f);
  if (!day.start) day.start = "cooking";                 // no "time to start tea" from the Echo or the phone now
  if (!day.push_start) day.push_start = "cooking";
  done[today] = day; writeJSON(DATA + "nudges.json", done);
  let said = false;
  if (settings().cook_now_say !== false && body.say !== false && (KHOOK || haEchoReady())) said = await kitchenHook({ action: "say", message: `Tea's on. ${m.name} will be ready at about ${spoken(ready)}.` });
  try { buildReceipt(); } catch { /* keep */ }
  return [200, { ok: true, name: m.name, start: f[today].start, ready_at: ready, minutes: mins, said }];
}
async function haTick() {
  if (!HA) return;
  haSchedule({ running: () => running, weekly: () => weekly().catch(e => console.error("weekly:", e.message)), receipt: () => readJSON(DATA + "receipt-latest.json"),
    orderCheck: () => orderRefresh().catch(e => console.error("order check:", e.message)), delivery: (() => { const r = readJSON(DATA + "receipt-latest.json"); return r && r.week_start ? weekDelivery(cfg(), r.week_start) : cfg().delivery; })() });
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

// ---------- nightly backup (Settings → Backup) ----------
// data/, config.json and the shop sign-ins go into /app/backups each night. docker-compose.yml maps that folder
// ("- ./backups:/app/backups", or a NAS share such as "- /mnt/nas/kitchen-backups:/app/backups").
// A saved Tesco password never goes in. Inside Home Assistant, Home Assistant's own backups cover the app.
const BACKUP_DIR = APP + "backups/";
const BACKUP_NAME = /^kitchen-backup-\d{4}-\d{2}-\d{2}-\d{4}\.tgz$/;
let backupBusy = false, backupDay = null;
const backupFolder = () => { try { return fs.statSync(BACKUP_DIR).isDirectory(); } catch { return false; } };
function backupList() {
  try {
    return fs.readdirSync(BACKUP_DIR).filter(f => BACKUP_NAME.test(f)).sort()
      .map(f => { const st = fs.statSync(BACKUP_DIR + f); return { file: f, bytes: st.size, at: st.mtime.toISOString() }; });
  } catch { return []; }
}
function backupView() {
  const st = readJSON(DATA + "backup-status.json", {}) || {}, list = backupList();
  return { available: !HA, folder: !HA && backupFolder(), running: backupBusy, last: st.last || null, last_ok: st.last_ok || null, error: st.error || null,
    count: list.length, latest: list.at(-1) || null, bytes: list.reduce((t, x) => t + x.bytes, 0), files: list.slice(-10).reverse() };
}
async function backupNow(why = "nightly") {
  if (HA) return [409, { error: "inside Home Assistant, Home Assistant's own backups include this app" }];
  if (!backupFolder()) return [409, { error: 'there is no backups folder yet: add "- ./backups:/app/backups" under volumes in docker-compose.yml, then run docker compose up -d' }];
  if (backupBusy) return [409, { error: "a backup is already running" }];
  backupBusy = true;
  const s = settings(), ck = londonClock(), name = `kitchen-backup-${ck.date}-${minsToHHMM(ck.mins).replace(":", "")}.tgz`, part = BACKUP_DIR + "." + name + ".part";
  const status = readJSON(DATA + "backup-status.json", {}) || {};
  try {
    const args = ["-czhf", part, "--exclude=*.tmp", "--exclude=*.part", "--exclude=Singleton*", "--exclude=*Cache*", "--exclude=tesco-creds.txt", "-C", APP, "data", "config.json"];
    if (fs.existsSync("/root/.basketeer")) args.push("--transform=s,^\\.basketeer,basketeer,", "-C", "/root", ".basketeer");
    if (fs.existsSync("/root/.config/pysainsburys")) args.push("--transform=s,^pysainsburys,sainsburys,", "-C", "/root/.config", "pysainsburys");
    const t = await run("tar", args);
    if (t.code > 1) throw new Error("tar: " + reason(t).split("\n").at(-1));        // 1 = a file changed while it was read: still a good copy
    fs.chmodSync(part, 0o600);                                                     // it holds the shop sign-ins
    fs.renameSync(part, BACKUP_DIR + name);
    const keep = Math.max(3, Math.min(60, Number(s.backup_keep) || 14)), list = backupList();
    for (const old of list.slice(0, Math.max(0, list.length - keep))) fs.rmSync(BACKUP_DIR + old.file, { force: true });
    const bytes = fs.statSync(BACKUP_DIR + name).size;
    writeJSON(DATA + "backup-status.json", { ...status, last: new Date().toISOString(), last_ok: new Date().toISOString(), last_ok_date: ck.date, file: name, bytes, why, error: null });
    return [200, { ok: true, file: name, bytes, kept: Math.min(keep, list.length) }];
  } catch (e) {
    fs.rmSync(part, { force: true });
    writeJSON(DATA + "backup-status.json", { ...status, last: new Date().toISOString(), why, error: String(e.message || e).slice(0, 200) });
    return [500, { error: "the backup failed: " + String(e.message || e).slice(0, 160) }];
  } finally { backupBusy = false; }
}
setInterval(() => {                                    // once a day at Settings → Backup's time (or straight after, if the bot was off)
  const s = settings();
  if (HA || s.backup_nightly === false || running || backupBusy) return;
  const ck = londonClock(), at = hhmmToMins(s.backup_time);
  if (backupDay === ck.date || ck.mins < (at == null ? 210 : at)) return;
  backupDay = ck.date;
  if (((readJSON(DATA + "backup-status.json", {}) || {}).last_ok_date) === ck.date || !backupFolder()) return;
  backupNow("nightly").then(([code, r]) => { if (code !== 200) console.error("nightly backup:", r.error); else console.log("nightly backup:", r.file); }).catch(e => console.error("nightly backup:", e.message));
}, 60 * 1000);

// ---------- "Alexa, add bin bags" / Assist "add bin bags to the shopping" → POST /api/essentials/voice {text} ----------
// Finds the essentials button (or makes one under Other and picks the shop's first match), adds one, and says what it did.
const VOICE_EDGE = [/^(please\s+)?(can you\s+|could you\s+)?(add|put|get|buy|order|we need|we're out of|we are out of|we've run out of|out of)\s+/i,
  /\s+(to|on|onto|in|into)\s+(the\s+|my\s+|our\s+)?(weekly\s+)?(shopping list|shopping|shop|list|basket|essentials|order)\b.*$/i, /\s+please$/i];
const VOICE_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, some: 1, more: 1, another: 1 };
function voiceWords(text) {
  let t = clean(text, 80).toLowerCase().replace(/[.!?]+$/, "").trim();
  for (let i = 0; i < 2; i++) for (const re of VOICE_EDGE) t = t.replace(re, "").trim();
  let qty = 1;
  const m = /^(\d{1,2}|a|an|one|two|three|four|five|six|some|more|another)\s+(?:(?:packs?|bottles?|boxes|box|bags?|rolls?|lots)\s+of\s+)?(.{2,})$/.exec(t);
  if (m) { qty = /^\d/.test(m[1]) ? Number(m[1]) : VOICE_NUM[m[1]]; t = m[2]; }
  t = t.replace(/^(the|some)\s+/, "").trim();
  if (/^(add|put|get|buy|order|please|the|some|more|to the shopping|shopping)$/.test(t)) t = "";      // "Alexa, add" with nothing after it
  return { item: t, qty: Math.max(1, Math.min(10, qty || 1)) };
}
const voiceNorm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean)
  .map(w => w.length > 3 ? w.replace(/ies$/, "y").replace(/(ch|sh|ss|x)es$/, "$1").replace(/([^s])s$/, "$1") : w).join(" ");
function voiceMatch(buttons, item) {
  const want = voiceNorm(item); if (!want) return null;
  let best = null, top = 0;
  for (const b of buttons) for (const [cand, w0] of [[b.label, 1], [b.search, 0.95], [b.product && b.product.title, 0.6]]) {
    const c = voiceNorm(cand); if (!c) continue;
    let sc = 0;
    if (c === want) sc = 100;
    else if ((" " + c + " ").includes(" " + want + " ")) sc = 70;
    else if ((" " + want + " ").includes(" " + c + " ")) sc = 65;
    else { const w = want.split(" "), cw = new Set(c.split(" ")), hit = w.filter(x => cw.has(x)).length; if (hit) sc = Math.round(55 * hit / Math.max(w.length, cw.size)); }
    sc *= w0;
    if (sc > top) { top = sc; best = b; }
  }
  return top >= 35 ? best : null;
}
async function voiceAdd(body) {
  const { item, qty } = voiceWords(body.text || body.item || "");
  if (item.length < 2) return [400, { error: "say what to add", say: "Sorry, I didn't catch what to add." }];
  let b = voiceMatch(essentials().buttons, item), made = false, picked = null;
  if (!b) {
    const label = item.replace(/\b\p{L}/gu, ch => ch.toUpperCase()).slice(0, 30);
    const [code, out] = essButton({ action: "create", label, group: "Other", search: item });
    if (code !== 200) return [code, { ...out, say: `Sorry, I couldn't add ${item}. ${out.error}.` }];
    b = essentials().buttons.find(x => x.id === out.id); made = true;
  }
  if (!essProduct(b)) {
    const [sc, res] = await essSearch(b.search || b.label);
    if (sc === 429) return [429, { error: "the shop search is busy", say: `The ${SN()} search is busy. Try again in a minute.` }];
    if (sc !== 200) return [sc, { error: res.error, say: /sign-in/.test(res.error || "") ? `${SN()} needs signing in again before I can find ${b.label}.` : `I couldn't search ${SN()} for ${b.label} just now.` }];
    const first = (res.results || []).find(x => x.available);
    if (!first) return [404, { error: "nothing found", say: `I couldn't find ${b.label} at ${SN()}. ${made ? "I've made a button for it, so pick" : "Pick"} the product on the kitchen page.` }];
    const [pc, po] = essPick({ id: b.id, product: first });
    if (pc !== 200) return [pc, { ...po, say: `I couldn't pick a product for ${b.label}.` }];
    picked = first.title;
  }
  const [ac, ao] = essAdd({ id: b.id, delta: qty });
  if (ac !== 200) return [ac, { ...ao, say: `Sorry, I couldn't add ${b.label}. ${ao.error || ""}`.trim() }];
  const where = ao.target === "next" ? "to next week's shop" : ao.target === "list" ? "to this week's shopping list" : `to this week's ${SN()} basket`;
  return [200, { ...ao, made, picked, say: `Added ${qty > 1 ? qty + " " : ""}${b.label} ${where}${ao.qty > qty ? `. That's ${ao.qty} now` : ""}.${picked ? ` I picked ${shortName(picked)}; you can change it on the kitchen page.` : ""}` }];
}
// Home Assistant YAML for the essentials buttons: one script per button to expose to Alexa ("Alexa, add bin bags"),
// plus the Assist sentence "add ... to the shopping". ?for=app uses 127.0.0.1 (the Home Assistant app version).
function voiceYaml(host) {
  const e = essentials(), q = s => JSON.stringify(String(s));
  const L = [`# Kitchen grocery bot - voice add for the essentials buttons (made ${londonToday()}).`,
    `# Goes in /config/packages/ (it uses script.kitchen_say from the bot's other package). Expose the`,
    `# "Kitchen add ..." scripts to Alexa, then make a routine for each: "Alexa, add bin bags" > Kitchen add bin bags.`,
    `# Assist (Home Assistant's own voice) also understands "add <anything> to the shopping".`,
    ``, `rest_command:`, `  grocery_voice_add:`, `    url: http://${host}/api/essentials/voice`, `    method: POST`, `    content_type: application/json`,
    `    payload: '{"text": {{ text | string | truncate(80, true, "") | to_json }}}'`, `    timeout: 60`, ``,
    `automation:`, `  - id: grocery_voice_add_assist`, `    alias: Grocery bot - add to the shopping (Assist)`, `    triggers:`, `      - trigger: conversation`, `        command:`,
    `          - "add {item} to [the] (shopping|shop|weekly shop|essentials)"`, `          - "put {item} (on|in) [the] (shopping|shop|weekly shop|essentials)"`,
    `    actions:`, `      - action: rest_command.grocery_voice_add`, `        data:`, `          text: "{{ trigger.slots.item }}"`, `        response_variable: reply`,
    `      - set_conversation_response: "{{ reply.content.say if reply.content is mapping and reply.content.say is defined else 'Sorry, the grocery bot did not answer.' }}"`,
    `    mode: queued`, ``, `script:`];
  for (const b of e.buttons) {
    const id = "kitchen_add_" + b.id.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    L.push(`  ${id}:`, `    alias: ${q("Kitchen add " + b.label.toLowerCase())}`, `    icon: mdi:cart-plus`, `    sequence:`,
      `      - action: rest_command.grocery_voice_add`, `        data:`, `          text: ${q(b.label)}`, `        response_variable: reply`,
      `      - action: script.kitchen_say`, `        data:`, `          message: "{{ reply.content.say if reply.content is mapping and reply.content.say is defined else 'Sorry, the grocery bot did not answer.' }}"`);
  }
  if (!e.buttons.length) L.push(`  {}`);
  return L.join("\n") + "\n";
}

// what the Settings page reads (also sent back after every change)
// Settings → Household: what the planner uses now (the kitchen page's choices, else config.json)
function householdView(c = cfg()) {
  const s = settings();
  return {
    headcount: Object.fromEntries(DAYS.map(d => { const h = headcount(c, d); return [d, { adults: h.adults, kids: h.kids, toddlers: h.toddlers }]; })),
    delivery: { weekday: "Mon", start: "18:00", end: "19:00", ...(c.delivery || {}) },
    staples: (c.pinned_staples || []).map(x => ({ name: x.name, qty: x.qty, est_price_gbp: x.est_price_gbp, linked: !!(x.sku || x.sainsburys_sku) })),
    dislikes: c.dislikes || [], quick_meal_days: c.quick_meal_days || ["Mon"],
    single: DAYS.every(d => headcount(c, d).eaters === 1),
    from_page: { headcount: !!s.headcount, delivery: !!s.delivery, staples: Array.isArray(s.pinned_staples), dislikes: Array.isArray(s.dislikes), quick: Array.isArray(s.quick_meal_days) },
  };
}
function settingsView() {
  const c = cfg(), sh = shop();
  return { ...settings(), sunday_info:scheduleInfo(), repeat_gap:c.avoid_repeat_weeks||2, ha: HA, ha_notify: haNotifyReady(), household: householdView(c), auto_monthly_budget: autoMonthlyBudget(), backup: backupView(), budget_food: r2(c.weekly_budget_gbp - c.extras_allowance_gbp), budget_extras: c.extras_allowance_gbp, shop: { id: sh.id, name: sh.name, card: sh.card, signin: sh.signin },
    diet_list: Object.entries(DIETS).map(([k, d]) => ({ key: k, name: d.name, strict: !!d.strict })), spice_list: SPICE.map(x => x.name),
    kids_tea_list: KIDS_TEAS.map(([name, items]) => ({ name, items: items.map(i => i[0]) })), kids_lunch_list: KIDS_LUNCHES.map(([name, items]) => ({ name, items: items.map(i => i[0]) })) };
}
function settingsUpdate(body) {
  const s = settings(), out = {};
  if(body.menu_style!==undefined){
    if(typeof body.menu_style!=="string" || !Object.hasOwn(menuStyles,body.menu_style))return [400,{error:"Unknown menu style"}];
    out.menu_style=body.menu_style;
  }
  if(body.repeat_gap!==undefined){
    if(![1,2,3,4,6,8].includes(body.repeat_gap))return [400,{error:"Invalid repeat gap"}];
    out.repeat_gap=body.repeat_gap;
  }
  if(body.basket_style!==undefined){
    if(!["merge","keep","review"].includes(body.basket_style))return [400,{error:"Unknown basket policy"}];
    out.basket_style=body.basket_style;
  }
  if(body.reserve_evening!==undefined){
    if(typeof body.reserve_evening!=="boolean" || shop().id!=="tesco")return [400,{error:"Invalid Tesco reservation setting"}];
    out.reserve_evening=body.reserve_evening;
  }
  if(body.sunday_backup!==undefined){
    if(HA || typeof body.sunday_backup!=="boolean")return [400,{error:"Invalid fallback setting"}];
    out.sunday_backup=body.sunday_backup;
  }
  if(body.pause_week!==undefined){
    const info=scheduleInfo();
    const next=info.claimed?addDays(info.week,7):info.week;
    if(body.pause_week!==null && body.pause_week!==next)return [400,{error:"Refresh the upcoming week"}];
    out.pause_week=body.pause_week;
  }
  const time = (v, lo, hi) => { const m = hhmmToMins(v); return m != null && m >= lo && m <= hi ? String(v).padStart(5, "0") : undefined; };
  if (body.tea_time !== undefined) { const t = time(body.tea_time, 11 * 60, 22 * 60); if (!t) return [400, { error: "tea time must be between 11:00 and 22:00" }]; out.tea_time = t; }
  if (body.checkout_time !== undefined) { const t = time(body.checkout_time, 12 * 60, 23 * 60 + 30); if (!t) return [400, { error: "reminder time must be between 12:00 and 23:30" }]; out.checkout_time = t; }
  if (body.vote_time !== undefined) { const t = time(body.vote_time, 7 * 60, 21 * 60); if (!t) return [400, { error: "the Saturday reminder must be between 07:00 and 21:00" }]; out.vote_time = t; }
  if (body.freezer_time !== undefined) { const t = time(body.freezer_time, 12 * 60, 23 * 60); if (!t) return [400, { error: "reminder time must be between 12:00 and 23:00" }]; out.freezer_time = t; }
  for (const k of ["start_nudge", "freezer_reminder", "alexa_timers", "checkout_reminder", "push_start", "push_delivery", "push_vote", "waste_check", "signin_check", "price_watch", "cook_now_say", "delivery_watch"]) if (body[k] !== undefined) out[k] = !!body[k];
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
  if (body.look !== undefined) { if (!LOOK_KEYS.includes(body.look)) return [400, { error: "look: " + LOOK_KEYS.join(", ") }]; out.look = body.look; }
  if (body.look_night !== undefined) out.look_night = !!body.look_night;                 // After Dark in the evening (2.6.0)
  for (const k of ["look_night_from", "look_night_to"]) if (body[k] !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body[k]))) return [400, { error: "times look like 19:00" }]; out[k] = body[k]; }
  if (out.look_night_from && out.look_night_to && out.look_night_from === out.look_night_to) return [400, { error: "pick two different times" }];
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
  // Settings → Household (instead of editing config.json)
  if (body.headcount !== undefined) {
    if (!body.headcount || typeof body.headcount !== "object" || Array.isArray(body.headcount)) return [400, { error: "household: adults, children and toddlers for each day" }];
    const c0 = cfg(), hc = {}, n = (v, hi) => { const x = Number(v == null ? 0 : v); return Number.isInteger(x) && x >= 0 && x <= hi ? x : null; };
    for (const d of DAYS) {
      const h = body.headcount[d] || headcount(c0, d);
      const a = n(h.adults, 10), k = n(h.kids, 10), t = n(h.toddlers, 5);
      if (a == null || k == null || t == null) return [400, { error: "household: 0-10 adults, 0-10 children and 0-5 toddlers a day" }];
      if (a + k + t === 0) return [400, { error: `${DAY_NAMES[d]} needs at least one person (for a night nobody eats in, use Regular nights)` }];
      hc[d] = { adults: a, kids: k, toddlers: t };
    }
    out.headcount = hc;
  }
  if (body.delivery !== undefined) {
    const dv = body.delivery || {};
    if (!DAYS.includes(dv.weekday)) return [400, { error: "delivery day: Mon to Sun" }];
    const st = time(dv.start, 6 * 60, 22 * 60), en = time(dv.end, 7 * 60, 23 * 60);
    if (!st || !en || hhmmToMins(en) <= hhmmToMins(st)) return [400, { error: "delivery slot: between 06:00 and 23:00, and the end after the start" }];
    out.delivery = { weekday: dv.weekday, start: st, end: en };
  }
  if (body.quick_meal_days !== undefined) {
    if (!Array.isArray(body.quick_meal_days) || body.quick_meal_days.some(d => !DAYS.includes(d))) return [400, { error: "quick nights: Mon to Sun" }];
    out.quick_meal_days = DAYS.filter(d => body.quick_meal_days.includes(d));
  }
  if (body.dislikes !== undefined) {
    if (!Array.isArray(body.dislikes)) return [400, { error: "never use: a list of foods" }];
    const list = [...new Set(body.dislikes.map(x => clean(String(x || "").replace(/<[^>]*>/g, " "), 40).toLowerCase().replace(/[^\p{L}\p{N} '&-]/gu, "").trim()).filter(x => x.length > 1))];
    if (list.length > 40) return [400, { error: "never use: up to 40 foods" }];
    out.dislikes = list;
  }
  if (body.pinned_staples !== undefined) {
    if (!Array.isArray(body.pinned_staples) || body.pinned_staples.length > 30) return [400, { error: "weekly staples: up to 30" }];
    const old = cfg().pinned_staples || [], list = [];
    for (const x of body.pinned_staples) {
      const name = clean(x && x.name, 80);
      if (name.length < 2) return [400, { error: "each staple needs a name" }];
      if (list.some(o => o.name.toLowerCase() === name.toLowerCase())) continue;
      const qty = Number(x.qty == null ? 1 : x.qty);
      if (!(Number.isInteger(qty) && qty >= 1 && qty <= 10)) return [400, { error: `${name}: 1 to 10 a week` }];
      const prev = old.find(o => String(o.name).toLowerCase() === name.toLowerCase());
      const est = x.est_price_gbp != null && x.est_price_gbp !== "" ? r2(Number(x.est_price_gbp)) : prev && prev.est_price_gbp ? prev.est_price_gbp : 1.5;
      if (!(est > 0 && est <= 30)) return [400, { error: `${name}: a rough price between 1p and £30` }];
      const keep = prev ? Object.fromEntries(Object.entries(prev).filter(([k]) => /^(\w+_)?(sku|search)$/.test(k))) : {};   // its product numbers stay
      list.push({ name, ...keep, qty, est_price_gbp: est });
    }
    out.pinned_staples = list;
  }
  if (body.monthly_budget_gbp !== undefined) {
    if (body.monthly_budget_gbp === null || body.monthly_budget_gbp === "") out.monthly_budget_gbp = null;
    else { const n = Math.round(Number(body.monthly_budget_gbp)); if (!(n >= 100 && n <= 2000)) return [400, { error: "monthly budget must be £100-£2,000 (or blank to work it out from the weekly budget)" }]; out.monthly_budget_gbp = n; }
  }
  for (const k of ["backup_nightly", "leftovers", "useby_nudges", "price_compare", "order_check_ai", "kids_tea", "kids_lunch"]) if (body[k] !== undefined) out[k] = !!body[k];
  // Settings → Household → Kids' tea and Kids' lunch: the days, which favourites, and the family's own
  for (const [kind, what, names] of [["tea", "kids' tea", KIDS_TEA_NAMES], ["lunch", "kids' lunch", KIDS_LUNCH_NAMES]]) {
    const dk = `kids_${kind}_days`, ok = `kids_${kind}_off`, wk = `kids_${kind}_own`;
    if (body[dk] !== undefined) {
      if (!Array.isArray(body[dk]) || body[dk].some(d => !DAYS.includes(d))) return [400, { error: `${what} days: Mon to Sun` }];
      out[dk] = DAYS.filter(d => body[dk].includes(d));
    }
    if (body[ok] !== undefined) {
      if (!Array.isArray(body[ok])) return [400, { error: `${what}: a list of favourites to leave out` }];
      out[ok] = names.filter(n => body[ok].includes(n));
    }
    if (body[wk] !== undefined) {
      if (!Array.isArray(body[wk]) || body[wk].length > 8) return [400, { error: `${what}: up to 8 of your own` }];
      const own = [];
      for (const o of body[wk]) {
        const name = clean(String((o && o.name) || "").replace(/<[^>]*>/g, " "), 60);
        const items = (Array.isArray(o && o.items) ? o.items : []).map(t => clean(String(t || "").replace(/<[^>]*>/g, " "), 50)).filter(t => t.length > 1).slice(0, 6);
        if (name.length < 2 || !items.length) return [400, { error: `each ${what} needs a name and at least one thing to buy` }];
        if (!own.some(x => x.name.toLowerCase() === name.toLowerCase())) own.push({ name, items });
      }
      out[wk] = own;
    }
  }
  if (body.leftovers_use !== undefined) { if (!["dinner", "lunch"].includes(body.leftovers_use)) return [400, { error: "the extra portions go to a dinner or a lunch" }]; out.leftovers_use = body.leftovers_use; }
  if (body.kids_day !== undefined) { if (!DAYS.includes(body.kids_day)) return [400, { error: "kids' night: Mon to Sun" }]; out.kids_day = body.kids_day; }
  if (body.backup_time !== undefined) { const t = time(body.backup_time, 0, 23 * 60 + 59); if (!t) return [400, { error: "backup time: 00:00 to 23:59" }]; out.backup_time = t; }
  if (body.backup_keep !== undefined) { const n = Math.round(Number(body.backup_keep)); if (!(n >= 3 && n <= 60)) return [400, { error: "keep 3 to 60 backups" }]; out.backup_keep = n; }
  // the children's names (kids' night and sticker charts) stay on the bot: never sent to the AI
  if (body.kids_names !== undefined) {
    if (!Array.isArray(body.kids_names)) return [400, { error: "children's names: a list" }];
    const names = [...new Set(body.kids_names.map(x => clean(String(x || "").replace(/<[^>]*>/g, " "), 20).replace(/[^\p{L}\p{M} '-]/gu, "").trim()).filter(Boolean))];
    if (names.length > 6) return [400, { error: "up to 6 children" }];
    out.kids_names = names;
  }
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
  if (req.method === "GET" && p === "/api/delivery-options") {
    if (!lan) return send(403,{error:"home network only"});
    const options=await checkDeliveryOptions(readJSON(DATA+"receipt-latest.json"),url.searchParams.get("refresh")==="1");
    return send(200,options ? {...options,hold:holdView(options.week),automatic:settings().reserve_evening===true} : {});
  }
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
  if (req.method === "GET" && /^\/fonts\/((lora|poppins-(regular|medium|bold))\.ttf|(inter-(regular|semibold|bold)|interdisplay-(light|bold|extrabold)|dmsans|gelasio|gelasio-italic)\.woff)$/.test(p)) {   // the looks' fonts (Settings → Appearance)
    try { res.writeHead(200, { "content-type": p.endsWith(".woff") ? "font/woff" : "font/ttf", "cache-control": "public, max-age=2592000" }); return res.end(fs.readFileSync(APP + "public" + p)); }
    catch { return send(404, { error: "not found" }); }
  }
  if (req.method === "GET" && ASSETS[p]) {
    const file = p === "/apple-touch-icon.png" ? "icon-180.png" : p.slice(1);
    try { res.writeHead(200, { "content-type": ASSETS[p], "cache-control": "public, max-age=86400" }); return res.end(fs.readFileSync(APP + "public/" + file)); }
    catch { return send(404, { error: "not found" }); }
  }
  if (req.method === "GET" && p === "/api/receipt") {
    const r = readJSON(DATA + "receipt-latest.json");
    return r ? send(200, { ...r, app_version: VERSION }) : send(404, { error: "no receipt yet" });
  }
  if (req.method === "GET" && p === "/api/job") return send(200, { running, ...job });
  if (req.method === "GET" && p === "/api/settings") return send(200, settingsView());
  if (req.method === "GET" && p === "/api/dinner-ideas") return send(200,dinnerView());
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
  if (req.method === "GET" && p === "/api/useby") return send(200, useByView());
  if (req.method === "GET" && p === "/api/cooknow") return send(200, { busy: cookNowBusy, ...(cookNowView() || {}) });
  if (req.method === "GET" && p === "/api/cookbook") return send(200, cookbookView());
  if (req.method === "GET" && p === "/api/cookbook/recipe") {
    const e = findRecipe(String(url.searchParams.get("id") || ""));
    if (!e) return send(404, { error: "not in your recipes" });
    return send(200, { entry: e, name: e.name, recipe: url.searchParams.get("scale") === "today" ? cookbookToday(e) : { ...asCookRecipe(e), from_site: siteRecipe(e, null).from_site } });
  }
  if (req.method === "GET" && p === "/api/kids") return send(200, kidsView());
  if (req.method === "GET" && p === "/api/settings/checks") return send(200, settingsChecks());
  if (req.method === "GET" && p === "/api/ordercheck") {
    const r = (() => { try { return buildReceipt(); } catch { return null; } })();
    if (!r) return send(404, { error: "no week planned yet" });
    return send(200, { busy: running && /basket check|order fix/.test(job.task || ""), status: r.status, week_start: r.week_start, ...r.order_check, lines: checkLines(r.order_check) });
  }
  if (req.method === "POST" && p === "/api/kids/addweek") {
    if (!lan) return send(403, { error: "home network only" });
    if (running) return send(409, { error: "busy", task: job.task });
    const r = readJSON(DATA + "receipt-latest.json");
    if (!r) return send(404, { error: "no week planned yet" });
    if (!["basket", "list"].includes(r.status)) return send(409, { error: "this week's order is placed, so the kids' meals start next week" });
    kidsAddWeek(); return send(202, { started: true });
  }
  if (req.method === "POST" && ["/api/ordercheck/run", "/api/ordercheck/fix"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    if (running) return send(409, { error: "busy", task: job.task });
    const r = readJSON(DATA + "receipt-latest.json");
    if (!r) return send(404, { error: "no week planned yet" });
    if (p === "/api/ordercheck/fix") {
      if (!["basket", "list"].includes(r.status)) return send(409, { error: `already ordered - add it in ${shop().site} instead` });
      orderFix(); return send(202, { started: true });
    }
    basketCheck(); return send(202, { started: true });
  }
  if (req.method === "GET" && p === "/api/compare") return send(200, { busy: compareBusy, on: settings().price_compare !== false, ...(compareView() || {}) });
  if (req.method === "GET" && p === "/api/christmas") return send(200, { busy: xmasBusy, ...christmasView() });
  if (req.method === "POST" && ["/api/compare/run", "/api/christmas"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    const body = await readBody(req);
    if (p === "/api/compare/run") {
      if (compareBusy) return send(409, { error: "already checking" });
      priceCompare(false).catch(e => console.error("price check:", e.message));
      return send(202, { started: true });
    }
    if (body.action === "plan") { if (!christmasPlanNow()) return send(409, { error: "already planning it" }); return send(202, { started: true, busy: true }); }
    if (body.action === "add") { const [code, out] = christmasAdd(body); return send(code, out); }
    const [code, out] = christmasSetup(body);
    return send(code, out);
  }
  if (req.method === "POST" && ["/api/useby", "/api/cooknow", "/api/cooknow/recipe", "/api/cookbook", "/api/cookbook/link", "/api/cookbook/text", "/api/cookbook/photo", "/api/kids"].includes(p)) {
    if (!lan) return send(403, { error: "home network only" });
    if (p === "/api/cooknow" || p === "/api/cookbook/photo") {               // a photo (optional for cook now)
      if (p === "/api/cooknow" ? cookNowBusy : cookbookBusy) return send(409, { error: "already on it, give it a moment" });
      const [code, jpeg] = await readJpeg(req, p === "/api/cooknow");
      if (code !== 200) return send(code, jpeg);
      if (p === "/api/cooknow") {
        cookNowBusy = true;
        try { const [c2, out] = await cookNowIdeas(jpeg); return send(c2, out); }
        catch (e) { console.error("cook now:", e.message); return send(502, { error: "couldn't come up with ideas (" + e.message.slice(0, 80) + ")" }); }
        finally { cookNowBusy = false; }
      }
      cookbookBusy = true;
      try { return send(200, { ok: true, entry: await importPhoto(jpeg) }); }
      catch (e) { return send(422, { error: "couldn't read a recipe from that photo: " + e.message.slice(0, 120) }); }
      finally { cookbookBusy = false; }
    }
    const body = await readBody(req);
    if (p === "/api/useby") { const [code, out] = useByUpdate(body); return send(code, out); }
    if (p === "/api/kids") { const [code, out] = kidsUpdate(body); return send(code, out); }
    if (p === "/api/cooknow/recipe") {
      if (cookNowBusy) return send(409, { error: "already on it, give it a moment" });
      cookNowBusy = true;
      try { const [code, out] = await cookNowRecipe(String(body.name || "")); return send(code, out); }
      catch (e) { console.error("cook now recipe:", e.message); return send(502, { error: "couldn't write the recipe (" + e.message.slice(0, 80) + ")" }); }
      finally { cookNowBusy = false; }
    }
    if (p === "/api/cookbook/link" || p === "/api/cookbook/text") {
      if (cookbookBusy) return send(409, { error: "already on it, give it a moment" });
      cookbookBusy = true;
      try { return send(200, { ok: true, entry: p === "/api/cookbook/link" ? await importLink(body.url) : await importText(body.text) }); }
      catch (e) { return send(422, { error: (p === "/api/cookbook/link" ? "couldn't read a recipe from that link: " : "couldn't read that recipe: ") + String(e.message).slice(0, 140) }); }
      finally { cookbookBusy = false; }
    }
    if (body.action === "remove") {                                         // out of the recipes, and out of next week's picks
      const id = String(body.id || "");
      if (!removeRecipe(id)) return send(404, { error: "not in your recipes" });
      const w = wishlist(); if ((w.requests || []).some(r => r.cookbook === id)) saveWishlist({ ...w, requests: w.requests.filter(r => r.cookbook !== id) });
      return send(200, { ok: true });
    }
    if (body.action === "plan" || body.action === "unplan") { const [code, out] = cookbookPick(body); return send(code, { ok: code === 200, ...out }); }   // next week's picks
    if (body.action === "thisweek") {                                       // a night this week becomes this recipe (re-plans that night's shopping)
      const e = findRecipe(String(body.id || ""));
      if (!e) return send(404, { error: "not in your recipes" });
      if (recipeFlags(e).allergy.length) return send(400, { error: "someone's allergic to something in it" });
      if (running) return send(409, { error: "busy", task: job.task });
      const r = readJSON(DATA + "receipt-latest.json");
      if (!r) return send(404, { error: "no week planned yet" });
      if (!["basket", "list"].includes(r.status)) return send(409, { error: `this week's shop has been ordered: change it in ${shop().site}, or pick it for next week` });
      const date = resolveDate(body.date), day = date && dayForDate(r.week_start, date);
      if (!day || date < londonToday()) return send(400, { error: "pick a night from today on" });
      swapMeal(day, { recipe: e.id });
      return send(202, { started: true, day, date });
    }
    return send(400, { error: "action must be remove, plan, unplan or thisweek" });
  }
  if (req.method === "GET" && p === "/api/report") return send(200, monthlyReport(Math.max(1, Math.min(12, Number(url.searchParams.get("months")) || 6))));
  if (req.method === "GET" && p === "/api/backup") return send(200, backupView());
  if (req.method === "POST" && p === "/api/backup/now") {
    if (!lan) return send(403, { error: "home network only" });
    const [code, out] = await backupNow("by hand");
    return send(code, out);
  }
  if (req.method === "POST" && p === "/api/essentials/voice") {
    if (!lan) return send(403, { error: "home network only", say: "Sorry, that only works at home." });
    const body = await readBody(req);
    const [code, out] = await voiceAdd(body);
    return send(code, out);
  }
  if (req.method === "GET" && p === "/api/essentials/voice-yaml") {
    if (!lan) return send(403, { error: "home network only" });
    const hh = String(req.headers.host || ""), host = url.searchParams.get("for") === "app" ? "127.0.0.1:8787" : /^[\w.-]{1,100}(:\d{1,5})?$/.test(hh) && !/^(localhost|127\.)/.test(hh) ? hh : "BOT_ADDRESS:8787";
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    return res.end(voiceYaml(host));
  }
  if (req.method === "GET" && p === "/api/recipe") {
    const sp = url.searchParams.get("spare");
    if (sp) {                                    // a spare dinner (the delivery moved later): its recipe, if it was written before it became spare
      const r = readJSON(DATA + "receipt-latest.json"), m = r && (r.spare || []).find(x => x.key === sp);
      const rec = ((readJSON(DATA + "recipes.json", {}) || {}).spare || {})[sp];
      if (!m) return send(404, { error: "no spare dinner " + sp });
      if (!rec || rec.name !== m.name) return send(404, { error: "no recipe yet", missing: true, name: m.name, can_make: false });
      return send(200, { spare: sp, name: m.name, written_at: rec.written_at, recipe: rec.recipe, step_pics: stepPics(m.name, rec.recipe) });
    }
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
  if (req.method === "POST" && ["/api/settings", "/api/cook/remote", "/api/alexa/timer", "/api/alexa/timer/cancel", "/api/wishlist", "/api/move", "/api/unpack", "/api/carry", "/api/skip", "/api/daymeals/plan", "/api/freezer/ideas", "/api/tea/start"].includes(p)) {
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
    if (p === "/api/tea/start") { const [code, out] = await teaStart(body); return send(code, out); }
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
  if (req.method === "POST" && ["/api/cupboard", "/api/rate", "/api/swap", "/api/swap-idea", "/api/swap-all"].includes(p)) {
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
    if (p === "/api/swap-all") {
      if (running) return send(409, { error: "busy", task: job.task });
      const r = readJSON(DATA + "receipt-latest.json"), pl = plan();
      if (!r || !pl) return send(404, { error: "no week planned yet" });
      if (!["basket", "list"].includes(r.status)) return send(409, { error: `already ordered - change it in ${shop().site} instead` });
      const today = londonToday(), left = (r.meals || []).filter(m => !m.away && m.date >= today && !(m.leftovers_of && m.leftovers_of.date < today));
      if (left.length < 2) return send(409, { error: left.length ? "only one dinner left this week: use Swap on it instead" : "no dinners left to swap this week" });
      swapMenu();
      return send(202, { started: true, dinners: left.length });
    }
    if (p === "/api/swap-idea") {
      if (running) return send(409, { error: "Another update is in progress." });
      const receipt = readJSON(DATA + "receipt-latest.json");
      const issue = ideaConflict(body, receipt, plan(), londonToday(), dinnerView());
      if (issue) return send(409, { error: issue });
      const day = dayForDate(receipt.week_start, body.date);
      if (!day) return send(400, { error: "Choose a date in this plan." });
      swapMeal(day, { idea: body.idea });
      return send(202, { started: true, day });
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
    const resume=url.searchParams.get("resume")==="1";
    const info=scheduleInfo();
    if(!resume && info.sunday && (info.claimed || info.paused))return send(202,{started:false,reason:info.paused?"paused":"already started"});
    weekly(resume);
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
