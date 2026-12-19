// Channel Radar: public YouTube data through the YouTube Data API v3 (API key only,
// no OAuth). Reads a channel's recent uploads, competitors' uploads and niche
// searches with their public statistics. Private analytics (retention, CTR) and
// uploading need Google OAuth and are not part of this module.
//
// Quota (default 10,000 units/day): channels/playlistItems/videos = 1 unit per call,
// search = 100 units. Each response reports the units it used.

const YT_API = 'https://www.googleapis.com/youtube/v3';
const YT_CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const YT_HANDLE = /^@[\p{L}\p{N}._-]{3,30}$/u;
const YT_SEARCH_DAYS = [7, 30, 90, 365];
const YT_DURATIONS = ['any', 'short', 'medium', 'long'];
const YT_ORDERS = ['viewCount', 'relevance', 'date'];

function isoSeconds(d) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d || '');
  return m ? (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Number(m[4] || 0) : 0;
}

const ytNumber = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const ytText = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const ytThumb = (t) => {
  const url = t?.medium?.url || t?.high?.url || t?.default?.url || '';
  return /^https:\/\/(i\d?\.ytimg\.com|yt\d\.ggpht\.com|yt\d\.googleusercontent\.com)\//.test(url) ? url : '';
};

function parseChannelQuery(raw) {
  const q = raw.trim();
  let m;
  if (YT_CHANNEL_ID.test(q)) return { id: q };
  if ((m = /youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/.exec(q))) return { id: m[1] };
  if ((m = /youtube\.com\/(@[^/?#\s]{3,30})/u.exec(q)) && YT_HANDLE.test(decodeURIComponent(m[1]))) return { handle: decodeURIComponent(m[1]) };
  if (YT_HANDLE.test(q)) return { handle: q };
  if (YT_HANDLE.test('@' + q)) return { handle: '@' + q };
  return { search: q.slice(0, 100) };
}

async function ytCall(env, path, params, h, usage, cost) {
  usage.units += cost;
  let response;
  try {
    response = await fetch(YT_API + path + '?' + new URLSearchParams(params), { headers: { 'x-goog-api-key': env.YOUTUBE_API_KEY }, signal: AbortSignal.timeout(20_000) });
  } catch {
    return h.fail('تعذر الاتصال بـ YouTube. حاول مرة أخرى.', 504);
  }
  if (response.ok) {
    try { return await response.json(); } catch { return h.fail('وصل رد غير صالح من YouTube.', 502); }
  }
  let data = null;
  try { data = await response.json(); } catch {}
  const detail = h.providerDetail(data);
  const reason = data?.error?.errors?.[0]?.reason || '';
  const answer = (message, status) => h.json(detail ? { error: message, detail } : { error: message }, status);
  if (/quota/i.test(reason)) return answer('انتهت حصة YouTube Data API لليوم. تتجدد الحصة يوميًا.', 429);
  if (response.status === 400 && /key/i.test(reason + (data?.error?.message || ''))) return answer('مفتاح YouTube غير صالح.', 502);
  if (response.status === 403) return answer('YouTube رفض الطلب: تأكد أن YouTube Data API v3 مفعّلة لهذا المفتاح في Google Cloud.', 502);
  return answer('تعذر إكمال طلب YouTube (' + response.status + ').', 502);
}

function mapChannel(c) {
  return {
    id: c.id,
    title: ytText(c.snippet?.title, 200),
    handle: ytText(c.snippet?.customUrl, 60),
    description: ytText(c.snippet?.description, 600),
    country: ytText(c.snippet?.country, 4),
    thumb: ytThumb(c.snippet?.thumbnails),
    subscribers: c.statistics?.hiddenSubscriberCount ? null : ytNumber(c.statistics?.subscriberCount),
    views: ytNumber(c.statistics?.viewCount),
    videos: ytNumber(c.statistics?.videoCount),
    uploads: ytText(c.contentDetails?.relatedPlaylists?.uploads, 40),
  };
}

function mapVideo(v) {
  const seconds = isoSeconds(v.contentDetails?.duration);
  return {
    id: v.id,
    title: ytText(v.snippet?.title, 200),
    channelId: ytText(v.snippet?.channelId, 40),
    channelTitle: ytText(v.snippet?.channelTitle, 200),
    publishedAt: ytText(v.snippet?.publishedAt, 30),
    views: ytNumber(v.statistics?.viewCount),
    likes: ytNumber(v.statistics?.likeCount),
    comments: ytNumber(v.statistics?.commentCount),
    seconds,
    short: seconds > 0 && seconds <= 180,
    tags: Array.isArray(v.snippet?.tags) ? v.snippet.tags.slice(0, 15).map((t) => ytText(t, 60)) : [],
    thumb: ytThumb(v.snippet?.thumbnails),
  };
}

async function videoDetails(env, ids, h, usage) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await ytCall(env, '/videos', { part: 'snippet,statistics,contentDetails', id: ids.slice(i, i + 50).join(','), maxResults: '50' }, h, usage, 1);
    if (data instanceof Response) return data;
    for (const v of data.items || []) if (typeof v?.id === 'string') out.push(mapVideo(v));
  }
  return out;
}

// POST /api/youtube/channel { query, max }
async function youtubeChannel(body, env, h) {
  const { query } = body || {};
  const max = Number(body?.max ?? 30);
  if (typeof query !== 'string' || !query.trim() || query.length > 200 || !Number.isInteger(max) || max < 5 || max > 50) return h.fail('اكتب رابط القناة أو @handle (حتى 200 حرف).', 400);
  if (!env.YOUTUBE_API_KEY) return h.fail('أضف مفتاح YouTube Data API من «الاتصال والبيانات».', 503);
  const usage = { units: 0 };
  const target = parseChannelQuery(query);
  let channelId = target.id;
  if (target.search) {
    const found = await ytCall(env, '/search', { part: 'snippet', type: 'channel', q: target.search, maxResults: '1' }, h, usage, 100);
    if (found instanceof Response) return found;
    channelId = found.items?.[0]?.id?.channelId || found.items?.[0]?.snippet?.channelId;
    if (!channelId) return h.fail('لم أجد قناة بهذا الاسم. جرّب الرابط أو @handle.', 404);
  }
  const params = { part: 'snippet,statistics,contentDetails' };
  if (channelId) params.id = channelId; else params.forHandle = target.handle;
  const data = await ytCall(env, '/channels', params, h, usage, 1);
  if (data instanceof Response) return data;
  const raw = data.items?.[0];
  if (!raw) return h.fail('لم أجد هذه القناة. تأكد من الرابط أو @handle.', 404);
  const channel = mapChannel(raw);
  let videos = [];
  if (channel.uploads) {
    const items = await ytCall(env, '/playlistItems', { part: 'contentDetails', playlistId: channel.uploads, maxResults: String(max) }, h, usage, 1);
    if (items instanceof Response) return items;
    const ids = (items.items || []).map((it) => it?.contentDetails?.videoId).filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id));
    if (ids.length) {
      const details = await videoDetails(env, ids, h, usage);
      if (details instanceof Response) return details;
      videos = details;
    }
  }
  return h.json({ channel, videos, units: usage.units, fetchedAt: new Date().toISOString() });
}

