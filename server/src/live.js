// The flight on the iPhone's Lock Screen and in the Dynamic Island: when it starts, what it says and when it goes away.
// Nothing here costs units: it repeats what is known already.
import "../../now.js";
import { M, H, times, leaveBy } from "./flight.js";

// It appears about three hours before departure, or half an hour before it is time to leave home if that is earlier
export const begins = w => { const base = w.s.dep || w.sd, lv = leaveBy(w); return Math.max(base - 5 * H, Math.min(base - 3 * H, lv ? lv - 30 * M : Infinity)); };
// iOS takes a Live Activity away after eight hours. A longer flight gets a new one as it comes in to land
const LIFE = 7.8 * H;

export function state(w, now, next) {
  const s = w.s, v = times(w, now), p = v.phase, n = next && w.conn && !s.cancelled ? { num: next.num, gap: times(next, now).d - v.e, need: w.conn.need, gate: next.s.dg, d: times(next, now).d, off: !!next.s.cancelled } : null;
  const bad = s.usn && now - s.usn.at < 30 * M ? s.usn.l.find(x => x.loud) : null;
  const l = globalThis.Now.line({ now, phase: p, sd: w.sd, sa: w.sa, d: v.d, e: v.e, ta: w.a.tz, tb: w.b.tz, guess: v.guess, leave: leaveBy(w), gate: s.dg, belt: s.belt, notice: bad?.t, next: n });
  const go = p === "waiting" ? s.dep || w.sd : v.d; // a time that keeps moving isn't worth showing
  return { p, d: go, e: p === "waiting" ? s.arr || w.sa + go - w.sd : v.e, g: s.dg || null, dt: s.dt || null, ag: s.ag || null, at: s.at || null, belt: s.belt || null, line: l?.t || null, mood: l?.mood || "", on: s.on || null, c: s.checked || null, prog: p === "landed" ? 1 : p === "air" || p === "taxi" ? Math.round(Math.min(1, Math.max(0, (now - v.d) / Math.max(1, v.e - v.d))) * 50) / 50 : 0 };
}
export const about = w => ({ k: w.k, num: w.num, from: w.from, to: w.to, fromCity: w.a.city || w.from, toCity: w.b.city || w.to, fromTZ: w.a.tz, toTZ: w.b.tz, sd: w.sd, sa: w.sa });
// Over: a while after landing, sooner once the belt is known, or an hour after a cancellation
export function done(w, now) {
  const s = w.s, v = times(w, now);
  if (s.cancelled) return now > (w.cut ||= now) + H || now > w.sa;
  return s.on ? now > s.on + (s.belt ? 35 : 50) * M : now > Math.max(v.e, w.sa) + 2 * H;
}
// What to do for one phone. L: { start: token, act: { k: { t, at, h, big, sent } }, begun: { k: time } }
export function step(w, L, now, next) {
  const k = w.k; L.act ||= {}; L.begun ||= {}; let a = L.act[k]; const v = times(w, now), fin = done(w, now);
  if (a && now - a.at > LIFE) { delete L.act[k]; a = null; L.long = { ...L.long, [k]: 1 }; }
  if (a) {
    const c = state(w, now, next), { c: _, ...shown } = c, big = JSON.stringify([c.p, c.g, c.belt, c.ag, c.line?.replace(/\d+m\b/g, ""), Math.round(c.d / (3 * M)), Math.round(c.e / (5 * M))]), h = JSON.stringify(shown);
    if (fin) { delete L.act[k]; return { event: "end", token: a.t, state: c, dismiss: now + 10 * M, loud: false }; }
    if (h === a.h && now - a.sent < 25 * M) return null;
    const loud = big !== a.big; Object.assign(a, { h, big, sent: now });
    return { event: "update", token: a.t, state: c, stale: now + 75 * M, loud };
  }
  const again = L.long?.[k] && v.phase === "air" && v.e - now < 90 * M;
  if (!L.start || fin || v.phase === "landed" || now < begins(w) || now > v.e || L.begun[k] && !again) return null;
  if (v.real && !again && v.e - now > LIFE) return null; // found out too late on a very long flight: wait for the end of it
  L.begun[k] = now; if (again) delete L.long[k];
  return { event: "start", token: L.start, state: state(w, now, next), about: about(w), stale: now + 75 * M, loud: true };
}
// When it next needs a look
export function wakeAt(w, now) {
  const b = begins(w), v = times(w, now);
  if (done(w, now)) return now + H;
  if (now < b) return b + 1000;
  const left = v.d - now;
  return now + (v.phase === "before" ? left < 80 * M ? 5 : 10 : v.phase === "landed" ? 5 : v.e - now < 40 * M ? 5 : 10) * M;
}
