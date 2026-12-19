// Timeline, captions, platform checks and channel-radar maths for the Content Factory.
// Pure functions (no DOM) so they can be tested in Node.

const SHORT_MAX_SECONDS = 180;

// "m:ss" or "h:mm:ss".
function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? h + ':' + pad(m) + ':' + pad(s % 60) : m + ':' + pad(s % 60);
}

function srtTime(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return pad(Math.floor(ms / 3600000)) + ':' + pad(Math.floor(ms / 60000) % 60) + ':' + pad(Math.floor(ms / 1000) % 60) + ',' + pad(ms % 1000, 3);
}

function toSrt(cues) {
  return cues.map((c, i) => (i + 1) + '\n' + srtTime(c.start) + ' --> ' + srtTime(c.end) + '\n' + c.text).join('\n\n') + '\n';
}

const wordsOf = (text) => (text || '').split(/\s+/).filter(Boolean);

// Spreads the script's words over the audio duration, weighting each word by its
// length (a rough speech-time model). Used when no transcription is available.
function estimateWords(text, duration) {
  const words = wordsOf(text);
  if (!words.length || !(duration > 0)) return [];
  const weight = (w) => Math.max(2, w.length) + (/[.!?…؟,;:،]$/.test(w) ? 3 : 0);
  const total = words.reduce((n, w) => n + weight(w), 0);
  let t = 0;
  return words.map((word) => {
    const d = (weight(word) / total) * duration;
    const out = { word, start: t, end: t + d * 0.92 };
    t += d;
    return out;
  });
}

// Groups timed words into short caption lines (mobile-readable, one idea per line).
function cuesFromWords(words, { maxChars = 28, maxSeconds = 2.6 } = {}) {
  const cues = [];
  let cur = null;
  for (const w of words) {
    const text = w.word.trim();
    if (!text) continue;
    const joined = cur ? cur.text + ' ' + text : text;
    const breakBefore = cur && (joined.length > maxChars || w.end - cur.start > maxSeconds || /[.!?…؟]$/.test(cur.text));
    if (!cur || breakBefore) {
      if (cur) cues.push(cur);
      cur = { start: w.start, end: w.end, text };
    } else {
      cur.text = joined;
      cur.end = w.end;
    }
  }
  if (cur) cues.push(cur);
  // Keep each cue on screen until the next one starts (no flicker), but not over 1s of silence.
  for (let i = 0; i < cues.length - 1; i++) cues[i].end = Math.max(cues[i].end, Math.min(cues[i + 1].start, cues[i].end + 1));
  return cues;
}

// Start/end of each scene on the audio timeline. Scenes are mapped by their share of
// the script's words onto the timed words (transcribed or estimated).
function sceneTimeline(scenes, words, duration) {
  const counts = scenes.map((sc) => Math.max(1, wordsOf(sc.narration).length));
  const totalScript = counts.reduce((a, b) => a + b, 0);
  const out = [];
  let cum = 0;
  for (let i = 0; i < scenes.length; i++) {
    let start;
    if (i === 0) start = 0;
    else if (words.length) start = words[Math.min(words.length - 1, Math.round((cum / totalScript) * words.length))].start;
    else start = (cum / totalScript) * duration;
    out.push({ start, end: duration });
    if (i) out[i - 1].end = start;
    cum += counts[i];
  }
  return out;
}

// Closest supported clip length for a scene (provider accepts 4, 8 or 12 seconds).
function clipSeconds(sceneSeconds) {
  const s = Number(sceneSeconds) || 4;
  return s <= 5 ? '4' : s <= 9 ? '8' : '12';
}

// Suggested scene count for a script, from the target length.
function sceneCountFor(format, seconds) {
  return format === 'short' ? Math.max(4, Math.min(10, Math.round(seconds / 5.5))) : Math.max(6, Math.min(20, Math.round(seconds / 30)));
}

// ---- Platform checks ------------------------------------------------------------

