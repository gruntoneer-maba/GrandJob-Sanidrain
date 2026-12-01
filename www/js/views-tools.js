// Tool register screens.
//   /tools              engineer: my tools, check them, report a problem
//   /admin/tools        HQ: every tool, by who has it
//   /admin/tool/<id>    HQ: add or edit a tool, move it, see its history
import { db } from './db.js';
import { settings } from './settings.js';
import { formatDateTime } from './report.js';
import { vanId } from './stock.js';
import { syncSoon, canDoHq } from './stock-service.js';
import { helpButton } from './views-help.js';
import { isAdminUnlocked } from './admin-lock.js';
import {
  TOOL_KINDS, TOOL_STATUS, newTool, holderName, holderOptions, groupByHolder, toolWarnings, describeChange,
} from './tools.js';
import { h, $, $$, render, go, bar, toast, ask, sheet, combo } from './ui.js';

const saveBar = (label = 'Save') => `<div class="actions"><div class="fab-row"><button class="btn go" id="save">${h(label)}</button></div></div>`;
const putTool = async (t) => { const r = await db.putShared('tool', t); syncSoon(); return r; };

const statusPill = (t) => (t.status && t.status !== 'ok' ? ` <span class="pill ${t.status === 'retired' ? '' : 'warn'}">${h(TOOL_STATUS[t.status] || t.status)}</span>` : '');
const toolSub = (t) => [t.kind, t.serial && `S/N ${t.serial}`, t.assetTag && `Tag ${t.assetTag}`, t.serviceDue && `Service ${t.serviceDue}`].filter(Boolean).join(' · ');

// ---------------------------------------------------------------- engineer

export async function viewMyTools() {
  const [engineers, current, all] = await Promise.all([settings.engineers(), settings.currentEngineer(), db.all('tools')]);
  const eng = current || engineers[0];
  const mine = all.filter((t) => t.holder === vanId(eng?.id) && t.status !== 'retired').sort((a, b) => a.name.localeCompare(b.name));
  const lastCheck = mine.map((t) => t.checkedAt).filter(Boolean).sort().at(0);
  render(`${bar({ title: 'My tools', back: '/settings', right: helpButton('tools') })}
    <main>
      <div class="card">
        <h2>${h(eng?.name || 'Engineer')}’s tools <span class="count">${mine.length ? `(${mine.length})` : ''}</span></h2>
        ${mine.length ? `<div class="lines">${mine.map((t) => `<button class="line" data-tool="${h(t.id)}">
            <span class="line-main"><span class="line-name">${h(t.name)}${statusPill(t)}</span><span class="line-sub">${h(toolSub(t))}</span></span>
            <span class="line-right"><span class="hint">${t.checkedAt ? `Checked ${h(formatDateTime(t.checkedAt))}` : 'Not checked'}</span></span></button>`).join('')}</div>
          <p class="hint">${lastCheck ? `Oldest check: ${h(formatDateTime(lastCheck))}.` : ''} Tap a tool to report a problem or hand it back.</p>`
        : '<p class="hint">No tools are booked out to you. HQ adds tools in Settings → Tool register.</p>'}
      </div>
      ${isAdminUnlocked() && (await canDoHq()) ? '<p style="text-align:center"><button class="link" data-go="/admin/tools">Open the full tool register</button></p>' : ''}
    </main>
    ${mine.length ? '<div class="actions"><div class="fab-row"><button class="btn go" id="check">Check my tools</button></div></div>' : ''}`);

  $('#check')?.addEventListener('click', async () => {
    const got = await sheet(`<h3>Check your tools</h3><p class="hint">Tick each tool you have with you now.</p>
      <div class="lines">${mine.map((t) => `<label class="agree"><input type="checkbox" data-have="${h(t.id)}" checked><span>${h(t.name)}${t.serial ? ` <small>S/N ${h(t.serial)}</small>` : ''}</span></label>`).join('')}</div>
      <div class="btns"><button class="btn" data-a="0">Cancel</button><button class="btn go" data-a="1">Confirm</button></div>`, (s, close) => {
      s.querySelector('[data-a="0"]').onclick = () => close(null);
      s.querySelector('[data-a="1"]').onclick = () => close(Object.fromEntries([...s.querySelectorAll('[data-have]')].map((c) => [c.dataset.have, c.checked])));
    });
    if (!got) return;
    const at = new Date().toISOString();
    let missing = 0;
    for (const t of mine) {
      if (got[t.id]) await putTool({ ...t, checkedAt: at, checkedBy: eng?.name || '', status: t.status === 'missing' ? 'ok' : t.status });
      else { missing++; await putTool({ ...t, status: 'missing', notes: `Not found at check by ${eng?.name || 'engineer'}` }); }
    }
    toast(missing ? `Checked. ${missing} tool${missing === 1 ? '' : 's'} reported missing to HQ.` : 'All tools checked', 5000);
    viewMyTools();
  });
  $$('[data-tool]').forEach((b) => b.addEventListener('click', async () => {
    const t = mine.find((x) => x.id === b.dataset.tool);
    const r = await sheet(`<h3>${h(t.name)}</h3><p class="hint">${h(toolSub(t))}</p>
      <label class="field"><span>What’s wrong? <em>(optional)</em></span><input class="input" id="tn" placeholder="e.g. hose leaking at the reel"></label>
      <div class="stack">
        <button class="btn block" data-a="repair">Needs repair</button>
        <button class="btn block" data-a="missing">It’s missing</button>
        <button class="btn block" data-a="back">Handed back to HQ</button>
        ${t.status !== 'ok' ? '<button class="btn block" data-a="ok">It’s fine now</button>' : ''}
        <button class="btn block" data-a="0">Cancel</button>
      </div>`, (s, close) => s.querySelectorAll('[data-a]').forEach((x) => x.addEventListener('click', () => close(x.dataset.a === '0' ? null : { a: x.dataset.a, note: s.querySelector('#tn').value.trim() }))));
    if (!r) return;
    const by = eng?.name || '';
    if (r.a === 'back') await putTool({ ...t, holder: 'warehouse', notes: r.note || `Handed back by ${by}` });
    else await putTool({ ...t, status: r.a, notes: r.note || (r.a === 'ok' ? '' : `${TOOL_STATUS[r.a]} (reported by ${by})`) });
    toast('Saved. HQ will see it after the next sync.');
    viewMyTools();
  }));
}

