// Publishing a production to the owner's connected accounts (through Blotato).
// Nothing is posted without a click on «نشر» and a confirmation that lists every
// destination. Every post is marked as AI-generated where the platform supports it.

const PUBLISH_LABELS = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', twitter: 'X', linkedin: 'LinkedIn', threads: 'Threads', bluesky: 'Bluesky', pinterest: 'Pinterest' };
const TEXT_LIMITS = { twitter: 280, bluesky: 300, threads: 500, instagram: 2200, tiktok: 2200, linkedin: 3000, youtube: 5000, facebook: 6000, pinterest: 500 };

let publishAccounts = null; // loaded once per session
let publishLoading = false;
let publishAutoLoaded = false; // the account list loads by itself once per session
let publishBusy = false;
const publishDrafts = new Map(); // productionId → { selected: Set, options: {}, texts: {}, titles: {}, schedule: '' }

function publishDraft(prod) {
  if (!publishDrafts.has(prod.id)) publishDrafts.set(prod.id, { selected: new Set(), options: {}, texts: {}, titles: {}, schedule: '' });
  return publishDrafts.get(prod.id);
}

// Platform text from the publishing package, with sensible fallbacks.
function publishTextFor(prod, platform) {
  const pk = prod.package?.platforms || {};
  const tags = (l) => (l?.length ? '\n\n' + l.join(' ') : '');
  const anyCaption = () => (pk.instagram && pk.instagram.caption + tags(pk.instagram.hashtags)) || (pk.tiktok && pk.tiktok.caption + tags(pk.tiktok.hashtags)) || (pk.facebook && pk.facebook.caption + tags(pk.facebook.hashtags)) || (pk.shorts && pk.shorts.description + tags(pk.shorts.hashtags)) || pk.x?.post || pk.linkedin?.post || prod.script?.title || '';
  const title = pk.shorts?.title || pk.youtube?.title || prod.script?.title || prod.title || '';
  switch (platform) {
    case 'youtube':
      if (prod.brief.format === 'long' && pk.youtube) return { title: pk.youtube.title, text: pk.youtube.description + (pk.youtube.chapters.length ? '\n\n' + pk.youtube.chapters.map((c) => c.time + ' ' + c.label).join('\n') : '') };
      if (pk.shorts) return { title: pk.shorts.title, text: pk.shorts.description + tags(pk.shorts.hashtags) };
      if (pk.youtube) return { title: pk.youtube.title, text: pk.youtube.description };
      return { title, text: anyCaption() };
    case 'tiktok': return { title: '', text: pk.tiktok ? pk.tiktok.caption + tags(pk.tiktok.hashtags) : anyCaption() };
    case 'instagram': return { title: '', text: pk.instagram ? pk.instagram.caption + tags(pk.instagram.hashtags) : anyCaption() };
    case 'facebook': return { title: '', text: pk.facebook ? pk.facebook.caption + tags(pk.facebook.hashtags) : anyCaption() };
    case 'twitter': return { title: '', text: pk.x?.post || title };
    case 'linkedin': return { title: '', text: pk.linkedin ? pk.linkedin.post + tags(pk.linkedin.hashtags) : anyCaption() };
    case 'bluesky': return { title: '', text: pk.x?.post || title };
    case 'pinterest': return { title, text: anyCaption() };
    default: return { title: '', text: anyCaption() };
  }
}

