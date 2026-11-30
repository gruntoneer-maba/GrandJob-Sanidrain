// Engineer expenses: reference numbers, categories, totals.

export const CATEGORIES = [
  'Fuel', 'Materials and parts', 'Tools and equipment', 'Parking and tolls', 'Public transport and taxis',
  'Meals and subsistence', 'Accommodation', 'Phone and internet', 'Vehicle repairs and servicing',
  'Workwear and PPE', 'Training and certification', 'Office supplies', 'Other',
];

export const PAID_BY = [
  { id: 'personal', label: 'My own card', reimburse: true },
  { id: 'cash', label: 'Cash', reimburse: true },
  { id: 'company', label: 'Company card', reimburse: false },
  { id: 'account', label: 'Company account (on credit)', reimburse: false },
];

export const paidByLabel = (id) => PAID_BY.find((p) => p.id === id)?.label || id || '—';
export const isReimbursable = (e) => PAID_BY.find((p) => p.id === e.paidBy)?.reimburse ?? true;

/** "Seán Murphy" → "SM", "Ciara" → "CI". */
export function initials(name) {
  const parts = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z\s-]/g, ' ').split(/[\s-]+/).filter(Boolean);
  if (!parts.length) return 'XX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase().padEnd(2, 'X');
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** EXP-SM-26-0007 : engineer initials, year, running number for that engineer. */
export function expenseRef(engineerName, n, date = new Date()) {
  return `EXP-${initials(engineerName)}-${String(date.getFullYear()).slice(2)}-${String(n).padStart(4, '0')}`;
}

/** EXR-SM-26-003 : expense report reference. */
export function reportRef(engineerName, n, date = new Date()) {
  return `EXR-${initials(engineerName)}-${String(date.getFullYear()).slice(2)}-${String(n).padStart(3, '0')}`;
}

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function expenseTotals(list) {
  const total = r2(list.reduce((s, e) => s + (Number(e.total) || 0), 0));
  const vat = r2(list.reduce((s, e) => s + (Number(e.vat) || 0), 0));
  const reimburse = r2(list.filter(isReimbursable).reduce((s, e) => s + (Number(e.total) || 0), 0));
  const byCategory = {};
  for (const e of list) byCategory[e.category || 'Other'] = r2((byCategory[e.category || 'Other'] || 0) + (Number(e.total) || 0));
  return { count: list.length, total, vat, net: r2(total - vat), reimburse, companyPaid: r2(total - reimburse), byCategory };
}

/** Oldest and newest receipt dates, for the report period. */
export function period(list) {
  const dates = list.map((e) => e.date).filter(Boolean).sort();
  return { from: dates[0] || null, to: dates[dates.length - 1] || null };
}
