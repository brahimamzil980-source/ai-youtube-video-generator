// Content Factory: idea → angles & hooks → script → scene images → (scene videos) →
// narration → timed captions → music & effects mix → thumbnail → publishing texts →
// review → edited video → quality check → Shorts cut from a long video → owner approval.
// A production keeps every step's result. Its scenes are an ordinary story with
// projects, so the existing generation, video polling, sync and scene editor apply.

const FACTORY_PLATFORM_LABELS = { youtube: 'YouTube (طويل)', shorts: 'YouTube Shorts', tiktok: 'TikTok', instagram: 'Instagram Reels', facebook: 'Facebook', x: 'X', linkedin: 'LinkedIn' };
const FACTORY_DURATIONS = {
  short: [[30, '30 ثانية'], [45, '45 ثانية'], [60, '60 ثانية'], [90, '90 ثانية']],
  long: [[180, '3 دقائق'], [300, '5 دقائق'], [480, '8 دقائق'], [540, '9 دقائق ⭐'], [600, '10 دقائق'], [720, '12 دقيقة'], [900, '15 دقيقة']],
};
const FACTORY_STEPS = [
  { key: 'angles', label: 'الزوايا والخطافات', skill: 'hook-writer' },
  { key: 'script', label: 'السكريبت', skill: 'WATCH · Retention Ladder · CHAIN' },
  { key: 'images', label: 'صور المشاهد', skill: 'image-prompt' },
  { key: 'videos', label: 'تحريك المشاهد', skill: 'ai-video' },
  { key: 'voice', label: 'التعليق الصوتي', skill: 'ai-voiceover' },
  { key: 'captions', label: 'الترجمة على الفيديو والتوقيت', skill: 'captions' },
  { key: 'mix', label: 'الموسيقى والمؤثرات والميكساج', skill: 'ai-music-and-sound · −14 LUFS' },
  { key: 'thumbnail', label: 'الصورة المصغرة', skill: 'thumbnail-design' },
  { key: 'package', label: 'العناوين والوصف والهاشتاغات', skill: 'INDEX · caption-writer · hashtags' },
  { key: 'review', label: 'المراجعة قبل النشر', skill: 'preflight' },
  { key: 'render', label: 'المونتاج والفيديو النهائي', skill: 'لقطات · انتقالات · ترجمة كلمة بكلمة' },
  { key: 'qc', label: 'فحص الجودة', skill: 'preflight · platform-specs' },
  { key: 'clips', label: 'مقاطع Shorts من الفيديو الطويل', skill: 'captions-and-clipping' },
  { key: 'approve', label: 'موافقتك', skill: 'شاهد ثم وافق' },
];
// Results that become outdated when a step is redone.
const AFTER_RENDER = ['render', 'qc', 'clips', 'approve'];
const FACTORY_INVALIDATES = {
  script: ['voice', 'captions', 'mix', 'thumbnail', 'package', 'review', ...AFTER_RENDER],
  images: AFTER_RENDER, videos: AFTER_RENDER,
  voice: ['captions', 'mix', 'package', 'review', ...AFTER_RENDER],
  captions: ['mix', ...AFTER_RENDER], mix: AFTER_RENDER,
  thumbnail: ['review', 'qc', 'approve'], package: ['review', 'qc', 'approve'], review: ['qc', 'approve'],
  render: ['qc', 'clips', 'approve'], qc: ['approve'], clips: ['approve'],
};
const TEXT_STEPS = ['angles', 'script', 'thumbnail', 'package', 'review', 'clips'];
const CORE_BRIEF = ['idea', 'brand', 'characterId', 'format', 'seconds', 'language'];

let currentProductionId = null;
let factoryBusy = false;
let factoryStop = false;
let factoryRunning = null;
const factoryErrors = new Map(); // productionId + ':' + step → message (this session only)

