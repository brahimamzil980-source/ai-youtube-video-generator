// In-browser composition: the thumbnail (base image + headline) and the edited video:
// camera moves cut on the narration, varied transitions, animated paper labels, word-by-word
// captions, chapter titles, the engagement end card, film grain and a vignette, over the
// mastered soundtrack. Recorded in real time from a canvas with MediaRecorder. No upload:
// everything stays on the device.

const RENDER_SIZES = { '9:16': [1080, 1920], '16:9': [1920, 1080] };
const THUMB_SIZES = { '9:16': [1080, 1920], '16:9': [1280, 720] };
const RENDER_FPS = 30;
const LONG_MAX_BYTES = 270_000_000; // under vidIQ's 299 MB limit for an upload from a link
const SHORT_MAX_BYTES = 80_000_000;
const PAPER = '#f4ecdc';
const INK = '#1b1813';
const HIGHLIGHT = '#ffd84a';
const END_TEXT = {
  en: { answer: 'Answer in the comments', share: 'Send this to someone who needs it', full: 'The full story is on the channel', fullSub: 'Origins Drawn' },
  ar: { answer: 'اكتب جوابك في التعليقات', share: 'أرسله لشخص يحتاجه', full: 'القصة الكاملة في القناة', fullSub: 'Origins Drawn' },
  fr: { answer: 'Réponds en commentaire', share: 'Envoie-le à quelqu’un qui en a besoin', full: 'L’histoire complète est sur la chaîne', fullSub: 'Origins Drawn' },
};

// H.264/AAC is what every platform accepts; VP9/VP8/AV1 (even inside MP4) and WebM are
// not accepted everywhere. Safari and Chrome with proprietary codecs record H.264.
// A codec string without codecs (some Safari versions) is not treated as a problem.
const renderVideoCodec = (r) => (/codecs="?([^,;"]+)/.exec(r?.codec || '')?.[1] || '').split('.')[0].toLowerCase();
const renderNotH264 = (r) => !!r && (!r.mime.includes('mp4') || /^(vp8|vp9|vp09|av01|av1)$/.test(renderVideoCodec(r)));
const renderFormatLabel = (r) => (r.mime.includes('mp4') ? 'MP4' : 'WebM') + (/^(avc1|avc3|h264)$/.test(renderVideoCodec(r)) ? ' H.264' : renderVideoCodec(r) ? ' ' + renderVideoCodec(r).toUpperCase() : '');

// H.264 with AAC first (every platform), then H.264 with Opus, then WebM.
const RECORDER_TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4;codecs=avc1.42E01E,opus', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const silentRecorderTypes = new Set(); // formats that recorded silence on this page
let audibleRecorderType = null;

function pickRecorderType() {
  return RECORDER_TYPES.find((t) => !silentRecorderTypes.has(t) && window.MediaRecorder?.isTypeSupported?.(t)) || '';
}

// Some browser setups save a silent audio track in some formats. Before the first render
// of the page, one second of a quiet tone (never sent to the speakers) is recorded in
// each format, in order, until one really carries sound. A format whose sound this
// browser cannot read is kept as a last resort.
async function pickAudibleRecorderType() {
  if (audibleRecorderType && !silentRecorderTypes.has(audibleRecorderType)) return audibleRecorderType;
  let unreadable = '';
  for (const type of RECORDER_TYPES) {
    if (silentRecorderTypes.has(type) || !window.MediaRecorder?.isTypeSupported?.(type)) continue;
    const level = await probeRecorderAudio(type);
    if (level == null) { unreadable ||= type; continue; }
    if (level >= SILENT_DB) return (audibleRecorderType = type);
    silentRecorderTypes.add(type);
  }
  if (unreadable) return (audibleRecorderType = unreadable);
  throw Error('هذا المتصفح يسجّل الفيديو بدون صوت بكل الصيغ. حدّث Chrome، أو جرّب متصفحًا آخر (Edge أو Safari).');
}

