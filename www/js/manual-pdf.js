// The GrandJob Sanidrain manual as a PDF: cover, contents, then every Help chapter.
// Pure function, unit-tested in Node.
import { PdfDoc, A4, textWidth } from './pdf.js';
import { COLOURS } from './brand.js';
import { CHAPTERS, GROUPS, MANUAL_UPDATED, parseBody } from './help-content.js';

const C = { green: COLOURS.primary, amber: COLOURS.accent, ink: '#1A2420', grey: '#5B6661', rule: '#D5DAD5', tint: '#FFF4D1' };
const M = 54;
const W = A4.width - M * 2;
const TOP = 64;
const BOTTOM = A4.height - 60;
const BODY = 10.5;
const LEAD = 15;

// Characters Helvetica (WinAnsi) can't draw.
const pdfSafe = (s) => String(s).replace(/→/g, '>').replace(/ /g, ' ');

/** Inline markup to [{text, bold}] runs. */
export function runs(str) {
  const out = [];
  const re = /\*\*(.+?)\*\*|\[\[[\w-]+\|(.+?)\]\]/g;
  let last = 0;
  let m;
  const s = pdfSafe(str);
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), bold: false });
    out.push({ text: m[1] ?? m[2], bold: m[1] !== undefined });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false });
  return out;
}

/** Word-wrap runs into lines of [{text, bold, x}], keeping bold words bold. */
export function layoutRuns(list, size, maxWidth) {
  const words = [];
  for (const r of list) {
    const parts = r.text.split(/(\s+)/);
    for (const p of parts) {
      if (!p) continue;
      if (/^\s+$/.test(p)) { if (words.length) words[words.length - 1].space = true; continue; }
      const prev = words[words.length - 1];
      // Glue punctuation straight after bold text (e.g. "**Save**,") onto the same word.
      if (prev && !prev.space && prev.text) words.push({ text: p, bold: r.bold, glue: true });
      else words.push({ text: p, bold: r.bold });
    }
  }
  const lines = [];
  let line = [];
  let x = 0;
  const space = textWidth(' ', size);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const width = textWidth(w.text, size, w.bold);
    const gap = line.length && !w.glue ? space : 0;
    if (line.length && x + gap + width > maxWidth && !w.glue) {
      lines.push(line);
      line = [];
      x = 0;
    }
    const g = line.length && !w.glue ? space : 0;
    line.push({ text: w.text, bold: w.bold, x: x + g });
    x += g + width;
  }
  if (line.length) lines.push(line);
  return lines;
}

/**
 * @param assets {company?: {name}, logo?: Uint8Array, version?: string}
 */
