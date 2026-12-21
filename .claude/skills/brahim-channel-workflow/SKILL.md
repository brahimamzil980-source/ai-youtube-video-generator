---
name: brahim-channel-workflow
description: Run Brahim's channel "Origins Drawn" (money psychology, English, US audience; YouTube long + Shorts, TikTok, Instagram) end to end with Brahim Studio — research (my channel, competitors, my own numbers) → Brahim approves ONE idea → script with an end question, images, the channel's fixed voice, music and effects mix, edit, thumbnail, titles → quality check → Brahim's approval → Shorts cut from long videos → publishing through vidIQ. Use when the user asks for video ideas, competitor or trend research, a script that gets views, a full production, a publishing package, to publish or schedule a video (vidIQ kit), to learn from the channel's numbers; or when working on the Radar, Content Factory, mix, render, QC or publishing code in Brahim_Studio/.
---

# Brahim channel workflow

Brahim approves ideas, the final video and each publication. The app (and Claude) do everything in between.
Reply to Brahim in Moroccan Arabic (Darija). Keep code, prompts and generation text in English
unless the video language is Arabic or French.

## The channel (defaults in «⚙️ ملف القناة», `CHANNEL_DEFAULTS` in `public/js/01-core.js`)
- **Origins Drawn**: money psychology for US adults 22–40, in English, animated (character Drew).
- Long videos about **9 minutes** (540 s; band 8:30–10:00: niche outliers on vidIQ ran 8:39–14:16, and 8:00+ allows mid-roll ads). Shorts about 45 s.
- **One fixed voice** with a fixed style. Never ask Brahim which voice: it changes only in the profile. Today `ash` (OpenAI); the chosen upgrade is ElevenLabs **Brian** (`el:nPczCjzI2devNBz1zQrb`), offered in the profile once his ElevenLabs key is saved.
- Platforms: YouTube (long + Shorts), TikTok, Instagram Reels. Not Facebook for now.
- Posting time 18:00 New York. 3 Shorts cut from each long video.
- Learned rules from the channel's own numbers are sent with every brief.

## The pipeline

```
📡 رادار القناة               ⚡ مصنع المحتوى                                                      ✅ / 🚀
my channel + competitors ─▶ Brahim  ─▶ angles → script (+ end question) → images → (videos) → ─▶ QC → Brahim approves
+ niche search → outliers   approves    voice → captions → mix (music + SFX, −14 LUFS) →          → vidIQ kit → Claude
+ my numbers → lessons      ONE idea    thumbnail → package → review → render → QC → Shorts          shows drafts → Brahim
                                                                                                    says yes → publish
```

| Stage | In the app | Code |
| --- | --- | --- |
| Research | «📡 رادار القناة»: «تحليل قناتي», competitors (≤8), «بحث», «اقترح أفكارًا من البيانات» | `048-radar.js`, `0455-timeline.js`, `worker/youtube.js`, skill `ideas` |
| My numbers | «📈 أداء فيديوهاتي والدروس»: «تحديث الأرقام», «استخراج الدروس» | `performanceRows` in `0457-plan.js`, `POST /api/youtube/videos`, skill `learn` |
| Approval of an idea | Idea card: «✓ موافقة وإنتاج كامل», «✓ موافقة (أراجع أولًا)», «✗ رفض» | `approveIdea()` in `048-radar.js` |
| Production | «⚡ مصنع المحتوى»: «إنتاج كامل», or redo any single step | `046-factory.js`, `worker/skills.js` |
| Mix | Step «الموسيقى والمؤثرات» | `0456-mix.js` |
| Edit + render | Step «الفيديو النهائي» (canvas + MediaRecorder, 30 fps) | `0457-plan.js` `buildEditPlan`, `047-render.js` |
| Quality check | Step «فحص الجودة» | `qualityChecks` in `0457-plan.js` |
| Shorts | Step «مقاطع Shorts» (long videos) | skill `clips`, `snapClip`, `stepClips` |
| Final approval | «موافقتك قبل النشر» → «✅ موافق — جاهز للنشر» | `approveProblem`, `approved` in `046-factory.js` |
| Publishing | «🚀 النشر عبر vidIQ»: settings → kit ZIP / message for Claude | `049-publish.js`, `buildVidiqKit`, `kitProblems` |

Keys (hosting secrets or Settings → «مفاتيح API»): `ANTHROPIC_API_KEY` (writer; the app falls back to OpenAI when
only that key exists), `OPENAI_API_KEY` (images, voice, Whisper), `ELEVENLABS_API_KEY` (ElevenLabs narration voices, MP3), `YOUTUBE_API_KEY` (radar and numbers, public data).
Publishing needs no key in the app: it goes through the owner's vidIQ connection in a Claude chat.
Never ask Brahim to paste a key in chat. Never put keys in browser code, URLs, logs or commits.

## Stage rules

### 1. Research → ideas
- Use real data only. An idea must cite the videos it is based on (`V…` refs). Never invent numbers.
- An outlier is views ÷ that channel's median, comparing Shorts with Shorts and long videos with long ones. It needs at least 3 samples. With fewer, say the evidence is thin.
- Also use views per day: a young video with high views per day is a rising topic.
- Transform the pattern: new angle, information gain, the brand's voice. Never copy a competitor's title, script or footage.
- Quota: a channel costs about 3 units, a search about 100, the numbers of up to 50 videos 1, out of 10,000 a day.
- In a Claude session, vidIQ tools (outliers, competitors, my videos) can add evidence. Quote the cost of paid vidIQ calls and wait for Brahim's yes.

