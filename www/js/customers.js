// Customers and their sites. A customer can have several sites (a landlord,
// a property manager, a chain of shops). Saved automatically when a survey or
// job is signed, so the next job for them fills itself in.
// Shared records: with stock sync on, every device has the same list.

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function newCustomer(fields = {}) {
  return { id: uid(), name: '', phone: '', email: '', notes: '', clientId: '', sites: [], ...fields };
}

export function newSite(fields = {}) {
  return { id: uid(), address: '', contact: '', contactPhone: '', notes: '', ...fields };
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^353/, '0').slice(-9);
/** First line of an address, simplified, for comparing sites. */
export const siteKey = (address) => norm(String(address || '').split(/\n|,/)[0]);

/** The saved customer this job belongs to, if any: by link, email, phone, or name + site. */
export function matchCustomer(customers, job) {
  if (job.customerId) {
    const c = customers.find((x) => x.id === job.customerId);
    if (c) return c;
  }
  const email = norm(job.customerEmail);
  const phone = digits(job.customerPhone);
  const name = norm(job.customerName);
  const site = siteKey(job.siteAddress);
  return customers.find((c) => email && norm(c.email) === email)
    || customers.find((c) => phone.length >= 7 && digits(c.phone) === phone)
    || customers.find((c) => name && norm(c.name) === name && (!site || c.sites.some((s) => siteKey(s.address) === site)))
    || null;
}

export function findSite(customer, address) {
  const k = siteKey(address);
  return k ? customer.sites.find((s) => siteKey(s.address) === k) || null : null;
}

/**
 * Save the customer details from a job: update the matching customer (or make
 * a new one), adding the site if it's new. Returns { customer, siteId, created }.
 * Only fills gaps and adds sites: never wipes details already saved.
 */
export function customerFromJob(customers, job) {
  if (!String(job.customerName || '').trim() && !String(job.siteAddress || '').trim()) return null;
  const found = matchCustomer(customers, job);
  const c = found ? structuredClone(found) : newCustomer({ clientId: job.clientId || '' });
  c.name ||= String(job.customerName || '').trim() || String(job.siteAddress || '').split('\n')[0].trim();
  if (job.customerPhone && !c.phone) c.phone = job.customerPhone.trim();
  if (job.customerEmail && !c.email) c.email = job.customerEmail.trim();
  let site = findSite(c, job.siteAddress);
  if (!site && String(job.siteAddress || '').trim()) {
    site = newSite({ address: job.siteAddress.trim() });
    c.sites.push(site);
  }
  if (site) {
    if (job.siteContact && !site.contact) site.contact = job.siteContact.trim();
    if (job.siteContactPhone && !site.contactPhone) site.contactPhone = job.siteContactPhone.trim();
  }
  return { customer: c, siteId: site?.id || '', created: !found, changed: !found || JSON.stringify(found) !== JSON.stringify(c) };
}

/** Job fields to fill in when a saved customer (and site) is picked. */
export function fillFromCustomer(c, site) {
  return {
    customerId: c.id, customerName: c.name, customerPhone: c.phone || '', customerEmail: c.email || '',
    siteId: site?.id || '', siteAddress: site?.address || '', siteContact: site?.contact || '', siteContactPhone: site?.contactPhone || '',
  };
}

export function searchCustomers(customers, q) {
  const s = norm(q);
  const list = [...customers].sort((a, b) => a.name.localeCompare(b.name));
  if (!s) return list;
  return list.filter((c) => norm([c.name, c.phone, c.email, ...c.sites.map((x) => `${x.address} ${x.contact}`)].join(' ')).includes(s));
}
