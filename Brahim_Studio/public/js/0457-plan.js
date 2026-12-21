// Editing, clipping, publishing and learning plans (pure functions, no DOM).
// - buildEditPlan(): cuts every scene into camera moves on sentence and word boundaries,
//   the way an editor punches in and pans across an illustration, and picks varied
//   transitions between scenes.
// - Clip helpers snap AI-picked Shorts to whole sentences.
// - buildVidiqKit(): the publishing plan that Claude follows with vidIQ.
// - performanceRows(): the numbers the learning loop reviews.

// Camera moves on a still: zoom and pan (-1…1) from → to over the shot.
const FRAMINGS = {
  wide: { z: [1.03, 1.09], x: [0, 0], y: [0, -0.05] },
  push: { z: [1.12, 1.26], x: [0, 0], y: [-0.1, -0.22] },
  close: { z: [1.4, 1.48], x: [-0.3, -0.24], y: [-0.28, -0.3] },
  closeR: { z: [1.4, 1.48], x: [0.3, 0.24], y: [-0.24, -0.28] },
  panL: { z: [1.24, 1.26], x: [0.62, -0.62], y: [-0.05, -0.05] },
  panR: { z: [1.24, 1.26], x: [-0.62, 0.62], y: [-0.05, -0.05] },
  pull: { z: [1.34, 1.1], x: [0, 0], y: [-0.18, -0.02] },
  tilt: { z: [1.26, 1.26], x: [0, 0], y: [0.55, -0.45] },
};
const FOLLOW_UPS = ['close', 'panR', 'pull', 'closeR', 'tilt', 'panL', 'push'];
const TRANSITIONS = {
  short: ['whip', 'zoom', 'cut', 'whip', 'fade', 'zoom', 'cut'],
  long: ['fade', 'whip', 'dip', 'fade', 'zoom', 'cut', 'whip'],
};
const TRANSITION_SECONDS = { fade: 0.35, whip: 0.28, zoom: 0.3, dip: 0.5, cut: 0 };

