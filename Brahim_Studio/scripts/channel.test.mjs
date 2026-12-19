// Channel workflow tests: skills engine, YouTube radar and performance, transcription,
// and the retired Blotato key. Publishing is done by Claude through vidIQ (no app API).
// Every provider is mocked (global.fetch is replaced); nothing real is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import app, { _internals } from '../worker/index.js';
import { mockD1, mockR2 } from './mock-bindings.mjs';

const origin = 'https://studio.example';
const YT_KEY = 'AIzaTESTKEY000000000000000000000000000';
const call = (env, path, { method = 'GET', user = 'owner', body, headers = {} } = {}) => app.fetch(new Request(origin + path, {
  method,
  headers: { origin, 'oai-authenticated-user-id': user, ...(body !== undefined && !(body instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}), ...headers },
  body: body instanceof Uint8Array ? body : body !== undefined ? JSON.stringify(body) : undefined,
}), env);
const post = (env, path, body, opts = {}) => call(env, path, { method: 'POST', body, ...opts });

async function withFetch(mock, fn) {
  const old = global.fetch;
  global.fetch = mock;
  try { return await fn(); } finally { global.fetch = old; }
}

test.beforeEach(() => { _internals.rateBuckets.clear(); _internals.recentRequestIds.clear(); });

const BRIEF = { idea: 'Why the Romans used urine as mouthwash', brand: 'Origins Drawn', format: 'short', seconds: 45, language: 'en', goal: 'reach', platforms: ['shorts', 'tiktok'], audience: null, character: null };
const openaiJson = (obj) => Response.json({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(obj) }] }], status: 'completed' });

// ---- Status ---------------------------------------------------------------------

test('status reports radar, vidIQ publishing and transcription without exposing keys', async () => {
  const raw = await (await call({ OPENAI_API_KEY: 'sk-secret', YOUTUBE_API_KEY: YT_KEY }, '/api/ai/status')).text();
  assert(!raw.includes(YT_KEY) && !raw.includes('sk-secret'));
  const s = JSON.parse(raw);
  assert.equal(s.research.youtube.configured, true);
  assert.deepEqual(s.publish, { provider: 'vidIQ', via: 'claude' });
  assert.equal(s.media.transcribe.configured, true);
  const off = await (await call({}, '/api/ai/status')).json();
  assert.equal(off.research.youtube.configured, false);
  assert.equal(off.publish.provider, 'vidIQ');
});

// ---- Skills ---------------------------------------------------------------------

test('skills: rejects unknown skills, bad briefs and bad step context before any provider call', async () => {
  let called = false;
  await withFetch(async () => { called = true; }, async () => {
    const env = { OPENAI_API_KEY: 'sk-x' };
    assert.equal((await post(env, '/api/skills/run', { provider: 'openai', skill: 'hack', brief: BRIEF })).status, 400);
    assert.equal((await post(env, '/api/skills/run', { provider: 'other', skill: 'angles', brief: BRIEF })).status, 400);
    assert.equal((await post(env, '/api/skills/run', { provider: 'openai', skill: 'angles', brief: { ...BRIEF, seconds: 5 } })).status, 400);
    assert.equal((await post(env, '/api/skills/run', { provider: 'openai', skill: 'angles', brief: { ...BRIEF, platforms: ['myspace'] } })).status, 400);
    assert.equal((await post(env, '/api/skills/run', { provider: 'openai', skill: 'angles', brief: { ...BRIEF, brand: 'Unknown' } })).status, 400);
    assert.equal((await post(env, '/api/skills/run', { provider: 'openai', skill: 'script', brief: BRIEF, context: { scenes: 40 } })).status, 400);
    assert.equal((await post(env, '/api/skills/run', { provider: 'openai', skill: 'ideas', brief: BRIEF, context: { signals: '' } })).status, 400);
    assert.equal((await post(env, '/api/skills/run', { provider: 'openai', skill: 'review', brief: BRIEF, context: { package: 'x'.repeat(30001) } })).status, 400);
  });
  assert.equal(called, false);
});

