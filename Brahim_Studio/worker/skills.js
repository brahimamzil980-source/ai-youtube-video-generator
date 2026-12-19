// Content Factory skills: the craft of the social-media skills (hook-writer,
// short-form-video-script, youtube-shorts, youtube-long-form, tiktok-script,
// thumbnail-design, youtube-publishing-and-metadata, caption-writer,
// hashtag-strategy, cross-platform-repurposing, preflight) turned into fixed
// server-side instructions. Each skill returns one validated JSON object.
//
// Helpers (json, fail, callTextModel, extractJson, brand data) are passed in by
// worker/index.js so this file stays a plain module that the build can inline.

const FACTORY_PLATFORMS = {
  youtube: 'YouTube long-form video',
  shorts: 'YouTube Shorts',
  tiktok: 'TikTok',
  instagram: 'Instagram Reels',
  facebook: 'Facebook (Reels and feed post)',
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
};

const FACTORY_GOALS = {
  reach: 'reach and discovery (views from new viewers)',
  subscribers: 'subscribers and followers',
  engagement: 'comments and shares',
  saves: 'saves and rewatches',
  traffic: 'clicks to a link',
  sales: 'sales or sign-ups',
};

const FACTORY_LANGUAGES = { en: 'English', ar: 'Arabic', fr: 'French' };

const BRAND_VOICE = {
  'Origins Drawn': 'curious, sharp and slightly witty money-psychology storyteller; makes the viewer recognise their own spending habits; never preachy.',
  'Little Hearts': 'warm, gentle and family-friendly; emotional but never manipulative; simple words parents and children both understand.',
  'مشروع شخصي': 'clear, confident and engaging; conversational and specific.',
};

const HOOK_MECHANISMS = ['curiosity', 'contrarian', 'stakes', 'specificity', 'identity', 'story', 'mistake', 'transformation', 'question', 'timeliness', 'authority'];
const TEXT_POSITIONS = ['top', 'bottom', 'left', 'right'];

const HOUSE_RULES = `You are a senior content strategist and scriptwriter inside Brahim Studio, a private creator tool. You apply proven social-video craft (hook writing, retention scripting, YouTube packaging, social SEO, cross-platform repurposing) so that videos earn views honestly.
Universal rules:
- Truthful: every hook, title and thumbnail must be paid off by the content. No bait-and-switch. Never invent statistics, studies, quotes, prices or numbers presented as facts. Never promise views, virality or rankings, and never quote metrics.
- Characters are fictional. Never feature real people, celebrities, brand logos or trademarks.
- Money, health and legal topics: no promises of results; frame as stories and general education, not professional advice.
- Content fields (narration, on-screen text, titles, captions) use the requested narration language. Image and motion prompts are always in English. Explanations meant for the creator (fields named whyItWorks, reason, why, abTestPlan, madeForKidsNote, postingNotes, note, fixes, area) are written in simple Arabic.
- Return ONLY one JSON object with exactly the requested shape: no markdown fences, no comments, no extra text.`;

function formatRules(brief) {
  return brief.format === 'short'
    ? 'Format: vertical 9:16 short video (YouTube Shorts / TikTok / Reels). It is judged on not being swiped away: frame one must stop the scroll, most viewers watch on mute, pacing is relentless, and the ending loops back to the start.'
    : 'Format: horizontal 16:9 YouTube long-form animated story video. It is judged on the click (title + thumbnail) and then on retention: the first 30 seconds pay off the promise, a re-hook every 60-90 seconds, clear chapters, no padding (length must come from substance), and the ending points to the next video.';
}

function briefText(brief, brandStyle) {
  return [
    'BRIEF',
    'Idea: ' + brief.idea,
    'Brand: ' + brief.brand + '. Voice: ' + BRAND_VOICE[brief.brand],
    'Visual style for every image: ' + brandStyle,
    brief.character ? 'Main character "' + brief.character.name + '" — fixed appearance to repeat in every image prompt: ' + brief.character.description : 'No fixed character: invent consistent fictional characters if needed.',
    formatRules(brief),
    'Target duration: about ' + brief.seconds + ' seconds.',
    'Narration language: ' + FACTORY_LANGUAGES[brief.language] + '.',
    'Platforms: ' + brief.platforms.map((p) => FACTORY_PLATFORMS[p]).join(', ') + '.',
    'Main goal: ' + FACTORY_GOALS[brief.goal] + '.',
    brief.audience ? 'Audience: ' + brief.audience : 'Audience: infer the most likely viewer from the idea and brand.',
    learningsText(brief),
  ].filter(Boolean).join('\n');
}

// What the channel's own published videos taught (written by the "learn" skill or pasted
// by the owner). Applied as guidance, never as facts to state in the video.
function learningsText(brief) {
  return brief.learnings ? 'CHANNEL LEARNINGS from the performance of this channel\'s own published videos (apply them; never quote them as facts in the video):\n' + brief.learnings : '';
}

