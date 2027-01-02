// Looks after the flight data key and its monthly allowance, the flights to watch for alerts, shared links,
// and encrypted backups it can't read. Everyone who opens Airsock is connected as a guest, with a space of
// their own (`who`). The owner's space is "o". Guests share a capped part of the allowance.
import { M, H, read, has, inbound, legIs, neighbours, pairs, see, times, tell, plan, leaveBy, heed } from "./flight.js";
import { airport, covers, overlay } from "./airports.js";
import { inUS, notices, usNow } from "./us.js";
import { SITE, shared } from "./positions.js";
import { encryptPush, newVapid, vapidHeader } from "./push.js";
import { appKeys, appStatus, sendApp, sendLive } from "./apns.js";
import { step, wakeAt } from "./live.js";
const MAX = 10, GUESTS = 40, CAP = 390, POOL = 150, EACH = 100, SPARE = 30, GAP = 1200, DAY = 24 * H, STAY = 6 * DAY, SWEEP = 12 * H, BIG = 1_500_000, SMALL = 500_000;
const OWNER = "o", keyFor = (who, k) => who === OWNER ? k : `${k}@${who}`, vaultFor = who => who === OWNER ? "vault" : `vault:${who}`;
const guestsUsed = s => Object.values(s.use || {}).reduce((a, b) => a + b, 0), total = s => Math.max(0, CAP - (s.units || 0));
// Units left for one person. The owner can use everything; guests stop well before the owner runs out
const leftFor = (s, who) => who === OWNER ? total(s) : Math.max(0, Math.min(EACH - (s.use?.[who] || 0), POOL - guestsUsed(s), total(s) - SPARE));
// Paths it may ask for: what each costs, and how long an answer stays good for every device. A check made by hand asks for a newer one.
// The data service allows its answers to be kept for 7 days at most. They are shared for up to 6 (STAY) and
// cleared twice a day (SWEEP), so nothing reaches the limit even when no flight is being watched.
const RULES = [
  [/^\/flights\/number\/([A-Za-z0-9 ]{2,9})\/(\d{4}-\d\d-\d\d)$/, 2, "dateLocalRole=Departure&withLocation=true", 0, 4 * M],
  [/^\/flights\/reg\/[A-Za-z0-9-]{2,10}\/\d{4}-\d\d-\d\d$/, 2, "dateLocalRole=Both", 60 * M, 12 * M],
  [/^\/aircrafts\/reg\/[A-Za-z0-9-]{2,10}$/, 1, "", STAY, STAY],
  [/^\/flights\/[A-Za-z0-9 ]{2,9}\/delays$/, 6, "", STAY, STAY],
  [/^\/airports\/iata\/[A-Z]{3}\/delays$/, 6, "", 2 * H, H],
  [/^\/airports\/iata\/[A-Z]{3}\/stats\/routes\/daily$/, 6, "", STAY, STAY, routes],
  [/^\/flights\/airports\/iata\/[A-Z]{3}\/\d{4}-\d\d-\d\dT\d\d:\d\d\/\d{4}-\d\d-\d\dT\d\d:\d\d\?direction=(Departure|Arrival)$/, 2, "withLeg=true&withCancelled=true&withCodeshared=false&withCargo=false&withPrivate=false&withLocation=false", 20 * M, 5 * M, slim],
];
// A big airport's board runs to megabytes. Keep only what the app reads
function slim(text) {
  const t = v => v?.utc ? { utc: v.utc } : undefined, end = e => e && { airport: e.airport?.iata ? { iata: e.airport.iata } : undefined, scheduledTime: t(e.scheduledTime), revisedTime: t(e.revisedTime), terminal: e.terminal };
  const row = x => ({ number: x.number, status: x.status, isCargo: x.isCargo || undefined, codeshareStatus: x.codeshareStatus, airline: x.airline?.name && { name: x.airline.name }, departure: end(x.departure), arrival: end(x.arrival), movement: end(x.movement) }), j = JSON.parse(text) || {};
  return JSON.stringify({ departures: j.departures?.map(row), arrivals: j.arrivals?.map(row) });
}
// Where an airport flies to: code, flights a day, airlines
function routes(text) {
  return JSON.stringify({ routes: (JSON.parse(text)?.routes || []).filter(r => r?.destination?.iata).map(r => ({ destination: { iata: r.destination.iata }, averageDailyFlights: r.averageDailyFlights, operators: (r.operators || r.operations || []).map(o => ({ name: o?.name })).slice(0, 12) })) });
}
const hash = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, "0")).join("");
const month = () => new Date(Date.now()).toISOString().slice(0, 7), say = (o, status = 200) => Response.json(o, { status });

export class Desk {
  constructor(state, env) { this.store = state.storage; this.env = env; this.line = Promise.resolve(); this.last = 0; }
  queue(work) { const job = this.line.then(work); this.line = job.catch(() => {}); return job; }
  // One request at a time: the data service allows one a second, and counts must not race
  fetch(req) { const m = /^\/s\/([0-9a-f]{32})$/.exec(new URL(req.url).pathname); return m ? this.view(m[1]) : this.queue(() => this.handle(req)); }
  alarm() { return this.queue(() => this.tick()); }

