// Drawing on a picture, full screen: the site drawing (a Google Maps
// screenshot with drain lines and manhole labels) and arrows or circles on
// defect photos. Shapes are kept so a drawing can be changed later.
import { LINE_TYPES, LABEL_CODES, MARKS, damageStar, nextLabel } from './inspection.js';

const MAX_SIDE = 2400;
const RED = '#E53935';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function loadCanvas(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch {
    bmp = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that picture')); };
      img.src = url;
    });
  }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

const toBlob = (canvas, q = 0.88) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the drawing'))), 'image/jpeg', q));

/** Sizes that suit the picture, so lines look the same on any screenshot. */
const metrics = (w, h) => {
  const s = Math.max(w, h);
  return { lw: Math.max(3, s / 260), font: Math.max(16, Math.round(s / 42)) };
};

function lineStyle(kind) {
  const t = LINE_TYPES.find((x) => x.id === kind);
  return t ? { colour: t.colour, dash: !!t.dash } : { colour: RED, dash: false };
}

/** Draw the shapes onto a 2D context sized like the picture. */
export function drawShapes(ctx, shapes, w, h) {
  const { lw, font } = metrics(w, h);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of shapes) {
    if (s.t === 'line') {
      const { colour, dash } = lineStyle(s.kind);
      const [x1, y1] = s.a;
      const [x2, y2] = s.b;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const head = lw * 4.2;
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      ctx.lineWidth = lw;
      ctx.setLineDash(dash ? [lw * 3, lw * 2.2] : []);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2 - Math.cos(ang) * head * 0.8, y2 - Math.sin(ang) * head * 0.8);
      ctx.stroke();
      ctx.setLineDash([]);
      if (s.arrow !== false) {
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(ang - 0.45), y2 - head * Math.sin(ang - 0.45));
        ctx.lineTo(x2 - head * Math.cos(ang + 0.45), y2 - head * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
      }
    } else if (s.t === 'pen') {
      ctx.strokeStyle = s.colour || RED;
      ctx.lineWidth = lw;
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    } else if (s.t === 'circle') {
      ctx.strokeStyle = s.colour || RED;
      ctx.lineWidth = lw * 1.1;
      ctx.beginPath();
      ctx.ellipse(s.c[0], s.c[1], Math.max(4, s.rx), Math.max(4, s.ry), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.t === 'mark') {
      drawMark(ctx, s, markSize(w, h), lw);
    } else if (s.t === 'label') {
      const box = labelBox(ctx, s, font);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1.5, lw * 0.5);
      ctx.strokeRect(box.x, box.y, box.w, box.h);
      ctx.fillStyle = '#000000';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.text, box.x + font * 0.35, box.y + box.h / 2 + 1);
    }
  }
}

/** Half the width of a manhole square or damage star, in picture pixels. */
const markSize = (w, h) => Math.max(12, Math.max(w, h) / 70);

