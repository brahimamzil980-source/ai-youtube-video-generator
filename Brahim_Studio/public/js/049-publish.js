// Publishing through vidIQ. vidIQ has no API the app can call, so the app prepares a
// publish kit (the approved files, the texts and the owner's own settings) and Claude
// posts it with the owner's vidIQ connection: it shows each draft and publishes only
// after the owner says yes. Nothing is ever posted from this page.

const PUBLISH_LABELS = { youtube: 'YouTube', shorts: 'YouTube Shorts', tiktok: 'TikTok', instagram: 'Instagram Reels', facebook: 'Facebook', twitter: 'X', linkedin: 'LinkedIn', threads: 'Threads', bluesky: 'Bluesky', pinterest: 'Pinterest' };
const KIT_MAIN_PLATFORMS = { long: ['youtube'], short: ['shorts', 'tiktok', 'instagram'] };
const TIKTOK_PRIVACY = [['PUBLIC_TO_EVERYONE', 'الجميع'], ['FOLLOWER_OF_CREATOR', 'المتابعون'], ['MUTUAL_FOLLOW_FRIENDS', 'الأصدقاء'], ['SELF_ONLY', 'أنا فقط']];
const YT_PRIVACY = [['public', 'عام'], ['private', 'خاص'], ['unlisted', 'غير مدرج']];
let publishBusy = false;

// The plan is kept on the production; owner-only choices start empty.
function publishPlanOf(prod) {
  if (!prod.publishPlan) {
    const want = KIT_MAIN_PLATFORMS[prod.brief.format].filter((p) => prod.brief.platforms.includes(p));
    prod.publishPlan = { platforms: want.length ? want : [KIT_MAIN_PLATFORMS[prod.brief.format][0]], clips: [], clipPlatforms: [...db.channel.shortPlatforms], publishAt: null, clipTimes: [], choices: { youtube: {}, tiktok: { isAiGenerated: true }, instagram: {} } };
  }
  const plan = prod.publishPlan;
  plan.choices ??= { youtube: {}, tiktok: {}, instagram: {} };
  for (const k of ['youtube', 'tiktok', 'instagram']) plan.choices[k] ??= {};
  plan.clips = (plan.clips || []).filter((i) => prod.clips?.[i]?.assetId);
  plan.clipTimes ??= [];
  return plan;
}

// The next evenings at the channel's posting hour, one day apart (main video first).
function suggestTimes(prod, plan) {
  const now = Date.now();
  plan.publishAt = nextLocalSlot(now, { hour: db.channel.postHour, timeZone: db.channel.timeZone });
  plan.clipTimes = (prod.clips || []).map((_, i) => nextLocalSlot(now, { hour: db.channel.postHour, timeZone: db.channel.timeZone, days: i + 1 }));
}

const localInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
const zoneTime = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { timeZone: db.channel.timeZone, weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' (' + db.channel.timeZone.split('/').pop().replace('_', ' ') + ')' : '');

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

// Yes/no asked explicitly: nothing is preselected.
function yesNoField(labelText, value, onChange, yes = 'نعم', no = 'لا') {
  return selectField(labelText, [['yes', yes], ['no', no]], value === true ? 'yes' : value === false ? 'no' : '', (v) => onChange(v === 'yes' ? true : v === 'no' ? false : undefined), 'اختر…');
}

function kitFiles(prod) {
  const base = slug(prod.title);
  return {
    video: base + '.' + extFor(prod.render?.mime),
    thumbnail: prod.brief.format === 'long' && prod.thumbnail?.finalAssetId ? base + '-thumbnail.jpg' : null,
    clips: (prod.clips || []).map((c, i) => (c.assetId ? base + '-short-' + (i + 1) + '.' + extFor(c.mime) : null)),
  };
}

const kitAttribution = (prod) => (prod.mix?.music?.attribution ? 'Music: ' + prod.mix.music.attribution : '');

function currentKit(prod) {
  return buildVidiqKit(prod, publishPlanOf(prod), { files: kitFiles(prod), attribution: kitAttribution(prod) });
}

