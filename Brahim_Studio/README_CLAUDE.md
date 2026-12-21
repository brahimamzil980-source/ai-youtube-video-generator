# Brahim Studio — handoff to Claude

Prepared: 8 November 2026. Owner: Brahim Amzil.

## رسالة لصاحب التطبيق

هذا الملف يجمع وصف التطبيق الحالي، المزايا التي تعمل، المزايا غير المفعلة، تفاصيل الكود، وخطة الإكمال. أرفق معه `Brahim_Studio_Source.zip` في Claude. الكود يحتوي نسخة التطبيق الحالية، دون مفاتيح API أو بيانات مشاريعك المحفوظة في المتصفح.

## Start here — instruction for Claude

You are continuing an existing application for me. Read this handoff and the attached source archive first. Audit the actual implementation before changing it. Continue the existing product rather than replacing it with another mockup. Explain progress and questions in Moroccan Arabic; keep code and generation prompts in English. Implement and verify real integrations where credentials and hosting allow it. Mark disconnected features honestly. Never say image, video, or MP3 generation is working until an actual result has been verified. Do not ask me to paste secrets into chat.

The immediate goal is my PRIVATE personal AI creative tool, inspired by the capabilities of Higgsfield, with my own identity. It is not a public SaaS at this stage. Do not add subscriptions, customer billing, public sharing, or multi-tenant features without asking. Preserve owner-only access and existing data. Work within existing authorization; ask only for missing information or consequential decisions.

## 0. Progress update — 8 November 2026 (Claude, second session)

Source now lives in `Brahim_Studio/` of the GitHub repo `ai-youtube-video-generator`, branch `claude/brahim-studio-development-4w0a34`. It is NOT deployed: this session had no access to the ChatGPT Sites project or its secrets.

**Implemented (code complete, mocked tests + browser test with a simulated provider):**

| Feature | Route | Provider call |
| --- | --- | --- |
| Writing (fixed) | `POST /api/ai/generate` | OpenAI `/v1/responses`; Claude `/v1/messages` now with `x-api-key` (was wrongly `Authorization: Bearer`) and `anthropic-version: 2026-10-21`, `max_tokens 16000`, `output_config.effort` (`ANTHROPIC_EFFORT`, default `medium`), refusal handling |
| Downloadable narration | `POST /api/tts` → MP3/WAV bytes | OpenAI `/v1/audio/speech` (`OPENAI_TTS_MODEL`, default `gpt-4o-mini-tts`), 13 preset voices, ≤4000 chars, language/pace/style via `instructions`. Voices `el:<id>` go to ElevenLabs instead (MP3, see 0i) |
| Images | `POST /api/image` → base64 JPEG | `/v1/images/generations`; with character/scene references `/v1/images/edits` (`image[]`, ≤4 refs, signature-checked). `OPENAI_IMAGE_MODEL`, default `gpt-image-2`. Sizes 1024x1536 / 1536x1024 / 1024x1024, quality low/medium/high |
| Video (text→video, image→video) | `POST /api/video` → job id; `GET /api/video/status?id=`; `GET /api/video/content?id=` | `/v1/videos` multipart (`OPENAI_VIDEO_MODEL`, default `sora-2`), seconds 4/8/12, sizes 720x1280 / 1280x720, `input_reference` cropped client-side to the exact size |

Other changes: paid actions require a confirm dialog; client request IDs reject replays (409); per-instance rate limits (`RATE_LIMIT_*`); generated media stored in browser IndexedDB with download buttons; video jobs stored in the project and resumed after reload; projects keep full draft fields (mode code, duration, character, raw prompt, quality) and reopen into the form; v1 localStorage data migrates automatically (verified in the browser test); stricter backup validation with schema `version: 2`; delete for saved scripts; frontend split into `public/js/*.js` (bundled by `scripts/bundle.mjs`); connection panel in Settings.

**NOT verified live** (no keys and `api.openai.com` blocked in the build environment): every model ID default, real OpenAI/Claude responses, real image/audio/video output, prices, Sora content rules. Run `BRAHIM_LIVE_LOCAL=1 npm run smoke` (and `-- --video`) on the owner's machine with keys exported in the terminal, or test in the deployed site after adding secrets.

**To activate on the existing Site:** add `OPENAI_API_KEY` and/or `ANTHROPIC_API_KEY` as server secrets in the Sites project (`appgprj_6af0a9ca2838819190fa29c10d3c6440`), `npm run build`, deploy `dist/` through the Sites workflow without changing access. Set monthly spend limits in the OpenAI and Anthropic dashboards — in-app limits are best effort only.

Commands: `npm test` (13 mocked tests), `npm run check` (build + syntax), `npm run dev` (UI only, no provider calls), `BRAHIM_LIVE_LOCAL=1 npm run live` (real Worker on 127.0.0.1 with your exported keys).

Still open: multi-turn chat; a host-side durable budget (KV/D1) instead of per-instance limits; iPhone Safari check on the real site.

## 0b. Cross-device sync — 8 November 2026 (Claude, third session)

Opt-in per device (Settings → «تفعيل المزامنة على هذا الجهاز»). Requires two bindings on the host: Cloudflare **D1** as `DB` and **R2** as `MEDIA`. `.openai/hosting.json` now declares `"d1": "DB", "r2": "MEDIA"`. That schema comes from secondary reporting on Sites, not official docs: if a deploy rejects it, bind the storage through the Sites UI/workflow with those names. Without the bindings the server reports `sync.available: false` and the app works exactly as before.

- **Server** (`worker/sync.js`, inlined into the Worker by `scripts/build.mjs`): `GET /api/sync/status`, `GET /api/sync/pull?since=<rev>`, `POST /api/sync/push`, `PUT|GET|DELETE /api/assets/<uuid>`. Tables are created on first use. Every row is scoped to a SHA-256 of the authenticated user id. Last-writer-wins on the client `updatedAt`, with a per-owner increasing `rev` used as the pull cursor. Records over 800 KB are stored as R2 JSON. Media files are signature-checked and served with byte-range support (iPhone video). There is a quota (`SYNC_QUOTA_BYTES`, default 5 GB).
- **Client** (`public/js/06-sync.js`): change detection by hashing each record against its last synced version, so every existing edit path is covered. Tombstones for deletes. Auto sync 4 s after a save, when the page becomes visible, and every 60 s. Local media are uploaded once; media missing on a device load from `/api/assets/<id>`. A backup file is downloaded before the first sync, and on the first sync the cloud copy wins conflicts. Video jobs are polled only by the device that started them.
- **Limits:** whole-record last-writer-wins (two simultaneous edits of the same project: the later one stays). There is no offline queue beyond "push on next sync".
- **Verified with mocks only:** `scripts/sync.test.mjs` (8 tests, SQLite-backed D1 mock + in-memory R2) and a two-browser Playwright run (desktop + iPhone 13) through the built Worker. It covered a character with image, project, image, narration, video with range playback, and delete propagation. Not yet run on real D1/R2.