// ---------------------------------------------------------------- HQ register

export async function adminTools() {
  const [engineers, all] = await Promise.all([settings.engineers(), db.all('tools')]);
  const groups = groupByHolder(all, engineers);
  const warn = toolWarnings(all);
  const q = sessionStorage.getItem('gj.toolq') || '';
  render(`${bar({ title: 'Tool register', back: '/settings', right: helpButton('tools') })}
    <main>
      ${warn.length ? `<div class="sync waiting"><span>${warn.length} tool${warn.length === 1 ? ' needs' : 's need'} attention: ${h(warn.slice(0, 3).map((t) => `${t.name} (${t.status !== 'ok' ? TOOL_STATUS[t.status] : `service ${t.serviceDue}`})`).join(', '))}${warn.length > 3 ? '…' : ''}</span></div>` : ''}
      <input class="search" id="q" type="search" placeholder="Search name, serial, tag or engineer" value="${h(q)}">
      <div id="groups"></div>
    </main>${saveBar('Add a tool')}`);
  const draw = () => {
    const s = $('#q').value.trim().toLowerCase();
    const match = (t, g) => !s || [t.name, t.serial, t.assetTag, t.kind, g.name].some((v) => (v || '').toLowerCase().includes(s));
    const shown = groups.map((g) => ({ ...g, tools: g.tools.filter((t) => match(t, g)) })).filter((g) => g.tools.length);
    $('#groups').innerHTML = shown.length ? shown.map((g) => `<div class="card"><h2>${h(g.name)} <span class="count">(${g.tools.length})</span></h2>
      <div class="lines">${g.tools.map((t) => `<button class="line" data-go="/admin/tool/${h(t.id)}">
        <span class="line-main"><span class="line-name">${h(t.name)}${statusPill(t)}</span><span class="line-sub">${h(toolSub(t))}</span></span>
        <span class="line-right"><span class="hint">${t.lastUsedAt ? `Used ${h(formatDateTime(t.lastUsedAt))}` : t.checkedAt ? `Checked ${h(formatDateTime(t.checkedAt))}` : ''}</span></span></button>`).join('')}</div></div>`).join('')
      : `<div class="empty"><strong>${s ? 'No matches' : 'No tools yet'}</strong>${s ? '' : 'Add jetters, cameras, locators and other kit, and book each one out to an engineer.'}</div>`;
    $$('#groups [data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  };
  $('#q').addEventListener('input', (e) => { sessionStorage.setItem('gj.toolq', e.target.value); draw(); });
  $('#save').onclick = () => go('/admin/tool/new');
  draw();
}

export async function adminTool(id) {
  const engineers = await settings.engineers();
  const isNew = id === 'new';
  const t = isNew ? newTool() : await db.getRec('tools', id);
  if (!t) { go('/admin/tools', { replace: true }); return; }
  const history = isNew ? [] : await db.historyOf('tool', id);
  const lines = history.map((v, i) => ({ v, text: describeChange(history[i - 1], v, engineers) })).reverse().slice(0, 30);
  const opt = (list, value) => list.map(([v, l]) => `<option value="${h(v)}" ${v === value ? 'selected' : ''}>${h(l)}</option>`).join('');
  render(`${bar({ title: isNew ? 'New tool' : t.name, back: '/admin/tools' })}
    <main>
      <form class="card" id="f">
        <label class="field"><span>Name</span><input class="input" name="name" value="${h(t.name)}" placeholder="e.g. Ridgid jetter 3000 psi"></label>
        <label class="field"><span>Type</span><input class="input" name="kind" value="${h(t.kind)}"></label>
        <div class="row2">
          <label class="field"><span>Serial number <em>(optional)</em></span><input class="input" name="serial" value="${h(t.serial)}" autocapitalize="characters"></label>
          <label class="field"><span>Asset tag <em>(optional)</em></span><input class="input" name="assetTag" value="${h(t.assetTag)}" autocapitalize="characters"></label>
        </div>
        <div class="row2">
          <label class="field"><span>Who has it</span><select class="input" name="holder">${opt(holderOptions(engineers), t.holder)}</select></label>
          <label class="field"><span>Status</span><select class="input" name="status">${opt(Object.entries(TOOL_STATUS), t.status)}</select></label>
        </div>
        <label class="field"><span>Service or calibration due <em>(optional)</em></span><input class="input" name="serviceDue" type="date" value="${h(t.serviceDue)}"></label>
        <label class="field"><span>Notes <em>(optional)</em></span><input class="input" name="notes" value="${h(t.notes)}"></label>
        ${isNew ? '' : `<p class="hint">${t.lastUsedAt ? `Last used ${h(formatDateTime(t.lastUsedAt))}${t.lastJobRef ? ` on job ${h(t.lastJobRef)}` : ''}. ` : ''}${t.checkedAt ? `Checked ${h(formatDateTime(t.checkedAt))} by ${h(t.checkedBy || 'engineer')}.` : 'Not checked yet.'}</p>`}
      </form>
      ${lines.length ? `<div class="card"><h2>History</h2><div class="moves">${lines.map(({ v, text }) => `<div class="move"><span>${h(text)}<br><small>${h(formatDateTime(v.updatedAt))}${v.updatedBy ? ` · ${h(v.updatedBy)}` : ''}</small></span></div>`).join('')}</div></div>` : ''}
    </main>${saveBar(isNew ? 'Add tool' : 'Save')}`);
  const kind = $('#f').elements.namedItem('kind');
  combo(kind, { options: (q) => TOOL_KINDS.filter((k) => k.toLowerCase().includes(q.toLowerCase())).map((label) => ({ label })), onPick: (it) => { kind.value = it.label; }, max: 12 });
  $('#save').onclick = async () => {
    const f = $('#f');
    const d = Object.fromEntries(new FormData(f));
    if (!d.name.trim()) { toast('Give the tool a name.'); f.elements.namedItem('name').focus(); return; }
    const here = location.hash;
    const cur = await settings.currentEngineer();
    await putTool({ ...t, ...d, name: d.name.trim(), updatedBy: cur?.name ? `${cur.name} (admin)` : 'HQ' });
    toast(isNew ? 'Tool added' : `Saved${d.holder !== t.holder ? `: now with ${holderName(d.holder, engineers)}` : ''}`);
    if (location.hash === here) go('/admin/tools');
  };
}

// ---------------------------------------------------------------- on a job

/** Tools the job's engineer has, as chips to tick on the job. */
export async function toolsUsedHtml(job) {
  const all = (await db.all('tools')).filter((t) => t.status !== 'retired');
  if (!all.length) return '';
  const used = new Set(job.toolsUsed || []);
  const theirs = all.filter((t) => t.holder === vanId(job.engineerId) || used.has(t.id)).sort((a, b) => a.name.localeCompare(b.name));
  return `<h2>Tools used <span class="count">${used.size ? `(${used.size})` : ''}</span></h2>
    ${theirs.length ? `<div class="chips">${theirs.map((t) => `<label class="chip"><input type="checkbox" data-tool-used="${h(t.id)}" ${used.has(t.id) ? 'checked' : ''}><span>${h(t.name)}${t.serial ? ` · ${h(t.serial)}` : ''}</span></label>`).join('')}</div>`
      : '<p class="hint">No tools are booked out to this engineer.</p>'}
    <p class="hint">For HQ’s tool register. Not shown on the customer’s report.</p>`;
}

export function wireToolsUsed(el, job, onChange) {
  el.querySelectorAll('[data-tool-used]').forEach((c) => c.addEventListener('change', () => {
    const set = new Set(job.toolsUsed || []);
    if (c.checked) set.add(c.dataset.toolUsed); else set.delete(c.dataset.toolUsed);
    job.toolsUsed = [...set];
    onChange();
  }));
}

/** After sign-off: note on each tool that it was used on this job. */
export async function recordToolUse(job) {
  if (!job.toolsUsed?.length) return;
  const at = job.customerSignedAt || new Date().toISOString();
  for (const id of job.toolsUsed) {
    const t = await db.getRec('tools', id);
    if (t) await putTool({ ...t, lastUsedAt: at, lastJobRef: job.ref, updatedBy: job.engineerName || '' });
  }
}
