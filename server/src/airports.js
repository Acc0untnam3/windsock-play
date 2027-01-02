// Flight times, gates and belts straight from the airports that publish them officially. Free, so they come before paid checks.
// Norway and Tel Aviv are open to everyone. Sweden and Finland need a free key of the owner's own, and stay off without one.
import { M, H } from "./flight.js";
import { inUS, notices, usNow } from "./us.js";
const AGENT = { "user-agent": "Airsock (+https://acc0untnam3.github.io/windsock-play/)" }, BIG = 3_000_000;
const set = s => new Set(s.split(" ")), at = t => Date.parse(t || "") || 0, day = t => new Date(t).toISOString().slice(0, 10);
// SK0267 and SK267 are the same flight
export const plain = n => String(n || "").toUpperCase().replace(/\s/g, "").replace(/^([A-Z0-9]{2})0*(\d+[A-Z]?)$/, "$1$2");
const tag = (x, k) => new RegExp(`<${k}>([^<]*)</${k}>`).exec(x)?.[1].trim() || "";
// A clock time in some place, as a moment
const local = (t, tz) => { const u = at(t && t.slice(0, 19) + "Z"); if (!u) return 0; const off = x => at(new Intl.DateTimeFormat("sv-SE", { timeZone: tz, dateStyle: "short", timeStyle: "medium" }).format(x).replace(" ", "T") + "Z") - x; return u - off(u - off(u)); };
const text = v => v == null || v === "" ? undefined : String(v).trim().slice(0, 12) || undefined;
const blocks = (t, id) => { const o = []; for (const m of t.matchAll(/<flight(?:\s[^>]*)?>([\s\S]*?)<\/flight>/g)) o.push({ x: m[1], id: plain(tag(m[1], id)) }); return o; };

