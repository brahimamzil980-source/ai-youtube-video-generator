// Publishing to the owner's own social accounts through Blotato (REST API v2).
//
// - The Blotato API key is a server secret (BLOTATO_API_KEY) or a key saved in
//   Settings (encrypted in D1, see keys.js). It never reaches the browser.
// - Nothing is posted without an explicit `confirm: true` from a deliberate click,
//   and every post carries the platform's AI-disclosure flag set to true where the
//   API offers one: the app's videos are AI-generated.
// - Media must be a public URL. Files are sent to Blotato's own storage through a
//   presigned upload (POST /media/uploads, then PUT), either from a synced R2 asset
//   or from bytes the browser sends.

const BLOTATO = 'https://backend.blotato.com/v2';
const PUBLISH_PLATFORMS = ['youtube', 'tiktok', 'instagram', 'facebook', 'twitter', 'linkedin', 'threads', 'bluesky', 'pinterest'];
const PUBLISH_MIMES = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/jpeg': 'jpg', 'image/png': 'png' };
const PUBLISH_MAX_BYTES = 90_000_000;
const PUBLISH_TEXT_MAX = 6000;
const SUBMISSION_RE = /^[A-Za-z0-9_-]{6,100}$/;
const ACCOUNT_RE = /^[A-Za-z0-9_-]{1,100}$/;
const PUBLISH_SIGNATURES = {
  'video/mp4': (b) => b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70,
  'video/webm': (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
};

function blotatoHeaders(env, extra = {}) {
  return { 'blotato-api-key': env.BLOTATO_API_KEY, ...extra };
}

// Blotato errors come as `{ message }`, `{ code, message }` or `{ error: {...} }`.
// The text is cleaned of anything key-like and capped.
function blotatoDetail(data, key) {
  let raw = typeof data?.message === 'string' ? data.message : typeof data?.error?.message === 'string' ? data.error.message : typeof data?.error === 'string' ? data.error : '';
  if (key && key.length >= 8) raw = raw.split(key).join('[key]');
  const code = data?.code != null ? String(data.code).slice(0, 20) : '';
  const text = raw.replace(/[A-Za-z0-9_-]{24,}/g, '[…]').replace(/\s+/g, ' ').trim().slice(0, 300);
  return [code, text].filter(Boolean).join(' — ') || null;
}

async function blotatoCall(env, path, init = {}, timeout = 30_000) {
  let response;
  try {
    response = await fetch(BLOTATO + path, { ...init, headers: blotatoHeaders(env, init.headers), signal: AbortSignal.timeout(timeout) });
  } catch {
    return { error: ['تعذر الاتصال بـ Blotato. حاول مرة أخرى.', 504] };
  }
  let data = null;
  try { data = await response.json(); } catch {}
  if (response.ok) return { data };
  const detail = blotatoDetail(data, env.BLOTATO_API_KEY);
  const withDetail = (m) => m + (detail ? ' [تفاصيل Blotato: ' + detail + ']' : '');
  if (response.status === 401 || response.status === 403) return { error: [withDetail('Blotato رفض المفتاح أو الاشتراك غير نشط. راجع المفتاح والاشتراك في my.blotato.com.'), 502] };
  if (response.status === 429) return { error: [withDetail('Blotato أوقف الطلب مؤقتًا (حد الطلبات). انتظر دقيقة.'), 429] };
  if (response.status === 404) return { error: [withDetail('Blotato لم يجد هذا العنصر.'), 404] };
  if (response.status >= 400 && response.status < 500) return { error: [withDetail('Blotato رفض الطلب.'), 422] };
  return { error: [withDetail('خطأ مؤقت لدى Blotato (' + response.status + ').'), 502] };
}

function needKey(env, fail) {
  return env.BLOTATO_API_KEY ? null : fail('النشر غير مفعّل: أضف مفتاح Blotato في الإعدادات أو كسر سري BLOTATO_API_KEY.', 503);
}

function itemsOf(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function cleanName(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
}

// GET /api/publish/accounts — connected accounts, with Facebook/LinkedIn pages,
// YouTube playlists and Pinterest boards where the platform needs them.
async function publishAccounts(env, { json, fail }) {
  const missing = needKey(env, fail);
  if (missing) return missing;
  const listed = await blotatoCall(env, '/users/me/accounts');
  if (listed.error) return fail(...listed.error);
  const accounts = [];
  for (const a of itemsOf(listed.data).slice(0, 30)) {
    const id = a?.id != null ? String(a.id) : '';
    const platform = String(a?.platform || '').toLowerCase();
    if (!ACCOUNT_RE.test(id) || !PUBLISH_PLATFORMS.includes(platform)) continue;
    const account = { id, platform, name: cleanName(a.fullname || a.name), username: cleanName(a.username), pages: [], boards: [] };
    if (['facebook', 'linkedin', 'youtube'].includes(platform)) {
      const sub = await blotatoCall(env, '/users/me/accounts/' + encodeURIComponent(id) + '/subaccounts', {}, 20_000);
      if (!sub.error) {
        account.pages = itemsOf(sub.data).slice(0, 50).map((s) => ({ id: String(s?.id ?? s?.pageId ?? s?.playlistId ?? ''), name: cleanName(s?.name || s?.title || s?.fullname) })).filter((s) => ACCOUNT_RE.test(s.id));
      }
    }
    if (platform === 'pinterest') {
      const boards = await blotatoCall(env, '/social/pinterest/boards?accountId=' + encodeURIComponent(id), {}, 20_000);
      if (!boards.error) account.boards = itemsOf(boards.data).slice(0, 50).map((b) => ({ id: String(b?.id ?? ''), name: cleanName(b?.name) })).filter((b) => ACCOUNT_RE.test(b.id));
    }
    accounts.push(account);
  }
  return json({ accounts });
}

// Sends bytes to Blotato's storage and returns the public URL to use in a post.
async function presignAndPut(env, bytes, mime) {
  const filename = 'brahim-' + crypto.randomUUID() + '.' + PUBLISH_MIMES[mime];
  const presign = await blotatoCall(env, '/media/uploads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ filename }) });
  if (presign.error) return presign;
  const { presignedUrl, publicUrl } = presign.data || {};
  if (!/^https:\/\//.test(presignedUrl || '') || !/^https:\/\//.test(publicUrl || '')) return { error: ['رد غير متوقع من Blotato عند تجهيز الرفع.', 502] };
  let put;
  try {
    put = await fetch(presignedUrl, { method: 'PUT', headers: { 'content-type': mime }, body: bytes, signal: AbortSignal.timeout(300_000) });
  } catch {
    return { error: ['انقطع رفع الملف إلى Blotato. حاول مرة أخرى.', 504] };
  }
  if (!put.ok) return { error: ['رفض تخزين Blotato الملف (' + put.status + '). قد يكون أكبر من حد خطتك.', 502] };
  return { data: { url: publicUrl, bytes: bytes.byteLength, mime } };
}

// POST /api/publish/upload
//   application/json { assetId } → reads the owner's synced R2 asset
//   video/mp4 | video/webm | image/jpeg | image/png → the request bytes themselves
async function publishUpload(request, env, user, { json, fail, readLimited, ownerKey }) {
  const missing = needKey(env, fail);
  if (missing) return missing;
  const type = (request.headers.get('content-type') || '').split(';')[0].trim();
  let bytes;
  let mime;
  if (type === 'application/json') {
    let body;
    try { body = await readLimited(request, 2000); } catch { return fail('طلب غير صالح.', 400); }
    const id = typeof body?.assetId === 'string' ? body.assetId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return fail('رقم ملف غير صالح.', 400);
    if (!env.DB || !env.MEDIA) return fail('الملف ليس في التخزين السحابي. سيُرسل من الجهاز بدلًا من ذلك.', 409);
    let row;
    try {
      row = await env.DB.prepare('SELECT mime, size, r2 FROM assets WHERE owner = ? AND id = ?').bind(await ownerKey(user), id).first();
    } catch { row = null; }
    if (!row) return fail('الملف ليس في التخزين السحابي بعد.', 409);
    if (!PUBLISH_MIMES[row.mime]) return fail('نوع الملف غير مدعوم للنشر.', 415);
    if (row.size > PUBLISH_MAX_BYTES) return fail('الملف أكبر من حد النشر (90MB).', 413);
    const obj = await env.MEDIA.get(row.r2);
    if (!obj) return fail('الملف غير موجود في التخزين السحابي.', 404);
    bytes = new Uint8Array(await new Response(obj.body).arrayBuffer());
    mime = row.mime;
  } else {
    if (!PUBLISH_MIMES[type]) return fail('نوع الملف غير مدعوم للنشر (MP4 أو WebM أو JPEG أو PNG).', 415);
    if (Number(request.headers.get('content-length') || 0) > PUBLISH_MAX_BYTES) return fail('الملف أكبر من حد النشر (90MB).', 413);
    let buffer;
    try { buffer = await request.arrayBuffer(); } catch { return fail('تعذر قراءة الملف.', 400); }
    if (buffer.byteLength < 16 || buffer.byteLength > PUBLISH_MAX_BYTES) return fail('حجم الملف غير صالح للنشر.', 413);
    bytes = new Uint8Array(buffer);
    mime = type;
  }
  if (!PUBLISH_SIGNATURES[mime](bytes.subarray(0, 16))) return fail('محتوى الملف لا يطابق نوعه.', 415);
  const result = await presignAndPut(env, bytes, mime);
  if (result.error) return fail(...result.error);
  return json(result.data, 201);
}

const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
const short = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const httpsUrl = (v) => typeof v === 'string' && v.length <= 2048 && /^https:\/\/[^\s]+$/.test(v);

// Builds Blotato's `target` from the client's options; unknown fields are dropped.
// Returns [target] or [null, error].
function buildTarget(platform, o = {}, isVideo) {
  if (platform === 'youtube') {
    const title = short(o.title, 100);
    if (!title) return [null, 'عنوان يوتيوب مطلوب.'];
    const privacyStatus = ['private', 'public', 'unlisted'].includes(o.privacyStatus) ? o.privacyStatus : 'private';
    const t = { targetType: 'youtube', title, privacyStatus, shouldNotifySubscribers: bool(o.shouldNotifySubscribers, true), isMadeForKids: bool(o.isMadeForKids, false), containsSyntheticMedia: true };
    if (Array.isArray(o.playlistIds)) t.playlistIds = o.playlistIds.filter((p) => typeof p === 'string' && ACCOUNT_RE.test(p)).slice(0, 5);
    if (httpsUrl(o.thumbnailUrl)) t.thumbnailUrl = o.thumbnailUrl;
    return [t];
  }
  if (platform === 'tiktok') {
    const levels = ['SELF_ONLY', 'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR'];
    if (!levels.includes(o.privacyLevel)) return [null, 'اختر خصوصية تيك توك.'];
    const t = {
      targetType: 'tiktok', privacyLevel: o.privacyLevel,
      disabledComments: bool(o.disabledComments, false), disabledDuet: bool(o.disabledDuet, false), disabledStitch: bool(o.disabledStitch, false),
      isBrandedContent: bool(o.isBrandedContent, false), isYourBrand: bool(o.isYourBrand, false), isAiGenerated: true,
    };
    const title = short(o.title, 90);
    if (title) t.title = title;
    if (typeof o.isDraft === 'boolean') t.isDraft = o.isDraft;
    return [t];
  }
  if (platform === 'instagram') {
    const t = { targetType: 'instagram', isAiGenerated: true };
    if (isVideo) t.mediaType = o.mediaType === 'story' ? 'story' : 'reel';
    if (isVideo && t.mediaType === 'reel') t.shareToFeed = bool(o.shareToFeed, true);
    if (httpsUrl(o.coverImageUrl)) t.coverImageUrl = o.coverImageUrl;
    const firstComment = short(o.firstComment, 2200);
    if (firstComment) t.firstComment = firstComment;
    return [t];
  }
  if (platform === 'facebook') {
    if (typeof o.pageId !== 'string' || !ACCOUNT_RE.test(o.pageId)) return [null, 'اختر صفحة فيسبوك.'];
    const t = { targetType: 'facebook', pageId: o.pageId, isAiGenerated: true };
    if (isVideo) t.mediaType = o.mediaType === 'video' ? 'video' : 'reel';
    const firstComment = short(o.firstComment, 2000);
    if (firstComment) t.firstComment = firstComment;
    return [t];
  }
  if (platform === 'linkedin') {
    const t = { targetType: 'linkedin' };
    if (typeof o.pageId === 'string' && ACCOUNT_RE.test(o.pageId)) t.pageId = o.pageId;
    return [t];
  }
  if (platform === 'pinterest') {
    if (typeof o.boardId !== 'string' || !ACCOUNT_RE.test(o.boardId)) return [null, 'اختر لوحة بنترست.'];
    const t = { targetType: 'pinterest', boardId: o.boardId };
    const title = short(o.title, 100);
    if (title) t.title = title;
    return [t];
  }
  if (platform === 'threads') {
    const t = { targetType: 'threads' };
    if (['everyone', 'accounts_you_follow', 'mentioned_only'].includes(o.replyControl)) t.replyControl = o.replyControl;
    return [t];
  }
  return [{ targetType: platform }]; // twitter, bluesky
}

// POST /api/publish/post (JSON, explicit confirm)
async function publishPost(body, env, { json, fail }) {
  const missing = needKey(env, fail);
  if (missing) return missing;
  if (body?.confirm !== true) return fail('النشر يحتاج تأكيدًا صريحًا منك.', 400);
  const platform = String(body.platform || '');
  if (!PUBLISH_PLATFORMS.includes(platform)) return fail('منصة غير مدعومة.', 400);
  const accountId = typeof body.accountId === 'string' ? body.accountId : '';
  if (!ACCOUNT_RE.test(accountId)) return fail('اختر الحساب الذي سيُنشر عليه.', 400);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text.length > PUBLISH_TEXT_MAX) return fail('النص أطول من المسموح.', 400);
  const mediaUrls = Array.isArray(body.mediaUrls) ? body.mediaUrls : [];
  if (mediaUrls.length > 10 || !mediaUrls.every(httpsUrl)) return fail('روابط الوسائط غير صالحة.', 400);
  if (['youtube', 'tiktok'].includes(platform) && !mediaUrls.length) return fail('هذه المنصة تحتاج فيديو.', 400);
  if (!text && !mediaUrls.length) return fail('لا يوجد ما يُنشر.', 400);
  const isVideo = body.isVideo === true;
  const [target, problem] = buildTarget(platform, body.options || {}, isVideo);
  if (!target) return fail(problem, 400);

  const payload = { post: { accountId, content: { text, mediaUrls, platform }, target } };
  if (body.scheduledTime != null) {
    const when = Date.parse(body.scheduledTime);
    if (!Number.isFinite(when) || when < Date.now() + 60_000 || when > Date.now() + 365 * 86400_000) return fail('وقت الجدولة يجب أن يكون في المستقبل (خلال سنة).', 400);
    payload.scheduledTime = new Date(when).toISOString();
  } else if (body.useNextFreeSlot === true) {
    payload.useNextFreeSlot = true;
  }
  const created = await blotatoCall(env, '/posts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }, 60_000);
  if (created.error) return fail(...created.error);
  const id = created.data?.postSubmissionId;
  if (typeof id !== 'string' || !SUBMISSION_RE.test(id)) return fail('رد غير متوقع من Blotato بعد الإرسال. تحقق من my.blotato.com قبل إعادة المحاولة.', 502);
  return json({ postSubmissionId: id, scheduledTime: created.data?.scheduledTime || payload.scheduledTime || null }, 201);
}

// GET /api/publish/status?id=
async function publishStatus(id, env, { json, fail }) {
  const missing = needKey(env, fail);
  if (missing) return missing;
  if (!SUBMISSION_RE.test(id || '')) return fail('رقم إرسال غير صالح.', 400);
  const r = await blotatoCall(env, '/posts/' + encodeURIComponent(id), {}, 20_000);
  if (r.error) return fail(...r.error);
  const status = ['in-progress', 'scheduled', 'published', 'failed'].includes(r.data?.status) ? r.data.status : 'in-progress';
  return json({
    postSubmissionId: id,
    status,
    publicUrl: httpsUrl(r.data?.publicUrl) ? r.data.publicUrl : null,
    scheduledTime: typeof r.data?.scheduledTime === 'string' ? r.data.scheduledTime : null,
    errorMessage: status === 'failed' ? (blotatoDetail({ message: r.data?.errorMessage }, env.BLOTATO_API_KEY) || 'فشل النشر.') : null,
  });
}

export { publishAccounts, publishUpload, publishPost, publishStatus, buildTarget, PUBLISH_PLATFORMS };