function claudeMessage(prod, kit) {
  const files = [kit.posts.map((p) => p.video), kit.posts.map((p) => p.thumbnail)].flat().filter(Boolean);
  return [
    'Publish this approved Brahim Studio video with my vidIQ connection.',
    'Follow the publish kit below exactly: one draft per post, with its destinations, texts, settings and time. Do not change my choices or add settings I did not choose.',
    'Files (in the kit ZIP I downloaded, or attached here): ' + [...new Set(files)].join(', ') + '. If they are not attached, ask me to pick each one with the vidIQ upload picker.',
    'Before publishing, show me every draft with its settings and wait for my yes. Then publish, check the status, and give me the links.',
    '',
    '```json',
    JSON.stringify(kit, null, 2),
    '```',
  ].join('\n');
}

function claudeReadme(prod, kit) {
  return [
    '# Publish with vidIQ (through Claude)',
    '',
    'This folder holds an approved Brahim Studio production: ' + prod.title,
    '',
    '1. Open a conversation with Claude that has the vidIQ connector.',
    '2. Attach the video files (and the thumbnail) from this folder, and paste the message from CLAUDE-MESSAGE.txt.',
    '3. Claude uploads the files to vidIQ, creates one draft per post from vidiq-publish.json, shows you each draft, and publishes only after your yes.',
    '4. Paste the links Claude gives you back into Brahim Studio (production → «روابط النشر») so the learning loop can read the numbers.',
    '',
    'Posts:',
    ...kit.posts.map((p) => '- ' + p.label + ' → ' + p.destinations.map((d) => d.platform).join(', ') + (p.publishAt ? ' at ' + p.publishAt : ' (now)')),
    '',
    'After publishing:',
    ...kit.afterPublish.map((x) => '- ' + x),
  ].join('\n');
}

async function downloadKit(prod) {
  if (publishBusy) return;
  const plan = publishPlanOf(prod);
  const problems = kitProblems(prod, plan, { approved: approved(prod) });
  if (problems.length) return toast(problems[0]);
  publishBusy = true;
  renderPublishPanel(prod, $('fpublish'));
  try {
    const kit = currentKit(prod);
    const names = kitFiles(prod);
    const files = [];
    const addAsset = async (name, id) => {
      const blob = await assetBlob(id);
      if (!blob) throw Error('الملف ' + name + ' غير متاح في هذا الجهاز.');
      files.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
    };
    $('fstatus').textContent = 'تجهيز حزمة النشر…';
    files.push({ name: 'vidiq-publish.json', data: JSON.stringify(kit, null, 2) });
    files.push({ name: 'CLAUDE-MESSAGE.txt', data: claudeMessage(prod, kit) });
    files.push({ name: 'README.md', data: claudeReadme(prod, kit) });
    if (prod.captions) files.push({ name: slug(prod.title) + '.srt', data: toSrt(prod.captions.cues) });
    if (kit.posts.some((p) => p.key === 'main')) await addAsset(names.video, prod.render.assetId);
    if (names.thumbnail && kit.posts.some((p) => p.thumbnail)) await addAsset(names.thumbnail, prod.thumbnail.finalAssetId);
    for (const i of plan.clips) await addAsset(names.clips[i], prod.clips[i].assetId);
    const zip = new Blob(zipChunks(files), { type: 'application/zip' });
    downloadBlob(zip, 'vidiq-kit-' + slug(prod.title) + '.zip');
    plan.kitAt = new Date().toISOString();
    touchProduction(prod);
    save();
    $('fstatus').textContent = 'تم تحميل حزمة النشر (' + Math.round(zip.size / 1048576) + ' MB). افتح محادثة مع Claude فيها vidIQ، أرفق الملفات، والصق الرسالة.';
  } catch (e) {
    $('fstatus').textContent = 'تعذر تجهيز الحزمة: ' + e.message;
  } finally {
    publishBusy = false;
    renderPublishPanel(prod, $('fpublish'));
  }
}

