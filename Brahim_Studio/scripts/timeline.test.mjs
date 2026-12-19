// Pure client functions of the Content Factory and the channel radar
// (public/js/0455-timeline.js), loaded in Node without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/js/0455-timeline.js', import.meta.url), 'utf8');
const T = new Function(source + '\nreturn { clock, srtTime, toSrt, estimateWords, cuesFromWords, sceneTimeline, clipSeconds, sceneCountFor, productionChecks, median, scoreVideos, outliers, compact, radarSignals };')();

test('clock and SRT formatting', () => {
  assert.equal(T.clock(0), '0:00');
  assert.equal(T.clock(723), '12:03');
  assert.equal(T.clock(3725), '1:02:05');
  assert.equal(T.srtTime(3725.5), '01:02:05,500');
  assert.equal(T.toSrt([{ start: 0, end: 1.25, text: 'Hello' }, { start: 1.25, end: 2, text: 'there' }]), '1\n00:00:00,000 --> 00:00:01,250\nHello\n\n2\n00:00:01,250 --> 00:00:02,000\nthere\n');
});

test('estimated word timings cover the audio in order', () => {
  const words = T.estimateWords('Romans gargled urine. On purpose!', 10);
  assert.equal(words.length, 5);
  for (let i = 1; i < words.length; i++) assert(words[i].start >= words[i - 1].end);
  assert(words.at(-1).end <= 10);
  assert(words.at(-1).end > 9);
  assert.deepEqual(T.estimateWords('', 10), []);
  assert.deepEqual(T.estimateWords('word', 0), []);
});

test('captions break on length, time and sentence ends, without gaps', () => {
  const words = [
    { word: 'Romans', start: 0, end: 0.4 }, { word: 'gargled', start: 0.4, end: 0.9 }, { word: 'urine.', start: 0.9, end: 1.4 },
    { word: 'On', start: 1.6, end: 1.8 }, { word: 'purpose,', start: 1.8, end: 2.3 }, { word: 'and', start: 2.3, end: 2.5 },
    { word: 'it', start: 2.5, end: 2.6 }, { word: 'actually', start: 2.6, end: 3.0 }, { word: 'worked', start: 3.0, end: 3.4 }, { word: 'wonderfully', start: 3.4, end: 4.0 },
  ];
  const cues = T.cuesFromWords(words);
  assert.equal(cues[0].text, 'Romans gargled urine.');
  assert(cues.every((c) => c.text.length <= 28));
  assert.equal(cues[0].end, 1.6); // held until the next cue starts
  for (let i = 1; i < cues.length; i++) assert(cues[i].start >= cues[i - 1].end - 1e-9);
  assert.equal(cues.map((c) => c.text).join(' '), words.map((w) => w.word).join(' '));
});

test('scene timeline follows each scene\'s share of the words', () => {
  const scenes = [{ narration: 'one two three four' }, { narration: 'five six' }, { narration: 'seven eight' }];
  const words = T.estimateWords('one two three four five six seven eight', 8);
  const tl = T.sceneTimeline(scenes, words, 8);
  assert.equal(tl.length, 3);
  assert.equal(tl[0].start, 0);
  assert.equal(tl[1].start, words[4].start);
  assert.equal(tl[2].start, words[6].start);
  assert.equal(tl[2].end, 8);
  assert.equal(tl[0].end, tl[1].start);
  const noWords = T.sceneTimeline(scenes, [], 8);
  assert.equal(noWords[1].start, 4);
});

test('clip lengths and scene counts stay within provider and format limits', () => {
  assert.deepEqual([3, 5, 6, 9, 10, 40].map(T.clipSeconds), ['4', '4', '8', '8', '12', '12']);
  assert.equal(T.sceneCountFor('short', 15), 4);
  assert.equal(T.sceneCountFor('short', 45), 8);
  assert.equal(T.sceneCountFor('short', 180), 10);
  assert.equal(T.sceneCountFor('long', 120), 6);
  assert.equal(T.sceneCountFor('long', 540), 18);
  assert.equal(T.sceneCountFor('long', 900), 20);
});

