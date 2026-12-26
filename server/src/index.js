// Windsock tracking server. Passes on a plane's public live position so the web app can read it.
// It stores nothing, needs no key, and only answers one question: where is this registration?
const SITE = "https://acc0untnam3.github.io";
const SOURCES = [
  { name: "adsb.lol", url: r => `https://api.adsb.lol/v2/reg/${r}` },
  { name: "adsb.fi", url: r => `https://opendata.adsb.fi/api/v2/registration/${r}`, gap: 1100 }, // allows one request a second
];
const FIELDS = ["hex", "r", "flight", "lat", "lon", "alt_baro", "gs", "track", "seen", "seen_pos"];
const HOLD = 10_000, recent = new Map(), last = {};

async function ask(s, reg) {
  const now = Date.now();
  if (s.gap && now - (last[s.name] || 0) < s.gap) return { source: s.name, status: "busy" };
  last[s.name] = now;
  try {
    const r = await fetch(s.url(reg), { headers: { accept: "application/json", "user-agent": `Windsock (+${SITE}/windsock-play/)` }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) { await r.body?.cancel(); return { source: s.name, status: r.status }; }
    const j = await r.json(), list = j.ac ?? j.aircraft;
    if (!Array.isArray(list) && list !== null) return { source: s.name, status: "unexpected answer" };
    const ac = (list || []).filter(a => typeof a?.lat == "number" && typeof a?.lon == "number").map(a => Object.fromEntries(FIELDS.filter(k => a[k] != null).map(k => [k, a[k]])));
    return { source: s.name, status: 200, ac };
  } catch (e) { return { source: s.name, status: e?.name == "TimeoutError" ? "timed out" : "no answer" }; }
}

async function find(reg) {
  const tried = [];
  for (const s of SOURCES) {
    const a = await ask(s, reg);
    tried.push({ source: a.source, status: a.status });
    if (a.ac?.length) return { ac: a.ac.slice(0, 1), source: a.source, tried };
  }
  return { ac: [], source: null, tried };
}

// People opening the same plane within ten seconds share one lookup
function shared(reg) {
  const now = Date.now(), hit = recent.get(reg);
  if (hit && now - hit.at < HOLD) return hit.job;
  for (const [k, v] of recent) if (now - v.at >= HOLD) recent.delete(k);
  if (recent.size > 500) recent.clear();
  const job = find(reg);
  recent.set(reg, { at: now, job });
  return job;
}

const answered = r => r.tried.some(t => t.status === 200);
const page = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font:18px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 24px;color:#0b1c2c;background:#fff"><h1 style="font-size:28px;line-height:1.2">${title}</h1><p>${text}</p></body></html>`;

export default {
  async fetch(req) {
    const u = new URL(req.url), origin = req.headers.get("origin");
    const head = { "access-control-allow-origin": SITE, vary: "origin", "x-content-type-options": "nosniff", "cache-control": "no-store" };
    const json = (o, status = 200) => Response.json(o, { status, headers: head });
    if (origin && origin != SITE) return json({ error: "This server only works with Windsock." }, 403);
    if (req.method == "OPTIONS") return new Response(null, { status: 204, headers: { ...head, "access-control-allow-methods": "GET", "access-control-max-age": "86400" } });
    if (req.method != "GET") return json({ error: "Only GET is supported." }, 405);
    if (u.pathname == "/") {
      const r = await shared("G-XWBA"), ok = answered(r);
      const names = r.tried.map(t => `${t.source}: ${t.status === 200 ? "working" : t.status}`).join(". ");
      return new Response(page(ok ? "Your tracking server works" : "Running, but not getting positions", `${ok ? "Copy this page's address and send it to Claude to finish." : "Send this message to Claude."}</p><p>${names}.`), { headers: { ...head, "content-type": "text/html; charset=utf-8" } });
    }
    const m = /^\/v2\/reg\/([A-Za-z0-9-]{2,10})$/.exec(u.pathname);
    if (!m) return json({ error: "Not found." }, 404);
    const r = await shared(m[1].toUpperCase());
    return json(r, answered(r) ? 200 : 502);
  },
};
