// Invoices and quotes screens.
//   /admin/invoices      every invoice and quote on this device (admin)
//   /admin/invoice/<id>  edit one, share, email, save to the cloud
//   /admin/invoicing   numbering, payment terms and bank details (admin)
import { db } from './db.js';
import { settings, formatMoney } from './settings.js';
import { helpButton } from './views-help.js';
import { STATUS, invoiceTotals, docTitle, uid } from './invoices.js';
import {
  createInvoice, makeInvoicePdf, sendInvoiceEmail, invoicingSettings, uploadPdfToCloud, isEmail,
} from './services.js';
import { shareFile, saveCopyAs, canSendSmtp } from './native.js';
import { formatDate } from './report-kit.js';
import { requireAdmin } from './admin-lock.js';
import { canDoHq } from './stock-service.js';
import { h, $, $$, render, go, bar, toast, ask, sheet, friendlyError } from './ui.js';

const saveBar = (label = 'Save') => `<div class="actions"><div class="fab-row"><button class="btn go" id="save">${h(label)}</button></div></div>`;
const splitEmails = (s) => String(s || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

/** Buttons for a job's invoices and quotes (on the signed job and the survey summary). */
export async function invoiceButtons(job, { quote = false } = {}) {
  if (!(await canDoHq())) return '';
  const docs = (await db.invoicesFor(job.id)).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  const cur = (await settings.company()).currency;
  return `<div class="card"><h2>Invoices and quotes</h2>
    ${docs.length ? `<div class="lines">${docs.map((d) => `<button class="line" data-go="/admin/invoice/${h(d.id)}"><span class="line-main"><span class="line-name">${h(docTitle(d))} ${h(d.number)}</span>
      <span class="line-sub">${h(formatDate(d.date))} · ${h(STATUS[d.kind][d.status] || d.status)}</span></span><span class="line-right">${h(formatMoney(invoiceTotals(d.lines).gross, d.currency || cur))}</span></button>`).join('')}</div>` : ''}
    <div class="photo-add" style="margin-top:8px">${quote ? '<button class="btn small" data-make="quote">Make a quote</button>' : '<button class="btn small" data-make="invoice">Make an invoice</button><button class="btn small" data-make="quote">Make a quote</button>'}</div></div>`;
}

export function wireInvoiceButtons(job) {
  $$('[data-make]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await requireAdmin('Enter the admin PIN to make an invoice or quote.'))) return;
    const d = await createInvoice(job, b.dataset.make);
    go(`/admin/invoice/${d.id}`);
  }));
}

// ---------------------------------------------------------------- list

export async function viewInvoices() {
  const [docs, company] = await Promise.all([db.all('invoices'), settings.company()]);
  const tab = sessionStorage.getItem('gj.invtab') || 'invoice';
  const list = docs.filter((d) => d.kind === tab).sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.number).localeCompare(String(a.number)));
  const money = (n) => formatMoney(n, company.currency);
  const open = docs.filter((d) => d.kind === 'invoice' && d.status === 'sent');
  const owed = open.reduce((a, d) => a + invoiceTotals(d.lines).gross, 0);
  const overdue = open.filter((d) => d.due && d.due < new Date().toISOString().slice(0, 10));
  render(`${bar({ title: 'Invoices and quotes', back: '/settings', right: `<button class="icon-btn labelled" data-go="/admin/invoicing" aria-label="Invoice settings"><span>Settings</span></button>${helpButton('invoices')}` })}
    <main>
      <div class="tabs" role="tablist">
        <button role="tab" data-tab="invoice" aria-selected="${tab === 'invoice'}">Invoices</button>
        <button role="tab" data-tab="quote" aria-selected="${tab === 'quote'}">Quotes</button>
      </div>
      ${tab === 'invoice' && open.length ? `<div class="sync ${overdue.length ? 'error' : ''}"><span>${h(money(owed))} unpaid on ${open.length} invoice${open.length === 1 ? '' : 's'}${overdue.length ? `, ${overdue.length} overdue` : ''}.</span></div>` : ''}
      <div class="card">${list.length ? `<div class="lines">${list.map((d) => `<button class="line" data-go="/admin/invoice/${h(d.id)}"><span class="line-main">
        <span class="line-name">${h(d.number)} · ${h(d.billTo?.name || '—')}</span>
        <span class="line-sub">${h(formatDate(d.date))} · ${h(STATUS[d.kind][d.status] || d.status)}${d.kind === 'invoice' && d.status === 'sent' && d.due < new Date().toISOString().slice(0, 10) ? ' · <b class="neg">overdue</b>' : ''}</span></span>
        <span class="line-right">${h(money(invoiceTotals(d.lines).gross))}</span></button>`).join('')}</div>`
        : `<p class="hint">No ${tab === 'quote' ? 'quotes' : 'invoices'} yet. Make one from a signed job${tab === 'quote' ? ' or a finished survey' : ''}.</p>`}</div>
    </main>`);
  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => { sessionStorage.setItem('gj.invtab', b.dataset.tab); viewInvoices(); }));
}