const currentProduction = () => db.productions.find((x) => x.id === currentProductionId) || null;
const productionStory = (prod) => db.stories.find((st) => st.id === prod.storyId) || null;
const productionScenes = (prod) => { const st = productionStory(prod); return st ? storyScenes(st) : []; };
const factoryRatio = (brief) => (brief.format === 'short' ? '9:16' : '16:9');
const narrationText = (prod) => productionScenes(prod).map((p) => (p.narration || '').trim()).filter(Boolean).join('\n\n');
const touchProduction = (prod) => { prod.updatedAt = new Date().toISOString(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function factoryCheckStop() {
  if (factoryStop) throw Error('تم الإيقاف. ما تمّ محفوظ، ويمكنك المتابعة لاحقًا.');
}

function factoryProgress(done, total, message) {
  $('fprogress').classList.toggle('hidden', !(total > 0));
  $('fprogress').max = Math.max(total, 1);
  $('fprogress').value = done;
  if (message) $('fstatus').textContent = message;
}

// ---- Brief form ---------------------------------------------------------------

function fillFactoryForm() {
  const character = $('fcharacter');
  const previous = character.value;
  character.replaceChildren(new Option('بدون شخصية ثابتة', ''));
  db.characters.forEach((c) => character.add(new Option(c.name + (c.image ? ' 🖼' : ''), c.id)));
  const ch = db.channel;
  character.value = db.characters.some((c) => c.id === previous) ? previous : db.characters.some((c) => c.id === ch.characterId) && $('fbrand').value === ch.brand ? ch.characterId : '';
  if (!$('fplatforms').children.length) {
    $('fbrand').value = [...$('fbrand').options].some((o) => o.value === ch.brand) ? ch.brand : $('fbrand').value;
    $('flang').value = ch.language;
    $('faudience').value = ch.audience;
    $('fprovider').value = ch.provider;
    $('fquality').value = ch.quality;
    for (const [key, label] of Object.entries(FACTORY_PLATFORM_LABELS)) {
      const l = node('label', null, 'chip');
      const box = node('input');
      box.type = 'checkbox';
      box.value = key;
      box.checked = channelPlatforms($('fformat').value).includes(key);
      box.onchange = briefChanged;
      l.append(box, document.createTextNode(label));
      $('fplatforms').append(l);
    }
  }
  if (!factoryBusy) $('fprovider').value = writerFor($('fprovider').value);
  $('fvoicenote').textContent = 'الصوت: ' + voiceLabel(ch.voice) + ' — نفس الصوت في كل الفيديوهات (يتغير من «ملف القناة» فقط).';
  fillDurations();
}

const channelPlatforms = (format) => (format === 'long' ? db.channel.longPlatforms : db.channel.shortPlatforms);
const channelSeconds = (format) => (format === 'long' ? db.channel.longSeconds : db.channel.shortSeconds);

function fillDurations(selected) {
  const format = $('fformat').value;
  const keep = selected ?? Number($('fseconds').value);
  $('fseconds').replaceChildren(...FACTORY_DURATIONS[format].map(([v, l]) => new Option(l, v)));
  const fallback = FACTORY_DURATIONS[format].some(([v]) => v === channelSeconds(format)) ? channelSeconds(format) : FACTORY_DURATIONS[format][1][0];
  $('fseconds').value = FACTORY_DURATIONS[format].some(([v]) => v === keep) ? keep : fallback;
}

function readBrief() {
  return {
    idea: $('fidea').value.trim(),
    brand: $('fbrand').value,
    characterId: $('fcharacter').value,
    format: $('fformat').value,
    seconds: Number($('fseconds').value),
    language: $('flang').value,
    goal: $('fgoal').value,
    platforms: [...document.querySelectorAll('#fplatforms input:checked')].map((i) => i.value),
    audience: $('faudience').value.trim(),
    provider: $('fprovider').value,
    quality: $('fquality').value,
    voice: db.channel.voice,
    transcribe: $('ftranscribe').value,
    animate: $('fanimate').checked,
  };
}

function writeBrief(b) {
  $('fidea').value = b.idea;
  $('fbrand').value = b.brand;
  $('fformat').value = b.format;
  fillDurations(b.seconds);
  $('flang').value = b.language;
  $('fgoal').value = b.goal;
  document.querySelectorAll('#fplatforms input').forEach((i) => (i.checked = b.platforms.includes(i.value)));
  $('faudience').value = b.audience || '';
  $('fprovider').value = b.provider;
  $('fquality').value = b.quality;
  $('ftranscribe').value = b.transcribe || 'whisper';
  $('fanimate').checked = !!b.animate;
  fillFactoryForm();
  $('fcharacter').value = db.characters.some((c) => c.id === b.characterId) ? b.characterId : '';
}

// Form edits go to the open production. Core fields (idea, format…) only while no
// script exists: afterwards they would describe a different video.
function briefChanged() {
  const prod = currentProduction();
  if (!prod || factoryBusy) return;
  const brief = readBrief();
  const locked = !!prod.script;
  for (const [k, v] of Object.entries(brief)) if (!locked || !CORE_BRIEF.includes(k)) prod.brief[k] = v;
  touchProduction(prod);
  save();
  renderFactoryView();
}

function serverBrief(b) {
  const character = db.characters.find((c) => c.id === b.characterId);
  return {
    idea: b.idea, brand: b.brand, format: b.format, seconds: b.seconds, language: b.language, goal: b.goal, platforms: b.platforms,
    audience: (b.audience || '').slice(0, 500) || null,
    character: character ? { name: character.name.slice(0, 100), description: character.description.slice(0, 2000) } : null,
    learnings: b.brand === db.channel.brand && db.channel.learnings.rules ? db.channel.learnings.rules.slice(0, 2500) : null,
  };
}

function briefProblem(b) {
  if (!b.idea) return db.productions.length ? 'افتح إنتاجك من «إنتاجاتك» (زر «فتح») أسفل هذا الزر، أو اكتب فكرة جديدة.' : 'اكتب فكرة الفيديو أولًا.';
  if (!b.platforms.length) return 'اختر منصة واحدة على الأقل.';
  if (!providerStatus?.providers?.[b.provider]?.configured) return 'الكاتب المختار غير مفعّل. أضف مفتاحه من «الاتصال والبيانات».';
  return null;
}

function createProduction(brief, source = null) {
  const now = new Date().toISOString();
  const prod = { id: crypto.randomUUID(), title: brief.idea.slice(0, 80), brief: { ...brief }, source, angles: null, chosenHook: null, script: null, storyId: null, voice: null, captions: null, thumbnail: null, package: null, review: null, mix: null, render: null, qc: null, clips: [], approval: null, publishPlan: null, published: null, stats: [], posts: [], createdAt: now, updatedAt: now };
  db.productions.push(prod);
  save();
  currentProductionId = prod.id;
  return prod;
}

// ---- Skills -------------------------------------------------------------------

async function runFactorySkill(prod, skill, context) {
  return api('/api/skills/run', { provider: prod.brief.provider, skill, brief: serverBrief(prod.brief), context });
}

async function stepAngles(prod) {
  factoryProgress(0, 1, 'المساعد يبحث عن أقوى زاوية ويكتب خطافات بآليات مختلفة…');
  const r = await runFactorySkill(prod, 'angles', {});
  prod.angles = { ...r.data, model: r.model, provider: r.provider };
  prod.chosenHook = r.data.recommended.hook;
}

async function dropProductionStory(prod) {
  const st = productionStory(prod);
  if (!st) return;
  const scenes = storyScenes(st);
  db.projects = db.projects.filter((p) => p.storyId !== st.id);
  db.stories = db.stories.filter((x) => x.id !== st.id);
  prod.storyId = null;
  save();
  for (const p of scenes) for (const out of p.outputs) await forgetAsset(out.assetId);
}

function createStoryFromScript(prod) {
  const now = new Date().toISOString();
  const b = prod.brief;
  const st = { id: crypto.randomUUID(), title: prod.script.title, idea: b.idea, brand: b.brand, provider: b.provider, model: prod.script.model, characterId: b.characterId || '', ratio: factoryRatio(b), language: b.language, sceneIds: [], narration: null, productionId: prod.id, createdAt: now, updatedAt: now };
  prod.script.scenes.forEach((sc, i) => {
    const p = {
      id: crypto.randomUUID(), storyId: st.id, productionId: prod.id, sceneIndex: i, title: st.title + ' — ' + (i + 1), brand: b.brand, mode: 'image', ratio: st.ratio,
      duration: clipSeconds(sc.seconds), quality: b.quality, characterId: st.characterId, rawPrompt: sc.imagePrompt, narration: sc.narration, motionPrompt: sc.motionPrompt,
      onScreenText: sc.onScreenText, sceneSeconds: sc.seconds, reference: '', outputs: [], jobs: [], createdAt: now, updatedAt: now,
    };
    p.text = scenePrompt(st, p);
    db.projects.push(p);
    st.sceneIds.push(p.id);
  });
  db.stories.push(st);
  return st;
}

async function stepScript(prod) {
  const hook = prod.angles?.hooks?.[prod.chosenHook] || null;
  const angle = hook ? prod.angles.angles[hook.angle] : null;
  factoryProgress(0, 1, 'كتابة السكريبت: الخطاف أولًا، ثم سلم الاحتفاظ بالمشاهد، ثم الختام والحلقة…');
  const r = await runFactorySkill(prod, 'script', {
    scenes: sceneCountFor(prod.brief.format, prod.brief.seconds),
    hook: hook ? { spoken: hook.spoken, onScreenText: hook.onScreenText, visual: hook.visual } : null,
    angle: angle ? (angle.name + ': ' + angle.promise).slice(0, 800) : '',
  });
  await dropProductionStory(prod);
  prod.script = { ...r.data, model: r.model, provider: r.provider };
  prod.title = r.data.title;
  prod.storyId = createStoryFromScript(prod).id;
}

async function stepImages(prod) {
  const st = productionStory(prod);
  const targets = productionScenes(prod).filter((p) => !latestOutput(p, 'image'));
  let done = 0;
  for (const p of targets) {
    factoryCheckStop();
    factoryProgress(done, targets.length, 'صورة المشهد ' + (p.sceneIndex + 1) + ' (' + (done + 1) + ' من ' + targets.length + ')…');
    p.quality = prod.brief.quality;
    p.ratio = st.ratio;
    p.text = scenePrompt(st, p);
    try {
      await requestImage(p);
    } catch (e) {
      throw Error('توقف عند صورة المشهد ' + (p.sceneIndex + 1) + ': ' + e.message);
    }
    done++;
    renderFactorySteps();
  }
}

async function stepVideos(prod) {
  const st = productionStory(prod);
  const targets = productionScenes(prod).filter((p) => latestOutput(p, 'image') && !latestOutput(p, 'video') && !pendingVideo(p));
  let done = 0;
  for (const p of targets) {
    factoryCheckStop();
    factoryProgress(done, targets.length, 'إرسال تحريك المشهد ' + (p.sceneIndex + 1) + ' (' + (done + 1) + ' من ' + targets.length + ')…');
    const blob = await assetBlob(latestOutput(p, 'image').assetId);
    if (!blob) throw Error('صورة المشهد ' + (p.sceneIndex + 1) + ' غير متاحة في هذا الجهاز.');
    p.duration = clipSeconds(p.sceneSeconds);
    p.ratio = st.ratio;
    const reference = await cropReference(await blobToDataUrl(blob), ...VIDEO_SIZES[st.ratio]);
    try {
      await startVideoJob(p, reference, sceneVideoPrompt(p));
    } catch (e) {
      throw Error('توقف عند تحريك المشهد ' + (p.sceneIndex + 1) + ': ' + e.message);
    }
    done++;
  }
}

// Waits (while the page stays open) for scene videos that are still generating.
async function waitForVideos(prod, maxMinutes = 25) {
  const until = Date.now() + maxMinutes * 60_000;
  pollJobs();
  while (Date.now() < until) {
    const scenes = productionScenes(prod);
    const pending = scenes.filter(pendingVideo).length;
    if (!pending) return;
    factoryCheckStop();
    factoryProgress(scenes.length - pending, scenes.length, 'في انتظار ' + pending + ' فيديو قيد التوليد لدى المزوّد… (المشاهد الجاهزة تُستعمل مباشرة)');
    await sleep(8000);
  }
  $('fstatus').textContent = 'بعض الفيديوهات لم تكتمل بعد: ستُستعمل صورها المتحركة بدلًا منها.';
}

function mediaDuration(blob) {
  return new Promise((resolve) => {
    const el = document.createElement(blob.type.startsWith('video') ? 'video' : 'audio');
    const url = URL.createObjectURL(blob);
    const done = (d) => { URL.revokeObjectURL(url); resolve(Number.isFinite(d) && d > 0 ? d : 0); };
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      if (Number.isFinite(el.duration)) return done(el.duration);
      el.ondurationchange = () => { if (Number.isFinite(el.duration)) done(el.duration); };
      el.currentTime = 1e9; // forces the real duration on streams without a header
    };
    el.onerror = () => done(0);
    setTimeout(() => done(el.duration), 15000);
    el.src = url;
  });
}

function voiceJob(prod) {
  const style = [db.channel.voiceStyle, prod.script.voiceDirection].filter(Boolean).join(' ').slice(0, 450);
  return narrationJob({ text: narrationText(prod), voice: prod.brief.voice || db.channel.voice, language: prod.brief.language, format: 'mp3', rate: '1', style: style || null });
}

async function stepVoice(prod) {
  const text = narrationText(prod);
  if (!text) throw Error('لا يوجد نص تعليق في المشاهد.');
  if (text.length > LONG_TEXT_MAX_CHARS) throw Error('نص التعليق أطول من ' + LONG_TEXT_MAX_CHARS + ' حرف.');
  const entry = await generateNarration(voiceJob(prod), prod.title + ' — narration', {
    onProgress: (done, total, message) => factoryProgress(done, total, 'التعليق الصوتي: ' + message),
    shouldStop: () => factoryStop,
  });
  const blob = await assetBlob(entry.assetId);
  const duration = blob ? await mediaDuration(blob) : 0;
  prod.voice = { assetId: entry.assetId, duration, chars: text.length, voice: entry.voice, model: entry.model };
  const st = productionStory(prod);
  if (st) { st.narration = entry.assetId; touchStory(st); }
}

const transcribeAvailable = (prod) => prod.brief.transcribe === 'whisper' && !!providerStatus?.media?.transcribe?.configured;

async function stepCaptions(prod) {
  const blob = await assetBlob(prod.voice.assetId);
  if (!blob) throw Error('ملف التعليق الصوتي غير متاح في هذا الجهاز.');
  let duration = prod.voice.duration || await mediaDuration(blob);
  let words = null;
  let source = 'estimate';
  let model = null;
  let note = '';
  if (transcribeAvailable(prod)) {
    if (blob.size > providerStatus.media.transcribe.maxBytes) note = 'الملف أكبر من حد التفريغ: استُعمل التوقيت التقديري.';
    else {
      factoryProgress(0, 1, 'تفريغ الصوت للحصول على توقيت كل كلمة…');
      try {
        const r = await api('/api/transcribe', { audio: await blobToDataUrl(blob), language: prod.brief.language });
        words = r.words;
        source = 'whisper';
        model = r.model;
        if (!duration) duration = r.duration;
      } catch (e) {
        note = 'تعذر التفريغ (' + e.message + '): استُعمل التوقيت التقديري.';
      }
    }
  }
  if (!duration) duration = prod.brief.seconds;
  if (!words) words = estimateWords(narrationText(prod), duration);
  const cues = cuesFromWords(words, { maxChars: prod.brief.format === 'short' ? 24 : 42 });
  const scenes = productionScenes(prod);
  const timeline = sceneTimeline(scenes, words, duration).map((t) => ({ start: Math.round(t.start * 100) / 100, end: Math.round(t.end * 100) / 100 }));
  const r2 = (x) => Math.round(x * 100) / 100;
  prod.captions = {
    source, model, duration, cues: cues.map((c) => ({ start: r2(c.start), end: r2(c.end), text: c.text })), scenes: timeline, sceneIds: scenes.map((p) => p.id), note,
    words: words.filter((w) => w.word.trim()).map((w) => ({ word: w.word.trim(), start: r2(w.start), end: r2(w.end) })),
  };
  prod.voice.duration = duration;
}

async function stepThumbnail(prod, { regenerateImage = false } = {}) {
  if (!prod.thumbnail?.data) {
    factoryProgress(0, 2, 'تصميم أفكار الصورة المصغرة (عنصر واحد بارز، عاطفة، تباين، 0–4 كلمات)…');
    const r = await runFactorySkill(prod, 'thumbnail', { title: prod.script.title.slice(0, 300), summary: narrationText(prod).slice(0, 6000), hook: (prod.script.hook?.spoken || '').slice(0, 400) });
    const chosen = r.data.recommended;
    prod.thumbnail = { data: r.data, chosen, text: r.data.concepts[chosen].text, model: r.model, baseAssetId: null, finalAssetId: null };
    save();
  }
  factoryCheckStop();
  if (!prod.thumbnail.baseAssetId || regenerateImage) {
    const concept = prod.thumbnail.data.concepts[prod.thumbnail.chosen];
    const character = db.characters.find((c) => c.id === prod.brief.characterId);
    factoryProgress(1, 2, 'توليد صورة الخلفية للصورة المصغرة…');
    const prompt = buildPrompt({
      rawPrompt: concept.imagePrompt + '\n\nThumbnail composition: one dominant focal point, strong contrast, readable at small size. Keep clean, uncluttered space on the ' + concept.textPosition + ' side for a headline that will be added later. No text, letters or numbers in the image.',
      character, mode: 'image', ratio: factoryRatio(prod.brief),
    });
    const data = await api('/api/image', { prompt, ratio: factoryRatio(prod.brief), quality: prod.brief.quality === 'low' ? 'medium' : prod.brief.quality, references: character?.image ? [await normalizeReference(character.image)] : [] });
    const record = await putAsset(base64ToBlob(data.image, data.mime), { kind: 'image', productionId: prod.id, model: data.model });
    if (prod.thumbnail.baseAssetId) await forgetAsset(prod.thumbnail.baseAssetId);
    prod.thumbnail.baseAssetId = record.id;
    prod.thumbnail.model = data.model;
    save();
  }
  await composeProductionThumbnail(prod);
}

async function stepPackage(prod) {
  const scenes = productionScenes(prod);
  const duration = prod.captions?.duration || prod.voice?.duration || prod.brief.seconds;
  const starts = prod.captions?.scenes || sceneTimeline(scenes, [], duration);
  factoryProgress(0, 1, 'كتابة العنوان والوصف والفصول والوسوم والهاشتاغات لكل منصة…');
  const r = await runFactorySkill(prod, 'publish', {
    title: prod.script.title.slice(0, 300),
    narration: narrationText(prod).slice(0, 20000),
    hook: (prod.script.hook?.spoken || '').slice(0, 400),
    primaryKeyword: (prod.script.primaryKeyword || '').slice(0, 100),
    duration: Math.max(1, Math.round(duration)),
    sceneStarts: scenes.slice(0, 30).map((p, i) => ({ at: Math.round(starts[i]?.start || 0), note: (p.onScreenText || p.narration || '').slice(0, 120) })),
    question: (prod.script.engagement?.question || '').slice(0, 200),
  });
  prod.package = { ...r.data, model: r.model, provider: r.provider };
}

function reviewText(prod) {
  const scenes = productionScenes(prod);
  const starts = prod.captions?.scenes || [];
  const lines = ['TITLE: ' + prod.script.title, 'FORMAT: ' + prod.brief.format + ' · target ' + prod.brief.seconds + 's · actual ' + Math.round(prod.captions?.duration || prod.voice?.duration || 0) + 's', 'HOOK (spoken): ' + (prod.script.hook?.spoken || ''), 'HOOK (on-screen): ' + (prod.script.hook?.onScreenText || ''), 'HOOK (first frame): ' + (prod.script.hook?.visual || ''), '', 'SCENES'];
  scenes.forEach((p, i) => lines.push('#' + (i + 1) + ' at ' + clock(starts[i]?.start || 0) + ' | on-screen: ' + (p.onScreenText || '—') + ' | narration: ' + (p.narration || '')));
  lines.push('', 'LOOP/ENDING: ' + (prod.script.loop || ''), 'CTA: ' + (prod.script.cta || ''), 'END QUESTION: ' + (prod.script.engagement?.question || '—'));
  const concept = prod.thumbnail?.data?.concepts?.[prod.thumbnail.chosen];
  if (concept) lines.push('', 'THUMBNAIL: ' + concept.name + ' | focal: ' + concept.focalPoint + ' | emotion: ' + concept.emotion + ' | text: "' + (prod.thumbnail.text ?? concept.text) + '"');
  for (const [key, p] of Object.entries(prod.package?.platforms || {})) lines.push('', 'PLATFORM ' + key.toUpperCase(), JSON.stringify(p));
  lines.push('', 'AI DISCLOSURE: the publish kit marks the video as AI-generated / synthetic on YouTube, TikTok and Instagram.');
  return lines.join('\n').slice(0, 30000);
}

async function stepReview(prod) {
  factoryProgress(0, 1, 'مراجعة كل شيء قبل النشر: الخطاف، الوعد، الاحتفاظ، التغليف، الامتثال…');
  const r = await runFactorySkill(prod, 'review', { package: reviewText(prod) });
  prod.review = { ai: r.data, checks: productionChecks(prod), model: r.model, provider: r.provider };
}

// Decodes audio resampled to `fs` (mono: channels averaged).
async function decodeAt(blob, fs, channels) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OAC) throw Error('هذا المتصفح لا يدعم معالجة الصوت.');
  const ctx = new OAC(channels, 1, fs);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  if (channels === 1) {
    const out = Float32Array.from(buf.getChannelData(0));
    for (let c = 1; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i]; }
    if (buf.numberOfChannels > 1) for (let i = 0; i < out.length; i++) out[i] /= buf.numberOfChannels;
    return [out];
  }
  return [0, 1].map((c) => Float32Array.from(buf.getChannelData(Math.min(c, buf.numberOfChannels - 1))));
}

