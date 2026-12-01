// Survey inspection report PDF, in the client's layout:
//   classic: the Owl / Rentokil look (plain pages, logo on the cover, "Page N")
//   modern:  the Clear look (logo and site on every page, company footer,
//            tinted boxes, estimate page)
//   Sanidrain's own surveys use the modern layout in Sanidrain's colours:
//   navy bands, red accents from the logo, navy table headers.
// Sections: cover, contents, definitions, site drawing, codes description,
// defect summary, works carried out on the day, key findings, key
// recommendations, defect photos and sign-off, estimate.
// Pure function (no DOM) so it is unit-tested in Node.
import { PdfDoc, A4, wrapText, textWidth } from './pdf.js';
import { normaliseClient, branding } from './clients.js';
import { COLOURS } from './brand.js';
import { tint, planPhotoRows } from './report-kit.js';
import { sectionsFor, displayValue } from './forms.js';
import {
  LINE_TYPES, MARKS, damageStar, CODES, COVER_FIELDS, definitions, methodsSentence, pictureNumbers, pictureRef,
  defectRows, estimateTotals, lineAmount, dotDate, addDays,
} from './inspection.js';

const M = 50;
const W = A4.width - M * 2;
const INK = '#1F2933';
const GREY = '#6B7280';
const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
const euro = (n) => `€${money(n)}`;

/**
 * @param job     the job record; the survey is job.survey
 * @param assets  { company, client, logo?, defImages?: {ratstop, patch, manhole, confined},
 *                  drawings?: [{bytes, caption}], photos?: [{id, caption, bytes}],
 *                  engineerSignature?, contactSignature?, generatedAt? }
 */
