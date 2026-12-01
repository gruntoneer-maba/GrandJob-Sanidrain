// Shared UI helpers: escaping, rendering, navigation, toasts, dialogs, PIN pad.
export const appEl = document.getElementById('app');
// Where the current view renders: the whole app, or one pane of the tablet split view.
export let root = appEl;
export const setRoot = (el) => { root = el; };

export const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// IDs are unique across panes, so lookups search the whole page.
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const x = [...b].map((v) => v.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** Job reference, e.g. SD-261130-K7QP. Its site survey is SS-261130-K7QP. */
export const surveyRefFor = (ref) => String(ref).replace(/^[A-Z]+-/, "SS-");

export function newRef() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  // Rejection sampling: every letter equally likely (plain modulo would favour some).
  const limit = 256 - (256 % alphabet.length);
  let r = '';
  while (r.length < 4) {
    for (const x of crypto.getRandomValues(new Uint8Array(8))) if (x < limit && r.length < 4) r += alphabet[x % alphabet.length];
  }
  return `SD-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${r}`;
}

// ---------------------------------------------------------------- per-view cleanup

let cleanups = [];
export const onLeave = (fn) => cleanups.push(fn);
export function runCleanups() {
  const list = cleanups;
  cleanups = [];
  list.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
}

// ---------------------------------------------------------------- navigation

let router = () => {};
export const setRouter = (fn) => { router = fn; };

export function go(path, { replace = false } = {}) {
  const target = `#${path}`;
  if (location.hash === target) { router(); return; }
  if (replace) { location.replace(target); return; }
  location.hash = path;
}

// A screen that finishes loading after the user has already asked for another
// one (e.g. a refresh after a sync) must not draw over it: the router says
// when the screen being loaded is already out of date.
let isStale = () => false;
export const setStaleCheck = (fn) => { isStale = fn; };

export function render(html) {
  if (isStale()) return;
  root.innerHTML = html;
  [...root.querySelectorAll('[data-go]')].forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  if (root === appEl) window.scrollTo(0, 0);
  else root.scrollTop = 0;
}

/** Tablet / desktop width: show lists and details side by side. */
export const isWide = () => window.matchMedia('(min-width: 900px)').matches;

export const ICON = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  tick: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  survey: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v2h6V3M9 11l2 2 4-4M9 17h6"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
};

export function bar({ title, back, settings = false, brand = false, right = '' }) {
  return `<header class="bar">
    ${back ? `<button class="icon-btn" data-go="${h(back)}" aria-label="Back">${ICON.back}</button>` : ''}
    <h1>${brand ? '<span class="brand">Sanidrain <small>GrandJob</small></span>' : h(title)}</h1>
    ${right}
    ${settings ? `<button class="icon-btn" data-go="/settings" aria-label="Settings">${ICON.gear}</button>` : ''}
  </header>`;
}

/** A tappable settings row. */
export const row = (path, title, sub = '', badge = '') => `
  <button class="row" data-go="${h(path)}"><span class="row-main"><span class="row-title">${h(title)}</span>
  ${sub ? `<span class="row-sub">${h(sub)}</span>` : ''}</span>${badge}<span class="row-chev">${ICON.chevron}</span></button>`;

// ---------------------------------------------------------------- feedback

let toastTimer;
let toastAt = 0;
export function toast(msg, ms = 3200) {
  toastAt = Date.now();
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
export function hideOverlays() {
  // Keep a message that was just shown (e.g. "Saved") visible across the screen change.
  if (Date.now() - toastAt > 1000) document.getElementById('toast').hidden = true;
  const m = document.getElementById('modal');
  if (!m.hidden && m._close) m._close(null);
  m.hidden = true;
}

export const friendlyError = (e) => (e?.message || String(e || 'Something went wrong.'));

/** Bottom sheet with custom content. `setup(sheet, close)` wires it up. */
export function sheet(html, setup) {
  const m = document.getElementById('modal');
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  return new Promise((resolve) => {
    const close = (v) => { m.hidden = true; m.innerHTML = ''; m._close = null; resolve(v); };
    m._close = close;
    m.onclick = (e) => { if (e.target === m) close(null); };
    setup?.(m.querySelector('.sheet'), close);
  });
}

export function ask({ title, text = '', ok = 'OK', cancel = 'Cancel', danger = false }) {
  return sheet(`<h3>${h(title)}</h3>${text ? `<p>${h(text)}</p>` : ''}
    <div class="btns"><button class="btn" data-a="0">${h(cancel)}</button>
    <button class="btn ${danger ? 'danger' : 'primary'}" data-a="1">${h(ok)}</button></div>`, (s, close) => {
    s.querySelector('[data-a="1"]').focus();
    s.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => close(b.dataset.a === '1')));
  }).then((v) => v === true);
}

