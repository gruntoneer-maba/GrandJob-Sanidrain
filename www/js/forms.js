// Job forms for drainage and pest control, built from field lists so each
// client company can have its own report: which sections appear, plus its own
// extra fields (on jobs and surveys). The same lists draw the form on screen and the PDF.
//
// Field types: text, area, number, date, yesno, choice (one), multi (several),
// table (rows of small fields, e.g. drain runs or bait stations).
// Pure functions at the top (used by the PDF and tests); DOM helpers below.

const CAUSES = ['Fat / grease', 'Wipes / sanitary items', 'Roots', 'Scale', 'Silt / debris', 'Displaced joint', 'Collapse', 'Rodent damage', 'Unknown'];
const PIPE_SIZES = ['100mm', '150mm', '225mm', '300mm', 'Other'];

export const SERVICES = [
  'Drain unblocking', 'Drain cleaning / jetting', 'CCTV drain survey', 'Pipe repair', 'Odour investigation',
  'Rodent investigation', 'RatStop / rat flap installation', 'Pest control', 'Smoke / dye test',
  'Saniflo toilet pump', 'Drainage maintenance', 'Other',
];

// The site survey follows the clients' survey inspection report (see inspection.js);
// only a client's own extra fields come from here.
export const SURVEY_SECTIONS = [];

export const JOB_SECTIONS = [
  {
    id: 'drainWorks', title: 'Drainage works', fields: [
      { id: 'methods', label: 'Method', type: 'multi', options: ['Rodding', 'High-pressure jetting', 'Vacuum tanker', 'CCTV inspection', 'Root cutting', 'Descaling', 'Patch repair / lining', 'Excavation and repair', 'Saniflo service / repair', 'Enzyme treatment'] },
      { id: 'cause', label: 'Cause found', type: 'multi', options: CAUSES },
      { id: 'outcome', label: 'Outcome', type: 'choice', options: ['Cleared – flowing freely', 'Partly cleared', 'Not cleared – further works needed', 'Repaired', 'Not applicable'] },
      { id: 'flowTest', label: 'Flow tested after works', type: 'yesno' },
      { id: 'postCctv', label: 'CCTV after works', type: 'yesno' },
      { id: 'wasteRemoved', label: 'Waste removed from site', type: 'yesno' },
    ],
  },
  {
    id: 'pestWorks', title: 'Pest control', fields: [
      { id: 'treatment', label: 'Treatment', type: 'multi', options: ['Bait stations', 'Snap traps', 'Monitoring (non-toxic)', 'Proofing / sealing', 'RatStop / rat flap fitted', 'Insect treatment', 'Carcass removal', 'Advice given'] },
      {
        id: 'stations', label: 'Bait stations and traps', type: 'table', row: 'Station / trap', add: 'Add a station or trap', columns: [
          { id: 'no', label: 'No.', type: 'text', w: 0.6 },
          { id: 'location', label: 'Location', type: 'text', w: 2 },
          { id: 'kind', label: 'Type', type: 'choice', options: ['Bait station', 'Snap trap', 'Multi-catch trap', 'Monitor', 'Insect monitor'], w: 1.2 },
          { id: 'product', label: 'Product', type: 'text', w: 1.3 },
          { id: 'amount', label: 'Amount', type: 'text', w: 0.8 },
          { id: 'status', label: 'Status', type: 'choice', options: ['New', 'No activity', 'Bait taken', 'Replenished', 'Removed'], w: 1.1 },
        ],
      },
      {
        id: 'ratstops', label: 'RatStops / rat flaps fitted', type: 'table', row: 'RatStop / rat flap', add: 'Add a RatStop / rat flap', columns: [
          { id: 'location', label: 'Location (chamber / pipe)', type: 'text', w: 2 },
          { id: 'size', label: 'Size', type: 'choice', options: PIPE_SIZES, w: 0.9 },
          { id: 'product', label: 'Product', type: 'text', w: 1.3 },
          { id: 'serial', label: 'Serial / batch', type: 'text', w: 1.1 },
        ],
      },
      { id: 'products', label: 'Products used (name, active ingredient, reg. no.)', type: 'area' },
      { id: 'safetyAdvice', label: 'Safety advice given', type: 'area' },
    ],
  },
  {
    id: 'followUp', title: 'Follow-up', fields: [
      { id: 'furtherWorks', label: 'Further works needed', type: 'yesno' },
      { id: 'furtherDetails', label: 'Further works details', type: 'area' },
      { id: 'nextVisit', label: 'Next visit', type: 'date' },
    ],
  },
];

