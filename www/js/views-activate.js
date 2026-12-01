// Shown until this device is activated with a code from Sanidrain.
import { $, h, render, toast } from './ui.js';
import { installId, activate } from './licence.js';
import { shareText, copyText } from './native.js';

export async function viewActivate(onDone) {
  const id = await installId();
  render(`<div class="welcome">
    <div class="welcome-hero">
      <div class="welcome-logo"><img src="img/brand/sanidrain-logo.jpg" alt="Sanidrain Environmental A to Z Ltd"></div>
      <h1>GrandJob Sanidrain</h1>
      <p>For Sanidrain Environmental ATOZ LTD engineers only. Activate this device to start.</p>
    </div>
    <div class="welcome-body">
      <div class="field"><span>1. Send this Install ID to your Sanidrain admin</span>
        <div class="install-id" id="installId">${h(id)}</div>
        <div class="row2"><button class="btn" id="shareId">Send ID</button><button class="btn" id="copyId">Copy</button></div>
      </div>
      <label class="field"><span>2. Paste the activation code you get back</span>
        <textarea class="input" id="code" rows="4" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="SD1.…" style="min-height:96px;font-family:monospace;font-size:13px"></textarea></label>
      <p class="hint" id="err" role="alert" style="color:var(--red)" hidden></p>
      <button class="btn go block" id="activate">Activate</button>
    </div>
  </div>`);
  const text = `GrandJob Sanidrain activation request\nInstall ID: ${id}`;
  $('#shareId').onclick = async () => {
    try { if ((await shareText(text, 'GrandJob Sanidrain Install ID')) === 'copied') toast('Install ID copied'); } catch { /* cancelled */ }
  };
  $('#copyId').onclick = async () => { await copyText(id); toast('Install ID copied'); };
  $('#activate').onclick = async () => {
    const err = $('#err');
    const res = await activate($('#code').value);
    if (!res.ok) { err.textContent = res.reason; err.hidden = false; return; }
    toast(res.name ? `Activated for ${res.name}` : 'Activated');
    onDone();
  };
}