// ---- Small sanitizers -------------------------------------------------------

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : '');
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function hashtags(v, max) {
  const seen = new Set();
  const out = [];
  for (const raw of list(v, 30)) {
    if (typeof raw !== 'string') continue;
    const tag = raw.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
    if (!tag || tag.length > 40 || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push('#' + tag);
    if (out.length >= max) break;
  }
  return out;
}

const parseTime = (t) => {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

// YouTube only shows chapters when the first starts at 0:00, there are at least
// three, and each lasts at least 10 seconds. Anything else is dropped.
function chapters(v, duration) {
  const out = list(v, 30).map((c) => ({ at: parseTime(c?.time), label: str(c?.label, 100) })).filter((c) => c.at != null && c.label);
  if (out.length < 3 || out[0].at !== 0) return [];
  for (let i = 1; i < out.length; i++) if (out[i].at - out[i - 1].at < 10) return [];
  if (duration && duration - out[out.length - 1].at < 10) return [];
  const fmt = (s) => (s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0');
  return out.map((c) => ({ time: fmt(c.at), label: c.label }));
}

// The end-of-video question. When the model forgot to put it in the last scene's
// narration, it is appended there, so the voice always asks it.
function engagementOf(e, scenes) {
  const question = str(e?.question, 200);
  if (!question) return null;
  const last = scenes[scenes.length - 1];
  const norm = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (last && !norm(last.narration).includes(norm(question))) last.narration = (last.narration + ' ' + question).slice(0, 3000);
  return { question, onScreen: str(e?.onScreen, 90) || question.slice(0, 90), pinnedComment: str(e?.pinnedComment, 500) };
}

// ---- Skills -----------------------------------------------------------------

const SKILLS = {
  angles: {
    maxTokens: 12000,
    instructions: () => `SKILL: angle and hook lab (idea generation, audience tension, hook-writer).
Return {"angles":[{"name","promise","tension","whyItWorks"}],"hooks":[{"angle","mechanism","spoken","onScreenText","visual","score","reason"}],"recommended":{"hook","reason"}}
Rules:
1. Exactly 3 distinct angles on the idea. Each is a unique take (information gain, not a recycled format), with a one-sentence "promise" the video will keep and the viewer "tension" it touches.
2. Exactly 8 hooks spread across the angles ("angle" = 0-based angle index) and using different mechanisms from: ${HOOK_MECHANISMS.join(', ')}.
3. Each hook is layered on three channels for the first 1-3 seconds: "spoken" (the first words, at most 15 words, states the stake or payoff immediately, no greeting or intro), "onScreenText" (at most 7 words, works on mute), "visual" (English description of a striking first frame, mid-action).
4. Mine hooks from the truth of the idea: its most surprising, highest-stakes, most specific, sharpest point-of-view or most relatable element. No dead templates such as "the secret nobody tells you".
5. "score" 1-10 with this rubric: opens a real gap; specific; true to the content; fits the first 1-3 seconds; sounds like the brand; a stranger needs the next beat. Be strict: most hooks score below 8.
6. "recommended.hook" = the 0-based index of the strongest hook for the goal and platforms, with a one-line reason.`,
    context: () => '',
    validate(o) {
      const angles = list(o?.angles, 3).map((a) => ({ name: str(a?.name, 120), promise: str(a?.promise, 400), tension: str(a?.tension, 300), whyItWorks: str(a?.whyItWorks, 400) })).filter((a) => a.name && a.promise);
      if (!angles.length) return null;
      const raw = list(o?.hooks, 12);
      const hooks = [];
      const indexMap = new Map();
      raw.forEach((h, i) => {
        const hook = {
          angle: int(h?.angle, 0, angles.length - 1, 0),
          mechanism: HOOK_MECHANISMS.includes(h?.mechanism) ? h.mechanism : 'curiosity',
          spoken: str(h?.spoken, 300),
          onScreenText: str(h?.onScreenText, 80),
          visual: str(h?.visual, 500),
          score: int(h?.score, 1, 10, 5),
          reason: str(h?.reason, 300),
        };
        if (!hook.spoken) return;
        indexMap.set(i, hooks.length);
        hooks.push(hook);
      });
      if (hooks.length < 2) return null;
      let best = indexMap.get(int(o?.recommended?.hook, 0, raw.length - 1, -1));
      if (best == null) best = hooks.reduce((b, h, i) => (h.score > hooks[b].score ? i : b), 0);
      return { angles, hooks, recommended: { hook: best, reason: str(o?.recommended?.reason, 300) } };
    },
  },

  script: {
    maxTokens: (brief) => (brief.format === 'long' ? 28000 : 16000),
    instructions: (brief) => `SKILL: view-earning script (short-form WATCH framework, Shorts retention ladder, long-form CHAIN, script for the ear, storyboard, engagement prompt).
Return {"title","primaryKeyword","hook":{"spoken","onScreenText","visual"},"scenes":[{"seconds","visual","onScreenText","narration","imagePrompt","motionPrompt"}],"loop","cta","engagement":{"question","onScreen","pinnedComment"},"voiceDirection"}
Craft rules:
1. Scene 1 IS the hook: its narration opens with the chosen hook line inside the first 1-3 seconds, its image is the most striking frame (mid-action, visible stakes) and its onScreenText states the hook in at most 7 words. No greeting, no intro, no "in this video", no channel name.
2. A bridge sentence right after the hook carries the curiosity into the body. Open one loop early and close it at the payoff.
3. One idea only. Each scene escalates: higher stakes, a new reveal or a turn. Cut every line that does not grab, teach or advance.
4. Each scene is a distinct shot (new framing, place or action). ${brief.format === 'short' ? 'Short format: scenes of 3-8 seconds.' : 'Long format: scenes of 15-45 seconds (the editor cuts each into several camera moves), grouped into 4-7 clear chapters, and a re-hook (a new question or stake) at least every 60-90 seconds. Write the full length with real substance: examples, a twist, a counter-example, a practical takeaway. Never pad or repeat.'}
5. Mute-first: each scene's "onScreenText" (at most 8 words, narration language) carries the story without sound and complements the narration instead of repeating it word for word.
6. Narration is written for the ear: short sentences, contractions, conversational rhythm, concrete details, numbers written as they are spoken. About 2.5 words per second (Arabic about 2.2). No stage directions inside narration.
7. The payoff delivers exactly what the hook promised.
8. The last scene lands the payoff and ONE CTA of about 2 seconds tied to value (save it, follow for part 2, watch the next story); never "like and subscribe". ${brief.format === 'short' ? 'The final line loops back to the first frame so a rewatch feels intentional; describe the device in "loop".' : 'End by pointing to a next video to extend the session; describe it in "loop".'}
8b. ENGAGEMENT (always): "engagement.question" is ONE specific question about THIS story that a viewer can answer in a word, a number or a quick choice, and that invites a personal answer or a friendly debate (for example "Would you have paid the $6 fee, yes or no?" or "What's the smallest purchase you still regret?"), or a share prompt naming who to send it to ("Send this to the friend who always says it's only five dollars"). At most 16 words, narration language. No "like and subscribe", no "let me know your thoughts". It is spoken in the last scene: ${brief.format === 'short' ? 'as the second-to-last sentence, right before the final loop line' : 'right after the payoff, before the next-video pointer'}; the last scene's narration MUST contain it word for word. "engagement.onScreen": the question for the end card, at most 9 words. "engagement.pinnedComment": a first comment to pin that repeats the question with two example answers to make replying easy.
9. "seconds": integer seconds per scene; the total must be within 10% of the target duration.
10. "imagePrompt" (English): one self-contained still frame — setting, characters with their fixed appearance (repeat the character description in every scene), action, expressions, meaningful objects, composition and camera framing for ${brief.format === 'short' ? 'a vertical 9:16' : 'a horizontal 16:9'} frame, in the brand's visual style. Never visually empty. No text, letters, logos, real people or trademarks in the image.
11. "motionPrompt" (English): one or two sentences of subtle motion and camera movement to animate that frame.
12. "visual": a short English shot note (framing and the visual change). "title": a working title. "primaryKeyword": the phrase the audience would search.
13. "voiceDirection": English delivery notes for text-to-speech (energy, pace changes, pauses before reveals, emotion), at most 300 characters.`,
    context: (ctx) => [
      ctx.angle ? 'Chosen angle: ' + ctx.angle : '',
      ctx.hook ? 'Chosen hook — spoken: "' + ctx.hook.spoken + '"' + (ctx.hook.onScreenText ? ' | on-screen: "' + ctx.hook.onScreenText + '"' : '') + (ctx.hook.visual ? ' | first frame: ' + ctx.hook.visual : '') : 'No hook chosen yet: write the strongest truthful hook yourself.',
      'Number of scenes: exactly ' + ctx.scenes + '.',
    ].filter(Boolean).join('\n'),
    validate(o, brief, ctx) {
      const scenes = list(o?.scenes, ctx.scenes + 2).map((sc) => ({
        seconds: int(sc?.seconds, 2, 120, 0),
        visual: str(sc?.visual, 400),
        onScreenText: str(sc?.onScreenText, 90),
        narration: str(sc?.narration, 3000),
        imagePrompt: str(sc?.imagePrompt, 2500),
        motionPrompt: str(sc?.motionPrompt, 800) || 'Subtle natural motion and a slow camera push-in.',
      }));
      if (scenes.length < 2 || scenes.some((sc) => !sc.narration || !sc.imagePrompt)) return null;
      const missing = scenes.filter((sc) => !sc.seconds).length;
      if (missing) {
        const known = scenes.reduce((n, sc) => n + sc.seconds, 0);
        const each = Math.max(2, Math.round(Math.max(brief.seconds - known, missing * 2) / missing));
        scenes.forEach((sc) => { if (!sc.seconds) sc.seconds = each; });
      }
      return {
        title: str(o?.title, 200) || 'Untitled video',
        primaryKeyword: str(o?.primaryKeyword, 100),
        hook: { spoken: str(o?.hook?.spoken, 300), onScreenText: str(o?.hook?.onScreenText, 80), visual: str(o?.hook?.visual, 500) },
        scenes,
        loop: str(o?.loop, 500),
        cta: str(o?.cta, 300),
        engagement: engagementOf(o?.engagement, scenes),
        voiceDirection: str(o?.voiceDirection, 400),
      };
    },
  },

  thumbnail: {
    maxTokens: 10000,
    instructions: (brief) => `SKILL: ${brief.format === 'short' ? 'vertical cover (9:16) for Shorts, TikTok and Reels' : 'YouTube thumbnail (16:9, 1280x720)'} design — CLICK framework.
Return {"promise","concepts":[{"name","focalPoint","emotion","palette","text","textPosition","imagePrompt","why"}],"recommended","abTestPlan"}
Rules:
- "promise": the one-sentence promise of the video. Thumbnail and title are one unit: the image SHOWS, the title TELLS; the thumbnail text never repeats the title.
- Exactly 3 meaningfully different concepts that change one main variable (for example focal object vs character emotion vs before/after contrast).
- One focal point, minimal background, readable at 168x94 pixels on a phone. A genuine expression that matches the content.
- High contrast with complementary colors; do not make YouTube red/white dominant; 60-30-10 color split; it must still read in black and white.
- "text": 0 to 4 bold words in the narration language (an empty string is allowed). Not a duplicate of the title.
- "textPosition": one of top, bottom, left, right — where the headline will be placed. The imagePrompt MUST leave clean, uncluttered negative space there.
- "imagePrompt": English, in the brand's visual style, the character's fixed appearance if a character appears, composition for a ${brief.format === 'short' ? 'vertical 9:16' : 'horizontal 16:9'} frame, and NO text, letters, numbers, logos, watermarks or interface elements in the image (the app adds the headline itself).
- Promise, not poster: nothing the video does not deliver.
- "recommended": the 0-based index of the strongest concept. "abTestPlan": how to test the concepts (YouTube Test & Compare judges by watch-time share; for covers, rotate across similar posts), one variable at a time.`,
    context: (ctx) => ['Video title: ' + ctx.title, ctx.hook ? 'Hook: ' + ctx.hook : '', 'Story summary: ' + ctx.summary].filter(Boolean).join('\n'),
    validate(o, brief) {
      const fallback = brief.format === 'short' ? 'top' : 'left';
      const concepts = list(o?.concepts, 3).map((c) => ({
        name: str(c?.name, 120),
        focalPoint: str(c?.focalPoint, 300),
        emotion: str(c?.emotion, 200),
        palette: str(c?.palette, 200),
        text: str(c?.text, 60).split(/\s+/).filter(Boolean).slice(0, 4).join(' '),
        textPosition: TEXT_POSITIONS.includes(c?.textPosition) ? c.textPosition : fallback,
        imagePrompt: str(c?.imagePrompt, 2500),
        why: str(c?.why, 400),
      })).filter((c) => c.name && c.imagePrompt);
      if (!concepts.length) return null;
      return { promise: str(o?.promise, 400), concepts, recommended: int(o?.recommended, 0, concepts.length - 1, 0), abTestPlan: str(o?.abTestPlan, 800) };
    },
  },

  publish: {
    maxTokens: 16000,
    instructions: (brief) => `SKILL: publishing package (YouTube INDEX metadata, caption writer, hashtag strategy, social SEO, cross-platform repurposing).
Return {"primaryKeyword","secondaryKeywords":[],"platforms":{${brief.platforms.map((p) => '"' + p + '":{...}').join(',')}},"disclosure","postingNotes":[]}
Include ONLY these platform keys: ${brief.platforms.join(', ')}. Shapes:
- youtube: {"title","description","chapters":[{"time":"0:00","label"}],"tags":[],"category","madeForKids":false,"madeForKidsNote","pinnedComment"}
- shorts: {"title","description","hashtags":[]}
- tiktok: {"caption","hashtags":[],"spokenKeyword","coverText"}
- instagram: {"caption","hashtags":[],"coverText"}
- facebook: {"caption","hashtags":[]}
- x: {"post","thread":[]}
- linkedin: {"post","hashtags":[]}
Rules:
- Social SEO first: choose the primary keyword the audience would actually search. Put it in the first ~40 characters of YouTube titles and front-load it in every caption (first ~80 characters).
- Repurposing is not reposting: every platform gets its own native first line, length, register and exactly ONE call to action, with the same truth and voice.
- YouTube: title 50-60 characters (70 max), keyword first, clarity over cleverness, no ALL CAPS, no clickbait. Description: line 1 states the value, keyword in lines 2-3, 200-400 natural words, no links that were not provided. Chapters ${brief.format === 'long' ? 'from the provided scene start times: first at 0:00, at least 3, each at least 10 seconds, keyword-named labels' : 'must be an empty array (short video)'}. Tags: the first is the exact primary keyword, then 5-12 relevant tags, no "#". "category": a real YouTube category name. "madeForKids": your suggestion; "madeForKidsNote": one line reminding that the creator must set it truthfully (COPPA). "pinnedComment": a genuine question or next-step comment.
- Shorts: keyword-rich title at most 70 characters, a short description, 2-3 hashtags.
- TikTok: keyword in the caption's first line, casual native register, 3-5 keyword hashtags (never #fyp or #viral), "spokenKeyword" = the keyword phrase to say aloud, "coverText" at most 5 words.
- Instagram Reels: a first line of at most 125 characters that earns the "more" tap, warm register, a save/share CTA, at most 5 niche hashtags, "coverText" at most 5 words.
- Facebook: relatable first line, conversational, 0-3 hashtags, comment/share CTA.
- X: one punchy post of at most 270 characters including its 0-2 hashtags (count carefully). "thread": 3-6 posts of at most 270 characters only if the idea has several points, otherwise [].
- LinkedIn: a hook line of at most 140 characters, a whitespace-heavy insight post of 600-1200 characters, a genuine question as CTA, 3-5 hashtags.
- Hashtags: relevant niche or mid-size tags, each starting with #, no spaces.
- "disclosure": a short note to turn on each platform's AI-generated / altered-content label (the visuals and the voice are AI-generated).
- Engagement: when an engagement question is given, every caption, the Shorts description and the YouTube description end with that question (adapted to the platform's register), and the YouTube "pinnedComment" asks it with two example answers. It replaces any other call to action in that text.
- "postingNotes": up to 5 practical notes (pinned comment, link placement, cover choice). Never invent best-time-to-post statistics.
- Titles and captions use the narration language; hashtags may add English tags when the niche searches in English.`,
    context: (ctx) => [
      'Working title: ' + ctx.title,
      ctx.hook ? 'Hook: ' + ctx.hook : '',
      ctx.primaryKeyword ? 'Suggested primary keyword: ' + ctx.primaryKeyword : '',
      ctx.question ? 'Engagement question asked at the end of the video: ' + ctx.question : '',
      'Video duration: about ' + ctx.duration + ' seconds.',
      ctx.sceneStarts?.length ? 'Scene start times (seconds) with a short note: ' + ctx.sceneStarts.map((s) => s.at + 's ' + s.note).join(' | ') : '',
      'Full narration:\n' + ctx.narration,
    ].filter(Boolean).join('\n'),
    validate(o, brief, ctx) {
      const src = o?.platforms && typeof o.platforms === 'object' ? o.platforms : {};
      const platforms = {};
      for (const key of brief.platforms) {
        const p = src[key];
        if (!p || typeof p !== 'object') continue;
        if (key === 'youtube') {
          const tags = [];
          let total = 0;
          for (const t of list(p.tags, 30)) {
            const tag = str(t, 60).replace(/^#+/, '').replace(/[<>,]/g, '');
            if (!tag || tags.includes(tag) || total + tag.length > 480) continue;
            tags.push(tag);
            total += tag.length + 1;
          }
          platforms.youtube = {
            title: str(p.title, 100), description: str(p.description, 5000), chapters: brief.format === 'long' ? chapters(p.chapters, ctx.duration) : [],
            tags, category: str(p.category, 50), madeForKids: p.madeForKids === true, madeForKidsNote: str(p.madeForKidsNote, 300), pinnedComment: str(p.pinnedComment, 500),
          };
          if (!platforms.youtube.title) delete platforms.youtube;
        } else if (key === 'shorts') {
          platforms.shorts = { title: str(p.title, 100), description: str(p.description, 1000), hashtags: hashtags(p.hashtags, 3) };
          if (!platforms.shorts.title) delete platforms.shorts;
        } else if (key === 'tiktok') {
          platforms.tiktok = { caption: str(p.caption, 2200), hashtags: hashtags(p.hashtags, 5), spokenKeyword: str(p.spokenKeyword, 100), coverText: str(p.coverText, 60) };
          if (!platforms.tiktok.caption) delete platforms.tiktok;
        } else if (key === 'instagram') {
          platforms.instagram = { caption: str(p.caption, 2200), hashtags: hashtags(p.hashtags, 5), coverText: str(p.coverText, 60) };
          if (!platforms.instagram.caption) delete platforms.instagram;
        } else if (key === 'facebook') {
          platforms.facebook = { caption: str(p.caption, 3000), hashtags: hashtags(p.hashtags, 3) };
          if (!platforms.facebook.caption) delete platforms.facebook;
        } else if (key === 'x') {
          platforms.x = { post: str(p.post, 1000), thread: list(p.thread, 8).map((t) => str(t, 1000)).filter(Boolean) };
          if (!platforms.x.post) delete platforms.x;
        } else if (key === 'linkedin') {
          platforms.linkedin = { post: str(p.post, 3000), hashtags: hashtags(p.hashtags, 5) };
          if (!platforms.linkedin.post) delete platforms.linkedin;
        }
      }
      if (!Object.keys(platforms).length) return null;
      return {
        primaryKeyword: str(o?.primaryKeyword, 100),
        secondaryKeywords: list(o?.secondaryKeywords, 8).map((k) => str(k, 80)).filter(Boolean),
        platforms,
        disclosure: str(o?.disclosure, 500),
        postingNotes: list(o?.postingNotes, 6).map((n) => str(n, 300)).filter(Boolean),
      };
    },
  },

  review: {
    maxTokens: 10000,
    instructions: () => `SKILL: pre-publish review (preflight, platform specs, and the quality bars of hook, script, thumbnail and metadata).
Return {"score","verdict","checks":[{"area","status","note"}],"fixes":[]}
Check strictly and honestly:
- Hook: stake or payoff inside the first 1-3 seconds on three channels (visual, on-screen text, spoken)? No intro or greeting?
- Promise kept: does the payoff deliver what the hook, title and thumbnail promise?
- Retention: one idea, escalation, the open loop closed, visual change cadence, no padding, an intentional loop or next-video bridge, a single CTA.
- Mute-first: the on-screen text carries the story without sound.
- Packaging: title and thumbnail work as one unit, keyword placement, length limits, hashtag caps (Instagram at most 5, X at most 280 characters).
- Compliance: no invented statistics or claims, no real people or trademarks, AI disclosure planned, made-for-kids flag reviewed, money or health claims not overstated.
- Platform fit: each platform text is native, not copy-pasted.
"status" is pass, warn or fail. "score" 0-100: be strict, 90+ only when nothing important remains. "verdict" is "ready" only when no check fails, otherwise "fix-first". "fixes": up to 8 concrete, most valuable edits. Write "area", "note" and "fixes" in simple Arabic.`,
    context: (ctx) => 'Production package to review (JSON):\n' + ctx.package,
    validate(o) {
      const checks = list(o?.checks, 20).map((c) => ({ area: str(c?.area, 80), status: ['pass', 'warn', 'fail'].includes(c?.status) ? c.status : 'warn', note: str(c?.note, 400) })).filter((c) => c.area);
      if (!checks.length) return null;
      const failed = checks.some((c) => c.status === 'fail');
      return {
        score: int(o?.score, 0, 100, 0),
        verdict: !failed && o?.verdict === 'ready' ? 'ready' : 'fix-first',
        checks,
        fixes: list(o?.fixes, 8).map((f) => str(f, 400)).filter(Boolean),
      };
    },
  },

  ideas: {
    maxTokens: 14000,
    brief: (brief) => [
      'BRIEF',
      'Channel niche and direction: ' + brief.idea,
      'Brand: ' + brief.brand + '. Voice: ' + BRAND_VOICE[brief.brand],
      'Language of the videos: ' + FACTORY_LANGUAGES[brief.language] + '.',
      'Platforms: ' + brief.platforms.map((p) => FACTORY_PLATFORMS[p]).join(', ') + '.',
      'Main goal: ' + FACTORY_GOALS[brief.goal] + '.',
      brief.audience ? 'Audience: ' + brief.audience : '',
      learningsText(brief),
    ].filter(Boolean).join('\n'),
    instructions: () => `SKILL: channel research to video ideas (outlier analysis, competitor patterns, idea generation, hook-writer).
Return {"summary","patterns":[{"pattern","evidence":[],"why"}],"ideas":[{"title","hook","angle","format","whyNow","basedOn":[],"score"}],"avoid":[]}
You receive real public YouTube data. Each video line has a reference like V12 with its channel, views, its ratio to that channel's median views (outlier score), views per day, age and format.
Rules:
1. "summary": 2-3 sentences in simple Arabic about what is working in this niche right now, based ONLY on the data.
2. "patterns": 3-6 repeatable patterns behind the outliers (topic, angle, title structure, emotion, format, length). "evidence" lists the V references that support it. Treat short videos and long videos separately. If there are fewer than 3 supporting videos, say the evidence is thin.
3. "ideas": exactly 10 NEW video ideas for this channel. Never copy a competitor title or re-upload their content: transform the pattern with a fresh angle (information gain) that fits the brand and the niche. Each idea: "title" (working title in the video language, keyword first, at most 70 characters), "hook" (the first spoken line, at most 15 words, video language), "angle" (one sentence, video language), "format" ("short" or "long"), "whyNow" (simple Arabic, one or two sentences citing the data), "basedOn" (V references), "score" (1-10: demand shown by the data x fit with the channel x how fresh the angle is; be strict).
4. "avoid": up to 4 things the data says to avoid (saturated angles, formats that underperform), in simple Arabic.
5. Never invent numbers that are not in the data, and never promise views.`,
    context: (ctx) => [ctx.myChannel ? 'MY CHANNEL\n' + ctx.myChannel : 'MY CHANNEL: not linked yet.', 'MARKET DATA\n' + ctx.signals].join('\n\n'),
    validate(o) {
      const ref = (v) => list(v, 12).map((x) => str(x, 8)).filter((x) => /^V\d{1,3}$/.test(x));
      const patterns = list(o?.patterns, 6).map((p) => ({ pattern: str(p?.pattern, 300), evidence: ref(p?.evidence), why: str(p?.why, 400) })).filter((p) => p.pattern);
      const ideas = list(o?.ideas, 12).map((i) => ({
        title: str(i?.title, 120), hook: str(i?.hook, 300), angle: str(i?.angle, 400), format: i?.format === 'long' ? 'long' : 'short',
        whyNow: str(i?.whyNow, 500), basedOn: ref(i?.basedOn), score: int(i?.score, 1, 10, 5),
      })).filter((i) => i.title && i.angle);
      if (ideas.length < 3) return null;
      return { summary: str(o?.summary, 800), patterns, ideas, avoid: list(o?.avoid, 4).map((a) => str(a, 300)).filter(Boolean) };
    },
  },

  clips: {
    maxTokens: 8000,
    instructions: () => `SKILL: long-form to Shorts clipping (captions-and-clipping, youtube-shorts, hook-writer).
Return {"clips":[{"start","end","title","hook","caption","hashtags":[],"why"}]}
You receive the timed transcript of a finished long video: one sentence per line as "start-end | sentence" (seconds).
Rules:
1. Pick exactly the requested number of moments that work ALONE as vertical Shorts/TikTok/Reels, without the rest of the video. Prefer the strongest, most surprising or most relatable moments, from different parts of the video. Never overlap.
2. Each clip lasts 20 to 58 seconds. "start" is the start time of its first sentence, "end" the end time of its last sentence, copied from the transcript.
3. The first sentence must hook on its own (a stake, a surprising claim, a sharp question), never a sentence that needs earlier context ("And then", "So", "That's why", a pronoun with no subject). The last sentence lands a payoff, not a cliffhanger into the next part.
4. "hook": on-screen text for the first 2 seconds, at most 7 words, video language, true to the clip.
5. "title": Shorts title, keyword first, at most 70 characters, video language.
6. "caption": TikTok/Reels caption, at most 300 characters, video language: a native first line, then a pointer that the full story is on the channel, ending with a question that invites comments.
7. "hashtags": 3 to 5 niche hashtags. "why": one sentence in simple Arabic: why this moment works alone.`,
    context: (ctx) => ['Long video title: ' + ctx.title, 'Duration: ' + Math.round(ctx.duration) + ' seconds.', 'Number of clips: exactly ' + ctx.count + '.', ctx.question ? 'The long video asks viewers: ' + ctx.question : '', 'TRANSCRIPT\n' + ctx.transcript].filter(Boolean).join('\n'),
    validate(o, brief, ctx) {
      const clips = list(o?.clips, 6).map((c) => ({
        start: Math.max(0, Math.round(Number(c?.start) * 100) / 100),
        end: Math.min(ctx.duration, Math.round(Number(c?.end) * 100) / 100),
        title: str(c?.title, 100), hook: str(c?.hook, 80), caption: str(c?.caption, 600), hashtags: hashtags(c?.hashtags, 5), why: str(c?.why, 300),
      })).filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end - c.start >= 15 && c.end - c.start <= 60 && c.title)
        .sort((a, b) => a.start - b.start);
      const kept = [];
      for (const c of clips) if (!kept.length || c.start >= kept[kept.length - 1].end) kept.push(c);
      return kept.length ? { clips: kept.slice(0, ctx.count) } : null;
    },
  },

  learn: {
    maxTokens: 8000,
    brief: (brief) => SKILLS.ideas.brief(brief),
    instructions: () => `SKILL: channel performance review (analytics-and-reporting, experimentation, viral reverse-engineering).
Return {"summary","working":[{"finding","evidence":[],"action"}],"notWorking":[{"finding","evidence":[],"action"}],"hookPatterns":[],"titlePatterns":[],"length":{"short","long"},"nextTests":[],"rules"}
You receive the public numbers of THIS channel's own videos, one per line with a reference like M3: format, length, age, views, views per day, likes, comments, ratio to the channel median, title, and (when known) the hook and the end question.
Rules:
1. Use ONLY these numbers. Young videos (under 3 days) are not judged yet. With fewer than 3 comparable videos, say the evidence is thin instead of drawing a rule. Compare Shorts with Shorts and long videos with long videos.
2. "summary": 2-3 sentences in simple Arabic. "working" and "notWorking": up to 4 findings each, in simple Arabic, with the M references as "evidence" and one concrete "action" each.
3. "hookPatterns" and "titlePatterns": up to 4 each, English, the structures that beat the median (or "evidence thin").
4. "length": simple Arabic advice for Shorts and long videos from the data only.
5. "nextTests": up to 3 A/B ideas (one variable each), simple Arabic.
6. "rules": English, at most 1200 characters, 4 to 8 short imperative bullet lines for the scriptwriter and the packager of the next videos (hooks, titles, topics, length, end question). They are applied to every future video, so only include what the data supports.
7. Never invent numbers and never promise views.`,
    context: (ctx) => ['MY VIDEOS\n' + ctx.videos, ctx.previous ? 'PREVIOUS RULES (update them, keep what still holds):\n' + ctx.previous : ''].filter(Boolean).join('\n\n'),
    validate(o) {
      const ref = (v) => list(v, 12).map((x) => str(x, 8)).filter((x) => /^M\d{1,3}$/.test(x));
      const findings = (v) => list(v, 4).map((f) => ({ finding: str(f?.finding, 400), evidence: ref(f?.evidence), action: str(f?.action, 300) })).filter((f) => f.finding);
      const rules = str(o?.rules, 1500);
      if (!rules) return null;
      return {
        summary: str(o?.summary, 800), working: findings(o?.working), notWorking: findings(o?.notWorking),
        hookPatterns: list(o?.hookPatterns, 4).map((x) => str(x, 200)).filter(Boolean), titlePatterns: list(o?.titlePatterns, 4).map((x) => str(x, 200)).filter(Boolean),
        length: { short: str(o?.length?.short, 300), long: str(o?.length?.long, 300) }, nextTests: list(o?.nextTests, 3).map((x) => str(x, 300)).filter(Boolean), rules,
      };
    },
  },
};

// ---- Request validation -----------------------------------------------------

function validBrief(b, brands) {
  if (!b || typeof b !== 'object') return null;
  const platforms = Array.isArray(b.platforms) ? [...new Set(b.platforms)] : [];
  const seconds = Number(b.seconds);
  if (typeof b.idea !== 'string' || !b.idea.trim() || b.idea.length > 6000) return null;
  if (!brands.includes(b.brand) || !['short', 'long'].includes(b.format) || !Number.isInteger(seconds) || seconds < 15 || seconds > 900) return null;
  if (!Object.hasOwn(FACTORY_LANGUAGES, b.language) || !Object.hasOwn(FACTORY_GOALS, b.goal)) return null;
  if (!platforms.length || platforms.some((p) => !Object.hasOwn(FACTORY_PLATFORMS, p))) return null;
  if (b.audience != null && (typeof b.audience !== 'string' || b.audience.length > 500)) return null;
  if (b.learnings != null && (typeof b.learnings !== 'string' || b.learnings.length > 2500)) return null;
  const c = b.character;
  if (c != null && (typeof c?.name !== 'string' || !c.name.trim() || c.name.length > 100 || typeof c?.description !== 'string' || c.description.length > 2000)) return null;
  return {
    idea: b.idea.trim(), brand: b.brand, format: b.format, seconds, language: b.language, goal: b.goal, platforms,
    audience: typeof b.audience === 'string' ? b.audience.trim() : '', character: c ? { name: c.name.trim(), description: c.description.trim() } : null,
    learnings: typeof b.learnings === 'string' ? b.learnings.trim() : '',
  };
}

function validContext(skill, c, brief) {
  const ctx = c && typeof c === 'object' ? c : {};
  const s = (v, max) => (typeof v === 'string' && v.length <= max ? v.trim() : null);
  if (skill === 'angles') return {};
  if (skill === 'script') {
    const scenes = Number(ctx.scenes);
    if (!Number.isInteger(scenes) || scenes < 2 || scenes > 20) return null;
    const h = ctx.hook;
    const hook = h ? { spoken: s(h.spoken, 400), onScreenText: s(h.onScreenText ?? '', 100), visual: s(h.visual ?? '', 600) } : null;
    if (h && (!hook.spoken || hook.onScreenText == null || hook.visual == null)) return null;
    const angle = ctx.angle == null ? '' : s(ctx.angle, 800);
    if (angle == null) return null;
    return { scenes, hook, angle };
  }
  if (skill === 'thumbnail') {
    const title = s(ctx.title, 300);
    const summary = s(ctx.summary, 6000);
    const hook = s(ctx.hook ?? '', 400);
    if (!title || !summary || hook == null) return null;
    return { title, summary, hook };
  }
  if (skill === 'publish') {
    const title = s(ctx.title, 300);
    const narration = s(ctx.narration, 20000);
    const hook = s(ctx.hook ?? '', 400);
    const primaryKeyword = s(ctx.primaryKeyword ?? '', 100);
    const question = s(ctx.question ?? '', 200);
    const duration = Number(ctx.duration);
    const starts = Array.isArray(ctx.sceneStarts) ? ctx.sceneStarts : [];
    if (!title || !narration || hook == null || primaryKeyword == null || question == null || !Number.isFinite(duration) || duration <= 0 || duration > 3600 || starts.length > 30) return null;
    const sceneStarts = starts.map((x) => ({ at: Math.max(0, Math.round(Number(x?.at) || 0)), note: s(x?.note ?? '', 120) ?? '' }));
    return { title, narration, hook, primaryKeyword, question, duration: Math.round(duration), sceneStarts };
  }
  if (skill === 'review') {
    const pkg = s(ctx.package, 30000);
    return pkg ? { package: pkg } : null;
  }
  if (skill === 'ideas') {
    const signals = s(ctx.signals, 40000);
    const myChannel = s(ctx.myChannel ?? '', 8000);
    return signals && myChannel != null ? { signals, myChannel } : null;
  }
  if (skill === 'clips') {
    const title = s(ctx.title, 300);
    const transcript = s(ctx.transcript, 30000);
    const question = s(ctx.question ?? '', 200);
    const duration = Number(ctx.duration);
    const count = Number(ctx.count ?? 3);
    if (!title || !transcript || question == null || !Number.isFinite(duration) || duration < 60 || duration > 3600 || !Number.isInteger(count) || count < 1 || count > 4) return null;
    return { title, transcript, question, duration, count };
  }
  if (skill === 'learn') {
    const videos = s(ctx.videos, 30000);
    const previous = s(ctx.previous ?? '', 3000);
    return videos && previous != null ? { videos, previous } : null;
  }
  return null;
}

// POST /api/skills/run  { provider, skill, brief, context }
async function runSkill(body, env, h) {
  const { provider, skill } = body || {};
  if (!['openai', 'anthropic'].includes(provider) || !Object.hasOwn(SKILLS, skill)) return h.fail('مهارة أو مزوّد غير معروف.', 400);
  const brief = validBrief(body.brief, h.brands);
  if (!brief) return h.fail('تحقق من البريف: الفكرة (حتى 6000 حرف)، المشروع، الشكل، المدة (15 إلى 900 ثانية)، اللغة، الهدف، ومنصة واحدة على الأقل.', 400);
  const ctx = validContext(skill, body.context, brief);
  if (!ctx) return h.fail('معطيات هذه الخطوة غير صالحة أو أطول من المسموح.', 400);
  const def = SKILLS[skill];
  const head = def.brief ? def.brief(brief) : briefText(brief, h.brandStyle[brief.brand]);
  const input = [head, def.context(ctx, brief), 'Return ONLY the JSON object.'].filter(Boolean).join('\n\n');
  const maxTokens = typeof def.maxTokens === 'function' ? def.maxTokens(brief) : def.maxTokens;
  const result = await h.callTextModel(env, provider, HOUSE_RULES + '\n\n' + def.instructions(brief), input, maxTokens);
  if (result instanceof Response) return result;
  const data = def.validate(h.extractJson(result.text), brief, ctx);
  if (!data) return h.fail('لم يرجع النموذج نتيجة صالحة لهذه الخطوة. أعد المحاولة أو جرّب المزوّد الآخر.', 502);
  return h.json({ skill, data, provider: provider === 'openai' ? 'OpenAI' : 'Claude', model: result.model, truncated: result.truncated });
}

export { runSkill, FACTORY_PLATFORMS, SKILLS };