## 0c. Long narration — 8 November 2026 (Claude, fourth session)

The voice studio accepts up to 40,000 characters. The provider limit (4,000 per request) is unchanged on the server. The client (`public/js/025-audio.js` + `04-voice.js`) does the rest:

- Splits the text into parts of ≤3,800 characters, cutting at paragraph breaks first, then sentence ends (including `؟`), then commas or spaces.
- Requests the parts one by one. A progress bar shows the count, and a "stop after the current part" button is available.
- Joins the parts into one file:
  - MP3: raw audio frames only. ID3v2/ID3v1 tags and the Xing/Info/VBRI header frame are stripped so the player computes the full duration.
  - WAV: data chunks are concatenated with 300 ms of silence between parts and a new header. Streamed "unknown size" data chunks are handled.
- Finished parts stay in memory. After a failure or a stop, pressing generate again with the same text and settings requests only the missing parts, and the confirmation shows how many remain. Reloading the page drops them.
- The audio library shows the part count. The default `RATE_LIMIT_TTS` was raised to 30 per 10 minutes so an 11-part file fits.

Verified: `scripts/audio.test.mjs` (7 tests). Real ffmpeg MP3s (24 kHz mono CBR and 44.1 kHz stereo VBR) and WAVs were joined and checked with ffprobe: correct duration, 0 decode errors. A Playwright iPhone run on a mocked provider covered a 4-part text with a forced failure on part 2, then a resume that requested only the 3 missing parts and played the joined file. Not verified with real OpenAI audio: the joining assumes OpenAI returns standard MP3/WAV, which still needs a live check.

## 0d. API keys entered in the app — 8 November 2026 (Claude, fifth session)

The owner chose to add an in-app key field, because the Sites UI showed no place for secrets. It lives in Settings → «مفاتيح API», one card each for OpenAI and Claude.

- **Server** (`worker/keys.js`, inlined by the build):
  - Routes: `GET /api/keys` returns only the source and last 4 characters; `PUT|DELETE /api/keys/<provider>`; `POST /api/keys/<provider>/test` calls the free `/v1/models` endpoint, limited to 10 calls per 10 minutes.
  - Keys are stored in D1 table `provider_keys`, encrypted with AES-GCM using the owner and provider as additional data. The encryption key is derived from the `KEY_ENCRYPTION_SECRET` secret when set; otherwise a random 256-bit key is generated once and kept in R2 at `system/provider-key-master.bin`, separate from the D1 rows.
  - Writes require same-origin and a key-shaped value. Keys are scoped per owner.
  - `withStoredKeys()` fills in `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` for every other route, but only when no server secret exists: a hosting secret always wins.
- **Client** (`public/js/065-keys.js`): the password-type input is cleared after save and on page hide. The key is never stored in the browser and never shown again.
- **Requires** the same D1 (`DB`) + R2 (`MEDIA`) bindings as sync. Without them the field is disabled and explains why.
- **Security trade-off accepted by the owner:** anyone with access to both the D1 data and the R2 master key could decrypt the keys. Setting `KEY_ENCRYPTION_SECRET` as a hosting secret removes the R2 half of that risk.
- **Verified with mocks:** `scripts/keys.test.mjs` (9 tests: encryption at rest, no leaks through any route, precedence, owner scope, test endpoint, delete, wrong secret → "broken") and an iPhone Playwright run (save → test → generate an image with the saved key → delete; the key never appears in the page or localStorage).

## 0e. Story pipeline — 11 November 2026 (Claude, sixth session)

The target workflow from section 1 now exists as the «قصة كاملة» page. Before this it was only a description.

1. **Plan:** `POST /api/story/plan` sends `{provider, brand, idea, scenes 2–12, seconds 15–600, language, character?}` to GPT or Claude. A fixed storyboard prompt asks for JSON `{title, scenes:[{narration, imagePrompt, motionPrompt}]}` with the brand style and the character's fixed description repeated in every image prompt, and forbids logos, real people and on-screen text. The server extracts the JSON (tolerates code fences), validates and caps it, and returns 502 on malformed output. Shared text calls now go through `callTextModel()`.
2. **Scenes are ordinary projects** carrying `storyId`, `sceneIndex`, `narration` and `motionPrompt`, so image generation, video jobs and polling, outputs, sync and downloads are all reused. The story record (`db.stories`, synced as kind `story`) holds `sceneIds`, settings and the narration asset. Scene projects are hidden from «مشاريعي»; that page shows a count instead.
3. **Batch actions,** each behind one confirmation with counts and models, run sequentially with a stop button. Finished items are kept when a step fails.
   - Images: only for scenes without an image. The character photo is sent as a reference.
   - Videos: image-to-video from each scene's latest image, cropped to 720×1280 or 1280×720, using the scene's motion prompt plus "keep style".
   - Narration: all scene narrations through the long-narration path. The resume logic was refactored into `narrationJob()` / `generateNarration()` and is shared with the voice studio.
   - ZIP download: `script.txt`, `story.json`, `scene-NN.jpg|mp4`, `narration.mp3|wav`. Built with a dependency-free stored-ZIP writer (`public/js/026-zip.js`, CRC-32, UTF-8 names).
4. Scene text fields are editable inline. Edits update the prompt and are saved without re-rendering the cards, so typing focus is kept. Scenes can be regenerated, added or deleted individually.

Also: every prompt built in the scene workbench now ends with "No brand logos, real trademarks or on-screen text." Default rate limits are now image 20 and video 10 per 10 minutes, so a story fits in one batch.

**Verified with mocks:** 42 tests (new: ZIP readable by `unzip` with exact bytes and UTF-8 names; story plan validation and fence tolerance). An iPhone-size Playwright run covered: plan 3 scenes → edit a narration → 3 images → 3 videos polled to completion → narration → ZIP with 9 files, checked by `unzip -t`, with the edited narration inside → reload keeps the story. Earlier single-device and two-device sync runs still pass. **Not verified live:** real model output quality for the storyboard prompt, and video, which is still failing live; see PR #5's error details.

## 0f. Channel workflow: Radar → Content Factory → Publishing — 18 December 2026 (Claude, seventh session)

The owner asked for one place that runs the channel: find ideas from my channel and competitors, I approve one idea, the app writes the script, makes the images, voice, captions, thumbnail, titles and the final video, then publishes to my linked accounts. The app now opens on «⚡ مصنع المحتوى». The workflow is also written as a Claude Code skill: `.claude/skills/brahim-channel-workflow/SKILL.md` (repo root).

