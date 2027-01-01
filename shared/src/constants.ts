export const MIN_PASSWORD_LENGTH = 8;

/** Set on every request by the server, for the inline scripts of the page. */
export const CSP_NONCE_HEADER = 'x-csp-nonce';

/** Tells the page rendering which visitor to make its api calls for. */
export const VISITOR_ADDRESS_HEADER = 'x-visitor-address';

/** Browsers only accept the `__Host-` prefix over https. */
export const SESSION_COOKIE_NAMES = { secure: '__Host-sid', insecure: 'sid' } as const;