const libraryTrack = () => (db.channel.music.mode === 'library' ? db.music.find((t) => t.id === db.channel.music.trackId) || null : null);
const mixTail = (prod) => (prod.brief.format === 'long' ? 8 : 0.4); // long: a clean outro for the end screen

// Master soundtrack: the narration (cleaned and compressed), music ducked under speech,
// sound effects on cuts, labels and the end card; -14 LUFS, peaks under -1.5 dBFS.
async function stepMix(prod) {
  const ch = db.channel;
  const stereo = prod.brief.format === 'short';
  let fs = stereo ? 44100 : 32000;
  factoryProgress(0, 4, 'قراءة التعليق الصوتي…');
  const voiceBlob = await assetBlob(prod.voice.assetId);
  if (!voiceBlob) throw Error('ملف التعليق الصوتي غير متاح في هذا الجهاز.');
  let voice;
  try { voice = (await decodeAt(voiceBlob, fs, 1))[0]; } catch { fs = 44100; voice = (await decodeAt(voiceBlob, fs, 1))[0]; }
  const voiceDuration = voice.length / fs;
  const lead = 0.25;
  const tail = mixTail(prod);
  let music = null;
  let musicInfo = { mode: 'off' };
  if (ch.music.mode === 'library') {
    const track = libraryTrack();
    if (!track) throw Error('اختر موسيقى من المكتبة في «ملف القناة»، أو اختر «موسيقى مولّدة».');
    const fails = musicChecks(track, prod.brief.platforms).filter((c) => c.status === 'fail');
    if (fails.length) throw Error('الموسيقى «' + track.name + '»: ' + fails.map((c) => c.note).join(' '));
    const blob = await assetBlob(track.assetId);
    if (!blob) throw Error('ملف الموسيقى غير متاح في هذا الجهاز.');
    factoryProgress(1, 4, 'قراءة الموسيقى «' + track.name + '»…');
    music = await decodeAt(blob, fs, stereo ? 2 : 1);
    musicInfo = { mode: 'library', trackId: track.id, name: track.name, attribution: track.license === 'attribution' ? track.attribution : '' };
  } else if (ch.music.mode === 'auto') {
    factoryProgress(1, 4, 'تأليف موسيقى خلفية (' + MOOD_LABELS[ch.music.mood] + ')… قد تتوقف الصفحة لثوانٍ.');
    await sleep(60);
    music = ambientBed(lead + voiceDuration + tail + 1, fs, { mood: ch.music.mood, seed: hashSeed(prod.id), stereo });
    musicInfo = { mode: 'auto', mood: ch.music.mood };
  }
  const scenes = productionScenes(prod);
  const timeline = prod.captions.scenes;
  const words = prod.captions.words || estimateWords(narrationText(prod), voiceDuration);
  const question = prod.script?.engagement?.question;
  const sfx = ch.sfx ? sfxPlan({
    sceneStarts: timeline.map((t) => t.start),
    labels: labelWindows({ scenes: scenes.map((p) => ({ onScreenText: p.onScreenText })), timeline, hookText: prod.script?.hook?.onScreenText || '', format: prod.brief.format }).map((l) => l.start).filter((t) => t > 0.5),
    endCardAt: question ? endCardStart({ words, question, voiceEnd: voiceDuration }) : null,
    duration: voiceDuration, format: prod.brief.format,
  }) : [];
  factoryProgress(2, 4, 'الميكساج: تنظيف الصوت، خفض الموسيقى تحت الكلام، المؤثرات، ضبط القوة على −14 LUFS… قد تتوقف الصفحة لثوانٍ.');
  await sleep(60);
  const { channels, stats } = mixMaster({ voice, fs, music, musicLevel: ch.music.level, sfx, stereo, tail, lead });
  factoryProgress(3, 4, 'حفظ الصوت النهائي…');
  await sleep(30);
  const blob = new Blob([encodeWav(channels, fs, hashSeed(prod.id))], { type: 'audio/wav' });
  const record = await putAsset(blob, { kind: 'audio', productionId: prod.id, model: 'browser-mix' });
  if (prod.mix?.assetId) await forgetAsset(prod.mix.assetId);
  prod.mix = { assetId: record.id, size: blob.size, stats, music: musicInfo, sfx: sfx.map((e) => e.kind), at: record.createdAt };
}

async function stepRender(prod) {
  if (prod.brief.animate) await waitForVideos(prod);
  const result = await renderProductionVideo(prod, {
    onProgress: (done, total, message) => factoryProgress(done, total, message),
    shouldStop: () => factoryStop,
  });
  const record = await putAsset(result.blob, { kind: 'video', productionId: prod.id, model: 'browser-render' });
  if (prod.render?.assetId) await forgetAsset(prod.render.assetId);
  prod.render = {
    assetId: record.id, mime: result.blob.type, codec: result.codec, size: result.blob.size, duration: result.duration, width: result.width, height: result.height,
    frames: result.frames, dropped: result.dropped, lumas: result.lumas, audio: result.audio, audioLevel: result.audioLevel, bitrate: result.bitrate, createdAt: record.createdAt,
  };
  prod.qc = null;
  prod.approval = null;
}

// Automatic checks of the finished video, sound and texts before the owner watches it.
async function stepQc(prod) {
  factoryProgress(0, 1, 'فحص الجودة: الصوت، الصورة، الملف، المدة، النصوص…');
  const blob = await assetBlob(prod.render.assetId);
  const measured = blob ? await mediaDuration(blob) : 0;
  // Listens to the saved file itself (also catches older renders saved without sound).
  if (blob) prod.render.audioLevel = await fileAudioLevel(blob);
  const checks = qualityChecks(prod, { fileFound: !!blob, measuredDuration: measured, music: libraryTrackOf(prod), expectedDuration: (prod.mix?.stats?.duration || prod.render.duration), clipPlatforms: clipsOff(prod) ? [] : db.channel.shortPlatforms });
  prod.qc = { checks, renderAssetId: prod.render.assetId, at: new Date().toISOString() };
}

const libraryTrackOf = (prod) => (prod.mix?.music?.trackId ? db.music.find((t) => t.id === prod.mix.music.trackId) || null : null);
const clipsOff = (prod) => prod.brief.format !== 'long' || !db.channel.clips.enabled;