// POST /api/youtube/search { q, days, duration, order, region, language }
async function youtubeSearch(body, env, h) {
  const { q, region, language } = body || {};
  const days = Number(body?.days ?? 30);
  const duration = body?.duration ?? 'any';
  const order = body?.order ?? 'viewCount';
  if (typeof q !== 'string' || !q.trim() || q.length > 150 || !YT_SEARCH_DAYS.includes(days) || !YT_DURATIONS.includes(duration) || !YT_ORDERS.includes(order)
    || (region != null && region !== '' && !/^[A-Z]{2}$/.test(region)) || (language != null && language !== '' && !/^[a-z]{2}$/.test(language))) {
    return h.fail('تحقق من الكلمة المفتاحية (حتى 150 حرف) والمدة والترتيب.', 400);
  }
  if (!env.YOUTUBE_API_KEY) return h.fail('أضف مفتاح YouTube Data API من «الاتصال والبيانات».', 503);
  const usage = { units: 0 };
  const params = { part: 'snippet', type: 'video', q: q.trim(), order, maxResults: '25', publishedAfter: new Date(Date.now() - days * 86400000).toISOString(), videoDuration: duration };
  if (region) params.regionCode = region;
  if (language) params.relevanceLanguage = language;
  const found = await ytCall(env, '/search', params, h, usage, 100);
  if (found instanceof Response) return found;
  const ids = [...new Set((found.items || []).map((it) => it?.id?.videoId).filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id)))];
  const videos = ids.length ? await videoDetails(env, ids, h, usage) : [];
  if (videos instanceof Response) return videos;
  const channelIds = [...new Set(videos.map((v) => v.channelId).filter((id) => YT_CHANNEL_ID.test(id)))].slice(0, 50);
  if (channelIds.length) {
    const ch = await ytCall(env, '/channels', { part: 'statistics', id: channelIds.join(','), maxResults: '50' }, h, usage, 1);
    if (ch instanceof Response) return ch;
    const subs = new Map((ch.items || []).map((c) => [c.id, c.statistics?.hiddenSubscriberCount ? null : ytNumber(c.statistics?.subscriberCount)]));
    for (const v of videos) v.channelSubscribers = subs.get(v.channelId) ?? null;
  }
  return h.json({ videos, units: usage.units, fetchedAt: new Date().toISOString() });
}

// POST /api/youtube/videos { ids } — current public statistics of up to 50 videos
// (the owner's published videos, for the learning loop). 1 quota unit.
async function youtubeVideos(body, env, h) {
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids)] : [];
  if (!ids.length || ids.length > 50 || ids.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(id))) return h.fail('أرسل من 1 إلى 50 رقم فيديو YouTube صالح.', 400);
  if (!env.YOUTUBE_API_KEY) return h.fail('أضف مفتاح YouTube Data API من «الاتصال والبيانات».', 503);
  const usage = { units: 0 };
  const videos = await videoDetails(env, ids, h, usage);
  if (videos instanceof Response) return videos;
  return h.json({ videos, units: usage.units, fetchedAt: new Date().toISOString() });
}

export { youtubeChannel, youtubeSearch, youtubeVideos, parseChannelQuery, isoSeconds };
