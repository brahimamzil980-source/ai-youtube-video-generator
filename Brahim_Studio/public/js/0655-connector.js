// Claude connector card in Settings: the MCP address to add in Claude, how many
// connections are active, and a button that disconnects them all.

async function refreshConnector() {
  let data = null;
  try {
    const r = await fetch('/api/mcp/connections', { cache: 'no-store' });
    if (r.ok) data = await r.json();
  } catch {}
  $('mcpcard').classList.toggle('hidden', !data?.enabled);
  if (!data?.enabled) return;
  $('mcpurl').textContent = data.url;
  $('mcpstatus').textContent = data.active ? '● مربوط: ' + data.active + ' ربط نشيط.' : '○ حتى ربط ما نشيط دابا.';
  $('mcpdisconnect').disabled = !data.active;
}

$('mcpcopy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('mcpurl').textContent);
    toast('تنسخ العنوان');
  } catch {
    toast('ما قدرتش ننسخ. نسخو باليد.');
  }
};

$('mcpdisconnect').onclick = async () => {
  if (!confirm('نقطع ربط Claude؟ غادي يخصك توافق من جديد باش يرجع.')) return;
  try {
    const r = await fetch('/api/mcp/connections', { method: 'DELETE' });
    if (!r.ok) throw Error();
    toast('تقطع ربط Claude');
  } catch {
    toast('ما قدرتش نقطع الربط. عاود.');
  }
  await refreshConnector();
};

onPage((page) => { if (page === 'settings') refreshConnector(); });
