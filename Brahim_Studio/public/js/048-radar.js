// Channel radar: my channel, competitors and niche searches (public YouTube data),
// outlier maths, and AI ideas grounded in that data. Approving an idea opens it in the
// Content Factory and, on request, produces it end to end.

let radarBusy = false;
const MAX_COMPETITORS = 8;

function radarSave() {
  db.radar.updatedAt = Date.now();
  save();
}

function radarStatusText() {
  const yt = providerStatus?.research?.youtube;
  if (!providerStatus) return 'تعذر التحقق من الاتصال.';
  return yt?.configured ? '● YouTube Data API مهيّأ (الحصة اليومية ' + yt.dailyQuota + ' وحدة؛ تحليل قناة ≈ 3 وحدات، والبحث 100 وحدة).' : '○ أضف مفتاح YouTube Data API في «الاتصال والبيانات» لتفعيل الرادار.';
}

function videoRow(v, extra) {
  const row = node('div', null, 'vrow');
  const img = node('img');
  img.loading = 'lazy';
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  if (v.thumb) img.src = v.thumb;
  const info = node('div');
  const a = node('a', v.title);
  a.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.id);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.dir = 'auto';
  const meta = node('small');
  meta.append(
    ...(v.ratio != null ? [node('span', v.ratio + '× ', 'ratio')] : []),
    document.createTextNode(compact(v.views) + ' مشاهدة · ' + compact(v.perDay ?? Math.round(v.views / ageDays(v))) + '/يوم · ' + (v.short ? 'قصير' : clock(v.seconds)) + ' · منذ ' + Math.round(ageDays(v)) + ' يوم' + (extra ? ' · ' + extra : '')),
  );
  info.append(a, meta);
  row.append(img, info);
  return row;
}

function renderMine() {
  const box = $('rmineview');
  box.replaceChildren();
  const mine = db.radar.mine;
  if (!mine?.channel) return box.append(node('p', 'لم تُربط قناة بعد.', 'hint'));
  const c = mine.channel;
  const scored = scoreVideos(mine.videos);
  box.append(node('p', c.title + ' · ' + compact(c.subscribers) + ' مشترك · ' + compact(c.videos) + ' فيديو · ' + compact(c.views) + ' مشاهدة · تحديث ' + new Date(mine.fetchedAt).toLocaleDateString(), 'hint'));
  const shorts = scored.filter((v) => v.short);
  const longs = scored.filter((v) => !v.short);
  box.append(node('p', 'الوسيط: القصيرة ' + compact(median(shorts.map((v) => v.views))) + ' (' + shorts.length + ' فيديو) · الطويلة ' + compact(median(longs.map((v) => v.views))) + ' (' + longs.length + ' فيديو)' + (scored.length < 6 ? ' · العينة صغيرة: لا تستنتج الكثير بعد.' : ''), 'hint'));
  const best = outliers(scored, 1.5).slice(0, 5);
  if (best.length) {
    box.append(node('h4', 'فيديوهاتك التي تفوقت على متوسطك'));
    best.forEach((v) => box.append(videoRow(v)));
  }
  const details = node('details');
  details.append(node('summary', 'آخر ' + scored.length + ' فيديو'));
  scored.forEach((v) => details.append(videoRow(v)));
  box.append(details);
}

