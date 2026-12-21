// Owner sign-in (AUTH_MODE=password, used on Cloudflare Workers). No provider is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker/index.js';
import { _authFailures } from '../worker/auth.js';

// The build prepends HTML and APP_JS; importing the source directly reads these globals.
globalThis.HTML = '<!DOCTYPE html><title>app</title><script src="app.js"></script>';
globalThis.APP_JS = 'console.log(1)';

const origin = 'https://brahim-studio.example.workers.dev';
const env = (extra = {}) => ({ AUTH_MODE: 'password', OWNER_PASSWORD: 'correct horse battery', KEY_ENCRYPTION_SECRET: 'k'.repeat(48), ...extra });
const get = (path, headers = {}) => new Request(origin + path, { headers });
const post = (path, body, headers = {}) => new Request(origin + path, {
  method: 'POST',
  headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7', ...headers },
  body: JSON.stringify(body),
});
const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];

async function signIn(e = env()) {
  const r = await app.fetch(post('/api/auth/login', { password: e.OWNER_PASSWORD }), e);
  assert.equal(r.status, 200);
  return cookieOf(r);
}

test.beforeEach(() => _authFailures.clear());

test('password mode: nothing opens without a session, and the Sites header is ignored', async () => {
  let called = false;
  const old = global.fetch;
  global.fetch = async () => { called = true; return new Response('{}'); };
  try {
    const page = await app.fetch(get('/', { 'oai-authenticated-user-id': 'owner' }), env());
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /id="f"/);
    assert.doesNotMatch(html, /app\.js/);
    assert.equal((await app.fetch(get('/app.js', { 'oai-authenticated-user-id': 'owner' }), env())).status, 401);
    for (const path of ['/api/ai/generate', '/api/image', '/api/skills/run']) {
      const r = await app.fetch(post(path, { prompt: 'x' }, { 'oai-authenticated-user-id': 'owner' }), env({ OPENAI_API_KEY: 'secret' }));
      assert.equal(r.status, 401, path);
    }
    assert.equal((await app.fetch(get('/api/ai/status', { 'oai-authenticated-user-id': 'owner' }), env())).status, 401);
  } finally { global.fetch = old; }
  assert.equal(called, false);
});

test('password mode fails closed until OWNER_PASSWORD and KEY_ENCRYPTION_SECRET are set', async () => {
  for (const e of [env({ OWNER_PASSWORD: undefined }), env({ OWNER_PASSWORD: 'short' }), env({ KEY_ENCRYPTION_SECRET: undefined })]) {
    const page = await (await app.fetch(get('/'), e)).text();
    assert.match(page, /OWNER_PASSWORD/);
    assert.doesNotMatch(page, /id="f"/);
    assert.equal((await app.fetch(post('/api/auth/login', { password: 'anything at all' }), e)).status, 503);
  }
  const s = await (await app.fetch(get('/api/auth/status'), env({ OWNER_PASSWORD: undefined }))).json();
  assert.deepEqual(s, { mode: 'password', configured: false, signedIn: false });
});

test('login: wrong password, foreign origin, wrong type and too many attempts are refused', async () => {
  assert.equal((await app.fetch(post('/api/auth/login', { password: 'nope' }, { origin: 'https://evil.example' }), env())).status, 403);
  assert.equal((await app.fetch(new Request(origin + '/api/auth/login', { method: 'POST', headers: { origin, 'content-type': 'text/plain' }, body: '{}' }), env())).status, 415);
  for (let i = 0; i < 8; i++) {
    const r = await app.fetch(post('/api/auth/login', { password: 'wrong password ' + i }), env());
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('set-cookie'), null);
  }
  // The ninth try is blocked even with the right password; another address is not.
  assert.equal((await app.fetch(post('/api/auth/login', { password: env().OWNER_PASSWORD }), env())).status, 429);
  assert.equal((await app.fetch(post('/api/auth/login', { password: env().OWNER_PASSWORD }, { 'cf-connecting-ip': '198.51.100.1' }), env())).status, 200);
});

test('login sets a Lax HttpOnly cookie that opens the page, app.js and the API', async () => {
  const r = await app.fetch(post('/api/auth/login', { password: env().OWNER_PASSWORD }), env());
  assert.equal(r.status, 200);
  const raw = r.headers.get('set-cookie');
  assert.match(raw, /^__Host-bs_session=v1\.\d+\.[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/);
  const cookie = cookieOf(r);
  const page = await (await app.fetch(get('/', { cookie }), env())).text();
  assert.equal(page, globalThis.HTML);
  assert.equal((await app.fetch(get('/app.js', { cookie }), env())).status, 200);
  const status = await (await app.fetch(get('/api/ai/status', { cookie }), env())).json();
  assert.equal(status.auth, 'password');
  assert.deepEqual(await (await app.fetch(get('/api/auth/status', { cookie }), env())).json(), { mode: 'password', configured: true, signedIn: true });
});

test('a tampered, foreign or old-password cookie does not open anything', async () => {
  const cookie = await signIn();
  const [name, value] = cookie.split('=');
  const parts = value.split('.');
  const tampered = name + '=' + parts[0] + '.' + (Number(parts[1]) + 1000) + '.' + parts[2];
  assert.equal((await app.fetch(get('/api/ai/status', { cookie: tampered }), env())).status, 401);
  assert.equal((await app.fetch(get('/api/ai/status', { cookie }), env({ KEY_ENCRYPTION_SECRET: 'z'.repeat(48) }))).status, 401);
  assert.equal((await app.fetch(get('/api/ai/status', { cookie }), env({ OWNER_PASSWORD: 'a brand new password' }))).status, 401);
  assert.equal((await app.fetch(get('/api/ai/status', { cookie: 'bs_session=' + value }), env())).status, 401);
});

test('logout clears the cookie; host mode keeps the Sites behaviour', async () => {
  const cookie = await signIn();
  const out = await app.fetch(post('/api/auth/logout', {}, { cookie }), env());
  assert.equal(out.status, 200);
  assert.match(out.headers.get('set-cookie'), /^__Host-bs_session=; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=0$/);
  // Without AUTH_MODE the Sites identity header still works and /api/auth is not offered.
  const sites = await app.fetch(get('/api/ai/status', { 'oai-authenticated-user-id': 'owner' }), {});
  assert.equal(sites.status, 200);
  assert.equal((await sites.json()).auth, 'host');
  assert.equal((await app.fetch(post('/api/auth/login', { password: 'x' }), {})).status, 404);
});

test('a mistyped AUTH_MODE or a lone OWNER_PASSWORD still fails closed', async () => {
  // A password typed into AUTH_MODE by mistake must not fall back to trusting the forgeable header.
  for (const e of [{ AUTH_MODE: 'not-the-word-password' }, { OWNER_PASSWORD: 'correct horse battery' }]) {
    const page = await app.fetch(get('/', { 'oai-authenticated-user-id': 'owner' }), e);
    assert.doesNotMatch(await page.text(), /app\.js/);
    assert.equal((await app.fetch(get('/app.js', { 'oai-authenticated-user-id': 'owner' }), e)).status, 401);
    assert.equal((await app.fetch(get('/api/ai/status', { 'oai-authenticated-user-id': 'owner' }), e)).status, 401);
  }
});