// ---------------------------------------------------------------- one invoice / quote

export async function viewInvoice(id) {
  const d0 = await db.getRec('invoices', id);
  if (!d0) { go('/admin/invoices', { replace: true }); return; }
  const d = structuredClone(d0);
  const [company, job, rc] = await Promise.all([settings.company(), db.getJob(d.jobId), settings.reportCloud()]);
  const money = (n) => formatMoney(n, d.currency || company.currency);
  const quote = d.kind === 'quote';
  const opt = (list, value) => list.map(([v, l]) => `<option value="${h(v)}" ${v === value ? 'selected' : ''}>${h(l)}</option>`).join('');
  const lineRow = (l, i) => `<div class="inv-line" data-i="${i}">
    <input class="input" data-f="description" value="${h(l.description)}" placeholder="Description" aria-label="Description">
    <div class="inv-nums">
      <label><span>Qty</span><input class="input" data-f="qty" type="number" inputmode="decimal" step="any" value="${h(l.qty)}"></label>
      <label><span>Price</span><input class="input" data-f="rate" type="number" inputmode="decimal" step="0.01" value="${h(l.rate)}"></label>
      <label><span>VAT %</span><input class="input" data-f="vat" type="number" inputmode="decimal" step="any" value="${h(l.vat)}"></label>
      <button type="button" class="icon-btn" data-del="${i}" aria-label="Remove line">✕</button>
    </div></div>`;
  render(`${bar({ title: `${docTitle(d)} ${d.number}`, back: job ? (job.status === 'signed' ? `/job/${job.id}` : `/survey/${job.id}`) : '/admin/invoices', right: helpButton('invoices') })}
    <main class="cols"><div class="col">
      <form class="card" id="f">
        <div class="row2">
          <label class="field"><span>Status</span><select class="input" name="status">${opt(Object.entries(STATUS[d.kind]), d.status)}</select></label>
          <label class="field"><span>Date</span><input class="input" name="date" type="date" value="${h(d.date)}"></label>
        </div>
        <label class="field"><span>${quote ? 'Valid until' : 'Payment due'}</span><input class="input" name="due" type="date" value="${h(d.due)}"></label>
        <h2 style="margin-top:6px">${quote ? 'Quote for' : 'Bill to'}</h2>
        <label class="field"><span>Name</span><input class="input" name="b.name" value="${h(d.billTo.name)}"></label>
        <label class="field"><span>Address</span><textarea class="input" name="b.address" rows="3">${h(d.billTo.address)}</textarea></label>
        <div class="row2"><label class="field"><span>Email</span><input class="input" name="b.email" type="email" value="${h(d.billTo.email)}"></label>
          <label class="field"><span>Phone</span><input class="input" name="b.phone" type="tel" value="${h(d.billTo.phone)}"></label></div>
        <label class="field"><span>For <em>(shown on the ${quote ? 'quote' : 'invoice'})</em></span><textarea class="input" name="reference" rows="3">${h(d.reference)}</textarea></label>
        <label class="field"><span>Notes <em>(optional)</em></span><textarea class="input" name="notes" rows="2">${h(d.notes)}</textarea></label>
      </form>
    </div><div class="col">
      <div class="card"><h2>${quote ? 'Quoted works' : 'Charges'}</h2><div id="lines"></div>
        <button type="button" class="btn small" id="addLine">Add a line</button>
        <dl class="kv" id="totals" style="margin-top:12px"></dl></div>
      <div class="stack">
        <button class="btn block" id="share">Share PDF</button>
        <button class="btn block" id="saveAs">Save PDF to…</button>
        ${rc.mode !== 'off' ? `<button class="btn block" id="cloud">Save to ${h(rc.provider || 'cloud folder')}</button>` : ''}
        ${!quote && d.status !== 'paid' ? '<button class="btn block" id="paid">Mark as paid</button>' : ''}
        ${quote && job?.status === 'signed' ? '' : quote ? '' : ''}
      </div>
      <p style="text-align:center;margin-top:14px"><button class="link" id="del" style="color:var(--red)">Delete this ${quote ? 'quote' : 'invoice'}</button></p>
      ${d.emails?.length ? `<p class="hint">Emailed ${d.emails.map((e) => `${h(new Date(e.at).toLocaleString('en-IE'))} to ${h(e.to.join(', '))}`).join('; ')}.</p>` : ''}
    </div></main>${saveBar(`Email the ${quote ? 'quote' : 'invoice'}`)}`);

  const drawLines = () => {
    $('#lines').innerHTML = d.lines.map(lineRow).join('');
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => { read(); d.lines.splice(Number(b.dataset.del), 1); drawLines(); persist(); }));
    drawTotals();
  };
  const drawTotals = () => {
    const t = invoiceTotals(d.lines);
    $('#totals').innerHTML = `<dt>Subtotal</dt><dd>${h(money(t.net))}</dd>${t.summary.filter((v) => v.net).map((v) => `<dt>VAT ${h(v.rate)}%</dt><dd>${h(money(v.vat))}</dd>`).join('')}<dt><strong>Total</strong></dt><dd><strong>${h(money(t.gross))}</strong></dd>`;
  };
  const read = () => {
    const f = new FormData($('#f'));
    for (const [k, v] of f.entries()) {
      if (k.startsWith('b.')) d.billTo[k.slice(2)] = v; else d[k] = v;
    }
    $$('#lines .inv-line').forEach((el) => {
      const l = d.lines[Number(el.dataset.i)];
      el.querySelectorAll('[data-f]').forEach((i) => { l[i.dataset.f] = i.type === 'number' ? Number(i.value) || 0 : i.value; });
    });
    return d;
  };
  let timer;
  const persist = () => { clearTimeout(timer); timer = setTimeout(() => db.putRec('invoices', read()), 300); };
  $('main').addEventListener('input', () => { read(); drawTotals(); persist(); });
  $('main').addEventListener('change', () => { read(); persist(); });
  $('#addLine').onclick = () => { read(); d.lines.push({ id: uid(), description: '', qty: 1, unit: 'each', rate: 0, vat: Number(company.vatRate) || 0 }); drawLines(); $$('#lines [data-f=description]').at(-1).focus(); };
  drawLines();

  const pdf = async () => { await db.putRec('invoices', read()); return makeInvoicePdf(d); };
  $('#share').onclick = async () => { try { const p = await pdf(); await shareFile(p.bytes, p.fileName, 'application/pdf', `${docTitle(d)} ${d.number}`); } catch (e) { if (!/cancel/i.test(e?.message || '')) toast(friendlyError(e)); } };
  $('#saveAs').onclick = async () => { try { const p = await pdf(); const r = await saveCopyAs(p.bytes, p.fileName, 'application/pdf'); toast(`Saved ${r.name || p.fileName}`); } catch (e) { if (!/cancel|no location/i.test(e?.message || '')) toast(friendlyError(e)); } };
  $('#cloud')?.addEventListener('click', async () => { try { const p = await pdf(); toast(`Saved ${p.fileName} to ${await uploadPdfToCloud(p.bytes, p.fileName)}`); } catch (e) { toast(friendlyError(e), 6000); } });
  $('#paid')?.addEventListener('click', async () => { read(); d.status = 'paid'; d.paidAt = new Date().toISOString(); await db.putRec('invoices', d); toast('Marked as paid'); viewInvoice(d.id); });
  $('#del').onclick = async () => {
    if (!(await ask({ title: `Delete ${docTitle(d).toLowerCase()} ${d.number}?`, text: d.status === 'draft' ? '' : 'It has been sent. Consider marking it Cancelled instead, so the numbering has no gaps.', ok: 'Delete', danger: true }))) return;
    await db.delRec('invoices', d.id);
    go(job ? `/job/${job.id}` : '/admin/invoices', { replace: true });
  };
  $('#save').onclick = () => emailInvoice(read());
}