export const STANDARD = { survey: SURVEY_SECTIONS, job: JOB_SECTIONS };
export const EXTRA_TYPES = { text: 'Text', area: 'Long text', number: 'Number', date: 'Date', yesno: 'Yes / No', choice: 'Choice (one)', multi: 'Choice (several)' };

/**
 * The sections a client uses for 'survey' or 'job': the standard sections it has
 * switched on (in order), then its own extra fields.
 */
export function sectionsFor(client, kind) {
  const std = STANDARD[kind];
  const cfg = client?.[kind] || {};
  const on = Array.isArray(cfg.sections) ? cfg.sections : std.map((s) => s.id);
  const out = std.filter((s) => on.includes(s.id));
  const extra = (cfg.extra || []).filter((f) => f && f.id && f.label);
  if (extra.length) out.push({ id: 'extra', title: cfg.extraTitle || 'Additional details', fields: extra });
  return out;
}

const isBlank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

/** Is a value empty for this field? Tables are empty when every row is blank. */
export function isEmpty(field, v) {
  if (field.type === 'table') return !Array.isArray(v) || !v.some((row) => row && field.columns.some((c) => !isBlank(row[c.id])));
  return isBlank(v);
}

/** Labels of required fields that are still empty. */
export function missingRequired(sections, values = {}) {
  return sections.flatMap((s) => s.fields).filter((f) => f.required && isEmpty(f, values[f.id])).map((f) => f.label);
}

function fmtDate(iso) {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** A field's value as text for the report (tables: use tableRows). */
export function displayValue(field, v, { money = (n) => String(n) } = {}) {
  if (isEmpty(field, v)) return '';
  switch (field.type) {
    case 'yesno': return v === 'yes' || v === true ? 'Yes' : 'No';
    case 'multi': return (Array.isArray(v) ? v : [v]).join(', ');
    case 'number': return field.money ? money(Number(v)) : String(v);
    case 'date': return fmtDate(v);
    default: return String(v);
  }
}

/** Table rows with at least one value, as arrays of display text. */
export function tableRows(field, v) {
  if (!Array.isArray(v)) return [];
  return v.filter((row) => row && field.columns.some((c) => !isBlank(row[c.id])))
    .map((row) => field.columns.map((c) => (isBlank(row[c.id]) ? '' : String(row[c.id]))));
}

/** Sections with something filled in, for the report and summaries. */
export function filledSections(sections, values = {}) {
  return sections.map((s) => ({ ...s, fields: s.fields.filter((f) => !isEmpty(f, values[f.id])) })).filter((s) => s.fields.length);
}

/** New id for a client's extra field. */
export function newExtraId(label) {
  const base = String(label).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'field';
  return `x_${base}_${[...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(36)).join('').slice(0, 4)}`;
}

// ---------------------------------------------------------------------------
// On screen
// ---------------------------------------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function chips(field, v) {
  const multi = field.type === 'multi';
  const opts = field.type === 'yesno' ? [['yes', 'Yes'], ['no', 'No']] : field.options.map((o) => [o, o]);
  const picked = multi ? (Array.isArray(v) ? v : []) : [v === true ? 'yes' : v === false ? 'no' : v];
  return `<div class="chips${multi ? ' multi' : ''}" data-chips="${esc(field.id)}" role="group" aria-label="${esc(field.label)}">${opts.map(([val, text]) => `
    <button type="button" class="chip" data-v="${esc(val)}" aria-pressed="${picked.includes(val)}">${esc(text)}</button>`).join('')}</div>`;
}

