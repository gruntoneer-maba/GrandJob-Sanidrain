// Customers and sites screens, and picking a saved customer on a survey or job.
import { db } from './db.js';
import { settings } from './settings.js';
import { formatDateTime } from './report.js';
import { canDoHq, syncSoon } from './stock-service.js';
import { isOneOff } from './assign.js';
import { helpButton } from './views-help.js';
import { allClients } from './clients.js';
import { newCustomer, newSite, customerFromJob, fillFromCustomer, searchCustomers } from './customers.js';
import { h, $, $$, render, go, bar, toast, ask, sheet } from './ui.js';

const saveBar = (label = 'Save') => `<div class="actions"><div class="fab-row"><button class="btn go" id="save">${h(label)}</button></div></div>`;
export const putCustomer = async (c) => { const r = await db.putShared('customer', c); syncSoon(); return r; };
const firstLine = (a) => String(a || '').split('\n')[0];

/** After a survey or job is signed: save or update the customer and its site. */
export async function saveCustomerFromJob(job) {
  const r = customerFromJob(await db.all('customers'), job);
  if (!r) return null;
  if (r.changed) await putCustomer(r.customer);
  if (job.customerId !== r.customer.id || job.siteId !== r.siteId) {
    const fresh = (await db.getJob(job.id)) || job;
    fresh.customerId = r.customer.id;
    fresh.siteId = r.siteId;
    await db.putRec('jobs', fresh);
  }
  return r.customer;
}

/** Sheet: search saved customers, then pick a site. Resolves the job fields to fill, or null. */
export async function pickCustomer() {
  const customers = await db.all('customers');
  if (!customers.length) { toast('No saved customers yet. They’re saved automatically when a survey or job is signed.', 5000); return null; }
  const c = await sheet(`<h3>Choose a customer</h3>
    <input class="search" id="cq" type="search" placeholder="Name, phone, email or address">
    <div class="lines" id="cl" style="max-height:52vh;overflow:auto"></div>
    <div class="btns"><button class="btn" data-a="0">Cancel</button></div>`, (s, close) => {
    const draw = () => {
      const list = searchCustomers(customers, s.querySelector('#cq').value).slice(0, 40);
      s.querySelector('#cl').innerHTML = list.map((x) => `<button class="line" data-c="${h(x.id)}"><span class="line-main"><span class="line-name">${h(x.name)}</span>
        <span class="line-sub">${h([x.phone, x.sites.length === 1 ? firstLine(x.sites[0].address) : `${x.sites.length} sites`].filter(Boolean).join(' · '))}</span></span></button>`).join('') || '<p class="hint">No matches.</p>';
      s.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => close(customers.find((x) => x.id === b.dataset.c))));
    };
    s.querySelector('#cq').addEventListener('input', draw);
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    draw();
    s.querySelector('#cq').focus();
  });
  if (!c) return null;
  let site = c.sites[0] || null;
  if (c.sites.length > 1) {
    site = await sheet(`<h3>Which site?</h3><div class="lines">${c.sites.map((x) => `<button class="line" data-s="${h(x.id)}"><span class="line-main"><span class="line-name">${h(firstLine(x.address))}</span>
      <span class="line-sub">${h([x.address.split('\n').slice(1).join(', '), x.contact].filter(Boolean).join(' · '))}</span></span></button>`).join('')}
      <button class="line" data-s="new"><span class="line-main"><span class="line-name">A new site</span></span></button></div>
      <div class="btns"><button class="btn" data-a="0">Cancel</button></div>`, (s, close) => {
      s.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => close(b.dataset.s === 'new' ? 'new' : c.sites.find((x) => x.id === b.dataset.s))));
      s.querySelector('[data-a="0"]').onclick = () => close(null);
    });
    if (!site) return null;
    if (site === 'new') site = null;
  }
  return fillFromCustomer(c, site);
}

// ---------------------------------------------------------------- list

