// nutrition.mjs - fills in nutrition (per adult portion) and allergens for recipes written before
// recipes included them. New recipes get them from recipes.mjs, so normally this has nothing to do.
// Usage: node nutrition.mjs
// Writes data/recipes.json. Uses the AI chosen in Settings (ai.mjs). Estimates, not lab values.
import { readJSON, writeJSON, DATA, ALLERGENS, tidyNutrition } from "./lib.mjs";
import { chatJSON, aiReady } from "./ai.mjs";

const store = readJSON(DATA + "recipes.json", { version: 1, recipes: {} });
const todo = Object.entries(store.recipes || {}).filter(([, r]) => r && r.recipe && !r.recipe.nutrition).slice(0, 14);
if (!todo.length) { console.log(JSON.stringify({ ok: true, filled: 0, note: "every recipe has nutrition" })); process.exit(0); }
const problem = aiReady();
if (problem) { console.error(problem); process.exit(1); }

const schema = {
  name: "nutrition",
  strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["items"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object", additionalProperties: false, required: ["date", "nutrition", "allergens"],
          properties: {
            date: { type: "string" },
            nutrition: {
              type: "object", additionalProperties: false,
              required: ["portion_g", "kcal", "protein_g", "carbs_g", "sugars_g", "fat_g", "saturates_g", "fibre_g", "salt_g"],
              properties: { portion_g: { type: "number" }, kcal: { type: "number" }, protein_g: { type: "number" }, carbs_g: { type: "number" }, sugars_g: { type: "number" }, fat_g: { type: "number" }, saturates_g: { type: "number" }, fibre_g: { type: "number" }, salt_g: { type: "number" } },
            },
            allergens: { type: "array", items: { type: "string", enum: Object.keys(ALLERGENS) } },
          },
        },
      },
    },
  },
};

const list = todo.map(([date, r]) => [
  `RECIPE ${date}: "${r.name}", serves ${r.recipe.serves || "the family"}.`,
  ...(r.recipe.ingredients || []).map(i => `- ${i.amount} ${i.item}`),
].join("\n"));
const user = [
  `For each recipe below, estimate the nutrition of ONE ADULT PORTION as served (adults get a full portion, children about three quarters), using typical UK supermarket product values: portion_g (cooked weight in grams), kcal, protein_g, carbs_g, sugars_g, fat_g, saturates_g, fibre_g, salt_g.`,
  `Also list which of the 14 UK allergens each recipe contains (keys: ${Object.keys(ALLERGENS).join(", ")}), including ones hidden in products (gluten in sausages, stock cubes and soy sauce; milk in butter; fish in Worcestershire sauce).`,
  `Answer with one item per recipe, using its date.`,
  "",
  ...list,
].join("\n");

const out = await chatJSON({ system: "You are a UK nutritionist who estimates the nutrition of home-cooked family meals.", user, schema, timeoutMs: 120000, job: "nutrition" });
const cur = readJSON(DATA + "recipes.json", { version: 1, recipes: {} });
let filled = 0;
for (const it of out.items || []) {
  const r = cur.recipes[it.date];
  if (!r || !r.recipe || r.recipe.nutrition) continue;
  const n = tidyNutrition(it.nutrition);
  if (!n) continue;
  r.recipe.nutrition = n;
  r.recipe.allergens = [...new Set((it.allergens || []).filter(k => ALLERGENS[k]))];
  filled++;
}
writeJSON(DATA + "recipes.json", cur);
console.log(JSON.stringify({ ok: true, filled, asked: todo.length }));
