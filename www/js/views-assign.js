// Jobs HQ assigns to an engineer.
//   /assigned                 everything assigned (an engineer's phone: their own)
//   /assign/new[/<customer>]  HQ: assign a job
//   /assign/<id>              HQ: change or cancel it · engineer: read it and start
import { db } from './db.js';
import { settings } from './settings.js';
import { formatDateTime } from './report.js';
import { canDoHq, hqStatus, syncConfigured, syncSettings } from './stock-service.js';
import { helpButton } from './views-help.js';
import { allClients } from './clients.js';
import { customerFromJob } from './customers.js';
import { putCustomer } from './views-customers.js';
import { putContract, startVisit } from './views-visits.js';
import { dueState, todayIso } from './contracts.js';
import { newAssignment, isOneOff, isFor, assignmentState, assignmentText, assignedTo, assignmentGroups, toFinish } from './assign.js';
import { openMaps } from './native.js';
import { h, $, $$, render, go, bar, toast, ask } from './ui.js';

const firstLine = (a) => String(a || '').split('\n')[0];
const dayText = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-IE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '');
const multiline = (s) => h(s).replace(/\n/g, '<br>');

// ---------------------------------------------------------------- home screen

/** This engineer's assigned jobs that aren't started, for the top of the home screen. */
export async function assignedHtml(contracts, me) {
  if (!contracts.some(isOneOff)) return '';
  const [sums, jobs] = await Promise.all([db.all('jobsums'), db.all('jobs')]);
  const list = assignedTo(contracts, me, { sums, jobs });
  if (!list.length) return '';
  return `<section class="assigned" id="assigned"><h2>Assigned to ${h(me?.name || 'engineers')} <span class="count">(${list.length})</span></h2>${list.map((c) => `
    <button class="docket assigned" data-go="/assign/${h(c.id)}">
      <div class="who">${h(c.customerName || 'Customer')}</div>
      <div class="what">${h([c.name, firstLine(c.siteAddress)].filter(Boolean).join(' · '))}</div>
      <div class="meta"><span>${h(dayText(c.nextDue))}</span><span class="due ${dueState(c)}">${h(assignmentText(c, sums))}</span></div>
    </button>`).join('')}</section>`;
}

// ---------------------------------------------------------------- on the survey and job screens

/** HQ's instructions, above the survey or job that was started from an assignment. */
export async function instructionsCard(job) {
  const c = job.contractId ? await db.getRec('contracts', job.contractId) : null;
  if (!isOneOff(c) || !c.instructions) return '';
  return `<div class="card instructions" id="fromHq"><h2>Instructions from HQ</h2><p>${multiline(c.instructions)}</p><p class="hint">Not shown on the report.</p></div>`;
}

// ---------------------------------------------------------------- list

export async function viewAssigned() {
  const [contracts, sums, me, hq] = await Promise.all([db.all('contracts'), db.all('jobsums'), settings.currentEngineer(), canDoHq()]);
  const g = assignmentGroups(hq ? contracts : contracts.filter((c) => isFor(c, me)), sums);
  const card = (title, items) => (items.length ? `<div class="card"><h2>${h(title)} <span class="count">(${items.length})</span></h2><div class="lines">${items.slice(0, 50).map((c) => `
    <button class="line" data-go="/assign/${h(c.id)}"><span class="line-main"><span class="line-name">${h(c.customerName || 'Customer')} · ${h(c.name)}</span>
      <span class="line-sub">${h([c.engineerName, dayText(c.nextDue), firstLine(c.siteAddress)].filter(Boolean).join(' · '))}</span></span>
      <span class="line-right"><span class="due ${title === 'Not started' ? dueState(c) : 'later'}">${h(assignmentText(c, sums))}</span></span></button>`).join('')}</div></div>` : '');
  const any = Object.values(g).some((l) => l.length);
  render(`${bar({ title: 'Assigned jobs', back: '/', right: helpButton('assign') })}
    <main>
      ${card('Not started', g.waiting)}${card('Started', g.started)}${card('Done', g.done)}${card('Cancelled', g.cancelled)}
      ${any ? '' : `<div class="empty"><strong>No assigned jobs</strong>${hq ? 'Assign a job to an engineer and it appears on their phone at its next sync.' : 'Jobs HQ gives you appear here and on the home screen.'}</div>`}
    </main>${hq ? '<div class="actions"><div class="fab-row"><button class="btn go" data-go="/assign/new">Assign a job</button></div></div>' : ''}`);
}