function renderCompetitors() {
  const list = $('rcomplist');
  list.replaceChildren();
  db.radar.competitors.forEach((c, i) => {
    const row = node('div', null, 'storyitem');
    const info = node('div');
    info.append(node('strong', c.channel?.title || c.query), node('small', c.channel ? ' · ' + compact(c.channel.subscribers) + ' مشترك · ' + (c.videos?.length || 0) + ' فيديو' : c.error ? ' · ' + c.error : ' · لم يُحمّل بعد'));
    row.append(info, button('حذف', () => { db.radar.competitors.splice(i, 1); radarSave(); renderRadar(); }));
    list.append(row);
  });
  const box = $('rcompview');
  box.replaceChildren();
  const all = [];
  for (const c of db.radar.competitors) if (c.videos?.length) outliers(scoreVideos(c.videos), 2).forEach((v) => all.push(v));
  if (!all.length) return box.append(node('p', db.radar.competitors.some((c) => c.videos) ? 'لا توجد فيديوهات تتجاوز ضعف متوسط قناتها في البيانات الحالية.' : 'لا توجد بيانات منافسين بعد.', 'hint'));
  box.append(node('p', 'فيديوهات حققت ضعف متوسط قناتها على الأقل (القصيرة تقارن بالقصيرة، والطويلة بالطويلة):', 'hint'));
  all.sort((a, b) => b.ratio - a.ratio).slice(0, 15).forEach((v) => box.append(videoRow(v, v.channelTitle)));
}

function renderSearches() {
  const box = $('rsearchview');
  box.replaceChildren();
  const s = db.radar.searches[0];
  if (!s) return box.append(node('p', 'لا يوجد بحث بعد.', 'hint'));
  box.append(node('p', '«' + s.q + '» · آخر ' + s.days + ' يوم · مرتبة حسب المشاهدات اليومية' + (db.radar.searches.length > 1 ? ' · ' + (db.radar.searches.length - 1) + ' بحث سابق محفوظ' : ''), 'hint'));
  s.videos.map((v) => ({ ...v, perDay: Math.round(v.views / ageDays(v)), ratio: null })).sort((a, b) => b.perDay - a.perDay).slice(0, 15)
    .forEach((v) => box.append(videoRow(v, v.channelTitle + (v.channelSubscribers != null ? ' (' + compact(v.channelSubscribers) + ' مشترك)' : ''))));
}

function refLinks(refs, ids) {
  const wrap = node('small');
  ids.forEach((id, i) => {
    const ref = refs[id];
    if (!ref) return;
    const a = node('a', id + ': ' + ref.title.slice(0, 50) + ' (' + compact(ref.views) + ')');
    a.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(ref.id);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    if (i) wrap.append(document.createTextNode(' · '));
    wrap.append(a);
  });
  return wrap;
}

function renderIdeas() {
  const box = $('rideasview');
  box.replaceChildren();
  const ideas = db.radar.ideas;
  if (!ideas) return box.append(node('p', 'لا توجد أفكار بعد. اجمع البيانات ثم اضغط «اقترح أفكارًا».', 'hint'));
  if (ideas.data.summary) box.append(node('p', ideas.data.summary));
  if (ideas.data.patterns.length) {
    const details = node('details');
    details.append(node('summary', 'الأنماط الناجحة (' + ideas.data.patterns.length + ')'));
    ideas.data.patterns.forEach((p) => {
      const d = node('div', null, 'hookcard');
      d.append(node('strong', p.pattern), node('p', p.why, 'hint'), refLinks(ideas.refs, p.evidence));
      details.append(d);
    });
    box.append(details);
  }
  ideas.data.ideas.forEach((idea, i) => {
    const decision = ideas.decisions[i];
    const card = node('div', null, 'ideacard' + (decision?.status === 'approved' ? ' approved' : decision?.status === 'rejected' ? ' rejected' : ''));
    const h = node('h3', idea.title);
    h.dir = 'auto';
    card.append(node('small', (idea.format === 'short' ? 'قصير' : 'طويل') + ' · ' + idea.score + '/10'), h);
    if (idea.hook) { const q = node('p', '«' + idea.hook + '»'); q.dir = 'auto'; card.append(q); }
    card.append(node('p', idea.angle, 'hint'));
    if (idea.whyNow) card.append(node('p', 'لماذا الآن: ' + idea.whyNow, 'hint'));
    if (idea.basedOn.length) card.append(refLinks(ideas.refs, idea.basedOn));
    const actions = node('div', null, 'actions');
    if (decision?.status === 'approved') {
      const prod = db.productions.find((p) => p.id === decision.productionId);
      actions.append(node('span', '✓ موافَق عليها', 'pill'), prod ? button('فتح في المصنع', () => { go('factory'); openProduction(prod); }) : node('small', 'الإنتاج حُذف'));
    } else {
      const now = button('✓ موافقة وإنتاج كامل', () => approveIdea(i, true), 'primary');
      const later = button('✓ موافقة (أراجع أولًا)', () => approveIdea(i, false));
      const no = button(decision?.status === 'rejected' ? 'مرفوضة' : '✗ رفض', () => { ideas.decisions[i] = { status: 'rejected' }; radarSave(); renderIdeas(); });
      [now, later, no].forEach((b) => (b.disabled = radarBusy || factoryBusy));
      actions.append(now, later, no);
    }
    card.append(actions);
    box.append(card);
  });
  if (ideas.data.avoid.length) {
    box.append(node('h4', 'تجنّب'));
    ideas.data.avoid.forEach((a) => box.append(node('p', '• ' + a, 'hint')));
  }
  box.append(node('p', 'اقترحها ' + ideas.provider + ' (' + ideas.model + ') في ' + new Date(ideas.createdAt).toLocaleString() + '. الأفكار مبنية على بيانات عامة، وليست وعدًا بمشاهدات.', 'hint'));
}