// Long videos: the strongest moments become vertical Shorts that point back to the video.
async function stepClips(prod) {
  const words = productionWords(prod);
  const sentences = sentencesFromWords(words);
  const voiceDuration = prod.captions?.duration || prod.voice.duration;
  const count = db.channel.clips.count;
  factoryProgress(0, count + 1, 'اختيار أقوى ' + count + ' لحظات تقف وحدها كمقاطع قصيرة…');
  const engagement = prod.script?.engagement;
  const r = await runFactorySkill(prod, 'clips', { title: prod.script.title.slice(0, 300), transcript: clipTranscript(sentences), question: (engagement?.question || '').slice(0, 200), duration: Math.max(60, Math.min(3600, Math.round(voiceDuration))), count });
  const picked = [];
  for (const c of r.data.clips) {
    const snapped = snapClip(c, sentences);
    if (snapped && !picked.some((x) => snapped.start < x.end && x.start < snapped.end)) picked.push(snapped);
  }
  if (!picked.length) throw Error('لم أجد مقطعًا مناسبًا (15–59 ثانية بجمل كاملة).');
  for (const old of prod.clips || []) if (old.assetId) await forgetAsset(old.assetId);
  prod.clips = picked.map((c) => ({ start: c.start, end: c.end, title: c.title, hook: c.hook, caption: c.caption, hashtags: c.hashtags, why: c.why, assetId: null }));
  save();
  const texts = END_TEXT[prod.brief.language] || END_TEXT.en;
  for (const [i, clip] of prod.clips.entries()) {
    factoryCheckStop();
    const result = await renderComposition(prod, {
      range: [clip.start, clip.end], outRatio: '9:16', title: clip.hook,
      card: { text: engagement?.onScreen || engagement?.question || texts.full, sub: texts.full, seconds: 2.6 },
      onProgress: (done, total, message) => factoryProgress(done, total, message),
      shouldStop: () => factoryStop, label: 'المقطع ' + (i + 1) + ' من ' + prod.clips.length,
    });
    const record = await putAsset(result.blob, { kind: 'video', productionId: prod.id, model: 'browser-clip' });
    Object.assign(clip, { assetId: record.id, mime: result.blob.type, codec: result.codec, size: result.blob.size, duration: result.duration, width: result.width, height: result.height, frames: result.frames, dropped: result.dropped });
    save();
  }
}

const STEP_RUNNERS = { angles: stepAngles, script: stepScript, images: stepImages, videos: stepVideos, voice: stepVoice, captions: stepCaptions, mix: stepMix, thumbnail: stepThumbnail, package: stepPackage, review: stepReview, render: stepRender, qc: stepQc, clips: stepClips };

// ---- Step state -----------------------------------------------------------------

function stepState(prod, key) {
  const scenes = productionScenes(prod);
  const all = (fn) => scenes.length > 0 && scenes.every(fn);
  switch (key) {
    case 'angles': return prod.angles ? 'done' : 'todo';
    case 'script': return prod.script && scenes.length ? 'done' : 'todo';
    case 'images': return all((p) => latestOutput(p, 'image')) ? 'done' : scenes.some((p) => latestOutput(p, 'image')) ? 'partial' : 'todo';
    case 'videos':
      if (!prod.brief.animate) return 'off';
      return all((p) => latestOutput(p, 'video')) ? 'done' : scenes.some(pendingVideo) ? 'waiting' : scenes.some((p) => latestOutput(p, 'video')) ? 'partial' : 'todo';
    case 'voice': return prod.voice ? 'done' : 'todo';
    case 'captions': return prod.captions ? 'done' : 'todo';
    case 'mix': return prod.mix ? 'done' : 'todo';
    case 'qc': return prod.qc && prod.qc.renderAssetId === prod.render?.assetId ? 'done' : 'todo';
    case 'clips':
      if (clipsOff(prod)) return 'off';
      return prod.clips?.length && prod.clips.every((c) => c.assetId) ? 'done' : prod.clips?.some((c) => c.assetId) ? 'partial' : 'todo';
    case 'approve': return approved(prod) ? 'done' : 'todo';
    case 'thumbnail': return prod.thumbnail?.finalAssetId ? 'done' : prod.thumbnail?.data ? 'partial' : 'todo';
    case 'package': return prod.package ? 'done' : 'todo';
    case 'review': return prod.review ? 'done' : 'todo';
    case 'render': return prod.render ? 'done' : 'todo';
  }
  return 'todo';
}

// Returns a message when a step cannot run yet.
function stepBlocked(prod, key) {
  const media = providerStatus?.media;
  const scenes = productionScenes(prod);
  const need = { script: null, images: 'script', videos: 'images', voice: 'script', captions: 'voice', mix: 'captions', thumbnail: 'script', package: 'script', review: 'package', render: 'mix', qc: 'render', clips: 'mix', approve: 'qc' }[key];
  if (key === 'images' && !scenes.length) return 'اكتب السكريبت أولًا.';
  if (key === 'videos' && !scenes.some((p) => latestOutput(p, 'image'))) return 'ولّد صور المشاهد أولًا.';
  if (key === 'render' && !scenes.some((p) => latestOutput(p, 'image') || latestOutput(p, 'video'))) return 'ولّد صور المشاهد أولًا.';
  if (need && need !== 'images' && stepState(prod, need) !== 'done') return 'يحتاج خطوة «' + FACTORY_STEPS.find((s) => s.key === need).label + '» أولًا.';
  if (key === 'approve') return approveProblem(prod) || 'شاهد الفيديو، ثم اضغط «موافق» أسفل الصفحة.';
  if (key === 'mix' && !(window.OfflineAudioContext || window.webkitOfflineAudioContext)) return 'هذا المتصفح لا يدعم معالجة الصوت.';
  if (['images', 'thumbnail'].includes(key) && !media?.image?.configured) return 'توليد الصور غير مفعّل (مفتاح OpenAI).';
  if (key === 'videos' && !media?.video?.configured) return 'توليد الفيديو غير مفعّل (مفتاح OpenAI).';
  if (key === 'voice' && !ttsFor(prod.brief.voice || db.channel.voice)?.configured) return isElevenVoice(prod.brief.voice || db.channel.voice) ? 'صوت ElevenLabs غير مفعّل (أضف مفتاح ElevenLabs).' : 'التعليق الصوتي غير مفعّل (مفتاح OpenAI).';
  if (TEXT_STEPS.includes(key) && !providerStatus?.providers?.[prod.brief.provider]?.configured) return 'الكاتب المختار غير مفعّل.';
  if (['render', 'clips'].includes(key) && !window.MediaRecorder) return 'هذا المتصفح لا يدعم تسجيل الفيديو.';
  return null;
}

function stepDetail(prod, key) {
  const scenes = productionScenes(prod);
  const count = (kind) => scenes.filter((p) => latestOutput(p, kind)).length;
  switch (key) {
    case 'angles': return prod.angles ? prod.angles.angles.length + ' زوايا · ' + prod.angles.hooks.length + ' خطافات · المختار: «' + (prod.angles.hooks[prod.chosenHook]?.spoken || '').slice(0, 70) + '»' : '';
    case 'script': return prod.script ? '«' + prod.script.title + '» · ' + scenes.length + ' مشاهد · ' + scenes.reduce((n, p) => n + (p.sceneSeconds || 0), 0) + ' ثانية مخططة' : '';
    case 'images': return scenes.length ? count('image') + ' من ' + scenes.length : '';
    case 'videos': return !prod.brief.animate ? 'غير مفعّل: المشاهد تتحرك بتقريب وتحريك للصورة (مجاني).' : scenes.length ? count('video') + ' من ' + scenes.length + (scenes.some(pendingVideo) ? ' · قيد التوليد' : '') : '';
    case 'voice': return prod.voice ? clock(prod.voice.duration) + ' · ' + voiceLabel(prod.voice.voice) + ' · ' + prod.voice.chars + ' حرف' : '';
    case 'captions': return prod.captions ? (prod.captions.source === 'whisper' ? 'توقيت دقيق (تفريغ)' : 'توقيت تقديري') + ' · ' + prod.captions.cues.length + ' سطر' + (prod.captions.note ? ' · ' + prod.captions.note : '') : '';
    case 'thumbnail': return prod.thumbnail?.data ? '«' + prod.thumbnail.data.concepts[prod.thumbnail.chosen].name + '»' + (prod.thumbnail.text ? ' · نص: ' + prod.thumbnail.text : '') : '';
    case 'package': return prod.package ? Object.keys(prod.package.platforms).map((k) => FACTORY_PLATFORM_LABELS[k] || k).join(' · ') : '';
    case 'review': return prod.review ? (prod.review.ai.verdict === 'ready' ? '✓ جاهز' : '⚠ يحتاج تعديلات') + ' · ' + prod.review.ai.score + '/100' : '';
    case 'render': return prod.render ? clock(prod.render.duration) + ' · ' + prod.render.width + '×' + prod.render.height + ' · ' + renderFormatLabel(prod.render) + ' · ' + Math.round(prod.render.size / 1048576 * 10) / 10 + ' MB' : '';
    case 'mix': return prod.mix ? prod.mix.stats.lufs.toFixed(1) + ' LUFS · ذروة ' + prod.mix.stats.peakDb.toFixed(1) + ' dB · ' + mixMusicLabel(prod.mix.music) + ' · ' + prod.mix.stats.sfxCount + ' مؤثر' : 'موسيقى: ' + mixMusicLabel({ mode: db.channel.music.mode, mood: db.channel.music.mood, name: libraryTrack()?.name }) + (db.channel.sfx ? ' · مؤثرات' : '');
    case 'qc': {
      if (stepState(prod, 'qc') !== 'done') return '';
      const n = (st) => prod.qc.checks.filter((c) => c.status === st).length;
      return n('fail') ? '✗ ' + n('fail') + ' مشكلة تمنع الموافقة' : '✓ ' + n('pass') + ' سليم' + (n('warn') ? ' · ⚠ ' + n('warn') + ' ملاحظة' : '');
    }
    case 'clips': return clipsOff(prod) ? (prod.brief.format === 'long' ? 'متوقف من ملف القناة.' : 'للفيديو الطويل فقط.') : prod.clips?.length ? prod.clips.filter((c) => c.assetId).length + ' من ' + prod.clips.length + ' · ' + prod.clips.map((c) => Math.round(c.end - c.start) + 'ث').join('، ') : db.channel.clips.count + ' مقاطع 9:16 تشير للفيديو الكامل';
    case 'approve': return approved(prod) ? '✓ وافقت في ' + new Date(prod.approval.at).toLocaleString('ar-MA') : '';
  }
  return '';
}

