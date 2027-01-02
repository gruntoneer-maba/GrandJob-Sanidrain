// GrandJob Sanidrain — local-first engineer app for drain cleaning and pest control.
// Every job starts with a site survey for a client company; the job report and
// the survey use that client's logo and layout.
import { db, requestPersistentStorage, removeDemo } from './db.js';
import { demoBanner } from './demo.js';
import { pickCustomer, saveCustomerFromJob, viewCustomers, viewCustomer } from './views-customers.js';
import { viewVisits, viewContract, visitSigned, scheduleReminders, listenForReminderTaps } from './views-visits.js';
import { assignedHtml, instructionsCard, assignmentsSynced, viewAssigned, viewAssign } from './views-assign.js';
import { repeatVisits } from './assign.js';
import { dueCount } from './contracts.js';
import { shareJobSummary, removeJobSummary } from './hq.js';
import { hqStatus, reviewQueue, thisDeviceLock } from './stock-service.js';
import { reviewPanel, afterFinished, canEditForReview } from './views-review.js';
import { settings, formatMoney } from './settings.js';
import { SignaturePad } from './signature.js';
import { formatDateTime } from './report.js';
import { lineTotal, materialTotals, applyStockForJob } from './materials.js';
import { maybeAutoBackup, autoCopyReport } from './services.js';
import { viewMyTools, toolsUsedHtml, wireToolsUsed, recordToolUse } from './views-tools.js';
import { hideSplash, onRestoredPhoto } from './native.js';
import {
  h, $, $$, render, go, setRouter, runCleanups, onLeave, hideOverlays, bar, toast, ask, sheet,
  uuid, friendlyError, ICON, combo, unitCombo, watchKeyboard, root, appEl, setRoot, isWide, setStaleCheck,
} from './ui.js';
import { getClient, allClients, termsFor } from './clients.js';
import { sectionsFor, formHtml, wireForm, missingRequired, filledSections, displayValue, tableRows } from './forms.js';
import { photoCards, blobUrls, PHOTO_INPUTS, pendingCapture, forgetCapture, addPhotoTo } from './photos-ui.js';
import { clientLogoUrls, logoThumb } from './clients-ui.js';
import { emailFlow, shareReport, savePdfAs, cloudButton, wireCloudButton } from './report-actions.js';
import { viewSurvey, viewSurveySign, viewSurveyDone, startNewSurvey, surveyState } from './views-survey.js';
import { recommendationLines } from './inspection.js';
import { viewWelcome, viewSetup } from './setup.js';
import { UNITS, libraryFor, matchesTrades, searchMatch } from './trades.js';
import { viewSettings, viewAdmin } from './admin.js';
import { viewExpenses, viewExpense } from './views-expenses.js';
import { viewVan } from './views-stock.js';
import { viewHelp } from './views-help.js';
import { stockSettings, stockLevels, syncSoon, startAutoSync, onSyncChange } from './stock-service.js';
import { jobLocation, vanId } from './stock.js';
import { requireAdmin } from './admin-lock.js';
import { licence } from './licence.js';
import { viewActivate } from './views-activate.js';
import { viewDeactivated } from './views-lock.js';
import { ensureBrandLogo } from './brand.js';

const live = new Set();

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

// One screen loads at a time. If another is asked for meanwhile, the one
// loading is out of date: it stops drawing, and the newest one loads next.
let routing = false;
let routeAgain = false;
setStaleCheck(() => routeAgain);
let lockShown = false; // the "deactivated" screen is showing
async function route() {
  if (routing) { routeAgain = true; hideOverlays(); return; }
  routing = true;
  try {
    do {
      routeAgain = false;
      // A screen that went out of date while loading wasn't drawn, so wiring up its
      // buttons can fail. That mustn't stop the newest screen from loading.
      try { await routeOnce(); } catch (e) { if (!routeAgain) throw e; }
    } while (routeAgain);
  } finally {
    routing = false;
  }
}

async function routeOnce() {
  runCleanups();
  live.clear();
  hideOverlays();
  const [, view = '', id = '', sub = ''] = (location.hash.slice(1) || '/').split('/');
  setRoot(appEl);

  // Only devices activated by Sanidrain can use the app.
  if (!(await licence()).ok) return viewActivate(() => route());
  // Switched off by HQ: nothing else opens until HQ switches it on again.
  const lock = await thisDeviceLock();
  lockShown = !!lock;
  if (lock) return viewDeactivated(lock);
  if (view === 'help') return viewHelp(id);
  if (!(await settings.setupDone())) {
    if (view === 'setup') return viewSetup(id);
    return viewWelcome();
  }
  // Tablets and PCs: list on the left, the chosen item on the right.
  if (isWide()) {
    if (view === '' || view === 'job' || view === 'survey') {
      return split(() => viewList({ selected: id }), id ? () => (view === 'survey' ? viewSurvey(id, sub) : viewJob(id, sub)) : () => placeholder('Choose a survey or job from the list, or start a new site survey.'));
    }
    if (view === 'expenses' || view === 'expense') {
      return split(() => viewExpenses({ selected: id }), id ? () => viewExpense(id) : () => placeholder('Choose a receipt, or add a new one.'));
    }
  }
  switch (view) {
    case 'survey': return viewSurvey(id, sub);
    case 'ssign': return viewSurveySign(id, sub || 'contact');
    case 'sdone': return viewSurveyDone(id);
    case 'job': return viewJob(id, sub);
    case 'reviews': sessionStorage.setItem('gj.tab', 'review'); return viewList();
    case 'sign': return viewSign(id, sub || 'customer');
    case 'done': return viewDone(id);
    case 'van': return viewVan();
    case 'tools': return viewMyTools();
    case 'customers': return viewCustomers();
    case 'customer': return viewCustomer(id);
    case 'visits': return viewVisits();
    case 'assigned': return viewAssigned();
    case 'assign': return viewAssign(id, sub);
    case 'contract': return viewContract(id, sub);
    case 'expenses': return viewExpenses();
    case 'expense': return viewExpense(id);
    case 'settings': return viewSettings();
    case 'admin': return viewAdmin(id, sub);
    default: return viewList();
  }
}
setRouter(route);

async function split(left, right) {
  const keep = document.getElementById('paneList')?.scrollTop || 0;
  appEl.innerHTML = '<div class="split"><aside class="pane pane-list" id="paneList"></aside><section class="pane pane-detail" id="paneDetail"></section></div>';
  const L = document.getElementById('paneList');
  const D = document.getElementById('paneDetail');
  setRoot(L);
  await left();
  L.scrollTop = keep;
  setRoot(D);
  await right();
}