function renderRadar() {
  const r = db.radar;
  $('rconnection').textContent = radarStatusText();
  if (document.activeElement !== $('rniche')) $('rniche').value = r.niche || '';
  if (document.activeElement !== $('rmine')) $('rmine').value = r.mine?.query || $('rmine').value;
  for (const [id, key] of [['rbrand', 'brand'], ['rlang', 'language'], ['rformat', 'format'], ['rprovider', 'provider']]) if (r.settings[key]) $(id).value = r.settings[key];
  if (!r.settings.provider) $('rprovider').value = db.channel.provider;
  $('rprovider').value = writerFor($('rprovider').value);
  const ready = !!providerStatus?.research?.youtube?.configured;
  ['rminefetch', 'rcompfetch', 'rsearch'].forEach((id) => ($(id).disabled = radarBusy || !ready));
  $('rcompadd').disabled = radarBusy;
  $('rideas').disabled = radarBusy;
  $('rperfrefresh').disabled = radarBusy || !ready;
  $('rlearn').disabled = radarBusy;
  renderIdeas();
  renderPerformance();
  renderMine();
  renderCompetitors();
  renderSearches();
}

async function withRadarBusy(fn) {
  if (radarBusy) return;
  radarBusy = true;
  renderRadar();
  try {
    await fn();
  } catch (e) {
    $('rstatus').textContent = e.message;
  } finally {
    radarBusy = false;
    renderRadar();
  }
}

$('rniche').onchange = () => { db.radar.niche = $('rniche').value.trim(); radarSave(); };
for (const [id, key] of [['rbrand', 'brand'], ['rlang', 'language'], ['rformat', 'format'], ['rprovider', 'provider']]) {
  $(id).onchange = () => { db.radar.settings[key] = $(id).value; radarSave(); };
}

$('rminefetch').onclick = () => withRadarBusy(async () => {
  const query = $('rmine').value.trim();
  if (!query) throw Error('اكتب رابط قناتك أو @handle.');
  $('rstatus').textContent = 'جارٍ تحليل قناتك…';
  const data = await api('/api/youtube/channel', { query, max: 30 });
  db.radar.mine = { query, channel: data.channel, videos: data.videos, fetchedAt: data.fetchedAt };
  radarSave();
  $('rstatus').textContent = 'تم تحليل ' + data.videos.length + ' فيديو من «' + data.channel.title + '» (' + data.units + ' وحدة من الحصة).';
});

$('rcompadd').onclick = () => {
  const query = $('rcomp').value.trim();
  if (!query) return toast('اكتب رابط قناة المنافس أو @handle.');
  if (db.radar.competitors.length >= MAX_COMPETITORS) return toast('الحد ' + MAX_COMPETITORS + ' منافسين. احذف واحدًا أولًا.');
  if (db.radar.competitors.some((c) => c.query.toLowerCase() === query.toLowerCase())) return toast('هذا المنافس مضاف.');
  db.radar.competitors.push({ query, channel: null, videos: null, fetchedAt: null });
  $('rcomp').value = '';
  radarSave();
  renderRadar();
};

