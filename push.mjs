// push.mjs - notifications from the Kitchen app itself (Web Push), with no extra packages.
// The phone turns them on in the app (Settings > Notifications); the bot sends each message encrypted
// to the phone's push service (Apple's, on an iPhone), so it arrives even when the phone is off Tailscale.
// Keys live in data/push-keys.json (made on first use), phones in data/push-subs.json.
import crypto from "node:crypto";
import { readJSON, writeJSON, DATA } from "./lib.mjs";

const KEYS = DATA + "push-keys.json", SUBS = DATA + "push-subs.json";
const b64u = buf => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => Buffer.from(String(s || "").replace(/-/g, "+").replace(/_/g, "/"), "base64");

// the bot's own VAPID key pair: the public half goes to the phone when it subscribes
export function vapidKeys() {
  let k = readJSON(KEYS);
  if (!k || !k.publicKey || !k.privateJwk) {
    const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jwk = privateKey.export({ format: "jwk" });
    k = { publicKey: b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)])), privateJwk: jwk, created: new Date().toISOString() };
    writeJSON(KEYS, k);
  }
  return k;
}

export const subscriptions = () => (readJSON(SUBS, { subs: [] }) || {}).subs || [];
export const hasSubscriptions = () => subscriptions().length > 0;
export function addSubscription(sub, label, origin) {
  const okEndpoint = /^https:\/\//.test(sub && sub.endpoint || "") || (process.env.PUSH_ALLOW_HTTP === "1" && /^http:\/\/127\.0\.0\.1[:/]/.test(sub && sub.endpoint || ""));
  if (!sub || !okEndpoint || !sub.keys || unb64u(sub.keys.p256dh).length !== 65 || unb64u(sub.keys.auth).length < 16) throw new Error("that isn't a push subscription");
  const list = subscriptions().filter(s => s.endpoint !== sub.endpoint);
  list.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, label: String(label || "Phone").slice(0, 40), origin: /^https:\/\//.test(origin || "") ? origin : null, at: new Date().toISOString() });
  writeJSON(SUBS, { subs: list.slice(-10) });
  return list.length;
}
export function removeSubscription(endpoint) {
  const list = subscriptions(), keep = list.filter(s => s.endpoint !== endpoint);
  writeJSON(SUBS, { subs: keep });
  return list.length - keep.length;
}

// RFC 8291 message encryption (aes128gcm) for one phone
export function encrypt(sub, payload) {
  const uaPublic = unb64u(sub.keys.p256dh), authSecret = unb64u(sub.keys.auth);
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest();
  const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const salt = crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head, 0); head.writeUInt32BE(4096, 16); head.writeUInt8(65, 20);
  return Buffer.concat([head, asPublic, sealed]);
}

// RFC 8292 VAPID: proves the message comes from this bot
export function vapidAuth(endpoint, subject) {
  const k = vapidKeys();
  const part = o => b64u(Buffer.from(JSON.stringify(o)));
  const unsigned = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject });
  const sig = crypto.sign("sha256", Buffer.from(unsigned), { key: crypto.createPrivateKey({ key: k.privateJwk, format: "jwk" }), dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${b64u(sig)}, k=${k.publicKey}`;
}

// send { title, body, url, tag } to every phone that turned notifications on
export async function sendPush(msg) {
  const list = subscriptions();
  if (!list.length) return { sent: 0, phones: 0 };
  const payload = JSON.stringify({ title: String(msg.title || "Kitchen").slice(0, 80), body: String(msg.body || "").slice(0, 300), url: msg.url || "/kitchen?app=1", tag: msg.tag || "kitchen" });
  let sent = 0;
  const gone = [];
  for (const s of list) {
    try {
      const subject = process.env.PUSH_SUBJECT || s.origin || "mailto:grocery-bot@example.com";
      const r = await fetch(s.endpoint, {
        method: "POST",
        headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(msg.ttl || 6 * 3600), Urgency: msg.urgency || "normal", Authorization: vapidAuth(s.endpoint, subject) },
        body: encrypt(s, payload), signal: AbortSignal.timeout(10000),
      });
      if (r.status === 404 || r.status === 410) gone.push(s.endpoint);       // the phone turned them off or reinstalled the app
      else if (r.ok) sent++;
      else console.error(`push refused by ${new URL(s.endpoint).host}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    } catch (e) { console.error("push failed:", e.message); }
  }
  if (gone.length) writeJSON(SUBS, { subs: subscriptions().filter(s => !gone.includes(s.endpoint)) });
  return { sent, phones: list.length, removed: gone.length };
}