// Deterministic pre-publish checks on a production. Returns [{ area, status, note }].
function productionChecks(prod) {
  const out = [];
  const add = (area, ok, note, warnOnly) => out.push({ area, status: ok ? 'pass' : warnOnly ? 'warn' : 'fail', note });
  const script = prod.script;
  const brief = prod.brief;
  if (script) {
    const hookWords = wordsOf(script.hook?.spoken).length;
    add('الخطاف (أول ثوانٍ)', hookWords > 0 && hookWords <= (brief.format === 'short' ? 14 : 30), hookWords ? 'الخطاف ' + hookWords + ' كلمة.' : 'لا يوجد خطاف منطوق.', hookWords > 0);
    add('نص الشاشة في البداية', !!script.hook?.onScreenText || !!script.scenes[0]?.onScreenText, 'أغلب الناس يشاهدون بدون صوت: نص الشاشة يجب أن يحمل الخطاف.', true);
    const longText = script.scenes.filter((sc) => wordsOf(sc.onScreenText).length > 8).length;
    add('طول نص الشاشة', !longText, longText ? longText + ' مشهد فيه نص شاشة أطول من 8 كلمات.' : 'نصوص الشاشة قصيرة وواضحة.', true);
    add('سؤال التفاعل في النهاية', !!script.engagement?.question, script.engagement?.question ? '«' + script.engagement.question + '»' : 'لا يوجد سؤال في آخر الفيديو: أعد كتابة السكريبت ليطلب تعليقًا أو مشاركة.', true);
  }
  const duration = prod.captions?.duration || prod.voice?.duration || 0;
  if (duration) {
    const target = brief.seconds;
    add('المدة', Math.abs(duration - target) <= target * 0.35, 'المدة الفعلية ' + clock(duration) + ' والمطلوبة ' + clock(target) + '.', true);
    if (brief.format === 'short') add('حد الفيديو القصير', duration <= SHORT_MAX_SECONDS, duration <= SHORT_MAX_SECONDS ? 'أقل من 3 دقائق (حد Shorts).' : 'أطول من 3 دقائق: لن يُعتبر Short في يوتيوب.');
    else add('إعلانات منتصف الفيديو', duration >= 480, duration >= 480 ? 'أطول من 8 دقائق: يمكن تفعيل إعلانات منتصف الفيديو عند تفعيل الربح.' : 'أقل من 8 دقائق: لا إعلانات في منتصف الفيديو.', true);
  }
  const pk = prod.package?.platforms || {};
  const keyword = (prod.package?.primaryKeyword || script?.primaryKeyword || '').toLowerCase();
  if (pk.youtube) {
    add('عنوان يوتيوب', pk.youtube.title.length <= 100, pk.youtube.title.length + ' حرف من 100.');
    if (keyword) add('الكلمة المفتاحية في العنوان', pk.youtube.title.toLowerCase().slice(0, 45).includes(keyword.split(' ')[0]), 'يُفضل أن تظهر الكلمة المفتاحية في أول 40 حرفًا.', true);
    add('وصف يوتيوب', pk.youtube.description.length <= 5000, pk.youtube.description.length + ' حرف من 5000.');
    const tagChars = pk.youtube.tags.reduce((n, t) => n + t.length + 1, 0);
    add('وسوم يوتيوب', tagChars <= 500, tagChars + ' حرف من 500.');
    if (brief.format === 'long') add('الفصول (Chapters)', pk.youtube.chapters.length >= 3 && pk.youtube.chapters[0].time === '0:00', pk.youtube.chapters.length >= 3 ? pk.youtube.chapters.length + ' فصول تبدأ من 0:00.' : 'يوتيوب يحتاج 3 فصول على الأقل تبدأ من 0:00.', true);
  }
  if (pk.shorts) add('عنوان Shorts', pk.shorts.title.length <= 100, pk.shorts.title.length + ' حرف من 100.');
  if (pk.tiktok) add('وصف تيك توك', (pk.tiktok.caption + ' ' + pk.tiktok.hashtags.join(' ')).length <= 2200, 'الحد 2200 حرف مع الهاشتاغات.');
  if (pk.instagram) add('هاشتاغات إنستغرام', pk.instagram.hashtags.length <= 5, pk.instagram.hashtags.length + ' من 5 (حد إنستغرام).');
  if (pk.x) add('منشور X', pk.x.post.length <= 280, pk.x.post.length + ' حرف من 280.');
  if (pk.linkedin) add('منشور LinkedIn', pk.linkedin.post.length <= 3000, pk.linkedin.post.length + ' حرف من 3000.');
  const concept = prod.thumbnail?.data?.concepts?.[prod.thumbnail.chosen ?? 0];
  if (concept) add('نص الصورة المصغرة', wordsOf(prod.thumbnail.text ?? concept.text).length <= 4, 'من 0 إلى 4 كلمات تُقرأ في صورة صغيرة.', true);
  add('إفصاح الذكاء الاصطناعي', true, 'عند النشر تُفعَّل علامة «محتوى مولّد بالذكاء الاصطناعي» في كل منصة تدعمها.');
  return out;
}