**1. «📡 رادار القناة» (`public/js/048-radar.js`, server `worker/youtube.js`)**
- `POST /api/youtube/channel {query, max 5–50}`: a channel URL, `@handle`, `UC…` id or a name. Returns channel stats and recent uploads with views, likes, comments, duration and a Short flag. Cost: 3 quota units, or 103 if the query is a name.
- `POST /api/youtube/search {q, days 7|30|90|365, duration, order, region?, language?}`: niche search with each video's channel size. Cost: about 102 units.
- Key: `YOUTUBE_API_KEY`, as a hosting secret or saved in Settings, where the test spends 1 unit. Quota is 10,000 units a day. Public data only: private analytics such as CTR and retention need Google OAuth and are not included.
- Outliers are computed in the browser: views ÷ the channel median, Shorts compared only with Shorts and long videos with long videos, a ratio only when there are at least 3 samples, plus views per day.
- The skill `ideas` receives up to 120 videos with references `V1…`. It returns patterns with evidence, exactly 10 new ideas (title, hook, angle, format, why now, `basedOn` refs, score) and a list of things to avoid. Refs are validated, and each card links to the source videos.
- Each idea can be: **approved and produced now** (opens a production with the brief filled in and runs the full chain after the cost confirmation), **approved for review first**, or rejected. The radar is one synced record (`kind: 'radar'`).

**2. «⚡ مصنع المحتوى» (`public/js/046-factory.js`, `0455-timeline.js`, `047-render.js`, server `worker/skills.js`)**

Skills run through `POST /api/skills/run {provider, skill, brief, context}`. They are the social-media skills distilled into fixed prompts with strict output validation:

| Step | What it does |
| --- | --- |
| `angles` | 3 angles and 8 hooks across mechanisms, scored with the hook-writer rubric |
| `script` | WATCH / Retention Ladder / CHAIN rules: scene 1 is the hook, on-screen text works on mute, loop or next-video ending, voice direction |
| images | scene images (existing `/api/image`, with the character reference) |
| videos | optional image→video per scene |
| voice | narration MP3, using the script's voice direction |
| captions | word timings from `POST /api/transcribe` (`whisper-1`, mp3/wav ≤17 MB), or estimated for free |
| `thumbnail` | CLICK framework, 3 concepts. The image is generated without text, then the headline is drawn on canvas |
| `publish` | per-platform package: YouTube title, description, chapters, tags; Shorts; TikTok; Instagram; Facebook; X; LinkedIn |
| `review` | AI preflight, plus deterministic checks of platform limits (`productionChecks`) |
| render | final video in the browser: canvas + MediaRecorder at 1080×1920 or 1920×1080 30 fps, Ken Burns, crossfades, burned captions, narration audio. Bitrate is lowered for long videos to stay under about 85 MB |

- Every step can be redone; steps that depend on it are cleared after a confirmation.
- Paid media steps ask for a confirmation with counts. Text-only steps don't, as in the rest of the app.
- ZIP export: script, hooks, images, videos, voice, SRT, thumbnail, per-platform texts, review and final video.
- Productions sync as `kind: 'production'`. Thumbnails and renders sync as assets; files over 95 MB stay on the device.

**3. Publishing** — this first version posted through Blotato. On 19 December 2026 the owner chose vidIQ instead: Blotato was removed (see §0g).

**Verified (mocks only):**
- 70 tests (`npm test`). New: `channel.test.mjs` (20) and `timeline.test.mjs` (8). They cover:
  - validation and key non-leakage, including a key echoed back by Blotato;
  - quota and error mapping;
  - presigned upload, owner-scoped assets, post target building, status;
  - sync of the new kinds;
  - captions, timeline, outliers and the radar signal text.
- A Playwright run (430×932) through the real Worker and UI, with OpenAI, YouTube and Blotato mocked, covered: radar (my channel, a competitor, a search) → ideas → «موافقة وإنتاج كامل» → all 9 steps → a 17 s 1080×1920 render with audio (checked with ffprobe; frames show the images, on-screen text and timed captions) → 3 accounts → one confirmation → 3 posts with the correct targets → statuses shown.
- An ESLint `no-undef` pass on the bundled app is clean.

**NOT verified live:**
- Real model output for the new skills, and image, voice and Whisper output. The OpenAI key in this environment was rejected (401).
- The YouTube Data API: no key.
- Blotato: its subscription was expired when checked.
- iPhone Safari rendering (AudioContext + MediaRecorder H.264).

Headless Chromium recorded **VP9/Opus inside MP4**. The app now stores the codec and warns before publishing to TikTok, Instagram or Facebook when it is not H.264. Safari and Chrome with proprietary codecs record H.264.

**To activate:**
Superseded by §0g «To activate».

## 0g. Origins Drawn autopilot — 19 December 2026 (Claude, eighth session)

What the owner asked for (18–19 December):
- The channel is **Origins Drawn**: money psychology, in English, for a US audience. It publishes long videos and Shorts on YouTube, plus TikTok and Instagram (not Facebook yet).
- Long videos are animation, about 9 minutes. vidIQ outliers in the niche ran 8:39–14:16, and 8:00+ allows mid-roll ads, so the default is 540 s (band 8:30–10:00).
- Never ask which voice: always the same one.
- Editing should look human-made. Music and sound effects must never hurt the voice.
- Quality checks run before the final video, then his approval.
- Every video ends with a question or a share prompt.
- The channel learns from its own numbers. Each long video gives 3–4 Shorts that point back to it.
- Publishing goes through **vidIQ**. Blotato is removed.
- Everything must be easy, in one app.

**Channel profile** «⚙️ ملف القناة» (`public/js/0458-channel.js`, `CHANNEL_DEFAULTS` and `normalizeChannel` in `01-core.js`, synced as `kind: 'channel'`)
- Set once:
  - brand, character, language;
  - writer: Claude by default; the form falls back to the writer that has a key (`writerFor`);
  - audience;
  - the locked voice `ash` and its voice style;
  - image quality;
  - lengths: long 540 s, short 45 s;
  - platforms;
  - music mode, level, mood and library track;
  - sound effects;
  - captions in long videos;
  - posting hour and time zone: 18:00 New York;
  - Shorts per long video: 0–4, default 3;
  - the learned rules.
- The factory form and approved radar ideas take every default from it. The voice changes only there, after a confirmation.

**Engagement question**
- The `script` skill returns `engagement {question, onScreen, pinnedComment}`. The server adds the question to the last scene's narration when it is missing.
- The `publish` skill ends captions and descriptions with it and writes the pinned comment.
- The render shows an end card (the question and a share line) when the question is spoken.
- The review and `productionChecks` check that it is there.

**Mix step** «الموسيقى والمؤثرات» (`public/js/0456-mix.js`, pure DSP, runs in the browser)
- Voice chain: high-pass at 80 Hz, −2 dB at 250 Hz, +2 dB presence, gentle compression.
- Music bed: the library track or a generated ambient bed for the mood. It sits 20 LU under the voice (normal level), is ducked under speech and rises in pauses.
- Sound effects: an impact on the hook, whooshes on scene changes, pops on labels, a riser into the end card.
- Master: normalized to −14 LUFS (BS.1770 with gating), sample peaks at most −1.5 dBFS.
- Formats:
  - long videos: mono 32 kHz, with an 8 s clean tail for the YouTube end screen;
  - Shorts: stereo 44.1 kHz.
- Output: one WAV asset.
- Checks: loudness within ±1 LU, peak at most −1 dBFS, voice at least 15 dB above the music during speech.

