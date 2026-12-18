---
name: brahim-channel-workflow
description: Run Brahim's YouTube / TikTok / social channel end to end with Brahim Studio — research (my channel, competitors, rising videos) → Brahim approves ONE idea → produce script, images, voice, captions, thumbnail, titles and final video → review → publish to his linked accounts. Use when the user asks for video ideas, competitor or trend research, a script that gets views, a full production, a publishing package, or to publish or schedule a video; or when working on the Radar, Content Factory or Publishing code in Brahim_Studio/.
---

# Brahim channel workflow

Brahim approves ideas and publishing. The app (and Claude) do everything in between.
Reply to Brahim in Moroccan Arabic (Darija). Keep code, prompts and generation text in English
unless the video language is Arabic or French.

## The pipeline

```
📡 رادار القناة                     ⚡ مصنع المحتوى                                       🚀 النشر
my channel + competitors  ─▶  Brahim approves  ─▶  angles → script → images → (videos) →  ─▶  Brahim confirms
+ niche search → outliers      ONE idea              voice → captions → thumbnail →            accounts + privacy
→ 10 ideas with evidence                             package → review → render                 → Blotato → status
```

| Stage | In the app | Code |
| --- | --- | --- |
| Research | «📡 رادار القناة»: «تحليل قناتي», add competitors (≤8) → «تحديث بيانات المنافسين», «بحث», then «اقترح أفكارًا من البيانات» | `public/js/048-radar.js`, `public/js/0455-timeline.js` (`scoreVideos`, `outliers`, `radarSignals`), `worker/youtube.js`, skill `ideas` |
| Approval | On an idea card: «✓ موافقة وإنتاج كامل» (produce now), «✓ موافقة (أراجع أولًا)», or «✗ رفض» | `approveIdea()` in `048-radar.js` |
| Production | «⚡ مصنع المحتوى»: «إنتاج كامل», or redo any single step | `public/js/046-factory.js`, `worker/skills.js` (`angles`, `script`, `thumbnail`, `publish`, `review`) |
| Final video | Step «الفيديو النهائي»: rendered in the browser (canvas + MediaRecorder) | `public/js/047-render.js` |
| Publishing | Section «🚀 النشر على حساباتك» under the production | `public/js/049-publish.js`, `worker/publish.js` (Blotato v2) |

Keys (hosting secrets or Settings → «مفاتيح API»): `OPENAI_API_KEY` (text, images, voice, Whisper),
optional `ANTHROPIC_API_KEY` (text), `YOUTUBE_API_KEY` (radar, public data only), `BLOTATO_API_KEY` (publishing).
Never ask Brahim to paste a key in chat. Never put keys in browser code, URLs, logs or commits.

## Stage rules

### 1. Research → ideas
- Use real data only. An idea must cite the videos it is based on (`V…` refs). Never invent numbers.
- An outlier is views ÷ that channel's median, comparing Shorts with Shorts and long videos with long ones. It needs at least 3 samples. With fewer, say the evidence is thin.
- Also use views per day: a young video with high views per day is a rising topic.
- Transform the pattern: new angle, information gain, the brand's voice. Never copy a competitor's title, script or footage.
- Quota: a channel costs about 3 units and a search about 100, out of 10,000 a day. Prefer channel analysis and run few searches.

### 2. Approval
- Brahim picks the idea. Do not start paid generation for ideas he has not approved.
- "Approve and produce now" still shows the cost confirmation for images, voice and video.

### 3. Script that earns views
- The hook comes first: specific, true, inside the first 1–3 seconds. It works on three channels: the spoken line, the on-screen text (works on mute) and the first frame mid-action. No greeting, no "in this video".
- Shorts: Retention Ladder / WATCH. Escalate every scene. Scenes of 3–8 seconds. One CTA tied to value. A loop back to the first frame.
- Long videos: CHAIN. A re-hook every 60–90 seconds, chapters, and an ending that points to the next video.
- Write for the ear: short sentences, about 2.5 words per second (Arabic about 2.2). The payoff delivers exactly what the hook promised.
- Repeat the character's fixed description in every image prompt. No text, logos or real people in the images.

### 4. Packaging
- The thumbnail and the title are one unit. The image shows, the title tells, and the thumbnail text (0–4 words) does not repeat the title. One focal point, readable on a phone.
- Social SEO: the primary keyword sits in the first ~40 characters of the YouTube title and at the start of each caption.
- Each platform gets native text and exactly one CTA:
  - TikTok: 3–5 hashtags, never #fyp.
  - Instagram: at most 5 hashtags.
  - X: at most 280 characters.
  - YouTube: tags at most 500 characters; chapters start at 0:00, with at least 3.

### 5. Review before publishing
- The AI review and `productionChecks()` must have no `fail`. Fix first:
  - hook length;
  - a Short must stay under 3 minutes;
  - title, caption and hashtag limits;
  - thumbnail text.
- The final video should be H.264 MP4 for TikTok, Instagram and Facebook. A VP9/WebM render is fine for YouTube only. Render on iPhone Safari or desktop Chrome to get H.264.

### 6. Publishing (live audiences: always confirm)
- Before any post, list each account, its privacy, and whether it is published now or scheduled. Get Brahim's explicit yes. The app's confirmation dialog is that step; in a Claude session, ask in chat first.
- The AI-disclosure flag is always on (`containsSyntheticMedia` / `isAiGenerated`). Do not remove it.
- YouTube: publish a first test as **private** or **unlisted**. "Made for kids" must be set truthfully (COPPA).
- TikTok: privacy has no default; Brahim chooses. Branded content must be declared.
- After sending, follow the status until it is `published` or `failed`, and report the public links.

## Honesty rules
- Never promise views, never invent statistics, never use clickbait the video does not pay off.
- Say "generated" or "published" only after the result was actually seen: a file played, or a status returned `published` with a link.
- If a key or subscription is missing, say exactly which one and where to fix it, then continue with what works.

## When working on the code
- Keep the app private and owner-only. Add no billing or sharing without asking.
- Client files in `public/js/` are concatenated by name into one IIFE (`scripts/bundle.mjs`), so top-level names must be unique.
- Server modules are inlined by `scripts/build.mjs`. They must not import each other; pass helpers from `worker/index.js`.
- Verify with `npm run check` and `npm test` (provider calls are mocked). Run a browser pass on the factory page after UI changes.