// ---- Channel radar ----------------------------------------------------------------

function median(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return 0;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

const ageDays = (video, now = Date.now()) => Math.max(1, (now - Date.parse(video.publishedAt)) / 86400000);

// Adds per-video signals: views/day and the ratio to the channel's median views,
// with Shorts and long videos compared only with their own kind.
function scoreVideos(videos, now = Date.now()) {
  const groups = { short: [], long: [] };
  for (const v of videos) groups[v.short ? 'short' : 'long'].push(v.views);
  const med = { short: median(groups.short), long: median(groups.long) };
  return videos.map((v) => {
    const m = med[v.short ? 'short' : 'long'];
    return { ...v, perDay: Math.round(v.views / ageDays(v, now)), ratio: m > 0 && groups[v.short ? 'short' : 'long'].length >= 3 ? Math.round((v.views / m) * 10) / 10 : null };
  });
}

// Outliers: at least `min`× the channel median for the same format.
function outliers(videos, min = 2) {
  return videos.filter((v) => v.ratio != null && v.ratio >= min).sort((a, b) => b.ratio - a.ratio);
}

function compact(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (abs >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (abs >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}

// Text block for the "ideas" skill. Each video gets a reference (V1, V2…) that ideas cite.
// Returns { text, refs } where refs maps a reference to its video.
function radarSignals({ mine, competitors = [], searches = [] }, now = Date.now(), maxVideos = 120) {
  const refs = {};
  const lines = [];
  let n = 0;
  const line = (v, source) => {
    if (n >= maxVideos) return;
    n++;
    const ref = 'V' + n;
    refs[ref] = { id: v.id, title: v.title, channelTitle: v.channelTitle, views: v.views };
    lines.push(ref + ' | ' + source + ' | ' + (v.short ? 'short' : 'long ' + clock(v.seconds)) + ' | ' + compact(v.views) + ' views | ' + (v.ratio != null ? v.ratio + 'x channel median' : 'n/a median') + ' | ' + compact(v.perDay) + '/day | ' + Math.round(ageDays(v, now)) + 'd old | "' + v.title + '"');
  };
  for (const c of competitors) {
    if (!c.videos?.length) continue;
    lines.push('', 'COMPETITOR: ' + c.channel.title + ' (' + compact(c.channel.subscribers) + ' subs)');
    const scored = scoreVideos(c.videos, now);
    const top = [...outliers(scored, 1.5), ...scored.sort((a, b) => b.perDay - a.perDay)].filter((v, i, a) => a.findIndex((x) => x.id === v.id) === i).slice(0, 10);
    top.forEach((v) => line(v, c.channel.title));
  }
  for (const s of searches) {
    if (!s.videos?.length) continue;
    lines.push('', 'NICHE SEARCH "' + s.q + '" (last ' + s.days + ' days, sorted by views/day)');
    s.videos.map((v) => ({ ...v, perDay: Math.round(v.views / ageDays(v, now)), ratio: null })).sort((a, b) => b.perDay - a.perDay).slice(0, 15)
      .forEach((v) => line(v, v.channelTitle + (v.channelSubscribers != null ? ' (' + compact(v.channelSubscribers) + ' subs)' : '')));
  }
  let myText = '';
  if (mine?.channel) {
    const scored = scoreVideos(mine.videos || [], now);
    const best = outliers(scored, 1.3).slice(0, 5);
    const worst = scored.filter((v) => v.ratio != null).sort((a, b) => a.ratio - b.ratio).slice(0, 3);
    myText = [
      mine.channel.title + ' — ' + compact(mine.channel.subscribers) + ' subs, ' + compact(mine.channel.videos) + ' videos.',
      'Median views: shorts ' + compact(median(scored.filter((v) => v.short).map((v) => v.views))) + ', long ' + compact(median(scored.filter((v) => !v.short).map((v) => v.views))) + '.',
      best.length ? 'My best (vs my median): ' + best.map((v) => '"' + v.title + '" ' + v.ratio + 'x').join('; ') : '',
      worst.length ? 'My weakest: ' + worst.map((v) => '"' + v.title + '" ' + v.ratio + 'x').join('; ') : '',
      scored.length < 3 ? 'Sample too small for conclusions about my channel.' : '',
    ].filter(Boolean).join('\n');
  }
  return { text: lines.join('\n').trim(), myChannel: myText, refs };
}
