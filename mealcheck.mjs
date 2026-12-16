// mealcheck.mjs - the order check: does every dinner have what it needs, and did it really go in the basket?
//   needsFor(meal)                    the must-haves a dinner calls for (tacos -> taco shells and seasoning, curry -> rice...)
//   missingNeeds(meal, haveText)      the must-haves `haveText` doesn't cover
//   addNeeds(meals, ctx)              planner: adds the missing must-haves to each dinner's shopping (returns notes)
//   proteinGaps(meal, haveText)       "Chicken fajitas" with no chicken on the list
//   orderCheck(plan, preview, ctx)    after the basket is filled: anything a dinner needs that isn't coming
//   basketProof(lines, basket)        the real shop basket against what the bot put in it (by product number)
//   aiDoubleCheck(meals, ctx)         one AI pass for anything else a dinner's steps use that isn't on its list
// Things in the cupboard and the weekly staples count as "have".

const lower = s => String(s || "").toLowerCase();
const PASTA = /pasta|penne|fusilli|macaroni|rigatoni|tagliatelle|linguine|spaghetti|ravioli|tortellini|gnocchi|conchiglie|farfalle|orzo|lasagn|pappardelle|casarecce|cavatappi/;
const CURRY = /curry|tikka|masala|korma|jalfrezi|balti|madras|dhansak|rogan josh|dopiaza|vindaloo|massaman|\bdh?al\b|saag|bhuna|pasanda|butter chicken/;

