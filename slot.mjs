// slot.mjs - reads the delivery slot out of an order from the shop (basketeer's `orders list`, or Sainsbury's).
// The order objects aren't documented and may change shape, so this looks for slot-like fields by name:
//   { slot: { start: "2026-12-08T19:00:00Z", end: "…" } }, { deliverySlot: { startDateTime, endDateTime } },
//   { slotStart, slotEnd }, { deliveryDate: "2026-12-08", slotTime: "19:00-20:00" }, epoch milliseconds, …
// Returns { date: "YYYY-MM-DD", start: "HH:MM" | null, end: "HH:MM" | null, from: [paths used] } in London time, or null.
import { londonClock, minsToHHMM, hhmmToMins, addDays } from "./lib.mjs";

const SKIP = /item|product|line|substitut|refund|payment|card|address|customer|placed|created|updated|modified|amend|cut.?off|expir|birth|last|history|ordered.?at|order.?date|submitted|confirmed/i;
const SLOTISH = /slot|deliver|window|booking|fulfil|collection/i;
const START = /start|from|begin|open/i;
const END = /(^|[^a-z])to$|end|until|finish|close/i;
const DT = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const DATE = /^(\d{4}-\d{2}-\d{2})$/;
const TIME = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;
const WIN = /^(\d{1,2}):(\d{2})\s*(?:-|–|to)\s*(\d{1,2}):(\d{2})$/i;

// a date-time string or epoch number -> { date, mins } in London
function when(v) {
  if (typeof v === "number" && v > 1.4e12 && v < 2.6e12) { const d = new Date(v); const c = londonClock(d); return { date: c.date, mins: c.mins }; }
  if (typeof v !== "string") return null;
  const m = DT.exec(v.trim());
  if (!m) return null;
  if (m[4]) { const d = new Date(v.trim().replace(" ", "T")); if (isNaN(d)) return null; const c = londonClock(d); return { date: c.date, mins: c.mins }; }
  return { date: m[1], mins: Number(m[2]) * 60 + Number(m[3]) };            // no time zone: already shop (London) time
}

export function readSlot(order) {
  if (!order || typeof order !== "object") return null;
  const leaves = [];
  const walk = (o, path) => {
    if (Array.isArray(o)) { if (path.length < 3) o.slice(0, 3).forEach((x, i) => walk(x, [...path, String(i)])); return; }
    if (o && typeof o === "object") { for (const [k, v] of Object.entries(o)) if (!SKIP.test(k)) walk(v, [...path, k]); return; }
    leaves.push({ path, key: path[path.length - 1] || "", v: o });
  };
  walk(order, []);
  const score = l => (SLOTISH.test(l.path.join(".")) ? 2 : 0) + (/date|time|slot/i.test(l.key) ? 1 : 0);
  const starts = [], ends = [], dates = [], times = { start: [], end: [] }, wins = [];
  for (const l of leaves) {
    const p = l.path.join(".");
    const isNum = typeof l.v === "number";
    if (isNum && !/time|date|start|end|slot/i.test(l.key)) continue;
    const w = when(l.v);
    if (w) {
      if (END.test(l.key)) ends.push({ ...w, p, s: score(l) });
      else if (START.test(l.key)) starts.push({ ...w, p, s: score(l) + 1 });
      else if (w.mins === 0 && (SLOTISH.test(p) || /date|day/i.test(l.key))) dates.push({ date: w.date, p, s: score(l) });   // a date written as midnight
      else if (SLOTISH.test(p)) starts.push({ ...w, p, s: score(l) });
      continue;
    }
    if (typeof l.v !== "string") continue;
    const v = l.v.trim();
    let m;
    if ((m = WIN.exec(v))) { wins.push({ start: Number(m[1]) * 60 + Number(m[2]), end: Number(m[3]) * 60 + Number(m[4]), p, s: score(l) }); continue; }
    if ((m = DATE.exec(v)) && (SLOTISH.test(p) || /date|day/i.test(l.key))) { dates.push({ date: m[1], p, s: score(l) }); continue; }
    if ((m = TIME.exec(v))) {
      const mins = Number(m[1]) * 60 + Number(m[2]);
      if (END.test(l.key)) times.end.push({ mins, p, s: score(l) }); else if (START.test(l.key)) times.start.push({ mins, p, s: score(l) });
    }
  }
  const best = a => a.slice().sort((x, y) => y.s - x.s)[0] || null;
  const ok = (a, b) => b - a >= 30 && b - a <= 360;                       // a slot is half an hour to six hours long
  // 1. full date-times: a start, and an end on the same day
  const s = best(starts);
  if (s) {
    const e = best(ends.filter(x => x.date === s.date && ok(s.mins, x.mins)));
    return { date: s.date, start: minsToHHMM(s.mins), end: e ? minsToHHMM(e.mins) : null, from: [s.p, e && e.p].filter(Boolean) };
  }
  const e0 = best(ends);
  // 2. a date, with a "19:00-20:00" window or separate start and end times
  const d = best(dates) || (e0 ? { date: e0.date, p: e0.p } : null);
  if (!d) return null;
  const w = best(wins.filter(x => ok(x.start, x.end)));
  if (w) return { date: d.date, start: minsToHHMM(w.start), end: minsToHHMM(w.end), from: [d.p, w.p] };
  const ts = best(times.start), te = best(times.end.filter(x => !ts || ok(ts.mins, x.mins)));
  if (ts) return { date: d.date, start: minsToHHMM(ts.mins), end: te ? minsToHHMM(te.mins) : null, from: [d.p, ts.p, te && te.p].filter(Boolean) };
  return { date: d.date, start: null, end: null, from: [d.p] };
}

// a slot with a missing start or end gets the usual slot's length
export function fillSlot(slot, usual) {
  if (!slot) return null;
  const len = Math.max(30, (hhmmToMins(usual.end) ?? 1140) - (hhmmToMins(usual.start) ?? 1080));
  const st = slot.start || (slot.end ? minsToHHMM(hhmmToMins(slot.end) - len) : usual.start);
  const en = slot.end || minsToHHMM(hhmmToMins(st) + len);
  return { date: slot.date, start: st, end: en };
}

// Availability is a suggestion only. The confirmed order drives meal changes.
export function deliveryOptions(rows, preferred, now = Date.now()) {
  const target = hhmmToMins(preferred.start);
  const days = [preferred.date, addDays(preferred.date, 1)].map(date => {
    const offers = [];
    let seen = false, unknown = false;
    for (const row of Array.isArray(rows) ? rows : []) {
      const start = when(row?.start), end = when(row?.end);
      if (start?.date !== date) continue;
      seen = true;
      if (row.status === 'Unavailable' || Date.parse(row.start) <= now) continue;
      if (row.status !== 'Available' || !Number.isFinite(Date.parse(row.start)) ||
          end?.date !== date || end.mins <= start.mins) { unknown = true; continue; }
      offers.push({date, start:minsToHHMM(start.mins), end:minsToHHMM(end.mins),
        fee:Number.isFinite(row.charge) ? row.charge : null});
    }
    const distance = s => Math.abs(hhmmToMins(s.start) - target);
    offers.sort((a,b) => distance(a)-distance(b) ||
      Number(b.end===preferred.end)-Number(a.end===preferred.end) ||
      (a.fee ?? Infinity)-(b.fee ?? Infinity));
    return {date, best:offers[0] || null, full:seen && !unknown && !offers.length};
  });
  const [first, second] = days;
  return {checked:new Date(now).toISOString(), days,
    suggested:first.best || second.best, fallback:!first.best && !!second.best};
}