function placeholder(text) {
  render(`<div class="pane-empty">${ICON.receipt}<p>${h(text)}</p></div>`);
}

function stateLabel(job) {
  if (job.stage === 'survey') return surveyState(job);
  if (job.status !== 'signed') return job.pendingCustomer ? 'Waiting for engineer signature' : 'Job in progress';
  if (job.emails?.length) return `Emailed ${formatDateTime(job.emails.at(-1).at)}`;
  return 'Signed · not emailed yet';
}

const tabOf = (j) => (j.status === 'signed' ? 'signed' : j.stage === 'survey' ? 'surveys' : 'todo');

// ---------------------------------------------------------------------------
// List: surveys, jobs in progress, signed jobs
// ---------------------------------------------------------------------------

async function viewList({ selected = '' } = {}) {
  const tab = sessionStorage.getItem('gj.tab') || 'surveys';
  const query = sessionStorage.getItem('gj.q') || '';
  const [company, backup, clients, contracts, me] = await Promise.all([settings.company(), settings.backup(), allClients(), db.all('contracts'), settings.currentEngineer()]);
  const visitsDue = dueCount(repeatVisits(contracts), new Date(), me?.id || '');
  const clientName = (id) => clients.find((c) => c.id === id)?.name || '';
  const nudge = !backup.password
    ? { cls: 'waiting', text: 'Backups aren’t set up yet. If this device is lost, so are your surveys and jobs.', btn: 'Set up' }
    : backup.lastError ? { cls: 'error', text: `Last backup had a problem: ${backup.lastError}`, btn: 'Check' } : null;

  const hqDevice = (await hqStatus()).me;
  const fromHq = await assignedHtml(contracts, me);
  render(`${bar({ brand: true, settings: true, right: `${hqDevice ? '<button class="icon-btn labelled" data-go="/admin/hq" aria-label="HQ dashboard"><span>HQ</span></button>' : ''}<button class="icon-btn labelled" data-go="/expenses" aria-label="Expenses">${ICON.receipt}<span>Expenses</span></button>` })}
    <main>
      ${nudge ? `<div class="sync ${nudge.cls}"><span>${h(nudge.text)}</span><button data-go="/admin/backup">${nudge.btn}</button></div>` : ''}
      ${visitsDue ? `<div class="sync waiting" id="visitsDue"><span>${visitsDue} repeat visit${visitsDue === 1 ? ' is' : 's are'} due this week</span><button data-go="/visits">See visits</button></div>` : ''}
      ${fromHq}
      <p class="company-line">${h(company.name)}</p>
      <div class="tabs" role="tablist">
        <button role="tab" data-tab="surveys" aria-selected="${tab === 'surveys'}">Surveys <span id="c-surveys"></span></button>
        <button role="tab" data-tab="todo" aria-selected="${tab === 'todo'}">Jobs <span id="c-todo"></span></button>
        <button role="tab" data-tab="signed" aria-selected="${tab === 'signed'}">Signed <span id="c-signed"></span></button>
        ${hqDevice ? `<button role="tab" data-tab="review" aria-selected="${tab === 'review'}">For review <span id="c-review"></span></button>` : ''}
      </div>
      <input class="search" id="q" type="search" placeholder="Search customer, address, client or ref" value="${h(query)}">
      <div id="list"></div>
    </main>
    <div class="actions"><div class="fab-row"><button class="btn go" id="new">Start a site survey</button></div></div>`);

  const draw = async () => {
    const jobs = await db.allJobs();
    const by = { surveys: [], todo: [], signed: [] };
    for (const j of jobs) by[tabOf(j)].push(j);
    by.signed.sort((a, b) => (b.customerSignedAt || '').localeCompare(a.customerSignedAt || ''));
    for (const k of Object.keys(by)) $(`#c-${k}`).textContent = by[k].length ? `(${by[k].length})` : '';
    const queue = hqDevice ? await reviewQueue() : [];
    if (!$('#list')) return; // left the list meanwhile
    if ($('#c-review')) $('#c-review').textContent = queue.length ? `(${queue.length})` : '';
    let current = sessionStorage.getItem('gj.tab') || 'surveys';
    if (current === 'review' && !hqDevice) current = 'surveys';
    const q = ($('#q')?.value || '').trim().toLowerCase();
    if (current === 'review') {
      const list = queue.filter((r) => !q || [r.customerName, r.site, r.ref, r.engineerName, r.clientName].some((v) => (v || '').toLowerCase().includes(q)));
      $('#list').innerHTML = list.length ? list.map((r) => {
        const inner = `<div class="who">${h(r.customerName || r.site || 'Report')}</div>
          <div class="client">${h(r.clientName || '')}</div>
          <div class="what">${h(r.kind === 'survey' ? 'Survey report' : 'Job report')}${r.site ? ` · ${h(r.site)}` : ''}</div>
          <div class="meta"><span>${h(r.ref)}</span><span>${h(r.engineerName)}</span><span>${h(formatDateTime(r.sentAt))}</span>
          <span class="state">${r.here ? 'For review' : r.locked ? 'Encrypted for other HQ devices. Opens here once the engineer’s device or another HQ device syncs' : 'On its way: arrives at the next sync'}</span></div>`;
        return r.here ? `<button class="docket review" data-go="/${r.kind === 'survey' ? 'survey' : 'job'}/${h(r.jobId)}">${inner}</button>` : `<div class="docket review waiting">${inner}</div>`;
      }).join('') : `<div class="empty"><strong>Nothing to review</strong>${q ? `Nothing matches “${h(q)}”.` : 'Surveys and signed jobs from engineers appear here before they go to the customer or client.'}</div>`;
      $$('[data-go]', $('#list')).forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
      return;
    }
    const list = (by[current] || []).filter((j) => !q || [j.customerName, j.siteAddress, j.jobTitle, j.ref, j.survey?.ref, j.clientRef, clientName(j.clientId)]
      .some((v) => (v || '').toLowerCase().includes(q)));
    const el = $('#list');
    if (!list.length) {
      el.innerHTML = q ? `<div class="empty"><strong>No matches</strong>Nothing matches “${h(q)}”.</div>`
        : current === 'surveys' ? '<div class="empty"><strong>No site surveys</strong>Every job starts with a site survey. Tap “Start a site survey” when you arrive on site.</div>'
          : current === 'todo' ? '<div class="empty"><strong>No jobs in progress</strong>Finish a site survey, then start the job from it.</div>'
            : '<div class="empty"><strong>No signed jobs yet</strong>Jobs appear here once the customer and engineer sign.</div>';
      return;
    }
    const cls = (j) => (j.status === 'signed' ? (j.emails?.length ? 'signed-synced' : 'signed-pending') : j.stage === 'survey' ? (j.survey?.status === 'done' ? 'survey-done' : 'survey') : 'draft');
    el.innerHTML = list.map((j) => `
      <button class="docket ${cls(j)}${j.id === selected ? ' sel' : ''}" data-id="${h(j.id)}">
        <div class="who">${h(j.customerName || j.siteAddress.split('\n')[0] || (j.stage === 'survey' ? 'New site survey' : 'New job'))}</div>
        <div class="client">${h(clientName(j.clientId))}</div>
        <div class="what">${h(j.stage === 'survey' ? (j.siteAddress || 'No details yet') : (j.jobTitle || j.siteAddress || 'No details yet'))}</div>
        <div class="meta"><span>${h(j.clientRef || (j.stage === 'survey' ? j.survey?.ref : j.ref))}</span><span>${h(j.engineerName || '')}</span>
        <span>${h(formatDateTime(j.customerSignedAt || j.updatedAt))}</span>
        <span class="state">${h(stateLabel(j))}</span></div>
      </button>`).join('');
    $$('.docket', el).forEach((d) => d.addEventListener('click', () => {
      const j = list.find((x) => x.id === d.dataset.id);
      if (j?.stage === 'survey') {
        const sv = j.survey || {};
        go(sv.status !== 'done' && (sv.pendingContact || sv.contactSkipped) ? `/ssign/${j.id}/engineer` : `/survey/${j.id}`);
        return;
      }
      go(j?.pendingCustomer ? `/sign/${d.dataset.id}/engineer` : `/job/${d.dataset.id}`);
    }));
  };

  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    sessionStorage.setItem('gj.tab', b.dataset.tab);
    $$('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    draw();
  }));
  $('#q').addEventListener('input', (e) => { sessionStorage.setItem('gj.q', e.target.value); draw(); });
  $('#new').onclick = startNewSurvey;
  live.add(draw);
  window.addEventListener('gj:changed', draw);
  onLeave(() => window.removeEventListener('gj:changed', draw));
  await draw();
}

