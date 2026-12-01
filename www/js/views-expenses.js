// Engineer expenses: receipts with reference numbers, and expense reports
// emailed to management.
import { helpButton } from './views-help.js';
import { db } from './db.js';
import { settings, formatMoney, fillTemplate } from './settings.js';
import { processPhoto } from './images.js';
import { CATEGORIES, PAID_BY, paidByLabel, expenseRef, reportRef, expenseTotals, period } from './expenses.js';
import { buildExpenseReport, expenseReportFileName } from './expense-report.js';
import { formatDateTime } from './report.js';
import { sendPdfEmail, isEmail } from './services.js';
import { canSendSmtp, isDesktop, hasNativeCamera, takeNativePhoto } from './native.js';
import { h, $, $$, render, go, bar, toast, ask, sheet, uuid, friendlyError, onLeave, captureFromCamera } from './ui.js';

const today = () => new Date().toISOString().slice(0, 10);
const shortDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const splitEmails = (s) => String(s || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

export const DEFAULT_EXPENSE_EMAIL = {
  subject: 'Expense report {ref} – {engineer}',
  body: `Hello,

Please find attached my expense report {ref} with {count} receipts, totalling {total}.
Amount to reimburse to me: {reimburse}.

Each receipt has its own reference number (EXP-…) on the report and on the receipt photo.

{engineer}`,
};

async function expenseSettings() {
  return { to: '', cc: '', ...DEFAULT_EXPENSE_EMAIL, ...(await db.get('expenseSettings')) };
}

async function currentEngineer() {
  const [list, cur, chosen] = await Promise.all([settings.engineers(), settings.currentEngineer(), db.get('expenseEngineerId')]);
  return list.find((e) => e.id === chosen) || cur || list[0];
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

export async function viewExpenses({ selected = '' } = {}) {
  const [engineers, engineer, company, es] = await Promise.all([settings.engineers(), currentEngineer(), settings.company(), expenseSettings()]);
  if (!engineer) { go('/', { replace: true }); return; }
  const money = (n) => formatMoney(n, company.currency);
  const all = await db.expensesFor(engineer.id);
  const toSend = all.filter((e) => e.status !== 'sent');
  const t = expenseTotals(toSend);
  const tab = sessionStorage.getItem('gj.xtab') || 'todo';
  const reports = ((await db.get('expenseReports')) || []).filter((r) => r.engineerId === engineer.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const thumbs = {};
  for (const e of all) {
    const rec = e.photos?.[0] && (await db.getBlob(e.photos[0].id));
    if (rec) thumbs[e.id] = URL.createObjectURL(rec.blob);
  }
  onLeave(() => Object.values(thumbs).forEach((u) => URL.revokeObjectURL(u)));

  const item = (e) => `<button class="xrow${e.id === selected ? ' sel' : ''}" data-id="${h(e.id)}">
      ${thumbs[e.id] ? `<img src="${thumbs[e.id]}" alt="">` : '<span class="xnoimg">No photo</span>'}
      <span class="line-main"><span class="line-name">${h(e.supplier || e.category)}</span>
        <span class="line-sub"><strong>${h(e.ref)}</strong> · ${h(shortDate(e.date))} · ${h(e.category)}</span>
        <span class="line-sub">${h(paidByLabel(e.paidBy))}${e.jobRef ? ` · job ${h(e.jobRef)}` : ''}</span></span>
      <span class="line-right">${h(money(e.total))}</span></button>`;

  render(`${bar({ title: 'Expenses', back: '/', right: helpButton('expenses') })}
    <main>
      ${engineers.length > 1 ? `<label class="field"><span>Engineer</span><select class="input" id="eng">
        ${engineers.map((x) => `<option value="${h(x.id)}" ${x.id === engineer.id ? 'selected' : ''}>${h(x.name)}</option>`).join('')}</select></label>` : ''}
      <div class="card xsum">
        <div><span class="xbig">${h(money(t.total))}</span><span class="hint">${t.count} receipt${t.count === 1 ? '' : 's'} to send</span></div>
        <div><span class="xbig">${h(money(t.reimburse))}</span><span class="hint">to reimburse to you</span></div>
      </div>
      <button class="row card" id="mgmt" style="margin-bottom:14px"><span class="row-main"><span class="row-title">Management emails</span>
        <span class="row-sub">${es.to ? h(es.to) : 'Not set yet: tap to add who receives expense reports'}</span></span></button>
      <div class="tabs" role="tablist">
        <button role="tab" data-tab="todo" aria-selected="${tab === 'todo'}">To send (${toSend.length})</button>
        <button role="tab" data-tab="sent" aria-selected="${tab === 'sent'}">Sent reports (${reports.length})</button>
      </div>
      <div id="list">${tab === 'todo'
        ? (toSend.length ? `<div class="card xlist">${toSend.map(item).join('')}</div>` : '<div class="empty"><strong>No receipts waiting</strong>Add a receipt each time you pay for something for work.</div>')
        : (reports.length ? reports.map((r) => `<div class="card xrep">
            <div class="xrep-head"><strong>${h(r.ref)}</strong><span>${h(money(r.total))}</span></div>
            <p class="hint" style="margin:4px 0 10px">${h(formatDateTime(r.createdAt))} · ${r.expenseIds.length} receipt${r.expenseIds.length === 1 ? '' : 's'} · to ${h(r.to.join(', '))}${r.method === 'smtp' ? '' : ' (email app)'}</p>
            <div class="photo-add"><button class="btn small" data-again="${h(r.ref)}">Send again</button><button class="btn small" data-view="${h(r.ref)}">Show receipts</button></div>
            <div class="xlist" id="rv-${h(r.ref)}" hidden>${all.filter((e) => r.expenseIds.includes(e.id)).map(item).join('')}</div>
          </div>`).join('') : '<div class="empty"><strong>No reports sent yet</strong>Sent expense reports appear here.</div>')}
      </div>
    </main>
    <div class="actions"><div class="fab-row">
      <button class="btn go" data-go="/expense/new">Add receipt</button>
      ${toSend.length ? '<button class="btn primary" id="send">Send report</button>' : ''}
    </div></div>`);

  $('#eng')?.addEventListener('change', async (e) => { await db.set('expenseEngineerId', e.target.value); go('/expenses'); });
  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => { sessionStorage.setItem('gj.xtab', b.dataset.tab); go('/expenses'); }));
  $$('.xrow').forEach((b) => b.addEventListener('click', () => go(`/expense/${b.dataset.id}`)));
  $$('[data-view]').forEach((b) => b.addEventListener('click', () => { const el = $(`#rv-${CSS.escape(b.dataset.view)}`); el.hidden = !el.hidden; }));
  $('#mgmt').onclick = () => editManagementEmails();
  $('#send')?.addEventListener('click', () => sendReportFlow(engineer, toSend, null));
  $$('[data-again]').forEach((b) => b.addEventListener('click', () => {
    const r = reports.find((x) => x.ref === b.dataset.again);
    sendReportFlow(engineer, all.filter((e) => r.expenseIds.includes(e.id)), r);
  }));
}

async function editManagementEmails() {
  const es = await expenseSettings();
  const r = await sheet(`<h3>Management emails</h3>
    <p>Expense reports are sent to these addresses.</p>
    <form id="mf">
      <label class="field"><span>Send to <em>(separate several with commas)</em></span><textarea class="input" name="to" rows="2" style="min-height:60px" inputmode="email">${h(es.to)}</textarea></label>
      <label class="field"><span>CC <em>(optional, e.g. accounts)</em></span><input class="input" name="cc" value="${h(es.cc)}" inputmode="email"></label>
      <p class="error-text" id="err" hidden></p>
      <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn primary">Save</button></div>
    </form>`, (s, close) => {
    const f = s.querySelector('#mf');
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    f.onsubmit = (e) => {
      e.preventDefault();
      const to = splitEmails(f.to.value);
      const cc = splitEmails(f.cc.value);
      const bad = [...to, ...cc].filter((x) => !isEmail(x));
      if (bad.length) { s.querySelector('#err').textContent = `Check ${bad.join(', ')}`; s.querySelector('#err').hidden = false; return; }
      close({ to: to.join(', '), cc: cc.join(', ') });
    };
  });
  if (!r) return;
  await db.set('expenseSettings', { ...es, ...r });
  toast('Management emails saved');
  go('/expenses');
}

// ---------------------------------------------------------------------------
// Add / edit a receipt
// ---------------------------------------------------------------------------

export async function viewExpense(id) {
  const [engineer, company] = await Promise.all([currentEngineer(), settings.company()]);
  const isNew = id === 'new';
  const e = isNew
    ? { id: uuid(), engineerId: engineer.id, engineerName: engineer.name, date: today(), supplier: '', category: '', paidBy: 'personal', total: '', vat: '', jobRef: '', note: '', photos: [], status: 'open' }
    : await db.getRec('expenses', id);
  if (!e) { go('/expenses', { replace: true }); return; }
  const sent = e.status === 'sent';
  let saved = !isNew;
  const recentJobs = (await db.allJobs()).slice(0, 30);

  const urls = {};
  for (const p of e.photos) {
    const rec = await db.getBlob(p.id);
    if (rec) urls[p.id] = URL.createObjectURL(rec.blob);
  }
  onLeave(async () => {
    Object.values(urls).forEach((u) => URL.revokeObjectURL(u));
    if (!saved) await db.deleteExpense(e.id); // unsaved new receipt: drop its photos
  });

  render(`${bar({ title: isNew ? 'New receipt' : e.ref, back: '/expenses' })}
    <main>
      ${sent ? `<div class="sync"><span>Sent in expense report ${h(e.reportRef)} on ${h(formatDateTime(e.sentAt))}. It can’t be changed.</span></div>` : ''}
      <div class="cols"><div class="col"><div class="card" id="photos"></div></div><div class="col">
      <form class="card" id="f">
        ${isNew ? '<p class="hint">A reference number (EXP-…) is given when you save. It’s printed on the receipt photo and the report.</p>' : `<p class="xref">${h(e.ref)}</p>`}
        <div class="row2">
          <label class="field"><span>Date</span><input class="input" name="date" type="date" value="${h(e.date)}" max="${today()}"></label>
          <label class="field"><span>Total paid (${h(company.currency)})</span><input class="input" name="total" type="number" inputmode="decimal" step="0.01" min="0" value="${h(e.total)}" placeholder="0.00"></label>
        </div>
        <label class="field"><span>Supplier / shop</span><input class="input" name="supplier" value="${h(e.supplier)}" placeholder="e.g. Circle K, Chadwicks" autocapitalize="words"></label>
        <label class="field"><span>Category</span><select class="input" name="category"><option value="">Choose…</option>
          ${CATEGORIES.map((c) => `<option ${c === e.category ? 'selected' : ''}>${h(c)}</option>`).join('')}</select></label>
        <label class="field"><span>Paid with</span><select class="input" name="paidBy">
          ${PAID_BY.map((p) => `<option value="${p.id}" ${p.id === e.paidBy ? 'selected' : ''}>${h(p.label)}${p.reimburse ? ' (reimburse me)' : ''}</option>`).join('')}</select></label>
        <label class="field"><span>VAT on the receipt <em>(optional)</em></span><input class="input" name="vat" type="number" inputmode="decimal" step="0.01" min="0" value="${h(e.vat)}" placeholder="0.00"></label>
        <label class="field"><span>For job <em>(optional)</em></span><select class="input" name="jobRef"><option value="">Not for a specific job</option>
          ${recentJobs.map((j) => `<option value="${h(j.ref)}" ${j.ref === e.jobRef ? 'selected' : ''}>${h(j.ref)} · ${h(j.customerName || j.jobTitle || '')}</option>`).join('')}
          ${e.jobRef && !recentJobs.some((j) => j.ref === e.jobRef) ? `<option selected>${h(e.jobRef)}</option>` : ''}</select></label>
        <label class="field"><span>Note <em>(optional)</em></span><textarea class="input" name="note" rows="2" style="min-height:70px">${h(e.note)}</textarea></label>
      </form></div></div>
      ${!isNew && !sent ? '<p style="text-align:center"><button class="link" id="del" style="color:var(--red)">Delete this receipt</button></p>' : ''}
    </main>
    <input type="file" id="cam" accept="image/*" capture="environment" hidden>
    <input type="file" id="gal" accept="image/*" multiple hidden>
    ${sent ? '' : `<div class="actions"><div class="fab-row"><button class="btn go" id="save">${isNew ? 'Save receipt' : 'Save'}</button></div></div>`}`);

  if (sent) $$('#f input, #f select, #f textarea').forEach((el) => { el.disabled = true; });

  const drawPhotos = () => {
    $('#photos').innerHTML = `<h2>Receipt photo${e.photos.length === 1 ? '' : 's'} <span class="count">${e.photos.length ? `(${e.photos.length})` : ''}</span></h2>
      ${e.photos.length ? `<div class="photos">${e.photos.map((p) => `<div class="photo"><img src="${urls[p.id] || ''}" alt="Receipt">
        ${sent ? '' : `<button class="remove" data-remove="${h(p.id)}" aria-label="Remove photo">×</button>`}</div>`).join('')}</div>`
        : '<p class="hint">Photograph the whole receipt, flat and in good light. Long receipts can have more than one photo.</p>'}
      ${sent ? '' : '<div class="photo-add"><button class="btn primary" id="tp">Take photo</button><button class="btn" id="gp">From gallery</button></div>'}`;
    $('#tp')?.addEventListener('click', async () => {
      if (hasNativeCamera()) {
        try { const shot = await takeNativePhoto(); if (shot) addFiles([shot]); } catch (err) { toast(friendlyError(err)); }
        return;
      }
      if (!isDesktop()) { $('#cam').click(); return; }
      const shot = await captureFromCamera();
      if (shot) addFiles([shot]);
    });
    $('#gp')?.addEventListener('click', () => $('#gal').click());
    $$('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await ask({ title: 'Remove this photo?', ok: 'Remove', danger: true }))) return;
      e.photos = e.photos.filter((p) => p.id !== b.dataset.remove);
      await db.deleteBlob(b.dataset.remove);
      if (saved) await db.putExpense(e);
      drawPhotos();
    }));
  };
  const addFiles = async (files) => {
    for (const file of files) {
      try {
        const { blob } = await processPhoto(file, e.ref || null);
        const pid = uuid();
        await db.putBlob({ id: pid, jobId: e.id, kind: 'receipt', blob });
        e.photos.push({ id: pid, stamped: !!e.ref });
        urls[pid] = URL.createObjectURL(blob);
      } catch (err) { toast(friendlyError(err)); }
    }
    if (saved) await db.putExpense(e);
    drawPhotos();
  };
  $('#cam').addEventListener('change', (ev) => { addFiles([...ev.target.files]); ev.target.value = ''; });
  $('#gal').addEventListener('change', (ev) => { addFiles([...ev.target.files]); ev.target.value = ''; });
  drawPhotos();

  $('#del')?.addEventListener('click', async () => {
    if (!(await ask({ title: `Delete ${e.ref}?`, text: 'The receipt and its photos are removed. Its reference number won’t be used again.', ok: 'Delete', danger: true }))) return;
    await db.deleteExpense(e.id);
    saved = true; // nothing left to clean up
    go('/expenses', { replace: true });
  });

  $('#save')?.addEventListener('click', async () => {
    const f = $('#f');
    const d = Object.fromEntries(new FormData(f));
    const total = Number(d.total);
    if (!d.date) { toast('Enter the receipt date.'); return; }
    if (!(total > 0)) { toast('Enter the total paid.'); f.total.focus(); return; }
    if (!d.category) { toast('Choose a category.'); f.category.focus(); return; }
    if (Number(d.vat) > total) { toast('VAT can’t be more than the total.'); f.vat.focus(); return; }
    if (!e.photos.length && !(await ask({ title: 'No receipt photo', text: 'Accounts usually need a photo of the receipt. Save without one?', ok: 'Save anyway', cancel: 'Add photo' }))) return;
    const btn = $('#save');
    btn.disabled = true;
    try {
      Object.assign(e, {
        date: d.date, total: Math.round(total * 100) / 100, vat: d.vat === '' ? '' : Math.round(Number(d.vat) * 100) / 100,
        supplier: d.supplier.trim(), category: d.category, paidBy: d.paidBy, jobRef: d.jobRef, note: d.note.trim(),
      });
      if (!e.ref) {
        e.ref = expenseRef(engineer.name, await db.nextSeq(`exp:${engineer.id}`));
        e.createdAt = new Date().toISOString();
      }
      // Print the reference number on every receipt photo.
      for (const p of e.photos.filter((x) => !x.stamped)) {
        const rec = await db.getBlob(p.id);
        if (!rec) continue;
        const { blob } = await processPhoto(rec.blob, `${e.ref}  ${shortDate(e.date)}`);
        await db.putBlob({ ...rec, blob });
        p.stamped = true;
      }
      await db.putExpense(e);
      saved = true;
      toast(`Saved as ${e.ref}`);
      go('/expenses', { replace: true });
    } catch (err) {
      toast(friendlyError(err));
      btn.disabled = false;
    }
  });
}