async function loadPublishAccounts() {
  if (publishLoading) return;
  publishLoading = true;
  try {
    const r = await fetch('/api/publish/accounts', { cache: 'no-store' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || 'تعذر جلب الحسابات (' + r.status + ').');
    publishAccounts = data.accounts;
    if (!publishAccounts.length) toast('لا توجد حسابات مربوطة في Blotato. اربطها من my.blotato.com ثم حدّث.');
  } catch (e) {
    toast(e.message);
  } finally {
    publishLoading = false;
    const prod = currentProduction();
    if (prod) renderPublishPanel(prod, $('fpublish'));
  }
}

function selectField(labelText, values, current, onChange, placeholder) {
  const wrap = node('div');
  const l = node('label', labelText);
  const s = node('select');
  if (placeholder) s.add(new Option(placeholder, ''));
  values.forEach(([v, t]) => s.add(new Option(t, v)));
  s.value = current ?? '';
  s.onchange = () => onChange(s.value);
  wrap.append(l, s);
  return wrap;
}

function checkField(labelText, checked, onChange) {
  const l = node('label', null, 'chip');
  const c = node('input');
  c.type = 'checkbox';
  c.checked = !!checked;
  c.onchange = () => onChange(c.checked);
  l.append(c, document.createTextNode(labelText));
  return l;
}

function defaultOptions(prod, account) {
  const kids = prod.package?.platforms?.youtube?.madeForKids === true;
  return {
    youtube: { privacyStatus: 'public', shouldNotifySubscribers: true, isMadeForKids: kids, playlistIds: [] },
    tiktok: { privacyLevel: '', disabledComments: false, disabledDuet: false, disabledStitch: false, isBrandedContent: false, isYourBrand: false },
    instagram: { mediaType: 'reel', shareToFeed: true },
    facebook: { pageId: account.pages[0]?.id || '', mediaType: 'reel' },
    linkedin: { pageId: '' },
    pinterest: { boardId: account.boards[0]?.id || '' },
  }[account.platform] || {};
}

function accountCard(prod, draft, a) {
  const card = node('div', null, 'acct');
  const opts = (draft.options[a.id] ??= defaultOptions(prod, a));
  const selected = draft.selected.has(a.id);
  card.append(checkField(PUBLISH_LABELS[a.platform] + ' — ' + (a.name || a.username || a.id) + (a.username && a.name ? ' (@' + a.username + ')' : ''), selected, (on) => {
    if (on) draft.selected.add(a.id); else draft.selected.delete(a.id);
    renderPublishPanel(prod, $('fpublish'));
  }));
  if (!selected) return card;
  const base = publishTextFor(prod, a.platform);
  const row = node('div', null, 'row');
  if (a.platform === 'youtube') {
    row.append(selectField('الظهور', [['public', 'عام'], ['unlisted', 'غير مدرج'], ['private', 'خاص']], opts.privacyStatus, (v) => (opts.privacyStatus = v)));
    if (a.pages.length) row.append(selectField('قائمة تشغيل (اختياري)', a.pages.map((p) => [p.id, p.name || p.id]), opts.playlistIds[0] || '', (v) => (opts.playlistIds = v ? [v] : []), 'بدون'));
    card.append(row, checkField('إشعار المشتركين', opts.shouldNotifySubscribers, (v) => (opts.shouldNotifySubscribers = v)), checkField('موجّه للأطفال (Made for kids)', opts.isMadeForKids, (v) => (opts.isMadeForKids = v)));
  } else if (a.platform === 'tiktok') {
    row.append(selectField('من يمكنه المشاهدة؟', [['PUBLIC_TO_EVERYONE', 'الجميع'], ['FOLLOWER_OF_CREATOR', 'المتابعون'], ['MUTUAL_FOLLOW_FRIENDS', 'الأصدقاء'], ['SELF_ONLY', 'أنا فقط']], opts.privacyLevel, (v) => (opts.privacyLevel = v), 'اختر…'));
    card.append(row, checkField('السماح بالتعليقات', !opts.disabledComments, (v) => (opts.disabledComments = !v)), checkField('السماح بـ Duet', !opts.disabledDuet, (v) => (opts.disabledDuet = !v)), checkField('السماح بـ Stitch', !opts.disabledStitch, (v) => (opts.disabledStitch = !v)), checkField('محتوى ترويجي لعلامة تجارية', opts.isBrandedContent, (v) => (opts.isBrandedContent = v)));
  } else if (a.platform === 'instagram') {
    row.append(selectField('النوع', [['reel', 'Reel'], ['story', 'Story']], opts.mediaType, (v) => (opts.mediaType = v)));
    card.append(row, checkField('إظهاره في الشبكة (Feed) أيضًا', opts.shareToFeed, (v) => (opts.shareToFeed = v)));
  } else if (a.platform === 'facebook') {
    row.append(selectField('الصفحة', a.pages.map((p) => [p.id, p.name || p.id]), opts.pageId, (v) => (opts.pageId = v), a.pages.length ? null : 'لا توجد صفحات'));
    row.append(selectField('النوع', [['reel', 'Reel'], ['video', 'فيديو عادي']], opts.mediaType, (v) => (opts.mediaType = v)));
    card.append(row);
  } else if (a.platform === 'linkedin' && a.pages.length) {
    row.append(selectField('النشر باسم', a.pages.map((p) => [p.id, p.name || p.id]), opts.pageId, (v) => (opts.pageId = v), 'حسابي الشخصي'));
    card.append(row);
  } else if (a.platform === 'pinterest') {
    row.append(selectField('اللوحة', a.boards.map((b) => [b.id, b.name || b.id]), opts.boardId, (v) => (opts.boardId = v), a.boards.length ? null : 'لا توجد لوحات'));
    card.append(row);
  }
  if (['youtube', 'pinterest'].includes(a.platform)) {
    const l = node('label', 'العنوان');
    const t = node('input');
    t.dir = 'auto';
    t.maxLength = 100;
    t.value = draft.titles[a.id] ?? base.title;
    t.oninput = () => (draft.titles[a.id] = t.value);
    card.append(l, t);
  }
  const l = node('label', 'النص (' + (TEXT_LIMITS[a.platform] || 5000) + ' حرف كحد أقصى)');
  const ta = node('textarea');
  ta.dir = 'auto';
  ta.style.minHeight = '110px';
  ta.value = draft.texts[a.id] ?? base.text;
  ta.oninput = () => (draft.texts[a.id] = ta.value);
  card.append(l, ta);
  return card;
}

function renderPostHistory(prod, box) {
  if (!prod.posts?.length) return;
  box.append(node('h4', 'سجل النشر'));
  for (const post of prod.posts.slice().reverse()) {
    const row = node('div', null, 'storyitem');
    const info = node('div');
    const label = { 'in-progress': 'قيد النشر…', scheduled: 'مجدول ' + (post.scheduledTime ? new Date(post.scheduledTime).toLocaleString() : ''), published: 'منشور ✓', failed: 'فشل' }[post.status] || post.status;
    info.append(node('strong', PUBLISH_LABELS[post.platform] + ' — ' + post.accountName), node('span', label, 'pill' + (post.status === 'published' ? '' : ' wait')));
    if (post.errorMessage) info.append(node('div', post.errorMessage, 'error'));
    row.append(info);
    if (post.publicUrl) {
      const link = node('a', 'فتح');
      link.href = post.publicUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      row.append(link);
    }
    box.append(row);
  }
  if (prod.posts.some((p) => p.status === 'in-progress')) box.append(button('تحديث حالة النشر', () => pollPosts(prod, 1)));
}

function renderPublishPanel(prod, box) {
  if (!box) return;
  box.replaceChildren();
  const details = node('details');
  details.open = !!prod.render;
  details.append(node('summary', '🚀 النشر على حساباتك'));
  box.append(details);
  const configured = providerStatus?.publish?.configured;
  if (!prod.render) details.append(node('p', 'أنشئ «الفيديو النهائي» أولًا، ثم انشره من هنا.', 'hint'));
  if (!configured) {
    details.append(node('p', 'النشر يحتاج مفتاح Blotato: اربط حساباتك (YouTube، TikTok، Instagram، Facebook، X، LinkedIn…) في my.blotato.com، ثم ضع المفتاح في «الاتصال والبيانات».', 'hint'));
    details.append(button('فتح الإعدادات', () => go('settings')));
    renderPostHistory(prod, details);
    return;
  }
  if (!publishAccounts) {
    // Listing accounts is free and changes nothing: do it once when a video is ready.
    if (prod.render && !publishAutoLoaded && !publishLoading) { publishAutoLoaded = true; setTimeout(loadPublishAccounts, 0); }
    const b = button(publishLoading || (prod.render && !publishAutoLoaded) ? 'جارٍ التحميل…' : 'تحميل حساباتي المربوطة', loadPublishAccounts);
    b.disabled = publishLoading;
    details.append(b);
    renderPostHistory(prod, details);
    return;
  }
  const draft = publishDraft(prod);
  if (!draft.selected.size && !draft.touched) {
    // Pre-select accounts on the platforms chosen in the brief.
    const wanted = new Set(prod.brief.platforms.map((p) => ({ shorts: 'youtube', x: 'twitter' })[p] || p));
    publishAccounts.filter((a) => wanted.has(a.platform)).forEach((a) => draft.selected.add(a.id));
    draft.touched = true;
  }
  publishAccounts.forEach((a) => details.append(accountCard(prod, draft, a)));
  const l = node('label', 'موعد النشر (اتركه فارغًا للنشر الآن)');
  const when = node('input');
  when.type = 'datetime-local';
  when.value = draft.schedule;
  when.onchange = () => (draft.schedule = when.value);
  details.append(l, when);
  const actions = node('div', null, 'actions');
  const publishButton = button(publishBusy ? 'جارٍ النشر…' : '🚀 نشر على الحسابات المختارة', () => publishNow(prod), 'primary');
  publishButton.disabled = publishBusy || !prod.render || !draft.selected.size;
  actions.append(publishButton, button('تحديث الحسابات', () => { publishAccounts = null; loadPublishAccounts(); }));
  details.append(actions);
  details.append(node('p', 'الفيديو يُرفع إلى تخزين Blotato ثم يُنشر بالنص الخاص بكل منصة. علامة «محتوى بالذكاء الاصطناعي» تُفعَّل تلقائيًا حيث تتوفر.', 'hint'));
  renderPostHistory(prod, details);
}

async function uploadForPublish(assetId, mime) {
  const record = await getAsset(assetId).catch(() => null);
  let response;
  if (db.sync.enabled && (!record || record.uploaded)) {
    response = await fetch('/api/publish/upload', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Brahim-Request-Id': newRequestId() }, body: JSON.stringify({ assetId }) });
    if (response.status !== 409 || !record) {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'تعذر رفع الملف (' + response.status + ').');
      return data.url;
    }
  }
  const blob = record?.blob || await assetBlob(assetId);
  if (!blob) throw Error('الملف غير متاح في هذا الجهاز.');
  response = await fetch('/api/publish/upload', { method: 'POST', headers: { 'Content-Type': mime, 'X-Brahim-Request-Id': newRequestId() }, body: blob });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || 'تعذر رفع الملف (' + response.status + ').');
  return data.url;
}

