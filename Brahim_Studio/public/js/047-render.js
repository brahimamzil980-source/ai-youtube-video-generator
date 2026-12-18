// In-browser composition: the thumbnail (base image + headline) and the final video
// (scene images or clips + narration + burned-in captions and on-screen text), recorded
// in real time from a canvas with MediaRecorder. No upload: everything stays on the device.

const RENDER_SIZES = { '9:16': [1080, 1920], '16:9': [1920, 1080] };
const THUMB_SIZES = { '9:16': [1080, 1920], '16:9': [1280, 720] };
const RENDER_FPS = 30;
const CROSSFADE = 0.35;

// H.264/AAC is what every platform accepts; VP9/VP8/AV1 (even inside MP4) and WebM are
// not accepted everywhere. Safari and Chrome with proprietary codecs record H.264.
// A codec string without codecs (some Safari versions) is not treated as a problem.
const renderVideoCodec = (r) => (/codecs="?([^,;"]+)/.exec(r?.codec || '')?.[1] || '').split('.')[0].toLowerCase();
const renderNotH264 = (r) => !!r && (!r.mime.includes('mp4') || /^(vp8|vp9|vp09|av01|av1)$/.test(renderVideoCodec(r)));
const renderFormatLabel = (r) => (r.mime.includes('mp4') ? 'MP4' : 'WebM') + (/^(avc1|avc3|h264)$/.test(renderVideoCodec(r)) ? ' H.264' : renderVideoCodec(r) ? ' ' + renderVideoCodec(r).toUpperCase() : '');

function pickRecorderType() {
  const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return types.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
}

const isRtl = (language) => language === 'ar';
const fontStack = (weight, px) => weight + ' ' + Math.round(px) + 'px "Arial Black", "Segoe UI", Tahoma, "Noto Sans Arabic", Arial, sans-serif';

// Draws `img` to cover the w×h box (center crop), with optional zoom and pan (Ken Burns).
function drawCover(ctx, img, w, h, zoom = 1, panX = 0, panY = 0) {
  const iw = img.videoWidth || img.naturalWidth || img.width;
  const ih = img.videoHeight || img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih) * zoom;
  const dw = iw * scale;
  const dh = ih * scale;
  const x = (w - dw) / 2 + panX * (dw - w) / 2;
  const y = (h - dh) / 2 + panY * (dh - h) / 2;
  ctx.drawImage(img, x, y, dw, dh);
}

// Splits text into lines that fit `maxWidth` with the current font.
function wrapLines(ctx, text, maxWidth, maxLines = 3) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width <= maxWidth || !line) line = test;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] += '…';
    return kept;
  }
  return lines;
}