  async load() {
    const key = this.env.FLIGHT_KEY?.trim(), s = (await this.store.get("s")) || {};
    if (!key) return { key: null, s };
    const reset = this.env.DEVICES_RESET || "", kh = await hash(key);
    if (!s.v2) { // before guests, every device was the owner's
      const same = s.gen === await hash(key + "|" + reset), v = await this.store.get("vault");
      s.devices = same ? Object.fromEntries(Object.entries(s.devices).map(([d, at]) => [d, { at, seen: Date.now(), who: OWNER }])) : {};
      Object.assign(s, { v2: 1, reset, kh, use: {}, vaults: v ? { [OWNER]: { proof: v.proof, at: v.at } } : {}, month: s.month || month(), units: same ? s.units : 0 });
      delete s.gen; delete s.from; delete s.open;
    }
    if (s.reset !== reset) Object.assign(s, { reset, devices: {} }); // the next device to connect is the owner's
    if (s.kh !== kh) Object.assign(s, { kh, units: 0, use: {} });
    if (s.month !== month()) Object.assign(s, { month: month(), units: 0, use: {} });
    const to = (this.env.OWNER_ID || "").trim().toLowerCase();
    if (/^[0-9a-f]{16}$/.test(to) && s.given !== to && Object.values(s.devices).some(d => d.who === to)) await this.give(s, to);
    return { key, s };
  }
  // Whoever runs the server can name the owner, by the account ID shown in their Settings. The two change places:
  // everyone stays connected, and each keeps their own flights, alerts, links and backup
  async give(s, to) {
    const turn = w => w === OWNER ? to : w === to ? OWNER : w, all = await this.flights(), next = {}, shares = (await this.store.get("shares")) || {}, mine = await this.store.get(vaultFor(OWNER)), theirs = await this.store.get(vaultFor(to));
    const key = k => { const i = k.lastIndexOf("@"), raw = i < 0 ? k : k.slice(0, i); return keyFor(turn(i < 0 ? OWNER : k.slice(i + 1)), raw); };
    for (const k in all) next[key(k)] = { ...all[k], who: turn(all[k].who || OWNER) };
    for (const t in shares) shares[t].k = key(shares[t].k);
    for (const d of Object.values(s.devices)) d.who = turn(d.who);
    const { [OWNER]: a, [to]: b, ...rest } = s.vaults || {};
    s.vaults = { ...rest, ...b ? { [OWNER]: b } : {}, ...a ? { [to]: a } : {} };
    if (s.use) delete s.use[to];
    s.given = to;
    for (const [at, v] of [[vaultFor(OWNER), theirs], [vaultFor(to), mine]]) if (v) await this.store.put(at, v); else await this.store.delete(at);
    await this.store.put("w", next); await this.store.put("shares", shares); await this.store.put("s", s);
  }

  async handle(req) {
    const u = new URL(req.url), { key, s } = await this.load();
    const list = Object.values(s.devices || {}), people = () => new Set(Object.values(s.devices).filter(d => d.who !== OWNER).map(d => d.who)).size;
    if (u.pathname === "/status") {
      if (!this.app || Date.now() - this.app.at > 2 * M) this.app = { at: Date.now(), t: await appStatus(this.store, this.env) };
      return say({ app: this.app.t, key: !!key, devices: list.filter(d => d.who === OWNER).length, guests: key ? people() : 0 });
    }
    if (!key) return say({ code: "nokey" }, 503);
    const token = req.headers.get("x-windsock-device") || "";
    if (!/^[0-9a-f]{64}$/.test(token)) return say({ code: "locked" }, 403);
    const id = await hash(token), now = Date.now();
    if (u.pathname === "/recover") return this.recover(req, s, id);
    let me = s.devices[id];
    if (!me) {
      const first = !list.some(d => d.who === OWNER);
      if (!first && (s.closed || !this.room(s, now))) return say({ code: "guests" }, 403);
      me = s.devices[id] = { at: now, seen: now, who: first ? OWNER : id.slice(0, 16) };
      await this.store.put("s", s);
    } else if (now - me.seen > DAY) { me.seen = now; await this.store.put("s", s); }
    if (now - (s.swept || 0) > DAY) await this.tidy(now + 1000); // overdue for a clear-out
    const who = me.who, owner = who === OWNER;
    if (!owner && s.closed) return say({ code: "guests" }, 403);
    const about = () => ({ left: leftFor(s, who), cap: owner ? CAP : EACH, owner, devices: Object.values(s.devices).filter(d => d.who === who).length, ...owner ? { guests: people(), guestUnits: guestsUsed(s), guestCap: POOL, closed: !!s.closed } : { id: who } });
    if (u.pathname === "/link") return say(about());
    const p = u.pathname, body = async max => { const t = await req.text(); if (t.length > max) throw 0; return JSON.parse(t); };
    try {
      if (p === "/now" && req.method === "GET") return await this.now(id);
      if (p === "/push") return await this.push(req, s, id, req.method === "POST" ? await body(4000) : null);
      if (p === "/live" && req.method === "POST") return await this.screen(id, await body(2000));
      if (p === "/guests" && req.method === "POST" && owner) { s.closed = (await body(100)).off ? 1 : 0; await this.store.put("s", s); await this.wake(now + 1000); return say(about()); }
      if (p === "/watch" && req.method === "POST") return await this.watch(s, id, who, await body(60_000));
      if (p === "/share" && req.method === "POST") return await this.share(id, who, await body(200));
      if (p === "/follow" && req.method === "POST") return await this.follow(s, id, await body(200));
      if (p === "/vault") return await this.vault(s, who, req, u, req.method === "PUT" ? await body(owner ? BIG : SMALL) : null);
    } catch { return say({ code: "input" }, 400); }
    if (!p.startsWith("/fd/") || req.method !== "GET") return say({ code: "input" }, 404);
    const way = u.searchParams.get("direction");
    const path = decodeURIComponent(p.slice(3)) + (way ? `?direction=${way}` : ""), fresh = req.headers.get("x-windsock-fresh") === "1", num = /^\/flights\/number\/([^/]+)\//.exec(path)?.[1];
    if (!num) return this.ask(key, s, path, fresh, false, who);
    // Where the airport publishes its own times and gates, they are added here. If they answer the question by themselves, no unit is spent
    const had = await this.store.get("c:" + path), old = had && Date.now() - had.at, legs = had && JSON.parse(had.t), heard = legs && old < (fresh ? 45 * M : 3 * H) && legs.every?.(l => l.aircraft?.reg || old < 45 * M) ? await overlay(legs, num, this.env) : 0;
    const out = (r, l, at) => { const o = new Response(JSON.stringify(l), r), a = +r.headers.get("x-windsock-age") || 0; if (at) o.headers.set("x-windsock-age", String(Math.min(a, Date.now() - at))); return o; };
    if (heard) await this.known(legs, num);
    if (heard) return out(new Response("", { headers: { "content-type": "application/json", "x-windsock-left": String(leftFor(s, who)), "x-windsock-age": String(old) } }), legs, heard);
    await this.byPlane(key, s, path, fresh, who);
    const r = await this.ask(key, s, path, fresh, false, who); if (!r.ok) return r;
    const l = await r.json(); await this.known(l, num); return out(r, l, await overlay(l, num, this.env));
  }
  // Space for one more guest, letting go of the one away longest who has nothing saved here
  room(s, now) {
    const g = Object.entries(s.devices).filter(([, d]) => d.who !== OWNER);
    if (g.length < GUESTS) return true;
    const old = g.filter(([, d]) => now - d.seen > DAY && !s.vaults[d.who]).sort((x, y) => x[1].seen - y[1].seen)[0];
    if (old) delete s.devices[old[0]];
    return !!old;
  }