test('skills: angles output is validated and the recommended hook index is remapped', async () => {
  let prompt;
  await withFetch(async (url, init) => {
    prompt = JSON.parse(init.body);
    return openaiJson({
      angles: [{ name: 'Gross history', promise: 'You will learn why it worked', tension: 'disgust', whyItWorks: 'contrast' }],
      hooks: [{ angle: 0, mechanism: 'curiosity', spoken: '', score: 9 }, { angle: 5, mechanism: 'made-up', spoken: 'Romans gargled urine. On purpose.', onScreenText: 'ON PURPOSE?', visual: 'Roman man gargling', score: 12 }, { angle: 0, mechanism: 'stakes', spoken: 'Your toothpaste has a Roman secret.', score: 7 }],
      recommended: { hook: 2, reason: 'strongest' },
    });
  }, async () => {
    const r = await post({ OPENAI_API_KEY: 'sk-x' }, '/api/skills/run', { provider: 'openai', skill: 'angles', brief: BRIEF, context: {} });
    assert.equal(r.status, 200);
    const { data, skill, provider } = await r.json();
    assert.equal(skill, 'angles');
    assert.equal(provider, 'OpenAI');
    assert.equal(data.hooks.length, 2); // the empty hook is dropped
    assert.equal(data.hooks[0].angle, 0); // clamped to the only angle
    assert.equal(data.hooks[0].mechanism, 'curiosity');
    assert.equal(data.hooks[0].score, 10);
    assert.equal(data.recommended.hook, 1); // raw index 2 → validated index 1
  });
  const system = JSON.stringify(prompt);
  assert.match(system, /hook/i);
  assert.match(system, /Origins Drawn/);
});

test('skills: ideas keep only valid V references and need at least 3 ideas', async () => {
  const idea = (n) => ({ title: 'Idea ' + n, hook: 'Hook ' + n, angle: 'Angle ' + n, format: n % 2 ? 'long' : 'short', whyNow: 'data', basedOn: ['V1', 'V999x', 'drop table'], score: 8 });
  const ctx = { signals: 'V1 | Channel | 1M views | 5.2x', myChannel: '' };
  await withFetch(async () => openaiJson({ summary: 's', patterns: [{ pattern: 'p', evidence: ['V1', 'nope'], why: 'w' }], ideas: [idea(1), idea(2), idea(3)], avoid: ['a'] }), async () => {
    const r = await post({ OPENAI_API_KEY: 'sk-x' }, '/api/skills/run', { provider: 'openai', skill: 'ideas', brief: BRIEF, context: ctx });
    assert.equal(r.status, 200);
    const { data } = await r.json();
    assert.deepEqual(data.ideas[0].basedOn, ['V1']);
    assert.deepEqual(data.patterns[0].evidence, ['V1']);
    assert.equal(data.ideas[0].format, 'long');
  });
  await withFetch(async () => openaiJson({ ideas: [idea(1)] }), async () => {
    const r = await post({ OPENAI_API_KEY: 'sk-x' }, '/api/skills/run', { provider: 'openai', skill: 'ideas', brief: BRIEF, context: ctx });
    assert.equal(r.status, 502);
  });
});

test('skills: Claude is used with its own headers when chosen', async () => {
  await withFetch(async (url, init) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(init.headers['x-api-key'], 'sk-ant-x');
    return Response.json({ content: [{ type: 'text', text: JSON.stringify({ score: 80, verdict: 'ready', checks: [{ area: 'Hook', status: 'fail', note: 'n' }], fixes: ['f'] }) }], stop_reason: 'end_turn' });
  }, async () => {
    const r = await post({ ANTHROPIC_API_KEY: 'sk-ant-x' }, '/api/skills/run', { provider: 'anthropic', skill: 'review', brief: BRIEF, context: { package: '{"title":"x"}' } });
    assert.equal(r.status, 200);
    const { data, provider } = await r.json();
    assert.equal(provider, 'Claude');
    assert.equal(data.verdict, 'fix-first'); // a failed check can never be "ready"
  });
});

// ---- Transcription ---------------------------------------------------------------