// Bold text with a thick dark outline (readable on any background), centred on x.
function strokedText(ctx, lines, x, y, size, { fill = '#ffffff', stroke = 'rgba(0,0,0,0.92)', lineGap = 1.18, box = null } = {}) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (box) {
    const widths = lines.map((l) => ctx.measureText(l).width);
    const bw = Math.max(...widths) + size * 0.9;
    const bh = lines.length * size * lineGap + size * 0.5;
    ctx.fillStyle = box;
    const top = y - size * lineGap / 2 - size * 0.25;
    roundRect(ctx, x - bw / 2, top, bw, bh, size * 0.3);
    ctx.fill();
  }
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(4, size * 0.16);
  ctx.strokeStyle = stroke;
  lines.forEach((l, i) => {
    const ly = y + i * size * lineGap;
    ctx.strokeText(l, x, ly);
    ctx.fillStyle = fill;
    ctx.fillText(l, x, ly);
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---- Thumbnail -----------------------------------------------------------------------

async function composeThumbnail({ imageBlob, text, position = 'top', ratio = '16:9', language = 'en' }) {
  const [w, h] = THUMB_SIZES[ratio];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const url = URL.createObjectURL(imageBlob);
  try {
    const img = await loadImage(url);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    drawCover(ctx, img, w, h);
  } finally {
    URL.revokeObjectURL(url);
  }
  const headline = (text || '').trim();
  if (headline) {
    const vertical = position === 'top' || position === 'bottom';
    // Legibility gradient on the text side.
    const g = position === 'top' ? ctx.createLinearGradient(0, 0, 0, h * 0.5)
      : position === 'bottom' ? ctx.createLinearGradient(0, h, 0, h * 0.5)
      : position === 'left' ? ctx.createLinearGradient(0, 0, w * 0.6, 0)
      : ctx.createLinearGradient(w, 0, w * 0.4, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.62)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.direction = isRtl(language) ? 'rtl' : 'ltr';
    const areaW = vertical ? w * 0.9 : w * 0.46;
    const shown = language === 'ar' ? headline : headline.toUpperCase();
    let size = (ratio === '16:9' ? h : w) * 0.2;
    let lines;
    for (;;) {
      ctx.font = fontStack('900', size);
      lines = wrapLines(ctx, shown, areaW, vertical ? 2 : 3);
      if (lines.every((l) => ctx.measureText(l).width <= areaW) || size < 40) break;
      size *= 0.92;
    }
    const blockH = lines.length * size * 1.1;
    const cx = position === 'left' ? w * 0.27 : position === 'right' ? w * 0.73 : w / 2;
    const cy = position === 'top' ? h * (ratio === '16:9' ? 0.08 : 0.1) + size / 2 : position === 'bottom' ? h * 0.9 - blockH + size / 2 : h / 2 - blockH / 2 + size / 2;
    strokedText(ctx, lines, cx, cy, size, { fill: '#ffe94d', lineGap: 1.1 });
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(Error('تعذر إنشاء الصورة المصغرة'))), 'image/jpeg', 0.9));
}

async function composeProductionThumbnail(prod) {
  const t = prod.thumbnail;
  const base = await assetBlob(t.baseAssetId);
  if (!base) throw Error('صورة خلفية الصورة المصغرة غير متاحة في هذا الجهاز.');
  const concept = t.data.concepts[t.chosen];
  const blob = await composeThumbnail({ imageBlob: base, text: t.text ?? concept.text, position: concept.textPosition, ratio: factoryRatio(prod.brief), language: prod.brief.language });
  const record = await putAsset(blob, { kind: 'image', productionId: prod.id, model: 'browser-compose' });
  if (t.finalAssetId) await forgetAsset(t.finalAssetId);
  t.finalAssetId = record.id;
}

// ---- Final video -------------------------------------------------------------------------

function loadVideoElement(blob) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.loop = true;
    v.preload = 'auto';
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(Error('تعذر قراءة فيديو مشهد'));
    v.src = URL.createObjectURL(blob);
  });
}

// Loads every scene's best visual: its latest video clip, else its latest image.
async function loadSceneVisuals(scenes, onProgress) {
  const visuals = [];
  for (const [i, p] of scenes.entries()) {
    onProgress?.(i, scenes.length, 'تحميل مواد المشهد ' + (i + 1) + '…');
    const vid = latestOutput(p, 'video');
    const img = latestOutput(p, 'image');
    let visual = null;
    if (vid) {
      const blob = await assetBlob(vid.assetId);
      if (blob) visual = { kind: 'video', el: await loadVideoElement(blob).catch(() => null) };
      if (!visual?.el) visual = null;
    }
    if (!visual && img) {
      const blob = await assetBlob(img.assetId);
      if (blob) {
        const url = URL.createObjectURL(blob);
        visual = { kind: 'image', el: await loadImage(url), url };
      }
    }
    visuals.push(visual);
  }
  return visuals;
}

// Pure helper: which scene is on screen at time t, and the crossfade amount from the previous one.
function sceneAt(timeline, t) {
  let i = timeline.findIndex((s) => t >= s.start && t < s.end);
  if (i < 0) i = t < (timeline[0]?.start ?? 0) ? 0 : timeline.length - 1;
  const local = t - timeline[i].start;
  return { index: i, local, fade: i > 0 && local < CROSSFADE ? 1 - local / CROSSFADE : 0 };
}

