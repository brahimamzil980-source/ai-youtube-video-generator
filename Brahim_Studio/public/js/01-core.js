// Core: DOM helpers, local database (localStorage), navigation, API helper.
// All files in public/js are concatenated in name order inside one IIFE.

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'brahim-studio-v1';
const SCHEMA_VERSION = 2;

const MODE_CODES = { 'صورة': 'image', 'فيديو من صورة': 'i2v', 'فيديو من وصف': 't2v' };
const MODE_LABELS = { image: 'صورة', i2v: 'فيديو من صورة', t2v: 'فيديو من وصف' };

const DREW = {
  id: 'drew',
  name: 'Drew',
  description: 'Messy dark brown hair, expressive round face, navy hoodie, black stick limbs. Hand-drawn black-ink illustration, cream paper, cross-hatching, richly detailed environments, subtle watercolor accents.',
  image: '',
};

function node(tag, text, className) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (className) n.className = className;
  return n;
}

function button(text, onClick, className = 'secondary') {
  const b = node('button', text, className);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').style.display = 'none'), 4000);
}

// The channel profile: one record with every decision that stays the same from video to
// video (brand, character, the one narrator voice, lengths, platforms, music, posting time,
// and what the learning loop found). The production brief takes its defaults from it.
const CHANNEL_DEFAULTS = {
  id: 'channel',
  brand: 'Origins Drawn',
  characterId: 'drew',
  language: 'en',
  audience: 'US adults 22-40 who feel money stress and want to understand why they spend, save and choose the way they do. Curious, skeptical of hype, watch on phones and TVs.',
  voice: 'ash',
  voiceStyle: 'Warm, curious storyteller with calm authority. Short pauses before reveals. Conversational, never salesy or hyped.',
  provider: 'anthropic',
  quality: 'medium',
  longSeconds: 540,
  shortSeconds: 45,
  longPlatforms: ['youtube'],
  shortPlatforms: ['shorts', 'tiktok', 'instagram'],
  music: { mode: 'auto', mood: 'curious', level: 'normal', trackId: '' },
  sfx: true,
  longCaptions: false,
  postHour: 18,
  timeZone: 'America/New_York',
  clips: { enabled: true, count: 3 },
  learnings: { rules: '', summary: '', data: null, at: 0 },
  updatedAt: 0,
};

const pick = (v, ok, fallback) => (ok(v) ? v : fallback);

function normalizeChannel(c) {
  const d = CHANNEL_DEFAULTS;
  const out = c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  const str = (max) => (v) => typeof v === 'string' && v.length <= max;
  const list = (allowed) => (v) => Array.isArray(v) && v.every((x) => allowed.includes(x));
  out.id = 'channel';
  out.brand = pick(out.brand, str(100), d.brand);
  out.characterId = pick(out.characterId, str(100), d.characterId);
  out.language = pick(out.language, (v) => ['en', 'ar', 'fr'].includes(v), d.language);
  out.audience = pick(out.audience, str(500), d.audience);
  out.voice = pick(out.voice, str(40), d.voice);
  out.voiceStyle = pick(out.voiceStyle, str(450), d.voiceStyle);
  out.provider = pick(out.provider, (v) => ['openai', 'anthropic'].includes(v), d.provider);
  out.quality = pick(out.quality, (v) => ['low', 'medium', 'high'].includes(v), d.quality);
  out.longSeconds = pick(out.longSeconds, (v) => Number.isInteger(v) && v >= 120 && v <= 900, d.longSeconds);
  out.shortSeconds = pick(out.shortSeconds, (v) => Number.isInteger(v) && v >= 15 && v <= 180, d.shortSeconds);
  out.longPlatforms = pick(out.longPlatforms, list(['youtube']), [...d.longPlatforms]);
  out.shortPlatforms = pick(out.shortPlatforms, list(['shorts', 'tiktok', 'instagram']), [...d.shortPlatforms]);
  const m = out.music && typeof out.music === 'object' ? out.music : {};
  out.music = {
    mode: pick(m.mode, (v) => ['auto', 'library', 'off'].includes(v), d.music.mode),
    mood: pick(m.mood, (v) => typeof v === 'string' && v in MOOD_LABELS, d.music.mood),
    level: pick(m.level, (v) => ['low', 'normal', 'high'].includes(v), d.music.level),
    trackId: pick(m.trackId, str(100), ''),
  };
  out.sfx = out.sfx !== false;
  out.longCaptions = out.longCaptions === true;
  out.postHour = pick(out.postHour, (v) => Number.isInteger(v) && v >= 0 && v <= 23, d.postHour);
  out.timeZone = pick(out.timeZone, str(60), d.timeZone);
  const cl = out.clips && typeof out.clips === 'object' ? out.clips : {};
  out.clips = { enabled: cl.enabled !== false, count: pick(cl.count, (v) => Number.isInteger(v) && v >= 1 && v <= 4, d.clips.count) };
  const l = out.learnings && typeof out.learnings === 'object' ? out.learnings : {};
  out.learnings = { rules: pick(l.rules, str(2500), ''), summary: pick(l.summary, str(2000), ''), data: l.data && typeof l.data === 'object' ? l.data : null, at: Number(l.at) || 0 };
  out.updatedAt = Number(out.updatedAt) || 0;
  return out;
}

