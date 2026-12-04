// ai.mjs - one place for the bot's AI calls, so the AI company can be chosen in Settings (beta).
// Every provider here speaks the OpenAI "chat completions" format; the API keys stay in .env.
//   OpenAI          OPENAI_API_KEY      (default; OPENAI_BASE_URL can point at a test server)
//   Google Gemini   GEMINI_API_KEY
//   OpenRouter      OPENROUTER_API_KEY  (Claude, Llama, Mistral and many more)
//   Local AI        no key needed       (Ollama or LM Studio on your network; LOCAL_AI_KEY if yours needs one)
import { cfg, settings, readJSON, writeJSON, DATA } from "./lib.mjs";

export const AI_PROVIDERS = {
  openai: { name: "OpenAI", base: "https://api.openai.com/v1", model: "gpt-4o", keyEnv: "OPENAI_API_KEY", keysUrl: "https://platform.openai.com/api-keys" },
  gemini: { name: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash", keyEnv: "GEMINI_API_KEY", keysUrl: "https://aistudio.google.com/apikey" },
  openrouter: { name: "OpenRouter (Claude and others)", base: "https://openrouter.ai/api/v1", model: "anthropic/claude-sonnet-4.5", keyEnv: "OPENROUTER_API_KEY", keysUrl: "https://openrouter.ai/keys" },
  local: { name: "Local AI (Ollama, LM Studio)", base: "http://localhost:11434/v1", model: "", keyEnv: null, keysUrl: null },
};

// the provider, address, model and key in use right now
export function aiConfig(st = settings()) {
  const id = AI_PROVIDERS[st.ai_provider] ? st.ai_provider : "openai";
  const p = AI_PROVIDERS[id];
  let base = id === "local" ? st.ai_local_url || p.base : p.base;
  if (id === "openai" && process.env.OPENAI_BASE_URL) base = process.env.OPENAI_BASE_URL;
  const chosen = (st.ai_models || {})[id];
  const model = chosen || (id === "openai" ? cfg().openai_model : "") || p.model;
  const key = p.keyEnv ? process.env[p.keyEnv] || "" : process.env.LOCAL_AI_KEY || "";
  return { id, name: p.name, base: String(base).replace(/\/+$/, ""), model, key, keyEnv: p.keyEnv, needsKey: !!p.keyEnv };
}
// stops a script early with a clear message when the chosen AI can't be used
export function aiReady() {
  const ai = aiConfig();
  if (ai.needsKey && !ai.key) return `No API key for ${ai.name}: add ${ai.keyEnv}=... to the bot's .env file and restart it.`;
  if (!ai.model) return `Choose a model for ${ai.name} in the kitchen page's Settings (AI, beta).`;
  return null;
}

function headers(ai) {
  const h = { "Content-Type": "application/json" };
  if (ai.key) h.Authorization = `Bearer ${ai.key}`;
  if (ai.id === "openrouter") h["X-Title"] = "Kitchen grocery bot";
  return h;
}
// lenient JSON reading: plain JSON, a ```json block, or the first {...} in the text
export function parseJSON(text) {
  if (text == null) return null;
  if (typeof text === "object") return text;
  const t = String(text).trim();
  try { return JSON.parse(t); } catch { /* try harder */ }
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (fence) { try { return JSON.parse(fence[1]); } catch { /* keep going */ } }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* give up */ } }
  return null;
}
function withSchemaHint(user, schema) {
  const hint = `\n\nReply with only a JSON object that matches this JSON Schema, and no other text:\n${JSON.stringify(schema.schema)}`;
  return Array.isArray(user) ? [...user, { type: "text", text: hint }] : user + hint;
}

// Which AI and model did each job last, so Settings can show it (data/ai-usage.json).
// job: plan (dinners and swaps), recipes, cupboard (photos), test (the Settings Test button)
const USAGE = DATA + "ai-usage.json";
function noteUse(ai, job, ok, ms, err) {
  if (!job) return;
  try {
    const u = readJSON(USAGE, {}) || {};
    const e = { provider: ai.id, name: ai.name, model: ai.model, at: new Date().toISOString(), ok, ms, ...(err ? { error: String(err).slice(0, 160) } : {}) };
    if (job !== "test") u.last = { job, ...e };
    u.jobs = { ...(u.jobs || {}), [job]: e };
    writeJSON(USAGE, u);
  } catch { /* never stop a run over this */ }
}
export function aiUsage() { return readJSON(USAGE, null); }

