// Repeat visits: what's due, setting up a contract, starting a visit, reminders.
//   /visits                 due, overdue and upcoming visits
//   /contract/<id>[/<cust>] set up or edit a contract (new: /contract/new/<customerId>)
import { db, isDemo } from './db.js';
import { settings } from './settings.js';
import { formatDateTime } from './report.js';
import { canDoHq, syncSoon, thisDeviceLock } from './stock-service.js';
import { helpButton } from './views-help.js';
import { allClients, getClient } from './clients.js';
import { fillFromCustomer } from './customers.js';
import {
  newContract, addInterval, intervalText, dueState, dueText, sortByDue, afterVisit, reminderPlan, reminderId, UNITS, CONTRACT_STATUS, todayIso,
} from './contracts.js';
import { isOneOff, repeatVisits, assignedTo, finished } from './assign.js';
import { h, $, $$, render, go, bar, toast, ask, uuid, newRef } from './ui.js';

const saveBar = (label = 'Save') => `<div class="actions"><div class="fab-row"><button class="btn go" id="save">${h(label)}</button></div></div>`;
export const putContract = async (c) => { const r = await db.putShared('contract', c); syncSoon(); scheduleReminders(); return r; };
const firstLine = (a) => String(a || '').split('\n')[0];

// ---------------------------------------------------------------- list

export async function viewVisits() {
  const [contracts, current, engineers] = await Promise.all([db.all('contracts').then(repeatVisits), settings.currentEngineer(), settings.engineers()]);
  const mineOnly = sessionStorage.getItem('gj.visitsMine') !== '0';
  const list = sortByDue(contracts).filter((c) => !mineOnly || !current || !c.engineerId || c.engineerId === current.id);
  const engName = (id) => engineers.find((e) => e.id === id)?.name || '';
  const group = (state) => list.filter((c) => (state === 'other' ? !['overdue', 'today', 'soon'].includes(dueState(c)) : state === 'due' ? ['overdue', 'today'].includes(dueState(c)) : dueState(c) === state));
  const card = (title, items) => (items.length ? `<div class="card"><h2>${h(title)} <span class="count">(${items.length})</span></h2><div class="lines">${items.map((c) => `
    <div class="line visit ${dueState(c)}"><button class="line-main" data-go="/contract/${h(c.id)}">
      <span class="line-name">${h(c.customerName || 'Customer')} · ${h(c.name)}</span>
      <span class="line-sub">${h([firstLine(c.siteAddress), intervalText(c), engName(c.engineerId)].filter(Boolean).join(' · '))}</span></button>
      <span class="line-right"><span class="due ${dueState(c)}">${h(dueText(c))}</span>
      ${c.status === 'active' ? `<button class="btn small go" data-start="${h(c.id)}">Start visit</button>` : ''}</span></div>`).join('')}</div></div>` : '');
  render(`${bar({ title: 'Repeat visits', back: '/', right: helpButton('visits') })}
    <main>
      ${current ? `<div class="seg"><button data-mine="1" aria-pressed="${mineOnly}">${h(current.name)}’s visits</button><button data-mine="0" aria-pressed="${!mineOnly}">Everyone’s</button></div>` : ''}
      ${card('Due now', group('due'))}
      ${card('This week', group('soon'))}
      ${card('Later', group('other'))}
      ${list.length ? '' : '<div class="empty"><strong>No repeat visits</strong>Set up a contract for a customer, for example a bait station check every 6 weeks. You’ll get a reminder when each visit is due.</div>'}
    </main>${saveBar('Set up repeat visits')}`);
  $$('[data-mine]').forEach((b) => b.addEventListener('click', () => { sessionStorage.setItem('gj.visitsMine', b.dataset.mine); viewVisits(); }));
  $$('[data-start]').forEach((b) => b.addEventListener('click', () => startVisit(contracts.find((c) => c.id === b.dataset.start))));
  $('#save').onclick = () => go('/contract/new');
}

// ---------------------------------------------------------------- one contract