**Music library** (in the profile)
- Upload an MP3 or WAV of at most 30 MB. It is analysed for length, loudness, clipping and silence.
- Record its source, licence, allowed platforms and attribution.
- It can be used only after the owner confirms the right to use it on every platform of the channel. Changing the licence clears that confirmation.
- The attribution is added to every published text.

**Edit engine** (`0457-plan.js` `buildEditPlan`, `047-render.js` `renderComposition`)
- Shots are cut on word and sentence starts: about 2.8 s in Shorts and 5.5 s in long videos.
- Eight camera moves on each still. Varied transitions: fade, whip, zoom, dip and cut.
- Overlays: paper-style labels, kinetic word captions (Shorts, and long videos when enabled), chapter lower-thirds, the end card, film grain and a vignette.
- 9:16 reframing of 16:9 pictures over a blurred copy.
- Bitrate keeps long renders under 270 MB and Shorts under 80 MB.

**Quality check** step (`qualityChecks`)
- File present, and the mix checks.
- The render uses the master mix.
- Resolution.
- Codec: Instagram needs H.264, so another codec fails; YouTube and TikTok accept VP9, so it only warns. This covers where the Shorts will go too.
- File size against vidIQ's 299 MB URL upload limit.
- Duration against the audio, ±1.5 s.
- Dropped frames (above 4% fails) and near-black frames.
- Thumbnail, the AI review verdict, the platform checks, and dropped frames in the Shorts.

**Approval** «موافقتك قبل النشر»
- Allowed only when the QC has no failure and the Shorts are done.
- It is tied to the exact render and Short files: a new render clears it.

**Shorts from long videos** (step «مقاطع Shorts», skill `clips`)
1. The timed transcript goes to the skill, which picks the strongest moments that stand alone.
2. Each is snapped to whole sentences: 15–60 s, no overlap.
3. Each is rendered 9:16, with its hook as a title card and an end card that points to the full video.

**Learning loop** (radar «📈 أداء فيديوهاتي والدروس»)
- `POST /api/youtube/videos {ids ≤50}` costs 1 unit. It reads the numbers of published videos: the links pasted under each production, plus «تحليل قناتي».
- It refreshes when the radar opens, at most every 12 hours. Snapshots are kept on each production.
- «استخراج الدروس» runs the skill `learn` and needs at least 3 videos. It writes `db.channel.learnings.rules` (≤1200 characters, editable in the profile).
- Every new brief sends these rules to the idea, script and packaging skills.

**Publishing through vidIQ** (`049-publish.js`; `buildVidiqKit` and `kitProblems` in `0457-plan.js`)
- vidIQ has no API the app can call. The app builds a kit, and Claude publishes it with the owner's vidIQ connection.
- After approval the owner chooses:
  - platforms, which Shorts, and times (suggested 18:00 New York, one Short a day after the video);
  - YouTube privacy, and the "altered or synthetic content" answer;
  - TikTok privacy, comments, music-usage confirmation and AI label;
  - Instagram AI label.
- None of these owner choices is preselected, and the kit is blocked until they are made. Account ids are never written: Claude reads them from vidIQ.
- The kit ZIP holds `vidiq-publish.json`, `CLAUDE-MESSAGE.txt`, `README.md`, the SRT, the video, the thumbnail and the Shorts.
- Claude's procedure is in `.claude/skills/brahim-channel-workflow/SKILL.md` §7. Published links are pasted back under the production for the learning loop.
- **Blotato removed:**
  - `worker/publish.js` and `/api/publish/*` are deleted.
  - A stored Blotato key is listed in Settings as legacy and can only be deleted (any other request returns 410).
  - The old post history stays readable.

**Verified with mocks**
- 79 tests (`npm test`; new `plan.test.mjs` and `mix.test.mjs`). They cover:
  - the edit plan, Shorts snapping, posting slots across the clock change, the kit and its blocking rules, the QC, the learning rows;
  - BS.1770 (the −9.03 LUFS reference), the master at −14 LUFS with the music at least 15 dB under the voice, the WAV header, the licence checks;
  - the legacy-key and `/api/youtube/videos` routes.
- A Playwright run (430×932, real Worker and UI, OpenAI and YouTube mocked) covered:
  1. A long production. Mix at −14.00 LUFS, voice 22.9 dB over the music, 10 effects. A 1920×1080 render using the master, then the QC.
  2. One 1080×1920 Short, then approval.
  3. The kit: the video to YouTube, the Short to YouTube and TikTok, with the chosen settings. Instagram is blocked for a VP9 file.
  4. A pasted link, the performance numbers and the learned rules.
  5. A Short from a radar idea: stereo 44.1 kHz at −14.00 LUFS, 1080×1920, then its kit.
  6. The music library: upload, licence gate, then a library mix at −14.00 LUFS with the voice 22.8 dB above the music.

**Not verified live**
- Real model output, images, voice and Whisper: the OpenAI key here returns 401.
- The YouTube API: no key.
- Publishing a real kit with vidIQ.
- Rendering in iPhone Safari.

**To activate**
1. Keys, as hosting secrets or in the Settings cards:
   - `ANTHROPIC_API_KEY` for the writer. Without it, the app uses OpenAI for text.
   - `OPENAI_API_KEY` for images, voice and Whisper.
   - `YOUTUBE_API_KEY` for the radar and the numbers.
2. `npm run build`, then deploy `dist/` through the existing Sites workflow.
3. On the iPhone:
   1. Check «⚙️ ملف القناة» once.
   2. Approve an idea.
   3. After the QC, press «موافق».
   4. Choose YouTube «خاص» for the first video.
   5. Download the kit.
   6. In a Claude chat that has vidIQ, attach the files and paste the message.

## 0h. Hosting on Cloudflare without ChatGPT Sites — 20 December 2026 (Claude, ninth session)

The owner could not update the Site through ChatGPT and asked to run the app from Claude without ChatGPT.

**Why not inside Claude itself.** A Claude artifact page cannot hold the app:
- its content security policy blocks fetches to other hosts;
- remote images and audio do not load (only `data:` and `blob:`);
- vidIQ, the only media provider reachable from a page, returns hosted URLs.

So images, voice and the render could never get their bytes. The Worker is already in Cloudflare format, so it now also runs on the owner's own free Cloudflare account.

**Owner sign-in** (`worker/auth.js`, enabled by `AUTH_MODE=password`):
- `oai-authenticated-user-id` is ignored in this mode.
- The owner signs in with `OWNER_PASSWORD`, a Worker secret the owner sets in the Cloudflare dashboard, 10 characters or more.
- Session cookie `__Host-bs_session`:
  - HMAC-signed and valid 30 days;
  - flags HttpOnly, Secure, SameSite=Lax;
  - its key depends on `KEY_ENCRYPTION_SECRET` and on the password, so changing the password signs out every device.
