// Audio finishing (pure functions, no DOM): voice clean-up, a music bed (the owner's
// licensed track, or one generated here), sound effects generated here, ducking of the
// music under the voice, loudness normalization (ITU-R BS.1770 integrated loudness with
// gating) and a look-ahead peak limiter. The factory's «mix» step decodes the files with
// the browser and calls mixMaster(); the tests run these functions in Node.

const MIX_TARGET_LUFS = -14; // YouTube, TikTok and Instagram all play back around -14 LUFS
const MIX_CEILING_DB = -1.5; // sample-peak ceiling: room for codec overshoot
const MUSIC_LEVELS = { low: -24, normal: -20, high: -16 }; // music under speech, in LU below the voice
const MUSIC_GAP_LIFT = 8; // the music rises this many dB in pauses longer than ~0.7 s, the intro and the outro
const SFX_PEAKS = { whoosh: -13, pop: -12, hit: -7, riser: -15 }; // effect peak, dB relative to the voice peak
const MUSIC_MOODS = {
  curious: { label: 'فضول وغموض خفيف', bpm: 92, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], bass: [45, 41, 36, 43] },
  warm: { label: 'دافئ ومريح', bpm: 84, chords: [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]], bass: [36, 33, 41, 43] },
  tense: { label: 'توتر وترقّب', bpm: 76, chords: [[50, 53, 57], [46, 50, 53], [43, 46, 50], [45, 49, 52]], bass: [38, 34, 43, 45] },
  upbeat: { label: 'حيوي وخفيف', bpm: 108, chords: [[53, 57, 60], [48, 52, 55], [55, 59, 62], [57, 60, 64]], bass: [41, 36, 43, 45] },
};

const dbToGain = (db) => 10 ** (db / 20);
const gainToDb = (g) => (g > 0 ? 20 * Math.log10(g) : -Infinity);
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

// Deterministic random numbers (mulberry32): the same seed gives the same music and effects.
function seededRandom(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---- Filters ------------------------------------------------------------------------

// RBJ cookbook biquad, normalized so a0 = 1.
function biquadCoeffs(type, fs, f0, q = Math.SQRT1_2, gainDb = 0) {
  const A = 10 ** (gainDb / 40);
  const w0 = 2 * Math.PI * Math.min(f0, fs * 0.49) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const s = 2 * Math.sqrt(A) * alpha;
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'highpass': b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case 'lowpass': b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = b0; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case 'bandpass': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case 'peaking': b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A; break;
    case 'lowshelf':
      b0 = A * ((A + 1) - (A - 1) * cos + s); b1 = 2 * A * ((A - 1) - (A + 1) * cos); b2 = A * ((A + 1) - (A - 1) * cos - s);
      a0 = (A + 1) + (A - 1) * cos + s; a1 = -2 * ((A - 1) + (A + 1) * cos); a2 = (A + 1) + (A - 1) * cos - s; break;
    case 'highshelf':
      b0 = A * ((A + 1) + (A - 1) * cos + s); b1 = -2 * A * ((A - 1) + (A + 1) * cos); b2 = A * ((A + 1) + (A - 1) * cos - s);
      a0 = (A + 1) - (A - 1) * cos + s; a1 = 2 * ((A - 1) - (A + 1) * cos); a2 = (A + 1) - (A - 1) * cos - s; break;
    default: throw Error('unknown filter ' + type);
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

// Filters x in place (or into `out`).
function applyBiquad(x, c, out = x) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    out[i] = y0;
  }
  return out;
}

// ---- Measuring --------------------------------------------------------------------------

// The two BS.1770 K-weighting stages for any sample rate (the formulation of libebur128,
// which gives the coefficients of the standard at 48 kHz).
function kWeighting(fs) {
  let K = Math.tan(Math.PI * 1681.974450955533 / fs);
  const Q = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20);
  const Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const shelf = { b0: (Vh + Vb * K / Q + K * K) / a0, b1: 2 * (K * K - Vh) / a0, b2: (Vh - Vb * K / Q + K * K) / a0, a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q + K * K) / a0 };
  K = Math.tan(Math.PI * 38.13547087602444 / fs);
  const Q2 = 0.5003270373238773;
  a0 = 1 + K / Q2 + K * K;
  const highpass = { b0: 1, b1: -2, b2: 1, a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q2 + K * K) / a0 };
  return [shelf, highpass];
}