/** Ask for a line of text (e.g. a password). Resolves null when cancelled. */
export function askText({ title, text = '', label = '', type = 'text', ok = 'OK', value = '' }) {
  return sheet(`<h3>${h(title)}</h3>${text ? `<p>${h(text)}</p>` : ''}
    <form><label class="field"><span>${h(label)}</span><input class="input" type="${type}" value="${h(value)}" autocomplete="off"></label>
    <div class="btns"><button type="button" class="btn" data-a="0">Cancel</button><button class="btn primary">${h(ok)}</button></div></form>`, (s, close) => {
    const input = s.querySelector('input');
    input.focus();
    s.querySelector('[data-a="0"]').onclick = () => close(null);
    s.querySelector('form').onsubmit = (e) => { e.preventDefault(); close(input.value); };
  });
}

/**
 * Six-digit PIN pad. `check(pin)` returns {ok, message}. Resolves true when ok,
 * false when cancelled.
 */
export function pinPad({ title, text = '', check }) {
  return sheet(`<div class="pin">
      <div class="pin-lock">${ICON.lock}</div>
      <h3>${h(title)}</h3>${text ? `<p>${h(text)}</p>` : ''}
      <div class="pin-dots" aria-live="polite">${'<i></i>'.repeat(6)}</div>
      <p class="pin-msg" role="alert"></p>
      <div class="pin-keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}
        <button data-k="cancel" class="pin-text">Cancel</button><button data-k="0">0</button><button data-k="del" class="pin-text" aria-label="Delete">⌫</button></div>
    </div>`, (s, close) => {
    let pin = '';
    let busy = false;
    const dots = [...s.querySelectorAll('.pin-dots i')];
    const msg = s.querySelector('.pin-msg');
    const draw = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
    const press = async (k) => {
      if (busy) return;
      if (k === 'cancel') { close(false); return; }
      if (k === 'del') { pin = pin.slice(0, -1); draw(); return; }
      if (pin.length >= 6) return;
      pin += k;
      draw();
      if (pin.length === 6) {
        busy = true;
        const r = await check(pin);
        busy = false;
        if (r.ok) { close(true); return; }
        msg.textContent = r.message || 'Wrong PIN';
        s.querySelector('.pin-dots').classList.add('shake');
        setTimeout(() => s.querySelector('.pin-dots')?.classList.remove('shake'), 400);
        pin = '';
        draw();
      }
    };
    s.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => press(b.dataset.k)));
    s.addEventListener('keydown', (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Escape') press('cancel');
    });
    s.tabIndex = -1;
    s.focus();
  });
}

/** Pick a file with the system picker. Resolves a File or null. */
export function pickFile(accept = '*/*') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.onchange = () => { resolve(input.files[0] || null); input.remove(); };
    input.addEventListener('cancel', () => { resolve(null); input.remove(); });
    input.click();
  });
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Searchable drop-down for a text input.
 * options(query) → [{label, sub?, ...}]; onPick(item) is called when one is chosen.
 * Typing freely is still allowed: the list only suggests.
 */
