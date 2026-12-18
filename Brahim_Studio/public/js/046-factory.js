// Content Factory: idea → angles & hooks → script → scene images → (scene videos) →
// narration → timed captions → thumbnail → publishing texts → review → final video.
// A production keeps every step's result. Its scenes are an ordinary story with
// projects, so the existing generation, video polling, sync and scene editor apply.

const FACTORY_PLATFORM_LABELS = { youtube: 'YouTube (طويل)', shorts: 'YouTube Shorts', tiktok: 'TikTok', instagram: 'Instagram Reels', facebook: 'Facebook', x: 'X', linkedin: 'LinkedIn' };
const FACTORY_DURATIONS = {
  short: [[30, '30 ثانية'], [45, '45 ثانية'], [60, '60 ثانية'], [90, '90 ثانية']],
  long: [[180, '3 دقائق'], [300, '5 دقائق'], [480, '8 دقائق'], [600, '10 دقائق'], [900, '15 دقيقة']],
};
const FACTORY_STEPS = [
  { key: 'angles', label: 'الزوايا والخطافات', skill: 'hook-writer' },
  { key: 'script', label: 'السكريبت', skill: 'WATCH · Retention Ladder · CHAIN' },
  { key: 'images', label: 'صور المشاهد', skill: 'image-prompt' },
  { key: 'videos', label: 'تحريك المشاهد', skill: 'ai-video' },
  { key: 'voice', label: 'التعليق الصوتي', skill: 'ai-voiceover' },
  { key: 'captions', label: 'الترجمة على الفيديو والتوقيت', skill: 'captions' },
  { key: 'thumbnail', label: 'الصورة المصغرة', skill: 'thumbnail-design' },
  { key: 'package', label: 'العناوين والوصف والهاشتاغات', skill: 'INDEX · caption-writer · hashtags' },
  { key: 'review', label: 'المراجعة قبل النشر', skill: 'preflight' },
  { key: 'render', label: 'الفيديو النهائي', skill: 'تركيب في المتصفح' },
];
// Results that become outdated when a step is redone.
const FACTORY_INVALIDATES = {
  script: ['voice', 'captions', 'thumbnail', 'package', 'review', 'render'],
  images: ['render'], videos: ['render'],
  voice: ['captions', 'package', 'review', 'render'],
  captions: ['render'], thumbnail: ['review'], package: ['review'],
};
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
  character.value = db.characters.some((c) => c.id === previous) ? previous : db.characters.some((c) => c.id === 'drew') && $('fbrand').value === 'Origins Drawn' ? 'drew' : '';
  if (!$('fplatforms').children.length) {
    for (const [key, label] of Object.entries(FACTORY_PLATFORM_LABELS)) {
      const l = node('label', null, 'chip');
      const box = node('input');
      box.type = 'checkbox';
      box.value = key;
      box.checked = ['shorts', 'tiktok', 'instagram'].includes(key);
      box.onchange = briefChanged;
      l.append(box, document.createTextNode(label));
      $('fplatforms').append(l);
    }
  }
  if (providerStatus?.media?.tts && !$('fvoice').options.length) {
    providerStatus.media.tts.voices.forEach((v) => $('fvoice').add(new Option(v[0].toUpperCase() + v.slice(1), v)));
    $('fvoice').value = providerStatus.media.tts.voices.includes('ash') ? 'ash' : providerStatus.media.tts.voices[0];
  }
  fillDurations();
}

function fillDurations(selected) {
  const format = $('fformat').value;
  const keep = selected ?? Number($('fseconds').value);
  $('fseconds').replaceChildren(...FACTORY_DURATIONS[format].map(([v, l]) => new Option(l, v)));
  $('fseconds').value = FACTORY_DURATIONS[format].some(([v]) => v === keep) ? keep : FACTORY_DURATIONS[format][1][0];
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
    voice: $('fvoice').value || 'ash',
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
  if ([...$('fvoice').options].some((o) => o.value === b.voice)) $('fvoice').value = b.voice;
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
    audience: b.audience || null,
    character: character ? { name: character.name.slice(0, 100), description: character.description.slice(0, 2000) } : null,
  };
}