// Ask for JSON that matches a schema (and note which AI did the job).
export async function chatJSON(opts) {
  const ai = aiConfig(), t0 = Date.now();
  try { const out = await askJSON(ai, opts); noteUse(ai, opts.job, true, Date.now() - t0); return out; }
  catch (e) { noteUse(ai, opts.job, false, Date.now() - t0, e.message); throw e; }
}
// Tries strict JSON Schema first, then plain JSON mode, then just asking in the prompt,
// so it works with AIs that don't support structured outputs.
async function askJSON(ai, { system, user, schema, timeoutMs = 180000 }) {
  const problem = aiReady();
  if (problem) throw new Error(problem);
  let lastErr = null;
  for (const rf of [{ type: "json_schema", json_schema: schema }, { type: "json_object" }, null]) {
    const content = rf && rf.type === "json_schema" ? user : withSchemaHint(user, schema);
    const body = { model: ai.model, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content }], ...(rf ? { response_format: rf } : {}) };
    const r = await fetch(`${ai.base}/chat/completions`, { method: "POST", headers: headers(ai), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) {
      const t = (await r.text()).slice(0, 300);
      lastErr = new Error(`${ai.name} ${r.status}: ${t}`);
      if ((r.status === 400 || r.status === 422) && /response_format|json_schema|json_object|schema|structured|not supported|unsupported|invalid.*format/i.test(t)) continue;
      throw lastErr;
    }
    const j = await r.json();
    const out = parseJSON(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
    if (out && typeof out === "object") return out;
    lastErr = new Error(`${ai.name} (${ai.model}) didn't answer in JSON`);
  }
  throw lastErr;
}

