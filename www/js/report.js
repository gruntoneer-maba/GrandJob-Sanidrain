// Job report PDF, in the layout of the client company the job is for: its logo
// and details at the top (or Sanidrain's for Sanidrain's own customers), the
// customer and job details, the site survey it followed, work carried out, the
// client's form sections, materials, before/after photos, terms and sign-off.
// Pure function (no DOM) so it is unit-tested in Node.
import { ReportWriter, W, formatDateTime, formatDate } from './report-kit.js';
import { lineTotal, materialTotals, reportDetails } from './materials.js';
import { formatMoney } from './settings.js';
import { normaliseClient, branding } from './clients.js';
import { sectionsFor } from './forms.js';
import { APP_TITLE } from './brand.js';
import { recommendationLines } from './inspection.js';

export { formatDateTime, formatDate };

function fmtQty(q) {
  const n = Number(q) || 0;
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

/**
 * @param job     local job record
 * @param assets  { company, client?, terms (text), fields (material fields),
 *                  logo?: Uint8Array JPEG (client's or company's), contractorLogo?,
 *                  photos: {kind, caption, takenAt, bytes}[],
 *                  customerSignature?, engineerSignature?: Uint8Array JPEG, generatedAt? }
 * @returns {Uint8Array} PDF bytes
 */
export function buildJobReport(job, assets) {
  const company = assets.company || {};
  const client = normaliseClient(assets.client || { id: 'sanidrain' });
  const brand = branding(client, company);
  const money = (n) => formatMoney(n, company.currency || 'EUR');
  const r = new ReportWriter({
    title: client.jobTitle || 'Job report',
    docTitle: `${client.jobTitle || 'Job report'} ${job.ref}`,
    ref: job.ref,
    date: job.completedAt || job.customerSignedAt,
    brand,
    logo: assets.logo,
    contractorLogo: assets.contractorLogo,
    rightLines: [job.clientRef && `${client.refLabel}: ${job.clientRef}`, job.survey?.ref && `Site survey ${job.survey.ref}`],
    // Client reports are white-label unless the client shows Sanidrain as the contractor.
    footer: `${brand.name ? `${brand.name} · ` : ''}Ref ${job.ref} · Generated ${formatDateTime(assets.generatedAt || new Date().toISOString())} with ${client.self || client.showContractor ? APP_TITLE : 'GrandJob'}`,
    producer: client.self || client.showContractor ? APP_TITLE : 'GrandJob',
    theme: client.self ? 'sanidrain' : '',
  });

  r.twoColumns('Customer', [
    ['Name', job.customerName],
    ['Site address', job.siteAddress],
    job.siteContact && ['Site contact', [job.siteContact, job.siteContactPhone].filter(Boolean).join(', ')],
    ['Phone', job.customerPhone],
    ['Email', job.customerEmail],
  ], 'Job', [
    ['Job', job.jobTitle],
    !client.self && ['Client', client.name],
    ['Engineer', job.engineerSignedName || job.engineerName],
    ['Started', formatDateTime(job.startedAt)],
    ['Completed', formatDateTime(job.completedAt || job.customerSignedAt)],
  ]);

  const sv = job.survey;
  if (sv?.completedAt) {
    r.heading('Site survey', 40);
    r.grid([
      ['Survey', `${job.clientRef || sv.ref} · ${formatDate(sv.completedAt)}${sv.engineerName ? ` · ${sv.engineerName}` : ''}`],
      recommendationLines(sv).length ? ['Key recommendations', recommendationLines(sv).join('\n'), 'full'] : null,
    ].filter(Boolean));
  }

  r.heading('Work carried out');
  r.paragraph(job.workDone);
  if (job.notes && job.notes.trim()) {
    r.heading('Notes and recommendations');
    r.paragraph(job.notes);
  }

  r.formSections(assets.sections || sectionsFor(client, 'job'), job.values || {}, { money });

  // Materials
  const lines = job.materials || [];
  const fields = assets.fields || [];
  if (client.showPrices) {
    const chargeable = lines.filter((l) => l.chargeable);
    const free = lines.filter((l) => !l.chargeable);
    if (chargeable.length) {
      r.heading('Chargeable materials', 64);
      const t = materialTotals(lines, company.vatRate);
      const foot = t.vatRate
        ? [['Subtotal', money(t.net), false], [`VAT ${t.vatRate}%`, money(t.vat), false], ['Total', money(t.gross), true]]
        : [['Total', money(t.net), true]];
      r.table(
        [
          { label: 'Item', w: W - 55 - 55 - 80 - 85 },
          { label: 'Qty', w: 55, align: 'right' },
          { label: 'Unit', w: 55 },
          { label: 'Unit price', w: 80, align: 'right' },
          { label: 'Amount', w: 85, align: 'right' },
        ],
        chargeable.map((l) => [{ text: l.name, sub: reportDetails(l, fields) }, fmtQty(l.qty), l.unit || '', money(l.unitPrice), money(lineTotal(l))]),
        { footer: foot },
      );
    }
    if (free.length) {
      r.heading('Non-chargeable materials', 64);
      r.table(
        [{ label: 'Item (supplied at no charge)', w: W - 140 }, { label: 'Qty', w: 70, align: 'right' }, { label: 'Unit', w: 70 }],
        free.map((l) => [{ text: l.name, sub: reportDetails(l, fields) }, fmtQty(l.qty), l.unit || '']),
      );
    }
  } else if (lines.length) {
    r.heading('Materials used', 64);
    r.table(
      [{ label: 'Item', w: W - 140 }, { label: 'Qty', w: 70, align: 'right' }, { label: 'Unit', w: 70 }],
      lines.map((l) => [{ text: l.name, sub: reportDetails(l, fields) }, fmtQty(l.qty), l.unit || '']),
    );
  }

  for (const kind of ['before', 'after']) {
    r.photos(kind === 'before' ? 'Before photos' : 'After photos', (assets.photos || []).filter((p) => p.kind === kind));
  }

  const terms = (assets.terms || '').trim();
  if (terms) {
    r.heading('Terms and conditions', 40);
    r.paragraph(terms, { size: 8.5, color: '#3D4650', lead: 1.35 });
  }

  const decl = (job.customerSatisfied
    ? 'The customer confirms the work described above has been completed to their satisfaction.'
    : 'The customer confirms the work described above has been carried out.')
    + (terms && job.termsAccepted ? ' The customer has read and accepted the terms and conditions.' : '');
  r.signatures('Sign-off', decl, [
    { title: 'Customer', name: job.customerSignedName, at: job.customerSignedAt, signature: assets.customerSignature },
    { title: 'Engineer', name: job.engineerSignedName || job.engineerName, at: job.engineerSignedAt, signature: assets.engineerSignature },
  ]);
  if (job.reviewed?.job?.by) r.paragraph(`Reviewed by HQ: ${job.reviewed.job.by}, ${formatDateTime(job.reviewed.job.at)}`, { size: 9, color: '#3D4650' });
  return r.build();
}

const slug = (s) => String(s || '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40);

export function reportFileName(job) {
  return `JobReport-${job.ref}-${slug(job.customerName || job.siteAddress) || 'job'}.pdf`;
}
