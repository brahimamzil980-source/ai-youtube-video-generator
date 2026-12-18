// Channel workflow tests: skills engine, YouTube radar, transcription and Blotato
// publishing. Every provider is mocked (global.fetch is replaced); nothing real is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import app, { _internals } from '../worker/index.js';
import { buildTarget } from '../worker/publish.js';
import { mockD1, mockR2 } from './mock-bindings.mjs';

const origin = 'https://studio.example';
const YT_KEY = 'AIzaTESTKEY000000000000000000000000000';
const BLOTATO_KEY = 'blt_TESTKEY0000000000000000abcd';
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

test('status reports radar, publishing and transcription without exposing keys', async () => {
  const raw = await (await call({ OPENAI_API_KEY: 'sk-secret', YOUTUBE_API_KEY: YT_KEY, BLOTATO_API_KEY: BLOTATO_KEY }, '/api/ai/status')).text();
  assert(!raw.includes(YT_KEY) && !raw.includes(BLOTATO_KEY) && !raw.includes('sk-secret'));
  const s = JSON.parse(raw);
  assert.equal(s.research.youtube.configured, true);
  assert.equal(s.publish.configured, true);
  assert.equal(s.media.transcribe.configured, true);
  const off = await (await call({}, '/api/ai/status')).json();
  assert.equal(off.research.youtube.configured, false);
  assert.equal(off.publish.configured, false);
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

// ---- Publishing (Blotato) ------------------------------------------------------------

const MP4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, ...new Array(500).fill(1)]);
const okPost = { confirm: true, platform: 'youtube', accountId: '123', text: 'Description', mediaUrls: ['https://cdn.blotato.com/v.mp4'], isVideo: true, options: { title: 'Romans gargled urine', privacyStatus: 'public' } };

