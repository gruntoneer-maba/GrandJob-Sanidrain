// Client companies. Sanidrain works for its own customers and as a contractor
// for other companies; each client gets its own logo, report layout, extra
// fields, email recipients and terms. "Sanidrain (own customers)" is always there.
import { db } from './db.js';
import { STANDARD } from './forms.js';
import { COLOURS } from './brand.js';
import { DEFECT_COLUMNS } from './inspection.js';

export const SELF_ID = 'sanidrain';

const allSections = (kind) => STANDARD[kind].map((s) => s.id);
const ALL_COLUMNS = DEFECT_COLUMNS.map((c) => ({ id: c.id, label: c.label }));
const STYLES = ['classic', 'modern'];

/**
 * Ready-made layouts matching the sample reports of the companies Sanidrain
 * works for. Logos are bundled in img/clients/. Payment details (IBAN) are
 * left for an admin to enter.
 */
export const CLIENT_PRESETS = {
  owl: {
    name: 'Owl Pest Control', logoFile: 'img/clients/owl.jpg', style: 'classic', colour: '#111111', titleColour: '#111111',
    refLabel: 'Job reference', ratTerm: 'Ratstop', engineerLabel: '', contactLabel: '',
    cover: ['customerName', 'siteAddress', 'customerPhone', 'date', 'clientRef'],
    coverLabels: { customerName: 'Contact name', siteAddress: 'Customer address', customerPhone: 'Customer contact' },
    columns: [
      { id: 'ratstop100', label: 'Ratstop 100mm' }, { id: 'ratstop150', label: 'Ratstop 150mm' }, { id: 'patch100', label: 'Patch 100mm' },
      { id: 'patch150', label: 'Patch 150mm' }, { id: 'bung100', label: 'Bung 100mm' }, { id: 'bung150', label: 'Bung 150mm' },
      { id: 'jetwash', label: 'Jet VAC / wash' }, { id: 'cover', label: 'Cover and frame' }, { id: 'other', label: 'Other work' }, { id: 'proofing', label: 'Proofing' },
    ],
    estimate: false,
  },
  rentokil: {
    name: 'Rentokil', logoFile: 'img/clients/rentokil.jpg', style: 'classic', colour: '#D72925', titleColour: '#1F4E9C',
    refLabel: 'Job reference', ratTerm: 'Rat flap', engineerLabel: '', contactLabel: 'Rentokil Contact',
    cover: ['customerName', 'siteAddress', 'customerPhone', 'customerEmail', 'date', 'clientRef', 'clientContact'],
    coverLabels: { customerName: 'Customer name', siteAddress: 'Customer address', customerPhone: 'Customer number', customerEmail: 'Customer email' },
    columns: [
      { id: 'ratstop100', label: 'Ratstop 100mm' }, { id: 'ratstop150', label: 'Ratstop 150mm' }, { id: 'patch100', label: 'Patch 100mm' },
      { id: 'patch150', label: 'Patch 150mm' }, { id: 'bung100', label: 'Bung 100mm' }, { id: 'bung150', label: 'Bung 150mm' },
      { id: 'gully', label: 'Gully grid' }, { id: 'rubber', label: 'Rubber adaptor' }, { id: 'cover', label: 'Cover / Frame' }, { id: 'proofing', label: 'Proofing' },
    ],
    estimate: false,
  },
  clear: {
    name: 'Clear Pest Control', logoFile: 'img/clients/clear.jpg', style: 'modern', colour: '#1B4A72', titleColour: '#1B4A72', accent: '#8DC63F',
    address: '13 Adelaide Road, Dublin, D02 P950', phone: '+353 1 557 0818', email: 'info@clearpestcontrol.ie', vatNumber: 'IE3967001',
    refLabel: 'Job reference', ratTerm: 'Ratstop', engineerLabel: 'Lead Drain Tech', contactLabel: '',
    cover: ['siteAddress', 'date', 'clientRef', 'engineer'],
    coverLabels: { siteAddress: 'Customer Address' },
    columns: [
      { id: 'ratstop100', label: '4-inch Ratstop' }, { id: 'ratstop150', label: '6-inch Ratstop' }, { id: 'bung100', label: '4-inch Bung' },
      { id: 'jetwash', label: 'Jet wash' }, { id: 'other', label: 'Other works' },
    ],
    estimate: true, estimateValidDays: 14, paymentDetails: '',
  },
};

