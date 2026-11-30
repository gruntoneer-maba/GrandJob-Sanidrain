// Help: the manual, offline and searchable, plus the manual as a PDF.
import { CHAPTERS, GROUPS, chapter, parseBody, searchHelp } from './help-content.js';
import { buildManual, manualFileName } from './manual-pdf.js';
import { settings } from './settings.js';
import { db } from './db.js';
import { CONFIG } from './config.js';
import { shareFile } from './native.js';
import { h, $, render, bar, row, go, toast, friendlyError } from './ui.js';

const HELP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.4-2.7 4.1"/><path d="M12 17.6h.01"/></svg>';

// Back from Help returns to the screen it was opened from.
const BACK_KEY = 'gj.helpBack';
const isHelp = (url) => /#\/help(\/|$)/.test(url || '');
window.addEventListener('hashchange', (e) => {
  if (isHelp(e.newURL) && !isHelp(e.oldURL)) sessionStorage.setItem(BACK_KEY, (new URL(e.oldURL).hash.slice(1)) || '/');
});
const backTo = () => sessionStorage.getItem(BACK_KEY) || '/settings';

/** A "?" button for a screen's top bar that opens the matching Help chapter. */
export const helpButton = (id) => `<button class="icon-btn" data-go="/help/${h(id)}" aria-label="Help">${HELP_ICON}</button>`;

/** Inline markup to HTML: **bold** and [[chapter|links]]. Text is escaped first. */
export function inline(str) {
  return h(str)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[\[([\w-]+)\|(.+?)\]\]/g, (_, id, text) => `<a href="#/help/${id}">${text}</a>`);
}

export function chapterHtml(c) {
  return parseBody(c.body).map((b) => {
    if (b.t === 'h') return `<h3>${inline(b.text)}</h3>`;
    if (b.t === 'p') return `<p>${inline(b.text)}</p>`;
    if (b.t === 'note') return `<p class="help-note">${inline(b.text)}</p>`;
    const tag = b.t === 'ol' ? 'ol' : 'ul';
    return `<${tag}>${b.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${tag}>`;
  }).join('');
}

export async function viewHelp(id) {
  const c = id && chapter(id);
  if (c) return viewChapter(c);
  const q = sessionStorage.getItem('gj.helpq') || '';
  render(`${bar({ title: 'Help', back: backTo() })}
    <main>
      <label class="field help-search"><span>Search the manual</span>
        <input class="input" id="hq" type="search" value="${h(q)}" placeholder="e.g. app password, van request, restore" autocomplete="off"></label>
      <div id="hres"></div>
      <div id="hidx">
        ${GROUPS.map((g) => `<div class="card rows"><h2>${h(g.name)}</h2>
          ${CHAPTERS.filter((x) => x.group === g.id).map((x) => row(`/help/${x.id}`, x.title, x.summary)).join('')}</div>`).join('')}
        <div class="card">
          <h2>The manual as a PDF</h2>
          <p class="hint">Everything in Help as one document, to print, keep or send to a new engineer or your IT admin.</p>
          <button class="btn block" id="pdf">Share the manual (PDF)</button>
        </div>
      </div>
    </main>`);
  const draw = () => {
    const value = $('#hq').value;
    sessionStorage.setItem('gj.helpq', value);
    const hits = searchHelp(value);
    $('#hidx').hidden = !!value.trim();
    $('#hres').innerHTML = !value.trim() ? '' : hits.length
      ? `<div class="card rows">${hits.map((x) => row(`/help/${x.chapter.id}`, x.heading ? `${x.chapter.title}: ${x.heading}` : x.chapter.title, x.snippet)).join('')}</div>`
      : '<p class="hint">Nothing found. Try another word, or browse the chapters.</p>';
    $('#hres').querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  };
  $('#hq').addEventListener('input', draw);
  if (q) draw();
  $('#pdf').onclick = () => shareManual($('#pdf'));
}

function viewChapter(c) {
  const i = CHAPTERS.indexOf(c);
  const next = CHAPTERS[i + 1];
  render(`${bar({ title: 'Help', back: '/help', right: `<button class="icon-btn labelled" data-go="${h(backTo())}" aria-label="Close help">Done</button>` })}
    <main>
      <article class="card help">
        <p class="help-group">${h(GROUPS.find((g) => g.id === c.group)?.name || '')}</p>
        <h2>${h(c.title)}</h2>
        ${chapterHtml(c)}
      </article>
      ${next ? `<div class="card rows">${row(`/help/${next.id}`, `Next: ${next.title}`, next.summary)}</div>` : ''}
    </main>`);
}

async function shareManual(btn) {
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Making the PDF…';
  try {
    const company = await settings.company();
    const logo = company.logoId ? await db.getBlob(company.logoId) : null;
    const version = CONFIG.VERSION.startsWith('__') ? '' : CONFIG.VERSION;
    const bytes = buildManual({ company, version, logo: logo?.blob ? new Uint8Array(await logo.blob.arrayBuffer()) : undefined });
    await shareFile(bytes, manualFileName(), 'application/pdf', 'GrandJob Sanidrain manual');
  } catch (e) {
    toast(friendlyError(e), 6000);
  }
  btn.disabled = false;
  btn.textContent = label;
}
