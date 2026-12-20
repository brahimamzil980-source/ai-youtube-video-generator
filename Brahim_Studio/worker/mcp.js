// Remote MCP server, so the owner can use Brahim Studio from Claude (custom connector).
//
// Only with owner sign-in (AUTH_MODE=password and a configured OWNER_PASSWORD); otherwise
// every path here answers 404. Claude connects with OAuth 2.1, served by this Worker:
// - discovery: /.well-known/oauth-protected-resource[/mcp] and
//   /.well-known/oauth-authorization-server;
// - /oauth/register: Dynamic Client Registration (public clients, PKCE). Nothing is stored:
//   the client_id is a signed list of redirect URIs, and only Claude's callbacks are
//   accepted (https://claude.ai|claude.com/api/mcp/auth_callback, and Claude Code's
//   loopback http://localhost|127.0.0.1:<any port>/callback);
// - /oauth/authorize: the owner signs in with OWNER_PASSWORD (same session as the app) and
//   approves on a consent page that names where the approval is sent;
// - /oauth/token: one-time codes with S256 PKCE; access tokens last 1 hour, refresh tokens
//   30 days and rotate on use. Tokens are stored in D1 only as an HMAC keyed by
//   KEY_ENCRYPTION_SECRET and the password, so changing OWNER_PASSWORD disconnects Claude;
//   "Disconnect" in Settings does it too (/api/mcp/connections).
// /mcp is the Streamable HTTP endpoint (JSON responses, no SSE). Its tools call the same
// route handlers as the app, with the owner's saved keys and the same rate limits. Paid
// tools say so and are not marked read-only, so Claude asks before using them.
//
// This file has no imports: worker/index.js passes in what it needs (see `deps`).

const MCP_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MCP_BODY_LIMIT = 64 * 1024;
const OAUTH_ACCESS_SECONDS = 3600;
const OAUTH_REFRESH_SECONDS = 30 * 24 * 3600;
const OAUTH_CODE_SECONDS = 300;
const OAUTH_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS oauth_codes (hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL, exp INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS oauth_tokens (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, grant_id TEXT NOT NULL, client_id TEXT NOT NULL, exp INTEGER NOT NULL)',
];
const MCP_HOSTED_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const MCP_ALLOWED_ORIGINS = ['https://claude.ai', 'https://claude.com'];

const mcpEnc = new TextEncoder();
const mcpB64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const mcpFromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const mcpRandom = (n = 32) => mcpB64url(crypto.getRandomValues(new Uint8Array(n)));
const mcpEscape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oauthSchemaReady = new WeakMap();

function mcpEnabled(env, deps) {
  return deps.passwordMode(env) && deps.authConfigured(env) && !!env.DB;
}

function ensureOAuthSchema(env) {
  if (!oauthSchemaReady.has(env.DB)) {
    const ready = env.DB.batch(OAUTH_SCHEMA.map((sql) => env.DB.prepare(sql))).catch((e) => { oauthSchemaReady.delete(env.DB); throw e; });
    oauthSchemaReady.set(env.DB, ready);
  }
  return oauthSchemaReady.get(env.DB);
}

async function mcpSign(key, text) {
  return mcpB64url(await crypto.subtle.sign('HMAC', key, mcpEnc.encode(text)));
}

// Stored form of a token or code: HMAC keyed by the secret and the password.
async function oauthHash(env, deps, value) {
  return mcpSign(await deps.derivedHmacKey(env, 'oauth-token', true), value);
}

// ---- Redirect URIs and clients ------------------------------------------------

function loopbackRedirect(uri) {
  let u;
  try { u = new URL(uri); } catch { return null; }
  if (u.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(u.hostname) || u.pathname !== '/callback' || u.search || u.hash || u.username || u.password) return null;
  return u;
}

function allowedRedirect(uri) {
  return typeof uri === 'string' && uri.length <= 200 && (MCP_HOSTED_CALLBACKS.includes(uri) || !!loopbackRedirect(uri));
}

// Exact match, except that a loopback redirect may use any port (RFC 8252 7.3).
function redirectMatches(registered, requested) {
  if (registered === requested) return true;
  const a = loopbackRedirect(registered);
  const b = loopbackRedirect(requested);
  return !!(a && b && a.hostname === b.hostname);
}