async function emailInvoice(d) {
  const company = await settings.company();
  const smtp = await settings.smtp();
  const smtpOk = settings.smtpReady(smtp) && canSendSmtp();
  const title = docTitle(d);
  const t = invoiceTotals(d.lines);
  const text = d.kind === 'quote'
    ? `Hello${d.billTo.name ? ` ${d.billTo.name.split(' ')[0]}` : ''},\n\nPlease find attached our quote ${d.number} for ${formatMoney(t.gross, d.currency || company.currency)}, valid until ${formatDate(d.due)}.\n\nTo go ahead, just reply to this email.\n\nKind regards,\n${company.name}\n${company.phone || ''}`
    : `Hello${d.billTo.name ? ` ${d.billTo.name.split(' ')[0]}` : ''},\n\nPlease find attached invoice ${d.number} for ${formatMoney(t.gross, d.currency || company.currency)}, due by ${formatDate(d.due)}.\n\nThank you,\n${company.name}\n${company.phone || ''}`;
  const result = await sheet(`<h3>Email the ${title.toLowerCase()}</h3>
    <form id="ef">
      <label class="field"><span>To</span><input class="input" name="to" value="${h(d.billTo.email || '')}" inputmode="email"></label>
      <label class="field"><span>CC <em>(optional)</em></span><input class="input" name="cc" value="" inputmode="email"></label>
      <label class="field"><span>Subject</span><input class="input" name="subject" value="${h(`${title} ${d.number} from ${company.name}`)}"></label>
      <label class="field"><span>Message</span><textarea class="input" name="text" rows="7">${h(text)}</textarea></label>
      <p class="error-text" id="err" hidden></p>
      <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn go" id="sendBtn">${smtpOk ? 'Send' : 'Open email app'}</button></div>
    </form>`, (s, close) => {
    const f = s.querySelector('#ef');
    const err = s.querySelector('#err');
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const to = splitEmails(f.to.value);
      const cc = splitEmails(f.cc.value);
      const bad = [...to, ...cc].filter((x) => !isEmail(x));
      if (!to.length || bad.length) { err.textContent = to.length ? `Check ${bad.join(', ')}` : 'Add an email address.'; err.hidden = false; return; }
      const btn = s.querySelector('#sendBtn');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Sending…';
      try { close(await sendInvoiceEmail(d, { to, cc, subject: f.subject.value, text: f.text.value, useApp: !smtpOk })); } catch (e2) {
        btn.disabled = false; btn.textContent = 'Try again'; err.textContent = friendlyError(e2); err.hidden = false;
      }
    };
  });
  if (result) { toast(`${title} sent`); viewInvoice(d.id); }
}