// K-weighted power of one channel in 100 ms segments (BS.1770 pre-filter + RLB high-pass),
// computed sample by sample without keeping a filtered copy.
function kSegments(x, fs, f1, f2, step, count) {
  const segs = new Float64Array(count);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
  let seg = 0, k = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = f1.b0 * x0 + f1.b1 * x1 + f1.b2 * x2 - f1.a1 * y1 - f1.a2 * y2;
    const z0 = f2.b0 * y0 + f2.b1 * y1 + f2.b2 * y2 - f2.a1 * z1 - f2.a2 * z2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0; z2 = z1; z1 = z0;
    segs[seg] += z0 * z0;
    if (++k === step) { k = 0; seg++; }
  }
  return segs;
}

const lufsOf = (meanSquare) => (meanSquare > 0 ? -0.691 + 10 * Math.log10(meanSquare) : -Infinity);

// Gated loudness from summed segment powers (400 ms blocks, 75% overlap, -70 LUFS absolute
// and -10 LU relative gates). `mask` (optional) keeps only blocks it marks.
function gatedLoudness(segs, step, mask = null) {
  const blocks = [];
  for (let b = 0; b + 4 <= segs.length; b++) {
    if (mask && !mask[b]) continue;
    blocks.push((segs[b] + segs[b + 1] + segs[b + 2] + segs[b + 3]) / (4 * step));
  }
  if (!blocks.length) {
    const total = segs.reduce((a, v) => a + v, 0);
    return segs.length ? lufsOf(total / (segs.length * step)) : -Infinity;
  }
  const loud = blocks.filter((z) => lufsOf(z) > -70);
  if (!loud.length) return -Infinity;
  const gate = lufsOf(loud.reduce((a, z) => a + z, 0) / loud.length) - 10;
  const kept = loud.filter((z) => lufsOf(z) > gate);
  return lufsOf(kept.reduce((a, z) => a + z, 0) / kept.length);
}

// Summed K-weighted segments of all channels. A mono master counts twice (dual mono): the
// recorded video carries it on both stereo channels.
function channelSegments(channels, fs, { dualMono = false } = {}) {
  const step = Math.round(fs * 0.1);
  let total = null;
  for (const ch of channels) {
    const segs = kSegments(ch, fs, ...kWeighting(fs), step, Math.ceil(ch.length / step));
    if (!total) total = segs; else for (let i = 0; i < total.length; i++) total[i] += segs[i];
  }
  if (dualMono && channels.length === 1) for (let i = 0; i < total.length; i++) total[i] *= 2;
  return { segs: total || new Float64Array(0), step };
}

function integratedLoudness(channels, fs, opts) {
  const { segs, step } = channelSegments(channels, fs, opts);
  return gatedLoudness(segs, step);
}

function samplePeak(channels) {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; }
  return peak;
}

// Technical facts about a music file (used to check a track before it is used).
function analyzeTrack(channels, fs) {
  const n = channels[0]?.length || 0;
  let clipped = 0;
  for (const ch of channels) for (let i = 0; i < n; i++) if (Math.abs(ch[i]) >= 0.999) clipped++;
  const floor = dbToGain(-50);
  const level = (i) => channels.reduce((m, ch) => Math.max(m, Math.abs(ch[i])), 0);
  let lead = 0;
  while (lead < n && level(lead) < floor) lead++;
  let tail = 0;
  while (tail < n - lead && level(n - 1 - tail) < floor) tail++;
  return {
    duration: n / fs,
    lufs: integratedLoudness(channels, fs, { dualMono: channels.length === 1 }),
    peakDb: gainToDb(samplePeak(channels)),
    clippedRatio: n ? clipped / (n * channels.length) : 0,
    leadingSilence: lead / fs,
    trailingSilence: tail / fs,
    channels: channels.length,
    sampleRate: fs,
  };
}

// ---- Dynamics ---------------------------------------------------------------------------

