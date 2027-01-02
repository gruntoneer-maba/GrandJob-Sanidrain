// Deactivating a device: the buttons HQ uses, and the screen shown on the
// device that was deactivated.
import { h, $, $$, render, toast, ask, friendlyError } from './ui.js';
import { formatDateTime } from './report.js';
import { runSync, setDeviceOff, syncSettings, thisDeviceLock } from './stock-service.js';
import { currentAuth, signIn } from './cloud-auth.js';
import { requireAdmin } from './admin-lock.js';

/** "Deactivated" note for a device in a list. `d`: a known device, with `off` from deactivatedDevices(). */
export function offNote(d) {
  if (!d.off) return '';
  const state = d.lockAck === d.off.at ? 'Locked'
    : d.canLock === false ? 'Not locked yet: it needs the latest GrandJob Sanidrain' : 'Not locked yet: locks when it next syncs';
  return `<span class="line-sub" data-off="${h(d.id)}"><span class="neg">Deactivated ${h(formatDateTime(d.off.at))}</span> · ${h(state)}</span>`;
}

export const offButton = (d) => `<button class="link" data-power="${h(d.id)}" data-name="${h(d.name || 'this device')}" data-hq="${d.hq ? '1' : ''}" data-to="${d.off ? 'on' : 'off'}">${d.off ? 'Reactivate' : 'Deactivate'}</button>`;

/** Wire up the Deactivate / Reactivate buttons on the screen. HQ devices only. */
export function wireOffButtons(redraw) {
  $$('[data-power]').forEach((b) => b.addEventListener('click', async () => {
    const off = b.dataset.to === 'off';
    const { name, power: id, hq } = b.dataset;
    if (!(await requireAdmin())) return;
    const sure = off
      ? await ask({
        title: `Deactivate ${name}?`,
        text: `${hq ? 'This is an HQ device. ' : ''}When it next syncs, it sends its latest work and locks. Nobody can open GrandJob on it until HQ reactivates it. Nothing on it is erased. If it stays offline or loses access to the shared folder, it can’t lock.`,
        ok: 'Deactivate', danger: true,
      })
      : await ask({ title: `Reactivate ${name}?`, text: 'It opens again when it next syncs, with everything still on it.', ok: 'Reactivate' });
    if (!sure) return;
    try {
      await setDeviceOff(id, off);
    } catch (e) { toast(friendlyError(e), 6000); return; }
    const done = off ? `${name} will lock when it next syncs` : `${name} will open when it next syncs`;
    try {
      const r = await runSync();
      toast(r ? done : 'Saved. It’s sent at this device’s next sync.', 6000);
    } catch (e) { toast(`Saved, but not sent yet: ${friendlyError(e)}`, 8000); }
    redraw();
  }));
}

/** The only screen on a deactivated device. */
export async function viewDeactivated(lock) {
  const [s, auth] = await Promise.all([syncSettings(), currentAuth()]);
  const needsSignIn = s.provider && s.provider !== 'folder' && !auth;
  render(`<div class="welcome" id="deactivated">
    <div class="welcome-hero">
      <div class="welcome-logo"><img src="img/brand/sanidrain-logo.jpg" alt="Sanidrain Environmental A to Z Ltd"></div>
      <h1>Device deactivated</h1>
      <p>Sanidrain HQ has deactivated GrandJob on this device.</p>
    </div>
    <div class="welcome-body">
      <p>Deactivated ${h(formatDateTime(lock.at))}${lock.by ? ` by ${h(lock.by)}` : ''}.</p>
      <p>Nothing has been erased. If this is a mistake, ask HQ to reactivate this device, then tap <strong>Check again</strong>.</p>
      <p class="hint" id="lockMsg" role="status" hidden></p>
      ${needsSignIn ? '<button class="btn" id="lockSignIn">Sign in to the shared folder</button>' : ''}
      <button class="btn go block" id="lockCheck">Check again</button>
    </div>
  </div>`);
  const say = (text) => { const m = $('#lockMsg'); if (m) { m.textContent = text; m.hidden = false; } };
  $('#lockSignIn')?.addEventListener('click', async () => {
    try { await signIn(s.provider); viewDeactivated(lock); } catch (e) { say(friendlyError(e)); }
  });
  $('#lockCheck')?.addEventListener('click', async () => {
    const b = $('#lockCheck');
    b.disabled = true;
    b.textContent = 'Checking…';
    let problem = '';
    try { if (!(await runSync())) problem = 'Couldn’t check. Connect to the internet and try again.'; } catch (e) { problem = `Couldn’t check: ${friendlyError(e)}`; }
    if (!$('#lockCheck') || !(await thisDeviceLock())) return; // reactivated: the app opens by itself
    b.disabled = false;
    b.textContent = 'Check again';
    say(problem || 'Still deactivated. Ask HQ to reactivate this device.');
  });
}
