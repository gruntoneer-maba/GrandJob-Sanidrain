// Share, save and email a job report or a site survey (kind 'job' | 'survey').
import { settings } from './settings.js';
import { makePdf, emailDefaults, sendReport, isEmail, copyReportToCloud } from './services.js';
import { formatDateTime } from './report-kit.js';
import { shareFile, saveCopyAs, canSendSmtp } from './native.js';
import { h, go, toast, sheet, friendlyError } from './ui.js';

const label = (kind) => (kind === 'survey' ? 'survey' : 'report');

export async function shareReport(job, kind = 'job') {
  try {
    const { bytes, fileName } = await makePdf(job, kind);
    await shareFile(bytes, fileName, 'application/pdf', kind === 'survey' ? `Site survey ${job.survey.ref}` : `Job report ${job.ref}`);
  } catch (e) {
    if (!/cancel/i.test(e?.message || '')) toast(friendlyError(e));
  }
}

export async function savePdfAs(job, kind = 'job') {
  try {
    const { bytes, fileName } = await makePdf(job, kind);
    const r = await saveCopyAs(bytes, fileName, 'application/pdf');
    toast(`Saved ${r.name || fileName}`);
  } catch (e) { if (!/cancel|no location/i.test(e?.message || '')) toast(friendlyError(e)); }
}

/** "Save to Google Drive" button and status, when cloud copies are set up. */
export async function cloudButton(job, kind = 'job') {
  const cfg = await settings.reportCloud();
  if (cfg.mode === 'off') return '';
  const at = kind === 'survey' ? job.survey?.cloudCopyAt : job.cloudCopyAt;
  const where = cfg.provider || 'cloud folder';
  return `<button class="btn block" id="cloud">${at ? `Save to ${h(where)} again` : `Save to ${h(where)}`}</button>
    <p class="hint" id="cloudInfo" style="text-align:center;margin:0">${at ? `Saved to ${h(where)} ${h(formatDateTime(at))}` : `Not saved to ${h(where)} yet`}</p>`;
}

export function wireCloudButton(job, kind = 'job') {
  const btn = document.getElementById('cloud');
  if (!btn) return;
  btn.onclick = async () => {
    btn.disabled = true;
    const old = btn.textContent;
    btn.innerHTML = '<span class="spinner"></span> Saving…';
    try {
      const r = await copyReportToCloud(job, kind);
      toast(`Saved ${r.fileName} to ${r.where}`);
      const info = document.getElementById('cloudInfo');
      if (info) info.textContent = `Saved to ${r.where} just now`;
    } catch (e) { toast(friendlyError(e), 6000); }
    btn.disabled = false;
    btn.textContent = old;
  };
}

const splitEmails = (s) => String(s || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

/** Email the PDF to one or more people (the client's addresses are filled in). */
export async function emailFlow(job, kind = 'job', { reroute = true } = {}) {
  const d = await emailDefaults(job, kind);
  const smtp = await settings.smtp();
  const smtpOk = settings.smtpReady(smtp) && canSendSmtp();
  const result = await sheet(`<h3>Email the ${label(kind)}</h3>
    <form id="ef">
      <label class="field"><span>To <em>(separate several with commas)</em></span><textarea class="input" name="to" rows="2" style="min-height:60px" inputmode="email">${h(d.to.join(', '))}</textarea></label>
      <label class="field"><span>CC <em>(optional)</em></span><input class="input" name="cc" value="${h(d.cc.join(', '))}" inputmode="email"></label>
      <label class="field"><span>Subject</span><input class="input" name="subject" value="${h(d.subject)}"></label>
      <label class="field"><span>Message</span><textarea class="input" name="text" rows="6">${h(d.text)}</textarea></label>
      <p class="error-text" id="err" hidden></p>
      <p class="hint">${smtpOk ? `Sends from ${h(smtp.fromEmail)} with the full PDF attached.` : 'Opens your email app with the PDF attached. An admin can set up direct sending in Settings → Email.'}</p>
      <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn go" id="sendBtn">${smtpOk ? 'Send' : 'Open email app'}</button></div>
      ${smtpOk ? '<p style="text-align:center;margin:10px 0 0"><button type="button" class="link" data-a="app">Use my email app instead</button></p>' : ''}
    </form>`, (s, close) => {
    const f = s.querySelector('#ef');
    const err = s.querySelector('#err');
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    const submit = async (useApp) => {
      const to = splitEmails(f.to.value);
      const cc = splitEmails(f.cc.value);
      const bad = [...to, ...cc].filter((x) => !isEmail(x));
      if (!to.length) { err.textContent = 'Add at least one email address.'; err.hidden = false; return; }
      if (bad.length) { err.textContent = `Check ${bad.join(', ')}`; err.hidden = false; return; }
      const btn = s.querySelector('#sendBtn');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Sending…';
      err.hidden = true;
      try {
        close(await sendReport(job, { to, cc, subject: f.subject.value, text: f.text.value, useApp: useApp || !smtpOk }, kind));
      } catch (e) {
        btn.disabled = false;
        btn.textContent = 'Try again';
        err.textContent = `${friendlyError(e)} You can also use your email app.`;
        err.hidden = false;
      }
    };
    f.onsubmit = (e) => { e.preventDefault(); submit(false); };
    s.querySelector('[data-a="app"]')?.addEventListener('click', () => submit(true));
  });
  if (result === 'smtp') toast(kind === 'survey' ? 'Survey sent' : 'Report sent');
  if (result && reroute) go(location.hash.slice(1));
  return result;
}
