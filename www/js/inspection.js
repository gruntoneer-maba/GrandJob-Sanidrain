// The site survey is a "survey inspection report" in the layout Sanidrain's
// clients use: cover, contents, definitions, site drawing, codes, defect
// summary, works carried out on the day, key findings, key recommendations,
// defect photos with sign-off, and (for some clients) an estimate.
// Pure helpers and the fixed content, shared by the screens, the PDF and tests.

/** Everything that can be a column in the defect summary. Clients pick and rename. */
export const DEFECT_COLUMNS = [
  { id: 'ratstop100', label: 'Ratstop 100mm' },
  { id: 'ratstop150', label: 'Ratstop 150mm' },
  { id: 'patch100', label: 'Patch 100mm' },
  { id: 'patch150', label: 'Patch 150mm' },
  { id: 'bung100', label: 'Bung 100mm' },
  { id: 'bung150', label: 'Bung 150mm' },
  { id: 'jetwash', label: 'Jet VAC / wash' },
  { id: 'gully', label: 'Gully grid' },
  { id: 'rubber', label: 'Rubber adaptor' },
  { id: 'cover', label: 'Cover and frame' },
  { id: 'proofing', label: 'Proofing' },
  { id: 'other', label: 'Other works' },
];

export const columnsFrom = (ids, labels = {}) => ids.map((id) => {
  const c = DEFECT_COLUMNS.find((x) => x.id === id);
  return c ? { id, label: labels[id] || c.label } : null;
}).filter(Boolean);

/** Drain lines on the site drawing, as in the codes description. */
export const LINE_TYPES = [
  { id: 'storm', label: 'Storm line', colour: '#1565C0' },
  { id: 'foul', label: 'Foul line', colour: '#E53935' },
  { id: 'combined', label: 'Combined line', colour: '#7B1FA2' },
  { id: 'unknown', label: 'Unknown line', colour: '#F2A900', dash: true },
];

/** Symbols stamped on drawings and photos: a red square for a manhole, a yellow star for damaged pipe. */
export const MARKS = [
  { id: 'manhole', label: 'Manhole', colour: '#E53935' },
  { id: 'damage', label: 'Damaged pipe', colour: '#FFD400' },
];

/** Corners of the damage star around (cx, cy), radius r: 9 uneven spikes, so it reads as a break, not a decoration. */
export function damageStar(cx, cy, r) {
  const spikes = [1, 0.72, 0.95, 0.66, 1.08, 0.78, 0.9, 0.7, 1.02];
  const pts = [];
  spikes.forEach((k, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / spikes.length;
    const b = a + Math.PI / spikes.length;
    pts.push([cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k]);
    pts.push([cx + Math.cos(b) * r * 0.45, cy + Math.sin(b) * r * 0.45]);
  });
  return pts;
}

export const CODES = [
  ['F', 'Foul'], ['S', 'Storm'], ['MH', 'Manhole'], ['AJ', 'Access junction'], ['G', 'Gully'],
  ['B', 'Buried'], ['ND', 'Next door'], ['L', 'Main line'], ['u/s', 'Upstream'], ['d/s', 'Downstream'],
];

/** Quick label buttons on the site drawing. */
export const LABEL_CODES = ['FMH', 'SMH', 'FAJ', 'SAJ', 'FG', 'SG', 'F', 'S', 'RE', 'ND'];

/** Next free number for a code, e.g. FMH → FMH3 when FMH1 and FMH2 are used. */
export function nextLabel(code, used = []) {
  const taken = new Set(used.map((u) => String(u).toUpperCase()));
  for (let n = 1; n < 1000; n++) if (!taken.has(`${code}${n}`.toUpperCase())) return `${code}${n}`;
  return code;
}

export const SURVEY_METHODS = ['CCTV drain survey', 'Smoke test', 'Dye test', 'Visual inspection'];