// ---- Approval -------------------------------------------------------------------------

// Approval covers this exact video (and its Shorts): a new render or new clips need a new one.
const approvalClipIds = (prod) => (clipsOff(prod) ? [] : (prod.clips || []).map((c) => c.assetId));
const approved = (prod) => !!prod.approval && !!prod.render && prod.approval.renderAssetId === prod.render.assetId && (prod.approval.clipIds || []).join() === approvalClipIds(prod).join();

function approveProblem(prod) {
  if (!prod.render) return 'ركّب الفيديو النهائي أولًا.';
  if (stepState(prod, 'qc') !== 'done') return 'شغّل «فحص الجودة» أولًا.';
  const fails = prod.qc.checks.filter((c) => c.status === 'fail');
  if (fails.length) return 'فحص الجودة وجد ' + fails.length + ' مشكلة: ' + fails.map((c) => c.area).join('، ') + '. أصلحها ثم أعد الفحص.';
  if (!clipsOff(prod) && stepState(prod, 'clips') !== 'done') return 'ركّب مقاطع Shorts أولًا (أو أوقفها من «ملف القناة»).';
  return null;
}

// ---- Running steps ------------------------------------------------------------------

function paidLinesFor(prod, keys) {
  const lines = [];
  const media = providerStatus.media;
  const b = prod.brief;
  const scenes = productionScenes(prod);
  const sceneCount = scenes.length || sceneCountFor(b.format, b.seconds);
  const text = keys.filter((k) => TEXT_STEPS.includes(k) && stepState(prod, k) !== 'done' && stepState(prod, k) !== 'off').length;
  if (text) lines.push('• ' + text + ' طلبات كتابة لـ ' + (b.provider === 'openai' ? 'OpenAI' : 'Claude'));
  if (keys.includes('images')) {
    const n = scenes.length ? scenes.filter((p) => !latestOutput(p, 'image')).length : sceneCount;
    if (n) lines.push('• ' + (scenes.length ? '' : 'حوالي ') + n + ' صورة مشاهد بنموذج ' + media.image.model + ' (جودة ' + b.quality + ')');
  }
  if (keys.includes('videos') && b.animate) {
    const n = scenes.length ? scenes.filter((p) => !latestOutput(p, 'video') && !pendingVideo(p)).length : sceneCount;
    if (n) lines.push('• ' + (scenes.length ? '' : 'حوالي ') + n + ' فيديو بنموذج ' + media.video.model + ' (4–12 ثانية لكل مشهد)');
  }
  if (keys.includes('voice') && !prod.voice) {
    const tts = ttsFor(b.voice || db.channel.voice);
    lines.push('• تعليق صوتي MP3 من ' + (tts?.provider || 'OpenAI') + ' بنموذج ' + (tts?.model || '') + ' (' + (scenes.length ? narrationText(prod).length + ' حرف' : 'حوالي ' + Math.round(b.seconds * 15) + ' حرف') + ')');
  }
  if (keys.includes('captions') && !prod.captions && transcribeAvailable(prod)) lines.push('• تفريغ صوتي للتوقيت بنموذج ' + media.transcribe.model + ' (حوالي ' + Math.ceil(b.seconds / 60) + ' دقيقة صوت)');
  if (keys.includes('thumbnail') && !prod.thumbnail?.baseAssetId) lines.push('• صورة خلفية واحدة للصورة المصغرة');
  if (keys.includes('mix') && !prod.mix) lines.push('• ميكساج الصوت والموسيقى والمؤثرات في المتصفح (مجاني)');
  if (keys.includes('render') && !prod.render) lines.push('• مونتاج وتركيب الفيديو النهائي في المتصفح (مجاني، يستغرق مدة الفيديو تقريبًا ويحتاج بقاء الصفحة مفتوحة)');
  if (keys.includes('clips') && !clipsOff(prod) && stepState(prod, 'clips') !== 'done') lines.push('• تركيب ' + db.channel.clips.count + ' مقاطع Shorts في المتصفح (مجاني، حوالي دقيقة لكل مقطع)');
  return lines;
}

async function runFactorySteps(prod, keys, { confirmed = false } = {}) {
  if (factoryBusy) return;
  if (!providerStatus) return toast('تعذر التحقق من حالة الخادم. حدّث الصفحة.');
  if (!confirmed) {
    const lines = paidLinesFor(prod, keys);
    // Writing requests follow the app's usual rule (no dialog); media generation always asks.
    const paid = lines.some((l) => !l.includes('مجاني') && !l.includes('طلبات كتابة'));
    if (paid && !confirmPaid(lines)) return;
  }
  factoryBusy = true;
  factoryStop = false;
  updateFactoryButtons();
  try {
    for (const key of keys) {
      if ((key === 'videos' && !prod.brief.animate) || (key === 'clips' && clipsOff(prod)) || key === 'approve') continue;
      const blocked = stepBlocked(prod, key);
      if (blocked) throw Error('«' + FACTORY_STEPS.find((s) => s.key === key).label + '»: ' + blocked);
      factoryCheckStop();
      factoryRunning = key;
      factoryErrors.delete(prod.id + ':' + key);
      renderFactorySteps();
      try {
        await STEP_RUNNERS[key](prod);
      } catch (e) {
        factoryErrors.set(prod.id + ':' + key, e.message);
        throw e;
      } finally {
        touchProduction(prod);
        save();
      }
    }
    factoryProgress(0, 0, keys.length > 1 ? 'اكتمل الإنتاج ✓ شاهد الفيديو وراجع فحص الجودة، ثم اضغط «موافق» وانشر عبر vidIQ.' : 'تمت الخطوة ✓');
  } catch (e) {
    $('fstatus').textContent = e.message + ' ما تمّ محفوظ، ولم تتم إعادة أي طلب تلقائيًا.';
  } finally {
    factoryBusy = false;
    factoryRunning = null;
    $('fprogress').classList.add('hidden');
    renderFactoryView();
    updateFactoryButtons();
  }
}

const FULL_ORDER = ['angles', 'script', 'images', 'videos', 'voice', 'captions', 'mix', 'thumbnail', 'package', 'review', 'render', 'qc', 'clips'];

async function runFullProduction(prod, { confirmed = false } = {}) {
  const keys = FULL_ORDER.filter((k) => (k !== 'videos' || prod.brief.animate) && (k !== 'clips' || !clipsOff(prod)) && stepState(prod, k) !== 'done');
  if (!keys.length) return toast('كل الخطوات مكتملة. استعمل «إعادة» في خطوة معينة.');
  return runFactorySteps(prod, keys, { confirmed });
}

// A production keeps the voice it was made with. Before approval, it can move to the
// channel's current voice: the narration and everything built on it is made again.
function renderVoiceSwitch(prod) {
  const box = $('fvoiceswitch');
  const voice = prod.brief.voice || db.channel.voice;
  const show = voice !== db.channel.voice && !prod.approval;
  box.classList.toggle('hidden', !show);
  if (!show) return box.replaceChildren();
  const p = node('p', 'هذا الفيديو بصوت ' + voiceLabel(voice) + '، وصوت القناة الآن ' + voiceLabel(db.channel.voice) + '. ', 'hint');
  p.append(button('استعمال صوت القناة لهذا الفيديو', () => switchProductionVoice(prod)));
  box.replaceChildren(p);
}

async function switchProductionVoice(prod) {
  if (factoryBusy) return;
  if (!ttsFor(db.channel.voice)?.configured) return toast('صوت القناة غير مفعّل: أضف مفتاحه من «الاتصال والبيانات».');
  const redo = ['voice', ...FACTORY_INVALIDATES.voice].filter((k) => stepState(prod, k) !== 'todo' && stepState(prod, k) !== 'off');
  if (!confirm('تغيير صوت هذا الفيديو إلى ' + voiceLabel(db.channel.voice) + '؟ ستُعاد هذه الخطوات: ' + (redo.map((k) => FACTORY_STEPS.find((s) => s.key === k).label).join('، ') || 'لا شيء بعد') + '. بعدها اضغط «⚡ إنتاج كامل».')) return;
  for (const k of redo) await clearStep(prod, k);
  prod.brief.voice = db.channel.voice;
  save();
  toast('تم. اضغط «⚡ إنتاج كامل» ليُكمل الباقي بالصوت الجديد.');
  renderFactoryView();
}

// Redo one step: clears the results it makes outdated (after a confirmation).
async function redoStep(prod, key) {
  if (factoryBusy) return;
  const state = stepState(prod, key);
  if (state === 'done' && key === 'images') return toast('لإعادة صورة مشهد معيّن: «فتح المشاهد للتعديل» ثم زر «صورة» في المشهد.');
  if (state === 'done' && key === 'videos') return toast('لإعادة تحريك مشهد معيّن: «فتح المشاهد للتعديل» ثم زر «فيديو» في المشهد.');
  const outdated = state === 'done' ? (FACTORY_INVALIDATES[key] || []).filter((k) => stepState(prod, k) !== 'todo' && stepState(prod, k) !== 'off') : [];
  if (key === 'script' && productionScenes(prod).some((p) => p.outputs.length) && !confirm('إعادة كتابة السكريبت تنشئ مشاهد جديدة وتحذف صور وفيديوهات المشاهد الحالية. متابعة؟')) return;
  if (outdated.length && !confirm('إعادة هذه الخطوة تجعل هذه النتائج قديمة وستُحذف: ' + outdated.map((k) => FACTORY_STEPS.find((s) => s.key === k).label).join('، ') + '. متابعة؟')) return;
  if (state === 'done') {
    for (const k of outdated) await clearStep(prod, k);
    if (key !== 'script') await clearStep(prod, key);
    save();
  }
  return runFactorySteps(prod, [key]);
}

async function clearStep(prod, key) {
  if (key === 'angles') prod.angles = null;
  if (key === 'voice' && prod.voice) {
    const st = productionStory(prod);
    if (st && st.narration === prod.voice.assetId) st.narration = null;
    prod.voice = null; // the audio file stays in «ملفاتك الصوتية»
  }
  if (key === 'captions') prod.captions = null;
  if (key === 'thumbnail' && prod.thumbnail) {
    for (const id of [prod.thumbnail.baseAssetId, prod.thumbnail.finalAssetId]) if (id) await forgetAsset(id);
    prod.thumbnail = null;
  }
  if (key === 'package') prod.package = null;
  if (key === 'review') prod.review = null;
  if (key === 'render' && prod.render) {
    await forgetAsset(prod.render.assetId);
    prod.render = null;
  }
  if (key === 'mix' && prod.mix) {
    await forgetAsset(prod.mix.assetId);
    prod.mix = null;
  }
  if (key === 'qc') prod.qc = null;
  if (key === 'clips') {
    for (const c of prod.clips || []) if (c.assetId) await forgetAsset(c.assetId);
    prod.clips = [];
  }
  if (key === 'approve') prod.approval = null;
  touchProduction(prod);
}