function drawMark(ctx, s, r, lw) {
  const [x, y] = s.at;
  ctx.lineWidth = Math.max(1.5, lw * 0.6);
  ctx.strokeStyle = '#111111';
  if (s.kind === 'manhole') {
    ctx.fillStyle = MARKS[0].colour;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeRect(x - r, y - r, r * 2, r * 2);
  } else {
    const pts = damageStar(x, y, r * 1.8);
    ctx.fillStyle = MARKS[1].colour;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function labelBox(ctx, s, font) {
  ctx.font = `700 ${font}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  const w = ctx.measureText(s.text).width + font * 0.7;
  const h = font * 1.45;
  return { x: s.at[0] - w / 2, y: s.at[1] - h / 2, w, h };
}

/** Render the finished picture (picture + shapes) as a JPEG. */
export async function renderDrawing(base, shapes) {
  const c = document.createElement('canvas');
  c.width = base.width;
  c.height = base.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(base, 0, 0);
  drawShapes(ctx, shapes, c.width, c.height);
  return toBlob(c);
}

/**
 * Open the editor.
 * @param o.blob    the picture (screenshot or photo)
 * @param o.shapes  shapes from an earlier edit
 * @param o.mode    'map' (drain lines and labels) or 'photo' (arrows, circles)
 * @param o.crop    start with the crop tool (new screenshots)
 * @returns {Promise<{base: Blob, image: Blob, shapes: object[]}|null>}
 */
export async function openDrawing({ blob, shapes = [], mode = 'map', title = 'Site drawing', crop = false }) {
  let base = await loadCanvas(blob);
  const list = shapes.map((s) => structuredClone(s));
  const map = mode === 'map';
  const tools = map
    ? [['crop', 'Crop'], ...LINE_TYPES.map((t) => [t.id, t.label.replace(' line', '')]), ['manhole', 'Manhole'], ['damage', 'Damage'], ['pen', 'Pen'], ['label', 'Label'], ['move', 'Move']]
    : [['arrow', 'Arrow'], ['circle', 'Circle'], ['damage', 'Damage'], ['manhole', 'Manhole'], ['pen', 'Pen'], ['label', 'Label'], ['crop', 'Crop'], ['move', 'Move']];
  let tool = crop ? 'crop' : map ? 'foul' : 'arrow';
  const el = document.createElement('div');
  el.className = 'draw';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<header class="draw-bar">
      <button type="button" class="btn small" data-a="cancel">Cancel</button>
      <h2>${esc(title)}</h2>
      <button type="button" class="btn go small" data-a="done">Done</button></header>
    <div class="draw-stage"><canvas></canvas>
      <div class="draw-zoom" role="group" aria-label="Zoom">
        <button type="button" data-a="zin" aria-label="Zoom in">+</button>
        <button type="button" data-a="zout" aria-label="Zoom out">−</button>
        <button type="button" data-a="zfit" aria-label="Fit to screen" class="zfit">Fit</button>
      </div></div>
    <div class="draw-hint" aria-live="polite"></div>
    <div class="draw-tools" role="toolbar">${tools.map(([id, label]) => {
      const lt = LINE_TYPES.find((t) => t.id === id);
      const icon = lt ? `<i style="background:${lt.colour}${lt.dash ? ';background:repeating-linear-gradient(90deg,' + lt.colour + ' 0 6px,transparent 6px 10px)' : ''}"></i>`
        : id === 'manhole' ? '<b class="mk mh" aria-hidden="true"></b>' : id === 'damage' ? '<b class="mk dmg" aria-hidden="true"></b>' : '';
      return `<button type="button" data-tool="${id}" aria-pressed="${id === tool}">${icon}${esc(label)}</button>`;
    }).join('')}
      <button type="button" data-a="undo">Undo</button><button type="button" data-a="clear">Clear</button></div>`;
  document.body.appendChild(el);
  document.body.classList.add('drawing-open');
  const canvas = el.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const hint = el.querySelector('.draw-hint');
  let cropRect = null;
  let draft = null;

  // ---- zoom and pan: the canvas is shown at "fit" size and scaled with a
  // CSS transform, so pointer positions map back to picture pixels unchanged.
  const stage = el.querySelector('.draw-stage');
  const MAX_ZOOM = 6;
  const PAD = 8;
  const view = { z: 1, ox: 0, oy: 0, fw: 1, fh: 1 };
  const zoomLabel = el.querySelector('.zfit');
  const apply = () => {
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const w = view.fw * view.z;
    const h = view.fh * view.z;
    view.ox = w <= sw - PAD * 2 ? (sw - w) / 2 : Math.min(PAD, Math.max(sw - w - PAD, view.ox));
    view.oy = h <= sh - PAD * 2 ? (sh - h) / 2 : Math.min(PAD, Math.max(sh - h - PAD, view.oy));
    canvas.style.transform = `translate(${view.ox}px, ${view.oy}px) scale(${view.z})`;
    zoomLabel.textContent = view.z > 1.01 ? `${Math.round(view.z * 100)}%` : 'Fit';
  };
  const fit = () => {
    const k = Math.min((stage.clientWidth - PAD * 2) / base.width, (stage.clientHeight - PAD * 2) / base.height);
    view.fw = Math.max(1, Math.floor(base.width * k));
    view.fh = Math.max(1, Math.floor(base.height * k));
    canvas.style.width = `${view.fw}px`;
    canvas.style.height = `${view.fh}px`;
    view.z = 1;
    apply();
  };
  /** Zoom to z, keeping the point (px, py) of the stage where it is. */
  const zoomAt = (z, px, py) => {
    const nz = Math.min(MAX_ZOOM, Math.max(1, z));
    view.ox = px - ((px - view.ox) * nz) / view.z;
    view.oy = py - ((py - view.oy) * nz) / view.z;
    view.z = nz;
    apply();
  };
  const zoomCentre = (f) => zoomAt(view.z * f, stage.clientWidth / 2, stage.clientHeight / 2);
  const redraw = () => {
    canvas.width = base.width;
    canvas.height = base.height;
    ctx.drawImage(base, 0, 0);
    drawShapes(ctx, draft ? [...list, draft] : list, base.width, base.height);
    if (cropRect) {
      const { x, y, w, h } = norm(cropRect);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, 0, base.width, y);
      ctx.fillRect(0, y + h, base.width, base.height - y - h);
      ctx.fillRect(0, y, x, h);
      ctx.fillRect(x + w, y, base.width - x - w, h);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = metrics(base.width, base.height).lw * 0.6;
      ctx.setLineDash([12, 8]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }
  };
  const norm = (r) => ({ x: Math.min(r.x1, r.x2), y: Math.min(r.y1, r.y2), w: Math.abs(r.x2 - r.x1), h: Math.abs(r.y2 - r.y1) });
  const hints = {
    crop: 'Drag over the part of the screenshot to keep, then tap Apply crop.',
    storm: 'Drag along a storm line, in the direction of flow. Start at the end of a line to carry it on.',
    foul: 'Drag along a foul line, in the direction of flow. Start at the end of a line to carry it on.',
    combined: 'Drag along a combined line, in the direction of flow.',
    unknown: 'Drag along a line you aren’t sure of.',
    pen: 'Draw freehand.',
    move: 'Drag to move around the picture. Pinch with two fingers, or use + and −, to zoom.',
    label: 'Tap where a manhole, gully or junction is to label it. Drag a label to move it, tap it to change it.',
    arrow: 'Drag from where the arrow starts to what it points at.',
    circle: 'Drag over the area to circle it.',
    manhole: 'Tap where a manhole is to put a red square. Tap a square again to remove it.',
    damage: 'Tap where the pipe is damaged to put a yellow star. Tap a star again to remove it.',
  };
  const showHint = () => {
    hint.innerHTML = tool === 'crop' && cropRect
      ? `<span>Keep the bright area?</span> <button type="button" class="btn small primary" data-a="apply">Apply crop</button> <button type="button" class="link" data-a="nocrop">Cancel</button>`
      : `<span>${esc(hints[tool] || '')}${tool !== 'move' && tool !== 'crop' ? ' Pinch to zoom.' : ''}</span>`;
  };
  const setTool = (t) => {
    tool = t;
    cropRect = null;
    el.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
    showHint();
    redraw();
  };

  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * base.width) / r.width, ((e.clientY - r.top) * base.height) / r.height];
  };
  const { lw } = metrics(base.width, base.height);
  const hitLabel = (p) => {
    const { font } = metrics(base.width, base.height);
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      if (s.t !== 'label') continue;
      const b = labelBox(ctx, s, font);
      if (p[0] >= b.x - lw && p[0] <= b.x + b.w + lw && p[1] >= b.y - lw && p[1] <= b.y + b.h + lw) return s;
    }
    return null;
  };
  const hitMark = (p, kind) => {
    const r = markSize(base.width, base.height) * 1.6;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      if (s.t === 'mark' && s.kind === kind && Math.hypot(s.at[0] - p[0], s.at[1] - p[1]) <= r) return s;
    }
    return null;
  };
  const snap = (p) => {
    let best = null;
    let dist = lw * 6;
    for (const s of list) {
      if (s.t !== 'line') continue;
      for (const q of [s.a, s.b]) {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < dist) { dist = d; best = q; }
      }
    }
    return best ? [...best] : p;
  };

  const askLabel = (current = '') => new Promise((resolve) => {
    const used = list.filter((s) => s.t === 'label').map((s) => s.text);
    const box = document.createElement('div');
    box.className = 'draw-ask';
    box.innerHTML = `<form><label class="field"><span>Label</span><input class="input" value="${esc(current)}" autocapitalize="characters" autocomplete="off" placeholder="e.g. FMH1"></label>
      <div class="chips">${LABEL_CODES.map((c) => `<button type="button" class="chip" data-code="${c}">${esc(nextLabel(c, used))}</button>`).join('')}</div>
      <div class="btns">${current ? '<button type="button" class="btn danger" data-x="del">Delete</button>' : ''}<button type="button" class="btn" data-x="0">Cancel</button><button class="btn primary">OK</button></div></form>`;
    el.appendChild(box);
    const input = box.querySelector('input');
    const done = (v) => { box.remove(); resolve(v); };
    box.querySelectorAll('[data-code]').forEach((b) => b.addEventListener('click', () => done(b.textContent.trim())));
    box.querySelector('[data-x="0"]').onclick = () => done(null);
    box.querySelector('[data-x="del"]')?.addEventListener('click', () => done(''));
    box.querySelector('form').onsubmit = (e) => { e.preventDefault(); done(input.value.trim() || null); };
    if (current) input.select(); else setTimeout(() => input.focus(), 30);
  });

  let start = null;
  let moving = null;
  let moved = false;
  const down = (e) => {
    const p = pos(e);
    moved = false;
    if (tool === 'label') {
      moving = hitLabel(p);
      start = p;
      return;
    }
    if (tool === 'crop') { cropRect = { x1: p[0], y1: p[1], x2: p[0], y2: p[1] }; start = p; showHint(); return; }
    if (tool === 'manhole' || tool === 'damage') { moving = hitMark(p, tool); start = p; return; }
    start = tool === 'pen' ? p : LINE_TYPES.some((t) => t.id === tool) ? snap(p) : p;
    if (tool === 'pen') draft = { t: 'pen', colour: map ? '#111111' : RED, pts: [p] };
  };
  const move = (e) => {
    if (!start) return;
    const p = pos(e);
    if (Math.hypot(p[0] - start[0], p[1] - start[1]) > lw * 2) moved = true;
    if (tool === 'label') {
      if (moving && moved) { moving.at = p; redraw(); }
      return;
    }
    if (tool === 'crop') { cropRect.x2 = p[0]; cropRect.y2 = p[1]; redraw(); return; }
    if (tool === 'manhole' || tool === 'damage') {
      if (moving && moved) { moving.at = p; redraw(); }
      return;
    }
    if (tool === 'pen') draft.pts.push(p);
    else if (tool === 'circle') draft = { t: 'circle', colour: RED, c: [(start[0] + p[0]) / 2, (start[1] + p[1]) / 2], rx: Math.abs(p[0] - start[0]) / 2, ry: Math.abs(p[1] - start[1]) / 2 };
    else draft = { t: 'line', kind: tool === 'arrow' ? 'red' : tool, a: start, b: p };
    redraw();
  };
  const finish = async () => {
    if (!start) return;
    const was = start;
    start = null;
    if (tool === 'label') {
      if (moving && moved) { moving = null; redraw(); return; }
      const target = moving;
      moving = null;
      const text = await askLabel(target?.text || '');
      if (text === null) return;
      if (target && text === '') list.splice(list.indexOf(target), 1);
      else if (target) target.text = text;
      else list.push({ t: 'label', text, at: was });
      redraw();
      return;
    }
    if (tool === 'manhole' || tool === 'damage') {
      const target = moving;
      moving = null;
      if (target && !moved) list.splice(list.indexOf(target), 1); // tap on a mark removes it
      else if (!target && !moved) list.push({ t: 'mark', kind: tool, at: was });
      redraw();
      return;
    }
    if (tool === 'crop') {
      const r = norm(cropRect);
      if (r.w < 20 || r.h < 20) cropRect = null;
      showHint();
      redraw();
      return;
    }
    if (draft && (moved || tool === 'pen')) list.push(draft);
    draft = null;
    redraw();
  };
  /** Stop whatever one finger was drawing (a second finger started a pinch). */
  const abandon = () => {
    if (!start) return;
    if (tool === 'crop') { cropRect = null; showHint(); }
    if (tool === 'label' && moving && moved) { /* keep the label where it was moved */ }
    start = null;
    draft = null;
    moving = null;
    redraw();
  };

  // One finger (or the mouse) draws; two fingers pinch to zoom and drag to
  // move around; the Move tool pans with one finger.
  const touches = new Map();
  let pinch = null;
  let pan = null;
  let blocked = false; // after a pinch, ignore fingers until all are lifted
  const local = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const pair = () => {
    const [a, b] = [...touches.values()];
    return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  };
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.button > 0) return;
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    touches.set(e.pointerId, local(e));
    if (touches.size === 2) {
      abandon();
      pan = null;
      blocked = true;
      const { d, m } = pair();
      pinch = { d, m, z: view.z, ox: view.ox, oy: view.oy };
      return;
    }
    if (touches.size > 2 || blocked) return;
    if (tool === 'move') { const [x, y] = local(e); pan = { x, y, ox: view.ox, oy: view.oy }; return; }
    down(e);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, local(e));
    if (pinch && touches.size >= 2) {
      const { d, m } = pair();
      const z = Math.min(MAX_ZOOM, Math.max(1, (pinch.z * d) / pinch.d));
      // the picture point that was under the fingers stays under them
      view.ox = m[0] - ((pinch.m[0] - pinch.ox) * z) / pinch.z;
      view.oy = m[1] - ((pinch.m[1] - pinch.oy) * z) / pinch.z;
      view.z = z;
      apply();
      return;
    }
    if (pan) {
      const [x, y] = local(e);
      view.ox = pan.ox + x - pan.x;
      view.oy = pan.oy + y - pan.y;
      apply();
      return;
    }
    if (!blocked) move(e);
  });
  const up = (e, cancelled) => {
    if (!touches.has(e.pointerId)) return;
    touches.delete(e.pointerId);
    if (pinch) {
      if (touches.size < 2) pinch = null;
    } else if (pan) {
      pan = null;
    } else if (!blocked) {
      if (cancelled) abandon(); else finish();
    }
    if (touches.size === 0) blocked = false;
  };
  stage.addEventListener('pointerup', (e) => up(e, false));
  stage.addEventListener('pointercancel', (e) => up(e, true));
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = local(e);
    zoomAt(view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), x, y);
  }, { passive: false });

  const applyCrop = () => {
    const r = norm(cropRect);
    const c = document.createElement('canvas');
    c.width = Math.round(r.w);
    c.height = Math.round(r.h);
    c.getContext('2d').drawImage(base, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    const move = ([x, y]) => [x - r.x, y - r.y];
    for (const s of list) {
      if (s.a) { s.a = move(s.a); s.b = move(s.b); }
      if (s.at) s.at = move(s.at);
      if (s.c) s.c = move(s.c);
      if (s.pts) s.pts = s.pts.map(move);
    }
    base = c;
    cropRect = null;
    fit();
    setTool(map ? 'foul' : 'arrow');
  };

  const onResize = () => fit();
  window.addEventListener('resize', onResize);
  fit();
  showHint();
  redraw();

  return new Promise((resolve) => {
    const close = (v) => {
      window.removeEventListener('resize', onResize);
      document.body.classList.remove('drawing-open');
      el.remove();
      resolve(v);
    };
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.tool) { setTool(b.dataset.tool); return; }
      switch (b.dataset.a) {
        case 'undo': list.pop(); redraw(); break;
        case 'clear': list.length = 0; redraw(); break;
        case 'apply': applyCrop(); break;
        case 'nocrop': cropRect = null; showHint(); redraw(); break;
        case 'zin': zoomCentre(1.6); break;
        case 'zout': zoomCentre(1 / 1.6); break;
        case 'zfit': view.z = 1; apply(); break;
        case 'cancel': close(null); break;
        case 'done': {
          b.disabled = true;
          const [baseBlob, image] = await Promise.all([toBlob(base, 0.9), renderDrawing(base, list)]);
          close({ base: baseBlob, image, shapes: list });
          break;
        }
        default:
      }
    });
  });
}