function briefProblem(b) {
  if (!b.idea) return 'اكتب فكرة الفيديو أولًا.';
  if (!b.platforms.length) return 'اختر منصة واحدة على الأقل.';
  if (!providerStatus?.providers?.[b.provider]?.configured) return 'الكاتب المختار غير مفعّل. أضف مفتاحه من «الاتصال والبيانات».';
  return null;
}

function createProduction(brief, source = null) {
  const now = new Date().toISOString();
  const prod = { id: crypto.randomUUID(), title: brief.idea.slice(0, 80), brief: { ...brief }, source, angles: null, chosenHook: null, script: null, storyId: null, voice: null, captions: null, thumbnail: null, package: null, review: null, render: null, posts: [], createdAt: now, updatedAt: now };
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
  return narrationJob({ text: narrationText(prod), voice: prod.brief.voice, language: prod.brief.language, format: 'mp3', rate: '1', style: (prod.script.voiceDirection || '').slice(0, 450) || null });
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
  prod.captions = { source, model, duration, cues: cues.map((c) => ({ start: Math.round(c.start * 100) / 100, end: Math.round(c.end * 100) / 100, text: c.text })), scenes: timeline, sceneIds: scenes.map((p) => p.id), note };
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
  });
  prod.package = { ...r.data, model: r.model, provider: r.provider };
}

function reviewText(prod) {
  const scenes = productionScenes(prod);
  const starts = prod.captions?.scenes || [];
  const lines = ['TITLE: ' + prod.script.title, 'FORMAT: ' + prod.brief.format + ' · target ' + prod.brief.seconds + 's · actual ' + Math.round(prod.captions?.duration || prod.voice?.duration || 0) + 's', 'HOOK (spoken): ' + (prod.script.hook?.spoken || ''), 'HOOK (on-screen): ' + (prod.script.hook?.onScreenText || ''), 'HOOK (first frame): ' + (prod.script.hook?.visual || ''), '', 'SCENES'];
  scenes.forEach((p, i) => lines.push('#' + (i + 1) + ' at ' + clock(starts[i]?.start || 0) + ' | on-screen: ' + (p.onScreenText || '—') + ' | narration: ' + (p.narration || '')));
  lines.push('', 'LOOP/ENDING: ' + (prod.script.loop || ''), 'CTA: ' + (prod.script.cta || ''));
  const concept = prod.thumbnail?.data?.concepts?.[prod.thumbnail.chosen];
  if (concept) lines.push('', 'THUMBNAIL: ' + concept.name + ' | focal: ' + concept.focalPoint + ' | emotion: ' + concept.emotion + ' | text: "' + (prod.thumbnail.text ?? concept.text) + '"');
  for (const [key, p] of Object.entries(prod.package?.platforms || {})) lines.push('', 'PLATFORM ' + key.toUpperCase(), JSON.stringify(p));
  lines.push('', 'AI DISCLOSURE: the publish step sets the AI-generated flag on every platform that supports it.');
  return lines.join('\n').slice(0, 30000);
}

async function stepReview(prod) {
  factoryProgress(0, 1, 'مراجعة كل شيء قبل النشر: الخطاف، الوعد، الاحتفاظ، التغليف، الامتثال…');
  const r = await runFactorySkill(prod, 'review', { package: reviewText(prod) });
  prod.review = { ai: r.data, checks: productionChecks(prod), model: r.model, provider: r.provider };
}

async function stepRender(prod) {
  if (prod.brief.animate) await waitForVideos(prod);
  const result = await renderProductionVideo(prod, {
    onProgress: (done, total, message) => factoryProgress(done, total, message),
    shouldStop: () => factoryStop,
  });
  const record = await putAsset(result.blob, { kind: 'video', productionId: prod.id, model: 'browser-render' });
  if (prod.render?.assetId) await forgetAsset(prod.render.assetId);
  prod.render = { assetId: record.id, mime: result.blob.type, codec: result.codec, size: result.blob.size, duration: result.duration, width: result.width, height: result.height, createdAt: record.createdAt };
  prod.publicMedia = null; // the uploaded copy belongs to the previous render
}