async function probeRecorderAudio(type) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 64;
    const g = canvas.getContext('2d');
    const osc = ctx.createOscillator();
    const level = ctx.createGain();
    level.gain.value = 0.2;
    const dest = ctx.createMediaStreamDestination();
    const mute = ctx.createGain();
    mute.gain.value = 0;
    osc.connect(level);
    level.connect(dest);
    level.connect(mute);
    mute.connect(ctx.destination);
    const stream = new MediaStream([...canvas.captureStream(15).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const rec = new MediaRecorder(stream, { mimeType: type });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    const stopped = new Promise((resolve) => (rec.onstop = resolve));
    await ctx.resume();
    rec.start(250);
    osc.start();
    const until = performance.now() + 1200;
    await new Promise((resolve) => {
      const tick = () => {
        g.fillStyle = (Math.floor(performance.now() / 100) % 2) ? '#222' : '#ddd';
        g.fillRect(0, 0, 64, 64);
        if (performance.now() >= until) return resolve();
        setTimeout(tick, 66);
      };
      tick();
    });
    rec.stop();
    await stopped;
    stream.getTracks().forEach((t) => t.stop());
    return await fileAudioLevel(new Blob(chunks, { type: type.split(';')[0] }));
  } catch {
    return null;
  } finally {
    ctx.close();
  }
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

// ---- Edit engine -----------------------------------------------------------------------

const easeOut = (p) => 1 - (1 - p) ** 3;
const easeIn = (p) => p * p * p;
const clamp01 = (p) => Math.min(1, Math.max(0, p));

// Timed words from a production: transcribed or estimated, else spread over the cues.
function productionWords(prod) {
  if (prod.captions?.words?.length) return prod.captions.words;
  const out = [];
  for (const c of prod.captions?.cues || []) {
    const ws = c.text.split(/\s+/).filter(Boolean);
    const d = (c.end - c.start) / Math.max(1, ws.length);
    ws.forEach((w, i) => out.push({ word: w, start: c.start + i * d, end: c.start + (i + 0.9) * d }));
  }
  return out;
}

// Each caption cue with its own timed words (cue text is the cue's words joined).
function cuesWithWords(cues, words) {
  let k = 0;
  return cues.map((c) => {
    const n = c.text.split(/\s+/).filter(Boolean).length;
    while (k < words.length && words[k].start < c.start - 0.05) k++;
    const ws = words.slice(k, k + n);
    k += n;
    return { ...c, words: ws.length === n ? ws : null };
  });
}

// Film grain: a few noise tiles, cycled.
function grainTiles(ctx, count = 4, size = 160) {
  const tiles = [];
  for (let k = 0; k < count; k++) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    const rnd = seededRandom(31 + k);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rnd() < 0.5 ? 0 : 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = Math.floor(rnd() * 40);
    }
    g.putImageData(img, 0, 0);
    tiles.push(ctx.createPattern(c, 'repeat'));
  }
  return tiles;
}

function vignetteLayer(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const r = Math.hypot(w, h) / 2;
  const grad = g.createRadialGradient(w / 2, h / 2, r * 0.45, w / 2, h / 2, r);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(20,12,4,0.42)');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  return c;
}

// A paper label: cream card, dark ink, slight tilt, pop-in and fade-out.
function paperLabel(ctx, text, x, y, size, maxWidth, { age, left, tilt = -0.025, accent = false }) {
  const pop = age < 0.28 ? 0.6 + 0.48 * easeOut(age / 0.28) - (age > 0.18 ? 0.08 * ((age - 0.18) / 0.1) : 0) : 1;
  const alpha = clamp01(age / 0.12) * clamp01(left / 0.25);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(pop, pop);
  ctx.font = fontStack('900', size);
  const lines = wrapLines(ctx, text, maxWidth, 3);
  const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.1;
  const bh = lines.length * size * 1.12 + size * 0.7;
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  roundRect(ctx, -bw / 2 + size * 0.12, -bh / 2 + size * 0.16, bw, bh, size * 0.22);
  ctx.fill();
  ctx.fillStyle = accent ? HIGHLIGHT : PAPER;
  roundRect(ctx, -bw / 2, -bh / 2, bw, bh, size * 0.22);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(3, size * 0.07);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, 0, -((lines.length - 1) * size * 1.12) / 2 + i * size * 1.12));
  ctx.restore();
}

