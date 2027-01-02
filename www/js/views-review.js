// The review step on the report screens.
//   Engineer's device: no emailing; a status line instead ("Waiting for HQ review").
//   HQ device: the For review card, with Edit, Approve and email, Approve only.
import { $, h, toast, go, ask } from './ui.js';
import { db } from './db.js';
import { formatDateTime } from './report.js';
import { hqStatus, reviewNeeded, getReview, sendForReview, finishReview, markReviewed, hqCanRead, HQ_NEEDS_UPDATE } from './stock-service.js';
import { statusText, kindLabel } from './review.js';
import { emailFlow } from './report-actions.js';

/**
 * @returns {{ html: string, canSend: boolean, wire(): void }}
 *   canSend: false on an engineer's device while reports go through HQ (hide Email, Share, Save).
 *   active: true on HQ while the report waits for review (the card has its own Email button).
 */
export async function reviewPanel(job, kind) {
  const [hq, needed, rec] = await Promise.all([hqStatus(), reviewNeeded(), getReview(job.id, kind)]);
  const mark = job.reviewed?.[kind];
  const done = mark ? `<p class="hint review-mark">Reviewed by ${h(mark.by)}, ${h(formatDateTime(mark.at))}</p>` : '';

  // HQ device, with this report in for review
  if (hq.me && job.reviewIn?.[kind] && rec?.status === 'waiting') {
    const from = job.reviewFrom?.[kind];
    return {
      canSend: true,
      active: true,
      html: `<div class="card review-card" id="reviewCard">
        <h2>For review</h2>
        <p>${h(rec.engineerName || from?.device || 'An engineer')} sent this ${h(kindLabel(kind))} ${h(formatDateTime(job.reviewIn[kind]))}. Check it, change anything that needs it, then email it.</p>
        <div class="stack" style="margin:10px 0 0">
          <button class="btn block" id="rvEdit">Edit the ${h(kind === 'survey' ? 'survey' : 'job')}</button>
          <button class="btn go block" id="rvSend">Approve and email</button>
          <button class="link" id="rvOk" style="align-self:center">Approve without emailing</button>
        </div></div>`,
      wire() {
        $('#rvEdit').onclick = () => go(`/${kind === 'survey' ? 'survey' : 'job'}/${job.id}/edit`);
        $('#rvSend').onclick = async () => {
          await markReviewed(job, kind); // printed on the PDF
          const result = await emailFlow(job, kind, { reroute: false });
          if (!result) { delete job.reviewed[kind]; await db.putJob(job); return; }
          await finishReview(job, kind, { emailed: true });
          go(location.hash.slice(1));
        };
        $('#rvOk').onclick = async () => {
          if (!(await ask({ title: 'Approve without emailing?', text: 'The report is marked as reviewed by you. You can still share or email it from here.', ok: 'Approve' }))) return;
          await finishReview(job, kind, { emailed: false });
          toast('Approved');
          go(location.hash.slice(1));
        };
      },
    };
  }

  // Engineer's device while reports go to HQ
  if (needed && !hq.me) {
    const waitingToGo = ((await db.get('reviewOutbox')) || []).some((o) => o.jobId === job.id && o.kind === kind);
    const text = waitingToGo ? ((await hqCanRead()) ? 'Waiting to go to HQ. It is sent at the next sync.' : `Waiting to go to HQ. ${HQ_NEEDS_UPDATE}`) : rec ? statusText(rec) : '';
    return {
      canSend: false,
      html: `<div class="card review-card${rec?.status && rec.status !== 'waiting' ? ' ok' : ''}" id="reviewCard">
        <h2>HQ review</h2>
        ${text ? `<p>${h(text)}${rec?.reviewedAt ? `, ${h(formatDateTime(rec.reviewedAt))}` : rec?.sentAt && rec.status === 'waiting' && !waitingToGo ? `. Sent ${h(formatDateTime(rec.sentAt))}.` : ''}</p>`
    : '<p>Reports go to HQ, who check them and email them to the customer or client company.</p>'}
        ${!rec && !waitingToGo ? '<button class="btn go block" id="rvGo">Send to HQ for review</button>' : ''}
        ${rec?.status === 'waiting' && !waitingToGo ? '<button class="link" id="rvAgain">Send it again</button>' : ''}
      </div>`,
      wire() {
        const send = async () => { await sendForReview(job, kind); toast('Sent to HQ for review'); go(location.hash.slice(1)); };
        $('#rvGo')?.addEventListener('click', send);
        $('#rvAgain')?.addEventListener('click', async () => {
          if (await ask({ title: 'Send it to HQ again?', text: 'Use this if you changed something, or HQ says it hasn’t arrived.', ok: 'Send again' })) send();
        });
      },
    };
  }

  return { canSend: true, html: done, wire() {} };
}

/** After signing: hand it to HQ if reports go through HQ. True if it went for review. */
export async function afterFinished(job, kind) {
  if (!(await reviewNeeded())) return false;
  await sendForReview(job, kind);
  return true;
}

/** Is HQ allowed to edit this finished report here? */
export async function canEditForReview(job, kind) {
  const hq = await hqStatus();
  if (!hq.me || !job.reviewIn?.[kind]) return false;
  const rec = await getReview(job.id, kind);
  return rec?.status === 'waiting';
}

