// freezer.mjs - "You could make these from the freezer": dinner ideas from what's in the freezer.
// The freezer list comes from a photo on the kitchen page (Cupboard → Photo of the freezer), like the cupboard list.
// Nothing is planned on its own: the kitchen page shows the ideas and you tap "Add to next week" (a family request).
// Usage: node freezer.mjs     writes data/freezer-ideas.json (Settings → Freezer ideas switches it off)
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { cfg, readJSON, writeJSON, DATA, cupboard, settings, allergyList, allergyHits, dietList, dietPrompt, dietCheckers, shop } from "./lib.mjs";
import { chatJSON } from "./ai.mjs";

const OUT = DATA + "freezer-ideas.json";
export const isFreezer = place => /freez/i.test(String(place || ""));
export const freezerItems = () => (cupboard().items || []).filter(i => isFreezer(i.place)).map(i => i.name);
export const freezerSig = items => crypto.createHash("sha1").update(items.map(s => s.toLowerCase()).sort().join("|")).digest("hex").slice(0, 12);

const schema = {
  name: "freezer_ideas",
  strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["ideas"],
    properties: {
      ideas: {
        type: "array",
        items: {
          type: "object", additionalProperties: false, required: ["name", "uses", "buy", "minutes", "why"],
          properties: {
            name: { type: "string" },
            uses: { type: "array", items: { type: "string" } },
            buy: { type: "array", items: { type: "string" } },
            minutes: { type: "integer" },
            why: { type: "string" },
          },
        },
      },
    },
  },
};

export function freezerView() {
  const items = freezerItems(), f = readJSON(OUT, null);
  const st = settings();
  return { on: st.freezer_ideas !== false, items, ideas: f && f.ideas ? f.ideas : [], at: f ? f.at : null,
    stale: !f || f.sig !== freezerSig(items), note: f && f.note ? f.note : null };
}

export async function freezerIdeas() {
  const st = settings(), c = cfg(), S = shop();
  if (st.freezer_ideas === false) return { ok: true, off: true };
  const items = freezerItems();
  if (!items.length) { writeJSON(OUT, { at: new Date().toISOString(), sig: freezerSig(items), ideas: [], note: "Nothing in the freezer list yet: take a photo of the freezer first." }); return { ok: true, ideas: 0 }; }
  const ALLERGY = allergyList(st), DIET = dietList(st), DIETX = dietCheckers(st);
  const recent = ((readJSON(DATA + "history.json", { weeks: [] }) || {}).weeks || []).slice(-3).flatMap(w => w.meals || []);
  const prompt = [
    `This UK family's freezer has: ${items.join("; ")}.`,
    `Suggest 4 different family dinners that use one or more of these freezer items as the main part, so they get used up. Each needs only a few cheap extra things from ${S.name}.`,
    `For each: "name" (a real dinner name), "uses" (the freezer items it uses, worded as in the list above), "buy" (2 to 5 short extra shop items, none of them from the freezer list), "minutes" (from freezer to table, including defrosting in the microwave if needed), and "why" (one short friendly line, under 14 words).`,
    recent.length ? `They had these recently, so suggest something different: ${recent.join("; ")}.` : "",
    ALLERGY.length ? `ALLERGIES IN THE HOUSE - STRICT: nothing may contain ${ALLERGY.map(a => a.name.toLowerCase()).join(", ")}.` : "",
    dietPrompt(DIET),
    `Do not use: ${(c.dislikes || []).length ? c.dislikes.join(", ") : "(no restrictions)"}. Family notes: ${c.family_notes || "none"}.`,
  ].filter(Boolean).join("\n");
  const out = await chatJSON({ system: "You are a practical UK family cook who hates waste.", user: prompt, schema, job: "freezer" });
  const okText = t => !allergyHits(t, ALLERGY).length && !allergyHits(t, DIETX).length;
  const ideas = (out.ideas || []).filter(i => i && i.name && [i.name, ...(i.uses || []), ...(i.buy || [])].every(okText)).slice(0, 5).map(i => ({
    name: String(i.name).slice(0, 60), uses: (i.uses || []).map(String).slice(0, 5), buy: (i.buy || []).map(String).slice(0, 6),
    minutes: Math.max(5, Math.min(180, Math.round(Number(i.minutes) || 30))), why: String(i.why || "").slice(0, 120),
  }));
  writeJSON(OUT, { at: new Date().toISOString(), sig: freezerSig(items), items, ideas });
  return { ok: true, ideas: ideas.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  freezerIdeas().then(r => console.log(JSON.stringify(r))).catch(e => { console.error("freezer ideas failed: " + e.message); process.exit(1); });
}