// ---------------------------------------------------------------- admin settings

export async function adminInvoicing() {
  const s = await invoicingSettings();
  render(`${bar({ title: 'Invoice settings', back: '/admin/invoices', right: helpButton('invoices') })}
    <main><form class="card" id="f">
      <div class="row2">
        <label class="field"><span>Invoice numbers start with</span><input class="input" name="invoicePrefix" value="${h(s.invoicePrefix)}" autocapitalize="characters"></label>
        <label class="field"><span>Quote numbers start with</span><input class="input" name="quotePrefix" value="${h(s.quotePrefix)}" autocapitalize="characters"></label>
      </div>
      <p class="hint">Numbers run on from there per device, with the year: e.g. ${h(s.invoicePrefix)}${new Date().getFullYear()}-0001. If more than one device makes invoices, give each its own start (e.g. SD-INV-A-, SD-INV-B-), so numbers never repeat.</p>
      <div class="row2">
        <label class="field"><span>Payment due after (days)</span><input class="input" name="paymentDays" type="number" min="0" value="${h(s.paymentDays)}"></label>
        <label class="field"><span>Quotes valid for (days)</span><input class="input" name="quoteDays" type="number" min="1" value="${h(s.quoteDays)}"></label>
      </div>
      <h2 style="margin-top:8px">Bank details <em class="hint">(printed on invoices)</em></h2>
      <label class="field"><span>Account name</span><input class="input" name="accountName" value="${h(s.accountName)}"></label>
      <label class="field"><span>Bank</span><input class="input" name="bank" value="${h(s.bank)}"></label>
      <div class="row2">
        <label class="field"><span>IBAN</span><input class="input" name="iban" value="${h(s.iban)}" autocapitalize="characters" spellcheck="false"></label>
        <label class="field"><span>BIC</span><input class="input" name="bic" value="${h(s.bic)}" autocapitalize="characters" spellcheck="false"></label>
      </div>
      <label class="field"><span>Line at the bottom</span><input class="input" name="footer" value="${h(s.footer)}"></label>
    </form></main>${saveBar()}`);
  $('#save').onclick = async () => {
    const d = Object.fromEntries(new FormData($('#f')));
    d.paymentDays = Math.max(0, Number(d.paymentDays) || 0);
    d.quoteDays = Math.max(1, Number(d.quoteDays) || 30);
    d.iban = d.iban.replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim();
    await db.set('invoicing', { ...s, ...d });
    toast('Saved');
    go('/admin/invoices');
  };
}
