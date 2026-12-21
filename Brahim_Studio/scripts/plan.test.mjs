// Pure edit, clip, publishing-kit, quality-check and learning-loop functions
// (public/js/0457-plan.js with its helpers from 0455 and 0456), loaded in Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (f) => readFile(new URL('../public/js/' + f, import.meta.url), 'utf8');
const source = (await read('0455-timeline.js')) + '\n' + (await read('0456-mix.js')) + '\n' + (await read('0457-plan.js'));
const P = new Function(source + '\nreturn { FRAMINGS, sentencesFromWords, buildEditPlan, shotIndexAt, framingAt, transitionAt, labelWindows, chapterMarks, endCardStart, snapClip, clipTranscript, categoryIdFor, nextLocalSlot, youtubeIdFrom, buildVidiqKit, kitProblems, qualityChecks, performanceRows, learnVideosText };')();

// Words every 0.5 s, a sentence end every 8 words.
const wordsFor = (seconds) => Array.from({ length: Math.floor(seconds / 0.5) }, (_, i) => ({ word: (i % 8 === 7 ? 'end.' : 'word'), start: i * 0.5, end: i * 0.5 + 0.45 }));

test('sentences are built from timed words', () => {
  const s = P.sentencesFromWords([{ word: 'Money', start: 0, end: 0.3 }, { word: 'talks.', start: 0.3, end: 0.8 }, { word: ' ', start: 0.8, end: 0.9 }, { word: 'Listen', start: 1, end: 1.4 }]);
  assert.deepEqual(s, [{ start: 0, end: 0.8, text: 'Money talks.' }, { start: 1, end: 1.4, text: 'Listen' }]);
});

test('edit plan: contiguous shots cut on word starts, varied framings, one transition per scene change', () => {
  const timeline = [{ start: 0, end: 4 }, { start: 4, end: 30 }, { start: 30, end: 44 }, { start: 44, end: 60 }];
  const words = wordsFor(60);
  for (const format of ['short', 'long']) {
    const minShot = format === 'short' ? 1.3 : 2.6;
    const { shots, transitions } = P.buildEditPlan({ timeline, words, format, animated: [false, false, false, true] });
    timeline.forEach((sc, s) => {
      const mine = shots.filter((x) => x.scene === s);
      assert.equal(mine[0].start, sc.start);
      assert.equal(mine.at(-1).end, sc.end);
      for (let j = 0; j < mine.length; j++) {
        if (j) {
          assert.equal(mine[j].start, mine[j - 1].end);
          assert.notEqual(mine[j].framing, mine[j - 1].framing);
          assert(words.some((w) => w.start === mine[j].start), 'cut on a word start');
        }
        assert(mine[j].end - mine[j].start >= minShot - 1e-9);
        assert(P.FRAMINGS[mine[j].framing]);
      }
    });
    // The long talking scene is cut into several shots; the animated clip is left alone.
    assert(shots.filter((x) => x.scene === 1).length >= (format === 'short' ? 6 : 4));
    assert.deepEqual(shots.filter((x) => x.scene === 3).map((x) => x.framing), ['wide']);
    assert.deepEqual(transitions.map((t) => t.at), [4, 30, 44]);
    assert(transitions.every((t) => t.dur >= 0 && t.dur <= 0.5));
    assert.equal(P.shotIndexAt(shots, 0), 0);
    assert.equal(shots[P.shotIndexAt(shots, 59.9)].scene, 3);
  }
});

test('camera moves ease between their framing endpoints; transitions start on the cut', () => {
  const shot = { start: 10, end: 14, framing: 'pull' };
  assert.equal(P.framingAt(shot, 10).zoom, P.FRAMINGS.pull.z[0]);
  assert.equal(P.framingAt(shot, 14).zoom, P.FRAMINGS.pull.z[1]);
  assert.equal(P.framingAt(shot, 99).zoom, P.FRAMINGS.pull.z[1]);
  const mid = P.framingAt(shot, 12).zoom;
  assert(mid < P.FRAMINGS.pull.z[0] && mid > P.FRAMINGS.pull.z[1]);
  const tr = [{ at: 4, scene: 1, kind: 'whip', dur: 0.28 }, { at: 9, scene: 2, kind: 'cut', dur: 0 }];
  assert.equal(P.transitionAt(tr, 3.99), null);
  assert.equal(P.transitionAt(tr, 4).p, 0);
  assert.equal(P.transitionAt(tr, 4.14).kind, 'whip');
  assert.equal(P.transitionAt(tr, 4.3), null);
  assert.equal(P.transitionAt(tr, 9), null);
});

