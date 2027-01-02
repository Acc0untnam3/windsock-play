// Checks the four Apple secrets and registers Airsock's app IDs. Runs only on GitHub, never prints a secret, and is safe to run again.
import { createPrivateKey, sign } from 'node:crypto';

const IDS = { 'app.windsock.flights': 'Airsock', 'app.windsock.flights.widget': 'Airsock Widget', 'app.windsock.flights.share': 'Airsock Share' };
const { ISSUER = '', KEY_ID = '', KEY = '', TEAM = '' } = process.env;
const esc = (s) => String(s).replace(/%/g, '%25').replace(/\r?\n/g, '%0A');
const say = (t, s) => console.log(`::notice title=${t}::${esc(s)}`);
const stop = (t, s) => { console.log(`::error title=${t}::${esc(s)}`); process.exit(1); };

// The commonest slips when pasting, named without showing the value
const names = { APPLE_TEAM_ID: TEAM, ASC_ISSUER_ID: ISSUER, ASC_KEY_ID: KEY_ID, ASC_KEY_P8: KEY }, wrong = [];
for (const [n, v] of Object.entries(names)) if (!v) wrong.push(`${n} is missing`); else if (n !== 'ASC_KEY_P8' && v !== v.trim()) wrong.push(`${n} has a space or line break around it`);
if (TEAM && !/^[A-Z0-9]{10}$/.test(TEAM.trim())) wrong.push('APPLE_TEAM_ID should be 10 capitals and digits');
if (ISSUER && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ISSUER.trim())) wrong.push('ASC_ISSUER_ID should be 36 characters with four dashes');
if (KEY_ID && !/^[A-Z0-9]{10}$/.test(KEY_ID.trim())) wrong.push('ASC_KEY_ID should be 10 capitals and digits');
let key;
if (KEY) try { key = createPrivateKey(KEY); } catch { wrong.push(`ASC_KEY_P8 cannot be read as a key (first line ${/BEGIN PRIVATE KEY/.test(KEY) ? 'present' : 'missing'}, last line ${/END PRIVATE KEY/.test(KEY) ? 'present' : 'missing'})`); }
if (wrong.length) stop('Secrets', wrong.join('\n'));
say('Secrets', 'All four are there and look right');

const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000), body = `${b64({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' })}.${b64({ iss: ISSUER, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
  return `${body}.${sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
async function api(path, method = 'GET', body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { method, headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await r.text(); let json = {}; try { json = JSON.parse(text); } catch {}
  if (!r.ok) throw new Error(`${method} ${path.split('?')[0]} ${r.status}: ${(json.errors ?? []).map((e) => `${e.code} ${e.detail}`).join(' | ').slice(0, 600)}`);
  return json;
}

try {
  for (const [identifier, name] of Object.entries(IDS)) {
    let id = (await api(`/v1/bundleIds?filter[identifier]=${identifier}&limit=200`)).data.find((b) => b.attributes.identifier === identifier), made = !id;
    id ??= (await api('/v1/bundleIds', 'POST', { data: { type: 'bundleIds', attributes: { identifier, name, platform: 'IOS' } } })).data;
    if (id.attributes.seedId && id.attributes.seedId !== TEAM) console.log(`${identifier}: its prefix differs from APPLE_TEAM_ID`);
    const on = (await api(`/v1/bundleIds/${id.id}/bundleIdCapabilities`)).data.map((c) => c.attributes.capabilityType), want = identifier !== 'app.windsock.flights' ? ['APP_GROUPS'] : ['APP_GROUPS', 'PUSH_NOTIFICATIONS'], add = want.filter((c) => !on.includes(c));
    for (const capabilityType of add) await api('/v1/bundleIdCapabilities', 'POST', { data: { type: 'bundleIdCapabilities', attributes: { capabilityType }, relationships: { bundleId: { data: { type: 'bundleIds', id: id.id } } } } });
    say(identifier, `${made ? 'Registered' : 'Already registered'}. ${add.length ? `Turned on ${add.join(' and ')}` : 'Everything it needs is on'}`);
  }
  // Signing papers: only kinds, names and states are printed
  for (const [what, path, f] of [['Profiles', '/v1/profiles?limit=50', (x) => `${x.attributes.name} ${x.attributes.profileState}`], ['Certificates', '/v1/certificates?limit=50', (x) => `${x.attributes.certificateType} until ${String(x.attributes.expirationDate).slice(0, 10)}`]])
    try { say(what, (await api(path)).data.map(f).join('\n') || 'none'); } catch (e) { say(what, e.message); }
  const app = (await api('/v1/apps?filter[bundleId]=app.windsock.flights')).data.find((a) => a.attributes.bundleId === 'app.windsock.flights');
  say('App Store Connect', app ? 'The app page exists' : 'No app page yet');
  // The latest crashes that testers chose to send. Only the technical part is printed: nothing about who sent it
  if (app) {
    const l = (await api(`/v1/apps/${app.id}/betaFeedbackCrashSubmissions?limit=5&sort=-createdDate&fields[betaFeedbackCrashSubmissions]=createdDate,deviceModel,osVersion`)).data;
    say('Crashes sent', `${l.length}`);
    for (const c of l.slice(0, 3)) {
      const text = (await api(`/v1/betaFeedbackCrashSubmissions/${c.id}/crashLog`)).data?.attributes?.logText ?? '', rows = text.split('\n');
      console.log(`--- ${c.attributes.createdDate} iOS ${c.attributes.osVersion}`);
      for (const r of rows.filter((r) => /^(Version|Exception|Termination|Triggered|Last Exception|VM Region)/.test(r))) console.log(r.slice(0, 300));
      for (const mark of [/^Application Specific Information/, /^Last Exception Backtrace/, /^Thread \d+.*Crashed:/]) { const i = rows.findIndex((r) => mark.test(r)); if (i >= 0) console.log(rows.slice(i, i + 26).map((r) => r.slice(0, 220)).join('\n')); }
    }
  }
} catch (e) { stop('Apple said no', e.message); }
