// What is happening to one flight: reading the data service's answer, reading positions, deciding what is
// worth telling the owner, and deciding when a paid check is worth it. No storage or network in here.
export const M = 6e4, H = 36e5;
const TAXI = 10 * M, TAXI_IN = 5 * M, rad = Math.PI / 180;
export const km = (a, b) => { const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); };
const course = (a, b) => Math.atan2(Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad), Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad)) / rad;
const ms = t => Date.parse((t?.utc || "").replace(" ", "T")) || 0, txt = v => v == null || v === "" ? undefined : String(v).slice(0, 40);
export const clock = (t, tz) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);
export const dur = t => { const m = Math.max(0, Math.round(t / M)), h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`; };

// Time left to touchdown, from how far it still has to go. Fitted to 5,100 real flights from adsb.lol's open archive: typically
// within 2 minutes in the last 40 km, 3 up to an hour out, and 7 at 1,200 to 2,500 km
const MORE = [[0, 0], [20, 1.5], [40, 5], [80, 8], [150, 10.5], [300, 11.5], [600, 13.5]]; // minutes beyond a straight line, for slowing down and lining up
export function toGo(left, all, knots) {
  const v = Math.max(knots * 1.852, left <= 150 ? 250 : all > 1200 ? 750 : 480), near = Math.min(left, 800), i = MORE.findIndex(([d]) => left <= d), [x, a] = MORE[i - 1] || MORE[0], [y, b] = MORE[i] || MORE[6];
  return (near / v + (left - near) / (.25 * v + 615)) * H + (i < 0 ? 13.5 : a + (b - a) * (y > x ? (left - x) / (y - x) : 0)) * M; // far ahead, today's wind counts for less
}

const same = (x, w) => String(x?.number || "").replace(/\s/g, "").toUpperCase() === w.num;
const legOf = (json, w) => { const l = (Array.isArray(json) ? json : json ? [json] : []).filter(l => l?.departure?.airport?.iata === w.from && l?.arrival?.airport?.iata === w.to); return l.find(x => same(x, w)) || l.sort((a, b) => Math.abs(ms(a.departure.scheduledTime) - w.sd) - Math.abs(ms(b.departure.scheduledTime) - w.sd))[0]; };
export const has = (json, w) => !!legOf(json, w);
// Exactly this flight on this day, not just the same route
export const legIs = (l, w) => l?.departure?.airport?.iata === w.from && l?.arrival?.airport?.iata === w.to && Math.abs(ms(l.departure.scheduledTime) - w.sd) < 3 * H;

// The flight that brings your plane, from a list of everything that plane does that day
export function inbound(w, json, now) {
  const s = w.s; delete s.inb;
  const x = (Array.isArray(json) ? json : []).filter(l => l?.arrival?.airport?.iata === w.from && !same(l, w) && !/^cancel+ed$/i.test(l.status || "")).map(l => ({ l, sa: ms(l.arrival.scheduledTime) })).filter(x => x.sa && x.sa < w.sd && w.sd - x.sa < 6 * H).sort((a, b) => b.sa - a.sa)[0];
  if (x) {
    const d = x.l.departure, a = x.l.arrival, sd = ms(d.scheduledTime), off = ms(d.runwayTime), dep = off ? off - TAXI : ms(d.revisedTime) || sd, on = ms(a.runwayTime), ra = ms(a.revisedTime), pa = ms(a.predictedTime);
    // An arrival time left behind by a late departure is moved along with it
    const said = ra || (pa && pa + TAXI_IN) || x.sa, late = sd ? Math.max(0, dep - sd) : 0;
    if (on && on <= now + 2 * M && !s.in) s.in = on;
    s.inb = { a: on ? on + TAXI_IN : Math.abs(said - x.sa) < 5 * M ? x.sa + late : said, sa: x.sa, d: dep, at: now, city: txt(d.airport?.municipalityName || d.airport?.shortName || d.airport?.name) };
  }
  if (s.here || s.out || s.off || s.on) return;
  const r = home(w);
  if (r && r > (s.dep || w.sd) + 5 * M) { s.ready = r; s.readyN = 2; s.readyAt = now; } else if (r) { delete s.ready; delete s.readyN; }
}
// When nobody says which plane it is: flights out and back usually have neighbouring numbers. The neighbour counts only if it
// flies the same route the other way and lands in time to turn round
export const neighbours = num => { const m = /^([A-Z][A-Z0-9]|[0-9][A-Z]|[A-Z]{3})(\d{1,4})$/.exec(num); return m ? [-1, 1].map(d => +m[2] + d).filter(n => n > 0).map(n => m[1] + n) : []; };
export function pairs(w, num, json) {
  const l = (Array.isArray(json) ? json : []).find(l => String(l?.number || "").replace(/\s/g, "").toUpperCase() === num && l.departure?.airport?.iata === w.to && l.arrival?.airport?.iata === w.from && !/^cancel+ed$/i.test(l.status || "")), gap = l ? w.sd - ms(l.arrival.scheduledTime) : 0;
  return gap >= 25 * M && gap <= 3 * H ? { num, sd: ms(l.departure.scheduledTime), reg: txt(l.aircraft?.reg)?.toUpperCase() } : null;
}
// How long it needs on the ground: no longer than the airline itself allowed for
const turnFor = w => { const full = (w.big ? 75 : 45) * M; return w.s.inb ? Math.min(full, Math.max((w.big ? 50 : 25) * M, w.sd - w.s.inb.sa)) : full; };
const home = w => w.s.inb ? w.s.inb.a + turnFor(w) : 0;

// The data service's answer, trusting recorded runway times and ignoring an arrival left behind by a late departure
export function read(w, json, now) {
  const s = w.s, x = legOf(json, w);
  s.checked = now;
  if (!x) { s.miss = true; return; }
  delete s.miss;
  const d = x.departure, a = x.arrival, off = ms(d.runwayTime), on = ms(a.runwayTime), sd = ms(d.scheduledTime), sa = ms(a.scheduledTime), rd = ms(d.revisedTime), ra = ms(a.revisedTime);
  const still = !(ra && sa && ra - sa >= 5 * M), went = off ? off - TAXI : 0;
  const frozen = went ? still && ra && ra - went < (sa - sd) * .85 : rd && rd - sd >= 5 * M && still;
  s.status = txt(x.status); s.cancelled = /^cancel+ed$/i.test(x.status || "");
  if (off) s.off = off; if (on) s.on = on;
  if (rd) s.dep = rd; else delete s.dep;
  const pa = ms(a.predictedTime); if (!frozen && (ra || pa)) s.arr = ra || pa + TAXI_IN; else delete s.arr;
  for (const [k, v] of [["dt", d.terminal], ["dg", d.gate], ["at", a.terminal], ["ag", a.gate], ["belt", a.baggageBelt], ["air", x.airline?.name]]) if (txt(v)) s[k] = txt(v);
  const reg = txt(x.aircraft?.reg)?.toUpperCase();
  if (reg) delete s.maybe;
  if (reg && reg !== s.reg) { s.reg = reg; for (const k of ["ready", "readyN", "readyAt", "here", "parked", "pos", "inb", "in", "away", "low"]) delete s[k]; }
}

// What the airport itself says, at either end. It beats an older answer from the data service
export function heed(w, now) {
  const s = w.s, d = s.fd, a = s.fa, ok = r => r && now - r.at < 30 * M;
  if (ok(d)) {
    if (d.gate) s.dg = d.gate; if (d.term) s.dt = d.term;
    if (d.off) { s.cancelled = true; s.apx = 1; } else if (s.apx) { s.cancelled = false; delete s.apx; }
    if (d.rt) { s.dep = d.rt; s.apt = 1; } else if (s.apt && !d.act) { delete s.dep; delete s.apt; }
    if (d.act && d.act > w.sd - 45 * M && d.act <= now + 2 * M && !s.out && !s.off) s.out = d.act;
    if (d.reg && !s.reg) s.reg = d.reg.toUpperCase();
  }
  if (ok(a)) {
    if (a.gate) s.ag = a.gate; if (a.term) s.at = a.term; if (a.belt) s.belt = a.belt;
    const left = s.out || (s.off ? s.off - TAXI : 0) || s.dep || w.sd;
    if (a.act && !s.on && a.act <= now + 2 * M && a.act > left + (w.sa - w.sd) * .5) s.on = a.act;
    else if (a.rt && a.rt - left > (w.sa - w.sd) * .8) s.arr = a.rt; // not one left behind by a late departure
  }
}

// A position, turned into: parked at your gate, left it, took off, landed, or still on its way to you
export function see(w, p, now) {
  const s = w.s, da = km(p, w.a), db = km(p, w.b), all = km(w.a, w.b), fast = !p.ground && p.speed > 80;
  s.pos = p;
  if (s.on || s.cancelled || p.at < w.sd - 6 * H) return;
  const turn = Math.abs((p.track - course(p, w.b) + 540) % 360 - 180), parked = s.parked && p.at - s.parked < 6 * H;
  const going = fast && !!p.track && p.at >= w.sd - 5 * M && da > 40 && db < all - 30 && turn < 60, mine = s.out || s.off || parked || going;
  if (!mine) {
    if (p.ground && da < 8) {
      if (s.away && !s.in) s.in = p.at;
      // It has reached you: now it only needs unloading and loading
      if (s.ready) { s.here ||= p.at; s.ready = s.here + turnFor(w); if (s.ready <= (s.dep || w.sd) + 5 * M) { delete s.ready; delete s.readyN; } }
      if (p.speed != null && p.speed < 4 && p.at > w.sd - 90 * M) s.parked = p.at;
      return;
    }
    s.away = p.at; if (!p.ground && da < 15 && p.alt < 4000) s.low = p.at; else delete s.low;
    // Still elsewhere: the earliest it could be back, unloaded and loaded again
    // Until it sets off, the timetable of the flight bringing it knows better
    const coming = s.inb && !(fast && p.at > s.inb.d - 5 * M), ready = coming ? home(w) : p.at + da / (fast ? Math.max(p.speed * 1.852, p.alt < 25000 && da > 400 ? 780 : 500) : 780) * H + (fast ? 12 : 35) * M + turnFor(w);
    if (ready > (s.dep || w.sd) + 5 * M) { if (!s.readyAt || p.at - s.readyAt >= 5 * M) { s.readyN = (s.readyN || 0) + 1; s.readyAt = p.at; } s.ready = ready; } else { delete s.ready; delete s.readyN; }
    return;
  }
  if (p.ground && da < 8 && !s.out && !s.off) { if (p.speed >= 4) s.out = p.at; else if (p.speed != null) s.parked = p.at; }
  else if (fast && da + db < all * 1.25 + 60 && (da > 12 || p.alt > 1500)) {
    if (!s.off) s.off = Math.max(w.sd - 15 * M, s.out ? s.out + 6 * M : 0, Math.round(p.at - Math.min(da / (p.speed * 1.852 * .8), 16) * H));
    s.eta = Math.round(p.at + toGo(db, all, p.speed) + TAXI_IN); s.etaAt = p.at;
  } else if (p.ground && db < 8 && s.off) s.on = p.at;
}

// Best current times, gate to gate
export function times(w, now) {
  const s = w.s, told = s.dep || w.sd, real = s.out || (s.off ? s.off - TAXI : 0), guess = !real && s.ready && s.readyN > 1 && s.ready > told + 5 * M;
  let d = real || (guess ? s.ready : told);
  const wait = !real && !s.cancelled && now > d && now < d + 6 * H; if (wait) d = now;
  const e = s.on ? s.on + TAXI_IN : s.off && s.eta && (now - (s.etaAt || 0) < 90 * M || now < s.eta + 20 * M) ? s.eta : real ? Math.max(s.arr || 0, d + (w.sa - w.sd) * (s.arr ? .85 : .97)) : (s.arr && !guess && !wait ? s.arr : w.sa + Math.max(0, d - w.sd));
  return { d, e, guess, wait, real: !!real, phase: s.cancelled ? "cancelled" : s.on ? "landed" : s.off ? "air" : s.out ? "taxi" : wait ? "waiting" : "before" };
}

// Leave home by. Only the airline's own time moves it, and never later than an hour before the original departure,
// because bag drop and check-in can still close at the original time.
export function leaveBy(w) {
  if (!w.leave || w.s.cancelled) return null;
  return Math.min((w.s.dep || w.sd) - w.leave.early * M, w.sd - 60 * M) - w.leave.travel * M;
}
const level = (gap, need) => gap < 0 ? 3 : gap < need * .6 * M ? 2 : gap < need * M ? 1 : 0;

// Compare with what the owner has already been told, and say only what is new and useful
export function tell(w, now, next) {
  const s = w.s, t = w.told, o = [], v = times(w, now), A = x => clock(x, w.a.tz), B = x => clock(x, w.b.tz), old = now - 3 * H;
  if (s.cancelled) { if (!t.x) { t.x = 1; o.push("Cancelled. Open Airsock to find another flight."); } return o; }
  if (t.x) { delete t.x; o.push("No longer shown as cancelled. Check with the airline."); }
  if (!v.real) {
    const from = t.d || w.sd, late = v.d - w.sd;
    if (!v.wait && Math.abs(v.d - from) >= (v.guess ? (t.d ? 20 : w.sd - now < 2 * H ? 10 : 15) : 10) * M) {
      t.d = v.d; t.ea = v.e;
      const le = v.e - w.sa, due = ` Due at ${B(v.e)}${le >= 5 * M ? `, ${dur(le)} late` : ""}.`, li = s.inb && !s.here ? s.inb.a - s.inb.sa : 0;
      o.push(v.guess ? `Likely to leave about ${A(v.d)}. ${s.here ? "Your plane has only just arrived." : li >= 5 * M ? `Your plane is running ${dur(li)} late${s.inb.city ? ` from ${s.inb.city}` : ""}.` : `Your plane is still on its way to ${w.a.city}.`}` : late >= 5 * M ? `Now leaving at ${A(v.d)}, ${dur(late)} late.${due}` : `Back to leaving at ${A(v.d)}.${due}`);
    } else if (!v.wait && !v.guess && s.arr && v.e - (t.ea || w.sa) >= 20 * M) { t.ea = v.e; o.push(`Now due at ${B(v.e)}, ${dur(v.e - w.sa)} late.`); }
    if (v.wait && !t.w && now - (s.dep || w.sd) > 20 * M && now - (s.parked || 0) < 15 * M) { t.w = 1; o.push(`Still at the gate, ${dur(now - w.sd)} after departure time.`); }
    // Trouble at a US airport, told once. An ordinary hold-up isn't news when this flight is already known to be late
    const n = s.usn && now - s.usn.at < 20 * M ? s.usn.l.find(x => x.loud && !(t.us || []).includes(x.key)) : null;
    if (n && !(n.rank < 3 && v.d - w.sd >= 30 * M)) { t.us = [...(t.us || []), n.key]; o.push(n.t); }
    // The plane you will fly on is here. Many airports have no receiver on the ground, so a low pass that then goes quiet counts
    if (s.low && !s.in && now - s.low > 6 * M) s.in = s.low + 2 * M;
    if (s.in && !t.i && now > w.sd - 5 * H) { t.i = 1; if (now - s.in < 50 * M) o.push(`Your plane has landed in ${w.a.city || w.from}${v.guess || v.wait || v.d - w.sd >= 5 * M ? "" : ", in time for your flight"}.`); }
    if (s.dg && s.dg !== t.g) { o.push(t.g ? `Gate changed to ${s.dg}.` : `Gate ${s.dg}.`); t.g = s.dg; }
    if (s.dt && t.t && s.dt !== t.t) o.push(`Terminal changed to ${s.dt}.`); if (s.dt) t.t = s.dt;
  }
  if (s.on) {
    if (!t.on) { t.on = 1; t.off = t.out = 1; if (s.on > old) o.push(`Landed at ${B(s.on)}.`); }
    if (s.belt && s.belt !== t.b) { o.push(t.b ? `Bags moved to belt ${s.belt}.` : `Bags on belt ${s.belt}.`); t.b = s.belt; }
  } else if (s.off) {
    if (!t.off) { t.off = t.out = 1; t.e = v.e; if (s.off > old) o.push(`Took off at ${A(s.off)}. Due at the gate ${B(v.e)}.`); }
    else if (Math.abs(v.e - (t.e || v.e)) >= (v.e - now > 2 * H ? 45 : 20) * M) { t.e = v.e; o.push(`Now due at the gate ${B(v.e)}.`); }
  } // leaving the gate isn't worth a buzz of its own: take-off follows within minutes
  // The next flight, if you change planes
  if (next && w.conn && !s.cancelled && !next.s.cancelled && now > w.sd - 24 * H) {
    const nd = times(next, now).d, gap = nd - v.e, l = level(gap, w.conn.need);
    if (l > Math.max(t.c || 0, level(next.sd - w.sa, w.conn.need))) o.push(l === 3 ? `Your next flight, ${next.num}, now leaves before you arrive. Open Airsock to find another flight.` : `Only ${dur(gap)} to change planes in ${w.b.city} for ${next.num}.`);
    t.c = Math.max(t.c || 0, l);
  }
  const lv = leaveBy(w);
  if (lv && !v.real && now >= lv - 30 * M && now < lv + 15 * M && (!t.l || lv - t.l >= 20 * M)) { t.l = lv; o.push(`Leave by ${A(lv)} for the airport.`); }
  return o;
}

// When to look next. Tracking is free, so it does most of the work. Paid checks happen only at moments that matter.
const BEFORE = [[-720, 0], [-400, 2], [-240, 1], [-120, 1], [-60, 0], [-25, 2]], AFTER = [[8, 2], [25, 1]]; // minutes, importance
export function plan(w, now, left, share, gs) {
  const s = w.s, v = times(w, now), cov = w.cov || {}, airD = cov.d && s.fd && !s.fd.part && now - s.fd.at < 30 * M, airA = cov.a && s.fa && !(s.fa.part && s.on) && now - s.fa.at < 30 * M, seenIt = s.etaAt && now - s.etaAt < 40 * M, over = s.cancelled ? !!w.told.x : s.on ? now > s.on + 45 * M || !!s.belt : now > Math.max(v.e, w.sa) + 6 * H;
  if (over) return { over: true };
  const allow = Math.min(16, Math.max(3, Math.floor((left - 40) / 2 / Math.max(1, share)))), min = left < 20 ? 9 : left < 60 ? 2 : allow < 7 ? 1 : 0, base = s.dep || w.sd, slots = [];
  if (!v.real) for (const [m, i] of BEFORE) if (i >= min && (!airD || m === -400 || m === -240 || m === -60 && !s.reg)) slots.push(base + m * M); // where the airport tells us, pay only to learn which plane it is and where it has been
  if (!v.real && !s.reg && s.pair?.sd && min < 2) slots.push(s.pair.sd + 25 * M, s.pair.sd + 60 * M);
  if (v.wait && min < 9 && !airD) for (let k = 15; k <= 240; k += 40) slots.push(base + k * M);
  if (!s.on && airA) { /* the airport says when it lands, and the belt */ }
  else if (!s.on) { if (v.real && min < 2 && !seenIt) slots.push(v.e - 45 * M); if (min < 9) slots.push(v.e + 6 * M, v.e + 25 * M, v.e + 60 * M); }
  else if (!s.belt && !airA) for (const [m, i] of AFTER) if (i >= min) slots.push(s.on + m * M);
  const seen = s.checked || 0, kept = v.real || now > w.sa + (base - w.sd) ? 0 : now < base ? 6 : 2, room = w.n < allow - Math.min(kept, allow - 2), doubt = v.guess && now - seen > (now > base - 3 * H ? 50 : 100) * M && min < 2; // some are kept back for landing and bags
  // No gate yet and it is nearly time: look every twelve minutes until there is one, while the month has plenty left.
  // gs is what this airport did before: flights seen, flights with a gate, and how many minutes ahead it came
  const from = gs?.[1] ? Math.min(180, Math.max(60, gs[2] + 15)) : 130, open = base - from * M, shut = base - 12 * M, seek = !v.real && !s.dg && !airD && !v.guess && !(gs?.[0] >= 3 && !gs[1]) && (w.h || 0) < 9 && left - 40 > 24 * Math.max(1, share) && now < shut;
  const due = min < 9 && now - seen >= 8 * M && (slots.some(t => t > seen && t <= now) || doubt || !seen && base - now < 24 * H), hunt = seek && now >= open && now - seen >= 12 * M - 30_000 && !(room && due), paid = room && due || hunt;
  const every = !s.reg || s.on ? 0 : s.off ? (v.e - now < 40 * M ? 4 : 15) : now > v.d - 15 * M ? (now > base + 3 * H ? 6 : 2) : now > base - 3 * H ? (s.away && !s.in ? 5 : 10) : now > base - 5 * H ? 15 : 0;
  // The airports' own boards, free: now and then from half a day before, often near the time
  const gapD = cov.d && !v.real && now > base - 11.5 * H ? (now > base - 3 * H ? 5 : 20) * M : 0, gapU = cov.u && !v.real && now > base - 6 * H ? (now > base - 2 * H ? 5 : 10) * M : 0, gapA = cov.a && !(s.on && (s.belt || s.fa?.part)) && v.real && now > v.e - 2 * H ? 5 * M : 0;
  const coming = slots.filter(t => t > now), lv = leaveBy(w); if (lv && lv - 30 * M > now) coming.push(lv - 30 * M);
  if (seek) coming.push(now < open ? open : Math.min(Math.max(now + M, seen + 12 * M), shut)); if (every) coming.push(now + every * M); else if (s.reg && !v.real && base - 5 * H > now) coming.push(base - 5 * H);
  for (const [g, k] of [[gapD, "askD"], [gapA, "askA"], [gapU, "askU"]]) if (g) coming.push(Math.max(now + M, (s[k] || 0) + g));
  if (cov.u && !v.real && now <= base - 6 * H) coming.push(base - 6 * H + M);
  if (cov.d && !v.real && now <= base - 11.5 * H) coming.push(base - 11.5 * H + M);
  coming.push(s.on ? s.on + 46 * M : Math.max(v.e, w.sa) + 6 * H + M);
  return { paid, hunt, track: !!every, dep: gapD && now - (s.askD || 0) >= gapD - 30_000, us: gapU && now - (s.askU || 0) >= gapU - 30_000, arr: gapA && now - (s.askA || 0) >= gapA - 30_000, next: Math.max(now + M, Math.min(...coming.filter(t => t > now))) };
}
