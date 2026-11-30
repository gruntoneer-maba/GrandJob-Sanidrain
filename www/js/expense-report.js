// Expense report PDF: summary table with every receipt's reference number,
// totals (incl. what the company owes the engineer), then one page per receipt
// with its photos. Pure function, unit-tested in Node.
import { PdfDoc, A4, wrapText, textWidth } from './pdf.js';
import { formatMoney } from './settings.js';
import { expenseTotals, period, paidByLabel, isReimbursable } from './expenses.js';
import { formatDate, formatDateTime } from './report.js';
import { COLOURS } from './brand.js';

const C = { green: COLOURS.primary, amber: COLOURS.accent, ink: '#1F2933', grey: '#6B7280', rule: '#D9DEE3', head: COLOURS.tint, panel: '#F4F6F8' };
const M = 36;
const W = A4.width - M * 2;
const BOTTOM = A4.height - 54;

const shortDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-IE', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

/**
 * @param report {ref, engineerName, createdAt, note?}
 * @param expenses list of expense records (sorted by date)
 * @param assets {company, logo?: Uint8Array, receipts: {[expenseId]: Uint8Array[]}}
 */
export function buildExpenseReport(report, expenses, assets) {
  const company = assets.company || {};
  const money = (n) => formatMoney(n, company.currency || 'EUR');
  const t = expenseTotals(expenses);
  const p = period(expenses);
  const doc = new PdfDoc({ title: `Expense report ${report.ref}`, author: company.name || 'GrandJob Sanidrain' });
  let y = 0;

  const header = (first) => {
    doc.addPage();
    doc.rect(0, 0, A4.width, 6, { fill: C.green });
    if (!first) {
      doc.text(M, 30, `Expense report ${report.ref}`, { size: 10, bold: true, color: C.ink });
      doc.textRight(A4.width - M, 30, report.engineerName, { size: 9, color: C.grey });
      doc.line(M, 38, A4.width - M, 38, { color: C.rule });
      y = 58;
      return;
    }
    let x = M;
    if (assets.logo) {
      const { w } = doc.drawImageFit(doc.addJpeg(assets.logo), M, 20, 130, 52, { align: 'left' });
      x = M + w + 14;
    }
    doc.text(x, 40, company.name || '', { size: 13, bold: true, color: C.ink });
    doc.textRight(A4.width - M, 38, 'EXPENSE REPORT', { size: 16, bold: true, color: C.green });
    doc.textRight(A4.width - M, 54, report.ref, { size: 10, bold: true, color: C.ink });
    y = 92;
    doc.rect(M, y, W, 2, { fill: C.amber });
    y += 20;
    const info = [
      ['Engineer', report.engineerName],
      ['Period', p.from ? `${shortDate(p.from)} to ${shortDate(p.to)}` : '—'],
      ['Receipts', String(t.count)],
      ['Submitted', formatDateTime(report.createdAt)],
    ];
    const colW = W / 4;
    let rows = 1;
    info.forEach(([label, value], i) => {
      doc.text(M + i * colW, y, label, { size: 8, bold: true, color: C.grey });
      const lines = wrapText(value, 10, colW - 8).slice(0, 2);
      rows = Math.max(rows, lines.length);
      lines.forEach((l, li) => doc.text(M + i * colW, y + 14 + li * 12, l, { size: 10, color: C.ink }));
    });
    y += 24 + rows * 12;
    if (report.note) {
      for (const l of wrapText(report.note, 9.5, W)) { doc.text(M, y, l, { size: 9.5, color: C.ink }); y += 13; }
      y += 6;
    }
  };

  // ---------- summary table
  const cols = [
    { label: 'Ref', w: 92 },
    { label: 'Date', w: 66 },
    { label: 'Supplier / details', w: W - 92 - 66 - 92 - 62 - 50 - 64 },
    { label: 'Category', w: 92 },
    { label: 'Paid by', w: 62 },
    { label: 'VAT', w: 50, align: 'right' },
    { label: 'Total', w: 64, align: 'right' },
  ];
  const pad = 5;
  const drawHead = () => {
    doc.rect(M, y, W, 18, { fill: C.head });
    let x = M;
    for (const c of cols) {
      if (c.align === 'right') doc.textRight(x + c.w - pad, y + 12.5, c.label, { size: 8, bold: true, color: C.ink });
      else doc.text(x + pad, y + 12.5, c.label, { size: 8, bold: true, color: C.ink });
      x += c.w;
    }
    y += 18;
  };

  header(true);
  drawHead();
  for (const e of expenses) {
    const cells = [
      [e.ref], [shortDate(e.date)],
      wrapText([e.supplier, e.jobRef ? `Job ${e.jobRef}` : '', e.note].filter(Boolean).join(' · ') || '—', 8.5, cols[2].w - pad * 2),
      wrapText(e.category || 'Other', 8.5, cols[3].w - pad * 2),
      wrapText(paidByLabel(e.paidBy), 8.5, cols[4].w - pad * 2),
      [e.vat ? money(e.vat) : '—'], [money(e.total)],
    ];
    const lines = Math.max(...cells.map((c) => c.length));
    const h = 8 + lines * 11;
    if (y + h > BOTTOM) { header(false); drawHead(); }
    let x = M;
    cells.forEach((c, i) => {
      const col = cols[i];
      c.forEach((line, li) => {
        const ty = y + 13 + li * 11;
        const opts = { size: 8.5, color: C.ink, bold: i === 0 };
        if (col.align === 'right') doc.textRight(x + col.w - pad, ty, line, opts);
        else doc.text(x + pad, ty, line, opts);
      });
      x += col.w;
    });
    y += h;
    doc.line(M, y, M + W, y, { color: C.rule, width: 0.5 });
  }

  // ---------- totals
  const totals = [
    ['Total VAT', money(t.vat), false],
    ['Total spent', money(t.total), true],
    ['Paid by company card / account', money(t.companyPaid), false],
    ['To reimburse to the engineer', money(t.reimburse), true],
  ];
  if (y + totals.length * 16 + 20 > BOTTOM) header(false);
  y += 8;
  for (const [label, value, bold] of totals) {
    y += 15;
    doc.textRight(M + W - 80, y, label, { size: 9.5, bold, color: bold ? C.ink : C.grey });
    doc.textRight(M + W - pad, y, value, { size: 9.5, bold, color: C.ink });
  }
  y += 22;

  // ---------- by category
  const cats = Object.entries(t.byCategory).sort((a, b) => b[1] - a[1]);
  if (cats.length > 1) {
    if (y + 30 + cats.length * 14 > BOTTOM) header(false);
    doc.text(M, y, 'By category', { size: 10, bold: true, color: C.green });
    doc.line(M, y + 5, M + 240, y + 5, { color: C.rule });
    y += 20;
    for (const [cat, amount] of cats) {
      doc.text(M, y, cat, { size: 9, color: C.ink });
      doc.textRight(M + 240, y, money(amount), { size: 9, color: C.ink });
      y += 14;
    }
  }

  // ---------- one page per receipt
  for (const e of expenses) {
    const imgs = assets.receipts?.[e.id] || [];
    doc.addPage();
    doc.rect(0, 0, A4.width, 6, { fill: C.green });
    doc.text(M, 34, e.ref, { size: 16, bold: true, color: C.green });
    doc.textRight(A4.width - M, 34, money(e.total), { size: 16, bold: true, color: C.ink });
    const detail = [shortDate(e.date), e.supplier, e.category, paidByLabel(e.paidBy),
      e.vat ? `VAT ${money(e.vat)}` : '', e.jobRef ? `Job ${e.jobRef}` : '', isReimbursable(e) ? 'To reimburse' : 'Company paid']
      .filter(Boolean).join(' · ');
    let dy = 52;
    for (const l of wrapText(detail, 9.5, W).slice(0, 2)) { doc.text(M, dy, l, { size: 9.5, color: C.grey }); dy += 13; }
    if (e.note) { for (const l of wrapText(e.note, 9.5, W).slice(0, 3)) { doc.text(M, dy, l, { size: 9.5, color: C.ink }); dy += 13; } }
    const top = dy + 8;
    const areaH = BOTTOM - top - 4;
    if (!imgs.length) {
      doc.rect(M, top, W, 80, { fill: C.panel });
      doc.text(M + 14, top + 44, 'No receipt photo attached.', { size: 11, color: C.grey });
      continue;
    }
    // Up to two photos side by side per page; more go on extra pages.
    for (let i = 0; i < imgs.length; i += 2) {
      if (i > 0) {
        doc.addPage();
        doc.rect(0, 0, A4.width, 6, { fill: C.green });
        doc.text(M, 34, `${e.ref} (continued)`, { size: 12, bold: true, color: C.green });
      }
      const pair = imgs.slice(i, i + 2);
      const t0 = i > 0 ? 50 : top;
      const h = i > 0 ? BOTTOM - 54 : areaH;
      const cw = pair.length === 1 ? W : (W - 12) / 2;
      pair.forEach((bytes, k) => {
        doc.drawImageFit(doc.addJpeg(bytes), M + k * (cw + 12), t0, cw, h);
      });
    }
  }

  return doc.build({
    footer: (i, count, d) => {
      const fy = A4.height - 26;
      d.line(M, fy - 12, A4.width - M, fy - 12, { color: C.rule });
      d.text(M, fy, `${company.name ? `${company.name} · ` : ''}${report.ref} · ${report.engineerName} · made with GrandJob Sanidrain`, { size: 7.5, color: C.grey });
      const right = `Page ${i + 1} of ${count}`;
      d.text(A4.width - M - textWidth(right, 7.5), fy, right, { size: 7.5, color: C.grey });
    },
  });
}

export const expenseReportFileName = (report) => `ExpenseReport-${report.ref}.pdf`;
export { formatDate };
