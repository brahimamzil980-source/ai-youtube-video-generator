// Channel profile (set once: the brief of every new production starts from it) and the
// music library (tracks the owner has the right to use, checked before each mix).

const TIME_ZONES = [['America/New_York', 'New York (ET)'], ['America/Chicago', 'Chicago (CT)'], ['America/Los_Angeles', 'Los Angeles (PT)'], ['Europe/London', 'London'], ['Africa/Casablanca', 'الدار البيضاء']];
const MUSIC_MIMES = { 'audio/mpeg': 'audio/mpeg', 'audio/mp3': 'audio/mpeg', 'audio/wav': 'audio/wav', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav' };
const MUSIC_MAX_BYTES = 30_000_000;
let musicBusy = false;

function touchChannel() {
  db.channel.updatedAt = Date.now();
  save();
}

function channelField(labelText, control) {
  const wrap = node('div');
  const l = node('label', labelText);
  wrap.append(l, control);
  return wrap;
}

function channelSelect(values, current, onChange) {
  const s = node('select');
  values.forEach(([v, t]) => s.add(new Option(t, String(v))));
  s.value = String(current);
  s.onchange = () => onChange(s.value);
  return s;
}

function channelCheck(labelText, checked, onChange) {
  const l = node('label', null, 'chip');
  const c = node('input');
  c.type = 'checkbox';
  c.checked = !!checked;
  c.onchange = () => onChange(c.checked);
  l.append(c, document.createTextNode(labelText));
  return l;
}

function channelText(value, max, onChange, { area = false, dir = 'auto', placeholder = '' } = {}) {
  const t = node(area ? 'textarea' : 'input');
  t.dir = dir;
  t.maxLength = max;
  t.value = value || '';
  t.placeholder = placeholder;
  t.onchange = () => onChange(t.value.trim());
  return t;
}

function renderChannelPanel() {
  const box = $('fchannelbody');
  if (!box) return;
  const ch = db.channel;
  const set = (fn, rerender = true) => (v) => { fn(v); touchChannel(); if (rerender) renderChannelPanel(); fillFactoryForm(); };
  box.replaceChildren();
  box.append(node('p', 'هذه الإعدادات ثابتة لكل فيديو جديد: لا يسألك المصنع عنها كل مرة. تغييرها لا يغيّر الإنتاجات الموجودة.', 'hint'));

  const r1 = node('div', null, 'row');
  r1.append(channelField('اسم القناة', channelSelect([['Origins Drawn', 'Origins Drawn'], ['Little Hearts', 'Little Hearts'], ['مشروع شخصي', 'مشروع شخصي']], ch.brand, set((v) => (ch.brand = v)))));
  r1.append(channelField('الشخصية', channelSelect([['', 'بدون'], ...db.characters.map((c) => [c.id, c.name])], ch.characterId, set((v) => (ch.characterId = v)))));
  box.append(r1);
  const r2 = node('div', null, 'row');
  r2.append(channelField('لغة الفيديوهات', channelSelect([['en', 'English'], ['ar', 'العربية'], ['fr', 'Français']], ch.language, set((v) => (ch.language = v)))));
  r2.append(channelField('الكاتب', channelSelect([['anthropic', 'Claude'], ['openai', 'OpenAI']], ch.provider, set((v) => (ch.provider = v)))));
  box.append(r2);
  box.append(channelField('الجمهور', channelText(ch.audience, 500, set((v) => (ch.audience = v || CHANNEL_DEFAULTS.audience), false), { area: true })));

  // One narrator for every video.
  const voices = voiceOptions().map((o) => [o.value, o.name + ' — ' + VOICE_PROVIDERS[o.group]]);
  if (!voices.some(([v]) => v === ch.voice)) voices.unshift([ch.voice, voiceLabel(ch.voice)]);
  const changeVoice = (v) => {
    if (v !== ch.voice && !confirm('تغيير صوت القناة إلى ' + voiceLabel(v) + '؟ الجمهور يتعود على صوت واحد؛ الفيديوهات القادمة فقط ستتغير.')) return renderChannelPanel();
    set((x) => (ch.voice = x))(v);
    const prod = currentProduction();
    if (prod) renderVoiceSwitch(prod);
  };
  const r3 = node('div', null, 'row');
  r3.append(channelField('صوت القناة (ثابت)', channelSelect(voices, ch.voice, changeVoice)));
  r3.append(channelField('جودة الصور', channelSelect([['low', 'منخفضة'], ['medium', 'متوسطة'], ['high', 'عالية']], ch.quality, set((v) => (ch.quality = v)))));
  box.append(r3);
  box.append(channelField('أسلوب الأداء الصوتي (ثابت)', channelText(ch.voiceStyle, 450, set((v) => (ch.voiceStyle = v || CHANNEL_DEFAULTS.voiceStyle), false), { area: true, dir: 'ltr' })));
  // The ElevenLabs narrator chosen for the channel: Brian, a deep, calm American narrator.
  const eleven = providerStatus?.media?.elevenlabs;
  const elVoice = eleven?.voices?.[0];
  if (isElevenVoice(ch.voice)) {
    box.append(node('p', 'صوت ElevenLabs يحتفظ بأدائه الطبيعي: «أسلوب الأداء» أعلاه يُطبَّق على أصوات OpenAI فقط.' + (eleven?.configured ? '' : ' ⚠ مفتاح ElevenLabs غير موجود الآن: خطوة الصوت ستتوقف حتى تضيفه.'), 'hint'));
  } else if (elVoice && eleven.configured) {
    const tip = node('p', '🎙️ ElevenLabs مفعّل. الصوت المختار لقناتك: ' + elVoice.name + ' (' + elVoice.note + '). ', 'hint');
    tip.append(button('استعمله كصوت القناة', () => changeVoice(elVoice.id)));
    box.append(tip);
  } else if (elVoice) {
    box.append(node('p', '🎙️ لصوت أكثر طبيعية: أضف مفتاح ElevenLabs من «الاتصال والبيانات»، ثم يظهر هنا صوت ' + elVoice.name + ' المختار لقناتك.', 'hint'));
  }

  // Lengths and platforms.
  const r4 = node('div', null, 'row');
  r4.append(channelField('مدة الفيديو الطويل', channelSelect(FACTORY_DURATIONS.long, ch.longSeconds, set((v) => (ch.longSeconds = Number(v))))));
  r4.append(channelField('مدة الفيديو القصير', channelSelect(FACTORY_DURATIONS.short, ch.shortSeconds, set((v) => (ch.shortSeconds = Number(v))))));
  box.append(r4);
  box.append(node('p', 'الطويل: 9 دقائق (8:30–10:00) هو المقترح لقناتك — أطول من 8 دقائق لإعلانات المنتصف، وفي مدى الفيديوهات الناجحة في مجالك (8:39–14:16 حسب vidIQ).', 'hint'));
  const plats = node('div', null, 'chips');
  for (const p of ['shorts', 'tiktok', 'instagram']) {
    plats.append(channelCheck('القصير على ' + FACTORY_PLATFORM_LABELS[p], ch.shortPlatforms.includes(p), set((on) => (ch.shortPlatforms = on ? [...new Set([...ch.shortPlatforms, p])] : ch.shortPlatforms.filter((x) => x !== p)))));
  }
  box.append(node('label', 'المنصات (الطويل: YouTube)'), plats);

  // Sound.
  box.append(node('h4', '🎵 الموسيقى والمؤثرات'));
  const r5 = node('div', null, 'row');
  r5.append(channelField('الموسيقى', channelSelect([['auto', 'مولّدة في التطبيق (بدون مشاكل حقوق)'], ['library', 'من مكتبتي'], ['off', 'بدون موسيقى']], ch.music.mode, set((v) => (ch.music.mode = v)))));
  r5.append(channelField('مستواها تحت الصوت', channelSelect([['low', 'منخفضة'], ['normal', 'عادية'], ['high', 'أعلى']], ch.music.level, set((v) => (ch.music.level = v)))));
  box.append(r5);
  if (ch.music.mode === 'auto') box.append(channelField('الإحساس', channelSelect(Object.entries(MOOD_LABELS), ch.music.mood, set((v) => (ch.music.mood = v)))));
  if (ch.music.mode === 'library') {
    box.append(channelField('الموسيقى المختارة', channelSelect([['', db.music.length ? 'اختر…' : 'المكتبة فارغة: أضف موسيقى أسفله'], ...db.music.map((t) => [t.id, t.name + (musicChecks(t, ch.shortPlatforms.concat(ch.longPlatforms)).some((c) => c.status === 'fail') ? ' ⚠' : ' ✓')])], ch.music.trackId, set((v) => (ch.music.trackId = v)))));
  }
  const chips = node('div', null, 'chips');
  chips.append(channelCheck('مؤثرات صوتية (انتقالات، ظهور النص، النهاية)', ch.sfx, set((v) => (ch.sfx = v))));
  chips.append(channelCheck('ترجمة مكتوبة داخل الفيديو الطويل', ch.longCaptions, set((v) => (ch.longCaptions = v))));
  box.append(chips);
  box.append(node('p', 'الميكساج: الصوت دائمًا في المقدمة (الموسيقى أخفض منه بـ 15 dB على الأقل أثناء الكلام)، والقوة −14 LUFS كما تطلب يوتيوب وتيك توك وإنستغرام. الفيديو القصير دائمًا بترجمة كلمة بكلمة.', 'hint'));

  // Publishing time and Shorts.
  box.append(node('h4', '🗓 النشر والمقاطع'));
  const r6 = node('div', null, 'row');
  r6.append(channelField('ساعة النشر المقترحة', channelSelect(Array.from({ length: 24 }, (_, h) => [h, String(h).padStart(2, '0') + ':00']), ch.postHour, set((v) => (ch.postHour = Number(v))))));
  r6.append(channelField('بتوقيت', channelSelect(TIME_ZONES, ch.timeZone, set((v) => (ch.timeZone = v)))));
  box.append(r6);
  const r7 = node('div', null, 'row');
  r7.append(channelField('مقاطع Shorts من كل فيديو طويل', channelSelect([[0, 'بدون'], [1, '1'], [2, '2'], [3, '3'], [4, '4']], ch.clips.enabled ? ch.clips.count : 0, set((v) => { ch.clips.enabled = Number(v) > 0; if (Number(v) > 0) ch.clips.count = Number(v); }))));
  box.append(r7);

  // What the learning loop found.
  box.append(node('h4', '🧠 دروس القناة'));
  box.append(node('p', ch.learnings.at ? 'آخر تحديث: ' + new Date(ch.learnings.at).toLocaleString('ar-MA') + '. هذه القواعد تُرسل مع كل فكرة وسكريبت جديد. يمكنك تعديلها أو لصق قواعد من Claude.' : 'لا توجد دروس بعد: استخرجها من «رادار القناة» بعد نشر بعض الفيديوهات، أو الصقها هنا.', 'hint'));
  if (ch.learnings.summary) { const p = node('p', ch.learnings.summary, 'hint'); p.dir = 'auto'; box.append(p); }
  box.append(channelText(ch.learnings.rules, 2500, set((v) => { ch.learnings.rules = v; ch.learnings.at = Date.now(); }, false), { area: true, dir: 'ltr', placeholder: '- Open with a specific number and a personal stake.\n- Keep long videos 8:30–10:00.' }));

  renderMusicLibrary(box);
}

// ---- Music library ---------------------------------------------------------------------

async function addMusicFile(file) {
  const mime = MUSIC_MIMES[file.type] || (/\.mp3$/i.test(file.name) ? 'audio/mpeg' : /\.wav$/i.test(file.name) ? 'audio/wav' : null);
  if (!mime) throw Error('الصيغ المقبولة: MP3 أو WAV.');
  if (file.size > MUSIC_MAX_BYTES) throw Error('الملف أكبر من 30 MB.');
  const blob = new Blob([await file.arrayBuffer()], { type: mime });
  const channels = await decodeAt(blob, 44100, 2).catch(() => { throw Error('تعذر قراءة الملف كصوت.'); });
  const analysis = analyzeTrack(channels, 44100);
  if (!Number.isFinite(analysis.lufs)) throw Error('الملف صامت.');
  const record = await putAsset(blob, { kind: 'audio', model: 'music-upload' });
  const track = normalizeTrack({ id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, '').slice(0, 200), assetId: record.id, mime, size: blob.size, source: 'yt-audio-library', license: 'no-attribution', allowed: [], attribution: '', moods: [], confirmedAt: null, analysis: { duration: analysis.duration, lufs: analysis.lufs, peakDb: analysis.peakDb, clippedRatio: analysis.clippedRatio, leadingSilence: analysis.leadingSilence }, createdAt: new Date().toISOString() });
  db.music.push(track);
  save();
  return track;
}