const STEP_RUNNERS = { angles: stepAngles, script: stepScript, images: stepImages, videos: stepVideos, voice: stepVoice, captions: stepCaptions, thumbnail: stepThumbnail, package: stepPackage, review: stepReview, render: stepRender };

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
  const need = { script: null, images: 'script', videos: 'images', voice: 'script', captions: 'voice', thumbnail: 'script', package: 'script', review: 'package', render: 'voice' }[key];
  if (key === 'images' && !scenes.length) return 'اكتب السكريبت أولًا.';
  if (key === 'videos' && !scenes.some((p) => latestOutput(p, 'image'))) return 'ولّد صور المشاهد أولًا.';
  if (key === 'render' && !scenes.some((p) => latestOutput(p, 'image') || latestOutput(p, 'video'))) return 'ولّد صور المشاهد أولًا.';
  if (need && need !== 'images' && stepState(prod, need) !== 'done' && !(key === 'render' && prod.voice)) return 'يحتاج خطوة «' + FACTORY_STEPS.find((s) => s.key === need).label + '» أولًا.';
  if (['images', 'thumbnail'].includes(key) && !media?.image?.configured) return 'توليد الصور غير مفعّل (مفتاح OpenAI).';
  if (key === 'videos' && !media?.video?.configured) return 'توليد الفيديو غير مفعّل (مفتاح OpenAI).';
  if (key === 'voice' && !media?.tts?.configured) return 'التعليق الصوتي غير مفعّل (مفتاح OpenAI).';
  if (['angles', 'script', 'thumbnail', 'package', 'review'].includes(key) && !providerStatus?.providers?.[prod.brief.provider]?.configured) return 'الكاتب المختار غير مفعّل.';
  if (key === 'render' && !window.MediaRecorder) return 'هذا المتصفح لا يدعم تسجيل الفيديو.';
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
    case 'voice': return prod.voice ? clock(prod.voice.duration) + ' · ' + prod.voice.voice + ' · ' + prod.voice.chars + ' حرف' : '';
    case 'captions': return prod.captions ? (prod.captions.source === 'whisper' ? 'توقيت دقيق (تفريغ)' : 'توقيت تقديري') + ' · ' + prod.captions.cues.length + ' سطر' + (prod.captions.note ? ' · ' + prod.captions.note : '') : '';
    case 'thumbnail': return prod.thumbnail?.data ? '«' + prod.thumbnail.data.concepts[prod.thumbnail.chosen].name + '»' + (prod.thumbnail.text ? ' · نص: ' + prod.thumbnail.text : '') : '';
    case 'package': return prod.package ? Object.keys(prod.package.platforms).map((k) => FACTORY_PLATFORM_LABELS[k] || k).join(' · ') : '';
    case 'review': return prod.review ? (prod.review.ai.verdict === 'ready' ? '✓ جاهز' : '⚠ يحتاج تعديلات') + ' · ' + prod.review.ai.score + '/100' : '';
    case 'render': return prod.render ? clock(prod.render.duration) + ' · ' + prod.render.width + '×' + prod.render.height + ' · ' + renderFormatLabel(prod.render) + ' · ' + Math.round(prod.render.size / 1048576 * 10) / 10 + ' MB' : '';
  }
  return '';
}

// ---- Running steps ------------------------------------------------------------------