// Feed-forward compressor with a soft knee (in place).
function compress(x, fs, { threshold = -22, ratio = 2.5, knee = 6, attack = 0.006, release = 0.14, makeup = 0 } = {}) {
  const aA = Math.exp(-1 / (attack * fs));
  const aR = Math.exp(-1 / (release * fs));
  const slope = 1 / ratio - 1;
  let env = 0;
  let gain = dbToGain(makeup);
  for (let i = 0; i < x.length; i++) {
    const level = Math.abs(x[i]);
    env = level > env ? aA * env + (1 - aA) * level : aR * env + (1 - aR) * level;
    if ((i & 7) === 0) {
      const over = (env > 1e-7 ? 20 * Math.log10(env) : -140) - threshold;
      const reduce = 2 * over < -knee ? 0 : 2 * Math.abs(over) <= knee ? slope * (over + knee / 2) ** 2 / (2 * knee) : slope * over;
      gain = 10 ** ((reduce + makeup) / 20);
    }
    x[i] *= gain;
  }
  return x;
}

// Look-ahead peak limiter, channels linked, in place. Only the rare samples above the
// ceiling are tracked, so memory stays small even for a 15-minute master.
function limitPeaks(channels, fs, { ceilingDb = MIX_CEILING_DB, lookahead = 0.005, release = 0.08 } = {}) {
  const ceiling = dbToGain(ceilingDb);
  const n = channels[0].length;
  const la = Math.max(1, Math.round(lookahead * fs));
  const evPos = [];
  const evGain = [];
  for (let i = 0; i < n; i++) {
    let peak = 0;
    for (const ch of channels) { const a = Math.abs(ch[i]); if (a > peak) peak = a; }
    if (peak > ceiling) { evPos.push(i); evGain.push(ceiling / peak); }
  }
  if (!evPos.length) return { limited: 0 };
  const aR = Math.exp(-1 / (release * fs));
  const ring = new Float64Array(la).fill(1);
  let sum = la;
  let ri = 0;
  let g = 1;
  const dq = []; // indices into ev*, increasing gain from front to back
  let next = 0;
  for (let i = 0; i < n; i++) {
    while (next < evPos.length && evPos[next] <= i + la) {
      while (dq.length && evGain[dq[dq.length - 1]] >= evGain[next]) dq.pop();
      dq.push(next++);
    }
    while (dq.length && evPos[dq[0]] < i) dq.shift();
    const target = dq.length ? evGain[dq[0]] : 1;
    g = Math.min(target, g + (1 - g) * (1 - aR));
    sum += g - ring[ri];
    ring[ri] = g;
    ri = (ri + 1) % la;
    const smooth = Math.min(1, sum / la);
    if (smooth < 1) for (const ch of channels) ch[i] *= smooth;
  }
  return { limited: evPos.length };
}

// ---- Voice activity and ducking -----------------------------------------------------

// Speech frames (50 ms) of a voice track, relative to its own loud level, with a short
// hangover and word gaps filled in.
function voiceActivity(x, fs, { frame = 0.05 } = {}) {
  const size = Math.max(1, Math.round(frame * fs));
  const count = Math.ceil(x.length / size);
  const rms = new Float32Array(count);
  for (let f = 0; f < count; f++) {
    let sum = 0;
    const end = Math.min(x.length, (f + 1) * size);
    for (let i = f * size; i < end; i++) sum += x[i] * x[i];
    rms[f] = Math.sqrt(sum / Math.max(1, end - f * size));
  }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const loud = sorted[Math.floor(0.95 * (count - 1))] || 0;
  const threshold = Math.max(loud * dbToGain(-32), dbToGain(-60));
  const active = new Uint8Array(count);
  const hang = Math.round(0.2 / frame);
  let hold = 0;
  for (let f = 0; f < count; f++) {
    if (rms[f] > threshold) { active[f] = 1; hold = hang; } else if (hold > 0) { active[f] = 1; hold--; }
  }
  // Pauses shorter than 0.35 s are part of speech.
  const fill = Math.round(0.35 / frame);
  for (let f = 0; f < count;) {
    if (active[f]) { f++; continue; }
    let g = f;
    while (g < count && !active[g]) g++;
    if (f > 0 && g < count && g - f <= fill) active.fill(1, f, g);
    f = g;
  }
  let speech = 0;
  for (let f = 0; f < count; f++) speech += active[f];
  return { frame, active, speechRatio: count ? speech / count : 0 };
}

