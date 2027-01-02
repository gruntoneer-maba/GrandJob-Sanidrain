// HQ dashboard: everyone's jobs today, repeat visits due, van requests, low
// stock, tools needing attention and the devices in the
// shared folder. Works on a phone (one column) and a PC (a grid).
import { db } from './db.js';
import { settings, formatMoney } from './settings.js';
import { formatDateTime } from './report.js';
import { helpButton } from './views-help.js';
import { isLowStock } from './materials.js';
import { stockLevels, syncConfigured, syncSettings, syncAlerts, hqStatus, runSync, reviewQueue, deactivatedDevices } from './stock-service.js';
import { offNote, offButton, wireOffButtons } from './views-lock.js';
import { toolWarnings, TOOL_STATUS, holderName } from './tools.js';
import { dueState, dueText, sortByDue } from './contracts.js';
import { repeatVisits, assignmentGroups, assignmentText, lateCount } from './assign.js';
import { dashboardFigures, ageDays } from './hq.js';
import { h, $, $$, render, bar, toast, friendlyError } from './ui.js';

const firstLine = (s) => String(s || '').split('\n')[0];
const STAGE = { survey: 'Survey', surveyed: 'Surveyed', job: 'On the job', signed: 'Signed' };
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit' }) : '');
const ago = (ms) => {
  if (!ms) return 'never';
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

export async function viewHq() {
  const now = new Date();
  const [sums, contracts, requests, materials, tools, engineers, company, hq, sync, alerts, trust, localJobs] = await Promise.all([
    db.all('jobsums'), db.all('contracts'), db.allRequests(), db.allMaterials(), db.all('tools'),
    settings.engineers(), settings.company(), hqStatus(), syncSettings(), syncAlerts(), db.get('syncTrust'), db.allJobs(),
  ]);
  const money = (n) => formatMoney(n, company.currency);
  const f = dashboardFigures(sums, now);
  const forReview = await reviewQueue();
  const local = new Set(localJobs.map((j) => j.id));
  const visits = sortByDue(repeatVisits(contracts)).filter((c) => ['overdue', 'today', 'soon'].includes(dueState(c, now)));
  const overdueVisits = visits.filter((c) => dueState(c, now) === 'overdue').length;
  const given = assignmentGroups(contracts, sums);
  const toStart = [...given.waiting, ...given.started];
  const lateJobs = lateCount(given.waiting, now);
  const waiting = requests.filter((r) => r.status === 'requested');
  const levels = await stockLevels();
  const low = materials.filter((m) => m.active !== false && isLowStock({ ...m, stock: levels.get(m.id)?.total ?? m.stock }));
  const toolWarn = toolWarnings(tools, now);
  const connected = syncConfigured(sync);
  const off = await deactivatedDevices();
  const devices = Object.entries(trust || {}).filter(([, t]) => !t.self).map(([id, t]) => ({ id, ...t, off: off.get(id) || null }))
    .sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || ''));
  const maxDay = Math.max(1, ...f.days.map((d) => d.n));

  const tile = (n, label, go2, cls = '') => `<button class="tile ${cls}" ${go2.startsWith('#') ? `data-scroll="${h(go2)}"` : `data-go="${h(go2)}"`}><span class="tile-n">${h(n)}</span><span class="tile-l">${h(label)}</span></button>`;
  const jobLine = (s, showTime) => {
    const inner = `<span class="line-main"><span class="line-name">${h(s.customerName || s.title)}${s.site ? ` · ${h(s.site)}` : ''}</span>
      <span class="line-sub">${h([s.engineerName, s.clientName, s.ref].filter(Boolean).join(' · '))}</span></span>
      <span class="line-right"><span class="pill ${s.stage === 'signed' ? 'ok' : ''}">${h(STAGE[s.stage] || s.stage)}</span><span class="hint">${h(showTime ? timeOf(s.signedAt || s.startedAt) : `${ageDays(s.startedAt, now)} d`)}</span></span>`;
    return local.has(s.id) ? `<button class="line" data-go="/${s.stage === 'signed' || s.stage === 'job' ? 'job' : 'survey'}/${h(s.id)}">${inner}</button>` : `<div class="line static">${inner}</div>`;
  };

  render(`${bar({ title: 'HQ dashboard', back: '/settings', right: `${connected ? '<button class="icon-btn labelled" id="refresh" aria-label="Sync now"><span>Sync</span></button>' : ''}${helpButton('hq')}` })}
    <main class="hq">
      ${hq.mode && !hq.me ? '<div class="sync error"><span>This isn’t an HQ device: the figures are right, but approving and stock changes must be done on an HQ device.</span></div>' : ''}
      ${!connected ? '<div class="sync waiting"><span>Stock sync isn’t on, so this shows this device only. Turn it on to see every engineer’s work.</span><button data-go="/admin/sync">Set up</button></div>' : ''}
      <div class="tiles">
        ${tile(f.signedToday.length, 'Signed today', '#today')}
        ${tile(f.open.length, 'In progress', '#open')}
        ${tile(visits.length, overdueVisits ? `Visits due (${overdueVisits} late)` : 'Visits due this week', '/visits', overdueVisits ? 'warn' : '')}
        ${tile(given.waiting.length, lateJobs ? `Assigned, not started (${lateJobs} late)` : 'Assigned, not started', '/assigned', lateJobs ? 'warn' : '')}
        ${tile(forReview.length, 'Reports for review', '/reviews', forReview.length ? 'warn' : '')}
        ${tile(waiting.length, 'Van requests', '/admin/requests', waiting.length ? 'warn' : '')}
        ${tile(low.length, 'Low on stock', '/admin/materials', low.length ? 'warn' : '')}
        ${tile(toolWarn.length, 'Tools to check', '/admin/tools', toolWarn.length ? 'warn' : '')}
        ${tile(alerts.length, 'Security warnings', '/admin/sync', alerts.length ? 'bad' : '')}
      </div>

      <div class="hq-grid">
        <div class="card" id="today"><h2>Today <span class="count">${f.signedToday.length ? `${f.signedToday.length} signed${f.valueToday ? ` · ${h(money(f.valueToday))}` : ''}` : ''}</span></h2>
          ${f.signedToday.length || f.startedToday.length ? `<div class="lines">${[...f.signedToday, ...f.startedToday].map((s) => jobLine(s, true)).join('')}</div>` : '<p class="hint">Nothing signed or started yet today.</p>'}
        </div>

        <div class="card"><h2>Last 14 days</h2>
          <div class="bars" role="img" aria-label="Jobs signed per day over the last 14 days">${f.days.map((d) => `<div class="bar-col" title="${h(d.key)}: ${d.n}"><span class="bar-n">${d.n || ''}</span><span class="hbar" style="height:${Math.round((d.n / maxDay) * 100)}%"></span><span class="bar-l">${h(d.label)}<br>${d.date}</span></div>`).join('')}</div>
          ${f.engineers.length ? `<table class="mini"><thead><tr><th>Engineer</th><th>Today</th><th>7 days</th><th>Open</th></tr></thead><tbody>${f.engineers.map((e) => `<tr><td>${h(e.name)}</td><td>${e.today}</td><td>${e.week}</td><td>${e.open}</td></tr>`).join('')}</tbody></table>` : ''}
        </div>

        <div class="card" id="open"><h2>In progress <span class="count">(${f.open.length})</span></h2>
          ${f.open.length ? `<div class="lines">${f.open.slice(0, 12).map((s) => jobLine(s, false)).join('')}</div>${f.open.length > 12 ? `<p class="hint">And ${f.open.length - 12} more.</p>` : ''}<p class="hint">Days since started. Oldest first.</p>` : '<p class="hint">Nothing open.</p>'}
        </div>

        <div class="card" id="given"><h2>Assigned jobs</h2>
          ${toStart.length ? `<div class="lines">${toStart.slice(0, 10).map((c) => `<button class="line" data-go="/assign/${h(c.id)}"><span class="line-main"><span class="line-name">${h(c.customerName)} · ${h(c.name)}</span><span class="line-sub">${h([c.engineerName, firstLine(c.siteAddress)].filter(Boolean).join(' · '))}</span></span><span class="line-right"><span class="due ${given.waiting.includes(c) ? dueState(c, now) : 'later'}">${h(assignmentText(c, sums, now))}</span></span></button>`).join('')}</div>` : '<p class="hint">None waiting.</p>'}
          <div class="photo-add"><button class="btn primary" data-go="/assign/new">Assign a job</button><button class="btn" data-go="/assigned">See all</button></div>
        </div>

        <div class="card"><h2>Repeat visits due</h2>
          ${visits.length ? `<div class="lines">${visits.slice(0, 10).map((c) => `<button class="line" data-go="/contract/${h(c.id)}"><span class="line-main"><span class="line-name">${h(c.customerName)} · ${h(c.name)}</span><span class="line-sub">${h(firstLine(c.siteAddress))}${c.engineerId ? ` · ${h(engineers.find((e) => e.id === c.engineerId)?.name || '')}` : ''}</span></span><span class="line-right"><span class="due ${dueState(c, now)}">${h(dueText(c, now))}</span></span></button>`).join('')}</div>` : '<p class="hint">None due this week.</p>'}
        </div>

        <div class="card"><h2>Stock</h2>
          ${waiting.length ? `<p><strong>${waiting.length} van request${waiting.length === 1 ? '' : 's'} waiting</strong>: ${h(waiting.slice(0, 4).map((r) => r.engineerName).join(', '))}${waiting.length > 4 ? '…' : ''}. <button class="link" data-go="/admin/requests">Review</button></p>` : '<p class="hint">No van requests waiting.</p>'}
          ${low.length ? `<div class="lines">${low.slice(0, 8).map((m) => `<button class="line" data-go="/admin/material/${h(m.id)}"><span class="line-main"><span class="line-name">${h(m.name)}</span></span><span class="line-right"><span class="neg">${h(levels.get(m.id)?.total ?? m.stock)} ${h(m.unit)}</span></span></button>`).join('')}</div>` : '<p class="hint">Nothing low on stock.</p>'}
        </div>

        <div class="card"><h2>Tools</h2>
          ${toolWarn.length ? `<div class="lines">${toolWarn.slice(0, 8).map((t) => `<button class="line" data-go="/admin/tool/${h(t.id)}"><span class="line-main"><span class="line-name">${h(t.name)}</span><span class="line-sub">${h(holderName(t.holder, engineers))}</span></span><span class="line-right"><span class="pill warn">${h(t.status !== 'ok' ? TOOL_STATUS[t.status] : `Service ${t.serviceDue}`)}</span></span></button>`).join('')}</div>` : `<p class="hint">${tools.length ? 'All tools fine.' : 'No tools in the register yet.'}</p>`}
        </div>

        <div class="card"><h2>Devices</h2>
          ${devices.length ? `<div class="lines">${devices.map((d) => `<div class="line static"><span class="line-main"><span class="line-name">${h(d.name || 'Device')}${d.hq ? ` <span class="pill">HQ${d.hq.name ? ` · ${h(d.hq.name)}` : ''}</span>` : ''}${d.blocked ? ' <span class="neg">blocked</span>' : ''}</span>
            <span class="line-sub">Last change seen ${h(ago(d.lastSeen ? Date.parse(d.lastSeen) : 0))}</span>${offNote(d)}</span>${hq.me && connected ? `<span class="line-right">${offButton(d)}</span>` : ''}</div>`).join('')}</div>` : `<p class="hint">${connected ? 'No other devices in the shared folder yet.' : 'Stock sync is off.'}</p>`}
          ${alerts.length ? `<p class="error-text">${alerts.length} security warning${alerts.length === 1 ? '' : 's'}. <button class="link" data-go="/admin/sync">See them</button></p>` : ''}
          <p class="hint">${hq.me ? `This is an HQ device for ${h(hq.name)}.` : hq.mode ? '' : 'No HQ devices yet.'} Last sync on this device: ${h(sync.lastSyncAt ? formatDateTime(sync.lastSyncAt) : 'never')}.</p>
        </div>
      </div>
    </main>`);

  const at = location.hash;
  wireOffButtons(() => { if (location.hash === at) viewHq(); });
  $$('[data-scroll]').forEach((b) => b.addEventListener('click', () => document.querySelector(b.dataset.scroll)?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
  $('#refresh')?.addEventListener('click', async () => {
    const btn = $('#refresh');
    const here = location.hash;
    btn.disabled = true;
    try { await runSync(); toast('Synced'); } catch (e) { toast(friendlyError(e), 6000); }
    if (location.hash === here) viewHq();
  });
}