const easeInOut = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
const sentenceEnd = (w) => /[.!?…؟]["'”’)]*$/.test(w || '');

// Timed words → sentences.
function sentencesFromWords(words) {
  const out = [];
  let cur = null;
  for (const w of words) {
    if (!w.word?.trim()) continue;
    if (!cur) cur = { start: w.start, end: w.end, text: w.word.trim() };
    else { cur.text += ' ' + w.word.trim(); cur.end = w.end; }
    if (sentenceEnd(w.word)) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

// Shots for every scene, cut near multiples of the target length on a word start
// (a sentence start when one is close), never shorter than `minShot`.
function buildEditPlan({ timeline, words = [], format = 'short', animated = [] }) {
  const target = format === 'short' ? 2.8 : 5.5;
  const minShot = format === 'short' ? 1.3 : 2.6;
  const starts = words.map((w, i) => ({ t: w.start, sentence: i === 0 || sentenceEnd(words[i - 1].word) }));
  const shots = [];
  const transitions = [];
  timeline.forEach((sc, s) => {
    const len = sc.end - sc.start;
    const cuts = [sc.start];
    if (!animated[s] && len >= target * 1.6) {
      const k = Math.round(len / target);
      for (let j = 1; j < k; j++) {
        const ideal = sc.start + (j * len) / k;
        let best = null;
        let bestScore = Infinity;
        for (const c of starts) {
          if (c.t <= cuts[cuts.length - 1] + minShot || c.t >= sc.end - minShot) continue;
          const d = Math.abs(c.t - ideal);
          if (d > target * 0.45) continue;
          const score = d - (c.sentence ? target * 0.3 : 0);
          if (score < bestScore) { bestScore = score; best = c.t; }
        }
        if (best == null && ideal > cuts[cuts.length - 1] + minShot && ideal < sc.end - minShot) best = ideal;
        if (best != null) cuts.push(best);
      }
    }
    let prev = null;
    cuts.forEach((start, j) => {
      const end = j + 1 < cuts.length ? cuts[j + 1] : sc.end;
      let framing;
      if (animated[s]) framing = 'wide';
      else if (j === 0) framing = s % 3 === 1 ? 'push' : 'wide';
      else {
        framing = FOLLOW_UPS[(s * 3 + j) % FOLLOW_UPS.length];
        if (framing === prev) framing = FOLLOW_UPS[(s * 3 + j + 1) % FOLLOW_UPS.length];
      }
      prev = framing;
      shots.push({ scene: s, start, end, framing });
    });
    if (s > 0) {
      const list = TRANSITIONS[format] || TRANSITIONS.short;
      const kind = list[(s - 1) % list.length];
      transitions.push({ at: sc.start, scene: s, kind, dur: Math.min(TRANSITION_SECONDS[kind], len / 3) });
    }
  });
  return { shots, transitions };
}

function shotIndexAt(shots, t) {
  let lo = 0;
  let hi = shots.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (shots[mid].start <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}

function framingAt(shot, t) {
  const f = FRAMINGS[shot.framing] || FRAMINGS.wide;
  const p = easeInOut(Math.min(1, Math.max(0, (t - shot.start) / Math.max(0.1, shot.end - shot.start))));
  const lerp = ([a, b]) => a + (b - a) * p;
  return { zoom: lerp(f.z), panX: lerp(f.x), panY: lerp(f.y) };
}

// The transition in progress at t: it starts on the cut and lasts `dur`, the outgoing shot
// held on its last framing while the incoming one takes over.
function transitionAt(transitions, t) {
  for (const tr of transitions) {
    if (tr.dur > 0 && t >= tr.at && t < tr.at + tr.dur) return { ...tr, p: (t - tr.at) / tr.dur };
  }
  return null;
}

// On-screen text windows: the hook card on scene 1, then each scene's label for a few
// seconds after its start (with a short pop-in).
function labelWindows({ scenes, timeline, hookText = '', format = 'short' }) {
  const out = [];
  scenes.forEach((sc, i) => {
    const tl = timeline[i];
    if (!tl) return;
    const text = i === 0 ? (hookText || sc.onScreenText || '') : sc.onScreenText || '';
    if (!text) return;
    const len = tl.end - tl.start;
    const show = i === 0 ? Math.min(len, format === 'short' ? 2.6 : 3.5) : Math.min(len * 0.7, format === 'short' ? 2.4 : 4.5);
    const start = tl.start + (i === 0 ? 0 : 0.2);
    out.push({ start, end: start + Math.max(1, show), text, kind: i === 0 ? 'hook' : 'label' });
  });
  return out;
}

const parseClock = (t) => {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

// Chapter lower-thirds for long videos (the first chapter at 0:00 is the hook: skipped).
function chapterMarks(chapters = [], duration = Infinity) {
  return chapters.map((c, i) => ({ t: parseClock(c.time), label: c.label, n: i + 1 })).filter((c) => c.t != null && c.t > 0 && c.t < duration - 5);
}

// When the end card appears: on the first words of the engagement question in the last
// seconds of the narration, else 4 seconds before the end of the voice.
function endCardStart({ words = [], question = '', voiceEnd }) {
  const clean = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const q = (question || '').split(/\s+/).map(clean).filter(Boolean);
  if (q.length >= 2) {
    for (let i = words.length - 1; i >= 0 && words[i].start >= voiceEnd - 40; i--) {
      if (clean(words[i].word) === q[0] && clean(words[i + 1]?.word || '') === q[1]) return words[i].start;
    }
  }
  return Math.max(0, voiceEnd - 4);
}

// Snaps an AI-picked clip to whole sentences and keeps it 15–59 s.
function snapClip(clip, sentences) {
  if (!sentences.length) return null;
  let first = sentences.findIndex((s) => s.end > clip.start + 0.3);
  if (first < 0) return null;
  if (sentences[first].start < clip.start - 1.5 && first + 1 < sentences.length && sentences[first + 1].start - clip.start < 1.5) first++;
  let last = first;
  while (last + 1 < sentences.length && sentences[last + 1].start < clip.end - 0.8) last++;
  while (last > first && sentences[last].end - sentences[first].start > 59) last--;
  const start = Math.max(0, sentences[first].start - 0.08);
  const end = sentences[last].end + 0.12;
  return end - start >= 15 && end - start <= 60 ? { ...clip, start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100 } : null;
}

// "start-end | sentence" lines for the clips skill.
function clipTranscript(sentences, maxChars = 29000) {
  let out = '';
  for (const s of sentences) {
    const line = s.start.toFixed(1) + '-' + s.end.toFixed(1) + ' | ' + s.text + '\n';
    if (out.length + line.length > maxChars) break;
    out += line;
  }
  return out.trim();
}

// ---- Publishing ----------------------------------------------------------------------

const YT_CATEGORIES = { 'Film & Animation': 1, 'Autos & Vehicles': 2, Music: 10, 'Pets & Animals': 15, Sports: 17, 'Travel & Events': 19, Gaming: 20, 'People & Blogs': 22, Comedy: 23, Entertainment: 24, 'News & Politics': 25, 'Howto & Style': 26, Education: 27, 'Science & Technology': 28, 'Nonprofits & Activism': 29 };
const categoryIdFor = (name) => YT_CATEGORIES[Object.keys(YT_CATEGORIES).find((k) => k.toLowerCase() === String(name || '').toLowerCase().replace(/ and /, ' & '))] || 27;

function tzOffsetMs(ms, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - Math.floor(ms / 1000) * 1000;
}

// The next `hour`:00 in `timeZone` at least `minLeadMinutes` from now, plus `days` days.
function nextLocalSlot(now, { hour = 18, timeZone = 'America/New_York', days = 0, minLeadMinutes = 45 } = {}) {
  const local = new Date(now + tzOffsetMs(now, timeZone));
  for (let d = 0; d < 10; d++) {
    const guess = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + d, hour);
    let utc = guess - tzOffsetMs(guess, timeZone);
    utc = guess - tzOffsetMs(utc, timeZone);
    if (utc >= now + minLeadMinutes * 60000) return new Date(utc + days * 86400000 - (tzOffsetMs(utc + days * 86400000, timeZone) - tzOffsetMs(utc, timeZone))).toISOString();
  }
  return new Date(now + 86400000).toISOString();
}

function youtubeIdFrom(text) {
  const s = String(text || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(s);
  return m ? m[1] : null;
}

// The publishing plan Claude follows with vidIQ: one post per video file, each with its
// destinations in the shape of vidiq_social_post_draft_create. Only the owner's explicit
// choices are written (privacy, TikTok comments and music confirmation, AI labels);
// account ids are left out (Claude reads them from vidIQ at publish time).
function buildVidiqKit(prod, plan, { files = {}, createdAt = new Date().toISOString(), attribution = '' } = {}) {
  const pk = prod.package?.platforms || {};
  const tags = (l) => (l?.length ? '\n\n' + l.join(' ') : '');
  const withCredit = (text) => (attribution ? text + '\n\n' + attribution : text);
  const engagement = prod.script?.engagement || null;
  const yt = plan.choices?.youtube || {};
  const tt = plan.choices?.tiktok || {};
  const ig = plan.choices?.instagram || {};
  const youtube = ({ title, text, tags: t = [], category }) => ({
    platform: 'YOUTUBE', title: String(title || '').slice(0, 100), text: withCredit(text).slice(0, 5000), tags: t.slice(0, 30), categoryId: categoryIdFor(category),
    privacyStatus: yt.privacyStatus, containsSyntheticMedia: yt.containsSyntheticMedia,
  });
  const tiktok = (text) => ({ platform: 'TIKTOK', text: withCredit(text).slice(0, 2200), privacyLevel: tt.privacyLevel, allowComment: tt.allowComment, musicUsageConfirmed: tt.musicUsageConfirmed, isAiGenerated: !!tt.isAiGenerated });
  const instagram = (text) => ({ platform: 'INSTAGRAM', text: withCredit(text).slice(0, 2200), ...(ig.isAiGenerated ? { isAiGenerated: true } : {}) });
  const long = prod.brief.format === 'long';
  const posts = [];
  const main = [];
  if (long && plan.platforms.includes('youtube') && pk.youtube) {
    const chapters = pk.youtube.chapters?.length ? '\n\n' + pk.youtube.chapters.map((c) => c.time + ' ' + c.label).join('\n') : '';
    main.push(youtube({ title: pk.youtube.title, text: pk.youtube.description + chapters, tags: pk.youtube.tags, category: pk.youtube.category }));
  }
  if (!long) {
    const sh = pk.shorts || (pk.youtube && { title: pk.youtube.title, description: pk.youtube.description, hashtags: [] });
    if (plan.platforms.includes('shorts') && sh) main.push(youtube({ title: sh.title, text: sh.description + tags(sh.hashtags), tags: pk.youtube?.tags || [], category: pk.youtube?.category }));
    if (plan.platforms.includes('tiktok') && pk.tiktok) main.push(tiktok(pk.tiktok.caption + tags(pk.tiktok.hashtags)));
    if (plan.platforms.includes('instagram') && pk.instagram) main.push(instagram(pk.instagram.caption + tags(pk.instagram.hashtags)));
  }
  if (main.length) {
    posts.push({
      key: 'main', label: prod.title, video: files.video || null, thumbnail: long ? files.thumbnail || null : null, publishAt: plan.publishAt || null, destinations: main,
      pinnedComment: (long ? pk.youtube?.pinnedComment : null) || engagement?.pinnedComment || null,
    });
  }
  (prod.clips || []).forEach((clip, i) => {
    if (!clip.assetId || !plan.clips?.includes(i)) return;
    const dests = [];
    if (plan.clipPlatforms?.includes('shorts')) dests.push(youtube({ title: clip.title, text: clip.caption + tags((clip.hashtags || []).slice(0, 3)), tags: (pk.youtube?.tags || []).slice(0, 10), category: pk.youtube?.category }));
    if (plan.clipPlatforms?.includes('tiktok')) dests.push(tiktok(clip.caption + tags(clip.hashtags)));
    if (plan.clipPlatforms?.includes('instagram')) dests.push(instagram(clip.caption + tags(clip.hashtags)));
    if (dests.length) posts.push({ key: 'short-' + (i + 1), label: 'Short ' + (i + 1) + ': ' + clip.title, video: files.clips?.[i] || null, thumbnail: null, publishAt: plan.clipTimes?.[i] || null, destinations: dests, pinnedComment: engagement?.pinnedComment || null });
  });
  return {
    app: 'Brahim Studio',
    kind: 'vidiq-publish-kit',
    version: 1,
    createdAt,
    production: { id: prod.id, title: prod.title, format: prod.brief.format, seconds: Math.round(prod.render?.duration || 0), approvedAt: prod.approval?.at || null },
    rules: [
      'Call vidiq_social_account_list and use the account of each platform that can publish. Never guess account ids.',
      'Upload each video with vidiq_video_upload (or let the owner pick the file with vidiq_file_upload) and the thumbnail with vidiq_upload_image.',
      'Create one draft per post with vidiq_social_post_draft_create, using exactly the destinations, texts, settings and publishAt written here. Fields left out were not chosen by the owner: ask, never fill them in.',
      'Show every draft with its settings to the owner and call vidiq_social_post_publish only after they approve it in their own words. Then check vidiq_social_post_status and give the links.',
    ],
    posts,
    afterPublish: [
      long ? 'YouTube Studio: pin the first comment (pinnedComment), add an end screen over the last 8 seconds (left clean for it), and upload the .srt captions.' : 'Pin the first comment where the platform allows it (pinnedComment).',
      posts.some((p) => p.key.startsWith('short-')) ? 'YouTube Studio: on each Short, set the related video to the full video.' : '',
      'Paste the published links into Brahim Studio (production → روابط النشر) so the learning loop can read the numbers.',
    ].filter(Boolean),
  };
}

// Problems that block the kit (Arabic, for the owner).
function kitProblems(prod, plan, { approved = false, now = Date.now() } = {}) {
  const out = [];
  if (!prod.render) out.push('ركّب الفيديو النهائي أولًا.');
  else if (!approved) out.push('وافق على الفيديو النهائي أولًا (بعد فحص الجودة).');
  const clipPicked = !!plan.clips?.length;
  const yt = plan.platforms.includes('youtube') || plan.platforms.includes('shorts') || (clipPicked && plan.clipPlatforms?.includes('shorts'));
  const tt = plan.platforms.includes('tiktok') || (clipPicked && plan.clipPlatforms?.includes('tiktok'));
  if (!plan.platforms.length && !clipPicked) out.push('اختر منصة واحدة على الأقل.');
  if (clipPicked && !plan.clipPlatforms?.length) out.push('اختر منصة للمقاطع القصيرة.');
  if (yt && !['public', 'unlisted', 'private'].includes(plan.choices?.youtube?.privacyStatus)) out.push('YouTube: اختر من يمكنه المشاهدة.');
  if (yt && plan.choices?.youtube?.privacyStatus === 'unlisted' && (plan.publishAt || plan.clipTimes?.some(Boolean))) out.push('YouTube: «غير مدرج» لا يمكن جدولته. اختر «عام» أو «خاص» مع موعد، أو انشر الآن.');
  if (yt && typeof plan.choices?.youtube?.containsSyntheticMedia !== 'boolean') out.push('YouTube: أجب عن سؤال «محتوى واقعي معدّل أو اصطناعي».');
  if (tt && !['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'].includes(plan.choices?.tiktok?.privacyLevel)) out.push('TikTok: اختر من يمكنه المشاهدة.');
  if (tt && typeof plan.choices?.tiktok?.allowComment !== 'boolean') out.push('TikTok: اختر هل تسمح بالتعليقات.');
  if (tt && plan.choices?.tiktok?.musicUsageConfirmed !== true) out.push('TikTok: وافق على «تأكيد استعمال الموسيقى» الخاص بتيك توك.');
  const ig = plan.platforms.includes('instagram') || (clipPicked && plan.clipPlatforms?.includes('instagram'));
  if (ig && prod.render && !isH264(prod.render)) out.push('Instagram: الفيديو ليس MP4 H.264 وإنستغرام لا يقبله. ركّبه من Safari على iPhone أو Chrome على الحاسوب، أو ألغِ إنستغرام.');
  const times = [plan.publishAt, ...(plan.clipTimes || [])].filter(Boolean);
  if (times.some((t) => !(Date.parse(t) > now + 10 * 60000))) out.push('مواعيد النشر يجب أن تكون في المستقبل (10 دقائق على الأقل).');
  return out;
}

// ---- Quality check ------------------------------------------------------------------

const VIDIQ_LINK_MAX = 299 * 1048576;
const isH264 = (r) => !!r && r.mime.includes('mp4') && !/codecs="?(vp8|vp9|vp09|av01|av1)/i.test(r.codec || '');

// Checks of the finished video, its sound and its texts. Returns [{area, status, note}].
// `clipPlatforms`: where the Shorts cut from this video will go (they are cut after this
// check, with the same encoder, so the main file's codec decides for them too).
function qualityChecks(prod, { fileFound = true, measuredDuration = 0, expectedDuration = 0, music = null, clipPlatforms = [] } = {}) {
  const out = [];
  const add = (area, status, note) => out.push({ area, status, note });
  const r = prod.render;
  const vertical = prod.brief.format === 'short';
  const platforms = prod.brief.platforms || [];
  if (!r) return [{ area: 'الفيديو', status: 'fail', note: 'لا يوجد فيديو نهائي.' }];
  add('ملف الفيديو', fileFound ? 'pass' : 'fail', fileFound ? 'موجود في هذا الجهاز.' : 'الملف غير موجود في هذا الجهاز: أعد التركيب.');
  // Sound.
  out.push(...mixChecks(prod.mix?.stats, { music, platforms }));
  add('صوت الفيديو', r.audio === 'master' ? 'pass' : 'fail', r.audio === 'master' ? 'الفيديو يستعمل الصوت النهائي المعالج.' : 'الفيديو رُكّب بالتعليق الخام: أعد التركيب بعد خطوة الميكساج.');
  // The sound inside the saved file (a recorder can save a silent track).
  if (typeof r.audioLevel === 'number') add('الصوت داخل الملف', r.audioLevel >= -60 ? 'pass' : 'fail', r.audioLevel >= -60 ? 'الملف فيه صوت مسموع.' : 'الملف بدون صوت: اضغط «إعادة» في «المونتاج والتركيب» (مجاني). التطبيق يتأكد الآن من الصوت قبل الحفظ ويغيّر صيغة التسجيل إذا لزم.');
  else add('الصوت داخل الملف', 'warn', 'تعذر على هذا المتصفح قراءة صوت الملف: شغّل الفيديو بالصوت وتأكد أنك تسمع التعليق.');
  // Picture and file.
  const [w, h] = vertical ? [1080, 1920] : [1920, 1080];
  add('الدقة', r.width === w && r.height === h ? 'pass' : 'fail', r.width + '×' + r.height + (vertical ? ' (عمودي 9:16)' : ' (أفقي 16:9)'));
  // Instagram Reels takes H.264/HEVC only; YouTube and TikTok also take VP9 and WebM.
  const toInstagram = [...platforms, ...clipPlatforms].includes('instagram');
  add('الترميز', isH264(r) ? 'pass' : toInstagram ? 'fail' : 'warn', isH264(r) ? 'MP4 H.264 — تقبله كل المنصات.' : 'ليس MP4 H.264' + (toInstagram ? ': إنستغرام لا يقبله. ركّب الفيديو من Safari على iPhone أو Chrome على الحاسوب، أو أزل إنستغرام من منصات القناة.' : ': يوتيوب وتيك توك يقبلانه، لكن H.264 أضمن (Safari على iPhone أو Chrome على الحاسوب).'));
  const mb = Math.round((r.size / 1048576) * 10) / 10;
  add('حجم الملف', r.size <= VIDIQ_LINK_MAX ? 'pass' : 'warn', mb + ' MB' + (r.size <= VIDIQ_LINK_MAX ? '' : ' — أكبر من 299 MB: يُرفع لـ vidIQ من ملف (وليس من رابط).'));
  if (measuredDuration > 0 && expectedDuration > 0) add('مدة الملف', Math.abs(measuredDuration - expectedDuration) <= 1.5 ? 'pass' : 'warn', clock(measuredDuration) + (Math.abs(measuredDuration - expectedDuration) <= 1.5 ? ' (مطابقة للصوت)' : ' بدل ' + clock(expectedDuration) + ' المتوقعة: شاهد النهاية.'));
  else add('مدة الملف', 'warn', 'تعذر قياس مدة الملف في هذا المتصفح: شاهد الفيديو حتى النهاية.');
  if (Number.isFinite(r.frames) && r.frames > 0) {
    const ratio = (r.dropped || 0) / (r.frames + (r.dropped || 0));
    add('سلاسة الصورة', ratio <= 0.01 ? 'pass' : ratio <= 0.04 ? 'warn' : 'fail', ratio <= 0.01 ? 'بدون تقطيع يُذكر.' : Math.round(ratio * 100) + '% من الإطارات ضاعت أثناء التسجيل' + (ratio > 0.04 ? ': أعد التركيب مع إبقاء الصفحة ظاهرة وإغلاق التطبيقات الأخرى.' : '.'));
  }
  if (r.lumas?.length) {
    const dark = r.lumas.filter((x) => x.luma < 8);
    add('إطارات سوداء', dark.length ? 'warn' : 'pass', dark.length ? 'إطار شبه أسود عند ' + dark.map((x) => clock(x.t)).join('، ') + ': تأكد من صور المشاهد.' : 'كل العينات فيها صورة.');
  }
  // Content.
  if (!vertical) add('الصورة المصغرة', prod.thumbnail?.finalAssetId ? 'pass' : 'warn', prod.thumbnail?.finalAssetId ? 'جاهزة.' : 'لا توجد صورة مصغرة: يوتيوب سيختار إطارًا عشوائيًا.');
  if (prod.review?.ai) add('مراجعة المساعد', prod.review.ai.verdict === 'ready' ? 'pass' : 'warn', prod.review.ai.score + '/100' + (prod.review.ai.verdict === 'ready' ? '' : ' — راجع التعديلات المقترحة.'));
  for (const c of productionChecks(prod)) if (c.status !== 'pass') out.push(c);
  for (const [i, c] of (prod.clips || []).entries()) {
    if (!c.assetId) continue;
    const ratio = (c.dropped || 0) / Math.max(1, (c.frames || 0) + (c.dropped || 0));
    if (ratio > 0.04) add('المقطع ' + (i + 1), 'warn', Math.round(ratio * 100) + '% إطارات ضائعة.');
  }
  return out;
}

// ---- Learning loop ------------------------------------------------------------------

const normTitle = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// The owner's videos with their latest numbers: radar uploads of my channel, matched to
// productions by YouTube id (or exact title), plus published productions not in the list.
function performanceRows(productions, mineVideos = [], now = Date.now()) {
  const byId = new Map();
  for (const prod of productions) {
    const ids = [prod.published?.youtube?.videoId, ...(prod.clips || []).map((c) => c.published?.youtube?.videoId)].filter(Boolean);
    ids.forEach((id) => byId.set(id, prod));
  }
  const byTitle = new Map();
  for (const prod of productions) {
    for (const t of [prod.title, prod.package?.platforms?.youtube?.title, prod.package?.platforms?.shorts?.title]) if (t) byTitle.set(normTitle(t), prod);
  }
  const rows = [];
  const seen = new Set();
  for (const v of mineVideos) {
    const prod = byId.get(v.id) || byTitle.get(normTitle(v.title)) || null;
    seen.add(v.id);
    rows.push({ id: v.id, title: v.title, short: !!v.short, seconds: v.seconds || 0, publishedAt: v.publishedAt, views: v.views, likes: v.likes, comments: v.comments, productionId: prod?.id || null, hook: prod?.script?.hook?.spoken || '', question: prod?.script?.engagement?.question || '' });
  }
  for (const prod of productions) {
    const last = prod.stats?.[prod.stats.length - 1];
    const id = prod.published?.youtube?.videoId;
    if (!id || seen.has(id) || !last) continue;
    rows.push({ id, title: prod.package?.platforms?.youtube?.title || prod.title, short: prod.brief.format === 'short', seconds: Math.round(prod.render?.duration || 0), publishedAt: prod.published.youtube.at, views: last.views, likes: last.likes, comments: last.comments, productionId: prod.id, hook: prod.script?.hook?.spoken || '', question: prod.script?.engagement?.question || '' });
  }
  const scored = scoreVideos(rows.filter((r) => r.publishedAt && Number.isFinite(r.views)), now);
  return scored.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

function learnVideosText(rows, now = Date.now()) {
  return rows.slice(0, 60).map((r, i) => [
    'M' + (i + 1), r.short ? 'short' : 'long ' + clock(r.seconds), Math.round(ageDays(r, now)) + 'd old', compact(r.views) + ' views', compact(r.perDay) + '/day',
    compact(r.likes) + ' likes', compact(r.comments) + ' comments', r.ratio != null ? r.ratio + 'x median' : 'n/a median', '"' + r.title + '"',
    r.hook ? 'hook: "' + r.hook + '"' : '', r.question ? 'end question: "' + r.question + '"' : '',
  ].filter(Boolean).join(' | ')).join('\n');
}