$('rcompfetch').onclick = () => withRadarBusy(async () => {
  if (!db.radar.competitors.length) throw Error('أضف منافسًا واحدًا على الأقل.');
  let units = 0;
  for (const [i, c] of db.radar.competitors.entries()) {
    $('rstatus').textContent = 'تحميل المنافس ' + (i + 1) + ' من ' + db.radar.competitors.length + '…';
    try {
      const data = await api('/api/youtube/channel', { query: c.query, max: 20 });
      Object.assign(c, { channel: data.channel, videos: data.videos, fetchedAt: data.fetchedAt, error: null });
      units += data.units;
    } catch (e) {
      c.error = e.message;
    }
    radarSave();
  }
  $('rstatus').textContent = 'تم تحديث المنافسين (' + units + ' وحدة من الحصة).';
});

$('rsearch').onclick = () => withRadarBusy(async () => {
  const q = $('rq').value.trim();
  if (!q) throw Error('اكتب كلمات البحث.');
  $('rstatus').textContent = 'جارٍ البحث…';
  const days = Number($('rdays').value);
  const data = await api('/api/youtube/search', { q, days, duration: $('rduration').value, order: 'viewCount', language: $('rlang').value });
  db.radar.searches = [{ q, days, duration: $('rduration').value, videos: data.videos, fetchedAt: data.fetchedAt }, ...db.radar.searches].slice(0, 3);
  radarSave();
  $('rstatus').textContent = 'وُجد ' + data.videos.length + ' فيديو (' + data.units + ' وحدة من الحصة).';
});

function radarBrief(format, { learnings = true } = {}) {
  const s = db.radar.settings;
  const ch = db.channel;
  const brand = s.brand || ch.brand;
  return {
    idea: (db.radar.niche || 'A YouTube channel in the niche shown by this data.').slice(0, 6000),
    brand, format, seconds: channelSeconds(format), language: s.language || ch.language, goal: 'reach',
    platforms: channelPlatforms(format).length ? channelPlatforms(format) : format === 'short' ? ['shorts'] : ['youtube'],
    audience: brand === ch.brand ? ch.audience.slice(0, 500) : null, character: null,
    learnings: learnings && brand === ch.brand && ch.learnings.rules ? ch.learnings.rules.slice(0, 2500) : null,
  };
}

// ---- Performance of my published videos, and what to learn from it ------------------

const PERF_REFRESH_MS = 12 * 3600 * 1000;

// YouTube ids of published productions and their Shorts.
function publishedIds() {
  const out = [];
  for (const prod of db.productions) {
    if (prod.published?.youtube?.videoId) out.push(prod.published.youtube.videoId);
    for (const c of prod.clips || []) if (c.published?.youtube?.videoId) out.push(c.published.youtube.videoId);
  }
  return [...new Set(out)].slice(0, 50);
}

// My videos: the channel's latest uploads, refreshed by the numbers of published ones.
function myVideos() {
  const byId = new Map((db.radar.mine?.videos || []).map((v) => [v.id, v]));
  for (const v of db.radar.perf?.videos || []) byId.set(v.id, { ...byId.get(v.id), ...v });
  return [...byId.values()];
}

async function refreshPerformance({ quiet = false } = {}) {
  const ids = publishedIds();
  if (!ids.length) { if (!quiet) throw Error('لا توجد روابط يوتيوب منشورة بعد: الصقها في الإنتاج («روابط النشر»).'); return; }
  const data = await api('/api/youtube/videos', { ids });
  const at = data.fetchedAt || new Date().toISOString();
  db.radar.perf = { videos: data.videos, at };
  const byId = new Map(data.videos.map((v) => [v.id, v]));
  const snap = (holder, id) => {
    const v = byId.get(id);
    if (!v) return;
    holder.stats = [...(holder.stats || []), { at, views: v.views, likes: v.likes, comments: v.comments }].slice(-60);
  };
  for (const prod of db.productions) {
    if (prod.published?.youtube?.videoId) snap(prod, prod.published.youtube.videoId);
    for (const c of prod.clips || []) if (c.published?.youtube?.videoId) snap(c, c.published.youtube.videoId);
  }
  radarSave();
  if (!quiet) $('rstatus').textContent = 'تم تحديث أرقام ' + data.videos.length + ' فيديو (' + data.units + ' وحدة).';
}

