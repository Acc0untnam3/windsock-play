// Windsock tracking server. Passes on a plane's public live position so the web app can read it.
// It stores nothing and only answers one question: where is this registration?
const SITE = "https://acc0untnam3.github.io";
const AGENT = { accept: "application/json", "user-agent": `Windsock (+${SITE}/windsock-play/)` };
const FIELDS = ["hex", "r", "flight", "lat", "lon", "alt_baro", "gs", "track", "seen", "seen_pos"];
const HOLD = 10_000, recent = new Map(), wait = ms => new Promise(r => setTimeout(r, ms));
const get = (url, headers) => fetch(url, { headers: { ...AGENT, ...headers }, signal: AbortSignal.timeout(6000) });
const drop = async r => { await r.body?.cancel(); return { status: r.status }; };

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
  return { status: 200, ac: (j.ac || []).filter(a => typeof a?.lat == "number" && typeof a?.lon == "number").map(a => Object.fromEntries(FIELDS.filter(k => a[k] != null).map(k => [k, a[k]]))) };
}

// OpenSky looks planes up by transponder code. Its own free account gives a private daily allowance.
let pass = null;
async function token(env) {
  if (!env.OPENSKY_ID || !env.OPENSKY_SECRET) return {};
  if (!pass || pass.until < Date.now()) {
    const r = await fetch("https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token", { method: "POST", headers: AGENT, body: new URLSearchParams({ grant_type: "client_credentials", client_id: env.OPENSKY_ID, client_secret: env.OPENSKY_SECRET }), signal: AbortSignal.timeout(6000) });
    if (!r.ok) { await drop(r); throw new Error("sign-in refused"); }
    const j = await r.json();
    pass = { value: j.access_token, until: Date.now() + ((j.expires_in || 600) - 60) * 1000 };
  }
  return { authorization: `Bearer ${pass.value}` };
}
async function opensky(hex, env) {
  if (!hex) return { status: "needs the plane's transponder code" };
  const r = await get(`https://opensky-network.org/api/states/all?icao24=${hex}`, await token(env));
  if (r.status === 401) pass = null;
  if (!r.ok) return drop(r);
  const j = await r.json(), now = Date.now() / 1000;
  return { status: 200, ac: (j.states || []).filter(a => typeof a[5] == "number" && typeof a[6] == "number").map(a => ({ hex: a[0], flight: (a[1] || "").trim(), lat: a[6], lon: a[5], alt_baro: a[8] ? "ground" : a[7] == null ? undefined : Math.round(a[7] * 3.28084), gs: a[9] == null ? undefined : Math.round(a[9] * 19.4384) / 10, track: a[10] ?? undefined, seen_pos: Math.max(0, Math.round(now - (a[3] || a[4]))) })) };
}

async function find(reg, hex, env, all) {
  const tried = [];
  let best = null;
  for (const [source, ask] of [["adsb.lol", () => adsblol(reg)], ["OpenSky", () => opensky(hex, env)]]) {
    let a;
    try { a = await ask(); } catch (e) { a = { status: e?.name == "TimeoutError" ? "timed out" : e?.message == "sign-in refused" ? e.message : "no answer" }; }
    tried.push({ source, status: a.status });
    if (a.ac?.length && !best) { best = { ac: a.ac.slice(0, 1), source }; if (!all) break; }
  }
  return { ...(best || { ac: [], source: null }), tried };
}

// People opening the same plane within ten seconds share one lookup
function shared(reg, hex, env, all) {
  const now = Date.now(), key = reg + hex + !!all, hit = recent.get(key);
  if (hit && now - hit.at < HOLD) return hit.job;
  for (const [k, v] of recent) if (now - v.at >= HOLD) recent.delete(k);
  if (recent.size > 500) recent.clear();
  const job = find(reg, hex, env, all);
  recent.set(key, { at: now, job });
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
    if (req.method == "OPTIONS") return new Response(null, { status: 204, headers: { ...head, "access-control-allow-methods": "GET", "access-control-max-age": "86400" } });
    if (req.method != "GET") return json({ error: "Only GET is supported." }, 405);
    if (u.pathname == "/") {
      const r = await shared("G-XWBN", "407f2b", env, true), ok = answered(r);
      const names = r.tried.map(t => `${t.source}: ${t.status === 200 ? "working" : t.status}`).join(". ");
      return new Response(page(ok ? "Your tracking server works" : "Running, but not getting positions", `${ok ? "Copy this page's address and send it to Claude to finish." : "Send this message to Claude."}</p><p>${names}.`), { headers: { ...head, "content-type": "text/html; charset=utf-8" } });
    }
    const m = /^\/v2\/reg\/([A-Za-z0-9-]{2,10})$/.exec(u.pathname);
    if (!m) return json({ error: "Not found." }, 404);
    const r = await shared(m[1].toUpperCase(), /^[0-9a-f]{6}$/i.exec(u.searchParams.get("hex") || "")?.[0].toLowerCase() || "", env);
    return json(r, answered(r) ? 200 : 502);
  },
};