export async function viewContract(id, customerId = '') {
  const isNew = id === 'new';
  const [customers, clients, engineers, current, jobs] = await Promise.all([db.all('customers'), allClients(), settings.engineers(), settings.currentEngineer(), db.allJobs()]);
  const c = isNew ? newContract({ customerId, engineerId: current?.id || '', nextDue: addInterval(todayIso(), 6, 'weeks') }) : await db.getRec('contracts', id);
  if (!c) { go('/visits', { replace: true }); return; }
  if (isOneOff(c)) { go(`/assign/${id}`, { replace: true }); return; } // a job from HQ, e.g. from its reminder
  const cust = () => customers.find((x) => x.id === c.customerId);
  if (isNew && cust()) {
    const k = cust();
    Object.assign(c, { customerName: k.name, clientId: k.clientId || '', siteId: k.sites[0]?.id || '', siteAddress: k.sites[0]?.address || '' });
  }
  const visits = isNew ? [] : jobs.filter((j) => j.contractId === c.id);
  const opt = (list, value) => list.map(([v, l]) => `<option value="${h(v)}" ${v === value ? 'selected' : ''}>${h(l)}</option>`).join('');
  const siteOptions = () => (cust()?.sites || []).map((s) => [s.id, firstLine(s.address)]);
  render(`${bar({ title: isNew ? 'Repeat visits' : `${c.customerName} · ${c.name}`, back: '/visits', right: helpButton('visits') })}
    <main class="cols"><div class="col">
      <form class="card" id="f">
        <label class="field"><span>Customer</span><select class="input" name="customerId"><option value="">Choose a customer</option>${opt([...customers].sort((a, b) => a.name.localeCompare(b.name)).map((x) => [x.id, x.name]), c.customerId)}</select></label>
        <p class="hint" style="margin-top:-6px">${customers.length ? '' : 'No customers yet: add one in Settings → Customers and sites, or sign a job for them first.'}</p>
        <label class="field"><span>Site</span><select class="input" name="siteId" id="site">${opt(siteOptions(), c.siteId)}</select></label>
        <label class="field"><span>What’s done each visit</span><input class="input" name="name" value="${h(c.name)}" placeholder="e.g. Bait station check"></label>
        <div class="row2">
          <label class="field"><span>Every</span><input class="input" name="every" type="number" inputmode="numeric" min="1" max="365" value="${h(c.every)}"></label>
          <label class="field"><span>&nbsp;</span><select class="input" name="unit">${opt(Object.entries(UNITS), c.unit)}</select></label>
        </div>
        <label class="field"><span>Next visit due</span><input class="input" name="nextDue" type="date" value="${h(c.nextDue)}"></label>
        <div class="row2">
          <label class="field"><span>Engineer</span><select class="input" name="engineerId"><option value="">Anyone</option>${opt(engineers.map((e) => [e.id, e.name]), c.engineerId)}</select></label>
          <label class="field"><span>Client company</span><select class="input" name="clientId">${opt(clients.map((x) => [x.id, x.name]), c.clientId || clients.find((x) => x.self)?.id)}</select></label>
        </div>
        <label class="field"><span>Each visit starts with</span><select class="input" name="startWith">${opt([['job', 'The job report (a follow-up visit)'], ['survey', 'A site survey']], c.startWith)}</select></label>
        <label class="field"><span>Notes for the engineer <em>(optional)</em></span><input class="input" name="notes" value="${h(c.notes)}" placeholder="e.g. 8 stations round the yard, keys at reception"></label>
        ${isNew ? '' : `<label class="field"><span>Status</span><select class="input" name="status">${opt(Object.entries(CONTRACT_STATUS), c.status)}</select></label>`}
      </form>
    </div><div class="col">
      ${isNew ? '' : `<div class="card"><h2>${h(dueText(c))}</h2>
        <p class="hint">${h(intervalText(c))}. ${c.visits ? `${c.visits} visit${c.visits === 1 ? '' : 's'} done, last ${h(formatDateTime(c.lastVisitAt))}.` : 'No visits done yet.'}</p>
        ${c.status === 'active' ? '<button class="btn go block" id="startNow">Start this visit now</button>' : ''}</div>
      <div class="card"><h2>Visits</h2>${visits.length ? `<div class="lines">${visits.map((j) => `<button class="line" data-go="/${j.stage === 'survey' ? 'survey' : 'job'}/${h(j.id)}"><span class="line-main"><span class="line-name">${h(j.ref)} · ${h(j.status === 'signed' ? 'Signed' : 'In progress')}</span>
        <span class="line-sub">${h(formatDateTime(j.customerSignedAt || j.updatedAt))}${j.engineerName ? ` · ${h(j.engineerName)}` : ''}</span></span></button>`).join('')}</div>` : '<p class="hint">None yet.</p>'}</div>`}
    </div></main>${saveBar(isNew ? 'Save repeat visits' : 'Save')}`);

  const f = $('#f');
  f.elements.namedItem('customerId').addEventListener('change', (e) => {
    c.customerId = e.target.value;
    const k = cust();
    if (k?.clientId) f.elements.namedItem('clientId').value = k.clientId;
    $('#site').innerHTML = opt(siteOptions(), k?.sites[0]?.id);
  });
  const collect = () => {
    const d = Object.fromEntries(new FormData(f));
    const k = customers.find((x) => x.id === d.customerId);
    const site = k?.sites.find((s) => s.id === d.siteId) || k?.sites[0];
    return { ...c, ...d, every: Math.max(1, Math.round(Number(d.every) || 1)), customerName: k?.name || '', siteId: site?.id || '', siteAddress: site?.address || '', name: d.name.trim() || 'Repeat visit' };
  };
  $('#save').onclick = async () => {
    const next = collect();
    if (!next.customerId) { toast('Choose the customer.'); return; }
    if (!next.nextDue) { toast('Choose when the next visit is due.'); return; }
    const here = location.hash;
    await putContract(next);
    toast(isNew ? `Saved. Next visit ${next.nextDue}` : 'Saved');
    if (location.hash === here) go('/visits');
  };
  $('#startNow')?.addEventListener('click', async () => { const next = collect(); await putContract(next); startVisit(next); });
}

