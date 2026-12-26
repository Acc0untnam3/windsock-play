import { Desk } from "./desk.js";
export { Desk };

// Windsock server. Passes on a plane's public live position so the web app can read it.
// It also passes on flight details for the owner's own devices, see desk.js.
const SITE = "https://acc0untnam3.github.io";
const AGENT = { accept: "application/json", "user-agent": `Windsock (+${SITE}/windsock-play/)` };
const FIELDS = ["hex", "r", "flight", "lat", "lon", "alt_baro", "gs", "track", "seen", "seen_pos"];
const HOLD = 10_000, recent = new Map(), wait = ms => new Promise(r => setTimeout(r, ms));
const get = (url, headers) => fetch(url, { headers: { ...AGENT, ...headers }, signal: AbortSignal.timeout(6000) });
const drop = async r => { await r.body?.cancel(); return { status: r.status }; };

const tidy = l => l.filter(a => typeof a?.lat == "number" && typeof a?.lon == "number").map(a => Object.fromEntries(FIELDS.filter(k => a[k] != null).map(k => [k, a[k]])));

// adsb.lol limits requests per address, and Cloudflare's addresses are shared, so wait once and try again
async function adsblol(reg) {
  const url = `https://api.adsb.lol/v2/reg/${reg}`;
  let r = await get(url);
  if (r.status === 429) {
    const after = +r.headers.get("retry-after") || 2;
    await drop(r);
    if (after > 4) return { status: 429 };
    await wait(after * 1000 + Math.random() * 500);
    r = await get(url);
  }
  if (!r.ok) return drop(r);
  const j = await r.json();
  if (j.ac !== null && !Array.isArray(j.ac)) return { status: "unexpected answer" };
  return { status: 200, ac: tidy(j.ac || []) };
}

// FlyItalyADSB: worldwide, with a free key of its own, so other people's traffic doesn't use up the allowance
async function flyitaly(reg, key) {
  if (!key) return { status: "no key yet" };
  const r = await get(`https://api.flyitalyadsb.com/v2/reg/${reg}`, { "x-api-key": key });
  if (r.status === 404) { await drop(r); return { status: 200, ac: [] }; } // not seen right now
  if (r.status === 401) { await drop(r); return { status: "key refused" }; }
  if (!r.ok) return drop(r);
  return { status: 200, ac: tidy([await r.json()]) };
}

async function find(reg, env) {
  const tried = [];
  for (const [source, ask] of [["FlyItalyADSB", () => flyitaly(reg, env.TRACKING_KEY?.trim())], ["adsb.lol", () => adsblol(reg)]]) {
    let a;
    try { a = await ask(); } catch (e) { a = { status: e?.name == "TimeoutError" ? "timed out" : "no answer" }; }
    tried.push({ source, status: a.status });
    if (a.status === 200) return { ac: a.ac.slice(0, 1), source, tried };
  }
  return { ac: [], source: null, tried };
}

// People opening the same plane within ten seconds share one lookup
function shared(reg, env) {
  const now = Date.now(), hit = recent.get(reg);
  if (hit && now - hit.at < HOLD) return hit.job;
  for (const [k, v] of recent) if (now - v.at >= HOLD) recent.delete(k);
  if (recent.size > 500) recent.clear();
  const job = find(reg, env);
  recent.set(reg, { at: now, job });
  return job;
}

const answered = r => r.tried.some(t => t.status === 200);
const page = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font:18px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 24px;color:#0b1c2c;background:#fff"><h1 style="font-size:28px;line-height:1.2">${title}</h1><p>${text}</p></body></html>`;

export default {
  async fetch(req, env = {}) {
    const u = new URL(req.url), origin = req.headers.get("origin");
    const head = { "access-control-allow-origin": SITE, vary: "origin", "x-content-type-options": "nosniff", "cache-control": "no-store" };
    const json = (o, status = 200) => Response.json(o, { status, headers: head });
    if (origin && origin != SITE) return json({ error: "This server only works with Windsock." }, 403);
    if (req.method == "OPTIONS") return new Response(null, { status: 204, headers: { ...head, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "x-windsock-device", "access-control-max-age": "86400" } });
    const desk = env.DESK?.get(env.DESK.idFromName("owner"));
    if (desk && /^\/(link|allow|fd\/.+)$/.test(u.pathname)) {
      const r = await desk.fetch(req), out = new Response(r.body, r);
      for (const [k, v] of Object.entries(head)) out.headers.set(k, v);
      out.headers.set("access-control-expose-headers", "x-windsock-left");
      return out;
    }
    if (req.method != "GET") return json({ error: "Only GET is supported." }, 405);
    if (u.pathname == "/") {
      const r = await shared("G-XWBN", env), main = r.tried[0].status, ok = main === 200;
      const names = r.tried.map(t => `${t.source}: ${t.status === 200 ? "working" : t.status}`).join(". ");
      const d = desk ? await (await desk.fetch("https://desk/status")).json() : {};
      const flights = d.key ? `Flight data key: saved. ${d.devices} ${d.devices == 1 ? "device" : "devices"} connected` : "Flight data key: not added yet";
      const [title, text] = main == "no key yet" ? ["One step left", "Add TRACKING_KEY in Cloudflare, then refresh this page."] : main == "key refused" ? ["The tracking key was refused", "Copy it again from FlyItalyADSB, save it in Cloudflare, then refresh this page."] : !ok ? ["Running, but not getting positions", "Wait a minute and refresh. If it stays like this, send this page to Claude."] : !d.key ? ["Tracking works. One key to go", "Add FLIGHT_KEY in Cloudflare, then refresh this page."] : ["Your server works", "Live tracking and flight details are both set up."];
      return new Response(page(title, `${text}</p><p>${names}. ${flights}.`), { headers: { ...head, "content-type": "text/html; charset=utf-8" } });
    }
    const m = /^\/v2\/reg\/([A-Za-z0-9-]{2,10})$/.exec(u.pathname);
    if (!m) return json({ error: "Not found." }, 404);
    const r = await shared(m[1].toUpperCase(), env);
    return json(r, answered(r) ? 200 : 502);
  },
};