/** A client with every setting filled in. */
export function normaliseClient(c = {}) {
  const self = c.id === SELF_ID;
  return {
    id: c.id || '',
    self,
    name: c.name || (self ? 'Sanidrain (own customers)' : ''),
    active: c.active !== false,
    logoId: c.logoId || null,
    address: c.address || '',
    phone: c.phone || '',
    email: c.email || '',
    website: c.website || '',
    colour: /^#[0-9a-f]{6}$/i.test(c.colour || '') ? c.colour : COLOURS.primary,
    refLabel: c.refLabel || (self ? 'Customer order / PO no.' : 'Job reference'),
    refRequired: !!c.refRequired,
    reportTo: c.reportTo || '',
    reportCc: c.reportCc || '',
    sendToCustomer: c.sendToCustomer ?? self,
    // The clients' reports are white-label (no mention of Sanidrain) unless switched on.
    showContractor: self ? false : !!c.showContractor,
    showPrices: c.showPrices ?? self,
    surveyTitle: c.surveyTitle || 'Survey inspection report',
    jobTitle: c.jobTitle || 'Job report',
    vatNumber: c.vatNumber || '',
    style: STYLES.includes(c.style) ? c.style : 'modern',
    titleColour: /^#[0-9a-f]{6}$/i.test(c.titleColour || '') ? c.titleColour : '',
    accent: /^#[0-9a-f]{6}$/i.test(c.accent || '') ? c.accent : '',
    ratTerm: c.ratTerm === 'Rat flap' ? 'Rat flap' : 'Ratstop',
    showDefinitions: c.showDefinitions !== false,
    contactLabel: c.contactLabel ?? '',
    engineerLabel: c.engineerLabel ?? (self ? 'Lead drain technician' : ''),
    cover: Array.isArray(c.cover) && c.cover.length ? c.cover : (self
      ? ['customerName', 'siteAddress', 'customerPhone', 'customerEmail', 'date', 'clientRef', 'engineer']
      : ['customerName', 'siteAddress', 'customerPhone', 'date', 'clientRef', 'clientContact']),
    coverLabels: { ...(c.coverLabels || {}) },
    columns: Array.isArray(c.columns) && c.columns.length ? c.columns : ALL_COLUMNS,
    estimate: c.estimate ?? self,
    estimateValidDays: Number(c.estimateValidDays) > 0 ? Number(c.estimateValidDays) : 14,
    paymentDetails: c.paymentDetails || '',
    contactSign: !!c.contactSign,
    termsMode: ['company', 'own', 'none'].includes(c.termsMode) ? c.termsMode : 'company',
    terms: c.terms || '',
    survey: { sections: c.survey?.sections || allSections('survey'), extra: c.survey?.extra || [], extraTitle: c.survey?.extraTitle || '' },
    job: { sections: c.job?.sections || allSections('job'), extra: c.job?.extra || [], extraTitle: c.job?.extraTitle || '' },
    preset: c.preset || '',
    updatedAt: c.updatedAt || null,
  };
}

export async function allClients() {
  const list = ((await db.get('clients')) || []).map(normaliseClient);
  if (!list.some((c) => c.self)) list.unshift(normaliseClient({ id: SELF_ID }));
  return list.sort((a, b) => (b.self - a.self) || a.name.localeCompare(b.name));
}

export async function activeClients() {
  return (await allClients()).filter((c) => c.active || c.self);
}

export async function getClient(id) {
  const list = await allClients();
  return list.find((c) => c.id === id) || list.find((c) => c.self);
}

export async function saveClient(client) {
  const list = (await db.get('clients')) || [];
  const next = normaliseClient({ ...client, updatedAt: new Date().toISOString() });
  const i = list.findIndex((c) => c.id === next.id);
  if (i >= 0) list[i] = next; else list.push(next);
  await db.set('clients', list);
  return next;
}

export async function deleteClient(id) {
  if (id === SELF_ID) throw new Error('Sanidrain’s own customers can’t be removed.');
  const list = ((await db.get('clients')) || []).filter((c) => c.id !== id);
  await db.set('clients', list);
  await db.deleteBlob(`client-logo-${id}`).catch(() => {});
}

export const clientLogoId = (id) => `client-logo-${id}`;

/** Which terms go on this client's reports. */
/**
 * The terms printed on a report. {company} and {email} are filled with the
 * company the report is issued by (the client, or Sanidrain for its own customers).
 */
export function termsFor(client, companyTerms, company = null) {
  let text;
  if (!client || client.termsMode === 'company') text = companyTerms || '';
  else if (client.termsMode === 'none') text = '';
  else text = client.terms || '';
  const issuer = !client || client.self ? company : client;
  const name = issuer?.name || company?.name || 'the company named on this report';
  return text.replace(/\{company\}/g, name).replace(/\{email\}/g, issuer?.email || name);
}

/**
 * What goes at the top of the report: the client's own name, details and logo,
 * or Sanidrain's for its own customers. `contractor` is set when the report
 * should also say Sanidrain did the work.
 */
export function branding(client, company) {
  const c = normaliseClient(client);
  if (c.self) {
    return {
      name: company.name, address: company.address, phone: company.phone, email: company.email, website: company.website,
      vatNumber: company.vatNumber, regNumber: company.regNumber, logoId: company.logoId, colour: c.colour, contractor: null,
    };
  }
  return {
    name: c.name, address: c.address, phone: c.phone, email: c.email, website: c.website,
    vatNumber: c.vatNumber, regNumber: '', logoId: c.logoId, colour: c.colour,
    contractor: c.showContractor ? { name: company.name, address: company.address, phone: company.phone, email: company.email, logoId: company.logoId } : null,
  };
}

/** A new client from a preset (logo loaded by the caller). */
export function clientFromPreset(key, id) {
  const p = CLIENT_PRESETS[key];
  const { logoFile, ...rest } = p;
  return normaliseClient({ ...rest, id, preset: key });
}