// Music gain offsets in dB per frame: 0 under speech (ducked level), +lift in pauses longer
// than `minGap`, the intro and the outro. Smoothed: down in ~0.12 s (and starting
// ~0.15 s before speech), up in ~0.6 s.
function duckEnvelope(active, frame, { lift = MUSIC_GAP_LIFT, minGap = 0.7, lookahead = 0.15, attack = 0.12, release = 0.6, frames = active.length } = {}) {
  const target = new Float32Array(frames);
  const gapFrames = Math.round(minGap / frame);
  const ahead = Math.round(lookahead / frame);
  const isActive = (f) => f < active.length && active[f] === 1;
  for (let f = 0; f < frames;) {
    if (isActive(f)) { f++; continue; }
    let g = f;
    while (g < frames && !isActive(g)) g++;
    const edge = f === 0 || g >= frames;
    if (edge || g - f >= gapFrames) target.fill(lift, f, Math.max(f, g - ahead));
    f = g;
  }
  const out = new Float32Array(frames);
  const down = Math.exp(-frame / attack);
  const up = Math.exp(-frame / release);
  let v = target[0];
  for (let f = 0; f < frames; f++) {
    const t = target[f];
    v = t < v ? down * v + (1 - down) * t : up * v + (1 - up) * t;
    out[f] = v;
  }
  return out;
}

// ---- Generated music and effects (original, free to use everywhere) ------------------

const SINE_TABLE = (() => {
  const t = new Float32Array(4097);
  for (let i = 0; i <= 4096; i++) t[i] = Math.sin((2 * Math.PI * i) / 4096);
  return t;
})();
const sineAt = (phase) => { const p = (phase - Math.floor(phase)) * 4096; const i = p | 0; return SINE_TABLE[i] + (SINE_TABLE[i + 1] - SINE_TABLE[i]) * (p - i); };

// A soft, unobtrusive bed: a warm pad, a sub bass and a light music-box arpeggio over a
// four-chord loop in the chosen mood. Returns 1 or 2 channels at `fs`.
function ambientBed(seconds, fs, { mood = 'curious', seed = 1, stereo = false } = {}) {
  const m = MUSIC_MOODS[mood] || MUSIC_MOODS.curious;
  const rnd = seededRandom(seed);
  const n = Math.max(1, Math.round(seconds * fs));
  const L = new Float32Array(n);
  const R = stereo ? new Float32Array(n) : null;
  const beat = 60 / m.bpm;
  const chordLen = beat * 8;
  const fade = Math.min(0.8, chordLen / 4);
  // Pad and bass, chord by chord with crossfades.
  for (let c = 0; c * chordLen < seconds + fade; c++) {
    const chord = m.chords[c % m.chords.length];
    const bass = m.bass[c % m.bass.length];
    const t0 = c * chordLen - fade;
    const i0 = Math.max(0, Math.round(t0 * fs));
    const i1 = Math.min(n, Math.round((c + 1) * chordLen * fs + fade * fs));
    const voices = chord.map((note, k) => ({ f: midiHz(note), detune: 1 + (k - 1) * 0.0016 + (rnd() - 0.5) * 0.001, pan: (k - 1) * 0.5 }));
    const bassHz = midiHz(bass);
    for (let i = i0; i < i1; i++) {
      const t = i / fs;
      const local = t - t0;
      const len = chordLen + 2 * fade;
      const env = Math.min(1, local / (2 * fade), (len - local) / (2 * fade));
      if (env <= 0) continue;
      const breath = 0.85 + 0.15 * sineAt(t * 0.11 + c * 0.37);
      let l = 0;
      let r = 0;
      for (const v of voices) {
        const ph = t * v.f * v.detune;
        const s = sineAt(ph) + 0.32 * sineAt(2 * ph) + 0.12 * sineAt(3 * ph + 0.25);
        l += s * (0.5 - v.pan * 0.35);
        r += s * (0.5 + v.pan * 0.35);
      }
      const sub = 0.55 * sineAt(t * bassHz);
      const a = env * breath * 0.09;
      L[i] += (l + sub) * a;
      if (R) R[i] += (r + sub) * a;
    }
  }
  // Music-box arpeggio on eighth notes, quieter, with a seeded pattern.
  const eighth = beat / 2;
  const pattern = [0, 1, 2, 1, 0, 2, 1, 2].map((x) => (rnd() < 0.25 ? (x + 1) % 3 : x));
  const decay = 0.45;
  for (let k = 0; k * eighth < seconds; k++) {
    if (rnd() < 0.18) continue; // breathing room
    const chord = m.chords[Math.floor((k * eighth) / chordLen) % m.chords.length];
    const hz = midiHz(chord[pattern[k % pattern.length]] + 12);
    const i0 = Math.round(k * eighth * fs);
    const i1 = Math.min(n, i0 + Math.round(decay * 3 * fs));
    const pan = k % 2 ? 0.3 : -0.3;
    const vel = 0.022 + rnd() * 0.01;
    for (let i = i0; i < i1; i++) {
      const t = (i - i0) / fs;
      const env = Math.exp(-t / decay) * Math.min(1, t / 0.004);
      const s = (sineAt(t * hz) + 0.25 * sineAt(t * hz * 2)) * env * vel;
      L[i] += s * (1 - pan);
      if (R) R[i] += s * (1 + pan);
    }
  }
  // Gentle low-pass for warmth.
  const lp = biquadCoeffs('lowpass', fs, 5200, 0.6);
  applyBiquad(L, lp);
  if (R) applyBiquad(R, lp);
  return R ? [L, R] : [L];
}