const FEEDS = [
  { name: "Avinor", url: "https://www.avinor.no", hold: 3 * M, free: true, // asks for no more than one request every 3 minutes, and for the answer to be shared
    codes: set("OSL BGO TRD SVG TOS BOO AES ALF ANX BDU BJF BNN BVG EVE FDE FRO HAA HFT HOV HVG KKN KRS KSU LKL LKN LYR MEH MJF MOL MQN OSY RET RRS RVK SDN SKN SOG SSJ SVJ VAW VDS VRY"),
    ask: c => [`https://asrv.avinor.no/XmlFeed/v1.0?airport=${c}&TimeFrom=4&TimeTo=12&codeshare=Y`, {}], slot: () => "",
    rows: (t, way) => blocks(t, "flight_id").filter(b => tag(b.x, "arr_dep") === way).map(({ x, id }) => {
      const s = /<status\s+code="(\w)"(?:\s+time="([^"]+)")?/.exec(x) || [], who = tag(x, "codeshareAirlineDesignators").split(";"), no = tag(x, "codeshareFlightNumbers").split(";");
      return { ids: [id, ...who.map((w, i) => w && plain(w.trim() + (no[i] || "")))], st: at(tag(x, "schedule_time")), ends: [tag(x, "airport"), ...tag(x, "via_airport").split(/[,;\s]+/)], off: s[1] === "C",
        rt: s[1] === "E" ? at(s[2]) : 0, act: s[1] === (way === "D" ? "D" : "A") ? at(s[2]) : 0, gate: text(tag(x, "gate")), belt: text(tag(x, "belt") || tag(x, "belt_number")) };
    }) },
  // Times, terminals and cancellations, but no gates or belts, so paid checks still look for those (`part`)
  { name: "Israel Airports Authority", url: "https://data.gov.il/dataset/flydata", hold: 8 * M, free: true, part: true, // the source changes every 15 minutes
    codes: set("TLV"),
    ask: (c, k, way, t, num) => { const m = /^([A-Z0-9]{2})(\d+)$/.exec(plain(num)) || [], n = m[2] || "0"; return [`https://data.gov.il/api/3/action/datastore_search?resource_id=e83f763b-b7d7-479e-b172-ae981ddc6de5&limit=40&filters=${encodeURIComponent(JSON.stringify({ CHOPER: m[1] || "", CHFLTN: [...new Set([n, n.padStart(3, "0"), n.padStart(4, "0")])] }))}`, { accept: "application/json" }]; }, slot: (way, t, num) => plain(num),
    rows: (t, way) => (JSON.parse(t)?.result?.records || []).filter(f => f.CHAORD === way).map(f => {
      const st = local(f.CHSTOL, "Asia/Jerusalem"), pt = local(f.CHPTOL, "Asia/Jerusalem"), s = String(f.CHRMINE || "").toUpperCase();
      return { ids: [plain(f.CHOPER + f.CHFLTN)], st, ends: [f.CHLOC1], off: /^CANCEL/.test(s), rt: pt && Math.abs(pt - st) >= M ? pt : 0, act: s === (way === "D" ? "DEPARTED" : "LANDED") ? pt : 0, term: text(f.CHTERM) };
    }) },
  { name: "Swedavia", url: "https://www.swedavia.com", hold: 10 * M, key: "SWEDAVIA_KEY", most: 9500, // the free plan is 10,000 requests a month
    codes: set("ARN BMA GOT MMX LLA UME OSD VBY RNB KRN"),
    ask: (c, k, way, t) => [`https://api.swedavia.se/flightinfo/v2/${c}/${way === "D" ? "departures" : "arrivals"}/${day(t)}`, { "ocp-apim-subscription-key": k, accept: "application/json" }], slot: (way, t) => way + day(t),
    rows: (t, way) => (JSON.parse(t)?.flights || []).map(f => {
      const l = f.locationAndStatus || {}, k = f[way === "D" ? "departureTime" : "arrivalTime"] || {};
      return { ids: [f.flightId, ...Array.isArray(f.codeShareData) ? f.codeShareData : []].map(plain), st: at(k.scheduledUtc), ends: [], off: l.flightLegStatus === "CAN", rt: at(k.estimatedUtc), act: at(k.actualUtc), gate: text(l.gate), term: text(l.terminal), belt: text(f.baggage?.baggageClaimUnit) };
    }) },
  { name: "Finavia", url: "https://www.finavia.fi", hold: 5 * M, key: "FINAVIA_KEY",
    codes: set("HEL OUL RVN TMP TKU VAA KUO JOE JYV KTT IVL KAJ KOK KEM KAO MHQ POR ENF SVL"),
    ask: (c, k, way) => [`https://apigw.finavia.fi/flights/public/v0/flights/${way === "D" ? "dep" : "arr"}/${c}`, { app_key: k }], slot: way => way,
    rows: (t, way) => blocks(t, "fltnr").map(({ x, id }) => ({ ids: [id, plain(tag(x, "mfltnr")), ...[1, 2, 3, 4, 5, 6].map(i => plain(tag(x, "cflight_" + i)))], st: at(tag(x, "sdt")), ends: [1, 2, 3, 4].map(i => tag(x, "route_" + i)),
      off: /^cancel/i.test(tag(x, "prt")), rt: at(tag(x, "pest_d") || tag(x, "est_d")), act: at(way === "D" ? tag(x, "ablk_d") || tag(x, "act_d") : tag(x, "act_d")), gate: text(tag(x, "gate")), belt: text(tag(x, "bltarea")), reg: text(tag(x, "acreg")) })) },
];
const feedOf = (c, env) => FEEDS.find(f => f.codes.has(c) && (f.free || env?.[f.key]?.trim()));
export const covers = (c, env) => !!feedOf(c, env);

// Answers are shared by everyone. One that fails isn't asked again straight away, and a recent older one stands in for it
const held = new Map(), counts = {};
async function board(f, c, way, t, env, num) {
  const now = Date.now(), k = [f.name, c, f.slot(way, t, num)].join("|"), had = held.get(k);
  if (had && now - had.asked < f.hold) return had.job.then(() => had);
  const mon = f.name + day(now).slice(0, 7); if (f.most && (counts[mon] || 0) >= f.most) return had || null;
  counts[mon] = (counts[mon] || 0) + 1;
  for (const [x, v] of held) if (now - v.asked > 30 * M) held.delete(x);
  const [url, headers] = f.ask(c, env?.[f.key]?.trim(), way, t, num), n = { asked: now, at: had?.at || 0, t: had?.t || "", way: {} };
  n.job = (async () => {
    try { const r = await fetch(url, { headers: { ...AGENT, ...headers }, signal: AbortSignal.timeout(8000) }); if (!r.ok) { await r.body?.cancel(); n.why = r.status; return; } const b = await r.text(); if (b.length < BIG) { n.t = b; n.at = Date.now(); } } catch (e) { n.why = e?.name === "TimeoutError" ? "timed out" : "no answer"; }
  })();
  held.set(k, n); await n.job; return n;
}
// What the airport says about one end of a flight: way "D" where it leaves, "A" where it lands. Null when it says nothing
export async function airport(c, way, num, sched, other, env) {
  const f = feedOf(c, env); if (!f) return null;
  const b = await board(f, c, way, sched, env, num); if (!b?.t || Date.now() - b.at > 20 * M) return null;
  let rows; try { rows = b.way[way] ||= f.rows(b.t, way); } catch { return null; }
  const id = plain(num), r = rows.filter(r => r.st && r.ids.includes(id) && Math.abs(r.st - sched) < 3 * H && (!r.ends.filter(Boolean).length || r.ends.includes(other))).sort((x, y) => Math.abs(x.st - sched) - Math.abs(y.st - sched))[0];
  return r ? { ...r, ids: undefined, ends: undefined, at: b.at, part: f.part, by: f.name, url: f.url } : null;
}
// For the server's own status page
export async function feedStatus(env) {
  const o = []; for (const [n, c] of [["Norway", "OSL"], ["Tel Aviv", "TLV"], ["Sweden", "ARN"], ["Finland", "HEL"]]) { const f = feedOf(c, env); if (!f) { o.push(`${n}: no key yet`); continue; } const b = await board(f, c, "D", Date.now(), env, "LY315"); let k = 0; try { k = b?.t ? f.rows(b.t, "D").length : 0; } catch {} o.push(`${n}: ${k ? "working" : b?.why || "no flights listed"}`); }
  return o.join(", ");
}