// Mood names for the generated music (the mix module has the instruments).
const MOOD_LABELS = { curious: 'فضول وغموض', warm: 'دافئ وهادئ', tense: 'توتر', upbeat: 'حماس خفيف' };

function normalizeTrack(t) {
  if (!t || typeof t !== 'object' || typeof t.id !== 'string' || typeof t.assetId !== 'string') return null;
  t.name = typeof t.name === 'string' ? t.name.slice(0, 200) : 'موسيقى';
  t.allowed = Array.isArray(t.allowed) ? t.allowed.filter((p) => ['youtube', 'tiktok', 'instagram'].includes(p)) : [];
  t.moods = Array.isArray(t.moods) ? t.moods.filter((m) => m in MOOD_LABELS) : [];
  t.attribution = typeof t.attribution === 'string' ? t.attribution.slice(0, 500) : '';
  t.confirmedAt ??= null;
  return t;
}

const emptyRadar = () => ({ id: 'radar', niche: '', mine: null, competitors: [], searches: [], ideas: null, settings: {}, updatedAt: 0 });

// Fills a stored radar record (any age) with the fields the radar page expects.
function normalizeRadar(r) {
  const out = r && typeof r === 'object' && !Array.isArray(r) ? r : emptyRadar();
  out.id = 'radar';
  out.niche = typeof out.niche === 'string' ? out.niche : '';
  out.mine = out.mine && typeof out.mine === 'object' && out.mine.channel ? out.mine : null;
  out.competitors = Array.isArray(out.competitors) ? out.competitors.filter((c) => c && typeof c.query === 'string').slice(0, 8) : [];
  out.searches = Array.isArray(out.searches) ? out.searches.filter((s) => s && Array.isArray(s.videos)).slice(0, 3) : [];
  out.ideas = out.ideas && typeof out.ideas === 'object' && Array.isArray(out.ideas.data?.ideas) ? out.ideas : null;
  if (out.ideas) {
    out.ideas.refs ??= {};
    out.ideas.decisions = out.ideas.decisions && typeof out.ideas.decisions === 'object' ? out.ideas.decisions : {};
    out.ideas.data.patterns = Array.isArray(out.ideas.data.patterns) ? out.ideas.data.patterns : [];
    out.ideas.data.avoid = Array.isArray(out.ideas.data.avoid) ? out.ideas.data.avoid : [];
  }
  out.settings = out.settings && typeof out.settings === 'object' ? out.settings : {};
  out.perf = out.perf && typeof out.perf === 'object' && Array.isArray(out.perf.videos) ? out.perf : null;
  out.updatedAt = Number(out.updatedAt) || 0;
  return out;
}

// Upgrades any stored shape (v1 or v2) to the current schema without losing fields.
function migrate(data) {
  const out = data && typeof data === 'object' ? data : {};
  out.characters = Array.isArray(out.characters) ? out.characters : [{ ...DREW }];
  out.projects = Array.isArray(out.projects) ? out.projects : [];
  out.voiceScripts = Array.isArray(out.voiceScripts) ? out.voiceScripts : [];
  out.audio = Array.isArray(out.audio) ? out.audio : [];
  out.stories = Array.isArray(out.stories) ? out.stories : [];
  out.productions = Array.isArray(out.productions) ? out.productions.filter((x) => x && x.id && x.brief) : [];
  for (const prod of out.productions) {
    prod.posts = Array.isArray(prod.posts) ? prod.posts : [];
    prod.clips = Array.isArray(prod.clips) ? prod.clips : [];
    prod.stats = Array.isArray(prod.stats) ? prod.stats : [];
  }
  out.radar = normalizeRadar(out.radar);
  out.channel = normalizeChannel(out.channel);
  out.music = Array.isArray(out.music) ? out.music.map(normalizeTrack).filter(Boolean) : [];
  for (const p of out.projects) {
    if (MODE_CODES[p.mode]) p.mode = MODE_CODES[p.mode];
    if (!MODE_LABELS[p.mode]) p.mode = 'image';
    p.outputs = Array.isArray(p.outputs) ? p.outputs : [];
    p.jobs = Array.isArray(p.jobs) ? p.jobs : [];
    p.rawPrompt ??= '';
    p.characterId ??= '';
    p.duration ??= '';
    p.quality ??= 'medium';
    p.reference ??= '';
  }
  out.sync = out.sync && typeof out.sync === 'object' ? out.sync : { enabled: false, cursor: 0, hashes: {}, lastChange: 0, pendingDeletes: [] };
  out.sync.hashes ??= {};
  out.sync.pendingDeletes ??= [];
  out.version = SCHEMA_VERSION;
  return out;
}

