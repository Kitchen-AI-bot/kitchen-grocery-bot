// mealpics.mjs - an AI picture of each dinner in this week's plan (Settings > Pictures).
// A dinner keeps its picture: when it comes round again the same picture is used, so it isn't paid for twice.
// Usage: node mealpics.mjs                 any dinner without a picture
//        node mealpics.mjs --redo "Name"   make a new picture for that dinner
// Writes data/meal-pics/*.jpg and data/meal-pics.json. Made by the company chosen in Settings > Dinner pictures
// (OpenAI, Google Gemini, OpenRouter or a local picture server; "Automatic" uses the one you have a key for).
import fs from "node:fs";
import { readJSON, writeJSON, DATA, mealPicKey, THEMES, dateForDay, DAYS } from "./lib.mjs";
import { makeImage, picConfig } from "./ai.mjs";

const DIR = DATA + "meal-pics/";
const KEEP = 150;                                    // pictures kept (oldest go first)
const argv = process.argv.slice(2);
const REDO = (() => { const i = argv.indexOf("--redo"); return i >= 0 ? argv[i + 1] : null; })();

const pc = picConfig();
if (!pc.on) { console.log(JSON.stringify({ ok: true, made: 0, note: "pictures are switched off" })); process.exit(0); }
if (pc.problem) { console.log(JSON.stringify({ ok: true, made: 0, note: pc.problem })); process.exit(0); }
const plan = readJSON(DATA + "plan-latest.json");
if (!plan || !plan.meals) { console.log(JSON.stringify({ ok: true, made: 0, note: "no plan yet" })); process.exit(0); }
const recipes = readJSON(DATA + "recipes.json", { recipes: {} }).recipes || {};
fs.mkdirSync(DIR, { recursive: true });
const index = readJSON(DATA + "meal-pics.json", { pics: {} });
index.pics ||= {};

function promptFor(meal, rec) {
  const items = rec && rec.recipe ? (rec.recipe.ingredients || []).filter(i => i.source !== "basics").map(i => String(i.item).replace(/\(.*?\)/g, "").replace(/,.*$/, "").trim()).filter(Boolean).slice(0, 7) : [];
  const theme = meal.theme && THEMES[meal.theme] ? THEMES[meal.theme].name : null;
  return [
    `A realistic, appetising photo of a home-cooked family dinner: ${meal.name}.`,
    items.length ? `It's made with ${items.join(", ")}.` : "",
    theme ? `A ${theme} night at home.` : "",
    `Served on everyday plates on a wooden kitchen table in a UK home, with the sides in bowls. Shot from slightly above in soft natural evening light, like a good recipe-book photo.`,
    `Generous family portions that look like real home cooking, not restaurant plating. No text, no labels, no logos, no packaging, no people or hands.`,
  ].filter(Boolean).join(" ");
}

const todo = [];
for (const [i, meal] of plan.meals.entries()) {
  if (meal.away || meal.leftovers_of) continue;                 // a leftovers night shows the picture of the night it was cooked
  const key = mealPicKey(meal.name);
  if (REDO && meal.name !== REDO) continue;
  const have = index.pics[key];
  if (!REDO && have && fs.existsSync(DIR + have.file)) continue;
  if (todo.some(t => t.key === key)) continue;
  const date = dateForDay(plan.week_start, meal.day || DAYS[i % 7]);
  todo.push({ meal, key, rec: recipes[date] && recipes[date].name === meal.name ? recipes[date] : null });
}
if (!todo.length) { console.log(JSON.stringify({ ok: true, made: 0, note: "every dinner has a picture" })); process.exit(0); }

let made = 0;
const failed = [];
for (const t of todo.slice(0, 10)) {
  process.stderr.write(`Making a picture: ${t.meal.name}\n`);
  try {
    const { buf, type, model } = await makeImage(promptFor(t.meal, t.rec));
    const old = index.pics[t.key];
    const file = `${t.key}.${type}`;
    fs.writeFileSync(DIR + file, buf);
    if (old && old.file !== file) fs.rmSync(DIR + old.file, { force: true });
    const cur = readJSON(DATA + "meal-pics.json", { pics: {} }); cur.pics ||= {};
    cur.pics[t.key] = { file, name: t.meal.name, at: new Date().toISOString(), model, bytes: buf.length };
    // keep the newest pictures only
    const keys = Object.keys(cur.pics).sort((a, b) => (cur.pics[a].at < cur.pics[b].at ? 1 : -1));
    for (const k of keys.slice(KEEP)) { fs.rmSync(DIR + cur.pics[k].file, { force: true }); delete cur.pics[k]; }
    writeJSON(DATA + "meal-pics.json", cur);
    made++;
  } catch (e) {
    failed.push(`${t.meal.name}: ${e.message}`);
    if (/401|403|429|quota|billing|key|verif/i.test(e.message)) break;     // no point trying the rest
  }
}
console.log(JSON.stringify({ ok: !failed.length, made, failed }));
process.exit(failed.length && !made ? 2 : 0);
