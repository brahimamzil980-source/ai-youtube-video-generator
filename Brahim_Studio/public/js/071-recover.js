// Files the app made, read straight from this browser's file store: the way back to a
// final video, a narration or images when their production is missing from the list.

const RECOVER_LABELS = { 'browser-render': 'الفيديو النهائي', 'browser-clip': 'مقطع قصير', 'browser-mix': 'الصوت النهائي (ميكساج)', 'browser-compose': 'صورة مصغرة', 'music-upload': 'موسيقى' };
const RECOVER_FILES = { 'browser-render': 'final-video', 'browser-clip': 'short-clip', 'browser-mix': 'final-audio', 'browser-compose': 'thumbnail', 'music-upload': 'music' };
const RECOVER_ORDER = ['browser-render', 'browser-clip', 'browser-mix'];

const recoverLabel = (r) => RECOVER_LABELS[r.model] || { audio: 'تعليق صوتي', image: 'صورة مشهد', video: 'فيديو مشهد' }[r.kind] || 'ملف';
const recoverRank = (r) => { const i = RECOVER_ORDER.indexOf(r.model); return i >= 0 ? i : r.kind === 'audio' ? 3 : r.kind === 'video' ? 4 : 5; };
const recoverSize = (bytes) => (bytes / 1048576).toFixed(1) + ' MB';
const recoverMime = (r) => String(r.mime || r.blob?.type || '').split(';')[0];
const recoverName = (r) => (RECOVER_FILES[r.model] || r.kind || 'file') + '-' + String(r.createdAt || '').slice(0, 16).replace(/[:T]/g, '-') + '.' + extFor(recoverMime(r));

// Final videos whose production is no longer in the list (shown on the factory page).
async function orphanFinalVideos() {
  const rows = await listAssets().catch(() => []);
  const known = new Set(db.productions.map((p) => p.id));
  return rows.filter((r) => r.model === 'browser-render' && !known.has(r.productionId));
}

function recoverPreview(r) {
  const url = URL.createObjectURL(r.blob);
  const kind = recoverMime(r).split('/')[0];
  const el = node(kind === 'video' ? 'video' : kind === 'audio' ? 'audio' : 'img');
  el.src = url;
  if (kind === 'image') el.alt = recoverLabel(r);
  else { el.controls = true; el.playsInline = true; el.preload = 'metadata'; }
  el.className = kind === 'video' ? 'clipvideo' : '';
  return el;
}

function recoverRow(r, known) {
  const row = node('div', null, 'storyitem');
  const info = node('div');
  const orphan = r.productionId && !known.has(r.productionId);
  info.append(node('strong', recoverLabel(r)), node('small', ' · ' + new Date(r.createdAt).toLocaleString('ar-MA') + ' · ' + recoverSize(r.size || r.blob?.size || 0)));
  if (orphan) info.append(node('span', 'إنتاجه غير موجود في القائمة', 'pill wait'));
  const actions = node('div', null, 'actions');
  actions.style.marginTop = '0';
  let preview = null;
  const play = button('تشغيل', () => {
    if (preview) { preview.remove(); preview = null; play.textContent = 'تشغيل'; return; }
    preview = recoverPreview(r);
    row.after(preview);
    play.textContent = 'إخفاء';
  });
  actions.append(play, button('تحميل', () => downloadBlob(r.blob, recoverName(r)), 'primary'));
  row.append(info, actions);
  return row;
}

async function renderRecoveredFiles() {
  const box = $('recoverbox');
  box.replaceChildren(node('p', 'جارٍ قراءة الملفات…', 'hint'));
  const rows = await listAssets().catch(() => null);
  if (!rows) return box.replaceChildren(node('p', 'تعذر قراءة ملفات هذا المتصفح.', 'error'));
  if (!rows.length) return box.replaceChildren(node('p', 'لا توجد ملفات محفوظة في هذا المتصفح.', 'hint'));
  const known = new Set(db.productions.map((p) => p.id));
  rows.sort((a, b) => recoverRank(a) - recoverRank(b) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const total = rows.reduce((sum, r) => sum + (r.size || r.blob?.size || 0), 0);
  const main = rows.filter((r) => r.kind !== 'image');
  const images = rows.filter((r) => r.kind === 'image');
  box.replaceChildren(node('p', rows.length + ' ملف · ' + recoverSize(total) + '. الفيديوهات النهائية أولًا.', 'hint'));
  for (const r of main) box.append(recoverRow(r, known));
  if (images.length) {
    const more = button('عرض الصور (' + images.length + ')', () => {
      more.remove();
      const grid = node('div', null, 'gallery');
      for (const r of images) {
        const cell = node('div', null, 'asset');
        cell.append(recoverPreview(r), node('small', recoverLabel(r) + ' · ' + new Date(r.createdAt).toLocaleDateString('ar-MA')), button('تحميل', () => downloadBlob(r.blob, recoverName(r))));
        grid.append(cell);
      }
      box.append(grid);
    });
    box.append(more);
  }
}

function showRecoveredFiles() {
  go('settings');
  renderRecoveredFiles();
  setTimeout(() => $('recoverhead').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
}

$('recoverlist').onclick = renderRecoveredFiles;
