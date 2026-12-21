// Provider API keys entered in the app (Settings), for hosts without a secrets UI.
//
// - Stored server-side only: D1 table `provider_keys`, encrypted with AES-GCM.
// - The encryption key comes from the KEY_ENCRYPTION_SECRET secret when set; otherwise
//   a random 256-bit key is generated once and kept in R2 (separate from the D1 data).
//   With the secret, R2 is not needed (the Cloudflare deploy has D1 only).
// - A key is never returned to the browser: only its source and last 4 characters.
// - A key configured as a server secret (OPENAI_API_KEY / ANTHROPIC_API_KEY) always wins.

const KEY_PROVIDERS = {
  openai: { env: 'OPENAI_API_KEY', pattern: /^sk-[A-Za-z0-9_-]{20,300}$/, testUrl: 'https://api.openai.com/v1/models', headers: (k) => ({ authorization: 'Bearer ' + k }) },
  anthropic: { env: 'ANTHROPIC_API_KEY', pattern: /^sk-ant-[A-Za-z0-9_-]{20,300}$/, testUrl: 'https://api.anthropic.com/v1/models', headers: (k) => ({ 'x-api-key': k, 'anthropic-version': '2026-10-21' }) },
  // YouTube Data API v3 key (public data only). The test reads one public video: 1 quota unit.
  youtube: { env: 'YOUTUBE_API_KEY', pattern: /^AIza[0-9A-Za-z_-]{30,60}$/, testUrl: 'https://www.googleapis.com/youtube/v3/videos?part=id&id=jNQXAC9IVRw', headers: (k) => ({ 'x-goog-api-key': k }) },
  // ElevenLabs narration voices. The test lists the models: free, no characters used.
  elevenlabs: { env: 'ELEVENLABS_API_KEY', pattern: /^(sk_[A-Za-z0-9]{20,200}|[a-f0-9]{32})$/, testUrl: 'https://api.elevenlabs.io/v1/models', headers: (k) => ({ 'xi-api-key': k }) },
};
// Keys of providers the app no longer uses: never read into env, only listed and deletable.
const LEGACY_KEY_PROVIDERS = ['blotato'];
const KEY_SHAPE_ERRORS = {
  openai: 'هذا لا يشبه مفتاح OpenAI (يبدأ بـ sk-).',
  anthropic: 'هذا لا يشبه مفتاح Anthropic (يبدأ بـ sk-ant-).',
  youtube: 'هذا لا يشبه مفتاح YouTube Data API (يبدأ بـ AIza).',
  elevenlabs: 'هذا لا يشبه مفتاح ElevenLabs (يبدأ عادة بـ sk_).',
};
const KEY_SCHEMA = 'CREATE TABLE IF NOT EXISTS provider_keys (owner TEXT NOT NULL, provider TEXT NOT NULL, iv TEXT NOT NULL, data TEXT NOT NULL, last4 TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (owner, provider))';
const MASTER_OBJECT = 'system/provider-key-master.bin';
const KEY_TEST_WINDOW_MS = 10 * 60 * 1000;
const KEY_TEST_LIMIT = 10;

const scrubKeys = (text) => text
  .replace(/\b(sk|rk|pk)[-_][A-Za-z0-9_*.-]{4,}/g, '[key]')
  .replace(/\bAIza[0-9A-Za-z_*-]{4,}/g, '[key]')
  .replace(/Bearer\s+\S+/gi, 'Bearer [key]')
  .replace(/\s+/g, ' ').trim().slice(0, 300);

// Provider error details (OpenAI and Anthropic share `{ error: { type, code, message } }`;
// ElevenLabs sends `{ detail: { status, message } }`, or a list for invalid fields).
// Anything that looks like a key or auth header is removed, and the text is capped.
function providerDetail(data) {
  const d = data?.detail;
  if (d && !data?.error) {
    if (typeof d === 'string') return scrubKeys(d) || null;
    if (Array.isArray(d)) {
      const first = d[0];
      const where = Array.isArray(first?.loc) ? first.loc.filter((x) => typeof x === 'string' || typeof x === 'number').join('.').slice(0, 80) : '';
      const text = [where, typeof first?.msg === 'string' ? scrubKeys(first.msg) : ''].filter(Boolean).join(' — ');
      return text || null;
    }
    if (typeof d === 'object') {
      const text = [typeof d.status === 'string' ? d.status.slice(0, 80) : '', typeof d.message === 'string' ? scrubKeys(d.message) : ''].filter(Boolean).join(' — ');
      return text || null;
    }
  }
  const e = data?.error;
  if (!e || typeof e !== 'object') {
    // Other APIs: `{ message }` / `{ statusCode, message }`.
    return typeof data?.message === 'string' ? data.message.replace(/[A-Za-z0-9_-]{24,}/g, '[…]').replace(/\s+/g, ' ').trim().slice(0, 300) || null : null;
  }
  const reason = Array.isArray(e.errors) ? e.errors[0]?.reason : null; // Google APIs
  const tags = [e.code, e.type, e.param, reason, e.status].filter((x) => typeof x === 'string' && x).map((x) => x.slice(0, 80));
  const message = typeof e.message === 'string' ? scrubKeys(e.message) : '';
  const detail = [tags.join(' / '), message].filter(Boolean).join(' — ');
  return detail || null;
}