function renderPerformance() {
  const box = $('rperfview');
  box.replaceChildren();
  const rows = performanceRows(db.productions, myVideos());
  const l = db.channel.learnings;
  if (!rows.length) box.append(node('p', 'بعد النشر، الصق روابط يوتيوب في الإنتاج (قسم «روابط النشر»)، أو حلّل قناتك أعلاه.', 'hint'));
  else {
    box.append(node('p', rows.length + ' فيديو' + (db.radar.perf?.at ? ' · آخر تحديث ' + new Date(db.radar.perf.at).toLocaleString('ar-MA') : '') + ' · النسبة مقارنة بوسيط القناة لنفس الشكل.', 'hint'));
    const details = node('details');
    details.open = rows.length <= 8;
    details.append(node('summary', 'الأرقام'));
    rows.slice(0, 40).forEach((r) => details.append(videoRow({ ...r, thumb: null }, (r.productionId ? 'من المصنع · ' : '') + compact(r.likes) + ' إعجاب · ' + compact(r.comments) + ' تعليق')));
    box.append(details);
  }
  if (l.data) {
    const d = l.data;
    const card = node('div', null, 'hookcard');
    card.append(node('strong', '🧠 الدروس (' + new Date(l.at).toLocaleDateString('ar-MA') + ')'));
    if (d.summary) card.append(node('p', d.summary));
    const list = (title, items, fmt) => { if (!items?.length) return; card.append(node('h4', title)); items.forEach((x) => card.append(node('p', '• ' + fmt(x), 'hint'))); };
    list('ما ينجح', d.working, (f) => f.finding + ' → ' + f.action + (f.evidence.length ? ' (' + f.evidence.join('، ') + ')' : ''));
    list('ما لا ينجح', d.notWorking, (f) => f.finding + ' → ' + f.action + (f.evidence.length ? ' (' + f.evidence.join('، ') + ')' : ''));
    list('خطافات ناجحة', d.hookPatterns, (x) => x);
    list('عناوين ناجحة', d.titlePatterns, (x) => x);
    if (d.length?.long || d.length?.short) card.append(node('p', 'المدة: ' + [d.length.long, d.length.short].filter(Boolean).join(' · '), 'hint'));
    list('تجارب قادمة', d.nextTests, (x) => x);
    card.append(node('p', 'هذه القواعد تُرسل مع كل فكرة وسكريبت جديد (عدّلها من «ملف القناة» في المصنع):', 'hint'));
    const pre = node('pre', l.rules);
    pre.dir = 'ltr';
    card.append(pre);
    box.append(card);
  }
}

$('rperfrefresh').onclick = () => withRadarBusy(() => refreshPerformance());

$('rlearn').onclick = () => withRadarBusy(async () => {
  const provider = $('rprovider').value;
  if (!providerStatus?.providers?.[provider]?.configured) throw Error('الكاتب المختار غير مفعّل. أضف مفتاحه من «الاتصال والبيانات».');
  const rows = performanceRows(db.productions, myVideos());
  if (rows.length < 3) throw Error('أحتاج 3 فيديوهات منشورة على الأقل بأرقامها (حلّل قناتك أو الصق روابط النشر).');
  $('rstatus').textContent = 'المساعد يقارن ' + rows.length + ' فيديو ويستخرج ما ينجح في قناتك…';
  const r = await api('/api/skills/run', { provider, skill: 'learn', brief: radarBrief('long', { learnings: false }), context: { videos: learnVideosText(rows).slice(0, 30000), previous: (db.channel.learnings.rules || '').slice(0, 3000) } });
  db.channel.learnings = { rules: r.data.rules, summary: r.data.summary, data: r.data, at: Date.now() };
  touchChannel();
  $('rstatus').textContent = 'تم استخراج الدروس: ستُطبق على كل فكرة وسكريبت جديد.';
});