// ---------------------------------------------------------------------------
// Job editor
// ---------------------------------------------------------------------------

async function viewJob(id, sub = '') {
  const job = await db.getJob(id);
  if (!job) { go('/', { replace: true }); return; }
  if (job.stage === 'survey') { go(`/survey/${id}`, { replace: true }); return; }
  const reviewing = job.status === 'signed' && sub === 'edit' && (await canEditForReview(job, 'job'));
  if (job.status === 'signed' && !reviewing) return viewSignedJob(job);
  job.materials = job.materials || [];
  job.values = job.values || {};
  const [engineers, company, client] = await Promise.all([settings.engineers(), settings.company(), getClient(job.clientId)]);
  const sections = sectionsFor(client, 'job');
  const logos = await clientLogoUrls([client]);

  const field = (name, label, { type = 'text', area = false, hint = '', optional = false, attrs = '' } = {}) => `
    <label class="field"><span>${h(label)}${optional ? ' <em>(optional)</em>' : ''}</span>
      ${area ? `<textarea class="input" name="${name}" ${attrs}>${h(job[name])}</textarea>`
      : `<input class="input" name="${name}" type="${type}" value="${h(job[name])}" ${attrs}>`}
    </label>${hint ? `<p class="hint">${h(hint)}</p>` : ''}`;

  const sv = job.survey;
  render(`${bar({ title: reviewing ? `Review: ${job.customerName || job.ref}` : job.customerName || 'New job', back: reviewing ? `/job/${job.id}` : '/' })}
    ${reviewing ? '<div class="sync waiting" style="margin:0"><span>You’re changing a signed job for review. The customer’s signature stays. The report will say it was reviewed by HQ. Stock isn’t changed.</span></div>' : ''}
    <main class="cols"><div class="col">
      ${await instructionsCard(job)}
      <form id="f" autocomplete="off">
        <div class="card">
          <div class="client-line">${logoThumb(logos[client.id], client.name)}<div style="flex:1"><strong>${h(client.name)}</strong>
            ${sv ? `<br><button type="button" class="link" data-go="/survey/${h(job.id)}">Site survey ${h(sv.ref)}${sv.completedAt ? `, ${h(formatDateTime(sv.completedAt))}` : ''}</button>` : ''}</div></div>
          ${sv && recommendationLines(sv).length ? `<div class="hint recs" style="margin:10px 0 0"><strong>Key recommendations from the survey</strong><ul>${recommendationLines(sv).map((l) => `<li>${h(l)}</li>`).join('')}</ul></div>` : ''}
          <label class="field" style="margin-top:12px"><span>${h(client.refLabel)}${client.refRequired ? '' : ' <em>(optional)</em>'}</span>
            <input class="input" name="clientRef" value="${h(job.clientRef)}" autocapitalize="characters"></label>
        </div>
        <div class="card">
          <div class="card-head"><h2>Customer</h2><button type="button" class="btn small" id="pickCust">Saved customers</button></div>
          ${field('customerName', 'Customer / occupier', { attrs: 'autocapitalize="words"' })}
          ${field('siteAddress', 'Site address', { area: true, attrs: 'rows="2" style="min-height:76px"' })}
          <div class="row2">
            ${field('siteContact', 'Site contact', { optional: true, attrs: 'autocapitalize="words"' })}
            ${field('siteContactPhone', 'Contact phone', { type: 'tel', optional: true, attrs: 'inputmode="tel"' })}
          </div>
          <div class="row2">
            ${field('customerPhone', 'Phone', { type: 'tel', optional: true, attrs: 'inputmode="tel"' })}
            ${field('customerEmail', 'Email', { type: 'email', optional: true, attrs: 'inputmode="email"' })}
          </div>
        </div>
        <div class="card">
          <h2>The job</h2>
          <label class="field"><span>Engineer</span><select class="input" name="engineerId">
            ${engineers.map((e) => `<option value="${h(e.id)}" ${e.id === job.engineerId ? 'selected' : ''}>${h(e.name)}</option>`).join('')}
          </select></label>
          ${field('jobTitle', 'What’s the job?', { attrs: 'placeholder="e.g. Unblock foul drain and fit RatStop"' })}
          ${field('workDone', 'Work carried out', { area: true, hint: 'This is what the customer signs for.' })}
          ${field('notes', 'Notes and recommendations', { area: true, optional: true, hint: 'Shown on the report.', attrs: 'style="min-height:80px"' })}
          <p class="hint">Started ${h(formatDateTime(job.startedAt))} · Ref ${h(job.ref)}</p>
        </div>
      </form>
      <div id="job-form">${formHtml(sections, job.values)}</div>
      </div><div class="col">
      <div class="card" id="materials"></div>
      <div class="card" id="toolsUsed" hidden></div>
      <div class="card" id="photos-before"></div>
      <div class="card" id="photos-after"></div>
      <p style="text-align:center"><button class="link" id="del" style="color:var(--red)">Delete this job</button></p>
    </div></main>
    ${PHOTO_INPUTS}
    <div class="actions"><div class="fab-row"><button class="btn go" id="sign">${reviewing ? 'Done editing' : 'Get sign-off'}</button></div></div>`);

  const pane = root;
  if (reviewing) $('#del').hidden = true;
  if (!job.engineerId && engineers[0]) { job.engineerId = engineers[0].id; job.engineerName = engineers[0].name; }

  let saveTimer;
  let deleted = false;
  const save = () => (deleted ? null : db.putJob(job).then(() => live.forEach((fn) => fn())));
  $('#pickCust')?.addEventListener('click', async () => {
    const fill = await pickCustomer();
    if (!fill) return;
    Object.assign(job, fill);
    for (const [k, v] of Object.entries(fill)) { const el = $(`#f [name=${k}]`); if (el) el.value = v; }
    pane.querySelector('.bar h1').textContent = job.customerName || 'New job';
    await db.putJob(job);
    toast(`Filled in ${job.customerName}`);
  });
  $('#f').addEventListener('input', (e) => {
    const n = e.target.name;
    if (!n) return;
    if (n === 'engineerId') {
      job.engineerId = e.target.value;
      job.engineerName = engineers.find((x) => x.id === e.target.value)?.name || '';
      settings.setCurrentEngineer(job.engineerId);
    } else {
      job[n] = e.target.value;
    }
    if (n === 'customerName') pane.querySelector('.bar h1').textContent = e.target.value || 'New job';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 350);
  });
  wireForm($('#job-form'), sections, job.values, () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 350); });
  const drawTools = async () => {
    const el = $('#toolsUsed');
    const html = await toolsUsedHtml(job);
    el.hidden = !html;
    el.innerHTML = html;
    wireToolsUsed(el, job, () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 350); drawTools(); });
  };
  drawTools();
  $('#f').addEventListener('change', (e) => { if (e.target.name === 'engineerId') drawTools(); });
  onLeave(() => { clearTimeout(saveTimer); save(); });

  // ---- materials
  const money = (n) => formatMoney(n, company.currency);
  const drawMaterials = () => {
    const t = materialTotals(job.materials, company.vatRate);
    $('#materials').innerHTML = `<h2>Materials <span class="count">${job.materials.length ? `(${job.materials.length})` : ''}</span></h2>
      ${job.materials.length ? `<div class="lines">${job.materials.map((l, i) => `
        <button class="line" data-line="${i}">
          <span class="line-main"><span class="line-name">${h(l.name)}</span>
          <span class="line-sub">${h(l.qty)} ${h(l.unit || '')}${l.chargeable ? ` × ${h(money(l.unitPrice))}` : ''}</span></span>
          <span class="line-right">${l.chargeable ? h(money(lineTotal(l))) : '<span class="tag">No charge</span>'}</span>
        </button>`).join('')}</div>
        ${t.chargeableCount ? `<p class="totals">Chargeable ${h(money(t.net))}${t.vatRate ? ` + VAT ${h(money(t.vat))} = <strong>${h(money(t.gross))}</strong>` : ''}</p>` : ''}`
        : '<p class="hint">Add parts and materials used. Mark each one chargeable or not.</p>'}
      <div class="photo-add"><button class="btn primary" id="addCat">Add from stock list</button><button class="btn" id="addFree">Other item</button></div>`;
    $$('[data-line]').forEach((b) => b.addEventListener('click', () => editLine(Number(b.dataset.line))));
    $('#addCat').onclick = pickFromCatalogue;
    $('#addFree').onclick = () => editLine(-1);
  };

  const editLine = async (index) => {
    const isNew = index < 0;
    const l = isNew ? { id: uuid(), name: '', qty: 1, unit: 'each', unitPrice: 0, chargeable: true } : { ...job.materials[index] };
    const stock = (await db.allMaterials()).filter((m) => m.active !== false && matchesTrades(m, company.trades || []));
    const stockNames = new Set(stock.map((m) => m.name.toLowerCase()));
    const lib = libraryFor(company.trades || []).filter((i) => !stockNames.has(i.name.toLowerCase()));
    let linked = null;
    const result = await sheet(`<h3>${isNew ? 'Add item' : 'Edit item'}</h3>
      <form id="lf">
        <label class="field"><span>Item</span><input class="input" name="name" value="${h(l.name)}" ${l.materialId ? 'readonly' : 'placeholder="Start typing to search"'}></label>
        <div class="row2">
          <label class="field"><span>Quantity</span><input class="input" name="qty" type="number" inputmode="decimal" step="any" min="0" value="${h(l.qty)}"></label>
          <label class="field"><span>Unit</span><input class="input" name="unit" value="${h(l.unit)}" autocapitalize="off"></label>
        </div>
        <label class="agree"><input type="checkbox" name="chargeable" ${l.chargeable ? 'checked' : ''}><span>Chargeable to the customer</span></label>
        <label class="field" id="pricef"><span>Unit price (${h(company.currency)}, before VAT)</span><input class="input" name="unitPrice" type="number" inputmode="decimal" step="0.01" min="0" value="${h(l.unitPrice)}"></label>
        <div class="btns">${isNew ? '' : '<button type="button" class="btn danger" data-a="rm">Remove</button>'}
          <button type="button" class="btn" data-a="0">Cancel</button><button class="btn primary">${isNew ? 'Add' : 'Save'}</button></div>
      </form>`, (s, close) => {
      const f = s.querySelector('#lf');
      const togglePrice = () => { s.querySelector('#pricef').hidden = !f.chargeable.checked; };
      f.chargeable.addEventListener('change', togglePrice);
      togglePrice();
      if (!l.materialId) {
        combo(f.elements.namedItem('name'), {
          max: 10,
          options: (q) => {
            if (!q) return [];
            const fromStock = stock.filter((m) => searchMatch(`${m.name} ${m.sku || ''}`, q))
              .map((m) => ({ label: m.name, sub: `stock list · ${money(m.price)}`, stock: m }));
            const fromLib = lib.filter((i) => searchMatch(i.name, q)).map((i) => ({ label: i.name, sub: i.unit, lib: i }));
            return [...fromStock, ...fromLib];
          },
          onPick: (it) => {
            if (it.stock) {
              linked = it.stock;
              f.elements.name.value = it.stock.name;
              f.unit.value = it.stock.unit || 'each';
              f.unitPrice.value = Number(it.stock.price) || 0;
              f.chargeable.checked = it.stock.chargeableDefault !== false;
              togglePrice();
            } else {
              linked = null;
              f.elements.name.value = it.lib.name;
              f.unit.value = it.lib.unit;
            }
          },
        });
        f.elements.name.addEventListener('input', () => { linked = null; });
      }
      unitCombo(f.unit, UNITS);
      if (!l.name) f.elements.name.focus();
      s.querySelector('[data-a="0"]').onclick = () => close(null);
      s.querySelector('[data-a="rm"]')?.addEventListener('click', () => close('remove'));
      f.onsubmit = (e) => {
        e.preventDefault();
        const name = f.elements.name.value.trim();
        const qty = Number(f.qty.value);
        if (!name) { f.elements.name.focus(); return; }
        if (!(qty > 0)) { f.qty.focus(); return; }
        const out = { ...l, name, qty, unit: f.unit.value.trim(), chargeable: f.chargeable.checked, unitPrice: Number(f.unitPrice.value) || 0 };
        if (linked) Object.assign(out, { materialId: linked.id, sku: linked.sku || '', custom: { ...(linked.custom || {}) } });
        close(out);
      };
    });
    if (!result) return;
    if (result === 'remove') job.materials.splice(index, 1);
    else if (isNew) job.materials.push(result);
    else job.materials[index] = result;
    await db.putJob(job);
    drawMaterials();
  };

  const pickFromCatalogue = async () => {
    const items = (await db.allMaterials()).filter((m) => m.active !== false && matchesTrades(m, company.trades || []));
    const ss = await stockSettings();
    const levels = await stockLevels();
    const here = jobLocation(job, ss);
    const qtyHere = (m) => (ss.mode === 'locations' ? levels.get(m.id)?.byLoc[here] || 0 : levels.get(m.id)?.total ?? m.stock ?? 0);
    const whereLabel = ss.mode === 'locations' ? 'in the van' : 'in stock';
    if (!items.length) {
      const goAdmin = await ask({ title: 'Your stock list is empty', text: 'An admin can add materials in Settings → Materials and stock. You can still add other items by hand.', ok: 'Open stock list', cancel: 'Close' });
      if (goAdmin) go('/admin/materials');
      return;
    }
    const picked = await sheet(`<h3>Add from stock list</h3>
      <input class="search" id="ms" type="search" placeholder="Search materials">
      <div class="pick-list" id="ml"></div>
      <div class="btns"><button class="btn" data-a="0">Close</button></div>`, (s, close) => {
      const drawList = () => {
        const q = s.querySelector('#ms').value.trim().toLowerCase();
        const list = items.filter((m) => searchMatch(`${m.name} ${m.sku || ''}`, q));
        s.querySelector('#ml').innerHTML = list.length ? list.map((m) => `<button class="line" data-m="${h(m.id)}">
          <span class="line-main"><span class="line-name">${h(m.name)}</span><span class="line-sub">${h(m.sku || '')}${m.trackStock !== false ? `${m.sku ? ' · ' : ''}${h(qtyHere(m))} ${h(m.unit || '')} ${whereLabel}` : ''}</span></span>
          <span class="line-right">${h(money(m.price))}</span></button>`).join('') : '<p class="hint">No matches.</p>';
        s.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => close(items.find((m) => m.id === b.dataset.m))));
      };
      s.querySelector('#ms').addEventListener('input', drawList);
      s.querySelector('[data-a="0"]').onclick = () => close(null);
      drawList();
    });
    if (!picked) return;
    job.materials.push({
      id: uuid(), materialId: picked.id, name: picked.name, qty: 1, unit: picked.unit || 'each',
      unitPrice: Number(picked.price) || 0, chargeable: picked.chargeableDefault !== false, custom: { ...(picked.custom || {}) }, sku: picked.sku || '',
    });
    await db.putJob(job);
    drawMaterials();
    editLine(job.materials.length - 1);
  };

  drawMaterials();
  await photoCards(job, [
    { kind: 'before', title: 'Before photos', hint: 'Snap the drain, chamber or problem before you start.' },
    { kind: 'after', title: 'After photos', hint: 'Show the finished work: clear flow, repair, RatStop or stations fitted.' },
  ], { stamp: job.ref });

  $('#del').onclick = async () => {
    if (!(await ask({ title: 'Delete this job?', text: 'The details and photos are removed from this device.', ok: 'Delete job', danger: true }))) return;
    deleted = true;
    clearTimeout(saveTimer);
    await db.deleteJob(job.id);
    removeJobSummary(job.id);
    go('/', { replace: true });
  };

  $('#sign').onclick = async () => {
    clearTimeout(saveTimer);
    await save();
    if (reviewing) { toast('Changes saved'); go(`/job/${job.id}`); return; }
    if (!job.customerName.trim()) { toast('Add the customer’s name first.'); $('[name=customerName]').focus(); return; }
    if (client.refRequired && !String(job.clientRef || '').trim()) { toast(`Add the ${client.refLabel} first.`); $('[name=clientRef]').focus(); return; }
    if (!job.workDone.trim()) { toast('Describe the work carried out first.'); $('[name=workDone]').focus(); return; }
    if (!job.engineerName) { toast('Choose the engineer first.'); return; }
    const missing = missingRequired(sections, job.values);
    if (missing.length) { toast(`Fill in: ${missing.join(', ')}`, 5000); return; }
    if (!job.photos.some((p) => p.kind === 'after')
      && !(await ask({ title: 'No after photos', text: 'Photos of the finished work protect you if there’s a dispute later.', ok: 'Continue anyway', cancel: 'Add photos' }))) return;
    go(`/sign/${job.id}/customer`);
  };
}