const MP3 = 'data:audio/mpeg;base64,' + Buffer.from([0x49, 0x44, 0x33, ...new Array(200).fill(0)]).toString('base64');

test('transcribe: validates audio, sends word timestamps request, filters bad words', async () => {
  assert.equal((await post({ OPENAI_API_KEY: 'sk-x' }, '/api/transcribe', { audio: 'data:audio/mpeg;base64,AAAA', language: 'en' })).status, 400);
  const fake = 'data:audio/mpeg;base64,' + Buffer.from('not an mp3 file at all'.repeat(10)).toString('base64');
  assert.equal((await post({ OPENAI_API_KEY: 'sk-x' }, '/api/transcribe', { audio: fake, language: 'en' })).status, 400);
  assert.equal((await post({}, '/api/transcribe', { audio: MP3, language: 'en' })).status, 503);
  await withFetch(async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    assert(init.body instanceof FormData);
    assert.equal(init.body.get('response_format'), 'verbose_json');
    assert.equal(init.body.get('timestamp_granularities[]'), 'word');
    assert.equal(init.body.get('language'), 'en');
    return Response.json({ duration: 3.2, words: [{ word: ' Romans', start: 0, end: 0.5 }, { word: 'bad', start: 2, end: 1 }, { word: 'gargled', start: 0.5, end: 1.1 }] });
  }, async () => {
    const r = await post({ OPENAI_API_KEY: 'sk-x' }, '/api/transcribe', { audio: MP3, language: 'en' });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.deepEqual(data.words.map((w) => w.word), ['Romans', 'gargled']);
    assert.equal(data.duration, 3.2);
    assert.equal(data.model, 'whisper-1');
  });
});

// ---- YouTube radar ---------------------------------------------------------------