function sfxBuffer(kind, fs, seed = 1) {
  const rnd = seededRandom(seed);
  const noise = () => rnd() * 2 - 1;
  const make = (sec) => new Float32Array(Math.round(sec * fs));
  if (kind === 'pop') {
    const x = make(0.14);
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / fs;
      ph += (380 + 620 * Math.exp(-t / 0.018)) / fs;
      x[i] = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.035) * Math.min(1, t / 0.0015);
    }
    return x;
  }
  if (kind === 'hit') {
    const x = make(0.9);
    let ph = 0;
    const lp = biquadCoeffs('lowpass', fs, 900, 0.7);
    const burst = make(0.06);
    for (let i = 0; i < burst.length; i++) burst[i] = noise() * (1 - i / burst.length);
    applyBiquad(burst, lp);
    for (let i = 0; i < x.length; i++) {
      const t = i / fs;
      ph += (44 + 46 * Math.exp(-t / 0.06)) / fs;
      x[i] = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.28) * Math.min(1, t / 0.002) + (i < burst.length ? burst[i] * 0.6 : 0);
    }
    return x;
  }
  // whoosh and riser: band-passed noise with a sweeping centre frequency.
  const riser = kind === 'riser';
  const x = make(riser ? 1.4 : 0.6);
  const peakAt = riser ? 0.97 : 0.6;
  let c = biquadCoeffs('bandpass', fs, 400, 0.9);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const p = i / x.length;
    if ((i & 63) === 0) {
      const hz = riser ? 300 + 3800 * p * p : p < peakAt ? 350 + 2600 * (p / peakAt) : 2950 - 2100 * ((p - peakAt) / (1 - peakAt));
      c = biquadCoeffs('bandpass', fs, hz, riser ? 1.6 : 0.9);
    }
    const x0 = noise();
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
    const env = p < peakAt ? (p / peakAt) ** (riser ? 2 : 1.6) : Math.max(0, 1 - (p - peakAt) / (1 - peakAt)) ** 2;
    x[i] = y0 * env;
  }
  return x;
}