test('labels, chapters and the end card are placed from the script and the words', () => {
  const timeline = [{ start: 0, end: 5 }, { start: 5, end: 20 }];
  const labels = P.labelWindows({ scenes: [{ onScreenText: 'x' }, { onScreenText: 'The 50/30/20 trap' }], timeline, hookText: 'Rich people do this', format: 'long' });
  assert.deepEqual(labels.map((l) => [l.kind, l.text, l.start]), [['hook', 'Rich people do this', 0], ['label', 'The 50/30/20 trap', 5.2]]);
  assert.deepEqual(P.chapterMarks([{ time: '0:00', label: 'Hook' }, { time: '1:30', label: 'Why' }, { time: '8:58', label: 'End' }, { time: 'x', label: 'Bad' }], 540).map((c) => [c.t, c.label]), [[90, 'Why']]);
  const words = [{ word: 'So', start: 500, end: 500.2 }, { word: 'Would', start: 520, end: 520.3 }, { word: 'you', start: 520.3, end: 520.5 }, { word: 'take', start: 520.5, end: 520.8 }, { word: 'the', start: 520.8, end: 521 }, { word: 'deal?', start: 521, end: 521.5 }];
  assert.equal(P.endCardStart({ words, question: 'Would you take the deal?', voiceEnd: 522 }), 520);
  assert.equal(P.endCardStart({ words, question: 'Comment below', voiceEnd: 522 }), 518);
});

test('clips snap to whole sentences and stay between 15 and 59 seconds', () => {
  const sentences = [[0, 5], [5, 12], [12, 20], [20, 30], [30, 45], [45, 70], [70, 140]].map(([start, end], i) => ({ start, end, text: 'S' + i }));
  assert.deepEqual(P.snapClip({ start: 4.9, end: 30.5, title: 't' }, sentences), { start: 4.92, end: 30.12, title: 't' });
  assert.equal(P.snapClip({ start: 4.9, end: 31 }, sentences).end, 45.12); // a sentence that starts before the end is finished
  assert.deepEqual(P.snapClip({ start: 3.8, end: 29 }, sentences), { start: 4.92, end: 30.12 }); // starts on the next sentence
  assert.equal(P.snapClip({ start: 0, end: 4 }, sentences), null); // too short
  const long = P.snapClip({ start: 12, end: 90 }, sentences);
  assert(long.end - long.start <= 59.3 && long.end - long.start >= 15);
  assert.equal(P.snapClip({ start: 75, end: 200 }, sentences), null); // one 70 s sentence cannot fit
  assert.equal(P.clipTranscript(sentences.slice(0, 2)), '0.0-5.0 | S0\n5.0-12.0 | S1');
});

test('publishing slots, YouTube ids and categories', () => {
  const at = (iso, opts) => P.nextLocalSlot(Date.parse(iso), opts);
  assert.equal(at('2026-12-19T12:00:00Z'), '2026-12-19T23:00:00.000Z'); // 6 pm New York, winter
  assert.equal(at('2026-07-01T12:00:00Z'), '2026-07-01T22:00:00.000Z'); // summer time
  assert.equal(at('2026-12-19T22:30:00Z'), '2026-12-20T23:00:00.000Z'); // too close: next day
  assert.equal(at('2026-12-19T12:00:00Z', { days: 2 }), '2026-12-21T23:00:00.000Z');
  assert.equal(at('2026-10-31T12:00:00Z', { days: 1 }), '2026-11-01T23:00:00.000Z'); // across the clock change
  assert.equal(at('2026-12-19T12:00:00Z', { hour: 9, timeZone: 'Europe/Paris' }), '2026-12-20T08:00:00.000Z');
  assert.equal(P.youtubeIdFrom('https://www.youtube.com/watch?v=abcdefghijk&t=3'), 'abcdefghijk');
  assert.equal(P.youtubeIdFrom('https://youtube.com/shorts/abc-efgh_jk?feature=share'), 'abc-efgh_jk');
  assert.equal(P.youtubeIdFrom('youtu.be/abcdefghijk'), 'abcdefghijk');
  assert.equal(P.youtubeIdFrom('abcdefghijk'), 'abcdefghijk');
  assert.equal(P.youtubeIdFrom('https://evil.example/abcdefghijk'), null);
  assert.equal(P.categoryIdFor('Education'), 27);
  assert.equal(P.categoryIdFor('Howto and Style'), 26);
  assert.equal(P.categoryIdFor('Unknown'), 27);
});