function paidLinesFor(prod, keys) {
  const lines = [];
  const media = providerStatus.media;
  const b = prod.brief;
  const scenes = productionScenes(prod);
  const sceneCount = scenes.length || sceneCountFor(b.format, b.seconds);
  const text = keys.filter((k) => ['angles', 'script', 'thumbnail', 'package', 'review'].includes(k) && stepState(prod, k) !== 'done').length;
  if (text) lines.push('• ' + text + ' طلبات كتابة لـ ' + (b.provider === 'openai' ? 'OpenAI' : 'Claude'));
  if (keys.includes('images')) {
    const n = scenes.length ? scenes.filter((p) => !latestOutput(p, 'image')).length : sceneCount;
    if (n) lines.push('• ' + (scenes.length ? '' : 'حوالي ') + n + ' صورة مشاهد بنموذج ' + media.image.model + ' (جودة ' + b.quality + ')');
  }
  if (keys.includes('videos') && b.animate) {
    const n = scenes.length ? scenes.filter((p) => !latestOutput(p, 'video') && !pendingVideo(p)).length : sceneCount;
    if (n) lines.push('• ' + (scenes.length ? '' : 'حوالي ') + n + ' فيديو بنموذج ' + media.video.model + ' (4–12 ثانية لكل مشهد)');
  }
  if (keys.includes('voice') && !prod.voice) lines.push('• تعليق صوتي MP3 بنموذج ' + media.tts.model + ' (' + (scenes.length ? narrationText(prod).length + ' حرف' : 'حوالي ' + Math.round(b.seconds * 15) + ' حرف') + ')');
  if (keys.includes('captions') && !prod.captions && transcribeAvailable(prod)) lines.push('• تفريغ صوتي للتوقيت بنموذج ' + media.transcribe.model + ' (حوالي ' + Math.ceil(b.seconds / 60) + ' دقيقة صوت)');
  if (keys.includes('thumbnail') && !prod.thumbnail?.baseAssetId) lines.push('• صورة خلفية واحدة للصورة المصغرة');
  if (keys.includes('render') && !prod.render) lines.push('• تركيب الفيديو النهائي في المتصفح (مجاني، يستغرق مدة الفيديو تقريبًا ويحتاج بقاء الصفحة مفتوحة)');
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
      if (key === 'videos' && !prod.brief.animate) continue;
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
    factoryProgress(0, 0, keys.length > 1 ? 'اكتمل الإنتاج ✓ راجع النتائج، ثم انشر من قسم «النشر».' : 'تمت الخطوة ✓');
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

const FULL_ORDER = ['angles', 'script', 'images', 'videos', 'voice', 'captions', 'thumbnail', 'package', 'review', 'render'];

async function runFullProduction(prod, { confirmed = false } = {}) {
  const keys = FULL_ORDER.filter((k) => (k !== 'videos' || prod.brief.animate) && stepState(prod, k) !== 'done');
  if (!keys.length) return toast('كل الخطوات مكتملة. استعمل «إعادة» في خطوة معينة.');
  return runFactorySteps(prod, keys, { confirmed });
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
    prod.publicMedia = null;
  }
  touchProduction(prod);
}

// ---- Rendering the page ----------------------------------------------------------