// Where the effects go: an impact on the hook, a whoosh on scene changes (not too often),
// a pop when an on-screen label appears, a riser into the end card.
function sfxPlan({ sceneStarts = [], labels = [], endCardAt = null, duration, format = 'short' }) {
  const events = [{ t: 0, kind: 'hit' }];
  const minGap = format === 'short' ? 3.5 : 7;
  let last = -Infinity;
  for (const t of sceneStarts.slice(1)) {
    if (t - last < minGap || t < 1.5 || t > duration - 1) continue;
    events.push({ t: Math.max(0, t - 0.36), kind: 'whoosh' });
    last = t;
  }
  let lastPop = -Infinity;
  for (const t of labels) {
    if (t - lastPop < 2.5 || t > duration - 0.5) continue;
    events.push({ t: t + 0.05, kind: 'pop' });
    lastPop = t;
  }
  if (endCardAt != null && endCardAt > 3) events.push({ t: Math.max(0, endCardAt - 1.36), kind: 'riser' });
  return events.sort((a, b) => a.t - b.t);
}

// ---- The master mix ---------------------------------------------------------------------

// Loops a music track to `n` samples with 2-second crossfades, fades in and out.
function fitMusic(channels, fs, n, { fadeIn = 1.5, fadeOut = 3 } = {}) {
  const src = channels[0].length;
  const xf = Math.min(Math.round(2 * fs), Math.floor(src / 4));
  const out = channels.map(() => new Float32Array(n));
  channels.forEach((ch, c) => {
    const o = out[c];
    let pos = 0;
    let first = true;
    while (pos < n) {
      for (let i = 0; i < src && pos + i < n; i++) {
        let v = ch[i];
        if (!first && i < xf) v *= i / xf;
        if (src - i <= xf && pos + src - xf < n) v *= (src - i) / xf;
        o[pos + i] += v;
      }
      pos += Math.max(1, src - xf);
      first = false;
    }
  });
  const fi = Math.round(fadeIn * fs);
  const fo = Math.round(fadeOut * fs);
  for (const o of out) {
    for (let i = 0; i < Math.min(fi, n); i++) o[i] *= i / fi;
    for (let i = 0; i < Math.min(fo, n); i++) o[n - 1 - i] *= i / fo;
  }
  return out;
}