function publishProblems(prod, draft, accounts) {
  const problems = [];
  if (prod.render.size > 90_000_000) problems.push('الفيديو النهائي ' + Math.round(prod.render.size / 1048576) + 'MB، وحد الرفع للنشر 90MB. حمّله وانشره يدويًا، أو أعد التركيب بمدة أقصر.');
  for (const a of accounts) {
    const o = draft.options[a.id] || {};
    const text = draft.texts[a.id] ?? publishTextFor(prod, a.platform).text;
    const name = PUBLISH_LABELS[a.platform] + ' (' + (a.name || a.username) + ')';
    if (a.platform === 'tiktok' && !o.privacyLevel) problems.push(name + ': اختر من يمكنه المشاهدة.');
    if (a.platform === 'facebook' && !o.pageId) problems.push(name + ': اختر صفحة.');
    if (a.platform === 'pinterest' && !o.boardId) problems.push(name + ': اختر لوحة.');
    if (a.platform === 'youtube' && !(draft.titles[a.id] ?? publishTextFor(prod, 'youtube').title).trim()) problems.push(name + ': العنوان مطلوب.');
    if (text.length > (TEXT_LIMITS[a.platform] || 5000)) problems.push(name + ': النص أطول من ' + TEXT_LIMITS[a.platform] + ' حرف.');
  }
  return problems;
}