let db;
try { db = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { db = null; }
db = migrate(db);
const loadedSavedAt = db.savedAt || 0; // what localStorage held, before start-up saves

const saveListeners = [];
function onSave(fn) { saveListeners.push(fn); }
// Saves to localStorage and, shortly after, to the larger file store. When localStorage
// is full the file-store copy is written at once and becomes the one start-up reads.
let localStorageFull = false;
function save({ fromSync = false } = {}) {
  if (!fromSync) db.sync.lastChange = Date.now();
  db.savedAt = Date.now();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    localStorageFull = false;
    scheduleDbBackup();
  } catch {
    if (!('indexedDB' in window)) {
      toast('مساحة التخزين غير كافية. صدّر بياناتك واحذف مرجعًا كبيرًا.');
      return false;
    }
    if (!localStorageFull) toast('الذاكرة الصغيرة للمتصفح امتلأت، فصار التطبيق يحفظ عملك في مخزن الملفات الكبير.');
    localStorageFull = true;
    scheduleDbBackup(true);
  }
  saveListeners.forEach((fn) => fn(fromSync));
  return true;
}

const renderers = [];
function onRender(fn) { renderers.push(fn); }
function render() { renderers.forEach((fn) => fn()); }

const pageListeners = [];
function onPage(fn) { pageListeners.push(fn); }
function go(page) {
  document.querySelectorAll('main>section').forEach((s) => s.classList.toggle('hidden', s.id !== page));
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  pageListeners.forEach((fn) => fn(page));
  render();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => go(b.dataset.page)));

const newRequestId = () => crypto.randomUUID();

let DEVICE_ID;
try {
  DEVICE_ID = localStorage.getItem('brahim-device-id') || crypto.randomUUID();
  localStorage.setItem('brahim-device-id', DEVICE_ID);
} catch {
  DEVICE_ID = crypto.randomUUID();
}

// Calls a JSON API route. Throws an Error carrying the server's Arabic message.
async function api(path, body, { binary = false } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Brahim-Request-Id': newRequestId() },
      body: JSON.stringify(body),
    });
  } catch {
    throw Error('انقطع الاتصال قبل وصول الرد. قد يكون الطلب وصل للمزوّد؛ راجع النتائج قبل إعادة المحاولة.');
  }
  if (!response.ok) {
    let message = 'تعذر إكمال الطلب (' + response.status + ').';
    try {
      const data = await response.json();
      message = data.error || message;
      if (data.detail) message += ' [تفاصيل المزوّد: ' + data.detail + ']';
    } catch {}
    if (response.status === 401) message = 'انتهت الجلسة أو لم تسجّل الدخول. أعد فتح الموقع وسجّل الدخول.';
    throw Error(message);
  }
  return binary ? response : response.json();
}

// Provider status shared by every section.
let providerStatus = null;
const statusListeners = [];
function onStatus(fn) { statusListeners.push(fn); }
async function refreshStatus() {
  try {
    const r = await fetch('/api/ai/status', { cache: 'no-store' });
    const data = await r.json();
    if (!r.ok) throw Error(data.error);
    providerStatus = data;
  } catch {
    providerStatus = null;
  }
  statusListeners.forEach((fn) => fn(providerStatus));
}

// The preferred writer, or the other one when only that one has a key (so a channel set to
// Claude still works on a site that only has an OpenAI key, and the other way round).
function writerFor(preferred) {
  const ok = (p) => !!providerStatus?.providers?.[p]?.configured;
  if (!providerStatus || ok(preferred)) return preferred;
  return ['anthropic', 'openai'].find(ok) || preferred;
}

function confirmPaid(lines) {
  const who = lines.some((l) => l.includes('ElevenLabs')) ? 'OpenAI وElevenLabs' : 'OpenAI';
  return confirm(['هذه عملية مدفوعة على حساب ' + who + ' الخاص بك:', ...lines, '', 'متابعة؟'].join('\n'));
}

function stamp() {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
}