// Word-by-word captions: the cue's words, the spoken one highlighted and lifted.
function kineticCaption(ctx, cue, t, x, y, size, maxWidth, upper) {
  const shown = (w) => (upper ? w.toUpperCase() : w);
  ctx.font = fontStack('900', size);
  const words = cue.words || cue.text.split(/\s+/).map((w) => ({ word: w, start: cue.start, end: cue.start }));
  const space = ctx.measureText(' ').width;
  const lines = [[]];
  let width = 0;
  for (const w of words) {
    const ww = ctx.measureText(shown(w.word)).width;
    if (lines.at(-1).length && width + space + ww > maxWidth) { lines.push([]); width = 0; }
    lines.at(-1).push({ ...w, ww });
    width += (lines.at(-1).length > 1 ? space : 0) + ww;
  }
  const kept = lines.slice(0, 2);
  const lineH = size * 1.16;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  kept.forEach((line, li) => {
    const total = line.reduce((n, w, i) => n + w.ww + (i ? space : 0), 0);
    let cx = x - total / 2;
    const ly = y + (li - (kept.length - 1) / 2) * lineH;
    for (const w of line) {
      const on = cue.words && t >= w.start && t < Math.max(w.end, w.start + 0.12);
      const lift = on ? Math.min(1, (t - w.start) / 0.08) : 0;
      ctx.save();
      ctx.translate(cx + w.ww / 2, ly - lift * size * 0.06);
      const sc = 1 + 0.1 * lift;
      ctx.scale(sc, sc);
      ctx.lineWidth = Math.max(5, size * 0.2);
      ctx.strokeStyle = 'rgba(0,0,0,0.95)';
      ctx.strokeText(shown(w.word), -w.ww / 2, 0);
      ctx.fillStyle = on ? HIGHLIGHT : '#ffffff';
      ctx.fillText(shown(w.word), -w.ww / 2, 0);
      ctx.restore();
      cx += w.ww + space;
    }
  });
}

// Everything the frame drawer needs, built once per render.
function buildComposition(prod, { voiceDuration, total, lead, outRatio }) {
  const scenes = productionScenes(prod);
  const format = prod.brief.format;
  const timeline = prod.captions?.sceneIds?.join() === scenes.map((p) => p.id).join() ? prod.captions.scenes.map((s) => ({ ...s })) : sceneTimeline(scenes, [], voiceDuration);
  timeline[timeline.length - 1].end = Math.max(timeline[timeline.length - 1].end, total);
  const words = productionWords(prod);
  const cues = cuesWithWords(prod.captions?.cues || cuesFromWords(estimateWords(narrationText(prod), voiceDuration), { maxChars: format === 'short' ? 24 : 42 }), words);
  const engagement = prod.script?.engagement || null;
  const language = prod.brief.language;
  const texts = END_TEXT[language] || END_TEXT.en;
  return {
    scenes, timeline, words, cues, lead, total, voiceDuration, format, language,
    plan: null,
    labels: labelWindows({ scenes: scenes.map((p) => ({ onScreenText: p.onScreenText })), timeline, hookText: prod.script?.hook?.onScreenText || '', format }),
    chapters: format === 'long' ? chapterMarks(prod.package?.platforms?.youtube?.chapters || [], voiceDuration) : [],
    endCard: engagement?.question ? { start: endCardStart({ words, question: engagement.question, voiceEnd: voiceDuration }), text: engagement.onScreen || engagement.question, sub: /share|send|tag/i.test(engagement.question) ? texts.share : texts.answer } : null,
    captions: format === 'short' || db.channel.longCaptions || outRatio !== factoryRatio(prod.brief),
    upper: language !== 'ar',
  };
}