// ---- Rendering the page ----------------------------------------------------------

function renderFactoryList() {
  const list = $('flist');
  list.replaceChildren();
  if (!db.productions.length) list.append(node('p', 'لا توجد إنتاجات بعد.', 'hint'));
  // A final video whose production is gone from the list can still be played and downloaded.
  orphanFinalVideos().then((orphans) => {
    if (!orphans.length || !list.isConnected) return;
    const note = node('p', 'وُجد ' + (orphans.length === 1 ? 'فيديو نهائي محفوظ' : orphans.length + ' فيديوهات نهائية محفوظة') + ' في هذا المتصفح من إنتاج غير موجود في القائمة. ', 'hint');
    note.append(button('عرض الملفات المحفوظة', showRecoveredFiles, 'primary'));
    list.prepend(note);
  });
  db.productions.slice().reverse().forEach((prod) => {
    const done = FACTORY_STEPS.filter((s) => ['done', 'off'].includes(stepState(prod, s.key))).length;
    const row = node('div', null, 'storyitem');
    const info = node('div');
    const published = prod.published && Object.keys(prod.published).length;
    info.append(node('strong', prod.title || prod.brief.idea.slice(0, 60)), node('small', ' · ' + (prod.brief.format === 'short' ? 'قصير' : 'طويل') + ' · ' + done + '/' + FACTORY_STEPS.length + ' خطوات' + (published || prod.posts?.some((p) => p.status === 'published') ? ' · منشور ✓' : approved(prod) ? ' · موافق عليه ✓' : '')));
    row.append(info, button(prod.id === currentProductionId ? 'مفتوح' : 'فتح', () => openProduction(prod)));
    list.append(row);
  });
}

function openProduction(prod) {
  currentProductionId = prod.id;
  writeBrief(prod.brief);
  renderFactoryView();
  window.scrollTo({ top: 0 });
}

function renderFactorySteps() {
  const prod = currentProduction();
  const list = $('fsteps');
  if (!prod) return list.replaceChildren();
  list.replaceChildren();
  FACTORY_STEPS.forEach((s, i) => {
    const state = factoryRunning === s.key ? 'running' : stepState(prod, s.key);
    const error = factoryErrors.get(prod.id + ':' + s.key);
    const li = node('li', null, 'step ' + (error && state !== 'done' ? 'error' : state === 'done' ? 'done' : state === 'running' ? 'running' : ''));
    li.append(node('span', state === 'done' ? '✓' : String(i + 1), 'num'));
    const text = node('div');
    text.append(node('strong', s.label), node('small', error && state !== 'done' ? error : stepDetail(prod, s.key) || s.skill));
    li.append(text);
    const blocked = stepBlocked(prod, s.key);
    const isApprove = s.key === 'approve';
    const label = state === 'running' ? '…' : isApprove ? (state === 'done' ? 'عرض' : 'مراجعة') : state === 'off' ? 'تفعيل' : state === 'done' ? 'إعادة' : state === 'partial' ? 'إكمال' : state === 'waiting' ? 'متابعة' : 'تشغيل';
    const b = button(label, () => {
      if (isApprove) return $('fapprove').scrollIntoView({ behavior: 'smooth' });
      if (state === 'off' && s.key === 'videos') { $('fanimate').checked = true; briefChanged(); return; }
      if (state === 'off' && s.key === 'clips') { db.channel.clips.enabled = true; touchChannel(); renderFactoryView(); return; }
      if (state === 'waiting') return pollJobs();
      redoStep(prod, s.key);
    });
    b.disabled = factoryBusy || (isApprove ? !prod.render || stepState(prod, 'qc') !== 'done' : state === 'off' ? s.key === 'clips' && prod.brief.format !== 'long' : !!blocked);
    if (blocked && state !== 'off' && !isApprove) b.title = blocked;
    li.append(b);
    list.append(li);
  });
}

function copyBlock(title, text) {
  const wrap = node('div', null, 'copyblock');
  if (title) wrap.append(node('h4', title));
  const pre = node('pre', text);
  pre.dir = 'auto';
  wrap.append(pre, button('نسخ', async () => {
    try { await navigator.clipboard.writeText(text); toast('تم النسخ'); } catch { toast('تعذر النسخ. حدد النص وانسخه يدويًا'); }
  }));
  return wrap;
}

function renderHooks(prod) {
  const box = $('fhooks');
  box.replaceChildren();
  if (!prod.angles) return;
  const details = node('details');
  details.open = !prod.script;
  details.append(node('summary', 'الزوايا والخطافات (' + prod.angles.hooks.length + ')'));
  prod.angles.angles.forEach((a, i) => {
    const p = node('p', null, 'hint');
    p.append(node('strong', 'زاوية ' + (i + 1) + ': ' + a.name + ' — '), document.createTextNode(a.promise + (a.whyItWorks ? ' · ' + a.whyItWorks : '')));
    details.append(p);
  });
  prod.angles.hooks.forEach((h, i) => {
    const card = node('div', null, 'hookcard' + (i === prod.chosenHook ? ' chosen' : ''));
    const q = node('p', '«' + h.spoken + '»');
    q.dir = 'auto';
    card.append(q);
    if (h.onScreenText) { const t = node('p', 'على الشاشة: ' + h.onScreenText, 'hint'); card.append(t); }
    card.append(node('small', h.mechanism + ' · ' + h.score + '/10' + (i === prod.angles.recommended.hook ? ' · ⭐ المقترح' : '') + (h.reason ? ' · ' + h.reason : '')));
    if (i !== prod.chosenHook) {
      const b = button('اختيار هذا الخطاف', () => {
        prod.chosenHook = i;
        touchProduction(prod);
        save();
        renderFactoryView();
        if (prod.script) toast('تم الاختيار. اضغط «إعادة» في «السكريبت» لكتابته بهذا الخطاف.');
      });
      b.disabled = factoryBusy;
      card.append(b);
    }
    details.append(card);
  });
  box.append(details);
}

function renderScriptView(prod) {
  const box = $('fscript');
  box.replaceChildren();
  if (!prod.script) return;
  const details = node('details');
  details.append(node('summary', 'السكريبت: ' + prod.script.title));
  const starts = prod.captions?.scenes || [];
  const lines = productionScenes(prod).map((p, i) => '[' + (starts[i] ? clock(starts[i].start) : (p.sceneSeconds || '?') + 's') + '] ' + (p.onScreenText ? '«' + p.onScreenText + '» ' : '') + '\n' + p.narration).join('\n\n');
  details.append(copyBlock('النص الكامل مع نص الشاشة', lines));
  const e = prod.script.engagement;
  if (e) {
    details.open = !prod.render;
    const q = node('p', '💬 سؤال التفاعل في النهاية: «' + e.question + '»' + (e.onScreen ? ' · على الشاشة: «' + e.onScreen + '»' : ''), 'hint');
    q.dir = 'auto';
    details.append(q);
    if (e.pinnedComment) details.append(copyBlock('التعليق المثبّت', e.pinnedComment));
  }
  if (prod.script.loop) details.append(node('p', 'الحلقة / الختام: ' + prod.script.loop, 'hint'));
  if (prod.script.voiceDirection) details.append(node('p', 'توجيه الأداء الصوتي: ' + prod.script.voiceDirection, 'hint'));
  box.append(details);
}

// Views that wait for IndexedDB check the token afterwards, so an older render that
// finishes late never draws over (or next to) a newer one.
let factoryViewToken = 0;

async function renderThumbView(prod, token) {
  const box = $('fthumb');
  const t = prod.thumbnail;
  const url = t?.data && t.finalAssetId ? await assetUrl(t.finalAssetId) : null;
  if (token !== factoryViewToken) return;
  box.replaceChildren();
  if (!t?.data) return;
  const details = node('details');
  details.open = true;
  details.append(node('summary', 'الصورة المصغرة'));
  const grid = node('div', null, 'thumbs');
  if (url) { const img = node('img'); img.src = url; img.alt = 'الصورة المصغرة'; grid.append(img); }
  details.append(grid);
  t.data.concepts.forEach((c, i) => {
    const card = node('div', null, 'hookcard' + (i === t.chosen ? ' chosen' : ''));
    card.append(node('strong', c.name), node('p', c.focalPoint + ' · ' + c.emotion + ' · ' + c.palette, 'hint'), node('small', 'النص: «' + c.text + '» · ' + c.why));
    if (i !== t.chosen) {
      const b = button('اختيار هذه الفكرة (صورة جديدة)', async () => {
        if (!confirmPaid(['• صورة خلفية واحدة جديدة للصورة المصغرة'])) return;
        t.chosen = i;
        t.text = c.text;
        save();
        await runThumbnailRefresh(prod, true);
      });
      b.disabled = factoryBusy;
      card.append(b);
    }
    details.append(card);
  });
  const label = node('label', 'نص الصورة المصغرة (0–4 كلمات، تغييره مجاني)');
  label.htmlFor = 'fthumbtext';
  const input = node('input');
  input.id = 'fthumbtext';
  input.dir = 'auto';
  input.maxLength = 40;
  input.value = t.text ?? '';
  const apply = button('تطبيق النص', async () => {
    t.text = input.value.trim().split(/\s+/).filter(Boolean).slice(0, 4).join(' ');
    save();
    await runThumbnailRefresh(prod, false);
  });
  apply.disabled = factoryBusy || !t.baseAssetId;
  const actions = node('div', null, 'actions');
  actions.append(apply);
  if (t.finalAssetId) actions.append(button('تحميل الصورة المصغرة', () => downloadAsset(t.finalAssetId, 'thumbnail-' + slug(prod.title) + '.jpg')));
  details.append(label, input, actions);
  if (t.data.abTestPlan) details.append(node('p', 'خطة اختبار A/B: ' + t.data.abTestPlan, 'hint'));
  box.append(details);
}

async function runThumbnailRefresh(prod, regenerateImage) {
  if (factoryBusy) return;
  factoryBusy = true;
  updateFactoryButtons();
  try {
    if (regenerateImage) await stepThumbnail(prod, { regenerateImage: true });
    else await composeProductionThumbnail(prod);
    if (prod.review) prod.review.checks = productionChecks(prod);
    touchProduction(prod);
    save();
    $('fstatus').textContent = 'تم تحديث الصورة المصغرة.';
  } catch (e) {
    $('fstatus').textContent = e.message;
  } finally {
    factoryBusy = false;
    $('fprogress').classList.add('hidden');
    renderFactoryView();
    updateFactoryButtons();
  }
}