function tableHtml(field, rows) {
  const list = Array.isArray(rows) && rows.length ? rows : [];
  const cell = (c, row, i) => {
    const v = row[c.id] ?? '';
    const name = `data-t="${esc(field.id)}" data-r="${i}" data-c="${esc(c.id)}"`;
    if (c.type === 'choice') {
      return `<label class="field"><span>${esc(c.label)}</span><select class="input" ${name}><option value=""></option>
        ${c.options.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    }
    return `<label class="field"><span>${esc(c.label)}</span><input class="input" ${name} ${c.type === 'number' ? 'type="number" inputmode="decimal" step="any"' : ''} value="${esc(v)}"></label>`;
  };
  return `<div class="ftable" data-table="${esc(field.id)}">
    ${list.map((row, i) => `<div class="frow"><div class="frow-head"><strong>${esc(field.row || 'Row')} ${i + 1}</strong>
      <button type="button" class="link" data-rm="${esc(field.id)}" data-r="${i}">Remove</button></div>
      <div class="frow-cells">${field.columns.map((c) => cell(c, row, i)).join('')}</div></div>`).join('')}
    <button type="button" class="btn small" data-addrow="${esc(field.id)}">${esc(field.add || 'Add a row')}</button></div>`;
}

function fieldHtml(field, v) {
  const label = esc(field.label);
  switch (field.type) {
    case 'area':
      return `<label class="field"><span>${label}</span><textarea class="input" data-f="${esc(field.id)}" style="min-height:80px">${esc(v)}</textarea></label>`;
    case 'number':
      return `<label class="field"><span>${label}</span><input class="input" data-f="${esc(field.id)}" type="number" inputmode="decimal" step="any" value="${esc(v)}"></label>`;
    case 'date':
      return `<label class="field"><span>${label}</span><input class="input" data-f="${esc(field.id)}" type="date" value="${esc(v)}"></label>`;
    case 'yesno': case 'choice': case 'multi':
      return `<div class="field"><span>${label}</span>${chips(field, v)}</div>`;
    case 'table':
      return `<div class="field"><span>${label}</span>${tableHtml(field, v)}</div>`;
    default:
      return `<label class="field"><span>${label}</span><input class="input" data-f="${esc(field.id)}" value="${esc(v)}"></label>`;
  }
}

/** One card per section. */
export function formHtml(sections, values = {}) {
  return sections.map((s) => `<div class="card" data-section="${esc(s.id)}"><h2>${esc(s.title)}</h2>
    ${s.fields.map((f) => fieldHtml(f, values[f.id])).join('')}</div>`).join('');
}

/**
 * Keep `values` up to date as the user types and taps. `onChange()` is called
 * after every change (the caller saves). `container` holds the form cards.
 */
export function wireForm(container, sections, values, onChange) {
  const fields = new Map(sections.flatMap((s) => s.fields).map((f) => [f.id, f]));
  container.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.f && fields.has(el.dataset.f)) {
      values[el.dataset.f] = el.value;
      onChange();
    } else if (el.dataset.t && fields.has(el.dataset.t)) {
      const rows = values[el.dataset.t] || (values[el.dataset.t] = []);
      const r = Number(el.dataset.r);
      rows[r] = { ...(rows[r] || {}), [el.dataset.c]: el.value };
      onChange();
    }
  });
  container.addEventListener('change', (e) => {
    if (e.target.tagName === 'SELECT' && e.target.dataset.t) e.target.dispatchEvent(new Event('input', { bubbles: true }));
  });
  container.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) {
      const box = chip.closest('[data-chips]');
      const f = fields.get(box.dataset.chips);
      if (!f) return;
      const val = chip.dataset.v;
      if (f.type === 'multi') {
        const cur = new Set(Array.isArray(values[f.id]) ? values[f.id] : []);
        if (cur.has(val)) cur.delete(val); else cur.add(val);
        values[f.id] = f.options.filter((o) => cur.has(o));
      } else {
        values[f.id] = values[f.id] === val ? '' : val;
      }
      const picked = f.type === 'multi' ? values[f.id] : [values[f.id]];
      box.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(picked.includes(c.dataset.v))));
      onChange();
      return;
    }
    const add = e.target.closest('[data-addrow]');
    const rm = e.target.closest('[data-rm]');
    const id = add?.dataset.addrow || rm?.dataset.rm;
    if (!id || !fields.has(id)) return;
    const f = fields.get(id);
    const rows = Array.isArray(values[id]) ? values[id] : [];
    if (add) rows.push({});
    else rows.splice(Number(rm.dataset.r), 1);
    values[id] = rows;
    container.querySelector(`[data-table="${CSS.escape(id)}"]`).outerHTML = tableHtml(f, rows);
    if (add) container.querySelector(`[data-table="${CSS.escape(id)}"] .frow:last-of-type input, [data-table="${CSS.escape(id)}"] .frow:last-of-type select`)?.focus();
    onChange();
  });
}
