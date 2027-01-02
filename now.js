// The one line that matters most about a flight at this moment. Used by the card in the app and, on the server,
// by the Lock Screen, so both always say the same. Plain script: it hangs itself on globalThis.
(() => {
  const M = 6e4, H = 36e5;
  const clock = (t, tz) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);
  const dur = t => { const m = Math.max(0, Math.round(t / M)), h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`; };
  // o: now, phase (before waiting taxi air landed cancelled), sd sa d e, guess, leave, gate, belt, on, notice, view, ta tb (time zones),
  //    next: { num, gap, need, gate, d, off } when changing planes
  // Gives { k, t, mood } where mood is "bad", "good" or "", or null when there is nothing worth saying
  function line(o) {
    const { now, phase } = o, A = t => clock(t, o.ta), B = t => clock(t, o.tb), left = o.d - now, late = o.d - o.sd, lateA = o.e - o.sa, n = o.next, say = (k, t, mood = "") => ({ k, t, mood });
    if (phase === "cancelled") return say("cancelled", "Ask the airline to move you to another flight", "bad");
    const change = n && (n.off ? say("change", `Your next flight, ${n.num}, is cancelled`, "bad") : n.gap < 0 ? say("change", `${n.num} now leaves before you arrive`, "bad") : n.gap < n.need * .6 * M ? say("change", `Only ${dur(n.gap)} to change planes for ${n.num}`, "bad") : null);
    if (phase === "before" || phase === "waiting") {
      // Before you set off, when to leave home comes first
      if (o.leave && phase === "before" && now < o.leave + 20 * M && o.leave - now < 4 * H) return o.leave - now > 2 * M ? say("leave", `Leave for the airport by ${A(o.leave)}`, o.leave - now < 30 * M ? "bad" : "") : say("leave", "Time to leave for the airport", "bad");
      if (o.notice) return say("notice", o.notice, "bad");
      if (phase === "waiting") return say("wait", o.gate ? `Still at gate ${o.gate}, not reported as leaving yet` : "Not reported as leaving yet", "bad");
      if (o.guess) return say("guess", `Likely to leave about ${A(o.d)}, because your plane is running late`, "bad");
      if (left < 75 * M && left > 0 && o.gate) return say("gate", left > 32 * M ? `Be at gate ${o.gate} by ${A(o.d - 30 * M)}` : `Go to gate ${o.gate} now`, left > 32 * M ? "" : "bad");
      if (change) return change;
      if (late >= 5 * M) return say("late", `Leaving ${dur(late)} late${lateA >= 5 * M ? `, arriving ${dur(lateA)} late` : ""}`, "bad");
      if (left < 2 * H && left > 0 && !o.gate) return say("nogate", "Gate not shown yet");
      return null;
    }
    if (phase === "landed") {
      if (n && !n.off && n.gap >= 0) return say("next", `Next: ${n.num} at ${B(n.d)}${n.gate ? ` from gate ${n.gate}` : ""}`, n.gap < n.need * M ? "bad" : "");
      if (change) return change;
      return o.belt ? say("belt", `Bags on belt ${o.belt}`, "good") : null;
    }
    if (change) return change;
    if (phase === "taxi") return say("taxi", "Left the gate, take-off soon");
    if (o.e - now < 45 * M && o.belt) return say("belt", `Bags will be on belt ${o.belt}`, "good");
    if (o.view) return say("view", o.view);
    if (Math.abs(lateA) >= 5 * M) return say("due", `Arriving ${dur(Math.abs(lateA))} ${lateA > 0 ? "late" : "early"}`, lateA > 0 ? "bad" : "good");
    return null;
  }
  globalThis.Now = { line };
})();