let packageTab = null;
function platformTexts(key, p) {
  const tags = (list) => (list?.length ? '\n\n' + list.join(' ') : '');
  if (key === 'youtube') {
    const chapters = p.chapters.length ? '\n\n' + p.chapters.map((c) => c.time + ' ' + c.label).join('\n') : '';
    return [['العنوان', p.title], ['الوصف (مع الفصول)', p.description + chapters], ['الوسوم (Tags)', p.tags.join(', ')], ['تعليق مثبت', p.pinnedComment], ['للأطفال؟', (p.madeForKids ? 'نعم' : 'لا') + (p.madeForKidsNote ? ' — ' + p.madeForKidsNote : '')]];
  }
  if (key === 'shorts') return [['العنوان', p.title], ['الوصف', p.description + tags(p.hashtags)]];
  if (key === 'tiktok') return [['الوصف', p.caption + tags(p.hashtags)], ['كلمة تُقال في الفيديو', p.spokenKeyword], ['نص الغلاف', p.coverText]];
  if (key === 'instagram') return [['الوصف', p.caption + tags(p.hashtags)], ['نص الغلاف', p.coverText]];
  if (key === 'facebook') return [['المنشور', p.caption + tags(p.hashtags)]];
  if (key === 'x') return [['المنشور', p.post], ...(p.thread.length ? [['سلسلة (Thread)', p.thread.join('\n\n')]] : [])];
  if (key === 'linkedin') return [['المنشور', p.post + tags(p.hashtags)]];
  return [];
}

function renderPackageView(prod) {
  const box = $('fpackage');
  box.replaceChildren();
  const pkg = prod.package;
  if (!pkg) return;
  const details = node('details');
  details.open = true;
  details.append(node('summary', 'العناوين والوصف والهاشتاغات'));
  const keys = Object.keys(pkg.platforms);
  if (!keys.includes(packageTab)) packageTab = keys[0];
  const tabs = node('div', null, 'tabs');
  keys.forEach((k) => {
    const b = button(FACTORY_PLATFORM_LABELS[k] || k, () => { packageTab = k; renderPackageView(prod); });
    b.classList.toggle('active', k === packageTab);
    tabs.append(b);
  });
  details.append(tabs);
  for (const [title, text] of platformTexts(packageTab, pkg.platforms[packageTab])) if (text) details.append(copyBlock(title, text));
  if (pkg.primaryKeyword) details.append(node('p', 'الكلمة المفتاحية: ' + pkg.primaryKeyword + (pkg.secondaryKeywords.length ? ' · ' + pkg.secondaryKeywords.join('، ') : ''), 'hint'));
  if (pkg.disclosure) details.append(node('p', 'الإفصاح: ' + pkg.disclosure, 'hint'));
  pkg.postingNotes.forEach((n) => details.append(node('p', '• ' + n, 'hint')));
  box.append(details);
}

function renderReviewView(prod) {
  const box = $('freview');
  box.replaceChildren();
  if (!prod.review) return;
  const r = prod.review;
  const details = node('details');
  details.open = r.ai.verdict !== 'ready';
  details.append(node('summary', 'المراجعة: ' + (r.ai.verdict === 'ready' ? '✓ جاهز للنشر' : '⚠ يُفضّل التعديل أولًا') + ' · ' + r.ai.score + '/100'));
  const checks = node('div', null, 'checks');
  const icon = { pass: '✓', warn: '⚠', fail: '✗' };
  for (const c of [...productionChecks(prod), ...r.ai.checks]) {
    const row = node('div');
    row.append(node('span', icon[c.status], c.status), node('span', c.area + ': ' + c.note));
    checks.append(row);
  }
  details.append(checks);
  if (r.ai.fixes.length) {
    details.append(node('h4', 'تعديلات مقترحة'));
    r.ai.fixes.forEach((f) => details.append(node('p', '• ' + f, 'hint')));
  }
  box.append(details);
}

async function renderFinalView(prod, token) {
  const box = $('ffinal');
  const url = prod.render ? await assetUrl(prod.render.assetId) : null;
  if (token !== factoryViewToken) return;
  box.replaceChildren();
  if (!prod.render) return;
  const wrap = node('div', null, 'finalvideo');
  wrap.append(node('h3', 'الفيديو النهائي'));
  if (url) {
    const v = node('video');
    v.src = url;
    v.controls = true;
    v.playsInline = true;
    v.preload = 'metadata';
    wrap.append(v);
  } else wrap.append(node('p', 'الملف غير موجود في هذا الجهاز.', 'hint'));
  const actions = node('div', null, 'actions');
  actions.append(button('تحميل الفيديو', () => downloadAsset(prod.render.assetId, slug(prod.title) + '.' + extFor(prod.render.mime))));
  if (prod.captions) actions.append(button('تحميل الترجمة SRT', () => downloadBlob(new Blob([toSrt(prod.captions.cues)], { type: 'text/plain' }), slug(prod.title) + '.srt')));
  wrap.append(actions);
  if (renderNotH264(prod.render)) wrap.append(node('p', 'هذا المتصفح سجّل الفيديو بترميز ' + renderFormatLabel(prod.render) + ' وليس H.264. يوتيوب وتيك توك يقبلانه، أما إنستغرام فلا يقبله. على iPhone (Safari) أو Chrome على الحاسوب يُسجَّل بـ H.264.', 'hint'));
  box.append(wrap);
}

const mixMusicLabel = (m) => (!m || m.mode === 'off' ? 'بدون موسيقى' : m.mode === 'library' ? '«' + (m.name || 'من المكتبة') + '»' : 'موسيقى مولّدة (' + (MOOD_LABELS[m.mood] || m.mood) + ')');

function checksList(checks) {
  const box = node('div', null, 'checks');
  const icon = { pass: '✓', warn: '⚠', fail: '✗' };
  for (const c of checks) {
    const row = node('div');
    row.append(node('span', icon[c.status], c.status), node('span', c.area + ': ' + c.note));
    box.append(row);
  }
  return box;
}

async function renderMixView(prod, token) {
  const box = $('fmix');
  const url = prod.mix ? await assetUrl(prod.mix.assetId) : null;
  if (token !== factoryViewToken) return;
  box.replaceChildren();
  if (!prod.mix) return;
  const details = node('details');
  details.append(node('summary', '🎵 الصوت النهائي: ' + prod.mix.stats.lufs.toFixed(1) + ' LUFS · ' + mixMusicLabel(prod.mix.music)));
  if (url) { const a = node('audio'); a.src = url; a.controls = true; a.preload = 'none'; details.append(a); }
  details.append(checksList(mixChecks(prod.mix.stats, { music: libraryTrackOf(prod), platforms: prod.brief.platforms })));
  details.append(node('p', 'الصوت: تنظيف الترددات المنخفضة، وضوح الكلام، ضغط خفيف. الموسيقى تنخفض تلقائيًا تحت الكلام وترتفع في الفواصل. المؤثرات: ' + (prod.mix.sfx.length ? [...new Set(prod.mix.sfx)].join('، ') : 'بدون') + '. لتغيير الموسيقى أو مستواها: «ملف القناة» ثم «إعادة» في هذه الخطوة (مجاني).', 'hint'));
  box.append(details);
}

function renderQcView(prod) {
  const box = $('fqc');
  box.replaceChildren();
  if (stepState(prod, 'qc') !== 'done') return;
  const fails = prod.qc.checks.filter((c) => c.status === 'fail').length;
  const details = node('details');
  details.open = fails > 0;
  details.append(node('summary', fails ? '✗ فحص الجودة: ' + fails + ' مشكلة' : '✓ فحص الجودة: سليم'));
  details.append(checksList(prod.qc.checks));
  box.append(details);
}

async function renderClipsView(prod, token) {
  const box = $('fclips');
  const clips = (prod.clips || []).filter((c) => c.assetId);
  const urls = await Promise.all(clips.map((c) => assetUrl(c.assetId)));
  if (token !== factoryViewToken) return;
  box.replaceChildren();
  if (!clips.length) return;
  const details = node('details');
  details.open = !approved(prod);
  details.append(node('summary', '✂️ مقاطع Shorts (' + clips.length + ')'));
  clips.forEach((c, i) => {
    const card = node('div', null, 'hookcard');
    card.append(node('strong', (i + 1) + '. ' + c.title), node('p', clock(c.start) + ' → ' + clock(c.end) + ' · ' + Math.round(c.end - c.start) + ' ث · ' + (c.why || ''), 'hint'));
    if (urls[i]) { const v = node('video'); v.src = urls[i]; v.controls = true; v.playsInline = true; v.preload = 'metadata'; v.className = 'clipvideo'; card.append(v); }
    card.append(copyBlock('الوصف', c.caption + (c.hashtags?.length ? '\n\n' + c.hashtags.join(' ') : '')));
    card.append(button('تحميل المقطع', () => downloadAsset(c.assetId, slug(prod.title) + '-short-' + (i + 1) + '.' + extFor(c.mime))));
    details.append(card);
  });
  box.append(details);
}

function renderApproveView(prod) {
  const box = $('fapprove');
  box.replaceChildren();
  if (!prod.render) return;
  const wrap = node('div', null, 'card approve');
  if (approved(prod)) {
    wrap.append(node('h3', '✅ وافقت على هذا الفيديو'), node('p', 'في ' + new Date(prod.approval.at).toLocaleString('ar-MA') + '. الخطوة التالية: النشر عبر vidIQ في الأسفل.', 'hint'));
    const undo = button('إلغاء الموافقة', () => { prod.approval = null; touchProduction(prod); save(); renderFactoryView(); });
    undo.disabled = factoryBusy;
    wrap.append(undo);
  } else {
    wrap.append(node('h3', 'موافقتك قبل النشر'));
    const problem = approveProblem(prod);
    wrap.append(node('p', problem || 'شاهد الفيديو كاملًا مرة بالصوت ومرة بدونه' + (prod.clips?.length ? '، وشاهد المقاطع القصيرة' : '') + '. إذا كان كل شيء كما تريد، وافق. يمكنك إعادة أي خطوة قبل ذلك.', 'hint'));
    const ok = button('✅ موافق — جاهز للنشر', () => {
      if (approveProblem(prod) || approved(prod)) return;
      prod.approval = { at: new Date().toISOString(), renderAssetId: prod.render.assetId, clipIds: approvalClipIds(prod) };
      touchProduction(prod);
      save();
      renderFactoryView();
      toast('تمت الموافقة. حضّر النشر في الأسفل.');
    }, 'primary');
    ok.disabled = factoryBusy || !!problem;
    wrap.append(ok);
  }
  box.append(wrap);
}

