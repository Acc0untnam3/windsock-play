// Where is this registration right now? Free public tracking services, no units used.
export const SITE = "https://acc0untnam3.github.io";
export const APP = "windsock://app"; // the iPhone app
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
export function shared(reg, env) {
  const now = Date.now(), hit = recent.get(reg);
  if (hit && now - hit.at < HOLD) return hit.job;
  for (const [k, v] of recent) if (now - v.at >= HOLD) recent.delete(k);
  if (recent.size > 500) recent.clear();
  const job = find(reg, env);
  recent.set(reg, { at: now, job });
  return job;
}