// ---------------------------------------------------------------------------
// Send an expense report
// ---------------------------------------------------------------------------

async function sendReportFlow(engineer, candidates, existing) {
  const [es, company, smtp] = await Promise.all([expenseSettings(), settings.company(), settings.smtp()]);
  const money = (n) => formatMoney(n, company.currency);
  const smtpOk = settings.smtpReady(smtp) && canSendSmtp();
  const list = candidates.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.ref.localeCompare(b.ref));
  const result = await sheet(`<h3>${existing ? `Send ${h(existing.ref)} again` : 'Send expense report'}</h3>
    <form id="sf">
      ${existing ? '' : `<div class="bulk-list" style="max-height:30vh">${list.map((e) => `<label><input type="checkbox" name="x" value="${h(e.id)}" checked>
        <span class="bl-name"><strong>${h(e.ref)}</strong> · ${h(e.supplier || e.category)}<br><small>${h(shortDate(e.date))} · ${h(paidByLabel(e.paidBy))}</small></span><span>${h(money(e.total))}</span></label>`).join('')}</div>`}
      <p class="totals" id="tot"></p>
      <label class="field"><span>To (management) <em>(separate several with commas)</em></span><textarea class="input" name="to" rows="2" style="min-height:60px" inputmode="email">${h(existing ? existing.to.join(', ') : es.to)}</textarea></label>
      <label class="field"><span>CC <em>(optional)</em></span><input class="input" name="cc" value="${h(existing ? (existing.cc || []).join(', ') : es.cc)}" inputmode="email"></label>
      ${existing ? '' : '<label class="field"><span>Note for accounts <em>(optional, printed on the report)</em></span><input class="input" name="note"></label>'}
      ${existing ? '' : `<label class="agree"><input type="checkbox" name="remember" checked><span>Remember these addresses</span></label>`}
      <p class="error-text" id="err" hidden></p>
      <p class="hint">${smtpOk ? `Sends from ${h(smtp.fromEmail)}.` : 'Opens your email app with the report attached.'} The PDF lists every receipt by its reference number, followed by the receipt photos.</p>
      <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn go" id="sendBtn">${smtpOk ? 'Send' : 'Open email app'}</button></div>
    </form>`, (s, close) => {
    const f = s.querySelector('#sf');
    const err = s.querySelector('#err');
    const picked = () => (existing ? list : list.filter((e) => [...f.querySelectorAll('input[name=x]:checked')].some((c) => c.value === e.id)));
    const showTotal = () => {
      const t = expenseTotals(picked());
      s.querySelector('#tot').innerHTML = `${t.count} receipt${t.count === 1 ? '' : 's'} · total <strong>${h(money(t.total))}</strong> · to reimburse <strong>${h(money(t.reimburse))}</strong>`;
    };
    f.querySelectorAll('input[name=x]').forEach((c) => c.addEventListener('change', showTotal));
    showTotal();
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const chosen = picked();
      const to = splitEmails(f.to.value);
      const cc = splitEmails(f.cc.value);
      const bad = [...to, ...cc].filter((x) => !isEmail(x));
      const fail = (m) => { err.textContent = m; err.hidden = false; };
      if (!chosen.length) return fail('Tick at least one receipt.');
      if (!to.length) return fail('Add the management email address.');
      if (bad.length) return fail(`Check ${bad.join(', ')}`);
      const btn = s.querySelector('#sendBtn');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Preparing…';
      err.hidden = true;
      try {
        if (!existing && f.remember.checked) await db.set('expenseSettings', { ...es, to: to.join(', '), cc: cc.join(', ') });
        const seqKey = `seq:exr:${engineer.id}`;
        const n = existing ? null : ((await db.get(seqKey)) || 0) + 1;
        const report = existing || {
          ref: reportRef(engineer.name, n), engineerId: engineer.id, engineerName: engineer.name,
          createdAt: new Date().toISOString(), note: f.note.value.trim(),
        };
        const receipts = {};
        for (const e of chosen) {
          receipts[e.id] = [];
          for (const p of e.photos || []) {
            const rec = await db.getBlob(p.id);
            if (rec) receipts[e.id].push(new Uint8Array(await rec.blob.arrayBuffer()));
          }
        }
        const logoRec = await db.getBlob(company.logoId);
        const bytes = buildExpenseReport(report, chosen, {
          company, receipts, logo: logoRec ? new Uint8Array(await logoRec.blob.arrayBuffer()) : undefined,
        });
        const t = expenseTotals(chosen);
        const p = period(chosen);
        const vars = {
          ref: report.ref, engineer: engineer.name, count: t.count, total: money(t.total), reimburse: money(t.reimburse),
          company: company.name, from: shortDate(p.from), to: shortDate(p.to),
        };
        const method = await sendPdfEmail(bytes, expenseReportFileName(report), {
          to, cc, subject: fillTemplate(es.subject, vars), text: fillTemplate(es.body, vars), useApp: !smtpOk,
        });
        // Record it only once it has gone (or been handed to the email app).
        const reports = (await db.get('expenseReports')) || [];
        if (existing) {
          const r = reports.find((x) => x.ref === existing.ref);
          if (r) Object.assign(r, { to, cc, method, resentAt: new Date().toISOString() });
        } else {
          await db.set(seqKey, n);
          reports.push({ ...report, expenseIds: chosen.map((e) => e.id), total: t.total, reimburse: t.reimburse, to, cc, method });
          for (const e of chosen) {
            Object.assign(e, { status: 'sent', reportRef: report.ref, sentAt: report.createdAt });
            await db.putExpense(e);
          }
        }
        await db.set('expenseReports', reports);
        close({ method, ref: report.ref });
      } catch (e2) {
        btn.disabled = false;
        btn.textContent = 'Try again';
        fail(`${friendlyError(e2)}`);
      }
    };
  });
  if (!result) return;
  toast(result.method === 'smtp' ? `Expense report ${result.ref} sent` : `Expense report ${result.ref} ready in your email app`, 4000);
  sessionStorage.setItem('gj.xtab', 'sent');
  go('/expenses');
}
