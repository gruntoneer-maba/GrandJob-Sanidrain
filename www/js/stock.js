// Stock per location. Every stock change is a movement line; the stock at a
// location is the sum of its movements. Nothing is ever overwritten, which is
// what lets several devices share stock through a common folder.

export const WAREHOUSE = 'warehouse';
export const vanId = (engineerId) => `van:${engineerId}`;

export function locations(engineers = [], { warehouseName = 'Warehouse / HQ' } = {}) {
  return [
    { id: WAREHOUSE, name: warehouseName },
    ...engineers.map((e) => ({ id: vanId(e.id), name: `${e.name}’s van`, engineerId: e.id })),
  ];
}

export const locationName = (id, engineers = []) => locations(engineers).find((l) => l.id === id)?.name
  || (String(id).startsWith('van:') ? 'Van (engineer removed)' : 'Warehouse / HQ');

const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

/**
 * Sum movements into stock levels.
 * @returns {Map<string, {total: number, byLoc: Object<string, number>}>}
 */
export function computeStock(movements) {
  const out = new Map();
  for (const mv of movements) {
    let s = out.get(mv.materialId);
    if (!s) { s = { total: 0, byLoc: {} }; out.set(mv.materialId, s); }
    const loc = mv.location || WAREHOUSE;
    s.total = r3(s.total + (Number(mv.delta) || 0));
    s.byLoc[loc] = r3((s.byLoc[loc] || 0) + (Number(mv.delta) || 0));
  }
  return out;
}

/** Where a job's materials come out of. */
export function jobLocation(job, stockSettings) {
  return stockSettings?.mode === 'locations' && job.engineerId ? vanId(job.engineerId) : WAREHOUSE;
}

/** Movements for moving stock between two locations (same transfer id). */
export function transferMoves({ materialId, qty, from, to, transferId, note = '', requestId = null }) {
  const q = Number(qty) || 0;
  return [
    { materialId, delta: -q, location: from, reason: 'transfer', transferId, requestId, note },
    { materialId, delta: q, location: to, reason: 'transfer', transferId, requestId, note },
  ];
}

export const REQUEST_STATUS = { requested: 'Waiting for HQ', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' };