async function renderFactoryView() {
  const token = ++factoryViewToken;
  renderFactoryList();
  const prod = currentProduction();
  $('fempty').classList.toggle('hidden', !!prod);
  $('fview').classList.toggle('hidden', !prod);
  if (!prod) return;
  if (document.activeElement !== $('ftitle')) $('ftitle').value = prod.title || '';
  const b = prod.brief;
  $('fmeta').textContent = b.brand + ' · ' + (b.format === 'short' ? 'قصير 9:16' : 'طويل 16:9') + ' · ' + clock(b.seconds) + ' · ' + { en: 'English', ar: 'العربية', fr: 'Français' }[b.language] + ' · ' + b.platforms.map((k) => FACTORY_PLATFORM_LABELS[k]).join('، ') + (prod.source?.title ? ' · من فكرة الرادار' : '');
  renderVoiceSwitch(prod);
  renderFactorySteps();
  if (document.activeElement?.id === 'fthumbtext') return;
  renderHooks(prod);
  renderScriptView(prod);
  renderPackageView(prod);
  renderReviewView(prod);
  await renderThumbView(prod, token);
  await renderMixView(prod, token);
  await renderFinalView(prod, token);
  if (token !== factoryViewToken) return;
  renderQcView(prod);
  await renderClipsView(prod, token);
  if (token !== factoryViewToken) return;
  renderApproveView(prod);
  renderPublishPanel(prod, $('fpublish'));
}

function updateFactoryButtons() {
  $('ffull').disabled = factoryBusy;
  $('fnew').disabled = factoryBusy;
  $('fdelete').disabled = factoryBusy;
  $('fzip').disabled = factoryBusy;
  $('fstop').classList.toggle('hidden', !factoryBusy);
  renderFactorySteps();
}

// After the app opens, the latest production that is not published yet opens by itself,
// once per page load (so «إنتاج جديد» still leaves the form empty).
let factoryAutoOpened = false;
function autoOpenLatestProduction() {
  if (factoryAutoOpened || currentProductionId || factoryBusy) return;
  factoryAutoOpened = true;
  const unpublished = (p) => !(p.published && Object.keys(p.published).length) && !p.posts?.some((x) => x.status === 'published');
  const latest = db.productions.filter(unpublished).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
  if (!latest) return;
  currentProductionId = latest.id;
  writeBrief(latest.brief);
}

async function renderFactoryPage() {
  fillFactoryForm();
  autoOpenLatestProduction();
  renderChannelPanel();
  await renderFactoryView();
  updateFactoryButtons();
}

// ---- Buttons ------------------------------------------------------------------

$('ffull').onclick = async () => {
  if (factoryBusy) return;
  const brief = readBrief();
  const problem = briefProblem(brief);
  if (problem) return toast(problem);
  let prod = currentProduction();
  const changed = prod && CORE_BRIEF.some((k) => prod.brief[k] !== brief[k]);
  if (!prod || (prod.script && changed && confirm('الفكرة أو الشكل تغيّر عن الإنتاج المفتوح. إنشاء إنتاج جديد بهذه المعطيات؟'))) prod = createProduction(brief);
  else if (prod.script && changed) { writeBrief(prod.brief); return toast('بقي الإنتاج المفتوح كما هو. اضغط «إنتاج جديد» لفكرة مختلفة.'); }
  else { prod.brief = { ...prod.brief, ...brief }; save(); }
  await renderFactoryView();
  await runFullProduction(prod);
};

$('fnew').onclick = () => {
  if (factoryBusy) return;
  currentProductionId = null;
  $('fidea').value = '';
  $('fstatus').textContent = '';
  renderFactoryView();
  $('fidea').focus();
};

$('fstop').onclick = () => { factoryStop = true; $('fstatus').textContent = 'سيتوقف بعد العنصر الحالي…'; };

$('ftitle').onchange = () => {
  const prod = currentProduction();
  if (!prod) return;
  prod.title = $('ftitle').value.trim() || prod.title;
  touchProduction(prod);
  save();
  renderFactoryList();
};

$('fopenstory').onclick = () => {
  const prod = currentProduction();
  if (!prod?.storyId) return toast('لا توجد مشاهد بعد: اكتب السكريبت أولًا.');
  currentStoryId = prod.storyId;
  go('story');
};

$('fdelete').onclick = async () => {
  const prod = currentProduction();
  if (!prod || factoryBusy || !confirm('حذف الإنتاج «' + (prod.title || '') + '» ومشاهده وصوره والفيديو النهائي؟ (التعليق الصوتي يبقى في «ملفاتك الصوتية».)')) return;
  await dropProductionStory(prod);
  for (const id of [prod.thumbnail?.baseAssetId, prod.thumbnail?.finalAssetId, prod.render?.assetId, prod.mix?.assetId, ...(prod.clips || []).map((c) => c.assetId)]) if (id) await forgetAsset(id);
  db.productions = db.productions.filter((x) => x.id !== prod.id);
  currentProductionId = null;
  save();
  renderFactoryView();
};

// ---- ZIP package ------------------------------------------------------------------

$('fzip').onclick = async () => {
  const prod = currentProduction();
  if (!prod || factoryBusy) return;
  factoryBusy = true;
  updateFactoryButtons();
  try {
    const files = [];
    let missing = 0;
    const add = (name, data) => files.push({ name, data });
    const addAsset = async (name, id) => {
      const blob = id ? await assetBlob(id) : null;
      if (!blob) { if (id) missing++; return; }
      add(name, new Uint8Array(await blob.arrayBuffer()));
    };
    const scenes = productionScenes(prod);
    factoryProgress(0, 1, 'جارٍ تجميع الحزمة…');
    add('README.txt', packageReadme(prod));
    if (prod.script) {
      add('01-script/script.txt', storyScript(productionStory(prod), scenes));
      add('01-script/script.json', JSON.stringify(prod.script, null, 2));
    }
    if (prod.angles) add('01-script/hooks.json', JSON.stringify(prod.angles, null, 2));
    for (const [i, p] of scenes.entries()) {
      const n = String(i + 1).padStart(2, '0');
      const img = latestOutput(p, 'image');
      const vid = latestOutput(p, 'video');
      if (img) await addAsset('02-images/scene-' + n + '.' + extFor(img.mime), img.assetId);
      if (vid) await addAsset('03-videos/scene-' + n + '.mp4', vid.assetId);
    }
    if (prod.voice) await addAsset('04-voice/narration.mp3', prod.voice.assetId);
    if (prod.mix) await addAsset('04-voice/master-mix.wav', prod.mix.assetId);
    if (prod.captions) add('05-captions/captions.srt', toSrt(prod.captions.cues));
    if (prod.thumbnail?.finalAssetId) await addAsset('06-thumbnail/thumbnail.jpg', prod.thumbnail.finalAssetId);
    if (prod.thumbnail?.baseAssetId) await addAsset('06-thumbnail/background.jpg', prod.thumbnail.baseAssetId);
    if (prod.package) {
      add('07-publish/package.json', JSON.stringify(prod.package, null, 2));
      for (const [k, p] of Object.entries(prod.package.platforms)) add('07-publish/' + k + '.txt', platformTexts(k, p).filter(([, t]) => t).map(([title, t]) => '## ' + title + '\n' + t).join('\n\n'));
    }
    if (prod.review) add('08-review/review.json', JSON.stringify({ ...prod.review, checks: productionChecks(prod) }, null, 2));
    if (prod.render) await addAsset('final/' + slug(prod.title) + '.' + extFor(prod.render.mime), prod.render.assetId);
    for (const [i, c] of (prod.clips || []).entries()) if (c.assetId) await addAsset('final/shorts/short-' + (i + 1) + '.' + extFor(c.mime), c.assetId);
    if (prod.qc) add('08-review/quality-check.json', JSON.stringify(prod.qc, null, 2));
    factoryProgress(1, 1, 'جارٍ إنشاء ملف ZIP…');
    const zip = new Blob(zipChunks(files), { type: 'application/zip' });
    downloadBlob(zip, 'brahim-production-' + slug(prod.title) + '.zip');
    $('fstatus').textContent = 'تم تحميل الحزمة: ' + files.length + ' ملف (' + Math.round(zip.size / 1048576 * 10) / 10 + ' MB).' + (missing ? ' ' + missing + ' ملف غير متاح في هذا الجهاز.' : '');
  } catch (e) {
    $('fstatus').textContent = 'تعذر إنشاء الحزمة: ' + e.message;
  } finally {
    factoryBusy = false;
    $('fprogress').classList.add('hidden');
    updateFactoryButtons();
  }
};

function packageReadme(prod) {
  const checks = productionChecks(prod);
  return [
    prod.title, '='.repeat(Math.min(60, (prod.title || '').length || 10)), '',
    'Idea: ' + prod.brief.idea,
    'Format: ' + prod.brief.format + ' · ' + prod.brief.seconds + 's · ' + prod.brief.language + ' · platforms: ' + prod.brief.platforms.join(', '),
    '', 'Folders: 01-script, 02-images, 03-videos, 04-voice (narration + master mix), 05-captions, 06-thumbnail, 07-publish, 08-review, final (+ shorts)', '',
    'End question: ' + (prod.script?.engagement?.question || '—'), '',
    'Pre-publish checklist:',
    ...checks.map((c) => '[' + (c.status === 'pass' ? 'x' : ' ') + '] ' + c.area + ' — ' + c.note),
    '[ ] Watch the final video once with sound and once muted.',
    '[ ] Mark the video as AI-generated / altered content on each platform (the vidIQ publish kit does).',
    '', 'Generated with Brahim Studio. Images, video and voice are AI-generated.',
  ].join('\n');
}

// ---- Wiring --------------------------------------------------------------------------

['fbrand', 'fcharacter', 'fseconds', 'flang', 'fgoal', 'faudience', 'fprovider', 'fquality', 'ftranscribe', 'fanimate'].forEach((id) => $(id).addEventListener('change', briefChanged));
$('fidea').addEventListener('change', briefChanged);
$('fformat').addEventListener('change', () => {
  const prod = currentProduction();
  if (!prod?.script) document.querySelectorAll('#fplatforms input').forEach((i) => (i.checked = channelPlatforms($('fformat').value).includes(i.value)));
  fillDurations(channelSeconds($('fformat').value));
  briefChanged();
});
$('fbrand').addEventListener('change', () => {
  if ($('fbrand').value === 'Origins Drawn' && db.characters.some((c) => c.id === 'drew') && !$('fcharacter').value) { $('fcharacter').value = 'drew'; briefChanged(); }
});

onPage((page) => { if (page === 'factory') renderFactoryPage(); });
onStatus(() => { fillFactoryForm(); if (!$('factory').classList.contains('hidden')) { autoOpenLatestProduction(); renderFactoryView(); } });
let factoryRefreshTimer;
onSave(() => {
  clearTimeout(factoryRefreshTimer);
  factoryRefreshTimer = setTimeout(() => { if (!$('factory').classList.contains('hidden') && !factoryBusy) renderFactorySteps(); }, 400);
});