test('production checks flag real platform limits', () => {
  const prod = {
    brief: { format: 'short', seconds: 45 },
    script: { primaryKeyword: 'roman', hook: { spoken: 'Romans gargled urine on purpose.', onScreenText: 'ON PURPOSE?' }, scenes: [{ onScreenText: 'a b c d e f g h i j' }] },
    voice: { duration: 200 },
    package: { platforms: {
      youtube: { title: 'x'.repeat(120), description: 'd', tags: ['a'], chapters: [] },
      x: { post: 'y'.repeat(300) },
      instagram: { hashtags: ['1', '2', '3', '4', '5', '6'] },
    } },
    thumbnail: { data: { concepts: [{ text: 'TOO MANY WORDS ON THIS' }] }, chosen: 0, text: 'TOO MANY WORDS ON THIS' },
  };
  const checks = T.productionChecks(prod);
  const by = (area) => checks.find((c) => c.area === area);
  assert.equal(by('الخطاف (أول ثوانٍ)').status, 'pass');
  assert.equal(by('طول نص الشاشة').status, 'warn');
  assert.equal(by('حد الفيديو القصير').status, 'fail');
  assert.equal(by('عنوان يوتيوب').status, 'fail');
  assert.equal(by('منشور X').status, 'fail');
  assert.equal(by('هاشتاغات إنستغرام').status, 'fail');
  assert.equal(by('نص الصورة المصغرة').status, 'warn');
  assert.equal(by('إفصاح الذكاء الاصطناعي').status, 'pass');
});

const NOW = Date.parse('2026-12-18T00:00:00Z');
const vid = (id, views, short, daysAgo, extra = {}) => ({ id, title: 'T' + id, channelTitle: 'C', views, short, seconds: short ? 40 : 600, publishedAt: new Date(NOW - daysAgo * 86400000).toISOString(), ...extra });

test('outliers compare shorts with shorts and long videos with long videos', () => {
  const videos = [vid('a', 1000, true, 10), vid('b', 1200, true, 10), vid('c', 900, true, 10), vid('d', 9000, true, 10), vid('e', 100000, false, 10), vid('f', 90000, false, 10)];
  const scored = T.scoreVideos(videos, NOW);
  assert.equal(scored.find((v) => v.id === 'd').ratio, 8.2); // 9000 / median(900,1000,1200,9000)=1100
  assert.equal(scored.find((v) => v.id === 'e').ratio, null); // only 2 long videos: no ratio
  assert.equal(scored.find((v) => v.id === 'a').perDay, 100);
  assert.deepEqual(T.outliers(scored).map((v) => v.id), ['d']);
  assert.equal(T.median([]), 0);
  assert.equal(T.compact(1530000), '1.5M');
  assert.equal(T.compact(null), '—');
});

test('radar signals give every video a reference and summarise my channel', () => {
  const comp = { channel: { title: 'Rival', subscribers: 50000 }, videos: [vid('a', 1000, true, 5), vid('b', 1100, true, 5), vid('c', 1200, true, 5), vid('d', 20000, true, 5)] };
  const search = { q: 'roman history', days: 30, videos: [vid('s1', 500000, false, 20, { channelTitle: 'Big', channelSubscribers: 1e6 })] };
  const mine = { channel: { title: 'Origins Drawn', subscribers: 300, videos: 2 }, videos: [vid('m1', 50, true, 3)] };
  const out = T.radarSignals({ mine, competitors: [comp, { query: 'x', videos: null }], searches: [search] }, NOW);
  assert.equal(Object.keys(out.refs).length, 5);
  assert.equal(out.refs.V1.id, 'd'); // the outlier is listed first
  assert.match(out.text, /COMPETITOR: Rival/);
  assert.match(out.text, /NICHE SEARCH "roman history"/);
  assert.match(out.text, /V1 \| Rival \| short \| 20K views \| 17\.4x channel median/);
  assert.match(out.myChannel, /Origins Drawn/);
  assert.match(out.myChannel, /Sample too small/);
  const capped = T.radarSignals({ competitors: [comp], searches: [] }, NOW, 2);
  assert.equal(Object.keys(capped.refs).length, 2);
  assert.equal(T.radarSignals({ competitors: [], searches: [] }, NOW).text, '');
});
