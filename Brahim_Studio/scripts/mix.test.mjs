// The audio master (public/js/0456-mix.js): BS.1770 loudness, the voice + music + effects
// mix at -14 LUFS, the WAV encoder and the music licence checks. Pure DSP, run in Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/js/0456-mix.js', import.meta.url), 'utf8');
const M = new Function(source + '\nreturn { integratedLoudness, analyzeTrack, ambientBed, sfxPlan, mixMaster, encodeWav, musicChecks, mixChecks, seededRandom, hashSeed };')();

const sine = (fs, seconds, hz, amp) => Float32Array.from({ length: Math.round(fs * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / fs));

// A speech-like test signal: voiced bursts (a 140 Hz buzz with harmonics and noise,
// syllable-shaped) separated by short and long pauses.
function fakeVoice(fs, seconds, seed = 3) {
  const rnd = M.seededRandom(seed);
  const out = new Float32Array(Math.round(fs * seconds));
  let t = 0.2;
  while (t < seconds - 0.5) {
    const len = 0.8 + rnd() * 1.6;
    for (let i = Math.round(t * fs); i < Math.min(out.length, Math.round((t + len) * fs)); i++) {
      const u = i / fs - t;
      const syllable = Math.abs(Math.sin((Math.PI * u) / 0.22));
      let s = 0;
      for (let h = 1; h <= 8; h++) s += Math.sin(2 * Math.PI * 140 * h * u) / h;
      out[i] = 0.25 * syllable * (s * 0.6 + (rnd() - 0.5) * 0.3);
    }
    t += len + (rnd() < 0.3 ? 1.1 : 0.25);
  }
  return out;
}

test('loudness follows BS.1770: a -6 dBFS 997 Hz sine reads -9.03 LUFS', () => {
  for (const fs of [48000, 44100, 32000]) {
    const l = M.integratedLoudness([sine(fs, 5, 997, 0.5)], fs);
    assert(Math.abs(l - -9.03) < 0.1, fs + ': ' + l);
  }
  assert.equal(M.integratedLoudness([new Float32Array(48000)], 48000), -Infinity);
});

test('music analysis reports length, silence and clipping', () => {
  const fs = 44100;
  const x = new Float32Array(fs * 6);
  x.set(sine(fs, 3, 220, 1), fs * 2); // 2 s silence, 3 s full-scale tone, 1 s silence
  const a = M.analyzeTrack([x], fs);
  assert(Math.abs(a.duration - 6) < 1e-9);
  assert(Math.abs(a.leadingSilence - 2) < 0.01);
  assert(Math.abs(a.trailingSilence - 1) < 0.01);
  assert(a.clippedRatio > 0);
});

test('effects plan: an impact on the hook, spaced whooshes, label pops and a riser before the end card', () => {
  const ev = M.sfxPlan({ sceneStarts: [0, 4, 5, 12, 13, 29.5], labels: [4.2, 5, 9], endCardAt: 25, duration: 30, format: 'short' });
  assert.deepEqual(ev[0], { t: 0, kind: 'hit' });
  const whooshes = ev.filter((e) => e.kind === 'whoosh').map((e) => e.t + 0.36);
  assert.deepEqual(whooshes.map((t) => Math.round(t * 10) / 10), [4, 12]); // 5 and 13 are too close; 29.5 too near the end
  assert.deepEqual(ev.filter((e) => e.kind === 'pop').length, 2);
  assert(ev.some((e) => e.kind === 'riser' && Math.abs(e.t - 23.64) < 1e-9));
  for (let i = 1; i < ev.length; i++) assert(ev[i].t >= ev[i - 1].t);
});

test('master mix: -14 LUFS, peaks under -1.5 dBFS, music well under the voice', () => {
  const fs = 32000;
  const voice = fakeVoice(fs, 30);
  const music = M.ambientBed(32, fs, { mood: 'curious', seed: M.hashSeed('p1') });
  const sfx = M.sfxPlan({ sceneStarts: [0, 8, 16, 24], labels: [8.2], endCardAt: 26, duration: 30, format: 'long' });
  const { channels, stats } = M.mixMaster({ voice, fs, music, musicLevel: 'normal', sfx, stereo: false, tail: 2, lead: 0.25 });
  assert.equal(channels.length, 1);
  assert.equal(channels[0].length, Math.round(0.25 * fs) + voice.length + 2 * fs);
  assert(Math.abs(stats.lufs - -14) <= 0.5, 'lufs ' + stats.lufs);
  assert(stats.peakDb <= -1.45, 'peak ' + stats.peakDb);
  assert(stats.musicUnderSpeechLu >= 15, 'music under speech ' + stats.musicUnderSpeechLu);
  assert.equal(stats.sfxCount, sfx.length);
  assert.equal(stats.lead, 0.25);
  const checks = M.mixChecks(stats, {});
  assert(checks.every((c) => c.status === 'pass'), JSON.stringify(checks));
  // Stereo Shorts master.
  const st = M.mixMaster({ voice: fakeVoice(44100, 12, 5), fs: 44100, music: M.ambientBed(12, 44100, { mood: 'tense', seed: 2, stereo: true }), stereo: true, tail: 0.4 });
  assert.equal(st.channels.length, 2);
  assert(Math.abs(st.stats.lufs - -14) <= 0.5 && st.stats.peakDb <= -1.45);
  assert.throws(() => M.mixMaster({ voice: new Float32Array(fs), fs }));
});

test('WAV encoder writes a valid 16-bit PCM header', () => {
  const fs = 32000;
  const bytes = M.encodeWav([sine(fs, 0.1, 440, 0.5), sine(fs, 0.1, 440, 0.5)], fs);
  const v = new DataView(bytes.buffer);
  const tag = (o) => String.fromCharCode(...bytes.slice(o, o + 4));
  assert.deepEqual([tag(0), tag(8), tag(12), tag(36)], ['RIFF', 'WAVE', 'fmt ', 'data']);
  assert.equal(v.getUint16(20, true), 1); // PCM
  assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getUint32(24, true), fs);
  assert.equal(v.getUint16(34, true), 16);
  assert.equal(v.getUint32(40, true), 3200 * 2 * 2);
  assert.equal(bytes.length, 44 + 3200 * 4);
});

test('music checks: the licence must be confirmed and cover every platform', () => {
  const track = { source: 'yt-audio-library', license: 'attribution', allowed: ['youtube'], attribution: '', confirmedAt: null, analysis: { duration: 20, clippedRatio: 0.01, leadingSilence: 3 } };
  const fails = (list) => list.filter((c) => c.status === 'fail').map((c) => c.area);
  assert.deepEqual(fails(M.musicChecks(track, ['youtube'])), ['رخصة الموسيقى', 'ذكر المصدر']);
  const confirmed = { ...track, confirmedAt: 1, attribution: 'Calm by X' };
  assert.deepEqual(fails(M.musicChecks(confirmed, ['shorts'])), []);
  assert.deepEqual(fails(M.musicChecks(confirmed, ['shorts', 'tiktok'])), ['رخصة الموسيقى']);
  assert.equal(M.musicChecks(confirmed, ['youtube']).filter((c) => c.status === 'warn').length, 3);
  assert.equal(M.mixChecks(null)[0].status, 'fail');
});