const keySchemaReady = new WeakMap();
const keyTests = new Map();

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

// D1 holds the encrypted keys; the encryption key comes from KEY_ENCRYPTION_SECRET or,
// without it, from R2. So D1 plus either one is enough (Cloudflare free plan: D1 + secret).
function keyStorageAvailable(env) {
  return !!(env.DB && (env.KEY_ENCRYPTION_SECRET || env.MEDIA));
}

function ensureKeySchema(env) {
  if (!keySchemaReady.has(env.DB)) {
    const ready = env.DB.prepare(KEY_SCHEMA).run().catch((e) => { keySchemaReady.delete(env.DB); throw e; });
    keySchemaReady.set(env.DB, ready);
  }
  return keySchemaReady.get(env.DB);
}

async function encryptionKey(env) {
  let raw;
  if (env.KEY_ENCRYPTION_SECRET) {
    raw = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('brahim-studio-keys:' + env.KEY_ENCRYPTION_SECRET)));
  } else {
    const existing = await env.MEDIA.get(MASTER_OBJECT);
    if (existing) raw = new Uint8Array(await new Response(existing.body).arrayBuffer());
    if (!raw || raw.length !== 32) {
      raw = crypto.getRandomValues(new Uint8Array(32));
      await env.MEDIA.put(MASTER_OBJECT, raw);
    }
  }
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function keyOwner(user) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('brahim-studio:' + user));
  return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function storedKeys(env, user) {
  if (!keyStorageAvailable(env)) return {};
  await ensureKeySchema(env);
  const owner = await keyOwner(user);
  const { results = [] } = await env.DB.prepare('SELECT provider, iv, data, last4 FROM provider_keys WHERE owner = ?').bind(owner).all();
  if (!results.length) return {};
  const cryptoKey = await encryptionKey(env);
  const out = {};
  for (const row of results) {
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(row.iv), additionalData: new TextEncoder().encode(owner + ':' + row.provider) }, cryptoKey, unb64(row.data));
      out[row.provider] = { key: new TextDecoder().decode(plain), last4: row.last4 };
    } catch {
      out[row.provider] = { key: null, last4: row.last4, broken: true };
    }
  }
  return out;
}

// Returns env with stored keys filled in where no server secret is set.
async function withStoredKeys(env, user) {
  if (!keyStorageAvailable(env) || Object.values(KEY_PROVIDERS).every((cfg) => env[cfg.env])) return env;
  let stored;
  try { stored = await storedKeys(env, user); } catch { return env; }
  const merged = { ...env };
  for (const [provider, cfg] of Object.entries(KEY_PROVIDERS)) {
    if (!merged[cfg.env] && stored[provider]?.key) merged[cfg.env] = stored[provider].key;
  }
  return merged;
}

async function keysSummary(env, user) {
  let stored = {};
  try { stored = await storedKeys(env, user); } catch {}
  const out = { storage: keyStorageAvailable(env) };
  for (const [provider, cfg] of Object.entries(KEY_PROVIDERS)) {
    const s = stored[provider];
    out[provider] = env[cfg.env]
      ? { source: 'server', last4: null, overridesStored: !!s }
      : s ? { source: s.broken ? 'broken' : 'stored', last4: s.last4 } : { source: null, last4: null };
  }
  out.legacy = LEGACY_KEY_PROVIDERS.filter((p) => stored[p]);
  return out;
}

