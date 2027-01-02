export const CONTRACT = 'v1';
export const IMPLEMENTATION = 'viewtube-minter';
export const CAPABILITIES = ['tokens'];

export const VIDEO_ID = /^[\w-]{11}$/;

const TOKEN_LIFE_MS = 24 * 3_600_000;
const TOKEN_MARGIN_MS = 30 * 60_000;

/**
 * YouTube counts a token's 24 hours from the page's last attestation before the mint, not from
 * the mint. Until the first renewal is seen, that is the page load.
 */
export const expiresAt = (page: { loadedAt: number; lastAttestationAt?: number }): Date =>
  new Date((page.lastAttestationAt ?? page.loadedAt) + TOKEN_LIFE_MS - TOKEN_MARGIN_MS);

export const isAttestation = (path: string): boolean => path.endsWith('/att/get');