  // ---- flight data: one answer shared by every device
  async ask(key, s, path, fresh, must, who = OWNER) {
    const rule = RULES.find(([r]) => r.test(path));
    if (!rule) return say({ code: "input" }, 404);
    const [re, cost, query, keep, keepFresh, trim] = rule, now = Date.now(), had = await this.store.get("c:" + path), head = { "content-type": "application/json" };
    const good = fresh ? keepFresh : keep || await this.keepFor(re.exec(path), now), give = c => new Response(c.t, { headers: { ...head, "x-windsock-left": String(leftFor(s, who)), "x-windsock-age": String(Date.now() - c.at) } });
    if (had && !must && now - had.at < good) return give(had);
    if (cost > leftFor(s, who)) return say({ code: "quota" }, 429);
    await new Promise(r => setTimeout(r, Math.max(0, GAP - (Date.now() - this.last))));
    this.last = Date.now();
    let r;
    try { r = await fetch(`https://aerodatabox.p.rapidapi.com${encodeURI(path)}${query && (path.includes("?") ? "&" : "?") + query}`, { headers: { "x-rapidapi-key": key, "x-rapidapi-host": "aerodatabox.p.rapidapi.com" }, signal: AbortSignal.timeout(trim ? 40000 : 20000) }); }
    catch { return say({ code: "down" }, 502); }
    if (r.status === 401 || r.status === 403) {
      const m = String((await r.json().catch(() => ({})))?.message || "").slice(0, 160).replaceAll(key, "[key]");
      return say({ code: /not subscribed/i.test(m) ? "nosub" : "key", m }, 403);
    }
    if (r.status === 429) { await r.body?.cancel(); return say({ code: "busy" }, 429); }
    s.units += cost; if (who !== OWNER) s.use[who] = (s.use[who] || 0) + cost;
    // The service's own count wins if it says less is left, for example after using the key somewhere else
    for (const [k, v] of r.headers) if (/^x-ratelimit-.*unit.*-remaining$/i.test(k) && v !== "" && +v >= 0) s.units = Math.max(s.units, CAP - +v);
    await this.store.put("s", s);
    const none = r.status === 204 || r.status === 404;
    if (none || !r.ok) { await r.body?.cancel(); if (!none) return say({ code: "down", n: r.status }, 502); }
    const c = { at: Date.now(), t: none ? "null" : trim ? trim(await r.text()) : await r.text() };
    if (c.t.length < BIG) { await this.store.put("c:" + path, c); await this.tidy(Date.now() + SWEEP); }
    if (!keep) await this.learn(re.exec(path), c.t);
    const plane = /^\/flights\/reg\/[^/]+\/(\d{4}-\d\d-\d\d)$/.exec(path); if (plane) await this.cross(plane[1], c, !must || this.tell);
    return give(c);
  }
  // How old an automatic check may be: short around departure and landing, hours when nothing is due
  async keepFor([, num, day], now) {
    const l = Object.values(await this.flights()).filter(w => w.num === num.toUpperCase() && w.day === day);
    if (!l.length) return 10 * M;
    return Math.min(...l.map(w => { const v = times(w, now); return w.s.on ? (w.s.belt ? 12 * H : 9 * M) : v.d - now > 6 * H ? 3 * H : v.d - now > 3 * H ? H : !w.s.dg && !v.real && v.d - now < 130 * M ? 11 * M : 25 * M; }));
  }
  // A kept answer can be older than what the alerts found since: add the gates and belt from there
  async known(legs, num) {
    if (!Array.isArray(legs)) return;
    for (const w of Object.values(await this.flights())) if (w.num === num.toUpperCase()) for (const l of legs) {
      const d = l.departure, a = l.arrival, at = Date.parse(String(d?.scheduledTime?.utc || "").replace(" ", "T"));
      if (d?.airport?.iata !== w.from || a?.airport?.iata !== w.to || !(Math.abs(at - w.sd) < 3 * H)) continue;
      if (w.s.dg && !d.gate) d.gate = w.s.dg; if (w.s.ag && !a.gate) a.gate = w.s.ag; if (w.s.belt && !a.baggageBelt) a.baggageBelt = w.s.belt;
    }
  }
  // A plane's whole day holds your flight too, so that one answer also serves everyone who asks about the flight
  async cross(day, c, tell) {
    let j; try { j = JSON.parse(c.t); } catch { return; } if (!Array.isArray(j)) return;
    const all = await this.flights(); let hit = false;
    for (const w of Object.values(all)) {
      if (w.day !== day || !has(j, w)) continue;
      const path = `/flights/number/${w.num}/${w.day}`, had = await this.store.get("c:" + path); let l = []; try { l = JSON.parse(had?.t || "[]") || []; } catch {}
      const mine = j.find(x => legIs(x, w)); if (!mine) continue;
      await this.store.put("c:" + path, { at: c.at, t: JSON.stringify([...l.filter(x => !legIs(x, w)), mine]) });
      if (tell) { read(w, j, Date.now()); inbound(w, j, Date.now()); heed(w, Date.now()); hit = true; }
    }
    if (hit) { await this.store.put("w", all); await this.wake(Date.now() + 1000); }
  }
  // Before departure, a flight whose plane is known is asked for by its plane: the same two units also say where the plane is coming from
  async byPlane(key, s, path, fresh, who) {
    const m = /^\/flights\/number\/([^/]+)\/([^/]+)$/.exec(path), now = Date.now(); if (!m) return;
    const w = Object.values(await this.flights()).find(w => w.num === m[1].toUpperCase() && w.day === m[2]), o = w?.s; if (!o?.reg || o.maybe || o.out || o.off || o.on || o.not === o.reg || w.sd - now > 14 * H || !/^[A-Z0-9-]{2,10}$/.test(o.reg)) return;
    const had = await this.store.get("c:" + path); if (had && now - had.at < (fresh ? 4 * M : await this.keepFor([, m[1], m[2]], now))) return;
    this.tell = true; try { await this.ask(key, s, `/flights/reg/${o.reg}/${w.day}`, fresh, true, who); } finally { this.tell = false; }
  }
  // An answer one device asked for also updates the flights being watched
  async learn([, num, day], text) {
    const all = await this.flights(), hit = Object.values(all).filter(w => w.num === num.toUpperCase() && w.day === day);
    if (!hit.length) return;
    for (const w of hit) { read(w, JSON.parse(text), Date.now()); heed(w, Date.now()); }
    await this.store.put("w", all); await this.wake(Date.now() + 1000);
  }