// ---------------------------------------------------------------------------
// Signing: customer first, then the engineer
// ---------------------------------------------------------------------------

async function viewSign(id, who) {
  const job = await db.getJob(id);
  if (!job) { go('/', { replace: true }); return; }
  if (job.status === 'signed') { go(`/job/${id}`, { replace: true }); return; }
  if (who === 'engineer' && !job.pendingCustomer) { go(`/sign/${id}/customer`, { replace: true }); return; }
  const [company, companyTerms, client] = await Promise.all([settings.company(), settings.terms(), getClient(job.clientId)]);
  const terms = { ...companyTerms, text: termsFor(client, companyTerms.text, await settings.company()) };
  const customer = who === 'customer';

  let body;
  if (customer) {
    const jobPhotos = job.photos.filter((p) => p.kind !== 'survey');
    const urls = await blobUrls(jobPhotos.map((p) => p.id));
    const after = jobPhotos.filter((p) => p.kind === 'after');
    const shown = after.length ? after : jobPhotos;
    const t = materialTotals(job.materials || [], company.vatRate);
    body = `
      <p class="sign-intro">Please check the work, then sign.</p>
      <p class="hint">${h(client.self ? company.name : client.showContractor ? `${client.name} · carried out by ${company.name}` : client.name)} · ${h(job.engineerName)}</p>
      <div class="card summary"><dl>
        <dt>Job</dt><dd>${h(job.jobTitle || '—')}</dd>
        <dt>Address</dt><dd>${h(job.siteAddress || '—')}</dd>
        <dt>Work carried out</dt><dd class="clip">${h(job.workDone)}</dd>
        ${job.notes ? `<dt>Notes</dt><dd>${h(job.notes)}</dd>` : ''}
        ${(job.materials || []).length ? `<dt>Materials</dt><dd>${job.materials.map((l) => `${h(l.qty)} ${h(l.unit || '')} ${h(l.name)}${!client.showPrices || l.chargeable ? '' : ' (no charge)'}`).join('<br>')}
          ${client.showPrices && t.chargeableCount ? `<br><strong>Chargeable materials: ${h(formatMoney(t.gross, company.currency))}${t.vatRate ? ' incl. VAT' : ''}</strong>` : ''}</dd>` : ''}
        ${shown.length ? `<dt>Photos (${jobPhotos.length})</dt><dd><div class="thumbs">${shown.map((p) => `<img src="${urls[p.id] || ''}" alt="">`).join('')}</div></dd>` : ''}
      </dl></div>
      ${terms.text?.trim() ? `<details class="terms"><summary>Read the terms and conditions</summary><div class="terms-text">${h(terms.text)}</div></details>
        <label class="agree"><input type="checkbox" id="terms"><span>I have read and accept the terms and conditions.</span></label>` : ''}
      <label class="agree"><input type="checkbox" id="ok"><span>I’m happy that the work has been completed to my satisfaction.</span></label>
      <label class="field"><span>Print name</span><input class="input" id="name" value="${h(job.customerName)}" autocapitalize="words"></label>`;
  } else {
    body = `
      <p class="sign-intro">Engineer sign-off</p>
      <p class="hint">${h(job.pendingCustomer.name)} has signed. Hand the phone back to the engineer.</p>
      <label class="field"><span>Print name</span><input class="input" id="name" value="${h(job.engineerName)}" autocapitalize="words"></label>`;
  }

  render(`${bar({ title: customer ? 'Customer sign-off' : 'Engineer sign-off', back: customer ? `/job/${id}` : `/sign/${id}/customer` })}
    <main class="cols sign-cols"><div class="col">${body}</div><div class="col">
      <div class="pad-wrap"><canvas id="pad" aria-label="Signature area"></canvas>
        <div class="baseline"></div><div class="x">×</div><div class="placeholder" id="ph">Sign here with your finger</div></div>
      <div class="pad-tools"><button class="link" id="undo">Undo</button><button class="link" id="clear">Clear signature</button></div>
    </div></main>
    <div class="actions"><div class="fab-row"><button class="btn go" id="finish" disabled>${customer ? 'Next: engineer signs' : 'Finish job'}</button></div></div>`);

  const pad = new SignaturePad($('#pad'));
  onLeave(() => pad.destroy());
  const nameEl = $('#name');
  const termsEl = $('#terms');
  const finish = $('#finish');
  const needTerms = !!termsEl && terms.requireAcceptance !== false;
  const update = () => {
    $('#ph').hidden = pad.strokes.length > 0;
    finish.disabled = pad.isEmpty() || !nameEl.value.trim() || (needTerms && !termsEl.checked);
  };
  pad.onChange = update;
  $('#pad').addEventListener('pointerdown', () => { $('#ph').hidden = true; });
  nameEl.addEventListener('input', update);
  termsEl?.addEventListener('change', update);
  $('#undo').onclick = () => { pad.undo(); update(); };
  $('#clear').onclick = () => { pad.clear(); update(); };

  finish.onclick = async () => {
    finish.disabled = true;
    finish.innerHTML = '<span class="spinner"></span> Saving…';
    try {
      const now = new Date().toISOString();
      const sigId = uuid();
      await db.putBlob({ id: sigId, jobId: job.id, kind: 'signature', blob: await pad.toJpeg() });
      if (customer) {
        if (job.pendingCustomer?.signatureId) await db.deleteBlob(job.pendingCustomer.signatureId);
        job.pendingCustomer = {
          name: nameEl.value.trim(), signatureId: sigId, at: now,
          satisfied: $('#ok').checked, termsAccepted: !!termsEl?.checked,
        };
        await db.putJob(job);
        go(`/sign/${job.id}/engineer`, { replace: true });
        return;
      }
      const c = job.pendingCustomer;
      Object.assign(job, {
        customerSignedName: c.name, customerSignatureId: c.signatureId, customerSignedAt: c.at,
        customerSatisfied: c.satisfied, termsAccepted: c.termsAccepted,
        engineerSignedName: nameEl.value.trim(), engineerSignatureId: sigId, engineerSignedAt: now,
        completedAt: now, status: 'signed',
        snapshot: { company: await settings.company(), terms: terms.text, client: await getClient(job.clientId) },
      });
      delete job.pendingCustomer;
      await applyStockForJob(job, (mid, delta, info) => db.moveStock(mid, delta, info), jobLocation(job, await stockSettings()));
      await db.putJob(job);
      syncSoon();
      maybeAutoBackup();
      autoCopyReport(job, 'job').catch(() => {});
      recordToolUse(job).catch(() => {});
      saveCustomerFromJob(job).catch(() => {});
      visitSigned(job).catch(() => {});
      shareJobSummary(job);
      await afterFinished(job, 'job').catch(() => {});
      go(`/done/${job.id}`, { replace: true });
    } catch (e) {
      toast(friendlyError(e));
      finish.disabled = false;
      finish.textContent = customer ? 'Next: engineer signs' : 'Finish job';
    }
  };
}

