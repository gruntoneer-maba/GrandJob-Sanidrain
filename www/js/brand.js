// Sanidrain branding: the contractor this edition of GrandJob is built for.
// Details are from sanidrain.ie. The company name, website and logo are locked;
// admins can change the address, phone, email, VAT and registration numbers.
// The site lists no VAT, CRO number or Eircode: add those in setup.

export const APP_TITLE = 'GrandJob Sanidrain';

export const SANIDRAIN = {
  name: 'Sanidrain Environmental A to Z Ltd',
  shortName: 'Sanidrain',
  address: 'Damastown Industrial Estate\nDublin 15',
  phone: '087 321 3668',
  email: 'contact@sanidrain.ie',
  website: 'sanidrain.ie',
};

// App and report colours, from the sanidrain.ie theme: navy #01306E, the logo's
// red #EA4B43 and the site's yellow #FFC752.
export const COLOURS = {
  primary: '#01306E',
  deep: '#001E47',
  tint: '#EAF3FF',
  accent: '#FFC752',
  red: '#EA4B43',
};

// The Sanidrain logo shipped with the app (JPEG for the PDF writer). It is always
// used for the app and for Sanidrain's own reports; it can't be replaced.
export const LOGO_FILE = 'img/brand/sanidrain-logo.jpg';
// Set to true once img/brand/sanidrain-logo.jpg is added to the app.
export const HAS_LOGO_FILE = true;

/** Load the bundled Sanidrain logo, or null if this build doesn't include one. */
export async function bundledLogo() {
  if (!HAS_LOGO_FILE) return null;
  try {
    const r = await fetch(LOGO_FILE);
    if (!r.ok) return null;
    const blob = await r.blob();
    return blob.size ? blob : null;
  } catch {
    return null;
  }
}

export const BRAND_LOGO_ID = 'company-logo';

/** Makes sure Sanidrain's reports use the bundled logo (even after restoring a backup). */
export async function ensureBrandLogo() {
  try {
    const { db } = await import('./db.js');
    const blob = await bundledLogo();
    if (!blob) return;
    const cur = await db.getBlob(BRAND_LOGO_ID);
    if (cur?.blob && cur.blob.size === blob.size) return;
    await db.putBlob({ id: BRAND_LOGO_ID, jobId: null, kind: 'logo', blob });
  } catch { /* storage not ready: try again next start */ }
}