### 2. Approval of an idea
- Brahim picks the idea. Do not start paid generation for ideas he has not approved.
- "Approve and produce now" still shows the cost confirmation for images, voice and video.

### 3. Script that earns views
- The hook comes first: specific, true, inside the first 1–3 seconds. It works on three channels: the spoken line, the on-screen text (works on mute) and the first frame mid-action. No greeting, no "in this video".
- Shorts: Retention Ladder / WATCH. Escalate every scene. Scenes of 3–8 seconds. A loop back to the first frame.
- Long videos: CHAIN. A re-hook every 60–90 seconds, chapters, and an ending that points to the next video.
- **Every video ends with one engagement question or share prompt** about this story, answerable in a word or a quick choice (or "send this to the friend who…"). It is spoken in the last scene, shown on the end card and repeated in the pinned comment with two example answers. No "like and subscribe", no "let me know your thoughts".
- Write for the ear: short sentences, about 2.5 words per second. The payoff delivers exactly what the hook promised.
- Repeat the character's fixed description in every image prompt. No text, logos or real people in the images.

### 4. Sound
- The voice is the priority. Music sits about 20 LU under it during speech (≥15 dB is the floor), rises in pauses, the intro and the outro.
- The master is −14 LUFS integrated with peaks ≤ −1.5 dBFS (YouTube, TikTok and Instagram all play back near −14).
- Music from the library is used only when its licence covers every platform of the channel and Brahim confirmed it. "Attribution" licences add the credit to every published text. Otherwise the app's generated bed is used.
- Effects stay short and under the voice: impact on the hook, whooshes on scene changes, pops on labels, a riser into the end card.

### 5. Edit
- Cuts land on word or sentence starts, never mid-word. Each shot has a camera move; consecutive shots differ.
- Transitions vary (fade, whip, zoom, dip, cut). The last 8 seconds of long videos stay clean for the YouTube end screen.
- Shorts carry word-by-word captions; long videos have chapter lower-thirds and captions when enabled in the profile.

### 6. Quality check and approval
- The QC must have no `fail` before approval. Fix first, then re-run the QC:
  - the render must use the master mix (not the raw voice);
  - loudness, peak and voice-over-music ratio;
  - resolution, dropped frames, black frames, duration matching the audio;
  - codec: **Instagram needs H.264** (VP9/WebM fails when Instagram is a destination, also for the Shorts); YouTube and TikTok accept VP9 but H.264 is safer. Render on iPhone Safari or desktop Chrome to get H.264;
  - size: over 299 MB the file goes to vidIQ as an upload, not a link;
  - the AI review and `productionChecks()`: hook length, Shorts under 3 minutes, title/caption/hashtag limits, thumbnail text, the end question.
- Brahim watches the video (and the Shorts) and presses «موافق». The approval is tied to those exact files; a new render clears it.

### 7. Publishing through vidIQ (live audiences: always confirm)
The app never posts. After approval Brahim fills «🚀 النشر عبر vidIQ» and downloads the kit (`vidiq-publish.json`, `CLAUDE-MESSAGE.txt`, files). In a Claude chat with vidIQ:
1. Read the kit. Use only the destinations, texts, settings and `publishAt` it holds. **Never fill in an owner choice it leaves out** — YouTube `privacyStatus` and `containsSyntheticMedia`, TikTok `privacyLevel`, `allowComment`, `musicUsageConfirmed` (and Instagram's AI label) are Brahim's to choose; if one is missing, ask him.
2. `vidiq_social_account_list`: use the connected account of each platform. Never guess or hard-code account ids.
3. Upload: `vidiq_video_upload` (public URL ≤299 MB) or let Brahim pick the file with `vidiq_file_upload`; the thumbnail with `vidiq_upload_image`.
4. `vidiq_social_post_draft_create`: one draft per post in the kit (the main video, then each Short), with its destinations and time. Unlisted YouTube videos cannot be scheduled.
5. **Show every draft with its settings and wait for Brahim's yes in his own words.** Only then `vidiq_social_post_publish`.
6. `vidiq_social_post_status` until published, scheduled or failed; give the links.
7. Remind him of the `afterPublish` steps (pin the comment, end screen, SRT, each Short's related video) and to paste the links in the app under «🔗 روابط النشر» so the learning loop can read the numbers.
- First video: suggest YouTube **private** so he can check it on YouTube first. "Made for kids" must be set truthfully (COPPA) in YouTube Studio.
- The AI label stays on for TikTok and Instagram (`isAiGenerated`); YouTube's altered/synthetic question is his answer (clearly animated content usually does not need it).

### 8. Learning loop
- After videos are published, «تحديث الأرقام» reads their views, likes and comments; «استخراج الدروس» (≥3 videos) turns them into ≤8 rules for hooks, titles, topics, length and the end question.
- The rules apply to every new brief. Brahim can edit them in the profile. Young videos (<3 days) are not judged; thin evidence is said as thin.

## Honesty rules
- Never promise views, never invent statistics, never use clickbait the video does not pay off.
- Say "generated" or "published" only after the result was actually seen: a file played, or a status returned published with a link.
- If a key or connection is missing, say exactly which one and where to fix it, then continue with what works.

## When working on the code
- Keep the app private and owner-only. Add no billing or sharing without asking.
- Client files in `public/js/` are concatenated by name into one IIFE (`scripts/bundle.mjs`), so top-level names must be unique. Pure logic lives in `0455-timeline.js`, `0456-mix.js` and `0457-plan.js` (tested in Node).
- Server modules are inlined by `scripts/build.mjs`. They must not import each other; pass helpers from `worker/index.js`.
- Verify with `npm run check` and `npm test` (provider calls are mocked). Run a browser pass on the factory page after UI changes.