export function buildManual(assets = {}) {
  const company = assets.company || {};
  const doc = new PdfDoc({ title: 'GrandJob Sanidrain manual', author: company.name || 'GrandJob Sanidrain' });
  let y = TOP;
  let current = '';
  const pageOf = {};

  const newPage = () => {
    doc.addPage();
    doc.rect(0, 0, A4.width, 6, { fill: C.green });
    if (current) {
      doc.text(M, 34, 'GrandJob Sanidrain manual', { size: 8.5, color: C.grey });
      doc.textRight(A4.width - M, 34, pdfSafe(current), { size: 8.5, color: C.grey });
    }
    y = TOP;
  };
  const need = (h) => { if (y + h > BOTTOM) newPage(); };

  const drawLines = (lines, x0, size, color = C.ink) => {
    for (const l of lines) {
      need(LEAD);
      for (const w of l) doc.text(x0 + w.x, y, w.text, { size, bold: w.bold, color });
      y += size === BODY ? LEAD : size * 1.4;
    }
  };

  // ---------- cover
  doc.addPage();
  doc.rect(0, 0, A4.width, 300, { fill: C.green });
  doc.rect(0, 300, A4.width, 6, { fill: C.amber });
  doc.text(M, 150, 'GrandJob Sanidrain', { size: 36, bold: true, color: '#FFFFFF' });
  doc.text(M, 186, 'User and setup manual', { size: 18, color: '#FFFFFF' });
  doc.text(M, 214, 'Site surveys, job reports and sign-off for drain cleaning and pest control', { size: 11, color: COLOURS.tint });
  let cy = 360;
  if (assets.logo) {
    const { h } = doc.drawImageFit(doc.addJpeg(assets.logo), M, cy, 160, 64, { align: 'left' });
    cy += h + 16;
  }
  if (company.name) { doc.text(M, cy + 10, pdfSafe(`Prepared for ${company.name}`), { size: 13, bold: true, color: C.ink }); cy += 26; }
  doc.text(M, cy + 10, `Updated ${new Date(`${MANUAL_UPDATED}T12:00:00`).toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric' })}${assets.version ? `, app version ${assets.version}` : ''}`, { size: 10, color: C.grey });

  // ---------- contents (page numbers filled in after the chapters are laid out)
  current = 'Contents';
  newPage();
  doc.text(M, y + 10, 'Contents', { size: 22, bold: true, color: C.green });
  y += 44;
  const contentsPage = doc.page;
  const tocRows = [];
  for (const g of GROUPS) {
    doc.text(M, y, g.name, { size: 12, bold: true, color: C.ink });
    y += 20;
    for (const c of CHAPTERS.filter((x) => x.group === g.id)) {
      tocRows.push({ id: c.id, y });
      doc.text(M + 14, y, pdfSafe(c.title), { size: 10.5, color: C.ink });
      y += 17;
    }
    y += 10;
  }

  // ---------- chapters
  for (const g of GROUPS) {
    for (const c of CHAPTERS.filter((x) => x.group === g.id)) {
      current = c.title;
      newPage();
      pageOf[c.id] = doc.pages.length;
      doc.text(M, y, g.name, { size: 9, bold: true, color: C.amber });
      y += 26;
      doc.text(M, y, pdfSafe(c.title), { size: 20, bold: true, color: C.green });
      y += 18;
      doc.rect(M, y, 40, 3, { fill: C.amber });
      y += 26;
      for (const b of parseBody(c.body)) {
        if (b.t === 'h') {
          need(48);
          y += 8;
          doc.text(M, y, pdfSafe(b.text), { size: 13, bold: true, color: C.ink });
          y += 20;
        } else if (b.t === 'p') {
          drawLines(layoutRuns(runs(b.text), BODY, W), M, BODY);
          y += 7;
        } else if (b.t === 'note') {
          const lines = layoutRuns(runs(b.text), BODY, W - 28);
          const hgt = lines.length * LEAD + 14;
          need(hgt);
          doc.rect(M, y - 13, W, hgt, { fill: C.tint });
          doc.rect(M, y - 13, 3, hgt, { fill: C.amber });
          y += 1;
          drawLines(lines, M + 16, BODY);
          y += 12;
        } else {
          b.items.forEach((item, i) => {
            const lines = layoutRuns(runs(item), BODY, W - 22);
            need(LEAD);
            doc.text(M + 4, y, b.t === 'ol' ? `${i + 1}.` : '•', { size: BODY, bold: b.t === 'ol', color: b.t === 'ol' ? C.green : C.ink });
            drawLines(lines, M + 22, BODY);
            y += 3;
          });
          y += 5;
        }
      }
    }
  }

  // Page numbers in the contents.
  const keep = doc.page;
  doc.page = contentsPage;
  for (const r of tocRows) doc.textRight(A4.width - M, r.y, String(pageOf[r.id]), { size: 10.5, color: C.grey });
  doc.page = keep;

  return doc.build({
    footer: (i, count, d) => {
      if (i === 0) return;
      const fy = A4.height - 30;
      d.line(M, fy - 12, A4.width - M, fy - 12, { color: C.rule });
      d.text(M, fy, pdfSafe(`GrandJob Sanidrain${company.name ? ` · ${company.name}` : ''} · © CyberCorvus Ltd`), { size: 7.5, color: C.grey });
      const right = `Page ${i + 1} of ${count}`;
      d.text(A4.width - M - textWidth(right, 7.5), fy, right, { size: 7.5, color: C.grey });
    },
  });
}

export const manualFileName = () => `GrandJob-Sanidrain-manual-${MANUAL_UPDATED}.pdf`;