// ---------------------------------------------------------------------------
// Done + signed job
// ---------------------------------------------------------------------------

async function viewDone(id) {
  const job = await db.getJob(id);
  if (!job) { go('/', { replace: true }); return; }
  const rv = await reviewPanel(job, 'job');
  render(`${bar({ brand: true })}
    <main><div class="done">
      <div class="tick">${ICON.tick}</div>
      <h2>Job done.</h2>
      <p>Signed by ${h(job.customerSignedName)} and ${h(job.engineerSignedName)}.</p>
      <p>Ref ${h(job.ref)} · ${h(formatDateTime(job.completedAt))}</p>
      ${rv.canSend ? '' : rv.html}
      <div class="stack">
        ${rv.canSend ? `<button class="btn go block" id="email">Email the report</button>
        <button class="btn block" id="share">Share PDF</button>` : ''}
        <button class="btn block" data-go="/job/${h(job.id)}">View job</button>
        <button class="btn primary block" id="home">Back to the list</button>
      </div>
    </div></main>`);
  if (rv.canSend) {
    $('#email').onclick = () => emailFlow(job);
    $('#share').onclick = () => shareReport(job);
  } else rv.wire();
  $('#home').onclick = () => { sessionStorage.setItem('gj.tab', 'signed'); go('/', { replace: true }); };
}

