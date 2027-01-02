// Alerts to the iPhone app, through Apple. Needs a key of its own: APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID.
import { b64 } from "./push.js";
const TOPIC = "app.windsock.flights", te = new TextEncoder();
export const appKeys = env => { const [k, id, team] = ["APNS_KEY", "APNS_KEY_ID", "APNS_TEAM_ID"].map(n => env[n]?.trim()); return k && id && team ? { k, id, team } : null; };
export const missing = env => ["APNS_KEY", "APNS_KEY_ID", "APNS_TEAM_ID"].filter(n => !env[n]?.trim());
// Apple wants one pass reused for 20 to 60 minutes
async function pass(store, { k, id, team }) {
  const now = Date.now(), had = await store.get("apns");
  if (had && had.id === id && had.team === team && had.n === k.length && now - had.at < 45 * 6e4 && now >= had.at) return had.t;
  const der = Uint8Array.from(atob(k.replace(/-----[^-]+-----/g, "").replace(/\\n|\s/g, "")), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const j = o => b64(te.encode(JSON.stringify(o))), body = `${j({ alg: "ES256", kid: id })}.${j({ iss: team, iat: Math.floor(now / 1000) })}`;
  const t = `${body}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(body)))}`;
  await store.put("apns", { at: now, t, id, team, n: k.length });
  return t;
}
// Says "ok", "gone" when the app was removed, or Apple's own word for what is wrong
export async function sendApp(store, env, token, msg) {
  const keys = appKeys(env);
  if (!keys) return "nokey";
  let t;
  try { t = await pass(store, keys); } catch { return "BadKey"; }
  const body = { aps: { alert: { title: msg.title, body: msg.body }, sound: "default", "thread-id": msg.k || "airsock", "content-available": 1 }, k: msg.k };
  try {
    const r = await fetch(`https://api.push.apple.com/3/device/${token}`, { method: "POST", headers: { authorization: `bearer ${t}`, "apns-topic": TOPIC, "apns-push-type": "alert", "apns-priority": "10", "apns-expiration": String(Math.floor(Date.now() / 1000) + 7200) }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    if (r.ok) { await r.body?.cancel(); return "ok"; }
    const why = (await r.json().catch(() => ({})))?.reason || String(r.status);
    if (/ProviderToken/.test(why)) await store.delete("apns");
    return r.status === 410 || /^(BadDeviceToken|DeviceTokenNotForTopic|Unregistered|ExpiredToken)$/.test(why) ? "gone" : String(why).slice(0, 40);
  } catch { return "down"; }
}
// Apple checks the key before it looks at the address, so a made-up address shows whether the key works
export async function appStatus(store, env) {
  const m = missing(env);
  if (m.length) return m.length === 3 ? "not set up yet" : `${m.join(" and ")} still to add`;
  const r = await sendApp(store, env, "0".repeat(64), { title: "", body: "" });
  return r === "gone" || r === "ok" ? "working" : r === "BadKey" ? "APNS_KEY can't be read. Paste the whole file again" : /ProviderToken/.test(r) ? "Apple refused the key. Check APNS_KEY_ID and APNS_TEAM_ID belong to it" : `Apple says ${r}`;
}
