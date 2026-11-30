// Sanidrain branding: the contractor this edition of GrandJob is built for.
// Details are from sanidrain.ie; they pre-fill company setup and can be changed there.

export const APP_TITLE = 'GrandJob Sanidrain';

export const SANIDRAIN = {
  name: 'Sanidrain Environmental A to Z Ltd',
  shortName: 'Sanidrain',
  address: 'Damastown Industrial Estate\nDublin 15',
  phone: '087 321 3668',
  email: 'contact@sanidrain.ie',
  website: 'sanidrain.ie',
};

// App and report colours. One place to change when the brand colours are confirmed.
export const COLOURS = {
  primary: '#0B4A7D',
  deep: '#062F52',
  tint: '#E1ECF6',
  accent: '#F2A900',
};

// The Sanidrain logo shipped with the app (JPEG for the PDF writer). It is used
// for the app and for Sanidrain's own reports until an admin chooses another.
export const LOGO_FILE = 'img/brand/sanidrain-logo.jpg';
// Set to true once img/brand/sanidrain-logo.jpg is added to the app.
export const HAS_LOGO_FILE = false;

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