async function viewSignedJob(job) {
  const company = job.snapshot?.company || (await settings.company());
  const client = job.snapshot?.client || (await getClient(job.clientId));
  const sections = sectionsFor(client, 'job');
  const values = job.values || {};
  const urls = await blobUrls([...(job.photos || []).filter((p) => p.kind !== 'survey').map((p) => p.id), job.customerSignatureId, job.engineerSignatureId].filter(Boolean));
  const strip = (kind) => {
    const list = (job.photos || []).filter((p) => p.kind === kind);
    return list.length ? `<dt>${kind === 'before' ? 'Before' : 'After'} photos</dt><dd><div class="thumbs">${list.map((p) => `<img src="${urls[p.id] || ''}" alt="${h(p.caption || kind)}">`).join('')}</div></dd>` : '';
  };
  const t = materialTotals(job.materials || [], company.vatRate);
  const money = (n) => formatMoney(n, company.currency);
  const cloudCfg = await settings.reportCloud();
  const rv = await reviewPanel(job, 'job');
  render(`${bar({ title: job.customerName || job.ref, back: '/' })}
    <main>
      ${rv.html}
      ${job.archivedAt ? `<div class="sync"><span>Archived ${h(formatDateTime(job.archivedAt))}: ${h(job.archivedPhotos || 'the')} photo${job.archivedPhotos === 1 ? ' was' : 's were'} removed from this device. The full PDF${job.survey ? 's are' : ' is'} in ${h(cloudCfg.provider || 'the cloud folder')}. PDFs made here now have no photos.</span></div>` : ''}
      <div class="card summary">
        <h2>${h(job.jobTitle || 'Job')}</h2>
        <dl>
          <dt>Client</dt><dd>${h(client.name)}${job.clientRef ? ` · ${h(client.refLabel)} ${h(job.clientRef)}` : ''}</dd>
          ${job.survey ? `<dt>Site survey</dt><dd><button class="link" style="padding:0" data-go="/survey/${h(job.id)}">${h(job.survey.ref)}${job.survey.completedAt ? `, ${h(formatDateTime(job.survey.completedAt))}` : ''}</button></dd>` : ''}
          <dt>Customer</dt><dd>${h(job.customerName)}</dd>
          <dt>Site address</dt><dd>${h(job.siteAddress || '—')}</dd>
          ${job.customerPhone ? `<dt>Phone</dt><dd><a href="tel:${h(job.customerPhone)}">${h(job.customerPhone)}</a></dd>` : ''}
          ${job.customerEmail ? `<dt>Email</dt><dd>${h(job.customerEmail)}</dd>` : ''}
          <dt>Work carried out</dt><dd>${h(job.workDone)}</dd>
          ${job.notes ? `<dt>Notes</dt><dd>${h(job.notes)}</dd>` : ''}
          ${filledSections(sections, values).map((sec) => `<dt>${h(sec.title)}</dt><dd>${sec.fields.map((fd) => (fd.type === 'table'
            ? `<strong>${h(fd.label)}</strong><br>${tableRows(fd, values[fd.id]).map((r) => h(r.filter(Boolean).join(' · '))).join('<br>')}`
            : `<strong>${h(fd.label)}:</strong> ${h(displayValue(fd, values[fd.id], { money }))}`)).join('<br>')}</dd>`).join('')}
          ${(job.materials || []).length ? `<dt>Materials</dt><dd>${job.materials.map((l) => `${h(l.qty)} ${h(l.unit || '')} ${h(l.name)} ${!client.showPrices ? '' : l.chargeable ? `· ${h(money(lineTotal(l)))}` : '· no charge'}`).join('<br>')}
            ${client.showPrices && t.chargeableCount ? `<br><strong>Total ${h(money(t.gross))}${t.vatRate ? ' incl. VAT' : ''}</strong>` : ''}</dd>` : ''}
          ${strip('before')}${strip('after')}
          <dt>Customer signature</dt><dd>${h(job.customerSignedName)}, ${h(formatDateTime(job.customerSignedAt))}${job.customerSatisfied ? ' · satisfied' : ''}${job.termsAccepted ? ' · accepted terms' : ''}
            <br><img class="sig" src="${urls[job.customerSignatureId] || ''}" alt="Customer signature"></dd>
          <dt>Engineer signature</dt><dd>${h(job.engineerSignedName)}, ${h(formatDateTime(job.engineerSignedAt))}
            <br><img class="sig" src="${urls[job.engineerSignatureId] || ''}" alt="Engineer signature"></dd>
          ${rv.canSend || job.emails?.length ? `<dt>Emailed</dt><dd>${job.emails?.length ? job.emails.map((e) => `${h(formatDateTime(e.at))} to ${h(e.to.join(', '))}${e.method === 'smtp' ? '' : ' (email app)'}`).join('<br>') : 'Not yet'}</dd>` : ''}
          <dt>Reference</dt><dd>${h(job.ref)}</dd>
        </dl>
      </div>
      <div class="stack" style="margin-top:0">
        ${rv.canSend ? `<button class="btn block" id="share">Share PDF</button>
        <button class="btn block" id="save">Save PDF to…</button>` : ''}
        ${await cloudButton(job, 'job')}
      </div>
      <p style="text-align:center;margin-top:18px"><button class="link" id="del" style="color:var(--red)">Delete this job (admin)</button></p>
    </main>
    ${rv.canSend && !rv.active ? '<div class="actions"><div class="fab-row"><button class="btn go" id="email">Email the report</button></div></div>' : ''}`);
  rv.wire();
  $('#email')?.addEventListener('click', () => emailFlow(job));
  $('#share')?.addEventListener('click', () => shareReport(job));
  $('#save')?.addEventListener('click', () => savePdfAs(job));
  wireCloudButton(job, 'job');
  $('#del').onclick = async () => {
    if (!(await requireAdmin('Enter the admin PIN to delete a signed job.'))) return;
    if (!(await ask({ title: 'Delete this signed job?', text: 'The report, photos and signatures are removed from this device. Stock used is not put back.', ok: 'Delete job', danger: true }))) return;
    await db.deleteJob(job.id);
    removeJobSummary(job.id);
    go('/', { replace: true });
  };
}