function renderPublishedLinks(prod, box) {
  const wrap = node('div', null, 'card');
  wrap.append(node('h4', '🔗 روابط النشر (بعد أن ينشر Claude)'));
  wrap.append(node('p', 'الصق الروابط هنا: الرادار يقرأ أرقام فيديوهات يوتيوب منها، ويتعلم منها في الفيديوهات القادمة.', 'hint'));
  const rows = [['main', 'الفيديو', prod.published || {}, prod.brief.format === 'long' ? ['youtube'] : ['youtube', 'tiktok', 'instagram']]];
  (prod.clips || []).forEach((c, i) => c.assetId && rows.push(['clip' + i, 'Short ' + (i + 1), c.published || {}, ['youtube', 'tiktok', 'instagram']]));
  for (const [key, label, current, platforms] of rows) {
    for (const p of platforms) {
      const l = node('label', label + ' — ' + PUBLISH_LABELS[p]);
      const input = node('input');
      input.dir = 'ltr';
      input.type = 'url';
      input.placeholder = 'https://…';
      input.value = current[p]?.url || '';
      input.onchange = () => {
        const url = input.value.trim();
        const target = key === 'main' ? (prod.published ??= {}) : (prod.clips[Number(key.slice(4))].published ??= {});
        if (!url) delete target[p];
        else {
          if (!/^https:\/\//.test(url)) { toast('الصق رابطًا يبدأ بـ https://'); input.value = target[p]?.url || ''; return; }
          const videoId = p === 'youtube' ? youtubeIdFrom(url) : null;
          if (p === 'youtube' && !videoId) { toast('هذا ليس رابط فيديو يوتيوب.'); input.value = target[p]?.url || ''; return; }
          target[p] = { url, at: target[p]?.at || new Date().toISOString(), ...(videoId ? { videoId } : {}) };
        }
        touchProduction(prod);
        save();
        renderFactoryList();
        toast('تم الحفظ');
      };
      wrap.append(l, input);
    }
  }
  box.append(wrap);
}

function renderPostHistory(prod, box) {
  if (!prod.posts?.length) return;
  const details = node('details');
  details.append(node('summary', 'سجل النشر القديم (Blotato)'));
  for (const post of prod.posts.slice().reverse()) {
    const row = node('div', null, 'storyitem');
    const info = node('div');
    const label = { 'in-progress': 'لم تُعرف النتيجة', scheduled: 'مجدول ' + (post.scheduledTime ? new Date(post.scheduledTime).toLocaleString() : ''), published: 'منشور ✓', failed: 'فشل' }[post.status] || post.status;
    info.append(node('strong', (PUBLISH_LABELS[post.platform] || post.platform) + ' — ' + (post.accountName || '')), node('span', label, 'pill' + (post.status === 'published' ? '' : ' wait')));
    row.append(info);
    if (post.publicUrl && /^https:\/\//.test(post.publicUrl)) {
      const link = node('a', 'فتح');
      link.href = post.publicUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      row.append(link);
    }
    details.append(row);
  }
  box.append(details);
}

function renderPublishPanel(prod, box) {
  box.replaceChildren();
  if (!prod.render) return renderPostHistory(prod, box);
  const plan = publishPlanOf(prod);
  const ok = approved(prod);
  const details = node('details', null, 'publish');
  details.open = ok;
  details.append(node('summary', '🚀 النشر عبر vidIQ'));
  if (!ok) {
    details.append(node('p', 'وافق على الفيديو أولًا (زر «موافق» أعلاه). بعد الموافقة تختار الإعدادات هنا، ثم يجهّز التطبيق حزمة النشر لـ Claude.', 'hint'));
    box.append(details);
    renderPostHistory(prod, box);
    return;
  }
  details.append(node('p', 'التطبيق لا ينشر بنفسه: يجهّز حزمة فيها الملفات والنصوص وإعداداتك، وClaude ينشرها بحساب vidIQ الخاص بك بعد أن يعرض عليك كل مسودة وتوافق عليها. الحسابات المربوطة في vidIQ: YouTube وTikTok وInstagram.', 'hint'));
  const changed = () => { touchProduction(prod); save(); renderPublishPanel(prod, $('fpublish')); };

  // Destinations of the main video.
  details.append(node('h4', 'الفيديو الرئيسي'));
  const chips = node('div', null, 'chips');
  for (const p of KIT_MAIN_PLATFORMS[prod.brief.format]) {
    chips.append(checkField(PUBLISH_LABELS[p], plan.platforms.includes(p), (on) => {
      plan.platforms = on ? [...new Set([...plan.platforms, p])] : plan.platforms.filter((x) => x !== p);
      changed();
    }));
  }
  details.append(chips);

  // Shorts cut from the long video.
  const clips = (prod.clips || []).map((c, i) => [c, i]).filter(([c]) => c.assetId);
  if (clips.length) {
    details.append(node('h4', 'مقاطع Shorts'));
    const clipChips = node('div', null, 'chips');
    for (const [c, i] of clips) {
      clipChips.append(checkField((i + 1) + '. ' + c.title, plan.clips.includes(i), (on) => {
        plan.clips = on ? [...new Set([...plan.clips, i])].sort() : plan.clips.filter((x) => x !== i);
        changed();
      }));
    }
    details.append(clipChips);
    if (plan.clips.length) {
      const where = node('div', null, 'chips');
      for (const p of ['shorts', 'tiktok', 'instagram']) {
        where.append(checkField('المقاطع على ' + PUBLISH_LABELS[p], plan.clipPlatforms.includes(p), (on) => {
          plan.clipPlatforms = on ? [...new Set([...plan.clipPlatforms, p])] : plan.clipPlatforms.filter((x) => x !== p);
          changed();
        }));
      }
      details.append(where);
    }
  }

  // Time.
  details.append(node('h4', 'الموعد'));
  const timeRow = node('div', null, 'row');
  const mainTime = node('div');
  const tl = node('label', 'نشر الفيديو الرئيسي (فارغ = فورًا بعد موافقتك عند Claude)');
  const ti = node('input');
  ti.type = 'datetime-local';
  ti.value = localInput(plan.publishAt);
  ti.onchange = () => { plan.publishAt = fromLocalInput(ti.value); changed(); };
  mainTime.append(tl, ti);
  if (plan.publishAt) mainTime.append(node('small', '= ' + zoneTime(plan.publishAt)));
  timeRow.append(mainTime);
  details.append(timeRow);
  for (const i of plan.clips) {
    const wrap = node('div');
    const l = node('label', 'Short ' + (i + 1));
    const input = node('input');
    input.type = 'datetime-local';
    input.value = localInput(plan.clipTimes[i]);
    input.onchange = () => { plan.clipTimes[i] = fromLocalInput(input.value); changed(); };
    wrap.append(l, input);
    if (plan.clipTimes[i]) wrap.append(node('small', '= ' + zoneTime(plan.clipTimes[i])));
    details.append(wrap);
  }
  const times = node('div', null, 'actions');
  times.append(button('اقتراح: ' + String(db.channel.postHour).padStart(2, '0') + ':00 بتوقيت ' + db.channel.timeZone.split('/').pop().replace('_', ' ') + ' (المقاطع يومًا بعد يوم)', () => { suggestTimes(prod, plan); changed(); }));
  times.append(button('بدون جدولة', () => { plan.publishAt = null; plan.clipTimes = []; changed(); }));
  details.append(times);

  // The owner's own settings, per platform.
  const yt = plan.platforms.includes('youtube') || plan.platforms.includes('shorts') || (plan.clips.length && plan.clipPlatforms.includes('shorts'));
  const tt = plan.platforms.includes('tiktok') || (plan.clips.length && plan.clipPlatforms.includes('tiktok'));
  const ig = plan.platforms.includes('instagram') || (plan.clips.length && plan.clipPlatforms.includes('instagram'));
  if (yt) {
    const c = plan.choices.youtube;
    details.append(node('h4', 'YouTube'));
    const row = node('div', null, 'row');
    row.append(selectField('من يمكنه المشاهدة؟', YT_PRIVACY, c.privacyStatus, (v) => { c.privacyStatus = v || undefined; changed(); }, 'اختر…'));
    row.append(yesNoField('محتوى واقعي معدّل أو اصطناعي؟', c.containsSyntheticMedia, (v) => { c.containsSyntheticMedia = v; changed(); }));
    details.append(row);
    details.append(node('p', 'نصيحة لأول فيديو: «خاص» لتراجعه على يوتيوب ثم تجعله عامًا. مع موعد: «عام» يُنشر تلقائيًا في الموعد (يبقى خاصًا قبله). سؤال يوتيوب عن المحتوى الاصطناعي يخص المشاهد الواقعية المعدّلة؛ الرسوم المتحركة الواضحة غالبًا لا تحتاجه — القرار لك.', 'hint'));
  }
  if (tt) {
    const c = plan.choices.tiktok;
    details.append(node('h4', 'TikTok'));
    const row = node('div', null, 'row');
    row.append(selectField('من يمكنه المشاهدة؟', TIKTOK_PRIVACY, c.privacyLevel, (v) => { c.privacyLevel = v || undefined; changed(); }, 'اختر…'));
    row.append(yesNoField('السماح بالتعليقات؟', c.allowComment, (v) => { c.allowComment = v; changed(); }));
    details.append(row);
    details.append(checkField('أوافق على تأكيد استعمال الموسيقى الخاص بتيك توك (Music Usage Confirmation)', c.musicUsageConfirmed === true, (v) => { c.musicUsageConfirmed = v || undefined; changed(); }));
    details.append(checkField('علامة «محتوى مولّد بالذكاء الاصطناعي»', c.isAiGenerated, (v) => { c.isAiGenerated = v; changed(); }));
  }
  if (ig) {
    const c = plan.choices.instagram;
    details.append(node('h4', 'Instagram'));
    details.append(checkField('علامة «AI info» (محتوى بالذكاء الاصطناعي)', c.isAiGenerated, (v) => { c.isAiGenerated = v; changed(); }));
  }

  // Kit.
  const problems = kitProblems(prod, plan, { approved: ok });
  if (problems.length) {
    const list = node('div', null, 'checks');
    problems.forEach((p) => { const row = node('div'); row.append(node('span', '⚠', 'warn'), node('span', p)); list.append(row); });
    details.append(list);
  }
  const kit = problems.length ? null : currentKit(prod);
  if (kit) {
    const summary = kit.posts.map((p) => '• ' + p.label + ' → ' + p.destinations.map((d) => d.platform).join(' + ') + (p.publishAt ? ' · ' + zoneTime(p.publishAt) : ' · فورًا')).join('\n');
    details.append(node('pre', summary));
  }
  const actions = node('div', null, 'actions');
  const zipBtn = button(publishBusy ? 'جارٍ التجهيز…' : '📦 تحميل حزمة النشر (الملفات + الإعدادات)', () => downloadKit(prod), 'primary');
  zipBtn.disabled = publishBusy || !kit;
  const copyBtn = button('📋 نسخ الرسالة لـ Claude', async () => {
    try {
      await navigator.clipboard.writeText(claudeMessage(prod, kit));
      plan.copiedAt = new Date().toISOString();
      touchProduction(prod);
      save();
      toast('تم النسخ. الصقها في محادثة Claude التي فيها vidIQ، مع ملفات الفيديو.');
    } catch {
      toast('تعذر النسخ. حمّل الحزمة: فيها الرسالة في CLAUDE-MESSAGE.txt');
    }
  });
  copyBtn.disabled = !kit;
  actions.append(zipBtn, copyBtn);
  if (kit) {
    actions.append(button('تحميل الفيديو فقط', () => downloadAsset(prod.render.assetId, kitFiles(prod).video)));
    if (prod.brief.format === 'long' && prod.thumbnail?.finalAssetId) actions.append(button('تحميل الصورة المصغرة', () => downloadAsset(prod.thumbnail.finalAssetId, kitFiles(prod).thumbnail)));
  }
  details.append(actions);
  if (prod.render.size > 299 * 1048576) details.append(node('p', 'الفيديو أكبر من 299 MB: أرفقه لـ Claude كملف (وليس رابطًا).', 'hint'));
  box.append(details);
  renderPublishedLinks(prod, box);
  renderPostHistory(prod, box);
}
