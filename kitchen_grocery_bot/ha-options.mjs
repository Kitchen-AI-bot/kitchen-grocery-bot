// ha-options.mjs - turns the app's options (Settings > Apps > Kitchen grocery bot > Configuration, saved by
// Home Assistant in /data/options.json) into the environment variables the bot reads. ha-run.sh runs it.
// Prints shell "export" lines; every value is single-quoted so nothing in it can run as a command.
import fs from "node:fs";

const file = process.argv[2] || "/data/options.json";
let o = {};
try { o = JSON.parse(fs.readFileSync(file, "utf8")); } catch { console.error("ha-options: no options yet, using defaults"); }
const q = v => "'" + String(v).replace(/'/g, "'\\''") + "'";
const yes = v => (v === false ? "0" : "1");
const env = {
  HA_MODE: "1",
  SHOP: o.shop === "sainsburys" ? "sainsburys" : "tesco",
  OPENAI_API_KEY: o.openai_api_key || "",
  GEMINI_API_KEY: o.gemini_api_key || "",
  OPENROUTER_API_KEY: o.openrouter_api_key || "",
  LOCAL_AI_KEY: o.local_ai_key || "",
  WEEKLY_RUN: yes(o.weekly_run),
  WEEKLY_DAY: o.weekly_day || "Sun",
  WEEKLY_TIME: o.weekly_time || "13:00",
  ORDER_CHECKS: yes(o.order_checks),
  NOTIFY_SERVICE: String(o.notify_service || "").trim().replace(/^notify\./, ""),
  TEA_NOTIFY_TIME: o.tea_notify_time || "",
  MEALS_CALENDAR: String(o.meals_calendar || "").trim(),
  ECHO_SPEAK_ENTITY: String(o.echo_speak_entity || "").trim(),
  PUBLISH_SENSORS: yes(o.publish_sensors),
  KITCHEN_URL: String(o.kitchen_url || "").trim().replace(/\/+$/, "").replace(/\/kitchen$/, ""),
  RUN_TOKEN: o.run_token || "",
  VNC_PASSWORD: o.vnc_password || "",
};
for (const [k, v] of Object.entries(env)) if (v !== "") console.log(`export ${k}=${q(v)}`); else console.log(`unset ${k}`);
