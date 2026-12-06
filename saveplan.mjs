// saveplan.mjs (v2) - records this week's dinners in data/history.json so they aren't repeated soon.
// A swap later in the same week replaces that week's entry instead of adding a new one.
import { readJSON, writeJSON, DATA } from "./lib.mjs";

const plan = readJSON(DATA + "plan-latest.json");
if (!plan) { console.log("No plan to save."); process.exit(0); }
const h = readJSON(DATA + "history.json", { weeks: [] });
const meals = plan.meals.filter(m => !m.away && !m.leftovers_of).map(m => m.name);   // takeaway / out nights and leftovers nights aren't dinners to avoid repeating
const last = h.weeks[h.weeks.length - 1];
const entry = { date: new Date().toISOString().slice(0, 10), week_start: plan.week_start || null, meals };
if (last && plan.week_start && last.week_start === plan.week_start) {
  h.weeks[h.weeks.length - 1] = entry;
  console.log("Updated this week's entry.");
} else if (last && JSON.stringify(last.meals) === JSON.stringify(meals)) {
  console.log("Already saved, nothing to do.");
} else {
  h.weeks.push(entry);
  console.log("Saved " + meals.length + " meals. Weeks in history: " + h.weeks.length);
}
writeJSON(DATA + "history.json", h);