async function publishNow(prod) {
  if (publishBusy || !prod.render) return;
  const draft = publishDraft(prod);
  const accounts = publishAccounts.filter((a) => draft.selected.has(a.id));
  if (!accounts.length) return toast('اختر حسابًا واحدًا على الأقل.');
  const problems = publishProblems(prod, draft, accounts);
  if (problems.length) return toast(problems[0]);
  let scheduledTime = null;
  if (draft.schedule) {
    const t = new Date(draft.schedule);
    if (!(t.getTime() > Date.now() + 60_000)) return toast('موعد النشر يجب أن يكون في المستقبل.');
    scheduledTime = t.toISOString();
  }
  const privacy = (a) => {
    const o = draft.options[a.id] || {};
    if (a.platform === 'youtube') return { public: 'عام', unlisted: 'غير مدرج', private: 'خاص' }[o.privacyStatus];
    if (a.platform === 'tiktok') return { PUBLIC_TO_EVERYONE: 'الجميع', FOLLOWER_OF_CREATOR: 'المتابعون', MUTUAL_FOLLOW_FRIENDS: 'الأصدقاء', SELF_ONLY: 'أنا فقط' }[o.privacyLevel];
    return 'عام';
  };
  const warnings = [];
  if (prod.review && prod.review.ai.verdict !== 'ready') warnings.push('⚠ المراجعة اقترحت تعديلات قبل النشر.');
  if (renderNotH264(prod.render) && accounts.some((a) => ['instagram', 'tiktok', 'facebook', 'twitter', 'threads'].includes(a.platform))) warnings.push('⚠ الفيديو بترميز ' + renderFormatLabel(prod.render) + ' وليس H.264: تيك توك وإنستغرام وفيسبوك قد يرفضونه. ركّبه على iPhone أو Chrome للحاسوب.');
  const message = [
    (scheduledTime ? 'سيتم جدولة النشر في ' + new Date(scheduledTime).toLocaleString() : 'سيتم النشر الآن') + ' على حسابات حقيقية:',
    ...accounts.map((a) => '• ' + PUBLISH_LABELS[a.platform] + ' — ' + (a.name || a.username) + ' — ' + privacy(a)),
    'الفيديو: «' + prod.title + '» (' + clock(prod.render.duration) + ')',
    ...warnings,
    '',
    'المنشور يصل لجمهور حقيقي، والحذف بعده يتم من المنصة نفسها. متابعة؟',
  ].join('\n');
  if (!confirm(message)) return;

  publishBusy = true;
  renderPublishPanel(prod, $('fpublish'));
  try {
    $('fstatus').textContent = 'رفع الفيديو إلى تخزين Blotato…';
    if (prod.publicMedia?.assetId !== prod.render.assetId) {
      prod.publicMedia = { assetId: prod.render.assetId, url: await uploadForPublish(prod.render.assetId, prod.render.mime) };
      save();
    }
    let thumbUrl = null;
    if (prod.thumbnail?.finalAssetId && accounts.some((a) => a.platform === 'youtube' || a.platform === 'instagram')) {
      if (prod.publicThumb?.assetId === prod.thumbnail.finalAssetId) thumbUrl = prod.publicThumb.url;
      else {
        try {
          thumbUrl = await uploadForPublish(prod.thumbnail.finalAssetId, 'image/jpeg');
          prod.publicThumb = { assetId: prod.thumbnail.finalAssetId, url: thumbUrl };
          save();
        } catch { thumbUrl = null; }
      }
    }
    let sent = 0;
    for (const a of accounts) {
      $('fstatus').textContent = 'إرسال إلى ' + PUBLISH_LABELS[a.platform] + ' (' + (sent + 1) + ' من ' + accounts.length + ')…';
      const base = publishTextFor(prod, a.platform);
      const options = { ...(draft.options[a.id] || {}) };
      if (a.platform === 'youtube') { options.title = draft.titles[a.id] ?? base.title; if (thumbUrl && prod.brief.format === 'long') options.thumbnailUrl = thumbUrl; }
      if (a.platform === 'pinterest') options.title = draft.titles[a.id] ?? base.title;
      if (a.platform === 'instagram' && thumbUrl && prod.brief.format === 'short') options.coverImageUrl = thumbUrl;
      const entry = { platform: a.platform, accountId: a.id, accountName: a.name || a.username || a.id, at: new Date().toISOString() };
      try {
        const r = await api('/api/publish/post', { confirm: true, platform: a.platform, accountId: a.id, text: draft.texts[a.id] ?? base.text, mediaUrls: [prod.publicMedia.url], isVideo: true, options, scheduledTime });
        prod.posts.push({ ...entry, id: r.postSubmissionId, status: r.scheduledTime ? 'scheduled' : 'in-progress', scheduledTime: r.scheduledTime });
        sent++;
      } catch (e) {
        prod.posts.push({ ...entry, id: null, status: 'failed', errorMessage: e.message });
      }
      touchProduction(prod);
      save();
    }
    $('fstatus').textContent = 'أُرسل ' + sent + ' من ' + accounts.length + ' منشور. الحالة تتحدث تلقائيًا.';
  } catch (e) {
    $('fstatus').textContent = e.message + ' لم يُنشر شيء جديد بعد هذا الخطأ.';
  } finally {
    publishBusy = false;
    renderPublishPanel(prod, $('fpublish'));
    renderFactoryList();
  }
  pollPosts(prod, 12);
}

async function pollPosts(prod, rounds) {
  for (let i = 0; i < rounds; i++) {
    const pending = prod.posts.filter((p) => p.id && p.status === 'in-progress');
    if (!pending.length) return;
    if (i) await sleep(12_000);
    for (const post of pending) {
      try {
        const r = await fetch('/api/publish/status?id=' + encodeURIComponent(post.id), { cache: 'no-store' });
        const data = await r.json();
        if (!r.ok) continue;
        post.status = data.status;
        post.publicUrl = data.publicUrl;
        post.scheduledTime = data.scheduledTime || post.scheduledTime;
        post.errorMessage = data.errorMessage;
      } catch { /* try again next round */ }
    }
    touchProduction(prod);
    save();
    if (currentProductionId === prod.id) renderPublishPanel(prod, $('fpublish'));
  }
}
