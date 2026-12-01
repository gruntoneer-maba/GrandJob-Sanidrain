// Company settings kept on the phone, with sensible defaults.
import { db } from './db.js';
import { SANIDRAIN, BRAND_LOGO_ID } from './brand.js';
import { LOCKED_TRADES } from './trades.js';
import { backupPlaces, DEFAULT_REPORT_CLOUD } from './cloud-places.js';

// A starting template based on the terms published on sanidrain.ie. Check it with
// Sanidrain before use; admins can change it in Settings → Terms and conditions.
export const DEFAULT_TERMS = `1. The work described in this report was carried out by the engineer named above on the date shown.
2. By signing, the customer confirms they have inspected the work and that it has been completed as described, unless noted otherwise.
3. Before work starts, the customer tells our engineers about any known hazards and makes sure drains, manholes and covers are clearly accessible, with mains electricity and water available. If access, power or water isn't available and this causes extra work or cost, a reasonable extra charge may apply.
4. Quotes and estimates are valid for 14 days from the date they are given.
5. Invoices are issued when the work or supply is complete and are payable on receipt. Interest may be charged on overdue balances, and guarantee work may be held back until payment is made.
6. Our work is guaranteed for 6 months from completion. Jet washing is not covered by the guarantee.
7. We are not responsible for damage that can't be avoided in carrying out the work, for losses that couldn't be foreseen, or for losses not caused by our negligence.
8. Gravel or debris left after jet washing is not removed by us.
9. Prices are for normal working hours, Monday to Friday, unless stated otherwise.
10. Data protection (GDPR): {company} is the controller of the personal data in this report: names, address and contact details, signatures, and photos and drawings of the property. Any contractor carrying out the work for {company} uses the data only on its instructions. The data is used to carry out, record and invoice the work, to honour the guarantee and to meet legal obligations (lawful basis: performing the contract, and legal obligation). It is shared only with the engineers who do the work and with service providers that store or send it under data protection agreements (cloud storage and email). Where these providers hold data outside the EEA, GDPR safeguards such as standard contractual clauses apply. Reports are kept for as long as needed for these purposes, normally 6 years after the work for tax and accounting. You can ask to see, correct or delete your data, to restrict or object to its use, or for a copy, by contacting {email}. You can also complain to the Data Protection Commission (www.dataprotection.ie).`;

export const OLD_GDPR_LINE = '10. Personal data in this report is used only to provide and support the service, in line with GDPR.';
export const GDPR_CLAUSE = DEFAULT_TERMS.split('\n').find((l) => l.startsWith('10. Data protection'));

export const DEFAULT_EMAIL = {
  subject: 'Job report {ref} – {address}',
  body: `Hello,

Please find attached the report for the work completed at {address} on {date} (ref {ref}).

Thank you,
{engineer}
{company}`,
};

export const DEFAULT_SURVEY_EMAIL = {
  subject: 'Site survey {ref} – {address}',
  body: `Hello,

Please find attached the site survey for {address}, carried out on {date} (ref {ref}).

Kind regards,
{engineer}
{company}`,
};

export const DEFAULT_BACKUP = {
  password: '',
  frequency: 'daily', // 'daily' | 'weekly' | 'off'
  includePhotos: true,
  keepLocal: 5,
  driveUri: '',
  driveName: '',
  lastBackupAt: null,
  lastDriveAt: null,
  lastError: null,
};

export const settings = {
  async company() {
    const saved = await db.get('company');
    return {
      name: SANIDRAIN.name, address: SANIDRAIN.address, phone: SANIDRAIN.phone, email: SANIDRAIN.email, website: SANIDRAIN.website,
      vatNumber: '', regNumber: '', vatRate: 13.5, currency: 'EUR', ...saved, trades: LOCKED_TRADES,
      // Locked to Sanidrain: this edition can't be rebranded for another business.
      name: SANIDRAIN.name, website: SANIDRAIN.website, logoId: BRAND_LOGO_ID,
    };
  },
  saveCompany: (c) => db.set('company', { ...c, name: SANIDRAIN.name, website: SANIDRAIN.website, logoId: BRAND_LOGO_ID }),

  async terms() {
    const t = await db.get('terms');
    if (!t) return { text: DEFAULT_TERMS, updatedAt: null, requireAcceptance: true };
    // Earlier versions had a one-line GDPR clause: swap in the full statement.
    if (t.text?.includes(OLD_GDPR_LINE)) return { ...t, text: t.text.replace(OLD_GDPR_LINE, GDPR_CLAUSE) };
    return t;
  },
  saveTerms: (t) => db.set('terms', { ...t, updatedAt: new Date().toISOString() }),

  async smtp() {
    return { auth: 'password', host: '', port: 587, security: 'starttls', username: '', password: '', fromEmail: '', fromName: '', defaultCc: '', replyTo: '', ...(await db.get('smtp')) };
  },
  saveSmtp: (s) => db.set('smtp', s),
  smtpReady: (s) => (s.auth === 'microsoft' ? !!s.fromEmail : !!(s.host && s.port && s.fromEmail)),

  async email() { return { ...DEFAULT_EMAIL, ...(await db.get('emailTemplate')) }; },
  saveEmail: (e) => db.set('emailTemplate', e),

  async surveyEmail() { return { ...DEFAULT_SURVEY_EMAIL, ...(await db.get('surveyEmailTemplate')) }; },
  saveSurveyEmail: (e) => db.set('surveyEmailTemplate', e),

  async backup() {
    const b = { ...DEFAULT_BACKUP, ...(await db.get('backup')) };
    return { ...b, places: backupPlaces(b) };
  },
  async saveBackup(patch) {
    const cur = await this.backup();
    const next = { ...cur, ...patch };
    await db.set('backup', next);
    return next;
  },

  /** Where signed report and survey PDFs are copied (this device only). */
  async reportCloud() { return { ...DEFAULT_REPORT_CLOUD, ...(await db.get('reportCloud')) }; },
  async saveReportCloud(patch) {
    const next = { ...(await this.reportCloud()), ...patch };
    await db.set('reportCloud', next);
    return next;
  },

  async engineers() { return (await db.get('engineers')) || []; },
  saveEngineers: (list) => db.set('engineers', list),
  async currentEngineer() {
    const list = await this.engineers();
    const id = await db.get('currentEngineerId');
    return list.find((e) => e.id === id) || list[0] || null;
  },
  setCurrentEngineer: (id) => db.set('currentEngineerId', id),

  async materialFields() { return (await db.get('materialFields')) || []; },
  saveMaterialFields: (f) => db.set('materialFields', f),

  async setupDone() { return !!(await db.get('setupDone')); },
};

/** Fill {placeholders} in an email template. */
export function fillTemplate(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
}

export function formatMoney(n, currency = 'EUR') {
  const v = Number(n) || 0;
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(v);
  } catch {
    return `€${v.toFixed(2)}`;
  }
}
