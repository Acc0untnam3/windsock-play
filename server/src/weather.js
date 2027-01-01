// Forecasts and cruising-height winds from free, open sources. Everything is passed on as it comes, and the app does the working out.
import { SITE } from "./positions.js";
const AGENT = { "user-agent": `Windsock/1 (+${SITE}/windsock-play/)` }, H = 3_600_000;
const get = (url, headers) => fetch(url, { headers: { ...AGENT, ...headers }, signal: AbortSignal.timeout(9000) });
const places = new Map(), grids = new Map();
const trim = (m, n) => { while (m.size > n) m.delete(m.keys().next().value); };

// MET Norway asks that an answer is reused until it expires, then checked rather than fetched again
export async function forecast(lat, lon) {
  const k = `${lat},${lon}`, now = Date.now(), hit = places.get(k);
  if (hit && now < hit.until) return hit;
  const r = await get(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`, hit?.lm ? { "if-modified-since": hit.lm } : {});
  const until = Math.max(now + 10 * 60_000, Math.min(now + 3 * H, Date.parse(r.headers.get("expires")) || 0));
  if (r.status === 304 && hit) { hit.until = until; return hit; }
  if (!r.ok) { await r.body?.cancel(); throw Error(`MET Norway answered ${r.status}`); }
  const o = { t: await r.text(), lm: r.headers.get("last-modified"), until };
  places.delete(k); places.set(k, o); trim(places, 200);
  return o;
}

// NOAA's GFS, in the public domain: winds at 250 hPa, about 34,000 ft, for the whole world on a one degree grid.
// The index says which bytes hold them, so only about 100 kB of each file is read.
async function read(run, hour) {
  const d = new Date(run).toISOString(), day = d.slice(0, 10).replaceAll("-", ""), hh = d.slice(11, 13);
  const url = `https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.${day}/${hh}/atmos/gfs.t${hh}z.pgrb2.1p00.f${String(hour).padStart(3, "0")}`;
  const i = await get(url + ".idx");
  if (!i.ok) { await i.body?.cancel(); return null; }
  const l = (await i.text()).split("\n").map(x => x.split(":")), out = [];
  for (const name of ["UGRD", "VGRD"]) {
    const n = l.findIndex(x => x[3] == name && x[4] == "250 mb"), from = +l[n]?.[1], to = +l.slice(n + 1).find(x => +x[1] > from)?.[1] - 1;
    if (!(to > from) || to - from > 400_000) return null;
    const r = await get(url, { range: `bytes=${from}-${to}` });
    if (r.status !== 206) { await r.body?.cancel(); return null; }
    out.push(new Uint8Array(await r.arrayBuffer()));
  }
  const all = new Uint8Array(out[0].length + out[1].length);
  all.set(out[0]); all.set(out[1], out[0].length);
  return all;
}
export function winds(t) {
  const step = Math.round(t / (3 * H)) * 3 * H, now = Date.now(), hit = grids.get(step);
  if (hit && now - hit.at < 3 * H) return hit.job;
  const job = (async () => {
    // A run is ready about five hours after it starts. Try the newest first, then the one before
    for (let k = 0, run = Math.floor((now - 5 * H) / (6 * H)) * 6 * H; k < 2; k++, run -= 6 * H) {
      const hour = (step - run) / H;
      if (hour < 0 || hour > 384) continue;
      const g = await read(run, hour);
      if (g) return g;
    }
    throw Error("No winds for that time");
  })();
  grids.set(step, { at: now, job }); trim(grids, 12);
  job.catch(() => grids.delete(step));
  return job;
}