function renderFactoryList() {
  const list = $('flist');
  list.replaceChildren();
  if (!db.productions.length) list.append(node('p', 'لا توجد إنتاجات بعد.', 'hint'));
  db.productions.slice().reverse().forEach((prod) => {
    const done = FACTORY_STEPS.filter((s) => ['done', 'off'].includes(stepState(prod, s.key))).length;
    const row = node('div', null, 'storyitem');
    const info = node('div');
    info.append(node('strong', prod.title || prod.brief.idea.slice(0, 60)), node('small', ' · ' + (prod.brief.format === 'short' ? 'قصير' : 'طويل') + ' · ' + done + '/' + FACTORY_STEPS.length + ' خطوات' + (prod.posts?.some((p) => p.status === 'published') ? ' · منشور ✓' : '')));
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
    const label = state === 'running' ? '…' : state === 'off' ? 'تفعيل' : state === 'done' ? 'إعادة' : state === 'partial' ? 'إكمال' : state === 'waiting' ? 'متابعة' : 'تشغيل';
    const b = button(label, () => {
      if (state === 'off') { $('fanimate').checked = true; briefChanged(); return; }
      if (state === 'waiting') return pollJobs();
      redoStep(prod, s.key);
    });
    b.disabled = factoryBusy || (state !== 'off' && !!blocked);
    if (blocked && state !== 'off') b.title = blocked;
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
  if (renderNotH264(prod.render)) wrap.append(node('p', 'هذا المتصفح سجّل الفيديو بترميز ' + renderFormatLabel(prod.render) + ' وليس H.264. يوتيوب يقبله؛ تيك توك وإنستغرام وفيسبوك قد يرفضونه. على iPhone (Safari) أو Chrome على الحاسوب يُسجَّل بـ H.264.', 'hint'));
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
  renderFactorySteps();
  if (document.activeElement?.id === 'fthumbtext') return;
  renderHooks(prod);
  renderScriptView(prod);
  renderPackageView(prod);
  renderReviewView(prod);
  await renderThumbView(prod, token);
  await renderFinalView(prod, token);
  if (token === factoryViewToken) renderPublishPanel(prod, $('fpublish'));
}

function updateFactoryButtons() {
  $('ffull').disabled = factoryBusy;
  $('fnew').disabled = factoryBusy;
  $('fdelete').disabled = factoryBusy;
  $('fzip').disabled = factoryBusy;
  $('fstop').classList.toggle('hidden', !factoryBusy);
  renderFactorySteps();
}

async function renderFactoryPage() {
  fillFactoryForm();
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
  for (const id of [prod.thumbnail?.baseAssetId, prod.thumbnail?.finalAssetId, prod.render?.assetId]) if (id) await forgetAsset(id);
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
    if (prod.captions) add('05-captions/captions.srt', toSrt(prod.captions.cues));
    if (prod.thumbnail?.finalAssetId) await addAsset('06-thumbnail/thumbnail.jpg', prod.thumbnail.finalAssetId);
    if (prod.thumbnail?.baseAssetId) await addAsset('06-thumbnail/background.jpg', prod.thumbnail.baseAssetId);
    if (prod.package) {
      add('07-publish/package.json', JSON.stringify(prod.package, null, 2));
      for (const [k, p] of Object.entries(prod.package.platforms)) add('07-publish/' + k + '.txt', platformTexts(k, p).filter(([, t]) => t).map(([title, t]) => '## ' + title + '\n' + t).join('\n\n'));
    }
    if (prod.review) add('08-review/review.json', JSON.stringify({ ...prod.review, checks: productionChecks(prod) }, null, 2));
    if (prod.render) await addAsset('final/' + slug(prod.title) + '.' + extFor(prod.render.mime), prod.render.assetId);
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
    '', 'Folders: 01-script, 02-images, 03-videos, 04-voice, 05-captions, 06-thumbnail, 07-publish, 08-review, final', '',
    'Pre-publish checklist:',
    ...checks.map((c) => '[' + (c.status === 'pass' ? 'x' : ' ') + '] ' + c.area + ' — ' + c.note),
    '[ ] Watch the final video once with sound and once muted.',
    '[ ] Mark the video as AI-generated / altered content on each platform.',
    '', 'Generated with Brahim Studio. Images, video and voice are AI-generated.',
  ].join('\n');
}

// ---- Wiring --------------------------------------------------------------------------

['fbrand', 'fcharacter', 'fseconds', 'flang', 'fgoal', 'faudience', 'fprovider', 'fquality', 'fvoice', 'ftranscribe', 'fanimate'].forEach((id) => $(id).addEventListener('change', briefChanged));
$('fidea').addEventListener('change', briefChanged);
$('fformat').addEventListener('change', () => { fillDurations(); briefChanged(); });
$('fbrand').addEventListener('change', () => {
  if ($('fbrand').value === 'Origins Drawn' && db.characters.some((c) => c.id === 'drew') && !$('fcharacter').value) { $('fcharacter').value = 'drew'; briefChanged(); }
});

onPage((page) => { if (page === 'factory') renderFactoryPage(); });
onStatus(() => { fillFactoryForm(); if (!$('factory').classList.contains('hidden')) renderFactoryView(); });
let factoryRefreshTimer;
onSave(() => {
  clearTimeout(factoryRefreshTimer);
  factoryRefreshTimer = setTimeout(() => { if (!$('factory').classList.contains('hidden') && !factoryBusy) renderFactorySteps(); }, 400);
});
