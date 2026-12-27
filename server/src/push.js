// Standard web push: VAPID (RFC 8292) and message encryption (RFC 8291), using Web Crypto only.
const te = new TextEncoder();
export const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const un64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hkdf = async (ikm, salt, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));

export async function newVapid() {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return { pub: b64(await crypto.subtle.exportKey("raw", k.publicKey)), jwk: await crypto.subtle.exportKey("jwk", k.privateKey) };
}
export async function vapidHeader(endpoint, v, contact) {
  const j = o => b64(te.encode(JSON.stringify(o)));
  const body = j({ typ: "JWT", alg: "ES256" }) + "." + j({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: contact });
  const key = await crypto.subtle.importKey("jwk", v.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return `vapid t=${body}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(body)))}, k=${v.pub}`;
}
export async function encryptPush(sub, text) {
  const ua = un64(sub.keys.p256dh), auth = un64(sub.keys.auth), salt = crypto.getRandomValues(new Uint8Array(16)), ec = { name: "ECDH", namedCurve: "P-256" };
  const mine = await crypto.subtle.generateKey(ec, true, ["deriveBits"]), pub = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", ua, ec, false, []) }, mine.privateKey, 256));
  const ikm = await hkdf(shared, auth, cat(te.encode("WebPush: info\0"), ua, pub), 32);
  const cek = await hkdf(ikm, salt, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hkdf(ikm, salt, te.encode("Content-Encoding: nonce\0"), 12);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]), cat(te.encode(text), Uint8Array.of(2)));
  return cat(salt, Uint8Array.of(0, 0, 16, 0, pub.length), pub, new Uint8Array(data));
}