async function makeClientId(env, deps, redirectUris, name) {
  const body = mcpB64url(mcpEnc.encode(JSON.stringify({ r: redirectUris, n: name })));
  return 'bsc.' + body + '.' + (await mcpSign(await deps.derivedHmacKey(env, 'oauth-client', false), 'client:' + body)).slice(0, 32);
}

async function readClient(env, deps, clientId) {
  const m = /^bsc\.([A-Za-z0-9_-]{10,1400})\.([A-Za-z0-9_-]{32})$/.exec(typeof clientId === 'string' ? clientId : '');
  if (!m) return null;
  const expected = (await mcpSign(await deps.derivedHmacKey(env, 'oauth-client', false), 'client:' + m[1])).slice(0, 32);
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= expected.charCodeAt(i) ^ m[2].charCodeAt(i);
  if (diff) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(mcpFromB64url(m[1])));
    if (!Array.isArray(data.r) || !data.r.length || !data.r.every(allowedRedirect)) return null;
    return { id: clientId, redirectUris: data.r, name: typeof data.n === 'string' ? data.n : '' };
  } catch {
    return null;
  }
}

// ---- Discovery and registration ---------------------------------------------------

function protectedResource(origin) {
  return { resource: origin + '/mcp', authorization_servers: [origin], bearer_methods_supported: ['header'], scopes_supported: ['studio'], resource_name: 'Brahim Studio' };
}

function authorizationServer(origin) {
  return {
    issuer: origin,
    authorization_endpoint: origin + '/oauth/authorize',
    token_endpoint: origin + '/oauth/token',
    registration_endpoint: origin + '/oauth/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['studio'],
  };
}

async function register(request, env, deps) {
  const h = deps.h;
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return h.json({ error: 'invalid_client_metadata', error_description: 'Send JSON.' }, 400);
  let body;
  try { body = await h.readLimited(request, 8192); } catch { return h.json({ error: 'invalid_client_metadata', error_description: 'Invalid or too large body.' }, 400); }
  const uris = Array.isArray(body?.redirect_uris) ? [...new Set(body.redirect_uris)] : [];
  if (!uris.length || uris.length > 5) return h.json({ error: 'invalid_redirect_uri', error_description: 'Send 1 to 5 redirect_uris.' }, 400);
  const accepted = uris.filter(allowedRedirect);
  if (!accepted.length) return h.json({ error: 'invalid_redirect_uri', error_description: 'Only Claude callbacks are accepted by this private server.' }, 400);
  const name = typeof body.client_name === 'string' ? body.client_name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) : '';
  const clientId = await makeClientId(env, deps, accepted, name);
  return h.json({
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name || undefined,
    redirect_uris: accepted,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: 'studio',
  }, 201);
}

// ---- Authorization (owner consent) -------------------------------------------------