const longProd = () => ({
  id: 'p1', title: 'Why the rich never budget', brief: { format: 'long', platforms: ['youtube'], seconds: 540 },
  render: { duration: 541.2, mime: 'video/mp4', codec: 'video/mp4;codecs="avc1.640028,mp4a.40.2"', width: 1920, height: 1080, size: 200 * 1048576, audio: 'master', frames: 16200, dropped: 40, lumas: [{ t: 0, luma: 90 }] },
  approval: { at: '2026-12-19T10:00:00Z' },
  script: { hook: { spoken: 'Rich people never budget.', onScreenText: 'NO BUDGET?' }, scenes: [{ onScreenText: 'The trap' }], engagement: { question: 'Would you take the deal?', pinnedComment: 'Which one are you?' } },
  package: { platforms: { youtube: { title: 'Why the rich never budget', description: 'The real reason.', tags: ['money', 'psychology'], category: 'Education', chapters: [{ time: '0:00', label: 'Hook' }, { time: '1:30', label: 'Why' }, { time: '5:00', label: 'Fix' }], pinnedComment: 'Be honest: which one are you?' } } },
  clips: [
    { assetId: 'c1', title: 'Budgets fail', caption: 'Budgets fail for one reason', hashtags: ['#money', '#psychology', '#shorts', '#extra'] },
    { assetId: 'c2', title: 'Second', caption: 'Second clip', hashtags: [] },
    { assetId: null, title: 'Not rendered', caption: 'x', hashtags: [] },
  ],
  mix: { stats: { lufs: -14.02, peakDb: -1.6, musicUnderSpeechLu: 18.5, speechRatio: 0.8 } },
});
const choices = { youtube: { privacyStatus: 'private', containsSyntheticMedia: true }, tiktok: { privacyLevel: 'PUBLIC_TO_EVERYONE', allowComment: true, musicUsageConfirmed: true, isAiGenerated: true }, instagram: { isAiGenerated: true } };

