// ha.mjs - when the bot runs as a Home Assistant app: sensors, phone notifications and the Meals calendar go
// straight into Home Assistant through the Supervisor, so no YAML is needed. Outside Home Assistant it does nothing.
// The app's options (Settings > Apps > Kitchen grocery bot > Configuration) arrive as environment variables (ha-run.sh).
import fs from "node:fs";
import { readJSON, writeJSON, DATA, DAYS, londonClock, settings, hhmmToMins, minsToHHMM, addDays } from "./lib.mjs";

const TOKEN = process.env.SUPERVISOR_TOKEN || "";
export const HA = !!TOKEN && process.env.HA_MODE === "1";
const SUP = (process.env.HA_SUPERVISOR_URL || "http://supervisor").replace(/\/+$/, "");
const CORE = process.env.HA_CORE_URL || SUP + "/core/api";
// the kitchen Echo (Alexa Devices integration): the app's "echo_speak_entity" option, e.g. notify.kitchen_speak
const ECHO = String(process.env.ECHO_SPEAK_ENTITY || "").trim();
const ECHO_OK = /^notify\.[a-z0-9_]+$/.test(ECHO);
const MEDIA = (process.env.HA_MEDIA_DIR || "/media").replace(/\/+$/, "");
const NOTIFY = String(process.env.NOTIFY_SERVICE || "").trim().replace(/^notify\./, "");
const CALENDAR = String(process.env.MEALS_CALENDAR || "").trim();
const SENT = DATA + "ha-sent.json";