  // ---- watching flights
  async flights() { return (await this.store.get("w")) || {}; }
  async wake(at) {
    const now = await this.store.getAlarm(), due = await this.store.get("due");
    if (now == null || at < now) { await this.store.setAlarm(at); await this.store.delete("due"); }
    else if (due && at < due) await this.store.put("due", at);
  }
  // Waking only to clear old answers. "due" remembers when flights next need a look, so this never spends one of their checks early
  async tidy(at) {
    const now = await this.store.getAlarm();
    if (now != null && now <= at) return;
    if (now != null && !await this.store.get("due")) await this.store.put("due", now);
    await this.store.setAlarm(at);
  }
  async sweep(s, now) {
    if (now - (s.swept || 0) <= SWEEP - H) return;
    for (const [k, c] of await this.store.list({ prefix: "c:" })) if (now - c.at > (/^c:\/(aircrafts|flights\/[^/]+\/delays|airports\/iata\/[A-Z]+\/stats)/.test(k) ? STAY : 3 * DAY)) await this.store.delete(k);
    for (const [d, x] of Object.entries(s.devices || {})) if (x.who !== OWNER && now - x.seen > (s.vaults[x.who] ? 180 : 45) * DAY) delete s.devices[d];
    for (const o of Object.keys(s.vaults || {})) if (o !== OWNER && now - s.vaults[o].at > 180 * DAY && !Object.values(s.devices).some(d => d.who === o)) { delete s.vaults[o]; await this.store.delete(vaultFor(o)); }
    const lives = await this.store.get("live"); if (lives) { for (const d in lives) if (!s.devices?.[d]) delete lives[d]; await this.store.put("live", lives); }
    s.swept = now; await this.store.put("s", s);
  }
  async watch(s, id, who, b) {
    const n = v => typeof v === "number" && isFinite(v) ? v : NaN, place = q => { const o = { lat: n(q?.lat), lon: n(q?.lon), tz: String(q?.tz).slice(0, 40), city: String(q?.city || "").slice(0, 60) }; new Intl.DateTimeFormat("en-GB", { timeZone: o.tz }); if (isNaN(o.lat + o.lon)) throw 0; return o; };
    const all = await this.flights(), keep = new Set(), subs = (await this.store.get("subs")) || {}, shares = Object.values((await this.store.get("shares")) || {}).map(x => x.k);
    for (const f of (Array.isArray(b?.flights) ? b.flights : []).slice(0, who === OWNER ? 60 : 30)) {
      if (!/^[A-Z0-9]{3,8}$/.test(f?.num) || !/^\d{4}-\d\d-\d\d$/.test(f.day) || !/^[A-Z]{3}$/.test(f.from) || !/^[A-Z]{3}$/.test(f.to) || !(n(f.sa) > n(f.sd))) continue;
      const raw = [f.num, f.day, f.from].join("|"), k = keyFor(who, raw), w = all[k] || { by: [], s: {}, told: {}, n: 0 };
      Object.assign(w, { k: raw, who, num: f.num, day: f.day, from: f.from, to: f.to, sd: f.sd, sa: f.sa, a: place(f.a), b: place(f.b), big: !!f.big,
        leave: f.leave && n(f.leave.travel) >= 0 && n(f.leave.early) > 0 ? { travel: Math.min(600, f.leave.travel), early: Math.min(600, f.leave.early) } : null,
        conn: typeof f.conn?.k === "string" && n(f.conn.need) > 0 ? { k: f.conn.k.slice(0, 30), need: Math.min(400, f.conn.need) } : null });
      if (!w.s.reg && /^[A-Z0-9-]{3,10}$/.test(f.reg)) w.s.reg = f.reg;
      // The passenger said so, or their phone noticed
      const out = n(f.out), off = n(f.off), near = t => t > w.sd - 30 * M && t < Date.now() + M && t < w.sd + 12 * H;
      if (near(out)) { if (!w.s.out) { w.s.out = out; w.s.outme = 1; } } else if (w.s.outme && !w.s.off) { delete w.s.out; delete w.s.outme; }
      if (near(off) && !w.s.off) w.s.off = off;
      if (!w.by.includes(id)) w.by.push(id);
      w.wid = [...(w.wid || []).filter(x => x !== id), ...b.widget ? [id] : []]; // has a widget showing its flights
      all[k] = w; keep.add(k);
    }
    for (const k in all) { const w = all[k]; if (!keep.has(k)) { w.by = w.by.filter(x => x !== id); w.wid = w.wid?.filter(x => x !== id); } if (!w.by.length && !shares.includes(k)) delete all[k]; }
    await this.store.put("w", all); await this.wake(Date.now() + 2000);
    return say({ watching: keep.size, alerts: !!subs[id] });
  }
  async tick() {
    const { key, s } = await this.load(), all = await this.flights(), subs = (await this.store.get("subs")) || {}, shares = (await this.store.get("shares")) || {}, now = Date.now();
    const due = await this.store.get("due");
    if (due && now < due) { await this.sweep(s, now); await this.store.setAlarm(Math.min(due, now + SWEEP)); return; }
    let next = now + 20 * DAY;
    const id = w => keyFor(w.who || OWNER, w.k), live = Object.values(all).sort((x, y) => ((x.who || OWNER) !== OWNER) - ((y.who || OWNER) !== OWNER)); // the owner's checks also answer for guests on the same flight
    const wanted = w => !(s.closed && (w.who || OWNER) !== OWNER) && (w.by.some(d => (subs[d] || w.wid?.includes(d)) && s.devices?.[d]) || Object.values(shares).some(x => x.k === id(w)));
    const share = o => live.filter(w => (w.who || OWNER) === o && wanted(w) && !w.s.on && new Date(w.sd).toISOString().slice(0, 7) === month()).length;
    const gates = (await this.store.get("gates")) || {}; let taught = false;
    for (const w of live) {
      if (!wanted(w)) continue;
      const who = w.who || OWNER;
      w.cov = { d: covers(w.from, this.env), a: covers(w.to, this.env), u: inUS(w.a.tz) || inUS(w.b.tz) };
      let p = plan(w, now, leftFor(s, who), share(who), gates[w.from]);
      if (p.over) { if (now > times(w, now).e + 6 * H) { for (const t in shares) if (shares[t].k === id(w)) delete shares[t]; delete all[id(w)]; } else next = Math.min(next, times(w, now).e + 6 * H + M); if (all[id(w)]) { await this.alert(w, all, subs, s, now, shares); next = Math.min(next, await this.lock(w, all, s)); } continue; }
      if (p.dep || p.arr || p.us) await this.board(w, p);
      if (p.track && w.s.reg) await this.look(w);
      if (key && (p.paid || (p = plan(w, now, leftFor(s, who), share(who), gates[w.from])).paid)) {
        if (p.hunt) w.h = (w.h || 0) + 1; else w.n++;
        const both = live.filter(x => x.num === w.num && x.day === w.day), one = w.s, ask = async path => { const r = await this.ask(key, s, path, true, true, who); return r.ok ? JSON.parse(await r.text()) : undefined; };
        // Before it leaves, ask what its plane is doing all day: the same price, and it shows the flight that brings it too
        let j = one.reg && !one.maybe && !one.out && !one.off && !one.on && one.not !== one.reg && /^[A-Z0-9-]{2,10}$/.test(one.reg) ? await ask(`/flights/reg/${one.reg}/${w.day}`) : null;
        if (j && has(j, w)) for (const x of both) { read(x, j, Date.now()); inbound(x, j, Date.now()); }
        else {
          if (j) one.not = one.reg; // another plane now, or the list leaves this flight out
          if (j !== undefined) j = await ask(`/flights/number/${w.num}/${w.day}`);
          if (j !== undefined) for (const x of both) read(x, j, Date.now()); else one.checked = now; // try again at the next moment that matters
          // No plane named yet: find the flight that should bring it, then look again once that should have left
          const base = one.dep || w.sd, p = one.pair, find = !p && now > base - 8.5 * H, again = p?.sd && now > p.sd + 20 * M;
          if (!one.reg && !one.out && !one.off && now < base && (find || again)) for (const num of again ? [p.num] : neighbours(w.num)) {
            const day = new Intl.DateTimeFormat("en-CA", { timeZone: w.b.tz }).format((p?.sd) || w.sd - 45 * M - (w.sa - w.sd)), q = await ask(`/flights/number/${num}/${day}`), got = q && pairs(w, num, q);
            if (q === undefined) break;
            if (got) { for (const x of both) { x.s.pair = { num, sd: got.sd }; inbound(x, q, Date.now()); if (got.reg && !x.s.reg) { x.s.reg = got.reg; x.s.maybe = 1; } } break; }
            one.pair = {};
          }
        }
      }
      heed(w, Date.now());
      // Learn how far ahead each airport names its gates, so checks aren't spent too early or where there never is one
      if (w.s.dg) w.gAt ||= Date.now();
      if (!w.taught && times(w, Date.now()).real && w.n + (w.h || 0) > 2) {
        const g = gates[w.from] ||= [0, 0, 0], ahead = w.gAt ? Math.round(((w.s.dep || w.sd) - w.gAt) / M) : 0;
        w.taught = taught = true; g[0]++; if (w.gAt) { g[1]++; g[2] = Math.max(ahead, Math.round(g[2] * .8)); }
      }
      await this.alert(w, all, subs, s, Date.now(), shares);
      p = plan(w, Date.now(), leftFor(s, who), share(who), gates[w.from]); next = Math.min(next, p.over ? now + 10 * M : p.next, await this.lock(w, all, s));
    }
    if (taught) await this.store.put("gates", gates);
    await this.sweep(s, now);
    await this.store.put("w", all); await this.store.put("shares", shares); await this.store.put("subs", subs);
    await this.store.delete("due");
    if (live.some(wanted)) { await this.store.setAlarm(Math.max(Date.now() + 30_000, next)); await this.tidy(now + SWEEP); }
    else if ((await this.store.list({ prefix: "c:" })).size) await this.tidy(now + SWEEP);
  }
  // The airports' own information, where they publish it. It costs no units
  async board(w, p) {
    const s = w.s, now = Date.now(), ask = (...a) => airport(...a, this.env).catch(() => null);
    if (p.dep) { s.askD = now; const r = await ask(w.from, "D", w.num, w.sd, w.to); if (r) s.fd = r; }
    if (p.arr) { s.askA = now; const r = await ask(w.to, "A", w.num, w.sa, w.from); if (r) s.fa = r; }
    if (p.us) { s.askU = now; const n = await usNow(), v = times(w, now); if (Date.now() - n.at < 20 * M) s.usn = { at: n.at, l: notices(n.l, { from: w.from, to: w.to, d: v.d, e: v.e, atz: w.a.tz, btz: w.b.tz }).slice(0, 3) }; else delete s.usn; }
    heed(w, Date.now());
  }
  async look(w) {
    const r = await shared(w.s.reg, this.env).catch(() => null), a = r?.ac?.[0], now = Date.now();
    w.s.looked = now;
    if (a) see(w, { lat: a.lat, lon: a.lon, ground: a.alt_baro === "ground", alt: a.alt_baro === "ground" ? 0 : +a.alt_baro || 0, speed: a.gs == null ? null : +a.gs, track: +a.track || 0, at: now - (+a.seen_pos || +a.seen || 0) * 1000 }, now);
  }

