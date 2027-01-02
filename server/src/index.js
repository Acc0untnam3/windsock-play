import { Desk } from "./desk.js";
import { APP, SITE, shared } from "./positions.js";
import { feedStatus } from "./airports.js";
import { usNow } from "./us.js";
import { forecast, winds } from "./weather.js";
export { Desk };

// Airsock server. Passes on a plane's public live position so the web app can read it, and looks after
// flight details, alerts, shared links and encrypted backups for the owner and their guests, see desk.js.
const answered = r => r.tried.some(t => t.status === 200);
const page = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font:18px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 24px;color:#0b1c2c;background:#fff"><h1 style="font-size:28px;line-height:1.2">${title}</h1><p>${text}</p></body></html>`;

export default {
  async fetch(req, env = {}) {
    const u = new URL(req.url), origin = req.headers.get("origin");
    const head = { "access-control-allow-origin": origin == APP ? APP : SITE, vary: "origin", "x-content-type-options": "nosniff", "cache-control": "no-store" };
    const json = (o, status = 200) => Response.json(o, { status, headers: head });
    if (origin && origin != SITE && origin != APP) return json({ error: "This server only works with Airsock." }, 403);
    if (req.method == "OPTIONS") return new Response(null, { status: 204, headers: { ...head, "access-control-allow-methods": "GET, POST, PUT", "access-control-allow-headers": "x-windsock-device, x-windsock-fresh, content-type", "access-control-max-age": "86400" } });
    const desk = env.DESK?.get(env.DESK.idFromName("owner"));
    if (desk && /^\/(link|now|live|guests|follow|push|watch|share|vault|recover|s\/[0-9a-f]{32}|fd\/.+)$/.test(u.pathname)) {
      const r = await desk.fetch(req), out = new Response(r.body, r);
      for (const [k, v] of Object.entries(head)) out.headers.set(k, v);
      out.headers.set("access-control-expose-headers", "x-windsock-left, x-windsock-age");
      return out;
    }
    if (req.method != "GET") return json({ error: "Only GET is supported." }, 405);
    const w = /^\/(wx\/(-?\d{1,2}(?:\.\d{1,2})?),(-?\d{1,3}(?:\.\d{1,2})?)|winds\/(\d{13}))$/.exec(u.pathname);
    if (w) {
      if (origin != SITE && origin != APP) return json({ error: "This server only works with Airsock." }, 403);
      const now = Date.now(), t = +w[4];
      if (t ? t < now - 864e5 || t > now + 16 * 864e5 : Math.abs(w[2]) > 90 || Math.abs(w[3]) > 180) return json({ error: "Not found." }, 404);
      try {
        if (t) return new Response(await winds(t), { headers: { ...head, "content-type": "application/octet-stream", "cache-control": "private, max-age=3600" } });
        const r = await forecast(+w[2], +w[3]);
        return new Response(r.t, { headers: { ...head, "content-type": "application/json", "cache-control": `private, max-age=${Math.max(60, Math.round((r.until - now) / 1000))}` } });
      } catch { return json({ error: "The forecast isn't available right now." }, 502); }
    }
    if (u.pathname == "/") {
      const r = await shared("G-XWBN", env), main = r.tried[0].status, ok = main === 200;
      const names = r.tried.map(t => `${t.source}: ${t.status === 200 ? "working" : t.status}`).join(". ");
      const d = desk ? await (await desk.fetch("https://desk/status")).json() : {};
      const flights = d.key ? `Flight data key: saved. ${d.devices} of your devices connected, and ${d.guests} ${d.guests == 1 ? "guest" : "guests"}` : "Flight data key: not added yet";
      const [title, text] = main == "no key yet" ? ["One step left", "Add TRACKING_KEY in Cloudflare, then refresh this page."] : main == "key refused" ? ["The tracking key was refused", "Copy it again from FlyItalyADSB, save it in Cloudflare, then refresh this page."] : !ok ? ["Running, but not getting positions", "Wait a minute and refresh. If it stays like this, send this page to Claude."] : !d.key ? ["Tracking works. One key to go", "Add FLIGHT_KEY in Cloudflare, then refresh this page."] : ["Your server works", "Live tracking and flight details are both set up."];
      const works = p => p.then(() => "working", e => e?.message || "no answer");
      const [met, gfs, boards, faa] = await Promise.all([works(forecast(51.47, -0.46)), works(winds(Date.now() + 864e5)), feedStatus(env).catch(() => "no answer"), usNow().then(n => n.why || "working", () => "no answer")]);
      return new Response(page(title, `${text}</p><p>${names}. ${flights}.</p><p>Forecast: ${met}. Winds: ${gfs}. iPhone app alerts: ${d.app || "no answer"}.</p><p>Airports' own times and gates. ${boards}. US airport delays: ${faa}.`), { headers: { ...head, "content-type": "text/html; charset=utf-8" } });
    }
    const m = /^\/v2\/reg\/([A-Za-z0-9-]{2,10})$/.exec(u.pathname);
    if (!m) return json({ error: "Not found." }, 404);
    const r = await shared(m[1].toUpperCase(), env);
    return json(r, answered(r) ? 200 : 502);
  },
};
