// GrandJob Sanidrain is locked to two trades: drainage and pest control.
// A ready-made library of common items for each, and units.
// Library lines are "Item name|unit". Prices are left for the company to fill in.

export const TRADES = [
  { id: 'drainage', name: 'Drainage & Drain Cleaning' },
  { id: 'pest', name: 'Pest Control' },
];

/** Every company in this app does both; the trade can't be changed. */
export const LOCKED_TRADES = TRADES.map((t) => t.id);
export const TRADES_LABEL = 'Drainage & Drain Cleaning · Pest Control';

export const UNITS = [
  'each', 'pair', 'set', 'pack', 'box', 'bag', 'roll', 'tube', 'tub', 'tin', 'can', 'bottle', 'drum',
  'litre', 'ml', 'm', 'm²', 'm³', 'mm', 'length', 'sheet', 'coil', 'kg', 'g', 'tonne', 'load',
  'hour', 'day', 'visit',
];

const RAW = {
  general: `Labour|hour
Call-out charge|each
Travel|each
Fixings and sundries|each
Waste disposal|load
Silicone sealant|tube
Wall plugs|box
Screws (assorted)|box
Cable ties|pack
Expanding foam|can`,

  drainage: `Drain unblocking|each
High-pressure jetting|hour
CCTV drain survey|each
Drain survey report|each
Drain mapping / tracing|each
Descaling|hour
Root cutting|hour
Tanker / vacuum unit|hour
Septic tank emptying|each
Grease trap cleaning|each
Drain rods set|set
Drain rod attachments|each
Jetting nozzle|each
Drain unblocker chemical|bottle
Enzyme drain treatment|bottle
Drain cover|each
Manhole cover and frame|each
Gully grid|each
Gully trap|each
Rodding eye|each
110mm drainage pipe|length
110mm coupler|each
110mm bend|each
110mm junction|each
Flexible drain coupling|each
Patch liner / drain repair|each
Inspection chamber|each
Chamber riser|each
Benching mortar|bag
Dye test tablets|pack
Odour / smoke test|each
Non-return valve|each
Interceptor|each
Soakaway crate|each
Geotextile membrane|m²
Disinfectant|bottle
Waste disposal (liquid)|load
Drain investigation|each
Gully cleaning|each
Manhole / chamber cleaning|each
Drain lining (no-dig)|m
Root removal|hour
Smoke test|each
Drainage maintenance visit|visit
Saniflo macerator pump|each
Saniflo service and descale|each
Saniflo descaler|bottle
Saniflo repair kit (membrane / microswitch)|each
Saniflo carbon filter|each
Saniflo discharge pipe 22mm|m
Saniflo discharge pipe 32mm|m`,

  pest: `Rodent survey / inspection|each
Pest control visit|visit
Follow-up treatment visit|visit
Tamper-resistant bait station (rat)|each
Tamper-resistant bait station (mouse)|each
Bait station key|each
Rodenticide bait blocks|kg
Rodenticide grain / pasta bait|kg
Non-toxic monitoring bait|pack
Tracking powder (non-toxic)|pack
Snap trap (rat)|each
Snap trap (mouse)|each
Multi-catch mouse trap|each
Rat flap (one-way, 100mm)|each
Rat flap (one-way, 150mm)|each
RatStop non-return valve 100mm|each
RatStop non-return valve 150mm|each
Rat blocker installation|each
Drain dye test|each
Rodent proofing mesh|m²
Steel wool (proofing)|pack
Bristle strip (door proofing)|m
Rodent-resistant expanding foam|can
Proofing mortar|bag
Carcass removal|each
Bin store treatment|each
Insecticide spray|bottle
Insecticide gel bait (cockroach)|tube
Insect monitor trap|each
Electric fly killer unit|each
Fly killer replacement tubes|set
Fly killer glue board|each
Wasp nest treatment|each
Bird proofing spikes|m
Bird netting|m²
Warning signs / station labels|pack
Disposable PPE|pack`,
};

/** Every library item: {name, unit, trade} (one entry per trade it belongs to). */
export const LIBRARY = Object.entries(RAW).flatMap(([trade, text]) => text.split('\n').filter(Boolean).map((line) => {
  const [name, unit] = line.split('|');
  return { name: name.trim(), unit: (unit || 'each').trim(), trade };
}));

export const tradeName = (id) => TRADES.find((t) => t.id === id)?.name || id;

/** Library items for the company's trades (plus general items), without duplicates. */
export function libraryFor(trades = []) {
  const want = new Set(trades.length ? [...trades, 'general'] : Object.keys(RAW));
  const seen = new Set();
  return LIBRARY.filter((i) => want.has(i.trade)).filter((i) => {
    const k = i.name.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Should a stock item show for these company trades?
 * Items with no trades set (added by hand) always show.
 */
export function matchesTrades(material, trades = []) {
  if (!trades.length || !material.trades?.length) return true;
  return material.trades.some((t) => t === 'general' || trades.includes(t));
}

/** Simple search: every word must appear somewhere in the text. */
export function searchMatch(text, query) {
  const t = String(text || '').toLowerCase();
  return String(query || '').toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w));
}