function drawVisual(ctx, visual, w, h, sceneIndex, local, length) {
  if (!visual) {
    ctx.fillStyle = '#10151b';
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (visual.kind === 'video') return drawCover(ctx, visual.el, w, h);
  // Ken Burns: slow zoom, alternating direction and pan per scene.
  const p = Math.min(1, Math.max(0, local / Math.max(length, 0.1)));
  const zoomIn = sceneIndex % 2 === 0;
  const zoom = zoomIn ? 1.02 + 0.1 * p : 1.12 - 0.1 * p;
  const pan = (sceneIndex % 3 - 1) * 0.6 * (p - 0.5);
  drawCover(ctx, visual.el, w, h, zoom, pan, 0);
}

async function renderProductionVideo(prod, { onProgress = () => {}, shouldStop = () => false } = {}) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw Error('هذا المتصفح لا يدعم تسجيل الفيديو. جرّب Safari على iPhone أو Chrome على الحاسوب.');
  const type = pickRecorderType();
  if (!type) throw Error('هذا المتصفح لا يدعم تسجيل MP4 أو WebM.');
  const scenes = productionScenes(prod);
  if (!scenes.length) throw Error('لا توجد مشاهد.');
  const audioBlob = prod.voice ? await assetBlob(prod.voice.assetId) : null;
  if (!audioBlob) throw Error('ملف التعليق الصوتي غير متاح في هذا الجهاز.');
  const ratio = factoryRatio(prod.brief);
  const [w, h] = RENDER_SIZES[ratio];
  const language = prod.brief.language;

  const AC = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AC();
  let audioBuffer;
  try {
    audioBuffer = await audioCtx.decodeAudioData(await audioBlob.arrayBuffer());
  } catch {
    audioCtx.close();
    throw Error('تعذر قراءة ملف التعليق الصوتي.');
  }
  const duration = audioBuffer.duration;
  const timeline = prod.captions?.sceneIds?.join() === scenes.map((p) => p.id).join() ? prod.captions.scenes.map((s) => ({ ...s })) : sceneTimeline(scenes, [], duration);
  timeline[timeline.length - 1].end = duration + 0.5;
  const cues = prod.captions?.cues || cuesFromWords(estimateWords(narrationText(prod), duration), { maxChars: ratio === '9:16' ? 24 : 42 });
  const visuals = await loadSceneVisuals(scenes, onProgress);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.direction = isRtl(language) ? 'rtl' : 'ltr';
  const captionSize = ratio === '9:16' ? 74 : 64;
  const titleSize = ratio === '9:16' ? 82 : 70;
  const captionY = ratio === '9:16' ? h * 0.7 : h * 0.86;
  const titleY = ratio === '9:16' ? h * 0.16 : h * 0.1;
  const maxText = w * 0.86;
  const shownText = (s) => (language === 'ar' ? s : s.toUpperCase());

  const drawFrame = (t) => {
    const { index, local, fade } = sceneAt(timeline, t);
    const length = timeline[index].end - timeline[index].start;
    drawVisual(ctx, visuals[index], w, h, index, local, length);
    if (fade > 0) {
      ctx.globalAlpha = fade;
      const prev = timeline[index - 1];
      drawVisual(ctx, visuals[index - 1], w, h, index - 1, t - prev.start, prev.end - prev.start);
      ctx.globalAlpha = 1;
    }
    // On-screen text of the scene (the hook on scene 1), shown during its first seconds.
    const label = scenes[index].onScreenText || (index === 0 ? prod.script?.hook?.onScreenText : '');
    if (label && local < Math.min(length, Math.max(2.5, length * 0.6))) {
      ctx.font = fontStack('900', titleSize);
      strokedText(ctx, wrapLines(ctx, shownText(label), maxText, 3), w / 2, titleY, titleSize, { fill: '#ffe94d', box: 'rgba(0,0,0,0.35)' });
    }
    const cue = cues.find((c) => t >= c.start && t < c.end);
    if (cue) {
      ctx.font = fontStack('800', captionSize);
      strokedText(ctx, wrapLines(ctx, cue.text, maxText, 2), w / 2, captionY, captionSize);
    }
  };

  // Video clips play in real time while their scene is on screen.
  const syncClips = (t) => {
    const { index } = sceneAt(timeline, t);
    visuals.forEach((v, i) => {
      if (v?.kind !== 'video') return;
      const active = i === index || i === index - 1;
      if (active && v.el.paused) v.el.play().catch(() => {});
      if (!active && !v.el.paused) { v.el.pause(); v.el.currentTime = 0; }
    });
  };

  const stream = canvas.captureStream(RENDER_FPS);
  const dest = audioCtx.createMediaStreamDestination();
  const source = audioCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(dest);
  const mixed = new MediaStream([...stream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  // Long videos get a lower bitrate so the file stays under the ~90MB that sync and
  // publishing accept (a minimum of 1.5 Mbps keeps 1080p readable).
  const sizeCapped = Math.floor((80_000_000 * 8) / Math.max(1, audioBuffer.duration));
  const videoBits = Math.max(1_500_000, Math.min(ratio === '9:16' ? 6_000_000 : 8_000_000, sizeCapped));
  const recorder = new MediaRecorder(mixed, { mimeType: type, videoBitsPerSecond: videoBits, audioBitsPerSecond: 160_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  const stopped = new Promise((resolve) => (recorder.onstop = resolve));

  drawFrame(0);
  await audioCtx.resume();
  recorder.start(1000);
  const startAt = audioCtx.currentTime + 0.15;
  source.start(startAt);

  // Hidden pages stop drawing: pause recording and audio together, resume on return.
  let pausedNote = false;
  const onVisibility = async () => {
    if (document.visibilityState === 'hidden' && recorder.state === 'recording') {
      recorder.pause();
      await audioCtx.suspend();
      visuals.forEach((v) => v?.kind === 'video' && v.el.pause());
      pausedNote = true;
    } else if (document.visibilityState === 'visible' && recorder.state === 'paused') {
      await audioCtx.resume();
      recorder.resume();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  let stoppedByUser = false;
  try {
    await new Promise((resolve) => {
      const tick = () => {
        if (shouldStop()) { stoppedByUser = true; return resolve(); }
        const t = Math.max(0, audioCtx.currentTime - startAt);
        if (t >= duration + 0.3) return resolve();
        if (recorder.state === 'recording') {
          syncClips(t);
          drawFrame(t);
        }
        onProgress(Math.round(t), Math.round(duration), 'تركيب الفيديو النهائي: ' + clock(t) + ' / ' + clock(duration) + ' — أبقِ هذه الصفحة مفتوحة وظاهرة.' + (pausedNote ? ' (توقف مؤقتًا عند إخفاء الصفحة ثم أكمل)' : ''));
        if (typeof requestAnimationFrame === 'function' && document.visibilityState === 'visible') requestAnimationFrame(tick);
        else setTimeout(tick, 1000 / RENDER_FPS);
      };
      tick();
    });
  } finally {
    document.removeEventListener('visibilitychange', onVisibility);
    try { source.stop(); } catch {}
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
    mixed.getTracks().forEach((tr) => tr.stop());
    audioCtx.close();
    visuals.forEach((v) => {
      if (v?.kind === 'video') { v.el.pause(); URL.revokeObjectURL(v.el.src); }
      if (v?.url) URL.revokeObjectURL(v.url);
    });
  }
  if (stoppedByUser) throw Error('تم إيقاف التركيب. اضغط «تشغيل» في «الفيديو النهائي» للبدء من جديد.');
  const blob = new Blob(chunks, { type: type.split(';')[0] });
  if (blob.size < 1000) throw Error('التسجيل فارغ. أعد المحاولة مع إبقاء الصفحة ظاهرة.');
  return { blob, duration, width: w, height: h, codec: recorder.mimeType || type };
}
