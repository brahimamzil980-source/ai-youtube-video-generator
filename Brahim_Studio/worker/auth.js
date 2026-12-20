// Owner sign-in for hosts that do not authenticate the owner themselves (Cloudflare Workers).
//
// On ChatGPT Sites the platform signs the owner in and sends `oai-authenticated-user-id`.
// Anywhere else that header can be forged, so with AUTH_MODE=password:
// - the header is ignored completely;
// - the owner signs in with OWNER_PASSWORD (a Worker secret the owner sets themself);
// - a signed, HttpOnly, SameSite=Lax session cookie proves the sign-in for 30 days (Lax so a
//   link opened from another app still finds the owner signed in; writes also need same origin);
// - the page, app.js and every /api/ route answer only to a valid session;
// - without OWNER_PASSWORD or KEY_ENCRYPTION_SECRET nothing opens (fail closed).
// Changing OWNER_PASSWORD signs out every device, because the cookie key depends on it.

const COOKIE = '__Host-bs_session';
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const MIN_PASSWORD = 10;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;
const failures = new Map(); // ip -> { count, since } (per Worker instance)

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sha256 = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

// Fail closed: any AUTH_MODE value at all (even a mistyped one), or an OWNER_PASSWORD secret,
// turns owner sign-in on. Only a host with neither (ChatGPT Sites) trusts its identity header.
function passwordMode(env) {
  return Boolean(env.AUTH_MODE) || env.OWNER_PASSWORD !== undefined;
}

function authConfigured(env) {
  return typeof env.OWNER_PASSWORD === 'string' && env.OWNER_PASSWORD.length >= MIN_PASSWORD && !!env.KEY_ENCRYPTION_SECRET;
}

async function sessionKey(env) {
  const seed = 'brahim-studio-session:' + env.KEY_ENCRYPTION_SECRET + ':' + hex(await sha256(env.OWNER_PASSWORD));
  return crypto.subtle.importKey('raw', await sha256(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

// HMAC keys for other signed values (worker/mcp.js). `withPassword` ties a key to the
// current OWNER_PASSWORD too, so changing the password invalidates what it signed.
async function derivedHmacKey(env, purpose, withPassword) {
  const seed = 'brahim-studio-' + purpose + ':' + env.KEY_ENCRYPTION_SECRET + (withPassword ? ':' + hex(await sha256(env.OWNER_PASSWORD)) : '');
  return crypto.subtle.importKey('raw', await sha256(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

async function makeSession(env, now = Date.now()) {
  const payload = 'v1.' + Math.floor(now / 1000 + SESSION_SECONDS);
  const sig = await crypto.subtle.sign('HMAC', await sessionKey(env), enc.encode(payload));
  return payload + '.' + b64url(sig);
}

// Returns 'owner' for a valid session, '' otherwise.
async function sessionUser(request, env) {
  if (!authConfigured(env)) return '';
  const value = readCookie(request, COOKIE);
  const m = /^(v1\.(\d{9,12}))\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!m || Number(m[2]) * 1000 <= Date.now()) return '';
  let sig;
  try { sig = fromB64url(m[3]); } catch { return ''; }
  const ok = await crypto.subtle.verify('HMAC', await sessionKey(env), sig, enc.encode(m[1]));
  return ok ? 'owner' : '';
}

function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

// Constant-time comparison of two equal-length digests.
function sameBytes(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}

function tooManyFailures(ip) {
  const f = failures.get(ip);
  if (!f) return false;
  if (Date.now() - f.since > FAIL_WINDOW_MS) { failures.delete(ip); return false; }
  return f.count >= MAX_FAILS;
}

function noteFailure(ip) {
  const f = failures.get(ip);
  if (!f || Date.now() - f.since > FAIL_WINDOW_MS) failures.set(ip, { count: 1, since: Date.now() });
  else f.count++;
}

// Handles /api/auth/*. Returns null for any other path.
async function handleAuth(request, env, url, { json, fail, readLimited }) {
  if (!url.pathname.startsWith('/api/auth/')) return null;
  if (!passwordMode(env)) return fail('تسجيل الدخول تديره منصة الاستضافة.', 404);

  if (url.pathname === '/api/auth/status' && request.method === 'GET') {
    return json({ mode: 'password', configured: authConfigured(env), signedIn: !!(await sessionUser(request, env)) });
  }
  if (request.method !== 'POST') return fail('طريقة غير مسموحة.', 405);
  if (request.headers.get('origin') !== url.origin) return fail('مصدر الطلب غير مسموح.', 403);

  if (url.pathname === '/api/auth/logout') {
    const r = json({ ok: true });
    r.headers.append('set-cookie', cookieHeader('', 0));
    return r;
  }
  if (url.pathname !== '/api/auth/login') return fail('المسار غير متاح.', 404);
  if (!authConfigured(env)) return fail('كلمة السر غير مضبوطة بعد على الخادم (OWNER_PASSWORD، 10 أحرف على الأقل).', 503);
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return fail('نوع الطلب غير صالح.', 415);

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (tooManyFailures(ip)) return fail('محاولات كثيرة. انتظر 15 دقيقة ثم أعد المحاولة.', 429);
  let body;
  try { body = await readLimited(request, 2048); } catch { return fail('طلب غير صالح.', 400); }
  const password = typeof body?.password === 'string' ? body.password : '';
  const ok = sameBytes(await sha256('pw:' + password), await sha256('pw:' + env.OWNER_PASSWORD));
  if (!ok) {
    noteFailure(ip);
    return fail('كلمة السر غير صحيحة.', 401);
  }
  failures.delete(ip);
  const r = json({ ok: true });
  r.headers.append('set-cookie', cookieHeader(await makeSession(env), SESSION_SECONDS));
  return r;
}

function loginPage(env) {
  const configured = authConfigured(env);
  const body = configured
    ? `<form id="f"><label for="p">كلمة السر</label><input id="p" type="password" autocomplete="current-password" required minlength="1"><button>دخول</button><p id="m" role="alert"></p></form>`
    : `<p>الأبليكاسيون مرفوعة، ولكن كلمة السر مازال ما تضبطاتش.</p><p>في Cloudflare: Workers &amp; Pages ← brahim-studio ← Settings ← Variables and Secrets ← Add: النوع Secret، الاسم <b dir="ltr">OWNER_PASSWORD</b>، والقيمة كلمة سر من 10 أحرف أو أكثر. من بعد رجع لهاد الصفحة.</p>`;
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Brahim Studio</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.6 system-ui,sans-serif;background:light-dark(#f6f3ec,#15130f);color:light-dark(#1b1a17,#f1ede4)}main{width:min(92vw,380px)}h1{font-size:28px;margin:0 0 16px}form{display:grid;gap:10px}input,button{font:inherit;font-size:16px;padding:12px;border-radius:10px;border:1px solid #8886}button{background:#1f6f4a;color:#fff;border:0;min-height:44px}#m{color:#c0392b;min-height:1.6em;margin:0}</style></head>
<body><main><h1>Brahim Studio</h1>${body}</main>
<script>{const f=document.getElementById('f');if(f)f.addEventListener('submit',async(e)=>{e.preventDefault();const m=document.getElementById('m');m.textContent='';try{const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.getElementById('p').value})});if(r.ok){location.reload();return}const d=await r.json().catch(()=>({}));m.textContent=d.error||'تعذر الدخول.'}catch{m.textContent='انقطع الاتصال.'}})}</script></body></html>`;
}

export { handleAuth, sessionUser, passwordMode, authConfigured, loginPage, makeSession, derivedHmacKey, failures as _authFailures };