// Mixes the master: processed voice + ducked music + effects, normalized to -14 LUFS with
// a -1.5 dBFS peak ceiling. `voice` is mono at `fs`; `music` is null or channels at `fs`.
function mixMaster({ voice, fs, music = null, musicLevel = 'normal', sfx = [], stereo = false, tail = 0, lead = 0.25, targetLufs = MIX_TARGET_LUFS }) {
  const leadN = Math.round(lead * fs);
  const n = leadN + voice.length + Math.round(tail * fs);
  // 1) Voice chain: rumble cut, less mud, a little presence, gentle compression.
  const v = new Float32Array(n);
  v.set(voice, leadN);
  const preLufs = integratedLoudness([v], fs);
  if (!Number.isFinite(preLufs)) throw Error('التعليق الصوتي صامت.');
  const pre = dbToGain(-20 - preLufs);
  for (let i = 0; i < n; i++) v[i] *= pre;
  applyBiquad(v, biquadCoeffs('highpass', fs, 80, 0.7));
  applyBiquad(v, biquadCoeffs('peaking', fs, 250, 1, -2));
  applyBiquad(v, biquadCoeffs('peaking', fs, 3200, 0.9, 2));
  if (fs > 24000) applyBiquad(v, biquadCoeffs('highshelf', fs, 10000, 0.7, 1));
  compress(v, fs, { threshold: -24, ratio: 2.5, knee: 6 });
  const voiceSegs = channelSegments([v], fs);
  const voiceLufs = gatedLoudness(voiceSegs.segs, voiceSegs.step);
  const voicePeak = samplePeak([v]);
  const vad = voiceActivity(v, fs);

  const outCh = stereo ? [v, Float32Array.from(v)] : [v];
  const stats = { sampleRate: fs, channels: outCh.length, duration: n / fs, voiceLufs, speechRatio: vad.speechRatio, musicLevel, musicUnderSpeechLu: null, sfxCount: 0 };

  // 2) Music bed, ducked under speech.
  if (music) {
    const m = fitMusic(music.length === 1 && stereo ? [music[0], music[0]] : !stereo && music.length > 1 ? [music[0].map((s, i) => (s + music[1][i]) / 2)] : music, fs, n);
    const musicLufs = integratedLoudness(m, fs, { dualMono: m.length === 1 });
    if (Number.isFinite(musicLufs)) {
      const base = voiceLufs + (MUSIC_LEVELS[musicLevel] ?? MUSIC_LEVELS.normal) - musicLufs;
      const env = duckEnvelope(vad.active, vad.frame, { frames: Math.ceil(n / Math.round(vad.frame * fs)) });
      const size = Math.round(vad.frame * fs);
      for (const ch of m) {
        for (let i = 0; i < n; i++) {
          const f = i / size;
          const f0 = Math.min(env.length - 1, f | 0);
          const f1 = Math.min(env.length - 1, f0 + 1);
          const db = env[f0] + (env[f1] - env[f0]) * (f - f0);
          ch[i] *= dbToGain(base + db);
        }
      }
      // Measured voice-over-music ratio during speech (K-weighted, 100 ms segments).
      const ms = channelSegments(m.length === 1 ? m : [m[0]], fs);
      const step = ms.step;
      let pv = 0, pm = 0;
      for (let s = 0; s < ms.segs.length; s++) {
        const f = Math.floor((s * step) / size);
        if (vad.active[f]) { pv += voiceSegs.segs[s]; pm += ms.segs[s]; }
      }
      stats.musicUnderSpeechLu = pm > 0 && pv > 0 ? 10 * Math.log10(pv / pm) : null;
      outCh.forEach((ch, c) => { const src = m[Math.min(c, m.length - 1)]; for (let i = 0; i < n; i++) ch[i] += src[i]; });
    }
  }

  // 3) Effects, placed relative to the voice peak.
  for (const [k, e] of sfx.entries()) {
    const buf = sfxBuffer(e.kind, fs, 101 + k);
    const peak = samplePeak([buf]) || 1;
    const g = (voicePeak * dbToGain(SFX_PEAKS[e.kind] ?? -14)) / peak;
    const at = leadN + Math.round(e.t * fs);
    if (at >= n) continue;
    outCh.forEach((ch, c) => {
      const pan = stereo ? (e.kind === 'whoosh' ? (k % 2 ? 0.35 : -0.35) * (c ? 1 : -1) : 0) : 0;
      for (let i = 0; i < buf.length && at + i < n; i++) if (at + i >= 0) ch[at + i] += buf[i] * g * (1 + pan);
    });
    stats.sfxCount++;
  }

  // 4) Loudness normalization and the peak ceiling.
  const before = integratedLoudness(outCh, fs, { dualMono: !stereo });
  const gain = dbToGain(targetLufs - before);
  for (const ch of outCh) for (let i = 0; i < n; i++) ch[i] *= gain;
  const lim = limitPeaks(outCh, fs);
  stats.lufs = integratedLoudness(outCh, fs, { dualMono: !stereo });
  stats.peakDb = gainToDb(samplePeak(outCh));
  stats.limitedSamples = lim.limited;
  stats.lead = lead;
  return { channels: outCh, stats };
}

// 16-bit PCM WAV with TPDF dither.
function encodeWav(channels, fs, seed = 7) {
  const n = channels[0].length;
  const nc = channels.length;
  const bytes = new Uint8Array(44 + n * nc * 2);
  const v = new DataView(bytes.buffer);
  const tag = (o, s) => { for (let i = 0; i < 4; i++) bytes[o + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + n * nc * 2, true); tag(8, 'WAVE');
  tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true);
  v.setUint32(24, fs, true); v.setUint32(28, fs * nc * 2, true); v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, n * nc * 2, true);
  const pcm = new Int16Array(bytes.buffer, 44, n * nc);
  const rnd = seededRandom(seed);
  let o = 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const s = Math.round(channels[c][i] * 32767 + (rnd() - rnd()));
      pcm[o++] = s > 32767 ? 32767 : s < -32768 ? -32768 : s;
    }
  }
  return bytes;
}

// ---- Checks (Arabic notes for the owner) -----------------------------------------------

