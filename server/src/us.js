// Delays, ground stops and closures at US airports, from the FAA's public status feed. Free, no key, public domain.
// It speaks for an airport as a whole, never for one flight, so the words say "flights there", not "your flight".
import { M, H, clock, dur } from "./flight.js";
const URL_ = "https://nasstatus.faa.gov/api/airport-status-information", AGENT = { "user-agent": "Airsock (+https://acc0untnam3.github.io/windsock-play/)" };
const US = /^(America\/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Nome|Adak|Yakutat|Metlakatla|Menominee|Kentucky\/.+|Indiana\/.+|North_Dakota\/.+|Indianapolis|Louisville|Puerto_Rico|St_Thomas)|Pacific\/Honolulu|US\/.+)$/;
const CANADA = /^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Montreal|Regina|St_Johns|Moncton|Iqaluit|Whitehorse|Yellowknife|Glace_Bay|Thunder_Bay)$/;
export const inUS = tz => US.test(tz || "");
const tag = (x, k) => new RegExp(`<${k}>([^<]*)</${k}>`).exec(x)?.[1].replace(/&amp;/g, "&").trim() || "";
const all = (x, k) => [...x.matchAll(new RegExp(`<${k}(?:\\s[^>]*)?>([\\s\\S]*?)</${k}>`, "g"))].map(m => m[1]);
const mins = t => { const h = /(\d+)\s*hour/.exec(t), m = /(\d+)\s*min/.exec(t); return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0); };
const ZONE = { UTC: 0, Z: 0, GMT: 0, AST: -4, EDT: -4, EST: -5, CDT: -5, CST: -6, MDT: -6, MST: -7, PDT: -7, PST: -8, AKDT: -8, AKST: -9, HST: -10 };
// "7:45 pm CDT" is the next time it is that o'clock there
function until(t, now) {
  const m = /(\d{1,2}):(\d\d)\s*(am|pm)\s*([A-Z]{1,4})/i.exec(t), z = m && ZONE[m[4].toUpperCase()]; if (z == null) return 0;
  const d = new Date(now); let at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), +m[1] % 12 + (/pm/i.test(m[3]) ? 12 : 0) - z, +m[2]);
  while (at < now - 3 * H) at += 24 * H; while (at > now + 21 * H) at -= 24 * H; return at;
}
const note = t => { const m = /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(t); return m ? Date.UTC(2000 + +m[1], m[2] - 1, +m[3], +m[4], +m[5]) : 0; };
const WHY = [[/volume/i, "heavy traffic"], [/thunder|tstm/i, "thunderstorms"], [/snow|ice|icing/i, "snow and ice"], [/wind/i, "wind"], [/fog|visib|ceiling|minimums/i, "low cloud or poor visibility"], [/wx|weather/i, "weather"], [/runway|rwy/i, "runway work"], [/staff/i, "staffing"], [/equip|outage/i, "an equipment problem"], [/security/i, "security"]];
const why = t => { const w = WHY.find(([r]) => r.test(t))?.[1]; return w ? ` because of ${w}` : ""; };

export function parse(x, now) {
  const o = [], code = b => tag(b, "ARPT").toUpperCase(), put = (b, r) => { if (/^[A-Z]{3}$/.test(code(b))) o.push({ code: code(b), why: why(tag(b, "Reason")), ...r }); };
  for (const l of all(x, "Ground_Stop_List")) for (const b of all(l, "Program")) put(b, { kind: "stop", end: until(tag(b, "End_Time"), now) });
  for (const l of all(x, "Ground_Delay_List")) for (const b of all(l, "Ground_Delay")) put(b, { kind: "hold", avg: mins(tag(b, "Avg")) });
  for (const l of all(x, "Arrival_Departure_Delay_List")) for (const b of all(l, "Delay")) for (const m of b.matchAll(/<Arrival_Departure\s+Type="(\w+)"\s*>([\s\S]*?)<\/Arrival_Departure>/g)) put(b, { kind: /^dep/i.test(m[1]) ? "dep" : "arr", min: mins(tag(m[2], "Min")), max: mins(tag(m[2], "Max")) });
  // Most "closures" only shut out private or military planes, or certain hours. Those say who: "CLSD TO NON SKED…"
  for (const l of all(x, "Airport_Closure_List")) for (const b of all(l, "Airport")) {
    const r = tag(b, "Reason"), t = /(\d{10})-(\d{10})/.exec(r);
    if (/\bAD AP CLSD\b(?!\s+(TO|EXC|BTN)\b)/.test(r) && !/\b(EXC|DLY|NON SKED|PPR|MON|TUE|WED|THU|FRI|SAT|SUN)\b/.test(r) && t) put(b, { kind: "shut", from: note(t[1]), end: note(t[2]), why: "" });
  }
  return o;
}
let held = null;
export async function usNow() {
  const now = Date.now(); if (held && now - held.asked < 4 * M) return held.job.then(() => held);
  const n = { asked: now, at: held?.at || 0, l: held?.l || [] };
  n.job = (async () => { try { const r = await fetch(URL_, { headers: AGENT, signal: AbortSignal.timeout(8000) }); if (!r.ok) { await r.body?.cancel(); n.why = r.status; return; } const t = await r.text(); if (!t.includes("<AIRPORT_STATUS_INFORMATION")) { n.why = "unexpected answer"; return; } n.l = parse(t, Date.now()); n.at = Date.now(); delete n.why; } catch (e) { n.why = e?.name === "TimeoutError" ? "timed out" : "no answer"; } })();
  held = n; await n.job; return n;
}
// What matters to one flight, worst first. `loud` is worth an alert; the rest only shows in the app. f: from, to, d, e, atz, btz
export function notices(l, f) {
  const o = [], near = US.test(f.atz) || CANADA.test(f.atz), now = Date.now(), T = t => clock(t, f.btz);
  for (const x of l) {
    if (x.code === f.to && US.test(f.btz)) {
      // Flights from other continents are usually let through a ground stop or delay programme
      if (x.kind === "stop") o.push({ key: `stop ${x.code}`, rank: 3, loud: near && (!x.end || f.d < x.end + H), t: `Ground stop at ${x.code}${x.end ? ` until ${T(x.end)} there` : ""}: flights to ${x.code} are being held before take-off${x.why}.` });
      if (x.kind === "hold" && x.avg >= 15) o.push({ key: `hold ${x.code}`, rank: 2, loud: near && x.avg >= 45, t: `Flights to ${x.code} are being held back, by ${dur(x.avg * M)} on average${x.why}.` });
      if (x.kind === "arr" && x.max >= 15) o.push({ key: `arr ${x.code}`, rank: 1, loud: false, t: `Arrivals at ${x.code} are running up to ${dur(x.max * M)} late${x.why}.` });
      if (x.kind === "shut" && f.e > x.from && f.e < x.end) o.push({ key: `shut ${x.code}`, rank: 4, loud: true, t: `${x.code} is listed as closed until ${T(x.end)} there. Check with your airline.` });
    }
    if (x.code === f.from && US.test(f.atz)) {
      if (x.kind === "dep" && x.max >= 15) o.push({ key: `dep ${x.code}`, rank: 2, loud: x.max >= 45 && f.d - now < 3 * H, t: `Departures from ${x.code} are running up to ${dur(x.max * M)} late${x.why}.` });
      if (x.kind === "shut" && f.d > x.from && f.d < x.end) o.push({ key: `shut ${x.code}`, rank: 4, loud: true, t: `${x.code} is listed as closed until ${clock(x.end, f.atz)} there. Check with your airline.` });
    }
  }
  return o.sort((a, b) => b.rank - a.rank);
}
