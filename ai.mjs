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

// ---------- pictures of each dinner (Settings > Pictures) ----------
// Always OpenAI's image API (OPENAI_API_KEY), whichever company plans the dinners.
export function picConfig(st = settings()) {
  const base = String(process.env.OPENAI_BASE_URL || AI_PROVIDERS.openai.base).replace(/\/+$/, "");
  return { on: st.pictures !== false, model: st.pic_model || "gpt-image-2", quality: st.pic_quality || "low", base, key: process.env.OPENAI_API_KEY || "", name: "OpenAI" };
}
export async function makeImage(prompt, { timeoutMs = 120000 } = {}) {
  const pc = picConfig(), t0 = Date.now();
  const ai = { id: "openai", name: "OpenAI", model: pc.model };
  if (!pc.key) throw new Error("Pictures need an OpenAI key: add OPENAI_API_KEY to the bot's .env file and restart it.");
  // newest models first take jpeg + compression (small files for the Echo); older ones don't, so drop extras on a 400
  const tries = [
    { output_format: "jpeg", output_compression: 80, quality: pc.quality },
    { quality: pc.quality },
    {},
  ];
  let lastErr = null;
  try {
    for (const extra of tries) {
      const body = { model: pc.model, prompt, n: 1, size: "1024x1024", ...extra };
      const r = await fetch(`${pc.base}/images/generations`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${pc.key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) {
        const t = (await r.text()).slice(0, 300);
        lastErr = new Error(`OpenAI pictures ${r.status}: ${t}`);
        if (r.status === 400 && /output_format|output_compression|quality|unknown|unsupported|not supported|invalid/i.test(t)) continue;
        throw lastErr;
      }
      const j = await r.json();
      const d = (j.data || [])[0] || {};
      let buf = null;
      if (d.b64_json) buf = Buffer.from(d.b64_json, "base64");
      else if (d.url) { const im = await fetch(d.url, { signal: AbortSignal.timeout(60000) }); if (im.ok) buf = Buffer.from(await im.arrayBuffer()); }
      if (!buf || buf.length < 100) { lastErr = new Error("OpenAI sent no picture"); break; }
      const type = buf[0] === 0xff && buf[1] === 0xd8 ? "jpg" : buf[0] === 0x89 && buf[1] === 0x50 ? "png" : buf.slice(8, 12).toString() === "WEBP" ? "webp" : "jpg";
      noteUse(ai, "picture", true, Date.now() - t0);
      return { buf, type, model: pc.model };
    }
    throw lastErr || new Error("no picture");
  } catch (e) { noteUse(ai, "picture", false, Date.now() - t0, e.message); throw e; }
}