// ---------------------------------------------------------------------------

/** Resolves with the promise's value, or rejects if it takes longer than ms. */
const within = (promise, ms, what) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} took too long`)), ms)),
]);

/** Shown instead of a blank screen if the app can't open. */
function startFailed(err) {
  if (appEl.children.length && !document.getElementById('startFail')) return;
  appEl.innerHTML = `<main id="startFail" style="padding:32px 20px;text-align:center">
    <img src="img/icon.png" alt="" width="72" height="72" style="margin:24px auto 12px;display:block">
    <h1 style="font-size:20px">GrandJob couldn’t open</h1>
    <p class="hint">Your surveys and jobs are safe on this device. Tap Try again. If it keeps happening, restart the phone.</p>
    <p><button class="btn go" id="retryStart">Try again</button></p>
    <p class="hint" style="font-size:12px;opacity:.7">${String(err?.message || err || '').replace(/[<>&]/g, '')}</p>
  </main>`;
  document.getElementById('retryStart').onclick = () => location.reload();
}

async function start() {
  // Never leave a white screen: if nothing has been drawn after 12 seconds,
  // show a message with a Try again button.
  const watchdog = setTimeout(() => { if (!appEl.children.length) startFailed(new Error('Start-up took too long')); }, 12000);
  try {
    await openApp();
  } catch (err) {
    console.error(err);
    startFailed(err);
  } finally {
    clearTimeout(watchdog);
    hideSplash();
  }
}

async function openApp() {
  requestPersistentStorage();
  // The logo is only needed for the reports; don't let it hold up opening the app.
  await within(ensureBrandLogo(), 3000, 'Loading the logo').catch(() => {});
  watchKeyboard();
  // Android can close the app while the camera or gallery is open. Remember the
  // screen so a restart comes back to the same survey, job or receipt.
  const remember = () => { try { localStorage.setItem('gj.last', JSON.stringify({ route: location.hash.slice(1), at: Date.now() })); } catch { /* ignore */ } };
  try {
    const last = JSON.parse(localStorage.getItem('gj.last') || 'null');
    const cap = pendingCapture();
    const target = cap?.route || (last && Date.now() - last.at < 3 * 3600e3 ? last.route : '');
    if ((!location.hash || location.hash === '#/') && /^\/(survey|job|ssign|sign|expense|expenses)\b/.test(target || '')) location.replace(`#${target}`);
  } catch { /* ignore */ }
  window.addEventListener('hashchange', remember);
  onRestoredPhoto(async (blob) => {
    const cap = pendingCapture();
    forgetCapture();
    if (!cap) return;
    try {
      if (await addPhotoTo(cap.jobId, cap.kind, blob)) { toast('Photo added'); route(); }
    } catch (e) { toast(friendlyError(e)); }
  });
  window.addEventListener('hashchange', route);
  // Turning a tablet between portrait and landscape switches layouts.
  // (not while the camera or gallery is open: redrawing would lose the photo)
  window.matchMedia('(min-width: 900px)').addEventListener('change', () => { if (!pendingCapture()) route(); });
  const autoBackup = async () => { if (!(await thisDeviceLock())) maybeAutoBackup(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoBackup(); });
  await demoBanner().catch(() => {});
  await within(route(), 20000, 'Opening the first screen');
  hideSplash();
  startAutoSync();
  listenForReminderTaps();
  setTimeout(async () => {
    // Share summaries of jobs made before the HQ dashboard existed (once).
    if (await db.get('jobsumBackfill')) return;
    for (const j of await db.allJobs()) await shareJobSummary(j);
    await db.set('jobsumBackfill', new Date().toISOString());
  }, 5000);
  setTimeout(() => scheduleReminders({ ask: true }), 3000);
  await assignmentsSynced({ quiet: true }).catch(() => {}); // what's here already isn't news
  // When other devices' changes arrive, refresh the screens that show them.
  onSyncChange(async () => {
    scheduleReminders();
    const locked = !!(await thisDeviceLock());
    if (locked !== lockShown) { route(); return; } // HQ switched this device off or on
    if (locked) return;
    await assignmentsSynced().catch(() => {});
    const [, v = '', page = ''] = location.hash.slice(1).split('/');
    const stockScreen = v === '' || v === 'reviews' || v === 'van' || v === 'tools' || v === 'visits' || v === 'assigned' || v === 'customers' || (v === 'admin' && ['materials', 'requests', 'tools', 'hq'].includes(page));
    if (stockScreen && document.getElementById('modal').hidden) route();
  });
  setTimeout(autoBackup, 4000);
  setTimeout(removeDemo, 6000);
}

start();