export async function viewCustomers() {
  const customers = await db.all('customers');
  const q = sessionStorage.getItem('gj.custq') || '';
  render(`${bar({ title: 'Customers and sites', back: '/settings', right: helpButton('customers') })}
    <main>
      <input class="search" id="q" type="search" placeholder="Name, phone, email or address" value="${h(q)}">
      <div class="card"><div class="lines" id="list"></div></div>
      <p class="hint" style="text-align:center">Customers are saved automatically when a survey or job is signed.</p>
    </main>${saveBar('Add a customer')}`);
  const draw = () => {
    const list = searchCustomers(customers, $('#q').value);
    $('#list').innerHTML = list.map((c) => `<button class="line" data-go="/customer/${h(c.id)}"><span class="line-main"><span class="line-name">${h(c.name)}</span>
      <span class="line-sub">${h([c.phone, c.sites.length === 1 ? firstLine(c.sites[0].address) : c.sites.length ? `${c.sites.length} sites` : ''].filter(Boolean).join(' · '))}</span></span></button>`).join('')
      || `<p class="hint">${customers.length ? 'No matches.' : 'No customers yet.'}</p>`;
    $$('#list [data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  };
  $('#q').addEventListener('input', (e) => { sessionStorage.setItem('gj.custq', e.target.value); draw(); });
  $('#save').onclick = () => go('/customer/new');
  draw();
}

// ---------------------------------------------------------------- one customer

export async function viewCustomer(id) {
  const isNew = id === 'new';
  const c = isNew ? newCustomer() : structuredClone(await db.getRec('customers', id));
  if (!c) { go('/customers', { replace: true }); return; }
  const [clients, jobs, contracts] = await Promise.all([allClients(), db.allJobs(), db.all('contracts')]);
  const theirJobs = isNew ? [] : jobs.filter((j) => j.customerId === c.id).slice(0, 30);
  const open = isNew ? [] : contracts.filter((k) => k.customerId === c.id && k.status !== 'ended');
  const theirContracts = open.filter((k) => !isOneOff(k));
  const hq = await canDoHq();
  const opt = (list, value) => list.map(([v, l]) => `<option value="${h(v)}" ${v === value ? 'selected' : ''}>${h(l)}</option>`).join('');
  const siteCard = (s, i) => `<div class="site" data-i="${i}">
    <label class="field"><span>Site ${i + 1} address</span><textarea class="input" data-f="address" rows="2" style="min-height:70px">${h(s.address)}</textarea></label>
    <div class="row2"><label class="field"><span>Site contact <em>(optional)</em></span><input class="input" data-f="contact" value="${h(s.contact)}" autocapitalize="words"></label>
      <label class="field"><span>Contact phone <em>(optional)</em></span><input class="input" data-f="contactPhone" type="tel" value="${h(s.contactPhone)}"></label></div>
    <label class="field"><span>Notes for engineers <em>(optional)</em></span><input class="input" data-f="notes" value="${h(s.notes)}" placeholder="e.g. key with neighbour, dog on site"></label>
    <button type="button" class="link" data-del-site="${i}" style="color:var(--red)">Remove this site</button></div>`;
  render(`${bar({ title: isNew ? 'New customer' : c.name, back: '/customers' })}
    <main class="cols"><div class="col">
      <form class="card" id="f">
        <label class="field"><span>Customer name</span><input class="input" name="name" value="${h(c.name)}" autocapitalize="words"></label>
        <div class="row2">
          <label class="field"><span>Phone <em>(optional)</em></span><input class="input" name="phone" type="tel" value="${h(c.phone)}"></label>
          <label class="field"><span>Email <em>(optional)</em></span><input class="input" name="email" type="email" value="${h(c.email)}"></label>
        </div>
        <label class="field"><span>Usually through</span><select class="input" name="clientId"><option value="">Any client</option>${opt(clients.map((x) => [x.id, x.name]), c.clientId)}</select></label>
        <label class="field"><span>Notes <em>(optional)</em></span><input class="input" name="notes" value="${h(c.notes)}"></label>
      </form>
      <div class="card"><h2>Sites</h2><div id="sites">${c.sites.map(siteCard).join('')}</div>
        <button type="button" class="btn small" id="addSite">Add a site</button></div>
    </div><div class="col">
      ${isNew ? '' : `<div class="card"><h2>Repeat visits</h2>
        ${theirContracts.length ? `<div class="lines">${theirContracts.map((k) => `<button class="line" data-go="/contract/${h(k.id)}"><span class="line-main"><span class="line-name">${h(k.name)}</span><span class="line-sub">Next ${h(k.nextDue || '—')}</span></span></button>`).join('')}</div>` : '<p class="hint">None.</p>'}
        <button class="btn small" data-go="/contract/new/${h(c.id)}">Set up repeat visits</button></div>
      <div class="card"><h2>Jobs and surveys</h2>
        ${theirJobs.length ? `<div class="lines">${theirJobs.map((j) => `<button class="line" data-go="/${j.stage === 'survey' ? 'survey' : 'job'}/${h(j.id)}"><span class="line-main"><span class="line-name">${h(j.jobTitle || (j.stage === 'survey' ? 'Site survey' : 'Job'))}</span>
          <span class="line-sub">${h([firstLine(j.siteAddress), j.ref, formatDateTime(j.customerSignedAt || j.updatedAt)].filter(Boolean).join(' · '))}</span></span></button>`).join('')}</div>` : '<p class="hint">None yet.</p>'}
        <button class="btn small" id="newSurvey">Start a site survey for them</button>
        ${hq ? `<button class="btn small" data-go="/assign/new/${h(c.id)}">Assign a job to an engineer</button>` : ''}</div>
      <p style="text-align:center"><button class="link" id="del" style="color:var(--red)">Delete this customer</button></p>`}
    </div></main>${saveBar(isNew ? 'Add customer' : 'Save')}`);

  const readSites = () => {
    $$('#sites .site').forEach((el) => {
      const s = c.sites[Number(el.dataset.i)];
      el.querySelectorAll('[data-f]').forEach((i) => { s[i.dataset.f] = i.value.trim(); });
    });
  };
  const drawSites = () => {
    $('#sites').innerHTML = c.sites.map(siteCard).join('');
    $$('[data-del-site]').forEach((b) => b.addEventListener('click', () => { readSites(); c.sites.splice(Number(b.dataset.delSite), 1); drawSites(); }));
  };
  drawSites();
  $('#addSite').onclick = () => { readSites(); c.sites.push(newSite()); drawSites(); $$('#sites textarea').at(-1).focus(); };
  const collect = () => {
    readSites();
    Object.assign(c, Object.fromEntries(new FormData($('#f'))));
    c.name = c.name.trim();
    c.sites = c.sites.filter((s) => s.address);
    return c;
  };
  $('#save').onclick = async () => {
    collect();
    if (!c.name) { toast('Add the customer’s name.'); return; }
    const here = location.hash;
    await putCustomer(c);
    toast('Saved');
    if (location.hash === here) go(isNew ? `/customer/${c.id}` : '/customers', { replace: isNew });
  };
  $('#newSurvey')?.addEventListener('click', async () => {
    collect();
    await putCustomer(c);
    const { startNewSurvey } = await import('./views-survey.js');
    let site = c.sites[0] || null;
    if (c.sites.length > 1) {
      site = await sheet(`<h3>Which site?</h3><div class="lines">${c.sites.map((x) => `<button class="line" data-s="${h(x.id)}"><span class="line-main"><span class="line-name">${h(firstLine(x.address))}</span></span></button>`).join('')}</div>`,
        (s, close) => s.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => close(c.sites.find((x) => x.id === b.dataset.s)))));
      if (!site) return;
    }
    startNewSurvey({ fill: fillFromCustomer(c, site), clientId: c.clientId });
  });
  $('#del')?.addEventListener('click', async () => {
    if (!(await ask({ title: `Delete ${c.name}?`, text: `Their jobs and reports are kept. Repeat visits for them stop.${hq ? ' Jobs assigned for them are cancelled.' : ''}`, ok: 'Delete', danger: true }))) return;
    for (const k of theirContracts) await db.putShared('contract', { ...k, status: 'ended' });
    if (hq) for (const k of open.filter(isOneOff)) await db.putShared('contract', { ...k, status: 'ended', cancelledAt: new Date().toISOString() });
    // Leave only a "deleted" marker (no personal details) so other devices remove it too.
    await db.deleteShared('customer', c.id);
    syncSoon();
    toast('Deleted');
    go('/customers');
  });
}