- Without a valid session, `/` shows the sign-in page, and `app.js` and every `/api/` route answer 401.
- Login protections:
  - same origin only;
  - 8 failures per address in 15 minutes, then 429 (per Worker instance);
  - constant-time comparison.
- Without the password or the secret, nothing opens (fail closed).
- Any value of `AUTH_MODE`, even a mistyped one, or an `OWNER_PASSWORD` secret alone, turns owner sign-in on (fail closed).
- Sites mode (no `AUTH_MODE` and no `OWNER_PASSWORD`) is unchanged.

**Claude connector (remote MCP, `worker/mcp.js`, 20 December 2026).** The owner asked, from another Claude chat, to use the studio from Claude.
- Address to add in Claude (Settings → Connectors → Add custom connector): `https://brahim-studio.brahimamzil980.workers.dev/mcp`. Settings in the app shows it too, with the number of active connections and a «قطع ربط Claude» (disconnect) button.
- Only in owner sign-in mode with `OWNER_PASSWORD` set and D1 bound; otherwise every path answers 404.
- OAuth 2.1 served by the Worker:
  - discovery at `/.well-known/oauth-protected-resource[/mcp]` and `/.well-known/oauth-authorization-server`, and a 401 with `resource_metadata` on `/mcp`;
  - `/oauth/register` (DCR, public clients): stateless, the client_id is a signed list of redirect URIs; only `https://claude.ai|claude.com/api/mcp/auth_callback` and Claude Code's loopback `http://localhost|127.0.0.1:<any port>/callback` are accepted;
  - `/oauth/authorize`: the owner signs in with the app password, then approves on a consent page (frame-denied, same-origin POST) that names the return host;
  - `/oauth/token`: S256 PKCE, one-time codes (5 min), access 1 h, refresh 30 days rotating, `invalid_grant` on reuse.
  - Codes and tokens are stored only as an HMAC keyed by `KEY_ENCRYPTION_SECRET` and the password, so a new `OWNER_PASSWORD` disconnects Claude.
- `/mcp`: Streamable HTTP, JSON responses, protocol versions 2025-11-25 down to 2024-11-05. Tools call the same route handlers as the app, with the saved keys and the same rate limits:
  - free: `studio_status`, `youtube_channel`, `youtube_search`, `youtube_video_stats`;
  - paid (marked not read-only, description says PAID, so Claude asks first): `run_content_skill`, `write_text`, `generate_image` (returns the JPEG; not saved in the app).
  - Not exposed: voice, video, transcription; the projects saved in the browser are not reachable.
- First real try from Claude failed with «طلب مرفوض / Origin not allowed»: the consent page sent `Referrer-Policy: no-referrer`, so the browser posted the approval with `Origin: null`. Fixed: OAuth pages use `same-origin`, and an `Origin: null` POST is accepted only with the browser-set `Sec-Fetch-Site: same-origin`. A real Chromium run (Playwright) of sign-in → consent → redirect → token → initialize now passes against local workerd.
- Verified: `scripts/mcp.test.mjs` (11 tests), and the full flow (register, sign-in, consent, token, code reuse refused, initialize, tools/list, studio_status, refresh, disconnect) on a local `wrangler dev` (workerd + local D1). Deployed. Connected from Claude by the owner at about 21:12 UTC on 20 December 2026 (one active grant in D1); the free `studio_status` tool, called from a Claude session, answered with OpenAI and YouTube configured.

**Keys.** Keys saved in the app are stored in D1, encrypted with a key derived from `KEY_ENCRYPTION_SECRET`. R2 is no longer required for that; sync stays off without R2.

**Deploy:** `CLOUDFLARE_API_TOKEN=… npm run deploy:cloudflare` (`scripts/deploy-cloudflare.mjs`). The script:
1. builds the app;
2. creates the D1 database `brahim-studio` if missing;
3. writes `dist/wrangler.json`;
4. deploys with wrangler 4.176.0;
5. sets `KEY_ENCRYPTION_SECRET` to a random value if missing, never printed;
6. reports whether `OWNER_PASSWORD` is set.

A new account may first need a workers.dev subdomain.

**Verified:**
- `npm test`, 98 tests, including `scripts/auth.test.mjs` and `scripts/mcp.test.mjs`;
- `wrangler deploy --dry-run`;
- a local `wrangler dev` (workerd) run:
  - sign-in page served, `app.js` 401, wrong password 401;
  - the right password sets the cookie, then status, `app.js` and `/api/keys` open, with storage on.

**Deployed (20 December 2026):** https://brahim-studio.brahimamzil980.workers.dev on the owner's account.

Checked through the Cloudflare API:
- `AUTH_MODE=password`;
- D1 `DB` → `brahim-studio`;
- secret `KEY_ENCRYPTION_SECRET` set;
- workers.dev enabled.

`OWNER_PASSWORD` was added by the owner as a Secret in the dashboard at 19:41 UTC on 20 December 2026 (version `9467953f`, live at 100%), checked by name through the API, never by value. The owner then signed in on the live site (reported by him at 19:44 UTC); sign-in was not tried from the session.

**Dashboard incident (20 December 2026).** While adding the password in the dashboard, the owner typed it into the value of the plain variable `AUTH_MODE` and also edited `KEY_ENCRYPTION_SECRET`.
- Effect: `AUTH_MODE` was no longer `password`, so the Worker fell back to Sites mode and trusted the forgeable `oai-authenticated-user-id` header. Nothing was stored (D1 held no tables), so no data or key was exposed.
- Fixed the same day:
  - redeployed, so `AUTH_MODE=password` again;
  - `KEY_ENCRYPTION_SECRET` replaced with a fresh random value;
  - `passwordMode` changed so that any `AUTH_MODE` value, or an `OWNER_PASSWORD` alone, keeps sign-in on; a test covers it.
- That typed password now sits in plain text in the Worker's version history (two dashboard versions). The owner was told not to use it: he should choose a new one when adding `OWNER_PASSWORD`, and change it wherever else he uses it.
- Never repeat that value anywhere.

To redeploy, `CLOUDFLARE_ACCOUNT_ID` must be set: the token is account-scoped.

The page itself was not fetched from the session, because its network does not allow workers.dev.

## 0i. ElevenLabs narration — 21 December 2026 (Claude, tenth session)

The owner said yes to a second speech provider for better voices. ElevenLabs narration now sits beside OpenAI.

How it works:
- The voice decides the provider. ElevenLabs voices are written `el:<voice_id>`, so the channel voice stays one string everywhere (profile, brief, production, story, voice studio).
- `POST /api/tts` with an `el:` voice calls `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128` with the `xi-api-key` header.
  - Model: `ELEVENLABS_TTS_MODEL`, default `eleven_multilingual_v2` (the most stable on long narration; 10,000 chars, en/ar/fr). `eleven_v3` also works (5,000 chars). `eleven_v4` is only on the Text to Dialogue API and is not used.
  - MP3 only. The pace maps to `voice_settings.speed` (0.9 / 1 / 1.1). The OpenAI style notes are not sent: the voice keeps its own delivery.
  - The 4,000-char part size and the client's split-and-merge path are unchanged.
  - Known refusals get their own message: `quota_exceeded` (429), `missing_permissions`, `detected_unusual_activity` (free-tier use blocked from hosting IPs), `voice_not_found`.
