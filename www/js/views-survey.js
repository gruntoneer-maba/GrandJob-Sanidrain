// Site survey: every job starts with one. It follows the clients' "survey
// inspection report": customer details, a site drawing (a Google Maps
// screenshot with the drains drawn on), defect summary, works carried out on
// the day, key findings, key recommendations, defect photos and, for some
// clients, an estimate. Signed by the engineer, emailed to the client, then the
// job is started from it.
import { db } from './db.js';
import { pickCustomer, saveCustomerFromJob } from './views-customers.js';
import { shareJobSummary, removeJobSummary } from './hq.js';
import { settings, formatMoney } from './settings.js';
import { SignaturePad } from './signature.js';
import { formatDateTime } from './report.js';
import { maybeAutoBackup, autoCopyReport } from './services.js';
import { getClient } from './clients.js';
import { sectionsFor, formHtml, wireForm, missingRequired, filledSections, displayValue } from './forms.js';
import {
  SURVEY_METHODS, FINDING_PHRASES, RECOMMENDATION_PHRASES, fillPhrase, methodsSentence, pictureNumbers, pictureRef,
  defectRows, estimateTotals, lineAmount, recommendationLines,
} from './inspection.js';
import { openDrawing } from './draw.js';
import { photoCards, blobUrls, PHOTO_INPUTS } from './photos-ui.js';
import { clientLogoUrls, logoThumb, pickClient } from './clients-ui.js';
import { emailFlow, shareReport, savePdfAs, cloudButton, wireCloudButton } from './report-actions.js';
import { requireAdmin } from './admin-lock.js';
import { reviewPanel, afterFinished, canEditForReview } from './views-review.js';
import { instructionsCard } from './views-assign.js';
import { openMaps, isDesktop } from './native.js';
import { searchMatch } from './trades.js';
import {
  h, $, $$, render, go, onLeave, bar, toast, ask, ICON, uuid, newRef, surveyRefFor, friendlyError, root, pickFile, combo,
} from './ui.js';

/** A new record: the survey now, the job later. */
export async function newSurvey(client) {
  const eng = await settings.currentEngineer();
  const now = new Date().toISOString();
  const ref = newRef();
  const job = {
    id: uuid(), ref, status: 'draft', stage: 'survey', createdAt: now, startedAt: null,
    clientId: client.id, clientRef: '', clientContact: '',
    engineerId: eng?.id || null, engineerName: eng?.name || '',
    jobTitle: '', customerName: '', customerPhone: '', customerEmail: '', siteAddress: '', siteContact: '', siteContactPhone: '',
    workDone: '', notes: '', photos: [], materials: [], values: {},
    survey: {
      ref: surveyRefFor(ref), status: 'draft', startedAt: now, values: {}, emails: [],
      methods: ['CCTV drain survey', 'Smoke test'], drawings: [], defects: [], worksOnDay: [], findings: [], recommendations: [], estimate: { items: [] },
    },
  };
  await db.putJob(job);
  return job;
}

/** Start a survey. `fill` pre-fills the customer (from the customer list or a repeat visit). */
export async function startNewSurvey({ fill = null, clientId = '', contractId = '' } = {}) {
  const preset = clientId ? await getClient(clientId) : null;
  const client = preset && !preset.archived ? preset : await pickClient();
  if (!client) return;
  const job = await newSurvey(client);
  if (fill || contractId) {
    Object.assign(job, fill || {}, contractId ? { contractId } : {});
    await db.putJob(job);
  }
  shareJobSummary(job);
  sessionStorage.setItem('gj.tab', 'surveys');
  go(`/survey/${job.id}`);
}

export function surveyState(job) {
  const sv = job.survey;
  if (!sv) return '';
  if (sv.status !== 'done') return sv.pendingContact || sv.contactSkipped ? 'Survey · waiting for engineer signature' : 'Survey in progress';
  if (sv.emails?.length) return `Survey emailed ${formatDateTime(sv.emails.at(-1).at)} · job not started`;
  return 'Survey done · job not started';
}

function normalise(sv) {
  for (const k of ['drawings', 'defects', 'worksOnDay', 'findings', 'recommendations']) sv[k] = Array.isArray(sv[k]) ? sv[k] : [];
  sv.methods = Array.isArray(sv.methods) ? sv.methods : [];
  sv.estimate = sv.estimate && Array.isArray(sv.estimate.items) ? sv.estimate : { items: [] };
  sv.values = sv.values || {};
  return sv;
}

/** Labels drawn on the site drawing (FMH1, SG…), offered as locations. */
const drawnLabels = (sv) => [...new Set(sv.drawings.flatMap((d) => (d.shapes || []).filter((s) => s.t === 'label').map((s) => s.text)))];

// ---------------------------------------------------------------------------
// Survey editor
// ---------------------------------------------------------------------------