  // ---- the iPhone's Lock Screen
  // A phone says where to send: once so the flight can appear by itself, and once for each flight showing
  async screen(id, b) {
    const hex = t => typeof t === "string" && /^[0-9a-f]{64,512}$/.test(t), l = (await this.store.get("live")) || {}, L = l[id] ||= {};
    if (b.off) delete l[id];
    else if (hex(b.start)) L.start = b.start;
    else if (typeof b.k === "string" && b.k.length < 40 && (b.ended || hex(b.token))) {
      L.act ||= {}; L.begun ||= {};
      if (b.ended) delete L.act[b.k]; else { L.act[b.k] = { at: L.act[b.k]?.at || Date.now(), sent: 0, t: b.token }; L.begun[b.k] ||= Date.now(); }
      const old = Date.now() - 4 * DAY; for (const k in L.begun) if (L.begun[k] < old) { delete L.begun[k]; delete L.act[k]; if (L.long) delete L.long[k]; }
    } else throw 0;
    await this.store.put("live", l); await this.wake(Date.now() + 2000);
    return say({ ok: true });
  }
  // Saved before anything is sent, because a phone may write here while we wait for Apple
  async lock(w, all, s) {
    const now = Date.now(), lives = (await this.store.get("live")) || {}, who = w.by.filter(d => lives[d] && s.devices?.[d]);
    if (!who.length || !appKeys(this.env)) return Infinity;
    const out = who.map(d => [d, step(w, lives[d], now, w.conn && all[keyFor(w.who || OWNER, w.conn.k)])]).filter(x => x[1]);
    await this.store.put("live", lives);
    for (const [d, m] of out) {
      const r = await sendLive(this.store, this.env, m); if (r === "ok") continue;
      const l = (await this.store.get("live")) || {}, L = l[d]; if (!L) continue;
      if (m.event === "start") { delete L.begun?.[w.k]; if (r === "gone") delete L.start; } // try again next time
      else if (r === "gone") delete L.act?.[w.k];
      await this.store.put("live", l);
    }
    return wakeAt(w, now);
  }