- `GET /api/ai/status` has `media.elevenlabs {configured, provider, model, voices, formats:['mp3'], maxChars}`.
- Keys: `elevenlabs` in `KEY_PROVIDERS` (`ELEVENLABS_API_KEY`, `sk_…` or 32 hex). The free test lists `/v1/models`; a `missing_permissions` answer still counts as a valid key, because narration only needs «Text to Speech». Error details from ElevenLabs (`{detail:{status,message}}`) are scrubbed of keys.
- The channel voice: Claude picked ElevenLabs' default voice **Brian** (`nPczCjzI2devNBz1zQrb`, deep, calm American narrator). It is a default voice, so it works through the API on every plan. Library voices may need a paid plan for API use.
  - The profile offers it with one button once the key is saved («استعمله كصوت القناة», then the usual confirm). Nothing switches by itself; existing productions keep their voice.
  - Until then the channel voice stays `ash` (OpenAI).
- UI: grouped voice lists (OpenAI / ElevenLabs) in the voice studio and story page, WAV disabled for ElevenLabs voices, a Settings key card and status row.

Verified: 101/101 tests, including mocked ElevenLabs requests, refusals and key tests. Headless browser on the local preview: the channel profile shows Brian and switches to it; the voice studio groups voices, forces MP3 and enables generation; no page errors.

Deployed on 21 December 2026 (version `d192f0ab`, 100%). Checked through the Cloudflare API: `AUTH_MODE=password`, D1, both secrets kept, and the live code holds the ElevenLabs route and key card.

Not verified: a real ElevenLabs MP3. The owner has not saved an ElevenLabs key in the app yet. The first real file after he saves one is the proof.

## 0j. Silent final video — 21 December 2026 (Claude, tenth session)

The owner reported that his first finished video (the $20 Ultimatum Short) had no sound at all. QC had not noticed: it checked the master mix, never the audio inside the recorded file.

Changes:
- Render (`047-render.js`):
  - the audio source also goes to the speakers through a muted gain, because some browsers (Safari) only run the audio graph that reaches the hardware output;
  - `navigator.audioSession.type = 'playback'` where it exists, so the iPhone ringer switch does not mute Web Audio;
  - after recording, `fileAudioLevel(blob)` decodes the file's own audio (8 kHz mono, loudest 1 s RMS). Below −60 dBFS the render is refused with a clear message and nothing is saved. If the browser cannot read the file's audio, it returns null.
- QC measures the saved file again (this also catches older silent renders). The new check «الصوت داخل الملف» fails a silent file and warns when it cannot be read.
- A production keeps the voice it was made with. Before approval, a notice under the title offers «استعمال صوت القناة لهذا الفيديو»: it clears voice and the steps built on it, then «⚡ إنتاج كامل» makes them again.
- The paid prompt names ElevenLabs when its characters are used.

Verified:
- 102/102 tests.
- Headless Chromium: an MP4 recorded with sound measured −13.5 dB; a silent recording was caught as silent.
- The per-video voice switch works on the local preview.

Follow-up the same evening: the owner rendered in **Chrome on a computer**, where headless Chromium records sound fine. So the Safari theory does not explain it. The real cause is still unknown; real Chrome records H.264+AAC, which headless Chromium cannot test. Added a guard:
- Before the first render of a page, `pickAudibleRecorderType()` records 1.2 s of a quiet tone (never sent to the speakers) in each supported format, in order: H.264+AAC, H.264+Opus, then WebM. It keeps the first format whose file really carries sound, and remembers formats that recorded silence.
- If a full render still comes out silent, its format is marked silent and the next run tries the next one.
- Tested in headless Chromium: the first format is picked in about 1.3 s; a simulated silent format is skipped.
- H.264+Opus passes the H.264 check, but Instagram may prefer AAC audio. It is only a fallback.

Owner report (21 December 2026, after version `65b5743c`): the re-rendered video in his Chrome has sound. His ElevenLabs account is on the paid Starter plan, so the free-tier block does not apply. Which voice that render used was not confirmed from the session.

Not verified: Safari and iPhone.

Usability fix (same evening): the open production is not remembered across reloads. After reopening the app, the owner pressed «⚡ إنتاج كامل» on an empty form and got "write the video idea". The factory now opens the latest unpublished production by itself, once per page load, so «إنتاج جديد» still clears the form. With productions present, the empty-idea message points to «إنتاجاتك». Checked in headless Chromium.

## 0k. Lost production list, file recovery, database backup — 21 December 2026 (late)

The owner reported «لا توجد إنتاجات بعد» on the computer and Chrome where he made the first video. Chrome's site settings still showed the site using MBs, so the IndexedDB files survived while the production list (localStorage `brahim-studio-v1`) did not. Nothing in the code deletes productions. The most likely cause is localStorage being full: before this change `save()` only showed a toast and the session lived in memory, so closing the tab lost everything saved after the quota was hit. Character and project reference images are stored there as data URLs. Not confirmed.

Changes:
- Database backup:
  - `save()` stamps `db.savedAt` and copies the whole database into the asset store as record `__db_backup__` (800 ms debounce; written at once when localStorage fails, and flushed when the tab is hidden).
  - At start-up, `adoptNewerBackup()` (07-settings.js) takes that copy when it is newer than what localStorage held (`loadedSavedAt`). Backup writes wait until this check is done.
  - When localStorage is full, saving no longer fails while IndexedDB exists.
- Recovery (`071-recover.js`):
  - Settings → «ملفات محفوظة في هذا المتصفح» lists every file in the asset store, final videos first, with play and download.
  - The factory list shows a notice and a button when a final video's production is missing.
- Settings storage line now shows how much of the ~5 MB localStorage the app uses.

Verified in headless Chromium: an orphan render is listed, plays and downloads. A production created while localStorage throws QuotaExceededError survives a reload.

Not recoverable: script, captions, titles and the production record itself, if they were only in localStorage. `clearStep('render')` (also run by the voice switch) deletes the render file by design, so a final video removed that way is gone.

## 1. Product intent and user context

- Product name: **Brahim Studio** (temporary working name, not a final branding decision).
- Live site: https://brahim-creative-studio.brahimamzil980.chatgpt.site
- Main use: create and organize images, image-to-video and text-to-video work, character references, narration, and AI writing in one private workspace.
- Main device: iPhone. Make the interface mobile-friendly, touch-friendly, and responsive.
- UI language: Arabic / RTL. English content generation is especially important for the creator brands below; Arabic and French narration are also offered.
- Visual direction: dark charcoal backgrounds, green accents, rounded workspace cards, desktop sidebar and compact navigation on mobile.
- Final desired workflow: idea → GPT/Claude script → scenes and prompts → reference-based images → animation/video → downloadable narration → organized project/results.
- This final workflow is a target, not a description of current end-to-end capability.