// Draws one scene shot (zoom/pan from the edit plan) into the box.
function drawShot(ctx, visual, shot, t, w, h, extra = {}) {
  if (!visual) {
    ctx.fillStyle = '#16120d';
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (visual.kind === 'video') return drawCover(ctx, visual.el, w, h, extra.zoom || 1, 0, 0);
  const f = framingAt(shot, t);
  drawCover(ctx, visual.el, w, h, f.zoom * (extra.zoom || 1), f.panX, f.panY);
}

// The picture at voice time tv: shots, transitions, the outro hold.
function drawPicture(ctx, comp, visuals, tv, w, h) {
  const { shots, transitions } = comp.plan;
  const i = shotIndexAt(shots, Math.min(tv, comp.voiceDuration));
  const shot = shots[i];
  const tr = transitionAt(transitions, tv);
  if (!tr || tr.kind === 'cut') return drawShot(ctx, visuals[shot.scene], shot, tv, w, h);
  const prevShot = shots[shotIndexAt(shots, tr.at - 0.01)];
  const p = tr.p;
  if (tr.kind === 'fade') {
    drawShot(ctx, visuals[shot.scene], shot, tv, w, h);
    ctx.globalAlpha = 1 - easeOut(p);
    drawShot(ctx, visuals[prevShot.scene], prevShot, tv, w, h);
    ctx.globalAlpha = 1;
  } else if (tr.kind === 'dip') {
    if (p < 0.5) drawShot(ctx, visuals[prevShot.scene], prevShot, tv, w, h);
    else drawShot(ctx, visuals[shot.scene], shot, tv, w, h);
    ctx.fillStyle = 'rgba(12,8,4,' + (1 - Math.abs(p - 0.5) * 2).toFixed(3) + ')';
    ctx.fillRect(0, 0, w, h);
  } else if (tr.kind === 'whip') {
    const off = easeIn(Math.min(1, p * 1.6)) * w;
    const inOff = (1 - easeOut(clamp01((p - 0.2) / 0.8))) * w;
    for (let g = 0; g < 3; g++) {
      ctx.globalAlpha = g ? 0.3 : 1;
      ctx.save(); ctx.translate(-off - g * w * 0.035, 0); drawShot(ctx, visuals[prevShot.scene], prevShot, tv, w, h); ctx.restore();
      ctx.save(); ctx.translate(inOff + g * w * 0.035, 0); drawShot(ctx, visuals[shot.scene], shot, tv, w, h); ctx.restore();
    }
    ctx.globalAlpha = 1;
  } else if (tr.kind === 'zoom') {
    drawShot(ctx, visuals[shot.scene], shot, tv, w, h, { zoom: 1.15 - 0.15 * easeOut(p) });
    ctx.globalAlpha = 1 - easeOut(p);
    drawShot(ctx, visuals[prevShot.scene], prevShot, tv, w, h, { zoom: 1 + 0.6 * easeIn(p) });
    ctx.globalAlpha = 1;
  }
}

// Text layers at voice time tv on a w×h frame.
function drawOverlays(ctx, comp, tv, w, h, { range = null } = {}) {
  const vertical = h > w;
  const maxText = w * 0.84;
  const upper = (s) => (comp.upper ? s.toUpperCase() : s);
  const endOn = !range && comp.endCard && tv >= comp.endCard.start;
  // Labels (the hook card first).
  for (const l of comp.labels) {
    if (tv < l.start || tv >= l.end || endOn || (range && (l.kind === 'hook' || tv < range[0] + 3))) continue;
    const size = l.kind === 'hook' ? (vertical ? 84 : 76) : vertical ? 66 : 56;
    paperLabel(ctx, upper(l.text), w / 2, vertical ? h * 0.17 : h * 0.13, size, maxText * (vertical ? 1 : 0.7), { age: tv - l.start, left: l.end - tv, accent: l.kind === 'hook', tilt: l.kind === 'hook' ? -0.03 : (Math.round(l.start) % 2 ? 0.02 : -0.02) });
  }
  // Chapter titles (long videos): slide in bottom-left.
  for (const c of comp.chapters) {
    const age = tv - c.t;
    if (age < 0 || age > 3.6 || range) continue;
    const x = w * 0.05 - (1 - easeOut(clamp01(age / 0.45))) * w * 0.3;
    const alpha = clamp01((3.6 - age) / 0.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = fontStack('800', 30);
    const small = 'CHAPTER ' + c.n;
    ctx.font = fontStack('900', 54);
    const bw = Math.max(ctx.measureText(c.label).width, 200) + 60;
    ctx.fillStyle = PAPER;
    roundRect(ctx, x, h * 0.76, bw, 118, 14);
    ctx.fill();
    ctx.fillStyle = HIGHLIGHT;
    ctx.fillRect(x, h * 0.76, 12, 118);
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = fontStack('800', 26);
    ctx.fillText(small, x + 34, h * 0.76 + 32);
    ctx.font = fontStack('900', 50);
    ctx.fillText(c.label, x + 34, h * 0.76 + 78);
    ctx.restore();
  }
  // Captions.
  if (comp.captions && !endOn) {
    const cue = comp.cues.find((c) => tv >= c.start && tv < c.end);
    if (cue) kineticCaption(ctx, cue, tv, w / 2, vertical ? h * 0.7 : h * 0.86, vertical ? 76 : 60, maxText, comp.upper);
  }
}

// The engagement end card (main video) or the "full story" card (clips).
function drawEndCard(ctx, card, age, w, h) {
  if (age < 0) return;
  const vertical = h > w;
  const a = clamp01(age / 0.35);
  ctx.save();
  ctx.fillStyle = 'rgba(10,7,3,' + (0.5 * a).toFixed(3) + ')';
  ctx.fillRect(0, 0, w, h);
  const y = vertical ? h * 0.44 : h * 0.3;
  const size = vertical ? 74 : 64;
  paperLabel(ctx, card.text, w / 2, y, size, w * (vertical ? 0.78 : 0.6), { age, left: 99, tilt: -0.02 });
  if (card.sub) {
    ctx.globalAlpha = clamp01((age - 0.4) / 0.3);
    ctx.font = fontStack('800', vertical ? 50 : 42);
    const bob = Math.sin(age * 5) * 6;
    strokedText(ctx, [card.sub + ' ↓'], w / 2, y + (vertical ? 260 : 190) + bob, vertical ? 50 : 42, { fill: HIGHLIGHT });
  }
  ctx.restore();
}

// Renders the edited video, or a range of it. `range` is [start, end] in voice time; with
// `outRatio` 9:16 on a 16:9 production, the picture sits over a blurred copy of itself.
async function renderComposition(prod, { range = null, outRatio = null, card = null, title = '', onProgress = () => {}, shouldStop = () => false, label = 'تركيب الفيديو النهائي' } = {}) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw Error('هذا المتصفح لا يدعم تسجيل الفيديو. جرّب Safari على iPhone أو Chrome على الحاسوب.');
  if (!pickRecorderType()) throw Error('هذا المتصفح لا يدعم تسجيل MP4 أو WebM.');
  if (!productionScenes(prod).length) throw Error('لا توجد مشاهد.');
  onProgress(0, 1, 'التأكد من أن هذا المتصفح يسجّل الصوت داخل الفيديو…');
  const type = await pickAudibleRecorderType();
  const mixAsset = prod.mix?.assetId ? await assetBlob(prod.mix.assetId) : null;
  const audioBlob = mixAsset || (prod.voice ? await assetBlob(prod.voice.assetId) : null);
  if (!audioBlob) throw Error('ملف الصوت غير متاح في هذا الجهاز.');
  const lead = mixAsset ? prod.mix.stats.lead || 0 : 0;
  const srcRatio = factoryRatio(prod.brief);
  const ratio = outRatio || srcRatio;
  const reframe = ratio !== srcRatio;
  const [w, h] = RENDER_SIZES[ratio];
  const [sw, sh] = reframe ? [1280, 720] : [w, h];

  // iPhone: the ringer switch mutes Web Audio unless the page plays as media.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  const AC = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AC();
  let full;
  try {
    full = await audioCtx.decodeAudioData(await audioBlob.arrayBuffer());
  } catch {
    audioCtx.close();
    throw Error('تعذر قراءة ملف الصوت.');
  }
  const voiceDuration = prod.captions?.duration || prod.voice?.duration || full.duration - lead;
  // The audio of the range (with short fades), or the whole master.
  let buffer = full;
  let t0 = -lead; // voice time at the start of the output
  if (range) {
    const fs = full.sampleRate;
    const a = Math.max(0, Math.round((range[0] + lead) * fs));
    const b = Math.min(full.length, Math.round((range[1] + lead) * fs));
    buffer = audioCtx.createBuffer(full.numberOfChannels, b - a, fs);
    const fi = Math.round(0.08 * fs);
    const fo = Math.round(0.35 * fs);
    for (let c = 0; c < full.numberOfChannels; c++) {
      const src = full.getChannelData(c).subarray(a, b);
      const dst = buffer.getChannelData(c);
      dst.set(src);
      for (let i = 0; i < Math.min(fi, dst.length); i++) dst[i] *= i / fi;
      for (let i = 0; i < Math.min(fo, dst.length); i++) dst[dst.length - 1 - i] *= i / fo;
    }
    t0 = range[0];
  }
  const duration = buffer.duration;
  const comp = buildComposition(prod, { voiceDuration, total: full.duration - lead, lead, outRatio: ratio });
  const visuals = await loadSceneVisuals(comp.scenes, onProgress);
  comp.plan = buildEditPlan({ timeline: comp.timeline, words: comp.words, format: comp.format, animated: visuals.map((v) => v?.kind === 'video') });

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.direction = isRtl(comp.language) ? 'rtl' : 'ltr';
  // A reframed clip draws the 16:9 picture on its own canvas first.
  const pic = reframe ? document.createElement('canvas') : canvas;
  pic.width = sw;
  pic.height = sh;
  const pctx = reframe ? pic.getContext('2d') : ctx;
  const blur = reframe ? document.createElement('canvas') : null;
  if (blur) { blur.width = 36; blur.height = 64; }
  const grains = grainTiles(ctx);
  const vignette = vignetteLayer(w, h);
  const probe = document.createElement('canvas');
  probe.width = 16;
  probe.height = 16;
  const lumas = [];

  let frames = 0;
  let dropped = 0;
  let lastFrameAt = null;
  const drawFrame = (t) => {
    const tv = t0 + t;
    drawPicture(pctx, comp, visuals, Math.max(0, tv), sw, sh);
    if (reframe) {
      const bctx = blur.getContext('2d');
      bctx.drawImage(pic, 0, 0, blur.width, blur.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(blur, 0, 0, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, 0, w, h);
      const fw = w * 1.16;
      const fh = (fw * sh) / sw;
      ctx.drawImage(pic, (w - fw) / 2, h * 0.43 - fh / 2, fw, fh);
    }
    ctx.drawImage(vignette, 0, 0);
    ctx.fillStyle = grains[Math.floor(frames / 2) % grains.length];
    ctx.globalAlpha = 0.5;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    drawOverlays(ctx, comp, tv, w, h, { range });
    if (title && t < 3) paperLabel(ctx, comp.upper ? title.toUpperCase() : title, w / 2, h * 0.13, 70, w * 0.8, { age: t, left: 3 - t, accent: true, tilt: -0.03 });
    if (card && t >= duration - card.seconds) drawEndCard(ctx, card, t - (duration - card.seconds), w, h);
    else if (!range && comp.endCard) drawEndCard(ctx, { text: comp.endCard.text, sub: comp.endCard.sub }, tv - comp.endCard.start, w, h);
  };
  const sampleLuma = (t) => {
    const p = probe.getContext('2d', { willReadFrequently: true });
    p.drawImage(canvas, 0, 0, 16, 16);
    const d = p.getImageData(0, 0, 16, 16).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    lumas.push({ t: Math.round(t * 10) / 10, luma: Math.round(sum / 256) });
  };
  const probeAt = [0.08, 0.3, 0.55, 0.8, 0.97].map((f) => f * duration);

  // Video clips play in real time while their scene is on screen.
  const syncClips = (tv) => {
    const shot = comp.plan.shots[shotIndexAt(comp.plan.shots, Math.max(0, tv))];
    visuals.forEach((v, i) => {
      if (v?.kind !== 'video') return;
      const active = i === shot.scene || i === shot.scene - 1;
      if (active && v.el.paused) v.el.play().catch(() => {});
      if (!active && !v.el.paused) { v.el.pause(); v.el.currentTime = 0; }
    });
  };

  const stream = canvas.captureStream(RENDER_FPS);
  const dest = audioCtx.createMediaStreamDestination();
  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(dest);
  // Also wired to the speakers through a muted gain: some browsers (Safari) only run the
  // audio graph that reaches the hardware output, and record silence otherwise.
  const keepAlive = audioCtx.createGain();
  keepAlive.gain.value = 0;
  source.connect(keepAlive);
  keepAlive.connect(audioCtx.destination);
  const mixed = new MediaStream([...stream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  // Bitrate within the size the publishing path accepts (at least 2.5 Mbps for 1080p).
  const maxBytes = srcRatio === '16:9' && !range ? LONG_MAX_BYTES : SHORT_MAX_BYTES;
  const sizeCapped = Math.floor((maxBytes * 8 * 0.95) / Math.max(1, duration)) - 192_000;
  const videoBits = Math.max(2_500_000, Math.min(ratio === '9:16' ? 6_000_000 : 8_000_000, sizeCapped));
  const recorder = new MediaRecorder(mixed, { mimeType: type, videoBitsPerSecond: videoBits, audioBitsPerSecond: 192_000 });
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
      lastFrameAt = null;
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
        if (t >= duration + 0.2) return resolve();
        if (recorder.state === 'recording') {
          if (lastFrameAt != null && t - lastFrameAt > 2.5 / RENDER_FPS) dropped += Math.round((t - lastFrameAt) * RENDER_FPS) - 1;
          lastFrameAt = t;
          syncClips(t0 + t);
          drawFrame(t);
          frames++;
          if (probeAt.length && t >= probeAt[0]) { probeAt.shift(); sampleLuma(t); }
        }
        onProgress(Math.round(t), Math.round(duration), label + ': ' + clock(t) + ' / ' + clock(duration) + ' — أبقِ هذه الصفحة مفتوحة وظاهرة.' + (pausedNote ? ' (توقف مؤقتًا عند إخفاء الصفحة ثم أكمل)' : ''));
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
  if (stoppedByUser) throw Error('تم إيقاف التركيب. اضغط «تشغيل» في الخطوة للبدء من جديد.');
  const blob = new Blob(chunks, { type: type.split(';')[0] });
  if (blob.size < 1000) throw Error('التسجيل فارغ. أعد المحاولة مع إبقاء الصفحة ظاهرة.');
  // The file itself must carry the sound: a recorder can save a silent audio track.
  const audioLevel = await fileAudioLevel(blob);
  if (audioLevel != null && audioLevel < SILENT_DB) {
    silentRecorderTypes.add(type);
    throw Error(pickRecorderType() ? 'الفيديو تسجّل بدون صوت بهذه الصيغة، فلم يُحفظ. اضغط «تشغيل» مرة أخرى: سيجرب التطبيق صيغة تسجيل أخرى.' : SILENT_RENDER_MESSAGE);
  }
  return { blob, duration, width: w, height: h, codec: recorder.mimeType || type, frames, dropped, lumas, audio: mixAsset ? 'master' : 'voice', audioLevel, bitrate: videoBits };
}

// Loudness of the audio inside a recorded file, in dBFS (RMS of the loudest second), or
// null when this browser cannot read the file's audio (then the owner listens instead).
// A file without an audio track decodes to an error in some browsers: also null.
const SILENT_DB = -60;
const SILENT_RENDER_MESSAGE = 'الفيديو تسجّل بدون صوت بكل الصيغ في هذا المتصفح، فلم يُحفظ. حدّث المتصفح أو جرّب متصفحًا آخر (Edge أو Safari) مع إبقاء الصفحة ظاهرة.';
async function fileAudioLevel(blob) {
  try {
    const [data] = await decodeAt(blob, 8000, 1);
    if (!data.length) return null;
    let best = 0;
    for (let i = 0; i < data.length; i += 8000) {
      let sum = 0;
      const end = Math.min(data.length, i + 8000);
      for (let j = i; j < end; j++) sum += data[j] * data[j];
      best = Math.max(best, sum / Math.max(1, end - i));
    }
    return best > 0 ? Math.round(10 * Math.log10(best) * 10) / 10 : -120;
  } catch {
    return null;
  }
}

async function renderProductionVideo(prod, opts) {
  return renderComposition(prod, opts);
}