  // ---- notifications
  async alert(w, all, subs, s, now, shares = {}) {
    // Followers hear about the flight itself, never the traveller's connection or when they leave home
    const fans = Object.values(shares).filter(x => x.k === keyFor(w.who || OWNER, w.k)).flatMap(x => x.f || []).filter(d => s.devices?.[d] && !w.by.includes(d) && !(s.closed && s.devices[d].who !== OWNER));
    const open = fans.length ? tell(structuredClone({ ...w, leave: null, conn: null }), now, null) : [];
    if (open.length) await this.send([...new Set(fans)], subs, { title: `${w.num} to ${w.b.city || w.to}`, body: open.join(" "), k: "following" });
    const l = tell(w, now, w.conn && all[keyFor(w.who || OWNER, w.conn.k)]);
    if (l.length) await this.send(w.by.filter(d => s.devices?.[d]), subs, { title: `${w.num} to ${w.b.city || w.to}`, body: l.join(" "), k: w.k });
  }
  async vapid() { let v = await this.store.get("vapid"); if (!v) await this.store.put("vapid", v = await newVapid()); return v; }
  async send(ids, subs, msg) {
    const v = await this.vapid(), got = [];
    for (const d of ids) if (subs[d]?.app) { // the iPhone app
      const r = await sendApp(this.store, this.env, subs[d].app, msg); got.push(r);
      if (r === "gone") delete subs[d];
    } else if (subs[d]) try {
      const r = await fetch(subs[d].endpoint, { method: "POST", headers: { authorization: await vapidHeader(subs[d].endpoint, v, SITE), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "7200", urgency: "high" }, body: await encryptPush(subs[d], JSON.stringify(msg)), signal: AbortSignal.timeout(8000) });
      await r.body?.cancel(); if (r.status === 404 || r.status === 410) delete subs[d];
    } catch {}
    return got;
  }
  async push(req, s, id, b) {
    const v = await this.vapid(), subs = (await this.store.get("subs")) || {};
    if (!b) return say({ key: v.pub, on: !!subs[id] });
    let sent;
    if (b.off) delete subs[id];
    else if (b.app) {
      if (!/^[0-9a-f]{64,200}$/.test(b.app)) throw 0;
      if (!appKeys(this.env)) return say({ code: "noapp" }, 503);
      const first = !subs[id]?.app;
      subs[id] = { app: b.app };
      if (first || b.test) [sent] = await this.send([id], subs, { title: "Airsock alerts are on", body: "You'll hear when your flight's time or gate changes, and about anything else that matters." });
    } else {
      // Only the browsers' own notification services
      const e = new URL(b.sub?.endpoint);
      if (e.protocol !== "https:" || !/(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(e.hostname) || !/^[\w-]{80,100}$/.test(b.sub.keys?.p256dh) || !/^[\w-]{20,30}$/.test(b.sub.keys?.auth)) throw 0;
      const first = !subs[id];
      subs[id] = { endpoint: e.href, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } };
      if (first || b.test) await this.send([id], subs, { title: "Airsock alerts are on", body: "You'll hear about delays, gates, take-off, landing and your bags." });
    }
    await this.store.put("subs", subs); await this.wake(Date.now() + 2000);
    return say({ key: v.pub, on: !!subs[id], sent });
  }