async function handleKeys(request, env, url, user, { json, fail, readLimited }) {
  if (!url.pathname.startsWith('/api/keys')) return null;
  if (request.method === 'GET' && url.pathname === '/api/keys') return json(await keysSummary(env, user));
  const match = /^\/api\/keys\/(openai|anthropic|youtube|elevenlabs|blotato)(\/test)?$/.exec(url.pathname);
  if (!match) return fail('المسار غير متاح.', 404);
  const provider = match[1];
  const cfg = KEY_PROVIDERS[provider];
  if (request.headers.get('origin') !== url.origin) return fail('مصدر الطلب غير مسموح.', 403);
  if (!cfg) {
    // A legacy key can only be deleted.
    if (match[2] || request.method !== 'DELETE') return fail('هذا المزوّد لم يعد مستعملًا. يمكن حذف مفتاحه فقط.', 410);
    if (!keyStorageAvailable(env)) return fail('حفظ المفاتيح غير متاح.', 503);
    await ensureKeySchema(env);
    await env.DB.prepare('DELETE FROM provider_keys WHERE owner = ? AND provider = ?').bind(await keyOwner(user), provider).run();
    return json({ deleted: true });
  }

  if (match[2]) {
    if (request.method !== 'POST') return fail('طريقة غير مسموحة.', 405);
    const now = Date.now();
    const hits = (keyTests.get(user) || []).filter((t) => now - t < KEY_TEST_WINDOW_MS);
    if (hits.length >= KEY_TEST_LIMIT) return fail('محاولات اختبار كثيرة. انتظر بضع دقائق.', 429);
    hits.push(now);
    keyTests.set(user, hits);
    const active = await withStoredKeys(env, user);
    const key = active[cfg.env];
    if (!key) return fail('لا يوجد مفتاح لهذا المزوّد.', 404);
    let response;
    try {
      response = await fetch(cfg.testUrl, { headers: cfg.headers(key), signal: AbortSignal.timeout(20_000) });
    } catch {
      return fail('تعذر الوصول إلى المزوّد للاختبار.', 504);
    }
    if (response.ok) return json({ ok: true, message: 'المفتاح صالح والمزوّد يقبله.' });
    let data = null;
    try { data = await response.json(); } catch {}
    // ElevenLabs keys can be limited to some features: a refusal for a missing permission
    // still proves the key itself is valid. Narration needs only "Text to Speech".
    if (provider === 'elevenlabs' && data?.detail?.status === 'missing_permissions') {
      return json({ ok: true, message: 'المفتاح صالح. ينقصه إذن قراءة النماذج فقط، وهذا لا يمنع الصوت: يكفي أن يكون إذن «Text to Speech» مفعّلًا فيه.' });
    }
    let detail = data ? providerDetail(data) : null;
    if (detail && key.length >= 8) detail = detail.split(key).join('[key]');
    const withDetail = (m) => m + (detail ? ' [تفاصيل المزوّد: ' + detail + ']' : '');
    if (response.status === 401 || response.status === 403) return json({ ok: false, message: withDetail('المزوّد رفض هذا المفتاح (غير صالح أو ملغى).') });
    if (response.status === 429) return json({ ok: false, message: withDetail('المفتاح معروف لكن المزوّد أوقف الطلب (رصيد أو حد استخدام).') });
    return json({ ok: false, message: withDetail('رد غير متوقع من المزوّد (' + response.status + ').') });
  }

  if (!keyStorageAvailable(env)) return fail('حفظ المفاتيح يحتاج قاعدة D1 (DB) وتخزين R2 (MEDIA) في الاستضافة.', 503);
  await ensureKeySchema(env);
  const owner = await keyOwner(user);

  if (request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM provider_keys WHERE owner = ? AND provider = ?').bind(owner, provider).run();
    return json({ deleted: true });
  }
  if (request.method !== 'PUT') return fail('طريقة غير مسموحة.', 405);
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return fail('نوع الطلب غير صالح.', 415);
  let body;
  try { body = await readLimited(request, 2000); } catch { return fail('طلب غير صالح.', 400); }
  const key = typeof body?.key === 'string' ? body.key.trim() : '';
  if (!cfg.pattern.test(key)) return fail(KEY_SHAPE_ERRORS[provider], 400);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await encryptionKey(env);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(owner + ':' + provider) }, cryptoKey, new TextEncoder().encode(key)));
  await env.DB.prepare('INSERT INTO provider_keys (owner, provider, iv, data, last4, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (owner, provider) DO UPDATE SET iv = excluded.iv, data = excluded.data, last4 = excluded.last4, updated_at = excluded.updated_at')
    .bind(owner, provider, b64(iv), b64(data), key.slice(-4), Date.now()).run();
  return json({ saved: true, last4: key.slice(-4), overriddenByServer: !!env[cfg.env] });
}

export { handleKeys, withStoredKeys, providerDetail };
