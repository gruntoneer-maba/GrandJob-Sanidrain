// Materials on a job: totals, and taking used items out of stock.

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function lineTotal(line) {
  return round2((Number(line.qty) || 0) * (Number(line.unitPrice) || 0));
}

/** Totals for the chargeable lines. vatRate is a percentage (e.g. 13.5). */
export function materialTotals(lines = [], vatRate = 0) {
  const chargeable = lines.filter((l) => l.chargeable);
  const net = round2(chargeable.reduce((s, l) => s + lineTotal(l), 0));
  const rate = Number(vatRate) || 0;
  const vat = round2((net * rate) / 100);
  return { net, vatRate: rate, vat, gross: round2(net + vat), chargeableCount: chargeable.length, freeCount: lines.length - chargeable.length };
}

/**
 * Take a signed job's catalogue items out of stock (once).
 * `moveStock(materialId, delta, info)` is db.moveStock.
 */
export async function applyStockForJob(job, moveStock, location = 'warehouse') {
  if (job.stockApplied) return [];
  const changed = [];
  for (const line of job.materials || []) {
    const qty = Number(line.qty) || 0;
    if (!line.materialId || qty <= 0) continue;
    const m = await moveStock(line.materialId, -qty, { reason: 'job', jobId: job.id, note: job.ref, location, by: job.engineerSignedName || job.engineerName });
    if (m) changed.push(m);
  }
  job.stockApplied = true;
  return changed;
}

export function isLowStock(m) {
  return m.trackStock !== false && m.lowStock !== '' && m.lowStock !== null && m.lowStock !== undefined
    && Number(m.stock) <= Number(m.lowStock);
}

/** Custom field values shown on the report for a line, e.g. "Part no. 123 · Supplier: X". */
export function reportDetails(line, fields = []) {
  return fields
    .filter((f) => f.showOnReport && line.custom && line.custom[f.id] !== undefined && line.custom[f.id] !== '')
    .map((f) => {
      const v = line.custom[f.id];
      return `${f.label}: ${f.type === 'yesno' ? (v ? 'Yes' : 'No') : v}`;
    })
    .join(' · ');
}

export function newFieldId(label) {
  const base = String(label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'field';
  return `${base}_${[...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(36)).join('').slice(0, 4)}`;
}