export async function viewSurvey(id, sub = '') {
  const job = await db.getJob(id);
  if (!job) { go('/', { replace: true }); return; }
  if (!job.survey) { go(`/job/${id}`, { replace: true }); return; }
  const reviewing = job.survey.status === 'done' && sub === 'edit' && (await canEditForReview(job, 'survey'));
  if (job.survey.status === 'done' && !reviewing) return viewSurveySummary(job);
  const sv = normalise(job.survey);
  const [engineers, client, company, materials] = await Promise.all([settings.engineers(), getClient(job.clientId), settings.company(), db.allMaterials()]);
  const extra = sectionsFor(client, 'survey');
  const logos = await clientLogoUrls([client]);
  const money = (n) => formatMoney(n, company.currency);

  const field = (name, label, { type = 'text', area = false, optional = false, attrs = '' } = {}) => `
    <label class="field"><span>${h(label)}${optional ? ' <em>(optional)</em>' : ''}</span>
      ${area ? `<textarea class="input" name="${name}" ${attrs}>${h(job[name])}</textarea>`
      : `<input class="input" name="${name}" type="${type}" value="${h(job[name])}" ${attrs}>`}</label>`;

  render(`${bar({ title: reviewing ? `Review: ${job.customerName || sv.ref}` : job.customerName || 'New site survey', back: reviewing ? `/survey/${job.id}` : '/' })}
    ${reviewing ? '<div class="sync waiting" style="margin:0"><span>You’re changing a finished survey for review. The signatures stay. The report will say it was reviewed by HQ.</span></div>' : ''}
    <main class="cols"><div class="col">
      ${await instructionsCard(job)}
      <form id="f" autocomplete="off">
        <div class="card">
          <div class="survey-banner"><span class="stage survey">${h(client.surveyTitle)}</span><span class="hint" style="margin:0">Ref ${h(sv.ref)}</span></div>
          <h2 style="margin-top:12px">Client</h2>
          <div class="client-line">${logoThumb(logos[client.id], client.name)}<div style="flex:1"><strong>${h(client.name)}</strong>
            <br><button type="button" class="link" id="chClient">Change</button></div></div>
          <label class="field" style="margin-top:12px"><span>${h(client.refLabel)}${client.refRequired ? '' : ' <em>(optional)</em>'}</span>
            <input class="input" name="clientRef" value="${h(job.clientRef)}" autocapitalize="characters" placeholder="${client.self ? h(sv.ref) : ''}"></label>
          ${client.contactLabel ? field('clientContact', client.contactLabel, { optional: true, attrs: 'autocapitalize="words"' }) : ''}
        </div>
        <div class="card">
          <div class="card-head"><h2>Customer</h2><button type="button" class="btn small" id="pickCust">Saved customers</button></div>
          ${field('customerName', 'Customer or contact name', { attrs: 'autocapitalize="words"' })}
          ${field('siteAddress', 'Customer address', { area: true, attrs: 'rows="3" style="min-height:90px" placeholder="Street, Eircode, town"' })}
          <div class="row2">
            ${field('customerPhone', 'Phone', { type: 'tel', optional: true, attrs: 'inputmode="tel"' })}
            ${field('customerEmail', 'Email', { type: 'email', optional: true, attrs: 'inputmode="email"' })}
          </div>
          <div class="row2">
            ${field('siteContact', 'Site contact', { optional: true, attrs: 'autocapitalize="words"' })}
            ${field('siteContactPhone', 'Contact phone', { type: 'tel', optional: true, attrs: 'inputmode="tel"' })}
          </div>
          <label class="field"><span>Lead drain technician</span><select class="input" name="engineerId">
            ${engineers.map((e) => `<option value="${h(e.id)}" ${e.id === job.engineerId ? 'selected' : ''}>${h(e.name)}</option>`).join('')}
          </select></label>
          <p class="hint">Started ${h(formatDateTime(sv.startedAt))}</p>
        </div>
      </form>
      <div id="sv-extra">${formHtml(extra, sv.values)}</div>
      <div class="card" id="sv-drawing"></div>
      <div class="card" id="sv-defects"></div>
      <div class="card" id="sv-works"></div>
    </div><div class="col">
      <div class="card" id="photos-survey"></div>
      <div class="card" id="sv-findings"></div>
      <div class="card" id="sv-recs"></div>
      ${client.estimate ? '<div class="card" id="sv-estimate"></div>' : ''}
      <p style="text-align:center"><button class="link" id="del" style="color:var(--red)">Delete this survey</button></p>
    </div></main>
    ${PHOTO_INPUTS}
    <div class="actions"><div class="fab-row"><button class="btn go" id="finish">${reviewing ? 'Done editing' : 'Finish survey'}</button></div></div>`);
  if (reviewing) $('#del').hidden = true;

  const pane = root;
  if (!job.engineerId && engineers[0]) { job.engineerId = engineers[0].id; job.engineerName = engineers[0].name; }
  let saveTimer;
  let deleted = false;
  // Saving also refreshes the list beside it on tablets.
  const save = () => (deleted ? null : db.putJob(job).then(() => window.dispatchEvent(new Event('gj:changed'))));
  const soon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 350); };
  $('#pickCust')?.addEventListener('click', async () => {
    const fill = await pickCustomer();
    if (!fill) return;
    Object.assign(job, fill);
    for (const [k, v] of Object.entries(fill)) { const el = $(`#f [name=${k}]`); if (el) el.value = v; }
    pane.querySelector('.bar h1').textContent = job.customerName || 'New site survey';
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
    } else job[n] = e.target.value;
    if (n === 'customerName') pane.querySelector('.bar h1').textContent = e.target.value || 'New site survey';
    soon();
  });
  wireForm($('#sv-extra'), extra, sv.values, soon);
  onLeave(() => { clearTimeout(saveTimer); save(); });

  $('#chClient').onclick = async () => {
    const next = await pickClient({ title: 'Change the client company' });
    if (!next || next.id === job.clientId) return;
    clearTimeout(saveTimer);
    job.clientId = next.id;
    await db.putJob(job);
    viewSurvey(job.id);
  };

  // ---- site drawing
  const drawingUrls = {};
  onLeave(() => Object.values(drawingUrls).forEach((u) => URL.revokeObjectURL(u)));
  const loadDrawingUrls = async () => {
    for (const d of sv.drawings) {
      if (drawingUrls[d.id]) continue;
      const rec = await db.getBlob(d.imageId);
      if (rec) drawingUrls[d.id] = URL.createObjectURL(rec.blob);
    }
  };
  let drawLists = () => {};
  const addScreenshot = async (blob) => {
    const r = await openDrawing({ blob, mode: 'map', crop: true, title: 'Site drawing' });
    if (!r) return;
    const d = { id: uuid(), baseId: uuid(), imageId: uuid(), shapes: r.shapes };
    await db.putBlob({ id: d.baseId, jobId: job.id, kind: 'photo', blob: r.base });
    await db.putBlob({ id: d.imageId, jobId: job.id, kind: 'photo', blob: r.image });
    sv.drawings.push(d);
    await save();
    drawDrawing();
    drawDefects();
    drawLists();
  };
  const drawDrawing = async () => {
    await loadDrawingUrls();
    $('#sv-drawing').innerHTML = `<h2>Site drawing</h2>
      ${sv.drawings.length ? `<div class="photos">${sv.drawings.map((d, i) => `<div class="photo"><img src="${drawingUrls[d.id] || ''}" alt="Site drawing ${i + 1}">
          <button class="remove" data-rmd="${h(d.id)}" aria-label="Remove drawing">×</button>
          <button class="drawbtn" data-editd="${h(d.id)}">Edit drawing</button></div>`).join('')}</div>`
        : `<ol class="steps-help">
          <li>Tap <strong>Open in Google Maps</strong> and switch to the satellite view (the layers button).</li>
          <li>Zoom in on the property and ${isDesktop() ? 'take a screenshot (Windows key + Shift + S).' : 'take a screenshot.'}</li>
          <li>Come back here and tap <strong>${isDesktop() ? 'Paste the screenshot' : 'Add the screenshot'}</strong>. Crop it, then draw the drain lines and label the manholes.</li></ol>`}
      <div class="photo-add"><button class="btn" id="maps">Open in Google Maps</button>
        <button class="btn primary" id="addShot">${isDesktop() ? 'Add a picture' : sv.drawings.length ? 'Add another screenshot' : 'Add the screenshot'}</button>
        ${isDesktop() ? '<button class="btn primary" id="pasteShot">Paste the screenshot</button>' : ''}</div>`;
    $('#maps').onclick = () => {
      const q = job.siteAddress.trim() || job.customerName.trim();
      if (!q) { toast('Add the customer address first.'); $('[name=siteAddress]').focus(); return; }
      openMaps(q);
    };
    $('#addShot').onclick = async () => {
      const file = await pickFile('image/*');
      if (file) addScreenshot(file).catch((e) => toast(friendlyError(e)));
    };
    $('#pasteShot')?.addEventListener('click', async () => {
      try {
        for (const item of await navigator.clipboard.read()) {
          const type = item.types.find((t) => t.startsWith('image/'));
          if (type) { addScreenshot(await item.getType(type)); return; }
        }
        toast('There’s no picture on the clipboard. Take a screenshot first.');
      } catch { toast('Press Ctrl+V to paste the screenshot.'); }
    });
    $$('[data-rmd]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await ask({ title: 'Remove this site drawing?', ok: 'Remove', danger: true }))) return;
      const d = sv.drawings.find((x) => x.id === b.dataset.rmd);
      sv.drawings = sv.drawings.filter((x) => x !== d);
      await db.deleteBlob(d.baseId);
      await db.deleteBlob(d.imageId);
      await save();
      drawDrawing();
    }));
    $$('[data-editd]').forEach((b) => b.addEventListener('click', async () => {
      const d = sv.drawings.find((x) => x.id === b.dataset.editd);
      const src = await db.getBlob(d.baseId);
      if (!src) return;
      const r = await openDrawing({ blob: src.blob, shapes: d.shapes, mode: 'map', title: 'Site drawing' });
      if (!r) return;
      await db.putBlob({ id: d.baseId, jobId: job.id, kind: 'photo', blob: r.base });
      await db.putBlob({ id: d.imageId, jobId: job.id, kind: 'photo', blob: r.image });
      d.shapes = r.shapes;
      if (drawingUrls[d.id]) URL.revokeObjectURL(drawingUrls[d.id]);
      delete drawingUrls[d.id];
      await save();
      drawDrawing();
      drawDefects();
      drawLists();
    }));
  };
  const onPaste = (e) => {
    const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (!file || document.querySelector('.draw')) return;
    e.preventDefault();
    addScreenshot(file);
  };
  document.addEventListener('paste', onPaste);
  onLeave(() => document.removeEventListener('paste', onPaste));

  // ---- defect summary, works on the day, findings, recommendations, estimate
  const cols = client.columns;
  let numbers = new Map();
  let photoUrls = {};
  const locOptions = () => [...new Set([...drawnLabels(sv), ...sv.defects.map((r) => r.loc).filter(Boolean), 'Survey', 'Other'])];
  const locList = (id) => `<datalist id="${id}">${locOptions().map((l) => `<option value="${h(l)}">`).join('')}</datalist>`;

  const drawDefects = () => {
    const unused = drawnLabels(sv).filter((l) => !sv.defects.some((r) => r.loc === l));
    $('#sv-defects').innerHTML = `<h2>Defect summary</h2>
      <p class="hint">One row per location, with how many of each item it needs.</p>
      ${unused.length ? `<div class="chips" style="margin-bottom:12px">${unused.map((l) => `<button type="button" class="chip" data-addloc="${h(l)}">+ ${h(l)}</button>`).join('')}</div>` : ''}
      <div class="ftable">${sv.defects.map((r, i) => `<div class="frow"><div class="frow-head">
          <input class="input loc" data-dloc="${i}" value="${h(r.loc)}" list="locs-d" placeholder="Location, e.g. FMH1" autocapitalize="characters" aria-label="Location">
          <button type="button" class="link" data-rmrow="${i}">Remove</button></div>
        <div class="frow-cells counts">${cols.map((c) => `<label class="field"><span>${h(c.label)}</span>
          <input class="input" type="number" inputmode="numeric" min="0" step="1" data-dn="${i}" data-c="${h(c.id)}" value="${h(r.n?.[c.id] || '')}"></label>`).join('')}</div></div>`).join('')}
        <button type="button" class="btn small" id="addDefect">Add a location</button></div>${locList('locs-d')}`;
    $('#addDefect').onclick = () => { sv.defects.push({ loc: '', n: {} }); soon(); drawDefects(); $$('[data-dloc]').at(-1)?.focus(); };
    $$('[data-addloc]').forEach((b) => b.addEventListener('click', () => { sv.defects.push({ loc: b.dataset.addloc, n: {} }); soon(); drawDefects(); }));
    $$('[data-rmrow]').forEach((b) => b.addEventListener('click', () => { sv.defects.splice(Number(b.dataset.rmrow), 1); soon(); drawDefects(); }));
    $$('[data-dloc]').forEach((inp) => inp.addEventListener('input', () => { sv.defects[inp.dataset.dloc].loc = inp.value; soon(); }));
    $$('[data-dn]').forEach((inp) => inp.addEventListener('input', () => {
      const r = sv.defects[inp.dataset.dn];
      r.n = { ...(r.n || {}), [inp.dataset.c]: inp.value === '' ? '' : Math.max(0, Math.round(Number(inp.value) || 0)) };
      soon();
    }));
  };

  const drawWorks = () => {
    $('#sv-works').innerHTML = `<h2>Works carried out on day of survey</h2>
      ${sv.worksOnDay.length ? '' : '<p class="hint">None yet. The report says “N/a”.</p>'}
      ${sv.worksOnDay.map((t, i) => `<div class="eng-row"><input class="input" data-w="${i}" value="${h(t)}" placeholder="e.g. Jetted FMH1 to FMH2"><button class="icon-btn dark" data-rmw="${i}" aria-label="Remove">×</button></div>`).join('')}
      <button type="button" class="btn small" id="addWork">Add work carried out</button>`;
    $('#addWork').onclick = () => { sv.worksOnDay.push(''); drawWorks(); $$('[data-w]').at(-1).focus(); };
    $$('[data-rmw]').forEach((b) => b.addEventListener('click', () => { sv.worksOnDay.splice(Number(b.dataset.rmw), 1); soon(); drawWorks(); }));
    $$('[data-w]').forEach((inp) => inp.addEventListener('input', () => { sv.worksOnDay[inp.dataset.w] = inp.value; soon(); }));
  };

  const surveyPhotos = () => job.photos.filter((p) => p.kind === 'survey');
  const renumber = () => { numbers = pictureNumbers(surveyPhotos(), sv.findings, sv.recommendations).numbers; };

  const itemList = (key, title, phrases, addLabel) => {
    const list = sv[key];
    const photos = surveyPhotos();
    const el = $(key === 'findings' ? '#sv-findings' : '#sv-recs');
    const dl = `locs-${key}`;
    el.innerHTML = `<h2>${h(title)}</h2>
      ${key === 'findings' ? `<div class="field"><span>Survey carried out</span><div class="chips multi" id="methods">${SURVEY_METHODS.map((m) => `<button type="button" class="chip" data-m="${h(m)}" aria-pressed="${sv.methods.includes(m)}">${h(m)}</button>`).join('')}</div></div>
        <p class="hint" id="methodsLine">${sv.methods.length ? `<strong>Survey –</strong> ${h(methodsSentence(sv.methods))}` : ''}</p>` : ''}
      <div class="ftable">${list.map((it, i) => `<div class="frow" data-item="${i}">
        <div class="frow-head"><input class="input loc" data-loc="${i}" value="${h(it.loc)}" list="${dl}" placeholder="Location, e.g. SMH" autocapitalize="characters" aria-label="Location">
          <button type="button" class="link" data-rmi="${i}">Remove</button></div>
        <label class="field"><span>${key === 'findings' ? 'What was found' : 'What to do'}</span><textarea class="input" data-text="${i}" style="min-height:70px">${h(it.text)}</textarea></label>
        <div class="chips phrases">${phrases.map(([name, text]) => `<button type="button" class="chip small" data-phrase="${i}" data-t="${h(text)}">${h(name)}</button>`).join('')}</div>
        ${photos.length ? `<div class="field"><span>Photos</span><div class="pic-pick">${photos.map((p) => `<button type="button" data-pic="${i}" data-p="${h(p.id)}" aria-pressed="${(it.photos || []).includes(p.id)}">
          <img src="${photoUrls[p.id] || ''}" alt=""><small>${h(`Picture ${numbers.get(p.id) || ''}`)}</small></button>`).join('')}</div></div>` : ''}
      </div>`).join('')}
      <button type="button" class="btn small" data-additem="1">${h(addLabel)}</button></div>${locList(dl)}`;
    el.querySelector('[data-additem]').onclick = () => { list.push({ id: uuid(), loc: '', text: '', photos: [] }); soon(); drawLists(); el.querySelectorAll('[data-loc]')[list.length - 1]?.focus(); };
    el.querySelectorAll('[data-rmi]').forEach((b) => b.addEventListener('click', () => { list.splice(Number(b.dataset.rmi), 1); soon(); drawLists(); }));
    el.querySelectorAll('[data-loc]').forEach((inp) => inp.addEventListener('input', () => { list[inp.dataset.loc].loc = inp.value; soon(); }));
    el.querySelectorAll('[data-text]').forEach((inp) => inp.addEventListener('input', () => { list[inp.dataset.text].text = inp.value; soon(); }));
    el.querySelectorAll('[data-phrase]').forEach((b) => b.addEventListener('click', () => {
      const it = list[b.dataset.phrase];
      const add = fillPhrase(b.dataset.t, it.loc);
      it.text = [String(it.text || '').trim(), add].filter(Boolean).join(' ');
      el.querySelector(`[data-text="${b.dataset.phrase}"]`).value = it.text;
      soon();
    }));
    el.querySelectorAll('[data-pic]').forEach((b) => b.addEventListener('click', () => {
      const it = list[b.dataset.pic];
      const set = new Set(it.photos || []);
      if (set.has(b.dataset.p)) set.delete(b.dataset.p); else set.add(b.dataset.p);
      it.photos = surveyPhotos().map((p) => p.id).filter((pid) => set.has(pid));
      soon();
      drawLists();
    }));
    el.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => {
      const set = new Set(sv.methods);
      if (set.has(b.dataset.m)) set.delete(b.dataset.m); else set.add(b.dataset.m);
      sv.methods = SURVEY_METHODS.filter((m) => set.has(m));
      b.setAttribute('aria-pressed', String(set.has(b.dataset.m)));
      $('#methodsLine').innerHTML = sv.methods.length ? `<strong>Survey –</strong> ${h(methodsSentence(sv.methods))}` : '';
      soon();
    }));
  };

  const drawEstimate = () => {
    if (!client.estimate) return;
    const t = estimateTotals(sv.estimate.items);
    $('#sv-estimate').innerHTML = `<h2>Estimate</h2>
      <p class="hint">Printed on its own page, valid for ${h(client.estimateValidDays)} days. Leave it empty if there’s nothing to quote.</p>
      <div class="ftable">${sv.estimate.items.map((it, i) => `<div class="frow"><div class="frow-head"><strong>Line ${i + 1}</strong><button type="button" class="link" data-rme="${i}">Remove</button></div>
        <label class="field"><span>Product</span><input class="input" data-e="${i}" data-k="product" value="${h(it.product)}" placeholder="e.g. 4-inch Ratstop"></label>
        <label class="field"><span>Description</span><textarea class="input" data-e="${i}" data-k="description" style="min-height:60px">${h(it.description)}</textarea></label>
        <div class="frow-cells">
          <label class="field"><span>VAT</span><select class="input" data-e="${i}" data-k="vat">${[13.5, 23, 0].map((r) => `<option value="${r}" ${Number(it.vat) === r ? 'selected' : ''}>${r}%</option>`).join('')}</select></label>
          <label class="field"><span>Qty</span><input class="input" type="number" inputmode="decimal" step="any" min="0" data-e="${i}" data-k="qty" value="${h(it.qty)}"></label>
          <label class="field"><span>Rate (before VAT)</span><input class="input" type="number" inputmode="decimal" step="0.01" min="0" data-e="${i}" data-k="rate" value="${h(it.rate)}"></label>
          <label class="field"><span>Amount</span><input class="input" disabled value="${h(money(lineAmount(it)))}"></label></div></div>`).join('')}
        <button type="button" class="btn small" id="addLine">Add a line</button></div>
      ${t.lines.length ? `<p class="totals" id="estTotal">Subtotal ${h(money(t.net))} + VAT ${h(money(t.vat))} = <strong>${h(money(t.gross))}</strong></p>` : ''}`;
    $('#addLine').onclick = () => { sv.estimate.items.push({ product: '', description: '', vat: 13.5, qty: 1, rate: 0 }); soon(); drawEstimate(); $$('[data-k=product]').at(-1).focus(); };
    $$('[data-rme]').forEach((b) => b.addEventListener('click', () => { sv.estimate.items.splice(Number(b.dataset.rme), 1); soon(); drawEstimate(); }));
    $$('[data-e]').forEach((inp) => {
      if (['qty', 'rate', 'vat'].includes(inp.dataset.k)) inp.addEventListener('change', () => drawEstimate());
      inp.addEventListener('input', () => {
        const it = sv.estimate.items[inp.dataset.e];
        it[inp.dataset.k] = ['qty', 'rate', 'vat'].includes(inp.dataset.k) ? Number(inp.value) || 0 : inp.value;
        soon();
      });
    });
    $$('[data-k=product]').forEach((inp) => combo(inp, {
      max: 8,
      options: (q) => (q ? materials.filter((m) => m.active !== false && searchMatch(m.name, q)) : []).map((m) => ({ label: m.name, sub: money(m.price), m })),
      onPick: ({ m }) => {
        const it = sv.estimate.items[inp.dataset.e];
        Object.assign(it, { product: m.name, rate: Number(m.price) || 0, description: it.description || `Supply and install ${m.name}.` });
        soon();
        drawEstimate();
      },
    }));
  };

  let photoCardsApi = null;
  drawLists = () => {
    renumber();
    itemList('findings', 'Key findings', FINDING_PHRASES, 'Add a finding');
    itemList('recommendations', 'Key recommendations', RECOMMENDATION_PHRASES, 'Add a recommendation');
    photoCardsApi?.redraw();
  };
  renumber();
  photoCardsApi = await photoCards(job, [{ kind: 'survey', title: 'Defect photos', hint: 'Photograph each defect: burrow holes, open pipes, damaged covers, smoke coming out. Tap “Draw on it” to add arrows or circles.' }], {
    stamp: () => job.clientRef || sv.ref,
    label: (p) => `Picture ${numbers.get(p.id) || ''}`,
    onChange: () => { photoUrls = photoCardsApi?.urls || photoUrls; drawLists(); },
  });
  photoUrls = photoCardsApi.urls;
  drawDrawing();
  drawDefects();
  drawWorks();
  drawLists();
  drawEstimate();

  $('#del').onclick = async () => {
    if (!(await ask({ title: 'Delete this survey?', text: 'The details, drawings and photos are removed from this device.', ok: 'Delete survey', danger: true }))) return;
    deleted = true;
    clearTimeout(saveTimer);
    await db.deleteJob(job.id);
    removeJobSummary(job.id);
    go('/', { replace: true });
  };

  $('#finish').onclick = async () => {
    clearTimeout(saveTimer);
    await save();
    if (reviewing) { toast('Changes saved'); go(`/survey/${job.id}`); return; }
    if (!job.siteAddress.trim()) { toast('Add the customer address first.'); $('[name=siteAddress]').focus(); return; }
    if (client.refRequired && !job.clientRef.trim()) { toast(`Add the ${client.refLabel} first.`); $('[name=clientRef]').focus(); return; }
    if (!job.engineerName) { toast('Choose the engineer first.'); return; }
    const missing = missingRequired(extra, sv.values);
    if (missing.length) { toast(`Fill in: ${missing.join(', ')}`, 5000); return; }
    if (!sv.findings.some((f) => String(f.text || '').trim()) && !sv.recommendations.some((f) => String(f.text || '').trim())
      && !(await ask({ title: 'No findings or recommendations', text: 'The report will only have the cover, drawing and photos.', ok: 'Continue anyway', cancel: 'Add findings' }))) return;
    if (!sv.drawings.length
      && !(await ask({ title: 'No site drawing', text: 'Take a Google Maps screenshot and draw the drains on it.', ok: 'Continue anyway', cancel: 'Add a drawing' }))) return;
    go(`/ssign/${job.id}/${client.contactSign ? 'contact' : 'engineer'}`);
  };
}

