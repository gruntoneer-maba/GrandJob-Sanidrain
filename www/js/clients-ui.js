// Client company picker and logos on screen.
import { db } from './db.js';
import { settings } from './settings.js';
import { activeClients } from './clients.js';
import { h, sheet, onLeave } from './ui.js';

/** Logo URLs by client id (Sanidrain's own logo for its own customers). */
export async function clientLogoUrls(clients) {
  const company = await settings.company();
  const urls = {};
  for (const c of clients) {
    const rec = await db.getBlob(c.self ? company.logoId : c.logoId);
    if (rec) urls[c.id] = URL.createObjectURL(rec.blob);
  }
  onLeave(() => Object.values(urls).forEach((u) => URL.revokeObjectURL(u)));
  return urls;
}

export const logoThumb = (url, name) => `<span class="client-logo">${url ? `<img src="${url}" alt="">` : h(String(name || '').slice(0, 14))}</span>`;

/** Ask which client company a new survey is for. Resolves the client, or null. */
export async function pickClient({ title = 'Who is this survey for?' } = {}) {
  const clients = await activeClients();
  const urls = await clientLogoUrls(clients);
  return sheet(`<h3>${h(title)}</h3>
    <p>The survey and job report use this company’s logo and layout.</p>
    <div class="client-pick">${clients.map((c) => `<button type="button" data-c="${h(c.id)}">${logoThumb(urls[c.id], c.name)}
      <span><span class="cp-name">${h(c.name)}</span>${c.self ? '<small>Your own customers, on Sanidrain’s report</small>' : c.reportTo ? `<small>Reports to ${h(c.reportTo)}</small>` : ''}</span></button>`).join('')}</div>
    ${clients.length < 2 ? '<p class="hint">An admin adds the companies Sanidrain works for in Settings → Client companies.</p>' : ''}
    <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button></div>`, (s, close) => {
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    s.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => close(clients.find((c) => c.id === b.dataset.c))));
  });
}
