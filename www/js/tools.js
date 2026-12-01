// Tool register: jetters, CCTV cameras, locators, ladders… and who has each one.
// Tools are shared records (see db.putShared), so with stock sync on, HQ and
// every engineer see the same register, and every change is kept as history.
import { WAREHOUSE, vanId } from './stock.js';

export const TOOL_KINDS = [
  'Jetter', 'CCTV camera', 'Drain locator / sonde', 'Rods', 'Vacuum / tanker', 'Pump', 'Gas detector',
  'Ladder', 'Power tool', 'PPE', 'Pest control kit', 'Other',
];

export const TOOL_STATUS = {
  ok: 'In use',
  repair: 'Needs repair',
  missing: 'Missing',
  retired: 'Retired',
};

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function newTool(fields = {}) {
  return {
    id: uid(), name: '', kind: 'Other', serial: '', assetTag: '', holder: WAREHOUSE, status: 'ok',
    serviceDue: '', notes: '', checkedAt: null, checkedBy: '', lastUsedAt: null, lastJobRef: '', ...fields,
  };
}

export function holderName(holder, engineers = []) {
  if (!holder || holder === WAREHOUSE) return 'HQ / warehouse';
  const id = String(holder).replace(/^van:/, '');
  const e = engineers.find((x) => x.id === id);
  return e ? e.name : 'A former engineer';
}

export const holderOptions = (engineers = []) => [[WAREHOUSE, 'HQ / warehouse'], ...engineers.map((e) => [vanId(e.id), e.name])];

/** Tools grouped by who holds them, HQ first. Retired tools last. */
export function groupByHolder(tools, engineers = []) {
  const groups = new Map();
  for (const t of [...tools].sort((a, b) => a.name.localeCompare(b.name))) {
    const key = t.status === 'retired' ? 'retired' : (t.holder || WAREHOUSE);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const order = [WAREHOUSE, ...engineers.map((e) => vanId(e.id))];
  return [...groups.entries()]
    .sort(([a], [b]) => (a === 'retired') - (b === 'retired') || (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .map(([key, list]) => ({ key, name: key === 'retired' ? 'Retired' : holderName(key, engineers), tools: list }));
}

/** Tools that need attention: service due within `days`, needing repair, or missing. */
export function toolWarnings(tools, today = new Date(), days = 14) {
  const soon = new Date(today.getTime() + days * 864e5).toISOString().slice(0, 10);
  return tools.filter((t) => t.status !== 'retired' && (t.status === 'repair' || t.status === 'missing' || (t.serviceDue && t.serviceDue <= soon)));
}

/** One line of a tool's history, comparing a version with the one before it. */
export function describeChange(prev, cur, engineers = []) {
  if (!prev) return `Added${cur.holder ? `, with ${holderName(cur.holder, engineers)}` : ''}`;
  const out = [];
  if (prev.holder !== cur.holder) out.push(`moved to ${holderName(cur.holder, engineers)}`);
  if (prev.status !== cur.status) out.push(`marked ${TOOL_STATUS[cur.status]?.toLowerCase() || cur.status}`);
  if (cur.checkedAt && prev.checkedAt !== cur.checkedAt) out.push('checked');
  if (cur.lastJobRef && prev.lastJobRef !== cur.lastJobRef) out.push(`used on job ${cur.lastJobRef}`);
  if (prev.serviceDue !== cur.serviceDue && cur.serviceDue) out.push(`service due ${cur.serviceDue}`);
  if (prev.notes !== cur.notes && cur.notes) out.push(`note: ${cur.notes}`);
  if (prev.name !== cur.name || prev.serial !== cur.serial || prev.assetTag !== cur.assetTag || prev.kind !== cur.kind) out.push('details changed');
  return out.length ? out.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'Saved';
}