/** "CCTV drain survey and smoke test were carried out, to identify rodent entry/exit points." */
export function methodsSentence(methods = []) {
  if (!methods.length) return '';
  const names = methods.map((m, i) => (i ? m.charAt(0).toLowerCase() + m.slice(1) : m));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${list} ${methods.length === 1 ? 'was' : 'were'} carried out, to identify rodent entry/exit points.`;
}

/**
 * Number the defect photos as the report refers to them: in the order the
 * findings mention them, then the recommendations, then any others.
 * @returns {{ order: object[], numbers: Map<string, number> }}
 */
export function pictureNumbers(photos = [], findings = [], recommendations = []) {
  const byId = new Map(photos.map((p) => [p.id, p]));
  const order = [];
  const seen = new Set();
  const take = (id) => { if (byId.has(id) && !seen.has(id)) { seen.add(id); order.push(byId.get(id)); } };
  for (const item of [...findings, ...recommendations]) (item.photos || []).forEach(take);
  photos.forEach((p) => take(p.id));
  return { order, numbers: new Map(order.map((p, i) => [p.id, i + 1])) };
}

/** "(Picture 3)", "(Pictures 5-7)" or "(Pictures 2, 4)". */
export function pictureRef(ids = [], numbers) {
  const n = [...new Set(ids.map((id) => numbers.get(id)).filter(Boolean))].sort((a, b) => a - b);
  if (!n.length) return '';
  if (n.length === 1) return `(Picture ${n[0]})`;
  const runs = [];
  for (const x of n) {
    const last = runs.at(-1);
    if (last && x === last[1] + 1) last[1] = x; else runs.push([x, x]);
  }
  return `(Pictures ${runs.map(([a, b]) => (a === b ? a : b === a + 1 ? `${a}, ${b}` : `${a}-${b}`)).join(', ')})`;
}

/** Defect summary rows that have a location or any count. */
export function defectRows(defects = [], columns = []) {
  return defects.filter((r) => r && (String(r.loc || '').trim() || columns.some((c) => Number(r.n?.[c.id]) > 0)))
    .map((r) => ({ loc: String(r.loc || '').trim(), cells: columns.map((c) => (Number(r.n?.[c.id]) > 0 ? String(Number(r.n[c.id])) : '')) }));
}

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Estimate totals with a VAT summary for each rate. */
export function estimateTotals(items = [], rates = [13.5, 23]) {
  const lines = items.filter((i) => i && (i.product || i.description || Number(i.rate)));
  const byRate = new Map(rates.map((r) => [r, { rate: r, net: 0, vat: 0 }]));
  for (const i of lines) {
    const rate = Number(i.vat) || 0;
    if (!byRate.has(rate)) byRate.set(rate, { rate, net: 0, vat: 0 });
    byRate.get(rate).net = r2(byRate.get(rate).net + r2((Number(i.qty) || 0) * (Number(i.rate) || 0)));
  }
  for (const v of byRate.values()) v.vat = r2((v.net * v.rate) / 100);
  const summary = [...byRate.values()].sort((a, b) => a.rate - b.rate);
  const net = r2(summary.reduce((a, v) => a + v.net, 0));
  const vat = r2(summary.reduce((a, v) => a + v.vat, 0));
  return { lines, summary, net, vat, gross: r2(net + vat) };
}

export const lineAmount = (i) => r2((Number(i.qty) || 0) * (Number(i.rate) || 0));

/** dd.mm.yyyy, as on the clients' reports. */
export function dotDate(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function addDays(iso, days) {
  const d = new Date(iso);
  d.setDate(d.getDate() + (Number(days) || 0));
  return d.toISOString();
}

/** The fixed explanations at the front of the report. `ratTerm` is "Ratstop" or "Rat flap". */
export function definitions(ratTerm = 'Ratstop') {
  return [
    {
      id: 'ratstop', image: 'ratstop', title: ratTerm,
      text: `${ratTerm}: a one-way stainless-steel device inserted into a pipe to allow waste to flow away (downstream), whilst restricting rodent access past (upstream) the point where the flap is placed. Designed to protect a house owner’s pipe system against rodent ingress by way of connection to the main sewer line servicing the general area.`,
    },
    {
      id: 'patch', image: 'patch', title: 'Localised patch repair',
      text: 'A patch repair is a short length of liner, used to repair isolated defects within longer pipe lengths. The section of patch repair liner is attached to a packer and winched into place within the pipeline. The packer is then inflated to form a tight bond between the patch and the pipe wall where the damage is located, and left in place to cure. Once cured, the packer is deflated and withdrawn from the pipe, leaving a smooth, structural patch securely in place. Localised patch repairs smooth over displaced joints and seal cracks and holes, reducing the resistance caused by such defects.',
    },
    {
      id: 'manhole', image: 'manhole', title: 'Double sealed manhole',
      text: 'Recessed tray with a secondary inner cover for added resistance against the escape of odours and to protect against drainage back pressure. Comprises a mild steel recessed cover and frame to take a concrete or floor finish infill. Units are watertight up to 1 metre head and gastight up to 2 bar pressure, with protected keyhole caps; lockable, and supplied with a set of lifting keys to allow access for line cleaning or maintenance.',
    },
    {
      id: 'confined', image: 'confined', title: 'Confined space',
      text: 'The Safety, Health and Welfare at Work (Confined Spaces) Regulations 2001 define a confined space as a location with only one entry and exit point, deeper than 0.75 metres, with a possible risk of injury or death. At least two certified technicians are required, with the appropriate health and safety equipment (tripod, winch, harness and escape breathing apparatus), to attend and provide recovery in the event of an incident.',
    },
  ];
}

/** Cover page lines available to a client's layout. */
export const COVER_FIELDS = {
  customerName: 'Customer name',
  siteAddress: 'Customer address',
  customerPhone: 'Customer number',
  customerEmail: 'Customer email',
  date: 'Date',
  clientRef: 'Job reference',
  clientContact: 'Client contact',
  engineer: 'Lead drain technician',
};

/** Ready-made wording, in the style of the sample reports. {loc} is the location. */
export const FINDING_PHRASES = [
  ['Burrow holes', 'Burrow holes in {loc}, with evidence of rodent activity.'],
  ['Smoke test', 'The line was smoke tested and the smoke came out through the burrow holes, confirmed as rodent entry/exit points.'],
  ['Blocked', 'Blocked with gravel.'],
  ['Redundant line', 'Redundant line connected to {loc}, which was smoke tested and the smoke came out through the burrow holes.'],
  ['Open pipe', 'There is an open pipe.'],
  ['Bung missing', 'Rodding eye bung missing.'],
  ['Rubber adaptor missing', 'The rubber adaptor is missing.'],
  ['Gully grid missing', 'Gully grid missing.'],
  ['Cover damaged', 'The cover is damaged.'],
  ['Holes in frame', 'Holes and gaps in the frame.'],
  ['Grease', 'Grease deposits.'],
];

export const RECOMMENDATION_PHRASES = [
  ['Ratstop', 'Install 4” Ratstop in {loc}, to secure the drains and stop rodents from accessing the property.'],
  ['Bung', 'Install 4” mechanical bung in {loc}, to seal the open pipe and block rodents from accessing the property.'],
  ['Proofing', 'Fill in the holes and gaps in {loc} with steel mesh and cement, to block rodents from accessing the property.'],
  ['JetVac', 'JetVac tanker required, to unblock {loc} and complete the survey.'],
  ['Patch repair', 'Install a patch repair in {loc}, to seal the defect.'],
  ['Rubber adaptor', 'Install new rubber adaptor in {loc}, to block rodents from accessing the property.'],
  ['Gully grid', 'Install new gully grid in {loc}.'],
  ['Cover', 'Install new cover and frame in {loc}.'],
  ['CCTV next door', 'CCTV drain survey to be carried out to the building next door.'],
];

export const fillPhrase = (text, loc) => text.replace(/\{loc\}/g, String(loc || '').trim() || 'the chamber');

/** "SMH – Install …" lines, for the job that follows the survey. */
export const recommendationLines = (sv) => (sv?.recommendations || [])
  .filter((r) => String(r.text || '').trim())
  .map((r) => [String(r.loc || '').trim(), String(r.text).trim()].filter(Boolean).join(' – '));
