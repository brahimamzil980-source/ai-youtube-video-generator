// Remote MCP server and its OAuth (worker/mcp.js). No provider is called for real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import app from '../worker/index.js';
import { _authFailures } from '../worker/auth.js';
import { mockD1 } from './mock-bindings.mjs';

globalThis.HTML = '<!DOCTYPE html><title>app</title><script src="app.js"></script>';
globalThis.APP_JS = 'console.log(1)';

const origin = 'https://brahim-studio.example.workers.dev';
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback';
const OPENAI_KEY = 'sk-proj-TESTKEY1234567890abcdefWXYZ';
const makeEnv = (extra = {}) => ({ AUTH_MODE: 'password', OWNER_PASSWORD: 'correct horse battery', KEY_ENCRYPTION_SECRET: 'k'.repeat(48), DB: mockD1(), ...extra });
const req = (path, { method = 'GET', headers = {}, body } = {}) => new Request(origin + path, { method, headers, body });
const b64url = (buf) => Buffer.from(buf).toString('base64url');

async function signIn(env) {
  const r = await app.fetch(req('/api/auth/login', { method: 'POST', headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' }, body: JSON.stringify({ password: env.OWNER_PASSWORD }) }), env);
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}

async function registerClient(env, uris = [CLAUDE]) {
  const r = await app.fetch(req('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: uris, token_endpoint_auth_method: 'none' }) }), env);
  return { status: r.status, data: await r.json() };
}

function pkce() {
  const verifier = b64url(Buffer.from('v'.repeat(48)));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}

function authorizeParams(clientId, challenge, redirect = CLAUDE, extra = {}) {
  return new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'st-123', scope: 'studio', resource: origin + '/mcp', ...extra });
}

async function approve(env, cookie, params, decision = 'allow') {
  const form = new URLSearchParams(params);
  form.set('decision', decision);
  return app.fetch(req('/oauth/authorize', { method: 'POST', headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() }), env);
}

async function tokenCall(env, fields) {
  const r = await app.fetch(req('/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() }), env);
  return { status: r.status, data: await r.json(), headers: r.headers };
}

// Full flow: register, sign in, approve, exchange the code. Returns the tokens.
async function connect(env) {
  const { data: client } = await registerClient(env);
  const cookie = await signIn(env);
  const { verifier, challenge } = pkce();
  const r = await approve(env, cookie, authorizeParams(client.client_id, challenge));
  assert.equal(r.status, 302);
  const code = new URL(r.headers.get('location')).searchParams.get('code');
  const t = await tokenCall(env, { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: client.client_id, redirect_uri: CLAUDE });
  assert.equal(t.status, 200);
  return { ...t.data, clientId: client.client_id, cookie };
}

async function mcp(env, accessToken, message, headers = {}) {
  const r = await app.fetch(req('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(accessToken ? { authorization: 'Bearer ' + accessToken } : {}), ...headers }, body: JSON.stringify(message) }), env);
  return { status: r.status, headers: r.headers, data: r.status === 202 ? null : await r.json() };
}

test.beforeEach(() => _authFailures.clear());

test('the MCP server exists only with owner sign-in configured', async () => {
  for (const env of [{}, { DB: mockD1() }, makeEnv({ OWNER_PASSWORD: undefined }), makeEnv({ OWNER_PASSWORD: 'short' }), makeEnv({ DB: undefined })]) {
    for (const path of ['/mcp', '/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server', '/oauth/authorize']) {
      assert.equal((await app.fetch(req(path), env)).status, 404, path);
    }
  }
});

test('discovery documents and the 401 that starts sign-in', async () => {
  const env = makeEnv();
  const prm = await (await app.fetch(req('/.well-known/oauth-protected-resource/mcp'), env)).json();
  assert.equal(prm.resource, origin + '/mcp');
  assert.deepEqual(prm.authorization_servers, [origin]);
  const as = await (await app.fetch(req('/.well-known/oauth-authorization-server'), env)).json();
  assert.equal(as.issuer, origin);
  assert.equal(as.registration_endpoint, origin + '/oauth/register');
  assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(as.token_endpoint_auth_methods_supported, ['none']);
  const r = await mcp(env, null, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate'), /^Bearer resource_metadata="https:\/\/brahim-studio\.example\.workers\.dev\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.equal((await mcp(env, 'x'.repeat(43), { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401);
});

test('registration accepts only Claude callbacks', async () => {
  const env = makeEnv();
  assert.equal((await registerClient(env, ['https://evil.example/cb'])).status, 400);
  assert.equal((await registerClient(env, ['http://localhost:3000/other'])).status, 400);
  const ok = await registerClient(env, ['https://evil.example/cb', CLAUDE]);
  assert.equal(ok.status, 201);
  assert.deepEqual(ok.data.redirect_uris, [CLAUDE]);
  assert.equal(ok.data.token_endpoint_auth_method, 'none');
  assert.match(ok.data.client_id, /^bsc\./);
  // A client_id that was not signed here is refused.
  const forged = ok.data.client_id.slice(0, -4) + 'AAAA';
  const page = await app.fetch(req('/oauth/authorize?' + authorizeParams(forged, pkce().challenge)), env);
  assert.equal(page.status, 400);
});

test('authorize: sign-in first, then a consent page naming the return host', async () => {
  const env = makeEnv();
  const { data: client } = await registerClient(env);
  const params = authorizeParams(client.client_id, pkce().challenge);
  const login = await app.fetch(req('/oauth/authorize?' + params), env);
  assert.equal(login.status, 200);
  assert.match(await login.text(), /id="f"/);
  const cookie = await signIn(env);
  const consent = await app.fetch(req('/oauth/authorize?' + params, { headers: { cookie } }), env);
  assert.equal(consent.headers.get('x-frame-options'), 'DENY');
  const html = await consent.text();
  assert.match(html, /claude\.ai/);
  assert.match(html, /name="code_challenge"/);
  for (const bad of [{ redirect_uri: 'https://claude.ai/other' }, { code_challenge_method: 'plain' }, { code_challenge: 'short' }, { resource: 'https://other.example/mcp' }, { response_type: 'token' }]) {
    const r = await app.fetch(req('/oauth/authorize?' + authorizeParams(client.client_id, pkce().challenge, CLAUDE, bad), { headers: { cookie } }), env);
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});

test('approving needs the owner session, same origin, and redirects with a code', async () => {
  const env = makeEnv();
  const { data: client } = await registerClient(env);
  const cookie = await signIn(env);
  const params = authorizeParams(client.client_id, pkce().challenge);
  const foreign = await app.fetch(req('/oauth/authorize', { method: 'POST', headers: { origin: 'https://evil.example', cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: params.toString() + '&decision=allow' }), env);
  assert.equal(foreign.status, 403);
  assert.equal((await approve(env, '', params)).status, 401);
  const denied = new URL((await approve(env, cookie, params, 'deny')).headers.get('location'));
  assert.equal(denied.searchParams.get('error'), 'access_denied');
  assert.equal(denied.searchParams.get('state'), 'st-123');
  const ok = await approve(env, cookie, params);
  const loc = new URL(ok.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, CLAUDE);
  assert.equal(loc.searchParams.get('state'), 'st-123');
  assert.equal(loc.searchParams.get('iss'), origin);
  assert.match(loc.searchParams.get('code'), /^[A-Za-z0-9_-]{43}$/);
});

test('token: PKCE, one-time codes, rotating refresh tokens', async () => {
  const env = makeEnv();
  const { data: client } = await registerClient(env);
  const cookie = await signIn(env);
  const { verifier, challenge } = pkce();
  const code = new URL((await approve(env, cookie, authorizeParams(client.client_id, challenge))).headers.get('location')).searchParams.get('code');
  const base = { grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: CLAUDE };
  // Nothing readable is stored: only HMACs of the code.
  const stored = await env.DB.prepare('SELECT hash FROM oauth_codes').bind().first();
  assert.notEqual(stored.hash, code);
  assert.equal((await tokenCall(env, { ...base, code_verifier: 'w'.repeat(64) })).data.error, 'invalid_grant');
  // The wrong verifier above used the code up.
  assert.equal((await tokenCall(env, { ...base, code_verifier: verifier })).data.error, 'invalid_grant');

  const t = await connect(env);
  assert.equal(t.token_type, 'Bearer');
  assert.equal(t.expires_in, 3600);
  const refreshed = await tokenCall(env, { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: t.clientId });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.headers.get('cache-control'), 'no-store');
  assert.notEqual(refreshed.data.refresh_token, t.refresh_token);
  assert.equal((await tokenCall(env, { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: t.clientId })).data.error, 'invalid_grant');
  assert.equal((await tokenCall(env, { grant_type: 'refresh_token', refresh_token: refreshed.data.refresh_token, client_id: 'bsc.nope.' + 'A'.repeat(32) })).status, 401);
  assert.equal((await mcp(env, refreshed.data.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 200);
});

test('Claude Code loopback redirects match on any port', async () => {
  const env = makeEnv();
  const { data: client } = await registerClient(env, ['http://localhost/callback', 'http://127.0.0.1/callback']);
  const cookie = await signIn(env);
  const params = authorizeParams(client.client_id, pkce().challenge, 'http://localhost:5173/callback');
  const page = await (await app.fetch(req('/oauth/authorize?' + params, { headers: { cookie } }), env)).text();
  assert.match(page, /class="warn"/);
  const loc = new URL((await approve(env, cookie, params)).headers.get('location'));
  assert.equal(loc.origin, 'http://localhost:5173');
  assert.equal((await app.fetch(req('/oauth/authorize?' + authorizeParams(client.client_id, pkce().challenge, 'http://evil.example:5173/callback'), { headers: { cookie } }), env)).status, 400);
});

test('MCP: initialize, tools, notifications and errors', async () => {
  const env = makeEnv({ OPENAI_API_KEY: OPENAI_KEY });
  const { access_token: at } = await connect(env);
  const init = await mcp(env, at, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude', version: '1' } } });
  assert.equal(init.data.result.protocolVersion, '2025-06-18');
  assert.equal(init.data.result.serverInfo.name, 'brahim-studio');
  assert.equal((await mcp(env, at, { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).data.result.protocolVersion, '2025-06-18');
  assert.equal((await mcp(env, at, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);

  const tools = (await mcp(env, at, { jsonrpc: '2.0', id: 3, method: 'tools/list' })).data.result.tools;
  assert.deepEqual(tools.map((t) => t.name), ['studio_status', 'youtube_channel', 'youtube_search', 'youtube_video_stats', 'run_content_skill', 'write_text', 'generate_image']);
  assert.ok(tools.find((t) => t.name === 'write_text').inputSchema.properties.task.enum.includes('script'));
  for (const t of tools.filter((t) => ['run_content_skill', 'write_text', 'generate_image'].includes(t.name))) {
    assert.equal(t.annotations.readOnlyHint, false, t.name);
    assert.match(t.description, /PAID/, t.name);
  }

  const status = await mcp(env, at, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'studio_status', arguments: {} } });
  const text = status.data.result.content[0].text;
  assert.equal(JSON.parse(text).providers.openai.configured, true);
  assert.ok(!text.includes(OPENAI_KEY));
  // A missing key comes back as a tool error, not a protocol error.
  const yt = await mcp(env, at, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'youtube_video_stats', arguments: { ids: ['jNQXAC9IVRw'] } } });
  assert.equal(yt.data.result.isError, true);
  assert.equal((await mcp(env, at, { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'nope', arguments: {} } })).data.error.code, -32602);
  assert.equal((await mcp(env, at, { jsonrpc: '2.0', id: 7, method: 'nope' })).data.error.code, -32601);
  assert.equal((await mcp(env, at, { jsonrpc: '2.0', id: 8, method: 'ping' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await mcp(env, at, { jsonrpc: '2.0', id: 9, method: 'ping' }, { origin: 'https://claude.ai' })).status, 200);
  const get = await app.fetch(req('/mcp', { headers: { authorization: 'Bearer ' + at } }), env);
  assert.equal(get.status, 405);
});

test('MCP generate_image returns the picture and uses the saved key', async () => {
  const env = makeEnv({ OPENAI_API_KEY: OPENAI_KEY });
  const { access_token: at } = await connect(env);
  const old = global.fetch;
  let sent;
  global.fetch = async (url, init) => {
    sent = { url: String(url), auth: init.headers.authorization || init.headers.Authorization, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ data: [{ b64_json: 'A'.repeat(200) }] }), { headers: { 'content-type': 'application/json' } });
  };
  try {
    const r = await mcp(env, at, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'generate_image', arguments: { prompt: 'Drew counts coins at a kitchen table' } } });
    const [image, note] = r.data.result.content;
    assert.equal(image.type, 'image');
    assert.equal(image.mimeType, 'image/jpeg');
    assert.equal(image.data, 'A'.repeat(200));
    assert.equal(note.type, 'text');
    assert.match(sent.url, /\/images\/generations$/);
    assert.equal(sent.auth, 'Bearer ' + OPENAI_KEY);
    assert.equal(sent.body.size, '1536x1024');
    assert.equal(sent.body.quality, 'medium');
  } finally { global.fetch = old; }
});

test('a new password or "Disconnect" ends every Claude connection', async () => {
  const env = makeEnv();
  const t = await connect(env);
  const list = await (await app.fetch(req('/api/mcp/connections', { headers: { cookie: t.cookie } }), env)).json();
  assert.deepEqual(list, { enabled: true, url: origin + '/mcp', active: 1 });
  assert.equal((await app.fetch(req('/api/mcp/connections'), env)).status, 401);
  // Same database, new password: the stored HMACs no longer match.
  assert.equal((await mcp({ ...env, OWNER_PASSWORD: 'another long password' }, t.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401);
  assert.equal((await app.fetch(req('/api/mcp/connections', { method: 'DELETE', headers: { cookie: t.cookie, origin: 'https://evil.example' } }), env)).status, 403);
  const off = await app.fetch(req('/api/mcp/connections', { method: 'DELETE', headers: { cookie: t.cookie, origin } }), env);
  assert.equal(off.status, 200);
  assert.equal((await mcp(env, t.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401);
  assert.equal((await tokenCall(env, { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: t.clientId })).data.error, 'invalid_grant');
});

test('consent pages keep their origin, and "Origin: null" needs Sec-Fetch-Site same-origin', async () => {
  const env = makeEnv();
  const { data: client } = await registerClient(env);
  const params = authorizeParams(client.client_id, pkce().challenge);
  // With Referrer-Policy no-referrer, browsers send "Origin: null" on the consent POST.
  assert.equal((await app.fetch(req('/oauth/authorize?' + params), env)).headers.get('referrer-policy'), 'same-origin');
  const cookie = await signIn(env);
  assert.equal((await app.fetch(req('/oauth/authorize?' + params, { headers: { cookie } }), env)).headers.get('referrer-policy'), 'same-origin');
  const post = (headers) => app.fetch(req('/oauth/authorize', { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: params.toString() + '&decision=allow' }), env);
  assert.equal((await post({ origin: 'null' })).status, 403);
  assert.equal((await post({})).status, 403);
  assert.equal((await post({ origin: 'null', 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post({ origin: 'null', 'sec-fetch-site': 'same-origin' })).status, 302);
  assert.equal((await post({ 'sec-fetch-site': 'same-origin' })).status, 302);
  assert.equal((await post({ origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' })).status, 403);
});