$('rideas').onclick = () => withRadarBusy(async () => {
  const provider = $('rprovider').value;
  if (!providerStatus?.providers?.[provider]?.configured) throw Error('الكاتب المختار غير مفعّل. أضف مفتاحه من «الاتصال والبيانات».');
  const signals = radarSignals(db.radar);
  if (!signals.text) throw Error('اجمع بيانات أولًا: حلّل منافسًا واحدًا على الأقل أو ابحث في مجالك.');
  if (!db.radar.niche) throw Error('اكتب مجال قناتك واتجاهها أولًا.');
  $('rstatus').textContent = 'المساعد يحلل ' + Object.keys(signals.refs).length + ' فيديو ويبحث عن الأنماط والأفكار…';
  const r = await api('/api/skills/run', { provider, skill: 'ideas', brief: radarBrief($('rformat').value), context: { signals: signals.text.slice(0, 40000), myChannel: signals.myChannel.slice(0, 8000) } });
  db.radar.ideas = { data: r.data, refs: signals.refs, provider: r.provider, model: r.model, createdAt: new Date().toISOString(), decisions: {} };
  radarSave();
  $('rstatus').textContent = r.data.ideas.length + ' أفكار جاهزة. وافق على الفكرة التي تعجبك.';
});

// Approving an idea creates a production with the brief filled in; "now" starts the
// full production (it still shows the cost confirmation first).
async function approveIdea(index, now) {
  const ideas = db.radar.ideas;
  const idea = ideas?.data.ideas[index];
  if (!idea || factoryBusy) return;
  const s = db.radar.settings;
  go('factory');
  const form = readBrief();
  const brand = s.brand || form.brand;
  const brief = {
    ...form,
    idea: [idea.title, idea.hook ? 'Hook: ' + idea.hook : '', 'Angle: ' + idea.angle, idea.whyNow ? 'Why now: ' + idea.whyNow : ''].filter(Boolean).join('\n').slice(0, 6000),
    brand,
    characterId: brand === db.channel.brand && db.characters.some((c) => c.id === db.channel.characterId) ? db.channel.characterId : form.characterId,
    format: idea.format,
    seconds: channelSeconds(idea.format),
    language: s.language || db.channel.language,
    platforms: channelPlatforms(idea.format).length ? channelPlatforms(idea.format) : idea.format === 'short' ? ['shorts'] : ['youtube'],
    audience: brand === db.channel.brand ? db.channel.audience : form.audience,
    voice: db.channel.voice,
    provider: s.provider || form.provider,
  };
  const prod = createProduction(brief, { kind: 'radar', title: idea.title, score: idea.score, basedOn: idea.basedOn });
  prod.title = idea.title.slice(0, 120);
  ideas.decisions[index] = { status: 'approved', productionId: prod.id };
  radarSave();
  openProduction(prod);
  if (now) {
    const problem = briefProblem(prod.brief);
    if (problem) return toast(problem);
    await runFullProduction(prod);
  } else toast('أُنشئ الإنتاج بالفكرة. راجع البريف ثم اضغط «إنتاج كامل».');
}

// Opening the radar refreshes the numbers of published videos twice a day (1 unit).
onPage((page) => {
  if (page !== 'radar') return;
  renderRadar();
  const stale = !db.radar.perf?.at || Date.now() - Date.parse(db.radar.perf.at) > PERF_REFRESH_MS;
  if (stale && publishedIds().length && providerStatus?.research?.youtube?.configured && !radarBusy) withRadarBusy(() => refreshPerformance({ quiet: true }));
});
onStatus(() => { if (!$('radar').classList.contains('hidden')) renderRadar(); });