// ---------------------------------------------------------------------------
// Sign-off: the engineer (operator), and the site contact if the client wants it
// ---------------------------------------------------------------------------

export async function viewSurveySign(id, who) {
  const job = await db.getJob(id);
  if (!job?.survey) { go('/', { replace: true }); return; }
  const sv = normalise(job.survey);
  if (sv.status === 'done') { go(`/survey/${id}`, { replace: true }); return; }
  const client = await getClient(job.clientId);
  const contact = who === 'contact' && client.contactSign;
  const summary = [['Site', job.siteAddress || job.customerName], ['Key findings', sv.findings.map((f) => [f.loc, f.text].filter(Boolean).join(' – ')).join('\n')],
    ['Key recommendations', recommendationLines(sv).join('\n')]].filter(([, v]) => v);
  const body = contact ? `
      <p class="sign-intro">Please check the survey findings, then sign.</p>
      <div class="card summary"><dl>${summary.map(([k, v]) => `<dt>${h(k)}</dt><dd class="clip">${h(v)}</dd>`).join('')}</dl></div>
      <label class="field"><span>Site contact, print name</span><input class="input" id="name" value="${h(job.siteContact || job.customerName)}" autocapitalize="words"></label>
      <p style="margin:0 0 10px"><button class="link" id="skip">Site contact not available to sign</button></p>`
    : `<p class="sign-intro">Operator sign-off</p>
      ${client.contactSign ? `<p class="hint">${sv.contactSkipped ? 'The site contact wasn’t available to sign.' : `${h(sv.pendingContact?.name || '')} has signed.`}</p>` : '<p class="hint">Your name and signature go at the end of the report.</p>'}
      <label class="field"><span>Print name</span><input class="input" id="name" value="${h(job.engineerName)}" autocapitalize="words"></label>`;

  render(`${bar({ title: contact ? 'Site contact sign-off' : 'Engineer sign-off', back: contact || !client.contactSign ? `/survey/${id}` : `/ssign/${id}/contact` })}
    <main class="cols sign-cols"><div class="col">${body}</div><div class="col">
      <div class="pad-wrap"><canvas id="pad" aria-label="Signature area"></canvas>
        <div class="baseline"></div><div class="x">×</div><div class="placeholder" id="ph">Sign here with your finger</div></div>
      <div class="pad-tools"><button class="link" id="undo">Undo</button><button class="link" id="clear">Clear signature</button></div>
    </div></main>
    <div class="actions"><div class="fab-row"><button class="btn go" id="finish" disabled>${contact ? 'Next: engineer signs' : 'Finish survey'}</button></div></div>`);

  const pad = new SignaturePad($('#pad'));
  onLeave(() => pad.destroy());
  const nameEl = $('#name');
  const finish = $('#finish');
  const update = () => {
    $('#ph').hidden = pad.strokes.length > 0;
    finish.disabled = pad.isEmpty() || !nameEl.value.trim();
  };
  pad.onChange = update;
  $('#pad').addEventListener('pointerdown', () => { $('#ph').hidden = true; });
  nameEl.addEventListener('input', update);
  $('#undo').onclick = () => { pad.undo(); update(); };
  $('#clear').onclick = () => { pad.clear(); update(); };
  $('#skip')?.addEventListener('click', async () => {
    if (sv.pendingContact?.signatureId) await db.deleteBlob(sv.pendingContact.signatureId);
    delete sv.pendingContact;
    sv.contactSkipped = true;
    await db.putJob(job);
    go(`/ssign/${id}/engineer`, { replace: true });
  });

  finish.onclick = async () => {
    finish.disabled = true;
    finish.innerHTML = '<span class="spinner"></span> Saving…';
    try {
      const now = new Date().toISOString();
      const sigId = uuid();
      await db.putBlob({ id: sigId, jobId: job.id, kind: 'signature', blob: await pad.toJpeg() });
      if (contact) {
        if (sv.pendingContact?.signatureId) await db.deleteBlob(sv.pendingContact.signatureId);
        sv.pendingContact = { name: nameEl.value.trim(), signatureId: sigId, at: now };
        sv.contactSkipped = false;
        await db.putJob(job);
        go(`/ssign/${job.id}/engineer`, { replace: true });
        return;
      }
      const c = sv.pendingContact;
      Object.assign(sv, {
        status: 'done', completedAt: now,
        engineerName: job.engineerName, engineerSignedName: nameEl.value.trim(), engineerSignatureId: sigId, engineerSignedAt: now,
        snapshot: { company: await settings.company(), client: await getClient(job.clientId) },
      });
      if (c) Object.assign(sv, { contactSignedName: c.name, contactSignatureId: c.signatureId, contactSignedAt: c.at });
      delete sv.pendingContact;
      await db.putJob(job);
      maybeAutoBackup();
      autoCopyReport(job, 'survey').catch(() => {});
      saveCustomerFromJob(job).catch(() => {});
      shareJobSummary(job);
      await afterFinished(job, 'survey').catch(() => {});
      go(`/sdone/${job.id}`, { replace: true });
    } catch (e) {
      toast(friendlyError(e));
      finish.disabled = false;
      finish.textContent = contact ? 'Next: engineer signs' : 'Finish survey';
    }
  };
}