const ytVideo = (id, seconds, views) => ({
  id, snippet: { title: 'Video ' + id, channelId: 'UC' + 'a'.repeat(22), channelTitle: 'Rival', publishedAt: '2026-11-01T00:00:00Z', tags: ['history'], thumbnails: { medium: { url: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg' } } },
  statistics: { viewCount: String(views), likeCount: '10', commentCount: '2' }, contentDetails: { duration: seconds },
});

test('youtube channel: validates input, needs a key, and maps a channel with its uploads', async () => {
  assert.equal((await post({ YOUTUBE_API_KEY: YT_KEY }, '/api/youtube/channel', { query: '', max: 30 })).status, 400);
  assert.equal((await post({ YOUTUBE_API_KEY: YT_KEY }, '/api/youtube/channel', { query: '@rival', max: 500 })).status, 400);
  assert.equal((await post({}, '/api/youtube/channel', { query: '@rival', max: 30 })).status, 503);
  const urls = [];
  await withFetch(async (url, init) => {
    urls.push(url);
    assert.equal(init.headers['x-goog-api-key'], YT_KEY);
    assert(!url.includes(YT_KEY));
    const u = new URL(url);
    if (u.pathname.endsWith('/channels')) {
      assert.equal(u.searchParams.get('forHandle'), '@rival_history');
      return Response.json({ items: [{ id: 'UC' + 'a'.repeat(22), snippet: { title: 'Rival', customUrl: '@rival_history', thumbnails: { default: { url: 'https://evil.example/x.jpg' } } }, statistics: { subscriberCount: '12000', viewCount: '900000', videoCount: '40' }, contentDetails: { relatedPlaylists: { uploads: 'UU' + 'a'.repeat(22) } } }] });
    }
    if (u.pathname.endsWith('/playlistItems')) return Response.json({ items: [{ contentDetails: { videoId: 'abcdefghijk' } }, { contentDetails: { videoId: 'bad id' } }, { contentDetails: { videoId: 'lmnopqrstuv' } }] });
    if (u.pathname.endsWith('/videos')) return Response.json({ items: [ytVideo('abcdefghijk', 'PT45S', 50000), ytVideo('lmnopqrstuv', 'PT12M3S', 900)] });
    throw Error('unexpected ' + url);
  }, async () => {
    const r = await post({ YOUTUBE_API_KEY: YT_KEY }, '/api/youtube/channel', { query: 'https://www.youtube.com/@rival_history/videos', max: 20 });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.units, 3);
    assert.equal(data.channel.subscribers, 12000);
    assert.equal(data.channel.thumb, ''); // only YouTube image hosts are passed through
    assert.equal(data.videos.length, 2);
    assert.deepEqual(data.videos.map((v) => [v.seconds, v.short]), [[45, true], [723, false]]);
  });
  assert.equal(urls.length, 3);
});

test('youtube: quota and key errors are explained without leaking the key', async () => {
  await withFetch(async () => Response.json({ error: { code: 403, message: 'quota exceeded for key ' + YT_KEY, errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 }), async () => {
    const r = await post({ YOUTUBE_API_KEY: YT_KEY }, '/api/youtube/channel', { query: '@rival', max: 30 });
    assert.equal(r.status, 429);
    assert(!(await r.text()).includes(YT_KEY));
  });
  await withFetch(async () => Response.json({ error: { code: 400, message: 'API key not valid.', errors: [{ reason: 'badRequest' }] } }, { status: 400 }), async () => {
    assert.equal((await post({ YOUTUBE_API_KEY: YT_KEY }, '/api/youtube/channel', { query: '@rival', max: 30 })).status, 502);
  });
});

test('youtube search: filters, quota units and channel sizes', async () => {
  assert.equal((await post({ YOUTUBE_API_KEY: YT_KEY }, '/api/youtube/search', { q: 'roman history', days: 3 })).status, 400);
  assert.equal((await post({ YOUTUBE_API_KEY: YT_KEY }, '/api/youtube/search', { q: 'roman history', days: 30, region: 'morocco' })).status, 400);
  await withFetch(async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/search')) {
      assert.equal(u.searchParams.get('order'), 'viewCount');
      assert.equal(u.searchParams.get('videoDuration'), 'short');
      assert.equal(u.searchParams.get('relevanceLanguage'), 'en');
      assert(Date.parse(u.searchParams.get('publishedAfter')) < Date.now() - 29 * 86400000);
      return Response.json({ items: [{ id: { videoId: 'abcdefghijk' } }, { id: { videoId: 'abcdefghijk' } }] });
    }
    if (u.pathname.endsWith('/videos')) return Response.json({ items: [ytVideo('abcdefghijk', 'PT30S', 2000000)] });
    if (u.pathname.endsWith('/channels')) return Response.json({ items: [{ id: 'UC' + 'a'.repeat(22), statistics: { subscriberCount: '5000' } }] });
    throw Error('unexpected');
  }, async () => {
    const r = await post({ YOUTUBE_API_KEY: YT_KEY }, '/api/youtube/search', { q: 'roman history', days: 30, duration: 'short', order: 'viewCount', language: 'en' });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.units, 102);
    assert.equal(data.videos.length, 1);
    assert.equal(data.videos[0].channelSubscribers, 5000);
  });
});


test('youtube videos: validates ids, needs a key, and maps the published videos', async () => {
  const env = { YOUTUBE_API_KEY: YT_KEY };
  assert.equal((await post(env, '/api/youtube/videos', { ids: [] })).status, 400);
  assert.equal((await post(env, '/api/youtube/videos', { ids: ['bad id'] })).status, 400);
  assert.equal((await post(env, '/api/youtube/videos', { ids: Array.from({ length: 51 }, (_, i) => 'abcdefghi' + String(i).padStart(2, '0')) })).status, 400);
  assert.equal((await post({}, '/api/youtube/videos', { ids: ['abcdefghijk'] })).status, 503);
  await withFetch(async (url, init) => {
    assert.equal(init.headers['x-goog-api-key'], YT_KEY);
    const u = new URL(url);
    assert(u.pathname.endsWith('/videos'));
    assert.equal(u.searchParams.get('id'), 'abcdefghijk,lmnopqrstuv');
    return Response.json({ items: [ytVideo('abcdefghijk', 'PT9M2S', 12000), ytVideo('lmnopqrstuv', 'PT40S', 3000)] });
  }, async () => {
    const r = await post(env, '/api/youtube/videos', { ids: ['abcdefghijk', 'lmnopqrstuv', 'abcdefghijk'] });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.units, 1);
    assert.deepEqual(data.videos.map((v) => [v.id, v.views, v.seconds, v.short]), [['abcdefghijk', 12000, 542, false], ['lmnopqrstuv', 3000, 40, true]]);
    assert(data.fetchedAt);
  });
});

