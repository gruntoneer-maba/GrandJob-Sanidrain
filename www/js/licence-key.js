// Public halves of Sanidrain's activation keys. Only the matching private keys,
// kept by the app's owner, can make activation codes that this app accepts.
// Never remove a key: devices check their code at every start, so the ones
// activated with it would be locked out.
export const LICENCE_PUBLIC_KEYS = [
  // December 2026. Its private half is lost, so it makes no new codes.
  {
    kty: 'EC',
    crv: 'P-256',
    x: 'rSYt5Ob-W-bODLrltw1Bhrpnjm11h12sMPB-cOpBrmM',
    y: 'iFTemry4u788FFkU9zIJ2MdUGv1PTOT-XsvI_yy3jfs',
  },
  // January 2027, made by the owner in Licensing-GrandJobSanidrain.
  {
    kty: 'EC',
    crv: 'P-256',
    x: 'v85iycz5q6fl33JXKfuWz4l42Sz_2eDCTRKA_F9So9E',
    y: 'f2oYL4s-4-42fOcXJ6Em2BamrE08IPpzYauVMLUa-ck',
  },
];