// ---- the same news, written into an answer from the data service, so the app shows it without asking for anything else
const stamp = (t, like) => { const z = /([+-])(\d\d):(\d\d)$/.exec(like?.local || ""), iso = x => new Date(x).toISOString().slice(0, 16).replace("T", " "), off = z ? (z[1] === "-" ? -1 : 1) * (+z[2] * 60 + +z[3]) * M : 0; return { utc: iso(t) + "Z", ...z ? { local: iso(t + off) + z[0] } : {} }; };
export async function overlay(list, num, env) {
  const now = Date.now(), u = t => Date.parse((t?.utc || "").replace(" ", "T")) || 0; let fresh = 0;
  for (const l of Array.isArray(list) ? list : []) {
    const d = l?.departure, a = l?.arrival, f = d?.airport?.iata, t = a?.airport?.iata, sd = u(d?.scheduledTime), sa = u(a?.scheduledTime); if (!f || !t || !sd || !sa) continue;
    const near = x => x > now - 4 * H && x < now + 12 * H, D = near(sd) && covers(f, env) ? await airport(f, "D", num, sd, t, env) : null, A = near(sa) && covers(t, env) ? await airport(t, "A", num, sa, f, env) : null, by = new Map();
    if (D) {
      by.set(D.by, D.url); if (D.gate) d.gate = D.gate; if (D.term) d.terminal = D.term; if (D.off) l.status = "Canceled";
      if (D.act || D.rt) { d.revisedTime = stamp(D.act || D.rt, d.scheduledTime); if (D.act && /^(expected|unknown|check-?in|boarding|gateclosed|delayed)?$/i.test(l.status || "")) l.status = "Departed"; }
      if (D.reg && !l.aircraft?.reg) (l.aircraft ||= {}).reg = D.reg;
      if (!D.part && (!d.runwayTime || A?.act)) fresh = Math.max(fresh, D.at);
    }
    if (A) {
      by.set(A.by, A.url); if (A.gate) a.gate = A.gate; if (A.term) a.terminal = A.term; if (A.belt) a.baggageBelt = A.belt; if (A.off) l.status = "Canceled";
      const left = D?.act || u(d.runwayTime) || u(d.revisedTime) || sd;
      if (A.act && A.act > left + (sa - sd) * .5) { if (!a.runwayTime) a.runwayTime = stamp(A.act, a.scheduledTime); l.status = "Arrived"; }
      else if (A.rt && A.rt - left > (sa - sd) * .8) a.revisedTime = stamp(A.rt, a.scheduledTime);
      if (!A.part && (d.runwayTime || A.act || D?.act)) fresh = Math.max(fresh, A.at);
    }
    if (!d.runwayTime && sd > now - 6 * H && sd < now + 6 * H) { const q = { from: f, to: t, d: Math.max(now, u(d.revisedTime) || sd), e: u(a.revisedTime) || sa, atz: d.airport.timeZone || "", btz: a.airport.timeZone || "" }; if (inUS(q.atz) || inUS(q.btz)) { const n = await usNow(), x = now - n.at < 20 * M && notices(n.l, q)[0]; if (x) l.notice = { t: x.t, at: n.at }; } }
    if (by.size) { l.airports = [...by].map(([n, url]) => ({ n, url })); d.quality = [...new Set([...(d.quality || []), "Live"])]; }
  }
  return fresh; // when the airport that matters now last answered, or 0
}