const MUSIC_SOURCES = {
  'yt-audio-library': 'YouTube Audio Library',
  epidemic: 'Epidemic Sound',
  artlist: 'Artlist',
  own: 'موسيقى من صنعي',
  other: 'مصدر آخر',
};
const MUSIC_LICENSES = {
  'no-attribution': 'مجانية بدون ذكر المصدر',
  attribution: 'مجانية مع ذكر المصدر في الوصف',
  subscription: 'اشتراك يغطي الاستعمال التجاري',
  own: 'ملكي',
};

// A library track is usable for a production when its licence covers every platform and
// its technical checks pass. Returns [{area, status, note}].
function musicChecks(track, platforms) {
  const out = [];
  const want = [...new Set(platforms.map((p) => (p === 'shorts' ? 'youtube' : p)))];
  const missing = want.filter((p) => !(track.allowed || []).includes(p));
  out.push(track.confirmedAt ? { area: 'رخصة الموسيقى', status: missing.length ? 'fail' : 'pass', note: missing.length ? 'الرخصة لا تغطي: ' + missing.join('، ') + '. اختر موسيقى أخرى أو الموسيقى المولّدة.' : MUSIC_LICENSES[track.license] + ' · ' + MUSIC_SOURCES[track.source] }
    : { area: 'رخصة الموسيقى', status: 'fail', note: 'لم تؤكد حق استعمال هذه الموسيقى بعد.' });
  if (track.license === 'attribution') out.push({ area: 'ذكر المصدر', status: track.attribution ? 'pass' : 'fail', note: track.attribution ? 'سيُضاف إلى الوصف تلقائيًا.' : 'هذه الرخصة تطلب ذكر المصدر: اكتب نص الإسناد.' });
  const a = track.analysis || {};
  if (a.clippedRatio > 0.001) out.push({ area: 'تشبّع الموسيقى', status: 'warn', note: 'الملف فيه تشويه (clipping) في ' + (a.clippedRatio * 100).toFixed(2) + '% من العينات.' });
  if (a.duration && a.duration < 30) out.push({ area: 'مدة الموسيقى', status: 'warn', note: 'المقطع قصير (' + Math.round(a.duration) + ' ث): سيُكرر بتداخل ناعم.' });
  if (a.leadingSilence > 2) out.push({ area: 'بداية الموسيقى', status: 'warn', note: 'فيه صمت ' + a.leadingSilence.toFixed(1) + ' ث في البداية.' });
  return out;
}

function mixChecks(stats, { music = null, platforms = [] } = {}) {
  const out = [];
  if (!stats) return [{ area: 'الصوت النهائي', status: 'fail', note: 'لم يُجهَّز الصوت النهائي (خطوة الموسيقى والمؤثرات).' }];
  const lufsOk = Math.abs(stats.lufs - MIX_TARGET_LUFS) <= 1;
  out.push({ area: 'قوة الصوت (LUFS)', status: lufsOk ? 'pass' : Math.abs(stats.lufs - MIX_TARGET_LUFS) <= 2 ? 'warn' : 'fail', note: stats.lufs.toFixed(1) + ' LUFS (الهدف ' + MIX_TARGET_LUFS + ' لكل المنصات)' });
  out.push({ area: 'الذروة', status: stats.peakDb <= -1 ? 'pass' : 'fail', note: stats.peakDb.toFixed(1) + ' dBFS (الحد −1)' });
  if (stats.musicUnderSpeechLu != null) {
    const r = stats.musicUnderSpeechLu;
    out.push({ area: 'وضوح الصوت فوق الموسيقى', status: r >= 15 ? 'pass' : r >= 12 ? 'warn' : 'fail', note: 'الصوت أعلى من الموسيقى بـ ' + r.toFixed(1) + ' dB أثناء الكلام (الحد الأدنى 15).' });
  } else out.push({ area: 'الموسيقى', status: 'pass', note: 'بدون موسيقى: الصوت وحده.' });
  if (stats.speechRatio < 0.3) out.push({ area: 'الكلام', status: 'warn', note: 'نسبة الكلام منخفضة (' + Math.round(stats.speechRatio * 100) + '%): تأكد أن التعليق كامل.' });
  if (music) out.push(...musicChecks(music, platforms));
  return out;
}
