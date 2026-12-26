// Keeps the flight data key private to its owner's devices and inside its monthly allowance.
// Stored: a fingerprint of each approved device and this month's count. No flights, trips or names.
const SLOTS = 3, OPEN = 48 * 3600e3, PAIR = 10 * 60e3, MAX = 10, CAP = 390, GAP = 1200;
const RULES = [
  [/^\/flights\/number\/[A-Za-z0-9 ]{2,9}\/\d{4}-\d\d-\d\d$/, 2, "dateLocalRole=Departure&withLocation=true"],
  [/^\/flights\/reg\/[A-Za-z0-9-]{2,10}\/\d{4}-\d\d-\d\d$/, 2, "dateLocalRole=Both"],
  [/^\/aircrafts\/reg\/[A-Za-z0-9-]{2,10}$/, 1, ""],
  [/^\/flights\/[A-Za-z0-9 ]{2,9}\/delays$/, 6, ""],
  [/^\/airports\/iata\/[A-Z]{3}\/delays$/, 6, ""],
];
const hash = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, "0")).join("");
const month = () => new Date(Date.now()).toISOString().slice(0, 7), say = (o, status = 200) => Response.json(o, { status });

export class Desk {
  constructor(state, env) { this.store = state.storage; this.env = env; this.line = Promise.resolve(); this.last = 0; }
  // One request at a time: the data service allows one a second, and counts must not race
  fetch(req) { const job = this.line.then(() => this.handle(req)); this.line = job.catch(() => {}); return job; }

  async load() {
    const key = this.env.FLIGHT_KEY?.trim(), s = (await this.store.get("s")) || {};
    if (!key) return { key: null, s };
    const gen = await hash(key + "|" + (this.env.DEVICES_RESET || ""));
    if (s.gen !== gen) Object.assign(s, { gen, from: Date.now(), open: 0, devices: {}, month: month(), units: 0 }); // a new key starts afresh
    if (s.month !== month()) Object.assign(s, { month: month(), units: 0 });
    return { key, s };
  }

  async handle(req) {
    const u = new URL(req.url), { key, s } = await this.load();
    if (u.pathname === "/status") return say({ key: !!key, devices: Object.keys(s.devices || {}).length });
    if (!key) return say({ code: "nokey" }, 503);
    const token = req.headers.get("x-windsock-device") || "";
    if (!/^[0-9a-f]{64}$/.test(token)) return say({ code: "locked" }, 403);
    const id = await hash(token), n = Object.keys(s.devices).length, now = Date.now();
    if (!s.devices[id]) {
      const early = n < SLOTS && now - s.from < OPEN, invited = now < s.open;
      if (n >= MAX || !early && !invited) return say({ code: "locked" }, 403);
      s.devices[id] = now;
      if (!early) s.open = 0; // an invitation lets in one device
      await this.store.put("s", s);
    }
    const about = () => ({ left: Math.max(0, CAP - s.units), cap: CAP, devices: Object.keys(s.devices).length, open: Math.max(0, s.open - Date.now()) });
    if (u.pathname === "/link") return say(about());
    if (u.pathname === "/allow") {
      if (req.method !== "POST") return say({ code: "input" }, 405);
      s.open = now + PAIR; await this.store.put("s", s);
      return say(about());
    }
    const path = decodeURIComponent(u.pathname.replace(/^\/fd/, "")), rule = RULES.find(([r]) => r.test(path));
    if (!u.pathname.startsWith("/fd/") || !rule || req.method !== "GET") return say({ code: "input" }, 404);
    const [, cost, query] = rule;
    if (s.units + cost > CAP) return say({ code: "quota" }, 429);
    await new Promise(r => setTimeout(r, Math.max(0, GAP - (Date.now() - this.last))));
    this.last = Date.now();
    let r;
    try { r = await fetch(`https://aerodatabox.p.rapidapi.com${encodeURI(path)}${query && "?" + query}`, { headers: { "x-rapidapi-key": key, "x-rapidapi-host": "aerodatabox.p.rapidapi.com" }, signal: AbortSignal.timeout(20000) }); }
    catch { return say({ code: "down" }, 502); }
    if (r.status === 401 || r.status === 403) {
      const m = String((await r.json().catch(() => ({})))?.message || "").slice(0, 160).replaceAll(key, "[key]");
      return say({ code: /not subscribed/i.test(m) ? "nosub" : "key", m }, 403);
    }
    if (r.status === 429) { await r.body?.cancel(); return say({ code: "busy" }, 429); }
    s.units += cost;
    // The service's own count wins if it says less is left, for example after using the key somewhere else
    for (const [k, v] of r.headers) if (/^x-ratelimit-.*unit.*-remaining$/i.test(k) && v !== "" && +v >= 0) s.units = Math.max(s.units, CAP - +v);
    await this.store.put("s", s);
    const head = { "content-type": "application/json", "x-windsock-left": String(Math.max(0, CAP - s.units)) };
    if (r.status === 204 || r.status === 404) { await r.body?.cancel(); return new Response("null", { headers: head }); }
    if (!r.ok) { await r.body?.cancel(); return say({ code: "down", n: r.status }, 502); }
    return new Response(r.body, { headers: head });
  }
}