### Brand context

**Origins Drawn:** English finance, money psychology, and consumer psychology stories. Recurring protagonist Drew: messy dark brown hair, expressive round face, navy hoodie, black stick limbs. Hand-drawn black ink, cream paper, cross-hatching, subtle watercolor accents. Rich backgrounds, meaningful objects, supporting characters, and expressive action; avoid visually empty scenes. Use original reference images when provided. The code only contains a textual Drew description, NOT his original reference image.

**Little Hearts:** warm English family stories. Preserve established family character designs when original references are supplied. No original Little Hearts character images are bundled.

## 2. Current implementation status

| Feature | Current behavior | Remaining work |
| --- | --- | --- |
| Private access | Deployed as an owner-private ChatGPT Site | Preserve audience and authentication |
| Scene workbench | Select image / image-to-video / text-to-video, brand, character, ratio, and duration; prepare prompt | Actual media-provider calls |
| Character references | Add name, fixed description, optional local image; delete character | Cloud persistence, multiple references, robust validation |
| Projects | Save prepared prompt and reference; view list, open prompt, delete | Editable full project state, generated output assets, scene timeline |
| Image upload | FileReader data URL, maximum 2,000,000 bytes per selected image | Validate actual MIME/decoded media; durable blob storage |
| Backup | Export JSON and restore with overwrite confirmation | Full versioned schema validation and migrations |
| Voice studio | Text, language, device voice, speech speed, play/stop preview | Professional TTS provider and downloadable MP3/WAV |
| Voice script storage | Save/open text and settings; download TXT | Delete/edit library entries, cloud sync |
| AI writing UI | OpenAI / Claude selector, task, brand, prompt, result area, transfer answer to scene/voice | Provision secrets and verify real requests |
| AI writing server | Real HTTP implementations for OpenAI Responses API and Claude Messages API | Live credentials, live output tests, spending controls |
| Full conversation | Not implemented; each request is independent | Optional persisted multi-turn history |
| Image/video generation | NOT connected | Provider selection, API integration, async jobs, output handling |
| MP3 generation | NOT connected | Server TTS and audio download |
| Cross-device sync | NOT implemented | Database plus media/object storage |

Do not confuse browser speech preview with an exported audio file. Device voices vary; the test browser had no voices available.

## 3. Source code and architecture

The attached ZIP is the current editable source snapshot of commit:
`4b884be39cbd4be3b4dd83bb943cdcda73f32bc8`.

The original working checkout was `/workspace/sites/brahim-studio`; this path will not exist in your own environment. Unzip into your own workspace.

| File | Purpose |
| --- | --- |
| `public/index.html` | Single-page Arabic UI with inline CSS; sections for scenes, assistant, voice, characters, projects, settings |
| `public/app.js` | Vanilla client JS; local data management, UI, speechSynthesis preview, AI requests |
| `worker/index.js` | Cloudflare-compatible Worker fetch handler, API routes, embedded static-asset responses |
| `scripts/build.mjs` | Reads HTML/JS, embeds them as constants in Worker build; copies hosting manifest |
| `scripts/dev.mjs` | Local UI preview server; deliberately disables real provider writes |
| `scripts/api.test.mjs` | Five Node tests using mocked provider responses |
| `package.json` | ESM package, no third-party dependencies; dev/build/test scripts |
| `.env.example` | Environment variable NAMES and model defaults only; no real keys |
| `.openai/hosting.json` | Existing ChatGPT Sites project binding; no `static` field because it is now server-backed |

Build output is `dist/server/index.js` and `dist/.openai/hosting.json`. Edit `public/` and `worker/`, then rebuild. Do not edit the generated output as source.

Build embeds `HTML` and `APP_JS` constants above Worker code. Importing `worker/index.js` directly only works for API tests; static responses require the built module.

### Commands

```bash
npm run dev
npm test
npm run build
node --check public/app.js
node --check dist/server/index.js
```

Local preview defaults to `127.0.0.1:4173`, or `PORT` if supplied. No dependency installation is needed for the current source.

IMPORTANT: `scripts/dev.mjs` serves UI and the unconfigured provider status. It inserts a local-preview identity only for that status route, passes an empty environment, and refuses other `/api/` requests. It neither loads `.env` nor runs live generation. Creating `.env` alone will NOT enable live API calls in this preview. Use an authenticated Worker runtime adapter for real local integration tests; keep the preview identity behavior out of production.

## 4. Existing deployment

- Host: ChatGPT Sites, server-backed Cloudflare Worker format.
- Existing project ID: `appgprj_6af0a9ca2838819190fa29c10d3c6440`.
- Latest deployment at handoff: version 3, confirmed successful by hosting service.
- Access: owner-private, custom access with owner only.
- Source repository is managed by Sites; its credentials are temporary and are NOT in the archive.
- No OpenAI or Anthropic secret was configured at the last environment inspection.

If continuing in the same Sites environment, reuse the existing project ID and follow its authenticated source/publishing workflow. Do not create a duplicate Site or change sharing simply to deploy. The ZIP alone does not grant permission or credentials to push to the existing host.

If moving to another host, prepare the migration explicitly. Replace the Sites binding appropriately and implement real authentication for that host BEFORE enabling paid provider routes. The identity header described below is trusted only behind the Sites authentication boundary; checking an arbitrary incoming header on an exposed Worker is NOT authentication.

## 5. AI server contract

### `GET /api/ai/status`

Requires trusted authenticated visitor identity. Returns:

```json
{
  "providers": {
    "openai": {"configured": false, "model": "gpt-6-astra"},
    "anthropic": {"configured": false, "model": "claude-sonnet-5-5"}
  }
}
```

`configured` means a corresponding secret exists, not that credentials, credit, model permissions, or network access have been verified. UI intentionally labels this distinction.

### `POST /api/ai/generate`

Requires authenticated identity, same-origin `Origin`, and JSON content type.

```json
{
  "provider": "openai",
  "task": "script",
  "brand": "Origins Drawn",
  "prompt": "Write a 45-second English story about Drew getting a raise."
}
```

Allowed provider: `openai`, `anthropic`.
Allowed task: `script`, `prompt`, `narration`, `general`.
Allowed brand: `Origins Drawn`, `Little Hearts`, `مشروع شخصي`.
Prompt limit: 12,000 JavaScript string characters. Request body limit: 60,000 bytes.

Success:

```json
{"text":"Provider response text","provider":"OpenAI","model":"configured-model","truncated":false}
```

Errors use `{"error":"Arabic error message"}`. Implemented responses include 400, 401, 403, 404, 405, 415, 429, 502, 503, and 504. Errors do not echo raw provider messages or keys.

### Provider implementation

**OpenAI:** POST `https://api.openai.com/v1/responses`; Bearer auth; body includes `model`, `instructions`, `input`, `max_output_tokens: 3000`, `store: false`. Extracts message content with `type: output_text`.

