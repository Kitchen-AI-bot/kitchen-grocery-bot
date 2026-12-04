// cupboardscan.mjs - reads a photo of a kitchen cupboard with the chosen AI (ai.mjs) and lists the
// cooking ingredients in it, named the way the planner and the Tesco search use them.
import { chatJSON } from "./ai.mjs";

// names too vague to be useful: "sauce" would match every sauce in every recipe
const VAGUE = new Set(["sauce", "sauces", "tin", "tins", "can", "cans", "jar", "jars", "packet", "packets", "box", "boxes",
  "bottle", "bottles", "spice", "spices", "herb", "herbs", "seasoning", "seasonings", "food", "condiment", "condiments",
  "item", "items", "ingredient", "ingredients", "groceries", "snack", "snacks", "tinned food", "dried food", "mix", "paste",
  "powder", "oil", "unknown", "misc", "other"]);

// brand names stop "heinz baked beans" matching the planner's "baked beans 415g", so they come off
const BRANDS = /\b(heinz|napolina|uncle ben'?s|ben'?s original|oxo|knorr|bisto|dolmio|loyd grossman|schwartz|tesco|tesco finest|finest|stockwell|hearty food co|sharwood'?s|patak'?s|blue dragon|kikkoman|amoy|colman'?s|hellmann'?s|branston|princes|batchelors|old el paso|ragu|homepride|mutti|cirio|baxters|maggi|kallo|sainsbury'?s|asda|lidl|aldi|crosse ?& ?blackwell|levi roots|nando'?s|encona|lea ?& ?perrins|bramwells|everyday)\b/g;
// "Heinz Baked Beans 4 x 415g" -> "baked beans"
export function tidyName(s) {
  let n = String(s || "").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(BRANDS, " ")
    .replace(/\(.*?\)/g, " ")
    .replace(/\b\d+(\.\d+)?\s*(x|g|kg|ml|l|ltr|litre|litres|pack|pk|tins?|cans?|jars?)\b/g, " ")
    .replace(/\bx\s*\d+\b/g, " ")
    .replace(/[0-9]+/g, " ")
    .replace(/[^a-z' &-]+/g, " ")
    .replace(/\s+/g, " ").trim();
  n = n.split(" ").slice(0, 4).join(" ").slice(0, 40).trim();
  if (n.length < 3 || VAGUE.has(n)) return "";
  return n;
}

const schema = {
  name: "cupboard_scan",
  strict: true,
  schema: {
    type: "object", additionalProperties: false, required: ["items", "note"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object", additionalProperties: false, required: ["name", "sure"],
          properties: { name: { type: "string" }, sure: { type: "boolean" } },
        },
      },
      note: { type: "string" },
    },
  },
};

const PROMPT = [
  "This is a photo of a kitchen cupboard in a UK family home. List the food in it that is useful for cooking dinners:",
  "tins, jars, cooking sauces, pasta, rice, noodles, grains, pulses, stock, gravy, herbs and spices, oils and vinegars, flour,",
  "condiments, cooking packets and meal kits.",
  "Ignore snacks, sweets, biscuits, crisps, cereals, drinks, tea, coffee, baby food, medicines, cleaning products, crockery",
  "and anything that isn't food.",
  "Name each item the way it would appear on a shopping list: 1 to 3 words, lower case, generic, no brand names and no sizes.",
  "Be specific enough to shop with, for example: \"chopped tomatoes\", \"baked beans\", \"basmati rice\", \"spaghetti\",",
  "\"chicken stock cubes\", \"soy sauce\", \"tomato puree\", \"curry powder\", \"olive oil\", \"coconut milk\", \"gravy granules\".",
  "Never use a vague word on its own, such as \"sauce\", \"tins\", \"spices\", \"jar\" or \"packet\".",
  "If there are several of the same thing, list it once.",
  "Set sure to false when you cannot read the label clearly and are guessing from the shape or colour.",
  "If the photo isn't of a cupboard with food, or is too dark or blurry to read, return no items and say why in note",
  "(one short sentence). Otherwise note is an empty string.",
].join(" ");

export async function scanCupboard(jpeg) {
  const out = await chatJSON({
    system: "You read photos of kitchen cupboards and list what is in them, accurately and without guessing wildly.",
    user: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + jpeg.toString("base64"), detail: "high" } }],
    schema, timeoutMs: 90000, job: "cupboard",
  });

  const seen = new Map();
  for (const it of out.items || []) {
    const name = tidyName(it.name);
    if (!name) continue;
    const prev = seen.get(name);
    seen.set(name, { name, sure: (prev ? prev.sure : false) || it.sure !== false });
  }
  return { items: [...seen.values()].slice(0, 60), note: String(out.note || "").slice(0, 200) };
}