test('vidIQ kit: one post per file, the owner\'s choices only, no account ids', () => {
  const prod = longProd();
  const plan = { platforms: ['youtube'], publishAt: '2026-12-20T23:00:00.000Z', clips: [0, 1, 2], clipPlatforms: ['shorts', 'tiktok', 'instagram'], clipTimes: ['2026-12-21T23:00:00.000Z', null, null], choices };
  const kit = P.buildVidiqKit(prod, plan, { files: { video: 'final.mp4', thumbnail: 'thumb.png', clips: ['s1.mp4', 's2.mp4'] }, createdAt: 'now', attribution: 'Music: Calm by X (CC BY)' });
  assert.equal(kit.kind, 'vidiq-publish-kit');
  assert.equal(kit.production.seconds, 541);
  assert.deepEqual(kit.posts.map((p) => p.key), ['main', 'short-1', 'short-2']); // the clip without a file is left out
  const main = kit.posts[0];
  assert.equal(main.video, 'final.mp4');
  assert.equal(main.thumbnail, 'thumb.png');
  assert.equal(main.publishAt, plan.publishAt);
  assert.equal(main.pinnedComment, 'Be honest: which one are you?');
  const yt = main.destinations[0];
  assert.deepEqual([yt.platform, yt.title, yt.categoryId, yt.privacyStatus, yt.containsSyntheticMedia], ['YOUTUBE', 'Why the rich never budget', 27, 'private', true]);
  assert.match(yt.text, /0:00 Hook\n1:30 Why\n5:00 Fix/);
  assert(yt.text.endsWith('Music: Calm by X (CC BY)'));
  const short1 = kit.posts[1];
  assert.deepEqual(short1.destinations.map((d) => d.platform), ['YOUTUBE', 'TIKTOK', 'INSTAGRAM']);
  assert.equal(short1.video, 's1.mp4');
  assert.equal(short1.publishAt, '2026-12-21T23:00:00.000Z');
  assert.equal(short1.pinnedComment, 'Which one are you?');
  assert.match(short1.destinations[0].text, /#money #psychology #shorts$/m); // 3 hashtags on Shorts
  assert.deepEqual(short1.destinations[1], { platform: 'TIKTOK', text: short1.destinations[1].text, privacyLevel: 'PUBLIC_TO_EVERYONE', allowComment: true, musicUsageConfirmed: true, isAiGenerated: true });
  assert.equal(kit.posts[2].publishAt, null);
  const raw = JSON.stringify(kit);
  assert(!/account/i.test(raw.replace(/vidiq_social_account_list|Never guess account ids|account of each platform/g, '')));
  assert(kit.afterPublish.some((s) => s.includes('related video')));
});

test('vidIQ kit: owner choices left empty stay out of the kit and block it', () => {
  const prod = { ...longProd(), brief: { format: 'short', platforms: ['shorts', 'tiktok', 'instagram'], seconds: 45 }, clips: [] };
  prod.package = { platforms: { youtube: { title: 'T', description: 'D', tags: ['a'], category: 'Education' }, shorts: { title: 'Short title', description: 'Short desc', hashtags: ['#a'] }, tiktok: { caption: 'Tik', hashtags: ['#b'] }, instagram: { caption: 'Insta', hashtags: ['#c'] } } };
  const plan = { platforms: ['shorts', 'tiktok', 'instagram'], publishAt: null, clips: [], clipPlatforms: [], choices: { youtube: {}, tiktok: { isAiGenerated: true }, instagram: {} } };
  const kit = P.buildVidiqKit(prod, plan);
  const dests = JSON.parse(JSON.stringify(kit.posts[0].destinations));
  assert.deepEqual(dests.map((d) => d.platform), ['YOUTUBE', 'TIKTOK', 'INSTAGRAM']);
  assert.equal(kit.posts[0].thumbnail, null);
  assert(!('privacyStatus' in dests[0]) && !('containsSyntheticMedia' in dests[0]));
  assert(!('privacyLevel' in dests[1]) && !('allowComment' in dests[1]) && !('musicUsageConfirmed' in dests[1]));
  assert(!('isAiGenerated' in dests[2]));
  const now = Date.parse('2026-12-19T12:00:00Z');
  assert.equal(P.kitProblems(prod, plan, { approved: true, now }).length, 5);
  assert.match(P.kitProblems(prod, plan, { approved: false, now })[0], /وافق/);
  const ready = { ...plan, choices };
  assert.deepEqual(P.kitProblems(prod, ready, { approved: true, now }), []);
  const unlisted = { ...ready, publishAt: '2026-12-20T23:00:00Z', choices: { ...choices, youtube: { privacyStatus: 'unlisted', containsSyntheticMedia: false } } };
  assert.equal(P.kitProblems(prod, unlisted, { approved: true, now }).length, 1);
  assert.equal(P.kitProblems(prod, { ...ready, publishAt: '2026-12-19T12:05:00Z' }, { approved: true, now }).length, 1);
  assert.equal(P.kitProblems({ ...prod, render: null }, ready, { approved: true, now }).length, 1);
  const vp9 = { ...prod, render: { ...prod.render, codec: 'video/mp4;codecs=vp9,opus' } };
  assert.match(P.kitProblems(vp9, ready, { approved: true, now }).join(), /Instagram/);
  assert.deepEqual(P.kitProblems(vp9, { ...ready, platforms: ['shorts', 'tiktok'] }, { approved: true, now }), []);
});

test('quality checks catch a raw-voice render, wrong codec for TikTok, dropped frames and black frames', () => {
  const prod = longProd();
  const status = (checks, area) => checks.find((c) => c.area === area)?.status;
  const good = P.qualityChecks(prod, { measuredDuration: 541.0, expectedDuration: 541.2 });
  for (const area of ['ملف الفيديو', 'صوت الفيديو', 'الدقة', 'الترميز', 'حجم الملف', 'مدة الملف', 'سلاسة الصورة', 'إطارات سوداء', 'قوة الصوت (LUFS)', 'الذروة', 'وضوح الصوت فوق الموسيقى']) assert.equal(status(good, area), 'pass', area);
  assert.equal(status(good, 'الصورة المصغرة'), 'warn');
  // A long video bound for YouTube only, recorded as VP9: fine there, but not for Shorts headed to Instagram.
  const vp9 = { ...longProd(), render: { ...longProd().render, codec: 'video/mp4;codecs=vp9,opus' } };
  assert.equal(status(P.qualityChecks(vp9, {}), 'الترميز'), 'warn');
  assert.equal(status(P.qualityChecks(vp9, { clipPlatforms: ['shorts', 'instagram'] }), 'الترميز'), 'fail');
  const bad = P.qualityChecks({
    ...longProd(), brief: { format: 'short', platforms: ['shorts', 'tiktok'], seconds: 45 }, clips: [],
    render: { duration: 45, mime: 'video/webm', codec: 'video/webm;codecs=vp9,opus', width: 1080, height: 1920, size: 400 * 1048576, audio: 'voice', frames: 1200, dropped: 150, lumas: [{ t: 0, luma: 2 }, { t: 20, luma: 80 }] },
    mix: { stats: { lufs: -19, peakDb: -0.2, musicUnderSpeechLu: 9, speechRatio: 0.9 } },
  }, { fileFound: false, measuredDuration: 40, expectedDuration: 45 });
  assert.equal(status(bad, 'ملف الفيديو'), 'fail');
  assert.equal(status(bad, 'صوت الفيديو'), 'fail');
  assert.equal(status(bad, 'الترميز'), 'warn'); // TikTok and YouTube take VP9
  assert.equal(status(P.qualityChecks({ ...longProd(), brief: { format: 'short', platforms: ['instagram'], seconds: 45 }, render: { ...longProd().render, mime: 'video/webm', codec: 'video/webm;codecs=vp9' } }), 'الترميز'), 'fail');
  assert.equal(status(bad, 'حجم الملف'), 'warn');
  assert.equal(status(bad, 'مدة الملف'), 'warn');
  assert.equal(status(bad, 'سلاسة الصورة'), 'fail');
  assert.equal(status(bad, 'إطارات سوداء'), 'warn');
  assert.equal(status(bad, 'قوة الصوت (LUFS)'), 'fail');
  assert.equal(status(bad, 'الذروة'), 'fail');
  assert.equal(status(bad, 'وضوح الصوت فوق الموسيقى'), 'fail');
  assert.deepEqual(P.qualityChecks({ brief: {}, render: null }), [{ area: 'الفيديو', status: 'fail', note: 'لا يوجد فيديو نهائي.' }]);
});

test('quality checks fail a final video saved without sound', () => {
  const status = (prod) => P.qualityChecks(prod, {}).find((c) => c.area === 'الصوت داخل الملف')?.status;
  const withLevel = (audioLevel) => ({ ...longProd(), render: { ...longProd().render, audioLevel } });
  assert.equal(status(withLevel(-18.4)), 'pass');
  assert.equal(status(withLevel(-120)), 'fail');
  assert.equal(status(withLevel(-75)), 'fail');
  assert.equal(status(withLevel(null)), 'warn'); // the browser could not read the file's audio
  assert.equal(status(longProd()), 'warn');
});

test('learning loop: my videos are matched to productions by id or title', () => {
  const now = Date.parse('2026-12-19T00:00:00Z');
  const prods = [
    { id: 'p1', title: 'Why the rich never budget', brief: { format: 'long' }, published: { youtube: { videoId: 'aaaaaaaaaaa', at: '2026-12-01T00:00:00Z' } }, script: { hook: { spoken: 'Budgets are a trap.' }, engagement: { question: 'Would you?' } }, clips: [] },
    { id: 'p2', title: 'The $5 coffee lie', brief: { format: 'short' }, package: { platforms: { shorts: { title: 'The 5 coffee LIE!' } } }, clips: [] },
    { id: 'p3', title: 'Only in the app', brief: { format: 'short' }, render: { duration: 44.6 }, published: { youtube: { videoId: 'ccccccccccc', at: '2026-12-10T00:00:00Z' } }, stats: [{ views: 100 }, { views: 900, likes: 30, comments: 4 }], clips: [] },
  ];
  const mine = [
    { id: 'aaaaaaaaaaa', title: 'Renamed on YouTube', short: false, seconds: 541, publishedAt: '2026-12-01T00:00:00Z', views: 18000, likes: 900, comments: 120 },
    { id: 'bbbbbbbbbbb', title: 'The 5 Coffee lie', short: true, seconds: 44, publishedAt: '2026-12-15T00:00:00Z', views: 4000, likes: 200, comments: 10 },
  ];
  const rows = P.performanceRows(prods, mine, now);
  assert.deepEqual(rows.map((r) => [r.id, r.productionId]), [['bbbbbbbbbbb', 'p2'], ['ccccccccccc', 'p3'], ['aaaaaaaaaaa', 'p1']]);
  assert.equal(rows.find((r) => r.id === 'ccccccccccc').views, 900);
  assert.equal(rows.find((r) => r.id === 'aaaaaaaaaaa').perDay, 1000);
  const text = P.learnVideosText(rows, now);
  assert.equal(text.split('\n').length, 3);
  assert.match(text, /long 9:01 \| 18d old \| 18K views \| 1K\/day/);
  assert.match(text, /hook: "Budgets are a trap\." \| end question: "Would you\?"/);
});