// [id, dish name pattern, what counts as having it, what it's called, what to buy (term or fn(name)), people one pack feeds, rough £, options]
// The add is bought once per dinner (quantity from the people eating), and only when nothing on the list, in the cupboard or in
// the staples already covers it. week: true means a pack bought for another dinner that week covers it (rice, pasta, potatoes).
const RULES = [
  ["taco-shells", /\btacos?\b/, /taco shell|tortilla|soft taco|taco kit|stand ?(n|'n'|and) ?stuff|\bwraps?\b|taco boat/, "taco shells or soft tortillas", "taco shells 12 pack", 4, 1.2],
  ["taco-seasoning", /\btacos?\b/, /seasoning|spice mix|taco kit|fajita kit|chilli powder|cumin|smoked paprika|chipotle|cajun|mexican spice/, "taco seasoning", "taco seasoning mix", 99, 0.9],
  ["wraps", /fajita|burrito(?! bowl)|enchilada|quesadilla|\bwraps?\b/, /tortilla|\bwraps?\b|fajita kit|burrito kit|enchilada kit|flatbread|lettuce (wrap|cup)/, "tortilla wraps", "tortilla wraps 8 pack", 4, 1.2],
  ["fajita-seasoning", /fajita/, /seasoning|fajita kit|spice mix/, "fajita seasoning", "fajita seasoning mix", 99, 1.2],
  ["mexican-seasoning", /burrito|enchilada/, /seasoning|spice mix|\bkit\b|chilli powder|cumin|paprika|chipotle|enchilada sauce|salsa|mexican/, "Mexican seasoning", "fajita seasoning mix", 99, 1.2],
  ["chilli-seasoning", /chilli con carne|chili con carne/, /seasoning|spice mix|chilli powder|chili powder|\bkit\b|cooking sauce|chilli con carne (sauce|mix)|cumin|chipotle/, "chilli seasoning", "chilli con carne seasoning mix", 99, 0.9],
  ["nachos", /nachos/, /nacho|tortilla chips/, "tortilla chips", "tortilla chips 200g", 3, 1.0],
  ["burger-buns", /burger(?! bowl| salad)|sloppy joe|slider/, /\bbuns?\b|\brolls?\b|brioche|\bbaps?\b|ciabatta|lettuce (wrap|cup)|bunless/, "burger buns", "burger buns 4 pack", 4, 1.1, { breadDiet: true }],
  ["hotdog-rolls", /hot ?dogs?/, /\brolls?\b|\bbuns?\b|brioche|baguette|\bbaps?\b/, "hot dog rolls", "hot dog rolls 6 pack", 3, 1.0, { breadDiet: true }],
  ["hotdog-sausages", /hot ?dogs?/, /sausage|frankfurter|hot dogs?(?!\s*(rolls?|buns?))|bratwurst|chipolata/, "hot dog sausages", "frankfurters 8 pack", 4, 1.5],
  ["pitta", /kebab|gyros|souvlaki|shawarma|doner/, /pitta|flatbread|naan|\bwraps?\b|tortilla|rice|couscous|chips|fries|potato|bulgur|salad/, "pitta breads (or rice)", "pitta breads 6 pack", 3, 0.8, { breadDiet: true }],
  ["pizza-base", /pizza|calzone/, /pizza|\bbases?\b|dough|flatbread|naan|\bwraps?\b|tortilla|pitta|french bread|baguette|ciabatta|muffin/, "pizza bases", "pizza bases 2 pack", 3, 1.5, { breadDiet: true }],
  ["lasagne-sheets", /lasagne|lasagna/, /lasagn/, "lasagne sheets", "lasagne sheets 250g", 6, 1.0],
  ["spaghetti", /spaghetti|spag bol|bolognese|carbonara|\bragu\b|linguine|meatballs? (with|and|&|in) (pasta|spaghetti|tomato)/, new RegExp(PASTA.source + "|courgetti"), "spaghetti or pasta", "spaghetti 500g", 5, 0.8, { week: true, unless: /lasagn|jacket|potato|rice|cottage|shepherd|\bpie\b|chilli|courgetti|bake|soup|toastie|sandwich|pizza/ }],
  ["pasta", /pasta|penne|fusilli|macaroni|mac (and|&|n) cheese|rigatoni|tagliatelle|farfalle|orzo|conchiglie|ravioli|tortellini|gnocchi/, PASTA, "pasta", name => pastaFor(name), 5, 0.8, { week: true }],
  ["curry-side", CURRY, /rice|naan|chapati|roti|flatbread|poppadom|biryani|paratha|pilau|bombay potato|chips/, "rice or naan", "basmati rice 1kg", 10, 1.8, { week: true, unless: /biryani|soup|pie|pasty|noodle|katsu (burger|sandwich)/ }],
  ["chilli-side", /chilli con carne|chili con carne|\bchilli\b(?! (sauce|flakes|chicken|prawns?|beef noodles|jam|oil))/, /rice|tortilla|nacho|jacket|potato|\bwraps?\b|bread|chips|fries|taco|cornbread|quinoa|couscous/, "rice (or another side)", "long grain rice 1kg", 10, 1.0, { week: true, unless: /sweet chilli|chilli (chicken|prawn|beef|noodle|salmon|pasta)|jacket|potato|nachos|tacos?|burrito|enchilada|\bwraps?\b|fries|chips|hot ?dogs?|quesadilla|mac (and|&|n) cheese/ }],
  ["noodles", /chow mein|lo mein|pad thai|noodle|ramen|singapore|udon|yakisoba/, /noodle|ramen|udon/, "noodles", "egg noodles 300g", 3, 1.0],
  ["stirfry-base", /stir[ -]?fr(y|ied)|teriyaki|sweet (and|&|n) sour|kung pao|black bean|satay|szechuan|sichuan|hoisin|katsu curry|crispy chilli beef|orange chicken|lemon chicken/, /rice|noodle|udon|ramen|chips/, "rice or noodles", name => /stir[ -]?fr/.test(name) ? "egg noodles 300g" : "long grain rice 1kg", 3, 1.0, { week: true, unless: /noodle|rice|chow mein|pad thai|ramen|udon|soup|wrap|burger|salad/ }],
  ["risotto-rice", /risotto/, /risotto|arborio|carnaroli/, "risotto rice", "arborio risotto rice 500g", 5, 1.5],
  ["paella-rice", /paella|jambalaya/, /rice/, "rice", "paella rice 500g", 5, 1.5],
  ["rice-dish", /fried rice|rice bowl|\bpilau\b|\bpilaf\b|biryani|burrito bowl|rice (and|&|n) peas|kedgeree/, /rice/, "rice", "long grain rice 1kg", 10, 1.0, { week: true }],
  ["jacket", /jacket potato|baked potato|loaded potato|jacket spud/, /potato/, "baking potatoes", "baking potatoes 4 pack", 4, 1.2],
  ["chips", /(?<!tortilla |corn |kale |veg |vegetable |pitta )\bchips\b|\bfries\b|steak frites/, /chips|fries|wedges|potato/, "chips", "oven chips 1.5kg", 6, 2.0],
  ["mash", /\bmash\b|mashed|bangers|cottage pie|shepherd'?s pie|fish pie|cumberland pie/, /mash|potato|celeriac|swede/, "potatoes or mash", "potatoes 2kg", 6, 1.5, { week: true }],
  ["roast-potatoes", /roast dinner|sunday roast|roast (chicken|beef|pork|lamb|gammon|turkey) dinner/, /potato|roasties|parsnip|yorkshire/, "potatoes", "potatoes 2kg", 6, 1.5, { week: true }],
  ["couscous", /couscous/, /couscous/, "couscous", "couscous 500g", 6, 1.0],
  ["pastry", /\bpie\b|pasty|pasties|wellington|sausage rolls?|\btart\b|quiche|galette|strudel/, /pastry|\bpies?\b|pasty|pasties|wellington|quiche|tart|sausage roll|mash|potato|filo|puff|crumble/, "pastry (or a mash topping)", name => /filo/.test(name) ? "filo pastry 270g" : "ready rolled puff pastry 320g", 6, 1.3, { unless: /pie (and|&|n) mash|cottage|shepherd|fish pie|cumberland|pie(ce)?s? of/ }],
  ["coconut-milk", /thai (green|red|yellow)|massaman|laksa|rendang|coconut (curry|dhal|dal)/, /coconut (milk|cream)|curry kit|cooking sauce|curry sauce/, "coconut milk", "coconut milk 400ml", 6, 1.0],
];
function pastaFor(name) {
  const n = lower(name);
  for (const [re, t] of [[/penne/, "penne pasta 500g"], [/macaroni|mac (and|&|n) cheese/, "macaroni 500g"], [/gnocchi/, "gnocchi 500g"], [/tagliatelle/, "tagliatelle 500g"], [/rigatoni/, "rigatoni 500g"],
    [/farfalle/, "farfalle pasta 500g"], [/orzo/, "orzo 500g"], [/ravioli/, "fresh ravioli 300g"], [/tortellini/, "fresh tortellini 300g"], [/linguine/, "linguine 500g"], [/spaghetti/, "spaghetti 500g"]]) if (re.test(n)) return t;
  return "fusilli pasta 500g";
}

// things the cooking steps use that need buying: [step words, what counts as having it, what it's called, what to buy, people one pack feeds, rough £]
const STEP_ITEMS = [
  [/taco shells?/, /taco shell|tortilla|taco kit|stand ?(n|'n'|and) ?stuff|taco boat/, "taco shells", "taco shells 12 pack", 4, 1.2],
  [/tortillas?|\bwraps?\b(?! (it|them|in foil|tightly))/, /tortilla|\bwraps?\b|\bkit\b|flatbread/, "tortilla wraps", "tortilla wraps 8 pack", 4, 1.2],
  [/taco seasoning|taco spice/, /seasoning|spice mix|\bkit\b/, "taco seasoning", "taco seasoning mix", 99, 0.9],
  [/fajita seasoning|fajita spice/, /seasoning|spice mix|\bkit\b/, "fajita seasoning", "fajita seasoning mix", 99, 1.2],
  [/pitta/, /pitta|flatbread/, "pitta breads", "pitta breads 6 pack", 3, 0.8],
  [/\bnaans?\b/, /naan/, "naan breads", "plain naan breads 2 pack", 2, 1.0],
  [/\bnoodles?\b/, /noodle|ramen|udon/, "noodles", "egg noodles 300g", 3, 1.0],
  [/(?<!(cauliflower|broccoli) )\brice\b(?! (vinegar|wine|noodles?|paper|cakes?|crackers?))/, /rice/, "rice", "long grain rice 1kg", 10, 1.0, true],
  [/spaghetti|\bpasta\b|penne|fusilli|macaroni|tagliatelle|linguine|rigatoni/, PASTA, "pasta", null, 5, 0.8, true],
  [/burger buns?|brioche buns?|bread rolls?|\bbuns\b|\bbaps\b/, /\bbuns?\b|\brolls?\b|brioche|\bbaps?\b|ciabatta/, "bread rolls", "burger buns 4 pack", 4, 1.1],
  [/hot ?dog rolls?|finger rolls?/, /\brolls?\b|\bbuns?\b|brioche/, "hot dog rolls", "hot dog rolls 6 pack", 3, 1.0],
  [/pizza bases?|pizza dough/, /pizza|\bbases?\b|dough|flatbread|naan|tortilla/, "pizza bases", "pizza bases 2 pack", 3, 1.5],
  [/lasagne sheets?|lasagna sheets?/, /lasagn/, "lasagne sheets", "lasagne sheets 250g", 6, 1.0],
  [/puff pastry|shortcrust|filo/, /pastry|filo|\bpies?\b/, "pastry", "ready rolled puff pastry 320g", 6, 1.3],
  [/couscous/, /couscous/, "couscous", "couscous 500g", 6, 1.0],
  [/coconut milk/, /coconut (milk|cream)/, "coconut milk", "coconut milk 400ml", 6, 1.0],
  [/(?<!sweet )\bpotato(es)?\b|\bmash (the|it)/, /potato|mash|chips|wedges|hash brown/, "potatoes", "potatoes 2kg", 6, 1.5, true],
  [/sweet potato/, /sweet potato/, "sweet potatoes", "sweet potatoes 1kg", 4, 1.2],
  [/tortilla chips|nachos/, /tortilla chips|nacho/, "tortilla chips", "tortilla chips 200g", 3, 1.0],
];

// the meat or fish a dinner is named after: [name word, what counts as having it, what it's called]
const PROTEINS = [
  [/\bchicken\b(?! (stock|gravy|seasoning|flavour|style))/, /chicken|poussin/, "chicken"],
  [/\bbeef\b|\bsteaks?\b(?! (pie|bake|slice))/, /beef|steak|mince|brisket|sirloin|rump|ribeye|stewing|braising|meatball|burger|topside|silverside/, "beef"],
  [/\bpork\b/, /pork|gammon|\bchops?\b|loin|belly|tenderloin|shoulder|sausage|\bham\b|bacon/, "pork"],
  [/\blamb\b/, /lamb|mutton/, "lamb"],
  [/\bturkey\b/, /turkey/, "turkey"],
  [/\bduck\b/, /duck/, "duck"],
  [/sausages?|bangers|toad in the hole/, /sausage|banger|chipolata|frankfurter|cumberland|lincolnshire|bratwurst|kielbasa/, "sausages"],
  [/\bsalmon\b/, /salmon/, "salmon"],
  [/\btuna\b/, /tuna/, "tuna"],
  [/\bcod\b|haddock|\bhake\b|pollock|\bbasa\b|white fish|\bfish\b(?! (sauce|fingers?|cakes?))/, /fish|cod|haddock|hake|pollock|basa|salmon|tuna|mackerel|sea ?bass|plaice|trout|scampi|seafood|prawn/, "fish"],
  [/fish fingers?/, /fish fingers?/, "fish fingers"],
  [/fish ?cakes?/, /fish ?cakes?|fish|salmon|cod|haddock|tuna/, "fish cakes"],
  [/prawns?|shrimp/, /prawn|shrimp|seafood/, "prawns"],
  [/meatballs?|kofta/, /meatball|mince|kofta/, "meatballs or mince"],
  [/\bmince\b/, /mince/, "mince"],
  [/halloumi/, /halloumi/, "halloumi"],
  [/chorizo/, /chorizo/, "chorizo"],
  [/\bbacon\b/, /bacon|lardon|pancetta/, "bacon"],
  [/\bham\b|gammon/, /\bham\b|gammon/, "ham or gammon"],
  [/\btofu\b/, /tofu/, "tofu"],
  [/paneer/, /paneer/, "paneer"],
  [/quorn/, /quorn/, "Quorn"],
];

const nameOf = m => lower(m && m.name);
const stepsOf = m => lower(Array.isArray(m && m.steps) ? m.steps.join(" ") : "");
const cooked = m => m && !m.away && !m.leftovers_of;

// the must-haves for one dinner: from its name, and from what its steps use
export function needsFor(meal, { breadOK = true } = {}) {
  const name = nameOf(meal), steps = stepsOf(meal), out = [];
  for (const [id, dish, need, label, add, per, est, o = {}] of RULES) {
    if (!dish.test(name) || (o.unless && o.unless.test(name)) || (o.breadDiet && !breadOK)) continue;
    out.push({ id, need, label, add: typeof add === "function" ? add(name) : add, per, est, week: !!o.week, from: "name" });
  }
  for (const [said, need, label, add, per, est, week] of STEP_ITEMS) {
    const m = said.exec(steps);
    if (!m) continue;
    out.push({ id: "step:" + label, need, label, add: add || pastaFor(m[0]), per, est, week: !!week, from: "steps", said: m[0] });
  }
  // one fix covers both: "taco shells" from the name and from the steps, "rice or naan" and "rice or noodles"
  const keep = [];
  for (const n of out) if (!keep.some(k => k.add && n.need.test(lower(k.add)))) keep.push(n);
  return keep;
}
export function missingNeeds(meal, haveText, weekText = "", opts) {
  const have = lower(haveText), week = lower(weekText);
  return needsFor(meal, opts).filter(n => !n.need.test(have) && !(n.week && n.need.test(week)));
}
export function proteinGaps(meal, haveText) {
  const name = nameOf(meal), have = lower(haveText);
  if (/vegetarian|vegan|veggie|meat-?free|plant-?based|\bno meat\b/.test(name)) return [];
  return PROTEINS.filter(([inName, has]) => inName.test(name) && !has.test(have)).map(([, , label]) => label);
}

const termsOf = m => (Array.isArray(m.ingredients) ? m.ingredients : []).map(i => i.search_term || "").join(" | ");

// planner: add each dinner's missing must-haves to its shopping, before the week is checked and costed.
// ctx: { cupText, stapleText, eaters(day), breadOK, allowed(term) -> bool }
export function addNeeds(meals, ctx = {}) {
  const notes = [];
  const all = meals.filter(cooked);
  for (const m of all) {
    if (!Array.isArray(m.ingredients)) m.ingredients = [];
    const own = () => [termsOf(m), ctx.cupText || "", ctx.stapleText || ""].join(" | ");
    const week = [...all, ...(ctx.others || [])].filter(x => x !== m).map(termsOf).join(" | ");
    for (const n of missingNeeds(m, own(), week, { breadOK: ctx.breadOK !== false })) {
      if (!n.add || (ctx.allowed && !ctx.allowed(n.add)) || n.need.test(lower(own()))) continue;     // an earlier add may cover it
      const eaters = Math.max(1, Number(ctx.eaters ? ctx.eaters(m.day) : 4) || 4);
      m.ingredients.push({ search_term: n.add, quantity: Math.max(1, Math.min(3, Math.ceil(eaters / n.per))), est_cost_gbp: n.est, added_by: "check" });
      notes.push(`${m.day} ${m.name}: added ${n.add} (${n.from === "steps" ? `the steps use ${n.said}` : `needs ${n.label}`})`);
    }
  }
  return notes;
}

// ---------- after the basket is filled ----------
// plan + basket preview -> { ok, checked, problems: [{ day, meal, item, why, kind, fix? }] }
// kind: "need" (nothing on the order covers it), "protein", "not_found" (no product at the shop), "not_added" (the shop wouldn't take it)
export function orderCheck(plan, preview, { stapleText = "", breadOK = true } = {}) {
  const problems = [];
  if (!plan || !preview || !Array.isArray(plan.meals)) return { ok: true, checked: 0, problems, at: new Date().toISOString() };
  const dinner = preview.dinnerLines || [], missing = preview.missing || [], cup = preview.cupboardUsed || [];
  const coming = l => l.fill_status !== "not_added";
  const staples = [...(preview.staples || []), ...(preview.essentialLines || []).filter(l => !l.christmas)].filter(coming).map(l => `${l.title} ${l.term || ""}`).join(" | ");
  const meals = plan.meals.filter(cooked);
  const dayText = d => [
    ...dinner.filter(l => coming(l) && (l.days || []).includes(d)).map(l => l.title),
    ...cup.filter(x => x.day === d).map(x => `${x.item} ${x.term || ""}`),
  ].join(" | ");
  const weekText = [...dinner.filter(coming).map(l => l.title), ...cup.map(x => `${x.item} ${x.term || ""}`)].join(" | ");
  const add = p => { if (!problems.some(q => q.day === p.day && q.item.toLowerCase() === p.item.toLowerCase())) problems.push(p); };
  for (const m of meals) {
    const d = m.day, have = [dayText(d), staples, stapleText].join(" | ");
    // 1. each planned item: found, and taken by the shop
    for (const ing of [...(m.ingredients || []), ...((m.kids_tea && m.kids_tea.items) || [])]) {
      const t = lower(ing.search_term).trim();
      if (!t || !(Number(ing.quantity) >= 1)) continue;
      if (missing.some(x => lower(x.term).trim() === t && (!x.days || !x.days.length || x.days.includes(d))))
        add({ day: d, meal: m.name, item: ing.search_term, kind: "not_found", why: `couldn't find it at the shop` });
      const line = dinner.find(l => lower(l.term).trim() === t);
      if (line && line.fill_status === "not_added") add({ day: d, meal: m.name, item: line.title || ing.search_term, kind: "not_added", why: line.not_added_why || `the shop wouldn't add it (sold out for your slot?)` });
    }
    // 2. the must-haves, against the products actually coming (not the search words)
    for (const n of missingNeeds(m, have, weekText, { breadOK })) {
      if (problems.some(p => p.day === d && n.need.test(lower(p.item)))) continue;       // already listed as not found / not added
      add({ day: d, meal: m.name, item: n.label, kind: "need", why: n.from === "steps" ? `the recipe uses ${n.said}, but nothing on the order is ${n.label}` : `nothing on the order is ${n.label}`, fix: n.add ? { search_term: n.add, per: n.per, est: n.est } : undefined });
    }
    for (const p of proteinGaps(m, have)) add({ day: d, meal: m.name, item: p, kind: "protein", why: `the dinner is named after ${p}, but there's none on the order` });
  }
  return { ok: !problems.length, checked: meals.length, problems, at: new Date().toISOString() };
}
export const problemText = p => `${p.day} ${p.meal}: ${p.item} (${p.why})`;

// the real basket against what we asked for: sku -> quantity wanted. Report missing, unavailable, excess and unexpected products.
export function basketProof(want, basket) {
  const have = new Map();
  for (const i of (basket && basket.items) || []) {
    const sku = String(i.sku ?? i.tpnc ?? (i.product && (i.product.sku ?? i.product.tpnc)) ?? i.productId ?? i.id);
    const off = i.available === false || /unavailable|out of stock|not available/i.test(String(i.status || i.availability || ""));
    have.set(sku, { qty: Number(i.quantity) || 0, off });
  }
  const short = [];
  for (const [sku, q] of want) {
    const h = have.get(String(sku));
    if (!h || h.qty !== q || h.off) short.push({ sku: String(sku), want: q, have: h ? h.qty : 0, unavailable: !!(h && h.off) });
  }
  for (const [sku,h] of have) {
    if (!want.has(sku)) short.push({sku, want: 0, have: h.qty, unavailable: h.off});
  }
  return short;
}

// ---------- the AI double-check (planner) ----------
const PANTRY = /^(?:(?:olive |vegetable |sunflower |cooking |rapeseed )?oil|salt|(?:black )?pepper|water|ice)$/;
const coreWords = t => lower(t).replace(/[^a-z ]/g, " ").split(/\s+/).filter(w => w.length > 2 && !/^(tesco|sainsbury|pack|large|small|medium|fresh|british|each|bunch|bunched|loose|value|finest|own|brand|the|and|for|with)$/.test(w));
export const alreadyHave = (t, haveText) => { const ws = coreWords(t), have = lower(haveText); return ws.length > 0 && ws.every(w => have.includes(w.replace(/(es|s)$/, ""))); };
const schema = {
  name: "order_check", strict: true,
  schema: { type: "object", additionalProperties: false, required: ["missing"], properties: { missing: { type: "array", items: {
    type: "object", additionalProperties: false, required: ["day", "search_term", "quantity", "est_cost_gbp", "why"],
    properties: { day: { type: "string" }, search_term: { type: "string" }, quantity: { type: "integer" }, est_cost_gbp: { type: "number" }, why: { type: "string" } } } } } },
};
// meals: the dinners just planned. ctx: { shopName, cupText, stapleText, allowed(term), eaters(day), maxPerMeal }
// Adds what's missing to each dinner (added_by: "ai check") and returns notes; never throws (a failed check changes nothing).
export async function aiDoubleCheck(meals, ctx = {}) {
  const list = meals.filter(cooked).filter(m => (m.ingredients || []).length || (m.steps || []).length);
  if (!list.length) return { notes: [], ran: false };
  const text = list.map(m => `${m.day} - ${m.name}\n  shopping: ${(m.ingredients || []).map(i => `${i.quantity} x ${i.search_term}`).join("; ") || "(none)"}\n  steps: ${(m.steps || []).join(" | ")}`).join("\n\n");
  const user = [
    `Double-check the shopping for these dinners before the ${ctx.shopName || "supermarket"} order is placed.`,
    `For each dinner, read its name and its cooking steps, and compare them with its shopping list. List ONLY the ingredients the dish clearly needs - named in the dinner's name, or used in a step - that are missing from its shopping list, the cupboard and the weekly staples.`,
    `Examples: tacos with no taco shells; "add seasoning" with no seasoning bought; a curry served with rice but no rice; "top with cheese" with no cheese.`,
    `The house always has oil, salt, black pepper and water: never list those. Never list snacks, drinks, fruit, desserts or milk. Don't add garnishes or optional extras. At most ${ctx.maxPerMeal || 3} per dinner, and only if it's really missing. If a dinner has everything, list nothing for it.`,
    `"search_term" is a short ${ctx.shopName || "supermarket"} search with a pack size (e.g. "taco seasoning mix", "grated mild cheddar 250g"). "quantity" is packs (usually 1). "day" is the dinner's day exactly as written below (e.g. Mon).`,
    `In the cupboard: ${ctx.cupText || "(nothing listed)"}`,
    `Weekly staples: ${ctx.stapleText || "(none)"}`,
    ``, text,
  ].join("\n");
  let res;
  try {
    const { chatJSON } = await import("./ai.mjs");
    res = await chatJSON({ system: "You are a careful UK home cook checking a shopping list against recipes.", user, schema, job: "order check", timeoutMs: 90000 });
  } catch (e) { return { notes: [], ran: false, error: e.message }; }
  if (!res || !Array.isArray(res.missing)) return { notes: [], ran: false, error: "the AI's answer had no list of missing items" };
  const notes = [], per = new Map();
  for (const x of res.missing) {
    const m = list.find(y => lower(y.day) === lower(String(x.day || "").slice(0, 3)));
    const t = String(x.search_term || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!m || !t || PANTRY.test(lower(t))) continue;
    if ((per.get(m) || 0) >= (ctx.maxPerMeal || 3)) continue;
    if (ctx.allowed && !ctx.allowed(t)) continue;
    const have = [termsOf(m), ctx.cupText || "", ctx.stapleText || ""].join(" | ");
    if (alreadyHave(t, have)) continue;
    const q = Math.max(1, Math.min(3, Math.round(Number(x.quantity)) || 1));
    const est = Math.max(0.3, Math.min(8, Number(x.est_cost_gbp) || 1.5));
    m.ingredients.push({ search_term: t, quantity: q, est_cost_gbp: est, added_by: "ai check" });
    per.set(m, (per.get(m) || 0) + 1);
    notes.push(`${m.day} ${m.name}: added ${t}${x.why ? ` (${String(x.why).slice(0, 80)})` : ""}`);
  }
  return { notes, ran: true };
}