async function core(method, path, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(CORE + path, { method, signal: ctl.signal, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    if (!r.ok) throw new Error(`Home Assistant said ${r.status}: ${text.slice(0, 160)}`);
    try { return JSON.parse(text); } catch { return text; }
  } finally { clearTimeout(t); }
}
export const haCall = (domain, service, data) => core("POST", `/services/${domain}/${service}`, data);

// the kitchen page's address on the home network (for pictures in sensors and notifications): the app's
// "kitchen_url" option, else Home Assistant's own address with port 8787
let kitchen = String(process.env.KITCHEN_URL || "").replace(/\/+$/, "");
export async function kitchenUrl() {
  if (kitchen || !HA) return kitchen;
  try { const c = await core("GET", "/config"); const u = c.internal_url || c.external_url || ""; if (u) kitchen = `http://${new URL(u).hostname}:8787`; } catch { /* not yet */ }
  return kitchen;
}
const abs = (base, p) => (p && base ? base + p : p ? p : "");

// a tap on a phone notification opens Kitchen inside the Home Assistant app (works away from home too)
let panel = null;
export async function panelPath() {
  if (panel !== null || !HA) return panel || "";
  try {
    const r = await fetch(SUP + "/addons/self/info", { headers: { authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    panel = j && j.data && j.data.slug && j.data.ingress ? `/hassio/ingress/${j.data.slug}` : "";
  } catch { return ""; }                       // try again next time
  return panel;
}

// dinner pictures for notifications go in Home Assistant's media folder, so the phone can show them anywhere
function mediaPicture(p) {
  const m = String(p || "").split("?")[0].match(/^\/(meal-pics|step-pics)\/([\w.-]+\.(jpg|jpeg|png|webp))$/i);
  if (!m || !fs.existsSync(MEDIA)) return null;
  const from = DATA + m[1] + "/" + m[2];
  if (!fs.existsSync(from)) return null;
  const dir = MEDIA + "/kitchen-grocery-bot";
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(from, dir + "/" + m[2]);
    const old = Date.now() - 21 * 864e5;
    for (const f of fs.readdirSync(dir)) { try { if (fs.statSync(dir + "/" + f).mtimeMs < old) fs.rmSync(dir + "/" + f); } catch { /* skip */ } }
    return `/media/local/kitchen-grocery-bot/${m[2]}`;
  } catch { return null; }
}

// ---------- sensors ----------
const lastSent = new Map();
let lastFull = 0;
async function setState(id, state, attributes, force) {
  const body = { state: state == null ? "unknown" : String(state).slice(0, 255), attributes };
  const sig = JSON.stringify(body);
  if (!force && lastSent.get(id) === sig) return;
  await core("POST", `/states/${id}`, body);
  lastSent.set(id, sig);
}
// breakfast or lunch today (Settings), for sensor.tea_tonight
const dmToday = (r, date, k) => { const x = r && r.day_meals && r.day_meals.on ? (r.day_meals[k] || []).find(y => y.date === date) : null; return x ? x.name : null; };
export async function haPublish({ costs = null, job = null, version = "", signin = null } = {}) {
  if (!HA || process.env.PUBLISH_SENSORS === "0") return;
  const force = Date.now() - lastFull > 15 * 60e3;          // Home Assistant forgets these on a restart: send them again now and then
  const base = await kitchenUrl();
  const r = readJSON(DATA + "receipt-latest.json");
  const st = settings();
  const bot = job && job.task ? `running: ${job.task}` : "idle";
  await setState("sensor.grocery_bot", bot, { friendly_name: "Grocery bot", icon: "mdi:robot", version, last_job: job ? job.message || null : null,
    last_ok: job ? job.ok : null, signin: signin && signin.state || null, kitchen_url: base ? base + "/kitchen" : null }, force);
  if (r) {
    const pic = m => (m && m.picture ? abs(base, m.picture.split("?")[0]) : null);
    const meals = (r.meals || []).map(m => ({ ...m, picture: pic(m) }));
    const prev = (r.previous_meals || []).map(m => ({ ...m, picture: pic(m) }));
    const total = r.order && r.order.total != null ? r.order.total : r.totals && r.totals.total;
    await setState("sensor.grocery_shop", total, { friendly_name: "Grocery shop", icon: "mdi:cart", unit_of_measurement: "GBP", device_class: "monetary",
      status: r.status, week_start: r.week_start, delivery: r.delivery, budget: r.budget, totals: r.totals, allergies: r.allergies, diets: r.diets, spice: r.spice,
      shop: r.shop && r.shop.name, app_version: r.app_version }, force);
    await setState("sensor.grocery_meals", meals.length, { friendly_name: "Grocery meals", icon: "mdi:silverware-fork-knife", meals, previous_meals: prev }, force);
    await setState("sensor.grocery_order", r.status, { friendly_name: "Grocery order", icon: "mdi:truck-delivery", ...(r.order || {}) }, force);
    const ch = r.order ? (r.order.substitutions || []).length + (r.order.unavailable || []).length : 0;
    await setState("sensor.grocery_order_changes", ch, { friendly_name: "Grocery order changes", icon: "mdi:swap-horizontal" }, force);
    const n = r.nutrition;
    await setState("sensor.grocery_nutrition", n && n.adult ? n.adult.kcal : "unknown", { friendly_name: "Grocery nutrition", icon: "mdi:nutrition", unit_of_measurement: "kcal",
      ...(n ? { dinners: n.dinners, adult: n.adult, child: n.child, adult_avg: n.adult_avg, adult_pct: n.adult_pct, high: n.high } : {}) }, force);
    const today = londonClock().date;
    const m = [...prev, ...meals].filter(x => x.date === today).pop();
    await setState("sensor.tea_tonight", m ? (m.away === "cupboard" ? "Cupboard tea" : m.away ? "No cooking tonight" : m.name) : "Nothing planned", { friendly_name: "Tea tonight", icon: "mdi:food",
      start_at: m && m.start_at ? m.start_at : null, ready_at: m && m.tea_at ? m.tea_at : null, started: !!(m && m.started_at),
      entity_picture: m && m.picture ? m.picture : null, picture_url: m && m.picture ? m.picture : "", ingredients: m ? m.ingredients || [] : [], people: m ? m.people || "" : "",
      cook_minutes: m ? m.cook_minutes || 0 : 0, steps: m ? m.steps || [] : [], kcal: m && m.nutrition ? m.nutrition.kcal : 0, nutrition: m && m.nutrition ? m.nutrition : {},
      lights: m && m.lights ? m.lights : {}, contains: m && m.contains ? m.contains : [], allergy_warning: m && m.allergy_warning ? m.allergy_warning : [],
      carbs: st.carbs && m && m.carbs ? m.carbs : null,
      breakfast: dmToday(r, today, "breakfasts"), lunch: dmToday(r, today, "lunches"), air_fryer: m && m.air_fryer ? m.air_fryer : null }, force);
  }
  if (costs && costs.totals) {
    await setState("sensor.grocery_costs", costs.totals.total, { friendly_name: "Grocery costs", icon: "mdi:cash-multiple", unit_of_measurement: "GBP", device_class: "monetary",
      offers_saved: costs.totals.offers_saved, waste_saved: costs.totals.waste_saved, own_brand_share: costs.totals.own_brand_share, saver_would_save: costs.saver_total,
      aisles: costs.aisles, dinners: costs.dinners, tips: (costs.tips || []).slice(0, 5).map(t => t.text) }, force);
  }
  if (force) lastFull = Date.now();
}

// ---------- phone notifications (the app's "notify_service" option, e.g. mobile_app_my_phone) ----------
export const haNotifyReady = () => HA && !!NOTIFY;
export async function haNotify(title, message, { url = null, image = null } = {}) {
  if (!haNotifyReady()) return false;
  const base = await kitchenUrl(), pp = await panelPath();
  const data = {};
  const link = url ? (/^https?:/.test(url) ? url : pp || (base ? base + url : null)) : null;
  if (link) { data.url = link; data.clickAction = link; }
  if (image) data.image = /^https?:/.test(image) ? image : mediaPicture(image) || abs(base, image);
  try { await haCall("notify", NOTIFY, { title, message, ...(Object.keys(data).length ? { data } : {}) }); return true; }
  catch (e) { console.error("Home Assistant notification failed:", e.message); return false; }
}

// ---------- the Meals calendar (the app's "meals_calendar" option, e.g. calendar.meals) ----------
export async function haCalendar(r) {
  if (!HA || !CALENDAR || !r || !r.meals) return 0;
  const sent = readJSON(SENT, {}) || {}; sent.calendar ||= {};
  const tea = settings().tea_time || "17:30", mins = hhmmToMins(tea) ?? 1050;
  let made = 0;
  for (const m of r.meals) {
    if (m.away || !m.date) continue;
    const key = `${m.date}|${m.name}`;
    if (sent.calendar[key]) continue;
    try {
      await haCall("calendar", "create_event", { entity_id: CALENDAR, summary: m.name, description: (m.ingredients || []).join(", ").slice(0, 900),
        start_date_time: `${m.date} ${tea}:00`, end_date_time: `${m.date} ${minsToHHMM(mins + 60)}:00` });
      sent.calendar[key] = new Date().toISOString(); made++;
    } catch (e) { console.error("Meals calendar:", e.message); break; }
  }
  const keepFrom = addDays(londonClock().date, -35);
  for (const k of Object.keys(sent.calendar)) if (k.slice(0, 10) < keepFrom) delete sent.calendar[k];
  writeJSON(SENT, sent);
  return made;
}

// ---------- what the weekly run, a swap or a problem tells your phone ----------
const money = n => "£" + Number(n || 0).toFixed(2);
const checkText = p => (p.orderCheck && p.orderCheck.length ? ` Order check: ${p.orderCheck.slice(0, 3).join("; ")}${p.orderCheck.length > 3 ? "…" : ""}.` : "");
export async function haResult(p, shopName = "Shop") {
  if (!haNotifyReady() || !p) return;
  if (p.status === "ok" && p.full_swap) {
    await haNotify(`New menu: ${money(p.total)}`, `The whole menu was swapped: ${(p.to || []).join(", ")}. The basket is updated.${checkText(p)}`, { url: "/kitchen?app=1&view=week" });
  } else if (p.status === "ok") {
    const over = p.over_budget_by > 0 ? ` (${money(p.over_budget_by)} over the food budget)` : "";
    await haNotify(`${shopName} basket ready: ${money(p.total)}`, `Food ${money(p.food)}, snacks ${money(p.extras)}${over}. ${(p.menu || []).join(", ")}.${p.notFound && p.notFound.length ? ` Not found: ${p.notFound.join(", ")}.` : ""}${checkText(p)}`, { url: "/kitchen?app=1&view=receipt" });
  } else if (p.status === "swapped") {
    await haNotify(`Dinner swapped: ${p.day || ""}`, `${p.from || "The old dinner"} is now ${p.to || "a new dinner"}. The basket is updated (${money(p.total)}).${checkText(p)}`, { url: "/kitchen?app=1&view=week" });
  } else if (p.status === "login_expired") {
    await haNotify(`${shopName} sign-in needed`, `The grocery bot needs you to sign in to ${shopName} again before it can shop. Open Kitchen in Home Assistant: Settings, then Sign in.`, { url: "/kitchen?app=1&view=more" });
  } else if (p.status === "error") {
    await haNotify("Grocery bot problem", `The ${p.step || "weekly run"} didn't finish: ${String(p.detail || "").split("\n").pop().slice(0, 180)}`, { url: "/kitchen?app=1" });
  }
}

// ---------- the kitchen Echo: speech and Alexa timers (no YAML; uses the Alexa Devices integration) ----------
export const haEchoReady = () => HA && ECHO_OK;
let echoDevice = "";
async function echoDeviceId() {
  if (echoDevice) return echoDevice;
  const t = String(await core("POST", "/template", { template: `{{ device_id('${ECHO}') }}` }) || "").trim();
  echoDevice = /^[0-9a-f]{10,64}$/i.test(t) ? t : "";
  return echoDevice;
}
// the same actions the old "-kitchen" webhook took: say, timer, cancel_timer, notify
export async function haKitchen(p) {
  if (!HA || !p) return false;
  try {
    if (p.action === "notify") return await haNotify(String(p.title || "Kitchen").slice(0, 60), String(p.message || "").slice(0, 300));
    if (!haEchoReady()) return false;
    if (p.action === "say") { await haCall("notify", "send_message", { entity_id: ECHO, message: String(p.message || "").slice(0, 400) }); return true; }
    if (p.action === "timer" || p.action === "cancel_timer") {
      const dev = await echoDeviceId();
      if (!dev) { console.error(`Kitchen Echo: couldn't find the Echo for ${ECHO}`); return false; }
      const label = String(p.label || "tea").toLowerCase().replace(/[^a-z ]/g, "").trim().slice(0, 24) || "tea";
      const minutes = Math.min(240, Math.max(0, Math.round(Number(p.minutes) || 0)));
      if (p.action === "timer" && !minutes) return false;
      await haCall("alexa_devices", "send_text_command", { device_id: dev, text_command: p.action === "timer" ? `set a ${label} timer for ${minutes} minutes` : `cancel the ${label} timer` });
      return true;
    }
  } catch (e) { console.error("Kitchen Echo:", e.message); }
  return false;
}

// after an order check: tell my phone (and the Echo) when the shop swapped or couldn't send something
export async function haOrderChanges(r, shopName = "Shop") {
  if (!HA || !r || !r.order) return 0;
  const subs = r.order.substitutions || [], unav = r.order.unavailable || [];
  const count = subs.length + unav.length;
  const sent = readJSON(SENT, {}) || {};
  const prev = sent.changes && sent.changes.week === r.week_start ? sent.changes.count : 0;
  if (count <= prev) { if (!sent.changes || sent.changes.week !== r.week_start) { sent.changes = { week: r.week_start, count }; writeJSON(SENT, sent); } return 0; }
  sent.changes = { week: r.week_start, count }; writeJSON(SENT, sent);
  const parts = [...subs.map(x => `${x.substitute_name || x.substitute} instead of ${x.ordered_name || x.ordered}`), ...unav.map(u => `${u.name || u.title} not available`)];
  await haNotify(`${shopName} changed ${count} item${count === 1 ? "" : "s"}`, parts.join("; ").slice(0, 300), { url: "/kitchen?app=1&view=receipt" });
  await haKitchen({ action: "say", message: `${shopName} changed ${count} item${count === 1 ? "" : "s"} in this week's shop. ${parts.slice(0, 4).join(". ")}.` });
  return count;
}

// ---------- once a minute: the weekly run at its time, and the "what's for tea" notification ----------
const DAY_OK = d => DAYS.includes(d) ? d : "Sun";
export function haSchedule({ running, weekly, receipt, orderCheck = null, delivery = null }) {
  if (!HA) return;
  const now = londonClock(), dow = DAYS[(new Date(now.date + "T12:00:00Z").getUTCDay() + 6) % 7];
  const sent = readJSON(SENT, {}) || {};
  let changed = false;
  if (process.env.WEEKLY_RUN !== "0") {
    const at = hhmmToMins(process.env.WEEKLY_TIME || "13:00") ?? 780;
    if (dow === DAY_OK(process.env.WEEKLY_DAY || "Sun") && now.mins >= at && now.mins <= at + 20 && sent.weekly !== now.date && !running()) {
      sent.weekly = now.date; changed = true;
      writeJSON(SENT, sent);
      console.log("Home Assistant app: starting the weekly run");
      weekly();
    }
  }
  // order checks: Sunday 8pm (after checkout), then on delivery day at 3pm, just before the slot and just after it
  if (orderCheck && process.env.ORDER_CHECKS !== "0") {
    const del = delivery || { weekday: "Mon", start: "18:00", end: "19:00" };
    const ds = hhmmToMins(del.start) ?? 1080, de = hhmmToMins(del.end) ?? 1140;
    const times = dow === "Sun" ? [1200] : dow === DAY_OK(del.weekday) ? [900, ds - 15, de + 30] : [];
    sent.orders ||= {};
    for (const t of times) {
      const key = `${now.date} ${minsToHHMM(t)}`;
      if (now.mins >= t && now.mins <= t + 20 && !sent.orders[key] && !running()) {
        sent.orders[key] = true; changed = true;
        for (const k of Object.keys(sent.orders)) if (k.slice(0, 10) < addDays(now.date, -14)) delete sent.orders[k];
        console.log("Home Assistant app: checking the order");
        orderCheck();
        break;
      }
    }
  }
  const teaAt = hhmmToMins(process.env.TEA_NOTIFY_TIME || "");
  if (teaAt != null && haNotifyReady() && now.mins >= teaAt && now.mins <= teaAt + 15 && sent.tea !== now.date) {
    sent.tea = now.date; changed = true;
    const r = receipt();
    const m = r && [...(r.previous_meals || []), ...(r.meals || [])].filter(x => x.date === now.date).pop();
    if (m && !m.away) {
      const bits = [m.people ? `For ${m.people}` : "", m.total_minutes || m.cook_minutes ? `about ${m.total_minutes || m.cook_minutes} minutes` : "", m.carbs && settings().carbs ? `${m.carbs.adult_g}g carbs (adult)` : ""].filter(Boolean);
      haNotify(`Tea tonight: ${m.name}`, (bits.join(", ") || "Tonight's dinner") + (m.allergy_warning && m.allergy_warning.length ? `. Contains ${m.allergy_warning.join(", ").toLowerCase()}: check before cooking.` : "."), { url: "/kitchen?app=1&view=tonight", image: m.picture ? m.picture.split("?")[0] : null });
    }
  }
  if (changed) writeJSON(SENT, sent);
}