async function authorizeRequest(env, deps, params, origin) {
  const client = await readClient(env, deps, params.get('client_id'));
  if (!client) return { error: 'This connection request is not valid (unknown client). Start again from Claude.' };
  const redirectUri = params.get('redirect_uri') || (client.redirectUris.length === 1 && !loopbackRedirect(client.redirectUris[0]) ? client.redirectUris[0] : '');
  if (!redirectUri || !client.redirectUris.some((r) => redirectMatches(r, redirectUri))) return { error: 'The return address of this request is not allowed.' };
  if (params.get('response_type') !== 'code') return { error: 'Unsupported response_type.' };
  const challenge = params.get('code_challenge') || '';
  if (params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return { error: 'PKCE (S256) is required.' };
  const resource = params.get('resource');
  if (resource && ![origin + '/mcp', origin + '/mcp/', origin, origin + '/'].includes(resource)) return { error: 'This request is for another server.' };
  const state = params.get('state') || '';
  if (state.length > 1000) return { error: 'state is too long.' };
  return { client, redirectUri, challenge, state, scope: (params.get('scope') || 'studio').slice(0, 200) };
}

function oauthPage(title, inner) {
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${mcpEscape(title)}</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.6 system-ui,sans-serif;background:light-dark(#f6f3ec,#15130f);color:light-dark(#1b1a17,#f1ede4)}main{width:min(92vw,440px)}h1{font-size:26px;margin:0 0 12px}ul{padding-inline-start:20px}form{display:flex;gap:10px;margin-top:18px}button{font:inherit;font-size:16px;padding:12px 18px;border-radius:10px;border:1px solid #8886;min-height:44px;background:transparent;color:inherit}button.allow{background:#1f6f4a;color:#fff;border:0}.host{direction:ltr;unicode-bidi:isolate;font-weight:700}.warn{color:#b45309}</style></head>
<body><main>${inner}</main></body></html>`;
}

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    // same-origin, not no-referrer: with no-referrer, browsers send "Origin: null" on the
    // consent form POST and on the sign-in fetch, and both would be refused.
    headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" },
  });
}

function consentPage(req, params) {
  const host = req.redirectUri.startsWith('https://') ? new URL(req.redirectUri).host : new URL(req.redirectUri).host + ' (هذا الجهاز)';
  const loopback = !!loopbackRedirect(req.redirectUri);
  const hidden = [...params.entries()].filter(([k]) => ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'].includes(k))
    .map(([k, v]) => `<input type="hidden" name="${mcpEscape(k)}" value="${mcpEscape(v)}">`).join('');
  const name = req.client.name ? ' (<span class="host">' + mcpEscape(req.client.name) + '</span>)' : '';
  return oauthPage('Brahim Studio — ربط Claude', `<h1>ربط Claude بـ Brahim Studio</h1>
<p>تطبيق${name} يطلب استعمال Brahim Studio باسمك. الموافقة غادي ترجع لـ <span class="host">${mcpEscape(host)}</span>.</p>
${loopback ? '<p class="warn">هاد الطلب غادي يرجع لبرنامج على هاد الجهاز (Claude Code). وافق غير إلا كنت نتا اللي بديتي الربط دابا.</p>' : ''}
<p>غادي يقدر:</p><ul><li>يشوف حالة التطبيق (بلا المفاتيح).</li><li>يبحث فـ YouTube بمفتاحك (الحصة المجانية).</li><li>يكتب ويصاوب صور بمفتاح OpenAI ديالك: <b>هادشي كيخلص من الرصيد</b>، وClaude كيسولك قبل.</li></ul>
<p>تقدر تقطع الربط من «الاتصال والبيانات» ولا بتبديل كلمة السر.</p>
<form method="post" action="/oauth/authorize">${hidden}<button class="allow" name="decision" value="allow">موافق</button><button name="decision" value="deny">لا</button></form>`);
}

function redirectWith(uri, values) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(values)) if (v) u.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { location: u.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}

// The consent POST must come from this site's own page. Origin is checked when the browser
// gives one; when it says "null" or nothing, Sec-Fetch-Site (set by the browser, not by
// pages) must say same-origin.
function sameOriginPost(request, url) {
  const origin = request.headers.get('origin');
  if (origin && origin !== 'null') return origin === url.origin;
  return request.headers.get('sec-fetch-site') === 'same-origin';
}

async function authorize(request, env, url, deps) {
  const signedIn = await deps.sessionUser(request, env);
  if (request.method === 'GET') {
    const req = await authorizeRequest(env, deps, url.searchParams, url.origin);
    if (req.error) return htmlResponse(oauthPage('Brahim Studio', '<h1>طلب غير صالح</h1><p>' + mcpEscape(req.error) + '</p>'), 400);
    // Not signed in: the sign-in page reloads this same address after a correct password.
    if (!signedIn) return htmlResponse(deps.loginPage(env));
    return htmlResponse(consentPage(req, url.searchParams));
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!sameOriginPost(request, url)) return htmlResponse(oauthPage('Brahim Studio', '<h1>طلب مرفوض</h1><p>Origin not allowed.</p>'), 403);
  if (!signedIn) return htmlResponse(deps.loginPage(env), 401);
  if (!(request.headers.get('content-type') || '').startsWith('application/x-www-form-urlencoded')) return new Response('Unsupported form', { status: 415 });
  let params;
  try { params = new URLSearchParams(new TextDecoder().decode(await readRaw(request, 16384))); } catch { return new Response('Bad request', { status: 400 }); }
  const req = await authorizeRequest(env, deps, params, url.origin);
  if (req.error) return htmlResponse(oauthPage('Brahim Studio', '<h1>طلب غير صالح</h1><p>' + mcpEscape(req.error) + '</p>'), 400);
  if (params.get('decision') !== 'allow') return redirectWith(req.redirectUri, { error: 'access_denied', state: req.state, iss: url.origin });
  await ensureOAuthSchema(env);
  const code = mcpRandom();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM oauth_codes WHERE exp < ?').bind(now),
    env.DB.prepare('INSERT INTO oauth_codes (hash, client_id, redirect_uri, challenge, exp) VALUES (?, ?, ?, ?, ?)').bind(await oauthHash(env, deps, code), req.client.id, req.redirectUri, req.challenge, now + OAUTH_CODE_SECONDS * 1000),
  ]);
  return redirectWith(req.redirectUri, { code, state: req.state, iss: url.origin });
}

async function readRaw(request, maxBytes) {
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.length > maxBytes) throw Error('size');
  return buf;
}

// ---- Token endpoint ----------------------------------------------------------------

async function issueTokens(env, deps, grantId, clientId) {
  const access = mcpRandom();
  const refresh = mcpRandom();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM oauth_tokens WHERE exp < ?').bind(now),
    env.DB.prepare('INSERT INTO oauth_tokens (hash, kind, grant_id, client_id, exp) VALUES (?, ?, ?, ?, ?)').bind(await oauthHash(env, deps, access), 'access', grantId, clientId, now + OAUTH_ACCESS_SECONDS * 1000),
    env.DB.prepare('INSERT INTO oauth_tokens (hash, kind, grant_id, client_id, exp) VALUES (?, ?, ?, ?, ?)').bind(await oauthHash(env, deps, refresh), 'refresh', grantId, clientId, now + OAUTH_REFRESH_SECONDS * 1000),
  ]);
  return { access_token: access, token_type: 'Bearer', expires_in: OAUTH_ACCESS_SECONDS, refresh_token: refresh, scope: 'studio' };
}

async function token(request, env, deps) {
  const noStore = { 'cache-control': 'no-store', pragma: 'no-cache' };
  const out = (data, status = 200) => {
    const r = deps.h.json(data, status);
    for (const [k, v] of Object.entries(noStore)) r.headers.set(k, v);
    return r;
  };
  const type = request.headers.get('content-type') || '';
  let params;
  try {
    const text = new TextDecoder().decode(await readRaw(request, 16384));
    if (type.startsWith('application/x-www-form-urlencoded')) params = new URLSearchParams(text);
    else if (type.startsWith('application/json')) params = new URLSearchParams(Object.entries(JSON.parse(text)).map(([k, v]) => [k, String(v)]));
    else return out({ error: 'invalid_request', error_description: 'Use application/x-www-form-urlencoded.' }, 400);
  } catch {
    return out({ error: 'invalid_request' }, 400);
  }
  let clientId = params.get('client_id') || '';
  const basic = /^Basic\s+([A-Za-z0-9+/=]+)$/.exec(request.headers.get('authorization') || '');
  if (!clientId && basic) {
    try { clientId = decodeURIComponent(atob(basic[1]).split(':')[0]); } catch {}
  }
  const client = await readClient(env, deps, clientId);
  if (!client) return out({ error: 'invalid_client' }, 401);
  await ensureOAuthSchema(env);
  const grant = params.get('grant_type');

  if (grant === 'authorization_code') {
    const code = params.get('code') || '';
    const verifier = params.get('code_verifier') || '';
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return out({ error: 'invalid_grant' }, 400);
    const row = await env.DB.prepare('DELETE FROM oauth_codes WHERE hash = ? RETURNING client_id, redirect_uri, challenge, exp').bind(await oauthHash(env, deps, code)).first();
    const challenge = mcpB64url(await crypto.subtle.digest('SHA-256', mcpEnc.encode(verifier)));
    const redirectUri = params.get('redirect_uri');
    if (!row || row.exp <= Date.now() || row.client_id !== client.id || (redirectUri && redirectUri !== row.redirect_uri) || row.challenge !== challenge) return out({ error: 'invalid_grant' }, 400);
    return out(await issueTokens(env, deps, mcpRandom(16), client.id));
  }
  if (grant === 'refresh_token') {
    const refresh = params.get('refresh_token') || '';
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(refresh)) return out({ error: 'invalid_grant' }, 400);
    const row = await env.DB.prepare("DELETE FROM oauth_tokens WHERE hash = ? AND kind = 'refresh' RETURNING grant_id, client_id, exp").bind(await oauthHash(env, deps, refresh)).first();
    if (!row || row.exp <= Date.now() || row.client_id !== client.id) return out({ error: 'invalid_grant' }, 400);
    return out(await issueTokens(env, deps, row.grant_id, client.id));
  }
  return out({ error: 'unsupported_grant_type' }, 400);
}

async function bearerOk(request, env, deps) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(request.headers.get('authorization') || '');
  if (!m) return false;
  await ensureOAuthSchema(env);
  const row = await env.DB.prepare("SELECT exp FROM oauth_tokens WHERE hash = ? AND kind = 'access'").bind(await oauthHash(env, deps, m[1])).first();
  return !!row && row.exp > Date.now();
}

// ---- Tools ---------------------------------------------------------------------------

const MCP_BRIEF_SCHEMA = {
  type: 'object',
  description: 'The video brief. Defaults: brand "Origins Drawn", language "en", goal "reach", platforms ["youtube"] for long and ["shorts","tiktok","instagram"] for short, seconds 480 for long and 45 for short.',
  properties: {
    idea: { type: 'string', maxLength: 6000, description: 'The video idea or topic.' },
    format: { type: 'string', enum: ['long', 'short'], description: 'long = 16:9 YouTube video, short = 9:16 Shorts/TikTok/Reels.' },
    brand: { type: 'string', enum: ['Origins Drawn', 'Little Hearts', 'مشروع شخصي'] },
    seconds: { type: 'integer', minimum: 15, maximum: 900 },
    language: { type: 'string', enum: ['en', 'ar', 'fr'] },
    goal: { type: 'string', enum: ['reach', 'subscribers', 'engagement', 'saves', 'traffic', 'sales'] },
    platforms: { type: 'array', items: { type: 'string', enum: ['youtube', 'shorts', 'tiktok', 'instagram', 'facebook', 'x', 'linkedin'] }, minItems: 1 },
    audience: { type: 'string', maxLength: 500 },
    character: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name', 'description'] },
    learnings: { type: 'string', maxLength: 2500, description: 'What worked or failed on past videos.' },
  },
  required: ['idea', 'format'],
};

const MCP_PAID = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const MCP_FREE = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const MCP_TOOLS = [
  {
    name: 'studio_status',
    title: 'Studio status',
    description: 'Which providers and keys are configured in Brahim Studio (never the keys themselves), the models in use and the temporary rate limits. Free.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { ...MCP_FREE, title: 'Studio status', openWorldHint: false },
  },
  {
    name: 'youtube_channel',
    title: 'Scan a YouTube channel',
    description: "Scan a YouTube channel (the owner's \"Origins Drawn\" or a competitor): channel statistics and its latest uploads with views, likes, comments and duration. Uses the owner's YouTube Data API key: about 3 quota units, or 100 when the channel is found by name. Free (daily quota 10,000).",
    inputSchema: { type: 'object', properties: { query: { type: 'string', maxLength: 200, description: 'Channel URL, @handle or channel ID (UC…).' }, max: { type: 'integer', minimum: 5, maximum: 50, description: 'Latest uploads to include (default 30).' } }, required: ['query'] },
    annotations: { ...MCP_FREE, title: 'Scan a YouTube channel' },
  },
  {
    name: 'youtube_search',
    title: 'Search YouTube videos',
    description: 'Search recent YouTube videos on a topic with their statistics and the channel size, to spot outliers and trends. 100+ quota units per search (daily quota 10,000). Free.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', maxLength: 150, description: 'Keyword or topic.' },
        days: { type: 'integer', enum: [7, 30, 90, 365], description: 'Published in the last N days (default 30).' },
        duration: { type: 'string', enum: ['any', 'short', 'medium', 'long'], description: 'short < 4 min, medium 4-20 min, long > 20 min.' },
        order: { type: 'string', enum: ['viewCount', 'relevance', 'date'] },
        region: { type: 'string', pattern: '^[A-Z]{2}$', description: 'Country code, e.g. US.' },
        language: { type: 'string', pattern: '^[a-z]{2}$', description: 'Relevance language, e.g. en.' },
      },
      required: ['q'],
    },
    annotations: { ...MCP_FREE, title: 'Search YouTube videos' },
  },
  {
    name: 'youtube_video_stats',
    title: 'YouTube video statistics',
    description: 'Current public statistics of up to 50 YouTube videos by ID. 1 quota unit. Free.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string', pattern: '^[A-Za-z0-9_-]{11}$' }, minItems: 1, maxItems: 50 } }, required: ['ids'] },
    annotations: { ...MCP_FREE, title: 'YouTube video statistics' },
  },
  {
    name: 'run_content_skill',
    title: 'Run a Content Factory skill',
    description: [
      "Runs one Brahim Studio Content Factory skill (the channel's tested house rules for hooks, scripts, thumbnails, metadata) and returns its JSON result.",
      "PAID: spends the owner's OpenAI (or Anthropic) credit. Use it only when the owner asks for it.",
      'context per skill:',
      '- angles: {} — 3 angles and scored hooks.',
      '- script: {scenes: 2-20, hook?: {spoken, onScreenText, visual}, angle?} — full scene-by-scene script with image prompts and the engagement question.',
      '- thumbnail: {title, summary, hook?} — thumbnail concepts and image prompt.',
      '- publish: {title, narration, duration (seconds), hook?, primaryKeyword?, question?, sceneStarts?: [{at, note}]} — titles, description, chapters, tags, captions.',
      '- review: {package} — quality review of a full package (text).',
      '- ideas: {signals, myChannel?} — video ideas from competitor/trend data (text).',
      '- clips: {title, transcript, duration (60-3600), question?, count?: 1-4} — Shorts cut from a long video.',
      '- learn: {videos, previous?} — lessons from published videos\' statistics.',
    ].join('\n'),
    inputSchema: {
      type: 'object',
      properties: {
        skill: { type: 'string', enum: ['angles', 'script', 'thumbnail', 'publish', 'review', 'ideas', 'clips', 'learn'] },
        brief: MCP_BRIEF_SCHEMA,
        context: { type: 'object', description: 'Inputs of this skill (see the description).' },
        provider: { type: 'string', enum: ['openai', 'anthropic'], description: 'Default openai.' },
      },
      required: ['skill', 'brief'],
    },
    annotations: { ...MCP_PAID, title: 'Run a Content Factory skill' },
  },
  {
    name: 'write_text',
    title: 'Write with the studio assistant',
    description: "Short writing task with the studio's writing assistant (brand voice and character rules built in). PAID: spends the owner's OpenAI (or Anthropic) credit. Use it only when the owner asks for it.",
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', enum: [], description: 'Writing task.' },
        prompt: { type: 'string', maxLength: 12000 },
        brand: { type: 'string', enum: ['Origins Drawn', 'Little Hearts', 'مشروع شخصي'], description: 'Default Origins Drawn.' },
        provider: { type: 'string', enum: ['openai', 'anthropic'], description: 'Default openai.' },
      },
      required: ['task', 'prompt'],
    },
    annotations: { ...MCP_PAID, title: 'Write with the studio assistant' },
  },
  {
    name: 'generate_image',
    title: 'Generate an image',
    description: "Generates one image with OpenAI from an English prompt and returns it (JPEG). PAID: spends the owner's OpenAI credit; high quality costs the most. Use it only when the owner asks for it. For Origins Drawn, describe the hand-drawn ink style and the character in the prompt.",
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', maxLength: 8000 },
        ratio: { type: 'string', enum: ['16:9', '9:16', '1:1'], description: 'Default 16:9.' },
        quality: { type: 'string', enum: ['low', 'medium', 'high'], description: 'Default medium.' },
      },
      required: ['prompt'],
    },
    annotations: { ...MCP_PAID, title: 'Generate an image' },
  },
];

function toolList(deps) {
  return MCP_TOOLS.map((t) => (t.name === 'write_text'
    ? { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, task: { ...t.inputSchema.properties.task, enum: deps.textTasks } } } }
    : t));
}

function textResult(data) {
  return { content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] };
}

function errorResult(message) {
  return { content: [{ type: 'text', text: message }], isError: true };
}

async function callRoute(path, body, env, deps) {
  const route = deps.routes[path];
  const filled = await deps.withStoredKeys(env, 'owner');
  if (!deps.takeRateToken('owner', route.kind, filled)) return { error: 'Temporary rate limit reached (it protects the owner\'s credit). Wait a few minutes.' };
  const response = await route.handler(body, filled);
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) return { error: (data && data.error) || 'Request failed (' + response.status + ').' };
  return { data };
}

function withBriefDefaults(b) {
  const brief = b && typeof b === 'object' ? { ...b } : {};
  const short = brief.format === 'short';
  brief.brand ??= 'Origins Drawn';
  brief.language ??= 'en';
  brief.goal ??= 'reach';
  brief.platforms ??= short ? ['shorts', 'tiktok', 'instagram'] : ['youtube'];
  brief.seconds ??= short ? 45 : 480;
  return brief;
}

async function callTool(name, args, env, deps) {
  const a = args && typeof args === 'object' ? args : {};
  if (name === 'studio_status') {
    const s = deps.status(await deps.withStoredKeys(env, 'owner'));
    return textResult({ providers: s.providers, media: s.media, research: s.research, publish: s.publish, limits: s.limits });
  }
  const routes = {
    youtube_channel: ['/api/youtube/channel', () => ({ query: a.query, max: a.max ?? 30 })],
    youtube_search: ['/api/youtube/search', () => ({ q: a.q, days: a.days ?? 30, duration: a.duration ?? 'any', order: a.order ?? 'viewCount', region: a.region ?? '', language: a.language ?? '' })],
    youtube_video_stats: ['/api/youtube/videos', () => ({ ids: a.ids })],
    run_content_skill: ['/api/skills/run', () => ({ provider: a.provider ?? 'openai', skill: a.skill, brief: withBriefDefaults(a.brief), context: a.context ?? {} })],
    write_text: ['/api/ai/generate', () => ({ provider: a.provider ?? 'openai', task: a.task, brand: a.brand ?? 'Origins Drawn', prompt: a.prompt })],
    generate_image: ['/api/image', () => ({ prompt: a.prompt, ratio: a.ratio ?? '16:9', quality: a.quality ?? 'medium', references: [] })],
  };
  const entry = routes[name];
  if (!entry) return null;
  const { data, error } = await callRoute(entry[0], entry[1](), env, deps);
  if (error) return errorResult(error);
  if (name === 'generate_image') {
    return { content: [{ type: 'image', data: data.image, mimeType: data.mime || 'image/jpeg' }, { type: 'text', text: 'Image generated with ' + data.model + '. It is not saved in the app: download it from here if you want to keep it.' }] };
  }
  return textResult(data);
}

// ---- JSON-RPC over Streamable HTTP ------------------------------------------------

const MCP_INSTRUCTIONS = "Brahim Studio is Brahim's private creator app for his YouTube channel \"Origins Drawn\" (money psychology stories in English for a US audience, hand-drawn animation with the character Drew). Its tools use the keys he saved in the app. YouTube research is free (daily quota). run_content_skill, write_text and generate_image spend his OpenAI credit: use them only when he asks. His projects saved in the app's browser storage are not reachable from here, and publishing goes through vidIQ, not through this server.";

async function rpc(message, env, deps) {
  const id = message?.id;
  const isRequest = message && typeof message === 'object' && typeof message.method === 'string' && (typeof id === 'string' || typeof id === 'number');
  if (!isRequest) return null; // notifications and responses get no reply
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const error = (code, msg) => ({ jsonrpc: '2.0', id, error: { code, message: msg } });
  const params = message.params && typeof message.params === 'object' ? message.params : {};
  switch (message.method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return reply({
        protocolVersion: MCP_PROTOCOLS.includes(asked) ? asked : MCP_PROTOCOLS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'brahim-studio', title: 'Brahim Studio', version: '1.0.0' },
        instructions: MCP_INSTRUCTIONS,
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: toolList(deps) });
    case 'tools/call': {
      try {
        const result = await callTool(params.name, params.arguments, env, deps);
        return result ? reply(result) : error(-32602, 'Unknown tool: ' + String(params.name).slice(0, 60));
      } catch {
        return reply(errorResult('The tool failed unexpectedly. Try again.'));
      }
    }
    case 'resources/list':
      return reply({ resources: [] });
    case 'prompts/list':
      return reply({ prompts: [] });
    default:
      return error(-32601, 'Method not found');
  }
}

async function mcpEndpoint(request, env, url, deps) {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin && !MCP_ALLOWED_ORIGINS.includes(origin)) return deps.h.json({ error: 'Origin not allowed.' }, 403);
  if (!(await bearerOk(request, env, deps))) {
    const r = deps.h.json({ error: 'invalid_token', error_description: 'Connect from Claude to sign in.' }, 401);
    r.headers.set('www-authenticate', `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource/mcp", scope="studio"`);
    return r;
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  let body;
  try { body = await deps.h.readLimited(request, MCP_BODY_LIMIT); } catch {
    return deps.h.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }
  if (Array.isArray(body)) {
    const replies = (await Promise.all(body.slice(0, 20).map((m) => rpc(m, env, deps)))).filter(Boolean);
    return replies.length ? deps.h.json(replies) : new Response(null, { status: 202 });
  }
  const reply = await rpc(body, env, deps);
  return reply ? deps.h.json(reply) : new Response(null, { status: 202 });
}

// ---- Entry points --------------------------------------------------------------------

// Handles /mcp, /oauth/* and the OAuth discovery documents. Returns null for other paths.
async function handleMcp(request, env, url, deps) {
  const p = url.pathname;
  const ours = p === '/mcp' || p === '/mcp/' || p.startsWith('/oauth/') || p.startsWith('/.well-known/oauth-');
  if (!ours) return null;
  if (!mcpEnabled(env, deps)) return new Response('Not found', { status: 404 });
  const h = deps.h;
  if (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp') return h.json(protectedResource(url.origin));
  if (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/oauth-authorization-server/mcp') return h.json(authorizationServer(url.origin));
  if (p === '/oauth/register' && request.method === 'POST') return register(request, env, deps);
  if (p === '/oauth/authorize') return authorize(request, env, url, deps);
  if (p === '/oauth/token' && request.method === 'POST') return token(request, env, deps);
  if (p === '/mcp' || p === '/mcp/') return mcpEndpoint(request, env, url, deps);
  return new Response('Not found', { status: 404 });
}

// /api/mcp/connections (signed-in owner): GET how many Claude connections are active;
// DELETE disconnects all of them.
async function handleMcpConnections(request, env, url, deps) {
  if (url.pathname !== '/api/mcp/connections') return null;
  const h = deps.h;
  if (!mcpEnabled(env, deps)) return h.json({ enabled: false, active: 0 });
  await ensureOAuthSchema(env);
  if (request.method === 'GET') {
    const row = await env.DB.prepare("SELECT COUNT(DISTINCT grant_id) AS n FROM oauth_tokens WHERE kind = 'refresh' AND exp > ?").bind(Date.now()).first();
    return h.json({ enabled: true, url: url.origin + '/mcp', active: row?.n || 0 });
  }
  if (request.method !== 'DELETE') return h.fail('طريقة غير مسموحة.', 405);
  if (request.headers.get('origin') !== url.origin) return h.fail('مصدر الطلب غير مسموح.', 403);
  await env.DB.batch([env.DB.prepare('DELETE FROM oauth_tokens'), env.DB.prepare('DELETE FROM oauth_codes')]);
  return h.json({ disconnected: true });
}

export { handleMcp, handleMcpConnections, allowedRedirect, redirectMatches };