test('publish: refuses without a key, without confirmation, and from other origins', async () => {
  let called = false;
  await withFetch(async () => { called = true; return Response.json({}); }, async () => {
    assert.equal((await call({}, '/api/publish/accounts')).status, 503);
    assert.equal((await post({}, '/api/publish/post', okPost)).status, 503);
    const env = { BLOTATO_API_KEY: BLOTATO_KEY };
    assert.equal((await post(env, '/api/publish/post', { ...okPost, confirm: undefined })).status, 400);
    assert.equal((await post(env, '/api/publish/post', { ...okPost, confirm: 'yes' })).status, 400);
    assert.equal((await post(env, '/api/publish/post', okPost, { user: '' })).status, 401);
    assert.equal((await post(env, '/api/publish/post', okPost, { headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await call(env, '/api/publish/upload', { method: 'POST', body: MP4, headers: { 'content-type': 'video/mp4', origin: 'https://evil.example' } })).status, 403);
    assert.equal((await post(env, '/api/publish/post', { ...okPost, platform: 'myspace' })).status, 400);
    assert.equal((await post(env, '/api/publish/post', { ...okPost, mediaUrls: [] })).status, 400);
    assert.equal((await post(env, '/api/publish/post', { ...okPost, mediaUrls: ['http://insecure.example/v.mp4'] })).status, 400);
    assert.equal((await post(env, '/api/publish/post', { ...okPost, platform: 'tiktok', options: {} })).status, 400);
    assert.equal((await post(env, '/api/publish/post', { ...okPost, platform: 'facebook', options: {} })).status, 400);
    assert.equal((await post(env, '/api/publish/post', { ...okPost, scheduledTime: '2020-01-01T00:00:00Z' })).status, 400);
  });
  assert.equal(called, false);
});

test('publish: builds the Blotato post with AI disclosure and returns the submission id', async () => {
  let sent;
  await withFetch(async (url, init) => {
    assert.equal(url, 'https://backend.blotato.com/v2/posts');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['blotato-api-key'], BLOTATO_KEY);
    sent = JSON.parse(init.body);
    return Response.json({ postSubmissionId: 'sub_123456' }, { status: 201 });
  }, async () => {
    const when = new Date(Date.now() + 3 * 3600_000).toISOString();
    const r = await post({ BLOTATO_API_KEY: BLOTATO_KEY }, '/api/publish/post', { ...okPost, scheduledTime: when, options: { ...okPost.options, injected: 'x', thumbnailUrl: 'https://cdn.blotato.com/t.jpg' } });
    assert.equal(r.status, 201);
    const data = await r.json();
    assert.equal(data.postSubmissionId, 'sub_123456');
    assert.equal(data.scheduledTime, when);
  });
  assert.equal(sent.post.accountId, '123');
  assert.deepEqual(sent.post.content, { text: 'Description', mediaUrls: ['https://cdn.blotato.com/v.mp4'], platform: 'youtube' });
  assert.equal(sent.post.target.containsSyntheticMedia, true);
  assert.equal(sent.post.target.privacyStatus, 'public');
  assert.equal(sent.post.target.thumbnailUrl, 'https://cdn.blotato.com/t.jpg');
  assert.equal(sent.post.target.injected, undefined);
});

test('publish: targets per platform', () => {
  assert.equal(buildTarget('youtube', { title: 'T' }, true)[0].privacyStatus, 'private'); // safest default
  assert.equal(buildTarget('youtube', {}, true)[0], null);
  const tiktok = buildTarget('tiktok', { privacyLevel: 'SELF_ONLY', disabledDuet: true }, true)[0];
  assert.equal(tiktok.isAiGenerated, true);
  assert.equal(tiktok.disabledDuet, true);
  assert.equal(buildTarget('tiktok', { privacyLevel: 'EVERYONE' }, true)[0], null);
  assert.deepEqual(buildTarget('instagram', {}, true)[0], { targetType: 'instagram', isAiGenerated: true, mediaType: 'reel', shareToFeed: true });
  assert.equal(buildTarget('instagram', { mediaType: 'story' }, true)[0].shareToFeed, undefined);
  assert.equal(buildTarget('facebook', { pageId: '99' }, true)[0].mediaType, 'reel');
  assert.equal(buildTarget('pinterest', {}, false)[0], null);
  assert.deepEqual(buildTarget('twitter', { anything: 1 }, true)[0], { targetType: 'twitter' });
});

test('publish: Blotato errors are explained and the key never leaks', async () => {
  await withFetch(async () => Response.json({ message: 'Invalid API key ' + BLOTATO_KEY }, { status: 401 }), async () => {
    const r = await post({ BLOTATO_API_KEY: BLOTATO_KEY }, '/api/publish/post', okPost);
    assert.equal(r.status, 502);
    const text = await r.text();
    assert(!text.includes(BLOTATO_KEY));
    assert.match(text, /my\.blotato\.com/);
  });
  await withFetch(async () => Response.json({ message: 'slow down' }, { status: 429 }), async () => {
    assert.equal((await post({ BLOTATO_API_KEY: BLOTATO_KEY }, '/api/publish/post', okPost)).status, 429);
  });
  await withFetch(async () => Response.json({ weird: true }, { status: 201 }), async () => {
    assert.equal((await post({ BLOTATO_API_KEY: BLOTATO_KEY }, '/api/publish/post', okPost)).status, 502);
  });
});

test('publish accounts: lists supported accounts with pages and boards', async () => {
  await withFetch(async (url) => {
    const u = new URL(url);
    if (u.pathname === '/v2/users/me/accounts') return Response.json({ items: [
      { id: 1, platform: 'youtube', fullname: 'Origins Drawn', username: 'originsdrawn' },
      { id: 2, platform: 'facebook', fullname: 'Brahim' },
      { id: 3, platform: 'pinterest', username: 'pins' },
      { id: 4, platform: 'myspace', username: 'old' },
      { id: 'bad id', platform: 'tiktok' },
    ] });
    if (u.pathname === '/v2/users/me/accounts/1/subaccounts') return Response.json({ items: [] });
    if (u.pathname === '/v2/users/me/accounts/2/subaccounts') return Response.json({ items: [{ id: '777', name: 'Origins Page' }] });
    if (u.pathname === '/v2/social/pinterest/boards') { assert.equal(u.searchParams.get('accountId'), '3'); return Response.json({ items: [{ id: '55', name: 'History' }] }); }
    throw Error('unexpected ' + url);
  }, async () => {
    const r = await call({ BLOTATO_API_KEY: BLOTATO_KEY }, '/api/publish/accounts');
    assert.equal(r.status, 200);
    const { accounts } = await r.json();
    assert.deepEqual(accounts.map((a) => a.platform), ['youtube', 'facebook', 'pinterest']);
    assert.deepEqual(accounts[1].pages, [{ id: '777', name: 'Origins Page' }]);
    assert.deepEqual(accounts[2].boards, [{ id: '55', name: 'History' }]);
  });
});

test('publish upload: raw bytes go through a presigned upload; wrong content is refused', async () => {
  const env = { BLOTATO_API_KEY: BLOTATO_KEY };
  const fake = new TextEncoder().encode('this is definitely not an mp4 file');
  assert.equal((await call(env, '/api/publish/upload', { method: 'POST', body: fake, headers: { 'content-type': 'video/mp4' } })).status, 415);
  assert.equal((await call(env, '/api/publish/upload', { method: 'POST', body: MP4, headers: { 'content-type': 'application/zip' } })).status, 415);
  const seen = [];
  await withFetch(async (url, init) => {
    seen.push([init.method, url]);
    if (url === 'https://backend.blotato.com/v2/media/uploads') {
      assert.match(JSON.parse(init.body).filename, /^brahim-[0-9a-f-]+\.mp4$/);
      return Response.json({ presignedUrl: 'https://storage.example/put?sig=1', publicUrl: 'https://cdn.blotato.com/v.mp4' }, { status: 201 });
    }
    if (url === 'https://storage.example/put?sig=1') {
      assert.equal(init.headers['content-type'], 'video/mp4');
      assert.equal(init.headers['blotato-api-key'], undefined); // the key goes only to Blotato's API
      assert.equal(init.body.byteLength, MP4.byteLength);
      return new Response(null, { status: 200 });
    }
    throw Error('unexpected ' + url);
  }, async () => {
    const r = await call(env, '/api/publish/upload', { method: 'POST', body: MP4, headers: { 'content-type': 'video/mp4' } });
    assert.equal(r.status, 201);
    assert.deepEqual(await r.json(), { url: 'https://cdn.blotato.com/v.mp4', bytes: MP4.byteLength, mime: 'video/mp4' });
  });
  assert.deepEqual(seen.map((s) => s[0]), ['POST', 'PUT']);
});

test('publish upload: a synced asset is read from the owner\'s cloud storage only', async () => {
  const ID = '0b6f2f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
  const env = { BLOTATO_API_KEY: BLOTATO_KEY, DB: mockD1(), MEDIA: mockR2() };
  assert.equal((await post(env, '/api/publish/upload', { assetId: ID })).status, 409);
  assert.equal((await post(env, '/api/publish/upload', { assetId: '../etc' })).status, 400);
  const put = await call(env, '/api/assets/' + ID, { method: 'PUT', body: MP4, headers: { 'content-type': 'video/mp4', 'x-brahim-asset-kind': 'video' } });
  assert.equal(put.status, 201);
  assert.equal((await post(env, '/api/publish/upload', { assetId: ID }, { user: 'someone-else' })).status, 409);
  let uploaded = 0;
  await withFetch(async (url, init) => {
    if (url.endsWith('/media/uploads')) return Response.json({ presignedUrl: 'https://storage.example/p', publicUrl: 'https://cdn.blotato.com/a.mp4' }, { status: 201 });
    uploaded = init.body.byteLength;
    return new Response(null, { status: 200 });
  }, async () => {
    const r = await post(env, '/api/publish/upload', { assetId: ID });
    assert.equal(r.status, 201);
    assert.equal((await r.json()).url, 'https://cdn.blotato.com/a.mp4');
  });
  assert.equal(uploaded, MP4.byteLength);
});

test('publish status: normalized and validated', async () => {
  const env = { BLOTATO_API_KEY: BLOTATO_KEY };
  assert.equal((await call(env, '/api/publish/status?id=../x')).status, 400);
  await withFetch(async (url) => {
    assert.equal(url, 'https://backend.blotato.com/v2/posts/sub_123456');
    return Response.json({ status: 'published', publicUrl: 'https://youtube.com/shorts/abc', scheduledTime: null });
  }, async () => {
    const data = await (await call(env, '/api/publish/status?id=sub_123456')).json();
    assert.equal(data.status, 'published');
    assert.equal(data.publicUrl, 'https://youtube.com/shorts/abc');
    assert.equal(data.errorMessage, null);
  });
  await withFetch(async () => Response.json({ status: 'failed', errorMessage: 'TikTok rejected the video', publicUrl: 'javascript:alert(1)' }), async () => {
    const data = await (await call(env, '/api/publish/status?id=sub_123456')).json();
    assert.equal(data.status, 'failed');
    assert.equal(data.publicUrl, null);
    assert.match(data.errorMessage, /TikTok rejected/);
  });
});

// ---- Keys saved in the app -------------------------------------------------------------

test('YouTube and Blotato keys can be saved in the app and enable their features', async () => {
  const env = { DB: mockD1(), MEDIA: mockR2() };
  const save = (provider, key) => call(env, '/api/keys/' + provider, { method: 'PUT', body: { key } });
  assert.equal((await save('youtube', 'not-a-google-key')).status, 400);
  assert.equal((await save('youtube', YT_KEY)).status, 200);
  assert.equal((await save('blotato', 'short')).status, 400);
  assert.equal((await save('blotato', BLOTATO_KEY)).status, 200);
  const summaryRaw = await (await call(env, '/api/keys')).text();
  assert(!summaryRaw.includes(YT_KEY) && !summaryRaw.includes(BLOTATO_KEY));
  const status = await (await call(env, '/api/ai/status')).json();
  assert.equal(status.research.youtube.configured, true);
  assert.equal(status.publish.configured, true);
  await withFetch(async (url, init) => {
    assert.equal(init.headers['blotato-api-key'], BLOTATO_KEY);
    return Response.json({ items: [] });
  }, async () => {
    assert.equal((await call(env, '/api/publish/accounts')).status, 200);
  });
});

// ---- Sync of the new records ----------------------------------------------------------

test('sync accepts productions, the radar record and WebM renders', async () => {
  const env = { DB: mockD1(), MEDIA: mockR2() };
  const r = await (await post(env, '/api/sync/push', { records: [
    { kind: 'production', id: 'p1', data: { id: 'p1', title: 'x', brief: { idea: 'y' }, posts: [] }, updatedAt: 1000 },
    { kind: 'radar', id: 'radar', data: { id: 'radar', niche: 'history', competitors: [] }, updatedAt: 1000 },
  ] })).json();
  assert.deepEqual(r.results.map((x) => x.status), ['ok', 'ok']);
  const pulled = await (await call(env, '/api/sync/pull?since=0')).json();
  assert.deepEqual(pulled.records.map((x) => x.kind).sort(), ['production', 'radar']);
  const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new Array(300).fill(2)]);
  const put = await call(env, '/api/assets/0b6f2f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5c', { method: 'PUT', body: WEBM, headers: { 'content-type': 'video/webm', 'x-brahim-asset-kind': 'video' } });
  assert.equal(put.status, 201);
});

test('a rejected Blotato key test never echoes the key back', async () => {
  const env = { DB: mockD1(), MEDIA: mockR2() };
  assert.equal((await call(env, '/api/keys/blotato', { method: 'PUT', body: { key: BLOTATO_KEY } })).status, 200);
  await withFetch(async (url, init) => {
    assert.equal(url, 'https://backend.blotato.com/v2/users/me/accounts');
    return Response.json({ message: 'Unknown key ' + init.headers['blotato-api-key'] }, { status: 401 });
  }, async () => {
    const r = await call(env, '/api/keys/blotato/test', { method: 'POST' });
    const text = await r.text();
    assert.equal(JSON.parse(text).ok, false);
    assert(!text.includes(BLOTATO_KEY));
  });
});