// ---------------------------------------------------------------- one assigned job

export async function viewAssign(id, customerId = '') {
  const isNew = id === 'new';
  const [hq, sums, me] = await Promise.all([canDoHq(), db.all('jobsums'), settings.currentEngineer()]);
  if (isNew && !hq) { toast('Only HQ can assign jobs.'); go('/', { replace: true }); return; }
  const c = isNew ? newAssignment({ customerId, nextDue: todayIso() }) : await db.getRec('contracts', id);
  if (!isOneOff(c)) { go('/assigned', { replace: true }); return; }
  const { state } = assignmentState(c, sums);
  if (hq && ['waiting', 'started'].includes(state)) await drawForm(c, { isNew, sums, me });
  else await drawDetails(c, { sums, me });
}

async function jobHere(c) { return (await db.allJobs()).find((j) => j.contractId === c.id) || null; }

/** Opens the survey or job already started here, or starts it. */
function wireStart(c) {
  $('#startNow')?.addEventListener('click', async () => {
    const job = await jobHere(c);
    if (job) go(`/${job.stage === 'survey' ? 'survey' : 'job'}/${job.id}`);
    else await startVisit(c);
  });
}

const startLabel = (c, job) => (job ? 'Open it' : c.startWith === 'survey' ? 'Start the site survey' : 'Start the job');
const progressLine = (c, sums) => {
  const { sum } = assignmentState(c, sums);
  return sum ? `${sum.stage === 'signed' ? 'Signed' : 'Started'} by ${sum.engineerName || 'an engineer'}, ${formatDateTime(sum.signedAt || sum.startedAt)}. Ref ${sum.ref}` : '';
};

async function drawDetails(c, { sums, me }) {
  const [customer, job] = await Promise.all([c.customerId ? db.getRec('customers', c.customerId) : null, jobHere(c)]);
  const site = customer?.sites.find((s) => s.id === c.siteId) || null;
  const { state } = assignmentState(c, sums);
  const open = ['waiting', 'started'].includes(state);
  const address = site?.address || c.siteAddress;
  const tel = (name, n) => (n ? `<p>${h(name)}: <a href="tel:${h(n)}">${h(n)}</a></p>` : '');
  render(`${bar({ title: c.customerName || 'Assigned job', back: '/' })}
    <main>
      <div class="card"><h2>${h(c.name)}</h2>
        <p><strong>${h(dayText(c.nextDue))}</strong> <span class="due ${state === 'waiting' ? dueState(c) : 'later'}">${h(assignmentText(c, sums))}</span></p>
        <p class="hint">${h([`For ${c.engineerName}`, c.assignedBy && `from ${c.assignedBy}`].filter(Boolean).join(', '))}</p>
        ${progressLine(c, sums) ? `<p class="hint">${h(progressLine(c, sums))}</p>` : ''}</div>
      ${c.instructions ? `<div class="card instructions"><h2>Instructions from HQ</h2><p>${multiline(c.instructions)}</p></div>` : ''}
      <div class="card"><h2>${h(c.customerName)}</h2>
        <p>${multiline(address)}</p>
        ${tel('Phone', customer?.phone)}${tel(site?.contact || 'Site contact', site?.contactPhone)}
        ${site?.notes ? `<p class="hint">${h(site.notes)}</p>` : ''}
        ${address ? '<button class="btn small" id="maps">Open in Google Maps</button>' : ''}</div>
    </main>${open && (job || isFor(c, me)) ? `<div class="actions"><div class="fab-row"><button class="btn go" id="startNow">${startLabel(c, job)}</button></div></div>` : ''}`);
  $('#maps')?.addEventListener('click', () => openMaps(address));
  wireStart(c);
}