// ---------------------------------------------------------------- start a visit

/** Start the next visit: a job (or survey) filled in from the customer and the last visit. */
export async function startVisit(c) {
  const [customers, current] = await Promise.all([db.all('customers'), settings.currentEngineer()]);
  const k = customers.find((x) => x.id === c.customerId);
  const site = k?.sites.find((s) => s.id === c.siteId) || null;
  const fill = k ? fillFromCustomer(k, site) : { customerName: c.customerName };
  fill.siteAddress ||= c.siteAddress;
  if (isOneOff(c)) fill.jobTitle = c.name;
  if (c.startWith === 'survey') {
    const { startNewSurvey } = await import('./views-survey.js');
    return startNewSurvey({ fill, clientId: c.clientId, contractId: c.id });
  }
  const open = (await db.allJobs()).find((j) => j.contractId === c.id && j.status !== 'signed' && j.stage === 'job');
  if (open && await ask({ title: 'A visit is already started', text: `Visit ${open.ref} isn’t signed yet. Open it?`, ok: 'Open it', cancel: 'Start a new one' })) { go(`/job/${open.id}`); return null; }
  const last = c.lastJobId ? await db.getJob(c.lastJobId) : null;
  const client = await getClient(c.clientId);
  const eng = (isOneOff(c) && current?.id) || c.engineerId || current?.id || null;
  const engineers = await settings.engineers();
  const now = new Date().toISOString();
  // Carry over the bait stations and products from the last visit, ready to check.
  const values = {};
  if (last?.values?.stations?.length) values.stations = last.values.stations.map((r) => ({ ...r, status: '' }));
  if (last?.values?.ratstops?.length) values.ratstops = last.values.ratstops;
  if (last?.values?.products) values.products = last.values.products;
  if (last?.values?.treatment) values.treatment = last.values.treatment;
  const job = {
    id: uuid(), ref: newRef(), status: 'draft', stage: 'job', createdAt: now, startedAt: now,
    clientId: client.id, clientRef: '', clientContact: '',
    engineerId: eng, engineerName: engineers.find((e) => e.id === eng)?.name || current?.name || '',
    jobTitle: `${c.name}${c.visits ? ` (visit ${c.visits + 1})` : ''}`,
    customerName: '', customerPhone: '', customerEmail: '', siteAddress: '', siteContact: '', siteContactPhone: '', ...fill,
    workDone: '', notes: c.notes ? `Contract notes: ${c.notes}` : '', photos: [], materials: [], values, contractId: c.id,
  };
  await db.putJob(job);
  (await import('./hq.js')).shareJobSummary(job);
  sessionStorage.setItem('gj.tab', 'todo');
  go(`/job/${job.id}`);
  return job;
}