export async function viewSurveyDone(id) {
  const job = await db.getJob(id);
  if (!job?.survey) { go('/', { replace: true }); return; }
  const client = job.survey.snapshot?.client || (await getClient(job.clientId));
  const rv = await reviewPanel(job, 'survey');
  render(`${bar({ brand: true })}
    <main><div class="done">
      <div class="tick">${ICON.tick}</div>
      <h2>Survey done.</h2>
      <p>${h(job.siteAddress.split('\n')[0] || job.customerName)} · ${h(client.name)}</p>
      <p>Ref ${h(job.clientRef || job.survey.ref)} · ${h(formatDateTime(job.survey.completedAt))}</p>
      ${rv.canSend ? '' : rv.html}
      <div class="stack">
        ${rv.canSend ? `<button class="btn go block" id="email">Email the survey report</button>
        <button class="btn block" id="share">Share PDF</button>` : ''}
        <button class="btn primary block" id="start">Start the job now</button>
        <button class="btn block" id="home">Back to the list</button>
      </div>
    </div></main>`);
  if (rv.canSend) {
    $('#email').onclick = () => emailFlow(job, 'survey');
    $('#share').onclick = () => shareReport(job, 'survey');
  } else rv.wire();
  $('#start').onclick = () => startJob(job);
  $('#home').onclick = () => { sessionStorage.setItem('gj.tab', 'surveys'); go('/', { replace: true }); };
}