export function combo(input, { options, onPick, max = 8 }) {
  const wrap = document.createElement('div');
  wrap.className = 'combo';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  const list = document.createElement('div');
  list.className = 'combo-list';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  wrap.appendChild(list);
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  let items = [];
  let active = -1;
  const hide = () => { list.hidden = true; list.innerHTML = ''; active = -1; input.setAttribute('aria-expanded', 'false'); };
  const draw = () => {
    items = options(input.value.trim()).slice(0, max);
    if (!items.length) { hide(); return; }
    list.innerHTML = items.map((it, i) => `<button type="button" tabindex="-1" class="combo-opt${i === active ? ' active' : ''}" data-i="${i}" role="option">
      <span>${h(it.label)}</span>${it.sub ? `<small>${h(it.sub)}</small>` : ''}</button>`).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  const pick = (it) => { hide(); onPick(it); };
  list.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the input
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (b) pick(items[Number(b.dataset.i)]);
  });
  input.addEventListener('input', () => { active = -1; draw(); });
  input.addEventListener('focus', draw);
  input.addEventListener('blur', () => setTimeout(hide, 120));
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { active = Math.min(items.length - 1, active + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(items[active]); }
    else if (e.key === 'Escape') hide();
  });
  return { hide, refresh: draw };
}

/** Units drop-down helper. */
export function unitCombo(input, units) {
  return combo(input, {
    max: 30,
    options: (q) => {
      const ql = q.toLowerCase();
      const exact = units.some((u) => u.toLowerCase() === ql);
      return units.filter((u) => exact || !ql || u.toLowerCase().includes(ql)).map((u) => ({ label: u, value: u }));
    },
    onPick: (it) => { input.value = it.value; input.dispatchEvent(new Event('input', { bubbles: true })); },
  });
}

// ---------------------------------------------------------------- keyboard

/**
 * Keep the field being typed in visible above the on-screen keyboard, and hide
 * the bottom button bar while typing so it doesn't cover the field.
 */
export function watchKeyboard() {
  const vv = window.visualViewport;
  const height = () => (vv ? vv.height : window.innerHeight);
  let full = height();
  let width = window.innerWidth;
  const isField = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'file', 'button'].includes(el.type)));
  const reveal = () => {
    const el = document.activeElement;
    if (isField(el)) el.scrollIntoView({ block: 'center', behavior: 'auto' });
  };
  const check = () => {
    if (window.innerWidth !== width) { width = window.innerWidth; full = height(); }
    const hgt = height();
    if (hgt > full) full = hgt;
    const open = hgt < full * 0.8;
    document.documentElement.style.setProperty('--vvh', `${hgt}px`);
    const was = document.body.classList.contains('kb-open');
    document.body.classList.toggle('kb-open', open);
    if (open) setTimeout(reveal, was ? 0 : 60);
  };
  (vv || window).addEventListener('resize', check);
  window.addEventListener('resize', check);
  document.addEventListener('focusin', (e) => {
    if (!isField(e.target)) return;
    // Wait for the keyboard to finish opening, then bring the field into view.
    setTimeout(() => { if (document.body.classList.contains('kb-open')) reveal(); }, 350);
  });
  check();
}

// ---------------------------------------------------------------- camera (Windows tablets)

/**
 * Take a photo with the device camera inside the app (used on Windows, where
 * the file picker can't open the camera). Resolves a Blob, or null if cancelled.
 */
export async function captureFromCamera() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch {
    toast('No camera found, or access was refused. Use “From gallery” to pick a photo file.', 5000);
    return null;
  }
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  return sheet(`<div class="cam"><video autoplay playsinline muted></video>
      <div class="btns">${cams.length > 1 ? '<button type="button" class="btn" data-a="flip">Switch camera</button>' : ''}
      <button type="button" class="btn" data-a="0">Cancel</button><button type="button" class="btn go" data-a="snap">Take photo</button></div></div>`, (s, close) => {
    const video = s.querySelector('video');
    video.srcObject = stream;
    let camIndex = 0;
    const done = (v) => { stop(); close(v); };
    s.querySelector('[data-a="0"]').onclick = () => done(null);
    s.querySelector('[data-a="flip"]')?.addEventListener('click', async () => {
      camIndex = (camIndex + 1) % cams.length;
      stop();
      stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: cams[camIndex].deviceId } }, audio: false });
      video.srcObject = stream;
    });
    s.querySelector('[data-a="snap"]').onclick = () => {
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      c.toBlob((b) => done(b), 'image/jpeg', 0.92);
    };
  });
}