/** After a visit is signed: move the contract on to the next date. */
export async function visitSigned(job) {
  if (!job.contractId) return null;
  const c = await db.getRec('contracts', job.contractId);
  if (!c) return null;
  if (isOneOff(c)) { // on an engineer's phone, HQ marks it done when the signed job's summary arrives
    return (await canDoHq()) ? putContract(finished(c, { jobId: job.id, at: job.customerSignedAt })) : null;
  }
  const next = afterVisit(c, job.customerSignedAt || new Date().toISOString(), job.id);
  await putContract(next);
  return next;
}

// ---------------------------------------------------------------- reminders

const LN = () => window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.LocalNotifications;

/** Phone: a notification at 8 am on each due date. Windows: a reminder when the app opens. */
export async function scheduleReminders({ ask: askPermission = false } = {}) {
  if (isDemo()) return { scheduled: 0 }; // keep the real reminders
  try {
    const [contracts, current, prefs] = await Promise.all([db.all('contracts'), settings.currentEngineer(), db.get('visitReminders')]);
    if (prefs?.off) return { scheduled: 0 };
    const locked = await thisDeviceLock(); // deactivated by HQ: no customer names in notifications
    const jobsFromHq = contracts.some(isOneOff) ? assignedTo(contracts, current, { sums: await db.all('jobsums'), jobs: await db.all('jobs') }) : [];
    const plan = locked ? [] : [...reminderPlan(repeatVisits(contracts), { engineerId: current?.id || '' }), ...reminderPlan(jobsFromHq)];
    const ln = LN();
    if (ln) {
      let perm = await ln.checkPermissions();
      if (perm.display !== 'granted' && askPermission && !locked) perm = await ln.requestPermissions();
      if (perm.display !== 'granted') return { scheduled: 0, blocked: true };
      const pending = (await ln.getPending()).notifications || [];
      const ours = pending.filter((n) => n.extra?.gjVisit);
      if (ours.length) await ln.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
      const future = plan.filter((p) => p.at);
      if (future.length) {
        await ln.schedule({ notifications: future.map((p) => ({ id: p.id, title: p.title, body: p.body, schedule: { at: p.at, allowWhileIdle: true }, extra: { gjVisit: true, contractId: p.contractId } })) });
      }
      return { scheduled: future.length };
    }
    // Windows and browsers: one reminder a day when something is due.
    const due = plan.filter((p) => !p.at || p.at <= new Date());
    const today = todayIso();
    if (due.length && prefs?.shownOn !== today && typeof Notification !== 'undefined') {
      if (Notification.permission === 'default' && askPermission) await Notification.requestPermission();
      if (Notification.permission === 'granted') {
        const n = new Notification(due.length === 1 ? due[0].title : `${due.length} ${jobsFromHq.length ? 'visits and jobs' : 'repeat visits'} due`, { body: due.length === 1 ? due[0].body : due.map((p) => p.body).slice(0, 3).join(' · ') });
        n.onclick = () => { window.focus(); go(due.length === 1 ? `/contract/${due[0].contractId}` : jobsFromHq.length ? '/' : '/visits'); };
        await db.set('visitReminders', { ...prefs, shownOn: today });
      }
    }
    return { scheduled: 0, due: due.length };
  } catch { return { scheduled: 0 }; }
}

export function listenForReminderTaps() {
  const ln = LN();
  ln?.addListener?.('localNotificationActionPerformed', (e) => {
    const id = e?.notification?.extra?.contractId;
    go(id ? `/contract/${id}` : '/visits');
  });
}

export { reminderId };