// ---- Keys saved in the app -------------------------------------------------------------

test('a YouTube key can be saved in the app and enables the radar', async () => {
  const env = { DB: mockD1(), MEDIA: mockR2() };
  const save = (provider, key) => call(env, '/api/keys/' + provider, { method: 'PUT', body: { key } });
  assert.equal((await save('youtube', 'not-a-google-key')).status, 400);
  assert.equal((await save('youtube', YT_KEY)).status, 200);
  const summaryRaw = await (await call(env, '/api/keys')).text();
  assert(!summaryRaw.includes(YT_KEY));
  assert.deepEqual(JSON.parse(summaryRaw).legacy, []);
  const status = await (await call(env, '/api/ai/status')).json();
  assert.equal(status.research.youtube.configured, true);
});

test('a stored Blotato key is listed as legacy, cannot be saved or tested, and can be deleted', async () => {
  const env = { DB: mockD1(), MEDIA: mockR2() };
  await call(env, '/api/keys'); // creates the table
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('brahim-studio:owner'));
  const owner = [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare('INSERT INTO provider_keys (owner, provider, iv, data, last4, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(owner, 'blotato', 'AAAAAAAAAAAAAAAA', 'AAAA', 'abcd', 1).run();
  assert.deepEqual((await (await call(env, '/api/keys')).json()).legacy, ['blotato']);
  let called = false;
  await withFetch(async () => { called = true; return Response.json({}); }, async () => {
    assert.equal((await call(env, '/api/keys/blotato', { method: 'PUT', body: { key: 'blt_TESTKEY0000000000000000abcd' } })).status, 410);
    assert.equal((await call(env, '/api/keys/blotato/test', { method: 'POST' })).status, 410);
  });
  assert.equal(called, false);
  assert.equal((await call(env, '/api/keys/blotato', { method: 'DELETE', headers: { origin: 'https://evil.example' } })).status, 403);
  const del = await call(env, '/api/keys/blotato', { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.deepEqual((await (await call(env, '/api/keys')).json()).legacy, []);
  // Old publishing routes are gone.
  assert.equal((await call(env, '/api/publish/accounts')).status, 404);
});

// ---- Sync of the new records ----------------------------------------------------------

test('sync accepts productions, the radar, the channel profile, music tracks and WebM renders', async () => {
  const env = { DB: mockD1(), MEDIA: mockR2() };
  const r = await (await post(env, '/api/sync/push', { records: [
    { kind: 'production', id: 'p1', data: { id: 'p1', title: 'x', brief: { idea: 'y' }, posts: [] }, updatedAt: 1000 },
    { kind: 'radar', id: 'radar', data: { id: 'radar', niche: 'history', competitors: [] }, updatedAt: 1000 },
    { kind: 'channel', id: 'channel', data: { id: 'channel', brand: 'Origins Drawn', voice: 'ash' }, updatedAt: 1000 },
    { kind: 'music', id: 'm1', data: { id: 'm1', name: 'Calm bed', license: 'owned' }, updatedAt: 1000 },
  ] })).json();
  assert.deepEqual(r.results.map((x) => x.status), ['ok', 'ok', 'ok', 'ok']);
  const pulled = await (await call(env, '/api/sync/pull?since=0')).json();
  assert.deepEqual(pulled.records.map((x) => x.kind).sort(), ['channel', 'music', 'production', 'radar']);
  const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new Array(300).fill(2)]);
  const put = await call(env, '/api/assets/0b6f2f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5c', { method: 'PUT', body: WEBM, headers: { 'content-type': 'video/webm', 'x-brahim-asset-kind': 'video' } });
  assert.equal(put.status, 201);
});