/** Turn a finished survey into a job, carrying over what's known. */
export async function startJob(job) {
  const eng = await settings.currentEngineer();
  const sv = job.survey || {};
  Object.assign(job, {
    stage: 'job',
    startedAt: new Date().toISOString(),
    engineerId: job.engineerId || eng?.id || null,
    engineerName: job.engineerName || eng?.name || '',
    jobTitle: job.jobTitle || (sv.recommendations?.length ? 'Recommended works from the survey' : ''),
  });
  job.values = job.values || {};
  await db.putJob(job);
  shareJobSummary(job);
  sessionStorage.setItem('gj.tab', 'todo');
  go(`/job/${job.id}`, { replace: true });
}

// ---------------------------------------------------------------------------
// A finished survey (read-only)
// ---------------------------------------------------------------------------

async function viewSurveySummary(job) {
  const sv = normalise(job.survey);
  const client = sv.snapshot?.client || (await getClient(job.clientId));
  const photos = (job.photos || []).filter((p) => p.kind === 'survey');
  const { order, numbers } = pictureNumbers(photos, sv.findings, sv.recommendations);
  const urls = await blobUrls([...order.map((p) => p.id), ...sv.drawings.map((d) => d.imageId), sv.engineerSignatureId, sv.contactSignatureId].filter(Boolean));
  const rows = defectRows(sv.defects, client.columns);
  const items = (list) => list.filter((f) => String(f.text || '').trim()).map((f) => `${f.loc ? `<strong>${h(f.loc)} –</strong> ` : ''}${h(f.text)} ${h(pictureRef(f.photos, numbers))}`).join('<br>');
  const extra = filledSections(sectionsFor(client, 'survey'), sv.values);
  const est = estimateTotals(sv.estimate.items);
  const jobStarted = job.stage === 'job';
  const rv = await reviewPanel(job, 'survey');
  render(`${bar({ title: job.customerName || sv.ref, back: '/' })}
    <main>
      ${rv.html}
      <div class="card summary">
        <div class="survey-banner"><span class="stage survey">${h(client.surveyTitle)}</span><span class="hint" style="margin:0">Ref ${h(job.clientRef || sv.ref)}</span></div>
        <dl>
          <dt>Client</dt><dd>${h(client.name)}${job.clientContact ? ` · ${h(job.clientContact)}` : ''}</dd>
          <dt>Customer</dt><dd>${h(job.customerName || '—')}</dd>
          <dt>Address</dt><dd>${h(job.siteAddress || '—')}</dd>
          ${extra.map((s) => s.fields.map((f) => `<dt>${h(f.label)}</dt><dd>${h(displayValue(f, sv.values[f.id]))}</dd>`).join('')).join('')}
          ${sv.drawings.length ? `<dt>Site drawing</dt><dd><div class="thumbs">${sv.drawings.map((d) => `<img src="${urls[d.imageId] || ''}" alt="Site drawing">`).join('')}</div></dd>` : ''}
          <dt>Defect summary</dt><dd>${rows.length ? rows.map((r) => `<strong>${h(r.loc || '—')}:</strong> ${h(client.columns.map((c, i) => (r.cells[i] ? `${r.cells[i]} × ${c.label}` : '')).filter(Boolean).join(', '))}`).join('<br>') : '—'}</dd>
          <dt>Works carried out on the day</dt><dd>${h(sv.worksOnDay.filter((t) => t.trim()).join('\n') || 'N/a')}</dd>
          <dt>Key findings</dt><dd>${sv.methods.length ? `<strong>Survey –</strong> ${h(methodsSentence(sv.methods))}<br>` : ''}${items(sv.findings) || '—'}</dd>
          <dt>Key recommendations</dt><dd>${items(sv.recommendations) || '—'}</dd>
          ${order.length ? `<dt>Defect photos (${order.length})</dt><dd><div class="thumbs">${order.map((p) => `<img src="${urls[p.id] || ''}" alt="Picture ${numbers.get(p.id)}">`).join('')}</div></dd>` : ''}
          ${client.estimate && est.lines.length ? `<dt>Estimate</dt><dd>${est.lines.length} line${est.lines.length === 1 ? '' : 's'} · <strong>${h(formatMoney(est.gross))}</strong> incl. VAT</dd>` : ''}
          ${sv.contactSignedName || sv.contactSkipped ? `<dt>Site contact signature</dt><dd>${sv.contactSignedName ? `${h(sv.contactSignedName)}, ${h(formatDateTime(sv.contactSignedAt))}<br><img class="sig" src="${urls[sv.contactSignatureId] || ''}" alt="Site contact signature">` : 'Not available to sign'}</dd>` : ''}
          <dt>Operator signature</dt><dd>${h(sv.engineerSignedName)}, ${h(formatDateTime(sv.engineerSignedAt))}<br><img class="sig" src="${urls[sv.engineerSignatureId] || ''}" alt="Engineer signature"></dd>
          ${rv.canSend || sv.emails?.length ? `<dt>Emailed</dt><dd>${sv.emails?.length ? sv.emails.map((e) => `${h(formatDateTime(e.at))} to ${h(e.to.join(', '))}${e.method === 'smtp' ? '' : ' (email app)'}`).join('<br>') : 'Not yet'}</dd>` : ''}
        </dl>
      </div>
      <div class="stack" style="margin-top:0">
        ${rv.canSend && !rv.active ? '<button class="btn block" id="email">Email the survey report</button>' : ''}
        ${rv.canSend ? `<button class="btn block" id="share">Share PDF</button>
        <button class="btn block" id="save">Save PDF to…</button>` : ''}
        ${await cloudButton(job, 'survey')}
        ${jobStarted ? `<button class="btn primary block" data-go="/job/${h(job.id)}">Open the job</button>` : ''}
      </div>
      ${jobStarted || rv.active || job.reviewIn?.survey ? '' : '<p style="text-align:center;margin-top:18px"><button class="link" id="reopen">Reopen the survey to change it (admin)</button></p>'}
    </main>
    ${jobStarted || job.reviewIn?.survey ? '' : '<div class="actions"><div class="fab-row"><button class="btn go" id="start">Start the job</button></div></div>'}`);
  rv.wire();
  $('#email')?.addEventListener('click', () => emailFlow(job, 'survey'));
  $('#share')?.addEventListener('click', () => shareReport(job, 'survey'));
  $('#save')?.addEventListener('click', () => savePdfAs(job, 'survey'));
  wireCloudButton(job, 'survey');
  $('#start')?.addEventListener('click', () => startJob(job));
  $('#reopen')?.addEventListener('click', async () => {
    if (!(await requireAdmin('Enter the admin PIN to reopen a signed survey.'))) return;
    if (!(await ask({ title: 'Reopen this survey?', text: 'The signatures are removed and it has to be signed again.', ok: 'Reopen' }))) return;
    for (const sid of [sv.engineerSignatureId, sv.contactSignatureId]) if (sid) await db.deleteBlob(sid);
    for (const k of ['completedAt', 'engineerSignedName', 'engineerSignatureId', 'engineerSignedAt', 'contactSignedName', 'contactSignatureId', 'contactSignedAt', 'contactSkipped', 'snapshot']) delete sv[k];
    sv.status = 'draft';
    await db.putJob(job);
    go(`/survey/${job.id}`);
  });
}
