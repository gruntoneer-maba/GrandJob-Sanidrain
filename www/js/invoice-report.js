// Invoice / quote PDF, in Sanidrain's own style (Sanidrain is always the issuer).
import { ReportWriter, M, W, formatDate } from './report-kit.js';
import { invoiceTotals, docTitle } from './invoices.js';
import { formatMoney } from './settings.js';
import { APP_TITLE } from './brand.js';

/**
 * @param d        the invoice or quote
 * @param assets   { company, logo (JPEG bytes), invoicing (bank details, footer) }
 */
export function buildInvoicePdf(d, { company, logo, invoicing = {} }) {
  const money = (n) => formatMoney(n, d.currency || company.currency);
  const quote = d.kind === 'quote';
  const r = new ReportWriter({
    title: docTitle(d),
    docTitle: `${docTitle(d)} ${d.number}`,
    ref: d.number,
    date: d.date,
    brand: { ...company },
    logo,
    rightLines: [quote ? `Valid until ${formatDate(d.due)}` : `Due ${formatDate(d.due)}`],
    footer: [company.name, company.vatNumber && `VAT ${company.vatNumber}`, company.regNumber && `Reg ${company.regNumber}`].filter(Boolean).join(' · '),
    theme: 'sanidrain',
    producer: APP_TITLE,
  });

  const b = d.billTo || {};
  r.twoColumns(quote ? 'Quote for' : 'Bill to', [
    b.name && ['Name', b.name], b.address && ['Address', b.address], b.email && ['Email', b.email], b.phone && ['Phone', b.phone],
  ], quote ? 'Quote details' : 'Invoice details', [
    [quote ? 'Quote no.' : 'Invoice no.', d.number],
    ['Date', formatDate(d.date)],
    [quote ? 'Valid until' : 'Payment due', formatDate(d.due)],
    d.reference && ['For', d.reference],
  ]);

  const t = invoiceTotals(d.lines);
  const qtyW = 46;
  const rateW = 78;
  const vatW = 50;
  const amtW = 86;
  r.heading(quote ? 'Quoted works' : 'Charges');
  r.table([
    { label: 'Description', w: W - qtyW - rateW - vatW - amtW },
    { label: 'Qty', w: qtyW, align: 'right' },
    { label: 'Unit price', w: rateW, align: 'right' },
    { label: 'VAT', w: vatW, align: 'right' },
    { label: 'Amount', w: amtW, align: 'right' },
  ], d.lines.map((l) => [
    { text: l.description || '—', sub: l.unit && l.unit !== 'each' ? `per ${l.unit}` : '' },
    String(Number(l.qty) || 0), money(l.rate), `${Number(l.vat) || 0}%`, money((Number(l.qty) || 0) * (Number(l.rate) || 0)),
  ]), {
    footer: [
      ['Subtotal', money(t.net)],
      ...t.summary.filter((v) => v.net).map((v) => [`VAT ${v.rate}%`, money(v.vat)]),
      [quote ? 'Total quoted' : 'Total due', money(t.gross), true],
    ],
  });

  if (d.notes) {
    r.heading('Notes');
    r.paragraph(d.notes);
  }
  if (!quote && (invoicing.iban || invoicing.bank)) {
    r.heading('How to pay');
    r.grid([
      invoicing.accountName && ['Account name', invoicing.accountName],
      invoicing.bank && ['Bank', invoicing.bank],
      invoicing.iban && ['IBAN', invoicing.iban],
      invoicing.bic && ['BIC', invoicing.bic],
      ['Reference', d.number],
      ['Terms', `Payment within ${invoicing.paymentDays || 30} days of the invoice date`],
    ].filter(Boolean));
  }
  if (quote) r.paragraph(`This quote is valid until ${formatDate(d.due)}. To accept it, reply to this email or call ${company.phone || 'us'}.`, { size: 9.5 });
  if (invoicing.footer) r.paragraph(invoicing.footer, { size: 9, color: '#5A6B82' });
  return r.build();
}

export { M };