async function drawForm(c, { isNew, sums, me }) {
  const [customers, clients, engineers, sync, job] = await Promise.all([db.all('customers'), allClients(), settings.engineers(), syncSettings(), jobHere(c)]);
  const cust = (id) => customers.find((x) => x.id === id);
  const opt = (list, value) => list.map(([v, l]) => `<option value="${h(v)}" ${v === value ? 'selected' : ''}>${h(l)}</option>`).join('');
  const known = cust(c.customerId);
  // The customer, site or engineer may have been deleted since: keep what was saved.
  const gone = !isNew && !known ? [[c.customerId, c.customerName]] : [];
  const siteOptions = (id, value) => {
    const list = (cust(id)?.sites || []).map((s) => [s.id, firstLine(s.address)]);
    if (!isNew && id === c.customerId && !list.some(([s]) => s === c.siteId)) list.unshift([c.siteId, firstLine(c.siteAddress)]);
    return opt([...list, ['new', 'A new site']], value || list[0]?.[0] || 'new');
  };
  const eng = engineers.find((e) => e.id === c.engineerId) || (isNew ? null : { id: c.engineerId, name: c.engineerName });
  const engList = eng && !engineers.includes(eng) ? [eng, ...engineers] : engineers;
  const progress = progressLine(c, sums);
  render(`${bar({ title: isNew ? 'Assign a job' : `${c.customerName} · ${c.name}`, back: '/assigned', right: helpButton('assign') })}
    <main class="cols"><div class="col">
      ${syncConfigured(sync) ? '' : '<div class="sync waiting" style="margin:0 0 14px"><span>Stock sync isn’t on, so this job won’t reach another phone.</span><button data-go="/admin/sync">Set up</button></div>'}
      ${progress ? `<div class="sync waiting" style="margin:0 0 14px"><span>${h(progress)}</span></div>` : ''}
      <form class="card" id="f">
        <label class="field"><span>Customer</span><select class="input" name="customerId"><option value="">Choose a customer</option><option value="new">New customer</option>
          ${opt([...gone, ...[...customers].sort((a, b) => a.name.localeCompare(b.name)).map((x) => [x.id, x.name])], c.customerId)}</select></label>
        <div id="newCust" hidden>
          <label class="field"><span>Customer name</span><input class="input" name="newName" autocapitalize="words"></label>
          <label class="field"><span>Phone <em>(optional)</em></span><input class="input" name="newPhone" type="tel"></label>
        </div>
        <label class="field" id="siteF"><span>Site</span><select class="input" name="siteId">${siteOptions(c.customerId, c.siteId)}</select></label>
        <label class="field" id="newSite" hidden><span>Site address</span><textarea class="input" name="newAddress" rows="2" style="min-height:76px" placeholder="Street, town, Eircode"></textarea></label>
        <label class="field"><span>What’s the job?</span><input class="input" name="name" value="${h(c.name)}" maxlength="200" placeholder="e.g. Blocked drain in the yard"></label>
      </form>
    </div><div class="col">
      <form class="card" id="f2">
        <div class="row2">
          <label class="field"><span>Engineer</span><select class="input" name="engineerId"><option value="">Choose</option>${opt(engList.map((e) => [e.id, e.name]), c.engineerId)}</select></label>
          <label class="field"><span>Date</span><input class="input" name="nextDue" type="date" value="${h(c.nextDue)}"></label>
        </div>
        <label class="field"><span>Instructions for the engineer <em>(optional)</em></span><textarea class="input" name="instructions" rows="4" maxlength="4000" placeholder="e.g. Be there for 10 am. Keys at reception.">${h(c.instructions)}</textarea></label>
        <p class="hint">Only engineers and HQ see these. They’re not on the customer’s report.</p>
        <div class="row2">
          <label class="field"><span>Starts with</span><select class="input" name="startWith">${opt([['survey', 'A site survey'], ['job', 'The job report']], c.startWith)}</select></label>
          <label class="field"><span>Client company</span><select class="input" name="clientId">${opt(clients.filter((x) => !x.archived || x.id === c.clientId).map((x) => [x.id, x.name]), c.clientId || known?.clientId || clients.find((x) => x.self)?.id)}</select></label>
        </div>
      </form>
      ${isNew ? '' : `${job || isFor(c, me) ? `<button class="btn block" id="startNow">${startLabel(c, job)}</button>` : ''}
      <p style="text-align:center"><button class="link" id="cancel" style="color:var(--red)">Cancel this job</button></p>`}
    </div></main><div class="actions"><div class="fab-row"><button class="btn go" id="save">${isNew ? 'Assign this job' : 'Save'}</button></div></div>`);

  const f = $('#f');
  const el = (name) => f.elements.namedItem(name);
  const show = () => {
    const fresh = el('customerId').value === 'new';
    $('#newCust').hidden = !fresh;
    $('#siteF').hidden = fresh || !el('customerId').value;
    $('#newSite').hidden = !(fresh || (el('customerId').value && el('siteId').value === 'new'));
  };
  el('customerId').addEventListener('change', () => {
    const k = cust(el('customerId').value);
    el('siteId').innerHTML = siteOptions(el('customerId').value);
    if (k?.clientId) $('#f2').elements.namedItem('clientId').value = k.clientId;
    show();
  });
  el('siteId').addEventListener('change', show);
  show();
  wireStart(c);

  $('#save').onclick = async () => {
    const d = { ...Object.fromEntries(new FormData(f)), ...Object.fromEntries(new FormData($('#f2'))) };
    for (const k of ['newName', 'newPhone', 'newAddress', 'name', 'instructions']) d[k] = (d[k] || '').trim();
    const needAddress = !$('#newSite').hidden;
    if (!d.customerId) { toast('Choose the customer.'); return; }
    if (d.customerId === 'new' && !d.newName) { toast('Add the customer’s name.'); el('newName').focus(); return; }
    if (needAddress && !d.newAddress) { toast('Add the site address.'); el('newAddress').focus(); return; }
    if (!d.name) { toast('Say what the job is.'); el('name').focus(); return; }
    if (!d.engineerId) { toast('Choose the engineer.'); return; }
    if (!d.nextDue) { toast('Choose the date.'); return; }
    const btn = $('#save');
    const here = location.hash;
    btn.disabled = true;
    try {
      const next = {
        ...c, name: d.name, engineerId: d.engineerId, engineerName: engList.find((e) => e.id === d.engineerId)?.name || '',
        nextDue: d.nextDue, instructions: d.instructions, startWith: d.startWith, clientId: d.clientId,
      };
      if (needAddress) {
        const k = cust(d.customerId);
        const r = customerFromJob(customers, {
          customerId: k?.id, customerName: k?.name || d.newName, customerPhone: k ? '' : d.newPhone, siteAddress: d.newAddress, clientId: d.clientId,
        });
        if (r.changed) await putCustomer(r.customer);
        Object.assign(next, { customerId: r.customer.id, customerName: r.customer.name, siteId: r.siteId, siteAddress: r.customer.sites.find((s) => s.id === r.siteId).address });
      } else if (cust(d.customerId)) {
        const k = cust(d.customerId);
        const site = k.sites.find((s) => s.id === d.siteId);
        Object.assign(next, { customerId: k.id, customerName: k.name }, site ? { siteId: site.id, siteAddress: site.address } : {});
      }
      if (isNew) Object.assign(next, { assignedAt: new Date().toISOString(), assignedBy: (await hqStatus()).name });
      await putContract(next);
      toast(isNew ? `Assigned to ${next.engineerName}. It reaches their phone at its next sync.` : 'Saved', 4000);
      if (location.hash === here) go('/assigned', { replace: isNew });
    } finally { btn.disabled = false; }
  };
  $('#cancel')?.addEventListener('click', async () => {
    if (!(await ask({ title: 'Cancel this job?', text: `It leaves ${c.engineerName}’s phone at its next sync. A survey or job they’ve already started stays there.`, ok: 'Cancel the job', cancel: 'Keep it', danger: true }))) return;
    await putContract({ ...c, status: 'ended', cancelledAt: new Date().toISOString() });
    toast('Cancelled');
    go('/assigned');
  });
}

// ---------------------------------------------------------------- after a sync

let knownIds = null;
/** HQ: mark jobs done once they're signed. Engineer: say when a new job has arrived. */
export async function assignmentsSynced({ quiet = false } = {}) {
  const [contracts, sums, me] = await Promise.all([db.all('contracts'), db.all('jobsums'), settings.currentEngineer()]);
  if (await canDoHq()) for (const c of toFinish(contracts, sums)) await putContract(c);
  const mine = assignedTo(contracts, me, { sums, jobs: await db.all('jobs') });
  const fresh = knownIds ? mine.filter((c) => !knownIds.has(c.id)) : [];
  knownIds = new Set(contracts.filter((c) => isOneOff(c) && isFor(c, me)).map((c) => c.id));
  if (fresh.length && !quiet && !(await hqStatus()).me) toast(fresh.length === 1 ? `New job from HQ: ${fresh[0].customerName}` : `${fresh.length} new jobs from HQ`, 5000);
}
