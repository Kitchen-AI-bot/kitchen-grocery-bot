// report.mjs - the monthly spending report (History → Monthly spending), from data/spend.json.
// A week counts in the month its shop starts. The monthly budget is Settings → Budget → Monthly budget,
// or the weekly budgets × 52 ÷ 12 when it isn't set.
import { readJSON, DATA, cfg, settings, r2, londonToday } from "./lib.mjs";
import { dayMealBudget } from "./daymeals.mjs";

const mondaysIn = ym => {               // how many shops start in a month (weeks start on Monday)
  const [y, m] = ym.split("-").map(Number); let n = 0;
  for (let d = 1; d <= 31; d++) { const dt = new Date(Date.UTC(y, m - 1, d)); if (dt.getUTCMonth() !== m - 1) break; if (dt.getUTCDay() === 1) n++; }
  return n;
};
export function autoMonthlyBudget() {
  const c = cfg();
  return Math.round(((Number(c.weekly_budget_gbp) || 0) + dayMealBudget().total) * 52 / 12);
}
export function monthlyReport(count = 6) {
  const weeks = (readJSON(DATA + "spend.json", { weeks: {} }) || {}).weeks || {};
  const st = settings(), budget = Number(st.monthly_budget_gbp) || autoMonthlyBudget();
  const today = londonToday(), cur = today.slice(0, 7);
  const months = [];
  const d = new Date(cur + "-15T12:00:00Z");
  for (let i = 0; i < count; i++) {
    const ym = d.toISOString().slice(0, 7);
    const ws = Object.entries(weeks).filter(([wk]) => wk.slice(0, 7) === ym).map(([wk, w]) => ({ week: wk, ...w })).sort((a, b) => (a.week < b.week ? -1 : 1));
    const sum = k => r2(ws.reduce((t, w) => t + (Number(w[k]) || 0), 0));
    const dinnersCost = sum("dinners_cost"), dinnerN = ws.reduce((t, w) => t + (Number(w.dinner_count) || 0), 0);
    const all = mondaysIn(ym), total = sum("total");
    const m = { month: ym, name: new Date(ym + "-15T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }), shops: ws.length, shops_in_month: all,
      total, food: sum("food"), extras: sum("extras"), essentials: sum("essentials"), daymeals: sum("daymeals"), offers: sum("savings"), waste: sum("waste_saved"),
      per_dinner: dinnerN ? r2(dinnersCost / dinnerN) : null, dinners: dinnerN, budget, weeks: ws.map(w => ({ week: w.week, total: w.total })) };
    if (ym === cur && ws.length && ws.length < all) m.projected = r2((total / ws.length) * all);
    months.push(m);
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
  }
  return { budget, budget_auto: !(Number(st.monthly_budget_gbp) > 0), auto_budget: autoMonthlyBudget(), current: months[0], months: months.reverse() };
}
