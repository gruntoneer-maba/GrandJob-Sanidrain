// Building blocks shared by the job report and the site survey PDF: the
// branded header (client or Sanidrain), headings, text, label/value grids,
// tables, photos, signatures and the page footer.
// Pure (no DOM) so it is unit-tested in Node.
import { PdfDoc, A4, wrapText, textWidth, hexToRgb } from './pdf.js';
import { displayValue, tableRows, filledSections } from './forms.js';
import { COLOURS } from './brand.js';

export const M = 40;
export const W = A4.width - M * 2;
const BOTTOM = A4.height - 56;

export const GREYS = { ink: '#1F2933', grey: '#6B7280', rule: '#D9DEE3', panel: '#F4F6F8' };

/** Mix a colour with white (amount 0..1 of white). */
export function tint(hex, amount) {
  const [r, g, b] = hexToRgb(hex);
  const mix = (v) => Math.round((v + (1 - v) * amount) * 255).toString(16).padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

/**
 * Lays photos out large: two portrait (or square) photos share a row, any
 * other photo gets a row of its own across the full width.
 * @param sizes [{w, h}] picture sizes in pixels
 * @returns [{ items: [index], h, cellW }] row height and cell width in points
 */
export function planPhotoRows(sizes, width, gap, maxH) {
  const rows = [];
  const tall = (s) => s && s.h / s.w >= 0.9;
  for (let i = 0; i < sizes.length;) {
    const a = sizes[i];
    if (tall(a) && tall(sizes[i + 1])) {
      const cellW = (width - gap) / 2;
      const b = sizes[i + 1];
      rows.push({ items: [i, i + 1], cellW, h: Math.min(maxH, cellW * Math.max(a.h / a.w, b.h / b.w)) });
      i += 2;
    } else {
      rows.push({ items: [i], cellW: width, h: Math.min(maxH, width * (a.h / a.w)) });
      i += 1;
    }
  }
  return rows;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric' });
}

export class ReportWriter {
  /**
   * @param o.title      big title on the right, e.g. "JOB REPORT"
   * @param o.ref        reference shown under the title and in the footer
   * @param o.date       ISO date under the reference
   * @param o.brand      {name, address, phone, email, website, vatNumber, regNumber, colour, contractor?}
   * @param o.logo       JPEG bytes for the header (client or company logo)
   * @param o.contractorLogo  JPEG bytes of Sanidrain's logo for the "carried out by" line
   * @param o.rightLines extra small lines under the date (e.g. the client's job number)
   * @param o.footer     text at the bottom left of every page
   * @param o.theme      'sanidrain' for Sanidrain's own reports (navy band, red accents)
   */
  constructor(o) {
    this.o = o;
    this.brand = o.brand || {};
    const primary = /^#[0-9a-f]{6}$/i.test(this.brand.colour || '') ? this.brand.colour : COLOURS.primary;
    this.theme = o.theme === 'sanidrain';
    this.C = { ...GREYS, primary, accent: COLOURS.accent, head: tint(primary, 0.88) };
    if (this.theme) Object.assign(this.C, { primary: COLOURS.primary, deep: COLOURS.deep, accent: COLOURS.red, red: COLOURS.red, head: COLOURS.primary, headInk: '#FFFFFF', panel: '#EEF4FB', rule: '#CBD8E8' });
    this.doc = new PdfDoc({ title: o.docTitle || o.title, author: this.brand.contractor?.name || this.brand.name || 'GrandJob Sanidrain', producer: o.producer || 'GrandJob Sanidrain' });
    this.y = 0;
    this.firstHeader();
  }

  /** Sanidrain's own reports: navy band with the logo on a white card. */
  firstHeaderThemed() {
    const { doc, brand, C, o } = this;
    doc.addPage();
    const bandH = 122;
    doc.rect(0, 0, A4.width, bandH, { fill: C.primary });
    doc.rect(0, bandH, A4.width, 4, { fill: C.red });
    if (o.logo) {
      doc.rect(M, 24, 196, 74, { fill: '#FFFFFF' });
      doc.drawImageFit(doc.addJpeg(o.logo), M + 8, 30, 180, 62);
    } else {
      doc.text(M, 66, brand.name || 'Report', { size: 20, bold: true, color: '#FFFFFF' });
    }
    const R = A4.width - M;
    let ry = 48;
    for (const t of wrapText(String(o.title || '').toUpperCase(), 22, 240, true).slice(0, 2)) {
      doc.textRight(R, ry, t, { size: 22, bold: true, color: '#FFFFFF' });
      ry += 24;
    }
    doc.textRight(R, ry, `Ref ${o.ref}`, { size: 11, bold: true, color: '#FFFFFF' });
    ry += 14;
    doc.textRight(R, ry, formatDate(o.date), { size: 9, color: '#C9D9EE' });
    ry += 12;
    for (const r of (o.rightLines || []).filter(Boolean).slice(0, 2)) {
      doc.textRight(R, ry, wrapText(r, 8.5, 240, true)[0], { size: 8.5, color: '#C9D9EE' });
      ry += 11;
    }
    const contact = [String(brand.address || '').replace(/\s*\n\s*/g, ', '), brand.phone, brand.email, brand.website,
      brand.vatNumber && `VAT ${brand.vatNumber}`, brand.regNumber && `Reg ${brand.regNumber}`].filter(Boolean).join('  ·  ');
    let cy = bandH + 20;
    for (const line of wrapText(contact, 8, W).slice(0, 2)) {
      doc.text(M, cy, line, { size: 8, color: C.grey });
      cy += 11;
    }
    this.y = cy + 18;
  }

  firstHeader() {
    if (this.theme) { this.firstHeaderThemed(); return; }
    const { doc, brand, C, o } = this;
    doc.addPage();
    doc.rect(0, 0, A4.width, 6, { fill: C.primary });
    let x = M;
    if (o.logo) {
      const { w } = doc.drawImageFit(doc.addJpeg(o.logo), M, 22, 150, 62, { align: 'left' });
      x = M + w + 16;
    }
    let ty = 40;
    doc.text(x, ty, brand.name || 'Report', { size: o.logo ? 14 : 20, bold: true, color: C.ink });
    ty += o.logo ? 15 : 18;
    const contact = [brand.address, [brand.phone, brand.email].filter(Boolean).join('   '), brand.website].filter(Boolean).join('\n');
    for (const line of wrapText(contact, 8.5, A4.width - M - 160 - x).slice(0, 6)) {
      doc.text(x, ty, line, { size: 8.5, color: C.grey });
      ty += 11;
    }
    const R = A4.width - M;
    let ry = 40;
    for (const t of wrapText(String(o.title || '').toUpperCase(), 16, 170, true).slice(0, 2)) {
      doc.textRight(R, ry, t, { size: 16, bold: true, color: C.primary });
      ry += 17;
    }
    doc.textRight(R, ry - 1, `Ref ${o.ref}`, { size: 10, color: C.ink });
    ry += 12;
    doc.textRight(R, ry, formatDate(o.date), { size: 9, color: C.grey });
    ry += 13;
    for (const r of (o.rightLines || []).filter(Boolean)) {
      doc.textRight(R, ry, wrapText(r, 8.5, 200, true)[0], { size: 8.5, bold: true, color: C.ink });
      ry += 11;
    }
    for (const r of [brand.vatNumber && `VAT ${brand.vatNumber}`, brand.regNumber && `Reg ${brand.regNumber}`].filter(Boolean)) {
      doc.textRight(R, ry, r, { size: 8, color: C.grey });
      ry += 11;
    }
    this.y = Math.max(ty, ry, 96, o.logo ? 90 : 0) + 4;
    const k = brand.contractor;
    if (k) {
      const boxH = 30;
      doc.rect(M, this.y, W, boxH, { fill: C.panel });
      let cx = M + 8;
      if (o.contractorLogo) {
        const { w } = doc.drawImageFit(doc.addJpeg(o.contractorLogo), cx, this.y + 4, 70, boxH - 8, { align: 'left' });
        cx += w + 10;
      }
      const line = `Works carried out by ${k.name}`;
      doc.text(cx, this.y + 13, wrapText(line, 8.5, W - (cx - M) - 8, true)[0], { size: 8.5, bold: true, color: C.ink });
      const sub = [String(k.address || '').replace(/\s*\n\s*/g, ', '), k.phone, k.email].filter(Boolean).join(' · ');
      doc.text(cx, this.y + 24, wrapText(sub, 7.5, W - (cx - M) - 8)[0] || '', { size: 7.5, color: C.grey });
      this.y += boxH + 6;
    }
    doc.rect(M, this.y, W, 2, { fill: C.accent });
    this.y += 22;
  }

  nextPage() {
    const { doc, C, o, brand } = this;
    if (this.theme) {
      doc.addPage();
      doc.rect(0, 0, A4.width, 40, { fill: C.primary });
      doc.rect(0, 40, A4.width, 3, { fill: C.red });
      doc.text(M, 25, brand.name || o.title, { size: 10, bold: true, color: '#FFFFFF' });
      doc.textRight(A4.width - M, 25, `${o.title} · Ref ${o.ref}`, { size: 9, color: '#C9D9EE' });
      this.y = 72;
      return;
    }
    doc.addPage();
    doc.rect(0, 0, A4.width, 6, { fill: C.primary });
    doc.text(M, 30, brand.name || o.title, { size: 10, bold: true, color: C.ink });
    doc.textRight(A4.width - M, 30, `${o.title} · Ref ${o.ref}`, { size: 9, color: C.grey });
    doc.line(M, 38, A4.width - M, 38, { color: C.rule });
    this.y = 60;
  }

  ensure(needed) { if (this.y + needed > BOTTOM) this.nextPage(); }

  /** `keep` = space needed after the heading so it never sits alone at a page end. */
  heading(title, keep = 30) {
    this.y += 4;
    this.ensure(22 + keep);
    if (this.theme) {
      this.doc.rect(M, this.y - 10, 4, 13, { fill: this.C.red });
      this.doc.text(M + 11, this.y, title, { size: 12, bold: true, color: this.C.primary });
      this.doc.line(M, this.y + 7, M + W, this.y + 7, { color: this.C.rule });
      this.y += 23;
      return;
    }
    this.doc.text(M, this.y, title, { size: 11, bold: true, color: this.C.primary });
    this.doc.line(M, this.y + 5, M + W, this.y + 5, { color: this.C.rule });
    this.y += 20;
  }

  paragraph(text, { size = 10, color = this.C.ink, lead = 1.4 } = {}) {
    for (const line of wrapText(text || '—', size, W)) {
      this.ensure(size + 4);
      this.doc.text(M, this.y, line, { size, color });
      this.y += size * lead;
    }
    this.y += 6;
  }

  /** Label over value, in a column. Returns the y below it. */
  fieldColumn(x, startY, width, fields) {
    let cy = startY;
    for (const [label, value] of fields) {
      this.doc.text(x, cy, label, { size: 8, bold: true, color: this.C.grey });
      cy += 12;
      for (const line of wrapText(value || '—', 10, width)) {
        this.doc.text(x, cy, line, { size: 10, color: this.C.ink });
        cy += 13;
      }
      cy += 5;
    }
    return cy;
  }

  /** Two titled columns side by side (e.g. Customer | Job). */
  twoColumns(leftTitle, left, rightTitle, right) {
    const colW = (W - 20) / 2;
    this.ensure(60);
    if (this.theme) {
      for (const [x, t] of [[M, leftTitle], [M + colW + 20, rightTitle]]) {
        this.doc.rect(x, this.y - 10, 4, 13, { fill: this.C.red });
        this.doc.text(x + 11, this.y, t, { size: 12, bold: true, color: this.C.primary });
      }
    } else {
      this.doc.text(M, this.y, leftTitle, { size: 11, bold: true, color: this.C.primary });
      this.doc.text(M + colW + 20, this.y, rightTitle, { size: 11, bold: true, color: this.C.primary });
    }
    this.doc.line(M, this.y + 5, M + W, this.y + 5, { color: this.C.rule });
    this.y += 22;
    const l = this.fieldColumn(M, this.y, colW, left.filter(Boolean));
    const r = this.fieldColumn(M + colW + 20, this.y, colW, right.filter(Boolean));
    this.y = Math.max(l, r) + 4;
  }

  /**
   * Label/value pairs in two columns. Long text gets the full width.
   * @param items [label, value][]
   */
  grid(items) {
    const colW = (W - 20) / 2;
    const height = (value, width) => 12 + wrapText(value, 10, width).length * 13 + 5;
    const draw = (x, y, width, [label, value]) => this.fieldColumn(x, y, width, [[label, value]]);
    let pending = null;
    const flush = (pair) => {
      const hL = height(pending[1], colW);
      const hR = pair ? height(pair[1], colW) : 0;
      const hh = Math.max(hL, hR);
      if (hh < 200) this.ensure(hh);
      draw(M, this.y, colW, pending);
      if (pair) draw(M + colW + 20, this.y, colW, pair);
      this.y += hh;
      pending = null;
    };
    for (const it of items) {
      const long = it[2] === 'full' || it[1].length > 70 || it[1].includes('\n');
      if (long) {
        if (pending) flush(null);
        const lines = wrapText(it[1], 10, W);
        this.ensure(Math.min(12 + lines.length * 13 + 5, 120));
        this.doc.text(M, this.y, it[0], { size: 8, bold: true, color: this.C.grey });
        this.y += 12;
        for (const line of lines) {
          this.ensure(14);
          this.doc.text(M, this.y, line, { size: 10, color: this.C.ink });
          this.y += 13;
        }
        this.y += 5;
      } else if (pending) flush(it);
      else pending = it;
    }
    if (pending) flush(null);
  }

  /** Table with a wrapping first column; repeats its header on new pages. */
  table(cols, rows, { footer = [], wrapAll = false } = {}) {
    const { doc, C } = this;
    const padX = 5;
    const size = cols.length > 5 ? 8.5 : 9.5;
    const drawHead = () => {
      const heads = cols.map((c) => wrapText(c.label, 8, c.w - padX * 2, true));
      const hh = Math.max(20, 8 + Math.max(...heads.map((l) => l.length)) * 10);
      doc.rect(M, this.y, W, hh, { fill: C.head });
      let x = M;
      cols.forEach((c, i) => {
        heads[i].forEach((t, j) => {
          if (c.align === 'right') doc.textRight(x + c.w - padX, this.y + 13 + j * 10, t, { size: 8, bold: true, color: C.headInk || C.ink });
          else doc.text(x + padX, this.y + 13 + j * 10, t, { size: 8, bold: true, color: C.headInk || C.ink });
        });
        x += c.w;
      });
      this.y += hh;
    };
    this.ensure(44);
    drawHead();
    for (const row of rows) {
      const cells = cols.map((c, i) => {
        const cell = row[i];
        const text = typeof cell === 'object' && cell ? cell.text : String(cell ?? '');
        const sub = typeof cell === 'object' && cell?.sub ? wrapText(cell.sub, 7.5, c.w - padX * 2) : [];
        const lines = i === 0 || wrapAll ? wrapText(text || (i === 0 ? '—' : ''), size, c.w - padX * 2) : [text];
        return { lines, sub };
      });
      const h = 8 + Math.max(...cells.map((c) => c.lines.length * (size + 2.5) + c.sub.length * 9.5)) + 4;
      if (this.y + h > BOTTOM) { this.nextPage(); drawHead(); }
      if (this.theme && (rows.indexOf(row) % 2)) doc.rect(M, this.y, W, h, { fill: C.panel });
      let x = M;
      cells.forEach((cell, i) => {
        const c = cols[i];
        let ly = this.y + 14;
        for (const l of cell.lines) {
          if (c.align === 'right') doc.textRight(x + c.w - padX, ly, l, { size, color: C.ink });
          else doc.text(x + padX, ly, l, { size, color: C.ink });
          ly += size + 2.5;
        }
        for (const l of cell.sub) { doc.text(x + padX, ly - 1, l, { size: 7.5, color: C.grey }); ly += 9.5; }
        x += c.w;
      });
      this.y += h;
      doc.line(M, this.y, M + W, this.y, { color: C.rule, width: 0.5 });
    }
    for (const [label, value, bold] of footer) {
      this.ensure(18);
      this.y += 15;
      if (this.theme && bold) {
        doc.rect(M + W - 190, this.y - 13, 190, 20, { fill: C.primary });
        doc.textRight(M + W - 100, this.y, label, { size: 9.5, bold, color: '#FFFFFF' });
        doc.textRight(M + W - padX, this.y, value, { size: 9.5, bold, color: '#FFFFFF' });
        this.y += 4;
        continue;
      }
      doc.textRight(M + W - 100, this.y, label, { size: 9.5, bold, color: bold ? C.ink : C.grey });
      doc.textRight(M + W - padX, this.y, value, { size: 9.5, bold, color: C.ink });
    }
    this.y += 14;
  }

  /** The filled-in parts of a survey or job form. */
  formSections(sections, values, { money } = {}) {
    for (const s of filledSections(sections, values)) {
      const plainFields = s.fields.filter((f) => f.type !== 'table');
      const tables = s.fields.filter((f) => f.type === 'table');
      this.heading(s.title, 40);
      if (plainFields.length) this.grid(plainFields.map((f) => [f.label, displayValue(f, values[f.id], { money }), f.type === 'area' ? 'full' : '']));
      for (const f of tables) {
        const rows = tableRows(f, values[f.id]);
        const total = f.columns.reduce((a, c) => a + (c.w || 1), 0);
        const cols = f.columns.map((c) => ({ label: c.label, w: (W * (c.w || 1)) / total }));
        this.ensure(60);
        this.doc.text(M, this.y, f.label, { size: 8, bold: true, color: this.C.grey });
        this.y += 6;
        this.table(cols, rows, { wrapAll: true });
      }
    }
  }

  /** Photos, large: portrait pairs side by side, others across the page. Caption and time under each. */
  photos(title, list) {
    if (!list.length) return;
    const gap = 16;
    const imgs = list.map((p) => this.doc.addJpeg(p.bytes));
    const rows = planPhotoRows(imgs.map((im) => ({ w: im.width, h: im.height })), W, gap, 290);
    this.heading(`${title} (${list.length})`, rows[0].h + 30);
    const fill = this.C.panel;
    for (const row of rows) {
      this.ensure(row.h + 28);
      row.items.forEach((idx, c) => {
        const p = list[idx];
        const x = M + c * (row.cellW + gap);
        this.doc.rect(x, this.y, row.cellW, row.h, { fill });
        this.doc.drawImageFit(imgs[idx], x + 4, this.y + 4, row.cellW - 8, row.h - 8);
        const cap = [p.caption, p.takenAt ? formatDateTime(p.takenAt) : ''].filter(Boolean).join(' · ');
        if (cap) this.doc.text(x, this.y + row.h + 12, wrapText(cap, 8.5, row.cellW)[0], { size: 8.5, color: this.C.grey });
      });
      this.y += row.h + 26;
    }
  }

  /** Declaration and up to two signature boxes side by side, kept on one page. */
  signatures(title, declaration, parties) {
    const declLines = declaration ? wrapText(declaration, 9.5, W) : [];
    const boxW = (W - 16) / 2;
    const sigH = 80;
    this.heading(title, declLines.length * 13 + 8 + 12 + sigH + 50);
    for (const l of declLines) { this.doc.text(M, this.y, l, { size: 9.5, color: this.C.ink }); this.y += 13; }
    this.y += 8;
    parties.forEach((p, i) => {
      const x = M + i * (boxW + 16);
      this.doc.text(x, this.y, p.title, { size: 9.5, bold: true, color: this.C.primary });
      if (this.theme) this.doc.rect(x, this.y + 8, boxW, 3, { fill: this.C.primary });
      const sy = this.y + 8;
      this.doc.rect(x, sy, boxW, sigH, { fill: '#FFFFFF', stroke: this.C.rule });
      if (p.signature) this.doc.drawImageFit(this.doc.addJpeg(p.signature), x + 4, sy + 4, boxW - 8, sigH - 8);
      else if (p.note) this.doc.text(x + 10, sy + sigH / 2 + 3, p.note, { size: 9, color: this.C.grey });
      let fy = sy + sigH + 16;
      this.doc.text(x, fy, 'Print name', { size: 8, bold: true, color: this.C.grey });
      this.doc.text(x + 62, fy, wrapText(p.name || '—', 10, boxW - 62)[0], { size: 10, color: this.C.ink });
      fy += 15;
      this.doc.text(x, fy, 'Date', { size: 8, bold: true, color: this.C.grey });
      this.doc.text(x + 62, fy, formatDateTime(p.at), { size: 10, color: this.C.ink });
    });
    this.y += 8 + sigH + 40;
  }

  build() {
    const { o, C } = this;
    return this.doc.build({
      footer: (i, count, d) => {
        if (this.theme) {
          d.rect(0, A4.height - 34, A4.width, 34, { fill: C.primary });
          d.rect(0, A4.height - 34, A4.width, 2, { fill: C.red });
          const right = `Page ${i + 1} of ${count}`;
          d.text(M, A4.height - 14, wrapText(o.footer || '', 7.5, W - textWidth(right, 7.5, true) - 12)[0] || '', { size: 7.5, color: '#C9D9EE' });
          d.textRight(A4.width - M, A4.height - 14, right, { size: 7.5, bold: true, color: '#FFFFFF' });
          return;
        }
        const fy = A4.height - 28;
        d.line(M, fy - 12, A4.width - M, fy - 12, { color: C.rule });
        const right = `Page ${i + 1} of ${count}`;
        d.text(M, fy, wrapText(o.footer || '', 7.5, W - textWidth(right, 7.5) - 12)[0] || '', { size: 7.5, color: C.grey });
        d.text(A4.width - M - textWidth(right, 7.5), fy, right, { size: 7.5, color: C.grey });
      },
    });
  }
}