export function buildInspectionReport(job, assets) {
  const sv = job.survey || {};
  const company = assets.company || {};
  const client = normaliseClient(assets.client || { id: 'sanidrain' });
  const brand = branding(client, company);
  // Sanidrain's own survey: the modern layout, themed in the logo's navy and red.
  const themed = !!client.self;
  const modern = client.style === 'modern' || themed;
  const primary = themed ? COLOURS.primary : client.colour;
  const RED = COLOURS.red;
  const SOFT = '#C9D9EE'; // light text on navy
  const C = {
    head: modern ? primary : '#111111',
    title: client.titleColour || (modern ? primary : '#111111'),
    accent: client.accent || COLOURS.accent,
    tint: tint(primary, 0.92),
    green: tint(client.accent || '#8DC63F', 0.88),
    rule: modern ? tint(primary, 0.6) : '#000000',
    grid: modern ? tint(primary, 0.7) : '#000000',
  };
  if (themed) Object.assign(C, { head: primary, title: primary, accent: RED, tint: '#EEF4FB', green: '#FDEEEC', rule: '#CBD8E8', grid: '#B9CBE2' });
  const title = client.surveyTitle || 'Survey inspection report';
  const ref = job.clientRef || sv.ref || job.ref;
  // Client reports are white-label: nothing in them, metadata included, names Sanidrain.
  const doc = new PdfDoc({ title: `${title} ${ref}`, author: brand.name || 'GrandJob Sanidrain', producer: client.self ? 'GrandJob Sanidrain' : 'GrandJob' });
  const top = themed ? 100 : modern ? 104 : 70;
  const bottom = A4.height - 60;
  let y = 0;
  const starts = {};

  // ---------------------------------------------------------------- page furniture
  const addrLines = String(job.siteAddress || '').split(/\n|,\s*/).map((s) => s.trim()).filter(Boolean);
  const pageHeader = () => {
    if (themed) {
      doc.rect(0, 0, A4.width, 62, { fill: primary });
      doc.rect(0, 62, A4.width, 3, { fill: RED });
      if (assets.logo) {
        doc.rect(M - 4, 12, 132, 38, { fill: '#FFFFFF' });
        doc.drawImageFit(doc.addJpeg(assets.logo), M, 15, 124, 32);
      } else doc.text(M, 40, brand.name || '', { size: 13, bold: true, color: '#FFFFFF' });
      const R = A4.width - M;
      if (addrLines.length) doc.textRight(R, 31, wrapText(addrLines[0].toUpperCase(), 9, 280, true)[0], { size: 9, bold: true, color: '#FFFFFF' });
      const sub = [...addrLines.slice(1), ref].filter(Boolean).join(' | ');
      doc.textRight(R, 45, wrapText(sub, 7.5, 300)[0] || '', { size: 7.5, color: SOFT });
      return;
    }
    if (!modern) return;
    if (assets.logo) doc.drawImageFit(doc.addJpeg(assets.logo), M, 22, 130, 40, { align: 'left' });
    else doc.text(M, 48, brand.name || '', { size: 14, bold: true, color: primary });
    const R = A4.width - M;
    if (addrLines.length) doc.textRight(R, 38, wrapText(addrLines[0].toUpperCase(), 9, 260, true)[0], { size: 9, bold: true, color: INK });
    const sub = [...addrLines.slice(1), ref].filter(Boolean).join(' | ');
    doc.textRight(R, 51, wrapText(sub, 7.5, 300)[0] || '', { size: 7.5, color: GREY });
    doc.line(M, 70, R, 70, { color: C.rule, width: 0.8 });
  };
  const newPage = () => { doc.addPage(); pageHeader(); y = top; };
  const ensure = (h) => { if (y + h > bottom) newPage(); };
  const section = (key) => { starts[key] = starts[key] ?? doc.pages.length - 1; };

  const heading = (text, keep = 40) => {
    ensure(30 + keep);
    if (themed) {
      doc.rect(M, y - 13, 5, 17, { fill: RED });
      doc.text(M + 14, y, text, { size: 15, bold: true, color: primary });
      doc.line(M, y + 9, M + W, y + 9, { color: C.rule, width: 0.6 });
      y += 30;
      return;
    }
    if (modern) doc.text(M, y, text, { size: 15, bold: true, color: C.head });
    else doc.text(M, y, text, { size: 16, bold: true, color: C.head });
    y += 26;
  };

  /** Bullet with an optional bold lead-in ("SMH – "), wrapped with a hanging indent. */
  const bulletLines = (lead, text, size, width) => {
    const ind = 14;
    const avail = width - ind;
    const leadW = lead ? textWidth(lead, size, true) : 0;
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    let first = true;
    for (const w of words) {
      const max = first ? avail - leadW : avail;
      const test = line ? `${line} ${w}` : w;
      if (textWidth(test, size) <= max || !line) line = test;
      else { lines.push({ text: line, lead: first ? lead : '' }); first = false; line = w; }
    }
    lines.push({ text: line, lead: first ? lead : '' });
    return lines.map((l, i) => ({ ...l, bullet: i === 0, ind }));
  };

  /** A list of bullets, in a tinted box (modern) or plain (classic). */
  const bulletList = (items, { fill = C.tint, bar = primary, size = modern ? 9.5 : 11, empty = 'N/a' } = {}) => {
    const lead = size * 1.45;
    const padX = modern ? 14 : 0;
    const width = W - padX * 2;
    let lines = [];
    const list = items.length ? items : [{ lead: '', text: modern ? `None recorded (${empty}).` : empty, bare: modern }];
    for (const it of list) {
      const ls = bulletLines(it.lead ? `${it.lead} – ` : '', it.text, size, width);
      if (it.bare) ls.forEach((l) => { l.bullet = false; l.ind = 0; });
      lines = lines.concat(ls);
      lines.push(null); // gap between items
    }
    lines.pop();
    let i = 0;
    while (i < lines.length) {
      ensure(lead * 2 + 20);
      const room = Math.floor((bottom - y - (modern ? 24 : 0)) / lead);
      const chunk = lines.slice(i, i + Math.max(1, room));
      const h = chunk.reduce((a, l) => a + (l ? lead : lead * 0.45), 0);
      if (modern) doc.rect(M, y - 4, W, h + 20, { fill });
      if (themed) doc.rect(M, y - 4, 4, h + 20, { fill: bar });
      let ly = y + (modern ? 12 : 4);
      for (const l of chunk) {
        if (!l) { ly += lead * 0.45; continue; }
        const x = M + padX + l.ind;
        if (l.bullet) doc.text(M + padX + 2, ly, '•', { size, color: themed ? bar : INK });
        let cx = x;
        if (l.lead) { doc.text(cx, ly, l.lead, { size, bold: true, color: INK }); cx += textWidth(l.lead, size, true); }
        doc.text(cx, ly, l.text, { size, color: INK });
        ly += lead;
      }
      y += h + (modern ? 24 : 8);
      i += chunk.length;
      if (i < lines.length) newPage();
    }
  };

  /** Simple grid table. cols: [{label, w, align, bold}]. */
  const table = (cols, rows, { headFill = themed ? primary : modern ? C.tint : null, headInk = themed ? '#FFFFFF' : INK, size = 8, rowH = modern ? 28 : 13, headSize = 7.5, minRows = 0 } = {}) => {
    const pad = 4;
    const heads = cols.map((c) => wrapText(c.label, headSize, c.w - pad * 2, true));
    const hh = Math.max(modern ? 30 : 18, 6 + Math.max(...heads.map((l) => l.length)) * (headSize + 1.5) + 4);
    const all = [...rows];
    while (all.length < minRows) all.push(cols.map(() => ''));
    ensure(hh + rowH * Math.min(all.length, 2) + 4);
    const drawHead = () => {
      let x = M;
      if (headFill) doc.rect(M, y, W, hh, { fill: headFill });
      cols.forEach((c, i) => {
        heads[i].forEach((t, j) => {
          const ty = y + 10 + j * (headSize + 1.5);
          if (c.align === 'right') doc.textRight(x + c.w - pad, ty, t, { size: headSize, bold: true, color: headInk });
          else doc.text(x + pad, ty, t, { size: headSize, bold: true, color: headInk });
        });
        x += c.w;
      });
      gridBox(y, hh);
      y += hh;
    };
    const gridBox = (y0, h) => {
      doc.rect(M, y0, W, h, { stroke: C.grid, lineWidth: modern ? 0.6 : 0.5 });
      let x = M;
      for (const c of cols.slice(0, -1)) { x += c.w; doc.line(x, y0, x, y0 + h, { color: C.grid, width: modern ? 0.6 : 0.5 }); }
    };
    drawHead();
    for (const [ri, row] of all.entries()) {
      const cells = row.map((v, i) => wrapText(String(v ?? ''), size, cols[i].w - pad * 2, !!cols[i].bold));
      const h = Math.max(rowH, 6 + Math.max(...cells.map((l) => l.length)) * (size + 2) + 3);
      if (y + h > bottom) { newPage(); drawHead(); }
      if (themed && ri % 2) doc.rect(M, y, W, h, { fill: C.tint });
      let x = M;
      cells.forEach((lines, i) => {
        const c = cols[i];
        lines.forEach((t, j) => {
          const ty = y + (modern ? 15 : 9.5) + j * (size + 2);
          if (c.align === 'right') doc.textRight(x + c.w - pad, ty, t, { size, bold: !!c.bold, color: INK });
          else doc.text(x + pad, ty, t, { size, bold: !!c.bold, color: INK });
        });
        x += c.w;
      });
      gridBox(y, h);
      y += h;
    }
    y += 16;
  };

  const arrow = (x1, y1, x2, y2, colour, dash) => {
    doc.line(x1, y1, x2 - 7, y2, { color: colour, width: 2, dash: dash ? [4, 3] : null });
    doc.polygon([[x2, y2], [x2 - 9, y2 - 4.5], [x2 - 9, y2 + 4.5]], { fill: colour });
  };

  // ---------------------------------------------------------------- cover
  doc.addPage();
  section('cover');
  const coverValue = (key) => {
    switch (key) {
      case 'customerName': return job.customerName;
      case 'siteAddress': return addrLines.join('\n');
      case 'customerPhone': return String(job.customerPhone || '').split(/\s*[,;]\s*/).filter(Boolean).join('\n');
      case 'customerEmail': return job.customerEmail;
      case 'date': return dotDate(sv.completedAt || sv.startedAt);
      case 'clientRef': return ref;
      case 'clientContact': return job.clientContact;
      case 'engineer': return sv.engineerSignedName || job.engineerName;
      default: return '';
    }
  };
  const coverLabel = (key) => (key === 'clientContact' ? client.contactLabel
    : key === 'engineer' ? (client.coverLabels.engineer || client.engineerLabel || COVER_FIELDS.engineer)
      : client.coverLabels[key] || COVER_FIELDS[key]);
  const extra = sectionsFor(client, 'survey').flatMap((s) => s.fields).filter((f) => f.type !== 'table');
  const coverRows = [
    ...client.cover.filter((k) => coverLabel(k)).map((k) => [coverLabel(k), coverValue(k) || '']),
    ...extra.map((f) => [f.label, displayValue(f, sv.values?.[f.id], { money: euro })]),
  ];
  if (themed) {
    const bandH = 330;
    doc.rect(0, 0, A4.width, bandH, { fill: primary });
    doc.rect(0, bandH - 70, A4.width, 70, { fill: COLOURS.deep });
    doc.rect(0, bandH, A4.width, 5, { fill: RED });
    if (assets.logo) {
      doc.rect(M, 52, 280, 104, { fill: '#FFFFFF' });
      doc.drawImageFit(doc.addJpeg(assets.logo), M + 12, 60, 256, 88);
    } else doc.text(M, 120, brand.name || '', { size: 26, bold: true, color: '#FFFFFF' });
    for (const [i, t] of wrapText(title.toUpperCase(), 24, W, true).slice(0, 2).entries()) doc.text(M, 210 + i * 27, t, { size: 24, bold: true, color: '#FFFFFF' });
    doc.text(M, 245 + (title.length > 30 ? 27 : 0), wrapText(addrLines.join(', '), 10, W)[0] || '', { size: 10, color: SOFT });
    // key facts on the dark strip
    const facts = [['Date', dotDate(sv.completedAt || sv.startedAt)], [coverLabel('clientRef') || 'Reference', ref], [coverLabel('engineer') || 'Technician', sv.engineerSignedName || job.engineerName || '—']];
    const fw = W / facts.length;
    facts.forEach(([k, v], i) => {
      const x = M + i * fw;
      doc.text(x, bandH - 44, wrapText(k, 7.5, fw - 12, true)[0], { size: 7.5, bold: true, color: SOFT });
      doc.text(x, bandH - 26, wrapText(v || '—', 11, fw - 12, true)[0] || '—', { size: 11, bold: true, color: '#FFFFFF' });
    });
    y = bandH + 36;
    const boxKeys = new Set(['customerName', 'siteAddress']);
    const boxed = client.cover.filter((k) => boxKeys.has(k) && coverLabel(k));
    if (boxed.length) {
      const blocks = boxed.map((k) => ({ label: coverLabel(k), lines: wrapText(coverValue(k) || '—', 11.5, W - 40) }));
      const h = blocks.reduce((a, b) => a + 22 + b.lines.length * 16, 0) + 12;
      doc.rect(M, y, W, h, { fill: C.tint });
      doc.rect(M, y, 5, h, { fill: primary });
      let by = y + 20;
      for (const b of blocks) {
        doc.text(M + 20, by, b.label.toUpperCase(), { size: 7.5, bold: true, color: RED });
        by += 17;
        for (const l of b.lines) { doc.text(M + 20, by, l, { size: 11.5, color: INK }); by += 16; }
        by += 5;
      }
      y += h + 18;
    }
    const shown = new Set(['date', 'clientRef', 'engineer', ...boxed]);
    const rest = coverRows.filter(([label]) => ![...shown].map(coverLabel).includes(label));
    rest.forEach(([label, value], i) => {
      const lines = String(value || '').split('\n').flatMap((v) => wrapText(v, 10, W - 190));
      const h = Math.max(26, 10 + lines.length * 13);
      if (i % 2 === 0) doc.rect(M, y, W, h, { fill: C.tint });
      doc.text(M + 12, y + 16, label, { size: 8.5, bold: true, color: primary });
      lines.forEach((l, j) => doc.text(M + 180, y + 16 + j * 13, l, { size: 10, color: INK }));
      y += h;
    });
  } else if (modern) {
    if (assets.logo) doc.drawImageFit(doc.addJpeg(assets.logo), M, 60, W, 120);
    else doc.text(M, 130, brand.name || '', { size: 26, bold: true, color: primary });
    doc.line(M, 205, M + W, 205, { color: primary, width: 1.6 });
    doc.line(M, 209, M + W, 209, { color: C.accent, width: 1 });
    doc.text(M, 262, title, { size: 16, bold: true, color: C.title });
    y = 284;
    const boxKeys = new Set(['customerName', 'siteAddress']);
    const boxed = client.cover.filter((k) => boxKeys.has(k) && coverLabel(k));
    if (boxed.length) {
      const blocks = boxed.map((k) => ({ label: coverLabel(k), lines: wrapText(coverValue(k) || '—', 11, W - 30) }));
      const h = blocks.reduce((a, b) => a + 22 + b.lines.length * 15, 0) + 14;
      doc.rect(M, y, W, h, { fill: C.tint, stroke: C.grid, lineWidth: 0.6 });
      let by = y + 20;
      for (const b of blocks) {
        doc.text(M + 14, by, b.label, { size: 8, color: primary });
        by += 18;
        for (const l of b.lines) { doc.text(M + 14, by, l, { size: 11, color: INK }); by += 15; }
        by += 4;
      }
      y += h + 14;
    }
    const rest = coverRows.filter(([label]) => !boxed.map(coverLabel).includes(label));
    for (const [label, value] of rest) {
      const lines = wrapText(value || '', 10, W - 180);
      const h = Math.max(22, 8 + lines.length * 13);
      doc.rect(M, y, W, h, { stroke: C.grid, lineWidth: 0.6 });
      doc.line(M + 160, y, M + 160, y + h, { color: C.grid, width: 0.6 });
      doc.text(M + 10, y + 14, label, { size: 8.5, color: primary });
      lines.forEach((l, i) => doc.text(M + 172, y + 14 + i * 13, l, { size: 10, color: INK }));
      y += h;
    }
  } else {
    if (assets.logo) doc.drawImageFit(doc.addJpeg(assets.logo), M + W / 2 - 120, 70, 240, 130);
    else doc.textRight(A4.width / 2 + textWidth(brand.name || '', 26, true) / 2, 140, brand.name || '', { size: 26, bold: true, color: primary });
    const tw = textWidth(title, 13, true);
    doc.text(A4.width / 2 - tw / 2, 290, title, { size: 13, bold: true, color: C.title });
    y = 400;
    for (const [label, value] of coverRows) {
      const lines = String(value || '').split('\n').flatMap((v) => wrapText(v, 11, W - 130));
      doc.text(M + 20, y, label, { size: 11, color: INK });
      lines.forEach((l, i) => doc.text(M + 150, y + i * 14, l, { size: 11, color: INK }));
      y += Math.max(1, lines.length) * 14 + 10;
    }
  }

  // ---------------------------------------------------------------- contents (filled in at the end)
  newPage();
  section('contents');
  const contentsPage = doc.pages.length - 1;

  // ---------------------------------------------------------------- definitions
  if (client.showDefinitions) {
    const defs = definitions(client.ratTerm);
    defs.forEach((d, i) => {
      if (i % 2 === 0) { newPage(); if (i === 0) section('definitions'); }
      if (i === 0) heading('Definitions', 60);
      const img = assets.defImages?.[d.image];
      if (modern) {
        const textW = img ? W * 0.58 : W - 28;
        const lines = wrapText(d.text, 8.5, textW - 10);
        const h = Math.max(lines.length * 12 + 42, img ? 150 : 0);
        doc.rect(M, y, W, h, { fill: C.tint, stroke: C.grid, lineWidth: 0.5 });
        doc.text(M + 14, y + 22, d.title, { size: 10, bold: true, color: primary });
        lines.forEach((l, j) => doc.text(M + 14, y + 40 + j * 12, l, { size: 8.5, color: INK }));
        if (img) doc.drawImageFit(doc.addJpeg(img), M + textW + 14, y + 12, W - textW - 28, h - 24);
        y += h + 22;
      } else {
        doc.text(M, y, d.title, { size: 11, bold: true, color: INK });
        y += 18;
        for (const l of wrapText(d.text, 9, W)) { doc.text(M, y, l, { size: 9, color: INK }); y += 12; }
        y += 10;
        if (img) {
          const im = doc.addJpeg(img);
          const k = Math.min(220 / im.width, 160 / im.height);
          doc.drawImage(im, M + W / 2 - (im.width * k) / 2, y, im.width * k, im.height * k);
          y += im.height * k + 34;
        }
      }
    });
  }

  // ---------------------------------------------------------------- site drawing
  const drawings = assets.drawings || [];
  drawings.forEach((dr, i) => {
    newPage();
    if (i === 0) section('drawing');
    heading(i === 0 ? 'Site drawing' : `Site drawing ${i + 1}`, 300);
    doc.text(M, y - 6, 'This sketch is not to scale and does not represent the exact routing of the drainage system.', { size: 8, bold: !modern, color: modern ? GREY : INK });
    doc.textRight(M + W, bottom + 6, 'Imagery © Google', { size: 6.5, color: GREY });
    y += 10;
    const boxH = bottom - y - (dr.caption ? 20 : 4);
    const { h } = doc.drawImageFit(doc.addJpeg(dr.bytes), M, y, W, boxH);
    y += h + 12;
    if (dr.caption) doc.text(M, y, wrapText(dr.caption, 9, W)[0], { size: 9, color: GREY });
  });

  // ---------------------------------------------------------------- codes, defect summary, works on the day
  newPage();
  section('codes');
  heading('Codes description', 80);
  const cw = W / CODES.length;
  const codeH = modern ? 48 : 30;
  doc.rect(M, y, W, codeH, { stroke: C.grid, lineWidth: 0.5 });
  CODES.forEach(([code, label], i) => {
    const x = M + i * cw;
    if (i) doc.line(x, y, x, y + codeH, { color: C.grid, width: 0.5 });
    doc.text(x + 4, y + (modern ? 16 : 11), code, { size: modern ? 9.5 : 8.5, bold: true, color: modern ? primary : INK });
    wrapText(label, 6.5, cw - 6).forEach((l, j) => doc.text(x + 4, y + (modern ? 32 : 20) + j * 7.5, l, { size: 6.5, color: modern ? GREY : INK }));
  });
  y += codeH + 10;
  const lw = W / LINE_TYPES.length;
  const legH = modern ? 52 : 36;
  doc.rect(M, y, W, legH, { stroke: C.grid, lineWidth: 0.5 });
  LINE_TYPES.forEach((t, i) => {
    const x = M + i * lw;
    if (i) doc.line(x, y, x, y + legH, { color: C.grid, width: 0.5 });
    arrow(x + 10, y + 14, x + lw - 26, y + 14, t.colour, t.dash);
    doc.text(x + 8, y + legH - 10, t.label, { size: 7, color: modern ? GREY : INK });
  });
  y += legH;
  // Symbols stamped on the drawing and photos
  const markH = modern ? 30 : 24;
  const mw = W / 2;
  doc.rect(M, y, W, markH, { stroke: C.grid, lineWidth: 0.5 });
  doc.line(M + mw, y, M + mw, y + markH, { color: C.grid, width: 0.5 });
  MARKS.forEach((m, i) => {
    const cx = M + i * mw + 18;
    const cy = y + markH / 2;
    if (m.id === 'manhole') doc.rect(cx - 6, cy - 6, 12, 12, { fill: m.colour, stroke: INK, lineWidth: 0.6 });
    else doc.polygon(damageStar(cx, cy, 9), { fill: m.colour });
    doc.text(cx + 16, cy + 3, m.label, { size: 7.5, color: modern ? GREY : INK });
  });
  y += markH + 30;

  section('defects');
  heading('Defect summary', 60);
  const cols = client.columns;
  const rows = defectRows(sv.defects, cols);
  const many = cols.length > 9;
  const locW = many ? 56 : modern ? 70 : 52;
  const colW = (W - locW) / Math.max(1, cols.length);
  table([{ label: modern ? 'Location' : '', w: locW, bold: true }, ...cols.map((c) => ({ label: c.label, w: colW }))],
    rows.map((r) => [r.loc, ...r.cells]), { minRows: modern ? 1 : 6, size: modern ? 8 : 7.5, headSize: many ? 6.3 : 7.5 });
  y += 10;

  section('works');
  heading('Works carried out on day of survey', 40);
  bulletList((sv.worksOnDay || []).filter((t) => String(t).trim()).map((t) => ({ text: t })));

  // ---------------------------------------------------------------- findings and recommendations
  const photos = assets.photos || [];
  const { order, numbers } = pictureNumbers(photos, sv.findings, sv.recommendations);
  const items = (list) => (list || []).filter((f) => String(f.text || '').trim())
    .map((f) => ({ lead: String(f.loc || '').trim(), text: [String(f.text).trim(), pictureRef(f.photos, numbers)].filter(Boolean).join(' ') }));
  newPage();
  section('findings');
  heading('Key findings', 40);
  const methods = sv.methodsText?.trim() || methodsSentence(sv.methods);
  bulletList([...(methods ? [{ lead: 'Survey', text: methods }] : []), ...items(sv.findings)], { empty: 'No findings recorded' });
  y += 6;
  section('recommendations');
  heading('Key recommendations', 40);
  bulletList(items(sv.recommendations), { fill: C.green, bar: RED, empty: 'No recommendations' });

  // ---------------------------------------------------------------- defect photos and sign-off
  newPage();
  section('photos');
  const gap = 14;
  const capH = modern ? 22 : 16;
  const imgs = order.map((p) => doc.addJpeg(p.bytes));
  const photoRows = planPhotoRows(imgs.map((im) => ({ w: im.width, h: im.height })), W, gap, themed ? 270 : 280);
  heading(modern ? 'Defect photographs' : 'Defect photos', photoRows.length ? photoRows[0].h + capH + 20 : 40);
  for (const row of photoRows) {
    ensure(row.h + capH + 16);
    row.items.forEach((idx, c) => {
      const p = order[idx];
      const x = M + c * (row.cellW + gap);
      const label = `Picture ${numbers.get(p.id)}`;
      if (themed) {
        doc.rect(x, y, row.cellW, row.h + capH, { fill: C.tint });
        doc.drawImageFit(imgs[idx], x + 6, y + 6, row.cellW - 12, row.h - 6);
        doc.rect(x, y + row.h + 4, 4, capH - 6, { fill: RED });
        doc.text(x + 12, y + row.h + 15, label, { size: 8.5, bold: true, color: RED });
        const lw0 = textWidth(label, 8.5, true) + 8;
        if (p.caption) doc.text(x + 12 + lw0, y + row.h + 15, wrapText(p.caption, 8.5, row.cellW - lw0 - 20)[0], { size: 8.5, color: INK });
      } else if (modern) {
        doc.rect(x, y, row.cellW, row.h + capH, { stroke: C.grid, lineWidth: 0.6 });
        doc.drawImageFit(imgs[idx], x + 6, y + 6, row.cellW - 12, row.h - 6);
        doc.text(x + 8, y + row.h + 14, wrapText([label, p.caption].filter(Boolean).join(' · '), 8, row.cellW - 14, true)[0], { size: 8, bold: true, color: primary });
      } else {
        doc.text(x, y, wrapText([label, p.caption].filter(Boolean).join(' – '), 10, row.cellW, true)[0], { size: 10, bold: true, color: INK });
        doc.drawImageFit(imgs[idx], x, y + 6, row.cellW, row.h - 4);
      }
    });
    y += row.h + capH + 14;
  }
  if (!order.length) { doc.text(M, y, 'No photos.', { size: 10, color: GREY }); y += 24; }

  section('signoff');
  const signers = [{ label: 'Operator signature', name: sv.engineerSignedName || job.engineerName, sig: assets.engineerSignature, at: sv.engineerSignedAt }];
  if (sv.contactSignedName) signers.push({ label: 'Site contact', name: sv.contactSignedName, sig: assets.contactSignature, at: sv.contactSignedAt });
  ensure(modern ? 90 : 60);
  if (modern) {
    const bw = (W - (signers.length - 1) * 12) / signers.length;
    signers.forEach((s, i) => {
      const x = M + i * (bw + 12);
      doc.rect(x, y, bw, 78, { fill: C.tint });
      if (themed) doc.rect(x, y, bw, 3, { fill: primary });
      doc.text(x + 12, y + 18, s.label, { size: 9, bold: true, color: primary });
      doc.text(x + 12, y + 34, s.name || '—', { size: 10, color: INK });
      if (s.at) doc.text(x + 12, y + 48, dotDate(s.at), { size: 8, color: GREY });
      if (s.sig) doc.drawImageFit(doc.addJpeg(s.sig), x + bw - 150, y + 8, 140, 62);
    });
    y += 90;
  } else {
    for (const s of signers) {
      const lead = `${s.label}: `;
      doc.text(M, y + 30, lead, { size: 10, bold: true, color: INK });
      doc.text(M + textWidth(lead, 10, true), y + 30, s.name || '', { size: 10, color: INK });
      if (s.sig) doc.drawImageFit(doc.addJpeg(s.sig), M + textWidth(lead, 10, true) + textWidth(s.name || '', 10) + 20, y, 140, 46);
      y += 56;
    }
  }
  if (job.reviewed?.survey?.by) {
    ensure(20);
    doc.text(M, y + 4, `Reviewed by HQ: ${job.reviewed.survey.by}, ${dotDate(job.reviewed.survey.at)}`, { size: 9, color: modern ? GREY : INK });
    y += 20;
  }

  // ---------------------------------------------------------------- estimate
  const est = estimateTotals(sv.estimate?.items || []);
  if (client.estimate && est.lines.length) {
    newPage();
    section('estimate');
    heading('Estimate', 200);
    const date = sv.completedAt || sv.startedAt;
    const boxH = Math.max(100, 30 + addrLines.length * 13);
    doc.rect(M, y, W, boxH, { fill: C.tint, stroke: C.grid, lineWidth: 0.6 });
    doc.line(M + W / 2, y, M + W / 2, y + boxH, { color: C.grid, width: 0.6 });
    doc.text(M + 12, y + 18, 'ADDRESS', { size: 7, color: primary });
    [job.customerName && client.cover.includes('customerName') ? job.customerName : null, ...addrLines].filter(Boolean)
      .forEach((l, i) => doc.text(M + 12, y + 34 + i * 13, wrapText(l, 9.5, W / 2 - 24)[0], { size: 9.5, color: INK }));
    [['REF', ref], ['DATE', dotDate(date)], ['EXPIRATION DATE', dotDate(addDays(date, client.estimateValidDays))]].forEach(([k, v], i) => {
      doc.text(M + W / 2 + 12, y + 20 + i * 28, k, { size: 7, color: primary });
      doc.text(M + W / 2 + 110, y + 20 + i * 28, v, { size: 9.5, color: INK });
    });
    y += boxH + 18;
    const navy = { headFill: primary, headInk: '#FFFFFF', rowH: 36, size: 8, headSize: 7 };
    table([
      { label: 'PRODUCT', w: 95 }, { label: 'DESCRIPTION', w: W - 95 - 50 - 40 - 60 - 65 }, { label: 'TAX', w: 50 },
      { label: 'QTY', w: 40, align: 'right' }, { label: 'RATE', w: 60, align: 'right' }, { label: 'AMOUNT', w: 65, align: 'right' },
    ], est.lines.map((i) => [i.product, i.description, `${Number(i.vat) || 0}%`, String(Number(i.qty) || 0), money(i.rate), money(lineAmount(i))]), navy);
    ensure(100);
    const tx = M + W - 160;
    [['SUBTOTAL', money(est.net)], ['TAX', money(est.vat)], ['TOTAL', euro(est.gross)]].forEach(([k, v], i) => {
      const last = i === 2;
      doc.rect(tx, y, 160, 26, { fill: last ? primary : C.tint });
      doc.text(tx + 10, y + 16, k, { size: 7.5, bold: true, color: last ? '#FFFFFF' : primary });
      doc.textRight(tx + 150, y + 16, v, { size: 10, bold: true, color: last ? '#FFFFFF' : primary });
      y += 28;
    });
    y += 24;
    heading('VAT summary', 80);
    table([{ label: 'RATE', w: W / 3 }, { label: 'VAT', w: W / 3 }, { label: 'NET', w: W / 3 }],
      est.summary.map((v) => [`VAT @ ${v.rate}%`, money(v.vat), money(v.net)]), { ...navy, rowH: 24 });
    ensure(120);
    y += 6;
    ['Accepted by', 'Accepted', 'Date'].forEach((k, i) => doc.text(M + i * (W / 3), y, k, { size: 8, color: primary }));
    doc.line(M, y + 26, M + W, y + 26, { color: C.grid, width: 0.6 });
    y += 46;
    const pay = String(client.paymentDetails || '').split('\n').map((l) => l.trim()).filter(Boolean);
    if (pay.length) {
      ensure(pay.length * 13 + 30);
      const h = pay.length * 13 + 22;
      doc.rect(M, y, W, h, { fill: C.tint, stroke: C.grid, lineWidth: 0.6 });
      pay.forEach((l, i) => {
        const t = wrapText(l, 8.5, W - 20)[0];
        doc.text(A4.width / 2 - textWidth(t, 8.5) / 2, y + 16 + i * 13, t, { size: 8.5, color: INK });
      });
      y += h;
    }
  }

  // ---------------------------------------------------------------- contents, then page footers
  const pageCount = doc.pages.length;
  const sorted = Object.entries(starts).sort((a, b) => a[1] - b[1]);
  const endOf = (key) => {
    const i = sorted.findIndex(([k]) => k === key);
    const next = sorted.slice(i + 1).find(([, p]) => p > starts[key]);
    return next ? next[1] - 1 : pageCount - 1;
  };
  const pages = (key) => {
    const a = starts[key] + 1;
    const b = ['codes', 'defects', 'works', 'findings', 'recommendations', 'signoff'].includes(key) ? a : endOf(key) + 1;
    return b > a ? `Page ${a}-${b}` : `Page ${a}`;
  };
  const toc = [
    ['cover', 'Cover page'], ['contents', 'Table of contents'], ['definitions', 'Definitions'], ['drawing', 'Property drawing'],
    ['codes', 'Codes description'], ['defects', 'Defect summary'], ['works', 'Works carried out on day of survey'],
    ['findings', 'Key findings'], ['recommendations', 'Key recommendations'], ['photos', modern ? 'Defect photographs' : 'Defect photos'],
    ['signoff', modern ? 'Technician sign-off' : 'Sign off'], ['estimate', 'Estimate'],
  ].filter(([k]) => starts[k] !== undefined);
  doc.page = doc.pages[contentsPage];
  let ty = top;
  if (themed) {
    doc.rect(M, ty - 13, 5, 17, { fill: RED });
    doc.text(M + 14, ty, 'Table of contents', { size: 15, bold: true, color: primary });
    ty += 30;
    toc.forEach(([k, label], i) => {
      if (i % 2 === 0) doc.rect(M, ty, W, 28, { fill: C.tint });
      const n = String(i + 1).padStart(2, '0');
      doc.text(M + 12, ty + 18, n, { size: 10, bold: true, color: RED });
      doc.text(M + 40, ty + 18, label, { size: 10, bold: ['cover', 'definitions', 'findings', 'estimate'].includes(k), color: primary });
      doc.textRight(M + W - 12, ty + 18, pages(k), { size: 9, color: GREY });
      ty += 28;
    });
  } else if (modern) {
    doc.text(M, ty, 'Table of contents', { size: 15, bold: true, color: C.head });
    ty += 34;
    for (const [k, label] of toc) {
      doc.text(M + 8, ty, label, { size: 9.5, bold: ['cover', 'definitions', 'findings', 'estimate'].includes(k), color: primary });
      doc.textRight(M + W - 8, ty, pages(k), { size: 8.5, color: GREY });
      doc.line(M, ty + 10, M + W, ty + 10, { color: tint(primary, 0.8), width: 0.5 });
      ty += 30;
    }
  } else {
    const t = 'Table of contents';
    const tw = textWidth(t, 11, true);
    doc.text(A4.width / 2 - tw / 2, ty, t, { size: 11, bold: true, color: INK });
    doc.line(A4.width / 2 - tw / 2, ty + 2, A4.width / 2 + tw / 2, ty + 2, { color: INK, width: 0.6 });
    ty += 60;
    const right = M + 300;
    for (const [k, label] of toc) {
      const p = pages(k);
      const lw0 = textWidth(label, 10);
      const pwid = textWidth(p, 10);
      const dots = Math.max(3, Math.floor((right - M - 60 - lw0 - pwid - 6) / textWidth('.', 10)));
      doc.text(M + 60, ty, `${label}${'.'.repeat(dots)}${p}`, { size: 10, color: INK });
      ty += 36;
    }
  }

  const footerLine = [brand.name, String(brand.address || '').replace(/\s*\n\s*/g, ', '), brand.phone, brand.email, brand.vatNumber && `VAT ID: ${brand.vatNumber}`].filter(Boolean).join(' | ');
  return doc.build({
    footer: (i, count, d) => {
      const fy = A4.height - 30;
      if (themed) {
        d.rect(0, A4.height - 36, A4.width, 36, { fill: primary });
        d.rect(0, A4.height - 36, A4.width, 2, { fill: RED });
        d.text(M, A4.height - 15, wrapText(footerLine, 6.5, W - 70)[0] || '', { size: 6.5, color: SOFT });
        d.textRight(M + W, A4.height - 15, `Page ${i + 1} of ${count}`, { size: 7.5, bold: true, color: '#FFFFFF' });
      } else if (modern) {
        d.text(M, fy, wrapText(footerLine, 6.5, W - 60)[0] || '', { size: 6.5, color: primary });
        d.textRight(M + W, fy, `Page ${i + 1}`, { size: 6.5, color: primary });
      } else {
        const t = `Page ${i + 1}`;
        d.text(A4.width / 2 - textWidth(t, 8) / 2, fy, t, { size: 8, color: GREY });
      }
    },
  });
}

export function inspectionFileName(job) {
  const ref = job.clientRef || job.survey?.ref || job.ref;
  const who = String(job.siteAddress || job.customerName || 'site').split(/\n|,/)[0].replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `SurveyInspection-${String(ref).replace(/[^\p{L}\p{N}-]+/gu, '')}-${who || 'site'}.pdf`;
}