  // ---- shared links: anyone with the link sees one flight, until 3 hours after it lands
  async share(id, who, b) {
    const all = await this.flights(), shares = (await this.store.get("shares")) || {}, k = keyFor(who, String(b?.k)), had = Object.keys(shares).find(t => shares[t].k === k);
    if (b.off) { if (had) delete shares[had]; if (all[k] && !all[k].by.length) delete all[k]; await this.store.put("shares", shares); await this.store.put("w", all); return say({ off: true }); }
    if (!all[k]?.by.includes(id)) return say({ code: "gone" }, 404);
    const t = had || [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, "0")).join("");
    shares[t] ||= { k, at: Date.now() };
    await this.store.put("shares", shares); await this.wake(Date.now() + 1000);
    return say({ t });
  }
  // Someone with a live link asks for alerts about it. It costs no units: the flight is being watched already
  async follow(s, id, b) {
    const shares = (await this.store.get("shares")) || {}, x = /^[0-9a-f]{32}$/.test(b?.t) && Object.hasOwn(shares, b.t) ? shares[b.t] : null;
    if (!x) return say({ code: "gone" }, 404);
    x.f = (x.f || []).filter(d => d !== id && s.devices[d]);
    if (!b.off) { if (x.f.length >= 12) return say({ code: "full" }, 429); x.f.push(id); }
    await this.store.put("shares", shares);
    return say({ on: !b.off });
  }
  async view(t) {
    const x = ((await this.store.get("shares")) || {})[t], w = x && (await this.flights())[x.k], now = Date.now();
    if (!w || w.s.on && now > w.s.on + 3 * H || now > w.sa + 18 * H) return say({ code: "gone" }, 404);
    if (w.s.reg && w.s.off && !w.s.on && now - (w.s.looked || 0) > 2 * M && now - (this.viewed || 0) > 20_000) { this.viewed = now; await this.wake(now); }
    return say(this.about(w, now));
  }
  // The latest on this device's flights, for the widget. It reads what is known already, so it costs no units
  async now(id) {
    const now = Date.now(), l = Object.values(await this.flights()).filter(w => w.by.includes(id) && now < w.sa + 18 * H).sort((a, b) => a.sd - b.sd).slice(0, 6);
    return say({ now, flights: l.map(w => ({ k: w.k, ...this.about(w, now), real: !!times(w, now).real, ag: w.s.ag, reg: w.s.reg, leave: leaveBy(w) })) });
  }
  about(w, now) {
    const v = times(w, now), s = w.s, p = s.pos && now - s.pos.at < 30 * M && v.phase !== "before" && v.phase !== "waiting" ? { lat: s.pos.lat, lon: s.pos.lon, track: s.pos.track, at: s.pos.at } : null;
    const place = (c, q) => ({ code: c, city: q.city, tz: q.tz, lat: q.lat, lon: q.lon });
    return { num: w.num, air: s.air, from: place(w.from, w.a), to: place(w.to, w.b), sd: w.sd, sa: w.sa, d: v.d, e: v.e, phase: v.phase, guess: v.guess, off: s.off, on: s.on, dt: s.dt, dg: s.dg, at: s.at, belt: s.belt, note: !v.real && s.usn && now - s.usn.at < 30 * M ? s.usn.l[0]?.t : undefined, airports: [s.fd, s.fa].filter(x => x?.url).map(x => ({ n: x.by, url: x.url })).filter((x, i, l) => l.findIndex(y => y.n === x.n) === i), pos: p, seen: Math.max(s.checked || 0, s.pos?.at || 0), now };
  }

  // ---- backup: encrypted on the device, so this only ever holds unreadable text
  async vault(s, who, req, u, b) {
    const at = vaultFor(who), v = await this.store.get(at);
    if (b) {
      if (!/^[\w+/=]+$/.test(b.data) || !/^[0-9a-f]{64}$/.test(b.proof)) throw 0;
      if (!b.fresh && (v?.v || 0) !== b.base) return say({ code: "stale", v: v?.v || 0 }, 409);
      const n = { v: (v?.v || 0) + 1, data: b.data, proof: await hash(b.proof), at: Date.now() };
      await this.store.put(at, n); s.vaults[who] = { proof: n.proof, at: n.at }; await this.store.put("s", s);
      return say({ v: n.v });
    }
    if (!v) return say({ v: 0 });
    return say(+u.searchParams.get("v") === v.v ? { v: v.v, same: true } : { v: v.v, data: v.data, at: v.at });
  }
  // A recovery code opens one person's backup, and connects this device as theirs. It can't be guessed: it has 125 random bits
  async recover(req, s, id) {
    const b = req.method === "POST" ? await req.json().catch(() => ({})) : {}, now = Date.now(), t = this.tries && now - this.tries.at < H ? this.tries : (this.tries = { at: now, n: 0 });
    if (++t.n > 100) return say({ code: "busy" }, 429);
    const proof = /^[0-9a-f]{64}$/.test(b.proof) ? await hash(b.proof) : null, who = proof && Object.keys(s.vaults).find(o => s.vaults[o].proof === proof);
    if (!who) return say({ code: "code" }, 403);
    if (s.devices[id]?.who !== who) {
      const mine = Object.keys(s.devices).filter(d => s.devices[d].who === who).sort((x, y) => s.devices[x].seen - s.devices[y].seen);
      if (mine.length >= MAX) delete s.devices[mine[0]];
      s.devices[id] = { at: now, seen: now, who };
      const all = await this.flights(); for (const k in all) all[k].by = all[k].by.filter(d => d !== id); // its flights are sent again under the right person
      await this.store.put("w", all); await this.store.put("s", s);
    }
    return say({ ok: true });
  }
}