function renderMusicLibrary(box) {
  box.append(node('h4', '🎼 مكتبة الموسيقى'));
  box.append(node('p', 'أضف موسيقى لديك حق استعمالها (مثلًا من YouTube Audio Library). لا تُستعمل أي موسيقى قبل أن تؤكد رخصتها والمنصات التي تغطيها: تيك توك وإنستغرام قد يكتمان فيديو بموسيقى غير مرخصة.', 'hint'));
  const input = node('input');
  input.type = 'file';
  input.accept = 'audio/mpeg,audio/wav,.mp3,.wav';
  input.disabled = musicBusy;
  input.onchange = async () => {
    const f = input.files[0];
    if (!f) return;
    musicBusy = true;
    renderChannelPanel();
    try {
      const t = await addMusicFile(f);
      toast('أُضيفت «' + t.name + '». أكمل معلومات الرخصة ثم أكّدها.');
    } catch (e) {
      toast(e.message);
    } finally {
      musicBusy = false;
      renderChannelPanel();
    }
  };
  box.append(input);
  const platforms = [...new Set([...db.channel.shortPlatforms, ...db.channel.longPlatforms].map((p) => (p === 'shorts' ? 'youtube' : p)))];
  for (const t of db.music) {
    const card = node('div', null, 'hookcard');
    const changed = (fn, keepConfirm = false) => (v) => { fn(v); if (!keepConfirm) t.confirmedAt = null; touchChannel(); renderChannelPanel(); };
    card.append(node('strong', t.name), node('p', (t.analysis ? clock(t.analysis.duration) + ' · ' + t.analysis.lufs.toFixed(1) + ' LUFS · ذروة ' + t.analysis.peakDb.toFixed(1) + ' dB' : ''), 'hint'));
    const audio = node('audio');
    audio.controls = true;
    audio.preload = 'none';
    assetUrl(t.assetId).then((u) => { if (u) audio.src = u; });
    card.append(audio);
    card.append(channelField('الاسم', channelText(t.name, 200, changed((v) => (t.name = v || t.name), true))));
    const row = node('div', null, 'row');
    row.append(channelField('المصدر', channelSelect(Object.entries(MUSIC_SOURCES), t.source, changed((v) => (t.source = v)))));
    row.append(channelField('الرخصة', channelSelect(Object.entries(MUSIC_LICENSES), t.license, changed((v) => (t.license = v)))));
    card.append(row);
    const allowed = node('div', null, 'chips');
    for (const p of ['youtube', 'tiktok', 'instagram']) allowed.append(channelCheck('مسموحة على ' + FACTORY_PLATFORM_LABELS[p === 'youtube' ? 'youtube' : p].replace(' (طويل)', ''), t.allowed.includes(p), changed((on) => (t.allowed = on ? [...new Set([...t.allowed, p])] : t.allowed.filter((x) => x !== p)))));
    card.append(allowed);
    if (t.license === 'attribution') card.append(channelField('نص ذكر المصدر (يُضاف للوصف)', channelText(t.attribution, 500, changed((v) => (t.attribution = v), true), { dir: 'ltr', placeholder: 'Track Name by Artist — License' })));
    const moods = node('div', null, 'chips');
    for (const [m, label] of Object.entries(MOOD_LABELS)) moods.append(channelCheck(label, t.moods.includes(m), changed((on) => (t.moods = on ? [...new Set([...t.moods, m])] : t.moods.filter((x) => x !== m)), true)));
    card.append(moods);
    card.append(channelCheck('أؤكد أن لدي حق استعمال هذه الموسيقى على المنصات المحددة', !!t.confirmedAt, (on) => { t.confirmedAt = on ? new Date().toISOString() : null; touchChannel(); renderChannelPanel(); }));
    const checks = musicChecks(t, platforms);
    card.append(checksList(checks));
    const actions = node('div', null, 'actions');
    if (!(db.channel.music.mode === 'library' && db.channel.music.trackId === t.id)) {
      const use = button('استعمالها للقناة', () => { db.channel.music.mode = 'library'; db.channel.music.trackId = t.id; touchChannel(); renderChannelPanel(); });
      use.disabled = checks.some((c) => c.status === 'fail');
      actions.append(use);
    } else actions.append(node('span', '✓ موسيقى القناة', 'pill'));
    actions.append(button('حذف', async () => {
      if (!confirm('حذف «' + t.name + '» من المكتبة؟')) return;
      db.music = db.music.filter((x) => x.id !== t.id);
      if (db.channel.music.trackId === t.id) { db.channel.music.trackId = ''; db.channel.music.mode = 'auto'; }
      touchChannel();
      await forgetAsset(t.assetId);
      renderChannelPanel();
    }));
    card.append(actions);
    box.append(card);
  }
}

onStatus(() => { if (!$('factory').classList.contains('hidden')) renderChannelPanel(); });