// the models a provider offers (for the Settings list); best effort
export async function listModels(id) {
  const st = settings(), ai = aiConfig({ ...st, ai_provider: id });
  if (ai.needsKey && !ai.key) return { models: [], error: `add ${ai.keyEnv} to .env first` };
  try {
    const r = await fetch(`${ai.base}/models`, { headers: headers(ai), signal: AbortSignal.timeout(15000) });
    if (!r.ok) return { models: [], error: `${ai.name} ${r.status}` };
    const j = await r.json();
    let list = (j.data || j.models || []).map(m => ({ id: String(m.id || m.name || "").replace(/^models\//, ""), vision: Array.isArray(m.architecture && m.architecture.input_modalities) ? m.architecture.input_modalities.includes("image") : undefined, structured: Array.isArray(m.supported_parameters) ? m.supported_parameters.includes("structured_outputs") || m.supported_parameters.includes("response_format") : undefined })).filter(m => m.id);
    if (id === "openai") list = list.filter(m => /^(gpt|o\d|chatgpt)/i.test(m.id) && !/audio|realtime|transcribe|tts|image|search|embedding/i.test(m.id));
    if (id === "gemini") list = list.filter(m => /gemini/i.test(m.id) && !/embedding|image|tts|live|audio/i.test(m.id));
    if (id === "openrouter") list = list.filter(m => m.structured !== false);
    list.sort((a, b) => a.id.localeCompare(b.id));
    return { models: list.slice(0, 300) };
  } catch (e) { return { models: [], error: e.message }; }
}

// a tiny request to check the chosen AI answers (Settings > Test)
export async function testAI() {
  const ai = aiConfig(), t0 = Date.now();
  const schema = { name: "ping", strict: true, schema: { type: "object", additionalProperties: false, required: ["ok", "dinner"], properties: { ok: { type: "boolean" }, dinner: { type: "string" } } } };
  const out = await chatJSON({ system: "You are a test.", user: 'Reply with ok true and the name of one classic British family dinner in "dinner".', schema, timeoutMs: 60000, job: "test" });
  return { ok: out.ok !== false, provider: ai.name, model: ai.model, ms: Date.now() - t0, sample: String(out.dinner || "").slice(0, 60) };
}

// ---------- pictures of each dinner (Settings > Dinner pictures) ----------
// Who can make pictures. Claude can't make pictures itself, but an OpenRouter key (often used for Claude)
// can, with an image model on OpenRouter. "auto" uses the planning AI's company if it can make pictures,
// otherwise the first company with a key.
export const PIC_PROVIDERS = {
  openai: { name: "OpenAI", model: "gpt-image-2", keyEnv: "OPENAI_API_KEY", style: "images" },
  gemini: { name: "Google Gemini", model: "gemini-2.5-flash-image", keyEnv: "GEMINI_API_KEY", style: "gemini" },
  openrouter: { name: "OpenRouter", model: "google/gemini-2.5-flash-image", keyEnv: "OPENROUTER_API_KEY", style: "openrouter" },
  local: { name: "Local picture server", model: "", keyEnv: null, style: "images" },
};
const picBase = id => ({
  openai: process.env.OPENAI_BASE_URL || AI_PROVIDERS.openai.base,
  gemini: process.env.GEMINI_NATIVE_BASE_URL || "https://generativelanguage.googleapis.com/v1beta",
  openrouter: process.env.OPENROUTER_BASE_URL || AI_PROVIDERS.openrouter.base,
  local: settings().ai_local_url || AI_PROVIDERS.local.base,
}[id]);
const picKey = id => (PIC_PROVIDERS[id].keyEnv ? process.env[PIC_PROVIDERS[id].keyEnv] || "" : process.env.LOCAL_AI_KEY || "");
export function picConfig(st = settings()) {
  const chosen = PIC_PROVIDERS[st.pic_provider] ? st.pic_provider : "auto";
  let id = chosen, auto = chosen === "auto";
  if (auto) {
    const ai = AI_PROVIDERS[st.ai_provider] ? st.ai_provider : "openai";
    id = ai !== "local" && picKey(ai) ? ai : ["openai", "gemini", "openrouter"].find(x => picKey(x)) || null;
  }
  const p = id ? PIC_PROVIDERS[id] : null;
  const model = p ? ((st.pic_models || {})[id] || (id === "openai" && st.pic_model) || p.model) : "";
  const key = id ? picKey(id) : "";
  let problem = null;
  if (st.pictures === false) problem = "Pictures are switched off.";
  else if (!id) problem = "No AI company that can make pictures has a key. Add OPENAI_API_KEY, GEMINI_API_KEY or OPENROUTER_API_KEY to the bot's .env file (Claude can't make pictures itself, but the same OpenRouter key can), then restart the bot.";
  else if (p.keyEnv && !key) problem = `Pictures by ${p.name} need ${p.keyEnv} in the bot's .env file (then restart the bot).`;
  else if (!model) problem = `Type a picture model for ${p.name} in Settings.`;
  return { on: st.pictures !== false, chosen, auto, id, name: p ? p.name : null, model, quality: st.pic_quality || "low", base: id ? String(picBase(id)).replace(/\/+$/, "") : "", key, keyEnv: p ? p.keyEnv : null, problem };
}
const sniff = buf => (buf[0] === 0xff && buf[1] === 0xd8 ? "jpg" : buf[0] === 0x89 && buf[1] === 0x50 ? "png" : buf.slice(8, 12).toString() === "WEBP" ? "webp" : "jpg");
const fromDataUrl = u => { const m = /^data:image\/[\w+.-]+;base64,(.+)$/.exec(String(u || "")); return m ? Buffer.from(m[1], "base64") : null; };
async function postJSON(url, headers, body, timeoutMs) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  const text = await r.text();
  return { ok: r.ok, status: r.status, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
}
// OpenAI-style /images/generations (OpenAI, local servers such as LocalAI)
async function viaImagesApi(pc, prompt, timeoutMs) {
  const auth = pc.key ? { Authorization: `Bearer ${pc.key}` } : {};
  const tries = pc.id === "openai" ? [{ output_format: "jpeg", output_compression: 80, quality: pc.quality }, { quality: pc.quality }, {}] : [{}];
  let lastErr = null;
  for (const extra of tries) {
    const r = await postJSON(`${pc.base}/images/generations`, auth, { model: pc.model, prompt, n: 1, size: "1024x1024", ...extra }, timeoutMs);
    if (!r.ok) {
      lastErr = new Error(`${pc.name} pictures ${r.status}: ${r.text.slice(0, 300)}`);
      if (r.status === 400 && /output_format|output_compression|quality|unknown|unsupported|not supported|invalid/i.test(r.text)) continue;
      throw lastErr;
    }
    const d = ((r.json && r.json.data) || [])[0] || {};
    if (d.b64_json) return Buffer.from(d.b64_json, "base64");
    if (d.url) { const im = await fetch(d.url, { signal: AbortSignal.timeout(60000) }); if (im.ok) return Buffer.from(await im.arrayBuffer()); }
    throw new Error(`${pc.name} sent no picture`);
  }
  throw lastErr || new Error("no picture");
}
// Google Gemini image models ("Nano Banana") through Gemini's own API
async function viaGemini(pc, prompt, timeoutMs) {
  const r = await postJSON(`${pc.base}/models/${encodeURIComponent(pc.model)}:generateContent`, { "x-goog-api-key": pc.key },
    { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1" } } }, timeoutMs);
  if (!r.ok) throw new Error(`Google Gemini pictures ${r.status}: ${r.text.slice(0, 300)}`);
  for (const c of (r.json && r.json.candidates) || []) for (const part of (c.content && c.content.parts) || []) {
    const d = part.inlineData || part.inline_data;
    if (d && d.data) return Buffer.from(d.data, "base64");
  }
  throw new Error("Google Gemini sent no picture (the model may not make images; try gemini-2.5-flash-image)");
}
// OpenRouter: the Image API, or chat completions with image output for older setups
async function viaOpenRouter(pc, prompt, timeoutMs) {
  const auth = { Authorization: `Bearer ${pc.key}`, "X-Title": "Kitchen grocery bot" };
  const r = await postJSON(`${pc.base}/images`, auth, { model: pc.model, prompt, n: 1, aspect_ratio: "1:1" }, timeoutMs);
  if (r.ok) {
    const d = ((r.json && r.json.data) || [])[0] || {};
    if (d.b64_json) return Buffer.from(d.b64_json, "base64");
  } else if (r.status !== 404 && r.status !== 405) throw new Error(`OpenRouter pictures ${r.status}: ${r.text.slice(0, 300)}`);
  const c = await postJSON(`${pc.base}/chat/completions`, auth, { model: pc.model, messages: [{ role: "user", content: prompt }], modalities: ["image", "text"] }, timeoutMs);
  if (!c.ok) throw new Error(`OpenRouter pictures ${c.status}: ${c.text.slice(0, 300)}`);
  const msg = (((c.json && c.json.choices) || [])[0] || {}).message || {};
  for (const im of msg.images || []) { const b = fromDataUrl(im.image_url && im.image_url.url); if (b) return b; }
  throw new Error(`OpenRouter sent no picture (is ${pc.model} an image model?)`);
}
export async function makeImage(prompt, { timeoutMs = 120000 } = {}) {
  const pc = picConfig(), t0 = Date.now();
  const ai = { id: pc.id || "none", name: pc.name || "none", model: pc.model };
  try {
    if (pc.problem) throw new Error(pc.problem);
    const style = PIC_PROVIDERS[pc.id].style;
    const buf = style === "gemini" ? await viaGemini(pc, prompt, timeoutMs) : style === "openrouter" ? await viaOpenRouter(pc, prompt, timeoutMs) : await viaImagesApi(pc, prompt, timeoutMs);
    if (!buf || buf.length < 100) throw new Error(`${pc.name} sent no picture`);
    noteUse(ai, "picture", true, Date.now() - t0);
    return { buf, type: sniff(buf), model: pc.model, provider: pc.id };
  } catch (e) { noteUse(ai, "picture", false, Date.now() - t0, e.message); throw e; }
}