**Claude:** POST `https://api.anthropic.com/v1/messages`; Bearer auth; `anthropic-version: 2026-10-21`; body includes `model`, `system`, one user message, `max_tokens: 3000`. Extracts content blocks with `type: text`.

Both requests use a 60-second timeout. The client disables repeat submission while awaiting a response. No automatic retry is performed. A timeout can leave upstream billing/completion uncertain.

These are the exact current implementation choices, not promises of account access. Before activation, verify current provider documentation, authentication/version requirements, model availability, and account permissions. Model defaults are configurable; do not hard-code assumptions about the newest or cheapest model.

Environment variables:

```text
OPENAI_API_KEY       secret, required for OpenAI
ANTHROPIC_API_KEY    secret, required for Claude
OPENAI_MODEL        optional server override
ANTHROPIC_MODEL     optional server override
```

Only use server-side secret storage. Never place real keys in browser JS, HTML, localStorage, source control, exported backups, URLs, logs, or chat. The `.env.example` file is documentation only, not a provisioned integration.

OpenAI Developers was suggested in ChatGPT and became available after installation. The API credential setup workflow had NOT yet been executed. Follow that environment's secure key-provisioning process when available; do not assume the installed plugin means an API key or credits exist.

This connects provider APIs, not the user's existing ChatGPT/Claude conversation history. It does not implement OAuth linking to those consumer accounts.

Official implementation references consulted:
- https://developers.openai.com/api/docs/quickstart
- https://developers.openai.com/api/reference/resources/responses/methods/create
- https://platform.claude.com/docs/en/api/messages/create

## 6. Data model and persistence

Browser key: `brahim-studio-v1`.

```ts
type Database = {
  characters: Array<{
    id: string;
    name: string;
    description: string;
    image: string; // optional data URL represented by empty string when absent
  }>;
  projects: Array<{
    id: string;
    title: string;
    brand: string;
    mode: string; // Arabic UI label
    ratio: string;
    text: string; // prepared full prompt
    reference: string; // data URL or empty string
  }>;
  voiceScripts?: Array<{
    id: string;
    title: string;
    text: string;
    language: string; // en / ar / fr
    rate: string; // 0.85 / 1 / 1.15
    voice: string; // device-specific voiceURI
  }>;
};
```

New IDs use `crypto.randomUUID()`. Character seed: Drew text description only. Browser storage is local to the origin, browser, and device. The ZIP does not contain user records or uploaded reference pictures. Back up via the app before domain changes, storage migrations, or clearing browser data.

The project stores the prepared prompt and one chosen reference, but not a fully structured scene draft. Duration, character ID, and original raw scene prompt are not stored in dedicated fields. Opening a project shows its prompt/reference without restoring every original form control.

AI answers are held in memory only; the UI can copy or transfer them to scene/narration fields. They are not a persistent conversation or automatically saved generation history.

## 7. Verification completed and limits

Completed before handoff:
- JS syntax checks and Worker build.
- Five Node API tests passed: unauthenticated rejection; origin/provider validation; unconfigured status and no secret exposure; request routing/parsing for BOTH providers with mock responses; sanitized provider failures and no automatic replay.
- UI checked in browser: prepared project and fixed Drew description; saving a voice script; AI selector and explicit unconfigured states for OpenAI and Claude.
- All three app versions deployed successfully.

NOT verified:
- Real OpenAI or Anthropic request, credentials, model permissions, billing, or response quality.
- Hosted paid API calls as the signed-in owner.
- Speech playback: test browser had no voices. iPhone playback remains to be verified.
- Image/video/MP3 generation: no implementation exists yet.
- Full mobile browser workflow, backup migration, cross-device persistence, generated-asset download reliability.

Mocked API tests and successful deployment are not evidence that a provider integration is live.

## 8. Known cleanup and reliability work

1. Format and split the compact frontend and Worker code into maintainable modules without breaking behavior.
2. Strengthen backup import: validate IDs, types, lengths, arrays, all project fields, voiceScripts, and total size. Add schema versioning. Current validation is partial.
3. Replace the delayed voice-list refresh after import with an explicit awaited state update.
4. Validate image MIME and decoded file content; current client size check does not validate real media content.
5. Preserve all draft fields when reopening/editing a project; store duration and character relation explicitly.
6. Add server-side rate limits, spending controls, durable idempotency/job tracking before enabling real paid generation. Disabling the button is not durable duplicate protection.
7. Add persistent draft/history and support deliberate multi-turn conversations only if useful.
8. Clarify 401/403 auth UI and provide the host's supported sign-in flow.
9. Keep owner-private access; the server currently relies on Sites to supply trusted `oai-authenticated-user-id`. Never trust a self-supplied identity header after moving hosts.
10. Separate text-only assistant context from image-aware generation: currently no uploaded references or local character records are sent to GPT/Claude. Only prompt, task, brand, and fixed server instructions are sent.
11. The available voice rates and voiceURI are device-specific. Handle missing stored voices gracefully.
12. Audit current generated-media and settings copy as features become connected. Never leave “connected” labels based on placeholder data.

## 9. Recommended implementation order

### Priority 1 — activate real writing

Provision OpenAI and/or Anthropic secrets through a secure supported flow. Verify current model IDs and provider API contracts. Add spending controls and real authenticated smoke tests. Keep response errors actionable. Preserve provider selection and send-to-scene/send-to-voice behavior.

### Priority 2 — downloadable narration

Add a server-side TTS provider with actual audio output, character/length limits, language/voice options, job/result state, audio player and MP3/WAV download. Clearly distinguish this from free device speech preview. Show any provider charge before an intentional paid action when appropriate. Use only preset or authorized voices.

### Priority 3 — images and video

Choose supported providers with available APIs. Implement image generation and reference-conditioned generation first, then image-to-video/text-to-video. Discover each provider's actual model schema, prices, duration and ratio limits. Add durable job IDs, progress/status polling, errors, output URLs, retries that do not duplicate billing, and downloads. Never use a browser connector token as an app API secret.

### Priority 4 — persistence and complete projects

Introduce a database and object storage so iPhone and desktop share projects and assets. Migrate existing localStorage safely and preserve a backup. Use ownership checks on every record and asset. Build scene lists, reusable character references, and an exportable project package.

### Priority 5 — polish

Verify iPhone Safari, RTL layout, touch navigation, downloads, accessibility labels, editing, recovery, and network failure behavior. Keep private tool scope; avoid unnecessary billing/public-SaaS work.

## 10. Acceptance criteria for the next deliverable

- Existing app opens privately and existing local drafts are preserved.
- A real authenticated text request succeeds with each provider that has been provisioned; unconfigured providers are clearly marked.
- One narration script produces an actual playable downloadable audio file when TTS is connected.
- One image and one short video can be generated and downloaded when the corresponding providers are connected.
- Missing credentials, quota errors, timeouts, and failed jobs have honest statuses without fabricated outputs or silent retries.
- No secrets in browser code or backups; paid operations require deliberate user action.
- Report exactly which live flows were tested, which were mocked, and which still require user setup.
