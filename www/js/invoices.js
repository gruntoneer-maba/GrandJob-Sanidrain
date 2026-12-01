// Invoices and quotes, made from a job (its chargeable materials) or a survey
// (its estimate). Sanidrain is always the issuer. On Sanidrain's own jobs the
// customer is billed; on a client company's job the client company is billed.
// Kept on the device that made them (with their own numbering) and in backups.

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const STATUS = {
  invoice: { draft: 'Draft', sent: 'Sent', paid: 'Paid', void: 'Cancelled' },
  quote: { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined', void: 'Cancelled' },
};

export const DEFAULT_INVOICING = {
  invoicePrefix: 'SD-INV-',
  quotePrefix: 'SD-Q-',
  paymentDays: 30,
  quoteDays: 30,
  accountName: '',
  bank: '',
  iban: '',
  bic: '',
  footer: 'Thank you for your business.',
};

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (date, n) => { const d = new Date(`${String(date).slice(0, 10)}T12:00:00`); d.setDate(d.getDate() + Number(n || 0)); return iso(d); };

/** Totals, with VAT worked out per rate (13.5% and 23% can be on one invoice). */
export function invoiceTotals(lines = []) {
  const byRate = new Map();
  for (const l of lines) {
    const net = r2((Number(l.qty) || 0) * (Number(l.rate) || 0));
    const rate = Number(l.vat) || 0;
    const v = byRate.get(rate) || { rate, net: 0, vat: 0 };
    v.net = r2(v.net + net);
    byRate.set(rate, v);
  }
  const summary = [...byRate.values()].sort((a, b) => a.rate - b.rate).map((v) => ({ ...v, vat: r2((v.net * v.rate) / 100) }));
  const net = r2(summary.reduce((a, v) => a + v.net, 0));
  const vat = r2(summary.reduce((a, v) => a + v.vat, 0));
  return { summary, net, vat, gross: r2(net + vat) };
}

/** Who is billed: the customer on Sanidrain's own jobs, otherwise the client company. */
export function billToFor(job, client) {
  if (!client || client.self) {
    return { name: job.customerName || '', address: job.siteAddress || '', email: job.customerEmail || '', phone: job.customerPhone || '' };
  }
  return { name: client.name || '', address: client.address || '', email: client.email || (client.reportTo || '').split(/[,;\s]+/)[0] || '', phone: client.phone || '' };
}

/** Lines from a job's chargeable materials. */
export function linesFromJob(job, vatRate = 13.5) {
  return (job.materials || []).filter((m) => m.chargeable && Number(m.qty)).map((m) => ({
    id: uid(), description: m.name, qty: Number(m.qty) || 0, unit: m.unit || 'each', rate: Number(m.unitPrice) || 0, vat: Number(vatRate) || 0,
  }));
}

/** Lines from a survey's estimate (product + description, qty, rate, VAT). */
export function linesFromEstimate(sv) {
  return (sv?.estimate?.items || []).filter((i) => i && (i.product || i.description || Number(i.rate))).map((i) => ({
    id: uid(), description: [i.product, i.description].filter(Boolean).join(': '), qty: Number(i.qty) || 1, unit: i.unit || 'each', rate: Number(i.rate) || 0, vat: Number(i.vat) || 0,
  }));
}

export function newDocument({ kind = 'invoice', job, client, company, settings = DEFAULT_INVOICING, number, today = iso(new Date()) }) {
  const lines = kind === 'quote' && job.survey?.estimate?.items?.length ? linesFromEstimate(job.survey) : linesFromJob(job, company?.vatRate);
  const site = String(job.siteAddress || '').split('\n')[0];
  return {
    id: uid(), kind, number, status: 'draft', jobId: job.id, clientId: job.clientId || '',
    date: today,
    due: addDays(today, kind === 'quote' ? settings.quoteDays : settings.paymentDays),
    billTo: billToFor(job, client),
    reference: [job.jobTitle, site && `Site: ${site}`, job.clientRef && `${client?.refLabel || 'Client ref'} ${job.clientRef}`, `Job ${job.ref}`].filter(Boolean).join('\n'),
    lines: lines.length ? lines : [{ id: uid(), description: job.jobTitle || 'Works carried out', qty: 1, unit: 'each', rate: 0, vat: Number(company?.vatRate) || 0 }],
    notes: '',
    currency: company?.currency || 'EUR',
    createdAt: new Date().toISOString(),
  };
}

export const docTitle = (d) => (d.kind === 'quote' ? 'Quote' : 'Invoice');
export const docFileName = (d) => `${docTitle(d)}-${String(d.number).replace(/[^\w.-]+/g, '-')}.pdf`;
export const formatNumber = (prefix, n) => `${prefix || ''}${new Date().getFullYear()}-${String(n).padStart(4, '0')}`;
