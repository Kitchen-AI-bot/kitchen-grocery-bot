// stepics.mjs - AI pictures of the 3 or 4 key steps in each of this week's recipes (Settings > Dinner pictures >
// Pictures of the key steps), shown with those steps in cook mode. A step keeps its picture while the recipe's
// wording for that step stays the same, so it isn't paid for twice.
// Usage: node stepics.mjs              this week's recipes
//        node stepics.mjs --date D     one dinner (YYYY-MM-DD)
// Writes data/step-pics/*.jpg and data/step-pics.json. Made by the same company as the dinner pictures.
import fs from "node:fs";
import { readJSON, writeJSON, DATA, settings, dateForDay, DAYS, THEMES, keySteps, stepPicKey } from "./lib.mjs";
import { makeImage, picConfig } from "./ai.mjs";

const DIR = DATA + "step-pics/";
const KEEP = 300;                                   // pictures kept (oldest go first)
const MAX_RUN = 32;                                 // at most a week's worth in one go
const argv = process.argv.slice(2);
const ONE_DATE = (() => { const i = argv.indexOf("--date"); return i >= 0 ? argv[i + 1] : null; })();
const done = (o) => { console.log(JSON.stringify({ ok: true, made: 0, ...o })); process.exit(0); };

const st = settings();
if (st.step_pictures === false) done({ note: "step pictures are switched off" });
const pc = picConfig(st);
if (!pc.on) done({ note: "pictures are switched off" });
if (pc.problem) done({ note: pc.problem });
const plan = readJSON(DATA + "plan-latest.json");
if (!plan || !plan.meals) done({ note: "no plan yet" });
const recipes = readJSON(DATA + "recipes.json", { recipes: {} }).recipes || {};
fs.mkdirSync(DIR, { recursive: true });
const index = readJSON(DATA + "step-pics.json", { pics: {} });
index.pics ||= {};

function promptFor(meal, shows, stepText) {
  const theme = meal.theme && THEMES[meal.theme] ? ` (${THEMES[meal.theme].name} night)` : "";
  return [
    `A realistic photo of one step of cooking ${meal.name}${theme} at home: ${shows.replace(/\.+$/, "")}.`,
    `For context, the step says: "${stepText.slice(0, 300)}"`,
    `Close-up from slightly above in a UK home kitchen with natural light, showing the food in the pan, tray, bowl or on the board exactly as it should look at this point.`,
    `Real home cooking, not restaurant food. Hands are fine but no faces. No text, no labels, no logos, no packaging.`,
  ].join(" ");
}

const todo = [];
for (const [i, meal] of plan.meals.entries()) {
  if (meal.away) continue;
  const date = dateForDay(plan.week_start, meal.day || DAYS[i % 7]);
  if (ONE_DATE && date !== ONE_DATE) continue;
  const rec = recipes[date];
  if (!rec || rec.name !== meal.name || !rec.recipe) continue;
  for (const k of keySteps(rec.recipe)) {
    const text = rec.recipe.steps[k.index].text, key = stepPicKey(meal.name, text);
    const have = index.pics[key];
    if (have && fs.existsSync(DIR + have.file)) continue;
    if (!todo.some(t => t.key === key)) todo.push({ meal, date, key, text, shows: k.shows, step: k.index + 1 });
  }
}
if (!todo.length) done({ note: "every key step has a picture" });

let made = 0;
const failed = [];
let stop = false;
async function one(t) {
  process.stderr.write(`Making a step picture: ${t.meal.name}, step ${t.step}\n`);
  try {
    const { buf, type, model } = await makeImage(promptFor(t.meal, t.shows, t.text));
    const file = `${t.key}.${type}`;
    fs.writeFileSync(DIR + file, buf);
    const cur = readJSON(DATA + "step-pics.json", { pics: {} }); cur.pics ||= {};
    cur.pics[t.key] = { file, meal: t.meal.name, step: t.step, shows: t.shows, at: new Date().toISOString(), model, bytes: buf.length };
    const keys = Object.keys(cur.pics).sort((a, b) => (cur.pics[a].at < cur.pics[b].at ? 1 : -1));
    for (const k of keys.slice(KEEP)) { fs.rmSync(DIR + cur.pics[k].file, { force: true }); delete cur.pics[k]; }
    writeJSON(DATA + "step-pics.json", cur);
    made++;
  } catch (e) {
    failed.push(`${t.meal.name} step ${t.step}: ${e.message}`);
    if (/401|403|429|quota|billing|key|verif/i.test(e.message)) stop = true;     // no point trying the rest
  }
}
const queue = todo.slice(0, MAX_RUN);
await Promise.all([0, 1].map(async () => { while (queue.length && !stop) await one(queue.shift()); }));
console.log(JSON.stringify({ ok: !failed.length, made, failed: failed.slice(0, 5), left: Math.max(0, todo.length - MAX_RUN) }));
process.exit(failed.length && !made ? 2 : 0);
